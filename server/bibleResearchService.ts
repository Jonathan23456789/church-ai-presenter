// Normalized Biblical Research, Interpretation Methods, Theological Traditions & Patristic Summaries
// Strictly lightweight, attributed, honest about summaries vs direct historical quotes,
// and explicit when a passage has no curated local research entries.
import { getDb } from './db';
import type {
  BibleInterpretationMethod,
  BibleResearchBundle,
  BibleResearchCategory,
  BibleResearchEntry,
  BibleResearchEntryKind,
  BibleResearchRef,
  BibleTheologicalTradition,
  BibleTraditionGroup,
} from '../src/shared/types';

let researchSeededFor: string | null = null;

export function ensureBibleResearchSchema(): void {
  const db = getDb();
  const key = String((db as unknown as { location?: string }).location || 'default');
  if (researchSeededFor === key) {
    try {
      const cnt = (db.prepare('SELECT COUNT(*) as c FROM bible_interpretation_methods').get() as { c: number }).c;
      if (cnt > 0) return;
    } catch {
      researchSeededFor = null;
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS bible_interpretation_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      summary_ar TEXT NOT NULL,
      summary_en TEXT NOT NULL,
      approach_ar TEXT NOT NULL,
      approach_en TEXT NOT NULL,
      observations_ar TEXT NOT NULL DEFAULT '',
      observations_en TEXT NOT NULL DEFAULT '',
      limitations_ar TEXT NOT NULL DEFAULT '',
      limitations_en TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS bible_theological_traditions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      group_kind TEXT NOT NULL DEFAULT 'general'
        CHECK(group_kind IN ('patristic','orthodox','catholic','protestant','general')),
      name_ar TEXT NOT NULL,
      name_en TEXT NOT NULL,
      emphasis_ar TEXT NOT NULL,
      emphasis_en TEXT NOT NULL,
      diversity_note_ar TEXT NOT NULL DEFAULT '',
      diversity_note_en TEXT NOT NULL DEFAULT '',
      context_ar TEXT NOT NULL DEFAULT '',
      context_en TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS bible_research_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      book_code TEXT NOT NULL,
      chapter INTEGER NOT NULL,
      verse_start INTEGER NOT NULL DEFAULT 1,
      verse_end INTEGER NOT NULL DEFAULT 1,
      category TEXT NOT NULL
        CHECK(category IN ('method','historical','linguistic','tradition','patristic','difference')),
      method_slug TEXT,
      tradition_slug TEXT,
      entry_kind TEXT NOT NULL DEFAULT 'summary'
        CHECK(entry_kind IN ('direct_quote','summary','metadata')),
      is_patristic INTEGER NOT NULL DEFAULT 0,
      title_ar TEXT NOT NULL,
      title_en TEXT NOT NULL,
      body_ar TEXT NOT NULL,
      body_en TEXT NOT NULL,
      observations_ar TEXT NOT NULL DEFAULT '',
      observations_en TEXT NOT NULL DEFAULT '',
      limitations_ar TEXT NOT NULL DEFAULT '',
      limitations_en TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      work_title TEXT NOT NULL DEFAULT '',
      era TEXT NOT NULL DEFAULT '',
      source_name TEXT NOT NULL DEFAULT '',
      license TEXT NOT NULL DEFAULT 'Original Concise Summary / Public Domain Reference',
      supporting_refs_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_bible_research_ref
      ON bible_research_entries(book_code, chapter, verse_start, verse_end);
    CREATE INDEX IF NOT EXISTS idx_bible_research_cat
      ON bible_research_entries(category, method_slug, tradition_slug);
  `);

  seedInterpretationMethods();
  seedTheologicalTraditions();
  seedResearchEntries();
  researchSeededFor = key;
}

function seedInterpretationMethods(): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO bible_interpretation_methods
      (slug, name_ar, name_en, summary_ar, summary_en, approach_ar, approach_en, observations_ar, observations_en, limitations_ar, limitations_en, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const methods: Array<[string, string, string, string, string, string, string, string, string, string, string, number]> = [
    [
      'literal_grammatical',
      'الحرفي / النحوي',
      'Literal / Grammatical',
      'قراءة النص وفق معناه المباشر وبنيته النحوية والصرفية كما يفهمه القارئ الأصلي.',
      'Reads Scripture according to its plain grammatical sense and natural syntax as intended by the author.',
      'يتتبع القواعد اللغوية، والضمائر، وأزمنة الأفعال، وأدوات الربط قبل استخلاص أي تطبيق روحي.',
      'Examines grammar, verb tenses, conjunctions, and clause structure before drawing theological applications.',
      'يضبط حدود المعنى ويمنع تحميل النص تأويلات متعسفة.',
      'Anchors meaning to the text itself and guards against arbitrary readings.',
      'قد يغفل البُعد الشعري أو الرمزي إذا طُبق بجمود على النصوص المجازية أو الرؤيوية.',
      'Can flatten poetic, figurative, or apocalyptic passages if applied rigidly without genre awareness.',
      1,
    ],
    [
      'historical',
      'التاريخي والثقافي',
      'Historical / Cultural',
      'فهم الظروف الزمنية والجغرافية والاجتماعية والسياسية التي كُتب فيها السفر.',
      'Situates the passage in the historical, geographic, social, and cultural setting of its original audience.',
      'يبحث في هوية الكاتب والمخاطبين وتقاليد العصر القديم لفهم دلالة المفردات والأحداث.',
      'Studies authorship, audience, covenants, and Ancient Near Eastern or Greco-Roman customs.',
      'يكشف أسباب التحذيرات والوعود ويعيد للآية حيويتها الواقعية.',
      'Clarifies why warnings, metaphors, and promises mattered to first readers.',
      'الاعتماد الزائد على فرضيات تاريخية غير مؤكدة قد يحجب المعنى الكنسي المباشر.',
      'Over-reliance on speculative reconstructions can obscure the plain canonical text.',
      2,
    ],
    [
      'literary',
      'الأدبي',
      'Literary',
      'تحليل الجنس الأدبي للنص (سرد، شعر، مثل، رسالة، رؤيا) وبنيته وتكراراته.',
      'Analyzes genre (narrative, poetry, parable, epistle, apocalypse), structure, parallelism, and literary motifs.',
      'يميز بين الإيقاع الشعري والمجاز والحوار والسرد التاريخي، ويلاحظ الكلمات المفتاحية.',
      'Distinguishes poetic parallelism, metaphor, chiasm, dialogue, and narrative pacing.',
      'يساعد على تذوق جمال النص وفهم غرض الكاتب من ترتيب الأفكار.',
      'Illuminates how form and structure reinforce the author’s theological message.',
      'لا يكفي وحده للبت في الأسئلة العقائدية دون مقارنة ببقية الكتاب والسياق التاريخي.',
      'Should be paired with historical and canonical checks rather than treated as purely aesthetic.',
      3,
    ],
    [
      'linguistic',
      'اللغوي (العبري واليوناني)',
      'Linguistic',
      'الرجوع إلى دلالات الكلمات في العبرية والآرامية واليونانية ومقابلة الترجمات.',
      'Examines key Hebrew, Aramaic, or Greek terms and compares how translations render nuances.',
      'يحلل الجذور اللغوية والحقل الدلالي للكلمة دون افتراض معنى واحد ثابت في كل سياق.',
      'Traces semantic range and contextual usage while comparing accurate translations.',
      'يوضح فروقات دقيقة مثل أنواع المحبة أو معنى الكلمة/اللوغوس أو العهد.',
      'Highlights subtle nuances lost in any single translation (e.g., covenant terms, agape, logos).',
      'يتجنب "مغالطة الأصل اللغوي"؛ فالمعنى يتحدد بالسياق الحالي لا بالاشتقاق وحده.',
      'Must avoid the etymological fallacy: context determines meaning more than root history.',
      4,
    ],
    [
      'contextual',
      'السياقي',
      'Contextual',
      'فهم الآية ضمن الفقرة والإصحاح والسفر بأكمله قبل عزلها كشاهد مستقل.',
      'Interprets a verse inside its immediate paragraph, surrounding chapter, and whole book argument.',
      'يقرأ ما قبل الآية وما بعدها ليتابع تسلسل الحجة الفكرية للكاتب.',
      'Traces the argument before and after the verse to prevent proof-texting.',
      'يُعد من أهم ضوابط الأمانة في التعليم الكنسي وتحضير العظات.',
      'Prevents quoting verses out of context during teaching or devotional study.',
      'قد يحتاج القارئ لوقت أطول لقراءة الإصحاح كاملاً بدلاً من آية واحدة.',
      'Requires reading wider units rather than isolating single lines.',
      5,
    ],
    [
      'typological',
      'الرمزي النبوي (التيبولوجي)',
      'Typological',
      'قراءة أحداث وشخصيات العهد القديم كظلال ومقدمات حقيقية تتحقق في المسيح والعهد الجديد.',
      'Reads real Old Testament persons, events, and institutions as foreshadowing fulfillment in Christ.',
      'يركز على الاستمرارية التاريخية والفدائية بين العهدين (مثل الفصح والحمل والراعي).',
      'Builds on historical correspondence rooted in Scripture itself (e.g., Passover, Exodus, Shepherd).',
      'شائع في تفسير العهد الجديد نفسه وتقليد الآباء والليتورجيا الكنسية.',
      'Widely used by New Testament authors, Church Fathers, and historic liturgy.',
      'ينبغي تمييز الرموز المؤيَّدة كتابياً عن المقارنات الشخصية غير المنضبطة.',
      'Best anchored to correspondences actually attested in Scripture to avoid forced parallels.',
      6,
    ],
    [
      'allegorical',
      'المجازي / الروحي (الأليغوري)',
      'Allegorical',
      'منهج كلاسيكي (لا سيما مدرسة الإسكندرية) يستنبط معاني روحية وأخلاقية وراء ظاهر القصة.',
      'Classical patristic method (notably Alexandrian) uncovering deeper spiritual meanings beneath the letter.',
      'لا يلغي النص في التقليد الأرثوذكسي، بل يبني عليه تأملاً في النفس والكنيسة والمسيح.',
      'Used in early Christian exegesis to explore Christological and spiritual depth for the Church.',
      'أثرى العظات والتأملات الروحية عبر قرون خاصة في المزامير ونشيد الأنشاد.',
      'Enriched centuries of Christian homilies, spirituality, and liturgical reflection.',
      'يفقد المصداقية التاريخية إذا أُلغي المعنى الحرفي أو تُرك دون ضابط قانون الإيمان.',
      'Can become subjective if divorced from the literal sense and canonical coherence.',
      7,
    ],
    [
      'symbolic',
      'الرمزي (الصور والاستعارات)',
      'Symbolic',
      'تفسير الصور والأرقام والرؤى والاستعارات في أسفار مثل المزامير وحزقيال والرؤيا.',
      'Interprets imagery, numbers, visions, and metaphors especially in Psalms, prophets, and Revelation.',
      'يستمد دلالة الرمز من استخدامه في بقية الكتاب المقدس لا من التخيّل الحديث.',
      'Draws the meaning of symbols from biblical usage across Old and New Testaments.',
      'أساسي لفهم أدب الرؤيا والنبوءات المشحونة بالصور اللاهوتية.',
      'Essential for reading apocalyptic literature and poetic theology accurately.',
      'يظل تحديد الرموز في بعض النبوءات موضع تنوع في التفسير بين المدارس المسيحية.',
      'Specific applications of certain prophetic symbols remain debated across traditions.',
      8,
    ],
    [
      'canonical',
      'القانوني / اللاهوت الكتابي',
      'Canonical / Biblical-Theological',
      'قراءة النص في ضوء وحدة الكتاب المقدس كله وقصة الخلاص من التكوين إلى الرؤيا.',
      'Reads a passage within the whole canon of Scripture and the unfolding story of redemption.',
      'يقارن النصوص المتوازية والمتكاملة ليدرس كيف يفسر الكتاب المقدس نفسه.',
      'Compares parallel texts across the canon to trace creation, covenant, redemption, and new creation.',
      'يبرز التكامل بين العهد القديم والعهد الجديد ويوازن العقيدة.',
      'Highlights unity between Old and New Testaments and guards theological balance.',
      'لا يجوز أن يطمس صوت كل سفر الخاص وخصائصه التاريخية.',
      'Should not erase the distinctive voice and historical context of each individual book.',
      9,
    ],
  ];

  for (const m of methods) stmt.run(...m);
}

function seedTheologicalTraditions(): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO bible_theological_traditions
      (slug, group_kind, name_ar, name_en, emphasis_ar, emphasis_en, diversity_note_ar, diversity_note_en, context_ar, context_en, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const traditions: Array<[string, BibleTraditionGroup, string, string, string, string, string, string, string, string, number]> = [
    [
      'patristic',
      'patristic',
      'آباء الكنيسة الأوائل',
      'Early Church Fathers / Patristic',
      'قراءة كريستولوجية (مرتكزة على المسيح) وكنسية وليتورجية للكتاب المقدس مع احترام التقليد الرسولي.',
      'Christ-centered, ecclesial, and liturgical reading rooted in the apostolic rule of faith.',
      'ضمّ الآباء مدارس متنوعة: مدرسة الإسكندرية (ميالة للروحي/المجازي) ومدرسة أنطاكية (ميالة للنحوي/التاريخي).',
      'Includes distinct schools: Alexandrian (spiritual/allegorical) and Antiochene (historical/grammatical).',
      'القرنان الثاني إلى الثامن الميلاديين في الشرق والغرب.',
      '2nd–8th centuries AD across Alexandria, Antioch, Cappadocia, Syria, and North Africa.',
      1,
    ],
    [
      'eastern_orthodox',
      'orthodox',
      'الأرثوذكسية الشرقية (البيزنطية)',
      'Eastern Orthodox',
      'تفسير الكتاب ضمن حياة الكنيسة والليتورجيا وإجماع الآباء ومعنى التقديس والتأله بالنعمة (Theosis).',
      'Reads Scripture inside liturgical worship, patristic consensus, and union with God by grace (theosis).',
      'تختلف أساليب الوعاظ واللاهوتيين المعاصرين في توظيف النقد التاريخي والأدبي إلى جانب الآباء.',
      'Contemporary scholars vary in how they integrate historical-critical tools alongside patristic exegesis.',
      'امتداد التقليد البيزنطي والآباء الكبادوك ويوحنا ذهبي الفم.',
      'Rooted in Byzantine liturgical tradition, Cappadocian Fathers, and St. John Chrysostom.',
      2,
    ],
    [
      'oriental_orthodox',
      'orthodox',
      'الأرثوذكسية المشرقية (ومنها القبطية الأرثوذكسية)',
      'Oriental Orthodox (incl. Coptic Orthodox)',
      'تمسّك عميق بإرث مدرسة الإسكندرية (أثناسيوس وكيرلس) والقراءة الروحية والكنسية والليتورجية الموحّدة حول المسيح.',
      'Deeply anchored in Alexandrian heritage (St. Athanasius, St. Cyril of Alexandria), uniting literal, typological, and liturgical reading.',
      'تضم العائلة المشرقية القبطية والسريانية والأرمنية والإثيوبية والإريترية والهندية مع غنى طقوسي وتفسيري متنوع.',
      'Encompasses Coptic, Syriac, Armenian, Ethiopian, Eritrean, and Malankara traditions with rich liturgical diversity.',
      'مصر وسوريا وأرمينيا وإثيوبيا منذ العصر الرسولي.',
      'Historic apostolic churches of Egypt, Syria, Armenia, Ethiopia, and India.',
      3,
    ],
    [
      'roman_catholic',
      'catholic',
      'الكاثوليكية الرومانية',
      'Roman Catholic',
      'الجمع بين الكتاب المقدس والتقليد المقدس والتعليم الكنسي، وتمييز المعنى الحرفي والمعاني الروحية الثلاثة.',
      'Reads Scripture in harmony with Sacred Tradition and Magisterium, distinguishing literal and spiritual senses.',
      'توجد مدارس تفسيرية متنوعة بين النهج التاريخي الحديث واللاهوت الليتورجي والآبائي.',
      'Includes diverse currents ranging from modern historical-critical exegesis to patristic-liturgical theology.',
      'مرتبط بالآباء اللاتين (أوغسطينوس وإيرونيموس) والمجمع الفاتيكاني الثاني.',
      'Shaped by Latin Fathers (Augustine, Jerome), scholasticism, and Vatican II.',
      4,
    ],
    [
      'protestant',
      'protestant',
      'البروتستانتية (الإطار العام)',
      'Protestant (General)',
      'مركزية الكتاب المقدس كمرجع أعلى للإيمان (Sola Scriptura) وقابلية القراءة والفهم الروحي لكل مؤمن.',
      'Emphasizes the supreme authority of Scripture (Sola Scriptura) and accessibility to every believer.',
      'ليست البروتستانتية مذهباً واحداً؛ إذ تتنوع بين المصلحين واللوثريين والأنجليكان والمعمدانيين والخمسينيين.',
      'A broad umbrella encompassing Reformed, Lutheran, Anglican, Baptist, Wesleyan, and Pentecostal movements.',
      'انطلقت مع حركة الإصلاح في القرن السادس عشر وتنوعت عالمياً.',
      'Emerged from the 16th-century Reformation and developed into diverse global traditions.',
      5,
    ],
    [
      'evangelical',
      'protestant',
      'الإنجيلية (Evangelical)',
      'Evangelical',
      'سلطان الكتاب المقدس ووضوح بشارة الخلاص بالنعمة والإيمان مع تركيز قوي على التفسير النحوي التاريخي والتطبيق الشخصي.',
      'Emphasizes biblical authority, the gospel of salvation in Christ, grammatical-historical study, and personal application.',
      'يوجد تنوع داخلي في مسائل ثانوية مثل الخليقة والأسرار والنبوءات والأدوار الكنسية.',
      'Internal diversity exists on creation interpretations, spiritual gifts, eschatology, and church polity.',
      'حركة عبر-طائفية حديثة ذات جذور إصلاحية وإحيائية.',
      'Cross-denominational movement with Reformation and revivalist roots.',
      6,
    ],
    [
      'reformed',
      'protestant',
      'المصلحون (Reformed)',
      'Reformed',
      'التركيز على سيادة الله، وعهد النعمة، ووحدة العهدين، والمنهج النحوي التاريخي مع لاهوت كتابي متماسك.',
      'Emphasizes God’s sovereignty, covenant theology, unity of the covenants, and disciplined exegesis.',
      'يتنوع المصلحون في تفاصيل الخليقة والليتورجيا وعلاقتهم بالفلسفة واللاهوت العام.',
      'Shows internal variation in liturgy, creation views, and civic theology.',
      'متجذر في لاهوت جون كالفن وإقرارات الإيمان المصلحية.',
      'Rooted in John Calvin and historic Reformed confessions.',
      7,
    ],
    [
      'lutheran',
      'protestant',
      'اللوثرية',
      'Lutheran',
      'التمييز بين الناموس والإنجيل، ومركزية التبرير بالإيمان والمسيح كقلب الكتاب المقدس كله.',
      'Reads Scripture through the Law/Gospel distinction with justification by faith and Christ at the center.',
      'تتباين الكنائس اللوثرية عالمياً بين المحافظة والتقدمية في القراءة التاريخية للنصوص.',
      'Global Lutheran bodies range from confessional traditionalists to mainline historical-critical scholars.',
      'متجذر في كتابات مارتن لوثر والاعترافات اللوثرية.',
      'Shaped by Martin Luther and the Book of Concord.',
      8,
    ],
    [
      'anglican',
      'protestant',
      'الأنجليكانية',
      'Anglican',
      'توازن الكتاب المقدس مع التقليد والعقل (المثلث الأنجليكاني) وتلاوة الكتاب يومياً في صلاة الكنيسة.',
      'Balances Scripture, Tradition, and Reason, embedding Bible reading into daily liturgical prayer.',
      'تجمع الأنجليكانية تيارات إنجيلية وكاثوليكية أنجليكية وتقليدية ومتنوعة.',
      'Encompasses evangelical, Anglo-Catholic, and broad-church interpretive sensibilities.',
      'تطورت منذ القرن السادس عشر ضمن تقليد كتاب الصلوات العامة.',
      'Developed from the English Reformation and the Book of Common Prayer.',
      9,
    ],
    [
      'baptist',
      'protestant',
      'المعمدانية',
      'Baptist',
      'سلطان الكتاب المقدس المباشر، واستقلالية الكنيسة المحلية، وقراءة العهد الجديد كمرشد للتلمذة والمعمودية بإيمان.',
      'Prioritizes direct scriptural authority, believer’s baptism, local church autonomy, and personal discipleship.',
      'تتنوع الكنائس المعمدانية بين لاهوت مصلح وويزلي وحر، وفي آراء نهاية الأزمنة.',
      'Spans Reformed Baptist, Arminian, and Free Will theological perspectives.',
      'ظهرت مطلع القرن السابع عشر وانتشرت عالمياً.',
      'Arose in the early 17th century with strong global missionary heritage.',
      10,
    ],
    [
      'pentecostal',
      'protestant',
      'الخمسينية والكاريزماتية',
      'Pentecostal / Charismatic',
      'القراءة العملية المؤمنة باستمرار عمل الروح القدس اليوم، والتركيز على التجديد الروحي والشفاء والشهادة.',
      'Highlights the ongoing work of the Holy Spirit, spiritual renewal, bold witness, and lived discipleship.',
      'يوجد تفاوت واضح في المدارس التفسيرية بين التركيز النحوي الأكاديمي والقراءة الاختبارية المباشرة.',
      'Ranges from rigorous pentecostal academic scholarship to devotional experiential preaching.',
      'نشأت مطلع القرن العشرين مع تأكيد على سفر أعمال الرسل.',
      'Flourished since the early 20th century with strong focus on Acts and Paul’s epistles.',
      11,
    ],
  ];

  for (const t of traditions) stmt.run(...t);
}

function seedResearchEntries(): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO bible_research_entries
      (slug, book_code, chapter, verse_start, verse_end, category, method_slug, tradition_slug, entry_kind, is_patristic,
       title_ar, title_en, body_ar, body_en, observations_ar, observations_en, limitations_ar, limitations_en,
       author, work_title, era, source_name, license, supporting_refs_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const entries: Array<{
    slug: string;
    book_code: string;
    chapter: number;
    verse_start: number;
    verse_end: number;
    category: BibleResearchCategory;
    method_slug: string | null;
    tradition_slug: string | null;
    entry_kind: BibleResearchEntryKind;
    is_patristic: number;
    title_ar: string;
    title_en: string;
    body_ar: string;
    body_en: string;
    observations_ar?: string;
    observations_en?: string;
    limitations_ar?: string;
    limitations_en?: string;
    author: string;
    work_title: string;
    era: string;
    source_name: string;
    license?: string;
    supporting_refs?: BibleResearchRef[];
  }> = [
    // --- GEN 1:1 ---
    {
      slug: 'gen-1-1-linguistic',
      book_code: 'GEN', chapter: 1, verse_start: 1, verse_end: 5,
      category: 'linguistic', method_slug: 'linguistic', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'دلالة «بَرَاشِيت» و«بَرَا» في التكوين ١: ١',
      title_en: 'Hebrew Nuances of Bereshit and Bara (Genesis 1:1)',
      body_ar: 'يبدأ النص العبري بعبارة «بَرَاشِيت» (في البدء) ويستخدم الفعل «بَرَا» (خلق) الذي لا يُسند في العهد القديم إلا لله وحده. وتشير عبارة «السماوات والأرض» كأسلوب لغوي ثنائي (merism) إلى شمول الكون كله.',
      body_en: 'Hebrew opens with bereshit ("in the beginning") and the verb bara ("created"), whose subject in the Old Testament is exclusively God. The pair "heavens and earth" functions as a merism embracing the entire cosmos.',
      observations_ar: 'يدعم الفعل «برأ» أن بداية الكون فعل إلهي مستقل.',
      observations_en: 'Bara underscores divine uniqueness in bringing reality into existence.',
      limitations_ar: 'ينقسم اللغويون حول ترجمة الآية كجملة مستقلة («في البدء خلق الله») أو تابعة («عندما بدأ الله يخلق»).',
      limitations_en: 'Grammarians note debate over whether verse 1 is an independent clause or temporal preface.',
      author: 'Curated Linguistic Study Summary',
      work_title: 'Genesis 1 Lexical Notes',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference (Public Domain Linguistic Consensus)',
      supporting_refs: [{ book_code: 'JHN', chapter: 1, verse_start: 1, verse_end: 3, label_ar: 'يوحنا ١: ١-٣', label_en: 'John 1:1-3' }],
    },
    {
      slug: 'gen-1-1-historical',
      book_code: 'GEN', chapter: 1, verse_start: 1, verse_end: 5,
      category: 'historical', method_slug: 'historical', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'السياق التاريخي للخليقة مقابل أساطير الشرق القديم',
      title_en: 'Creation Narrative in Its Ancient Near Eastern Context',
      body_ar: 'بخلاف أساطير الشرق الأدنى القديم التي صورت الكون نتاج صراع بين آلهة متعددة، يقدم تكوين ١ إلهاً واحداً متعالياً يخلق بالكلمة والنظام والهدوء، ويمنح الإنسان كرامة كصورة الله.',
      body_en: 'Unlike Ancient Near Eastern cosmogonies portraying creation through violent battles among rival gods, Genesis 1 reveals one transcendent God creating peacefully by His word and assigning humanity dignity as His image.',
      author: 'Curated Historical Summary',
      work_title: 'Ancient Near Eastern Background Notes',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
      supporting_refs: [{ book_code: 'PSA', chapter: 33, verse_start: 6, verse_end: 9, label_ar: 'مزمور ٣٣: ٦-٩', label_en: 'Psalm 33:6-9' }],
    },
    {
      slug: 'gen-1-1-patristic-augustine',
      book_code: 'GEN', chapter: 1, verse_start: 1, verse_end: 3,
      category: 'patristic', method_slug: 'canonical', tradition_slug: 'patristic',
      entry_kind: 'summary', is_patristic: 1,
      title_ar: 'القديس أوغسطينوس حول الزمن والخليقة',
      title_en: 'St. Augustine on Time and Creation',
      body_ar: 'يلخص لاهوت القديس أوغسطينوس أن الله لم يخلق العالم «في» زمن سابق، بل خلق الزمن نفسه مع الخليقة؛ فلا معنى للسؤال عمّا كان قبل البدء بمفهومنا البشري.',
      body_en: 'In his reflections on Genesis and the Confessions, St. Augustine argues that God created time together with the cosmos rather than inside a pre-existing timeline.',
      limitations_ar: 'ملخص تحليلي للأفكار الآبائية وليس اقتباساً حرفياً من طبعة محددة.',
      limitations_en: 'Summary of Augustine’s argument, not a verbatim citation from a bundled edition.',
      author: 'St. Augustine of Hippo (354–430)',
      work_title: 'Confessions (Book XI) & On Genesis',
      era: '4th–5th Century',
      source_name: 'Patristic Study Summary (Public Domain Historical Work)',
      supporting_refs: [{ book_code: 'HEB', chapter: 11, verse_start: 3, verse_end: 3, label_ar: 'عبرانيين ١١: ٣', label_en: 'Hebrews 11:3' }],
    },
    {
      slug: 'gen-1-1-difference-days',
      book_code: 'GEN', chapter: 1, verse_start: 1, verse_end: 31,
      category: 'difference', method_slug: 'literary', tradition_slug: 'general',
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'تنوع القراءات المسيحية لأيام الخليقة الستة',
      title_en: 'Interpretive Differences on the Six Days of Creation',
      body_ar: 'يتفق التقليد المسيحي العام على أن الله هو الخالق من العدم، بينما تتنوع القراءات في فهم «أيام» الخليقة بين أيام زمنية حرفية، وفترات حقبية، وإطار أدبي شعري ينظم الخليقة (كما لاحظ أوغسطينوس ومفكرون معاصرون).',
      body_en: 'Historic Christian traditions unite on creation by God out of nothing, while differing on whether the six days represent literal 24-hour periods, extended ages, or a literary framework celebrating ordered creation.',
      author: 'Comparative Theology Summary',
      work_title: 'Genesis 1 Interpretive Survey',
      era: 'Historical & Contemporary',
      source_name: 'Churchly Comparative Summary',
    },

    // --- GEN 5 ---
    {
      slug: 'gen-5-historical',
      book_code: 'GEN', chapter: 5, verse_start: 1, verse_end: 32,
      category: 'historical', method_slug: 'historical', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'وظيفة الأنساب في سفر التكوين ٥ («تولدوت»)',
      title_en: 'Role of the Toledoth Genealogy in Genesis 5',
      body_ar: 'يواصل الإصحاح الخامس سلسلة النسب من آدم وشيث عبر أخنوخ ونوح باستخدام صيغة «هذا كتاب مواليد آدم». وتُظهر اللازمة المتكررة «ومات» حقيقة السقوط، بينما يكسرها أخنوخ («سار مع الله ولم يوجد») كبارقة رجاء وانتصار للحياة.',
      body_en: 'Genesis 5 traces the covenant line from Adam through Seth, Enoch, and Noah under the structural heading "book of the generations." The solemn refrain "and he died" highlights the reality of the fall, dramatically broken by Enoch walking with God.',
      observations_ar: 'تمثل قوائم الأنساب الكتابية جسراً لاهوتياً يحفظ خط الوعد رغم الألم والموت.',
      observations_en: 'Genealogies serve a theological purpose by tracing the preserved promise of redemption.',
      author: 'Curated Historical & Literary Summary',
      work_title: 'Genesis 5 Study Notes',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
      supporting_refs: [{ book_code: 'HEB', chapter: 11, verse_start: 5, verse_end: 5, label_ar: 'عبرانيين ١١: ٥', label_en: 'Hebrews 11:5' }],
    },
    {
      slug: 'gen-5-tradition-coptic',
      book_code: 'GEN', chapter: 5, verse_start: 21, verse_end: 24,
      category: 'tradition', method_slug: 'typological', tradition_slug: 'oriental_orthodox',
      entry_kind: 'summary', is_patristic: 1,
      title_ar: 'سير أخنوخ مع الله في التأمل الأرثوذكسي المشرقي',
      title_en: 'Enoch Walking with God in Patristic & Coptic Reflection',
      body_ar: 'يرى الآباء وتقليد الكنيسة المشرقية في انتقال أخنوخ شهادة مبكرة لأن الشركة الأمينة مع الله تسمو فوق سلطان الموت، وتمهد في القراءة الكنسية لرجاء القيامة والحياة الأبدية في المسيح.',
      body_en: 'Early patristic and Oriental Orthodox reflection views Enoch’s translation as an early sign that faithful communion with God overcomes death and foreshadows resurrection hope in Christ.',
      author: 'Comparative Patristic Summary',
      work_title: 'Patristic Readings of Genesis 5',
      era: 'Summary of Historic Exegesis',
      source_name: 'Churchly Patristic Overview',
    },

    // --- PSA 23 ---
    {
      slug: 'psa-23-literary',
      book_code: 'PSA', chapter: 23, verse_start: 1, verse_end: 6,
      category: 'method', method_slug: 'literary', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'البنية الأدبية لمزمور ٢٣: من الراعي إلى المضيف',
      title_en: 'Literary Structure of Psalm 23: Shepherd to Host',
      body_ar: 'يتحول المزمور في وسطه من التحدث عن الله بضمير الغائب («هو يرد نفسي») إلى مخاطبته بضمير المخاطب («لأنك أنت معي») عند الدخول إلى وادي ظل الموت، ثم ينتقل من صورة الراعي في الحقل إلى صورة المضيف الكريم على المائدة.',
      body_en: 'At the psalm’s pivot in the darkest valley, David shifts from speaking about God ("He restores") to addressing God directly ("for You are with me"). Imagery also moves from Shepherd leading sheep to Host welcoming a guest.',
      author: 'Curated Literary Summary',
      work_title: 'Psalms Poetic Analysis',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
      supporting_refs: [{ book_code: 'JHN', chapter: 10, verse_start: 11, verse_end: 14, label_ar: 'يوحنا ١٠: ١١-١٤', label_en: 'John 10:11-14' }],
    },
    {
      slug: 'psa-23-patristic-chrysostom',
      book_code: 'PSA', chapter: 23, verse_start: 1, verse_end: 6,
      category: 'patristic', method_slug: 'typological', tradition_slug: 'eastern_orthodox',
      entry_kind: 'summary', is_patristic: 1,
      title_ar: 'القديس يوحنا ذهبي الفم والتقاليد الليتورجية حول المزمور ٢٣',
      title_en: 'St. John Chrysostom & Liturgical Reading of Psalm 23',
      body_ar: 'يوضح ملخص عظات الآباء والليتورجيا الأرثوذكسية أن المائدة المهيأة والمسحة بالدهن والكأس الفائضة تعبر روحياً عن مائدة الإفخارستيا وعطية الروح القدس والحماية الإلهية للمؤمن.',
      body_en: 'Classic patristic and liturgical exposition links the shepherd’s table, anointing oil, and overflowing cup typologically to Christ the Good Shepherd, the Eucharist, and the Spirit’s sustaining grace.',
      limitations_ar: 'ملخص تفسيري يعكس القراءة الآبائية التقليدية للمزمور.',
      limitations_en: 'Thematic summary of historic patristic exegesis, not a verbatim quotation.',
      author: 'Patristic / Liturgical Tradition (cf. St. John Chrysostom)',
      work_title: 'Exposition on the Psalms (Summary)',
      era: '4th–5th Century Heritage',
      source_name: 'Patristic Study Summary',
    },

    // --- JHN 1:1-14 ---
    {
      slug: 'jhn-1-1-linguistic',
      book_code: 'JHN', chapter: 1, verse_start: 1, verse_end: 14,
      category: 'linguistic', method_slug: 'linguistic', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'لفظ «اللوجوس» (الكلمة) والزمن الناقص في يوحنا ١: ١',
      title_en: 'Logos and the Imperfect Tense in John 1:1',
      body_ar: 'يستخدم يوحنا الفعل اليوناني الناقص «ēn» (كان باستمرار أزلي) لوصف الكلمة، مما يميز وجوده الأبدي عن الكون المخلوق («كان/صار» egeneto). ولفظ «Logos» يجمع بين التراث الكتابي العبري («كلمة الرب») والفكر الفلسفي اليوناني كعقل إلهي ومبدأ للنظام.',
      body_en: 'John uses the imperfect tense en ("was continuously") for the Word, contrasting His eternal existence with created things that "came into being" (egeneto). Logos bridges Hebrew "Word of the LORD" theology and Greek concepts of divine reason.',
      author: 'Curated Linguistic Summary',
      work_title: 'Johannine Prologue Notes',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
      supporting_refs: [{ book_code: 'GEN', chapter: 1, verse_start: 1, verse_end: 1, label_ar: 'تكوين ١: ١', label_en: 'Genesis 1:1' }],
    },
    {
      slug: 'jhn-1-1-patristic-athanasius',
      book_code: 'JHN', chapter: 1, verse_start: 1, verse_end: 14,
      category: 'patristic', method_slug: 'canonical', tradition_slug: 'oriental_orthodox',
      entry_kind: 'summary', is_patristic: 1,
      title_ar: 'القديس أثناسيوس الرسولي في ألوهية الكلمة وتجسده',
      title_en: 'St. Athanasius on the Eternal Word and Incarnation',
      body_ar: 'استند القديس أثناسيوس السكندري في دفاعه ضد الآريوسية إلى افتتاحية إنجيل يوحنا لإثبات أن الكلمة مساوٍ للآب في الجوهر وأنه ليس مخلوقاً، بل به خُلقت كل الأشياء، وتجسد ليجدد البشرية ويمنحها الشركة في الحياة الإلهية.',
      body_en: 'St. Athanasius of Alexandria anchored his defense of Nicene faith in John 1: the Logos is eternally of one essence with the Father, not a creature, and became flesh to restore fallen humanity to communion with God.',
      author: 'St. Athanasius of Alexandria (c. 296–373)',
      work_title: 'On the Incarnation & Orations Against the Arians (Summary)',
      era: '4th Century',
      source_name: 'Patristic Study Summary (Alexandrian Heritage)',
    },
    {
      slug: 'jhn-1-1-patristic-cyril',
      book_code: 'JHN', chapter: 1, verse_start: 14, verse_end: 14,
      category: 'patristic', method_slug: 'typological', tradition_slug: 'oriental_orthodox',
      entry_kind: 'summary', is_patristic: 1,
      title_ar: 'القديس كيرلس السكندري: «والكلمة صار جسداً وحلّ بيننا»',
      title_en: 'St. Cyril of Alexandria on the Word Dwelling Among Us',
      body_ar: 'يلفت القديس كيرلس الأنظار إلى الفعل اليوناني «eskenosen» (نصب خيمته/حلّ) باعتباره صدىً لخيمة الاجتماع في العهد القديم؛ فكما حلّ مجد الله قديماً في الخيمة، حلّ ملء اللاهوت في جسد المسيح الواحد دون تغيير في طبيعته الإلهية.',
      body_en: 'St. Cyril of Alexandria highlights eskenosen ("pitched his tent/tabernacled") as echoing the Old Testament tabernacle: God’s glory now dwells permanently in the incarnate Word without diminishing His divinity.',
      author: 'St. Cyril of Alexandria (c. 376–444)',
      work_title: 'Commentary on the Gospel of John (Summary)',
      era: '5th Century',
      source_name: 'Patristic Study Summary (Alexandrian Heritage)',
    },

    // --- JHN 3:16 ---
    {
      slug: 'jhn-3-16-context',
      book_code: 'JHN', chapter: 3, verse_start: 16, verse_end: 21,
      category: 'historical', method_slug: 'contextual', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'سياق حديث نيقوديموس والحية النحاسية',
      title_en: 'Context of Nicodemus and the Bronze Serpent',
      body_ar: 'تأتي الآية ١٦ عقب حديث يسوع مع نيقوديموس الفريسي عن الولادة من فوق والإشارة إلى رفع الحية النحاسية في البرية (عدد ٢١: ٨-٩). وتركز الكلمة اليونانية «هوتوس» (هكذا) على الكيفية الباذلة لمحبة الله وليس فقط مقدارها.',
      body_en: 'Verse 16 follows Jesus’ night dialogue with Nicodemus on new birth and the lifting up of the bronze serpent (Numbers 21:8–9). The Greek houtos stresses the manner/depth of God’s love: "in this way God loved."',
      supporting_refs: [{ book_code: 'NUM', chapter: 21, verse_start: 8, verse_end: 9, label_ar: 'عدد ٢١: ٨-٩', label_en: 'Numbers 21:8-9' }],
      author: 'Curated Contextual Study Summary',
      work_title: 'John 3 Historical Context',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
    },
    {
      slug: 'jhn-3-16-patristic-chrysostom',
      book_code: 'JHN', chapter: 3, verse_start: 16, verse_end: 16,
      category: 'patristic', method_slug: 'literal_grammatical', tradition_slug: 'patristic',
      entry_kind: 'summary', is_patristic: 1,
      title_ar: 'القديس يوحنا ذهبي الفم حول محبة الله المبادرة',
      title_en: 'St. John Chrysostom on God’s Initiative in Love',
      body_ar: 'في عظته على إنجيل يوحنا، يؤكد القديس يوحنا ذهبي الفم أن الله لم ينتظر أن يصبح العالم مستحقاً للمصالحة، بل بادر هو بمحبته فبذل ابنه الوحيد، فلا مكان للتعالي البشري أو اليأس من الخلاص.',
      body_en: 'In his Homilies on John, St. John Chrysostom stresses that God did not wait for humanity to become worthy; His initiative in giving the only-begotten Son leaves no room for human pride or despair.',
      author: 'St. John Chrysostom (c. 347–407)',
      work_title: 'Homilies on the Gospel of John, Homily 27 (Summary)',
      era: '4th Century',
      source_name: 'Patristic Study Summary (Antiochene Heritage)',
    },
    {
      slug: 'jhn-3-16-tradition-evangelical',
      book_code: 'JHN', chapter: 3, verse_start: 16, verse_end: 18,
      category: 'tradition', method_slug: 'canonical', tradition_slug: 'evangelical',
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'القراءة الإنجيلية والإصلاحية ليوحنا ٣: ١٦',
      title_en: 'Evangelical & Reformed Reading of John 3:16',
      body_ar: 'تبرز الكنائس الإنجيلية والإصلاحية هذه الآية كخلاصة لبشارة الخلاص بالنعمة عبر الإيمان بالمسيح. وتختلف أحياناً في نطاق القصد الإلهي والاختيار (مصلحون مقابل ويزليين/معمدانيين عامين) مع اتفاق كامل على كفاية ذبيحة المسيح وضرورة الإيمان الشخصي.',
      body_en: 'Evangelical and Protestant traditions celebrate this verse as the gospel in miniature: salvation by grace through faith in Christ. Internal debates exist over predestination and the scope of "the world," while all affirm the sufficiency of Christ’s sacrifice and the call to faith.',
      author: 'Comparative Tradition Summary',
      work_title: 'Protestant Perspectives on John 3:16',
      era: 'Historical & Contemporary',
      source_name: 'Churchly Comparative Summary',
    },
    {
      slug: 'jhn-3-16-tradition-orthodox',
      book_code: 'JHN', chapter: 3, verse_start: 16, verse_end: 18,
      category: 'tradition', method_slug: 'canonical', tradition_slug: 'eastern_orthodox',
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'القراءة الأرثوذكسية: المحبة والفداء والحياة الأبدية',
      title_en: 'Orthodox Perspective: Love, Faith, and Eternal Communion',
      body_ar: 'تربط القراءة الأرثوذكسية (الشرقية والمشرقية) بين الإيمان المذكور في يوحنا ٣: ١٦ وبين الحياة السرائرية والأمانة العاملة بالمحبة؛ فالحياة الأبدية ليست مجرد نجاة قانونية بل دخول في شركة حية مع الثالوث القدوس.',
      body_en: 'Orthodox traditions (Eastern and Oriental) connect belief in John 3:16 with active faithfulness, baptismal new birth (vv. 3–5), and participation in God’s eternal life rather than a purely forensic decree.',
      author: 'Comparative Tradition Summary',
      work_title: 'Orthodox Readings of John 3',
      era: 'Historical & Contemporary',
      source_name: 'Churchly Comparative Summary',
    },
    {
      slug: 'jhn-3-16-difference-world',
      book_code: 'JHN', chapter: 3, verse_start: 16, verse_end: 17,
      category: 'difference', method_slug: 'linguistic', tradition_slug: 'general',
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'الفروق التفسيرية حول معنى «العالم» (kosmos) والإيمان',
      title_en: 'Key Differences on "the World" (kosmos) and Faith',
      body_ar: 'يُفهم لفظ «العالم» (kosmos) إما كالجنس البشري بأكمله، أو كبشرية ساقطة ومنفصلة عن الله، أو كبشارة موجهة لكل الأمم وليس لإسرائيل فقط. كما يختلف المفسرون حول علاقة الإيمان الحر بالنعمة المسبقة.',
      body_en: 'Interpreters read kosmos as all humanity universally, humanity in rebellion against God, or Gentiles alongside Israel. Traditions also differ on how human faith interacts with prevenient grace and divine election.',
      author: 'Comparative Exegesis Summary',
      work_title: 'John 3:16 Interpretive Differences',
      era: 'Historical & Contemporary',
      source_name: 'Churchly Comparative Summary',
    },

    // --- ROM 8:28 ---
    {
      slug: 'rom-8-28-contextual',
      book_code: 'ROM', chapter: 8, verse_start: 28, verse_end: 30,
      category: 'historical', method_slug: 'contextual', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'سياق المعاناة والرجاء في رومية ٨',
      title_en: 'Suffering and Glory Context in Romans 8:28',
      body_ar: 'لا تقدم الآية وعداً بأن كل ظرف سهل أو خالٍ من الألم، بل تُفهم في ضوء الآية ٢٩: الخير الأسمى هو أن نتشبه بصورة ابن الله وسط ضيقات الزمن الحاضر، بينما يشفع الروح القدس فينا.',
      body_en: 'Romans 8:28 is anchored to verse 29: "good" does not promise effortless comfort, but God’s overarching goal of conforming believers to the image of His Son amidst present suffering.',
      supporting_refs: [{ book_code: 'GEN', chapter: 50, verse_start: 20, verse_end: 20, label_ar: 'تكوين ٥٠: ٢٠', label_en: 'Genesis 50:20' }],
      author: 'Curated Contextual Summary',
      work_title: 'Romans 8 Study Notes',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
    },
    {
      slug: 'rom-8-28-difference-election',
      book_code: 'ROM', chapter: 8, verse_start: 28, verse_end: 30,
      category: 'difference', method_slug: 'canonical', tradition_slug: 'reformed',
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'الفروق اللاهوتية حول «سابق المعرفة والتعيين» في رومية ٨: ٢٩',
      title_en: 'Differences on Foreknowledge and Predestination (Romans 8:29)',
      body_ar: 'يشدد المفسرون المصلحون على المبادرة المطلقة لسيادة الله في الاختيار الفعال، بينما يؤكد آخرون (أرثوذكس وكاثوليك ومعمدانيون ويزليون) أن سابق المعرفة الإلهية لا يلغي حرية استجابة الإنسان للنعمة.',
      body_en: 'Reformed scholars emphasize God’s sovereign, unconditional election as the bedrock of assurance, whereas Orthodox, Catholic, and Arminian/Wesleyan readings connect foreknowledge with God’s loving respect for human response to grace.',
      author: 'Comparative Theology Summary',
      work_title: 'Romans 8 Interpretive Survey',
      era: 'Historical & Contemporary',
      source_name: 'Churchly Comparative Summary',
    },

    // --- 1CO 13 ---
    {
      slug: '1co-13-historical',
      book_code: '1CO', chapter: 13, verse_start: 1, verse_end: 13,
      category: 'historical', method_slug: 'historical', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'الظرف الكنسي في كورنثوس ودور المحبة (Agape)',
      title_en: 'Corinthian Context and the Supremacy of Agape Love',
      body_ar: 'لم يُكتب نشيد المحبة كقصيدة منفصلة للأعراس فقط، بل جاء وسط نقاش محتدم في الإصحاحين ١٢ و١٤ حول التباهي بالمواهب الروحية والألسنة والانقسام في كنيسة كورنثوس، ليضع المحبة الباذلة مقياساً أعلى لكل خدمة.',
      body_en: 'Originally addressed to a divided church competing over spiritual gifts (chapters 12 & 14), 1 Corinthians 13 establishes self-giving agape love as the essential measure of every gift and ministry.',
      author: 'Curated Historical Summary',
      work_title: '1 Corinthians 13 Study Notes',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
    },
    {
      slug: '1co-13-tradition-pentecostal',
      book_code: '1CO', chapter: 13, verse_start: 8, verse_end: 12,
      category: 'difference', method_slug: 'contextual', tradition_slug: 'pentecostal',
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'تفسير «متى جاء الكامل» (تنوع الآراء حول المواهب)',
      title_en: 'Interpretive Views on "When the Complete Comes" (1 Cor 13:10)',
      body_ar: 'ترى الكنائس الخمسينية والكاريزماتية وكثير من الأرثوذكس أن «الكامل» هو المجيء الثاني للمسيح، مما يعني استمرار المواهب الروحية اليوم. بينما يربط بعض المفسرين المصلحين والمعمدانيين ذلك باكتمال قانون الكتاب المقدس.',
      body_en: 'Pentecostal, Charismatic, and many mainstream/Orthodox interpreters identify "the perfect/complete" with Christ’s return (affirming continuing gifts), while some cessationist Reformed and Baptist readers associate it with the completion of the New Testament canon.',
      author: 'Comparative Tradition Summary',
      work_title: 'Spiritual Gifts Exegesis Survey',
      era: 'Historical & Contemporary',
      source_name: 'Churchly Comparative Summary',
    },

    // --- REV 21 ---
    {
      slug: 'rev-21-symbolic',
      book_code: 'REV', chapter: 21, verse_start: 1, verse_end: 8,
      category: 'method', method_slug: 'symbolic', tradition_slug: null,
      entry_kind: 'summary', is_patristic: 0,
      title_ar: 'قراءة أورشليم الجديدة في ضوء الرموز الكتابية',
      title_en: 'Reading the New Jerusalem Through Biblical Symbolism',
      body_ar: 'يتوج سفر الرؤيا قصة الكتاب المقدس بسماء جديدة وأرض جديدة، حيث «لا يكون بحر في ما بعد» (رمز الفوضى والانفصال القديم)، وتتحقق نبوءات إشعياء وحزقيال بسكنى الله مباشرة مع شعبه وتجديد الخليقة.',
      body_en: 'Revelation 21 crowns the canon with new creation imagery: "no more sea" (echoing ancient imagery of chaos and separation) and God dwelling visibly with humanity, fulfilling Isaiah and Ezekiel.',
      supporting_refs: [{ book_code: 'GEN', chapter: 1, verse_start: 1, verse_end: 1, label_ar: 'تكوين ١: ١', label_en: 'Genesis 1:1' }],
      author: 'Curated Symbolic & Canonical Summary',
      work_title: 'Revelation 21 Study Notes',
      era: 'Reference Summary',
      source_name: 'Churchly Curated Reference Summary',
    },
    {
      slug: 'rev-21-patristic-origen',
      book_code: 'REV', chapter: 21, verse_start: 1, verse_end: 4,
      category: 'patristic', method_slug: 'allegorical', tradition_slug: 'patristic',
      entry_kind: 'summary', is_patristic: 1,
      title_ar: 'ملخص القراءة الروحية المبكرة (أوريجانوس والآباء)',
      title_en: 'Early Spiritual Reading of the New Creation (Origen & Fathers)',
      body_ar: 'شاع بين عدد من الآباء (ومنهم أوريجانوس) فهم أوصاف أورشليم الجديدة والذهب واللؤلؤ كرموز لحالات روحية وبهاء سماوي يفوق المادة. وتتحفظ مدارس تاريخية أخرى على التوسع المجازي مؤكدة البُعد المادي المجدَّد للخليقة.',
      body_en: 'Alexandrian writers such as Origen emphasized the spiritual and heavenly reality behind Revelation’s jewels and measurements, while other patristic and later thinkers stressed the concrete renewal of material creation.',
      limitations_ar: 'نلاحظ أن بعض آراء أوريجانوس الفلسفية الخاصة لم تُعتمد كعقيدة كنسية رسمية؛ لذا يُعرض كمرجع تاريخي لا كإجماع.',
      limitations_en: 'Historical note: several of Origen’s speculative views were later rejected by ecumenical councils; cited here strictly as historical exegetical context.',
      author: 'Origen of Alexandria (c. 185–253) — Historical Context',
      work_title: 'Alexandrian Spiritual Exegesis (Summary)',
      era: '3rd Century',
      source_name: 'Patristic Historical Overview',
    },
  ];

  for (const e of entries) {
    stmt.run(
      e.slug,
      e.book_code,
      e.chapter,
      e.verse_start,
      e.verse_end,
      e.category,
      e.method_slug,
      e.tradition_slug,
      e.entry_kind,
      e.is_patristic,
      e.title_ar,
      e.title_en,
      e.body_ar,
      e.body_en,
      e.observations_ar || '',
      e.observations_en || '',
      e.limitations_ar || '',
      e.limitations_en || '',
      e.author,
      e.work_title,
      e.era,
      e.source_name,
      e.license || 'Concise Attributed Summary / Public Domain Historical Reference',
      JSON.stringify(e.supporting_refs || [])
    );
  }
}

export function listInterpretationMethods(): BibleInterpretationMethod[] {
  ensureBibleResearchSchema();
  return getDb()
    .prepare('SELECT * FROM bible_interpretation_methods ORDER BY sort_order ASC, id ASC')
    .all() as unknown as BibleInterpretationMethod[];
}

export function listTheologicalTraditions(): BibleTheologicalTradition[] {
  ensureBibleResearchSchema();
  return getDb()
    .prepare('SELECT * FROM bible_theological_traditions ORDER BY sort_order ASC, id ASC')
    .all() as unknown as BibleTheologicalTradition[];
}

function mapResearchRow(row: Record<string, any>): BibleResearchEntry {
  let refs: BibleResearchRef[] = [];
  try {
    refs = JSON.parse(String(row.supporting_refs_json || '[]'));
    if (!Array.isArray(refs)) refs = [];
  } catch {
    refs = [];
  }
  return {
    id: Number(row.id),
    book_code: String(row.book_code),
    chapter: Number(row.chapter),
    verse_start: Number(row.verse_start),
    verse_end: Number(row.verse_end),
    category: String(row.category) as BibleResearchCategory,
    method_slug: row.method_slug ? String(row.method_slug) : null,
    tradition_slug: row.tradition_slug ? String(row.tradition_slug) : null,
    entry_kind: (row.entry_kind || 'summary') as BibleResearchEntryKind,
    is_patristic: Boolean(row.is_patristic),
    title_ar: String(row.title_ar || ''),
    title_en: String(row.title_en || ''),
    body_ar: String(row.body_ar || ''),
    body_en: String(row.body_en || ''),
    observations_ar: String(row.observations_ar || ''),
    observations_en: String(row.observations_en || ''),
    limitations_ar: String(row.limitations_ar || ''),
    limitations_en: String(row.limitations_en || ''),
    author: String(row.author || ''),
    work_title: String(row.work_title || ''),
    era: String(row.era || ''),
    source_name: String(row.source_name || ''),
    license: String(row.license || ''),
    supporting_refs: refs,
    is_scripture: false,
  };
}

export function getPassageResearchBundle(params: {
  bookCode: string;
  chapter: number;
  verseStart?: number;
  verseEnd?: number;
  category?: BibleResearchCategory | 'all';
  methodSlug?: string;
  traditionSlug?: string;
}): BibleResearchBundle {
  ensureBibleResearchSchema();
  const db = getDb();
  const bookCode = String(params.bookCode || 'JHN').trim().toUpperCase();
  const chapter = Math.max(1, Number(params.chapter || 1));
  const verseStart = Math.max(1, Number(params.verseStart || 1));
  const verseEnd = Math.max(verseStart, Number(params.verseEnd || verseStart));

  const clauses = ['book_code = ?', 'chapter = ?'];
  const bind: Array<string | number> = [bookCode, chapter];

  if (params.category && params.category !== 'all') {
    clauses.push('category = ?');
    bind.push(params.category);
  }
  if (params.methodSlug && params.methodSlug !== 'all') {
    clauses.push('method_slug = ?');
    bind.push(params.methodSlug);
  }
  if (params.traditionSlug && params.traditionSlug !== 'all') {
    clauses.push('tradition_slug = ?');
    bind.push(params.traditionSlug);
  }

  const rows = db
    .prepare(
      `SELECT * FROM bible_research_entries
       WHERE ${clauses.join(' AND ')}
       ORDER BY is_patristic DESC, verse_start ASC, id ASC`
    )
    .all(...bind) as Array<Record<string, any>>;

  const entries = rows.map(mapResearchRow);

  const classicCountRow = db
    .prepare('SELECT COUNT(*) as c FROM bible_commentaries WHERE book_code = ? AND chapter = ?')
    .get(bookCode, chapter) as { c: number };
  const classicCommentariesCount = Number(classicCountRow?.c || 0);

  const coverageStatus: BibleResearchBundle['coverageStatus'] =
    entries.length >= 2 ? 'curated' : entries.length === 1 || classicCommentariesCount > 0 ? 'limited' : 'none';

  const coverageNoteAr =
    coverageStatus === 'curated'
      ? `ملخصات دراسية منتقاة وموثقة المصدر متاحة للإصحاح ${bookCode} ${chapter} — مفصولة تماماً عن نص الكتاب المقدس.`
      : coverageStatus === 'limited'
      ? `تغطية جزئية فقط للإصحاح ${bookCode} ${chapter}. يمكنك استعراض المناهج التفسيرية والتقاليد العامة أو الشواهد المترابطة.`
      : `لا تتوفر بعدُ مصادر بحثية أو آبائية مفهرسة محلياً للإصحاح ${bookCode} ${chapter}. لا يقوم Churchly باختلاق تفاسير أو اقتباسات غير موثقة.`;

  const coverageNoteEn =
    coverageStatus === 'curated'
      ? `Curated, attributed research summaries are indexed for ${bookCode} ${chapter} — clearly separated from verbatim Scripture.`
      : coverageStatus === 'limited'
      ? `Partial local coverage only for ${bookCode} ${chapter}. Explore general interpretation methods, tradition frameworks, or verified cross-references.`
      : `No curated commentary or patristic summaries are indexed locally for ${bookCode} ${chapter} yet. Churchly never fabricates quotes or citations.`;

  return {
    bookCode,
    chapter,
    verseStart,
    verseEnd,
    coverageStatus,
    coverageNoteAr,
    coverageNoteEn,
    methods: listInterpretationMethods(),
    traditions: listTheologicalTraditions(),
    entries,
    classicCommentariesCount,
  };
}
