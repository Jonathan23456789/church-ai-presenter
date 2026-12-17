// © 2026 Jonathan. All Rights Reserved.
import { computeLocalSemanticScore, normalizeArabicRich } from '../../src/shared/arabicNlu';

export interface ChurchlyKnowledgeEntry {
  id: string;
  keywords: string[];
  titleAr: string;
  titleEn: string;
  answerAr: string;
  answerEn: string;
  relatedSection?: string;
}

const KNOWLEDGE_BASE: ChurchlyKnowledgeEntry[] = [
  {
    id: 'capabilities_overview',
    keywords: [
      'تقدر تعمل ايه',
      'ماذا تفعل',
      'إيه قدراتك',
      'ممكن تساعدني في ايه',
      'الاوامر المتاحة',
      'what can you do',
      'capabilities',
      'help me',
      'features',
      'assistant help',
    ],
    titleAr: 'قدرات مساعد تشيرشلي المحلي (بدون إنترنت)',
    titleEn: 'Churchly Offline AI Capabilities',
    answerAr:
      'أعمل بالكامل محلياً بدون إنترنت، وأستطيع مساعدتك في:\n• فتح وعرض آيات الكتاب المقدس (مثال: "افتحلي تكوين 5"، "هات الآية 16"، "والإصحاح اللي بعده؟")\n• البحث عن الترانيم المحلية وعرضها (مثال: "شغل ترنيمة عجيبة نعمة ربي")\n• التحكّم في العرض والشرائح والشاشة السوداء والانتقال (مثال: "الشريحة اللي بعدها"، "شاشة سوداء")\n• تجهيز عظة أو خطة اجتماع أو عرض تقديمي متعدد الشرائح\n• التحكّم في البث المباشر ومؤقت شاشة المسرح والوسائط وبيانات الخدام والحضور\n• الإجابة عن أسئلة استخدام تشيرشلي في الوضع المحلي.',
    answerEn:
      'I operate 100% locally offline and can help you:\n• Search, preview, and display Bible passages with natural follow-ups ("open John 3", "verse 16", "next chapter")\n• Search and present local Hymns\n• Control slides, black screen, freeze, and presentation navigation\n• Build sermon outlines, service plans, and multi-slide decks\n• Control Broadcast Studio scenes/audio, Stage timer, Media library, and Members/Attendance\n• Answer questions on how to use Churchly workflows.',
    relatedSection: 'aiAssistant',
  },
  {
    id: 'projector_display',
    keywords: [
      'البروجكتور',
      'شاشة الجمهور',
      'افتح شاشة العرض',
      'العارض',
      'شاشة تانية',
      'projector',
      'audience screen',
      'external display',
      'second screen',
      '/present',
    ],
    titleAr: 'فتح شاشة البروجكتور والجمهور (/present)',
    titleEn: 'Opening the Projector / Audience Screen (/present)',
    answerAr:
      'لفتح شاشة البروجكتور في تشيرشلي:\n1. اضغط على زر "البروجكتور / شاشة العرض" في الشريط العلوي (Header) أو انتقل إلى `/present`.\n2. اختر "فتح نافذة البروجكتور" أو "وضع ملء الشاشة" لإرسالها للشاشة الثانية.\n3. يمكنك إظهار الشاشة أو إيقافها أو تفعيل "شاشة سوداء" عبر أوامر المساعد أو أزرار التحكم المباشر في تبويب التحكم المباشر.',
    answerEn:
      'To open the Projector / Audience Screen in Churchly:\n1. Click the Projector button in the top bar (or open `/present`).\n2. Choose Open Projector Window or Fullscreen to move it to your secondary display.\n3. Use Live Control or assistant commands ("black screen", "stop presentation", "next slide") to control output safely.',
    relatedSection: 'live',
  },
  {
    id: 'bible_workflow',
    keywords: [
      'الكتاب المقدس',
      'آية',
      'اصحاح',
      'فان دايك',
      'ترجمة',
      'svd',
      'web',
      'bible',
      'verse',
      'chapter',
      'scripture',
    ],
    titleAr: 'عرض والبحث في الكتاب المقدس محلياً',
    titleEn: 'Offline Bible Search & Display',
    answerAr:
      'تشيرشلي يحتوي على قاعدتي بيانات محليتين للكتاب المقدس (فان دايك العربية SVD والإنجليزية WEB) تعملان بدون إنترنت بالكامل. اكتب اسم السفر والإصحاح أو جزءاً من نص الآية (مثل "افتح يوحنا 3" ثم "هات الآية 16" ثم "الإصحاح اللي بعده") أو افتح تبويب الكتاب المقدس والترانيم.',
    answerEn:
      'Churchly includes complete offline SQLite Bible databases (Arabic SVD & English WEB). Type any reference or verse fragment (e.g., "open John 3", then "verse 16", then "next chapter") or browse from Bible & Hymns.',
    relatedSection: 'bibleHymns',
  },
  {
    id: 'hymns_and_online_optin',
    keywords: [
      'ترنيمة',
      'الترانيم',
      'مكتبة الترانيم',
      'ترانيم اونلاين',
      'hymn',
      'hymns',
      'online hymn',
      'search online',
    ],
    titleAr: 'مكتبة الترانيم المحلية والبحث الاختياري عبر الإنترنت',
    titleEn: 'Local Hymns & Optional Online Hymn Discovery',
    answerAr:
      'يبحث المساعد أولاً في مكتبة الترانيم المحلية المخزنة في SQLite (مع معالجة الأخطاء الإملائية والعامية المصرية). إذا لم توجد الترنيمة محلياً في الوضع الأوفلاين، لن يتصل بالإنترنت تلقائياً — بل يعرض لك خيار البحث الخارجي إذا كنت مفعّلاً لهذا الإذن ومتصلاً بالإنترنت.',
    answerEn:
      'The assistant always searches your local SQLite hymn library first with Arabic spelling/dialect tolerance. In Offline Mode it will never access the internet automatically; if a hymn is missing locally, online search is offered only when explicitly enabled.',
    relatedSection: 'bibleHymns',
  },
  {
    id: 'broadcast_studio',
    keywords: [
      'البث المباشر',
      'استوديو البث',
      'المايك',
      'الصوت',
      'المشهد',
      'broadcast',
      'studio',
      'stream',
      'mixer',
      'lower third',
      'scene',
    ],
    titleAr: 'استوديو البث المباشر (Live Broadcast Studio)',
    titleEn: 'Live Broadcast Studio Controls',
    answerAr:
      'يوفّر تبويب استوديو البث المباشر تبديل المشاهد، ومدخلات الكاميرا، وخلاط الصوت الاحترافي (Mic/Master + DSP)، والنصوص السفلية (Lower Thirds)، والشعار، والتسجيل المحلي، وتوزيع الصلاحيات حسب الدور (Director / Operator / Graphics / Viewer).',
    answerEn:
      'The Live Broadcast Studio section manages live scenes, camera inputs, Pro Audio Mixer with DSP presets, lower-third graphics, channel logo overlays, local recording, and role-based access control.',
    relatedSection: 'liveStudio',
  },
  {
    id: 'stage_and_remote',
    keywords: [
      'شاشة المسرح',
      'المؤقت',
      'التايمر',
      'ريموت',
      'الموبايل',
      'stage',
      'timer',
      'remote',
      '/stage',
      '/remote',
    ],
    titleAr: 'شاشة المسرح (/stage) والتحكم بالموبايل (/remote)',
    titleEn: 'Stage Display (/stage) & Mobile Remote (/remote)',
    answerAr:
      'تتيح شاشة المسرح (`/stage`) للواعظ وفريق التسبيح رؤية الشريحة الحالية والتالية مع ساعة ومؤقت تنازلي وملاحظات خاصة. كما يتيح `/remote` التحكم بالشرائح من الموبايل على نفس الشبكة المحلية بدون إنترنت.',
    answerEn:
      'Stage Display (`/stage`) shows current/next slides, clock, countdown timer, and speaker notes. Mobile Remote (`/remote`) lets operators advance slides over local Wi-Fi/LAN with zero internet.',
    relatedSection: 'presentations',
  },
  {
    id: 'offline_ai_models',
    keywords: [
      'نموذج محلي',
      'أوفلاين',
      'اوفلاين',
      'ذكاء اصطناعي محلي',
      'gguf',
      'ollama',
      'llama',
      'local model',
      'local llm',
      'offline mode',
    ],
    titleAr: 'إعداد وإدارة محرك الذكاء المحلي (Offline AI)',
    titleEn: 'Offline AI Engine & Local Models',
    answerAr:
      'الوضع الافتراضي في تشيرشلي هو الوضع المحلي (Offline) الذي يعتمد على محرك الفهم العربي/الإنجليزي وقاعدة SQLite بالكامل بدون إنترنت. يمكنك أيضاً من "الإعدادات > محرك الذكاء المحلي" فحص عتاد الجهاز وتسجيل ملف نموذج محلي (.gguf) والتحقق من بصمته SHA-256 وإجراء اختبار التشغيل الفعلي.',
    answerEn:
      'Offline Mode is Churchly’s default engine using deterministic Arabic/English NLU and local SQLite search with zero internet. In Settings > Local AI Engine you can inspect hardware capabilities, register a local .gguf model (or loopback Ollama), verify SHA-256 integrity, and run an inference smoke test.',
    relatedSection: 'settings',
  },
  {
    id: 'rbac_security',
    keywords: [
      'الصلاحيات',
      'الأمان',
      'دور',
      'حذف',
      'تراجع',
      'طوارئ',
      'permissions',
      'rbac',
      'security',
      'undo',
      'emergency',
      'viewer',
    ],
    titleAr: 'الصلاحيات والأمان والتراجع السريع',
    titleEn: 'Permissions, RBAC & Safety Controls',
    answerAr:
      'كل أداة في المساعد تخضع لـ 19 فئة صلاحيات وأدوار التشغيل (Director, Operator, Graphics, Viewer). دور Viewer مسموح له بالقراءة فقط ويُمنع من العرض أو التعديل. كما تتطلب عمليات الحذف تأكيداً صريحاً، وتدعم جميع التغييرات التراجع الفوري (Undo) وزر الإيقاف الطارئ.',
    answerEn:
      'Every assistant tool is governed by 19 permission categories and RBAC roles (Director, Operator, Graphics, Viewer — where Viewer is read-only). Destructive actions always require explicit confirmation, and live changes support instant Undo and Emergency Stop.',
    relatedSection: 'settings',
  },
];

export interface KnowledgeQueryResult {
  matched: boolean;
  entry: ChurchlyKnowledgeEntry | null;
  score: number;
  answerAr: string;
  answerEn: string;
}

export function queryChurchlyKnowledge(query: string): KnowledgeQueryResult {
  const normQ = normalizeArabicRich(query || '');
  if (!normQ) {
    return {
      matched: false,
      entry: null,
      score: 0,
      answerAr: KNOWLEDGE_BASE[0].answerAr,
      answerEn: KNOWLEDGE_BASE[0].answerEn,
    };
  }

  let best: { entry: ChurchlyKnowledgeEntry; score: number } | null = null;
  for (const entry of KNOWLEDGE_BASE) {
    let kwBoost = 0;
    for (const kw of entry.keywords) {
      const nkw = normalizeArabicRich(kw);
      if (nkw && normQ.includes(nkw)) {
        kwBoost = Math.max(kwBoost, nkw.length >= 8 ? 0.92 : 0.78);
      }
    }
    const sem = computeLocalSemanticScore(
      query,
      `${entry.titleAr} ${entry.titleEn} ${entry.keywords.join(' ')} ${entry.answerAr} ${entry.answerEn}`
    );
    const score = Math.max(kwBoost, sem);
    if (!best || score > best.score) {
      best = { entry, score };
    }
  }

  if (best && best.score >= 0.42) {
    return {
      matched: true,
      entry: best.entry,
      score: best.score,
      answerAr: best.entry.answerAr,
      answerEn: best.entry.answerEn,
    };
  }

  return {
    matched: false,
    entry: KNOWLEDGE_BASE[0],
    score: best?.score || 0,
    answerAr: KNOWLEDGE_BASE[0].answerAr,
    answerEn: KNOWLEDGE_BASE[0].answerEn,
  };
}

export function listKnowledgeEntries(): ChurchlyKnowledgeEntry[] {
  return KNOWLEDGE_BASE;
}
