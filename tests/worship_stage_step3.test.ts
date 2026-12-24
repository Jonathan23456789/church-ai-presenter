import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, reopenDb } from '../server/db';
import {
  addHymnToCollection,
  createHymn,
  createHymnCollection,
  deleteHymnCollection,
  listHymnCollections,
  removeHymnFromCollection,
  reorderHymnCollectionItems,
  toggleHymnFavorite,
  updateHymn,
  updateHymnCollection,
  updateHymnSlides,
} from '../server/hymnService';
import {
  createWorshipSet,
  deleteHymnChordSheet,
  deleteWorshipSet,
  getHymnChordSheet,
  getWorshipSetById,
  listHymnIdsWithChordSheets,
  listWorshipSets,
  reorderWorshipSetItems,
  updateWorshipSet,
  upsertHymnChordSheet,
} from '../server/worshipService';
import {
  activateWorshipSet,
  buildHymnSlides,
  clearServicePlaylist,
  getProjectorSafeState,
  getState,
  navigateSlide,
  presentHymn,
  queueWorshipSetToService,
  setMusicianStageCueMode,
  stepWorshipSet,
} from '../server/presentationState';
import {
  detectChordProInLyrics,
  extractNextWordsPreview,
  parseChordProLine,
  parseChordProSheet,
  stripChordProTags,
  validateChordPro,
} from '../src/shared/chordProUtils';

test('Step 3: Hymn Editor, Collections, Chord Sheets, Musician Stage & Worship Sets (#15,#16,#18,#19,#20)', async (t) => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-step3-'));
  const isolatedDbPath = path.join(tmpDir, 'step3_isolated.db');
  process.env.CHURCHLY_DB_PATH = isolatedDbPath;
  const db = reopenDb();

  t.after(() => {
    clearServicePlaylist();
    closeDb();
    if (prevDbPath === undefined) {
      delete process.env.CHURCHLY_DB_PATH;
    } else {
      process.env.CHURCHLY_DB_PATH = prevDbPath;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  await t.test('#15 Hymn Composer & Editor preserves audio tracks & collections and strips chord tags from slides', () => {
    const hymn = createHymn({
      title: 'أعظمك يا إلهي',
      title_en: 'I Exalt You My God',
      language: 'bilingual',
      category: 'Praise',
      author: 'Local Choir',
      source: 'Church Archive',
      license: 'Church Licensed',
      slides: [
        {
          section_type: 'verse',
          label: 'العدد ١',
          text_primary: '[Am]أعظمك يا [G]إلهي كل يوم',
          text_secondary: '[C]I will exalt You [G]my King',
        },
        {
          section_type: 'chorus',
          label: 'القرار',
          text_primary: 'هللويا للمسيح الفادي الحبيب\nنسبح اسمك إلى الأبد',
          text_secondary: 'Hallelujah to Christ our Savior',
        },
      ],
    });

    assert.equal(hymn.slides?.length, 2);
    assert.equal(hymn.slides?.[0].text_primary.includes('[Am]'), false, 'Slide primary text strips [Am]');
    assert.equal(hymn.slides?.[0].text_secondary?.includes('[C]'), false, 'Slide secondary text strips [C]');
    assert.ok(hymn.slides?.[0].text_primary.includes('أعظمك يا إلهي'));

    // Attach mock audio track & collection link before editing
    db.prepare(
      `INSERT INTO hymn_audio_tracks (hymn_id, title, file_path, mime_type, source_type, license, duration_ms, sample_rate, language)
       VALUES (?, 'Rehearsal Piano', 'mock/piano.wav', 'audio/wav', 'uploaded_audio', 'Church Owned', 60000, 44100, 'ar')`
    ).run(hymn.id);
    const col = createHymnCollection('Worship Morning', 'Sunday morning set');
    addHymnToCollection(col.id, hymn.id);

    const edited = updateHymn(hymn.id, {
      title: 'أعظمك يا إلهي الملك',
      title_en: 'I Exalt You My God and King',
      language: 'bilingual',
      category: 'Worship',
      author: 'Local Choir',
      source: 'Church Archive',
      license: 'Church Licensed',
      slides: [
        {
          section_type: 'verse',
          label: 'العدد ١',
          text_primary: 'أعظمك يا إلهي الملك كل يوم',
          text_secondary: 'I will exalt You my God and King',
        },
        {
          section_type: 'chorus',
          label: 'القرار',
          text_primary: 'هللويا للمسيح الفادي الحبيب\nنسبح اسمك إلى الأبد',
          text_secondary: 'Hallelujah to Christ our Savior',
        },
      ],
    });

    assert.equal(edited.title, 'أعظمك يا إلهي الملك');

    const slidesUpdated = updateHymnSlides(hymn.id, [
      ...(edited.slides || []).map((s) => ({
        section_type: s.section_type,
        label: s.label,
        text_primary: s.text_primary,
        text_secondary: s.text_secondary,
      })),
      {
        section_type: 'bridge',
        label: 'جسر',
        text_primary: 'قدوس قدوس قدوس رب الجنود',
        text_secondary: 'Holy, holy, holy is the Lord',
      },
    ]);
    assert.equal(slidesUpdated.slides?.length, 3);

    const trackCount = db
      .prepare('SELECT COUNT(*) AS cnt FROM hymn_audio_tracks WHERE hymn_id = ?')
      .get(hymn.id) as { cnt: number };
    assert.equal(trackCount.cnt, 1, 'Editing hymn/slides must preserve linked audio tracks');

    const colCheck = listHymnCollections().find((c) => c.id === col.id);
    assert.ok(colCheck?.hymnIds.includes(hymn.id), 'Editing hymn/slides must preserve collection membership');
    deleteHymnCollection(col.id);
  });

  await t.test('#16 Hymn Collections full CRUD + reorder + preserves independent favorites', () => {
    const h1 = createHymn({
      title: 'ترنيمة البداية',
      language: 'ar',
      slides: [{ section_type: 'verse', label: '١', text_primary: 'سبحوا الرب في قدسه' }],
    });
    const h2 = createHymn({
      title: 'How Great Is Our God',
      language: 'en',
      slides: [{ section_type: 'verse', label: 'V1', text_primary: 'The splendor of the King clothed in majesty' }],
    });

    const favRes = toggleHymnFavorite(h1.id);
    assert.equal(favRes.is_favorite, 1);

    const col = createHymnCollection('ترانيم الصليب', 'Good Friday & Communion');
    assert.equal(col.hymnIds.length, 0);

    addHymnToCollection(col.id, h1.id);
    const afterAdd2 = addHymnToCollection(col.id, h2.id) as { hymnIds: number[] };
    assert.deepEqual(afterAdd2.hymnIds, [h1.id, h2.id]);

    const renamed = updateHymnCollection(col.id, 'مجموعة العشاء الرباني', 'Communion hymns');
    assert.equal(renamed.name, 'مجموعة العشاء الرباني');

    const reordered = reorderHymnCollectionItems(col.id, [h2.id, h1.id]) as { hymnIds: number[] };
    assert.deepEqual(reordered.hymnIds, [h2.id, h1.id]);

    const afterRemove = removeHymnFromCollection(col.id, h2.id) as { hymnIds: number[] };
    assert.deepEqual(afterRemove.hymnIds, [h1.id]);

    deleteHymnCollection(col.id);
    assert.equal(listHymnCollections().some((c) => c.id === col.id), false);

    // Confirm favorite status stays intact after collection deletion
    const favRow = db.prepare('SELECT is_favorite FROM hymns WHERE id = ?').get(h1.id) as { is_favorite: number };
    assert.equal(favRow.is_favorite, 1);
  });

  await t.test('#18 ChordPro parser, validation & STRICT projector isolation (chords NEVER reach /present)', () => {
    assert.equal(detectChordProInLyrics('[Am]Blessed be [G]Your name'), true);
    assert.equal(detectChordProInLyrics('[Verse 1]\nBlessed be Your name'), false);
    assert.equal(stripChordProTags('[Am]بارك يا [F#m]نفس الرب\n{comment: slow}'), 'بارك يا نفس الرب');

    const parsedAr = parseChordProLine('[Am]بارك يا [F]نفس الرب');
    assert.equal(parsedAr.hasChords, true);
    assert.equal(parsedAr.plainText, 'بارك يا نفس الرب');
    assert.equal(parsedAr.segments[0].chord, 'Am');
    assert.equal(parsedAr.segments[1].chord, 'F');

    const sheetSections = parseChordProSheet('[Verse 1]\n[C]Amazing [G/B]grace\n\n[القرار]\n[Am]نعمتك [F]تكفيني');
    assert.equal(sheetSections.length, 2);
    assert.equal(sheetSections[1].sectionType, 'chorus');

    const badValidation = validateChordPro('[Am unclosed chord');
    assert.equal(badValidation.valid, false);
    assert.ok(badValidation.errors.length > 0);

    const goodValidation = validateChordPro('[Verse 1]\n[C]Amazing [G]grace how sweet the sound');
    assert.equal(goodValidation.valid, true);
    assert.equal(goodValidation.chordCount, 2);

    const hymn = createHymn({
      title: 'Amazing Grace Private Test',
      language: 'bilingual',
      slides: [
        {
          section_type: 'verse',
          label: 'Verse 1',
          text_primary: 'Amazing grace how sweet the sound\nThat saved a wretch like me',
        },
        {
          section_type: 'chorus',
          label: 'Chorus',
          text_primary: 'My chains are gone\nI have been set free',
        },
      ],
    });

    const savedSheet = upsertHymnChordSheet({
      hymnId: hymn.id,
      contentChordpro: '[Verse 1]\n[C]Amazing [C7]grace how [F]sweet the [C]sound\n\n[Chorus]\n[Am]My chains are [G]gone',
      bpm: 74,
      timeSignature: '4/4',
      arrangementNotes: 'Acoustic intro 4 bars',
    });
    assert.equal(savedSheet.sheet.bpm, 74);
    assert.ok(listHymnIdsWithChordSheets().includes(hymn.id));
    assert.equal(getHymnChordSheet(hymn.id)?.time_signature, '4/4');

    // Present live & inspect both buildHymnSlides and getProjectorSafeState
    presentHymn(hymn, 0, 'test-projector-isolation');
    const projectorState = getProjectorSafeState();
    assert.equal(projectorState.musicianStage, undefined, 'Projector state MUST strip musicianStage');
    const slides = buildHymnSlides(hymn);
    const serializedProjector = JSON.stringify(projectorState);
    assert.equal(serializedProjector.includes('[C7]'), false, 'Projector JSON must contain ZERO chords');
    assert.equal(serializedProjector.includes('[Am]'), false, 'Projector JSON must contain ZERO chords');
    assert.equal(serializedProjector.includes('Acoustic intro 4 bars'), false, 'Projector JSON must hide arrangement notes');
    assert.equal(slides.some((s) => /\[Am\]|\[C7\]/.test(s.body)), false);

    assert.equal(deleteHymnChordSheet(hymn.id), true);
    assert.equal(getHymnChordSheet(hymn.id), null);
  });

  await t.test('#19 Musician Stage & #20 Worship Set Builder: CRUD, reorder, stage sync, cue modes, confirmed queue', () => {
    const hymnA = createHymn({
      title: 'سبحوا الرب يا جميع الأمم',
      language: 'ar',
      slides: [
        { section_type: 'verse', label: 'العدد ١', text_primary: 'سبحوا الرب يا جميع الأمم' },
        { section_type: 'chorus', label: 'القرار', text_primary: 'لأن رحمته قد عظمت علينا وحق الرب يدوم' },
      ],
    });
    const hymnB = createHymn({
      title: 'Way Maker',
      language: 'en',
      slides: [
        { section_type: 'verse', label: 'Verse 1', text_primary: 'You are here moving in our midst' },
        { section_type: 'chorus', label: 'Chorus', text_primary: 'Way maker miracle worker promise keeper light in the darkness' },
      ],
    });

    upsertHymnChordSheet({
      hymnId: hymnA.id,
      contentChordpro: '[العدد ١]\n[Dm]سبحوا الرب يا [Gm]جميع الأمم',
      bpm: 118,
      timeSignature: '4/4',
      arrangementNotes: 'Start with Oud + Percussion',
    });

    const ws = createWorshipSet({
      name: 'تسبيح خدمة الجمعة',
      notes: 'Smooth transition between A & B',
      items: [
        { hymnId: hymnA.id, targetBpm: 120, notes: 'Count in 4' },
        { hymnId: hymnB.id, targetBpm: 68, notes: 'Soft pad swell' },
      ],
    });
    assert.equal(ws.items.length, 2);
    assert.equal(ws.items[0].has_chord_sheet, true);

    const reorderedWs = reorderWorshipSetItems(ws.id, [ws.items[1].id, ws.items[0].id]);
    assert.equal(reorderedWs.items[0].hymn_id, hymnB.id);

    const updatedWs = updateWorshipSet(ws.id, {
      name: 'تسبيح خدمة الأحد',
      items: [
        { hymnId: hymnA.id, targetBpm: 122, notes: 'Full band' },
        { hymnId: hymnB.id, targetBpm: 70, notes: 'Keys & pad' },
      ],
    });
    assert.equal(updatedWs.name, 'تسبيح خدمة الأحد');
    assert.equal(listWorshipSets().some((s) => s.id === ws.id), true);

    // Activate set on Musician Stage
    const stageState = activateWorshipSet(ws.id, { startIndex: 0, presentHymnLive: true });
    assert.equal(stageState.musicianStage?.activeWorshipSetId, ws.id);
    assert.equal(stageState.musicianStage?.currentHymnId, hymnA.id);
    assert.equal(stageState.musicianStage?.nextHymnTitle, hymnB.title);
    assert.equal(stageState.musicianStage?.bpm, 122, 'Worship set target BPM overrides/leads chord sheet BPM cleanly');
    assert.ok(stageState.musicianStage?.chordSheet?.content_chordpro.includes('[Dm]'));

    // Next 3 words vs Next Section cue preview modes
    assert.equal(extractNextWordsPreview('لأن رحمته قد عظمت علينا', 3), 'لأن رحمته قد…');
    assert.equal(stageState.musicianStage?.nextWordsPreview, 'لأن رحمته قد…');
    assert.equal(stageState.musicianStage?.nextSectionLabel, 'القرار');

    const secModeState = setMusicianStageCueMode('nextSection');
    assert.equal(secModeState.musicianStage?.cuePreviewMode, 'nextSection');
    assert.ok(secModeState.musicianStage?.nextSectionPreview.includes('عظمت علينا'));

    // Advance slide to last slide -> cue preview cleanly empty (end of hymn)
    navigateSlide(1);
    assert.equal(getState().musicianStage?.nextWordsPreview, '');

    // Step to next hymn in Worship Set
    const stepped = stepWorshipSet({ delta: 1, present: true });
    assert.equal(stepped.musicianStage?.currentItemIndex, 1);
    assert.equal(stepped.musicianStage?.currentHymnId, hymnB.id);
    assert.equal(stepped.musicianStage?.bpm, 70);

    // Queueing without confirm must throw
    assert.throws(() => queueWorshipSetToService(ws.id, { confirm: false }), /confirmation/i);

    // Queueing with confirm appends ordered items cleanly into Service Playlist
    clearServicePlaylist();
    const qRes = queueWorshipSetToService(ws.id, { confirm: true });
    assert.equal(qRes.addedCount, 2);
    assert.equal(qRes.state.servicePlaylist.length, 2);
    assert.equal(qRes.state.servicePlaylist[0].hymnId, hymnA.id);
    assert.equal(qRes.state.servicePlaylist[1].hymnId, hymnB.id);

    // Ensure Projector safe state NEVER leaks musicianStage or chords
    const projAfter = getProjectorSafeState();
    assert.equal(projAfter.musicianStage, undefined);
    assert.equal(JSON.stringify(projAfter).includes('[Dm]'), false);

    deleteWorshipSet(ws.id);
    assert.equal(getWorshipSetById(ws.id), null);
  });

  await t.test('Guard: Cancelled #17 Hymn Key & Transposition routes/controls remain absent', () => {
    const serverSrc = fs.readFileSync(path.resolve('server.ts'), 'utf8');
    const stageSrc = fs.readFileSync(path.resolve('src/pages/StageDisplayPage.tsx'), 'utf8');
    const chordUiSrc = fs.readFileSync(path.resolve('src/components/hymns/ChordSheetPanel.tsx'), 'utf8');

    assert.equal(/\/api\/hymns\/.*transpose/i.test(serverSrc), false, 'No transposition HTTP endpoint in server.ts');
    assert.equal(/transpose/i.test(stageSrc), false, 'No transposition UI in StageDisplayPage.tsx');
    assert.equal(/transpose/i.test(chordUiSrc), false, 'No transposition UI in ChordSheetPanel.tsx');
  });
});
