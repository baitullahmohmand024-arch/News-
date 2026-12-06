import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  Pause,
  Play,
  Save,
  ShieldAlert,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import {
  NEWS_CATEGORIES,
  type AutomationSettings,
  type ContentLanguage,
  type FacebookStatus,
  type GeneratedPost,
} from '../types';

interface AutomationViewProps {
  facebookStatus: FacebookStatus | null;
  onDataChanged: () => void;
}

export function AutomationView({ facebookStatus, onDataChanged }: AutomationViewProps) {
  const [settings, setSettings] = useState<AutomationSettings | null>(null);
  const [heldPosts, setHeldPosts] = useState<GeneratedPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [auto, held] = await Promise.all([
        api.getAutomation(),
        api.getPosts('held_for_review'),
      ]);
      setSettings(auto);
      setHeldPosts(held.posts);
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load automation settings.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (override?: Partial<AutomationSettings>) => {
    if (!settings) return;
    setSaving(true);
    setNotice(null);
    try {
      const next = await api.updateAutomation({ ...settings, ...override });
      setSettings(next);
      setNotice({ type: 'success', text: 'Automation preferences saved.' });
      onDataChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not save settings.' });
    } finally {
      setSaving(false);
    }
  };

  const handleRunOnce = async () => {
    setRunning(true);
    setNotice(null);
    try {
      const report = await api.runAutomationOnce({ includeDiscovery: false });
      const imgNote =
        report.imagesGenerated > 0 ? ` (${report.imagesGenerated} server graphic(s) rendered)` : '';
      setNotice({ type: 'success', text: `${report.summary}${imgNote}` });
      await load();
      onDataChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Publishing queue cycle failed.' });
    } finally {
      setRunning(false);
    }
  };

  const handleApproveHeld = async (postId: string) => {
    try {
      await api.updatePost(postId, { reviewStatus: 'approved' });
      setHeldPosts((prev) => prev.filter((p) => p.id !== postId));
      setNotice({ type: 'success', text: 'Post approved and moved into the publishing queue.' });
      onDataChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not approve post.' });
    }
  };

  const toggleCategory = (cat: string) => {
    if (!settings) return;
    const exists = settings.categories.includes(cat);
    const categories = exists
      ? settings.categories.filter((c) => c !== cat)
      : [...settings.categories, cat];
    setSettings({ ...settings, categories });
  };

  const toggleLanguage = (lang: ContentLanguage) => {
    if (!settings) return;
    const exists = settings.preferredLanguages.includes(lang);
    if (exists && settings.preferredLanguages.length === 1) return; // keep at least one
    const preferredLanguages = exists
      ? settings.preferredLanguages.filter((l) => l !== lang)
      : [...settings.preferredLanguages, lang];
    setSettings({ ...settings, preferredLanguages });
  };

  if (loading || !settings) {
    return (
      <div className="space-y-4 animate-pulse max-w-4xl">
        <div className="h-28 rounded-xl bg-[#101C30]/10 dark:bg-[#101C30]" />
        <div className="h-72 rounded-xl bg-[#101C30]/10 dark:bg-[#101C30]" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Automatic publishing engine
          </h1>
          <p className="text-sm tp-muted">
            Configure daily limits, verification rules, and editorial safeguards before enabling hands-free publishing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunOnce}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border tp-border hover:border-[#D6A64B] hover:tp-gold-text min-h-[42px] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            Run Publishing Queue Now
          </button>

          <button
            type="button"
            onClick={() => handleSave()}
            disabled={saving}
            className="tp-btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold min-h-[42px] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save rules
          </button>
        </div>
      </div>

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-5 py-3.5 text-sm ${
            notice.type === 'error'
              ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
              : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Master On/Off & Pause Control */}
      <section className="tp-surface rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs tp-muted">
            Engine state:{' '}
            <span
              className={`font-semibold ${
                settings.enabled && !settings.paused
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : settings.paused
                    ? 'text-amber-700 dark:text-amber-400'
                    : ''
              }`}
            >
              {settings.enabled ? (settings.paused ? 'Paused' : 'Active') : 'Off (Manual mode)'}
            </span>
          </p>
          <p className="text-sm font-medium">
            {!facebookStatus?.connected
              ? 'Facebook is not connected — approved drafts will queue safely without posting.'
              : `Target Page: ${facebookStatus.selectedPage?.name}`}
          </p>
          {settings.lastRunAt && (
            <p className="text-xs tp-muted font-mono-num">
              Last cycle {formatRelativeTime(settings.lastRunAt)} · {settings.lastRunSummary}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {settings.enabled && (
            <button
              type="button"
              onClick={() => handleSave({ paused: !settings.paused })}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[42px] cursor-pointer"
            >
              {settings.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {settings.paused ? 'Resume' : 'Pause'}
            </button>
          )}

          <button
            type="button"
            onClick={() => handleSave({ enabled: !settings.enabled, paused: false })}
            disabled={saving}
            className={`px-4 py-2.5 rounded-lg text-xs font-semibold min-h-[42px] whitespace-nowrap cursor-pointer transition-colors ${
              settings.enabled
                ? 'border border-red-500/40 text-red-700 dark:text-red-400 hover:bg-red-500/10'
                : 'tp-btn-gold'
            }`}
          >
            {settings.enabled ? 'Turn OFF' : 'Enable Automation'}
          </button>
        </div>
      </section>

      {/* Publishing Limits & Schedule */}
      <section className="tp-surface rounded-xl p-6 space-y-6">
        <h2 className="text-base font-semibold">Publishing limits &amp; cadence</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="max-per-day" className="block text-xs tp-muted mb-1.5">
              Max posts per day
            </label>
            <input
              id="max-per-day"
              type="number"
              min={1}
              max={30}
              value={settings.maxPostsPerDay}
              onChange={(e) =>
                setSettings({ ...settings, maxPostsPerDay: Math.max(1, Math.min(30, Number(e.target.value) || 1)) })
              }
              className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono-num bg-transparent border tp-border min-h-[42px]"
            />
          </div>

          <div>
            <label htmlFor="min-interval" className="block text-xs tp-muted mb-1.5">
              Min minutes between posts
            </label>
            <input
              id="min-interval"
              type="number"
              min={15}
              max={1440}
              value={settings.minIntervalMinutes}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  minIntervalMinutes: Math.max(15, Math.min(1440, Number(e.target.value) || 60)),
                })
              }
              className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono-num bg-transparent border tp-border min-h-[42px]"
            />
          </div>

          <div>
            <label htmlFor="min-sources" className="block text-xs tp-muted mb-1.5">
              Min independent sources
            </label>
            <input
              id="min-sources"
              type="number"
              min={1}
              max={5}
              value={settings.minCorroborationSources}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  minCorroborationSources: Math.max(1, Math.min(5, Number(e.target.value) || 2)),
                })
              }
              className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono-num bg-transparent border tp-border min-h-[42px]"
            />
          </div>
        </div>

        {/* Preferred Languages */}
        <div className="space-y-2">
          <span className="block text-xs tp-muted">Preferred languages</span>
          <div className="flex gap-2">
            {(
              [
                { id: 'en', label: 'English' },
                { id: 'ur', label: 'Urdu (اردو)' },
              ] as const
            ).map((lang) => {
              const active = settings.preferredLanguages.includes(lang.id);
              return (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => toggleLanguage(lang.id)}
                  className={`px-4 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D6A64B] text-[#0B1424] border-[#D6A64B]'
                      : 'tp-border tp-muted'
                  }`}
                >
                  {lang.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Eligible Categories */}
        <div className="space-y-2">
          <span className="block text-xs tp-muted">Eligible news categories</span>
          <div className="flex flex-wrap gap-2">
            {NEWS_CATEGORIES.map((cat) => {
              const active = settings.categories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#EFECE5] dark:bg-[#17263B] border-[#D6A64B]'
                      : 'tp-border tp-muted'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Editorial Safeguards */}
      <section className="tp-surface rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 tp-gold-text" />
          <h2 className="text-base font-semibold">Editorial &amp; safety safeguards</h2>
        </div>

        <div className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8 text-sm">
          {[
            {
              key: 'holdBreakingForReview' as const,
              title: 'Hold Breaking News for manual review',
              desc: 'Prevents unconfirmed developing breaking alerts from publishing automatically.',
            },
            {
              key: 'holdUnverifiedForReview' as const,
              title: 'Hold unverified or developing reports',
              desc: 'Only stories marked verified with corroborating coverage can auto-publish.',
            },
            {
              key: 'duplicateDetection' as const,
              title: 'Strict duplicate prevention',
              desc: 'Blocks re-publishing the same URL, article ID, or substantially similar headline.',
            },
            {
              key: 'autoGenerateContent' as const,
              title: 'Automatically draft top eligible stories with Gemini',
              desc: 'Generates up to one post per automation cycle to protect API rate limits.',
            },
            {
              key: 'autoDiscoverEnabled' as const,
              title: 'Allow scheduled background news discovery',
              desc: 'Off by default so you manually decide when to scan live RSS feeds.',
            },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-start justify-between gap-4 py-3.5 cursor-pointer"
            >
              <div>
                <p className="font-medium">{item.title}</p>
                <p className="text-xs tp-muted mt-0.5">{item.desc}</p>
              </div>
              <input
                type="checkbox"
                checked={settings[item.key]}
                onChange={(e) => setSettings({ ...settings, [item.key]: e.target.checked })}
                className="w-5 h-5 mt-0.5 accent-[#D6A64B] shrink-0"
              />
            </label>
          ))}
        </div>
      </section>

      {/* Manual Review Queue */}
      <section className="tp-surface rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b tp-border flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Held for manual review</h2>
            <p className="text-xs tp-muted">
              High-impact, single-source, or developing stories held back by editorial safeguards
            </p>
          </div>
          <span className="font-mono-num text-xs tp-muted">{heldPosts.length}</span>
        </div>

        {heldPosts.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs tp-muted">
            No stories are currently waiting for manual review.
          </div>
        ) : (
          <ul className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
            {heldPosts.map((post) => (
              <li
                key={post.id}
                className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <p className="text-xs tp-muted">
                    {post.category} · {post.sourceName} · {post.language === 'ur' ? 'Urdu' : 'English'}
                  </p>
                  <p
                    className={`text-sm font-semibold ${
                      post.language === 'ur' ? 'font-urdu text-base' : ''
                    }`}
                  >
                    {post.headline}
                  </p>
                  {post.holdReason && (
                    <p className="text-xs text-amber-700 dark:text-amber-400">{post.holdReason}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleApproveHeld(post.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 min-h-[38px] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Approve
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
