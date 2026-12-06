import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  Loader2,
  RefreshCw,
  Save,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import { renderEditorialGraphic } from '../lib/graphicRenderer';
import type {
  GeneratedPost,
  GraphicFormat,
  GraphicTemplate,
  VisualConcept,
} from '../types';

interface ImageStudioViewProps {
  initialPost: GeneratedPost | null;
  brandName: string;
  onDataChanged: () => void;
  onClearInitialPost: () => void;
}

const TEMPLATES: Array<{ id: GraphicTemplate; label: string }> = [
  { id: 'broadsheet', label: 'Broadsheet' },
  { id: 'breaking', label: 'Breaking' },
  { id: 'masthead', label: 'Masthead' },
  { id: 'split', label: 'Split Frame' },
  { id: 'minimal', label: 'Minimal' },
];

const FORMATS: Array<{ id: GraphicFormat; label: string; size: string }> = [
  { id: 'landscape', label: 'Facebook Feed', size: '1200×630' },
  { id: 'square', label: 'Square', size: '1080×1080' },
  { id: 'portrait', label: 'Portrait', size: '1080×1350' },
];

const ACCENTS: Array<{ id: VisualConcept['accentStyle']; label: string; hex: string }> = [
  { id: 'gold', label: 'Gold', hex: '#D6A64B' },
  { id: 'crimson', label: 'Crimson', hex: '#C94A4A' },
  { id: 'emerald', label: 'Emerald', hex: '#3B9E7B' },
  { id: 'slate', label: 'Slate', hex: '#9BA8BA' },
];

const MOOD_SWATCHES = ['#0B1424', '#101C30', '#0F2227', '#1C1526', '#231319', '#141B22'];

const MOTIFS: Array<{ id: VisualConcept['motif']; label: string }> = [
  { id: 'globe', label: 'Globe' },
  { id: 'chart', label: 'Market Chart' },
  { id: 'circuit', label: 'Tech Grid' },
  { id: 'scale', label: 'Compass' },
  { id: 'broadcast', label: 'Broadcast' },
];

export function ImageStudioView({
  initialPost,
  brandName,
  onDataChanged,
  onClearInitialPost,
}: ImageStudioViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [posts, setPosts] = useState<GeneratedPost[]>([]);
  const [selectedPost, setSelectedPost] = useState<GeneratedPost | null>(initialPost);
  const [concept, setConcept] = useState<VisualConcept>({
    kicker: 'World Affairs',
    graphicHeadline: 'Select a generated post to design its editorial news graphic',
    subline: 'Supports crisp English and Urdu RTL typography',
    template: 'broadsheet',
    moodColor: '#0B1424',
    accentStyle: 'gold',
    motif: 'globe',
  });
  const [format, setFormat] = useState<GraphicFormat>('landscape');
  const [template, setTemplate] = useState<GraphicTemplate>('broadsheet');
  const [backdropImg, setBackdropImg] = useState<HTMLImageElement | null>(null);
  const [backdropName, setBackdropName] = useState<string | null>(null);
  const [directionHint, setDirectionHint] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string>('');

  const [loading, setLoading] = useState(true);
  const [regenerating, setRegenerating] = useState(false);
  const [serverRendering, setServerRendering] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const applyPost = useCallback((post: GeneratedPost | null) => {
    setSelectedPost(post);
    if (!post) return;
    setConcept(post.visualConcept);
    setFormat(post.imageFormat || 'landscape');
    setTemplate(post.imageTemplate || post.visualConcept.template || 'broadsheet');
  }, []);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getPosts();
        setPosts(res.posts);
        if (initialPost) {
          const found = res.posts.find((p) => p.id === initialPost.id) ?? initialPost;
          applyPost(found);
          onClearInitialPost();
        } else if (res.posts.length > 0) {
          applyPost(res.posts[0]);
        }
      } catch (err) {
        setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load posts.' });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [initialPost, applyPost, onClearInitialPost]);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dateLabel = selectedPost
      ? new Date(selectedPost.createdAt).toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });

    const dataUrl = renderEditorialGraphic(canvas, {
      brandName: brandName || 'TrendPulse AI',
      concept,
      sourceName: selectedPost?.sourceName || 'Verified News Desk',
      publishedLabel: dateLabel,
      language: selectedPost?.language || 'en',
      format,
      template,
      backdropImage: backdropImg,
    });
    setPreviewUrl(dataUrl);
  }, [brandName, concept, selectedPost, format, template, backdropImg]);

  useEffect(() => {
    let active = true;
    const renderAfterFonts = async () => {
      if (document.fonts?.ready) {
        try {
          await document.fonts.ready;
        } catch {
          // ignore
        }
      }
      if (active) redraw();
    };
    void renderAfterFonts();
    return () => {
      active = false;
    };
  }, [redraw]);

  const handleUploadBackdrop = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setNotice({ type: 'error', text: 'Please select a PNG, JPEG, or WebP image.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setBackdropImg(img);
        setBackdropName(file.name);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleRegenerateConcept = async () => {
    if (!selectedPost) return;
    setRegenerating(true);
    setNotice(null);
    try {
      const { post } = await api.regenerateVisual(selectedPost.id, directionHint.trim() || undefined);
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      applyPost(post);
      setNotice({ type: 'success', text: 'Fresh editorial art direction generated with Gemini.' });
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to regenerate visual concept.',
      });
    } finally {
      setRegenerating(false);
    }
  };

  const handleSaveToPost = async () => {
    if (!selectedPost || !previewUrl) return;
    setSaving(true);
    setNotice(null);
    try {
      const { post } = await api.updatePost(selectedPost.id, {
        imageDataUrl: previewUrl,
        imageFormat: format,
        imageTemplate: template,
        visualConcept: { ...concept, template },
      });
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      setSelectedPost(post);
      setNotice({
        type: 'success',
        text: 'Graphic compressed and saved to persistent Firestore media storage.',
      });
      onDataChanged();
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not save graphic.' });
    } finally {
      setSaving(false);
    }
  };

  const handleServerRender = async () => {
    if (!selectedPost) return;
    setServerRendering(true);
    setNotice(null);
    try {
      await api.updatePost(selectedPost.id, {
        visualConcept: { ...concept, template },
        imageFormat: format,
        imageTemplate: template,
      });
      const { post, byteSize } = await api.renderPostGraphic(selectedPost.id, {
        format,
        template,
        outputType: 'jpeg',
      });
      setPosts((prev) => prev.map((p) => (p.id === post.id ? post : p)));
      setSelectedPost(post);
      setNotice({
        type: 'success',
        text: `Server-side JPEG rendered (${Math.round(byteSize / 1024)} KB) — same pipeline used for automatic Facebook posts.`,
      });
      onDataChanged();
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Server rendering failed.',
      });
    } finally {
      setServerRendering(false);
    }
  };

  const handleDownload = () => {
    if (!previewUrl) return;
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = `trendpulse-graphic-${selectedPost?.id ?? 'preview'}-${format}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const isUrdu = selectedPost?.language === 'ur';

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            AI news image studio
          </h1>
          <p className="text-sm tp-muted">
            Create publication-ready English and Urdu Facebook graphics with consistent editorial branding — no unlicensed stock photos or misleading imagery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            disabled={!previewUrl}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[42px] cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Download PNG
          </button>
          <button
            type="button"
            onClick={handleServerRender}
            disabled={serverRendering || !selectedPost}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border tp-border hover:border-[#D6A64B] hover:tp-gold-text min-h-[42px] cursor-pointer disabled:opacity-50"
          >
            {serverRendering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            Server render JPEG
          </button>
          <button
            type="button"
            onClick={handleSaveToPost}
            disabled={saving || !selectedPost || !previewUrl}
            className="tp-btn-gold inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold min-h-[42px] cursor-pointer disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save graphic to post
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Canvas Preview */}
        <section className="lg:col-span-7 tp-surface rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium">
              Live preview · {FORMATS.find((f) => f.id === format)?.size} px ·{' '}
              {isUrdu ? 'Urdu RTL' : 'English LTR'}
            </span>
            <div className="flex items-center gap-1 p-1 rounded-lg tp-elevated">
              {FORMATS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFormat(f.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    format === f.id
                      ? 'bg-[#FFFFFF] dark:bg-[#0B1424] text-[#0B1424] dark:text-[#F8F7F3]'
                      : 'tp-muted'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg overflow-hidden border tp-border bg-[#070D18] flex items-center justify-center p-2">
            <canvas
              ref={canvasRef}
              className="max-w-full h-auto max-h-[540px] rounded"
            />
          </div>

          <p className="text-xs tp-muted">
            Compressed to high-clarity JPEG and stored in Firestore media storage so images survive server restarts.
            {selectedPost?.imageRefId || selectedPost?.imageDataUrl ? ' This post already has a saved graphic attached.' : ''}
          </p>
        </section>

        {/* Controls Panel */}
        <aside className="lg:col-span-5 tp-surface rounded-xl p-5 space-y-5">
          <div>
            <label htmlFor="img-post-select" className="block text-xs tp-muted mb-1.5">
              Generated post
            </label>
            <select
              id="img-post-select"
              disabled={loading || posts.length === 0}
              value={selectedPost?.id ?? ''}
              onChange={(e) => {
                const found = posts.find((p) => p.id === e.target.value) ?? null;
                applyPost(found);
              }}
              className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              {posts.length === 0 ? (
                <option value="">Generate a post in Writing Studio first</option>
              ) : (
                posts.map((p) => (
                  <option key={p.id} value={p.id}>
                    [{p.language.toUpperCase()}] {p.headline.slice(0, 72)}
                  </option>
                ))
              )}
            </select>
          </div>

          {/* Gemini Art Direction Regenerate */}
          <div className="space-y-2 pb-4 border-b tp-border">
            <label htmlFor="art-hint" className="block text-xs tp-muted">
              Gemini art direction (optional note)
            </label>
            <div className="flex gap-2">
              <input
                id="art-hint"
                type="text"
                value={directionHint}
                onChange={(e) => setDirectionHint(e.target.value)}
                placeholder="e.g. More urgent breaking headline"
                className="flex-1 px-3 py-2 rounded-lg text-xs bg-transparent border tp-border min-h-[40px]"
              />
              <button
                type="button"
                onClick={handleRegenerateConcept}
                disabled={regenerating || !selectedPost}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border tp-border hover:border-[#D6A64B] hover:tp-gold-text min-h-[40px] whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                {regenerating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                Regenerate
              </button>
            </div>
          </div>

          {/* Layout Template */}
          <div className="space-y-2">
            <span className="block text-xs tp-muted">Editorial template</span>
            <div className="flex flex-wrap gap-1.5">
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTemplate(t.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                    template === t.id
                      ? 'bg-[#D6A64B] text-[#0B1424] border-[#D6A64B]'
                      : 'tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Graphic Text Fields */}
          <div className="space-y-3">
            <div>
              <label htmlFor="gfx-kicker" className="block text-xs tp-muted mb-1">
                Category kicker
              </label>
              <input
                id="gfx-kicker"
                type="text"
                value={concept.kicker}
                onChange={(e) => setConcept((c) => ({ ...c, kicker: e.target.value }))}
                dir={isUrdu ? 'rtl' : 'ltr'}
                className={`w-full px-3 py-2 rounded-lg text-sm bg-transparent border tp-border ${
                  isUrdu ? 'font-urdu' : ''
                }`}
              />
            </div>

            <div>
              <label htmlFor="gfx-headline" className="block text-xs tp-muted mb-1">
                Graphic headline
              </label>
              <textarea
                id="gfx-headline"
                rows={2}
                value={concept.graphicHeadline}
                onChange={(e) => setConcept((c) => ({ ...c, graphicHeadline: e.target.value }))}
                dir={isUrdu ? 'rtl' : 'ltr'}
                className={`w-full px-3 py-2 rounded-lg text-sm bg-transparent border tp-border ${
                  isUrdu ? 'font-urdu text-base' : ''
                }`}
              />
            </div>

            <div>
              <label htmlFor="gfx-subline" className="block text-xs tp-muted mb-1">
                Subline
              </label>
              <input
                id="gfx-subline"
                type="text"
                value={concept.subline}
                onChange={(e) => setConcept((c) => ({ ...c, subline: e.target.value }))}
                dir={isUrdu ? 'rtl' : 'ltr'}
                className={`w-full px-3 py-2 rounded-lg text-sm bg-transparent border tp-border ${
                  isUrdu ? 'font-urdu' : ''
                }`}
              />
            </div>
          </div>

          {/* Accent & Mood Colors */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <span className="block text-xs tp-muted">Accent rule</span>
              <div className="flex items-center gap-2">
                {ACCENTS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-label={a.label}
                    onClick={() => setConcept((c) => ({ ...c, accentStyle: a.id }))}
                    className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                      concept.accentStyle === a.id
                        ? 'scale-110 border-[#F8F7F3] dark:border-[#F8F7F3] ring-2 ring-[#D6A64B]'
                        : 'border-transparent'
                    }`}
                    style={{ backgroundColor: a.hex }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs tp-muted">Canvas tone</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {MOOD_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Background tone ${hex}`}
                    onClick={() => setConcept((c) => ({ ...c, moodColor: hex }))}
                    className={`w-6 h-6 rounded border cursor-pointer ${
                      concept.moodColor.toLowerCase() === hex.toLowerCase()
                        ? 'border-[#D6A64B] ring-1 ring-[#D6A64B]'
                        : 'border-white/20'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Geometric Motif */}
          <div className="space-y-2">
            <span className="block text-xs tp-muted">Editorial motif</span>
            <div className="flex flex-wrap gap-1.5">
              {MOTIFS.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setConcept((c) => ({ ...c, motif: m.id }))}
                  className={`px-2.5 py-1.5 rounded-lg text-xs border transition-colors cursor-pointer ${
                    concept.motif === m.id
                      ? 'bg-[#EFECE5] dark:bg-[#17263B] border-[#D6A64B] font-medium'
                      : 'tp-border tp-muted'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Licensed Photo Backdrop */}
          <div className="space-y-2 pt-3 border-t tp-border">
            <span className="block text-xs tp-muted">Optional licensed photo backdrop</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleUploadBackdrop}
              className="hidden"
            />
            {backdropName ? (
              <div className="flex items-center justify-between gap-2 text-xs tp-elevated px-3 py-2 rounded-lg">
                <span className="truncate">{backdropName}</span>
                <button
                  type="button"
                  onClick={() => {
                    setBackdropImg(null);
                    setBackdropName(null);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  aria-label="Remove backdrop image"
                  className="tp-muted hover:text-red-500 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-xs font-medium border border-dashed tp-border hover:border-[#D6A64B] min-h-[42px] cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload own photo (adds dark contrast scrim)
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
