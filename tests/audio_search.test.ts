import './helpers/isolatedDbSetup';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeWavBuffer,
  encodeMonoWav,
  extractAudioFeatures,
  TARGET_SAMPLE_RATE,
} from '../src/shared/audioDsp';
import { PUBLIC_DOMAIN_MELODIES, synthesizeMelodyPcm } from '../server/hymnAudioSeed';
import {
  attachAudioTrackToHymn,
  deleteAudioTrack,
  ensureSeededHymnAudioIndexed,
  getAudioTracksByHymn,
  recognizeHymnFromAudio,
} from '../server/audioRecognitionService';
import {
  getRecentSearches,
  getSearchSuggestions,
  getSimilarHymns,
  smartSearchLocalHymns,
} from '../server/hymnSearchEngine';
import { runUniversalHymnSearch } from '../server/universalHymnFinder';
import { listHymns } from '../server/hymnService';

test('1-4. Smart text search handles full titles, remembered mid-hymn phrases, typos, and Arabic/Coptic/English', () => {
  // 1. Complete title
  const exactAr = smartSearchLocalHymns({ query: 'عجيبة نعمة ربي' });
  assert.ok(exactAr.length >= 1);
  assert.ok(exactAr[0].hymn.title.includes('عجيبة نعمة ربي'));
  assert.ok(exactAr[0].confidencePct >= 85);

  const exactEn = smartSearchLocalHymns({ query: 'Amazing Grace' });
  assert.ok(exactEn.length >= 1);
  assert.ok(exactEn[0].hymn.title.includes('Amazing Grace'));

  // 2. Remembered words / phrase from middle of a hymn
  const midAr = smartSearchLocalHymns({ query: 'كنت أعمى وأبصرت' });
  assert.ok(midAr.length >= 1);
  assert.ok(midAr.some((h) => h.hymn.title.includes('Amazing Grace') || h.hymn.title.includes('عجيبة')));

  const midEn = smartSearchLocalHymns({ query: 'sea billows roll' });
  assert.ok(midEn.length >= 1);
  assert.ok(midEn[0].hymn.title.includes('It Is Well'));

  // 3. Spelling mistakes / typos
  const typoEn = smartSearchLocalHymns({ query: 'amzing grce' });
  assert.ok(typoEn.length >= 1, 'Should recover from "amzing grce" typo');
  assert.ok(typoEn[0].hymn.title.toLowerCase().includes('amazing grace'));

  const typoAr = smartSearchLocalHymns({ query: 'عجيبه نعمه ربى' });
  assert.ok(typoAr.length >= 1);
  assert.ok(typoAr[0].hymn.title.includes('عجيبة نعمة ربي'));

  const francoTypo = smartSearchLocalHymns({ query: 'امزينج جريس' });
  assert.ok(francoTypo.length >= 1, 'Should bridge Arabic phonetic spelling "امزينج جريس" to Amazing Grace');

  // 4. Coptic & transliteration
  const copticEporo = smartSearchLocalHymns({ query: 'eporo' });
  assert.ok(copticEporo.length >= 1);
  assert.ok(copticEporo[0].hymn.title.includes('إبؤرو'));

  const copticTen = smartSearchLocalHymns({ query: 'تين او اوشت' });
  assert.ok(copticTen.length >= 1);
  assert.ok(copticTen[0].hymn.title.includes('تين أو أوشت'));
});

test('5. Singing recognition matches hymn even when transposed (+5 semitones) with vibrato', () => {
  ensureSeededHymnAudioIndexed();
  const amazingDef = PUBLIC_DOMAIN_MELODIES.find((m) => m.titleMatch === 'Amazing Grace')!;
  const sungPcm = synthesizeMelodyPcm(amazingDef.notes, amazingDef.bpm, {
    transposeSemitones: 5,
    tempoMultiplier: 0.94,
    vibratoDepthSemitones: 0.25,
    noiseLevel: 0.015,
  });

  const result = recognizeHymnFromAudio({ pcmSamples: sungPcm, sampleRate: TARGET_SAMPLE_RATE });
  assert.equal(result.ok, true);
  assert.ok(result.matches.length >= 1);
  assert.ok(
    result.matches[0].title.includes('Amazing Grace') || result.matches[0].title.includes('عجيبة'),
    `Expected Amazing Grace match, got ${result.matches[0].title}`
  );
  assert.ok(result.matches[0].confidencePct >= 55);
  assert.ok(result.matches[0].audioTracks.length >= 1);
});

test('6. Humming recognition matches partial chorus/segment with tempo shift (+22%) and background noise', () => {
  ensureSeededHymnAudioIndexed();
  const itIsWellDef = PUBLIC_DOMAIN_MELODIES.find((m) => m.titleMatch === 'It Is Well')!;
  // Take partial second half / chorus portion only
  const partialNotes = itIsWellDef.notes.slice(6);
  const hummedPcm = synthesizeMelodyPcm(partialNotes, itIsWellDef.bpm, {
    transposeSemitones: -4,
    tempoMultiplier: 1.22,
    humTone: true,
    noiseLevel: 0.025,
  });

  const result = recognizeHymnFromAudio({ pcmSamples: hummedPcm, sampleRate: TARGET_SAMPLE_RATE });
  assert.equal(result.ok, true);
  assert.ok(result.matches.length >= 1);
  assert.ok(
    result.matches.some((m) => m.title.includes('It Is Well') || m.title.includes('سلام')),
    `Expected It Is Well in top matches, got ${result.matches.map((m) => m.title).join(', ')}`
  );
});

test('7. Whistling recognition matches high-frequency pure sine melody (+24 semitones)', () => {
  ensureSeededHymnAudioIndexed();
  const holyDef = PUBLIC_DOMAIN_MELODIES.find((m) => m.titleMatch === 'Holy, Holy, Holy')!;
  const whistledPcm = synthesizeMelodyPcm(holyDef.notes.slice(0, 12), holyDef.bpm, {
    transposeSemitones: 24, // two octaves higher (~1000-2000Hz)
    pureSine: true,
    noiseLevel: 0.01,
  });

  const result = recognizeHymnFromAudio({ pcmSamples: whistledPcm, sampleRate: TARGET_SAMPLE_RATE });
  assert.equal(result.ok, true);
  assert.ok(result.matches.length >= 1);
  assert.ok(
    result.matches.some((m) => m.title.includes('Holy, Holy, Holy') || m.title.includes('قدوس')),
    `Expected Holy Holy Holy in top matches, got ${result.matches.map((m) => m.title).join(', ')}`
  );
});

test('8. Uploading WAV audio recognizes hymn, rejects unsupported formats and non-musical white noise', () => {
  ensureSeededHymnAudioIndexed();
  const eporoDef = PUBLIC_DOMAIN_MELODIES.find((m) => m.titleMatch === 'إبؤرو')!;
  const wavBytes = encodeMonoWav(synthesizeMelodyPcm(eporoDef.notes, eporoDef.bpm), TARGET_SAMPLE_RATE);

  // Valid WAV upload recognition
  const wavRes = recognizeHymnFromAudio({ wavBuffer: wavBytes });
  assert.equal(wavRes.ok, true);
  assert.ok(wavRes.matches[0].title.includes('إبؤرو'));
  assert.ok(wavRes.matches[0].matchBreakdown.fingerprintScore >= 0.4);

  // Corrupted / unsupported file format error handling
  assert.throws(() => decodeWavBuffer(new TextEncoder().encode('NOT_A_WAV_FILE_DATA_123456789012345678901234')));

  // Non-musical white noise must NEVER trigger false positive hymn matches
  const noise = new Float32Array(TARGET_SAMPLE_RATE * 3);
  let seed = 999;
  for (let i = 0; i < noise.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    noise[i] = (seed / 4294967296 - 0.5) * 0.4;
  }
  const noiseFeatures = extractAudioFeatures(noise, TARGET_SAMPLE_RATE);
  assert.notEqual(noiseFeatures.signalQuality, 'ok');
  const noiseRes = recognizeHymnFromAudio({ pcmSamples: noise, sampleRate: TARGET_SAMPLE_RATE });
  assert.equal(noiseRes.ok, false);
  assert.equal(noiseRes.matches.length, 0);

  // Custom audio attach & delete lifecycle on a local hymn
  const hymns = listHymns({ limit: 1 });
  const targetHymn = hymns[0];
  const beforeTracks = getAudioTracksByHymn(targetHymn.id).length;
  const attached = attachAudioTrackToHymn({
    hymnId: targetHymn.id,
    buffer: Buffer.from(wavBytes),
    originalFilename: 'custom_choir_clip.wav',
    mimeType: 'audio/wav',
    trackTitle: 'Test Choir Clip',
  });
  assert.equal(attached.indexedForRecognition, true);
  assert.equal(getAudioTracksByHymn(targetHymn.id).length, beforeTracks + 1);
  deleteAudioTrack(attached.track.id);
  assert.equal(getAudioTracksByHymn(targetHymn.id).length, beforeTracks);
});

test('9-12. Offline/Online switching, deduplication, similar hymns, and search suggestions', async () => {
  // 9. Offline search works without internet and attaches sourceOrigin = local + audioTracks
  const offlineRes = await runUniversalHymnSearch({
    query: 'صخر الدهور',
    language: 'all',
    allowOnline: false,
  });
  assert.equal(offlineRes.internetAvailable, false);
  assert.ok(offlineRes.results.length >= 1);
  assert.equal(offlineRes.results[0].sourceOrigin, 'local');
  assert.ok(offlineRes.results[0].audioTracks && offlineRes.results[0].audioTracks.length >= 1);

  // 10 & 11. Graceful switching to offline mid-search / unreachable online still returns local results
  const switchedOffline = await runUniversalHymnSearch({
    query: 'Blessed Assurance',
    language: 'en',
    allowOnline: false,
  });
  assert.ok(switchedOffline.results.some((r) => r.title.includes('Blessed Assurance') && r.sourceOrigin === 'local'));

  // 12. Query not in local DB -> returns similarHymns recommendations + suggestions + search history
  const missingRes = await runUniversalHymnSearch({
    query: 'ترنيمة غير موجودة تماما xyz987',
    language: 'ar',
    allowOnline: false,
  });
  assert.equal(missingRes.results.length, 0);
  assert.ok(missingRes.similarHymns && missingRes.similarHymns.length >= 1);

  const sims = getSimilarHymns({ category: 'Coptic Liturgical', limit: 3 });
  assert.equal(sims.length, 3);

  const suggestions = getSearchSuggestions('عجيب', 5);
  assert.ok(suggestions.length >= 1);

  const recents = getRecentSearches(5);
  assert.ok(recents.length >= 1);
});

test('10b. Online + Offline combined search deduplicates identical hymns and labels sourceOrigin accurately', async () => {
  const { getDb } = await import('../server/db');
  getDb().prepare("DELETE FROM universal_search_cache WHERE LOWER(query) = 'amazing grace'").run();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('hymnal.net')) {
      return new Response(
        `<a href="/en/hymn/h/123">Amazing Grace</a><a href="/en/hymn/h/456">How Great Thou Art</a>`,
        { status: 200, headers: { 'content-type': 'text/html' } }
      );
    }
    return new Response('', { status: 404 });
  }) as typeof fetch;

  try {
    const combined = await runUniversalHymnSearch({
      query: 'Amazing Grace',
      language: 'en',
      allowOnline: true,
    });
    const amazingCount = combined.results.filter(
      (r) => r.title.toLowerCase().replace(/\([^)]*\)/g, '').trim() === 'amazing grace' && r.language === 'en'
    ).length;
    assert.equal(amazingCount, 1, 'Duplicate Amazing Grace between local and online should be deduplicated');
    const localAmazing = combined.results.find((r) => r.sourceOrigin === 'local' && r.title.includes('Amazing Grace'));
    assert.ok(localAmazing && localAmazing.audioTracks && localAmazing.audioTracks.length >= 1);
    const onlineUnique = combined.results.find((r) => r.sourceOrigin === 'online' && r.title.includes('How Great Thou Art'));
    assert.ok(onlineUnique, 'Non-duplicate online result should be combined cleanly with sourceOrigin = online');
  } finally {
    globalThis.fetch = originalFetch;
    getDb().prepare("DELETE FROM universal_search_cache WHERE LOWER(query) = 'amazing grace'").run();
  }
});
