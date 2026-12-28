// Auto-generated PostgreSQL schema covering all 99 Churchly tables + 4 Cloud SQL durability tables.
// Dialect: PostgreSQL (drizzle-orm/pg-core) — Cloud SQL for PostgreSQL 18.7.
import { sql } from 'drizzle-orm';
import {
  bigint,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const aiActionHistory = pgTable(
  'ai_action_history',
  {
    id: serial('id').primaryKey(),
    transcript: text('transcript').notNull(),
    intent: text('intent').notNull(),
    confidence: doublePrecision('confidence').notNull(),
    action_taken: text('action_taken').notNull(),
    reference: text('reference').default(""),
    status: text('status').default("suggested").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: serial('id').primaryKey(),
    session_id: text('session_id').default("default").notNull(),
    role: text('role').default("user").notNull(),
    provider_id: text('provider_id').default("offline").notNull(),
    model_id: text('model_id').default("").notNull(),
    content: text('content').notNull(),
    intent: text('intent').default("").notNull(),
    metadata_json: text('metadata_json').default("{}").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const aiMemories = pgTable(
  'ai_memories',
  {
    id: serial('id').primaryKey(),
    category: text('category').default("fact").notNull(),
    memory_key: text('memory_key').notNull(),
    memory_value: text('memory_value').notNull(),
    context_tags: text('context_tags').default("").notNull(),
    importance: doublePrecision('importance').default(0.7).notNull(),
    usage_count: integer('usage_count').default(1).notNull(),
    share_with_cloud: integer('share_with_cloud').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const aiOfflinePolicyLogs = pgTable(
  'ai_offline_policy_logs',
  {
    id: serial('id').primaryKey(),
    ai_mode: text('ai_mode').default("offline").notNull(),
    category: text('category').notNull(),
    target_url: text('target_url').default("").notNull(),
    source: text('source').default("").notNull(),
    allowed: integer('allowed').default(0).notNull(),
    reason: text('reason').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const aiProviderUsage = pgTable(
  'ai_provider_usage',
  {
    id: serial('id').primaryKey(),
    provider_id: text('provider_id').notNull(),
    model_id: text('model_id').default("").notNull(),
    prompt_tokens: integer('prompt_tokens').default(0).notNull(),
    completion_tokens: integer('completion_tokens').default(0).notNull(),
    total_tokens: integer('total_tokens').default(0).notNull(),
    latency_ms: integer('latency_ms').default(0).notNull(),
    success: integer('success').default(1).notNull(),
    error_message: text('error_message').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const aiSessions = pgTable(
  'ai_sessions',
  {
    session_id: text('session_id').primaryKey(),
    last_query: text('last_query').default("").notNull(),
    last_intent: text('last_intent').default("").notNull(),
    last_topic: text('last_topic').default("").notNull(),
    last_bible_json: text('last_bible_json').default("").notNull(),
    last_hymn_json: text('last_hymn_json').default("").notNull(),
    last_media_json: text('last_media_json').default("").notNull(),
    rolling_summary: text('rolling_summary').default("").notNull(),
    turn_count: integer('turn_count').default(0).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const announcements = pgTable(
  'announcements',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    body: text('body').default("").notNull(),
    event_date: text('event_date').default("").notNull(),
    media_id: integer('media_id'),
    image_url: text('image_url').default("").notNull(),
    display_duration_sec: integer('display_duration_sec').default(15).notNull(),
    layout_preset: text('layout_preset').default("classic_card").notNull(),
    target_service_plan_id: integer('target_service_plan_id'),
    is_active: integer('is_active').default(1).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const appSettings = pgTable(
  'app_settings',
  {
    key: text('key').primaryKey(),
    value: text('value').notNull(),
  },
);

export const backupSnapshots = pgTable(
  'backup_snapshots',
  {
    id: serial('id').primaryKey(),
    filename: text('filename').notNull(),
    backup_type: text('backup_type').default("manual").notNull(),
    size_bytes: bigint('size_bytes', { mode: 'number' }).default(0).notNull(),
    summary_json: text('summary_json').default("{}").notNull(),
    checksum: text('checksum').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleCommentaries = pgTable(
  'bible_commentaries',
  {
    id: serial('id').primaryKey(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse_start: integer('verse_start').default(1).notNull(),
    verse_end: integer('verse_end').default(1).notNull(),
    language: text('language').default("en").notNull(),
    title: text('title').notNull(),
    commentary_text: text('commentary_text').notNull(),
    source_name: text('source_name').notNull(),
    author: text('author').notNull(),
    edition: text('edition').default("Concise Edition").notNull(),
    license: text('license').default("Public Domain").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleCrossReferences = pgTable(
  'bible_cross_references',
  {
    id: serial('id').primaryKey(),
    from_book_code: text('from_book_code').notNull(),
    from_chapter: integer('from_chapter').notNull(),
    from_verse: integer('from_verse').notNull(),
    to_book_code: text('to_book_code').notNull(),
    to_chapter: integer('to_chapter').notNull(),
    to_verse_start: integer('to_verse_start').notNull(),
    to_verse_end: integer('to_verse_end').notNull(),
    relation_kind: text('relation_kind').default("parallel").notNull(),
    confidence_kind: text('confidence_kind').default("verified_dataset").notNull(),
    source_name: text('source_name').default("Treasury of Scripture Knowledge (Public Domain)").notNull(),
    note_ar: text('note_ar').default("").notNull(),
    note_en: text('note_en').default("").notNull(),
  },
);

export const bibleDictionary = pgTable(
  'bible_dictionary',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull(),
    term_ar: text('term_ar').notNull(),
    term_en: text('term_en').notNull(),
    aliases: text('aliases').default("").notNull(),
    category: text('category').default("term").notNull(),
    summary_ar: text('summary_ar').notNull(),
    summary_en: text('summary_en').notNull(),
    related_refs_json: text('related_refs_json').default("[]").notNull(),
    source_name: text('source_name').default("Easton Bible Dictionary / Study Reference").notNull(),
    edition: text('edition').default("Public Domain Revised").notNull(),
    license: text('license').default("Public Domain").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleInterpretationMethods = pgTable(
  'bible_interpretation_methods',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull(),
    name_ar: text('name_ar').notNull(),
    name_en: text('name_en').notNull(),
    summary_ar: text('summary_ar').notNull(),
    summary_en: text('summary_en').notNull(),
    approach_ar: text('approach_ar').notNull(),
    approach_en: text('approach_en').notNull(),
    observations_ar: text('observations_ar').default("").notNull(),
    observations_en: text('observations_en').default("").notNull(),
    limitations_ar: text('limitations_ar').default("").notNull(),
    limitations_en: text('limitations_en').default("").notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
  },
);

export const bibleReadingPlanEntries = pgTable(
  'bible_reading_plan_entries',
  {
    id: serial('id').primaryKey(),
    plan_id: integer('plan_id').notNull().references(() => bibleReadingPlans.id, { onDelete: 'cascade' }),
    day_number: integer('day_number').notNull(),
    title_ar: text('title_ar').default("").notNull(),
    title_en: text('title_en').default("").notNull(),
    book_code: text('book_code').notNull(),
    chapter_start: integer('chapter_start').notNull(),
    verse_start: integer('verse_start').default(1).notNull(),
    chapter_end: integer('chapter_end').notNull(),
    verse_end: integer('verse_end').default(999).notNull(),
    completed: integer('completed').default(0).notNull(),
    completed_at: text('completed_at'),
  },
);

export const bibleReadingPlans = pgTable(
  'bible_reading_plans',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull(),
    title_ar: text('title_ar').notNull(),
    title_en: text('title_en').notNull(),
    description_ar: text('description_ar').default("").notNull(),
    description_en: text('description_en').default("").notNull(),
    cadence: text('cadence').default("daily").notNull(),
    total_days: integer('total_days').default(1).notNull(),
    category: text('category').default("devotional").notNull(),
    is_custom: integer('is_custom').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    objectives_ar: text('objectives_ar').default("").notNull(),
    objectives_en: text('objectives_en').default("").notNull(),
  },
);

export const bibleResearchEntries = pgTable(
  'bible_research_entries',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse_start: integer('verse_start').default(1).notNull(),
    verse_end: integer('verse_end').default(1).notNull(),
    category: text('category').notNull(),
    method_slug: text('method_slug'),
    tradition_slug: text('tradition_slug'),
    entry_kind: text('entry_kind').default("summary").notNull(),
    is_patristic: integer('is_patristic').default(0).notNull(),
    title_ar: text('title_ar').notNull(),
    title_en: text('title_en').notNull(),
    body_ar: text('body_ar').notNull(),
    body_en: text('body_en').notNull(),
    observations_ar: text('observations_ar').default("").notNull(),
    observations_en: text('observations_en').default("").notNull(),
    limitations_ar: text('limitations_ar').default("").notNull(),
    limitations_en: text('limitations_en').default("").notNull(),
    author: text('author').default("").notNull(),
    work_title: text('work_title').default("").notNull(),
    era: text('era').default("").notNull(),
    source_name: text('source_name').default("").notNull(),
    license: text('license').default("Original Concise Summary / Public Domain Reference").notNull(),
    supporting_refs_json: text('supporting_refs_json').default("[]").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleStudyCollectionItems = pgTable(
  'bible_study_collection_items',
  {
    id: serial('id').primaryKey(),
    collection_id: integer('collection_id').notNull().references(() => bibleStudyCollections.id, { onDelete: 'cascade' }),
    translation: text('translation').default("SVD").notNull(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse_start: integer('verse_start').notNull(),
    verse_end: integer('verse_end').notNull(),
    verse_text: text('verse_text').default("").notNull(),
    study_note: text('study_note').default("").notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleStudyCollections = pgTable(
  'bible_study_collections',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    topic: text('topic').default("").notNull(),
    description: text('description').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleStudyNotes = pgTable(
  'bible_study_notes',
  {
    id: serial('id').primaryKey(),
    session_id: integer('session_id').notNull(),
    translation: text('translation').default("SVD").notNull(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse_start: integer('verse_start').notNull(),
    verse_end: integer('verse_end').notNull(),
    reference_label: text('reference_label').default("").notNull(),
    verse_text: text('verse_text').default("").notNull(),
    note_text: text('note_text').default("").notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleStudySessions = pgTable(
  'bible_study_sessions',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    topic: text('topic').default("").notNull(),
    book_code: text('book_code').default("JHN").notNull(),
    chapter: integer('chapter').default(3).notNull(),
    verse_start: integer('verse_start').default(16).notNull(),
    verse_end: integer('verse_end').default(16).notNull(),
    translation: text('translation').default("SVD").notNull(),
    general_notes: text('general_notes').default("").notNull(),
    outline_blocks_json: text('outline_blocks_json').default("[]").notNull(),
    ai_insights_json: text('ai_insights_json').default("[]").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    is_linked: integer('is_linked').default(1).notNull(),
    linked_passages_json: text('linked_passages_json').default("[]").notNull(),
  },
);

export const bibleTheologicalTraditions = pgTable(
  'bible_theological_traditions',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull(),
    group_kind: text('group_kind').default("general").notNull(),
    name_ar: text('name_ar').notNull(),
    name_en: text('name_en').notNull(),
    emphasis_ar: text('emphasis_ar').notNull(),
    emphasis_en: text('emphasis_en').notNull(),
    diversity_note_ar: text('diversity_note_ar').default("").notNull(),
    diversity_note_en: text('diversity_note_en').default("").notNull(),
    context_ar: text('context_ar').default("").notNull(),
    context_en: text('context_en').default("").notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
  },
);

export const bibleUsageHistory = pgTable(
  'bible_usage_history',
  {
    id: serial('id').primaryKey(),
    translation_code: text('translation_code').notNull(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse_start: integer('verse_start').notNull(),
    verse_end: integer('verse_end').notNull(),
    ref_label: text('ref_label').notNull(),
    source_trigger: text('source_trigger').default("manual").notNull(),
    presented_at: text('presented_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const bibleVerseHighlights = pgTable(
  'bible_verse_highlights',
  {
    id: serial('id').primaryKey(),
    translation: text('translation').default("SVD").notNull(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse: integer('verse').notNull(),
    color: text('color').default("pink").notNull(),
    note: text('note').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const books = pgTable(
  'books',
  {
    id: serial('id').primaryKey(),
    code: text('code').notNull(),
    testament: text('testament').notNull(),
    name_ar: text('name_ar').notNull(),
    name_en: text('name_en').notNull(),
    aliases_ar: text('aliases_ar').notNull(),
    aliases_en: text('aliases_en').notNull(),
    chapter_count: integer('chapter_count').default(0).notNull(),
  },
  (t) => [
    uniqueIndex('idx_books_code').on(t.code),
  ],
);

export const broadcastAudioPresets = pgTable(
  'broadcast_audio_presets',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    name_ar: text('name_ar').default("").notNull(),
    category: text('category').default("custom").notNull(),
    channels_json: text('channels_json').default("[]").notNull(),
    is_builtin: integer('is_builtin').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const broadcastAuditLogs = pgTable(
  'broadcast_audit_logs',
  {
    id: serial('id').primaryKey(),
    actor_role: text('actor_role').notNull(),
    actor_name: text('actor_name').notNull(),
    action: text('action').notNull(),
    details: text('details').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const broadcastDestinations = pgTable(
  'broadcast_destinations',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    platform: text('platform').default("custom").notNull(),
    rtmp_url: text('rtmp_url').notNull(),
    stream_key_enc: text('stream_key_enc').default("").notNull(),
    stream_key_last4: text('stream_key_last4').default("").notNull(),
    enabled: integer('enabled').default(1).notNull(),
    bitrate_kbps: integer('bitrate_kbps').default(3000).notNull(),
    resolution: text('resolution').default("1280x720").notNull(),
    fps: integer('fps').default(30).notNull(),
    status: text('status').default("idle").notNull(),
    last_error: text('last_error').default("").notNull(),
    last_connected_at: text('last_connected_at'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const broadcastGraphicsPresets = pgTable(
  'broadcast_graphics_presets',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    category: text('category').default("speaker").notNull(),
    graphic_json: text('graphic_json').default("{}").notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
    is_builtin: integer('is_builtin').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const broadcastLogoPresets = pgTable(
  'broadcast_logo_presets',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    image_url: text('image_url').default("").notNull(),
    config_json: text('config_json').default("{}").notNull(),
    is_default: integer('is_default').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const broadcastPermissions = pgTable(
  'broadcast_permissions',
  {
    id: serial('id').primaryKey(),
    role_key: text('role_key').notNull(),
    display_name: text('display_name').notNull(),
    display_name_ar: text('display_name_ar').notNull(),
    permissions_json: text('permissions_json').notNull(),
    pin_hash: text('pin_hash').default("").notNull(),
    is_active: integer('is_active').default(1).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const broadcastRecordings = pgTable(
  'broadcast_recordings',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    filename: text('filename').notNull(),
    format: text('format').default("webm").notNull(),
    file_path: text('file_path').notNull(),
    file_size: bigint('file_size', { mode: 'number' }).default(0).notNull(),
    duration_sec: doublePrecision('duration_sec').default(0).notNull(),
    resolution: text('resolution').default("1280x720").notNull(),
    fps: integer('fps').default(30).notNull(),
    source_mode: text('source_mode').default("local_capture").notNull(),
    session_id: integer('session_id'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    status: text('status').default("completed").notNull(),
    thumbnail_path: text('thumbnail_path').default("").notNull(),
  },
);

export const broadcastScenes = pgTable(
  'broadcast_scenes',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    name_ar: text('name_ar').default("").notNull(),
    layout_type: text('layout_type').default("full_presentation").notNull(),
    config_json: text('config_json').default("{}").notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
    is_builtin: integer('is_builtin').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const broadcastSessions = pgTable(
  'broadcast_sessions',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    started_at: text('started_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    ended_at: text('ended_at'),
    duration_sec: integer('duration_sec').default(0).notNull(),
    destinations_json: text('destinations_json').default("[]").notNull(),
    peak_bitrate_kbps: integer('peak_bitrate_kbps').default(0).notNull(),
    avg_bitrate_kbps: integer('avg_bitrate_kbps').default(0).notNull(),
    dropped_frames: integer('dropped_frames').default(0).notNull(),
    status: text('status').default("live").notNull(),
    recording_id: integer('recording_id'),
    notes: text('notes').default("").notNull(),
  },
);

export const broadcastSettings = pgTable(
  'broadcast_settings',
  {
    key: text('key').primaryKey(),
    value: text('value').notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const calendarEvents = pgTable(
  'calendar_events',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    event_date: text('event_date').notNull(),
    start_time: text('start_time').default("18:00").notNull(),
    end_time: text('end_time').default("20:00").notNull(),
    location: text('location').default("").notNull(),
    description: text('description').default("").notNull(),
    category: text('category').default("service").notNull(),
    service_plan_id: integer('service_plan_id'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const churchAttendance = pgTable(
  'church_attendance',
  {
    id: serial('id').primaryKey(),
    service_date: text('service_date').notNull(),
    service_title: text('service_title').default("").notNull(),
    attendees_count: integer('attendees_count').default(0).notNull(),
    men_count: integer('men_count').default(0).notNull(),
    women_count: integer('women_count').default(0).notNull(),
    children_count: integer('children_count').default(0).notNull(),
    communion_count: integer('communion_count').default(0).notNull(),
    notes: text('notes').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const churchMembers = pgTable(
  'church_members',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    name_ar: text('name_ar').default("").notNull(),
    phone: text('phone').default("").notNull(),
    email: text('email').default("").notNull(),
    role: text('role').default("member").notNull(),
    ministry: text('ministry').default("").notNull(),
    is_active: integer('is_active').default(1).notNull(),
    notes: text('notes').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const churchRooms = pgTable(
  'church_rooms',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    location: text('location').default("").notNull(),
    output_profile: text('output_profile').default("projector_16_9").notNull(),
    sync_mode: text('sync_mode').default("independent").notNull(),
    is_primary: integer('is_primary').default(0).notNull(),
    last_seen_at: text('last_seen_at'),
    state_json: text('state_json').default("{}").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const churchlyPlugins = pgTable(
  'churchly_plugins',
  {
    id: text('id').notNull().primaryKey(),
    name: text('name').notNull(),
    version: text('version').notNull(),
    author: text('author').default("").notNull(),
    description: text('description').default("").notNull(),
    capabilities_json: text('capabilities_json').default("[]").notNull(),
    enabled: integer('enabled').default(0).notNull(),
    status: text('status').default("installed").notNull(),
    installed_at: text('installed_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const congregationPollVotes = pgTable(
  'congregation_poll_votes',
  {
    id: serial('id').primaryKey(),
    poll_id: integer('poll_id').notNull().references(() => congregationPolls.id, { onDelete: 'cascade' }),
    option_index: integer('option_index').notNull(),
    voter_key: text('voter_key').notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const congregationPolls = pgTable(
  'congregation_polls',
  {
    id: serial('id').primaryKey(),
    question: text('question').notNull(),
    options_json: text('options_json').notNull(),
    status: text('status').default("draft").notNull(),
    show_results_live: integer('show_results_live').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const congregationQuestions = pgTable(
  'congregation_questions',
  {
    id: serial('id').primaryKey(),
    author_label: text('author_label').default("").notNull(),
    question_text: text('question_text').notNull(),
    status: text('status').default("pending").notNull(),
    presented_at: text('presented_at'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    response_text: text('response_text').default("").notNull(),
    delivery_status: text('delivery_status').default("received").notNull(),
    responded_at: text('responded_at'),
    idempotency_key: text('idempotency_key').default("").notNull(),
    connect_session_id: text('connect_session_id').default("").notNull(),
  },
);

export const congregationQuizResponses = pgTable(
  'congregation_quiz_responses',
  {
    id: serial('id').primaryKey(),
    quiz_id: integer('quiz_id').notNull().references(() => congregationQuizzes.id, { onDelete: 'cascade' }),
    option_index: integer('option_index').notNull(),
    participant_key: text('participant_key').notNull(),
    is_correct: integer('is_correct').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const congregationQuizzes = pgTable(
  'congregation_quizzes',
  {
    id: serial('id').primaryKey(),
    prompt: text('prompt').notNull(),
    options_json: text('options_json').notNull(),
    correct_index: integer('correct_index').default(0).notNull(),
    scripture_ref: text('scripture_ref').default("").notNull(),
    explanation: text('explanation').default("").notNull(),
    status: text('status').default("draft").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const connectIdentitySessions = pgTable(
  'connect_identity_sessions',
  {
    id: text('id').primaryKey(),
    device_key: text('device_key').notNull(),
    display_name: text('display_name').default("").notNull(),
    preferred_lang: text('preferred_lang').default("ar").notNull(),
    notifications_consent: integer('notifications_consent').default(0).notNull(),
    role: text('role').default("audience").notNull(),
    token_hash: text('token_hash').notNull(),
    qr_token_id: text('qr_token_id'),
    expires_at: text('expires_at').notNull(),
    revoked_at: text('revoked_at'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    last_seen_at: text('last_seen_at'),
  },
);

export const connectMemberProfiles = pgTable(
  'connect_member_profiles',
  {
    id: serial('id').primaryKey(),
    device_key: text('device_key').notNull(),
    display_name: text('display_name').default("").notNull(),
    preferred_lang: text('preferred_lang').default("ar").notNull(),
    notifications_consent: integer('notifications_consent').default(0).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const connectNotifications = pgTable(
  'connect_notifications',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    channel: text('channel').default("general").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const connectPublications = pgTable(
  'connect_publications',
  {
    id: serial('id').primaryKey(),
    entity_type: text('entity_type').notNull(),
    entity_id: integer('entity_id').default(0).notNull(),
    title: text('title').notNull(),
    summary: text('summary').default("").notNull(),
    body: text('body').default("").notNull(),
    reference: text('reference').default("").notNull(),
    media_url: text('media_url').default("").notNull(),
    event_date: text('event_date').default("").notNull(),
    is_published: integer('is_published').default(1).notNull(),
    published_at: text('published_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const contentVersions = pgTable(
  'content_versions',
  {
    id: serial('id').primaryKey(),
    entity_type: text('entity_type').notNull(),
    entity_id: integer('entity_id').notNull(),
    title: text('title').notNull(),
    snapshot_json: text('snapshot_json').notNull(),
    note: text('note').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
  (t) => [
    index('idx_content_versions_lookup').on(t.entity_type, t.entity_id),
  ]
);

export const displayProfiles = pgTable(
  'display_profiles',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    mode: text('mode').default("mirror").notNull(),
    calibration_json: text('calibration_json').notNull(),
    notes: text('notes').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const displayZoneLayouts = pgTable(
  'display_zone_layouts',
  {
    id: text('id').primaryKey(),
    name_ar: text('name_ar').notNull(),
    name_en: text('name_en').notNull(),
    target_display: text('target_display').default("primary").notNull(),
    aspect_ratio: text('aspect_ratio').default("16:9").notNull(),
    resolution: text('resolution').default("1920x1080").notNull(),
    is_builtin: integer('is_builtin').default(0).notNull(),
    zones_json: text('zones_json').default("[]").notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const ecosystemIdempotencyKeys = pgTable(
  'ecosystem_idempotency_keys',
  {
    idem_key: text('idem_key').primaryKey(),
    endpoint: text('endpoint').notNull(),
    status_code: integer('status_code').notNull(),
    response_json: text('response_json').notNull(),
    created_at: integer('created_at').notNull(),
  },
);

export const ecosystemTemplates = pgTable(
  'ecosystem_templates',
  {
    id: serial('id').primaryKey(),
    template_kind: text('template_kind').notNull(),
    category: text('category').default("general").notNull(),
    name: text('name').notNull(),
    description: text('description').default("").notNull(),
    payload_json: text('payload_json').notNull(),
    schema_version: text('schema_version').default("churchly-template-v1").notNull(),
    checksum: text('checksum').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const favoriteVerses = pgTable(
  'favorite_verses',
  {
    id: serial('id').primaryKey(),
    translation_code: text('translation_code').notNull(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse: integer('verse').notNull(),
    note: text('note').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const graphicsCompositions = pgTable(
  'graphics_compositions',
  {
    id: text('id').primaryKey(),
    name_ar: text('name_ar').notNull(),
    name_en: text('name_en').notNull(),
    category: text('category').default("custom").notNull(),
    layers_json: text('layers_json').default("[]").notNull(),
    led_wall_preset_id: text('led_wall_preset_id'),
    preview_only: integer('preview_only').default(1).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hardwareDeviceProfiles = pgTable(
  'hardware_device_profiles',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    device_kind: text('device_kind').notNull(),
    device_label: text('device_label').default("").notNull(),
    settings_json: text('settings_json').default("{}").notNull(),
    is_default: integer('is_default').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnAudioFingerprints = pgTable(
  'hymn_audio_fingerprints',
  {
    hash: integer('hash').notNull(),
    track_id: integer('track_id').notNull(),
    time_bin: integer('time_bin').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.hash, t.track_id, t.time_bin] }),
  ],
);

export const hymnAudioTracks = pgTable(
  'hymn_audio_tracks',
  {
    id: serial('id').primaryKey(),
    hymn_id: integer('hymn_id').notNull(),
    title: text('title').notNull(),
    file_path: text('file_path').notNull(),
    mime_type: text('mime_type').default("audio/wav").notNull(),
    source_type: text('source_type').default("seeded_melody").notNull(),
    license: text('license').default("Public Domain").notNull(),
    duration_ms: bigint('duration_ms', { mode: 'number' }).default(0).notNull(),
    sample_rate: integer('sample_rate').default(16000).notNull(),
    language: text('language').default("ar").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnChordSheets = pgTable(
  'hymn_chord_sheets',
  {
    id: serial('id').primaryKey(),
    hymn_id: integer('hymn_id').notNull().references(() => hymns.id, { onDelete: 'cascade' }),
    format: text('format').default("chordpro").notNull(),
    content_chordpro: text('content_chordpro').default("").notNull(),
    bpm: integer('bpm').default(0).notNull(),
    time_signature: text('time_signature').default("4/4").notNull(),
    arrangement_notes: text('arrangement_notes').default("").notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnCollectionItems = pgTable(
  'hymn_collection_items',
  {
    id: serial('id').primaryKey(),
    collection_id: integer('collection_id').notNull().references(() => hymnCollections.id, { onDelete: 'cascade' }),
    hymn_id: integer('hymn_id').notNull().references(() => hymns.id, { onDelete: 'cascade' }),
    sort_order: integer('sort_order').default(0).notNull(),
  },
);

export const hymnCollections = pgTable(
  'hymn_collections',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnHistory = pgTable(
  'hymn_history',
  {
    id: serial('id').primaryKey(),
    hymn_id: integer('hymn_id').notNull(),
    title: text('title').notNull(),
    slide_index: integer('slide_index').default(0).notNull(),
    source_trigger: text('source_trigger').default("manual").notNull(),
    presented_at: text('presented_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnImportLogs = pgTable(
  'hymn_import_logs',
  {
    id: serial('id').primaryKey(),
    filename: text('filename').notNull(),
    format: text('format').notNull(),
    total_parsed: integer('total_parsed').default(0).notNull(),
    imported_count: integer('imported_count').default(0).notNull(),
    variants_count: integer('variants_count').default(0).notNull(),
    duplicate_skipped_count: integer('duplicate_skipped_count').default(0).notNull(),
    error_count: integer('error_count').default(0).notNull(),
    report_json: text('report_json').notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnMelodyProfiles = pgTable(
  'hymn_melody_profiles',
  {
    track_id: integer('track_id').primaryKey(),
    hymn_id: integer('hymn_id').notNull(),
    duration_ms: bigint('duration_ms', { mode: 'number' }).default(0).notNull(),
    language: text('language').default("ar").notNull(),
    contour_json: text('contour_json').notNull(),
    intervals_json: text('intervals_json').notNull(),
    chroma_mean_json: text('chroma_mean_json').notNull(),
    chroma_frames_json: text('chroma_frames_json').notNull(),
    mfcc_mean_json: text('mfcc_mean_json').notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnSearchHistory = pgTable(
  'hymn_search_history',
  {
    id: serial('id').primaryKey(),
    query: text('query').notNull(),
    search_type: text('search_type').default("text").notNull(),
    language: text('language').default("all").notNull(),
    result_count: integer('result_count').default(0).notNull(),
    top_title: text('top_title').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const hymnSlides = pgTable(
  'hymn_slides',
  {
    id: serial('id').primaryKey(),
    hymn_id: integer('hymn_id').notNull().references(() => hymns.id, { onDelete: 'cascade' }),
    slide_order: integer('slide_order').notNull(),
    section_type: text('section_type').default("verse").notNull(),
    label: text('label').default("").notNull(),
    text_primary: text('text_primary').notNull(),
    text_secondary: text('text_secondary').default(""),
  },
  (t) => [
    index('idx_hymn_slides_hymn').on(t.hymn_id, t.slide_order),
  ]
);

export const hymns = pgTable(
  'hymns',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    title_normalized: text('title_normalized').notNull(),
    language: text('language').default("ar").notNull(),
    category: text('category').default("Worship").notNull(),
    keywords: text('keywords').default(""),
    author: text('author').default("Traditional"),
    source: text('source').default("Churchly Library"),
    license: text('license').default("Public Domain").notNull(),
    attribution: text('attribution').default(""),
    is_favorite: integer('is_favorite').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    title_ar: text('title_ar').default("").notNull(),
    title_en: text('title_en').default("").notNull(),
    title_cop: text('title_cop').default("").notNull(),
    lyrics_ar: text('lyrics_ar').default("").notNull(),
    lyrics_en: text('lyrics_en').default("").notNull(),
    lyrics_cop: text('lyrics_cop').default("").notNull(),
    transliteration: text('transliteration').default("").notNull(),
    copyright_info: text('copyright_info').default("").notNull(),
    content_hash: text('content_hash').default("").notNull(),
    duplicate_of_id: integer('duplicate_of_id'),
    use_count: integer('use_count').default(0).notNull(),
    last_used_at: text('last_used_at'),
  },
);

export const liveServiceNotes = pgTable(
  'live_service_notes',
  {
    id: serial('id').primaryKey(),
    service_plan_id: integer('service_plan_id'),
    segment_id: text('segment_id').default("").notNull(),
    segment_title: text('segment_title').default("").notNull(),
    note_text: text('note_text').default("").notNull(),
    timestamp_sec: integer('timestamp_sec').default(0).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    visibility: text('visibility').default("private_service").notNull(),
    category: text('category').default("general").notNull(),
    service_section_id: text('service_section_id').default("").notNull(),
    updated_by_role: text('updated_by_role').default("operator").notNull(),
    tags_json: text('tags_json').default("[]").notNull(),
    is_pinned: integer('is_pinned').default(0).notNull(),
  },
);

export const localAiModels = pgTable(
  'local_ai_models',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    format: text('format').default("gguf").notNull(),
    file_path: text('file_path').notNull(),
    size_bytes: bigint('size_bytes', { mode: 'number' }).default(0).notNull(),
    sha256: text('sha256').default("").notNull(),
    runtime_type: text('runtime_type').default("llama_cpp").notNull(),
    quantization: text('quantization').default("").notNull(),
    context_length: integer('context_length').default(2048).notNull(),
    status: text('status').default("registered").notNull(),
    verified_at: text('verified_at'),
    smoke_test_passed: integer('smoke_test_passed').default(0).notNull(),
    last_latency_ms: integer('last_latency_ms').default(0).notNull(),
    last_error: text('last_error').default("").notNull(),
    is_active: integer('is_active').default(0).notNull(),
    metadata_json: text('metadata_json').default("{}").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const mediaEditorSettings = pgTable(
  'media_editor_settings',
  {
    media_id: integer('media_id').notNull().primaryKey().references(() => mediaItems.id, { onDelete: 'cascade' }),
    brightness: doublePrecision('brightness').default(100).notNull(),
    contrast: doublePrecision('contrast').default(100).notNull(),
    saturation: doublePrecision('saturation').default(100).notNull(),
    flip_horizontal: integer('flip_horizontal').default(0).notNull(),
    aspect_preset: text('aspect_preset').default("auto").notNull(),
    playback_rate: doublePrecision('playback_rate').default(1).notNull(),
    volume_gain: doublePrecision('volume_gain').default(1).notNull(),
    overlay_text: text('overlay_text').default("").notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const mediaFolders = pgTable(
  'media_folders',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    parent_id: integer('parent_id'),
    color: text('color').default("#D4A853").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const mediaImportJobs = pgTable(
  'media_import_jobs',
  {
    id: text('id').primaryKey(),
    source_url: text('source_url').notNull(),
    normalized_url: text('normalized_url').notNull(),
    provider: text('provider').default("direct").notNull(),
    media_type: text('media_type'),
    storage_status: text('storage_status'),
    status: text('status').default("pending").notNull(),
    stage_label: text('stage_label').default("").notNull(),
    bytes_downloaded: bigint('bytes_downloaded', { mode: 'number' }).default(0).notNull(),
    total_bytes: bigint('total_bytes', { mode: 'number' }),
    media_item_id: integer('media_item_id'),
    error_code: text('error_code'),
    error_message: text('error_message'),
    can_embed_fallback: integer('can_embed_fallback').default(0).notNull(),
    attempts: integer('attempts').default(1).notNull(),
    requested_by: text('requested_by').default("operator").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const mediaItems = pgTable(
  'media_items',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    original_filename: text('original_filename').notNull(),
    media_type: text('media_type').notNull(),
    mime_type: text('mime_type').notNull(),
    file_ext: text('file_ext').notNull(),
    file_size: bigint('file_size', { mode: 'number' }).default(0).notNull(),
    file_path: text('file_path').notNull(),
    playable_path: text('playable_path').default("").notNull(),
    thumbnail_path: text('thumbnail_path').default("").notNull(),
    cover_path: text('cover_path').default("").notNull(),
    subtitle_path: text('subtitle_path').default("").notNull(),
    folder_id: integer('folder_id'),
    category: text('category').default("General").notNull(),
    tags_json: text('tags_json').default("[]").notNull(),
    description: text('description').default("").notNull(),
    artist: text('artist').default("").notNull(),
    duration_ms: bigint('duration_ms', { mode: 'number' }).default(0).notNull(),
    width: integer('width').default(0).notNull(),
    height: integer('height').default(0).notNull(),
    slide_count: integer('slide_count').default(0).notNull(),
    pptx_deck_json: text('pptx_deck_json').default("").notNull(),
    last_position_sec: doublePrecision('last_position_sec').default(0).notNull(),
    is_favorite: integer('is_favorite').default(0).notNull(),
    use_count: integer('use_count').default(0).notNull(),
    last_opened_at: text('last_opened_at'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    source_url: text('source_url').default("").notNull(),
    original_url: text('original_url').default("").notNull(),
    provider: text('provider').default("local").notNull(),
    provider_content_id: text('provider_content_id').default("").notNull(),
    storage_status: text('storage_status').default("local").notNull(),
    playback_strategy: text('playback_strategy').default("").notNull(),
    compatibility_status: text('compatibility_status').default("").notNull(),
    processing_status: text('processing_status').default("ready").notNull(),
    embed_url: text('embed_url').default("").notNull(),
    external_thumbnail_url: text('external_thumbnail_url').default("").notNull(),
    creator: text('creator').default("").notNull(),
    content_hash: text('content_hash').default("").notNull(),
    owner_role: text('owner_role').default("operator").notNull(),
    last_played_at: text('last_played_at'),
    last_error_json: text('last_error_json').default("").notNull(),
    source_metadata_json: text('source_metadata_json').default("{}").notNull(),
  },
);

export const mediaPlaylistItems = pgTable(
  'media_playlist_items',
  {
    id: serial('id').primaryKey(),
    playlist_id: integer('playlist_id').notNull().references(() => mediaPlaylists.id, { onDelete: 'cascade' }),
    media_id: integer('media_id').references(() => mediaItems.id, { onDelete: 'cascade' }),
    hymn_audio_track_id: integer('hymn_audio_track_id'),
    sort_order: integer('sort_order').default(0).notNull(),
  },
);

export const mediaPlaylists = pgTable(
  'media_playlists',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    media_type: text('media_type').default("mixed").notNull(),
    description: text('description').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const missingHymnRequests = pgTable(
  'missing_hymn_requests',
  {
    id: serial('id').primaryKey(),
    query: text('query').notNull(),
    language: text('language').default("ar").notNull(),
    notes: text('notes').default("").notNull(),
    requester_url: text('requester_url').default("").notNull(),
    status: text('status').default("open").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const phase2AuditLogs = pgTable(
  'phase2_audit_logs',
  {
    id: serial('id').primaryKey(),
    actor_role: text('actor_role').default("operator").notNull(),
    action: text('action').notNull(),
    target_type: text('target_type').notNull(),
    target_id: text('target_id').default("").notNull(),
    destination: text('destination').default("").notNull(),
    status: text('status').default("ok").notNull(),
    details_json: text('details_json').default("{}").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const presentationHistory = pgTable(
  'presentation_history',
  {
    id: serial('id').primaryKey(),
    item_type: text('item_type').default("bible").notNull(),
    title: text('title').default("").notNull(),
    content: text('content').default("").notNull(),
    presented_at: text('presented_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    reference: text('reference').default("").notNull(),
    content_preview: text('content_preview').default("").notNull(),
    payload_json: text('payload_json').default("{}").notNull(),
    source_trigger: text('source_trigger').default("manual").notNull(),
  },
  (t) => [
    index('idx_pres_history_presented_at').on(t.presented_at),
  ]
);

export const presentationTemplates = pgTable(
  'presentation_templates',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    category: text('category').default("custom").notNull(),
    is_builtin: integer('is_builtin').default(0).notNull(),
    config_json: text('config_json').default("{}").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const productionOsKv = pgTable(
  'production_os_kv',
  {
    key: text('key').primaryKey(),
    value_json: text('value_json').notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const productionScenarios = pgTable(
  'production_scenarios',
  {
    id: text('id').primaryKey(),
    name_ar: text('name_ar').notNull(),
    name_en: text('name_en').notNull(),
    description_ar: text('description_ar').default("").notNull(),
    description_en: text('description_en').default("").notNull(),
    is_builtin: integer('is_builtin').default(0).notNull(),
    steps_json: text('steps_json').default("[]").notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const qrAccessTokens = pgTable(
  'qr_access_tokens',
  {
    id: text('id').primaryKey(),
    access_type: text('access_type').notNull(),
    token_hash: text('token_hash').notNull(),
    token_prefix: text('token_prefix').default("").notNull(),
    room_slug: text('room_slug').default("main-sanctuary").notNull(),
    role_scope: text('role_scope').notNull(),
    label: text('label').default("").notNull(),
    expires_at: text('expires_at').notNull(),
    revoked_at: text('revoked_at'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    last_used_at: text('last_used_at'),
    use_count: integer('use_count').default(0).notNull(),
  },
);

export const roomSyncLogs = pgTable(
  'room_sync_logs',
  {
    id: serial('id').primaryKey(),
    room_slug: text('room_slug').notNull(),
    event_type: text('event_type').notNull(),
    detail: text('detail').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const schemaMigrationsLedger = pgTable(
  'schema_migrations_ledger',
  {
    id: text('id').notNull().primaryKey(),
    description: text('description').notNull(),
    applied_at: text('applied_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    checksum: text('checksum').notNull(),
  },
);

export const serviceHistory = pgTable(
  'service_history',
  {
    id: serial('id').primaryKey(),
    service_plan_id: integer('service_plan_id'),
    title: text('title').notNull(),
    scheduled_date: text('scheduled_date').default("").notNull(),
    completed_at: text('completed_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    total_duration_sec: integer('total_duration_sec').default(0).notNull(),
    sections_json: text('sections_json').default("[]").notNull(),
    status: text('status').default("completed").notNull(),
    notes: text('notes').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const servicePlans = pgTable(
  'service_plans',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    theme_topic: text('theme_topic').default("").notNull(),
    notes: text('notes').default("").notNull(),
    items_json: text('items_json').default("[]").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    status: text('status').default("prepared").notNull(),
    is_template: integer('is_template').default(0).notNull(),
    scheduled_date: text('scheduled_date').default("").notNull(),
    total_duration_sec: integer('total_duration_sec').default(0).notNull(),
    sections_json: text('sections_json').default("[]").notNull(),
  },
);

export const servicePlaylistCues = pgTable(
  'service_playlist_cues',
  {
    id: text('id').primaryKey(),
    sort_order: integer('sort_order').default(0).notNull(),
    cue_json: text('cue_json').notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const serviceRecoverySessions = pgTable(
  'service_recovery_sessions',
  {
    id: serial('id').primaryKey(),
    session_key: text('session_key').notNull(),
    service_plan_id: integer('service_plan_id'),
    service_title: text('service_title').default("").notNull(),
    active_cue_id: text('active_cue_id'),
    active_section_index: integer('active_section_index').default(0).notNull(),
    active_item_type: text('active_item_type').default("none").notNull(),
    active_title: text('active_title').default("").notNull(),
    bible_ref_json: text('bible_ref_json').default("").notNull(),
    hymn_id: integer('hymn_id'),
    media_id: integer('media_id'),
    slide_index: integer('slide_index').default(0).notNull(),
    playback_sec: doublePrecision('playback_sec').default(0).notNull(),
    slides_json: text('slides_json').default("[]").notNull(),
    playlist_json: text('playlist_json').default("[]").notNull(),
    stage_snapshot_json: text('stage_snapshot_json').default("{}").notNull(),
    status: text('status').default("active").notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const speakerHandoffMessages = pgTable(
  'speaker_handoff_messages',
  {
    id: text('id').primaryKey(),
    from_speaker: text('from_speaker').default("").notNull(),
    to_speaker: text('to_speaker').notNull(),
    segment_title: text('segment_title').default("").notNull(),
    message: text('message').default("").notNull(),
    service_context: text('service_context').default("").notNull(),
    delivery_status: text('delivery_status').default("published").notNull(),
    acknowledged_at: text('acknowledged_at'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const stageAnnouncements = pgTable(
  'stage_announcements',
  {
    id: serial('id').primaryKey(),
    message: text('message').notNull(),
    priority: text('priority').default("normal").notNull(),
    active: integer('active').default(1).notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    dismissed_at: text('dismissed_at'),
  },
);

export const stagePublications = pgTable(
  'stage_publications',
  {
    id: serial('id').primaryKey(),
    entity_type: text('entity_type').default("stage_note").notNull(),
    title: text('title').notNull(),
    summary: text('summary').default("").notNull(),
    body: text('body').default("").notNull(),
    speaker_name: text('speaker_name').default("").notNull(),
    target_role: text('target_role').default("all_stage").notNull(),
    visibility: text('visibility').default("private_stage").notNull(),
    status: text('status').default("draft").notNull(),
    delivery_status: text('delivery_status').default("draft").notNull(),
    published_at: text('published_at'),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const systemErrorLogs = pgTable(
  'system_error_logs',
  {
    id: serial('id').primaryKey(),
    ts: text('ts').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    level: text('level').default("error").notNull(),
    module: text('module').default("server").notNull(),
    code: text('code').default("ERR_GENERAL").notNull(),
    message: text('message').notNull(),
    meta_json: text('meta_json').default("{}").notNull(),
  },
);

export const translations = pgTable(
  'translations',
  {
    code: text('code').primaryKey(),
    name_ar: text('name_ar').notNull(),
    name_en: text('name_en').notNull(),
    language: text('language').notNull(),
    direction: text('direction').notNull(),
    license: text('license').notNull(),
    source_name: text('source_name').notNull(),
    source_url: text('source_url').notNull(),
    attribution: text('attribution').notNull(),
    book_count: integer('book_count').default(0).notNull(),
    chapter_count: integer('chapter_count').default(0).notNull(),
    verse_count: integer('verse_count').default(0).notNull(),
    imported_at: text('imported_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const universalSearchCache = pgTable(
  'universal_search_cache',
  {
    cache_key: text('cache_key').primaryKey(),
    query: text('query').notNull(),
    results_json: text('results_json').notNull(),
    providers_status_json: text('providers_status_json').notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    expires_at: text('expires_at').notNull(),
  },
);

export const verseCollectionItems = pgTable(
  'verse_collection_items',
  {
    id: serial('id').primaryKey(),
    collection_id: integer('collection_id').notNull().references(() => verseCollections.id, { onDelete: 'cascade' }),
    translation_code: text('translation_code').notNull(),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse_start: integer('verse_start').default(1).notNull(),
    verse_end: integer('verse_end').default(1).notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
  },
);

export const verseCollections = pgTable(
  'verse_collections',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

export const verses = pgTable(
  'verses',
  {
    id: serial('id').primaryKey(),
    translation_code: text('translation_code').notNull().references(() => translations.code, { onDelete: 'cascade' }),
    book_id: integer('book_id').notNull().references(() => books.id, { onDelete: 'cascade' }),
    book_code: text('book_code').notNull(),
    chapter: integer('chapter').notNull(),
    verse: integer('verse').notNull(),
    text: text('text').notNull(),
    text_normalized: text('text_normalized').notNull(),
  },
  (t) => [
    uniqueIndex('idx_verses_unique_ref').on(t.translation_code, t.book_id, t.chapter, t.verse),
    index('idx_verses_book_chapter').on(t.translation_code, t.book_code, t.chapter),
  ],
);

export const worshipSetItems = pgTable(
  'worship_set_items',
  {
    id: serial('id').primaryKey(),
    set_id: integer('set_id').notNull(),
    hymn_id: integer('hymn_id').notNull(),
    sort_order: integer('sort_order').default(0).notNull(),
    target_bpm: integer('target_bpm').default(0).notNull(),
    notes: text('notes').default("").notNull(),
  },
);

export const worshipSets = pgTable(
  'worship_sets',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    service_plan_id: integer('service_plan_id'),
    notes: text('notes').default("").notNull(),
    created_at: text('created_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
    updated_at: text('updated_at').default(sql`to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI:SS')`).notNull(),
  },
);

// === Cloud SQL Durability, Storage Metadata & Sync Tables ===
export const schemaMigrations = pgTable('schema_migrations', {
  version: text('version').primaryKey(),
  description: text('description').notNull(),
  checksum: text('checksum').notNull(),
  appliedAt: timestamp('applied_at').defaultNow().notNull(),
});

export const cloudMediaObjects = pgTable('cloud_media_objects', {
  id: serial('id').primaryKey(),
  objectKey: text('object_key').notNull().unique(),
  storageBackend: text('storage_backend').notNull().default('postgres_inline'), // gcs | postgres_inline | local_ephemeral
  originalFilename: text('original_filename').notNull(),
  mimeType: text('mime_type').notNull().default('application/octet-stream'),
  byteSize: bigint('byte_size', { mode: 'number' }).notNull().default(0),
  sha256Hash: text('sha256_hash').notNull(),
  mediaItemId: integer('media_item_id').references(() => mediaItems.id, { onDelete: 'set null' }),
  bucketName: text('bucket_name').notNull().default(''),
  inlineContentBase64: text('inline_content_base64'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const cloudSyncQueue = pgTable('cloud_sync_queue', {
  id: serial('id').primaryKey(),
  entityTable: text('entity_table').notNull(),
  entityId: text('entity_id').notNull(),
  operation: text('operation').notNull(), // upsert | delete
  payloadJson: text('payload_json').notNull().default('{}'),
  status: text('status').notNull().default('pending'), // pending | synced | failed
  errorMessage: text('error_message').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  syncedAt: timestamp('synced_at'),
});

export const cloudAuditEvents = pgTable('cloud_audit_events', {
  id: serial('id').primaryKey(),
  eventType: text('event_type').notNull(),
  actor: text('actor').notNull().default('system'),
  summary: text('summary').notNull(),
  detailsJson: text('details_json').notNull().default('{}'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
