import './helpers/isolatedDbSetup';
import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { getDb } from '../server/db';
import { getHymnById, listHymns } from '../server/hymnService';
import {
  clearAllSlideTransitionOverrides,
  clearPreview,
  getState,
  loadPersistedThemeOnBoot,
  presentBibleVerses,
  presentCustomSlide,
  previewHymn,
  sendPreviewLive,
  setSlideTransitionOverride,
  updatePresentationControls,
} from '../server/presentationState';
import { getVersesRange } from '../server/bibleService';
import { DEFAULT_PRESENTATION_THEME } from '../src/shared/presentationThemes';
import {
  MAX_TRANSITION_DURATION_MS,
  MIN_TRANSITION_DURATION_MS,
  SLIDE_TRANSITION_LIBRARY,
  TRANSITION_PRESETS,
  applyTransitionPreset,
  clampTransitionDurationMs,
  getTransitionAnimationSpec,
  normalizeTransitionType,
  resolveEffectiveTransition,
} from '../src/shared/slideTransitions';

describe('Professional Slide Transition System', () => {
  it('defines all 20 named transitions across 4 categories', () => {
    assert.equal(SLIDE_TRANSITION_LIBRARY.length, 20);
    const categories = new Set(SLIDE_TRANSITION_LIBRARY.map((t) => t.category));
    assert.deepEqual(categories, new Set(['elegant', 'motion', 'cinematic', 'special']));

    const requiredIds = [
      'fade',
      'crossfade',
      'dissolve',
      'fade-through-black',
      'fade-through-white',
      'slide-left',
      'slide-right',
      'slide-up',
      'slide-down',
      'push',
      'reveal',
      'zoom-in',
      'zoom-out',
      'blur',
      'smooth-scale',
      'mask-reveal',
      'none',
      'morph',
      'flip',
      'wipe',
    ];
    for (const id of requiredIds) {
      assert.ok(
        SLIDE_TRANSITION_LIBRARY.some((t) => t.id === id),
        `Missing transition ${id}`
      );
    }

    assert.equal(normalizeTransitionType('instant'), 'none');
    assert.equal(normalizeTransitionType('zoom'), 'zoom-in');
  });

  it('defines all 5 intelligent transition presets with expected durations', () => {
    assert.equal(TRANSITION_PRESETS.length, 5);
    const worship = TRANSITION_PRESETS.find((p) => p.id === 'worship');
    const bible = TRANSITION_PRESETS.find((p) => p.id === 'bible');
    const pres = TRANSITION_PRESETS.find((p) => p.id === 'presentation');
    const cinematic = TRANSITION_PRESETS.find((p) => p.id === 'cinematic');
    const minimal = TRANSITION_PRESETS.find((p) => p.id === 'minimal');

    assert.equal(worship?.transitionType, 'crossfade');
    assert.equal(worship?.durationMs, 500);
    assert.equal(bible?.transitionType, 'fade');
    assert.equal(bible?.durationMs, 350);
    assert.equal(pres?.durationMs, 450);
    assert.equal(cinematic?.durationMs, 700);
    assert.equal(minimal?.durationMs, 200);
  });

  it('clamps duration between 150ms and 2000ms and returns 0ms for none/instant', () => {
    assert.equal(clampTransitionDurationMs(40, 'fade'), MIN_TRANSITION_DURATION_MS);
    assert.equal(clampTransitionDurationMs(4500, 'dissolve'), MAX_TRANSITION_DURATION_MS);
    assert.equal(clampTransitionDurationMs(650, 'blur'), 650);
    assert.equal(clampTransitionDurationMs(500, 'none'), 0);
    assert.equal(clampTransitionDurationMs(500, 'instant'), 0);
  });

  it('respects reducedMotion accessibility override and compact mode', () => {
    const baseTheme = applyTransitionPreset(DEFAULT_PRESENTATION_THEME, 'cinematic');
    const slide = {
      id: 's1',
      itemType: 'hymn' as const,
      title: 'Test',
      body: 'Lyrics',
      direction: 'rtl' as const,
      transitionOverride: { type: 'flip' as const, durationMs: 800 },
    };

    const sysReduced = resolveEffectiveTransition({
      slide,
      theme: baseTheme,
      systemReducedMotion: true,
    });
    assert.equal(sysReduced.type, 'fade');
    assert.equal(sysReduced.durationMs, 150);
    assert.equal(sysReduced.reducedMotionApplied, true);

    const userReduced = resolveEffectiveTransition({
      slide,
      theme: { ...baseTheme, reducedMotion: true },
      systemReducedMotion: false,
    });
    assert.equal(userReduced.type, 'fade');
    assert.equal(userReduced.reducedMotionApplied, true);

    const compactMode = resolveEffectiveTransition({
      slide,
      theme: baseTheme,
      compact: true,
    });
    assert.equal(compactMode.type, 'fade');
    assert.ok(compactMode.durationMs <= 160);
  });

  it('prioritizes per-slide transitionOverride and resolves smartMediaTransitions accurately', () => {
    const smartTheme = {
      ...DEFAULT_PRESENTATION_THEME,
      transitionType: 'flip' as const,
      fadeDurationMs: 600,
      smartMediaTransitions: true,
      randomTransitionMode: false,
      reducedMotion: false,
    };

    const bibleEff = resolveEffectiveTransition({
      slide: { id: 'b1', itemType: 'bible', title: 'John 3:16', body: 'For God...', direction: 'ltr' },
      theme: smartTheme,
    });
    assert.equal(bibleEff.type, 'fade');
    assert.equal(bibleEff.source, 'smart-media');

    const imgEff = resolveEffectiveTransition({
      slide: { id: 'i1', itemType: 'image', title: 'Photo', body: 'Photo', direction: 'ltr', imageUrl: '/x.jpg' },
      theme: smartTheme,
    });
    assert.equal(imgEff.type, 'dissolve');

    const videoEff = resolveEffectiveTransition({
      slide: { id: 'v1', itemType: 'video', title: 'Clip', body: 'Clip', direction: 'ltr', videoUrl: '/v.mp4' },
      theme: smartTheme,
    });
    assert.equal(videoEff.type, 'fade');

    const overriddenEff = resolveEffectiveTransition({
      slide: {
        id: 'b2',
        itemType: 'bible',
        title: 'John 3:17',
        body: 'Text',
        direction: 'ltr',
        transitionOverride: { type: 'fade-through-black', durationMs: 900 },
      },
      theme: smartTheme,
    });
    assert.equal(overriddenEff.type, 'fade-through-black');
    assert.equal(overriddenEff.durationMs, 900);
    assert.equal(overriddenEff.veilColor, '#000000');
    assert.equal(overriddenEff.source, 'per-slide');
  });

  it('supports deterministic randomTransitionMode without abrupt none cuts', () => {
    const randomTheme = {
      ...DEFAULT_PRESENTATION_THEME,
      randomTransitionMode: true,
      smartMediaTransitions: false,
      reducedMotion: false,
    };
    const r1 = resolveEffectiveTransition({
      slide: { id: 'r-1', itemType: 'hymn', title: 'H1', body: 'B1', direction: 'rtl' },
      theme: randomTheme,
      randomSeed: 'seed-a',
    });
    const r2 = resolveEffectiveTransition({
      slide: { id: 'r-2', itemType: 'image', title: 'I1', body: 'B2', direction: 'ltr', imageUrl: '/x.png' },
      theme: randomTheme,
      randomSeed: 'seed-b',
    });
    assert.equal(r1.source, 'random');
    assert.equal(r2.source, 'random');
    assert.notEqual(r1.type, 'none');
    assert.notEqual(r2.type, 'none');
  });

  it('produces GPU animation specs for all 20 transition types without errors', () => {
    for (const def of SLIDE_TRANSITION_LIBRARY) {
      const eff = resolveEffectiveTransition({
        slide: { id: `t-${def.id}`, itemType: 'custom', title: def.nameEn, body: 'Body', direction: 'ltr' },
        theme: {
          ...DEFAULT_PRESENTATION_THEME,
          transitionType: def.id,
          fadeDurationMs: def.id === 'none' ? 0 : 450,
          smartMediaTransitions: false,
          randomTransitionMode: false,
          reducedMotion: false,
        },
      });
      const spec = getTransitionAnimationSpec(eff);
      assert.ok(spec.initial);
      assert.ok(spec.animate);
      assert.ok(spec.exit);
      assert.ok(typeof spec.transition.duration === 'number');
    }
  });

  it('persists transition presets & settings in SQLite and carries per-slide overrides from Preview to Live', () => {
    getDb();
    updatePresentationControls({ transitionPreset: 'cinematic' });
    assert.equal(getState().theme.transitionPreset, 'cinematic');
    assert.equal(getState().theme.transitionType, 'dissolve');
    assert.equal(getState().theme.fadeDurationMs, 700);

    updatePresentationControls({
      theme: {
        transitionType: 'wipe',
        fadeDurationMs: 550,
        transitionDirection: 'right',
        randomTransitionMode: false,
        reducedMotion: false,
      },
    });
    loadPersistedThemeOnBoot();
    const reloaded = getState();
    assert.equal(reloaded.theme.transitionType, 'wipe');
    assert.equal(reloaded.theme.fadeDurationMs, 550);
    assert.equal(reloaded.theme.transitionDirection, 'right');

    const verses = getVersesRange('SVD', 'JHN', 3, 16, 17);
    presentBibleVerses(verses, 'SVD');
    setSlideTransitionOverride('live', 1, { type: 'fade-through-white', durationMs: 850 });
    assert.equal(getState().slides[1]?.transitionOverride?.type, 'fade-through-white');
    assert.equal(getState().slides[1]?.transitionOverride?.durationMs, 850);

    clearAllSlideTransitionOverrides('live');
    assert.equal(getState().slides[1]?.transitionOverride, undefined);

    const hymnList = listHymns({ limit: 1 });
    const hymn = getHymnById(hymnList[0].id);
    assert.ok(hymn);
    previewHymn(hymn!, 0);
    setSlideTransitionOverride('preview', 0, { type: 'morph', durationMs: 600 });
    sendPreviewLive();
    assert.equal(getState().slides[0]?.transitionOverride?.type, 'morph');
    assert.equal(getState().slides[0]?.transitionOverride?.durationMs, 600);
  });

  after(() => {
    clearPreview();
    updatePresentationControls({
      themePreset: 'elegant_dark',
      transitionPreset: 'worship',
      isFrozen: false,
      isBlackScreen: false,
      isBlankScreen: false,
    });
    presentCustomSlide({
      title: 'Church AI Presenter',
      subtitle: 'ترنيمة وآية — عرض ذكي للكنيسة',
      body: '«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي وَنُورٌ لِسَبِيلِي»\nمزمور ١١٩ : ١٠٥',
      secondaryBody: 'Your word is a lamp to my feet, and a light for my path. — Psalm 119:105',
    });
  });
});
