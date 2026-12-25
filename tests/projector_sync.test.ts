import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import AdmZip from 'adm-zip';
import {
  DEFAULT_PRESENTATION_THEME,
  THEME_PRESETS,
  TRANSITION_OPTIONS,
  applyThemePreset,
  getThemePreset,
  resolveFontStyle,
} from '../src/shared/presentationThemes';
import { getDb } from '../server/db';
import { createHymn, deleteHymn, getHymnById, updateHymnSlides } from '../server/hymnService';
import { getVersesRange } from '../server/bibleService';
import { deleteMediaItem, ingestUploadedMediaFile } from '../server/mediaService';
import {
  activatePlaylistCue,
  addPlaylistCue,
  clearPreview,
  clearSecondaryOutput,
  clearServicePlaylist,
  controlLiveVideo,
  editLiveSlideText,
  editPreviewSlideText,
  getState,
  goToPreviewSlideIndex,
  loadPersistedThemeOnBoot,
  movePlaylistCue,
  presentCustomSlide,
  presentHymn,
  presentMediaItem,
  previewBibleVerses,
  previewCustomSlide,
  previewHymn,
  refreshLiveHymnIfActive,
  removePlaylistCue,
  sendPreviewLive,
  sendPreviewToSecondary,
  updateDisplayConfig,
  updatePresentationControls,
  updateSecondaryControls,
  updateVideoTelemetry,
} from '../server/presentationState';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function buildMinimalPptxBuffer(): Buffer {
  const zip = new AdmZip();
  zip.addFile(
    '[Content_Types].xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package+xml"/>
        <Default Extension="xml" ContentType="application/xml"/>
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
      <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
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
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Worship Slide 1</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
      </p:sld>`
    )
  );
  zip.addFile(
    'ppt/slides/slide2.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>شريحة عبادة ٢</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
      </p:sld>`
    )
  );
  return zip.toBuffer();
}

test('Presentation themes registry exposes 5 presets, transitions, and RTL/LTR font stacks', () => {
  assert.equal(THEME_PRESETS.length, 5);
  assert.equal(TRANSITION_OPTIONS.length, 20);

  const ids = THEME_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, [
    'elegant_dark',
    'cinematic_worship',
    'minimal_modern',
    'nature_spiritual',
    'classic_church',
  ]);

  const applied = applyThemePreset(DEFAULT_PRESENTATION_THEME, 'classic_church');
  assert.equal(applied.presetId, 'classic_church');
  assert.equal(applied.fontFamily, 'classic-serif');
  assert.equal(getThemePreset('nature_spiritual').id, 'nature_spiritual');

  assert.match(resolveFontStyle('cairo', 'rtl'), /Cairo/i);
  assert.match(resolveFontStyle('cairo', 'ltr'), /Plus Jakarta Sans/i);
  assert.match(resolveFontStyle('amiri', 'rtl'), /Amiri/i);
});

test('Live hymn editing immediately propagates to active LIVE and PREVIEW decks with monotonic syncVersion', () => {
  getDb();
  loadPersistedThemeOnBoot();
  const created = createHymn(
    {
      title: 'Test Live Hymn Sync',
      language: 'ar',
      category: 'Test',
      slides: [
        { section_type: 'verse', label: 'العدد ١', text_primary: 'السطر الأول للتجربة' },
        { section_type: 'chorus', label: 'القرار', text_primary: 'قرار التجربة' },
        { section_type: 'verse', label: 'العدد ٢', text_primary: 'العدد الثاني للتجربة' },
      ],
    },
    true
  );

  try {
    const startVer = getState().syncVersion;
    const liveState = presentHymn(created, 2, 'test');
    assert.equal(liveState.activeHymnId, created.id);
    assert.equal(liveState.slides.length, 3);
    assert.equal(liveState.currentSlideIndex, 2);
    assert.ok(liveState.syncVersion > startVer);

    // Also stage in preview to confirm both update
    previewHymn(created, 1);

    // Edit slides directly (reduce to 2 slides & modify text) -> should clamp slide index 2 -> 1
    updateHymnSlides(created.id, [
      { section_type: 'verse', label: 'العدد ١', text_primary: 'السطر المعدل مباشرة' },
      { section_type: 'chorus', label: 'القرار', text_primary: 'القرار المعدل' },
    ]);

    const updatedHymn = getHymnById(created.id)!;
    const prevVer = getState().syncVersion;
    const propagated = refreshLiveHymnIfActive(updatedHymn);
    assert.equal(propagated, true);

    const after = getState();
    assert.ok(after.syncVersion > prevVer);
    assert.equal(after.slides.length, 2);
    assert.equal(after.currentSlideIndex, 1);
    assert.equal(after.slides[0].body, 'السطر المعدل مباشرة');
    assert.equal(after.preview?.slides.length, 2);
    assert.equal(after.preview?.slides[0].body, 'السطر المعدل مباشرة');
  } finally {
    clearPreview();
    presentCustomSlide({
      title: 'Church AI Presenter',
      subtitle: 'ترنيمة وآية — عرض ذكي للكنيسة',
      body: '«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي وَنُورٌ لِسَبِيلِي»\nمزمور ١١٩ : ١٠٥',
      secondaryBody: 'Your word is a lamp to my feet, and a light for my path. — Psalm 119:105',
    });
    deleteHymn(created.id);
  }
});

test('Preview deck stays independent from LIVE until sendPreviewLive() and supports Freeze Mode', () => {
  getDb();
  presentCustomSlide({ title: 'Live Baseline', body: 'Currently on screen' });
  const liveBefore = getState();
  assert.equal(liveBefore.activeTitle, 'Live Baseline');

  const johnVerses = getVersesRange('SVD', 'JHN', 3, 16, 17);
  assert.ok(johnVerses.length >= 1);

  const afterPreview = previewBibleVerses(johnVerses, 'SVD', 1);
  assert.equal(afterPreview.activeTitle, 'Live Baseline');
  assert.ok(afterPreview.preview !== null);
  assert.equal(afterPreview.preview?.activeItemType, 'bible');
  assert.equal(afterPreview.preview?.currentSlideIndex, 0);

  if ((afterPreview.preview?.slides.length || 0) > 1) {
    const stepped = goToPreviewSlideIndex(1);
    assert.equal(stepped.preview?.currentSlideIndex, 1);
    assert.equal(stepped.activeTitle, 'Live Baseline');
  }

  // Toggle freeze screen
  const frozen = updatePresentationControls({ isFrozen: true });
  assert.equal(frozen.isFrozen, true);

  // Send preview live
  const wentLive = sendPreviewLive();
  assert.equal(wentLive.activeItemType, 'bible');
  assert.equal(wentLive.slides.length, afterPreview.preview?.slides.length);

  // Clean preview custom & unfreeze
  previewCustomSlide({ title: 'Temp Preview', body: 'Preview body' });
  assert.ok(getState().preview);
  clearPreview();
  assert.equal(getState().preview, null);
  updatePresentationControls({ isFrozen: false });
});

test('Media projection (image, video, pptx) and remote video control work cleanly', async () => {
  getDb();
  const createdIds: number[] = [];

  try {
    const imgItem = await ingestUploadedMediaFile({
      buffer: TINY_PNG,
      originalFilename: 'worship-bg.png',
      mimeType: 'image/png',
      sizeBytes: TINY_PNG.length,
    });
    createdIds.push(imgItem.id);

    const imgState = presentMediaItem(imgItem, 0, 'test');
    assert.equal(imgState.activeItemType, 'image');
    assert.equal(imgState.slides[0].itemType, 'image');
    assert.ok(imgState.slides[0].imageUrl);

    const pptxBuf = buildMinimalPptxBuffer();
    const pptxItem = await ingestUploadedMediaFile({
      buffer: pptxBuf,
      originalFilename: 'sermon-deck.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      sizeBytes: pptxBuf.length,
    });
    createdIds.push(pptxItem.id);

    const pptxState = presentMediaItem(pptxItem, 1, 'test');
    assert.equal(pptxState.activeItemType, 'pptx');
    assert.equal(pptxState.slides.length, 2);
    assert.equal(pptxState.currentSlideIndex, 1);
    assert.equal(pptxState.slides[1].itemType, 'pptx_slide');

    const vidBuf = Buffer.from('00000018667479706d703432', 'hex');
    const vidItem = await ingestUploadedMediaFile({
      buffer: vidBuf,
      originalFilename: 'sermon-intro.mp4',
      mimeType: 'video/mp4',
      sizeBytes: vidBuf.length,
    });
    createdIds.push(vidItem.id);

    const vidState = presentMediaItem(vidItem, 0, 'test');
    assert.equal(vidState.activeItemType, 'video');
    assert.equal(vidState.slides[0].itemType, 'video');
    assert.equal(vidState.videoControl.playing, true);
    const seqBefore = vidState.videoControl.commandSeq;

    const paused = controlLiveVideo({ playing: false, seekToSec: 12.5, muted: true, volume: 0.4, loop: true });
    assert.equal(paused.videoControl.playing, false);
    assert.equal(paused.videoControl.seekTargetSec, 12.5);
    assert.equal(paused.videoControl.muted, true);
    assert.equal(paused.videoControl.volume, 0.4);
    assert.equal(paused.videoControl.loop, true);
    assert.ok(paused.videoControl.commandSeq > seqBefore);

    const telemetered = updateVideoTelemetry({ currentTimeSec: 14.0, durationSec: 120.0, playing: true });
    assert.equal(telemetered.videoControl.currentTimeSec, 14.0);
    assert.equal(telemetered.videoControl.durationSec, 120.0);
    assert.equal(telemetered.videoControl.playing, true);
    assert.equal(telemetered.videoControl.seekTargetSec, undefined);
  } finally {
    for (const id of createdIds) {
      deleteMediaItem(id);
    }
  }
});

test('Service playlist cues can be added, reordered, activated in preview/live, and cleared', () => {
  getDb();
  clearServicePlaylist();

  try {
    const s1 = addPlaylistCue({
      itemType: 'custom',
      title: 'Welcome Greeting',
      customSlide: { title: 'Welcome', body: 'اهلا بكم في الكنيسة' },
    });
    assert.equal(s1.servicePlaylist.length, 1);

    const s2 = addPlaylistCue({
      itemType: 'bible',
      title: 'John 3:16',
      bibleRef: { translation: 'SVD', bookCode: 'JHN', chapter: 3, verseStart: 16, verseEnd: 16, groupSize: 1 },
    });
    assert.equal(s2.servicePlaylist.length, 2);

    const firstId = s2.servicePlaylist[0].id;
    const secondId = s2.servicePlaylist[1].id;

    const moved = movePlaylistCue(secondId, 'up');
    assert.equal(moved.servicePlaylist[0].id, secondId);
    assert.equal(moved.servicePlaylist[1].id, firstId);

    const previewed = activatePlaylistCue(firstId, 'preview');
    assert.equal(previewed.preview?.activeTitle, 'Welcome');

    const live = activatePlaylistCue(secondId, 'live');
    assert.equal(live.activeItemType, 'bible');

    const removed = removePlaylistCue(firstId);
    assert.equal(removed.servicePlaylist.length, 1);
  } finally {
    clearServicePlaylist();
    clearPreview();
    updatePresentationControls({ themePreset: 'elegant_dark', isFrozen: false, isBlackScreen: false, isBlankScreen: false });
    presentCustomSlide({
      title: 'Church AI Presenter',
      subtitle: 'ترنيمة وآية — عرض ذكي للكنيسة',
      body: '«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي وَنُورٌ لِسَبِيلِي»\nمزمور ١١٩ : ١٠٥',
      secondaryBody: 'Your word is a lamp to my feet, and a light for my path. — Psalm 119:105',
    });
  }
});

test('Audio projection, inline slide text editing, and multi-display secondary output work cleanly', async () => {
  getDb();
  const createdIds: number[] = [];

  try {
    // 1. Minimal valid RIFF/WAV header for audio upload test
    const wavHeader = Buffer.alloc(44);
    wavHeader.write('RIFF', 0);
    wavHeader.writeUInt32LE(36, 4);
    wavHeader.write('WAVE', 8);
    wavHeader.write('fmt ', 12);
    wavHeader.writeUInt32LE(16, 16);
    wavHeader.writeUInt16LE(1, 20);
    wavHeader.writeUInt16LE(1, 22);
    wavHeader.writeUInt32LE(16000, 24);
    wavHeader.writeUInt32LE(32000, 28);
    wavHeader.writeUInt16LE(2, 32);
    wavHeader.writeUInt16LE(16, 34);
    wavHeader.write('data', 36);
    wavHeader.writeUInt32LE(0, 40);

    const audItem = await ingestUploadedMediaFile({
      buffer: wavHeader,
      originalFilename: 'sanctuary-chorus.wav',
      mimeType: 'audio/wav',
      sizeBytes: wavHeader.length,
    });
    createdIds.push(audItem.id);

    const audState = presentMediaItem(audItem, 0, 'test');
    assert.equal(audState.activeItemType, 'audio');
    assert.equal(audState.slides[0].itemType, 'audio');
    assert.ok(audState.slides[0].audioUrl);

    // 2. Inline live & preview text editing
    presentCustomSlide({ title: 'Welcome', body: 'Initial Live Body' });
    previewCustomSlide({ title: 'Next Verse', body: 'Initial Preview Body' });

    const editedPreview = editPreviewSlideText(0, { body: 'Edited Preview Body' });
    assert.equal(editedPreview.preview?.slides[0].body, 'Edited Preview Body');
    assert.equal(editedPreview.slides[0].body, 'Initial Live Body');

    const editedLive = editLiveSlideText(0, { body: 'Edited Live Body', subtitle: 'Updated Subtitle' });
    assert.equal(editedLive.slides[0].body, 'Edited Live Body');
    assert.equal(editedLive.slides[0].subtitle, 'Updated Subtitle');

    // 3. Multi-display configuration & secondary channel
    const cfgState = updateDisplayConfig({ multiDisplayMode: 'independent', rememberDisplays: false });
    assert.equal(cfgState.displayConfig.multiDisplayMode, 'independent');
    assert.equal(cfgState.displayConfig.rememberDisplays, false);

    const secState = sendPreviewToSecondary();
    assert.ok(secState.secondaryOutput);
    assert.equal(secState.secondaryOutput?.slides[0].body, 'Edited Preview Body');
    assert.equal(secState.slides[0].body, 'Edited Live Body');

    const secBlack = updateSecondaryControls({ isBlackScreen: true });
    assert.equal(secBlack.secondaryOutput?.isBlackScreen, true);

    const secCleared = clearSecondaryOutput();
    assert.equal(secCleared.secondaryOutput, null);
  } finally {
    for (const id of createdIds) {
      deleteMediaItem(id);
    }
    clearSecondaryOutput();
    clearPreview();
    updateDisplayConfig({ multiDisplayMode: 'mirror', rememberDisplays: true });
    presentCustomSlide({
      title: 'Church AI Presenter',
      subtitle: 'ترنيمة وآية — عرض ذكي للكنيسة',
      body: '«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي وَنُورٌ لِسَبِيلِي»\nمزمور ١١٩ : ١٠٥',
      secondaryBody: 'Your word is a lamp to my feet, and a light for my path. — Psalm 119:105',
    });
  }
});
