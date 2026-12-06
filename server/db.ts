import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  AutomationSettings,
  CorroboratingSource,
  DiscoveredArticle,
  GeneratedPost,
  GroundingSource,
  PublishingRecord,
  VisualConcept,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'trendpulse.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS articles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    url_hash TEXT NOT NULL UNIQUE,
    title_fingerprint TEXT NOT NULL,
    source TEXT NOT NULL,
    category TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'International',
    language TEXT NOT NULL DEFAULT 'en',
    published_at TEXT NOT NULL,
    discovered_at TEXT NOT NULL,
    is_trending INTEGER NOT NULL DEFAULT 0,
    trending_reason TEXT NOT NULL DEFAULT '',
    corroboration_count INTEGER NOT NULL DEFAULT 1,
    corroborating_sources_json TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'new'
  );

  CREATE INDEX IF NOT EXISTS idx_articles_published ON articles(published_at DESC);
  CREATE INDEX IF NOT EXISTS idx_articles_category ON articles(category);
  CREATE INDEX IF NOT EXISTS idx_articles_status ON articles(status);

  CREATE TABLE IF NOT EXISTS generated_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    article_id INTEGER NOT NULL,
    headline TEXT NOT NULL,
    summary TEXT NOT NULL,
    facebook_caption TEXT NOT NULL,
    hashtags_json TEXT NOT NULL DEFAULT '[]',
    source_attribution TEXT NOT NULL,
    original_url TEXT NOT NULL,
    source_name TEXT NOT NULL,
    category TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'en',
    language_reason TEXT NOT NULL DEFAULT '',
    verification_status TEXT NOT NULL DEFAULT 'needs_review',
    verification_notes TEXT NOT NULL DEFAULT '',
    editorial_flags_json TEXT NOT NULL DEFAULT '[]',
    grounding_sources_json TEXT NOT NULL DEFAULT '[]',
    visual_concept_json TEXT NOT NULL,
    image_data_url TEXT,
    image_format TEXT NOT NULL DEFAULT 'landscape',
    image_template TEXT NOT NULL DEFAULT 'broadsheet',
    review_status TEXT NOT NULL DEFAULT 'draft',
    hold_reason TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (article_id) REFERENCES articles(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_posts_article ON generated_posts(article_id);
  CREATE INDEX IF NOT EXISTS idx_posts_updated ON generated_posts(updated_at DESC);

  CREATE TABLE IF NOT EXISTS publishing_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER,
    article_id INTEGER,
    idempotency_key TEXT UNIQUE,
    headline TEXT NOT NULL,
    headline_fingerprint TEXT NOT NULL,
    original_source TEXT NOT NULL,
    original_url TEXT NOT NULL,
    caption TEXT NOT NULL,
    hashtags_json TEXT NOT NULL DEFAULT '[]',
    image_data_url TEXT,
    language TEXT NOT NULL DEFAULT 'en',
    published_at TEXT NOT NULL,
    facebook_page_name TEXT NOT NULL DEFAULT '',
    facebook_page_id TEXT NOT NULL DEFAULT '',
    facebook_post_id TEXT,
    result TEXT NOT NULL,
    error_message TEXT,
    mode TEXT NOT NULL DEFAULT 'manual'
  );

  CREATE INDEX IF NOT EXISTS idx_history_published ON publishing_history(published_at DESC);
  CREATE INDEX IF NOT EXISTS idx_history_article ON publishing_history(article_id);

  CREATE TABLE IF NOT EXISTS facebook_connection (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    user_access_token TEXT,
    token_expires_at TEXT,
    selected_page_id TEXT,
    selected_page_name TEXT,
    selected_page_access_token TEXT,
    selected_page_picture TEXT,
    selected_page_category TEXT,
    available_pages_json TEXT NOT NULL DEFAULT '[]',
    connected_at TEXT,
    last_publish_at TEXT,
    last_publish_result TEXT,
    last_publish_error TEXT
  );

  CREATE TABLE IF NOT EXISTS oauth_states (
    state TEXT PRIMARY KEY,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS automation_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 0,
    paused INTEGER NOT NULL DEFAULT 0,
    auto_discover_enabled INTEGER NOT NULL DEFAULT 0,
    discovery_interval_minutes INTEGER NOT NULL DEFAULT 60,
    max_posts_per_day INTEGER NOT NULL DEFAULT 5,
    min_interval_minutes INTEGER NOT NULL DEFAULT 120,
    categories_json TEXT NOT NULL DEFAULT '["Pakistan","International","Technology and AI","Business and Economy"]',
    preferred_languages_json TEXT NOT NULL DEFAULT '["en","ur"]',
    min_corroboration_sources INTEGER NOT NULL DEFAULT 2,
    hold_breaking_for_review INTEGER NOT NULL DEFAULT 1,
    hold_unverified_for_review INTEGER NOT NULL DEFAULT 1,
    auto_generate_content INTEGER NOT NULL DEFAULT 1,
    duplicate_detection INTEGER NOT NULL DEFAULT 1,
    last_run_at TEXT,
    last_run_summary TEXT,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS app_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    theme TEXT NOT NULL DEFAULT 'dark',
    default_language TEXT NOT NULL DEFAULT 'auto',
    preferred_categories_json TEXT NOT NULL DEFAULT '["Breaking News","Pakistan","International","Technology and AI","Business and Economy"]',
    preferred_sources_json TEXT NOT NULL DEFAULT '[]',
    ai_tone TEXT NOT NULL DEFAULT 'editorial',
    ai_length TEXT NOT NULL DEFAULT 'standard',
    include_source_link_in_caption INTEGER NOT NULL DEFAULT 1,
    include_hashtags INTEGER NOT NULL DEFAULT 1,
    auto_verify_with_search INTEGER NOT NULL DEFAULT 1,
    brand_name TEXT NOT NULL DEFAULT 'TrendPulse AI',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS discovery_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at TEXT NOT NULL,
    finished_at TEXT NOT NULL,
    articles_found INTEGER NOT NULL DEFAULT 0,
    new_articles INTEGER NOT NULL DEFAULT 0,
    duplicates_merged INTEGER NOT NULL DEFAULT 0,
    feeds_succeeded INTEGER NOT NULL DEFAULT 0,
    feeds_failed INTEGER NOT NULL DEFAULT 0,
    error_summary TEXT
  );
`);

const nowIso = new Date().toISOString();

db.prepare(`INSERT OR IGNORE INTO facebook_connection (id) VALUES (1)`).run();
db.prepare(`INSERT OR IGNORE INTO automation_settings (id, updated_at) VALUES (1, ?)`).run(nowIso);
db.prepare(`INSERT OR IGNORE INTO app_settings (id, updated_at) VALUES (1, ?)`).run(nowIso);

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function mapArticleRow(row: Record<string, unknown>): DiscoveredArticle {
  return {
    id: String(row.id),
    title: String(row.title),
    summary: String(row.summary ?? ''),
    url: String(row.url),
    urlHash: String(row.url_hash),
    titleFingerprint: String(row.title_fingerprint),
    source: String(row.source),
    category: String(row.category),
    country: String(row.country),
    language: row.language === 'ur' ? 'ur' : 'en',
    publishedAt: String(row.published_at),
    discoveredAt: String(row.discovered_at),
    isTrending: Boolean(row.is_trending),
    trendingReason: String(row.trending_reason ?? ''),
    corroborationCount: Number(row.corroboration_count ?? 1),
    corroboratingSources: safeJsonParse<CorroboratingSource[]>(
      row.corroborating_sources_json as string,
      [],
    ),
    status: row.status as DiscoveredArticle['status'],
  };
}

export function mapPostRow(row: Record<string, unknown>): GeneratedPost {
  const defaultVisual: VisualConcept = {
    kicker: String(row.category ?? 'News'),
    graphicHeadline: String(row.headline ?? ''),
    subline: String(row.source_name ?? ''),
    template: 'broadsheet',
    moodColor: '#0B1424',
    accentStyle: 'gold',
    motif: 'globe',
  };
  return {
    id: String(row.id),
    articleId: String(row.article_id),
    headline: String(row.headline),
    summary: String(row.summary),
    facebookCaption: String(row.facebook_caption),
    hashtags: safeJsonParse<string[]>(row.hashtags_json as string, []),
    sourceAttribution: String(row.source_attribution),
    originalUrl: String(row.original_url),
    sourceName: String(row.source_name),
    category: String(row.category),
    language: (row.language === 'ur' ? 'ur' : 'en'),
    languageReason: String(row.language_reason ?? ''),
    verificationStatus: (row.verification_status as GeneratedPost['verificationStatus']) ?? 'needs_review',
    verificationNotes: String(row.verification_notes ?? ''),
    editorialFlags: safeJsonParse<string[]>(row.editorial_flags_json as string, []),
    groundingSources: safeJsonParse<GroundingSource[]>(row.grounding_sources_json as string, []),
    visualConcept: safeJsonParse<VisualConcept>(row.visual_concept_json as string, defaultVisual),
    imageRefId: null,
    imageStorageType: 'none',
    imageUrl: null,
    imageDataUrl: (row.image_data_url as string | null) ?? null,
    imageFormat: (row.image_format as GeneratedPost['imageFormat']) ?? 'landscape',
    imageTemplate: (row.image_template as GeneratedPost['imageTemplate']) ?? 'broadsheet',
    reviewStatus: (row.review_status as GeneratedPost['reviewStatus']) ?? 'draft',
    holdReason: (row.hold_reason as string | null) ?? null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapHistoryRow(row: Record<string, unknown>): PublishingRecord {
  return {
    id: String(row.id),
    postId: row.post_id === null ? null : String(row.post_id),
    articleId: row.article_id === null ? null : String(row.article_id),
    headline: String(row.headline),
    originalSource: String(row.original_source),
    originalUrl: String(row.original_url),
    caption: String(row.caption),
    hashtags: safeJsonParse<string[]>(row.hashtags_json as string, []),
    imageRefId: null,
    imageUrl: null,
    imageDataUrl: (row.image_data_url as string | null) ?? null,
    language: row.language === 'ur' ? 'ur' : 'en',
    publishedAt: String(row.published_at),
    facebookPageName: String(row.facebook_page_name ?? ''),
    facebookPageId: String(row.facebook_page_id ?? ''),
    facebookPostId: (row.facebook_post_id as string | null) ?? null,
    result: row.result === 'success' ? 'success' : 'failed',
    errorMessage: (row.error_message as string | null) ?? null,
    mode: row.mode === 'automatic' ? 'automatic' : 'manual',
  };
}

export function getAutomationSettings(): AutomationSettings {
  const row = db.prepare('SELECT * FROM automation_settings WHERE id = 1').get() as Record<string, unknown>;
  return {
    enabled: Boolean(row.enabled),
    paused: Boolean(row.paused),
    autoDiscoverEnabled: Boolean(row.auto_discover_enabled),
    discoveryIntervalMinutes: Number(row.discovery_interval_minutes),
    maxPostsPerDay: Number(row.max_posts_per_day),
    minIntervalMinutes: Number(row.min_interval_minutes),
    categories: safeJsonParse<string[]>(row.categories_json as string, []),
    preferredLanguages: safeJsonParse<('en' | 'ur')[]>(row.preferred_languages_json as string, ['en', 'ur']),
    minCorroborationSources: Number(row.min_corroboration_sources),
    holdBreakingForReview: Boolean(row.hold_breaking_for_review),
    holdUnverifiedForReview: Boolean(row.hold_unverified_for_review),
    autoGenerateContent: Boolean(row.auto_generate_content),
    duplicateDetection: Boolean(row.duplicate_detection),
    lastRunAt: (row.last_run_at as string | null) ?? null,
    lastRunSummary: (row.last_run_summary as string | null) ?? null,
    updatedAt: String(row.updated_at),
  };
}

export function getAppSettings(): AppSettings {
  const row = db.prepare('SELECT * FROM app_settings WHERE id = 1').get() as Record<string, unknown>;
  return {
    theme: row.theme === 'light' ? 'light' : 'dark',
    defaultLanguage: (row.default_language as AppSettings['defaultLanguage']) ?? 'auto',
    preferredCategories: safeJsonParse<string[]>(row.preferred_categories_json as string, []),
    preferredSources: safeJsonParse<string[]>(row.preferred_sources_json as string, []),
    aiTone: (row.ai_tone as AppSettings['aiTone']) ?? 'editorial',
    aiLength: (row.ai_length as AppSettings['aiLength']) ?? 'standard',
    includeSourceLinkInCaption: Boolean(row.include_source_link_in_caption),
    includeHashtags: Boolean(row.include_hashtags),
    autoVerifyWithSearch: Boolean(row.auto_verify_with_search),
    brandName: String(row.brand_name ?? 'TrendPulse AI'),
    updatedAt: String(row.updated_at),
  };
}
