import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { firebaseAppletConfig, type OwnerAuthContext } from './authService.ts';
import type {
  AppSettings,
  AutomationSettings,
  CorroboratingSource,
  DiscoveredArticle,
  FacebookPageSummary,
  GeneratedPost,
  GroundingSource,
  ImageStorageType,
  MigrationStatus,
  PublishingRecord,
  VisualConcept,
} from '../../src/types.ts';

const PROJECT_ID = firebaseAppletConfig.projectId;
const DATABASE_ID = firebaseAppletConfig.firestoreDatabaseId || '(default)';
const BASE_URL = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(PROJECT_ID)}/databases/${encodeURIComponent(DATABASE_ID)}/documents`;

// ---------- Firestore REST Value Encoding / Decoding ----------
type FsValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields?: Record<string, FsValue> } };

function encodeValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    if (Number.isInteger(val)) return { integerValue: String(val) };
    return { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeValue(item)) } };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FsValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) fields[k] = encodeValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function decodeValue(val: FsValue | undefined): unknown {
  if (!val) return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) return (val.arrayValue.values ?? []).map((v) => decodeValue(v));
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val.mapValue.fields ?? {})) {
      out[k] = decodeValue(v);
    }
    return out;
  }
  return null;
}

interface FsDocument {
  name: string;
  fields?: Record<string, FsValue>;
}

function decodeDoc<T extends Record<string, unknown>>(doc: FsDocument): T & { id: string } {
  const id = doc.name.split('/').pop() || '';
  const out: Record<string, unknown> = { id };
  for (const [k, v] of Object.entries(doc.fields ?? {})) {
    out[k] = decodeValue(v);
  }
  return out as T & { id: string };
}

function encodeFields(data: Record<string, unknown>): { fields: Record<string, FsValue> } {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = encodeValue(v);
  }
  return { fields };
}

async function fsFetch(
  auth: OwnerAuthContext,
  url: string,
  options?: RequestInit,
): Promise<Response> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${auth.idToken}`,
      'Content-Type': 'application/json',
      ...(options?.headers ?? {}),
    },
  });
  return res;
}

async function extractFsError(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: { message?: string; status?: string } };
    return json.error?.message || json.error?.status || `Firestore HTTP ${res.status}`;
  } catch {
    return `Firestore HTTP ${res.status}`;
  }
}

export function generateDocId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

export async function getDocById<T extends Record<string, unknown>>(
  auth: OwnerAuthContext,
  collectionName: string,
  docId: string,
): Promise<(T & { id: string }) | null> {
  const url = `${BASE_URL}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fsFetch(auth, url, { method: 'GET' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(await extractFsError(res));
  const doc = (await res.json()) as FsDocument;
  return decodeDoc<T>(doc);
}

export async function setDocById(
  auth: OwnerAuthContext,
  collectionName: string,
  docId: string,
  data: Record<string, unknown>,
  updateMask?: string[],
): Promise<void> {
  let url = `${BASE_URL}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  if (updateMask && updateMask.length > 0) {
    const params = new URLSearchParams();
    for (const f of updateMask) params.append('updateMask.fieldPaths', f);
    url += `?${params.toString()}`;
  }
  const res = await fsFetch(auth, url, {
    method: 'PATCH',
    body: JSON.stringify(encodeFields(data)),
  });
  if (!res.ok) {
    throw new Error(`Firestore write failed (${collectionName}/${docId}): ${await extractFsError(res)}`);
  }
}

export async function deleteDocById(
  auth: OwnerAuthContext,
  collectionName: string,
  docId: string,
): Promise<void> {
  const url = `${BASE_URL}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`;
  const res = await fsFetch(auth, url, { method: 'DELETE' });
  if (res.status === 404) return;
  if (!res.ok) throw new Error(await extractFsError(res));
}

export async function listOwnerDocs<T extends Record<string, unknown>>(
  auth: OwnerAuthContext,
  collectionName: string,
  maxDocs = 300,
): Promise<Array<T & { id: string }>> {
  const url = `${BASE_URL}:runQuery`;
  const structuredQuery = {
    from: [{ collectionId: collectionName }],
    where: {
      fieldFilter: {
        field: { fieldPath: 'ownerUid' },
        op: 'EQUAL',
        value: { stringValue: auth.uid },
      },
    },
    limit: maxDocs,
  };

  const res = await fsFetch(auth, url, {
    method: 'POST',
    body: JSON.stringify({ structuredQuery }),
  });

  if (!res.ok) {
    throw new Error(`Firestore query failed (${collectionName}): ${await extractFsError(res)}`);
  }

  const rows = (await res.json()) as Array<{ document?: FsDocument }>;
  const docs: Array<T & { id: string }> = [];
  for (const row of rows) {
    if (row.document) {
      docs.push(decodeDoc<T>(row.document));
    }
  }
  return docs;
}

// ---------- Owner Bootstrap ----------
export async function ensureOwnerRecord(auth: OwnerAuthContext): Promise<void> {
  const existing = await getDocById(auth, 'owners', auth.uid);
  if (!existing) {
    await setDocById(auth, 'owners', auth.uid, {
      uid: auth.uid,
      email: auth.email,
      claimedAt: new Date().toISOString(),
    });
  }
}

// ---------- Domain Mappers & Defaults ----------
export function defaultAppSettings(): AppSettings {
  return {
    theme: 'dark',
    defaultLanguage: 'auto',
    preferredCategories: [
      'Breaking News',
      'Pakistan',
      'International',
      'Technology and AI',
      'Business and Economy',
    ],
    preferredSources: [],
    aiTone: 'editorial',
    aiLength: 'standard',
    includeSourceLinkInCaption: true,
    includeHashtags: true,
    autoVerifyWithSearch: true,
    brandName: 'TrendPulse AI',
    updatedAt: new Date().toISOString(),
  };
}

export function defaultAutomationSettings(): AutomationSettings {
  return {
    enabled: false,
    paused: false,
    autoDiscoverEnabled: false,
    discoveryIntervalMinutes: 60,
    maxPostsPerDay: 5,
    minIntervalMinutes: 120,
    categories: ['Pakistan', 'International', 'Technology and AI', 'Business and Economy'],
    preferredLanguages: ['en', 'ur'],
    minCorroborationSources: 2,
    holdBreakingForReview: true,
    holdUnverifiedForReview: true,
    autoGenerateContent: true,
    duplicateDetection: true,
    lastRunAt: null,
    lastRunSummary: null,
    updatedAt: new Date().toISOString(),
  };
}

export function mapFsArticle(raw: Record<string, unknown> & { id: string }): DiscoveredArticle {
  return {
    id: raw.id,
    title: String(raw.title ?? ''),
    summary: String(raw.summary ?? ''),
    url: String(raw.url ?? ''),
    urlHash: String(raw.urlHash ?? ''),
    titleFingerprint: String(raw.titleFingerprint ?? ''),
    source: String(raw.source ?? ''),
    category: String(raw.category ?? 'International'),
    country: String(raw.country ?? 'International'),
    language: raw.language === 'ur' ? 'ur' : 'en',
    publishedAt: String(raw.publishedAt ?? new Date().toISOString()),
    discoveredAt: String(raw.discoveredAt ?? new Date().toISOString()),
    isTrending: Boolean(raw.isTrending),
    trendingReason: String(raw.trendingReason ?? ''),
    corroborationCount: Number(raw.corroborationCount ?? 1),
    corroboratingSources: Array.isArray(raw.corroboratingSources)
      ? (raw.corroboratingSources as CorroboratingSource[])
      : [],
    status: (raw.status as DiscoveredArticle['status']) || 'new',
  };
}

export function mapFsPost(raw: Record<string, unknown> & { id: string }): GeneratedPost {
  const imageRefId = typeof raw.imageRefId === 'string' && raw.imageRefId ? raw.imageRefId : null;
  const defaultVisual: VisualConcept = {
    kicker: String(raw.category ?? 'News'),
    graphicHeadline: String(raw.headline ?? ''),
    subline: String(raw.sourceName ?? ''),
    template: 'broadsheet',
    moodColor: '#0B1424',
    accentStyle: 'gold',
    motif: 'globe',
  };
  return {
    id: raw.id,
    articleId: String(raw.articleId ?? ''),
    headline: String(raw.headline ?? ''),
    summary: String(raw.summary ?? ''),
    facebookCaption: String(raw.facebookCaption ?? ''),
    hashtags: Array.isArray(raw.hashtags) ? (raw.hashtags as string[]) : [],
    sourceAttribution: String(raw.sourceAttribution ?? ''),
    originalUrl: String(raw.originalUrl ?? ''),
    sourceName: String(raw.sourceName ?? ''),
    category: String(raw.category ?? 'International'),
    language: raw.language === 'ur' ? 'ur' : 'en',
    languageReason: String(raw.languageReason ?? ''),
    verificationStatus: (raw.verificationStatus as GeneratedPost['verificationStatus']) || 'needs_review',
    verificationNotes: String(raw.verificationNotes ?? ''),
    editorialFlags: Array.isArray(raw.editorialFlags) ? (raw.editorialFlags as string[]) : [],
    groundingSources: Array.isArray(raw.groundingSources) ? (raw.groundingSources as GroundingSource[]) : [],
    visualConcept: (raw.visualConcept as VisualConcept) || defaultVisual,
    imageRefId,
    imageStorageType: (raw.imageStorageType as ImageStorageType) || (imageRefId ? 'firestore_media' : 'none'),
    imageUrl: imageRefId ? `/api/media/${encodeURIComponent(imageRefId)}` : null,
    imageFormat: (raw.imageFormat as GeneratedPost['imageFormat']) || 'landscape',
    imageTemplate: (raw.imageTemplate as GeneratedPost['imageTemplate']) || 'broadsheet',
    reviewStatus: (raw.reviewStatus as GeneratedPost['reviewStatus']) || 'draft',
    holdReason: typeof raw.holdReason === 'string' ? raw.holdReason : null,
    createdAt: String(raw.createdAt ?? new Date().toISOString()),
    updatedAt: String(raw.updatedAt ?? new Date().toISOString()),
  };
}

export function mapFsHistory(raw: Record<string, unknown> & { id: string }): PublishingRecord {
  const imageRefId = typeof raw.imageRefId === 'string' && raw.imageRefId ? raw.imageRefId : null;
  return {
    id: raw.id,
    postId: typeof raw.postId === 'string' ? raw.postId : null,
    articleId: typeof raw.articleId === 'string' ? raw.articleId : null,
    idempotencyKey: typeof raw.idempotencyKey === 'string' ? raw.idempotencyKey : undefined,
    headline: String(raw.headline ?? ''),
    originalSource: String(raw.originalSource ?? ''),
    originalUrl: String(raw.originalUrl ?? ''),
    caption: String(raw.caption ?? ''),
    hashtags: Array.isArray(raw.hashtags) ? (raw.hashtags as string[]) : [],
    imageRefId,
    imageUrl: imageRefId ? `/api/media/${encodeURIComponent(imageRefId)}` : null,
    language: raw.language === 'ur' ? 'ur' : 'en',
    publishedAt: String(raw.publishedAt ?? new Date().toISOString()),
    facebookPageName: String(raw.facebookPageName ?? ''),
    facebookPageId: String(raw.facebookPageId ?? ''),
    facebookPostId: typeof raw.facebookPostId === 'string' ? raw.facebookPostId : null,
    result:
      raw.result === 'success' ? 'success' : raw.result === 'uncertain' ? 'uncertain' : 'failed',
    errorMessage: typeof raw.errorMessage === 'string' ? raw.errorMessage : null,
    mode: raw.mode === 'automatic' ? 'automatic' : 'manual',
  };
}

// ---------- High-Level Store Helpers ----------
export async function getFsAppSettings(auth: OwnerAuthContext): Promise<AppSettings> {
  const doc = await getDocById(auth, 'settings', 'app');
  if (!doc) {
    const def = defaultAppSettings();
    await setDocById(auth, 'settings', 'app', { ...def, kind: 'app', ownerUid: auth.uid });
    return def;
  }
  return {
    theme: doc.theme === 'light' ? 'light' : 'dark',
    defaultLanguage: (doc.defaultLanguage as AppSettings['defaultLanguage']) || 'auto',
    preferredCategories: Array.isArray(doc.preferredCategories) ? (doc.preferredCategories as string[]) : [],
    preferredSources: Array.isArray(doc.preferredSources) ? (doc.preferredSources as string[]) : [],
    aiTone: (doc.aiTone as AppSettings['aiTone']) || 'editorial',
    aiLength: (doc.aiLength as AppSettings['aiLength']) || 'standard',
    includeSourceLinkInCaption: doc.includeSourceLinkInCaption !== false,
    includeHashtags: doc.includeHashtags !== false,
    autoVerifyWithSearch: doc.autoVerifyWithSearch !== false,
    brandName: String(doc.brandName ?? 'TrendPulse AI'),
    updatedAt: String(doc.updatedAt ?? new Date().toISOString()),
  };
}

export async function saveFsAppSettings(
  auth: OwnerAuthContext,
  patch: Partial<AppSettings>,
): Promise<AppSettings> {
  const current = await getFsAppSettings(auth);
  const next: AppSettings = { ...current, ...patch, updatedAt: new Date().toISOString() };
  await setDocById(auth, 'settings', 'app', { ...next, kind: 'app', ownerUid: auth.uid });
  return next;
}

export async function getFsAutomationSettings(auth: OwnerAuthContext): Promise<AutomationSettings> {
  const doc = await getDocById(auth, 'settings', 'automation');
  if (!doc) {
    const def = defaultAutomationSettings();
    await setDocById(auth, 'settings', 'automation', { ...def, kind: 'automation', ownerUid: auth.uid });
    return def;
  }
  return {
    enabled: Boolean(doc.enabled),
    paused: Boolean(doc.paused),
    autoDiscoverEnabled: Boolean(doc.autoDiscoverEnabled),
    discoveryIntervalMinutes: Number(doc.discoveryIntervalMinutes ?? 60),
    maxPostsPerDay: Number(doc.maxPostsPerDay ?? 5),
    minIntervalMinutes: Number(doc.minIntervalMinutes ?? 120),
    categories: Array.isArray(doc.categories) ? (doc.categories as string[]) : [],
    preferredLanguages: Array.isArray(doc.preferredLanguages)
      ? (doc.preferredLanguages as ('en' | 'ur')[])
      : ['en', 'ur'],
    minCorroborationSources: Number(doc.minCorroborationSources ?? 2),
    holdBreakingForReview: doc.holdBreakingForReview !== false,
    holdUnverifiedForReview: doc.holdUnverifiedForReview !== false,
    autoGenerateContent: doc.autoGenerateContent !== false,
    duplicateDetection: doc.duplicateDetection !== false,
    lastRunAt: typeof doc.lastRunAt === 'string' ? doc.lastRunAt : null,
    lastRunSummary: typeof doc.lastRunSummary === 'string' ? doc.lastRunSummary : null,
    updatedAt: String(doc.updatedAt ?? new Date().toISOString()),
  };
}

export async function saveFsAutomationSettings(
  auth: OwnerAuthContext,
  patch: Partial<AutomationSettings>,
): Promise<AutomationSettings> {
  const current = await getFsAutomationSettings(auth);
  const next: AutomationSettings = { ...current, ...patch, updatedAt: new Date().toISOString() };
  await setDocById(auth, 'settings', 'automation', { ...next, kind: 'automation', ownerUid: auth.uid });
  return next;
}

export interface StoredFacebookIntegrationDoc {
  ownerUid: string;
  encryptedUserToken: string | null;
  encryptedPageToken: string | null;
  encryptedPagesPayload: string | null;
  tokenExpiresAt: string | null;
  selectedPageId: string | null;
  selectedPageName: string | null;
  selectedPagePicture: string | null;
  selectedPageCategory: string | null;
  availablePagesMeta: FacebookPageSummary[];
  connectedAt: string | null;
  lastPublishAt: string | null;
  lastPublishResult: string | null;
  lastPublishError: string | null;
  encryptionVersion: string | null;
  updatedAt: string;
}

export async function getFsFacebookIntegration(
  auth: OwnerAuthContext,
): Promise<StoredFacebookIntegrationDoc | null> {
  const doc = await getDocById<Record<string, unknown>>(auth, 'integrations', 'facebook');
  if (!doc) return null;
  return {
    ownerUid: String(doc.ownerUid ?? auth.uid),
    encryptedUserToken: typeof doc.encryptedUserToken === 'string' ? doc.encryptedUserToken : null,
    encryptedPageToken: typeof doc.encryptedPageToken === 'string' ? doc.encryptedPageToken : null,
    encryptedPagesPayload: typeof doc.encryptedPagesPayload === 'string' ? doc.encryptedPagesPayload : null,
    tokenExpiresAt: typeof doc.tokenExpiresAt === 'string' ? doc.tokenExpiresAt : null,
    selectedPageId: typeof doc.selectedPageId === 'string' ? doc.selectedPageId : null,
    selectedPageName: typeof doc.selectedPageName === 'string' ? doc.selectedPageName : null,
    selectedPagePicture: typeof doc.selectedPagePicture === 'string' ? doc.selectedPagePicture : null,
    selectedPageCategory: typeof doc.selectedPageCategory === 'string' ? doc.selectedPageCategory : null,
    availablePagesMeta: Array.isArray(doc.availablePagesMeta)
      ? (doc.availablePagesMeta as FacebookPageSummary[])
      : [],
    connectedAt: typeof doc.connectedAt === 'string' ? doc.connectedAt : null,
    lastPublishAt: typeof doc.lastPublishAt === 'string' ? doc.lastPublishAt : null,
    lastPublishResult: typeof doc.lastPublishResult === 'string' ? doc.lastPublishResult : null,
    lastPublishError: typeof doc.lastPublishError === 'string' ? doc.lastPublishError : null,
    encryptionVersion: typeof doc.encryptionVersion === 'string' ? doc.encryptionVersion : null,
    updatedAt: String(doc.updatedAt ?? new Date().toISOString()),
  };
}

export async function saveFsFacebookIntegration(
  auth: OwnerAuthContext,
  data: StoredFacebookIntegrationDoc,
): Promise<void> {
  await setDocById(auth, 'integrations', 'facebook', {
    ...data,
    ownerUid: auth.uid,
    updatedAt: new Date().toISOString(),
  });
}

// ---------- Media Assets Collection (Separate from Post Documents) ----------
export interface StoredMediaAsset {
  id: string;
  postId: string | null;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  format: 'landscape' | 'square' | 'portrait';
  width: number;
  height: number;
  byteSize: number;
  dataBase64: string;
  createdAt: string;
  updatedAt: string;
}

export async function saveMediaAsset(
  auth: OwnerAuthContext,
  params: {
    assetId?: string;
    postId: string | null;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    format: 'landscape' | 'square' | 'portrait';
    width: number;
    height: number;
    buffer: Buffer;
  },
): Promise<{ assetId: string; byteSize: number; storageType: ImageStorageType }> {
  if (params.buffer.length > 680_000) {
    throw new Error(
      `Compressed image is ${Math.round(params.buffer.length / 1024)} KB, exceeding the 680 KB Firestore free-tier document limit.`,
    );
  }
  const nowIso = new Date().toISOString();
  const assetId = params.assetId || generateDocId('img');
  const existing = params.assetId ? await getDocById(auth, 'media_assets', assetId) : null;

  await setDocById(auth, 'media_assets', assetId, {
    ownerUid: auth.uid,
    postId: params.postId,
    mimeType: params.mimeType,
    format: params.format,
    width: params.width,
    height: params.height,
    byteSize: params.buffer.length,
    dataBase64: params.buffer.toString('base64'),
    createdAt: existing && typeof existing.createdAt === 'string' ? existing.createdAt : nowIso,
    updatedAt: nowIso,
  });

  return { assetId, byteSize: params.buffer.length, storageType: 'firestore_media' };
}

export async function getMediaAsset(
  auth: OwnerAuthContext,
  assetId: string,
): Promise<StoredMediaAsset | null> {
  const doc = await getDocById<Record<string, unknown>>(auth, 'media_assets', assetId);
  if (!doc || typeof doc.dataBase64 !== 'string') return null;
  return {
    id: doc.id,
    postId: typeof doc.postId === 'string' ? doc.postId : null,
    mimeType: (doc.mimeType as StoredMediaAsset['mimeType']) || 'image/jpeg',
    format: (doc.format as StoredMediaAsset['format']) || 'landscape',
    width: Number(doc.width ?? 1200),
    height: Number(doc.height ?? 630),
    byteSize: Number(doc.byteSize ?? 0),
    dataBase64: doc.dataBase64,
    createdAt: String(doc.createdAt ?? ''),
    updatedAt: String(doc.updatedAt ?? ''),
  };
}

// ---------- Non-Destructive SQLite -> Firestore Migration ----------
function getSqlitePath(): string | null {
  const main = path.resolve(process.cwd(), 'data', 'trendpulse.db');
  if (fs.existsSync(main)) return main;
  const backup = path.resolve(process.cwd(), 'data', 'trendpulse.db.backup');
  if (fs.existsSync(backup)) return backup;
  return null;
}

export async function inspectMigrationStatus(auth: OwnerAuthContext): Promise<MigrationStatus> {
  const sqlitePath = getSqlitePath();
  let sqliteCounts = { articles: 0, posts: 0, history: 0, discoveryRuns: 0 };

  if (sqlitePath) {
    try {
      const { default: Database } = await import('better-sqlite3');
      const sdb = new Database(sqlitePath, { readonly: true });
      sqliteCounts = {
        articles: Number((sdb.prepare('SELECT COUNT(*) as c FROM articles').get() as { c: number }).c),
        posts: Number((sdb.prepare('SELECT COUNT(*) as c FROM generated_posts').get() as { c: number }).c),
        history: Number((sdb.prepare('SELECT COUNT(*) as c FROM publishing_history').get() as { c: number }).c),
        discoveryRuns: Number((sdb.prepare('SELECT COUNT(*) as c FROM discovery_runs').get() as { c: number }).c),
      };
      sdb.close();
    } catch {
      // ignore if SQLite unavailable
    }
  }

  const [articles, posts, history, mediaAssets] = await Promise.all([
    listOwnerDocs(auth, 'articles', 500),
    listOwnerDocs(auth, 'generated_posts', 200),
    listOwnerDocs(auth, 'publishing_history', 200),
    listOwnerDocs(auth, 'media_assets', 200),
  ]);

  return {
    sqliteBackupExists: Boolean(sqlitePath),
    sqliteCounts,
    firestoreCounts: {
      articles: articles.length,
      posts: posts.length,
      history: history.length,
      mediaAssets: mediaAssets.length,
    },
  };
}

export async function migrateSqliteToFirestore(auth: OwnerAuthContext): Promise<{
  backupFile: string;
  migratedArticles: number;
  migratedPosts: number;
  migratedHistory: number;
  migratedRuns: number;
  skippedExisting: number;
}> {
  const sqlitePath = getSqlitePath();
  if (!sqlitePath) {
    throw new Error('No local SQLite database found to migrate.');
  }

  // Always ensure a dated backup copy exists before reading
  const backupFile = path.resolve(process.cwd(), 'data', 'trendpulse.db.backup');
  if (sqlitePath !== backupFile && !fs.existsSync(backupFile)) {
    fs.copyFileSync(sqlitePath, backupFile);
  }

  const { default: Database } = await import('better-sqlite3');
  const sdb = new Database(sqlitePath, { readonly: true });

  let migratedArticles = 0;
  let migratedPosts = 0;
  let migratedHistory = 0;
  let migratedRuns = 0;
  let skippedExisting = 0;

  try {
    const existingArticles = await listOwnerDocs<Record<string, unknown>>(auth, 'articles', 600);
    const existingArticleIds = new Set(existingArticles.map((a) => a.id));
    const existingUrlHashes = new Set(existingArticles.map((a) => String(a.urlHash ?? '')));

    const articleRows = sdb
      .prepare('SELECT * FROM articles ORDER BY published_at DESC LIMIT 300')
      .all() as Record<string, unknown>[];

    const legacyArticleMap = new Map<number, string>();

    // Batch concurrency of 10 to keep migration snappy and quota-friendly
    for (let i = 0; i < articleRows.length; i += 10) {
      const slice = articleRows.slice(i, i + 10);
      await Promise.all(
        slice.map(async (row) => {
          const legacyId = Number(row.id);
          const urlHash = String(row.url_hash);
          const docId = `art_${urlHash.slice(0, 20)}`;
          legacyArticleMap.set(legacyId, docId);
          if (existingArticleIds.has(docId) || existingUrlHashes.has(urlHash)) {
            skippedExisting++;
            return;
          }
          let corrob: CorroboratingSource[] = [];
          try {
            corrob = JSON.parse(String(row.corroborating_sources_json || '[]')) as CorroboratingSource[];
          } catch {
            corrob = [];
          }
          await setDocById(auth, 'articles', docId, {
            ownerUid: auth.uid,
            legacyId,
            title: String(row.title).slice(0, 600),
            summary: String(row.summary ?? '').slice(0, 2000),
            url: String(row.url).slice(0, 2048),
            urlHash: urlHash.slice(0, 64),
            titleFingerprint: String(row.title_fingerprint ?? '').slice(0, 500),
            source: String(row.source).slice(0, 200),
            category: String(row.category).slice(0, 100),
            country: String(row.country ?? 'International').slice(0, 100),
            language: row.language === 'ur' ? 'ur' : 'en',
            publishedAt: String(row.published_at),
            discoveredAt: String(row.discovered_at),
            isTrending: Boolean(row.is_trending),
            trendingReason: String(row.trending_reason ?? '').slice(0, 600),
            corroborationCount: Math.max(1, Number(row.corroboration_count ?? 1)),
            corroboratingSources: corrob.slice(0, 30),
            status: ['new', 'drafted', 'published', 'held', 'ignored'].includes(String(row.status))
              ? String(row.status)
              : 'new',
          });
          migratedArticles++;
        }),
      );
    }

    // Migrate generated posts (+ extract any embedded base64 images into media_assets!)
    const postRows = sdb.prepare('SELECT * FROM generated_posts ORDER BY id ASC').all() as Record<string, unknown>[];
    for (const row of postRows) {
      const legacyId = Number(row.id);
      const docId = `post_legacy_${legacyId}`;
      const exists = await getDocById(auth, 'generated_posts', docId);
      if (exists) {
        skippedExisting++;
        continue;
      }

      let imageRefId: string | null = null;
      let imageStorageType: ImageStorageType = 'none';
      const rawImg = row.image_data_url as string | null;
      if (rawImg && rawImg.startsWith('data:image/')) {
        const match = rawImg.match(/^data:(image\/(?:png|jpeg|webp));base64,(.+)$/);
        if (match) {
          try {
            const { default: sharp } = await import('sharp');
            const jpegBuf = await sharp(Buffer.from(match[2], 'base64'))
              .jpeg({ quality: 84, mozjpeg: true })
              .toBuffer();
            const meta = await sharp(jpegBuf).metadata();
            const saved = await saveMediaAsset(auth, {
              assetId: `img_legacy_post_${legacyId}`,
              postId: docId,
              mimeType: 'image/jpeg',
              format: (row.image_format as 'landscape' | 'square' | 'portrait') || 'landscape',
              width: meta.width || 1200,
              height: meta.height || 630,
              buffer: jpegBuf,
            });
            imageRefId = saved.assetId;
            imageStorageType = saved.storageType;
          } catch {
            // keep post even if image conversion fails
          }
        }
      }

      const safeParse = <T,>(s: unknown, fb: T): T => {
        try {
          return JSON.parse(String(s || '')) as T;
        } catch {
          return fb;
        }
      };

      const mappedArticleId = legacyArticleMap.get(Number(row.article_id)) || `legacy_art_${row.article_id}`;
      await setDocById(auth, 'generated_posts', docId, {
        ownerUid: auth.uid,
        legacyId,
        articleId: mappedArticleId,
        headline: String(row.headline).slice(0, 500),
        summary: String(row.summary ?? '').slice(0, 2500),
        facebookCaption: String(row.facebook_caption).slice(0, 6000),
        hashtags: safeParse<string[]>(row.hashtags_json, []).slice(0, 25),
        sourceAttribution: String(row.source_attribution ?? '').slice(0, 500),
        originalUrl: String(row.original_url ?? '').slice(0, 2048),
        sourceName: String(row.source_name ?? '').slice(0, 200),
        category: String(row.category ?? 'International').slice(0, 100),
        language: row.language === 'ur' ? 'ur' : 'en',
        languageReason: String(row.language_reason ?? '').slice(0, 500),
        verificationStatus: ['verified', 'developing', 'needs_review'].includes(String(row.verification_status))
          ? String(row.verification_status)
          : 'needs_review',
        verificationNotes: String(row.verification_notes ?? '').slice(0, 3000),
        editorialFlags: safeParse<string[]>(row.editorial_flags_json, []).slice(0, 20),
        groundingSources: safeParse<GroundingSource[]>(row.grounding_sources_json, []).slice(0, 20),
        visualConcept: safeParse<VisualConcept>(row.visual_concept_json, {
          kicker: String(row.category ?? 'News'),
          graphicHeadline: String(row.headline),
          subline: String(row.source_name ?? ''),
          template: 'broadsheet',
          moodColor: '#0B1424',
          accentStyle: 'gold',
          motif: 'globe',
        }),
        imageRefId,
        imageStorageType,
        imageFormat: ['landscape', 'square', 'portrait'].includes(String(row.image_format))
          ? String(row.image_format)
          : 'landscape',
        imageTemplate: ['broadsheet', 'breaking', 'masthead', 'split', 'minimal'].includes(String(row.image_template))
          ? String(row.image_template)
          : 'broadsheet',
        reviewStatus: ['draft', 'approved', 'held_for_review', 'published'].includes(String(row.review_status))
          ? String(row.review_status)
          : 'draft',
        holdReason: row.hold_reason ? String(row.hold_reason).slice(0, 1500) : null,
        createdAt: String(row.created_at),
        updatedAt: String(row.updated_at),
      });
      migratedPosts++;
    }

    // Migrate publishing history
    const histRows = sdb.prepare('SELECT * FROM publishing_history ORDER BY id ASC').all() as Record<string, unknown>[];
    for (const row of histRows) {
      const legacyId = Number(row.id);
      const docId = `hist_legacy_${legacyId}`;
      const exists = await getDocById(auth, 'publishing_history', docId);
      if (exists) {
        skippedExisting++;
        continue;
      }
      let hashtags: string[] = [];
      try {
        hashtags = JSON.parse(String(row.hashtags_json || '[]')) as string[];
      } catch {
        hashtags = [];
      }
      await setDocById(auth, 'publishing_history', docId, {
        ownerUid: auth.uid,
        postId: row.post_id !== null ? `post_legacy_${row.post_id}` : null,
        articleId: row.article_id !== null ? (legacyArticleMap.get(Number(row.article_id)) || `legacy_art_${row.article_id}`) : null,
        idempotencyKey: String(row.idempotency_key || `legacy-${legacyId}`).slice(0, 200),
        headline: String(row.headline).slice(0, 500),
        headlineFingerprint: String(row.headline_fingerprint ?? '').slice(0, 500),
        originalSource: String(row.original_source ?? '').slice(0, 200),
        originalUrl: String(row.original_url ?? '').slice(0, 2048),
        caption: String(row.caption ?? '').slice(0, 7000),
        hashtags: hashtags.slice(0, 25),
        imageRefId: null,
        language: row.language === 'ur' ? 'ur' : 'en',
        publishedAt: String(row.published_at),
        facebookPageName: String(row.facebook_page_name ?? '').slice(0, 200),
        facebookPageId: String(row.facebook_page_id ?? '').slice(0, 128),
        facebookPostId: row.facebook_post_id ? String(row.facebook_post_id).slice(0, 200) : null,
        result: row.result === 'success' ? 'success' : 'failed',
        errorMessage: row.error_message ? String(row.error_message).slice(0, 2000) : null,
        mode: row.mode === 'automatic' ? 'automatic' : 'manual',
      });
      migratedHistory++;
    }

    // Migrate discovery runs
    const runRows = sdb.prepare('SELECT * FROM discovery_runs ORDER BY id DESC LIMIT 20').all() as Record<string, unknown>[];
    for (const row of runRows) {
      const legacyId = Number(row.id);
      const docId = `run_legacy_${legacyId}`;
      const exists = await getDocById(auth, 'discovery_runs', docId);
      if (exists) continue;
      await setDocById(auth, 'discovery_runs', docId, {
        ownerUid: auth.uid,
        startedAt: String(row.started_at),
        finishedAt: String(row.finished_at),
        articlesFound: Number(row.articles_found ?? 0),
        newArticles: Number(row.new_articles ?? 0),
        duplicatesMerged: Number(row.duplicates_merged ?? 0),
        feedsSucceeded: Number(row.feeds_succeeded ?? 0),
        feedsFailed: Number(row.feeds_failed ?? 0),
        errorSummary: row.error_summary ? String(row.error_summary).slice(0, 1000) : null,
      });
      migratedRuns++;
    }
  } finally {
    sdb.close();
  }

  return {
    backupFile: 'data/trendpulse.db.backup',
    migratedArticles,
    migratedPosts,
    migratedHistory,
    migratedRuns,
    skippedExisting,
  };
}
