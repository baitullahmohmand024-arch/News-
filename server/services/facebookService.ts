import crypto from 'node:crypto';
import type { OwnerAuthContext } from './authService.ts';
import {
  decryptSecret,
  ENCRYPTION_VERSION,
  encryptSecret,
  isEncryptionConfigured,
} from './cryptoService.ts';
import {
  generateDocId,
  getFsFacebookIntegration,
  getMediaAsset,
  listOwnerDocs,
  mapFsHistory,
  saveFsFacebookIntegration,
  setDocById,
} from './firestoreRest.ts';
import { buildTitleFingerprint } from './newsDiscovery.ts';
import type { FacebookPageSummary, FacebookStatus, GeneratedPost } from '../../src/types.ts';

interface StoredPageSecret extends FacebookPageSummary {
  accessToken: string;
}

const META_GRAPH_VERSION = process.env.META_GRAPH_VERSION?.trim() || 'v21.0';
const META_SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts'].join(',');

// In-memory CSRF state store mapping OAuth state -> verified owner context (10 min TTL)
interface PendingOAuthState {
  auth: OwnerAuthContext;
  createdAt: number;
}
const pendingOAuthStates = new Map<string, PendingOAuthState>();

function pruneExpiredStates() {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [key, value] of pendingOAuthStates.entries()) {
    if (value.createdAt < cutoff) pendingOAuthStates.delete(key);
  }
}

export function getMetaConfig() {
  const appId = process.env.META_APP_ID?.trim() || '';
  const appSecret = process.env.META_APP_SECRET?.trim() || '';
  const loginConfigId = process.env.META_LOGIN_CONFIG_ID?.trim() || '';
  const encryptionConfigured = isEncryptionConfigured();

  const missingEnvVars: string[] = [];
  if (!appId) missingEnvVars.push('META_APP_ID');
  if (!appSecret) missingEnvVars.push('META_APP_SECRET');
  if (!encryptionConfigured) missingEnvVars.push('TOKEN_ENCRYPTION_KEY');

  const rawAppUrl = (process.env.APP_URL?.trim() || 'http://localhost:3000').replace(/\/$/, '');
  const redirectUri = `${rawAppUrl}/auth/facebook/callback`;
  const sharedRedirectUri = rawAppUrl.includes('ais-dev-')
    ? `${rawAppUrl.replace('ais-dev-', 'ais-pre-')}/auth/facebook/callback`
    : null;

  return {
    appId,
    appSecret,
    loginConfigId,
    loginConfigIdConfigured: Boolean(loginConfigId),
    encryptionConfigured,
    configured: Boolean(appId && appSecret && encryptionConfigured),
    missingEnvVars,
    graphVersion: META_GRAPH_VERSION,
    redirectUri,
    sharedRedirectUri,
  };
}

export async function getFacebookStatus(auth: OwnerAuthContext): Promise<FacebookStatus> {
  const cfg = getMetaConfig();
  const doc = await getFsFacebookIntegration(auth);

  const availablePages: FacebookPageSummary[] = (doc?.availablePagesMeta ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    pictureUrl: p.pictureUrl ?? null,
    category: p.category ?? null,
  }));

  const hasEncryptedToken = Boolean(doc?.selectedPageId && doc?.encryptedPageToken);
  const selectedPage: FacebookPageSummary | null = hasEncryptedToken
    ? {
        id: doc!.selectedPageId!,
        name: doc!.selectedPageName || 'Connected Page',
        pictureUrl: doc!.selectedPagePicture ?? null,
        category: doc!.selectedPageCategory ?? null,
      }
    : null;

  const lastResult =
    doc?.lastPublishResult === 'success' ||
    doc?.lastPublishResult === 'failed' ||
    doc?.lastPublishResult === 'uncertain'
      ? doc.lastPublishResult
      : null;

  return {
    configured: cfg.configured,
    connected: cfg.configured && hasEncryptedToken,
    encryptionConfigured: cfg.encryptionConfigured,
    loginConfigIdConfigured: cfg.loginConfigIdConfigured,
    graphVersion: cfg.graphVersion,
    redirectUri: cfg.redirectUri,
    sharedRedirectUri: cfg.sharedRedirectUri,
    selectedPage,
    availablePages,
    connectedAt: doc?.connectedAt ?? null,
    lastPublishAt: doc?.lastPublishAt ?? null,
    lastPublishResult: lastResult,
    lastPublishError: doc?.lastPublishError ?? null,
    missingEnvVars: cfg.missingEnvVars,
  };
}

export function createMetaAuthUrl(auth: OwnerAuthContext): string {
  const cfg = getMetaConfig();
  if (!cfg.configured) {
    throw new Error(
      `Meta integration is NOT CONFIGURED. Missing server secrets: ${cfg.missingEnvVars.join(', ')}.`,
    );
  }

  pruneExpiredStates();
  const state = crypto.randomBytes(24).toString('hex');
  pendingOAuthStates.set(state, { auth, createdAt: Date.now() });

  const params = new URLSearchParams({
    client_id: cfg.appId,
    redirect_uri: cfg.redirectUri,
    state,
    response_type: 'code',
  });

  // Official Facebook Login for Business supports optional config_id
  if (cfg.loginConfigId) {
    params.set('config_id', cfg.loginConfigId);
    params.set('override_default_response_type', 'true');
  } else {
    params.set('scope', META_SCOPES);
  }

  return `https://www.facebook.com/${cfg.graphVersion}/dialog/oauth?${params.toString()}`;
}

export async function handleMetaOAuthCallback(
  code: string,
  state: string,
): Promise<{ pageCount: number }> {
  const cfg = getMetaConfig();
  if (!cfg.configured) {
    throw new Error('Meta integration or token encryption key is NOT CONFIGURED on the server.');
  }

  pruneExpiredStates();
  const pending = pendingOAuthStates.get(state);
  if (!pending) {
    throw new Error('Invalid or expired OAuth state parameter. Please click Connect Facebook again.');
  }
  pendingOAuthStates.delete(state);
  const { auth } = pending;

  // 1. Exchange authorization code for short-lived user access token
  const tokenUrl = new URL(`https://graph.facebook.com/${cfg.graphVersion}/oauth/access_token`);
  tokenUrl.searchParams.set('client_id', cfg.appId);
  tokenUrl.searchParams.set('client_secret', cfg.appSecret);
  tokenUrl.searchParams.set('redirect_uri', cfg.redirectUri);
  tokenUrl.searchParams.set('code', code);

  const tokenRes = await fetch(tokenUrl.toString());
  const tokenJson = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error?.message || 'Failed to exchange authorization code with Meta.');
  }

  let userAccessToken = tokenJson.access_token;
  let expiresIn = tokenJson.expires_in ?? 3600;

  // 2. Upgrade to long-lived user access token
  const longUrl = new URL(`https://graph.facebook.com/${cfg.graphVersion}/oauth/access_token`);
  longUrl.searchParams.set('grant_type', 'fb_exchange_token');
  longUrl.searchParams.set('client_id', cfg.appId);
  longUrl.searchParams.set('client_secret', cfg.appSecret);
  longUrl.searchParams.set('fb_exchange_token', userAccessToken);

  const longRes = await fetch(longUrl.toString());
  if (longRes.ok) {
    const longJson = (await longRes.json()) as { access_token?: string; expires_in?: number };
    if (longJson.access_token) {
      userAccessToken = longJson.access_token;
      expiresIn = longJson.expires_in ?? 5184000;
    }
  }

  // 3. Fetch managed Facebook Pages and their dedicated Page access tokens
  const pagesUrl = new URL(`https://graph.facebook.com/${cfg.graphVersion}/me/accounts`);
  pagesUrl.searchParams.set('fields', 'id,name,category,access_token,picture{url}');
  pagesUrl.searchParams.set('access_token', userAccessToken);

  const pagesRes = await fetch(pagesUrl.toString());
  const pagesJson = (await pagesRes.json()) as {
    data?: Array<{
      id: string;
      name: string;
      category?: string;
      access_token: string;
      picture?: { data?: { url?: string } };
    }>;
    error?: { message?: string };
  };

  if (!pagesRes.ok) {
    throw new Error(pagesJson.error?.message || 'Failed to load Facebook Pages from Meta Graph API.');
  }

  const secretPages: StoredPageSecret[] = (pagesJson.data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category ?? null,
    pictureUrl: p.picture?.data?.url ?? null,
    accessToken: p.access_token,
  }));

  if (secretPages.length === 0) {
    throw new Error(
      'No Facebook Pages were granted. Ensure you are an admin of a Facebook Page and approve Page permissions.',
    );
  }

  const first = secretPages[0];
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString();

  // Encrypt all access tokens with AES-256-GCM before storing in Firestore
  const encryptedUserToken = encryptSecret(userAccessToken);
  const encryptedPageToken = encryptSecret(first.accessToken);
  const encryptedPagesPayload = encryptSecret(JSON.stringify(secretPages));

  const publicMeta: FacebookPageSummary[] = secretPages.map((p) => ({
    id: p.id,
    name: p.name,
    category: p.category,
    pictureUrl: p.pictureUrl,
  }));

  await saveFsFacebookIntegration(auth, {
    ownerUid: auth.uid,
    encryptedUserToken,
    encryptedPageToken,
    encryptedPagesPayload,
    tokenExpiresAt: expiresAt,
    selectedPageId: first.id,
    selectedPageName: first.name,
    selectedPagePicture: first.pictureUrl,
    selectedPageCategory: first.category,
    availablePagesMeta: publicMeta,
    connectedAt: nowIso,
    lastPublishAt: null,
    lastPublishResult: null,
    lastPublishError: null,
    encryptionVersion: ENCRYPTION_VERSION,
    updatedAt: nowIso,
  });

  return { pageCount: secretPages.length };
}

export async function selectFacebookPage(
  auth: OwnerAuthContext,
  pageId: string,
): Promise<FacebookStatus> {
  const doc = await getFsFacebookIntegration(auth);
  if (!doc?.encryptedPagesPayload) {
    throw new Error('No connected Facebook account found.');
  }

  const pages = JSON.parse(decryptSecret(doc.encryptedPagesPayload)) as StoredPageSecret[];
  const target = pages.find((p) => p.id === pageId);
  if (!target) {
    throw new Error('Selected Facebook Page was not found in your connected account.');
  }

  await saveFsFacebookIntegration(auth, {
    ...doc,
    selectedPageId: target.id,
    selectedPageName: target.name,
    selectedPagePicture: target.pictureUrl,
    selectedPageCategory: target.category,
    encryptedPageToken: encryptSecret(target.accessToken),
    encryptionVersion: ENCRYPTION_VERSION,
    updatedAt: new Date().toISOString(),
  });

  return getFacebookStatus(auth);
}

export async function disconnectFacebook(auth: OwnerAuthContext): Promise<FacebookStatus> {
  const doc = await getFsFacebookIntegration(auth);
  await saveFsFacebookIntegration(auth, {
    ownerUid: auth.uid,
    encryptedUserToken: null,
    encryptedPageToken: null,
    encryptedPagesPayload: null,
    tokenExpiresAt: null,
    selectedPageId: null,
    selectedPageName: null,
    selectedPagePicture: null,
    selectedPageCategory: null,
    availablePagesMeta: [],
    connectedAt: null,
    lastPublishAt: doc?.lastPublishAt ?? null,
    lastPublishResult: doc?.lastPublishResult ?? null,
    lastPublishError: null,
    encryptionVersion: null,
    updatedAt: new Date().toISOString(),
  });
  return getFacebookStatus(auth);
}

export function buildFormattedFacebookMessage(post: GeneratedPost): string {
  const captionBody = post.facebookCaption.trim();
  const hasHeadlineInCaption = captionBody.toLowerCase().includes(post.headline.trim().slice(0, 28).toLowerCase());
  const parts: string[] = [];

  if (!hasHeadlineInCaption && post.headline.trim()) {
    parts.push(post.headline.trim());
  }
  parts.push(captionBody);

  const hasAttribution =
    post.sourceAttribution.trim() &&
    captionBody.toLowerCase().includes(post.sourceName.trim().toLowerCase());
  if (!hasAttribution && post.sourceAttribution.trim()) {
    parts.push(post.sourceAttribution.trim());
  }

  if (post.hashtags.length > 0) {
    parts.push(post.hashtags.join(' '));
  }

  return parts.filter(Boolean).join('\n\n').slice(0, 6800);
}

// Track active in-flight publishes to stop concurrent double-clicks / overlapping runs
const inFlightPostIds = new Set<string>();

export async function publishPostToFacebook(params: {
  auth: OwnerAuthContext;
  post: GeneratedPost;
  mode: 'manual' | 'automatic';
  includeImage: boolean;
}): Promise<{
  success: boolean;
  uncertain?: boolean;
  facebookPostId?: string;
  error?: string;
  historyId: string;
}> {
  const { auth, post, mode, includeImage } = params;
  const cfg = getMetaConfig();

  if (inFlightPostIds.has(post.id)) {
    throw new Error('This post is already being published. Please wait for the current request to finish.');
  }

  // Strict duplicate-publishing guard across BOTH 'success' AND 'uncertain' outcomes
  const fingerprint = buildTitleFingerprint(post.headline);
  const existingHistory = (
    await listOwnerDocs<Record<string, unknown>>(auth, 'publishing_history', 500)
  ).map(mapFsHistory);

  const duplicate = existingHistory.find(
    (rec) =>
      (rec.result === 'success' || rec.result === 'uncertain') &&
      ((rec.articleId && rec.articleId === post.articleId) ||
        (rec.postId && rec.postId === post.id) ||
        (fingerprint.length >= 6 && buildTitleFingerprint(rec.headline) === fingerprint)),
  );

  if (duplicate) {
    if (duplicate.result === 'uncertain') {
      throw new Error(
        `Publishing paused: a previous attempt for this story had an ambiguous timeout on ${new Date(duplicate.publishedAt).toLocaleString()}. Please check your Facebook Page and resolve it in Publishing History before retrying.`,
      );
    }
    throw new Error(
      `Duplicate publish blocked: this story was already published on ${new Date(duplicate.publishedAt).toLocaleString()} (Post ID: ${duplicate.facebookPostId ?? 'recorded'}).`,
    );
  }

  const integration = await getFsFacebookIntegration(auth);
  const pageId = integration?.selectedPageId ?? null;
  const pageName = integration?.selectedPageName ?? '';
  const encryptedPageToken = integration?.encryptedPageToken ?? null;
  const fullMessage = buildFormattedFacebookMessage(post);

  if (!cfg.configured || !pageId || !encryptedPageToken) {
    const reason = !cfg.configured
      ? `Meta Facebook integration is NOT CONFIGURED (missing ${cfg.missingEnvVars.join(', ')} in Settings > Secrets).`
      : 'No Facebook Page is currently connected. Open the Facebook Page tab to authorize your account.';

    const nowIso = new Date().toISOString();
    const historyId = generateDocId('hist');
    await setDocById(auth, 'publishing_history', historyId, {
      ownerUid: auth.uid,
      postId: post.id,
      articleId: post.articleId,
      idempotencyKey: `fail-${post.id}-${Date.now()}`,
      headline: post.headline.slice(0, 500),
      headlineFingerprint: fingerprint.slice(0, 500),
      originalSource: post.sourceName.slice(0, 200),
      originalUrl: post.originalUrl.slice(0, 2048),
      caption: fullMessage,
      hashtags: post.hashtags.slice(0, 25),
      imageRefId: includeImage ? post.imageRefId : null,
      language: post.language,
      publishedAt: nowIso,
      facebookPageName: pageName || 'Not Connected',
      facebookPageId: pageId || '',
      facebookPostId: null,
      result: 'failed',
      errorMessage: reason.slice(0, 2000),
      mode,
    });

    if (integration) {
      await saveFsFacebookIntegration(auth, {
        ...integration,
        lastPublishResult: 'failed',
        lastPublishError: reason.slice(0, 2000),
        updatedAt: nowIso,
      });
    }

    return { success: false, error: reason, historyId };
  }

  let pageToken: string;
  try {
    pageToken = decryptSecret(encryptedPageToken);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unable to decrypt stored Facebook Page token.';
    throw new Error(msg);
  }

  inFlightPostIds.add(post.id);
  try {
    // Load stored image bytes from Firestore media_assets if requested
    let imageBuffer: Buffer | null = null;
    let imageMime: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/jpeg';

    if (includeImage && post.imageRefId) {
      const asset = await getMediaAsset(auth, post.imageRefId);
      if (asset) {
        imageBuffer = Buffer.from(asset.dataBase64, 'base64');
        imageMime = asset.mimeType;
      }
    }

    // IMPORTANT: Never automatically retry POST /photos or POST /feed on ambiguous timeout/5xx
    // so we NEVER accidentally double-publish to Facebook.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);

    let outcome: 'success' | 'failed' | 'uncertain' = 'failed';
    let facebookPostId: string | null = null;
    let errorMessage: string | null = null;

    try {
      if (imageBuffer) {
        const ext = imageMime === 'image/png' ? 'png' : 'jpg';
        const form = new FormData();
        form.append(
          'source',
          new Blob([new Uint8Array(imageBuffer)], { type: imageMime }),
          `trendpulse-news.${ext}`,
        );
        form.append('caption', fullMessage);
        form.append('access_token', pageToken);

        const res = await fetch(
          `https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(pageId)}/photos`,
          { method: 'POST', body: form, signal: controller.signal },
        );
        const data = (await res.json().catch(() => ({}))) as {
          id?: string;
          post_id?: string;
          error?: { message?: string };
        };

        if (res.ok && (data.post_id || data.id)) {
          outcome = 'success';
          facebookPostId = data.post_id || data.id || null;
        } else if (res.status >= 500) {
          outcome = 'uncertain';
          errorMessage = `Meta returned HTTP ${res.status} (${data.error?.message || 'server error'}). Marked UNCERTAIN without retrying — please verify on your Facebook Page.`;
        } else {
          outcome = 'failed';
          errorMessage = data.error?.message || `Meta Graph API returned HTTP ${res.status}`;
        }
      } else {
        const body = new URLSearchParams({
          message: fullMessage,
          link: post.originalUrl,
          access_token: pageToken,
        });
        const res = await fetch(
          `https://graph.facebook.com/${cfg.graphVersion}/${encodeURIComponent(pageId)}/feed`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: body.toString(),
            signal: controller.signal,
          },
        );
        const data = (await res.json().catch(() => ({}))) as {
          id?: string;
          error?: { message?: string };
        };

        if (res.ok && data.id) {
          outcome = 'success';
          facebookPostId = data.id;
        } else if (res.status >= 500) {
          outcome = 'uncertain';
          errorMessage = `Meta returned HTTP ${res.status} (${data.error?.message || 'server error'}). Marked UNCERTAIN without retrying — please verify on your Facebook Page.`;
        } else {
          outcome = 'failed';
          errorMessage = data.error?.message || `Meta Graph API returned HTTP ${res.status}`;
        }
      }
    } catch (err) {
      // Timeout or dropped socket after sending POST is ambiguous: Meta may have accepted the post!
      outcome = 'uncertain';
      const detail = err instanceof Error ? err.message : 'Network interruption';
      errorMessage = `Ambiguous timeout/network interruption (${detail}). Not retried automatically to prevent double posting — please check your Facebook Page.`;
    } finally {
      clearTimeout(timeout);
    }

    const nowIso = new Date().toISOString();
    const historyId = generateDocId('hist');

    await setDocById(auth, 'publishing_history', historyId, {
      ownerUid: auth.uid,
      postId: post.id,
      articleId: post.articleId,
      idempotencyKey:
        outcome === 'success'
          ? `pub-article-${post.articleId}`
          : outcome === 'uncertain'
            ? `uncertain-${post.id}-${Date.now()}`
            : `fail-${post.id}-${Date.now()}`,
      headline: post.headline.slice(0, 500),
      headlineFingerprint: fingerprint.slice(0, 500),
      originalSource: post.sourceName.slice(0, 200),
      originalUrl: post.originalUrl.slice(0, 2048),
      caption: fullMessage,
      hashtags: post.hashtags.slice(0, 25),
      imageRefId: imageBuffer ? post.imageRefId : null,
      language: post.language,
      publishedAt: nowIso,
      facebookPageName: pageName,
      facebookPageId: pageId,
      facebookPostId,
      result: outcome,
      errorMessage: errorMessage ? errorMessage.slice(0, 2000) : null,
      mode,
    });

    if (outcome === 'success') {
      await setDocById(
        auth,
        'generated_posts',
        post.id,
        { reviewStatus: 'published', updatedAt: nowIso },
        ['reviewStatus', 'updatedAt'],
      );
      await setDocById(auth, 'articles', post.articleId, { status: 'published' }, ['status']).catch(() => {});
      if (integration) {
        await saveFsFacebookIntegration(auth, {
          ...integration,
          ownerUid: auth.uid,
          lastPublishAt: nowIso,
          lastPublishResult: 'success',
          lastPublishError: null,
          updatedAt: nowIso,
        });
      }
      return { success: true, facebookPostId: facebookPostId ?? undefined, historyId };
    }

    if (outcome === 'uncertain') {
      await setDocById(
        auth,
        'generated_posts',
        post.id,
        {
          reviewStatus: 'uncertain',
          holdReason: errorMessage,
          updatedAt: nowIso,
        },
        ['reviewStatus', 'holdReason', 'updatedAt'],
      );
      if (integration) {
        await saveFsFacebookIntegration(auth, {
          ...integration,
          ownerUid: auth.uid,
          lastPublishResult: 'uncertain',
          lastPublishError: errorMessage?.slice(0, 2000) ?? null,
          updatedAt: nowIso,
        });
      }
      return { success: false, uncertain: true, error: errorMessage ?? 'Uncertain outcome', historyId };
    }

    if (integration) {
      await saveFsFacebookIntegration(auth, {
        ...integration,
        ownerUid: auth.uid,
        lastPublishResult: 'failed',
        lastPublishError: errorMessage?.slice(0, 2000) ?? 'Publishing failed.',
        updatedAt: nowIso,
      });
    }

    return { success: false, error: errorMessage || 'Publishing failed.', historyId };
  } finally {
    inFlightPostIds.delete(post.id);
  }
}
