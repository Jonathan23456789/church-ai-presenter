// © 2026 Jonathan. All Rights Reserved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getBooks } from '../server/bibleService';
import {
  collapseRepeatedChars,
  matchBibleBooksFuzzy,
  normalizeArabicRich,
  normalizeEgyptianDialect,
  parseNaturalAgentIntent,
  parseNumbersInOrder,
  resolveRelativeBookCode,
} from '../src/shared/arabicNlu';

interface BenchmarkCase {
  id: string;
  group:
    | 'bible_direct'
    | 'bible_dialect_typo'
    | 'bible_relative'
    | 'verse_fragment'
    | 'hymn_local'
    | 'hymn_online_workflow'
    | 'context_slide'
    | 'followup'
    | 'service_sermon_deck'
    | 'studio_stage'
    | 'members_attendance'
    | 'memory_translation_nav_tools'
    | 'false_positive_guard';
  input: string;
  expectedKinds: string[];
  expectBookCode?: string;
  expectNumbers?: number[];
  expectNoLiveDisplay?: boolean;
  expectCleanContains?: string;
}

const CASES: BenchmarkCase[] = [
  // === 1. Direct Arabic & Egyptian Bible Commands (30) ===
  { id: 'BD01', group: 'bible_direct', input: 'افتح مزمور 23', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [23] },
  { id: 'BD02', group: 'bible_direct', input: 'افتح مزمور ٢٣', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [23] },
  { id: 'BD03', group: 'bible_direct', input: 'اعرض يوحنا 3:16', expectedKinds: ['bible_reference'], expectBookCode: 'JHN', expectNumbers: [3, 16] },
  { id: 'BD04', group: 'bible_direct', input: 'اعرض يوحنا 3 16', expectedKinds: ['bible_reference'], expectBookCode: 'JHN', expectNumbers: [3, 16] },
  { id: 'BD05', group: 'bible_direct', input: 'افتح تكوين 1', expectedKinds: ['bible_reference'], expectBookCode: 'GEN', expectNumbers: [1] },
  { id: 'BD06', group: 'bible_direct', input: 'هات سفر الخروج 14', expectedKinds: ['bible_reference'], expectBookCode: 'EXO', expectNumbers: [14] },
  { id: 'BD07', group: 'bible_direct', input: 'افتح متى 5', expectedKinds: ['bible_reference'], expectBookCode: 'MAT', expectNumbers: [5] },
  { id: 'BD08', group: 'bible_direct', input: 'اعرض رومية 8:28', expectedKinds: ['bible_reference'], expectBookCode: 'ROM', expectNumbers: [8, 28] },
  { id: 'BD09', group: 'bible_direct', input: 'افتح كورنثوس الأولى 13', expectedKinds: ['bible_reference'], expectBookCode: '1CO', expectNumbers: [1, 13] },
  { id: 'BD10', group: 'bible_direct', input: 'افتح فيلبي 4:13', expectedKinds: ['bible_reference'], expectBookCode: 'PHP', expectNumbers: [4, 13] },
  { id: 'BD11', group: 'bible_direct', input: 'هات إشعياء 53', expectedKinds: ['bible_reference'], expectBookCode: 'ISA', expectNumbers: [53] },
  { id: 'BD12', group: 'bible_direct', input: 'اعرض رؤيا 21', expectedKinds: ['bible_reference'], expectBookCode: 'REV', expectNumbers: [21] },
  { id: 'BD13', group: 'bible_direct', input: 'افتح عبرانيين 11', expectedKinds: ['bible_reference'], expectBookCode: 'HEB', expectNumbers: [11] },
  { id: 'BD14', group: 'bible_direct', input: 'اقرأ أعمال 2', expectedKinds: ['bible_reference'], expectBookCode: 'ACT', expectNumbers: [2] },
  { id: 'BD15', group: 'bible_direct', input: 'افتح لوقا 15', expectedKinds: ['bible_reference'], expectBookCode: 'LUK', expectNumbers: [15] },
  { id: 'BD16', group: 'bible_direct', input: 'هات مرقس 4', expectedKinds: ['bible_reference'], expectBookCode: 'MRK', expectNumbers: [4] },
  { id: 'BD17', group: 'bible_direct', input: 'اعرض أفسس 6', expectedKinds: ['bible_reference'], expectBookCode: 'EPH', expectNumbers: [6] },
  { id: 'BD18', group: 'bible_direct', input: 'افتح غلاطية 5', expectedKinds: ['bible_reference'], expectBookCode: 'GAL', expectNumbers: [5] },
  { id: 'BD19', group: 'bible_direct', input: 'افتح يعقوب 1', expectedKinds: ['bible_reference'], expectBookCode: 'JAS', expectNumbers: [1] },
  { id: 'BD20', group: 'bible_direct', input: 'هات أمثال 3', expectedKinds: ['bible_reference'], expectBookCode: 'PRO', expectNumbers: [3] },
  { id: 'BD21', group: 'bible_direct', input: 'افتح دانيال 6', expectedKinds: ['bible_reference'], expectBookCode: 'DAN', expectNumbers: [6] },
  { id: 'BD22', group: 'bible_direct', input: 'اعرض يونان 2', expectedKinds: ['bible_reference'], expectBookCode: 'JON', expectNumbers: [2] },
  { id: 'BD23', group: 'bible_direct', input: 'افتح نحميا 8', expectedKinds: ['bible_reference'], expectBookCode: 'NEH', expectNumbers: [8] },
  { id: 'BD24', group: 'bible_direct', input: 'هات يشوع 1:9', expectedKinds: ['bible_reference'], expectBookCode: 'JOS', expectNumbers: [1, 9] },
  { id: 'BD25', group: 'bible_direct', input: 'افتح قضاة 6', expectedKinds: ['bible_reference'], expectBookCode: 'JDG', expectNumbers: [6] },
  { id: 'BD26', group: 'bible_direct', input: 'اعرض راعوث 1', expectedKinds: ['bible_reference'], expectBookCode: 'RUT', expectNumbers: [1] },
  { id: 'BD27', group: 'bible_direct', input: 'افتح أيوب 42', expectedKinds: ['bible_reference'], expectBookCode: 'JOB', expectNumbers: [42] },
  { id: 'BD28', group: 'bible_direct', input: 'هات جامعة 3', expectedKinds: ['bible_reference'], expectBookCode: 'ECC', expectNumbers: [3] },
  { id: 'BD29', group: 'bible_direct', input: 'افتح تثنية 6', expectedKinds: ['bible_reference'], expectBookCode: 'DEU', expectNumbers: [6] },
  { id: 'BD30', group: 'bible_direct', input: 'اعرض كولوسي 3', expectedKinds: ['bible_reference'], expectBookCode: 'COL', expectNumbers: [3] },

  // === 2. Dialect, Clitics, Spoken Numbers & Typos (35) ===
  { id: 'DT01', group: 'bible_dialect_typo', input: 'افتح المزمور تلاته وعشرين', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [23] },
  { id: 'DT02', group: 'bible_dialect_typo', input: 'اعرض تكوين خمسة خمسة', expectedKinds: ['bible_reference'], expectBookCode: 'GEN', expectNumbers: [5, 5] },
  { id: 'DT03', group: 'bible_dialect_typo', input: 'مرااث ارميه 5', expectedKinds: ['bible_reference'], expectBookCode: 'LAM', expectNumbers: [5] },
  { id: 'DT04', group: 'bible_dialect_typo', input: 'مراسي ارميا 3', expectedKinds: ['bible_reference'], expectBookCode: 'LAM', expectNumbers: [3] },
  { id: 'DT05', group: 'bible_dialect_typo', input: 'افتحلي تكوين5', expectedKinds: ['bible_reference'], expectBookCode: 'GEN', expectNumbers: [5] },
  { id: 'DT06', group: 'bible_dialect_typo', input: 'سفرالخروج 12', expectedKinds: ['bible_reference'], expectBookCode: 'EXO', expectNumbers: [12] },
  { id: 'DT07', group: 'bible_dialect_typo', input: 'هاتلي مزمور ميه وتمنتاشر', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [118] },
  { id: 'DT08', group: 'bible_dialect_typo', input: 'اعرضلنا يوحنا تلاته ستاشر', expectedKinds: ['bible_reference'], expectBookCode: 'JHN', expectNumbers: [3, 16] },
  { id: 'DT09', group: 'bible_dialect_typo', input: 'تسنيا 28', expectedKinds: ['bible_reference'], expectBookCode: 'DEU', expectNumbers: [28] },
  { id: 'DT10', group: 'bible_dialect_typo', input: 'صمويل التاني 7', expectedKinds: ['bible_reference'], expectBookCode: '2SA', expectNumbers: [2, 7] },
  { id: 'DT11', group: 'bible_dialect_typo', input: 'كورنثس التانيه 5', expectedKinds: ['bible_reference'], expectBookCode: '2CO', expectNumbers: [2, 5] },
  { id: 'DT12', group: 'bible_dialect_typo', input: 'عبرنين 12', expectedKinds: ['bible_reference'], expectBookCode: 'HEB', expectNumbers: [12] },
  { id: 'DT13', group: 'bible_dialect_typo', input: 'تيمثاوس الاولى 4', expectedKinds: ['bible_reference'], expectBookCode: '1TI', expectNumbers: [1, 4] },
  { id: 'DT14', group: 'bible_dialect_typo', input: 'تيمثاوس التانيه 2', expectedKinds: ['bible_reference'], expectBookCode: '2TI', expectNumbers: [2, 2] },
  { id: 'DT15', group: 'bible_dialect_typo', input: 'تسالونيكي التانيه 3', expectedKinds: ['bible_dialect_typo' === 'bible_dialect_typo' ? 'bible_reference' : 'bible_reference'], expectBookCode: '2TH', expectNumbers: [2, 3] },
  { id: 'DT16', group: 'bible_dialect_typo', input: 'مرقص 10', expectedKinds: ['bible_reference'], expectBookCode: 'MRK', expectNumbers: [10] },
  { id: 'DT17', group: 'bible_dialect_typo', input: 'لوقه 2', expectedKinds: ['bible_reference'], expectBookCode: 'LUK', expectNumbers: [2] },
  { id: 'DT18', group: 'bible_dialect_typo', input: 'روميه 12', expectedKinds: ['bible_reference'], expectBookCode: 'ROM', expectNumbers: [12] },
  { id: 'DT19', group: 'bible_dialect_typo', input: 'غلاطيه 2', expectedKinds: ['bible_reference'], expectBookCode: 'GAL', expectNumbers: [2] },
  { id: 'DT20', group: 'bible_dialect_typo', input: 'يهوزا 1', expectedKinds: ['bible_reference'], expectBookCode: 'JUD', expectNumbers: [1] },
  { id: 'DT21', group: 'bible_dialect_typo', input: 'كولسي 1', expectedKinds: ['bible_reference'], expectBookCode: 'COL', expectNumbers: [1] },
  { id: 'DT22', group: 'bible_dialect_typo', input: 'لاوين 19', expectedKinds: ['bible_reference'], expectBookCode: 'LEV', expectNumbers: [19] },
  { id: 'DT23', group: 'bible_dialect_typo', input: 'ملوك التاني 5', expectedKinds: ['bible_reference'], expectBookCode: '2KI', expectNumbers: [2, 5] },
  { id: 'DT24', group: 'bible_dialect_typo', input: 'صمؤيل الاول 17', expectedKinds: ['bible_reference'], expectBookCode: '1SA', expectNumbers: [1, 17] },
  { id: 'DT25', group: 'bible_dialect_typo', input: 'يوحنا التالته 1', expectedKinds: ['bible_reference'], expectBookCode: '3JN', expectNumbers: [3, 1] },
  { id: 'DT26', group: 'bible_dialect_typo', input: 'يوحنا التانيه 1', expectedKinds: ['bible_reference'], expectBookCode: '2JN', expectNumbers: [2, 1] },
  { id: 'DT27', group: 'bible_dialect_typo', input: 'مزمور واحد وتسعين', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [91] },
  { id: 'DT28', group: 'bible_dialect_typo', input: 'افتح مزمور حداشر', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [11] },
  { id: 'DT29', group: 'bible_dialect_typo', input: 'هات مزمور اتناشر', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [12] },
  { id: 'DT30', group: 'bible_dialect_typo', input: 'افتح مزمور خمستاشر', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [15] },
  { id: 'DT31', group: 'bible_dialect_typo', input: 'اعرض مزمور اربعتاشر', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [14] },
  { id: 'DT32', group: 'bible_dialect_typo', input: 'افتح مزمور سبعتاشر', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [17] },
  { id: 'DT33', group: 'bible_dialect_typo', input: 'هات مزمور تسعتاشر', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [19] },
  { id: 'DT34', group: 'bible_dialect_typo', input: 'اشعيا ٤٠', expectedKinds: ['bible_reference'], expectBookCode: 'ISA', expectNumbers: [40] },
  { id: 'DT35', group: 'bible_dialect_typo', input: 'مزامير 150', expectedKinds: ['bible_reference'], expectBookCode: 'PSA', expectNumbers: [150] },

  // === 3. Relative Bible Book Navigation (8) ===
  { id: 'RB01', group: 'bible_relative', input: 'روح للسفر اللي بعد الخروج', expectedKinds: ['relative_bible_book'] },
  { id: 'RB02', group: 'bible_relative', input: 'افتح السفر اللي قبل يوحنا', expectedKinds: ['relative_bible_book'] },
  { id: 'RB03', group: 'bible_relative', input: 'هات السفر اللي بعد التكوين', expectedKinds: ['relative_bible_book'] },
  { id: 'RB04', group: 'bible_relative', input: 'روح للسفر اللي قبل أعمال الرسل', expectedKinds: ['relative_bible_book'] },
  { id: 'RB05', group: 'bible_relative', input: 'السفر التالي', expectedKinds: ['relative_bible_book'] },
  { id: 'RB06', group: 'bible_relative', input: 'السفر السابق', expectedKinds: ['relative_bible_book'] },
  { id: 'RB07', group: 'bible_relative', input: 'next book after exodus', expectedKinds: ['relative_bible_book'] },
  { id: 'RB08', group: 'bible_relative', input: 'previous book before john', expectedKinds: ['relative_bible_book'] },

  // === 4. Verse Fragments & Topics (14) ===
  { id: 'VF01', group: 'verse_fragment', input: 'هات الآية اللي بتقول الرب راعي فلا يعوزني شيء', expectedKinds: ['verse_fragment'] },
  { id: 'VF02', group: 'verse_fragment', input: 'هات الآية اللي بتتكلم عن المحبة', expectedKinds: ['verse_fragment'] },
  { id: 'VF03', group: 'verse_fragment', input: 'ابحث عن الآية التي تقول في البدء خلق الله', expectedKinds: ['verse_fragment'] },
  { id: 'VF04', group: 'verse_fragment', input: 'فين الآية اللي بتقول الله محبة', expectedKinds: ['verse_fragment'] },
  { id: 'VF05', group: 'verse_fragment', input: 'دورلي على الآية اللي فيها سلامي أترك لكم', expectedKinds: ['verse_fragment'] },
  { id: 'VF06', group: 'verse_fragment', input: 'جيب الآية اللي بتقول أستطيع كل شيء', expectedKinds: ['verse_fragment'] },
  { id: 'VF07', group: 'verse_fragment', input: 'اعرض الآية اللي بتتكلم عن الرجاء', expectedKinds: ['verse_fragment'] },
  { id: 'VF08', group: 'verse_fragment', input: 'هات الآية اللي بتتكلم عن الإيمان', expectedKinds: ['verse_fragment'] },
  { id: 'VF09', group: 'verse_fragment', input: 'دور على الآية اللي بتقول أنا هو الطريق والحق', expectedKinds: ['verse_fragment'] },
  { id: 'VF10', group: 'verse_fragment', input: 'إيه هي الآية اللي بتقول تعالوا إلي يا جميع المتعبين', expectedKinds: ['verse_fragment'] },
  { id: 'VF11', group: 'verse_fragment', input: 'هات الآية بتاعة لأنه هكذا أحب الله العالم', expectedKinds: ['verse_fragment'] },
  { id: 'VF12', group: 'verse_fragment', input: 'دورلي على الآية اللي مضمونها الغفران', expectedKinds: ['verse_fragment'] },
  { id: 'VF13', group: 'verse_fragment', input: 'find the verse that says the lord is my shepherd', expectedKinds: ['verse_fragment'] },
  { id: 'VF14', group: 'verse_fragment', input: 'search verse about forgiveness', expectedKinds: ['verse_fragment'] },

  // === 5. Local Hymns Search & Dialect Variations (20) ===
  { id: 'HL01', group: 'hymn_local', input: 'شغل ترنيمة عجيبة نعمة ربي', expectedKinds: ['hymn_request'] },
  { id: 'HL02', group: 'hymn_local', input: 'هات الترنيمة اللي بتقول يا رب أنت تعلم', expectedKinds: ['hymn_request'] },
  { id: 'HL03', group: 'hymn_local', input: 'دورلي على ترنيمة عن القيامة', expectedKinds: ['hymn_request'], expectCleanContains: 'القيام' },
  { id: 'HL04', group: 'hymn_local', input: 'افتح ترنيمة صخر الدهور', expectedKinds: ['hymn_request'] },
  { id: 'HL05', group: 'hymn_local', input: 'اعرض ترنيمة باركي يا نفسي الرب', expectedKinds: ['hymn_request'] },
  { id: 'HL06', group: 'hymn_local', input: 'شغل ترنيمة بارك يا نفس الرب', expectedKinds: ['hymn_request'] },
  { id: 'HL07', group: 'hymn_local', input: 'هات ترنيمة عن الصليب', expectedKinds: ['hymn_request'] },
  { id: 'HL08', group: 'hymn_local', input: 'دور على ترنيمة فيها ليك وحدك', expectedKinds: ['hymn_request'] },
  { id: 'HL09', group: 'hymn_local', input: 'شغل تسبيحة أجيوس', expectedKinds: ['hymn_request'] },
  { id: 'HL10', group: 'hymn_local', input: 'هات ترنيمة عن الشكر والتسبيح', expectedKinds: ['hymn_request'] },
  { id: 'HL11', group: 'hymn_local', input: 'افتح ترنيمة هللويا', expectedKinds: ['hymn_request'] },
  { id: 'HL12', group: 'hymn_local', input: 'دورلي على ترنيمة عن الميلاد', expectedKinds: ['hymn_request'] },
  { id: 'HL13', group: 'hymn_local', input: 'اعرض ترنيمة يارب اسمع صلاتي', expectedKinds: ['hymn_request'] },
  { id: 'HL14', group: 'hymn_local', input: 'هات الترنيمة اللي مطلعها كان لي يوم من الأيام', expectedKinds: ['hymn_request'] },
  { id: 'HL15', group: 'hymn_local', input: 'شغل ترنيمه عن النعمه', expectedKinds: ['hymn_request'] },
  { id: 'HL16', group: 'hymn_local', input: 'دور على ترنيمة غفران', expectedKinds: ['hymn_request'] },
  { id: 'HL17', group: 'hymn_local', input: 'هات ترنيمة باللغة القبطية إيبؤرو', expectedKinds: ['hymn_request'] },
  { id: 'HL18', group: 'hymn_local', input: 'play hymn amazing grace', expectedKinds: ['hymn_request'] },
  { id: 'HL19', group: 'hymn_local', input: 'find hymn about the cross', expectedKinds: ['hymn_request'] },
  { id: 'HL20', group: 'hymn_local', input: 'search hymn how great thou art', expectedKinds: ['hymn_request'] },

  // === 6. Online Hymn Discovery & Lyrics Workflow (14) ===
  { id: 'HO01', group: 'hymn_online_workflow', input: 'دور عليها أونلاين باركي يا نفسي الرب', expectedKinds: ['hymn_online_search'] },
  { id: 'HO02', group: 'hymn_online_workflow', input: 'ابحث عنها عبر الإنترنت يا رب أنت تعلم', expectedKinds: ['hymn_online_search'] },
  { id: 'HO03', group: 'hymn_online_workflow', input: 'مش لاقيها دور عليها في النت عن الفداء', expectedKinds: ['hymn_online_search'] },
  { id: 'HO04', group: 'hymn_online_workflow', input: 'بحث أونلاين عجيبة نعمة ربي', expectedKinds: ['hymn_online_search'] },
  { id: 'HO05', group: 'hymn_online_workflow', input: 'search online amazing grace', expectedKinds: ['hymn_online_search'] },
  { id: 'HO06', group: 'hymn_online_workflow', input: 'وريني كلمات الترنيمة', expectedKinds: ['hymn_preview_lyrics'] },
  { id: 'HO07', group: 'hymn_online_workflow', input: 'اعرض نص الترنيمة دي', expectedKinds: ['hymn_preview_lyrics'] },
  { id: 'HO08', group: 'hymn_online_workflow', input: 'show hymn lyrics', expectedKinds: ['hymn_preview_lyrics'] },
  { id: 'HO09', group: 'hymn_online_workflow', input: 'قسم الكلام على شرايح', expectedKinds: ['hymn_split_slides'] },
  { id: 'HO10', group: 'hymn_online_workflow', input: 'وزع كلمات الترنيمة على شرائح', expectedKinds: ['hymn_split_slides'] },
  { id: 'HO11', group: 'hymn_online_workflow', input: 'split lyrics into slides', expectedKinds: ['hymn_split_slides'] },
  { id: 'HO12', group: 'hymn_online_workflow', input: 'احفظ الترنيمة دي في المكتبة', expectedKinds: ['hymn_import_online'] },
  { id: 'HO13', group: 'hymn_online_workflow', input: 'استورد الترنيمة إلى المكتبة', expectedKinds: ['hymn_import_online'] },
  { id: 'HO14', group: 'hymn_online_workflow', input: 'save hymn to library', expectedKinds: ['hymn_import_online'] },

  // === 7. Context Navigation, Screen & Slide Control (24) ===
  { id: 'CS01', group: 'context_slide', input: 'اعرض اللي بعده', expectedKinds: ['context_next'] },
  { id: 'CS02', group: 'context_slide', input: 'هات اللي بعده', expectedKinds: ['context_next'] },
  { id: 'CS03', group: 'context_slide', input: 'الشريحة اللي بعدها', expectedKinds: ['context_next'] },
  { id: 'CS04', group: 'context_slide', input: 'الآية التالية', expectedKinds: ['context_next'] },
  { id: 'CS05', group: 'context_slide', input: 'اعرض اللي قبله', expectedKinds: ['context_prev'] },
  { id: 'CS06', group: 'context_slide', input: 'الشريحة اللي قبلها', expectedKinds: ['context_prev'] },
  { id: 'CS07', group: 'context_slide', input: 'ارجع لورا', expectedKinds: ['context_prev'] },
  { id: 'CS08', group: 'context_slide', input: 'القرار', expectedKinds: ['context_goto_stanza'] },
  { id: 'CS09', group: 'context_slide', input: 'روح للمقطع التالت', expectedKinds: ['context_goto_stanza'] },
  { id: 'CS10', group: 'context_slide', input: 'رجع اللي كنت عارضه قبل كده', expectedKinds: ['context_restore_previous'] },
  { id: 'CS11', group: 'context_slide', input: 'ارجع للعرض السابق', expectedKinds: ['context_restore_previous'] },
  { id: 'CS12', group: 'context_slide', input: 'تراجع عن آخر خطوة', expectedKinds: ['context_undo'] },
  { id: 'CS13', group: 'context_slide', input: 'الغي آخر خطوة', expectedKinds: ['context_undo'] },
  { id: 'CS14', group: 'context_slide', input: 'شاشة سوداء', expectedKinds: ['context_black_screen'] },
  { id: 'CS15', group: 'context_slide', input: 'وقف العرض', expectedKinds: ['context_stop_presentation'] },
  { id: 'CS16', group: 'context_slide', input: 'ابدأ العرض', expectedKinds: ['context_show_screen'] },
  { id: 'CS17', group: 'context_slide', input: 'ضيف شريحة جديدة بعد الحالية بعنوان ترنيمة ختامية', expectedKinds: ['insert_slide_after'] },
  { id: 'CS18', group: 'context_slide', input: 'أدرج شريحة بعد الشريحة الحالية', expectedKinds: ['insert_slide_after'] },
  { id: 'CS19', group: 'context_slide', input: 'انقل الشريحة الحالية لفوق', expectedKinds: ['reorder_slide'] },
  { id: 'CS20', group: 'context_slide', input: 'حرك الشريحة لرقم 3', expectedKinds: ['reorder_slide'] },
  { id: 'CS21', group: 'context_slide', input: 'امسح الشريحة الحالية', expectedKinds: ['delete_current_slide'] },
  { id: 'CS22', group: 'context_slide', input: 'delete current slide', expectedKinds: ['delete_current_slide'] },
  { id: 'CS23', group: 'context_slide', input: 'غير الخلفية لثيم خشب دافئ', expectedKinds: ['change_background'] },
  { id: 'CS24', group: 'context_slide', input: 'عدل الشريحة الحالية', expectedKinds: ['edit_slide'] },

  // === 8. Multi-Turn Conversational Follow-Ups (14) ===
  { id: 'FU01', group: 'followup', input: 'افتح التاني', expectedKinds: ['followup_select_candidate'] },
  { id: 'FU02', group: 'followup', input: 'اعرض التالتة', expectedKinds: ['followup_select_candidate'] },
  { id: 'FU03', group: 'followup', input: 'هات الأول', expectedKinds: ['followup_select_candidate'] },
  { id: 'FU04', group: 'followup', input: 'نفّذ الاقتراح الأول', expectedKinds: ['execute_suggestion_index'] },
  { id: 'FU05', group: 'followup', input: 'شغل الاقتراح الثاني', expectedKinds: ['execute_suggestion_index'] },
  { id: 'FU06', group: 'followup', input: 'اعرضها بالإنجليزي', expectedKinds: ['followup_other_translation'] },
  { id: 'FU07', group: 'followup', input: 'هات الترجمة التانية', expectedKinds: ['followup_other_translation'] },
  { id: 'FU08', group: 'followup', input: 'حطها في خطة الاجتماع', expectedKinds: ['followup_add_last_to_plan'] },
  { id: 'FU09', group: 'followup', input: 'حط الترنيمة دي في خطة الاجتماع', expectedKinds: ['followup_add_last_to_plan'] },
  { id: 'FU10', group: 'followup', input: 'كمّل الآيات', expectedKinds: ['followup_continue_passage'] },
  { id: 'FU11', group: 'followup', input: 'باقي الآيات', expectedKinds: ['followup_continue_passage'] },
  { id: 'FU12', group: 'followup', input: 'اعرض الآية دي', expectedKinds: ['followup_display_active_verse'] },
  { id: 'FU13', group: 'followup', input: 'اعرضها على الشاشة', expectedKinds: ['followup_display_active_verse'] },
  { id: 'FU14', group: 'followup', input: 'خليها تظهر على الشاشة', expectedKinds: ['followup_display_active_verse'] },

  // === 9. Sermon Prep, Multi-Slide Decks & Service Planning (12) ===
  { id: 'SP01', group: 'service_sermon_deck', input: 'جهز عظة عن المحبة للشباب', expectedKinds: ['sermon_preparation'] },
  { id: 'SP02', group: 'service_sermon_deck', input: 'حضر لي عظة عن الغفران', expectedKinds: ['sermon_preparation'] },
  { id: 'SP03', group: 'service_sermon_deck', input: 'اعمل عظة للأسرة عن السلام', expectedKinds: ['sermon_preparation'] },
  { id: 'SP04', group: 'service_sermon_deck', input: 'prepare a sermon on grace', expectedKinds: ['sermon_preparation'] },
  { id: 'SP05', group: 'service_sermon_deck', input: 'اعمل عرض تقديمي عن الصليب من 4 شرائح', expectedKinds: ['presentation_deck'] },
  { id: 'SP06', group: 'service_sermon_deck', input: 'أنشئ عرض شرائح عن الرجاء من 6 شرائح', expectedKinds: ['presentation_deck'] },
  { id: 'SP07', group: 'service_sermon_deck', input: 'جهز اجتماع عن الرجاء', expectedKinds: ['service_preparation'] },
  { id: 'SP08', group: 'service_sermon_deck', input: 'حضر اجتماع للشباب عن الإيمان', expectedKinds: ['service_preparation'] },
  { id: 'SP09', group: 'service_sermon_deck', input: 'افتح الخطة اللي فاتت', expectedKinds: ['open_previous_service_plan'] },
  { id: 'SP10', group: 'service_sermon_deck', input: 'إيه اللي ناقص في الاجتماع؟', expectedKinds: ['service_gap_check'] },
  { id: 'SP11', group: 'service_sermon_deck', input: 'ناقص إيه في الخطة؟', expectedKinds: ['service_gap_check'] },
  { id: 'SP12', group: 'service_sermon_deck', input: 'check service gaps', expectedKinds: ['service_gap_check'] },

  // === 10. Broadcast Studio & Stage Display Timer (10) ===
  { id: 'ST01', group: 'studio_stage', input: 'حول لمشهد كاميرا المنبر', expectedKinds: ['studio_scene_control'] },
  { id: 'ST02', group: 'studio_stage', input: 'بدل لمشهد شرائح العرض فقط', expectedKinds: ['studio_scene_control'] },
  { id: 'ST03', group: 'studio_stage', input: 'اظهر النص السفلي بث مباشر', expectedKinds: ['studio_scene_control'] },
  { id: 'ST04', group: 'studio_stage', input: 'اخفي الشريط السفلي', expectedKinds: ['studio_scene_control'] },
  { id: 'ST05', group: 'studio_stage', input: 'اكتم المايك', expectedKinds: ['studio_scene_control'] },
  { id: 'ST06', group: 'studio_stage', input: 'فك كتم الميكروفون', expectedKinds: ['studio_scene_control'] },
  { id: 'ST07', group: 'studio_stage', input: 'شغل التايمر 25 دقيقة', expectedKinds: ['stage_timer_control'] },
  { id: 'ST08', group: 'studio_stage', input: 'وقف العداد', expectedKinds: ['stage_timer_control'] },
  { id: 'ST09', group: 'studio_stage', input: 'إعادة ضبط المؤقت', expectedKinds: ['stage_timer_control'] },
  { id: 'ST10', group: 'studio_stage', input: 'start timer 15 min', expectedKinds: ['stage_timer_control'] },

  // === 11. Church Members & Attendance (8) ===
  { id: 'MA01', group: 'members_attendance', input: 'قائمة خدام التسبيح', expectedKinds: ['member_attendance_control'] },
  { id: 'MA02', group: 'members_attendance', input: 'ابحث عن خادم مينا', expectedKinds: ['member_attendance_control'] },
  { id: 'MA03', group: 'members_attendance', input: 'أضف خادم باسم مينا يوسف', expectedKinds: ['member_attendance_control'] },
  { id: 'MA04', group: 'members_attendance', input: 'قائمة أعضاء الكنيسة', expectedKinds: ['member_attendance_control'] },
  { id: 'MA05', group: 'members_attendance', input: 'سجل حضور اجتماع الشباب 145', expectedKinds: ['member_attendance_control'] },
  { id: 'MA06', group: 'members_attendance', input: 'تسجيل حضور خدمة الأحد 200', expectedKinds: ['member_attendance_control'] },
  { id: 'MA07', group: 'members_attendance', input: 'تقرير الحضور', expectedKinds: ['member_attendance_control'] },
  { id: 'MA08', group: 'members_attendance', input: 'attendance report', expectedKinds: ['member_attendance_control'] },

  // === 12. Memory, Translation, Navigation, Calendar, Announcements, Media, Reports, Backup (14) ===
  { id: 'MT01', group: 'memory_translation_nav_tools', input: 'كنا بنتكلم في إيه', expectedKinds: ['memory_recall'] },
  { id: 'MT02', group: 'memory_translation_nav_tools', input: 'ارجع للموضوع اللي كنا بنتكلم فيه', expectedKinds: ['memory_recall'] },
  { id: 'MT03', group: 'memory_translation_nav_tools', input: 'ترجم للإنجليزي: يوحنا 3:16', expectedKinds: ['translation_request'] },
  { id: 'MT04', group: 'memory_translation_nav_tools', input: 'translate to Arabic: God is love', expectedKinds: ['translation_request'] },
  { id: 'MT05', group: 'memory_translation_nav_tools', input: 'افتح مكتبة الترانيم', expectedKinds: ['app_navigation'] },
  { id: 'MT06', group: 'memory_translation_nav_tools', input: 'روح على الإعدادات', expectedKinds: ['app_navigation'] },
  { id: 'MT07', group: 'memory_translation_nav_tools', input: 'افتح الكتاب المقدس', expectedKinds: ['app_navigation'] },
  { id: 'MT08', group: 'memory_translation_nav_tools', input: 'افتح مكتبة الوسائط', expectedKinds: ['app_navigation'] },
  { id: 'MT09', group: 'memory_translation_nav_tools', input: 'اعمل إعلان اجتماع الصلاة الجمعة 7 مساءً', expectedKinds: ['announcement_request'] },
  { id: 'MT10', group: 'memory_translation_nav_tools', input: 'أضف حدث في التقويم مؤتمر الشباب', expectedKinds: ['calendar_request'] },
  { id: 'MT11', group: 'memory_translation_nav_tools', input: 'اعمل نسخة احتياطية', expectedKinds: ['backup_request'] },
  { id: 'MT12', group: 'memory_translation_nav_tools', input: 'افتح التقارير والإحصائيات', expectedKinds: ['reports_request'] },
  { id: 'MT13', group: 'memory_translation_nav_tools', input: 'طبق قالب العظة الهادئ', expectedKinds: ['template_request'] },
  { id: 'MT14', group: 'memory_translation_nav_tools', input: 'افتح ملف بوربوينت القيامة', expectedKinds: ['media_request'] },

  // === 13. Preach-Speech & Conversational False-Positive Guard (8) ===
  { id: 'FP01', group: 'false_positive_guard', input: 'سلام ونعمة يا جماعة أهلاً بكم', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
  { id: 'FP02', group: 'false_positive_guard', input: 'الرب يبارك حياتكم ويحفظ بيوتكم', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
  { id: 'FP03', group: 'false_positive_guard', input: 'صباح الخير كل سنة وأنتم طيبين', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
  { id: 'FP04', group: 'false_positive_guard', input: 'المسيح يحبك دائماً وهو معك', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
  { id: 'FP05', group: 'false_positive_guard', input: 'خلينا نصلي مع بعض دلوقتي بهدوء', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
  { id: 'FP06', group: 'false_positive_guard', input: 'شكراً لخدمتكم الجميلة وتعب محبتكم', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
  { id: 'FP07', group: 'false_positive_guard', input: 'إحنا النهاردة متجمعين في محبة المسيح', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
  { id: 'FP08', group: 'false_positive_guard', input: 'باركنا يا رب واجعلنا نوراً للعالم', expectedKinds: ['unified_search'], expectNoLiveDisplay: true },
];

test('Arabic & Egyptian Arabic 205+ Benchmark Suite (Intent, Book Fuzzy, Numbers, False Positives & Latency)', () => {
  assert.ok(CASES.length >= 200, `Expected at least 200 benchmark cases, got ${CASES.length}`);

  const allBooks = getBooks();
  assert.equal(allBooks.length, 66);

  let intentPassed = 0;
  let entityPassed = 0;
  let entityTotal = 0;
  let falsePositives = 0;
  let falsePositiveTotal = 0;
  const latenciesMs: number[] = [];
  const failures: string[] = [];

  for (const c of CASES) {
    const t0 = performance.now();
    const parsed = parseNaturalAgentIntent(c.input);
    let bookHitCode: string | undefined;
    let parsedNums: number[] = [];

    if (c.expectBookCode) {
      const bookMatches = matchBibleBooksFuzzy(c.input, allBooks);
      bookHitCode = bookMatches[0]?.book.code;
    }
    if (c.expectNumbers) {
      parsedNums = parseNumbersInOrder(c.input);
    }
    const elapsed = performance.now() - t0;
    latenciesMs.push(elapsed);

    const intentOk = c.expectedKinds.includes(parsed.kind);
    if (intentOk) {
      intentPassed += 1;
    } else {
      failures.push(`[${c.id}] intent mismatch for "${c.input}": expected=${c.expectedKinds.join('|')} got=${parsed.kind}`);
    }

    if (c.expectBookCode || c.expectNumbers || c.expectCleanContains) {
      entityTotal += 1;
      const bookOk = !c.expectBookCode || bookHitCode === c.expectBookCode;
      const numOk =
        !c.expectNumbers ||
        c.expectNumbers.every((n, i) => parsedNums[i] === n);
      const cleanOk =
        !c.expectCleanContains ||
        normalizeArabicRich(parsed.cleanSearchText).includes(normalizeArabicRich(c.expectCleanContains));

      if (bookOk && numOk && cleanOk) {
        entityPassed += 1;
      } else {
        failures.push(
          `[${c.id}] entity mismatch for "${c.input}": book=${bookHitCode}/${c.expectBookCode} nums=${JSON.stringify(parsedNums)}/${JSON.stringify(c.expectNumbers)} clean="${parsed.cleanSearchText}"`
        );
      }
    }

    if (c.expectNoLiveDisplay) {
      falsePositiveTotal += 1;
      if (parsed.wantsLiveDisplay || parsed.isDestructive || parsed.kind === 'bible_reference' || parsed.kind === 'hymn_request') {
        falsePositives += 1;
        failures.push(`[${c.id}] false positive live/command trigger for "${c.input}": kind=${parsed.kind} live=${parsed.wantsLiveDisplay}`);
      }
    }
  }

  // Canonical 66-book relative boundary verification
  assert.equal(resolveRelativeBookCode('EXO', 'next'), 'LEV');
  assert.equal(resolveRelativeBookCode('JHN', 'prev'), 'LUK');
  assert.equal(resolveRelativeBookCode('GEN', 'prev'), null);
  assert.equal(resolveRelativeBookCode('REV', 'next'), null);
  assert.equal(normalizeEgyptianDialect('افتحلي تكوين5'), 'افتح لي تكوين 5');
  assert.equal(collapseRepeatedChars('مرااث'), 'مراث');

  const intentAccuracy = intentPassed / CASES.length;
  const entityAccuracy = entityTotal > 0 ? entityPassed / entityTotal : 1;
  const falsePositiveRate = falsePositiveTotal > 0 ? falsePositives / falsePositiveTotal : 0;
  const sortedLat = [...latenciesMs].sort((a, b) => a - b);
  const avgLatencyMs = latenciesMs.reduce((s, v) => s + v, 0) / latenciesMs.length;
  const p95LatencyMs = sortedLat[Math.floor(sortedLat.length * 0.95)] || 0;

  console.log(
    `[Arabic Benchmark] cases=${CASES.length} intentAcc=${(intentAccuracy * 100).toFixed(1)}% entityAcc=${(entityAccuracy * 100).toFixed(1)}% fpRate=${(falsePositiveRate * 100).toFixed(1)}% avg=${avgLatencyMs.toFixed(3)}ms p95=${p95LatencyMs.toFixed(3)}ms`
  );

  assert.equal(failures.length, 0, `Benchmark failures:\n${failures.join('\n')}`);
  assert.ok(intentAccuracy >= 0.98, `Intent accuracy below threshold: ${intentAccuracy}`);
  assert.ok(entityAccuracy >= 0.98, `Entity accuracy below threshold: ${entityAccuracy}`);
  assert.equal(falsePositiveRate, 0, 'False positive rate on conversational sentences must be 0%');
  assert.ok(p95LatencyMs < 30, `NLU p95 latency too high: ${p95LatencyMs}ms`);
});
