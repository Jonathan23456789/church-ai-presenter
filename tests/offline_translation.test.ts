// © 2026 Jonathan. All Rights Reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyChurchGlossaryPostFix,
  detectTranslationDirection,
  normalizeEgyptianToMsaForMt,
  splitIntoTranslationChunks,
} from '../src/shared/churchTranslationLexicon';
import { lookupTranslationGrounding } from '../server/agentV2Service';
import { normalizeArabicRich, parseNaturalAgentIntent } from '../src/shared/arabicNlu';

test('Church translation lexicon bridges Egyptian Arabic -> MSA, chunks long text safely, and fixes biblical terms', () => {
  assert.equal(detectTranslationDirection('احنا عايزين نبدأ الاجتماع دلوقتي'), 'ar-en');
  assert.equal(detectTranslationDirection('We want to start the service now'), 'en-ar');
  assert.equal(detectTranslationDirection('God so loved', 'en'), 'ar-en');
  assert.equal(detectTranslationDirection('الرب راعي', 'ar'), 'en-ar');

  const msa = normalizeEgyptianToMsaForMt('احنا عايزين نفتح السلايد دلوقتي عشان الاجتماع');
  assert.ok(msa.includes('نحن'));
  assert.ok(msa.includes('نريد'));
  assert.ok(msa.includes('الآن'));
  assert.ok(msa.includes('الشريحة'));
  assert.ok(msa.includes('لكي'));

  const chunks = splitIntoTranslationChunks(
    'أهلاً بكم في اجتماع النهاردة. بنقرأ من يوحنا 3:16 عن محبة الله للعالم كله. خلينا نصلي مع بعض.',
    45
  );
  assert.ok(chunks.length >= 2);
  assert.ok(chunks.every((c) => c.length <= 95));

  const arToEn = applyChurchGlossaryPostFix('Reading from the flutes and Gospel of Yahya via slides board', 'ar-en');
  assert.ok(arToEn.includes('Psalms'));
  assert.ok(arToEn.includes('Gospel of John'));
  assert.ok(arToEn.includes('presentation screen'));

  const enToAr = applyChurchGlossaryPostFix('قراءة من مزامير داود في إنجيل جون', 'en-ar');
  assert.ok(enToAr.includes('المزامير'));
  assert.ok(enToAr.includes('إنجيل يوحنا'));
});

test('SQLite translation grounding maps Scripture references and verse text bidirectionally without inventing general prose', () => {
  const arToEnRef = lookupTranslationGrounding({ text: 'يوحنا 3:16', targetLang: 'en' });
  assert.equal(arToEnRef.grounded, true);
  assert.equal(arToEnRef.source, 'sqlite_bible');
  assert.ok(arToEnRef.translatedText?.includes('God so loved'));

  const enToArRef = lookupTranslationGrounding({ text: 'John 3:16', targetLang: 'ar' });
  assert.equal(enToArRef.grounded, true);
  assert.ok(normalizeArabicRich(enToArRef.translatedText || '').includes('هكذا احب الله'));

  const freeProse = lookupTranslationGrounding({
    text: 'نرحب بكل الضيوف في كنيستنا اليوم',
    targetLang: 'en',
  });
  assert.equal(freeProse.grounded, false);
});

test('NLU isolates translation_request from followup_other_translation and app_navigation from hymn_request', () => {
  const t1 = parseNaturalAgentIntent('ترجم للإنجليزي: يوحنا 3:16');
  assert.equal(t1.kind, 'translation_request');
  assert.equal(t1.translationTarget, 'en');
  assert.equal(t1.textToTranslate, 'يوحنا 3:16');

  const t2 = parseNaturalAgentIntent('ترجم للعربي: Peace be with you');
  assert.equal(t2.kind, 'translation_request');
  assert.equal(t2.translationTarget, 'ar');

  const f1 = parseNaturalAgentIntent('ابحث في ترجمة تانية');
  assert.equal(f1.kind, 'followup_other_translation');

  const n1 = parseNaturalAgentIntent('افتح مكتبة الترانيم');
  assert.equal(n1.kind, 'app_navigation');
  assert.equal(n1.navSection, 'bibleHymns');
  assert.equal(n1.navSubTab, 'hymns');

  const h1 = parseNaturalAgentIntent('افتح ترنيمة عجيبة نعمة ربي');
  assert.equal(h1.kind, 'hymn_request');
});

test('100% Local Offline Enforcement: zero remote CDNs/Gemini/SpeechRecognition & bundled translation ONNX models exist on disk', () => {
  const runtimeFiles = [
    'server.ts',
    'server/intentService.ts',
    'server/agentV2Service.ts',
    'src/agent/translationWorker.ts',
    'src/agent/offlineTranslationEngine.ts',
    'src/components/VoiceAssistantView.tsx',
  ];
  for (const rel of runtimeFiles) {
    const code = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
    assert.equal(code.includes('@google/genai'), false, `${rel} must not reference @google/genai`);
    assert.equal(code.includes('TRANSFORMERS_CDN'), false, `${rel} must not reference remote TRANSFORMERS_CDN`);
    assert.equal(code.includes('https://huggingface.co'), false, `${rel} must not reference remote huggingface.co`);
    assert.equal(
      /webkitSpeechRecognition|window\.SpeechRecognition|new\s+.*SpeechRecognition/.test(code),
      false,
      `${rel} must not use cloud SpeechRecognition`
    );
  }

  for (const modelId of [
    'Xenova/opus-mt-ar-en',
    'Xenova/opus-mt-en-ar',
  ]) {
    const manifestPath = path.resolve(process.cwd(), 'public/models', modelId, 'manifest.json');
    assert.equal(fs.existsSync(manifestPath), true, `Missing manifest for ${modelId}`);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/models', modelId, 'config.json')), true);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/models', modelId, 'tokenizer.json')), true);
    assert.equal(fs.existsSync(path.resolve(process.cwd(), 'public/models', modelId, 'vocab.json')), true);
  }
});
