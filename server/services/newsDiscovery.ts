import crypto from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';
import type { OwnerAuthContext } from './authService.ts';
import {
  generateDocId,
  listOwnerDocs,
  mapFsArticle,
  setDocById,
} from './firestoreRest.ts';
import type { CorroboratingSource, DiscoveryResult, NewsCategory } from '../../src/types.ts';

export interface FeedDefinition {
  source: string;
  url: string;
  category: NewsCategory;
  country: string;
  language: 'en' | 'ur';
}

export const CREDIBLE_FEEDS: FeedDefinition[] = [
  // Pakistan
  { source: 'Dawn News', url: 'https://www.dawn.com/feeds/home', category: 'Pakistan', country: 'Pakistan', language: 'en' },
  { source: 'The Express Tribune', url: 'https://tribune.com.pk/feed/home', category: 'Pakistan', country: 'Pakistan', language: 'en' },
  { source: 'Geo News', url: 'https://www.geo.tv/rss/1/1', category: 'Pakistan', country: 'Pakistan', language: 'en' },
  { source: 'The News International', url: 'https://www.thenews.com.pk/rss/1/1', category: 'Pakistan', country: 'Pakistan', language: 'en' },
  { source: 'ARY News', url: 'https://arynews.tv/feed/', category: 'Pakistan', country: 'Pakistan', language: 'en' },
  { source: 'BBC Urdu', url: 'https://feeds.bbci.co.uk/urdu/rss.xml', category: 'Pakistan', country: 'Pakistan', language: 'ur' },

  // Breaking News
  { source: 'BBC News', url: 'https://feeds.bbci.co.uk/news/rss.xml', category: 'Breaking News', country: 'International', language: 'en' },
  { source: 'Al Jazeera', url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'Breaking News', country: 'International', language: 'en' },
  { source: 'Geo News Latest', url: 'https://www.geo.tv/rss/1/0', category: 'Breaking News', country: 'Pakistan', language: 'en' },

  // International & World Affairs
  { source: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', category: 'International', country: 'International', language: 'en' },
  { source: 'NPR World', url: 'https://feeds.npr.org/1004/rss.xml', category: 'International', country: 'United States', language: 'en' },
  { source: 'The Guardian', url: 'https://www.theguardian.com/world/rss', category: 'World Affairs', country: 'United Kingdom', language: 'en' },
  { source: 'Al Jazeera World', url: 'https://www.aljazeera.com/xml/rss/all.xml', category: 'World Affairs', country: 'International', language: 'en' },

  // Politics
  { source: 'BBC Politics', url: 'https://feeds.bbci.co.uk/news/politics/rss.xml', category: 'Politics', country: 'United Kingdom', language: 'en' },
  { source: 'NPR Politics', url: 'https://feeds.npr.org/1014/rss.xml', category: 'Politics', country: 'United States', language: 'en' },

  // Business and Economy
  { source: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', category: 'Business and Economy', country: 'International', language: 'en' },
  { source: 'The News Business', url: 'https://www.thenews.com.pk/rss/1/3', category: 'Business and Economy', country: 'Pakistan', language: 'en' },
  { source: 'CNBC Top News', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114', category: 'Business and Economy', country: 'United States', language: 'en' },

  // Technology and AI
  { source: 'BBC Technology', url: 'https://feeds.bbci.co.uk/news/technology/rss.xml', category: 'Technology and AI', country: 'International', language: 'en' },
  { source: 'TechCrunch', url: 'https://techcrunch.com/feed/', category: 'Technology and AI', country: 'United States', language: 'en' },
  { source: 'Ars Technica', url: 'https://feeds.arstechnica.com/arstechnica/index', category: 'Technology and AI', country: 'United States', language: 'en' },

  // Science
  { source: 'BBC Science', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', category: 'Science', country: 'International', language: 'en' },
  { source: 'NASA', url: 'https://www.nasa.gov/rss/dyn/breaking_news.rss', category: 'Science', country: 'United States', language: 'en' },

  // Education
  { source: 'BBC Education', url: 'https://feeds.bbci.co.uk/news/education/rss.xml', category: 'Education', country: 'United Kingdom', language: 'en' },
  { source: 'The Guardian Education', url: 'https://www.theguardian.com/education/rss', category: 'Education', country: 'United Kingdom', language: 'en' },

  // Sports
  { source: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/rss.xml', category: 'Sports', country: 'International', language: 'en' },
  { source: 'The News Sports', url: 'https://www.thenews.com.pk/rss/1/4', category: 'Sports', country: 'Pakistan', language: 'en' },
  { source: 'ESPN', url: 'https://www.espn.com/espn/rss/news', category: 'Sports', country: 'United States', language: 'en' },

  // Health
  { source: 'BBC Health', url: 'https://feeds.bbci.co.uk/news/health/rss.xml', category: 'Health', country: 'International', language: 'en' },
  { source: 'NPR Health', url: 'https://feeds.npr.org/1128/rss.xml', category: 'Health', country: 'United States', language: 'en' },

  // Environment
  { source: 'The Guardian Environment', url: 'https://www.theguardian.com/environment/rss', category: 'Environment', country: 'International', language: 'en' },

  // Entertainment
  { source: 'BBC Entertainment', url: 'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml', category: 'Entertainment', country: 'International', language: 'en' },
  { source: 'NPR Arts', url: 'https://feeds.npr.org/1008/rss.xml', category: 'Entertainment', country: 'United States', language: 'en' },
];

const ALLOWED_FEED_HOSTS = new Set(CREDIBLE_FEEDS.map((f) => new URL(f.url).hostname));

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'will', 'has', 'have', 'had', 'not', 'but', 'after', 'over', 'into', 'about',
  'says', 'said', 'new', 'more', 'its', 'his', 'her', 'their', 'our', 'you',
  'who', 'what', 'when', 'where', 'why', 'how', 'amid', 'during', 'under',
  'between', 'against', 'out', 'all', 'can', 'could', 'would', 'should', 'may',
  'news', 'report', 'reports', 'update', 'live', 'latest', 'today',
]);

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
});

export function listAvailableSources(): string[] {
  return Array.from(new Set(CREDIBLE_FEEDS.map((f) => f.source))).sort();
}

export function stripHtml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = '';
    const dropParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'at_medium', 'at_campaign'];
    for (const p of dropParams) parsed.searchParams.delete(p);
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return url.trim();
  }
}

export function hashString(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex').slice(0, 32);
}

export function extractTokens(text: string): Set<string> {
  const cleaned = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(cleaned);
}

export function buildTitleFingerprint(title: string): string {
  const tokens = Array.from(extractTokens(title)).sort().slice(0, 12);
  return tokens.join('|');
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection++;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function parseDateSafe(raw: unknown): string {
  if (typeof raw === 'string' && raw.trim()) {
    const d = new Date(raw.trim());
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }
  return new Date().toISOString();
}

interface RawFeedItem {
  title: string;
  summary: string;
  url: string;
  publishedAt: string;
  source: string;
  category: string;
  country: string;
  language: 'en' | 'ur';
}

function extractLink(linkField: unknown): string {
  if (typeof linkField === 'string') return linkField.trim();
  if (Array.isArray(linkField)) {
    for (const item of linkField) {
      if (typeof item === 'object' && item !== null) {
        const obj = item as Record<string, unknown>;
        if (obj['@_rel'] === 'alternate' && typeof obj['@_href'] === 'string') {
          return obj['@_href'].trim();
        }
      }
    }
    const first = linkField[0];
    if (typeof first === 'string') return first.trim();
    if (typeof first === 'object' && first !== null && typeof (first as Record<string, unknown>)['@_href'] === 'string') {
      return String((first as Record<string, unknown>)['@_href']).trim();
    }
  }
  if (typeof linkField === 'object' && linkField !== null) {
    const obj = linkField as Record<string, unknown>;
    if (typeof obj['@_href'] === 'string') return obj['@_href'].trim();
    if (typeof obj['#text'] === 'string') return obj['#text'].trim();
  }
  return '';
}

function extractText(field: unknown): string {
  if (typeof field === 'string') return stripHtml(field);
  if (typeof field === 'object' && field !== null) {
    const obj = field as Record<string, unknown>;
    if (typeof obj['#text'] === 'string') return stripHtml(obj['#text']);
  }
  return '';
}

async function fetchRssFeed(feed: FeedDefinition): Promise<RawFeedItem[]> {
  const parsedUrl = new URL(feed.url);
  if (!ALLOWED_FEED_HOSTS.has(parsedUrl.hostname)) {
    throw new Error(`Host not in allowlist: ${parsedUrl.hostname}`);
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('Unsupported protocol');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8500);

  try {
    const res = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'TrendPulseAI/1.0 (+news-aggregator; RSS reader)',
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.1',
      },
      redirect: 'follow',
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const xml = await res.text();
    if (xml.length > 3_000_000) {
      throw new Error('Feed response exceeded size limit');
    }

    const parsed = xmlParser.parse(xml) as Record<string, unknown>;
    const items: RawFeedItem[] = [];

    const rss = parsed.rss as Record<string, unknown> | undefined;
    const channel = (rss?.channel ?? parsed.channel) as Record<string, unknown> | undefined;
    const rawRssItems = channel?.item;
    if (rawRssItems) {
      const list = Array.isArray(rawRssItems) ? rawRssItems : [rawRssItems];
      for (const entry of list.slice(0, 12)) {
        const obj = entry as Record<string, unknown>;
        const title = extractText(obj.title).slice(0, 580);
        const url = extractLink(obj.link || obj.guid);
        const summary = extractText(obj.description || obj['content:encoded'] || '').slice(0, 500);
        const publishedAt = parseDateSafe(obj.pubDate || obj['dc:date'] || obj.published || obj.updated);
        if (title && url && isSafeHttpUrl(url)) {
          items.push({
            title,
            summary: summary || title,
            url: normalizeUrl(url).slice(0, 2000),
            publishedAt,
            source: feed.source,
            category: feed.category,
            country: feed.country,
            language: feed.language,
          });
        }
      }
    }

    const atomFeed = parsed.feed as Record<string, unknown> | undefined;
    const rawEntries = atomFeed?.entry;
    if (rawEntries) {
      const list = Array.isArray(rawEntries) ? rawEntries : [rawEntries];
      for (const entry of list.slice(0, 12)) {
        const obj = entry as Record<string, unknown>;
        const title = extractText(obj.title).slice(0, 580);
        const url = extractLink(obj.link);
        const summary = extractText(obj.summary || obj.content || '').slice(0, 500);
        const publishedAt = parseDateSafe(obj.published || obj.updated);
        if (title && url && isSafeHttpUrl(url)) {
          items.push({
            title,
            summary: summary || title,
            url: normalizeUrl(url).slice(0, 2000),
            publishedAt,
            source: feed.source,
            category: feed.category,
            country: feed.country,
            language: feed.language,
          });
        }
      }
    }

    return items;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchOptionalGNews(categories: string[]): Promise<RawFeedItem[]> {
  const apiKey = process.env.GNEWS_API_KEY?.trim();
  if (!apiKey) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const url = new URL('https://gnews.io/api/v4/top-headlines');
    url.searchParams.set('lang', 'en');
    url.searchParams.set('max', '10');
    url.searchParams.set('apikey', apiKey);
    const res = await fetch(url.toString(), { signal: controller.signal });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      articles?: Array<{
        title?: string;
        description?: string;
        url?: string;
        publishedAt?: string;
        source?: { name?: string };
      }>;
    };
    return (data.articles ?? [])
      .filter((a) => a.title && a.url && isSafeHttpUrl(a.url))
      .map((a) => ({
        title: stripHtml(a.title!).slice(0, 580),
        summary: stripHtml(a.description ?? a.title!).slice(0, 500),
        url: normalizeUrl(a.url!).slice(0, 2000),
        publishedAt: parseDateSafe(a.publishedAt),
        source: a.source?.name || 'GNews',
        category: categories[0] || 'International',
        country: 'International',
        language: 'en' as const,
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

function buildTrendingReason(
  corroborationCount: number,
  sources: string[],
  publishedAt: string,
  category: string,
): { isTrending: boolean; reason: string } {
  const ageHours = Math.max(0, (Date.now() - new Date(publishedAt).getTime()) / (1000 * 60 * 60));
  const uniqueSources = Array.from(new Set(sources));

  if (corroborationCount >= 2) {
    const timing =
      ageHours < 2
        ? 'within the last 2 hours'
        : ageHours < 12
          ? `in the past ${Math.round(ageHours)} hours`
          : 'across recent coverage';
    return {
      isTrending: true,
      reason: `Independently reported by ${uniqueSources.length} sources (${uniqueSources.slice(0, 3).join(', ')}) ${timing}.`,
    };
  }
  if (category === 'Breaking News' && ageHours <= 6) {
    const mins = Math.max(1, Math.round(ageHours * 60));
    const ageLabel = mins < 60 ? `${mins}m ago` : `${Math.round(ageHours)}h ago`;
    return {
      isTrending: true,
      reason: `Recent Breaking News wire story published ${ageLabel}.`,
    };
  }
  if (ageHours <= 3) {
    const mins = Math.max(1, Math.round(ageHours * 60));
    const ageLabel = mins < 60 ? `${mins}m ago` : `${Math.round(ageHours)}h ago`;
    return {
      isTrending: true,
      reason: `High-recency ${category} headline published ${ageLabel}.`,
    };
  }
  return {
    isTrending: false,
    reason: `Published by ${uniqueSources[0] || 'verified outlet'} in ${category}.`,
  };
}

export async function runNewsDiscovery(
  auth: OwnerAuthContext,
  options?: {
    categories?: string[];
    preferredSources?: string[];
    maxAgeHours?: number;
  },
): Promise<DiscoveryResult> {
  const startedAt = new Date().toISOString();
  const maxAgeHours = options?.maxAgeHours ?? 72;
  const cutoffMs = Date.now() - maxAgeHours * 60 * 60 * 1000;

  let selectedFeeds = CREDIBLE_FEEDS;
  if (options?.categories && options.categories.length > 0) {
    const catSet = new Set(options.categories);
    selectedFeeds = selectedFeeds.filter((f) => catSet.has(f.category));
  }
  if (options?.preferredSources && options.preferredSources.length > 0) {
    const srcSet = new Set(options.preferredSources);
    const filtered = selectedFeeds.filter((f) => srcSet.has(f.source));
    if (filtered.length > 0) selectedFeeds = filtered;
  }

  const uniqueFeedsMap = new Map<string, FeedDefinition>();
  for (const f of selectedFeeds) {
    const key = `${f.url}::${f.category}`;
    if (!uniqueFeedsMap.has(key)) uniqueFeedsMap.set(key, f);
  }
  const feedsToRun = Array.from(uniqueFeedsMap.values());

  const failedFeeds: Array<{ source: string; category: string; error: string }> = [];
  let feedsSucceeded = 0;
  const collected: RawFeedItem[] = [];

  const results = await Promise.allSettled(
    feedsToRun.map(async (feed) => {
      const items = await fetchRssFeed(feed);
      return { feed, items };
    }),
  );

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const feed = feedsToRun[i];
    if (r.status === 'fulfilled') {
      feedsSucceeded++;
      collected.push(...r.value.items);
    } else {
      const message = r.reason instanceof Error ? r.reason.message : 'Connection failed';
      failedFeeds.push({ source: feed.source, category: feed.category, error: message });
    }
  }

  const gnewsItems = await fetchOptionalGNews(options?.categories ?? []);
  if (gnewsItems.length > 0) collected.push(...gnewsItems);

  const freshItems = collected.filter((item) => {
    const ts = new Date(item.publishedAt).getTime();
    return !Number.isNaN(ts) && ts >= cutoffMs;
  });

  freshItems.sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

  // Load existing Firestore articles for duplicate & corroboration detection
  const existingDocs = (await listOwnerDocs<Record<string, unknown>>(auth, 'articles', 500)).map(mapFsArticle);
  const existingByUrlHash = new Map<string, typeof existingDocs[number]>();
  const existingTokens: Array<{ article: typeof existingDocs[number]; tokens: Set<string> }> = [];

  for (const art of existingDocs) {
    existingByUrlHash.set(art.urlHash, art);
    existingTokens.push({ article: art, tokens: extractTokens(art.title) });
  }

  const toCreate: Array<{ docId: string; payload: Record<string, unknown> }> = [];
  const toUpdate = new Map<string, Record<string, unknown>>();

  let duplicatesMerged = 0;
  const discoveredAt = new Date().toISOString();

  // Cap single scan inserts at 120 newest stories to stay fast & quota-efficient on Firestore free tier
  for (const item of freshItems) {
    const urlHash = hashString(item.url);
    if (existingByUrlHash.has(urlHash)) {
      duplicatesMerged++;
      continue;
    }

    const itemTokens = extractTokens(item.title);
    let matched: typeof existingDocs[number] | null = null;

    if (itemTokens.size >= 3) {
      for (const candidate of existingTokens) {
        if (jaccardSimilarity(itemTokens, candidate.tokens) >= 0.52) {
          matched = candidate.article;
          break;
        }
      }
    }

    if (matched) {
      duplicatesMerged++;
      const alreadyHas =
        matched.source === item.source ||
        matched.corroboratingSources.some((s) => s.source === item.source || s.url === item.url);

      if (!alreadyHas && matched.corroboratingSources.length < 25) {
        matched.corroboratingSources.push({
          source: item.source,
          title: item.title,
          url: item.url,
          publishedAt: item.publishedAt,
        });
        matched.corroborationCount = 1 + matched.corroboratingSources.length;
        const allSources = [matched.source, ...matched.corroboratingSources.map((s) => s.source)];
        const trend = buildTrendingReason(
          matched.corroborationCount,
          allSources,
          matched.publishedAt,
          matched.category,
        );
        matched.isTrending = trend.isTrending;
        matched.trendingReason = trend.reason;

        // Only schedule an update if it already lives in Firestore (not pending in toCreate)
        const pendingCreate = toCreate.find((c) => c.docId === matched!.id);
        if (pendingCreate) {
          pendingCreate.payload.corroborationCount = matched.corroborationCount;
          pendingCreate.payload.corroboratingSources = matched.corroboratingSources;
          pendingCreate.payload.isTrending = matched.isTrending;
          pendingCreate.payload.trendingReason = matched.trendingReason;
        } else {
          toUpdate.set(matched.id, {
            corroborationCount: matched.corroborationCount,
            corroboratingSources: matched.corroboratingSources,
            isTrending: matched.isTrending,
            trendingReason: matched.trendingReason,
          });
        }
      }
      continue;
    }

    if (toCreate.length >= 120) continue;

    const docId = `art_${urlHash.slice(0, 20)}`;
    const trend = buildTrendingReason(1, [item.source], item.publishedAt, item.category);
    const fingerprint = buildTitleFingerprint(item.title);
    const payload = {
      ownerUid: auth.uid,
      title: item.title,
      summary: item.summary,
      url: item.url,
      urlHash,
      titleFingerprint: fingerprint,
      source: item.source,
      category: item.category,
      country: item.country,
      language: item.language,
      publishedAt: item.publishedAt,
      discoveredAt,
      isTrending: trend.isTrending,
      trendingReason: trend.reason,
      corroborationCount: 1,
      corroboratingSources: [] as CorroboratingSource[],
      status: 'new',
    };

    toCreate.push({ docId, payload });
    const virtualArticle = mapFsArticle({ ...payload, id: docId });
    existingByUrlHash.set(urlHash, virtualArticle);
    existingTokens.push({ article: virtualArticle, tokens: itemTokens });
  }

  // Write in parallel batches of 12
  for (let i = 0; i < toCreate.length; i += 12) {
    const batch = toCreate.slice(i, i + 12);
    await Promise.all(batch.map((entry) => setDocById(auth, 'articles', entry.docId, entry.payload)));
  }

  const updateEntries = Array.from(toUpdate.entries());
  for (let i = 0; i < updateEntries.length; i += 12) {
    const batch = updateEntries.slice(i, i + 12);
    await Promise.all(
      batch.map(([docId, fields]) =>
        setDocById(auth, 'articles', docId, fields, [
          'corroborationCount',
          'corroboratingSources',
          'isTrending',
          'trendingReason',
        ]),
      ),
    );
  }

  const finishedAt = new Date().toISOString();
  const errorSummary =
    feedsSucceeded === 0
      ? `Unable to reach live news sources (${failedFeeds.length} feeds failed). Please check internet access or try again shortly.`
      : failedFeeds.length > 0
        ? `${failedFeeds.length} feed(s) temporarily unavailable: ${failedFeeds.slice(0, 3).map((f) => f.source).join(', ')}.`
        : null;

  await setDocById(auth, 'discovery_runs', generateDocId('run'), {
    ownerUid: auth.uid,
    startedAt,
    finishedAt,
    articlesFound: freshItems.length,
    newArticles: toCreate.length,
    duplicatesMerged,
    feedsSucceeded,
    feedsFailed: failedFeeds.length,
    errorSummary,
  });

  if (feedsSucceeded === 0 && collected.length === 0) {
    throw new Error(errorSummary || 'Could not reach any live news feeds.');
  }

  return {
    articlesFound: freshItems.length,
    newArticles: toCreate.length,
    duplicatesMerged,
    feedsSucceeded,
    feedsFailed: failedFeeds.length,
    failedFeeds,
    categoriesSearched: Array.from(new Set(feedsToRun.map((f) => f.category))),
    timestamp: finishedAt,
  };
}
