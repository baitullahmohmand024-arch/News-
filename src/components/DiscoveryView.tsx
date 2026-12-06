import { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  Loader2,
  PenLine,
  Search,
  Trash2,
} from 'lucide-react';
import { api, formatRelativeTime, isSafeExternalUrl } from '../lib/api';
import { NEWS_CATEGORIES, type DiscoveredArticle, type DiscoveryResult } from '../types';

interface DiscoveryViewProps {
  onWriteFromArticle: (article: DiscoveredArticle) => void;
  onDataChanged: () => void;
}

export function DiscoveryView({ onWriteFromArticle, onDataChanged }: DiscoveryViewProps) {
  const [articles, setArticles] = useState<DiscoveredArticle[]>([]);
  const [countries, setCountries] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [discovering, setDiscovering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastReport, setLastReport] = useState<(DiscoveryResult & { queueSummary?: string | null }) | null>(null);

  // Filters
  const [category, setCategory] = useState<string>('All');
  const [country, setCountry] = useState<string>('All');
  const [dateRange, setDateRange] = useState<string>('all');
  const [trendingOnly, setTrendingOnly] = useState<boolean>(false);
  const [search, setSearch] = useState<string>('');
  const [scanCategories, setScanCategories] = useState<string[]>([]);
  const [showScanPicker, setShowScanPicker] = useState(false);
  const [runQueueAfter, setRunQueueAfter] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadArticles = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getNews({
        category,
        country,
        dateRange,
        trending: trendingOnly,
        search: search.trim() || undefined,
      });
      setArticles(res.articles);
      setCountries(res.countries);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load discovered stories.');
    } finally {
      setLoading(false);
    }
  }, [category, country, dateRange, trendingOnly, search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadArticles();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadArticles]);

  const handleDiscover = async () => {
    setDiscovering(true);
    setError(null);
    setLastReport(null);
    try {
      const report = await api.discoverNews({
        categories: scanCategories.length > 0 ? scanCategories : undefined,
        maxAgeHours: 72,
        runQueueAfter,
      });
      setLastReport(report);
      await loadArticles();
      onDataChanged();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach live news sources. No simulated stories were created.',
      );
    } finally {
      setDiscovering(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteArticle(id);
      setArticles((prev) => prev.filter((a) => a.id !== id));
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove article.');
    }
  };

  const toggleScanCategory = (cat: string) => {
    setScanCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat],
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Manual Scan Action */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            News discovery
          </h1>
          <p className="text-sm tp-muted">
            Live RSS feeds from verified international &amp; Pakistani newsrooms with automatic duplicate clustering.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowScanPicker((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            {scanCategories.length > 0 ? `${scanCategories.length} categories` : 'All 13 categories'}
            {showScanPicker ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleDiscover}
            disabled={discovering}
            className="tp-btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {discovering ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Scanning feeds…
              </>
            ) : (
              <>
                <Compass className="w-4 h-4" />
                Discover Trending News
              </>
            )}
          </button>
        </div>
      </div>

      {/* Optional Category Scope Picker for next scan */}
      {showScanPicker && (
        <div className="tp-surface rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium">Choose categories to scan (leave empty to scan all)</p>
            {scanCategories.length > 0 && (
              <button
                type="button"
                onClick={() => setScanCategories([])}
                className="text-xs tp-gold-text hover:underline cursor-pointer"
              >
                Reset to all
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {NEWS_CATEGORIES.map((cat) => {
              const active = scanCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleScanCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#D6A64B] text-[#0B1424] border-[#D6A64B]'
                      : 'tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
          <label className="inline-flex items-center gap-2 text-xs tp-muted pt-2 border-t tp-border cursor-pointer select-none">
            <input
              type="checkbox"
              checked={runQueueAfter}
              onChange={(e) => setRunQueueAfter(e.target.checked)}
              className="w-4 h-4 accent-[#D6A64B]"
            />
            Process automatic publishing queue right after scan (only runs when Automation is enabled)
          </label>
        </div>
      )}

      {/* Honest Discovery Report */}
      {lastReport && (
        <div className="tp-surface rounded-xl px-5 py-4 space-y-1.5">
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
            Scan complete · {lastReport.newArticles} new stories added ·{' '}
            {lastReport.duplicatesMerged} duplicate/similar stories merged
          </p>
          <p className="text-xs tp-muted font-mono-num">
            {lastReport.articlesFound} fresh articles inspected across {lastReport.feedsSucceeded} live feeds
            {lastReport.feedsFailed > 0 ? ` · ${lastReport.feedsFailed} feed(s) temporarily unreachable` : ''}
          </p>
          {lastReport.queueSummary && (
            <p className="text-xs tp-gold-text">
              Publishing queue: {lastReport.queueSummary}
            </p>
          )}
          {lastReport.failedFeeds.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Unavailable right now:{' '}
              {lastReport.failedFeeds.slice(0, 5).map((f) => `${f.source} (${f.error})`).join(', ')}
            </p>
          )}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-700 dark:text-red-300"
        >
          <span className="font-semibold">Live feed error: </span>
          {error}
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="tp-surface rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 relative">
            <Search className="w-4 h-4 tp-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search headline, topic, or source…"
              aria-label="Search discovered news"
              className="w-full pl-10 pr-3.5 py-2.5 rounded-lg text-sm bg-transparent border tp-border focus:border-[#D6A64B] min-h-[42px]"
            />
          </div>

          <div className="lg:col-span-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Filter by category"
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              <option value="All">All categories</option>
              {NEWS_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              aria-label="Filter by country"
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              <option value="All">All regions</option>
              {countries.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 flex items-center gap-2">
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              aria-label="Filter by date"
              className="flex-1 px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              <option value="all">Any date</option>
              <option value="24h">Last 24h</option>
              <option value="48h">Last 48h</option>
              <option value="7d">Last 7 days</option>
            </select>

            <button
              type="button"
              onClick={() => setTrendingOnly((v) => !v)}
              className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap min-h-[42px] cursor-pointer ${
                trendingOnly
                  ? 'bg-[#D6A64B] text-[#0B1424] border-[#D6A64B]'
                  : 'tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B]'
              }`}
            >
              Trending
            </button>
          </div>
        </div>
      </div>

      {/* Article List */}
      <div className="tp-surface rounded-xl overflow-hidden">
        <div className="px-6 py-3.5 border-b tp-border flex items-center justify-between text-xs tp-muted">
          <span className="font-mono-num">
            {loading ? 'Loading stories…' : `${articles.length} story${articles.length === 1 ? '' : 'ies'} shown`}
          </span>
          <span>Ordered by trending signal, corroboration &amp; recency</span>
        </div>

        {loading ? (
          <div className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-6 space-y-2 animate-pulse">
                <div className="h-3 w-48 rounded bg-[#17263B]/20 dark:bg-[#17263B]" />
                <div className="h-5 w-3/4 rounded bg-[#17263B]/20 dark:bg-[#17263B]" />
                <div className="h-3 w-full rounded bg-[#17263B]/15 dark:bg-[#17263B]" />
              </div>
            ))}
          </div>
        ) : articles.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-4">
            <p className="text-base font-semibold">No matching news stories</p>
            <p className="text-sm tp-muted max-w-md mx-auto">
              {category !== 'All' || country !== 'All' || dateRange !== 'all' || search || trendingOnly
                ? 'Try widening your filters, or run a fresh scan to fetch current reporting.'
                : 'Click Discover Trending News to fetch real, current articles from trusted RSS feeds.'}
            </p>
            <button
              type="button"
              onClick={handleDiscover}
              disabled={discovering}
              className="tp-btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold min-h-[44px] cursor-pointer"
            >
              <Compass className="w-4 h-4" />
              Discover Trending News
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
            {articles.map((article) => {
              const isExpanded = expandedId === article.id;
              return (
                <li
                  key={article.id}
                  className="p-5 sm:p-6 hover:bg-[#EFECE5]/45 dark:hover:bg-[#17263B]/45 transition-colors"
                >
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    <div className="space-y-2 min-w-0 flex-1">
                      {/* Unboxed clean metadata line */}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tp-muted">
                        {article.isTrending && (
                          <>
                            <span className="tp-gold-text font-semibold">Trending</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="font-medium text-[#0B1424] dark:text-[#F8F7F3]">
                          {article.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{article.source}</span>
                        <span aria-hidden="true">·</span>
                        <span>{article.country}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num" title={new Date(article.publishedAt).toLocaleString()}>
                          {formatRelativeTime(article.publishedAt)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{article.language === 'ur' ? 'Urdu' : 'English'}</span>
                        {article.status !== 'new' && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                article.status === 'published'
                                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                  : article.status === 'held'
                                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                                    : 'tp-gold-text font-medium'
                              }
                            >
                              {article.status === 'published'
                                ? 'Published'
                                : article.status === 'held'
                                  ? 'Held for review'
                                  : 'Drafted'}
                            </span>
                          </>
                        )}
                      </div>

                      <h2
                        className={`text-base sm:text-lg font-semibold leading-snug ${
                          article.language === 'ur' ? 'font-urdu text-lg sm:text-xl' : ''
                        }`}
                      >
                        {article.title}
                      </h2>

                      {article.summary && article.summary !== article.title && (
                        <p
                          className={`text-sm tp-muted leading-relaxed line-clamp-2 ${
                            article.language === 'ur' ? 'font-urdu' : ''
                          }`}
                        >
                          {article.summary}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-xs tp-muted">
                        <span>{article.trendingReason}</span>
                        {article.corroboratingSources.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : article.id)}
                            className="tp-gold-text font-medium hover:underline cursor-pointer"
                          >
                            {isExpanded
                              ? 'Hide corroborated sources'
                              : `Show ${article.corroboratingSources.length} related report${article.corroboratingSources.length > 1 ? 's' : ''}`}
                          </button>
                        )}
                      </div>

                      {isExpanded && article.corroboratingSources.length > 0 && (
                        <div className="pt-2 space-y-1.5 border-t tp-border mt-2">
                          <p className="text-xs font-medium">Independent corroborating coverage</p>
                          {article.corroboratingSources.map((src, idx) => (
                            <div key={idx} className="text-xs tp-muted flex items-center justify-between gap-3">
                              <span className="truncate">
                                <span className="font-medium text-[#0B1424] dark:text-[#F8F7F3]">
                                  {src.source}:
                                </span>{' '}
                                {src.title}
                              </span>
                              {isSafeExternalUrl(src.url) && (
                                <a
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="tp-gold-text hover:underline shrink-0"
                                >
                                  Open
                                </a>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onWriteFromArticle(article)}
                        className="tp-btn-gold inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-semibold min-h-[40px] whitespace-nowrap cursor-pointer"
                      >
                        <PenLine className="w-3.5 h-3.5" />
                        Write with Gemini
                      </button>

                      {isSafeExternalUrl(article.url) && (
                        <a
                          href={article.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open original article at ${article.source}`}
                          className="inline-flex items-center justify-center p-2.5 rounded-lg border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] tp-muted min-h-[40px] min-w-[40px]"
                        >
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDelete(article.id)}
                        aria-label="Remove article"
                        className="inline-flex items-center justify-center p-2.5 rounded-lg border tp-border hover:text-red-500 hover:border-red-500/40 tp-muted min-h-[40px] min-w-[40px] cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
