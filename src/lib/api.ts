import { getOwnerIdToken } from './firebase';
import type {
  AppSettings,
  AutomationSettings,
  DashboardSummary,
  DiscoveredArticle,
  DiscoveryResult,
  FacebookStatus,
  GeneratedPost,
  GraphicFormat,
  GraphicTemplate,
  LanguagePreference,
  MigrationStatus,
  PublishingRecord,
} from '../types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const token = await getOwnerIdToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  if (!res.ok) {
    const errMsg =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : null) || `Request failed (HTTP ${res.status})`;
    throw new ApiError(errMsg, res.status);
  }

  return data as T;
}

export async function fetchProtectedMediaBlobUrl(assetId: string): Promise<string> {
  const token = await getOwnerIdToken();
  const res = await fetch(`/api/media/${encodeURIComponent(assetId)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Failed to load graphic (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export const api = {
  getMe: () =>
    request<{ uid: string; email: string; uidLockedByEnv: boolean }>('/api/auth/me'),

  getMigrationStatus: () => request<MigrationStatus>('/api/migration/status'),

  runMigration: () =>
    request<{
      backupFile: string;
      migratedArticles: number;
      migratedPosts: number;
      migratedHistory: number;
      migratedRuns: number;
      skippedExisting: number;
    }>('/api/migration/run', { method: 'POST' }),

  getDashboard: () => request<DashboardSummary>('/api/dashboard'),

  getNewsSources: () =>
    request<{
      sources: string[];
      categories: string[];
      optionalApis: { gnewsConfigured: boolean };
    }>('/api/news/sources'),

  getNews: (params?: {
    category?: string;
    country?: string;
    dateRange?: string;
    trending?: boolean;
    search?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.category && params.category !== 'All') qs.set('category', params.category);
    if (params?.country && params.country !== 'All') qs.set('country', params.country);
    if (params?.dateRange && params.dateRange !== 'all') qs.set('dateRange', params.dateRange);
    if (params?.trending) qs.set('trending', 'true');
    if (params?.search) qs.set('search', params.search);
    const query = qs.toString();
    return request<{ articles: DiscoveredArticle[]; countries: string[] }>(
      `/api/news${query ? `?${query}` : ''}`,
    );
  },

  discoverNews: (body?: { categories?: string[]; maxAgeHours?: number; runQueueAfter?: boolean }) =>
    request<DiscoveryResult & { queueSummary?: string | null }>('/api/news/discover', {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),

  deleteArticle: (id: string) =>
    request<{ ok: boolean }>(`/api/news/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getPosts: (reviewStatus?: string) => {
    const qs = reviewStatus && reviewStatus !== 'all' ? `?reviewStatus=${encodeURIComponent(reviewStatus)}` : '';
    return request<{ posts: GeneratedPost[] }>(`/api/posts${qs}`);
  },

  generatePost: (body: {
    articleId: string;
    languagePreference?: LanguagePreference;
    tone?: 'editorial' | 'breaking' | 'explainer';
    length?: 'concise' | 'standard' | 'detailed';
    verifyWithSearch?: boolean;
    autoGenerateImage?: boolean;
  }) =>
    request<{ post: GeneratedPost }>('/api/posts/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  renderPostGraphic: (
    id: string,
    body?: { format?: GraphicFormat; template?: GraphicTemplate; outputType?: 'jpeg' | 'png' },
  ) =>
    request<{ post: GeneratedPost; byteSize: number }>(
      `/api/posts/${encodeURIComponent(id)}/render-graphic`,
      {
        method: 'POST',
        body: JSON.stringify(body ?? {}),
      },
    ),

  verifyPost: (id: string) =>
    request<{ post: GeneratedPost }>(`/api/posts/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
    }),

  updatePost: (id: string, body: Partial<GeneratedPost>) =>
    request<{ post: GeneratedPost }>(`/api/posts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  regenerateVisual: (id: string, directionHint?: string) =>
    request<{ post: GeneratedPost }>(`/api/posts/${encodeURIComponent(id)}/regenerate-visual`, {
      method: 'POST',
      body: JSON.stringify({ directionHint }),
    }),

  deletePost: (id: string) =>
    request<{ ok: boolean }>(`/api/posts/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getFacebookStatus: () => request<FacebookStatus>('/api/facebook/status'),

  getFacebookAuthUrl: () => request<{ url: string }>('/api/facebook/auth-url'),

  selectFacebookPage: (pageId: string) =>
    request<FacebookStatus>('/api/facebook/select-page', {
      method: 'POST',
      body: JSON.stringify({ pageId }),
    }),

  disconnectFacebook: () =>
    request<FacebookStatus>('/api/facebook/disconnect', { method: 'POST' }),

  publishToFacebook: (postId: string, includeImage = true) =>
    request<{
      success: boolean;
      uncertain?: boolean;
      facebookPostId?: string;
      error?: string;
      historyId: string;
    }>('/api/facebook/publish', {
      method: 'POST',
      body: JSON.stringify({ postId, includeImage }),
    }),

  getHistory: (params?: { result?: string; language?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.result && params.result !== 'all') qs.set('result', params.result);
    if (params?.language && params.language !== 'all') qs.set('language', params.language);
    if (params?.search) qs.set('search', params.search);
    const query = qs.toString();
    return request<{ history: PublishingRecord[] }>(`/api/history${query ? `?${query}` : ''}`);
  },

  resolveUncertainHistory: (
    id: string,
    body: { result: 'success' | 'failed'; facebookPostId?: string | null; errorMessage?: string | null },
  ) =>
    request<{ ok: boolean }>(`/api/history/${encodeURIComponent(id)}/resolve`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  getAutomation: () => request<AutomationSettings>('/api/automation'),

  updateAutomation: (body: Partial<AutomationSettings>) =>
    request<AutomationSettings>('/api/automation', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  runAutomationOnce: (options?: { includeDiscovery?: boolean }) =>
    request<{
      ranAt: string;
      discoveredNew: number;
      drafted: number;
      imagesGenerated: number;
      heldForReview: number;
      published: number;
      uncertain: number;
      skippedReason: string | null;
      summary: string;
    }>('/api/automation/run-once', {
      method: 'POST',
      body: JSON.stringify(options ?? {}),
    }),

  getSettings: () => request<AppSettings>('/api/settings'),

  updateSettings: (body: Partial<AppSettings>) =>
    request<AppSettings>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
};

export function formatRelativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
