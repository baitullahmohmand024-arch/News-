import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  PenLine,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api, formatRelativeTime, isSafeExternalUrl } from '../lib/api';
import { AuthImage } from './AuthImage';
import type {
  DiscoveredArticle,
  FacebookStatus,
  GeneratedPost,
  LanguagePreference,
} from '../types';

interface WritingStudioViewProps {
  initialArticle: DiscoveredArticle | null;
  facebookStatus: FacebookStatus | null;
  onOpenImageStudio: (post: GeneratedPost) => void;
  onDataChanged: () => void;
  onClearInitialArticle: () => void;
}

export function WritingStudioView({
  initialArticle,
  facebookStatus,
  onOpenImageStudio,
  onDataChanged,
  onClearInitialArticle,
}: WritingStudioViewProps) {
  const [articles, setArticles] = useState<DiscoveredArticle[]>([]);
  const [posts, setPosts] = useState<GeneratedPost[]>([]);
  const [selectedArticleId, setSelectedArticleId] = useState<string>(initialArticle?.id ?? '');
  const [activePost, setActivePost] = useState<GeneratedPost | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Generation controls
  const [langPref, setLangPref] = useState<LanguagePreference>('auto');
  const [tone, setTone] = useState<'editorial' | 'breaking' | 'explainer'>('editorial');
  const [length, setLength] = useState<'concise' | 'standard' | 'detailed'>('standard');
  const [verifyWithSearch, setVerifyWithSearch] = useState<boolean>(true);

  // Editable draft fields
  const [headline, setHeadline] = useState('');
  const [summary, setSummary] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [attribution, setAttribution] = useState('');

  // Action states
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [renderingGraphic, setRenderingGraphic] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const hydrateEditor = (post: GeneratedPost | null) => {
    setActivePost(post);
    if (!post) {
      setHeadline('');
      setSummary('');
      setCaption('');
      setHashtagsText('');
      setAttribution('');
      return;
    }
    setHeadline(post.headline);
    setSummary(post.summary);
    setCaption(post.facebookCaption);
    setHashtagsText(post.hashtags.join(' '));
    setAttribution(post.sourceAttribution);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [newsRes, postsRes] = await Promise.all([
        api.getNews({ dateRange: 'all' }),
        api.getPosts(statusFilter),
      ]);
      setArticles(newsRes.articles);
      setPosts(postsRes.posts);
      setActivePost((prev) => {
        if (prev) {
          const fresh = postsRes.posts.find((p) => p.id === prev.id);
          if (fresh) return fresh;
        }
        return postsRes.posts[0] ?? null;
      });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load studio data.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (activePost) {
      setHeadline(activePost.headline);
      setSummary(activePost.summary);
      setCaption(activePost.facebookCaption);
      setHashtagsText(activePost.hashtags.join(' '));
      setAttribution(activePost.sourceAttribution);
    }
  }, [activePost]);

  useEffect(() => {
    if (initialArticle) {
      setSelectedArticleId(initialArticle.id);
      onClearInitialArticle();
    }
  }, [initialArticle, onClearInitialArticle]);

  const handleGenerate = async (overrideLang?: LanguagePreference, overrideArticleId?: string) => {
    const targetArticleId = overrideArticleId ?? selectedArticleId;
    if (!targetArticleId) {
      setNotice({ type: 'error', text: 'Select a discovered news article first.' });
      return;
    }

    setGenerating(true);
    setNotice(null);
    try {
      const { post } = await api.generatePost({
        articleId: targetArticleId,
        languagePreference: overrideLang ?? langPref,
        tone,
        length,
        verifyWithSearch,
      });
      setPosts((prev) => [post, ...prev]);
      hydrateEditor(post);
      setNotice({
        type: 'success',
        text: `Generated ${post.language === 'ur' ? 'Urdu' : 'English'} editorial post with Gemini.`,
      });
      onDataChanged();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gemini post generation failed.',
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleSave = async (nextReviewStatus?: 'draft' | 'approved' | 'held_for_review') => {
    if (!activePost) return;
    setSaving(true);
    setNotice(null);
    try {
      const hashtags = hashtagsText
        .split(/[\s,]+/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => (t.startsWith('#') ? t : `#${t}`));

      const { post } = await api.updatePost(activePost.id, {
        headline: headline.trim(),
        summary: summary.trim(),
        facebookCaption: caption.trim(),
        hashtags,
        sourceAttribution: attribution.trim(),
        ...(nextReviewStatus ? { reviewStatus: nextReviewStatus } : {}),
      });
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      hydrateEditor(post);
      setNotice({
        type: 'success',
        text: nextReviewStatus === 'approved' ? 'Post approved and saved.' : 'Draft changes saved.',
      });
      onDataChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not save draft.' });
    } finally {
      setSaving(false);
    }
  };

  const handleVerify = async () => {
    if (!activePost) return;
    setVerifying(true);
    setNotice(null);
    try {
      const { post } = await api.verifyPost(activePost.id);
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      hydrateEditor(post);
      setNotice({ type: 'success', text: 'Live web verification updated.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Verification failed.' });
    } finally {
      setVerifying(false);
    }
  };

  const handleRenderServerGraphic = async () => {
    if (!activePost) return;
    setRenderingGraphic(true);
    setNotice(null);
    try {
      const { post, byteSize } = await api.renderPostGraphic(activePost.id, {
        format: activePost.imageFormat || 'landscape',
        template: activePost.imageTemplate || activePost.visualConcept.template,
        outputType: 'jpeg',
      });
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      hydrateEditor(post);
      setNotice({
        type: 'success',
        text: `Editorial JPEG graphic generated and saved (${Math.round(byteSize / 1024)} KB).`,
      });
      onDataChanged();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to render server graphic.',
      });
    } finally {
      setRenderingGraphic(false);
    }
  };

  const handlePublish = async () => {
    if (!activePost) return;
    setPublishing(true);
    setNotice(null);
    try {
      if (activePost.reviewStatus !== 'published' && activePost.reviewStatus !== 'uncertain') {
        const hashtags = hashtagsText
          .split(/[\s,]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => (t.startsWith('#') ? t : `#${t}`));
        await api.updatePost(activePost.id, {
          headline: headline.trim(),
          summary: summary.trim(),
          facebookCaption: caption.trim(),
          hashtags,
          sourceAttribution: attribution.trim(),
        });
      }

      const hasGraphic = Boolean(activePost.imageRefId || activePost.imageDataUrl);
      const res = await api.publishToFacebook(activePost.id, hasGraphic);
      if (res.uncertain) {
        setNotice({
          type: 'error',
          text:
            res.error ||
            'Publishing result was uncertain due to a timeout or server error. Automatic retry was blocked to prevent duplicates — verify on your Facebook Page and resolve in History.',
        });
      } else {
        setNotice({
          type: 'success',
          text: `Published to Facebook. Post ID: ${res.facebookPostId ?? 'confirmed'}`,
        });
      }
      await loadData();
      onDataChanged();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Facebook publishing failed.',
      });
      onDataChanged();
    } finally {
      setPublishing(false);
    }
  };

  const handleDeletePost = async (id: string) => {
    try {
      await api.deletePost(id);
      const remaining = posts.filter((p) => p.id !== id);
      setPosts(remaining);
      if (activePost?.id === id) {
        hydrateEditor(remaining[0] ?? null);
      }
      onDataChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to delete draft.' });
    }
  };

  const handleCopyCaption = async () => {
    const full = [caption.trim(), hashtagsText.trim(), activePost?.originalUrl ?? '']
      .filter(Boolean)
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(full);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setNotice({ type: 'error', text: 'Could not access clipboard in this browser.' });
    }
  };

  const isUrdu = activePost?.language === 'ur';

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
          Gemini writing studio
        </h1>
        <p className="text-sm tp-muted">
          Generate original, factual Facebook news posts in English or Urdu with source attribution and verification checks.
        </p>
      </div>

      {/* Generator Bar */}
      <section className="tp-surface rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-6">
            <label htmlFor="article-select" className="block text-xs tp-muted mb-1.5">
              Source story
            </label>
            <select
              id="article-select"
              value={selectedArticleId}
              onChange={(e) => setSelectedArticleId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[44px]"
            >
              <option value="">Select a discovered news story…</option>
              {articles.map((a) => (
                <option key={a.id} value={a.id}>
                  [{a.category}] {a.source}: {a.title.slice(0, 90)}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="lang-select" className="block text-xs tp-muted mb-1.5">
              Language
            </label>
            <select
              id="lang-select"
              value={langPref}
              onChange={(e) => setLangPref(e.target.value as LanguagePreference)}
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[44px]"
            >
              <option value="auto">Auto (EN / Urdu)</option>
              <option value="en">English</option>
              <option value="ur">Urdu (اردو)</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="tone-select" className="block text-xs tp-muted mb-1.5">
              Editorial style
            </label>
            <select
              id="tone-select"
              value={tone}
              onChange={(e) => setTone(e.target.value as 'editorial' | 'breaking' | 'explainer')}
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[44px]"
            >
              <option value="editorial">Editorial</option>
              <option value="breaking">Breaking wire</option>
              <option value="explainer">Explainer</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label htmlFor="len-select" className="block text-xs tp-muted mb-1.5">
              Length
            </label>
            <select
              id="len-select"
              value={length}
              onChange={(e) => setLength(e.target.value as 'concise' | 'standard' | 'detailed')}
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[44px]"
            >
              <option value="concise">Concise</option>
              <option value="standard">Standard</option>
              <option value="detailed">Detailed</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2.5 text-xs tp-muted cursor-pointer select-none">
            <input
              type="checkbox"
              checked={verifyWithSearch}
              onChange={(e) => setVerifyWithSearch(e.target.checked)}
              className="w-4 h-4 accent-[#D6A64B] rounded"
            />
            Cross-check facts with Google Search before drafting
          </label>

          <button
            type="button"
            onClick={() => handleGenerate()}
            disabled={generating || !selectedArticleId}
            className="tp-btn-gold inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold min-h-[44px] whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Writing with Gemini…
              </>
            ) : (
              <>
                <PenLine className="w-4 h-4" />
                Generate News Post
              </>
            )}
          </button>
        </div>
      </section>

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

      {/* Split Workspace: Saved Drafts Queue + Active Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Drafts Queue */}
        <aside className="lg:col-span-4 tp-surface rounded-xl overflow-hidden">
          <div className="p-4 border-b tp-border space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Generated posts</h2>
              <span className="text-xs font-mono-num tp-muted">{posts.length}</span>
            </div>
            <div className="flex items-center gap-1 p-1 rounded-lg tp-elevated overflow-x-auto">
              {[
                { id: 'all', label: 'All' },
                { id: 'held_for_review', label: 'Review' },
                { id: 'draft', label: 'Drafts' },
                { id: 'approved', label: 'Approved' },
                { id: 'published', label: 'Published' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-[#FFFFFF] dark:bg-[#0B1424] text-[#0B1424] dark:text-[#F8F7F3]'
                      : 'tp-muted hover:text-[#0B1424] dark:hover:text-[#F8F7F3]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="p-5 space-y-3 animate-pulse">
              <div className="h-14 rounded bg-[#17263B]/20 dark:bg-[#17263B]" />
              <div className="h-14 rounded bg-[#17263B]/20 dark:bg-[#17263B]" />
            </div>
          ) : posts.length === 0 ? (
            <div className="p-8 text-center text-xs tp-muted space-y-1.5">
              <p className="font-medium text-sm text-[#0B1424] dark:text-[#F8F7F3]">No drafts yet</p>
              <p>Choose a discovered article above and click Generate News Post.</p>
            </div>
          ) : (
            <ul className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8 max-h-[680px] overflow-y-auto">
              {posts.map((post) => {
                const selected = activePost?.id === post.id;
                return (
                  <li key={post.id}>
                    <button
                      type="button"
                      onClick={() => hydrateEditor(post)}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#EFECE5] dark:bg-[#17263B]'
                          : 'hover:bg-[#EFECE5]/50 dark:hover:bg-[#17263B]/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs tp-muted mb-1">
                        <span>
                          {post.language === 'ur' ? 'Urdu' : 'EN'} ·{' '}
                          <span
                            className={
                              post.reviewStatus === 'published'
                                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                                : post.reviewStatus === 'held_for_review'
                                  ? 'text-amber-700 dark:text-amber-400 font-medium'
                                  : post.reviewStatus === 'approved'
                                    ? 'tp-gold-text font-medium'
                                    : ''
                            }
                          >
                            {post.reviewStatus.replaceAll('_', ' ')}
                          </span>
                        </span>
                        <span className="font-mono-num">{formatRelativeTime(post.updatedAt)}</span>
                      </div>
                      <p
                        className={`text-sm font-medium line-clamp-2 ${
                          post.language === 'ur' ? 'font-urdu text-base' : ''
                        }`}
                      >
                        {post.headline}
                      </p>
                      <p className="text-xs tp-muted mt-1 truncate">
                        {post.sourceName} · {post.imageRefId || post.imageDataUrl ? 'Graphic ready' : 'No graphic yet'}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Active Post Editor */}
        <section className="lg:col-span-8 tp-surface rounded-xl overflow-hidden">
          {!activePost ? (
            <div className="p-12 text-center space-y-2">
              <p className="text-base font-semibold">Select or generate a news post</p>
              <p className="text-sm tp-muted max-w-md mx-auto">
                Your generated headline, summary, Facebook caption, hashtags, and verification notes will appear here for editing and publishing.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#0B1424]/10 dark:divide-[#F8F7F3]/8">
              {/* Top Meta & Language Switch */}
              <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tp-muted">
                    <span className="font-medium text-[#0B1424] dark:text-[#F8F7F3]">
                      {activePost.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activePost.sourceName}</span>
                    <span aria-hidden="true">·</span>
                    <span>{isUrdu ? 'Urdu (اردو)' : 'English'}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        activePost.verificationStatus === 'verified'
                          ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                          : 'text-amber-700 dark:text-amber-400 font-medium'
                      }
                    >
                      {activePost.verificationStatus === 'verified'
                        ? 'Verified'
                        : activePost.verificationStatus === 'developing'
                          ? 'Developing'
                          : 'Needs review'}
                    </span>
                  </div>
                  <p className="text-xs tp-muted">{activePost.languageReason}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={generating}
                    onClick={() => handleGenerate(isUrdu ? 'en' : 'ur', activePost.articleId)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[38px] whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${generating ? 'animate-spin' : ''}`} />
                    Rewrite in {isUrdu ? 'English' : 'Urdu'}
                  </button>
                  <button
                    type="button"
                    onClick={handleVerify}
                    disabled={verifying}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[38px] whitespace-nowrap cursor-pointer"
                  >
                    {verifying ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    Verify facts
                  </button>
                </div>
              </div>

              {/* Editorial Review Warning (if held or flagged) */}
              {(activePost.holdReason || activePost.editorialFlags.length > 0) && (
                <div className="px-5 sm:px-6 py-4 bg-amber-500/10 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-semibold">Editorial review note</p>
                    <p>{activePost.holdReason || activePost.editorialFlags.join(' · ')}</p>
                  </div>
                </div>
              )}

              {/* Form Fields */}
              <div className="p-5 sm:p-6 space-y-5">
                <div>
                  <label htmlFor="post-headline" className="block text-xs tp-muted mb-1.5">
                    Headline
                  </label>
                  <input
                    id="post-headline"
                    type="text"
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    className={`w-full px-3.5 py-2.5 rounded-lg bg-transparent border tp-border focus:border-[#D6A64B] font-semibold ${
                      isUrdu ? 'font-urdu text-lg' : 'text-base'
                    }`}
                  />
                </div>

                <div>
                  <label htmlFor="post-summary" className="block text-xs tp-muted mb-1.5">
                    Newsroom summary
                  </label>
                  <textarea
                    id="post-summary"
                    rows={2}
                    value={summary}
                    onChange={(e) => setSummary(e.target.value)}
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    className={`w-full px-3.5 py-2.5 rounded-lg bg-transparent border tp-border focus:border-[#D6A64B] leading-relaxed ${
                      isUrdu ? 'font-urdu text-base' : 'text-sm'
                    }`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="post-caption" className="text-xs tp-muted">
                      Facebook caption
                    </label>
                    <button
                      type="button"
                      onClick={handleCopyCaption}
                      className="inline-flex items-center gap-1 text-xs tp-gold-text hover:underline cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy full post'}
                    </button>
                  </div>
                  <textarea
                    id="post-caption"
                    rows={6}
                    value={caption}
                    onChange={(e) => setCaption(e.target.value)}
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    className={`w-full px-3.5 py-3 rounded-lg bg-transparent border tp-border focus:border-[#D6A64B] leading-relaxed ${
                      isUrdu ? 'font-urdu text-base' : 'text-sm'
                    }`}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="post-hashtags" className="block text-xs tp-muted mb-1.5">
                      Hashtags
                    </label>
                    <input
                      id="post-hashtags"
                      type="text"
                      value={hashtagsText}
                      onChange={(e) => setHashtagsText(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-transparent border tp-border focus:border-[#D6A64B]"
                    />
                  </div>
                  <div>
                    <label htmlFor="post-attribution" className="block text-xs tp-muted mb-1.5">
                      Source attribution
                    </label>
                    <input
                      id="post-attribution"
                      type="text"
                      value={attribution}
                      onChange={(e) => setAttribution(e.target.value)}
                      dir={isUrdu ? 'rtl' : 'ltr'}
                      className={`w-full px-3.5 py-2.5 rounded-lg bg-transparent border tp-border focus:border-[#D6A64B] ${
                        isUrdu ? 'font-urdu text-sm' : 'text-sm'
                      }`}
                    />
                  </div>
                </div>

                {/* Attached graphic preview if created */}
                {activePost.imageRefId || activePost.imageDataUrl ? (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs tp-muted">
                      <span>Attached news graphic ({activePost.imageFormat})</span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={handleRenderServerGraphic}
                          disabled={renderingGraphic}
                          className="tp-muted hover:tp-gold-text hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {renderingGraphic ? 'Re-rendering…' : 'Auto re-render'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenImageStudio(activePost)}
                          className="tp-gold-text hover:underline cursor-pointer"
                        >
                          Edit in Image Studio
                        </button>
                      </div>
                    </div>
                    <AuthImage
                      assetId={activePost.imageRefId}
                      fallbackDataUrl={activePost.imageDataUrl}
                      alt={activePost.headline}
                      className="w-full max-h-72 object-contain rounded-lg border tp-border bg-[#080F1C]"
                    />
                  </div>
                ) : (
                  <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs tp-muted">
                    <span>No graphic attached yet.</span>
                    <button
                      type="button"
                      onClick={handleRenderServerGraphic}
                      disabled={renderingGraphic}
                      className="inline-flex items-center gap-1.5 tp-gold-text font-medium hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {renderingGraphic && <Loader2 className="w-3 h-3 animate-spin" />}
                      Generate server graphic now
                    </button>
                  </div>
                )}

                {/* Verification & Source Links */}
                <div className="pt-3 border-t tp-border space-y-2">
                  <p className="text-xs font-medium">Verification &amp; original source</p>
                  <p className="text-xs tp-muted leading-relaxed">{activePost.verificationNotes}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    {isSafeExternalUrl(activePost.originalUrl) && (
                      <a
                        href={activePost.originalUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 tp-gold-text hover:underline"
                      >
                        Original: {activePost.sourceName}
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {activePost.groundingSources.map((src, i) =>
                      isSafeExternalUrl(src.url) ? (
                        <a
                          key={i}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 tp-muted hover:tp-gold-text hover:underline truncate max-w-[240px]"
                        >
                          {src.title}
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : null,
                    )}
                  </div>
                </div>
              </div>

              {/* Action Bar */}
              <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleSave()}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[42px] cursor-pointer"
                  >
                    {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Save draft
                  </button>

                  {activePost.reviewStatus !== 'approved' && activePost.reviewStatus !== 'published' && (
                    <button
                      type="button"
                      onClick={() => handleSave('approved')}
                      disabled={saving}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium border border-emerald-500/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 min-h-[42px] cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenImageStudio(activePost)}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-medium border tp-border hover:border-[#D6A64B] hover:tp-gold-text min-h-[42px] cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    {activePost.imageRefId || activePost.imageDataUrl ? 'Edit graphic' : 'Create graphic'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeletePost(activePost.id)}
                    aria-label="Delete draft"
                    className="inline-flex items-center justify-center p-2.5 rounded-lg border tp-border tp-muted hover:text-red-500 hover:border-red-500/40 min-h-[42px] min-w-[42px] cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handlePublish}
                  disabled={
                    publishing ||
                    activePost.reviewStatus === 'published' ||
                    activePost.reviewStatus === 'uncertain'
                  }
                  className="tp-btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold min-h-[42px] whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {publishing ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Publishing…
                    </>
                  ) : activePost.reviewStatus === 'published' ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Published
                    </>
                  ) : activePost.reviewStatus === 'uncertain' ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Verify in History
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      {facebookStatus?.connected ? 'Publish to Facebook' : 'Publish (Not Connected)'}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
