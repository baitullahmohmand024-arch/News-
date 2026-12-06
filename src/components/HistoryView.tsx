import { useCallback, useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, Search, X } from 'lucide-react';
import { api, isSafeExternalUrl } from '../lib/api';
import { AuthImage } from './AuthImage';
import type { PublishingRecord } from '../types';

interface HistoryViewProps {
  onDataChanged?: () => void;
}

export function HistoryView({ onDataChanged }: HistoryViewProps) {
  const [records, setRecords] = useState<PublishingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resultFilter, setResultFilter] = useState('all');
  const [langFilter, setLangFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Manual resolution state for 'uncertain' attempts
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [postIdInputs, setPostIdInputs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getHistory({
        result: resultFilter,
        language: langFilter,
        search: search.trim() || undefined,
      });
      setRecords(res.history);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load publishing history.');
    } finally {
      setLoading(false);
    }
  }, [resultFilter, langFilter, search]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 180);
    return () => clearTimeout(timer);
  }, [load]);

  const handleResolve = async (id: string, outcome: 'success' | 'failed') => {
    setResolvingId(id);
    setError(null);
    setNotice(null);
    try {
      const fbPostId = (postIdInputs[id] ?? '').trim() || null;
      await api.resolveUncertainHistory(id, {
        result: outcome,
        facebookPostId: outcome === 'success' ? fbPostId : null,
        errorMessage: outcome === 'failed' ? 'Owner confirmed post was not published on Facebook.' : null,
      });
      setNotice(
        outcome === 'success'
          ? 'Marked as published. Duplicate protection will keep blocking re-posts of this story.'
          : 'Marked as failed. The draft has been moved back to Approved if you want to publish it manually.',
      );
      await load();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resolve uncertain record.');
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
          Publishing history
        </h1>
        <p className="text-sm tp-muted">
          Permanent Firestore audit log of every manual and automatic Facebook publishing attempt, including returned Meta Post IDs.
        </p>
      </div>

      {/* Filters */}
      <div className="tp-surface rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6 relative">
          <Search className="w-4 h-4 tp-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search headline, source, caption, or Facebook Post ID…"
            aria-label="Search publishing history"
            className="w-full pl-10 pr-3.5 py-2.5 rounded-lg text-sm bg-transparent border tp-border min-h-[42px]"
          />
        </div>

        <div className="sm:col-span-3">
          <select
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value)}
            aria-label="Filter by result"
            className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
          >
            <option value="all">All results</option>
            <option value="success">Published only</option>
            <option value="uncertain">Uncertain (needs verify)</option>
            <option value="failed">Failed only</option>
          </select>
        </div>

        <div className="sm:col-span-3">
          <select
            value={langFilter}
            onChange={(e) => setLangFilter(e.target.value)}
            aria-label="Filter by language"
            className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
          >
            <option value="all">All languages</option>
            <option value="en">English</option>
            <option value="ur">Urdu (اردو)</option>
          </select>
        </div>
      </div>

      {notice && (
        <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-5 py-3.5 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-3.5 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="tp-surface rounded-xl overflow-hidden">
        <div className="px-6 py-3.5 border-b tp-border text-xs tp-muted font-mono-num">
          {loading ? 'Loading records…' : `${records.length} record${records.length === 1 ? '' : 's'}`}
        </div>

        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            <div className="h-16 rounded bg-[#17263B]/20 dark:bg-[#17263B]" />
            <div className="h-16 rounded bg-[#17263B]/20 dark:bg-[#17263B]" />
          </div>
        ) : records.length === 0 ? (
          <div className="px-6 py-16 text-center space-y-2">
            <p className="text-base font-semibold">No publishing records found</p>
            <p className="text-sm tp-muted max-w-md mx-auto">
              Once you publish from the Writing Studio or via the Automatic Publishing Engine, every post and its official Facebook Post ID will appear here.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
            {records.map((rec) => {
              const hasImage = Boolean(rec.imageRefId || rec.imageDataUrl);
              const isBusy = resolvingId === rec.id;
              return (
                <li key={rec.id} className="p-5 sm:p-6 flex flex-col md:flex-row gap-5">
                  {hasImage && (
                    <AuthImage
                      assetId={rec.imageRefId}
                      fallbackDataUrl={rec.imageDataUrl}
                      alt={rec.headline}
                      className="w-full md:w-44 h-28 object-cover rounded-lg border tp-border bg-[#080F1C] shrink-0"
                    />
                  )}
                  <div className="space-y-2 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tp-muted">
                      <span
                        className={`font-semibold ${
                          rec.result === 'success'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : rec.result === 'uncertain'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {rec.result === 'success'
                          ? 'Published'
                          : rec.result === 'uncertain'
                            ? 'Uncertain (verify on Facebook)'
                            : 'Failed'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{rec.language === 'ur' ? 'Urdu' : 'English'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{rec.mode === 'automatic' ? 'Automatic' : 'Manual'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{rec.originalSource}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        {new Date(rec.publishedAt).toLocaleString()}
                      </span>
                    </div>

                    <h2
                      className={`text-base font-semibold ${
                        rec.language === 'ur' ? 'font-urdu text-lg' : ''
                      }`}
                    >
                      {rec.headline}
                    </h2>

                    <p
                      className={`text-xs tp-muted line-clamp-3 whitespace-pre-line ${
                        rec.language === 'ur' ? 'font-urdu text-sm' : ''
                      }`}
                    >
                      {rec.caption}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1">
                      <span className="tp-muted">
                        Page:{' '}
                        <span className="font-medium text-[#0B1424] dark:text-[#F8F7F3]">
                          {rec.facebookPageName || 'Not Connected'}
                        </span>
                      </span>
                      {rec.facebookPostId && (
                        <span className="font-mono-num tp-gold-text">
                          Post ID: {rec.facebookPostId}
                        </span>
                      )}
                      {isSafeExternalUrl(rec.originalUrl) && (
                        <a
                          href={rec.originalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 tp-gold-text hover:underline"
                        >
                          Source article
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {rec.errorMessage && (
                      <p
                        className={`text-xs ${
                          rec.result === 'uncertain'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {rec.result === 'uncertain' ? 'Status note: ' : 'Error: '}
                        {rec.errorMessage}
                      </p>
                    )}

                    {rec.result === 'uncertain' && (
                      <div className="pt-3 mt-2 border-t tp-border flex flex-col sm:flex-row sm:items-center gap-2.5">
                        <input
                          type="text"
                          value={postIdInputs[rec.id] ?? ''}
                          onChange={(e) =>
                            setPostIdInputs((prev) => ({ ...prev, [rec.id]: e.target.value }))
                          }
                          placeholder="Optional Facebook Post ID if live"
                          className="px-3 py-1.5 rounded-lg text-xs bg-transparent border tp-border min-h-[36px] sm:w-60 font-mono-num"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResolve(rec.id, 'success')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 min-h-[36px] cursor-pointer disabled:opacity-50"
                          >
                            {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                            Mark as Published
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleResolve(rec.id, 'failed')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-500/40 text-red-700 dark:text-red-400 hover:bg-red-500/10 min-h-[36px] cursor-pointer disabled:opacity-50"
                          >
                            <X className="w-3 h-3" />
                            Mark as Not Posted
                          </button>
                        </div>
                      </div>
                    )}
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
