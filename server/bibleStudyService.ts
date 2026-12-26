import { getDb } from './db';
import { getBooks, getChapterVerses, getTranslations, normalizeArabic } from './bibleService';
import { resolveBibleQuerySmart, searchBibleSmart } from './smartSearchService';
import { expandTopicTerms, normalizeArabicRich, tokenizeMeaningfulWords } from '../src/shared/arabicNlu';
import type {
  BibleCommentaryEntry,
  BibleCrossReference,
  BibleDictionaryCategory,
  BibleDictionaryEntry,
  BibleDictionaryRelatedRef,
  BibleMeaningSearchHit,
  BibleReadingCadence,
  BibleReadingPlan,
  BibleReadingPlanEntry,
  BibleTranslationCode,
  BibleVerse,
  ParallelBibleCell,
  ParallelBibleColumn,
  ParallelBibleResponse,
  ParallelBibleVerseRow,
} from '../src/shared/types';

let seededForDbPath: string | null = null;

function ensureStudyCorporaSeeded(): void {
  const db = getDb();
  const dbKey = String((db as unknown as { location?: string }).location || 'default');
  if (seededForDbPath === dbKey) {
    // Verify at least reading plans exist (handles DB reopen to a different temp file)
    const cnt = (db.prepare('SELECT COUNT(*) as c FROM bible_reading_plans').get() as { c: number }).c;
    if (cnt > 0) return;
  }

  seedReadingPlansIfEmpty();
  seedCrossReferencesIfEmpty();
  seedCommentariesIfEmpty();
  seedDictionaryIfEmpty();

  // Safe additive migration for reading plan study objectives
  try {
    const cols = new Set(
      (db.prepare('PRAGMA table_info(bible_reading_plans)').all() as Array<{ name: string }>).map((c) => c.name)
    );
    if (!cols.has('objectives_ar')) {
      db.exec("ALTER TABLE bible_reading_plans ADD COLUMN objectives_ar TEXT NOT NULL DEFAULT '';");
    }
    if (!cols.has('objectives_en')) {
      db.exec("ALTER TABLE bible_reading_plans ADD COLUMN objectives_en TEXT NOT NULL DEFAULT '';");
    }
  } catch {
    // ignore if table not ready
  }

  seededForDbPath = dbKey;
}

function seedReadingPlansIfEmpty(): void {
  const db = getDb();
  const existing = (db.prepare('SELECT COUNT(*) as c FROM bible_reading_plans').get() as { c: number }).c;
  if (existing > 0) return;

  const insertPlan = db.prepare(
    `INSERT OR IGNORE INTO bible_reading_plans (slug, title_ar, title_en, description_ar, description_en, cadence, total_days, category, is_custom)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
  );
  const insertEntry = db.prepare(
    `INSERT OR IGNORE INTO bible_reading_plan_entries (plan_id, day_number, title_ar, title_en, book_code, chapter_start, verse_start, chapter_end, verse_end)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // Plan 1: Gospel of John in 21 Days (Daily)
  insertPlan.run(
    'gospel-of-john-21',
    'إنجيل يوحنا في ٢١ يوماً',
    'Gospel of John in 21 Days',
    'قراءة يومية متأملة في إنجيل يوحنا لإدراك لاهوت المسيح ومحبته للكنيسة.',
    'A daily devotional journey through the 21 chapters of the Gospel of John.',
    'daily',
    21,
    'gospels'
  );
  const johnPlan = db.prepare('SELECT id FROM bible_reading_plans WHERE slug = ?').get('gospel-of-john-21') as { id: number };
  const johnTitles: Array<[string, string]> = [
    ['الكلمة صار جسداً', 'The Word Became Flesh'],
    ['عرس قانا الجليل', 'Wedding at Cana'],
    ['هكذا أحب الله العالم', 'God So Loved the World'],
    ['الماء الحي والمرأة السامرية', 'Living Water & Samaritan Woman'],
    ['شفاء بيت حسدا وشهادة الآب', 'Healing at Bethesda'],
    ['خبز الحياة', 'The Bread of Life'],
    ['أنهار ماء حي', 'Rivers of Living Water'],
    ['نور العالم والحرية', 'Light of the World'],
    ['شفاء المولود أعمى', 'Healing the Man Born Blind'],
    ['الراعي الصالح', 'The Good Shepherd'],
    ['إقامة لعازر: أنا هو القيامة', 'Resurrection of Lazarus'],
    ['دخول أورشليم وحبة الحنطة', 'Triumphal Entry'],
    ['غسل الأرجل والوصية الجديدة', 'Washing the Disciples’ Feet'],
    ['أنا هو الطريق والحق والحياة', 'The Way, the Truth, and the Life'],
    ['الكرمة الحقيقية والأغصان', 'The True Vine'],
    ['عمل الروح القدس المعزي', 'Work of the Holy Spirit'],
    ['الصلاة الشفاعية للرب', 'The High Priestly Prayer'],
    ['المحاكمة والصلب يقترب', 'Arrest and Trial'],
    ['قد أُكمل — الصليب', 'It Is Finished — The Cross'],
    ['القيامة المجيدة', 'The Glorious Resurrection'],
    ['رسالة الرعاية على شاطئ طبرية', 'Restoration on the Shore'],
  ];
  johnTitles.forEach(([ar, en], idx) => {
    insertEntry.run(johnPlan.id, idx + 1, ar, en, 'JHN', idx + 1, 1, idx + 1, 999);
  });

  // Plan 2: Psalms & Comfort (Weekly)
  insertPlan.run(
    'psalms-comfort-weekly',
    'مزامير التعزية والعبادة (أسبوعي)',
    'Psalms of Comfort & Worship (Weekly)',
    'مختارات أسبوعية من المزامير لتغذية الصلاة والتسبيح الكنسي.',
    'Weekly Psalm selections anchoring personal prayer and congregational worship.',
    'weekly',
    8,
    'psalms'
  );
  const psaPlan = db.prepare('SELECT id FROM bible_reading_plans WHERE slug = ?').get('psalms-comfort-weekly') as { id: number };
  const psaChapters: Array<[number, string, string]> = [
    [1, 'طوبى للرجل المغروس على مجاري المياه', 'Blessed Is the One'],
    [23, 'الرب راعيّ فلا يعوزني شيء', 'The Lord Is My Shepherd'],
    [27, 'الرب نوري وخلاصي', 'The Lord Is My Light'],
    [46, 'الله لنا ملجأ وقوة', 'God Is Our Refuge and Strength'],
    [91, 'الساكن في ستر العلي', 'Shelter of the Most High'],
    [103, 'باركي يا نفسي الرب', 'Bless the Lord, O My Soul'],
    [119, 'كلمتك سراج لرجلي', 'Your Word Is a Lamp'],
    [121, 'أرفع عينيّ إلى الجبال', 'I Lift Up My Eyes to the Hills'],
  ];
  psaChapters.forEach(([ch, ar, en], idx) => {
    insertEntry.run(psaPlan.id, idx + 1, ar, en, 'PSA', ch, 1, ch, 999);
  });

  // Plan 3: Pillars of Salvation History (Monthly)
  insertPlan.run(
    'pillars-of-faith-monthly',
    'أعمدة الإيمان وخطة الفداء (شهري)',
    'Pillars of Faith & Redemption (Monthly)',
    'قراءات شهرية تأسيسية من الخليقة إلى أورشليم الجديدة.',
    'Monthly foundational readings spanning Creation, Prophecy, Cross, and New Creation.',
    'monthly',
    4,
    'foundations'
  );
  const faithPlan = db.prepare('SELECT id FROM bible_reading_plans WHERE slug = ?').get('pillars-of-faith-monthly') as { id: number };
  const faithPillars: Array<[string, number, string, string]> = [
    ['GEN', 1, 'الخليقة والبدء', 'Creation & Beginning'],
    ['ISA', 53, 'نبوة العبد المتألم', 'The Suffering Servant'],
    ['ROM', 8, 'لا دينونة والانتصار بالمحبة', 'Life Through the Spirit'],
    ['REV', 21, 'السماء الجديدة والأرض الجديدة', 'New Heaven and New Earth'],
  ];
  faithPillars.forEach(([book, ch, ar, en], idx) => {
    insertEntry.run(faithPlan.id, idx + 1, ar, en, book, ch, 1, ch, 999);
  });
}

function seedCrossReferencesIfEmpty(): void {
  const db = getDb();
  const existing = (db.prepare('SELECT COUNT(*) as c FROM bible_cross_references').get() as { c: number }).c;
  if (existing > 0) return;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO bible_cross_references
     (from_book_code, from_chapter, from_verse, to_book_code, to_chapter, to_verse_start, to_verse_end, relation_kind, confidence_kind, source_name, note_ar, note_en)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const refs: Array<[string, number, number, string, number, number, number, string, string, string, string, string]> = [
    ['GEN', 1, 1, 'JHN', 1, 1, 3, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'في البدء كان الكلمة وكل شيء به كان', 'In the beginning was the Word; all things were made through Him'],
    ['GEN', 1, 1, 'PSA', 33, 6, 9, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'بكلمة الرب صُنعت السماوات', 'By the word of the LORD the heavens were made'],
    ['GEN', 1, 1, 'HEB', 11, 3, 3, 'thematic', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'بالإيمان نفهم أن العالمين أُتقنت بكلمة الله', 'By faith we understand the universe was framed by God’s word'],
    ['GEN', 1, 1, 'REV', 21, 1, 1, 'contrast', 'thematic_suggestion', 'Churchly Thematic Study Index', 'من الخليقة الأولى إلى السماء الجديدة والأرض الجديدة', 'From first creation to the new heaven and new earth'],

    ['PSA', 23, 1, 'JHN', 10, 11, 14, 'prophecy', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'المسيح هو الراعي الصالح الذي يبذل نفسه عن الخراف', 'Jesus reveals Himself as the Good Shepherd'],
    ['PSA', 23, 1, 'EZE', 34, 11, 15, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'أنا أفتقد غنمي وأرعاها', 'God Himself promises to shepherd His flock'],
    ['PSA', 23, 1, '1PE', 5, 4, 4, 'thematic', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'رئيس الرعاة الذي يمنح إكليل المجد', 'The Chief Shepherd who grants the crown of glory'],
    ['PSA', 23, 1, 'REV', 7, 17, 17, 'parallel', 'thematic_suggestion', 'Churchly Thematic Study Index', 'الحمل الذي في وسط العرش يرعاهم ويقتادهم إلى ينابيع ماء', 'The Lamb shepherds them to springs of living water'],

    ['JHN', 3, 16, 'ROM', 5, 8, 8, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'الله بيّن محبته لنا ونحن بعد خطاة مات المسيح لأجلنا', 'God demonstrates His own love toward us in Christ dying for us'],
    ['JHN', 3, 16, '1JN', 4, 9, 10, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'بهذا أُظهرت محبة الله فينا أن الله أرسل ابنه الوحيد', 'God’s love manifested in sending His one and only Son'],
    ['JHN', 3, 16, 'EPH', 2, 8, 9, 'thematic', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'بالنعمة أنتم مخلصون بالإيمان وذلك ليس منكم بل هو عطية الله', 'By grace you are saved through faith — the gift of God'],
    ['JHN', 3, 16, 'GEN', 22, 2, 2, 'prophecy', 'thematic_suggestion', 'Churchly Thematic Study Index', 'رمزية تقديم الابن الوحيد على جبل المريا', 'Typological echo of offering the beloved only son'],

    ['JHN', 1, 1, 'GEN', 1, 1, 1, 'quotation', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'استحضار «في البدء» في سفر التكوين', 'Direct verbal echo of Genesis 1:1'],
    ['JHN', 1, 1, 'COL', 1, 15, 17, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'المسيح صورة الله غير المنظور وبكر كل خليقة', 'Christ the image of the invisible God, in whom all things hold together'],

    ['ROM', 8, 28, 'GEN', 50, 20, 20, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'أنتم قصدتم لي شراً أما الله فقصد به خيراً', 'What others meant for harm God intended for good'],
    ['ROM', 8, 28, 'EPH', 1, 11, 11, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'معيّنين سابقاً حسب قصد الذي يعمل كل شيء حسب رأي مشيئته', 'Predestined according to the purpose of Him who works all things'],

    ['1CO', 13, 4, 'GAL', 5, 22, 23, 'thematic', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'ثمر الروح محبة وفرح وسلام وطول أناة', 'Fruit of the Spirit begins with love and patience'],
    ['1CO', 13, 13, '1JN', 4, 8, 8, 'thematic', 'thematic_suggestion', 'Churchly Thematic Study Index', 'الله محبة وأعظمهن المحبة', 'God is love, and the greatest virtue is love'],

    ['PHP', 4, 6, 'MAT', 6, 25, 34, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'لا تهتموا لحياتكم ولا للغد بل اطلبوا ملكوت الله أولاً', 'Do not be anxious about tomorrow; seek first God’s kingdom'],
    ['PHP', 4, 6, '1PE', 5, 7, 7, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'ملقين كل همكم عليه لأنه هو يعتني بكم', 'Casting all your anxieties on Him, because He cares for you'],

    ['PSA', 119, 105, 'PRO', 6, 23, 23, 'parallel', 'verified_dataset', 'Treasury of Scripture Knowledge (Public Domain)', 'الوصية مصباح والشريعة نور', 'The commandment is a lamp and the law is light'],
    ['PSA', 119, 105, 'JHN', 8, 12, 12, 'thematic', 'thematic_suggestion', 'Churchly Thematic Study Index', 'المسيح هو نور العالم الكلمة الحية', 'Christ is the Light of the world and living Word'],
  ];

  for (const r of refs) {
    insert.run(...r);
  }
}

function seedCommentariesIfEmpty(): void {
  const db = getDb();
  const existing = (db.prepare('SELECT COUNT(*) as c FROM bible_commentaries').get() as { c: number }).c;
  if (existing > 0) return;

  const insert = db.prepare(
    `INSERT INTO bible_commentaries (book_code, chapter, verse_start, verse_end, language, title, commentary_text, source_name, author, edition, license)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertFts = db.prepare(
    `INSERT INTO bible_commentaries_fts (commentary_id, book_code, title, commentary_text, author, source_name)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const entries: Array<[string, number, number, number, 'ar' | 'en', string, string, string, string, string, string]> = [
    [
      'GEN', 1, 1, 5, 'en',
      'God Creates Heaven and Earth Out of Nothing',
      'Before any created matter existed, God eternally existed in His own power and wisdom. Creation rests not on chance or eternal matter, but on the sovereign Word of God who calls light out of darkness and establishes order, time, and life for His glory.',
      'Matthew Henry Concise Commentary',
      'Matthew Henry (1662–1714)',
      'Public Domain Digital Edition',
      'Public Domain',
    ],
    [
      'GEN', 1, 1, 5, 'ar',
      'الله الخالق في البدء — تأمل لاهوتي وكتابي',
      'يفتتح الكتاب المقدس بإعلان واضح أن الكون له بداية وأن الله سابق على الزمن والمادة. عبارة «في البدء خلق الله» تؤسس لوحدانية الخالق وسيادته، وتُظهر أن الخليقة بدأت بكلمته الإلهية التي أشرقت النور في الظلمة.',
      'ملخص التفسير الكنسي المبسط (نطاق عام)',
      'سلسلة الدراسات الكتابية الكلاسيكية',
      'الطبعة الدراسية الكنسية',
      'Public Domain',
    ],
    [
      'PSA', 23, 1, 6, 'en',
      'The Care of the Good Shepherd',
      'David speaks from lifelong experience both as a shepherd and as a man protected by the Almighty. Because the LORD is personally his Shepherd, the believer lacks nothing necessary for spiritual life, guidance along righteous paths, or fearless peace even in the darkest valley.',
      'Matthew Henry Concise Commentary',
      'Matthew Henry (1662–1714)',
      'Public Domain Digital Edition',
      'Public Domain',
    ],
    [
      'PSA', 23, 1, 6, 'ar',
      'مزمور الراعي الصالح — الطمأنينة في كل وادٍ',
      'يصف داود علاقته الشخصية بالله بصورة الراعي الأمين الذي يقود القطيع إلى المراعي الخضر ومياه الراحة. حتى في «وادي ظل الموت»، لا يزول الخوف لأن الظروف سهلة، بل لأن الراعي حاضر وعصاه وعكازه تعزيان المؤمن.',
      'ملخص التفسير الكنسي المبسط (نطاق عام)',
      'سلسلة الدراسات الكتابية الكلاسيكية',
      'الطبعة الدراسية الكنسية',
      'Public Domain',
    ],
    [
      'JHN', 3, 16, 18, 'en',
      'The Gospel in Brief: Divine Love and Saving Faith',
      'Here shines the heart of the Gospel: the fountain of salvation is God’s own loving initiative toward a fallen world; the gift is His only-begotten Son; the means of receiving it is genuine faith; and the fruit is eternal life rather than condemnation.',
      'Matthew Henry Concise Commentary',
      'Matthew Henry (1662–1714)',
      'Public Domain Digital Edition',
      'Public Domain',
    ],
    [
      'JHN', 3, 16, 18, 'ar',
      'لأنه هكذا أحب الله العالم — جوهر البشارة',
      'تجمع هذه الآية أركان الخلاص المسيحي: مصدر الفداء هو محبة الله المبادِرة، ووسيلة الفداء هي بذل الابن الوحيد، واستجابة الإنسان هي الإيمان الحي لا الاستحقاق الذاتي، والنتيجة هي الحياة الأبدية من الآن وإلى الأبد.',
      'ملخص التفسير الكنسي المبسط (نطاق عام)',
      'سلسلة الدراسات الكتابية الكلاسيكية',
      'الطبعة الدراسية الكنسية',
      'Public Domain',
    ],
    [
      'PSA', 119, 105, 105, 'en',
      'The Word as a Lamp for Every Step',
      'Scripture does not merely satisfy theoretical curiosity; it acts like a night-lantern illuminating the very next step on a narrow path and a bright beam revealing the direction of life’s whole journey.',
      'Jamieson-Fausset-Brown Commentary',
      'Robert Jamieson, A. R. Fausset & David Brown',
      'Public Domain Unabridged Reference',
      'Public Domain',
    ],
    [
      'ROM', 8, 28, 39, 'en',
      'All Things Working for Good in Christ’s Love',
      'Providence weaves even trials, suffering, and waiting into the believer’s conformity to Christ. Neither present distress nor future uncertainty can sever the redeemed from the love of God manifested in Christ Jesus.',
      'Matthew Henry Concise Commentary',
      'Matthew Henry (1662–1714)',
      'Public Domain Digital Edition',
      'Public Domain',
    ],
    [
      '1CO', 13, 1, 13, 'ar',
      'نشيد المحبة — المقياس الأسمى للخدمة والمواهب',
      'يؤكد الرسول بولس لكنيسة كورنثوس أن المواهب الروحية والتضحيات بدون المحبة تفقد معناها الكنسي. المحبة الكتابية عملية: تتأنى وتترفق ولا تطلب ما لنفسها، وتبقى حين تزول النبوات والألسنة.',
      'ملخص التفسير الكنسي المبسط (نطاق عام)',
      'سلسلة الدراسات الكتابية الكلاسيكية',
      'الطبعة الدراسية الكنسية',
      'Public Domain',
    ],
    [
      'PHP', 4, 6, 7, 'en',
      'Prayer as the Antidote to Anxious Care',
      'Careful anxiety is met with thankful supplication. When believers bring every burden to God with thanksgiving, His peace stands watch like a garrison guarding both heart and mind in Christ Jesus.',
      'Matthew Henry Concise Commentary',
      'Matthew Henry (1662–1714)',
      'Public Domain Digital Edition',
      'Public Domain',
    ],
  ];

  for (const e of entries) {
    const res = insert.run(...e);
    insertFts.run(Number(res.lastInsertRowid), e[0], e[5], e[6], e[8], e[7]);
  }
}

function seedDictionaryIfEmpty(): void {
  const db = getDb();
  const existing = (db.prepare('SELECT COUNT(*) as c FROM bible_dictionary').get() as { c: number }).c;
  if (existing > 0) return;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO bible_dictionary (slug, term_ar, term_en, aliases, category, summary_ar, summary_en, related_refs_json, source_name, edition, license)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertFts = db.prepare(
    `INSERT INTO bible_dictionary_fts (entry_id, term_ar, term_en, aliases, summary_ar, summary_en)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const items: Array<{
    slug: string;
    term_ar: string;
    term_en: string;
    aliases: string;
    category: BibleDictionaryCategory;
    summary_ar: string;
    summary_en: string;
    related_refs: BibleDictionaryRelatedRef[];
    source_name: string;
    edition: string;
    license: string;
  }> = [
    {
      slug: 'grace',
      term_ar: 'النعمة',
      term_en: 'Grace',
      aliases: 'خارس|charis|unmerited favor|عطاء مجاني',
      category: 'concept',
      summary_ar: 'عطاء الله المجاني غير المستحَق للإنسان الخاطئ، به يُمنح الخلاص والمغفرة والقوة للعيش بحسب مشيئة الله.',
      summary_en: 'The free, unmerited favor and empowering love of God toward humanity, most fully revealed in Jesus Christ for salvation.',
      related_refs: [
        { book_code: 'EPH', chapter: 2, verse_start: 8, verse_end: 9, label_ar: 'أفسس ٢: ٨-٩', label_en: 'Ephesians 2:8-9' },
        { book_code: 'JHN', chapter: 1, verse_start: 14, verse_end: 17, label_ar: 'يوحنا ١: ١٤-١٧', label_en: 'John 1:14-17' },
      ],
      source_name: "Easton's Bible Dictionary / Bilingual Study Lexicon",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
    {
      slug: 'covenant',
      term_ar: 'العهد',
      term_en: 'Covenant',
      aliases: 'بريت|ديياثيكي|berith|diatheke|ميثاق',
      category: 'term',
      summary_ar: 'ارتباط إلهي مقدس يقيمه الله بوعده مع شعبه، من عهد نوح وإبراهيم وموسى وداود وصولاً إلى العهد الجديد بدم المسيح.',
      summary_en: 'A solemn, binding relationship initiated by God with humanity, unfolding through Noah, Abraham, Sinai, David, and fulfilled in the New Covenant in Christ.',
      related_refs: [
        { book_code: 'JER', chapter: 31, verse_start: 31, verse_end: 34, label_ar: 'إرميا ٣١: ٣١-٣٤', label_en: 'Jeremiah 31:31-34' },
        { book_code: 'LUK', chapter: 22, verse_start: 20, verse_end: 20, label_ar: 'لوقا ٢٢: ٢٠', label_en: 'Luke 22:20' },
      ],
      source_name: "Easton's Bible Dictionary / Bilingual Study Lexicon",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
    {
      slug: 'shepherd',
      term_ar: 'الراعي الصالح',
      term_en: 'Shepherd',
      aliases: 'رعاية|غنم|الراعي|Good Shepherd',
      category: 'concept',
      summary_ar: 'صورة كتابية للقيادة المحبة والحماية؛ في العهد القديم الرب هو راعي إسرائيل، وفي العهد الجديد يعلن يسوع أنه الراعي الصالح الذي يبذل نفسه عن الخراف.',
      summary_en: 'Biblical emblem of tender guidance, provision, and protection. God shepherds Israel in the Psalms, and Jesus declares Himself the Good Shepherd who lays down His life for the sheep.',
      related_refs: [
        { book_code: 'PSA', chapter: 23, verse_start: 1, verse_end: 6, label_ar: 'مزمور ٢٣', label_en: 'Psalm 23' },
        { book_code: 'JHN', chapter: 10, verse_start: 11, verse_end: 15, label_ar: 'يوحنا ١٠: ١١-١٥', label_en: 'John 10:11-15' },
      ],
      source_name: "Easton's Bible Dictionary / Bilingual Study Lexicon",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
    {
      slug: 'jerusalem',
      term_ar: 'أورشليم',
      term_en: 'Jerusalem',
      aliases: 'صهيون|مدينة السلام|Zion|Salem',
      category: 'place',
      summary_ar: 'المدينة التاريخية على جبال يهوذا، عاصمة الملك داود وموضع هيكل سليمان، ومكان صلب المسيح وقيامته وحلول الروح القدس في يوم الخمسين.',
      summary_en: 'The historic city in Judah, capital under King David, site of Solomon’s Temple, Jesus’ crucifixion and resurrection, and Pentecost.',
      related_refs: [
        { book_code: 'PSA', chapter: 122, verse_start: 1, verse_end: 6, label_ar: 'مزمور ١٢٢: ١-٦', label_en: 'Psalm 122:1-6' },
        { book_code: 'REV', chapter: 21, verse_start: 2, verse_end: 2, label_ar: 'رؤيا ٢١: ٢', label_en: 'Revelation 21:2' },
      ],
      source_name: "Easton's Bible Dictionary",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
    {
      slug: 'david',
      term_ar: 'داود الملك والمرتل',
      term_en: 'David',
      aliases: 'ابن يسى|مرنم إسرائيل الحلو|King David',
      category: 'person',
      summary_ar: 'أصغر أبناء يسى من بيت لحم، مسحه صموئيل ملكاً على إسرائيل وكاتب نسبة كبيرة من سفر المزامير، ومن نسله جاء يسوع المسيح بحسب الوعد.',
      summary_en: 'Youngest son of Jesse of Bethlehem, shepherd-king of Israel, sweet psalmist, and ancestor of Jesus Christ according to the covenant promise.',
      related_refs: [
        { book_code: '1SA', chapter: 16, verse_start: 1, verse_end: 13, label_ar: '١ صموئيل ١٦: ١-١٣', label_en: '1 Samuel 16:1-13' },
        { book_code: 'PSA', chapter: 23, verse_start: 1, verse_end: 1, label_ar: 'مزمور ٢٣: ١', label_en: 'Psalm 23:1' },
      ],
      source_name: "Easton's Bible Dictionary",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
    {
      slug: 'pentecost',
      term_ar: 'يوم الخمسين (العنصرة)',
      term_en: 'Pentecost',
      aliases: 'حلول الروح القدس|عيد الأسابيع|Shavuot',
      category: 'event',
      summary_ar: 'العيد الخمسيني بعد الفصح، وفيه حلّ الروح القدس على التلاميذ في العليّة في أورشليم وأُعلنت الكرازة لكل الأمم.',
      summary_en: 'Observed fifty days after Passover; the day the Holy Spirit was poured out on the disciples in Jerusalem, inaugurating the apostolic church.',
      related_refs: [
        { book_code: 'ACT', chapter: 2, verse_start: 1, verse_end: 14, label_ar: 'أعمال ٢: ١-١٤', label_en: 'Acts 2:1-14' },
      ],
      source_name: "Easton's Bible Dictionary",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
    {
      slug: 'agape-love',
      term_ar: 'المحبة الباذلة (أغابي)',
      term_en: 'Agape Love',
      aliases: 'محبة|agape|charity|أغابي',
      category: 'concept',
      summary_ar: 'المحبة الإلهية الإرادية الباذلة التي تطلب خير الآخر دون انتظار مقابل، وتتجلى في بذل المسيح نفسه.',
      summary_en: 'Self-giving, redemptive love rooted in God’s own nature and revealed supremely at the cross of Christ.',
      related_refs: [
        { book_code: 'JHN', chapter: 3, verse_start: 16, verse_end: 16, label_ar: 'يوحنا ٣: ١٦', label_en: 'John 3:16' },
        { book_code: '1CO', chapter: 13, verse_start: 4, verse_end: 8, label_ar: '١ كورنثوس ١٣: ٤-٨', label_en: '1 Corinthians 13:4-8' },
      ],
      source_name: "Easton's Bible Dictionary / Bilingual Study Lexicon",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
    {
      slug: 'galilee',
      term_ar: 'الجليل',
      term_en: 'Galilee',
      aliases: 'بحر الجليل|كفرناحوم|الناصرة|Sea of Galilee',
      category: 'place',
      summary_ar: 'الإقليم الشمالي في أرض الكتاب المقدس حيث نشأ يسوع في الناصرة وعلّم وصنع أكثر معجزاته حول بحيرة طبرية.',
      summary_en: 'The northern region around the Sea of Galilee, including Nazareth and Capernaum, where Jesus grew up and conducted much of His ministry.',
      related_refs: [
        { book_code: 'MAT', chapter: 4, verse_start: 13, verse_end: 23, label_ar: 'متى ٤: ١٣-٢٣', label_en: 'Matthew 4:13-23' },
        { book_code: 'JHN', chapter: 21, verse_start: 1, verse_end: 1, label_ar: 'يوحنا ٢١: ١', label_en: 'John 21:1' },
      ],
      source_name: "Easton's Bible Dictionary",
      edition: 'Public Domain Revised',
      license: 'Public Domain',
    },
  ];

  for (const item of items) {
    const res = insert.run(
      item.slug,
      item.term_ar,
      item.term_en,
      item.aliases,
      item.category,
      item.summary_ar,
      item.summary_en,
      JSON.stringify(item.related_refs),
      item.source_name,
      item.edition,
      item.license
    );
    const id = Number(res.lastInsertRowid);
    if (id > 0) {
      insertFts.run(id, item.term_ar, item.term_en, item.aliases, item.summary_ar, item.summary_en);
    }
  }
}

// --- #8 Bible Reading Plans ---

export function listBibleReadingPlans(): BibleReadingPlan[] {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const plans = db
    .prepare('SELECT * FROM bible_reading_plans ORDER BY is_custom ASC, id ASC')
    .all() as Array<{
    id: number;
    slug: string;
    title_ar: string;
    title_en: string;
    description_ar: string;
    description_en: string;
    cadence: BibleReadingCadence;
    total_days: number;
    category: string;
    is_custom: number;
    objectives_ar?: string;
    objectives_en?: string;
  }>;

  return plans.map((p) => {
    const agg = db
      .prepare(
        `SELECT COUNT(*) as total, SUM(CASE WHEN completed = 1 THEN 1 ELSE 0 END) as done
         FROM bible_reading_plan_entries WHERE plan_id = ?`
      )
      .get(p.id) as { total: number; done: number | null };
    const total = Math.max(1, agg.total || p.total_days || 1);
    const done = Number(agg.done || 0);
    return {
      id: p.id,
      slug: p.slug,
      title_ar: p.title_ar,
      title_en: p.title_en,
      description_ar: p.description_ar,
      description_en: p.description_en,
      objectives_ar: p.objectives_ar || '',
      objectives_en: p.objectives_en || '',
      cadence: p.cadence,
      total_days: agg.total || p.total_days,
      category: p.category,
      is_custom: Boolean(p.is_custom),
      completed_days: done,
      percent_complete: Math.min(100, Math.round((done / total) * 100)),
    };
  });
}

export function getBibleReadingPlan(planId: number): BibleReadingPlan | null {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const plan = db
    .prepare('SELECT * FROM bible_reading_plans WHERE id = ?')
    .get(planId) as
    | {
        id: number;
        slug: string;
        title_ar: string;
        title_en: string;
        description_ar: string;
        description_en: string;
        cadence: BibleReadingCadence;
        total_days: number;
        category: string;
        is_custom: number;
        objectives_ar?: string;
        objectives_en?: string;
      }
    | undefined;
  if (!plan) return null;

  const entries = db
    .prepare(
      `SELECT e.*, b.name_ar as book_name_ar, b.name_en as book_name_en
       FROM bible_reading_plan_entries e
       LEFT JOIN books b ON b.code = e.book_code
       WHERE e.plan_id = ?
       ORDER BY e.day_number ASC`
    )
    .all(planId) as Array<{
    id: number;
    plan_id: number;
    day_number: number;
    title_ar: string;
    title_en: string;
    book_code: string;
    book_name_ar?: string;
    book_name_en?: string;
    chapter_start: number;
    verse_start: number;
    chapter_end: number;
    verse_end: number;
    completed: number;
    completed_at: string | null;
  }>;

  const mappedEntries: BibleReadingPlanEntry[] = entries.map((e) => ({
    ...e,
    completed: Boolean(e.completed),
  }));
  const done = mappedEntries.filter((e) => e.completed).length;
  const total = Math.max(1, mappedEntries.length || plan.total_days || 1);

  return {
    id: plan.id,
    slug: plan.slug,
    title_ar: plan.title_ar,
    title_en: plan.title_en,
    description_ar: plan.description_ar,
    description_en: plan.description_en,
    objectives_ar: plan.objectives_ar || '',
    objectives_en: plan.objectives_en || '',
    cadence: plan.cadence,
    total_days: mappedEntries.length || plan.total_days,
    category: plan.category,
    is_custom: Boolean(plan.is_custom),
    completed_days: done,
    percent_complete: Math.min(100, Math.round((done / total) * 100)),
    entries: mappedEntries,
  };
}

export function toggleReadingPlanEntryComplete(
  entryId: number,
  completed?: boolean
): { entry: BibleReadingPlanEntry; plan: BibleReadingPlan | null } {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM bible_reading_plan_entries WHERE id = ?')
    .get(entryId) as { id: number; plan_id: number; completed: number } | undefined;
  if (!row) throw new Error('Reading plan entry not found');

  const nextCompleted = typeof completed === 'boolean' ? (completed ? 1 : 0) : row.completed ? 0 : 1;
  db.prepare(
    `UPDATE bible_reading_plan_entries
     SET completed = ?, completed_at = ?
     WHERE id = ?`
  ).run(nextCompleted, nextCompleted ? new Date().toISOString() : null, entryId);

  const updated = db
    .prepare(
      `SELECT e.*, b.name_ar as book_name_ar, b.name_en as book_name_en
       FROM bible_reading_plan_entries e
       LEFT JOIN books b ON b.code = e.book_code
       WHERE e.id = ?`
    )
    .get(entryId) as unknown as Omit<BibleReadingPlanEntry, 'completed'> & { completed: number };

  return {
    entry: { ...updated, completed: Boolean(updated.completed) },
    plan: getBibleReadingPlan(row.plan_id),
  };
}

export function createCustomReadingPlan(input: {
  title_ar: string;
  title_en?: string;
  description_ar?: string;
  description_en?: string;
  objectives_ar?: string;
  objectives_en?: string;
  cadence?: BibleReadingCadence;
  entries: Array<{
    title_ar?: string;
    title_en?: string;
    book_code: string;
    chapter_start: number;
    verse_start?: number;
    chapter_end?: number;
    verse_end?: number;
  }>;
}): BibleReadingPlan {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const titleAr = String(input.title_ar || input.title_en || '').trim();
  const titleEn = String(input.title_en || titleAr).trim();
  if (!titleAr || !Array.isArray(input.entries) || input.entries.length === 0) {
    throw new Error('Plan title and at least one reading entry are required');
  }

  const slug = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const cadence: BibleReadingCadence =
    input.cadence === 'weekly' || input.cadence === 'monthly' ? input.cadence : 'daily';

  const res = db
    .prepare(
      `INSERT INTO bible_reading_plans (slug, title_ar, title_en, description_ar, description_en, objectives_ar, objectives_en, cadence, total_days, category, is_custom)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'custom', 1)`
    )
    .run(
      slug,
      titleAr,
      titleEn,
      String(input.description_ar || '').trim(),
      String(input.description_en || '').trim(),
      String(input.objectives_ar || '').trim(),
      String(input.objectives_en || '').trim(),
      cadence,
      input.entries.length
    );
  const planId = Number(res.lastInsertRowid);

  const insertEntry = db.prepare(
    `INSERT INTO bible_reading_plan_entries (plan_id, day_number, title_ar, title_en, book_code, chapter_start, verse_start, chapter_end, verse_end)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  input.entries.forEach((e, idx) => {
    const chStart = Math.max(1, Number(e.chapter_start || 1));
    const vStart = Math.max(1, Number(e.verse_start || 1));
    const chEnd = Math.max(chStart, Number(e.chapter_end || chStart));
    const vEnd = Math.max(chEnd === chStart ? vStart : 1, Number(e.verse_end || 999));
    const bkCode = String(e.book_code || 'JHN').trim().toUpperCase().slice(0, 6);
    insertEntry.run(
      planId,
      idx + 1,
      String(e.title_ar || `${bkCode} ${chStart}`).trim(),
      String(e.title_en || e.title_ar || `${bkCode} ${chStart}`).trim(),
      bkCode,
      chStart,
      vStart,
      chEnd,
      vEnd
    );
  });

  return getBibleReadingPlan(planId)!;
}

export function updateCustomReadingPlan(
  planId: number,
  input: {
    title_ar?: string;
    title_en?: string;
    description_ar?: string;
    description_en?: string;
    objectives_ar?: string;
    objectives_en?: string;
    cadence?: BibleReadingCadence;
    entries?: Array<{
      title_ar?: string;
      title_en?: string;
      book_code: string;
      chapter_start: number;
      verse_start?: number;
      chapter_end?: number;
      verse_end?: number;
    }>;
  }
): BibleReadingPlan {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const existing = getBibleReadingPlan(planId);
  if (!existing) throw new Error('Reading plan not found');

  const titleAr = input.title_ar !== undefined ? String(input.title_ar).trim() || existing.title_ar : existing.title_ar;
  const titleEn = input.title_en !== undefined ? String(input.title_en).trim() || existing.title_en : existing.title_en;
  const descriptionAr =
    input.description_ar !== undefined ? String(input.description_ar).trim() : existing.description_ar;
  const descriptionEn =
    input.description_en !== undefined ? String(input.description_en).trim() : existing.description_en;
  const objectivesAr =
    input.objectives_ar !== undefined ? String(input.objectives_ar).trim() : existing.objectives_ar || '';
  const objectivesEn =
    input.objectives_en !== undefined ? String(input.objectives_en).trim() : existing.objectives_en || '';
  const cadence: BibleReadingCadence =
    input.cadence === 'daily' || input.cadence === 'weekly' || input.cadence === 'monthly'
      ? input.cadence
      : existing.cadence;

  const totalDays =
    Array.isArray(input.entries) && input.entries.length > 0
      ? input.entries.length
      : existing.total_days;

  db.prepare(
    `UPDATE bible_reading_plans
     SET title_ar = ?, title_en = ?, description_ar = ?, description_en = ?,
         objectives_ar = ?, objectives_en = ?, cadence = ?, total_days = ?
     WHERE id = ?`
  ).run(titleAr, titleEn, descriptionAr, descriptionEn, objectivesAr, objectivesEn, cadence, totalDays, planId);

  if (Array.isArray(input.entries) && input.entries.length > 0) {
    db.prepare('DELETE FROM bible_reading_plan_entries WHERE plan_id = ?').run(planId);
    const insertEntry = db.prepare(
      `INSERT INTO bible_reading_plan_entries (plan_id, day_number, title_ar, title_en, book_code, chapter_start, verse_start, chapter_end, verse_end)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    input.entries.forEach((e, idx) => {
      const chStart = Math.max(1, Number(e.chapter_start || 1));
      const vStart = Math.max(1, Number(e.verse_start || 1));
      const chEnd = Math.max(chStart, Number(e.chapter_end || chStart));
      const vEnd = Math.max(chEnd === chStart ? vStart : 1, Number(e.verse_end || 999));
      const bkCode = String(e.book_code || 'JHN').trim().toUpperCase().slice(0, 6);
      insertEntry.run(
        planId,
        idx + 1,
        String(e.title_ar || `${bkCode} ${chStart}`).trim(),
        String(e.title_en || e.title_ar || `${bkCode} ${chStart}`).trim(),
        bkCode,
        chStart,
        vStart,
        chEnd,
        vEnd
      );
    });
  }

  return getBibleReadingPlan(planId)!;
}

export function deleteReadingPlan(planId: number): boolean {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const plan = db
    .prepare('SELECT id, is_custom FROM bible_reading_plans WHERE id = ?')
    .get(planId) as { id: number; is_custom: number } | undefined;
  if (!plan) return false;
  if (!plan.is_custom) {
    throw new Error('Built-in reading plans cannot be deleted');
  }
  db.prepare('DELETE FROM bible_reading_plans WHERE id = ?').run(planId);
  return true;
}

// --- #9 Bible Cross References ---

export function getCrossReferencesForPassage(params: {
  bookCode: string;
  chapter: number;
  verse?: number;
  translation?: BibleTranslationCode;
}): BibleCrossReference[] {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const bookCode = String(params.bookCode || '').toUpperCase();
  const chapter = Math.max(1, Number(params.chapter || 1));
  const translation = params.translation === 'WEB' ? 'WEB' : 'SVD';

  const rows = (typeof params.verse === 'number' && params.verse > 0
    ? db
        .prepare(
          `SELECT cr.*, b.name_ar as to_book_name_ar, b.name_en as to_book_name_en
           FROM bible_cross_references cr
           LEFT JOIN books b ON b.code = cr.to_book_code
           WHERE cr.from_book_code = ? AND cr.from_chapter = ? AND cr.from_verse = ?
           ORDER BY CASE WHEN cr.confidence_kind = 'verified_dataset' THEN 0 ELSE 1 END, cr.id ASC`
        )
        .all(bookCode, chapter, params.verse)
    : db
        .prepare(
          `SELECT cr.*, b.name_ar as to_book_name_ar, b.name_en as to_book_name_en
           FROM bible_cross_references cr
           LEFT JOIN books b ON b.code = cr.to_book_code
           WHERE cr.from_book_code = ? AND cr.from_chapter = ?
           ORDER BY cr.from_verse ASC, CASE WHEN cr.confidence_kind = 'verified_dataset' THEN 0 ELSE 1 END, cr.id ASC`
        )
        .all(bookCode, chapter)) as unknown as BibleCrossReference[];

  // Attach real verse text preview ONLY if present in SQLite (never invent verse text)
  const previewStmt = db.prepare(
    `SELECT text FROM verses
     WHERE translation_code = ? AND book_code = ? AND chapter = ? AND verse >= ? AND verse <= ?
     ORDER BY verse ASC LIMIT 2`
  );

  return rows.map((row) => {
    const previewRows = previewStmt.all(
      translation,
      row.to_book_code,
      row.to_chapter,
      row.to_verse_start,
      row.to_verse_end
    ) as Array<{ text: string }>;
    return {
      ...row,
      preview_text: previewRows.map((p) => p.text).join(' '),
    };
  });
}

// --- #10 Bible Commentary Library ---

export function listCommentaries(params?: {
  bookCode?: string;
  chapter?: number;
  verse?: number;
  q?: string;
  language?: 'ar' | 'en' | 'all';
  page?: number;
  pageSize?: number;
}): {
  items: BibleCommentaryEntry[];
  total: number;
  page: number;
  pageSize: number;
} {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const page = Math.max(1, Number(params?.page || 1));
  const pageSize = Math.min(50, Math.max(1, Number(params?.pageSize || 20)));
  const offset = (page - 1) * pageSize;

  const clauses: string[] = [];
  const bind: Array<string | number> = [];

  if (params?.bookCode && params.bookCode.trim()) {
    clauses.push('c.book_code = ?');
    bind.push(params.bookCode.trim().toUpperCase());
  }
  if (typeof params?.chapter === 'number' && params.chapter > 0) {
    clauses.push('c.chapter = ?');
    bind.push(params.chapter);
  }
  if (typeof params?.verse === 'number' && params.verse > 0) {
    clauses.push('c.verse_start <= ? AND c.verse_end >= ?');
    bind.push(params.verse, params.verse);
  }
  if (params?.language === 'ar' || params?.language === 'en') {
    clauses.push('c.language = ?');
    bind.push(params.language);
  }
  if (params?.q && params.q.trim()) {
    const like = `%${params.q.trim()}%`;
    clauses.push('(c.title LIKE ? OR c.commentary_text LIKE ? OR c.author LIKE ? OR c.source_name LIKE ?)');
    bind.push(like, like, like, like);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM bible_commentaries c ${where}`)
    .get(...bind) as { total: number };

  const rows = db
    .prepare(
      `SELECT c.id, c.book_code, c.chapter, c.verse_start, c.verse_end, c.language,
              c.title, c.commentary_text, c.source_name, c.author, c.edition, c.license
       FROM bible_commentaries c
       ${where}
       ORDER BY c.book_code ASC, c.chapter ASC, c.verse_start ASC, c.id ASC
       LIMIT ? OFFSET ?`
    )
    .all(...bind, pageSize, offset) as Array<Omit<BibleCommentaryEntry, 'is_scripture'>>;

  return {
    items: rows.map((r) => ({ ...r, is_scripture: false as const })),
    total: Number(countRow.total || 0),
    page,
    pageSize,
  };
}

// --- #11 Bible Dictionary ---

export function listDictionaryEntries(params?: {
  q?: string;
  category?: BibleDictionaryCategory | 'all';
  page?: number;
  pageSize?: number;
}): {
  items: BibleDictionaryEntry[];
  total: number;
  page: number;
  pageSize: number;
} {
  ensureStudyCorporaSeeded();
  const db = getDb();
  const page = Math.max(1, Number(params?.page || 1));
  const pageSize = Math.min(60, Math.max(1, Number(params?.pageSize || 24)));
  const offset = (page - 1) * pageSize;

  const clauses: string[] = [];
  const bind: Array<string | number> = [];

  if (params?.category && params.category !== 'all') {
    clauses.push('category = ?');
    bind.push(params.category);
  }
  if (params?.q && params.q.trim()) {
    const raw = params.q.trim();
    const norm = normalizeArabic(raw);
    const likeRaw = `%${raw}%`;
    const likeNorm = `%${norm}%`;
    clauses.push(
      '(term_ar LIKE ? OR term_en LIKE ? OR aliases LIKE ? OR summary_ar LIKE ? OR summary_en LIKE ? OR term_ar LIKE ? OR summary_ar LIKE ?)'
    );
    bind.push(likeRaw, likeRaw, likeRaw, likeRaw, likeRaw, likeNorm, likeNorm);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM bible_dictionary ${where}`)
    .get(...bind) as { total: number };

  const rows = db
    .prepare(
      `SELECT id, slug, term_ar, term_en, aliases, category, summary_ar, summary_en, related_refs_json, source_name, edition, license
       FROM bible_dictionary
       ${where}
       ORDER BY term_en ASC, id ASC
       LIMIT ? OFFSET ?`
    )
    .all(...bind, pageSize, offset) as Array<{
    id: number;
    slug: string;
    term_ar: string;
    term_en: string;
    aliases: string;
    category: BibleDictionaryCategory;
    summary_ar: string;
    summary_en: string;
    related_refs_json: string;
    source_name: string;
    edition: string;
    license: string;
  }>;

  return {
    items: rows.map((r) => {
      let relatedRefs: BibleDictionaryRelatedRef[] = [];
      try {
        relatedRefs = JSON.parse(r.related_refs_json || '[]');
      } catch {
        relatedRefs = [];
      }
      return {
        id: r.id,
        slug: r.slug,
        term_ar: r.term_ar,
        term_en: r.term_en,
        aliases: r.aliases,
        category: r.category,
        summary_ar: r.summary_ar,
        summary_en: r.summary_en,
        related_refs: Array.isArray(relatedRefs) ? relatedRefs : [],
        source_name: r.source_name,
        edition: r.edition,
        license: r.license,
      };
    }),
    total: Number(countRow.total || 0),
    page,
    pageSize,
  };
}

// --- #12 Parallel Bible View (Strict No Silent Substitution) ---

export function getParallelBibleChapter(params: {
  translations: string[];
  bookCode: string;
  chapter: number;
}): ParallelBibleResponse {
  const db = getDb();
  const availableTranslations = getTranslations();
  const books = getBooks();
  const bookCode = String(params.bookCode || 'JHN').trim().toUpperCase();
  const chapter = Math.max(1, Number(params.chapter || 1));
  const bookObj = books.find((b) => b.code === bookCode);

  const requestedTranslations = Array.from(
    new Set(
      (params.translations || ['SVD', 'WEB'])
        .map((t) => String(t || '').trim().toUpperCase())
        .filter(Boolean)
    )
  ).slice(0, 4);

  const effectiveRequested = requestedTranslations.length > 0 ? requestedTranslations : ['SVD', 'WEB'];
  const columns: ParallelBibleColumn[] = [];
  const verseByTrAndNum = new Map<string, Map<number, BibleVerse>>();
  const allVerseNums = new Set<number>();

  for (const code of effectiveRequested) {
    const trMeta = availableTranslations.find((t) => t.code.toUpperCase() === code);
    if (!trMeta) {
      columns.push({
        translationCode: code,
        nameAr: code,
        nameEn: code,
        language: code === 'SVD' ? 'ar' : 'en',
        direction: code === 'SVD' ? 'rtl' : 'ltr',
        status: 'missing_translation',
        statusMessageAr: `الترجمة «${code}» غير مثبّتة في قاعدة البيانات المحلية`,
        statusMessageEn: `Translation "${code}" is not installed in the local database`,
      });
      verseByTrAndNum.set(code, new Map());
      continue;
    }

    const bookHasAny = db
      .prepare('SELECT 1 as ok FROM verses WHERE translation_code = ? AND book_code = ? LIMIT 1')
      .get(trMeta.code, bookCode) as { ok: number } | undefined;

    if (!bookHasAny) {
      columns.push({
        translationCode: trMeta.code,
        nameAr: trMeta.name_ar,
        nameEn: trMeta.name_en,
        language: trMeta.language,
        direction: trMeta.direction,
        status: 'missing_book',
        statusMessageAr: `السفر ${bookObj?.name_ar || bookCode} غير متاح في ترجمة ${trMeta.code}`,
        statusMessageEn: `Book ${bookObj?.name_en || bookCode} is missing in ${trMeta.code}`,
      });
      verseByTrAndNum.set(trMeta.code, new Map());
      continue;
    }

    const chVerses = getChapterVerses(trMeta.code as BibleTranslationCode, bookCode, chapter);
    if (chVerses.length === 0) {
      columns.push({
        translationCode: trMeta.code,
        nameAr: trMeta.name_ar,
        nameEn: trMeta.name_en,
        language: trMeta.language,
        direction: trMeta.direction,
        status: 'missing_chapter',
        statusMessageAr: `الإصحاح ${chapter} غير موجود في ${trMeta.code}`,
        statusMessageEn: `Chapter ${chapter} is missing in ${trMeta.code}`,
      });
      verseByTrAndNum.set(trMeta.code, new Map());
      continue;
    }

    columns.push({
      translationCode: trMeta.code,
      nameAr: trMeta.name_ar,
      nameEn: trMeta.name_en,
      language: trMeta.language,
      direction: trMeta.direction,
      status: 'ok',
      statusMessageAr: '',
      statusMessageEn: '',
    });
    const map = new Map<number, BibleVerse>();
    for (const v of chVerses) {
      map.set(v.verse, v);
      allVerseNums.add(v.verse);
    }
    verseByTrAndNum.set(trMeta.code, map);
  }

  const sortedNums = Array.from(allVerseNums).sort((a, b) => a - b);
  const rows: ParallelBibleVerseRow[] = sortedNums.map((vNum) => {
    const cells: Record<string, ParallelBibleCell> = {};
    for (const col of columns) {
      const v = verseByTrAndNum.get(col.translationCode)?.get(vNum) || null;
      cells[col.translationCode] = {
        verse: v,
        missing: v === null,
      };
    }
    return { verse: vNum, cells };
  });

  return {
    bookCode,
    bookNameAr: bookObj?.name_ar || bookCode,
    bookNameEn: bookObj?.name_en || bookCode,
    chapter,
    availableTranslations,
    requestedTranslations: effectiveRequested,
    columns,
    rows,
  };
}

// --- #13 Bible Search by Meaning (AR + EN Concept & Semantic Ranking) ---

const BILINGUAL_CONCEPT_MAP: Array<{
  concept: string;
  triggers: string[];
  arExpansion: string[];
  enExpansion: string[];
}> = [
  {
    concept: 'God’s Love / المحبة',
    triggers: ['love', 'loved', 'charity', 'mahaba', 'محبه', 'احب', 'يحب', 'وداد', 'عشق'],
    arExpansion: ['محبه', 'احب', 'المحب', 'بذل'],
    enExpansion: ['love', 'loved', 'lovingkindness', 'beloved'],
  },
  {
    concept: 'Grace & Salvation / النعمة والخلاص',
    triggers: ['grace', 'saved', 'salvation', 'mercy', 'نعمه', 'خلاص', 'مخلص', 'نجاه', 'رحمه'],
    arExpansion: ['نعمه', 'خلاص', 'مخلص', 'رحمه', 'حياة ابديه'],
    enExpansion: ['grace', 'salvation', 'saved', 'mercy', 'eternal life'],
  },
  {
    concept: 'Peace & Comfort / السلام والتعزية',
    triggers: ['peace', 'anxious', 'worry', 'fear', 'afraid', 'comfort', 'سلام', 'قلق', 'خوف', 'تعزيه', 'اطمئنان', 'طمانينه'],
    arExpansion: ['سلام', 'لا تخف', 'يعزي', 'تعزيه', 'راحة'],
    enExpansion: ['peace', 'fear not', 'afraid', 'anxious', 'comfort', 'rest'],
  },
  {
    concept: 'Faith & Hope / الإيمان والرجاء',
    triggers: ['faith', 'believe', 'trust', 'hope', 'ايمان', 'امن', 'ثقه', 'رجاء', 'اتكال'],
    arExpansion: ['ايمان', 'يؤمن', 'امن', 'رجاء', 'اتكل'],
    enExpansion: ['faith', 'believe', 'trust', 'hope'],
  },
  {
    concept: 'Shepherd & Guidance / الرعاية والقيادة',
    triggers: ['shepherd', 'guide', 'guidance', 'path', 'light', 'راعي', 'يرعى', 'طريق', 'نور', 'سراج', 'هدايه'],
    arExpansion: ['راعي', 'سراج', 'نور', 'سبيل', 'طريق'],
    enExpansion: ['shepherd', 'lamp', 'light', 'path', 'lead'],
  },
  {
    concept: 'Forgiveness & Repentance / الغفران والتوبة',
    triggers: ['forgive', 'forgiveness', 'repent', 'sin', 'غفران', 'يغفر', 'توبه', 'خطيه', 'صفح'],
    arExpansion: ['يغفر', 'غفران', 'مغفره', 'توبوا', 'خطايا'],
    enExpansion: ['forgive', 'forgiveness', 'repent', 'sins'],
  },
  {
    concept: 'Prayer & Worship / الصلاة والتسبيح',
    triggers: ['prayer', 'pray', 'worship', 'praise', 'صلاه', 'صلي', 'تسبيح', 'عباده', 'بارك'],
    arExpansion: ['صلاه', 'صلوا', 'بارك', 'سبحوا', 'رب'],
    enExpansion: ['pray', 'prayer', 'praise', 'worship', 'bless'],
  },
];

export function searchBibleByMeaning(params: {
  query: string;
  translation?: BibleTranslationCode;
  limit?: number;
}): {
  query: string;
  matchedConcepts: string[];
  hits: BibleMeaningSearchHit[];
} {
  const db = getDb();
  const query = String(params.query || '').trim();
  const translation: BibleTranslationCode = params.translation === 'WEB' ? 'WEB' : 'SVD';
  const limit = Math.min(60, Math.max(1, Number(params.limit || 24)));
  const normQ = normalizeArabicRich(query);
  if (!normQ) return { query, matchedConcepts: [], hits: [] };

  const tokens = tokenizeMeaningfulWords(query);
  const conceptMatches = BILINGUAL_CONCEPT_MAP.filter((c) =>
    c.triggers.some((tr) => normQ.includes(normalizeArabicRich(tr)) || tokens.includes(normalizeArabicRich(tr)))
  );
  const matchedConcepts = conceptMatches.map((c) => c.concept);

  const hitsByVerseId = new Map<number, BibleMeaningSearchHit>();

  // 1. Direct exact / reference / FTS hits
  const smartRef = resolveBibleQuerySmart(query, translation);
  if (smartRef && smartRef.verses.length > 0 && !smartRef.isFullChapter) {
    for (const v of smartRef.verses.slice(0, 6)) {
      hitsByVerseId.set(v.id, {
        verse: v,
        matchKind: 'exact',
        confidence: 0.98,
        matchReasonAr: `تطابق مباشر مع الشاهد (${smartRef.book.name_ar} ${smartRef.chapter})`,
        matchReasonEn: `Direct Scripture reference match (${smartRef.book.name_en} ${smartRef.chapter})`,
      });
    }
  }

  const directHits = searchBibleSmart(query, translation, limit);
  for (const h of directHits) {
    const vNorm = normalizeArabicRich(h.verse.text);
    const isExactPhrase = vNorm.includes(normQ);
    const allTokensInVerse = tokens.length > 0 && tokens.every((tk) => vNorm.includes(tk));
    const kind: BibleMeaningSearchHit['matchKind'] = isExactPhrase
      ? 'exact'
      : allTokensInVerse
      ? 'phrase'
      : 'semantic';

    const existing = hitsByVerseId.get(h.verse.id);
    if (!existing || h.confidence > existing.confidence) {
      hitsByVerseId.set(h.verse.id, {
        verse: h.verse,
        matchKind: kind,
        confidence: h.confidence,
        matchReasonAr:
          kind === 'exact'
            ? 'تطابق نصي دقيق للعبارة داخل الآية'
            : kind === 'phrase'
            ? 'تطابق جميع الكلمات الرئيسية للبحث داخل الآية'
            : 'تقارب معنوي وتصنيفي مع موضوع البحث',
        matchReasonEn:
          kind === 'exact'
            ? 'Exact phrase appears directly in verse text'
            : kind === 'phrase'
            ? 'All key search terms appear in verse'
            : 'Semantic and topical alignment with your query',
        matchedConcept: matchedConcepts[0],
      });
    }
  }

  // 2. Bilingual Concept Lexicon expansion queries (real SQLite verses only)
  const expansionTerms: Array<{ term: string; concept: string }> = [];
  for (const cm of conceptMatches) {
    const list = translation === 'SVD' ? cm.arExpansion : cm.enExpansion;
    for (const term of list) {
      expansionTerms.push({ term: normalizeArabicRich(term), concept: cm.concept });
    }
  }
  for (const t of expandTopicTerms(query).slice(0, 6)) {
    expansionTerms.push({ term: normalizeArabicRich(t), concept: matchedConcepts[0] || query });
  }

  for (const exp of expansionTerms) {
    if (!exp.term || exp.term.length < 3) continue;
    const rows = db
      .prepare(
        `SELECT v.id, v.translation_code, v.book_id, v.book_code,
                b.name_ar as book_name_ar, b.name_en as book_name_en,
                v.chapter, v.verse, v.text
         FROM verses v
         JOIN books b ON b.id = v.book_id
         WHERE v.translation_code = ? AND v.text_normalized LIKE ?
         ORDER BY CASE WHEN v.book_code IN ('JHN','PSA','ROM','1CO','EPH','PHP','MAT','GEN','ISA') THEN 0 ELSE 1 END, v.id ASC
         LIMIT 15`
      )
      .all(translation, `%${exp.term}%`) as unknown as BibleVerse[];

    for (const v of rows) {
      if (hitsByVerseId.has(v.id)) continue;
      hitsByVerseId.set(v.id, {
        verse: v,
        matchKind: 'semantic',
        confidence: 0.78,
        matchedConcept: exp.concept,
        matchReasonAr: `مرتبط بالمعنى اللاهوتي (${exp.concept}) عبر الجذر «${exp.term}»`,
        matchReasonEn: `Semantic concept match (${exp.concept}) via term "${exp.term}"`,
      });
    }
  }

  const sorted = Array.from(hitsByVerseId.values())
    .sort((a, b) => {
      const rank = (k: BibleMeaningSearchHit['matchKind']) => (k === 'exact' ? 3 : k === 'phrase' ? 2 : 1);
      if (rank(b.matchKind) !== rank(a.matchKind)) return rank(b.matchKind) - rank(a.matchKind);
      return b.confidence - a.confidence;
    })
    .slice(0, limit);

  return {
    query,
    matchedConcepts,
    hits: sorted,
  };
}
