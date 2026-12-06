import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, Check, Copy, Database, Loader2, Lock, Moon, Save, Sun } from 'lucide-react';
import { api } from '../lib/api';
import { NEWS_CATEGORIES, type AppSettings, type MigrationStatus, type NavSection } from '../types';

interface SettingsViewProps {
  theme: 'dark' | 'light';
  owner: { uid: string; email: string; uidLockedByEnv: boolean } | null;
  onThemeChange: (next: 'dark' | 'light') => void;
  onSettingsUpdated: (settings: AppSettings) => void;
  onNavigate: (section: NavSection) => void;
  onDataChanged: () => void;
}

export function SettingsView({
  theme,
  owner,
  onThemeChange,
  onSettingsUpdated,
  onNavigate,
  onDataChanged,
}: SettingsViewProps) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [availableSources, setAvailableSources] = useState<string[]>([]);
  const [migration, setMigration] = useState<MigrationStatus | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, src, mig] = await Promise.all([
        api.getSettings(),
        api.getNewsSources(),
        api.getMigrationStatus().catch(() => null),
      ]);
      setSettings(s);
      setAvailableSources(src.sources);
      setMigration(mig);
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load settings.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCopyUid = async () => {
    if (!owner?.uid) return;
    try {
      await navigator.clipboard.writeText(owner.uid);
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      setNotice({ type: 'error', text: 'Could not copy UID to clipboard.' });
    }
  };

  const handleRunMigration = async () => {
    setMigrating(true);
    setNotice(null);
    try {
      const report = await api.runMigration();
      setNotice({
        type: 'success',
        text: `Migration complete: ${report.migratedArticles} articles, ${report.migratedPosts} posts, ${report.migratedHistory} history records, and ${report.migratedRuns} scan logs imported (${report.skippedExisting} already existed). Backup preserved at data/trendpulse.db.backup.`,
      });
      await load();
      onDataChanged();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Migration failed.',
      });
    } finally {
      setMigrating(false);
    }
  };

  const handleSave = async () => {
    if (!settings) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await api.updateSettings({ ...settings, theme });
      setSettings(updated);
      onSettingsUpdated(updated);
      setNotice({ type: 'success', text: 'Application settings saved.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not save settings.' });
    } finally {
      setSaving(false);
    }
  };

  const toggleItem = (key: 'preferredCategories' | 'preferredSources', value: string) => {
    if (!settings) return;
    const list = settings[key];
    const next = list.includes(value) ? list.filter((i) => i !== value) : [...list, value];
    setSettings({ ...settings, [key]: next });
  };

  if (loading || !settings) {
    return (
      <div className="space-y-4 animate-pulse max-w-4xl">
        <div className="h-32 rounded-xl bg-[#101C30]/10 dark:bg-[#101C30]" />
        <div className="h-64 rounded-xl bg-[#101C30]/10 dark:bg-[#101C30]" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Settings
          </h1>
          <p className="text-sm tp-muted">
            Personalize appearance, language defaults, preferred newsrooms, and Gemini writing behavior.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="tp-btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold min-h-[42px] self-start cursor-pointer disabled:opacity-50"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          Save settings
        </button>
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

      {/* Appearance & Brand */}
      <section className="tp-surface rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold">Appearance &amp; branding</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="space-y-2">
            <span className="block text-xs tp-muted">Theme</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => onThemeChange('dark')}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border min-h-[42px] cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-[#D6A64B] text-[#0B1424] border-[#D6A64B]'
                    : 'tp-border tp-muted'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Luxury Dark
              </button>
              <button
                type="button"
                onClick={() => onThemeChange('light')}
                className={`flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border min-h-[42px] cursor-pointer ${
                  theme === 'light'
                    ? 'bg-[#D6A64B] text-[#0B1424] border-[#D6A64B]'
                    : 'tp-border tp-muted'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Editorial Light
              </button>
            </div>
          </div>

          <div>
            <label htmlFor="brand-name" className="block text-xs tp-muted mb-2">
              Graphic masthead name
            </label>
            <input
              id="brand-name"
              type="text"
              maxLength={40}
              value={settings.brandName}
              onChange={(e) => setSettings({ ...settings, brandName: e.target.value })}
              className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-transparent border tp-border min-h-[42px]"
            />
          </div>
        </div>
      </section>

      {/* AI Generation & Language Preferences */}
      <section className="tp-surface rounded-xl p-6 space-y-5">
        <h2 className="text-base font-semibold">AI generation &amp; publishing defaults</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="def-lang" className="block text-xs tp-muted mb-1.5">
              Default language
            </label>
            <select
              id="def-lang"
              value={settings.defaultLanguage}
              onChange={(e) =>
                setSettings({ ...settings, defaultLanguage: e.target.value as AppSettings['defaultLanguage'] })
              }
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              <option value="auto">Auto (English / Urdu)</option>
              <option value="en">English</option>
              <option value="ur">Urdu (اردو)</option>
            </select>
          </div>

          <div>
            <label htmlFor="def-tone" className="block text-xs tp-muted mb-1.5">
              Writing tone
            </label>
            <select
              id="def-tone"
              value={settings.aiTone}
              onChange={(e) =>
                setSettings({ ...settings, aiTone: e.target.value as AppSettings['aiTone'] })
              }
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              <option value="editorial">Editorial broadsheet</option>
              <option value="breaking">Breaking wire</option>
              <option value="explainer">Reader explainer</option>
            </select>
          </div>

          <div>
            <label htmlFor="def-length" className="block text-xs tp-muted mb-1.5">
              Caption length
            </label>
            <select
              id="def-length"
              value={settings.aiLength}
              onChange={(e) =>
                setSettings({ ...settings, aiLength: e.target.value as AppSettings['aiLength'] })
              }
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              <option value="concise">Concise</option>
              <option value="standard">Standard</option>
              <option value="detailed">Detailed</option>
            </select>
          </div>
        </div>

        <div className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8 text-sm">
          <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <span>Cross-check facts with Google Search by default</span>
            <input
              type="checkbox"
              checked={settings.autoVerifyWithSearch}
              onChange={(e) => setSettings({ ...settings, autoVerifyWithSearch: e.target.checked })}
              className="w-4 h-4 accent-[#D6A64B]"
            />
          </label>
          <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <span>Include source attribution reference in captions</span>
            <input
              type="checkbox"
              checked={settings.includeSourceLinkInCaption}
              onChange={(e) => setSettings({ ...settings, includeSourceLinkInCaption: e.target.checked })}
              className="w-4 h-4 accent-[#D6A64B]"
            />
          </label>
          <label className="flex items-center justify-between gap-4 py-3 cursor-pointer">
            <span>Include relevant hashtags</span>
            <input
              type="checkbox"
              checked={settings.includeHashtags}
              onChange={(e) => setSettings({ ...settings, includeHashtags: e.target.checked })}
              className="w-4 h-4 accent-[#D6A64B]"
            />
          </label>
        </div>
      </section>

      {/* Preferred Categories & Sources */}
      <section className="tp-surface rounded-xl p-6 space-y-5">
        <div className="space-y-2">
          <h2 className="text-base font-semibold">Preferred categories</h2>
          <div className="flex flex-wrap gap-2">
            {NEWS_CATEGORIES.map((cat) => {
              const active = settings.preferredCategories.includes(cat);
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => toggleItem('preferredCategories', cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    active ? 'bg-[#EFECE5] dark:bg-[#17263B] border-[#D6A64B]' : 'tp-border tp-muted'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-4 border-t tp-border">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Preferred news sources</h2>
            {settings.preferredSources.length > 0 && (
              <button
                type="button"
                onClick={() => setSettings({ ...settings, preferredSources: [] })}
                className="text-xs tp-gold-text hover:underline cursor-pointer"
              >
                Use all sources
              </button>
            )}
          </div>
          <p className="text-xs tp-muted">
            Leave empty to scan all verified RSS feeds. Select specific outlets to restrict discovery scans.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            {availableSources.map((src) => {
              const active = settings.preferredSources.includes(src);
              return (
                <button
                  key={src}
                  type="button"
                  onClick={() => toggleItem('preferredSources', src)}
                  className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${
                    active ? 'bg-[#EFECE5] dark:bg-[#17263B] border-[#D6A64B] font-medium' : 'tp-border tp-muted'
                  }`}
                >
                  {src}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Connected Modules */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('facebook')}
          className="tp-surface rounded-xl p-5 text-left hover:border-[#D6A64B] transition-colors flex items-center justify-between gap-3 cursor-pointer"
        >
          <div>
            <p className="text-sm font-semibold">Facebook connection settings</p>
            <p className="text-xs tp-muted mt-0.5">Manage Meta OAuth &amp; selected Page</p>
          </div>
          <ArrowUpRight className="w-4 h-4 tp-gold-text shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigate('automation')}
          className="tp-surface rounded-xl p-5 text-left hover:border-[#D6A64B] transition-colors flex items-center justify-between gap-3 cursor-pointer"
        >
          <div>
            <p className="text-sm font-semibold">Automatic publishing rules</p>
            <p className="text-xs tp-muted mt-0.5">Daily caps, cooldowns &amp; review safeguards</p>
          </div>
          <ArrowUpRight className="w-4 h-4 tp-gold-text shrink-0" />
        </button>
      </section>

      {/* Owner Access Control */}
      {owner && (
        <section className="tp-surface rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 tp-gold-text" />
            <h2 className="text-base font-semibold">Owner access control</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="space-y-1">
              <p className="tp-muted">Authorized owner email</p>
              <p className="font-mono-num text-sm font-medium">{owner.email}</p>
            </div>
            <div className="space-y-1">
              <p className="tp-muted">
                Firebase Owner UID {owner.uidLockedByEnv ? '(locked via OWNER_UID secret)' : '(optional lock)'}
              </p>
              <div className="flex items-center gap-2">
                <code className="font-mono-num text-xs break-all">{owner.uid}</code>
                <button
                  type="button"
                  onClick={handleCopyUid}
                  className="inline-flex items-center gap-1 tp-gold-text hover:underline shrink-0 cursor-pointer"
                >
                  {copiedUid ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedUid ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>
          <p className="text-xs tp-muted">
            To lock server access strictly to this UID in addition to email verification, add{' '}
            <code className="font-mono-num">OWNER_UID</code> in AI Studio Settings → Secrets with the value above.
          </p>
        </section>
      )}

      {/* Persistent Cloud Storage & SQLite Migration */}
      <section className="tp-surface rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 tp-gold-text" />
            <h2 className="text-base font-semibold">Firestore database &amp; SQLite migration</h2>
          </div>
          {migration?.sqliteBackupExists && (
            <button
              type="button"
              onClick={handleRunMigration}
              disabled={migrating}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold border border-[#D6A64B] tp-gold-text hover:bg-[#D6A64B]/10 min-h-[38px] self-start cursor-pointer disabled:opacity-50"
            >
              {migrating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
              {migrating ? 'Migrating…' : 'Migrate Existing Data Now'}
            </button>
          )}
        </div>

        {migration && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <div className="p-4 rounded-lg tp-elevated border tp-border space-y-1">
              <p className="font-semibold text-[#0B1424] dark:text-[#F8F7F3]">Firestore (Active Cloud DB)</p>
              <p className="font-mono-num tp-muted">
                {migration.firestoreCounts.articles} articles · {migration.firestoreCounts.posts} posts ·{' '}
                {migration.firestoreCounts.history} history · {migration.firestoreCounts.mediaAssets} graphics
              </p>
            </div>
            <div className="p-4 rounded-lg tp-elevated border tp-border space-y-1">
              <p className="font-semibold text-[#0B1424] dark:text-[#F8F7F3]">
                Legacy SQLite Backup {migration.sqliteBackupExists ? '(Preserved)' : '(Not present)'}
              </p>
              <p className="font-mono-num tp-muted">
                {migration.sqliteCounts.articles} articles · {migration.sqliteCounts.posts} posts ·{' '}
                {migration.sqliteCounts.history} history · {migration.sqliteCounts.discoveryRuns} runs
              </p>
            </div>
          </div>
        )}

        <p className="text-xs tp-muted leading-relaxed">
          Migration is non-destructive and safe to re-run (existing records are skipped automatically). Your local backup at{' '}
          <code className="font-mono-num">data/trendpulse.db.backup</code> is kept untouched. Generated editorial JPEG graphics are compressed (&le; 680 KB) and stored in a dedicated Firestore{' '}
          <code className="font-mono-num">media_assets</code> collection so you stay on Firebase&apos;s free Spark tier without needing a paid Blaze plan for Firebase Storage.
        </p>
      </section>

      {/* Privacy & Application Info */}
      <section className="tp-surface rounded-xl p-6 space-y-3 text-xs tp-muted leading-relaxed">
        <h2 className="text-sm font-semibold text-[#0B1424] dark:text-[#F8F7F3]">
          Privacy &amp; application information
        </h2>
        <p>
          <span className="font-medium text-[#0B1424] dark:text-[#F8F7F3]">TrendPulse AI</span> stores discovered articles, generated drafts, compressed editorial graphics, and publishing history in Google Cloud Firestore with hardened owner-only security rules. API keys, Meta App credentials, and AES-256-GCM encrypted Page access tokens are handled strictly on the server and never exposed to client-side browser code.
        </p>
        <p>
          News headlines are fetched exclusively from publicly available RSS/Atom feeds of credible news organizations using an explicit host allowlist. Original article links and outlet attribution are preserved on every story.
        </p>
      </section>
    </div>
  );
}
