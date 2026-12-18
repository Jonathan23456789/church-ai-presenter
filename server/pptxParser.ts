import fs from 'node:fs';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { XMLParser } from 'fast-xml-parser';
import { sanitizeSvgContent } from '../src/shared/mediaUtils';
import type {
  PptxDeck,
  PptxParagraph,
  PptxShapeElement,
  PptxSlide,
  PptxTableCell,
  PptxTextRun,
} from '../src/shared/types';

const EMU_PER_PT = 12700;
const MAX_PPTX_ZIP_ENTRIES = 500;
const MAX_PPTX_ENTRY_BYTES = 25 * 1024 * 1024;
const MAX_PPTX_TOTAL_UNPACKED_BYTES = 150 * 1024 * 1024;

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseAttributeValue: false,
  trimValues: false,
});

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function safeParseXml(xmlText: string): Record<string, any> | null {
  try {
    return xmlParser.parse(xmlText) as Record<string, any>;
  } catch {
    return null;
  }
}

function resolveZipTarget(baseZipDir: string, target: string): string {
  const clean = (target || '').replace(/\\/g, '/');
  if (clean.startsWith('/')) return clean.slice(1);
  return path.posix.normalize(path.posix.join(baseZipDir, clean));
}

function applyColorMod(hex: string, node: Record<string, any> | undefined): string {
  if (!hex || !node) return hex;
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  let r = parseInt(clean.slice(0, 2), 16);
  let g = parseInt(clean.slice(2, 4), 16);
  let b = parseInt(clean.slice(4, 6), 16);

  const lumMod = Number(node['a:lumMod']?.['@_val']);
  const lumOff = Number(node['a:lumOff']?.['@_val']);
  const tint = Number(node['a:tint']?.['@_val']);
  const shade = Number(node['a:shade']?.['@_val']);

  if (!Number.isNaN(tint) && tint > 0) {
    const f = tint / 100000;
    r = Math.round(r * f + 255 * (1 - f));
    g = Math.round(g * f + 255 * (1 - f));
    b = Math.round(b * f + 255 * (1 - f));
  }
  if (!Number.isNaN(shade) && shade > 0) {
    const f = shade / 100000;
    r = Math.round(r * f);
    g = Math.round(g * f);
    b = Math.round(b * f);
  }
  if (!Number.isNaN(lumMod) && lumMod > 0) {
    const f = lumMod / 100000;
    r = Math.round(r * f);
    g = Math.round(g * f);
    b = Math.round(b * f);
  }
  if (!Number.isNaN(lumOff) && lumOff > 0) {
    const off = (lumOff / 100000) * 255;
    r = Math.min(255, Math.round(r + off));
    g = Math.min(255, Math.round(g + off));
    b = Math.min(255, Math.round(b + off));
  }

  return `#${[r, g, b].map((c) => Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`;
}

const DEFAULT_THEME_COLORS: Record<string, string> = {
  dk1: '#111827',
  tx1: '#111827',
  lt1: '#FFFFFF',
  bg1: '#FFFFFF',
  dk2: '#1F2937',
  tx2: '#374151',
  lt2: '#F3F4F6',
  bg2: '#F3F4F6',
  accent1: '#D4A853',
  accent2: '#2563EB',
  accent3: '#10B981',
  accent4: '#F59E0B',
  accent5: '#8B5CF6',
  accent6: '#EC4899',
  hlink: '#2563EB',
  folHlink: '#7C3AED',
};

function parseThemeColors(zip: AdmZip): Record<string, string> {
  const colors: Record<string, string> = { ...DEFAULT_THEME_COLORS };
  const entry = zip.getEntry('ppt/theme/theme1.xml');
  if (!entry) return colors;
  const parsed = safeParseXml(entry.getData().toString('utf8'));
  const clrScheme = parsed?.['a:theme']?.['a:themeElements']?.['a:clrScheme'];
  if (!clrScheme) return colors;

  for (const key of ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']) {
    const node = clrScheme[`a:${key}`];
    if (!node) continue;
    const srgb = node['a:srgbClr']?.['@_val'];
    const sys = node['a:sysClr']?.['@_lastClr'];
    const hex = srgb ? `#${srgb}` : sys ? `#${sys}` : undefined;
    if (hex) colors[key] = hex;
  }
  colors.tx1 = colors.dk1;
  colors.bg1 = colors.lt1;
  colors.tx2 = colors.dk2;
  colors.bg2 = colors.lt2;
  return colors;
}

function resolveColorNode(colorParent: any, themeColors: Record<string, string>): string | undefined {
  if (!colorParent || typeof colorParent !== 'object') return undefined;
  if (colorParent['a:srgbClr']) {
    const node = colorParent['a:srgbClr'];
    const base = `#${node['@_val'] || '000000'}`;
    return applyColorMod(base, node);
  }
  if (colorParent['a:schemeClr']) {
    const node = colorParent['a:schemeClr'];
    const val = String(node['@_val'] || 'tx1');
    const mapped = themeColors[val] || DEFAULT_THEME_COLORS[val] || '#111827';
    return applyColorMod(mapped, node);
  }
  if (colorParent['a:prstClr']) {
    const val = String(colorParent['a:prstClr']['@_val'] || '').toLowerCase();
    const map: Record<string, string> = {
      black: '#000000',
      white: '#FFFFFF',
      red: '#DC2626',
      blue: '#2563EB',
      green: '#16A34A',
      yellow: '#EAB308',
      gray: '#6B7280',
      gold: '#D4A853',
    };
    return map[val] || '#111827';
  }
  return undefined;
}

function resolveGradientCss(gradFill: any, themeColors: Record<string, string>): string | undefined {
  if (!gradFill) return undefined;
  const stops = asArray(gradFill['a:gsLst']?.['a:gs'])
    .map((gs: any) => {
      const pos = Math.round((Number(gs['@_pos'] || 0) / 100000) * 100);
      const col = resolveColorNode(gs, themeColors) || '#0B0F17';
      return { pos, col };
    })
    .sort((a, b) => a.pos - b.pos);
  if (stops.length < 2) return undefined;
  const angleRaw = Number(gradFill['a:lin']?.['@_ang'] || 5400000);
  const angleDeg = Math.round(angleRaw / 60000) + 90;
  return `linear-gradient(${angleDeg}deg, ${stops.map((s) => `${s.col} ${s.pos}%`).join(', ')})`;
}

function parseRelsMap(zip: AdmZip, relsPath: string): Map<string, { type: string; target: string }> {
  const map = new Map<string, { type: string; target: string }>();
  const entry = zip.getEntry(relsPath);
  if (!entry) return map;
  const parsed = safeParseXml(entry.getData().toString('utf8'));
  const rels = asArray(parsed?.Relationships?.Relationship);
  for (const r of rels) {
    if (r?.['@_Id'] && r?.['@_Target']) {
      map.set(String(r['@_Id']), {
        type: String(r['@_Type'] || ''),
        target: String(r['@_Target']),
      });
    }
  }
  return map;
}

interface PlaceholderFallback {
  x: number;
  y: number;
  cx: number;
  cy: number;
  defaultFontPt?: number;
  defaultAlign?: 'left' | 'center' | 'right';
}

function collectLayoutPlaceholders(
  zip: AdmZip,
  layoutZipPath: string
): Map<string, PlaceholderFallback> {
  const map = new Map<string, PlaceholderFallback>();
  const entry = zip.getEntry(layoutZipPath);
  if (!entry) return map;
  const parsed = safeParseXml(entry.getData().toString('utf8'));
  const spTree = parsed?.['p:sldLayout']?.['p:cSld']?.['p:spTree'] || parsed?.['p:sldMaster']?.['p:cSld']?.['p:spTree'];
  if (!spTree) return map;

  for (const sp of asArray(spTree['p:sp'])) {
    const ph = sp?.['p:nvSpPr']?.['p:nvPr']?.['p:ph'];
    const phKey = ph ? `${ph['@_type'] || 'body'}:${ph['@_idx'] || ''}` : '';
    const phType = ph?.['@_type'] || '';
    const xfrm = sp?.['p:spPr']?.['a:xfrm'];
    if (xfrm?.['a:off'] && xfrm?.['a:ext']) {
      const val: PlaceholderFallback = {
        x: Number(xfrm['a:off']['@_x'] || 0),
        y: Number(xfrm['a:off']['@_y'] || 0),
        cx: Number(xfrm['a:ext']['@_cx'] || 0),
        cy: Number(xfrm['a:ext']['@_cy'] || 0),
        defaultFontPt: phType === 'title' || phType === 'ctrTitle' ? 36 : phType === 'subTitle' ? 22 : 18,
        defaultAlign: phType === 'ctrTitle' || phType === 'subTitle' ? 'center' : undefined,
      };
      if (phKey) map.set(phKey, val);
      if (phType && !map.has(phType)) map.set(phType, val);
    }
  }
  return map;
}

function extractParagraphs(
  txBody: any,
  themeColors: Record<string, string>,
  fallbackFontPt: number,
  fallbackColor: string,
  fallbackAlign?: 'left' | 'center' | 'right'
): PptxParagraph[] {
  if (!txBody) return [];
  const pNodes = asArray(txBody['a:p']);
  const out: PptxParagraph[] = [];

  for (const p of pNodes) {
    const pPr = p?.['a:pPr'] || {};
    const algnRaw = String(pPr['@_algn'] || '');
    const align: PptxParagraph['align'] =
      algnRaw === 'ctr'
        ? 'center'
        : algnRaw === 'r'
        ? 'right'
        : algnRaw === 'just'
        ? 'justify'
        : algnRaw === 'l'
        ? 'left'
        : fallbackAlign || 'left';
    const rtl = pPr['@_rtl'] === '1' || pPr['@_rtl'] === 'true';
    const hasBullet = Boolean(pPr['a:buChar'] || pPr['a:buAutoNum']);

    const defRPr = pPr['a:defRPr'] || {};
    const runs: PptxTextRun[] = [];

    for (const r of asArray(p['a:r'])) {
      const text = typeof r['a:t'] === 'string' ? r['a:t'] : typeof r['a:t']?.['#text'] === 'string' ? r['a:t']['#text'] : String(r['a:t'] ?? '');
      if (!text) continue;
      const rPr = r['a:rPr'] || {};
      const szRaw = Number(rPr['@_sz'] || defRPr['@_sz'] || 0);
      const fontSizePt = szRaw > 0 ? Math.round(szRaw / 100) : fallbackFontPt;
      const color =
        resolveColorNode(rPr['a:solidFill'], themeColors) ||
        resolveColorNode(defRPr['a:solidFill'], themeColors) ||
        fallbackColor;
      const fontFamily = rPr['a:latin']?.['@_typeface'] || rPr['a:cs']?.['@_typeface'];

      runs.push({
        text,
        bold: rPr['@_b'] === '1' || rPr['@_b'] === 'true' || defRPr['@_b'] === '1',
        italic: rPr['@_i'] === '1' || rPr['@_i'] === 'true',
        underline: Boolean(rPr['@_u'] && rPr['@_u'] !== 'none'),
        fontSizePt,
        fontFamily,
        color,
      });
    }

    if (p['a:fld']) {
      for (const fld of asArray(p['a:fld'])) {
        const text = typeof fld['a:t'] === 'string' ? fld['a:t'] : String(fld['a:t'] ?? '');
        if (text) {
          runs.push({ text, fontSizePt: fallbackFontPt, color: fallbackColor });
        }
      }
    }

    if (runs.length > 0 || pNodes.length > 1) {
      out.push({ align, rtl, bullet: hasBullet, runs });
    }
  }
  return out;
}

function getFallbackBoxForPlaceholder(
  ph: any,
  layoutPlaceholders: Map<string, PlaceholderFallback>,
  slideWidthEmu: number,
  slideHeightEmu: number,
  elementIndex: number
): PlaceholderFallback {
  if (ph) {
    const key = `${ph['@_type'] || 'body'}:${ph['@_idx'] || ''}`;
    const exact = layoutPlaceholders.get(key) || (ph['@_type'] ? layoutPlaceholders.get(String(ph['@_type'])) : undefined);
    if (exact && exact.cx > 0 && exact.cy > 0) return exact;
    const type = String(ph['@_type'] || 'body');
    if (type === 'title' || type === 'ctrTitle') {
      return {
        x: Math.round(slideWidthEmu * 0.08),
        y: Math.round(slideHeightEmu * (type === 'ctrTitle' ? 0.28 : 0.06)),
        cx: Math.round(slideWidthEmu * 0.84),
        cy: Math.round(slideHeightEmu * 0.16),
        defaultFontPt: 36,
        defaultAlign: type === 'ctrTitle' ? 'center' : 'left',
      };
    }
    if (type === 'subTitle') {
      return {
        x: Math.round(slideWidthEmu * 0.12),
        y: Math.round(slideHeightEmu * 0.5),
        cx: Math.round(slideWidthEmu * 0.76),
        cy: Math.round(slideHeightEmu * 0.18),
        defaultFontPt: 22,
        defaultAlign: 'center',
      };
    }
  }
  return {
    x: Math.round(slideWidthEmu * 0.08),
    y: Math.round(slideHeightEmu * (0.24 + (elementIndex % 3) * 0.18)),
    cx: Math.round(slideWidthEmu * 0.84),
    cy: Math.round(slideHeightEmu * 0.62),
    defaultFontPt: 18,
  };
}

function saveEmbeddedMediaAsset(
  zip: AdmZip,
  zipEntryPath: string,
  assetsDir: string,
  assetUrlPrefix: string,
  cache: Map<string, string>
): string | undefined {
  if (cache.has(zipEntryPath)) return cache.get(zipEntryPath);
  const entry = zip.getEntry(zipEntryPath);
  if (!entry) return undefined;
  if (Number(entry.header?.size || 0) > MAX_PPTX_ENTRY_BYTES) {
    return undefined;
  }

  fs.mkdirSync(assetsDir, { recursive: true });
  const baseName = path.posix.basename(zipEntryPath).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!baseName || baseName === '.' || baseName === '..') return undefined;
  const resolvedRoot = path.resolve(assetsDir);
  const destPath = path.resolve(resolvedRoot, baseName);
  if (!destPath.startsWith(resolvedRoot + path.sep)) {
    return undefined;
  }

  let data = entry.getData();
  if (data.length > MAX_PPTX_ENTRY_BYTES) {
    return undefined;
  }
  if (path.extname(baseName).toLowerCase() === '.svg') {
    try {
      data = Buffer.from(sanitizeSvgContent(data.toString('utf8')), 'utf8');
    } catch {
      return undefined;
    }
  }
  fs.writeFileSync(destPath, data);
  const url = `${assetUrlPrefix}/${encodeURIComponent(baseName)}`;
  cache.set(zipEntryPath, url);
  return url;
}

export function parsePptxOrPptFile(params: {
  filePath: string;
  originalFilename: string;
  assetsOutDir: string;
  assetUrlPrefix: string;
}): PptxDeck {
  const buf = fs.readFileSync(params.filePath);
  const ext = path.extname(params.originalFilename).toLowerCase();

  // Check if file is actually ZIP (OOXML .pptx starts with PK\x03\x04)
  const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;
  const isOle2 = buf.length >= 4 && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0;

  if (!isZip && (ext === '.ppt' || isOle2)) {
    return parseLegacyBinaryPptFallback(buf, params.originalFilename);
  }

  if (!isZip) {
    throw new Error('Corrupted or invalid PowerPoint presentation archive.');
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(buf);
  } catch {
    throw new Error('Corrupted or invalid PowerPoint presentation archive.');
  }
  const entries = zip.getEntries();
  if (entries.length > MAX_PPTX_ZIP_ENTRIES) {
    throw new Error(`PPTX archive exceeds maximum allowed entry count (${MAX_PPTX_ZIP_ENTRIES}).`);
  }
  let declaredTotal = 0;
  for (const e of entries) {
    const size = Number(e.header?.size || 0);
    if (size > MAX_PPTX_ENTRY_BYTES) {
      throw new Error(`PPTX entry "${e.entryName}" exceeds uncompressed size limit.`);
    }
    declaredTotal += Math.max(0, size);
    if (declaredTotal > MAX_PPTX_TOTAL_UNPACKED_BYTES) {
      throw new Error('PPTX archive exceeds maximum uncompressed total size limit.');
    }
  }
  const presEntry = zip.getEntry('ppt/presentation.xml');
  if (!presEntry) {
    throw new Error('Invalid PPTX structure: missing ppt/presentation.xml.');
  }

  const presXml = safeParseXml(presEntry.getData().toString('utf8'));
  const presRoot = presXml?.['p:presentation'];
  if (!presRoot) {
    throw new Error('Could not parse PPTX presentation XML.');
  }

  const sldSz = presRoot['p:sldSz'] || {};
  const slideWidthEmu = Number(sldSz['@_cx'] || 12192000); // default 16:9 (960pt = 12192000 EMU)
  const slideHeightEmu = Number(sldSz['@_cy'] || 6858000); // default 540pt
  const widthPt = Math.round(slideWidthEmu / EMU_PER_PT);
  const heightPt = Math.round(slideHeightEmu / EMU_PER_PT);

  const themeColors = parseThemeColors(zip);
  const presRels = parseRelsMap(zip, 'ppt/_rels/presentation.xml.rels');
  const sldIds = asArray(presRoot['p:sldIdLst']?.['p:sldId']);

  let slidePaths: string[] = sldIds
    .map((sid: any) => presRels.get(String(sid['@_r:id'] || ''))?.target)
    .filter((t): t is string => Boolean(t))
    .map((t) => resolveZipTarget('ppt', t));

  if (slidePaths.length === 0) {
    slidePaths = zip
      .getEntries()
      .map((e) => e.entryName)
      .filter((n) => /^ppt\/slides\/slide\d+\.xml$/i.test(n))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }

  if (slidePaths.length === 0) {
    throw new Error('Presentation contains no readable slides.');
  }

  const assetCache = new Map<string, string>();
  const warningsSet = new Set<string>();
  const slides: PptxSlide[] = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const slideEntry = zip.getEntry(slidePath);
    if (!slideEntry) continue;

    const slideXml = safeParseXml(slideEntry.getData().toString('utf8'));
    const sld = slideXml?.['p:sld'];
    const cSld = sld?.['p:cSld'];
    if (!cSld) continue;

    const slideRelsPath = path.posix.join(
      path.posix.dirname(slidePath),
      '_rels',
      `${path.posix.basename(slidePath)}.rels`
    );
    const slideRels = parseRelsMap(zip, slideRelsPath);

    let layoutPlaceholders = new Map<string, PlaceholderFallback>();
    let layoutBgNode: any = null;
    for (const rel of slideRels.values()) {
      if (rel.type.includes('slideLayout')) {
        const layoutPath = resolveZipTarget(path.posix.dirname(slidePath), rel.target);
        layoutPlaceholders = collectLayoutPlaceholders(zip, layoutPath);
        const layoutEntry = zip.getEntry(layoutPath);
        if (layoutEntry) {
          const layoutXml = safeParseXml(layoutEntry.getData().toString('utf8'));
          layoutBgNode = layoutXml?.['p:sldLayout']?.['p:cSld']?.['p:bg'];
        }
      }
    }

    // Background resolution
    let backgroundColor = '#0F172A';
    let backgroundGradientCss: string | undefined;
    let backgroundImageUrl: string | undefined;
    const bgNode = cSld['p:bg'] || layoutBgNode;
    if (bgNode) {
      const bgPr = bgNode['p:bgPr'];
      const bgRef = bgNode['p:bgRef'];
      if (bgPr?.['a:solidFill']) {
        backgroundColor = resolveColorNode(bgPr['a:solidFill'], themeColors) || backgroundColor;
      } else if (bgPr?.['a:gradFill']) {
        backgroundGradientCss = resolveGradientCss(bgPr['a:gradFill'], themeColors);
      } else if (bgPr?.['a:blipFill']?.['a:blip']?.['@_r:embed']) {
        const rId = String(bgPr['a:blipFill']['a:blip']['@_r:embed']);
        const rel = slideRels.get(rId);
        if (rel) {
          const imgPath = resolveZipTarget(path.posix.dirname(slidePath), rel.target);
          backgroundImageUrl = saveEmbeddedMediaAsset(
            zip,
            imgPath,
            params.assetsOutDir,
            params.assetUrlPrefix,
            assetCache
          );
        }
      } else if (bgRef) {
        backgroundColor = resolveColorNode(bgRef, themeColors) || backgroundColor;
      }
    } else {
      // Standard light PowerPoint canvas if no background was explicitly defined
      backgroundColor = themeColors.bg1 || '#FFFFFF';
    }

    const isDarkBg = isHexDark(backgroundColor);
    const defaultTextColor = isDarkBg ? '#F8FAFC' : '#111827';

    // Elements tree traversal (handles p:sp, p:pic, p:graphicFrame, p:cxnSp, p:grpSp)
    const elements: PptxShapeElement[] = [];
    const textChunks: string[] = [];
    let slideTitle = '';

    const visitTree = (tree: any, offsetX = 0, offsetY = 0, scaleX = 1, scaleY = 1) => {
      if (!tree) return;

      // Shapes
      asArray(tree['p:sp']).forEach((sp: any, idx: number) => {
        const ph = sp?.['p:nvSpPr']?.['p:nvPr']?.['p:ph'];
        const spPr = sp?.['p:spPr'] || {};
        const xfrm = spPr['a:xfrm'];
        const fb = getFallbackBoxForPlaceholder(ph, layoutPlaceholders, slideWidthEmu, slideHeightEmu, idx);

        const rawX = xfrm?.['a:off'] ? Number(xfrm['a:off']['@_x'] || 0) : fb.x;
        const rawY = xfrm?.['a:off'] ? Number(xfrm['a:off']['@_y'] || 0) : fb.y;
        const rawCx = xfrm?.['a:ext'] ? Number(xfrm['a:ext']['@_cx'] || 0) : fb.cx;
        const rawCy = xfrm?.['a:ext'] ? Number(xfrm['a:ext']['@_cy'] || 0) : fb.cy;

        const xPct = ((offsetX + rawX * scaleX) / slideWidthEmu) * 100;
        const yPct = ((offsetY + rawY * scaleY) / slideHeightEmu) * 100;
        const wPct = ((rawCx * scaleX) / slideWidthEmu) * 100;
        const hPct = ((rawCy * scaleY) / slideHeightEmu) * 100;

        const fillColor = spPr['a:solidFill']
          ? resolveColorNode(spPr['a:solidFill'], themeColors)
          : sp?.['p:style']?.['a:fillRef'] && Number(sp['p:style']['a:fillRef']['@_idx'] || 0) > 0
          ? resolveColorNode(sp['p:style']['a:fillRef'], themeColors)
          : undefined;
        const gradientCss = spPr['a:gradFill'] ? resolveGradientCss(spPr['a:gradFill'], themeColors) : undefined;
        const borderColor = spPr['a:ln']?.['a:solidFill']
          ? resolveColorNode(spPr['a:ln']['a:solidFill'], themeColors)
          : undefined;
        const borderWidthPt = spPr['a:ln']?.['@_w'] ? Math.max(1, Math.round(Number(spPr['a:ln']['@_w']) / EMU_PER_PT)) : undefined;

        const shapeTextFallback = fillColor ? (isHexDark(fillColor) ? '#FFFFFF' : '#111827') : defaultTextColor;
        const paragraphs = extractParagraphs(
          sp['p:txBody'],
          themeColors,
          fb.defaultFontPt || 18,
          shapeTextFallback,
          fb.defaultAlign
        );

        const pText = paragraphs
          .map((p) => p.runs.map((r) => r.text).join(''))
          .join('\n')
          .trim();
        if (pText) {
          textChunks.push(pText);
          if (!slideTitle && (ph?.['@_type'] === 'title' || ph?.['@_type'] === 'ctrTitle' || idx === 0)) {
            slideTitle = pText.split('\n')[0].slice(0, 120);
          }
        }

        const anchor = sp['p:txBody']?.['a:bodyPr']?.['@_anchor'];
        const verticalAlign: PptxShapeElement['verticalAlign'] =
          anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top';

        if (wPct > 0 && hPct > 0) {
          elements.push({
            id: `s${i + 1}-sp-${elements.length}`,
            kind: 'shape',
            xPct,
            yPct,
            wPct,
            hPct,
            rotationDeg: xfrm?.['@_rot'] ? Math.round(Number(xfrm['@_rot']) / 60000) : undefined,
            geom: spPr['a:prstGeom']?.['@_prst'] || 'rect',
            fillColor,
            gradientCss,
            borderColor,
            borderWidthPt,
            paragraphs,
            verticalAlign,
          });
        }
      });

      // Pictures
      asArray(tree['p:pic']).forEach((pic: any) => {
        const spPr = pic?.['p:spPr'] || {};
        const xfrm = spPr['a:xfrm'];
        const rId = pic?.['p:blipFill']?.['a:blip']?.['@_r:embed'];
        if (!xfrm || !rId) return;
        const rel = slideRels.get(String(rId));
        if (!rel) return;

        const imgZipPath = resolveZipTarget(path.posix.dirname(slidePath), rel.target);
        const imageUrl = saveEmbeddedMediaAsset(
          zip,
          imgZipPath,
          params.assetsOutDir,
          params.assetUrlPrefix,
          assetCache
        );
        if (!imageUrl) return;

        const rawX = Number(xfrm['a:off']?.['@_x'] || 0);
        const rawY = Number(xfrm['a:off']?.['@_y'] || 0);
        const rawCx = Number(xfrm['a:ext']?.['@_cx'] || 0);
        const rawCy = Number(xfrm['a:ext']?.['@_cy'] || 0);

        elements.push({
          id: `s${i + 1}-pic-${elements.length}`,
          kind: 'image',
          xPct: ((offsetX + rawX * scaleX) / slideWidthEmu) * 100,
          yPct: ((offsetY + rawY * scaleY) / slideHeightEmu) * 100,
          wPct: ((rawCx * scaleX) / slideWidthEmu) * 100,
          hPct: ((rawCy * scaleY) / slideHeightEmu) * 100,
          rotationDeg: xfrm['@_rot'] ? Math.round(Number(xfrm['@_rot']) / 60000) : undefined,
          imageUrl,
        });
      });

      // Tables & GraphicFrames
      asArray(tree['p:graphicFrame']).forEach((gf: any) => {
        const xfrm = gf?.['p:xfrm'];
        const tbl = gf?.['a:graphic']?.['a:graphicData']?.['a:tbl'];
        if (!tbl) {
          warningsSet.add('Embedded charts or SmartArt diagrams may be shown as simplified placeholders.');
          return;
        }
        const rawX = Number(xfrm?.['a:off']?.['@_x'] || slideWidthEmu * 0.08);
        const rawY = Number(xfrm?.['a:off']?.['@_y'] || slideHeightEmu * 0.22);
        const rawCx = Number(xfrm?.['a:ext']?.['@_cx'] || slideWidthEmu * 0.84);
        const rawCy = Number(xfrm?.['a:ext']?.['@_cy'] || slideHeightEmu * 0.5);

        const tableRows: PptxTableCell[][] = asArray(tbl['a:tr']).map((tr: any) =>
          asArray(tr['a:tc']).map((tc: any) => {
            const paras = extractParagraphs(tc['a:txBody'], themeColors, 14, defaultTextColor);
            const cellText = paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n').trim();
            if (cellText) textChunks.push(cellText);
            return {
              text: cellText,
              fillColor: resolveColorNode(tc['a:tcPr']?.['a:solidFill'], themeColors),
              bold: paras[0]?.runs[0]?.bold,
            };
          })
        );

        elements.push({
          id: `s${i + 1}-tbl-${elements.length}`,
          kind: 'table',
          xPct: ((offsetX + rawX * scaleX) / slideWidthEmu) * 100,
          yPct: ((offsetY + rawY * scaleY) / slideHeightEmu) * 100,
          wPct: ((rawCx * scaleX) / slideWidthEmu) * 100,
          hPct: ((rawCy * scaleY) / slideHeightEmu) * 100,
          tableRows,
        });
      });

      // Grouped Shapes
      asArray(tree['p:grpSp']).forEach((grp: any) => {
        const gXfrm = grp?.['p:grpSpPr']?.['a:xfrm'];
        if (!gXfrm) {
          visitTree(grp, offsetX, offsetY, scaleX, scaleY);
          return;
        }
        const offX = Number(gXfrm['a:off']?.['@_x'] || 0);
        const offY = Number(gXfrm['a:off']?.['@_y'] || 0);
        const extCx = Number(gXfrm['a:ext']?.['@_cx'] || 1);
        const extCy = Number(gXfrm['a:ext']?.['@_cy'] || 1);
        const chOffX = Number(gXfrm['a:chOff']?.['@_x'] || 0);
        const chOffY = Number(gXfrm['a:chOff']?.['@_y'] || 0);
        const chExtCx = Number(gXfrm['a:chExt']?.['@_cx'] || extCx || 1);
        const chExtCy = Number(gXfrm['a:chExt']?.['@_cy'] || extCy || 1);

        const nextScaleX = scaleX * (extCx / Math.max(1, chExtCx));
        const nextScaleY = scaleY * (extCy / Math.max(1, chExtCy));
        const nextOffX = offsetX + (offX - chOffX * (extCx / Math.max(1, chExtCx))) * scaleX;
        const nextOffY = offsetY + (offY - chOffY * (extCy / Math.max(1, chExtCy))) * scaleY;
        visitTree(grp, nextOffX, nextOffY, nextScaleX, nextScaleY);
      });
    };

    visitTree(cSld['p:spTree']);

    // Embedded media warning (video/audio inside pptx)
    for (const rel of slideRels.values()) {
      if (rel.type.includes('video') || rel.type.includes('audio')) {
        warningsSet.add('Embedded PPTX video/audio clips are not auto-played inside slides; upload them to Video/Audio tabs for full playback.');
      }
    }

    // Notes extraction
    let notesText = '';
    for (const rel of slideRels.values()) {
      if (rel.type.includes('notesSlide')) {
        const notesPath = resolveZipTarget(path.posix.dirname(slidePath), rel.target);
        const notesEntry = zip.getEntry(notesPath);
        if (notesEntry) {
          const notesXml = safeParseXml(notesEntry.getData().toString('utf8'));
          const notesTree = notesXml?.['p:notes']?.['p:cSld']?.['p:spTree'];
          const noteChunks: string[] = [];
          for (const sp of asArray(notesTree?.['p:sp'])) {
            const phType = sp?.['p:nvSpPr']?.['p:nvPr']?.['p:ph']?.['@_type'];
            if (phType === 'sldNum') continue;
            const paras = extractParagraphs(sp['p:txBody'], themeColors, 14, '#CBD5E1');
            const t = paras.map((p) => p.runs.map((r) => r.text).join('')).join('\n').trim();
            if (t) noteChunks.push(t);
          }
          notesText = noteChunks.join('\n\n');
        }
      }
    }

    // Slide transition
    const transNode = sld?.['p:transition'];
    let transitionType = 'fade';
    let transitionMs = 350;
    if (transNode) {
      const spd = String(transNode['@_spd'] || 'med');
      transitionMs = spd === 'fast' ? 200 : spd === 'slow' ? 650 : 350;
      const keys = Object.keys(transNode).filter((k) => k.startsWith('p:') || k.startsWith('p14:'));
      if (keys[0]) transitionType = keys[0].replace(/^p\d*:/, '');
    }

    slides.push({
      slideNumber: i + 1,
      title: slideTitle || `Slide ${i + 1}`,
      backgroundColor,
      backgroundGradientCss,
      backgroundImageUrl,
      elements,
      notesText,
      transitionType,
      transitionMs,
      plainText: textChunks.join('\n'),
    });
  }

  return {
    format: 'pptx',
    slideCount: slides.length,
    widthPt,
    heightPt,
    slides,
    warnings: Array.from(warningsSet),
    hasLimitedSupport: warningsSet.size > 0,
  };
}

/**
 * Legacy binary .ppt (OLE2) fallback: extracts readable UTF-16LE / Latin slide text blocks
 * and presents them cleanly as Sanctuary-styled slides while communicating binary format limits.
 */
function parseLegacyBinaryPptFallback(buf: Buffer, originalFilename: string): PptxDeck {
  const strings: string[] = [];
  // Scan UTF-16LE runs (common in Microsoft PowerPoint 97-2003 binary streams)
  const u16 = buf.toString('utf16le');
  const matches = u16.match(/[\u0600-\u06FFa-zA-Z0-9\s.,!?;:'"()\-\u2013\u2014]{8,}/g) || [];
  const seen = new Set<string>();
  for (const m of matches) {
    const clean = m.replace(/\s+/g, ' ').trim();
    if (clean.length < 8) continue;
    if (/^(Times New Roman|Arial|Calibri|Tahoma|PowerPoint Document|Current User)/i.test(clean)) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      strings.push(clean);
    }
  }

  const chunkSize = 4;
  const slides: PptxSlide[] = [];
  if (strings.length === 0) {
    slides.push({
      slideNumber: 1,
      title: originalFilename,
      backgroundColor: '#0F172A',
      elements: [
        {
          id: 'ppt-notice',
          kind: 'shape',
          xPct: 10,
          yPct: 28,
          wPct: 80,
          hPct: 44,
          verticalAlign: 'middle',
          paragraphs: [
            {
              align: 'center',
              runs: [
                {
                  text: 'Legacy Binary .ppt Format',
                  bold: true,
                  fontSizePt: 28,
                  color: '#D4A853',
                },
              ],
            },
            {
              align: 'center',
              runs: [
                {
                  text: 'Please re-save this presentation as .pptx in PowerPoint or LibreOffice for full layout, graphics, and animation fidelity.',
                  fontSizePt: 18,
                  color: '#E2E8F0',
                },
              ],
            },
          ],
        },
      ],
      notesText: '',
      plainText: originalFilename,
    });
  } else {
    for (let i = 0; i < strings.length; i += chunkSize) {
      const group = strings.slice(i, i + chunkSize);
      const isAr = /[\u0600-\u06FF]/.test(group.join(' '));
      slides.push({
        slideNumber: slides.length + 1,
        title: group[0].slice(0, 90),
        backgroundColor: '#0F172A',
        elements: [
          {
            id: `ppt-s${slides.length + 1}`,
            kind: 'shape',
            xPct: 8,
            yPct: 16,
            wPct: 84,
            hPct: 68,
            verticalAlign: 'middle',
            paragraphs: group.map((line, idx) => ({
              align: idx === 0 ? 'center' : isAr ? 'right' : 'left',
              rtl: isAr,
              runs: [
                {
                  text: line,
                  bold: idx === 0,
                  fontSizePt: idx === 0 ? 28 : 20,
                  color: idx === 0 ? '#D4A853' : '#F8FAFC',
                },
              ],
            })),
          },
        ],
        notesText: '',
        plainText: group.join('\n'),
      });
    }
  }

  return {
    format: 'ppt',
    slideCount: slides.length,
    widthPt: 960,
    heightPt: 540,
    slides,
    warnings: [
      'Legacy binary .ppt files only support text-stream extraction. Convert/save as .pptx for full original slide layout, images, colors, and formatting.',
    ],
    hasLimitedSupport: true,
  };
}

function isHexDark(hex: string): boolean {
  const clean = (hex || '#000000').replace('#', '');
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.52;
}
