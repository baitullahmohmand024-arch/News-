import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { requireOwner } from './server/services/authService.ts';
import { runPublishingQueueCycle } from './server/services/automationEngine.ts';
import { isEncryptionConfigured } from './server/services/cryptoService.ts';
import {
  createMetaAuthUrl,
  disconnectFacebook,
  getFacebookStatus,
  getMetaConfig,
  handleMetaOAuthCallback,
  publishPostToFacebook,
  selectFacebookPage,
} from './server/services/facebookService.ts';
import {
  deleteDocById,
  ensureOwnerRecord,
  generateDocId,
  getDocById,
  getFsAppSettings,
  getFsAutomationSettings,
  getMediaAsset,
  inspectMigrationStatus,
  listOwnerDocs,
  mapFsArticle,
  mapFsHistory,
  mapFsPost,
  migrateSqliteToFirestore,
  saveFsAppSettings,
  saveFsAutomationSettings,
  saveMediaAsset,
  setDocById,
} from './server/services/firestoreRest.ts';
import {
  generateNewsPost,
  isGeminiConfigured,
  regenerateVisualConcept,
  verifyStoryWithSearch,
} from './server/services/geminiStudio.ts';
import { listAvailableSources, runNewsDiscovery } from './server/services/newsDiscovery.ts';
import {
  compressDataUrlToJpeg,
  renderServerEditorialImage,
} from './server/services/serverImageRenderer.ts';
import { NEWS_CATEGORIES } from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const app = express();

app.set('trust proxy', 1);
app.use(express.json({ limit: '12mb' }));

// Simple per-route in-memory rate limiter
const rateBuckets = new Map<string, number[]>();
function enforceRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < windowMs);
  if (list.length >= maxRequests) {
    rateBuckets.set(key, list);
    return false;
  }
  list.push(now);
  rateBuckets.set(key, list);
  return true;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

// ---------- Public Health & OAuth Callback Routes ONLY ----------
// Zero sensitive data returned from /api/health
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    authRequired: true,
    database: 'firestore',
    geminiConfigured: isGeminiConfigured(),
    facebookConfigured: getMetaConfig().configured,
    encryptionConfigured: isEncryptionConfigured(),
    timestamp: new Date().toISOString(),
  });
});

// Official Meta OAuth callback (protected by single-use random CSRF state bound to verified owner)
const handleFacebookCallback: express.RequestHandler = async (req, res) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const errorDesc = typeof req.query.error_description === 'string' ? req.query.error_description : '';

  if (errorDesc) {
    res.status(400).send(`<!doctype html><html><body style="font-family:sans-serif;background:#0B1424;color:#F8F7F3;padding:32px;">
      <h2>Facebook Authorization Cancelled</h2>
      <p>${escapeHtml(errorDesc)}</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'META_OAUTH_ERROR', error: ${JSON.stringify(errorDesc)} }, '*');
          setTimeout(() => window.close(), 1200);
        }
      </script>
    </body></html>`);
    return;
  }

  if (!code || !state) {
    res.status(400).send('Missing authorization code or state.');
    return;
  }

  try {
    const { pageCount } = await handleMetaOAuthCallback(code, state);
    res.send(`<!doctype html><html><body style="font-family:sans-serif;background:#0B1424;color:#F8F7F3;padding:32px;">
      <h2>Facebook Connected</h2>
      <p>Successfully linked ${pageCount} Page(s) with AES-256-GCM encrypted token storage. This window will close automatically.</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'META_OAUTH_SUCCESS', pageCount: ${JSON.stringify(pageCount)} }, '*');
          window.close();
        } else {
          window.location.href = '/';
        }
      </script>
    </body></html>`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Authorization failed.';
    res.status(400).send(`<!doctype html><html><body style="font-family:sans-serif;background:#0B1424;color:#F8F7F3;padding:32px;">
      <h2>Facebook Connection Error</h2>
      <p>${escapeHtml(msg)}</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'META_OAUTH_ERROR', error: ${JSON.stringify(msg)} }, '*');
        }
      </script>
    </body></html>`);
  }
};

app.get(['/auth/facebook/callback', '/auth/facebook/callback/'], handleFacebookCallback);

// ---------- Protected Owner-Only API Gate ----------
// Every /api/* route below verifies Firebase ID token AND authorized owner UID/email
app.use('/api', requireOwner);

app.get('/api/auth/me', async (req, res) => {
  try {
    await ensureOwnerRecord(req.owner!);
    res.json({
      uid: req.owner!.uid,
      email: req.owner!.email,
      uidLockedByEnv: req.owner!.uidLockedByEnv,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to verify owner profile.' });
  }
});

// ---------- Migration (SQLite Backup -> Firestore) ----------
app.get('/api/migration/status', async (req, res) => {
  try {
    const status = await inspectMigrationStatus(req.owner!);
    res.json(status);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to inspect migration status.' });
  }
});

app.post('/api/migration/run', async (req, res) => {
  try {
    await ensureOwnerRecord(req.owner!);
    const report = await migrateSqliteToFirestore(req.owner!);
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Migration failed.' });
  }
});

// ---------- Protected Media Asset Serving ----------
app.get('/api/media/:assetId', async (req, res) => {
  const assetId = String(req.params.assetId || '');
  if (!isValidDocId(assetId)) {
    res.status(400).json({ error: 'Invalid media asset ID.' });
    return;
  }
  try {
    const asset = await getMediaAsset(req.owner!, assetId);
    if (!asset) {
      res.status(404).json({ error: 'Image asset not found.' });
      return;
    }
    const buf = Buffer.from(asset.dataBase64, 'base64');
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Length', String(buf.length));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(buf);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load image.' });
  }
});

// ---------- Dashboard ----------
app.get('/api/dashboard', async (req, res) => {
  try {
    const auth = req.owner!;
    await ensureOwnerRecord(auth);

    const [articlesRaw, postsRaw, historyRaw, runsRaw, fbStatus, automation, migStatus] =
      await Promise.all([
        listOwnerDocs<Record<string, unknown>>(auth, 'articles', 500),
        listOwnerDocs<Record<string, unknown>>(auth, 'generated_posts', 200),
        listOwnerDocs<Record<string, unknown>>(auth, 'publishing_history', 200),
        listOwnerDocs<Record<string, unknown>>(auth, 'discovery_runs', 20),
        getFacebookStatus(auth),
        getFsAutomationSettings(auth),
        inspectMigrationStatus(auth).catch(() => ({
          sqliteBackupExists: false,
          sqliteCounts: { articles: 0, posts: 0, history: 0, discoveryRuns: 0 },
          firestoreCounts: { articles: 0, posts: 0, history: 0, mediaAssets: 0 },
        })),
      ]);

    const articles = articlesRaw.map(mapFsArticle).sort((a, b) => {
      if (a.isTrending !== b.isTrending) return a.isTrending ? -1 : 1;
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
    });
    const posts = postsRaw.map(mapFsPost);
    const history = historyRaw
      .map(mapFsHistory)
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

    const runs = runsRaw.sort(
      (a, b) =>
        new Date(String(b.finishedAt ?? 0)).getTime() -
        new Date(String(a.finishedAt ?? 0)).getTime(),
    );
    const lastRun = runs[0] ?? null;

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const publishedToday = history.filter(
      (h) => h.result === 'success' && new Date(h.publishedAt).getTime() >= startOfDay.getTime(),
    ).length;

    res.json({
      stats: {
        totalDiscovered: articles.length,
        trendingStories: articles.filter((a) => a.isTrending).length,
        postsGenerated: posts.length,
        publishedSuccess: history.filter((h) => h.result === 'success').length,
        publishedFailed: history.filter((h) => h.result === 'failed').length,
        publishedUncertain: history.filter((h) => h.result === 'uncertain').length,
        heldForReview: posts.filter((p) => p.reviewStatus === 'held_for_review').length,
        approvedReady: posts.filter((p) => p.reviewStatus === 'approved').length,
        publishedToday,
      },
      owner: {
        uid: auth.uid,
        email: auth.email,
        uidLockedByEnv: auth.uidLockedByEnv,
      },
      storage: {
        database: 'firestore',
        imageStorage: 'firestore_media',
        sqliteBackupAvailable: migStatus.sqliteBackupExists && migStatus.sqliteCounts.articles > 0,
        sqliteArticleCount: migStatus.sqliteCounts.articles,
      },
      facebook: fbStatus,
      automation,
      geminiConfigured: isGeminiConfigured(),
      latestArticles: articles.slice(0, 8),
      recentHistory: history.slice(0, 6),
      lastDiscovery: lastRun
        ? {
            id: lastRun.id,
            startedAt: String(lastRun.startedAt),
            finishedAt: String(lastRun.finishedAt),
            articlesFound: Number(lastRun.articlesFound ?? 0),
            newArticles: Number(lastRun.newArticles ?? 0),
            duplicatesMerged: Number(lastRun.duplicatesMerged ?? 0),
            feedsSucceeded: Number(lastRun.feedsSucceeded ?? 0),
            feedsFailed: Number(lastRun.feedsFailed ?? 0),
            errorSummary: typeof lastRun.errorSummary === 'string' ? lastRun.errorSummary : null,
          }
        : null,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load dashboard.' });
  }
});

// ---------- News Discovery ----------
app.get('/api/news/sources', (_req, res) => {
  res.json({
    sources: listAvailableSources(),
    categories: NEWS_CATEGORIES,
    optionalApis: {
      gnewsConfigured: Boolean(process.env.GNEWS_API_KEY?.trim()),
    },
  });
});

app.get('/api/news', async (req, res) => {
  try {
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const country = typeof req.query.country === 'string' ? req.query.country.trim() : '';
    const dateRange = typeof req.query.dateRange === 'string' ? req.query.dateRange.trim() : 'all';
    const trendingOnly = req.query.trending === 'true';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const limitCount = Math.min(250, Math.max(1, Number(req.query.limit) || 150));

    const all = (await listOwnerDocs<Record<string, unknown>>(req.owner!, 'articles', 500)).map(
      mapFsArticle,
    );

    const countries = Array.from(new Set(all.map((a) => a.country))).sort();

    let cutoffMs = 0;
    if (dateRange === '24h') cutoffMs = Date.now() - 24 * 60 * 60 * 1000;
    else if (dateRange === '48h') cutoffMs = Date.now() - 48 * 60 * 60 * 1000;
    else if (dateRange === '7d') cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

    const filtered = all
      .filter((a) => {
        if (category && category !== 'All' && a.category !== category) return false;
        if (country && country !== 'All' && a.country !== country) return false;
        if (trendingOnly && !a.isTrending) return false;
        if (cutoffMs && new Date(a.publishedAt).getTime() < cutoffMs) return false;
        if (search) {
          const hay = `${a.title} ${a.summary} ${a.source}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (a.isTrending !== b.isTrending) return a.isTrending ? -1 : 1;
        if (a.corroborationCount !== b.corroborationCount) {
          return b.corroborationCount - a.corroborationCount;
        }
        return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
      })
      .slice(0, limitCount);

    res.json({ articles: filtered, countries });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to query articles.' });
  }
});

const discoverSchema = z.object({
  categories: z.array(z.string()).optional(),
  maxAgeHours: z.number().min(6).max(168).optional(),
  runQueueAfter: z.boolean().optional(),
});

app.post('/api/news/discover', async (req, res) => {
  if (!enforceRateLimit('discover', 6, 60_000)) {
    res.status(429).json({ error: 'Please wait a moment before starting another discovery scan.' });
    return;
  }

  const parsed = discoverSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid discovery request parameters.' });
    return;
  }

  try {
    const auth = req.owner!;
    await ensureOwnerRecord(auth);
    const appSettings = await getFsAppSettings(auth);
    const result = await runNewsDiscovery(auth, {
      categories: parsed.data.categories && parsed.data.categories.length > 0 ? parsed.data.categories : undefined,
      preferredSources: appSettings.preferredSources.length > 0 ? appSettings.preferredSources : undefined,
      maxAgeHours: parsed.data.maxAgeHours ?? 72,
    });

    // If automation is enabled and user opted to process queue after manual discovery, run safely
    let queueSummary: string | null = null;
    if (parsed.data.runQueueAfter) {
      const auto = await getFsAutomationSettings(auth);
      if (auto.enabled && !auto.paused) {
        const report = await runPublishingQueueCycle(auth, {
          manualTrigger: true,
          includeDiscovery: false,
        }).catch(() => null);
        queueSummary = report?.summary ?? null;
      }
    }

    res.json({ ...result, queueSummary });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Live news discovery failed. No fake stories were created.',
    });
  }
});

app.delete('/api/news/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!isValidDocId(id)) {
    res.status(400).json({ error: 'Invalid article ID.' });
    return;
  }
  try {
    await deleteDocById(req.owner!, 'articles', id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete article.' });
  }
});

// ---------- Gemini Writing Studio & Posts ----------
app.get('/api/posts', async (req, res) => {
  try {
    const reviewStatus = typeof req.query.reviewStatus === 'string' ? req.query.reviewStatus : '';
    const all = (await listOwnerDocs<Record<string, unknown>>(req.owner!, 'generated_posts', 200))
      .map(mapFsPost)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    const posts =
      reviewStatus && reviewStatus !== 'all'
        ? all.filter((p) => p.reviewStatus === reviewStatus)
        : all;

    res.json({ posts });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load generated posts.' });
  }
});

const generatePostSchema = z.object({
  articleId: z.string().min(1).max(128),
  languagePreference: z.enum(['auto', 'en', 'ur']).optional(),
  tone: z.enum(['editorial', 'breaking', 'explainer']).optional(),
  length: z.enum(['concise', 'standard', 'detailed']).optional(),
  verifyWithSearch: z.boolean().optional(),
  autoGenerateImage: z.boolean().optional(),
});

app.post('/api/posts/generate', async (req, res) => {
  if (!enforceRateLimit('generate', 15, 60_000)) {
    res.status(429).json({ error: 'Rate limit reached. Please pause briefly before generating another post.' });
    return;
  }

  const parsed = generatePostSchema.safeParse(req.body);
  if (!parsed.success || !isValidDocId(parsed.data.articleId)) {
    res.status(400).json({ error: 'Invalid post generation request.' });
    return;
  }

  try {
    const auth = req.owner!;
    const articleDoc = await getDocById<Record<string, unknown>>(auth, 'articles', parsed.data.articleId);
    if (!articleDoc) {
      res.status(404).json({ error: 'Selected article was not found.' });
      return;
    }

    const article = mapFsArticle(articleDoc);
    const [settings, auto] = await Promise.all([
      getFsAppSettings(auth),
      getFsAutomationSettings(auth),
    ]);

    const draft = await generateNewsPost({
      article,
      languagePreference: parsed.data.languagePreference ?? settings.defaultLanguage,
      tone: parsed.data.tone ?? settings.aiTone,
      length: parsed.data.length ?? settings.aiLength,
      includeSourceLink: settings.includeSourceLinkInCaption,
      includeHashtags: settings.includeHashtags,
      verifyWithSearch: parsed.data.verifyWithSearch ?? settings.autoVerifyWithSearch,
    });

    const holdReasons: string[] = [];
    if (auto.holdBreakingForReview && article.category === 'Breaking News') {
      holdReasons.push('Breaking News flagged for human editorial review.');
    }
    if (draft.verificationStatus !== 'verified') {
      holdReasons.push(`Verification status: ${draft.verificationStatus.replace('_', ' ')}.`);
    }
    if (draft.editorialFlags.length > 0) {
      holdReasons.push(draft.editorialFlags.join('; '));
    }

    const reviewStatus = holdReasons.length > 0 ? 'held_for_review' : 'draft';
    const nowIso = new Date().toISOString();
    const postId = generateDocId('post');

    // Server-side auto-rendered editorial graphic (ready immediately for Facebook!)
    let imageRefId: string | null = null;
    let imageStorageType: 'none' | 'firestore_media' = 'none';
    if (parsed.data.autoGenerateImage !== false) {
      try {
        const rendered = await renderServerEditorialImage({
          brandName: settings.brandName || 'TrendPulse AI',
          concept: draft.visualConcept,
          sourceName: article.source,
          publishedLabel: new Date(article.publishedAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }),
          language: draft.suggestedLanguage,
          format: 'landscape',
          template: draft.visualConcept.template,
          outputType: 'jpeg',
        });
        const saved = await saveMediaAsset(auth, {
          postId,
          mimeType: rendered.mimeType,
          format: 'landscape',
          width: rendered.width,
          height: rendered.height,
          buffer: rendered.buffer,
        });
        imageRefId = saved.assetId;
        imageStorageType = 'firestore_media';
      } catch {
        // Post creation still succeeds if graphic rendering fails
      }
    }

    const payload = {
      ownerUid: auth.uid,
      articleId: article.id,
      headline: draft.headline.slice(0, 500),
      summary: draft.summary.slice(0, 2500),
      facebookCaption: draft.facebookCaption.slice(0, 6000),
      hashtags: draft.hashtags.slice(0, 25),
      sourceAttribution: draft.sourceAttribution.slice(0, 500),
      originalUrl: article.url.slice(0, 2048),
      sourceName: article.source.slice(0, 200),
      category: article.category.slice(0, 100),
      language: draft.suggestedLanguage,
      languageReason: draft.languageReason.slice(0, 500),
      verificationStatus: draft.verificationStatus,
      verificationNotes: draft.verificationNotes.slice(0, 3000),
      editorialFlags: draft.editorialFlags.slice(0, 20),
      groundingSources: draft.groundingSources.slice(0, 20),
      visualConcept: draft.visualConcept,
      imageRefId,
      imageStorageType,
      imageFormat: 'landscape',
      imageTemplate: draft.visualConcept.template,
      reviewStatus,
      holdReason: holdReasons.length > 0 ? holdReasons.join(' ').slice(0, 1500) : null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    await setDocById(auth, 'generated_posts', postId, payload);

    if (article.status !== 'published') {
      await setDocById(
        auth,
        'articles',
        article.id,
        { status: reviewStatus === 'held_for_review' ? 'held' : 'drafted' },
        ['status'],
      );
    }

    res.status(201).json({ post: mapFsPost({ ...payload, id: postId }) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate post with Gemini.';
    const status = message.includes('NOT CONFIGURED') || message.includes('not configured') ? 503 : 500;
    res.status(status).json({ error: message });
  }
});

// Server-side graphic generation/regeneration endpoint for any post
const renderGraphicSchema = z.object({
  format: z.enum(['landscape', 'square', 'portrait']).optional(),
  template: z.enum(['broadsheet', 'breaking', 'masthead', 'split', 'minimal']).optional(),
  outputType: z.enum(['jpeg', 'png']).optional(),
});

app.post('/api/posts/:id/render-graphic', async (req, res) => {
  const id = String(req.params.id || '');
  if (!isValidDocId(id)) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }
  const parsed = renderGraphicSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid graphic render parameters.' });
    return;
  }

  try {
    const auth = req.owner!;
    const doc = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    if (!doc) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const post = mapFsPost(doc);
    const settings = await getFsAppSettings(auth);
    const format = parsed.data.format ?? post.imageFormat;
    const template = parsed.data.template ?? post.imageTemplate;

    const rendered = await renderServerEditorialImage({
      brandName: settings.brandName || 'TrendPulse AI',
      concept: post.visualConcept,
      sourceName: post.sourceName,
      publishedLabel: new Date(post.createdAt).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }),
      language: post.language,
      format,
      template,
      outputType: parsed.data.outputType ?? 'jpeg',
    });

    const saved = await saveMediaAsset(auth, {
      assetId: post.imageRefId ?? undefined,
      postId: post.id,
      mimeType: rendered.mimeType,
      format,
      width: rendered.width,
      height: rendered.height,
      buffer: rendered.buffer,
    });

    const nowIso = new Date().toISOString();
    await setDocById(
      auth,
      'generated_posts',
      id,
      {
        imageRefId: saved.assetId,
        imageStorageType: saved.storageType,
        imageFormat: format,
        imageTemplate: template,
        updatedAt: nowIso,
      },
      ['imageRefId', 'imageStorageType', 'imageFormat', 'imageTemplate', 'updatedAt'],
    );

    const updated = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    res.json({ post: mapFsPost(updated!), byteSize: saved.byteSize });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to render graphic.' });
  }
});

app.post('/api/posts/:id/verify', async (req, res) => {
  const id = String(req.params.id || '');
  if (!isValidDocId(id)) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  try {
    const auth = req.owner!;
    const postDoc = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    if (!postDoc) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const post = mapFsPost(postDoc);
    const articleDoc = await getDocById<Record<string, unknown>>(auth, 'articles', post.articleId);
    if (!articleDoc) {
      res.status(404).json({ error: 'Original article not found.' });
      return;
    }

    const check = await verifyStoryWithSearch(mapFsArticle(articleDoc));
    const nowIso = new Date().toISOString();
    const newStatus = check.sources.length >= 2 ? 'verified' : 'developing';

    await setDocById(
      auth,
      'generated_posts',
      id,
      {
        verificationNotes: check.notes.slice(0, 3000),
        groundingSources: check.sources.slice(0, 20),
        verificationStatus: newStatus,
        updatedAt: nowIso,
      },
      ['verificationNotes', 'groundingSources', 'verificationStatus', 'updatedAt'],
    );

    const updated = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    res.json({ post: mapFsPost(updated!) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Verification failed.' });
  }
});

const updatePostSchema = z.object({
  headline: z.string().min(3).max(500).optional(),
  summary: z.string().max(2500).optional(),
  facebookCaption: z.string().min(3).max(6000).optional(),
  hashtags: z.array(z.string().max(80)).max(25).optional(),
  sourceAttribution: z.string().max(500).optional(),
  language: z.enum(['en', 'ur']).optional(),
  reviewStatus: z.enum(['draft', 'approved', 'held_for_review']).optional(),
  imageDataUrl: z.string().max(10_000_000).nullable().optional(),
  imageFormat: z.enum(['landscape', 'square', 'portrait']).optional(),
  imageTemplate: z.enum(['broadsheet', 'breaking', 'masthead', 'split', 'minimal']).optional(),
  visualConcept: z
    .object({
      kicker: z.string().max(100),
      graphicHeadline: z.string().max(300),
      subline: z.string().max(250),
      template: z.enum(['broadsheet', 'breaking', 'masthead', 'split', 'minimal']),
      moodColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      accentStyle: z.enum(['gold', 'crimson', 'emerald', 'slate']),
      motif: z.enum(['globe', 'chart', 'circuit', 'scale', 'leaf', 'broadcast', 'cap', 'trophy', 'pulse', 'spark']),
    })
    .optional(),
});

app.patch('/api/posts/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!isValidDocId(id)) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }

  const parsed = updatePostSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid post update fields.' });
    return;
  }

  try {
    const auth = req.owner!;
    const existing = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    if (!existing) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }

    const d = parsed.data;
    const patch: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    const mask: string[] = ['updatedAt'];

    if (d.headline !== undefined) { patch.headline = d.headline; mask.push('headline'); }
    if (d.summary !== undefined) { patch.summary = d.summary; mask.push('summary'); }
    if (d.facebookCaption !== undefined) { patch.facebookCaption = d.facebookCaption; mask.push('facebookCaption'); }
    if (d.hashtags !== undefined) { patch.hashtags = d.hashtags; mask.push('hashtags'); }
    if (d.sourceAttribution !== undefined) { patch.sourceAttribution = d.sourceAttribution; mask.push('sourceAttribution'); }
    if (d.language !== undefined) { patch.language = d.language; mask.push('language'); }
    if (d.imageFormat !== undefined) { patch.imageFormat = d.imageFormat; mask.push('imageFormat'); }
    if (d.imageTemplate !== undefined) { patch.imageTemplate = d.imageTemplate; mask.push('imageTemplate'); }
    if (d.visualConcept !== undefined) { patch.visualConcept = d.visualConcept; mask.push('visualConcept'); }
    if (d.reviewStatus !== undefined) {
      patch.reviewStatus = d.reviewStatus;
      mask.push('reviewStatus');
      if (d.reviewStatus === 'approved') {
        patch.holdReason = null;
        mask.push('holdReason');
      }
    }

    // Store manual Image Studio PNG/JPEG in separate media_assets collection (never embedded in post doc!)
    if (d.imageDataUrl !== undefined) {
      if (d.imageDataUrl === null) {
        patch.imageRefId = null;
        patch.imageStorageType = 'none';
        mask.push('imageRefId', 'imageStorageType');
      } else {
        const compressed = await compressDataUrlToJpeg(d.imageDataUrl);
        const existingRef = typeof existing.imageRefId === 'string' ? existing.imageRefId : undefined;
        const saved = await saveMediaAsset(auth, {
          assetId: existingRef || undefined,
          postId: id,
          mimeType: compressed.mimeType,
          format: d.imageFormat ?? (existing.imageFormat as 'landscape' | 'square' | 'portrait') ?? 'landscape',
          width: compressed.width,
          height: compressed.height,
          buffer: compressed.buffer,
        });
        patch.imageRefId = saved.assetId;
        patch.imageStorageType = saved.storageType;
        mask.push('imageRefId', 'imageStorageType');
      }
    }

    await setDocById(auth, 'generated_posts', id, patch, mask);
    const updated = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    res.json({ post: mapFsPost(updated!) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update post.' });
  }
});

app.post('/api/posts/:id/regenerate-visual', async (req, res) => {
  const id = String(req.params.id || '');
  if (!isValidDocId(id)) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }
  const directionHint = typeof req.body?.directionHint === 'string' ? req.body.directionHint.slice(0, 300) : undefined;

  try {
    const auth = req.owner!;
    const doc = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    if (!doc) {
      res.status(404).json({ error: 'Post not found.' });
      return;
    }
    const post = mapFsPost(doc);
    const concept = await regenerateVisualConcept({
      headline: post.headline,
      category: post.category,
      sourceName: post.sourceName,
      language: post.language,
      directionHint,
    });
    const nowIso = new Date().toISOString();
    await setDocById(
      auth,
      'generated_posts',
      id,
      { visualConcept: concept, imageTemplate: concept.template, updatedAt: nowIso },
      ['visualConcept', 'imageTemplate', 'updatedAt'],
    );
    const updated = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    res.json({ post: mapFsPost(updated!) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to regenerate visual concept.' });
  }
});

app.delete('/api/posts/:id', async (req, res) => {
  const id = String(req.params.id || '');
  if (!isValidDocId(id)) {
    res.status(400).json({ error: 'Invalid post ID.' });
    return;
  }
  try {
    const auth = req.owner!;
    const existing = await getDocById<Record<string, unknown>>(auth, 'generated_posts', id);
    if (existing && typeof existing.imageRefId === 'string' && existing.imageRefId) {
      await deleteDocById(auth, 'media_assets', existing.imageRefId).catch(() => {});
    }
    await deleteDocById(auth, 'generated_posts', id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete post.' });
  }
});

// ---------- Official Meta Facebook Integration ----------
app.get('/api/facebook/status', async (req, res) => {
  try {
    res.json(await getFacebookStatus(req.owner!));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load Facebook status.' });
  }
});

app.get('/api/facebook/auth-url', (req, res) => {
  try {
    const url = createMetaAuthUrl(req.owner!);
    res.json({ url });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : 'Meta integration is not configured.',
      status: 'NOT_CONFIGURED',
    });
  }
});

app.post('/api/facebook/select-page', async (req, res) => {
  const pageId = typeof req.body?.pageId === 'string' ? req.body.pageId.trim() : '';
  if (!pageId) {
    res.status(400).json({ error: 'pageId is required.' });
    return;
  }
  try {
    res.json(await selectFacebookPage(req.owner!, pageId));
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to switch Page.' });
  }
});

app.post('/api/facebook/disconnect', async (req, res) => {
  try {
    res.json(await disconnectFacebook(req.owner!));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Disconnect failed.' });
  }
});

const publishSchema = z.object({
  postId: z.string().min(1).max(128),
  includeImage: z.boolean().default(true),
});

app.post('/api/facebook/publish', async (req, res) => {
  const parsed = publishSchema.safeParse(req.body);
  if (!parsed.success || !isValidDocId(parsed.data.postId)) {
    res.status(400).json({ error: 'Invalid publish request.' });
    return;
  }

  try {
    const auth = req.owner!;
    const doc = await getDocById<Record<string, unknown>>(auth, 'generated_posts', parsed.data.postId);
    if (!doc) {
      res.status(404).json({ error: 'Generated post not found.' });
      return;
    }

    const result = await publishPostToFacebook({
      auth,
      post: mapFsPost(doc),
      mode: 'manual',
      includeImage: parsed.data.includeImage,
    });

    if (!result.success) {
      res.status(result.uncertain ? 202 : 400).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(409).json({ error: err instanceof Error ? err.message : 'Publishing error.' });
  }
});

// ---------- Publishing History ----------
app.get('/api/history', async (req, res) => {
  try {
    const result = typeof req.query.result === 'string' ? req.query.result : 'all';
    const language = typeof req.query.language === 'string' ? req.query.language : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const all = (await listOwnerDocs<Record<string, unknown>>(req.owner!, 'publishing_history', 300))
      .map(mapFsHistory)
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

    const history = all.filter((h) => {
      if ((result === 'success' || result === 'failed' || result === 'uncertain') && h.result !== result) {
        return false;
      }
      if ((language === 'en' || language === 'ur') && h.language !== language) return false;
      if (search) {
        const hay = `${h.headline} ${h.originalSource} ${h.caption} ${h.facebookPostId ?? ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ history });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load publishing history.' });
  }
});

// Resolve an uncertain publishing attempt after owner verifies on Facebook Page
const resolveUncertainSchema = z.object({
  result: z.enum(['success', 'failed']),
  facebookPostId: z.string().max(200).nullable().optional(),
  errorMessage: z.string().max(500).nullable().optional(),
});

app.patch('/api/history/:id/resolve', async (req, res) => {
  const id = String(req.params.id || '');
  if (!isValidDocId(id)) {
    res.status(400).json({ error: 'Invalid record ID.' });
    return;
  }
  const parsed = resolveUncertainSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid resolution payload.' });
    return;
  }
  try {
    const auth = req.owner!;
    const existing = await getDocById<Record<string, unknown>>(auth, 'publishing_history', id);
    if (!existing || existing.result !== 'uncertain') {
      res.status(400).json({ error: 'Only uncertain records can be manually resolved.' });
      return;
    }
    await setDocById(
      auth,
      'publishing_history',
      id,
      {
        result: parsed.data.result,
        facebookPostId: parsed.data.facebookPostId ?? null,
        errorMessage:
          parsed.data.result === 'success'
            ? null
            : parsed.data.errorMessage || 'Confirmed not posted on Facebook Page.',
      },
      ['result', 'facebookPostId', 'errorMessage'],
    );
    if (typeof existing.postId === 'string' && existing.postId) {
      await setDocById(
        auth,
        'generated_posts',
        existing.postId,
        {
          reviewStatus: parsed.data.result === 'success' ? 'published' : 'approved',
          holdReason: null,
          updatedAt: new Date().toISOString(),
        },
        ['reviewStatus', 'holdReason', 'updatedAt'],
      ).catch(() => {});
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to resolve record.' });
  }
});

// ---------- Automation Engine ----------
app.get('/api/automation', async (req, res) => {
  try {
    res.json(await getFsAutomationSettings(req.owner!));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load automation settings.' });
  }
});

const automationSchema = z.object({
  enabled: z.boolean().optional(),
  paused: z.boolean().optional(),
  autoDiscoverEnabled: z.boolean().optional(),
  discoveryIntervalMinutes: z.number().int().min(15).max(1440).optional(),
  maxPostsPerDay: z.number().int().min(1).max(30).optional(),
  minIntervalMinutes: z.number().int().min(15).max(1440).optional(),
  categories: z.array(z.string()).optional(),
  preferredLanguages: z.array(z.enum(['en', 'ur'])).min(1).optional(),
  minCorroborationSources: z.number().int().min(1).max(5).optional(),
  holdBreakingForReview: z.boolean().optional(),
  holdUnverifiedForReview: z.boolean().optional(),
  autoGenerateContent: z.boolean().optional(),
  duplicateDetection: z.boolean().optional(),
});

app.put('/api/automation', async (req, res) => {
  const parsed = automationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid automation settings.' });
    return;
  }
  try {
    res.json(await saveFsAutomationSettings(req.owner!, parsed.data));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save automation settings.' });
  }
});

app.post('/api/automation/run-once', async (req, res) => {
  if (!enforceRateLimit('automation', 4, 60_000)) {
    res.status(429).json({ error: 'Please wait briefly before running the queue again.' });
    return;
  }
  try {
    const report = await runPublishingQueueCycle(req.owner!, {
      manualTrigger: true,
      includeDiscovery: Boolean(req.body?.includeDiscovery),
    });
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Publishing queue run failed.' });
  }
});

// ---------- Application Settings ----------
app.get('/api/settings', async (req, res) => {
  try {
    res.json(await getFsAppSettings(req.owner!));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load settings.' });
  }
});

const appSettingsSchema = z.object({
  theme: z.enum(['dark', 'light']).optional(),
  defaultLanguage: z.enum(['auto', 'en', 'ur']).optional(),
  preferredCategories: z.array(z.string()).optional(),
  preferredSources: z.array(z.string()).optional(),
  aiTone: z.enum(['editorial', 'breaking', 'explainer']).optional(),
  aiLength: z.enum(['concise', 'standard', 'detailed']).optional(),
  includeSourceLinkInCaption: z.boolean().optional(),
  includeHashtags: z.boolean().optional(),
  autoVerifyWithSearch: z.boolean().optional(),
  brandName: z.string().min(2).max(40).optional(),
});

app.put('/api/settings', async (req, res) => {
  const parsed = appSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid settings payload.' });
    return;
  }
  try {
    res.json(await saveFsAppSettings(req.owner!, parsed.data));
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save settings.' });
  }
});

// ---------- Vite Dev / Static Production Serving ----------
async function bootstrap() {
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`TrendPulse AI server running on http://0.0.0.0:${PORT} (Firestore + Owner Auth)`);
  });

  process.on('SIGTERM', () => {
    console.log('SIGTERM received, shutting down TrendPulse AI server gracefully...');
    server.close(() => process.exit(0));
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start TrendPulse AI server:', err);
  process.exit(1);
});
