/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Compass,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Menu,
  Moon,
  PenLine,
  Settings,
  Share2,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { api } from './lib/api';
import { auth, signInOwnerWithGoogle, signOutOwner } from './lib/firebase';
import type {
  AppSettings,
  DashboardSummary,
  DiscoveredArticle,
  FacebookStatus,
  GeneratedPost,
  NavSection,
} from './types';
import { AutomationView } from './components/AutomationView';
import { DashboardView } from './components/DashboardView';
import { DiscoveryView } from './components/DiscoveryView';
import { FacebookView } from './components/FacebookView';
import { HistoryView } from './components/HistoryView';
import { ImageStudioView } from './components/ImageStudioView';
import { SettingsView } from './components/SettingsView';
import { WritingStudioView } from './components/WritingStudioView';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'discovery', label: 'News Discovery', icon: Compass },
  { id: 'writing', label: 'Writing Studio', icon: PenLine },
  { id: 'images', label: 'Image Studio', icon: ImageIcon },
  { id: 'facebook', label: 'Facebook Page', icon: Share2 },
  { id: 'automation', label: 'Automation', icon: SlidersHorizontal },
  { id: 'history', label: 'History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [ownerVerified, setOwnerVerified] = useState(false);
  const [ownerProfile, setOwnerProfile] = useState<{
    uid: string;
    email: string;
    uidLockedByEnv: boolean;
  } | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [brandName, setBrandName] = useState('TrendPulse AI');

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [runningQueue, setRunningQueue] = useState(false);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const [facebookStatus, setFacebookStatus] = useState<FacebookStatus | null>(null);

  // Cross-view handoff state
  const [articleForWriting, setArticleForWriting] = useState<DiscoveredArticle | null>(null);
  const [postForImage, setPostForImage] = useState<GeneratedPost | null>(null);

  const applyThemeClass = useCallback((next: 'dark' | 'light') => {
    setTheme(next);
    const root = document.documentElement;
    if (next === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, []);

  // Ensure default dark theme is applied on initial boot
  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  // Firebase Auth listener + server-side owner verification
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthError(null);
      if (!user) {
        setOwnerVerified(false);
        setOwnerProfile(null);
        setDashboard(null);
        setAuthChecked(true);
        return;
      }

      try {
        const me = await api.getMe();
        setOwnerProfile(me);
        setOwnerVerified(true);
      } catch (err) {
        setOwnerVerified(false);
        setOwnerProfile(null);
        setAuthError(
          err instanceof Error
            ? err.message
            : 'This account is not authorized to access TrendPulse AI.',
        );
      } finally {
        setAuthChecked(true);
      }
    });
    return () => unsub();
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!ownerVerified) return;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const data = await api.getDashboard();
      setDashboard(data);
      setFacebookStatus(data.facebook);
    } catch (err) {
      setDashboardError(err instanceof Error ? err.message : 'Unable to reach TrendPulse AI server.');
    } finally {
      setDashboardLoading(false);
    }
  }, [ownerVerified]);

  useEffect(() => {
    if (!ownerVerified) return;
    void loadDashboard();
    void api
      .getSettings()
      .then((s) => {
        applyThemeClass(s.theme);
        if (s.brandName) setBrandName(s.brandName);
      })
      .catch(() => {
        applyThemeClass('dark');
      });
  }, [ownerVerified, loadDashboard, applyThemeClass]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInOwnerWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutOwner();
    } catch {
      // ignore
    }
  };

  const handleThemeToggle = async (next: 'dark' | 'light') => {
    applyThemeClass(next);
    try {
      await api.updateSettings({ theme: next });
    } catch {
      // keep UI responsive even if save request fails transiently
    }
  };

  const handleQuickDiscover = async () => {
    setDiscovering(true);
    setDashboardError(null);
    setQueueNotice(null);
    try {
      await api.discoverNews({ maxAgeHours: 72 });
      await loadDashboard();
    } catch (err) {
      setDashboardError(
        err instanceof Error
          ? err.message
          : 'Live news discovery failed. No fake stories were generated.',
      );
    } finally {
      setDiscovering(false);
    }
  };

  const handleRunQueueNow = async () => {
    setRunningQueue(true);
    setDashboardError(null);
    setQueueNotice(null);
    try {
      const report = await api.runAutomationOnce({ includeDiscovery: false });
      setQueueNotice(report.summary);
      await loadDashboard();
    } catch (err) {
      setDashboardError(
        err instanceof Error ? err.message : 'Publishing queue cycle failed.',
      );
    } finally {
      setRunningQueue(false);
    }
  };

  const handleNavigate = (next: NavSection) => {
    setSection(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleWriteFromArticle = (article: DiscoveredArticle) => {
    setArticleForWriting(article);
    handleNavigate('writing');
  };

  const handleOpenImageStudio = (post: GeneratedPost) => {
    setPostForImage(post);
    handleNavigate('images');
  };

  const handleSettingsUpdated = (s: AppSettings) => {
    applyThemeClass(s.theme);
    if (s.brandName) setBrandName(s.brandName);
  };

  // ---------- Auth Gate Screens ----------
  if (!authChecked) {
    return (
      <div className="min-h-screen tp-canvas flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-6 h-6 animate-spin tp-gold-text" />
          <p className="text-xs tp-muted">Verifying session…</p>
        </div>
      </div>
    );
  }

  if (!authUser || !ownerVerified) {
    const isUnauthorized = Boolean(authUser && !ownerVerified);
    return (
      <div className="min-h-screen tp-canvas flex items-center justify-center p-6">
        <div className="tp-surface rounded-xl p-8 sm:p-10 max-w-md w-full space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 rounded-xl tp-elevated border tp-border mx-auto flex items-center justify-center mb-3">
              {isUnauthorized ? (
                <ShieldAlert className="w-5 h-5 text-red-500" />
              ) : (
                <Lock className="w-5 h-5 tp-gold-text" />
              )}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
              TrendPulse <span className="tp-gold-text">AI</span>
            </h1>
            <p className="text-xs tp-gold-text font-medium tracking-wide">
              Owner-Protected Editorial Desk
            </p>
          </div>

          {isUnauthorized ? (
            <div className="space-y-4 text-center">
              <div
                role="alert"
                className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300 leading-relaxed"
              >
                <p className="font-semibold mb-1">Access denied</p>
                <p>
                  Signed in as <span className="font-mono-num">{authUser?.email}</span>.{' '}
                  {authError || 'Only the authorized application owner can access this dashboard.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg text-sm font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[46px] cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sign out and switch account
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-sm tp-muted text-center leading-relaxed">
                Sign in with your authorized Google account to access news discovery, Gemini writing studio, encrypted Facebook publishing, and Firestore history.
              </p>

              {authError && (
                <div
                  role="alert"
                  className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
                >
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={handleSignIn}
                disabled={signingIn}
                className="tp-btn-gold w-full inline-flex items-center justify-center gap-2.5 px-5 py-3.5 rounded-lg text-sm font-semibold min-h-[48px] cursor-pointer disabled:opacity-60"
              >
                {signingIn ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in…
                  </>
                ) : (
                  'Sign in with Google'
                )}
              </button>

              <p className="text-[11px] tp-muted text-center leading-relaxed">
                Every server API route verifies your Firebase ID token and owner identity before returning data or publishing to Facebook.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  const activeNav = NAV_ITEMS.find((item) => item.id === section) ?? NAV_ITEMS[0];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      {/* Brand Wordmark */}
      <div className="h-16 px-6 flex items-center justify-between border-b tp-border shrink-0">
        <button
          type="button"
          onClick={() => handleNavigate('dashboard')}
          className="font-display text-lg font-semibold tracking-tight whitespace-nowrap text-left cursor-pointer"
        >
          TrendPulse <span className="tp-gold-text">AI</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 -mr-2 rounded-lg tp-muted hover:text-[#0B1424] dark:hover:text-[#F8F7F3] cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Navigation Links */}
      <nav aria-label="Primary navigation" className="flex-1 px-3 py-5 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm transition-colors min-h-[44px] whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-[#EFECE5] dark:bg-[#17263B] text-[#0B1424] dark:text-[#F8F7F3] font-semibold'
                  : 'tp-muted hover:bg-[#EFECE5]/60 dark:hover:bg-[#17263B]/60 hover:text-[#0B1424] dark:hover:text-[#F8F7F3] font-medium'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'tp-gold-text' : ''}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'automation' && (dashboard?.stats.heldForReview ?? 0) > 0 && (
                <span className="font-mono-num text-xs text-amber-700 dark:text-amber-400">
                  {dashboard?.stats.heldForReview}
                </span>
              )}
              {item.id === 'history' && (dashboard?.stats.publishedUncertain ?? 0) > 0 && (
                <span className="font-mono-num text-xs text-amber-700 dark:text-amber-400">
                  {dashboard?.stats.publishedUncertain}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Quiet Footer Utilities */}
      <div className="p-4 border-t tp-border space-y-2.5 shrink-0">
        <div className="px-2 text-xs tp-muted flex items-center justify-between">
          <span>Facebook</span>
          <span
            className={
              facebookStatus?.connected
                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                : 'tp-muted'
            }
          >
            {facebookStatus?.connected ? 'Connected' : 'Not connected'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => handleThemeToggle(theme === 'dark' ? 'light' : 'dark')}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border tp-border hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[38px] cursor-pointer"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          Switch to {theme === 'dark' ? 'Light' : 'Dark'} theme
        </button>

        <div className="pt-2 border-t tp-border flex items-center justify-between gap-2 px-1">
          <span className="text-[11px] tp-muted truncate" title={ownerProfile?.email ?? authUser.email ?? ''}>
            {ownerProfile?.email ?? authUser.email}
          </span>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Sign out"
            title="Sign out"
            className="p-1.5 rounded-lg tp-muted hover:text-red-500 hover:bg-red-500/10 shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen tp-canvas flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#FFFFFF] dark:bg-[#101C30] border-r tp-border sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={() => setMobileMenuOpen(false)}
              className="fixed inset-0 bg-black/60"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-72 max-w-[85vw] bg-[#FFFFFF] dark:bg-[#101C30] border-r tp-border h-full z-10"
            >
              {renderSidebarContent()}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact single-row Top Bar */}
        <header className="h-14 sm:h-16 px-4 sm:px-8 border-b tp-border bg-[#F8F7F3]/90 dark:bg-[#0B1424]/90 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 rounded-lg hover:bg-[#EFECE5] dark:hover:bg-[#17263B] min-h-[40px] min-w-[40px] inline-flex items-center justify-center cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-xs sm:text-sm tp-muted truncate whitespace-nowrap">
              <span className="hidden sm:inline">TrendPulse AI</span>
              <span className="hidden sm:inline mx-2" aria-hidden="true">/</span>
              <span className="font-medium text-[#0B1424] dark:text-[#F8F7F3]">
                {activeNav.label}
              </span>
            </span>
          </div>

          {section !== 'dashboard' && (
            <button
              type="button"
              onClick={() => handleNavigate('discovery')}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold tp-btn-gold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Discover News
            </button>
          )}
        </header>

        <main className="flex-1 px-4 sm:px-8 py-6 sm:py-8 max-w-[1360px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={section}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {section === 'dashboard' && (
                <DashboardView
                  data={dashboard}
                  loading={dashboardLoading}
                  discovering={discovering}
                  runningQueue={runningQueue}
                  queueNotice={queueNotice}
                  error={dashboardError}
                  onDiscover={handleQuickDiscover}
                  onRunQueueNow={handleRunQueueNow}
                  onRefresh={loadDashboard}
                  onNavigate={handleNavigate}
                  onWriteFromArticle={handleWriteFromArticle}
                />
              )}

              {section === 'discovery' && (
                <DiscoveryView
                  onWriteFromArticle={handleWriteFromArticle}
                  onDataChanged={loadDashboard}
                />
              )}

              {section === 'writing' && (
                <WritingStudioView
                  initialArticle={articleForWriting}
                  facebookStatus={facebookStatus}
                  onOpenImageStudio={handleOpenImageStudio}
                  onDataChanged={loadDashboard}
                  onClearInitialArticle={() => setArticleForWriting(null)}
                />
              )}

              {section === 'images' && (
                <ImageStudioView
                  initialPost={postForImage}
                  brandName={brandName}
                  onDataChanged={loadDashboard}
                  onClearInitialPost={() => setPostForImage(null)}
                />
              )}

              {section === 'facebook' && (
                <FacebookView onStatusChange={setFacebookStatus} />
              )}

              {section === 'automation' && (
                <AutomationView
                  facebookStatus={facebookStatus}
                  onDataChanged={loadDashboard}
                />
              )}

              {section === 'history' && <HistoryView onDataChanged={loadDashboard} />}

              {section === 'settings' && (
                <SettingsView
                  theme={theme}
                  owner={ownerProfile}
                  onThemeChange={handleThemeToggle}
                  onSettingsUpdated={handleSettingsUpdated}
                  onNavigate={handleNavigate}
                  onDataChanged={loadDashboard}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  );
}
