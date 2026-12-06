import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import { api, formatRelativeTime } from '../lib/api';
import type { FacebookStatus } from '../types';

interface FacebookViewProps {
  onStatusChange: (status: FacebookStatus) => void;
}

export function FacebookView({ onStatusChange }: FacebookViewProps) {
  const [status, setStatus] = useState<FacebookStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [copiedUri, setCopiedUri] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const s = await api.getFacebookStatus();
      setStatus(s);
      onStatusChange(s);
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not load Facebook status.' });
    } finally {
      setLoading(false);
    }
  }, [onStatusChange]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin;
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      if (event.data?.type === 'META_OAUTH_SUCCESS') {
        setConnecting(false);
        setNotice({
          type: 'success',
          text: `Facebook connected successfully (${event.data.pageCount ?? 1} Page available).`,
        });
        void loadStatus();
      } else if (event.data?.type === 'META_OAUTH_ERROR') {
        setConnecting(false);
        setNotice({
          type: 'error',
          text: String(event.data.error || 'Facebook authorization did not complete.'),
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [loadStatus]);

  const handleConnect = async () => {
    setConnecting(true);
    setNotice(null);
    try {
      const { url } = await api.getFacebookAuthUrl();
      // Open Meta's authorization URL directly in a popup (required inside AI Studio iframe)
      const popup = window.open(url, 'meta_facebook_oauth', 'width=620,height=740');
      if (!popup) {
        setConnecting(false);
        setNotice({
          type: 'error',
          text: 'Your browser blocked the login popup. Please allow popups for this site and click Connect Facebook again.',
        });
      }
    } catch (err) {
      setConnecting(false);
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start Facebook Login.',
      });
    }
  };

  const handleSelectPage = async (pageId: string) => {
    setNotice(null);
    try {
      const next = await api.selectFacebookPage(pageId);
      setStatus(next);
      onStatusChange(next);
      setNotice({ type: 'success', text: `Active publishing Page set to ${next.selectedPage?.name}.` });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Could not change Page.' });
    }
  };

  const handleDisconnect = async () => {
    setDisconnecting(true);
    setNotice(null);
    try {
      const next = await api.disconnectFacebook();
      setStatus(next);
      onStatusChange(next);
      setNotice({ type: 'success', text: 'Facebook Page disconnected and server tokens cleared.' });
    } catch (err) {
      setNotice({ type: 'error', text: err instanceof Error ? err.message : 'Disconnect failed.' });
    } finally {
      setDisconnecting(false);
    }
  };

  const handleCopy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedUri(label);
      setTimeout(() => setCopiedUri(null), 1800);
    } catch {
      setNotice({ type: 'error', text: 'Could not copy to clipboard.' });
    }
  };

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Facebook publishing
          </h1>
          <p className="text-sm tp-muted">
            Official Meta Graph API ({status?.graphVersion ?? 'v21.0'}) integration for publishing text and image news posts directly to your Facebook Page.
          </p>
        </div>

        <button
          type="button"
          onClick={loadStatus}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[40px] self-start cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Check status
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

      {/* Connection Status Card */}
      <section className="tp-surface rounded-xl p-6 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            {status?.connected && status.selectedPage?.pictureUrl ? (
              <img
                src={status.selectedPage.pictureUrl}
                alt={status.selectedPage.name}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover border tp-border shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-full tp-elevated border tp-border flex items-center justify-center shrink-0">
                <Share2 className="w-6 h-6 tp-gold-text" />
              </div>
            )}

            <div className="space-y-1 min-w-0">
              <p className="text-xs tp-muted">
                Status:{' '}
                <span
                  className={`font-semibold ${
                    status?.connected
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : status?.configured
                        ? 'tp-gold-text'
                        : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {status?.connected
                    ? 'Connected'
                    : status?.configured
                      ? 'Configured · Not Authorized'
                      : 'NOT CONFIGURED'}
                </span>
              </p>
              <h2 className="text-lg font-semibold truncate">
                {status?.connected
                  ? status.selectedPage?.name
                  : 'No Facebook Page connected'}
              </h2>
              <p className="text-xs tp-muted">
                {status?.connected
                  ? `Page ID: ${status.selectedPage?.id}${status.connectedAt ? ` · Linked ${formatRelativeTime(status.connectedAt)}` : ''}`
                  : status?.configured
                    ? 'Click Connect Facebook to authorize Page publishing access.'
                    : `Waiting for server secrets: ${status?.missingEnvVars.join(', ') || 'META_APP_ID, META_APP_SECRET'}`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {status?.connected ? (
              <button
                type="button"
                onClick={handleDisconnect}
                disabled={disconnecting}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border border-red-500/40 text-red-700 dark:text-red-400 hover:bg-red-500/10 min-h-[44px] cursor-pointer"
              >
                {disconnecting ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogOut className="w-4 h-4" />}
                Disconnect
              </button>
            ) : (
              <button
                type="button"
                onClick={handleConnect}
                disabled={connecting || !status?.configured || !status?.encryptionConfigured}
                className="tp-btn-gold inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold min-h-[46px] whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {connecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Waiting for Meta…
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4" />
                    Connect Facebook
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Page Switcher (if multiple managed pages) */}
        {status?.connected && status.availablePages.length > 1 && (
          <div className="pt-4 border-t tp-border space-y-2">
            <label htmlFor="fb-page-select" className="block text-xs tp-muted">
              Switch target Facebook Page
            </label>
            <select
              id="fb-page-select"
              value={status.selectedPage?.id ?? ''}
              onChange={(e) => handleSelectPage(e.target.value)}
              className="w-full sm:w-80 px-3.5 py-2.5 rounded-lg text-sm bg-[#FFFFFF] dark:bg-[#101C30] border tp-border min-h-[42px]"
            >
              {status.availablePages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} {p.category ? `(${p.category})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Publishing Status Summary */}
        <div className="pt-5 border-t tp-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div>
            <p className="text-xs tp-muted">Publishing status</p>
            <p className="font-medium mt-0.5">
              {status?.lastPublishResult === 'success'
                ? 'Operational'
                : status?.lastPublishResult === 'uncertain'
                  ? 'Verify last attempt'
                  : status?.lastPublishResult === 'failed'
                    ? 'Last attempt failed'
                    : status?.connected
                      ? 'Ready to publish'
                      : 'Waiting for authorization'}
            </p>
          </div>
          <div>
            <p className="text-xs tp-muted">Token encryption</p>
            <p
              className={`font-medium mt-0.5 ${
                status?.encryptionConfigured
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {status?.encryptionConfigured ? 'AES-256-GCM active' : 'Key missing'}
            </p>
          </div>
          <div>
            <p className="text-xs tp-muted">Login for Business</p>
            <p className="font-medium mt-0.5">
              {status?.loginConfigIdConfigured ? 'Config ID enabled' : 'Standard OAuth scopes'}
            </p>
          </div>
          <div>
            <p className="text-xs tp-muted">Last successful publish</p>
            <p className="font-mono-num font-medium mt-0.5">
              {status?.lastPublishAt ? new Date(status.lastPublishAt).toLocaleString() : 'Never'}
            </p>
          </div>
        </div>

        {status?.lastPublishError && (
          <p className="text-xs text-red-700 dark:text-red-400 pt-2 border-t tp-border">
            Last error: {status.lastPublishError}
          </p>
        )}
      </section>

      {/* Beginner-Friendly Setup Guide */}
      <section className="tp-surface rounded-xl p-6 sm:p-7 space-y-5">
        <div className="space-y-1">
          <h2 className="text-base font-semibold">How to connect your Facebook Page (Beginner guide)</h2>
          <p className="text-xs tp-muted">
            TrendPulse AI never stores fake credentials or exposes tokens in your browser. Follow these four steps when you are ready to go live:
          </p>
        </div>

        <ol className="space-y-4 text-sm leading-relaxed">
          <li className="space-y-1">
            <p className="font-medium">
              1. Create a Meta Developer app
            </p>
            <p className="text-xs tp-muted">
              Open the{' '}
              <a
                href="https://developers.facebook.com/apps/"
                target="_blank"
                rel="noopener noreferrer"
                className="tp-gold-text hover:underline inline-flex items-center gap-1"
              >
                Meta for Developers dashboard
                <ExternalLink className="w-3 h-3" />
              </a>
              , create a Business app, and add the <span className="font-medium">Facebook Login for Business</span> product.
            </p>
          </li>

          <li className="space-y-2">
            <p className="font-medium">
              2. Add these exact Valid OAuth Redirect URIs in Facebook Login settings
            </p>
            <div className="space-y-2">
              {status?.redirectUri && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg tp-elevated border tp-border">
                  <div className="min-w-0">
                    <span className="block text-[11px] tp-muted">Development redirect URI</span>
                    <code className="text-xs font-mono-num break-all">{status.redirectUri}</code>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(status.redirectUri, 'dev')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium tp-gold-text hover:underline shrink-0 cursor-pointer"
                  >
                    {copiedUri === 'dev' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUri === 'dev' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
              {status?.sharedRedirectUri && (
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg tp-elevated border tp-border">
                  <div className="min-w-0">
                    <span className="block text-[11px] tp-muted">Shared / deployed redirect URI</span>
                    <code className="text-xs font-mono-num break-all">{status.sharedRedirectUri}</code>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopy(status.sharedRedirectUri!, 'shared')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium tp-gold-text hover:underline shrink-0 cursor-pointer"
                  >
                    {copiedUri === 'shared' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUri === 'shared' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>
          </li>

          <li className="space-y-1">
            <p className="font-medium">
              3. Add your secrets in AI Studio Secrets
            </p>
            <p className="text-xs tp-muted">
              In Google AI Studio, open <span className="font-medium">Settings → Secrets</span> and add{' '}
              <code className="font-mono-num">META_APP_ID</code>,{' '}
              <code className="font-mono-num">META_APP_SECRET</code>, and{' '}
              <code className="font-mono-num">TOKEN_ENCRYPTION_KEY</code> (a random 64-character hex key or strong 32+ character secret used to encrypt Page tokens with AES-256-GCM). Optionally add{' '}
              <code className="font-mono-num">META_LOGIN_CONFIG_ID</code> if you created a Facebook Login for Business configuration ID.
            </p>
          </li>

          <li className="space-y-1">
            <p className="font-medium">
              4. Click Connect Facebook above and approve permissions
            </p>
            <p className="text-xs tp-muted">
              Requested permissions: <code className="font-mono-num">pages_show_list</code>,{' '}
              <code className="font-mono-num">pages_read_engagement</code>, and{' '}
              <code className="font-mono-num">pages_manage_posts</code>.
            </p>
          </li>
        </ol>

        <div className="pt-4 border-t tp-border flex items-start gap-2.5 text-xs tp-muted">
          <ShieldCheck className="w-4 h-4 tp-gold-text shrink-0 mt-0.5" />
          <p>
            Single-use OAuth CSRF state validation is enforced on every login attempt and bound to your verified owner session. Page access tokens are encrypted server-side with AES-256-GCM before being saved in Firestore, never logged, and never sent to the browser.
          </p>
        </div>
      </section>
    </div>
  );
}
