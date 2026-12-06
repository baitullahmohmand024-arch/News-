import type { OwnerAuthContext } from './authService.ts';
import {
  generateDocId,
  getFsAppSettings,
  getFsAutomationSettings,
  listOwnerDocs,
  mapFsArticle,
  mapFsHistory,
  mapFsPost,
  saveFsAutomationSettings,
  saveMediaAsset,
  setDocById,
} from './firestoreRest.ts';
import { getFacebookStatus, publishPostToFacebook } from './facebookService.ts';
import { generateNewsPost, isGeminiConfigured } from './geminiStudio.ts';
import { runNewsDiscovery } from './newsDiscovery.ts';
import { renderServerEditorialImage } from './serverImageRenderer.ts';

let cycleRunning = false;

export interface AutomationCycleReport {
  ranAt: string;
  discoveredNew: number;
  drafted: number;
  imagesGenerated: number;
  heldForReview: number;
  published: number;
  uncertain: number;
  skippedReason: string | null;
  summary: string;
}

export async function runPublishingQueueCycle(
  auth: OwnerAuthContext,
  options?: { manualTrigger?: boolean; includeDiscovery?: boolean },
): Promise<AutomationCycleReport> {
  if (cycleRunning) {
    throw new Error('A publishing queue cycle is already running. Please wait a moment.');
  }
  cycleRunning = true;
  const ranAt = new Date().toISOString();

  try {
    const [auto, app] = await Promise.all([
      getFsAutomationSettings(auth),
      getFsAppSettings(auth),
    ]);

    if (!options?.manualTrigger && (!auto.enabled || auto.paused)) {
      return {
        ranAt,
        discoveredNew: 0,
        drafted: 0,
        imagesGenerated: 0,
        heldForReview: 0,
        published: 0,
        uncertain: 0,
        skippedReason: auto.paused ? 'Automation is paused.' : 'Automation is turned off.',
        summary: 'Skipped: automation disabled or paused.',
      };
    }

    let discoveredNew = 0;
    if (options?.includeDiscovery || auto.autoDiscoverEnabled) {
      try {
        const res = await runNewsDiscovery(auth, {
          categories: auto.categories.length > 0 ? auto.categories : undefined,
          preferredSources: app.preferredSources.length > 0 ? app.preferredSources : undefined,
        });
        discoveredNew = res.newArticles;
      } catch {
        // Proceed with already-discovered stories in Firestore
      }
    }

    const history = (
      await listOwnerDocs<Record<string, unknown>>(auth, 'publishing_history', 500)
    ).map(mapFsHistory);

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const startOfDayMs = startOfDay.getTime();

    const successfulHistory = history
      .filter((h) => h.result === 'success')
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());

    const publishedToday = successfulHistory.filter(
      (h) => new Date(h.publishedAt).getTime() >= startOfDayMs,
    ).length;

    const lastPub = successfulHistory[0];
    const minsSinceLast = lastPub
      ? (Date.now() - new Date(lastPub.publishedAt).getTime()) / 60_000
      : Infinity;

    let drafted = 0;
    let imagesGenerated = 0;
    let heldForReview = 0;
    let published = 0;
    let uncertain = 0;

    // Step 1: Generate original Gemini post + server-side editorial image for top eligible new story
    if (auto.autoGenerateContent && isGeminiConfigured()) {
      const catFilter = auto.categories.length > 0 ? new Set(auto.categories) : null;
      const articles = (
        await listOwnerDocs<Record<string, unknown>>(auth, 'articles', 300)
      )
        .map(mapFsArticle)
        .filter((a) => a.status === 'new' && (!catFilter || catFilter.has(a.category)))
        .sort((a, b) => {
          if (a.isTrending !== b.isTrending) return a.isTrending ? -1 : 1;
          if (a.corroborationCount !== b.corroborationCount) {
            return b.corroborationCount - a.corroborationCount;
          }
          return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
        });

      const candidate = articles[0];
      if (candidate) {
        const langPref =
          auto.preferredLanguages.length === 1 ? auto.preferredLanguages[0] : app.defaultLanguage;

        const draft = await generateNewsPost({
          article: candidate,
          languagePreference: langPref,
          tone: app.aiTone,
          length: app.aiLength,
          includeSourceLink: app.includeSourceLinkInCaption,
          includeHashtags: app.includeHashtags,
          verifyWithSearch: app.autoVerifyWithSearch,
        });

        // Editorial safeguards
        const holdReasons: string[] = [];
        if (auto.holdBreakingForReview && candidate.category === 'Breaking News') {
          holdReasons.push('Breaking News requires manual editorial review before publishing.');
        }
        if (candidate.corroborationCount < auto.minCorroborationSources) {
          holdReasons.push(
            `Reported by ${candidate.corroborationCount} source(s); automation requires at least ${auto.minCorroborationSources}.`,
          );
        }
        if (auto.holdUnverifiedForReview && draft.verificationStatus !== 'verified') {
          holdReasons.push(`Verification status is "${draft.verificationStatus}".`);
        }
        if (draft.editorialFlags.length > 0) {
          holdReasons.push(`Editorial flags: ${draft.editorialFlags.join(', ')}.`);
        }

        const reviewStatus = holdReasons.length > 0 ? 'held_for_review' : 'approved';
        const holdReason = holdReasons.length > 0 ? holdReasons.join(' ') : null;
        const nowIso = new Date().toISOString();
        const postId = generateDocId('post');

        // Automatically render a server-side Facebook-compatible JPEG graphic!
        let imageRefId: string | null = null;
        let imageStorageType: 'none' | 'firestore_media' = 'none';
        try {
          const rendered = await renderServerEditorialImage({
            brandName: app.brandName || 'TrendPulse AI',
            concept: draft.visualConcept,
            sourceName: candidate.source,
            publishedLabel: new Date(candidate.publishedAt).toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              year: 'numeric',
            }),
            language: draft.suggestedLanguage,
            format: 'landscape',
            template: draft.visualConcept.template,
            outputType: 'jpeg',
          });
          const savedMedia = await saveMediaAsset(auth, {
            postId,
            mimeType: rendered.mimeType,
            format: 'landscape',
            width: rendered.width,
            height: rendered.height,
            buffer: rendered.buffer,
          });
          imageRefId = savedMedia.assetId;
          imageStorageType = 'firestore_media';
          imagesGenerated++;
        } catch {
          // Keep the draft even if image generation fails unexpectedly
        }

        await setDocById(auth, 'generated_posts', postId, {
          ownerUid: auth.uid,
          articleId: candidate.id,
          headline: draft.headline.slice(0, 500),
          summary: draft.summary.slice(0, 2500),
          facebookCaption: draft.facebookCaption.slice(0, 6000),
          hashtags: draft.hashtags.slice(0, 25),
          sourceAttribution: draft.sourceAttribution.slice(0, 500),
          originalUrl: candidate.url.slice(0, 2048),
          sourceName: candidate.source.slice(0, 200),
          category: candidate.category.slice(0, 100),
          language: draft.suggestedLanguage,
          languageReason: draft.languageReason.slice(0, 500),
          verificationStatus: draft.verificationStatus,
          verificationNotes: draft.verificationNotes.slice(0, 3000),
          editorialFlags: draft.editorialFlags.slice(0, 20),
          groundingSources: draft.groundingSources.slice(0, 20),
          visualConcept: draft.visualConcept,
          imageRefId,
          imageStorageType,
          imageFormat: 'landscape',
          imageTemplate: draft.visualConcept.template,
          reviewStatus,
          holdReason: holdReason ? holdReason.slice(0, 1500) : null,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        await setDocById(
          auth,
          'articles',
          candidate.id,
          { status: reviewStatus === 'held_for_review' ? 'held' : 'drafted' },
          ['status'],
        );

        drafted++;
        if (reviewStatus === 'held_for_review') heldForReview++;
      }
    }

    // Step 2: Ensure any approved post missing an image gets a server-rendered editorial JPEG
    const allPosts = (await listOwnerDocs<Record<string, unknown>>(auth, 'generated_posts', 200)).map(
      mapFsPost,
    );
    const approvedQueue = allPosts
      .filter((p) => p.reviewStatus === 'approved')
      .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());

    const nextApproved = approvedQueue[0];
    if (nextApproved && !nextApproved.imageRefId) {
      try {
        const rendered = await renderServerEditorialImage({
          brandName: app.brandName || 'TrendPulse AI',
          concept: nextApproved.visualConcept,
          sourceName: nextApproved.sourceName,
          publishedLabel: new Date(nextApproved.createdAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }),
          language: nextApproved.language,
          format: nextApproved.imageFormat || 'landscape',
          template: nextApproved.imageTemplate || nextApproved.visualConcept.template,
          outputType: 'jpeg',
        });
        const saved = await saveMediaAsset(auth, {
          postId: nextApproved.id,
          mimeType: rendered.mimeType,
          format: nextApproved.imageFormat || 'landscape',
          width: rendered.width,
          height: rendered.height,
          buffer: rendered.buffer,
        });
        const nowIso = new Date().toISOString();
        await setDocById(
          auth,
          'generated_posts',
          nextApproved.id,
          {
            imageRefId: saved.assetId,
            imageStorageType: 'firestore_media',
            updatedAt: nowIso,
          },
          ['imageRefId', 'imageStorageType', 'updatedAt'],
        );
        nextApproved.imageRefId = saved.assetId;
        nextApproved.imageStorageType = 'firestore_media';
        imagesGenerated++;
      } catch {
        // Proceed gracefully
      }
    }

    // Step 3: Publish at most 1 approved post with its generated graphic if limits & Meta allow
    const fb = await getFacebookStatus(auth);
    let skippedReason: string | null = null;

    if (auto.paused) {
      skippedReason = 'Automation is paused — queued posts were not published.';
    } else if (!auto.enabled) {
      skippedReason = 'Automatic publishing is OFF — drafts and graphics were prepared without posting.';
    } else if (!fb.connected) {
      skippedReason = 'Facebook Page is not connected yet — drafts and graphics are ready in Firestore.';
    } else if (publishedToday >= auto.maxPostsPerDay) {
      skippedReason = `Daily publishing limit reached (${publishedToday}/${auto.maxPostsPerDay}).`;
    } else if (minsSinceLast < auto.minIntervalMinutes) {
      const waitMins = Math.ceil(auto.minIntervalMinutes - minsSinceLast);
      skippedReason = `Cooldown active: next auto-publish allowed in ${waitMins} minute(s).`;
    } else if (nextApproved) {
      try {
        const res = await publishPostToFacebook({
          auth,
          post: nextApproved,
          mode: 'automatic',
          includeImage: Boolean(nextApproved.imageRefId),
        });
        if (res.success) {
          published++;
        } else if (res.uncertain) {
          uncertain++;
          skippedReason = res.error || 'Uncertain publishing timeout — verify on Facebook Page.';
        } else {
          skippedReason = res.error || 'Facebook publish failed.';
        }
      } catch (err) {
        skippedReason = err instanceof Error ? err.message : 'Publishing skipped.';
      }
    } else {
      skippedReason = 'No approved posts waiting in the queue.';
    }

    const parts: string[] = [];
    if (discoveredNew > 0) parts.push(`${discoveredNew} new stories discovered`);
    if (drafted > 0) parts.push(`${drafted} post drafted`);
    if (imagesGenerated > 0) parts.push(`${imagesGenerated} editorial graphic generated`);
    if (heldForReview > 0) parts.push(`${heldForReview} held for manual review`);
    if (published > 0) parts.push(`${published} published to Facebook`);
    if (uncertain > 0) parts.push(`${uncertain} marked uncertain`);
    if (parts.length === 0) parts.push('Queue checked');
    if (skippedReason) parts.push(skippedReason);

    const summary = parts.join(' · ');
    await saveFsAutomationSettings(auth, {
      lastRunAt: ranAt,
      lastRunSummary: summary.slice(0, 950),
    });

    return {
      ranAt,
      discoveredNew,
      drafted,
      imagesGenerated,
      heldForReview,
      published,
      uncertain,
      skippedReason,
      summary,
    };
  } finally {
    cycleRunning = false;
  }
}
