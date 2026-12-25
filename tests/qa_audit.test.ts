import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decodeUploadedFilename } from '../src/shared/mediaUtils';
import { createHymn, deleteHymn, listHymns, toggleHymnFavorite } from '../server/hymnService';
import { getMediaFilePaths, getPptxAssetPath } from '../server/mediaService';
import { parsePptxOrPptFile } from '../server/pptxParser';
import { assertSafePublicHttpUrl } from '../server/universalHymnFinder';
import { recognizeHymnFromAudio } from '../server/audioRecognitionService';
import { getDb } from '../server/db';
import { DEFAULT_PRESENTATION_THEME } from '../src/shared/presentationThemes';
import { getTransitionAnimationSpec, resolveEffectiveTransition } from '../src/shared/slideTransitions';

test('BUG-1: listHymns({ favoriteOnly: true }) filters strictly to starred hymns', () => {
  const createdIds: number[] = [];
  try {
    const hFav = createHymn({
      title: 'QA Audit Fav Hymn',
      language: 'en',
      category: 'Worship',
      slides: [{ section_type: 'verse', label: 'V1', text_primary: 'Praise line' }],
    });
    createdIds.push(hFav.id);
    const hNormal = createHymn({
      title: 'QA Audit NonFav Hymn',
      language: 'en',
      category: 'Worship',
      slides: [{ section_type: 'verse', label: 'V1', text_primary: 'Other line' }],
    });
    createdIds.push(hNormal.id);

    toggleHymnFavorite(hFav.id);

    const favList = listHymns({ favoriteOnly: true });
    assert.ok(favList.some((h) => h.id === hFav.id), 'Starred hymn must appear in favoriteOnly query');
    assert.ok(!favList.some((h) => h.id === hNormal.id), 'Unstarred hymn must NOT appear in favoriteOnly query');
    assert.ok(favList.every((h) => h.is_favorite === 1), 'Every returned hymn must have is_favorite === 1');
  } finally {
    for (const id of createdIds) deleteHymn(id);
  }
});

test('BUG-2: decodeUploadedFilename restores Multer Latin-1 encoded Arabic & Coptic UTF-8 filenames', () => {
  const arabicName = 'ترنيمة السماء والصليب.png';
  const mojibakeArabic = Buffer.from(arabicName, 'utf8').toString('latin1');
  assert.equal(decodeUploadedFilename(mojibakeArabic), arabicName);

  const copticName = 'ⲁⲅⲓⲟⲥ_قبطي.wav';
  const mojibakeCoptic = Buffer.from(copticName, 'utf8').toString('latin1');
  assert.equal(decodeUploadedFilename(mojibakeCoptic), copticName);

  // Already decoded Unicode and plain ASCII must stay unchanged
  assert.equal(decodeUploadedFilename(arabicName), arabicName);
  assert.equal(decodeUploadedFilename('sunday_worship_slide.pptx'), 'sunday_worship_slide.pptx');
  assert.equal(decodeUploadedFilename('   '), 'untitled');
});

test('BUG-3: getPptxAssetPath handles malformed percent-encoding safely and confines media paths', () => {
  // Malformed URI components must return null cleanly without throwing URIError
  assert.equal(getPptxAssetPath('valid_key', '%ZZ_bad_uri.png'), null);
  assert.equal(getPptxAssetPath('%E0%A4%A', 'image.png'), null);
  assert.equal(getPptxAssetPath('..', '..'), null);
  assert.equal(getPptxAssetPath('some_key', '../package.json'), null);

  // Confinement check against database path traversal injection
  const db = getDb();
  const inserted = db
    .prepare(
      `INSERT INTO media_items (title, original_filename, media_type, mime_type, file_ext, file_size, file_path)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run('QA Escaped Path', 'package.json', 'image', 'image/png', '.png', 10, '../../package.json');
  const injectedId = Number(inserted.lastInsertRowid);
  try {
    assert.equal(getMediaFilePaths(injectedId), null);
  } finally {
    db.prepare('DELETE FROM media_items WHERE id = ?').run(inserted.lastInsertRowid);
  }
});

test('BUG-4: SSRF protection blocks IPv4-mapped IPv6, loopback, link-local, and metadata hosts', async () => {
  const blockedUrls = [
    'http://127.0.0.1/',
    'http://localhost/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:169.254.169.254]/',
    'http://[::ffff:7f00:1]/',
    'file:///etc/passwd',
  ];
  for (const url of blockedUrls) {
    await assert.rejects(() => assertSafePublicHttpUrl(url), /blocked|permitted|format|allowed/i, `Should reject ${url}`);
  }
});

test('BUG-5 & Transitions: forward/backward slide direction delta reverses motion entry transform', () => {
  const slide = { id: 'dir-1', itemType: 'hymn' as const, title: 'Test', body: 'Body', direction: 'ltr' as const };
  const theme = {
    ...DEFAULT_PRESENTATION_THEME,
    transitionType: 'slide-left' as const,
    fadeDurationMs: 450,
    smartMediaTransitions: false,
    randomTransitionMode: false,
    reducedMotion: false,
  };
  const effFwd = resolveEffectiveTransition({ slide, theme, navigationDelta: 1 });
  const effBwd = resolveEffectiveTransition({ slide, theme, navigationDelta: -1 });
  const fwd = getTransitionAnimationSpec(effFwd);
  const bwd = getTransitionAnimationSpec(effBwd);
  assert.equal(effFwd.type, 'slide-left');
  assert.equal(effBwd.type, 'slide-right');
  assert.notEqual(fwd.initial.x, bwd.initial.x);
});

test('Corrupted PPTX archive and malformed WAV audio fail gracefully with user-friendly messages', () => {
  const tmpFile = path.join(os.tmpdir(), `corrupt_test_${Date.now()}.pptx`);
  const assetsOut = path.join(os.tmpdir(), `corrupt_assets_${Date.now()}`);
  try {
    // ZIP magic header followed by corrupted random bytes
    fs.writeFileSync(tmpFile, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0x00, 0xde, 0xad]));
    assert.throws(
      () =>
        parsePptxOrPptFile({
          filePath: tmpFile,
          originalFilename: 'broken.pptx',
          assetsOutDir: assetsOut,
          assetUrlPrefix: '/api/media/pptx-assets/test',
        }),
      /Corrupted or invalid PowerPoint presentation archive/i
    );

    const corruptAudio = Buffer.from('NOT_A_VALID_RIFF_WAV_HEADER_1234567890');
    assert.throws(() => recognizeHymnFromAudio({ wavBuffer: corruptAudio }), /Invalid WAV|RIFF|format/i);
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    if (fs.existsSync(assetsOut)) fs.rmSync(assetsOut, { recursive: true, force: true });
  }
});
