import {
  ArrowUpRight,
  Compass,
  Database,
  ExternalLink,
  Loader2,
  PenLine,
  Play,
  RefreshCw,
} from 'lucide-react';
import type { DashboardSummary, DiscoveredArticle, NavSection } from '../types';
import { formatRelativeTime, isSafeExternalUrl } from '../lib/api';

interface DashboardViewProps {
  data: DashboardSummary | null;
  loading: boolean;
  discovering: boolean;
  runningQueue: boolean;
  queueNotice: string | null;
  error: string | null;
  onDiscover: () => void;
  onRunQueueNow: () => void;
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
  onWriteFromArticle: (article: DiscoveredArticle) => void;
}

export function DashboardView({
  data,
  loading,
  discovering,
  runningQueue,
  queueNotice,
  error,
  onDiscover,
  onRunQueueNow,
  onRefresh,
  onNavigate,
  onWriteFromArticle,
}: DashboardViewProps) {
  if (loading && !data) {
    return (
      <div className="space-y-8 animate-pulse">
        <div className="h-32 rounded-xl bg-[#101C30]/10 dark:bg-[#101C30]" />
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-[#101C30]/10 dark:bg-[#101C30]" />
          ))}
        </div>
        <div className="h-80 rounded-xl bg-[#101C30]/10 dark:bg-[#101C30]" />
      </div>
    );
  }

  const stats = data?.stats;
  const fb = data?.facebook;
  const auto = data?.automation;

  const kpis = [
    { label: 'News discovered', value: stats?.totalDiscovered ?? 0, tone: 'default' },
    { label: 'Trending stories', value: stats?.trendingStories ?? 0, tone: 'gold' },
    { label: 'Posts generated', value: stats?.postsGenerated ?? 0, tone: 'default' },
    { label: 'Published', value: stats?.publishedSuccess ?? 0, tone: 'success' },
    { label: 'Failed attempts', value: stats?.publishedFailed ?? 0, tone: 'danger' },
    { label: 'Held for review', value: stats?.heldForReview ?? 0, tone: 'warning' },
  ];

  return (
    <div className="space-y-10">
      {/* Primary Editorial Command Hero */}
      <section className="tp-surface rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
        <div className="max-w-2xl space-y-2.5">
          <p className="text-xs font-medium tp-gold-text tracking-wide">
            Editorial Intelligence Desk
          </p>
          <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-tight leading-tight">
            Discover verified news and publish to Facebook
          </h1>
          <p className="text-sm sm:text-base tp-muted leading-relaxed">
            Scan live feeds from credible international and Pakistani newsrooms on demand.
            Generate original English or Urdu stories with Gemini, design editorial graphics,
            and publish directly through the official Meta Graph API.
          </p>
          {data?.lastDiscovery && (
            <p className="text-xs tp-muted font-mono-num pt-1">
              Last scan: {formatRelativeTime(data.lastDiscovery.finishedAt)} ·{' '}
              {data.lastDiscovery.newArticles} new · {data.lastDiscovery.duplicatesMerged} duplicates merged ·{' '}
              {data.lastDiscovery.feedsSucceeded} feeds active
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onDiscover}
            disabled={discovering}
            className="tp-btn-gold inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-lg text-sm font-semibold min-h-[48px] whitespace-nowrap cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {discovering ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Scanning live feeds…
              </>
            ) : (
              <>
                <Compass className="w-4 h-4" />
                Discover Trending News
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onRunQueueNow}
            disabled={runningQueue}
            className="inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-lg text-sm font-medium min-h-[48px] border tp-border hover:border-[#D6A64B] hover:tp-gold-text transition-colors whitespace-nowrap cursor-pointer disabled:opacity-60"
          >
            {runningQueue ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Play className="w-4 h-4" />
            )}
            <span>Run Publishing Queue Now</span>
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Refresh dashboard"
            className="inline-flex items-center justify-center gap-2 px-4 py-3.5 rounded-lg text-sm font-medium min-h-[48px] border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
        </div>
      </section>

      {data?.storage.sqliteBackupAvailable && (stats?.totalDiscovered ?? 0) === 0 && (
        <div className="tp-surface rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <Database className="w-4 h-4 tp-gold-text shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-[#0B1424] dark:text-[#F8F7F3]">
                Existing SQLite backup ready to migrate ({data.storage.sqliteArticleCount} articles)
              </p>
              <p className="tp-muted">
                Firestore is now active for permanent cloud storage. Import your previous stories, drafts, and publishing history safely in Settings.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tp-gold-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open migration tool
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {(stats?.publishedUncertain ?? 0) > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-300">
          <span>
            <span className="font-semibold">{stats?.publishedUncertain} uncertain publishing attempt(s)</span> — duplicate guard paused automatic retries. Check your Facebook Page and resolve in History.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="font-semibold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Review history
          </button>
        </div>
      )}

      {queueNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-3.5 text-sm text-emerald-700 dark:text-emerald-300"
        >
          {queueNotice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-700 dark:text-red-300"
        >
          <span className="font-semibold">Connection notice: </span>
          {error}
        </div>
      )}

      {/* KPI Metric Strip — flat single-elevation hairline grid */}
      <section aria-label="Overview metrics" className="tp-surface rounded-xl overflow-hidden">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
          {kpis.map((item) => (
            <div key={item.label} className="p-5 flex flex-col justify-between gap-2">
              <span className="text-xs tp-muted">{item.label}</span>
              <span
                className={`font-mono-num text-2xl sm:text-3xl font-medium tracking-tight ${
                  item.tone === 'gold'
                    ? 'tp-gold-text'
                    : item.tone === 'success'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : item.tone === 'danger' && item.value > 0
                        ? 'text-red-700 dark:text-red-400'
                        : item.tone === 'warning' && item.value > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : ''
                }`}
              >
                {item.value}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Integration & Automation Readiness Strip */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="tp-surface rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs tp-muted">Facebook Page Connection</p>
            <p className="text-base font-semibold">
              {fb?.connected
                ? fb.selectedPage?.name
                : fb?.configured
                  ? 'Ready to Authorize'
                  : 'Not Configured'}
            </p>
            <p className="text-xs tp-muted">
              {fb?.connected
                ? fb.lastPublishAt
                  ? `Last published ${formatRelativeTime(fb.lastPublishAt)}`
                  : 'Authorized via official Meta Graph API'
                : fb?.configured
                  ? 'App credentials detected. Sign in to pick a Page.'
                  : 'Add META_APP_ID and META_APP_SECRET when ready.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('facebook')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tp-gold-text hover:underline self-start cursor-pointer"
          >
            {fb?.connected ? 'Manage Page connection' : 'Configure Facebook'}
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="tp-surface rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs tp-muted">Gemini Writing Studio</p>
            <p className="text-base font-semibold">
              {data?.geminiConfigured ? 'Ready' : 'Not Configured'}
            </p>
            <p className="text-xs tp-muted">
              {data?.geminiConfigured
                ? 'Server-side English & Urdu writing with web verification'
                : 'Attach an API key in Settings > Secrets to enable AI writing.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('writing')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tp-gold-text hover:underline self-start cursor-pointer"
          >
            Open Writing Studio
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="tp-surface rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs tp-muted">Automatic Publishing</p>
            <p className="text-base font-semibold">
              {auto?.enabled ? (auto.paused ? 'Paused' : 'Enabled') : 'Manual Mode (Off)'}
            </p>
            <p className="text-xs tp-muted font-mono-num">
              {stats?.publishedToday ?? 0}/{auto?.maxPostsPerDay ?? 5} daily cap · min{' '}
              {auto?.minCorroborationSources ?? 2} sources required
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('automation')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold tp-gold-text hover:underline self-start cursor-pointer"
          >
            Configure safeguards
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Two-Column Live Activity Feed */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Latest News Activity */}
        <div className="lg:col-span-7 tp-surface rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b tp-border flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Latest news activity</h2>
              <p className="text-xs tp-muted">Prioritized by recency and independent corroboration</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('discovery')}
              className="text-xs font-medium tp-gold-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View all
            </button>
          </div>

          {!data?.latestArticles.length ? (
            <div className="px-6 py-12 text-center space-y-3">
              <p className="text-sm font-medium">No articles discovered yet</p>
              <p className="text-xs tp-muted max-w-sm mx-auto">
                TrendPulse AI waits for your command before scanning news sources. Click{' '}
                <span className="font-medium text-[#0B1424] dark:text-[#F8F7F3]">
                  Discover Trending News
                </span>{' '}
                above to pull live headlines.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
              {data.latestArticles.map((article) => (
                <li
                  key={article.id}
                  className="px-6 py-4 hover:bg-[#EFECE5]/60 dark:hover:bg-[#17263B]/60 transition-colors"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tp-muted">
                        <span className={article.isTrending ? 'tp-gold-text font-medium' : ''}>
                          {article.isTrending ? 'Trending' : article.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{article.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{article.source}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{formatRelativeTime(article.publishedAt)}</span>
                        {article.corroborationCount > 1 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num text-emerald-700 dark:text-emerald-400">
                              {article.corroborationCount} sources
                            </span>
                          </>
                        )}
                      </div>

                      <p
                        className={`text-sm font-semibold leading-snug ${
                          article.language === 'ur' ? 'font-urdu text-base' : ''
                        }`}
                      >
                        {article.title}
                      </p>

                      {article.trendingReason && (
                        <p className="text-xs tp-muted leading-relaxed">{article.trendingReason}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-start">
                      <button
                        type="button"
                        onClick={() => onWriteFromArticle(article)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border tp-border hover:border-[#D6A64B] hover:tp-gold-text transition-colors whitespace-nowrap min-h-[36px] cursor-pointer"
                      >
                        <PenLine className="w-3.5 h-3.5" />
                        Write post
                      </button>
                      {isSafeExternalUrl(article.url) && (
                        <a
                          href={article.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Read original article on ${article.source}`}
                          className="inline-flex items-center justify-center p-2 rounded-lg border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] tp-muted min-h-[36px] min-w-[36px]"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent Publishing History */}
        <div className="lg:col-span-5 tp-surface rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b tp-border flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold">Recent publishing history</h2>
              <p className="text-xs tp-muted">Live Meta Graph API delivery log</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium tp-gold-text hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              View log
            </button>
          </div>

          {!data?.recentHistory.length ? (
            <div className="px-6 py-12 text-center space-y-2">
              <p className="text-sm font-medium">No publishing activity yet</p>
              <p className="text-xs tp-muted max-w-xs mx-auto">
                Every successful post (with its official Facebook Post ID) and any failed attempt
                will be permanently logged here.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
              {data.recentHistory.map((item) => (
                <li key={item.id} className="px-6 py-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-medium ${
                        item.result === 'success'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : item.result === 'uncertain'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-700 dark:text-red-400'
                      }`}
                    >
                      {item.result === 'success'
                        ? 'Published'
                        : item.result === 'uncertain'
                          ? 'Uncertain (verify)'
                          : 'Failed'}{' '}
                      · {item.language === 'ur' ? 'Urdu' : 'English'}
                    </span>
                    <span className="font-mono-num tp-muted">
                      {formatRelativeTime(item.publishedAt)}
                    </span>
                  </div>
                  <p
                    className={`text-sm font-medium leading-snug ${
                      item.language === 'ur' ? 'font-urdu' : ''
                    }`}
                  >
                    {item.headline}
                  </p>
                  <p className="text-xs tp-muted truncate">
                    {item.facebookPageName || 'No Page'}
                    {item.facebookPostId ? ` · ID ${item.facebookPostId}` : ''}
                    {item.errorMessage ? ` · ${item.errorMessage}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
