export const NEWS_CATEGORIES = [
  'Breaking News',
  'Pakistan',
  'International',
  'Politics',
  'Business and Economy',
  'Technology and AI',
  'Science',
  'Education',
  'Sports',
  'Health',
  'Environment',
  'World Affairs',
  'Entertainment',
] as const;

export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

export type ContentLanguage = 'en' | 'ur';
export type LanguagePreference = 'auto' | 'en' | 'ur';
export type VerificationStatus = 'verified' | 'developing' | 'needs_review';
export type GraphicTemplate = 'broadsheet' | 'breaking' | 'masthead' | 'split' | 'minimal';
export type GraphicFormat = 'landscape' | 'square' | 'portrait';
export type ImageStorageType = 'none' | 'firestore_media' | 'firebase_storage';

export interface CorroboratingSource {
  source: string;
  title: string;
  url: string;
  publishedAt: string;
}

export interface DiscoveredArticle {
  id: string;
  title: string;
  summary: string;
  url: string;
  source: string;
  category: string;
  country: string;
  language: 'en' | 'ur';
  publishedAt: string;
  discoveredAt: string;
  isTrending: boolean;
  trendingReason: string;
  corroborationCount: number;
  corroboratingSources: CorroboratingSource[];
  status: 'new' | 'drafted' | 'published' | 'held' | 'ignored';
  urlHash: string;
  titleFingerprint: string;
}

export interface VisualConcept {
  kicker: string;
  graphicHeadline: string;
  subline: string;
  template: GraphicTemplate;
  moodColor: string;
  accentStyle: 'gold' | 'crimson' | 'emerald' | 'slate';
  motif: 'globe' | 'chart' | 'circuit' | 'scale' | 'leaf' | 'broadcast' | 'cap' | 'trophy' | 'pulse' | 'spark';
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface GeneratedPost {
  id: string;
  articleId: string;
  headline: string;
  summary: string;
  facebookCaption: string;
  hashtags: string[];
  sourceAttribution: string;
  originalUrl: string;
  sourceName: string;
  category: string;
  language: ContentLanguage;
  languageReason: string;
  verificationStatus: VerificationStatus;
  verificationNotes: string;
  editorialFlags: string[];
  groundingSources: GroundingSource[];
  visualConcept: VisualConcept;
  imageRefId: string | null;
  imageStorageType: ImageStorageType;
  imageUrl: string | null;
  imageDataUrl?: string | null;
  imageFormat: GraphicFormat;
  imageTemplate: GraphicTemplate;
  reviewStatus: 'draft' | 'approved' | 'held_for_review' | 'published' | 'uncertain';
  holdReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublishingRecord {
  id: string;
  postId: string | null;
  articleId: string | null;
  idempotencyKey?: string;
  headline: string;
  originalSource: string;
  originalUrl: string;
  caption: string;
  hashtags: string[];
  imageRefId: string | null;
  imageUrl: string | null;
  imageDataUrl?: string | null;
  language: ContentLanguage;
  publishedAt: string;
  facebookPageName: string;
  facebookPageId: string;
  facebookPostId: string | null;
  result: 'success' | 'failed' | 'uncertain';
  errorMessage: string | null;
  mode: 'manual' | 'automatic';
}

export interface FacebookPageSummary {
  id: string;
  name: string;
  pictureUrl: string | null;
  category: string | null;
}

export interface FacebookStatus {
  configured: boolean;
  connected: boolean;
  encryptionConfigured: boolean;
  loginConfigIdConfigured: boolean;
  graphVersion: string;
  redirectUri: string;
  sharedRedirectUri: string | null;
  selectedPage: FacebookPageSummary | null;
  availablePages: FacebookPageSummary[];
  connectedAt: string | null;
  lastPublishAt: string | null;
  lastPublishResult: 'success' | 'failed' | 'uncertain' | null;
  lastPublishError: string | null;
  missingEnvVars: string[];
}

export interface AutomationSettings {
  enabled: boolean;
  paused: boolean;
  autoDiscoverEnabled: boolean;
  discoveryIntervalMinutes: number;
  maxPostsPerDay: number;
  minIntervalMinutes: number;
  categories: string[];
  preferredLanguages: ContentLanguage[];
  minCorroborationSources: number;
  holdBreakingForReview: boolean;
  holdUnverifiedForReview: boolean;
  autoGenerateContent: boolean;
  duplicateDetection: boolean;
  lastRunAt: string | null;
  lastRunSummary: string | null;
  updatedAt: string;
}

export interface AppSettings {
  theme: 'dark' | 'light';
  defaultLanguage: LanguagePreference;
  preferredCategories: string[];
  preferredSources: string[];
  aiTone: 'editorial' | 'breaking' | 'explainer';
  aiLength: 'concise' | 'standard' | 'detailed';
  includeSourceLinkInCaption: boolean;
  includeHashtags: boolean;
  autoVerifyWithSearch: boolean;
  brandName: string;
  updatedAt: string;
}

export interface MigrationStatus {
  sqliteBackupExists: boolean;
  sqliteCounts: {
    articles: number;
    posts: number;
    history: number;
    discoveryRuns: number;
  };
  firestoreCounts: {
    articles: number;
    posts: number;
    history: number;
    mediaAssets: number;
  };
}

export interface DashboardSummary {
  stats: {
    totalDiscovered: number;
    trendingStories: number;
    postsGenerated: number;
    publishedSuccess: number;
    publishedFailed: number;
    publishedUncertain: number;
    heldForReview: number;
    publishedToday: number;
    approvedReady: number;
  };
  owner: {
    uid: string;
    email: string;
    uidLockedByEnv: boolean;
  };
  storage: {
    database: 'firestore';
    imageStorage: 'firestore_media';
    sqliteBackupAvailable: boolean;
    sqliteArticleCount: number;
  };
  facebook: FacebookStatus;
  automation: AutomationSettings;
  geminiConfigured: boolean;
  latestArticles: DiscoveredArticle[];
  recentHistory: PublishingRecord[];
  lastDiscovery: {
    id: string;
    startedAt: string;
    finishedAt: string;
    articlesFound: number;
    newArticles: number;
    duplicatesMerged: number;
    feedsSucceeded: number;
    feedsFailed: number;
    errorSummary: string | null;
  } | null;
}

export interface DiscoveryResult {
  articlesFound: number;
  newArticles: number;
  duplicatesMerged: number;
  feedsSucceeded: number;
  feedsFailed: number;
  failedFeeds: Array<{ source: string; category: string; error: string }>;
  categoriesSearched: string[];
  timestamp: string;
}

export type NavSection =
  | 'dashboard'
  | 'discovery'
  | 'writing'
  | 'images'
  | 'facebook'
  | 'automation'
  | 'history'
  | 'settings';
