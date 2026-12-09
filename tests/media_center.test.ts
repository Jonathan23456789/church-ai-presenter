import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import {
  convertSrtToVtt,
  filterMediaItems,
  formatBytes,
  formatDurationClock,
  sanitizeSvgContent,
  validateMediaUploadCandidate,
} from '../src/shared/mediaUtils';
import { parsePptxOrPptFile } from '../server/pptxParser';
import {
  addItemToPlaylist,
  createFolder,
  createPlaylist,
  deleteFolder,
  deleteMediaItem,
  deletePlaylist,
  getMediaById,
  getMediaFilePaths,
  getMediaStorageStats,
  ingestUploadedMediaFile,
  listFolders,
  listHymnLibraryAudioForMediaCenter,
  listMediaItems,
  listPlaylists,
  markMediaOpened,
  moveMediaItemsToFolder,
  renameFolder,
  toggleMediaFavorite,
  updateMediaItem,
  updateMediaPlaybackProgress,
} from '../server/mediaService';
import type { MediaItem } from '../src/shared/types';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function buildTinyWavBuffer(): Buffer {
  const numSamples = 1600;
  const buf = Buffer.alloc(44 + numSamples);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + numSamples, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(8000, 24);
  buf.writeUInt32LE(8000, 28);
  buf.writeUInt16LE(1, 32);
  buf.writeUInt16LE(8, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(numSamples, 40);
  buf.fill(128, 44);
  return buf;
}

function buildValidTestPptxBuffer(): Buffer {
  const zip = new AdmZip();

  zip.addFile(
    '[Content_Types].xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
        <Default Extension="png" ContentType="image/png"/>
        <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
        <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
        <Override PartName="/ppt/slides/slide2.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
      </Types>`
    )
  );

  zip.addFile(
    '_rels/.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
      </Relationships>`
    )
  );

  zip.addFile(
    'ppt/presentation.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                      xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:sldIdLst>
          <p:sldId id="256" r:id="rId1"/>
          <p:sldId id="257" r:id="rId2"/>
        </p:sldIdLst>
        <p:sldSz cx="12192000" cy="6858000"/>
      </p:presentation>`
    )
  );

  zip.addFile(
    'ppt/_rels/presentation.xml.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
        <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
      </Relationships>`
    )
  );

  zip.addFile(
    'ppt/slides/slide1.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld>
          <p:bg><p:bgPr><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></p:bgPr></p:bg>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
              <p:spPr><a:xfrm><a:off x="609600" y="609600"/><a:ext cx="10972800" cy="1200000"/></a:xfrm></p:spPr>
              <p:txBody>
                <a:p><a:pPr algn="ctr" rtl="1"/><a:r><a:rPr sz="4400" b="1"><a:solidFill><a:srgbClr val="D4A853"/></a:solidFill></a:rPr><a:t>عظة الأحد — المحبة الإلهية</a:t></a:r></a:p>
              </p:txBody>
            </p:sp>
            <p:pic>
              <p:nvPicPr><p:cNvPr id="3" name="Logo"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
              <p:blipFill><a:blip r:embed="rIdImg1"/></p:blipFill>
              <p:spPr><a:xfrm><a:off x="5000000" y="2600000"/><a:ext cx="1800000" cy="1800000"/></a:xfrm></p:spPr>
            </p:pic>
          </p:spTree>
        </p:cSld>
      </p:sld>`
    )
  );

  zip.addFile(
    'ppt/slides/_rels/slide1.xml.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
        <Relationship Id="rIdNotes1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
      </Relationships>`
    )
  );

  zip.addFile(
    'ppt/notesSlides/notesSlide1.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
               xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>قراءة يوحنا ٣:١٦ قبل الترنيمة</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
      </p:notes>`
    )
  );

  zip.addFile(
    'ppt/slides/slide2.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
             xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
        <p:cSld>
          <p:spTree>
            <p:sp>
              <p:nvSpPr><p:cNvPr id="2" name="Content"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
              <p:spPr><a:xfrm><a:off x="609600" y="900000"/><a:ext cx="10972800" cy="2400000"/></a:xfrm></p:spPr>
              <p:txBody>
                <a:p><a:r><a:rPr sz="3200"/><a:t>Worship Service Slide Two — Amazing Grace</a:t></a:r></a:p>
              </p:txBody>
            </p:sp>
          </p:spTree>
        </p:cSld>
      </p:sld>`
    )
  );

  zip.addFile('ppt/media/image1.png', TINY_PNG);
  return zip.toBuffer();
}

test('MediaUtils validates allowed formats, rejects unsafe/empty/oversized files, sanitizes SVG, and converts SRT->VTT', () => {
  const c1 = validateMediaUploadCandidate({ filename: 'sermon.pptx', sizeBytes: 4096 });
  assert.equal(c1.ok, true);
  const c2 = validateMediaUploadCandidate({ filename: 'banner.png', sizeBytes: 1024 });
  assert.equal(c2.ok && c2.mediaType, 'image');
  const c3 = validateMediaUploadCandidate({ filename: 'clip.mp4', sizeBytes: 2048 });
  assert.equal(c3.ok && c3.mediaType, 'video');
  const c4 = validateMediaUploadCandidate({ filename: 'choir.flac', sizeBytes: 2048 });
  assert.equal(c4.ok && c4.mediaType, 'audio');

  assert.equal(validateMediaUploadCandidate({ filename: 'malware.exe', sizeBytes: 1024 }).ok, false);
  assert.equal(validateMediaUploadCandidate({ filename: 'empty.png', sizeBytes: 0 }).ok, false);
  assert.equal(validateMediaUploadCandidate({ filename: 'huge.mp4', sizeBytes: 600 * 1024 * 1024 }).ok, false);

  const dirtySvg = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><rect width="10" height="10" onclick="xss()"/><a href="javascript:alert(1)">x</a></svg>`;
  const cleanSvg = sanitizeSvgContent(dirtySvg);
  assert.ok(!cleanSvg.includes('<script'));
  assert.ok(!cleanSvg.includes('onload='));
  assert.ok(!cleanSvg.includes('onclick='));
  assert.ok(!cleanSvg.includes('javascript:'));
  assert.ok(cleanSvg.includes('<rect'));

  const vtt = convertSrtToVtt('1\r\n00:00:01,500 --> 00:00:04,250\r\nهللويا للرب\r\n');
  assert.ok(vtt.startsWith('WEBVTT'));
  assert.ok(vtt.includes('00:00:01.500 --> 00:00:04.250'));
  assert.ok(vtt.includes('هللويا للرب'));

  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatDurationClock(125), '2:05');
});

test('filterMediaItems filters accurately across title, tags, PPTX slide text, folders, sizes, and favorites', () => {
  const sample: MediaItem[] = [
    {
      id: 1,
      title: 'Sunday Worship Deck',
      original_filename: 'worship.pptx',
      media_type: 'presentation',
      mime_type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      file_ext: '.pptx',
      file_size: 2 * 1024 * 1024,
      folder_id: 10,
      category: 'Sermons',
      tags: ['sunday', 'grace'],
      description: 'Main deck',
      duration_ms: 0,
      width: 960,
      height: 540,
      slide_count: 1,
      last_position_sec: 0,
      is_favorite: 1,
      use_count: 2,
      last_opened_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      stream_url: '/api/media/1/stream',
      playable_url: '/api/media/1/stream',
      download_url: '/api/media/1/download',
      thumbnail_url: null,
      cover_url: null,
      subtitle_url: null,
      pptx_deck: {
        format: 'pptx',
        widthPt: 960,
        heightPt: 540,
        slideCount: 1,
        warnings: [],
        slides: [
          {
            slideNumber: 1,
            title: 'Slide 1',
            backgroundColor: '#0F172A',
            plainText: 'For God so loved the world John 3:16',
            notesText: '',
            elements: [],
          },
        ],
      },
    },
    {
      id: 2,
      title: 'Cross Wallpaper',
      original_filename: 'cross.png',
      media_type: 'image',
      mime_type: 'image/png',
      file_ext: '.png',
      file_size: 500 * 1024,
      folder_id: null,
      category: 'Backgrounds',
      tags: ['cross'],
      description: '',
      duration_ms: 0,
      width: 1920,
      height: 1080,
      slide_count: 0,
      last_position_sec: 0,
      is_favorite: 0,
      use_count: 0,
      last_opened_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      stream_url: '/api/media/2/stream',
      playable_url: '/api/media/2/stream',
      download_url: '/api/media/2/download',
      thumbnail_url: '/api/media/2/stream',
      cover_url: null,
      subtitle_url: null,
    },
  ];

  const bySlideText = filterMediaItems(sample, {
    q: 'John 3:16',
    mediaType: 'all',
    folderId: 'all',
    favoriteOnly: false,
    recentOnly: false,
    dateRange: 'all',
    sizeRange: 'all',
    sort: 'newest',
  });
  assert.equal(bySlideText.length, 1);
  assert.equal(bySlideText[0].id, 1);

  const smallUnfiled = filterMediaItems(sample, {
    q: '',
    mediaType: 'all',
    folderId: 'unfiled',
    favoriteOnly: false,
    recentOnly: false,
    dateRange: 'all',
    sizeRange: 'small',
    sort: 'name',
  });
  assert.equal(smallUnfiled.length, 1);
  assert.equal(smallUnfiled[0].id, 2);
});

test('PPTX parser extracts Arabic/English text, speaker notes, background colors, and embedded images', () => {
  const tmpPptx = path.join(os.tmpdir(), `test_deck_${Date.now()}.pptx`);
  const assetDir = path.join(os.tmpdir(), `test_pptx_assets_${Date.now()}`);
  fs.writeFileSync(tmpPptx, buildValidTestPptxBuffer());

  try {
    const deck = parsePptxOrPptFile({
      filePath: tmpPptx,
      originalFilename: 'test_deck.pptx',
      assetsOutDir: assetDir,
      assetUrlPrefix: '/api/media/pptx-asset/asset_test',
    });
    assert.equal(deck.format, 'pptx');
    assert.equal(deck.slideCount, 2);
    assert.equal(deck.slides[0].backgroundColor.toLowerCase(), '#0f172a');
    assert.ok(deck.slides[0].plainText.includes('عظة الأحد'));
    assert.ok(deck.slides[0].notesText.includes('يوحنا ٣:١٦'));
    assert.ok(deck.slides[0].elements.some((el) => el.kind === 'image' && el.imageUrl?.includes('image1.png')));
    assert.ok(deck.slides[1].plainText.includes('Amazing Grace'));
    assert.equal(fs.existsSync(path.join(assetDir, 'image1.png')), true);
  } finally {
    if (fs.existsSync(tmpPptx)) fs.unlinkSync(tmpPptx);
    fs.rmSync(assetDir, { recursive: true, force: true });
  }
});

test('MediaService full lifecycle: upload PPTX/PNG/SVG/WAV, folders, move, metadata edit, progress, playlists, stats, corrupt rejection, delete', async () => {
  const createdIds: number[] = [];
  let folderId: number | null = null;
  let playlistId: number | null = null;

  try {
    const corruptBuf = Buffer.from('not a zip file');
    await assert.rejects(() =>
      ingestUploadedMediaFile({
        buffer: corruptBuf,
        originalFilename: 'corrupt.pptx',
        sizeBytes: corruptBuf.length,
      })
    );

    const pptxBuf = buildValidTestPptxBuffer();
    const pptxItem = await ingestUploadedMediaFile({
      buffer: pptxBuf,
      originalFilename: 'sermon_test.pptx',
      sizeBytes: pptxBuf.length,
      category: 'Sermons',
      tags: ['sunday', 'love'],
    });
    createdIds.push(pptxItem.id);
    assert.equal(pptxItem.media_type, 'presentation');
    assert.equal(pptxItem.slide_count, 2);

    const pngItem = await ingestUploadedMediaFile({
      buffer: TINY_PNG,
      originalFilename: 'cross_test.png',
      sizeBytes: TINY_PNG.length,
    });
    createdIds.push(pngItem.id);
    assert.equal(pngItem.media_type, 'image');
    assert.equal(pngItem.width, 1);
    assert.equal(pngItem.height, 1);

    const rawSvg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><script>alert(1)</script><circle cx="50" cy="50" r="40"/></svg>');
    const svgItem = await ingestUploadedMediaFile({
      buffer: rawSvg,
      originalFilename: 'emblem_test.svg',
      sizeBytes: rawSvg.length,
    });
    createdIds.push(svgItem.id);
    const svgDiskInfo = getMediaFilePaths(svgItem.id);
    assert.ok(svgDiskInfo);
    assert.ok(!fs.readFileSync(svgDiskInfo.absOriginalPath, 'utf8').includes('<script'));

    const wavBuf = buildTinyWavBuffer();
    const wavItem = await ingestUploadedMediaFile({
      buffer: wavBuf,
      originalFilename: 'worship_chord_test.wav',
      sizeBytes: wavBuf.length,
    });
    createdIds.push(wavItem.id);
    assert.equal(wavItem.media_type, 'audio');

    const pptxPathInfo = getMediaFilePaths(pptxItem.id);
    assert.ok(pptxPathInfo);
    assert.equal(Buffer.compare(fs.readFileSync(pptxPathInfo.absOriginalPath), pptxBuf), 0);

    const folder = createFolder('خدمة الشباب Test');
    folderId = folder.id;
    const renamed = renameFolder(folder.id, 'خدمة الشباب المحدثة');
    assert.equal(renamed.name, 'خدمة الشباب المحدثة');

    moveMediaItemsToFolder([pptxItem.id, pngItem.id], folder.id);
    const allFolders = listFolders();
    const matchedFolder = allFolders.find((f) => f.id === folder.id);
    assert.equal(matchedFolder?.item_count, 2);

    const edited = updateMediaItem(pngItem.id, {
      title: 'خلفية الصليب الذهبي',
      tags: ['صليب', 'عيد'],
      description: 'خلفية للعرض',
    });
    assert.equal(edited.title, 'خلفية الصليب الذهبي');
    assert.deepEqual(edited.tags, ['صليب', 'عيد']);

    toggleMediaFavorite(pptxItem.id);
    markMediaOpened(pptxItem.id);
    updateMediaPlaybackProgress(wavItem.id, 12.5, 20000);
    const reloadedWav = getMediaById(wavItem.id);
    assert.equal(reloadedWav?.last_position_sec, 12.5);

    const hymnAudioList = listHymnLibraryAudioForMediaCenter();
    const pl = createPlaylist('قائمة تسبيح Test', 'audio');
    playlistId = pl.id;
    addItemToPlaylist(pl.id, { mediaId: wavItem.id });
    if (hymnAudioList[0]) {
      addItemToPlaylist(pl.id, { hymnAudioTrackId: hymnAudioList[0].id });
    }
    const playlists = listPlaylists();
    const createdPl = playlists.find((p) => p.id === pl.id);
    assert.ok(createdPl && createdPl.items.length >= 1);

    const stats = getMediaStorageStats();
    assert.ok(stats.totalFiles >= 4);
    assert.ok(stats.favoritesCount >= 1);
    const foundBySlideText = listMediaItems({
      q: 'المحبة الإلهية',
      mediaType: 'all',
      folderId: 'all',
      favoriteOnly: false,
      recentOnly: false,
      dateRange: 'all',
      sizeRange: 'all',
      sort: 'newest',
    });
    assert.ok(foundBySlideText.some((m) => m.id === pptxItem.id));

    const foundByNotes = listMediaItems({
      q: 'يوحنا',
      mediaType: 'all',
      folderId: 'all',
      favoriteOnly: false,
      recentOnly: false,
      dateRange: 'all',
      sizeRange: 'all',
      sort: 'newest',
    });
    assert.ok(foundByNotes.some((m) => m.id === pptxItem.id));
  } finally {
    if (playlistId !== null) deletePlaylist(playlistId);
    for (const id of createdIds) {
      try {
        deleteMediaItem(id);
      } catch {
        // ignore
      }
    }
    if (folderId !== null) deleteFolder(folderId);
  }
});
