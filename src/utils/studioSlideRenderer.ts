// © 2026 Jonathan. All Rights Reserved.
import type {
  BroadcastLogoConfig,
  LowerThirdGraphic,
  SceneConfig,
  StudioTransitionType,
  TransitionEasing,
} from '../shared/studioTypes';
import {
  applyTransitionEasing,
  computeLogoRect,
  computeLowerThirdPosition,
  computePiPRect,
  computeWipeClipRect,
} from '../shared/studioUtils';
import type {
  PresentationSlide,
  PresentationTheme,
  UILanguage,
} from '../shared/types';

export interface StudioDrawableSource {
  id: string;
  kind: 'camera' | 'screen' | 'presentation' | 'image' | 'video' | 'black';
  label: string;
  videoEl?: HTMLVideoElement | null;
  imageEl?: HTMLImageElement | null;
  canvasEl?: HTMLCanvasElement | null;
  syntheticPattern?: boolean;
  connected: boolean;
}

const imageCache = new Map<string, HTMLImageElement>();

export function getCachedStudioImage(src?: string): HTMLImageElement | null {
  if (!src || src === 'solid') return null;
  const existing = imageCache.get(src);
  if (existing) {
    return existing.complete && existing.naturalWidth > 0 ? existing : null;
  }
  const img = new Image();
  if (/^https?:\/\//i.test(src) && !src.startsWith(window.location.origin)) {
    img.crossOrigin = 'anonymous';
  }
  img.referrerPolicy = 'no-referrer';
  img.src = src;
  imageCache.set(src, img);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

function hasArabicChars(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text || '');
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export function drawMediaFitted(
  ctx: CanvasRenderingContext2D,
  media: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  fit: 'cover' | 'contain' = 'cover',
  radius = 0
): void {
  const sw =
    media instanceof HTMLVideoElement
      ? media.videoWidth
      : media instanceof HTMLImageElement
      ? media.naturalWidth
      : media.width;
  const sh =
    media instanceof HTMLVideoElement
      ? media.videoHeight
      : media instanceof HTMLImageElement
      ? media.naturalHeight
      : media.height;
  if (!sw || !sh || !dw || !dh) return;

  ctx.save();
  if (radius > 0) {
    drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
  }

  const srcRatio = sw / sh;
  const dstRatio = dw / dh;
  let drawW = dw;
  let drawH = dh;
  let drawX = dx;
  let drawY = dy;

  if (fit === 'cover') {
    if (srcRatio > dstRatio) {
      drawH = dh;
      drawW = dh * srcRatio;
      drawX = dx - (drawW - dw) / 2;
    } else {
      drawW = dw;
      drawH = dw / srcRatio;
      drawY = dy - (drawH - dh) / 2;
    }
  } else {
    if (srcRatio > dstRatio) {
      drawW = dw;
      drawH = dw / srcRatio;
      drawY = dy + (dh - drawH) / 2;
    } else {
      drawH = dh;
      drawW = dh * srcRatio;
      drawX = dx + (dw - drawW) / 2;
    }
  }

  ctx.drawImage(media, drawX, drawY, drawW, drawH);
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 12
): string[] {
  const rawParagraphs = (text || '').split(/\r?\n/);
  const lines: string[] = [];
  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      if (lines.length > 0 && lines.length < maxLines) lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        current = word;
        if (lines.length >= maxLines) break;
      }
    }
    if (current && lines.length < maxLines) {
      lines.push(current);
    }
    if (lines.length >= maxLines) break;
  }
  return lines;
}

function resolveCanvasFont(fontFamily: string): string {
  switch (fontFamily) {
    case 'amiri':
    case 'Amiri':
      return "'Amiri', 'Traditional Arabic', Georgia, serif";
    case 'cairo':
    case 'Cairo':
      return "'Cairo', 'IBM Plex Sans Arabic', sans-serif";
    case 'classic-serif':
      return "Georgia, 'Times New Roman', serif";
    case 'jakarta':
    case 'Plus Jakarta Sans':
      return "'Plus Jakarta Sans', 'IBM Plex Sans Arabic', system-ui, sans-serif";
    default:
      return "'IBM Plex Sans Arabic', 'Cairo', 'Plus Jakarta Sans', system-ui, sans-serif";
  }
}

export function renderPresentationSlideToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  slide: PresentationSlide | undefined,
  theme: PresentationTheme,
  options: {
    isPresenting: boolean;
    isBlackScreen: boolean;
    isBlankScreen: boolean;
    activeVideoEl?: HTMLVideoElement | null;
    lang?: UILanguage;
  }
): void {
  ctx.save();
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  if (options.isBlackScreen || !options.isPresenting) {
    ctx.restore();
    return;
  }

  // Theme background color + background image
  ctx.fillStyle = theme.backgroundColor || '#0D131A';
  ctx.fillRect(0, 0, width, height);

  const bgImg = getCachedStudioImage(theme.backgroundImage);
  if (bgImg) {
    drawMediaFitted(ctx, bgImg, 0, 0, width, height, 'cover');
  } else {
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.25,
      width * 0.04,
      width * 0.5,
      height * 0.5,
      width * 0.72
    );
    grad.addColorStop(0, 'rgba(31, 122, 99, 0.22)');
    grad.addColorStop(0.55, 'rgba(13, 19, 26, 0.2)');
    grad.addColorStop(1, 'rgba(5, 8, 12, 0.55)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // Overlay scrim
  const overlayOp = typeof theme.overlayOpacity === 'number' ? theme.overlayOpacity : 0.45;
  ctx.fillStyle = `rgba(5, 8, 12, ${Math.max(0, Math.min(0.95, overlayOp))})`;
  ctx.fillRect(0, 0, width, height);

  if (options.isBlankScreen || !slide) {
    ctx.restore();
    return;
  }

  // Image Slide
  if (slide.itemType === 'image' && slide.imageUrl) {
    const slideImg = getCachedStudioImage(slide.imageUrl);
    if (slideImg) {
      drawMediaFitted(
        ctx,
        slideImg,
        0,
        0,
        width,
        height,
        slide.imageFit || theme.imageFit || 'contain'
      );
    }
    ctx.restore();
    return;
  }

  // Video Slide
  if (slide.itemType === 'video') {
    if (options.activeVideoEl && options.activeVideoEl.readyState >= 2) {
      drawMediaFitted(ctx, options.activeVideoEl, 0, 0, width, height, 'contain');
    } else {
      ctx.fillStyle = '#090D12';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = 'rgba(246, 244, 238, 0.8)';
      ctx.font = `600 ${Math.round(height * 0.036)}px ${resolveCanvasFont('jakarta')}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(slide.title || 'Live Media Video', width / 2, height / 2);
    }
    ctx.restore();
    return;
  }

  // PPTX Slide basic vector/text/image canvas compositor
  if (slide.itemType === 'pptx_slide' && slide.pptxSlide) {
    const ppt = slide.pptxSlide;
    const baseW = slide.pptxWidthPt || 960;
    const baseH = slide.pptxHeightPt || 540;
    const scale = Math.min(width / baseW, height / baseH);
    const ox = (width - baseW * scale) / 2;
    const oy = (height - baseH * scale) / 2;

    ctx.fillStyle = ppt.backgroundColor || '#0D131A';
    ctx.fillRect(ox, oy, baseW * scale, baseH * scale);
    const pptBg = getCachedStudioImage(ppt.backgroundImageUrl);
    if (pptBg) {
      drawMediaFitted(ctx, pptBg, ox, oy, baseW * scale, baseH * scale, 'cover');
    }
    for (const el of ppt.elements) {
      const ex = ox + (el.xPct / 100) * baseW * scale;
      const ey = oy + (el.yPct / 100) * baseH * scale;
      const ew = (el.wPct / 100) * baseW * scale;
      const eh = (el.hPct / 100) * baseH * scale;
      if (el.fillColor) {
        ctx.fillStyle = el.fillColor;
        ctx.fillRect(ex, ey, ew, eh);
      }
      if (el.kind === 'image' && el.imageUrl) {
        const elImg = getCachedStudioImage(el.imageUrl);
        if (elImg) drawMediaFitted(ctx, elImg, ex, ey, ew, eh, 'contain');
      }
      if (el.paragraphs && el.paragraphs.length > 0) {
        let cursorY = ey + 10 * scale;
        for (const p of el.paragraphs) {
          const text = p.runs.map((r) => r.text).join('');
          if (!text.trim()) {
            cursorY += 12 * scale;
            continue;
          }
          const ptSize = p.runs[0]?.fontSizePt || 20;
          const pxSize = Math.max(12, Math.round(ptSize * 1.33 * scale));
          ctx.font = `${p.runs[0]?.bold ? '700' : '500'} ${pxSize}px ${resolveCanvasFont('IBM Plex Sans Arabic')}`;
          ctx.fillStyle = p.runs[0]?.color || '#FFFFFF';
          ctx.textAlign = p.align === 'right' ? 'right' : p.align === 'left' ? 'left' : 'center';
          ctx.direction = p.rtl || hasArabicChars(text) ? 'rtl' : 'ltr';
          const wrapped = wrapTextLines(ctx, text, Math.max(40, ew - 16 * scale), 6);
          for (const line of wrapped) {
            const tx = p.align === 'right' ? ex + ew - 8 * scale : p.align === 'left' ? ex + 8 * scale : ex + ew / 2;
            ctx.fillText(line, tx, cursorY + pxSize * 0.8);
            cursorY += pxSize * 1.25;
          }
        }
      }
    }
    ctx.restore();
    return;
  }

  // Standard Scripture, Hymn, Announcement, Custom Slide
  const isRtl =
    slide.direction === 'rtl' ||
    (slide.direction === 'auto' && hasArabicChars(`${slide.title} ${slide.body}`));
  const fontStack = resolveCanvasFont(theme.fontFamily);
  const scaleFactor = height / 720;
  const baseFontPx = Math.max(22, Math.round((theme.fontSize || 44) * scaleFactor * 0.92));

  // Optional announcement banner or split image
  const annImg = slide.imageUrl ? getCachedStudioImage(slide.imageUrl) : null;
  if (annImg) {
    ctx.save();
    ctx.globalAlpha = 0.25;
    drawMediaFitted(ctx, annImg, 0, 0, width, height, 'cover');
    ctx.restore();
  }

  // Subtle Sanctuary Top Hairline
  ctx.fillStyle = theme.accentColor || '#D1A954';
  ctx.fillRect(width * 0.14, height * 0.08, width * 0.72, Math.max(2, Math.round(2 * scaleFactor)));

  const contentPadX = Math.round(width * 0.1);
  const maxTextW = width - contentPadX * 2;
  ctx.textBaseline = 'top';
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  // Fit font size dynamically so verses/hymns never clip
  let fontPx = baseFontPx;
  let bodyLines: string[] = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    ctx.font = `700 ${fontPx}px ${fontStack}`;
    bodyLines = wrapTextLines(ctx, slide.body || slide.title || '', maxTextW, 10);
    const neededH = bodyLines.length * fontPx * 1.45;
    if (neededH <= height * 0.56 || fontPx <= 22) break;
    fontPx = Math.max(20, Math.round(fontPx * 0.86));
  }

  const lineH = Math.round(fontPx * 1.45);
  const blockH = bodyLines.length * lineH;
  const secondaryPx = Math.max(16, Math.round(fontPx * 0.56));
  let secondaryLines: string[] = [];
  if (slide.secondaryBody) {
    ctx.font = `500 ${secondaryPx}px ${fontStack}`;
    secondaryLines = wrapTextLines(ctx, slide.secondaryBody, maxTextW, 4);
  }
  const totalTextH = blockH + (secondaryLines.length > 0 ? secondaryLines.length * secondaryPx * 1.4 + 20 * scaleFactor : 0);

  let startY = (height - totalTextH) / 2;
  if (theme.textPosition === 'top') startY = height * 0.15;
  else if (theme.textPosition === 'bottom') startY = Math.max(height * 0.16, height - totalTextH - height * 0.18);

  // Optional frosted backing card behind text
  if ((theme.textBoxOpacity || 0) > 0.02) {
    ctx.save();
    ctx.fillStyle = `rgba(8, 12, 18, ${Math.min(0.88, theme.textBoxOpacity)})`;
    drawRoundedRectPath(
      ctx,
      contentPadX - 28 * scaleFactor,
      startY - 22 * scaleFactor,
      maxTextW + 56 * scaleFactor,
      totalTextH + 44 * scaleFactor,
      18 * scaleFactor
    );
    ctx.fill();
    ctx.restore();
  }

  // Draw primary body text with crisp editorial shadow
  ctx.font = `700 ${fontPx}px ${fontStack}`;
  ctx.fillStyle = theme.textColor || '#F6F4EE';
  ctx.textAlign = theme.textAlign === 'start' ? (isRtl ? 'right' : 'left') : 'center';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 14 * scaleFactor;
  ctx.shadowOffsetY = 3 * scaleFactor;

  const anchorX =
    theme.textAlign === 'start'
      ? isRtl
        ? width - contentPadX
        : contentPadX
      : width / 2;

  let curY = startY;
  for (const line of bodyLines) {
    ctx.fillText(line, anchorX, curY);
    curY += lineH;
  }

  if (secondaryLines.length > 0) {
    curY += 16 * scaleFactor;
    ctx.font = `500 ${secondaryPx}px ${fontStack}`;
    ctx.fillStyle = 'rgba(235, 232, 224, 0.84)';
    const secRtl = hasArabicChars(slide.secondaryBody || '');
    ctx.direction = secRtl ? 'rtl' : 'ltr';
    for (const line of secondaryLines) {
      ctx.fillText(line, anchorX, curY);
      curY += Math.round(secondaryPx * 1.4);
    }
  }

  // Reference / Title Bar
  if (theme.showReferenceBar !== false) {
    const refText = [slide.reference || slide.title, slide.label].filter(Boolean).join(' · ');
    if (refText) {
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      const barH = Math.round(44 * scaleFactor);
      const barY = height - barH - Math.round(28 * scaleFactor);
      ctx.font = `600 ${Math.round(20 * scaleFactor)}px ${fontStack}`;
      const textW = Math.min(width * 0.8, ctx.measureText(refText).width + 44 * scaleFactor);
      const barX = (width - textW) / 2;
      ctx.fillStyle = 'rgba(12, 18, 26, 0.78)';
      drawRoundedRectPath(ctx, barX, barY, textW, barH, 10 * scaleFactor);
      ctx.fill();
      ctx.strokeStyle = theme.accentColor || '#D1A954';
      ctx.lineWidth = Math.max(1, 1.5 * scaleFactor);
      ctx.stroke();

      ctx.fillStyle = theme.accentColor || '#D1A954';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = hasArabicChars(refText) ? 'rtl' : 'ltr';
      ctx.fillText(refText, width / 2, barY + barH / 2);
    }
  }

  ctx.restore();
}

function renderDrawableSource(
  ctx: CanvasRenderingContext2D,
  source: StudioDrawableSource | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  options: {
    fit?: 'cover' | 'contain';
    radius?: number;
    timeSec?: number;
    posterUrl?: string;
    standbyTitle?: string;
    standbySubtitle?: string;
    lang?: UILanguage;
  }
): void {
  ctx.save();
  if (options.radius && options.radius > 0) {
    drawRoundedRectPath(ctx, x, y, w, h, options.radius);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  ctx.fillStyle = '#090D12';
  ctx.fillRect(x, y, w, h);

  if (options.posterUrl) {
    const posterImg = getCachedStudioImage(options.posterUrl);
    if (posterImg) {
      drawMediaFitted(ctx, posterImg, x, y, w, h, options.fit || 'cover');
      if (options.standbyTitle) {
        ctx.fillStyle = 'rgba(9, 13, 18, 0.52)';
        ctx.fillRect(x, y, w, h);
        ctx.fillStyle = '#F6F4EE';
        ctx.font = `700 ${Math.max(18, Math.round(h * 0.06))}px ${resolveCanvasFont('IBM Plex Sans Arabic')}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(options.standbyTitle, x + w / 2, y + h * 0.46);
        if (options.standbySubtitle) {
          ctx.fillStyle = '#D1A954';
          ctx.font = `500 ${Math.max(14, Math.round(h * 0.036))}px ${resolveCanvasFont('IBM Plex Sans Arabic')}`;
          ctx.fillText(options.standbySubtitle, x + w / 2, y + h * 0.56);
        }
      }
      ctx.restore();
      return;
    }
  }

  if (!source || source.kind === 'black') {
    if (options.standbyTitle) {
      const grad = ctx.createLinearGradient(x, y, x + w, y + h);
      grad.addColorStop(0, '#0D131A');
      grad.addColorStop(1, '#122620');
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#D1A954';
      ctx.fillRect(x + w * 0.35, y + h * 0.39, w * 0.3, 2);
      ctx.fillStyle = '#F6F4EE';
      ctx.font = `700 ${Math.max(18, Math.round(h * 0.056))}px ${resolveCanvasFont('IBM Plex Sans Arabic')}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(options.standbyTitle, x + w / 2, y + h * 0.48);
      if (options.standbySubtitle) {
        ctx.fillStyle = 'rgba(246, 244, 238, 0.72)';
        ctx.font = `500 ${Math.max(13, Math.round(h * 0.032))}px ${resolveCanvasFont('IBM Plex Sans Arabic')}`;
        ctx.fillText(options.standbySubtitle, x + w / 2, y + h * 0.57);
      }
    }
    ctx.restore();
    return;
  }

  if (source.canvasEl) {
    drawMediaFitted(ctx, source.canvasEl, x, y, w, h, options.fit || 'contain');
    ctx.restore();
    return;
  }

  if (source.videoEl && source.videoEl.readyState >= 2) {
    drawMediaFitted(ctx, source.videoEl, x, y, w, h, options.fit || 'cover');
    ctx.restore();
    return;
  }

  if (source.imageEl && source.imageEl.complete && source.imageEl.naturalWidth > 0) {
    drawMediaFitted(ctx, source.imageEl, x, y, w, h, options.fit || 'contain');
    ctx.restore();
    return;
  }

  if (source.syntheticPattern) {
    const t = options.timeSec || 0;
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#0E1F1B');
    grad.addColorStop(0.5, '#13352D');
    grad.addColorStop(1, '#0F1824');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);

    // Gentle animated light sweep so test-feed stream motion is unmistakable
    const sweepX = x + ((Math.sin(t * 1.1) + 1) / 2) * w;
    const radial = ctx.createRadialGradient(sweepX, y + h * 0.4, 10, sweepX, y + h * 0.4, w * 0.45);
    radial.addColorStop(0, 'rgba(209, 169, 84, 0.25)');
    radial.addColorStop(1, 'rgba(209, 169, 84, 0)');
    ctx.fillStyle = radial;
    ctx.fillRect(x, y, w, h);

    ctx.fillStyle = '#D1A954';
    ctx.font = `700 ${Math.max(14, Math.round(h * 0.04))}px ${resolveCanvasFont('jakarta')}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      options.lang === 'ar' ? 'بث كاميرا اختباري (محاكاة)' : 'TEST CAMERA FEED (SYNTHETIC)',
      x + w / 2,
      y + h * 0.47
    );
    ctx.fillStyle = 'rgba(246, 244, 238, 0.65)';
    ctx.font = `500 ${Math.max(12, Math.round(h * 0.028))}px 'IBM Plex Mono', monospace`;
    ctx.fillText(`CHURCHLY STUDIO · ${source.label}`, x + w / 2, y + h * 0.56);
    ctx.restore();
    return;
  }

  // Disconnected input placeholder
  const idleGrad = ctx.createLinearGradient(x, y, x, y + h);
  idleGrad.addColorStop(0, '#12161C');
  idleGrad.addColorStop(1, '#0A0D11');
  ctx.fillStyle = idleGrad;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x + 12, y + 12, Math.max(0, w - 24), Math.max(0, h - 24));

  ctx.fillStyle = 'rgba(246, 244, 238, 0.78)';
  ctx.font = `600 ${Math.max(13, Math.round(h * 0.038))}px ${resolveCanvasFont('IBM Plex Sans Arabic')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(source.label, x + w / 2, y + h * 0.46);
  ctx.fillStyle = 'rgba(209, 169, 84, 0.85)';
  ctx.font = `500 ${Math.max(11, Math.round(h * 0.026))}px ${resolveCanvasFont('IBM Plex Sans Arabic')}`;
  ctx.fillText(
    options.lang === 'ar'
      ? 'في انتظار اتصال المصدر من تبويب المصادر'
      : 'Waiting for source connection in Inputs tab',
    x + w / 2,
    y + h * 0.56
  );

  ctx.restore();
}

export function renderLogoOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  logoConfig: BroadcastLogoConfig
): void {
  if (!logoConfig.enabled || !logoConfig.imageUrl) return;
  const img = getCachedStudioImage(logoConfig.imageUrl);
  if (!img) return;

  const rect = computeLogoRect(width, height, img.naturalWidth, img.naturalHeight, logoConfig);
  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, logoConfig.opacity));
  if (logoConfig.dropShadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 4;
  }
  const radius = logoConfig.rounded ? Math.min(rect.w, rect.h) * 0.14 : 0;
  if (radius > 0) {
    drawRoundedRectPath(ctx, rect.x, rect.y, rect.w, rect.h, radius);
    ctx.clip();
  }
  ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h);
  ctx.restore();
}

export function renderLowerThirdOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  graphic: LowerThirdGraphic,
  animProgress: number,
  timeSec: number
): void {
  if (!graphic.visible || animProgress <= 0.01) return;
  if (!graphic.primaryText.trim() && !graphic.secondaryText.trim()) return;

  const scale = height / 1080;
  const maxBoxW = Math.round((width * Math.max(25, Math.min(92, graphic.maxWidthPct))) / 100);
  const padX = Math.round((graphic.paddingX + (graphic.showAccentBar ? 8 : 0)) * scale);
  const padY = Math.round(graphic.paddingY * scale);
  const primaryPx = Math.max(14, Math.round(graphic.primaryFontSize * scale));
  const secondaryPx = Math.max(11, Math.round(graphic.secondaryFontSize * scale));
  const fontStack = resolveCanvasFont(graphic.fontFamily);
  const isRtl =
    graphic.textDirection === 'rtl' ||
    (graphic.textDirection === 'auto' && hasArabicChars(`${graphic.primaryText} ${graphic.secondaryText}`));

  ctx.save();
  ctx.direction = isRtl ? 'rtl' : 'ltr';

  ctx.font = `${graphic.fontWeight} ${primaryPx}px ${fontStack}`;
  const primaryMeasure = ctx.measureText(graphic.primaryText || '').width;
  ctx.font = `500 ${secondaryPx}px ${fontStack}`;
  const secondaryMeasure = graphic.secondaryText ? ctx.measureText(graphic.secondaryText).width : 0;

  let badgeW = 0;
  const badgePx = Math.max(11, Math.round(16 * scale));
  if (graphic.badgeText.trim()) {
    ctx.font = `700 ${badgePx}px ${fontStack}`;
    badgeW = ctx.measureText(graphic.badgeText.trim()).width + Math.round(28 * scale);
  }

  const innerContentW = Math.min(
    maxBoxW - padX * 2,
    Math.max(primaryMeasure, secondaryMeasure, badgeW) + Math.round(24 * scale)
  );
  const boxW = Math.min(maxBoxW, Math.max(Math.round(240 * scale), innerContentW + padX * 2));
  const badgeH = graphic.badgeText.trim() ? Math.round(38 * scale) : 0;
  const primaryLineH = Math.round(primaryPx * 1.42);
  const secH = graphic.secondaryText.trim() ? Math.round(secondaryPx * 1.42 + 6 * scale) : 0;
  const boxH = padY * 2 + primaryLineH + secH + badgeH;

  const pos = computeLowerThirdPosition(width, height, boxW, boxH, graphic);

  // Entrance/exit motion easing
  const ease = 1 - Math.pow(1 - Math.min(1, Math.max(0, animProgress)), 3);
  let offsetX = 0;
  let offsetY = 0;
  let scaleFactor = 1;
  let alpha = ease;

  if (graphic.entranceAnimation === 'slide-up') {
    offsetY = (1 - ease) * Math.round(44 * scale);
  } else if (graphic.entranceAnimation === 'slide-in') {
    offsetX = (1 - ease) * (isRtl ? 80 : -80) * scale;
  } else if (graphic.entranceAnimation === 'scale') {
    scaleFactor = 0.88 + 0.12 * ease;
  }

  ctx.globalAlpha = alpha;
  ctx.translate(pos.x + offsetX + boxW / 2, pos.y + offsetY + boxH / 2);
  ctx.scale(scaleFactor, scaleFactor);
  ctx.translate(-boxW / 2, -boxH / 2);

  if (graphic.entranceAnimation === 'wipe') {
    ctx.beginPath();
    ctx.rect(0, 0, boxW * ease, boxH);
    ctx.clip();
  }

  if (graphic.shadowEnabled) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = Math.round(22 * scale);
    ctx.shadowOffsetY = Math.round(6 * scale);
  }

  // Container fill
  drawRoundedRectPath(ctx, 0, 0, boxW, boxH, Math.round(graphic.borderRadius * scale));
  if (graphic.backgroundType === 'gradient') {
    const rad = ((graphic.gradientAngle || 120) * Math.PI) / 180;
    const gx = Math.cos(rad) * boxW;
    const gy = Math.sin(rad) * boxH;
    const grad = ctx.createLinearGradient(0, 0, gx, gy);
    grad.addColorStop(0, graphic.backgroundColor || '#12536C');
    grad.addColorStop(1, graphic.gradientColorTo || '#176B87');
    ctx.fillStyle = grad;
  } else if (graphic.backgroundType === 'glass') {
    ctx.fillStyle = graphic.backgroundColor || '#12536C';
  } else {
    ctx.fillStyle = graphic.backgroundColor || '#12536C';
  }
  ctx.save();
  ctx.globalAlpha = alpha * Math.max(0.15, Math.min(1, graphic.backgroundOpacity));
  ctx.fill();
  ctx.restore();

  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Border
  if (graphic.borderWidth > 0) {
    ctx.strokeStyle = graphic.borderColor || graphic.accentColor;
    ctx.lineWidth = Math.max(1, graphic.borderWidth * scale);
    ctx.stroke();
  }

  // Accent bar
  if (graphic.showAccentBar) {
    ctx.save();
    drawRoundedRectPath(ctx, 0, 0, boxW, boxH, Math.round(graphic.borderRadius * scale));
    ctx.clip();
    const barThickness = Math.max(4, Math.round(6 * scale));
    let pulseAlpha = 1;
    if (graphic.continuousEffect === 'pulse-accent') {
      pulseAlpha = 0.65 + 0.35 * Math.sin(timeSec * 3.5);
    }
    ctx.globalAlpha = alpha * pulseAlpha;
    ctx.fillStyle = graphic.accentColor || '#D1A954';
    if (graphic.accentBarPosition === 'top') {
      ctx.fillRect(0, 0, boxW, barThickness);
    } else if (graphic.accentBarPosition === 'bottom') {
      ctx.fillRect(0, boxH - barThickness, boxW, barThickness);
    } else {
      const bx = isRtl ? boxW - barThickness : 0;
      ctx.fillRect(bx, 0, barThickness, boxH);
    }
    ctx.restore();
  }

  // Subtle shimmer effect
  if (graphic.continuousEffect === 'subtle-shimmer') {
    ctx.save();
    drawRoundedRectPath(ctx, 0, 0, boxW, boxH, Math.round(graphic.borderRadius * scale));
    ctx.clip();
    const shimmerPos = ((timeSec * 0.35) % 1.6) - 0.3;
    const sx = shimmerPos * boxW;
    const sGrad = ctx.createLinearGradient(sx - 40, 0, sx + 40, boxH);
    sGrad.addColorStop(0, 'rgba(255,255,255,0)');
    sGrad.addColorStop(0.5, 'rgba(255,255,255,0.09)');
    sGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sGrad;
    ctx.fillRect(0, 0, boxW, boxH);
    ctx.restore();
  }

  // Text alignment inside box
  const alignMode = graphic.textAlign;
  const textX =
    alignMode === 'center'
      ? boxW / 2
      : alignMode === 'end'
      ? isRtl
        ? padX
        : boxW - padX
      : isRtl
      ? boxW - padX
      : padX;
  ctx.textAlign = alignMode === 'center' ? 'center' : alignMode === 'end' ? (isRtl ? 'left' : 'right') : isRtl ? 'right' : 'left';
  ctx.textBaseline = 'top';

  let cursorY = padY;
  if (graphic.badgeText.trim()) {
    const bText = graphic.badgeText.trim();
    ctx.font = `700 ${badgePx}px ${fontStack}`;
    const bWidth = Math.min(boxW - padX * 2, ctx.measureText(bText).width + Math.round(24 * scale));
    const bHeight = Math.max(18, Math.round(28 * scale));
    const bx =
      alignMode === 'center'
        ? (boxW - bWidth) / 2
        : ctx.textAlign === 'right'
        ? textX - bWidth
        : textX;
    ctx.fillStyle = graphic.accentColor || '#D1A954';
    drawRoundedRectPath(ctx, bx, cursorY, bWidth, bHeight, Math.round(7 * scale));
    ctx.fill();
    ctx.fillStyle = '#0D131A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(bText, bx + bWidth / 2, cursorY + bHeight / 2 + Math.round(1 * scale));
    ctx.textBaseline = 'top';
    ctx.textAlign = alignMode === 'center' ? 'center' : alignMode === 'end' ? (isRtl ? 'left' : 'right') : isRtl ? 'right' : 'left';
    cursorY += bHeight + Math.round(10 * scale);
  }

  ctx.font = `${graphic.fontWeight} ${primaryPx}px ${fontStack}`;
  ctx.fillStyle = graphic.primaryTextColor || '#F6F4EE';
  ctx.fillText(graphic.primaryText, textX, cursorY, boxW - padX * 2);
  cursorY += primaryLineH;

  if (graphic.secondaryText.trim()) {
    ctx.font = `500 ${secondaryPx}px ${fontStack}`;
    ctx.fillStyle = graphic.secondaryTextColor || '#D5DBD7';
    ctx.fillText(graphic.secondaryText, textX, cursorY + Math.round(2 * scale), boxW - padX * 2);
  }

  ctx.restore();
}

export function renderSafeAreaGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  ctx.save();
  ctx.setLineDash([8, 6]);
  ctx.lineWidth = 1.25;

  // Action safe (93%)
  ctx.strokeStyle = 'rgba(209, 169, 84, 0.55)';
  const ax = Math.round(width * 0.035);
  const ay = Math.round(height * 0.035);
  ctx.strokeRect(ax, ay, width - ax * 2, height - ay * 2);

  // Title safe (90%)
  ctx.strokeStyle = 'rgba(75, 194, 162, 0.55)';
  const tx = Math.round(width * 0.05);
  const ty = Math.round(height * 0.05);
  ctx.strokeRect(tx, ty, width - tx * 2, height - ty * 2);

  // Subtle center crosshair
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.beginPath();
  ctx.moveTo(width / 2 - 12, height / 2);
  ctx.lineTo(width / 2 + 12, height / 2);
  ctx.moveTo(width / 2, height / 2 - 12);
  ctx.lineTo(width / 2, height / 2 + 12);
  ctx.stroke();
  ctx.restore();
}

export function renderSceneLayersToCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  config: SceneConfig,
  sources: Map<string, StudioDrawableSource>,
  options: {
    timeSec: number;
    lang?: UILanguage;
  }
): void {
  ctx.save();
  ctx.fillStyle = config.backgroundColor || '#090D12';
  ctx.fillRect(0, 0, width, height);

  const primary = sources.get(config.primarySourceId);
  const secondary = config.secondarySourceId ? sources.get(config.secondarySourceId) : undefined;

  if (config.layout === 'black_standby') {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
    return;
  }

  if (config.layout === 'poster_standby') {
    renderDrawableSource(ctx, primary, 0, 0, width, height, {
      fit: config.posterFit || 'cover',
      timeSec: options.timeSec,
      posterUrl: config.posterUrl || primary?.imageEl?.src,
      standbyTitle: config.standbyTitle,
      standbySubtitle: config.standbySubtitle,
      lang: options.lang,
    });
    ctx.restore();
    return;
  }

  if (config.layout === 'split_side_by_side') {
    const pad = Math.round(width * 0.018);
    const gap = Math.round(width * 0.015);
    const ratio = Math.max(0.35, Math.min(0.65, config.splitRatio ?? 0.5));
    const usableW = width - pad * 2 - gap;
    const leftW = Math.round(usableW * ratio);
    const rightW = usableW - leftW;
    const panelH = Math.round(height - pad * 2);
    renderDrawableSource(ctx, primary, pad, pad, leftW, panelH, {
      fit: 'cover',
      radius: 14,
      timeSec: options.timeSec,
      lang: options.lang,
    });
    renderDrawableSource(ctx, secondary || sources.get('presentation-live'), pad + leftW + gap, pad, rightW, panelH, {
      fit: 'contain',
      radius: 14,
      timeSec: options.timeSec,
      lang: options.lang,
    });
    if (config.showFrameBorder) {
      ctx.strokeStyle = 'rgba(209, 169, 84, 0.45)';
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, pad, pad, leftW, panelH, 14);
      ctx.stroke();
      drawRoundedRectPath(ctx, pad + leftW + gap, pad, rightW, panelH, 14);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Full background layer
  renderDrawableSource(ctx, primary, 0, 0, width, height, {
    fit: config.layout === 'full_presentation' ? 'contain' : 'cover',
    timeSec: options.timeSec,
    lang: options.lang,
  });

  // Optional PiP inset
  if (
    (config.layout === 'camera_pip_presentation' || config.layout === 'presentation_pip_camera') &&
    secondary
  ) {
    const pip = computePiPRect(
      width,
      height,
      config.pipCorner || 'bottom-right',
      config.pipWidthPct || 28,
      3.5
    );
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 6;
    drawRoundedRectPath(ctx, pip.x, pip.y, pip.w, pip.h, 12);
    ctx.fillStyle = '#090D12';
    ctx.fill();
    ctx.restore();

    renderDrawableSource(ctx, secondary, pip.x, pip.y, pip.w, pip.h, {
      fit: config.layout === 'camera_pip_presentation' ? 'contain' : 'cover',
      radius: 12,
      timeSec: options.timeSec,
      lang: options.lang,
    });

    if (config.showFrameBorder !== false) {
      ctx.strokeStyle = 'rgba(209, 169, 84, 0.72)';
      ctx.lineWidth = 2.5;
      drawRoundedRectPath(ctx, pip.x, pip.y, pip.w, pip.h, 12);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function compositeProgramFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  params: {
    sceneConfig: SceneConfig;
    sources: Map<string, StudioDrawableSource>;
    transition?: {
      type: StudioTransitionType;
      progress: number; // 0..1
      easing?: TransitionEasing;
      fromCanvas: HTMLCanvasElement;
    } | null;
    scratchCanvas: HTMLCanvasElement;
    logoConfig: BroadcastLogoConfig;
    lowerThird: LowerThirdGraphic;
    lowerThirdProgress: number;
    showLogoOverlay?: boolean;
    showLowerThirdOverlay?: boolean;
    fadeToBlackProgress?: number; // 0 = normal, 1 = full black
    showSafeAreaGuides?: boolean;
    timeSec: number;
    lang?: UILanguage;
  }
): void {
  const { sceneConfig, sources, transition, scratchCanvas } = params;

  if (transition && transition.progress < 1 && transition.type !== 'cut') {
    const sCtx = scratchCanvas.getContext('2d');
    if (sCtx) {
      if (scratchCanvas.width !== width || scratchCanvas.height !== height) {
        scratchCanvas.width = width;
        scratchCanvas.height = height;
      }
      renderSceneLayersToCanvas(sCtx, width, height, sceneConfig, sources, {
        timeSec: params.timeSec,
        lang: params.lang,
      });

      const eased = applyTransitionEasing(transition.progress, transition.easing || 'ease-in-out');

      ctx.save();
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, width, height);

      if (transition.type === 'fade') {
        if (eased < 0.5) {
          ctx.globalAlpha = 1 - eased * 2;
          ctx.drawImage(transition.fromCanvas, 0, 0, width, height);
        } else {
          ctx.globalAlpha = (eased - 0.5) * 2;
          ctx.drawImage(scratchCanvas, 0, 0, width, height);
        }
      } else if (transition.type === 'slide-left') {
        const shift = Math.round(width * eased);
        ctx.drawImage(transition.fromCanvas, -shift, 0, width, height);
        ctx.drawImage(scratchCanvas, width - shift, 0, width, height);
      } else if (transition.type === 'slide-right') {
        const shift = Math.round(width * eased);
        ctx.drawImage(transition.fromCanvas, shift, 0, width, height);
        ctx.drawImage(scratchCanvas, -width + shift, 0, width, height);
      } else if (
        transition.type === 'wipe-left' ||
        transition.type === 'wipe-right' ||
        transition.type === 'wipe-up' ||
        transition.type === 'wipe-down'
      ) {
        ctx.drawImage(transition.fromCanvas, 0, 0, width, height);
        const clipRect = computeWipeClipRect(width, height, eased, transition.type);
        if (clipRect.w > 0 && clipRect.h > 0) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(clipRect.x, clipRect.y, clipRect.w, clipRect.h);
          ctx.clip();
          ctx.drawImage(scratchCanvas, 0, 0, width, height);
          ctx.restore();
        }
      } else {
        // crossfade & dissolve
        ctx.globalAlpha = 1;
        ctx.drawImage(transition.fromCanvas, 0, 0, width, height);
        ctx.globalAlpha = eased;
        ctx.drawImage(scratchCanvas, 0, 0, width, height);
      }
      ctx.restore();
    }
  } else {
    renderSceneLayersToCanvas(ctx, width, height, sceneConfig, sources, {
      timeSec: params.timeSec,
      lang: params.lang,
    });
  }

  // Burn live church logo & lower third cleanly onto broadcast Program canvas (without duplicating on transitions)
  if (params.showLogoOverlay !== false) {
    renderLogoOverlay(ctx, width, height, params.logoConfig);
  }
  if (params.showLowerThirdOverlay !== false) {
    renderLowerThirdOverlay(
      ctx,
      width,
      height,
      params.lowerThird,
      params.lowerThirdProgress,
      params.timeSec
    );
  }

  // Smooth Fade-To-Black master output veil
  const ftb = Math.max(0, Math.min(1, params.fadeToBlackProgress || 0));
  if (ftb > 0.005) {
    ctx.save();
    ctx.fillStyle = `rgba(0, 0, 0, ${ftb})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }

  if (params.showSafeAreaGuides) {
    renderSafeAreaGuides(ctx, width, height);
  }
}

export function renderMultiviewSourceTile(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  sourceId: string,
  options: {
    sources: Map<string, StudioDrawableSource>;
    previewCanvas?: HTMLCanvasElement | null;
    programCanvas?: HTMLCanvasElement | null;
    timeSec: number;
    lang?: UILanguage;
  }
): void {
  ctx.save();
  ctx.fillStyle = '#070A0E';
  ctx.fillRect(0, 0, width, height);

  if (sourceId === 'program' && options.programCanvas && options.programCanvas.width > 0) {
    drawMediaFitted(ctx, options.programCanvas, 0, 0, width, height, 'contain');
    ctx.restore();
    return;
  }
  if (sourceId === 'preview' && options.previewCanvas && options.previewCanvas.width > 0) {
    drawMediaFitted(ctx, options.previewCanvas, 0, 0, width, height, 'contain');
    ctx.restore();
    return;
  }

  const src = options.sources.get(sourceId);
  renderDrawableSource(ctx, src, 0, 0, width, height, {
    fit: sourceId === 'presentation-live' || sourceId === 'screen-1' ? 'contain' : 'cover',
    timeSec: options.timeSec,
    lang: options.lang,
  });
  ctx.restore();
}
