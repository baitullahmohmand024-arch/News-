import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  ContentLanguage,
  DiscoveredArticle,
  GroundingSource,
  LanguagePreference,
  VerificationStatus,
  VisualConcept,
} from '../../src/types.ts';

const MODEL = 'gemini-4-hydrogen';

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

function getClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured in server secrets. Open Settings > Secrets to attach an API key.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('403') || msg.includes('400') || msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 800 * attempt));
      }
    }
  }
  throw lastError;
}

export interface GeneratedNewsDraft {
  headline: string;
  summary: string;
  facebookCaption: string;
  hashtags: string[];
  sourceAttribution: string;
  suggestedLanguage: ContentLanguage;
  languageReason: string;
  verificationStatus: VerificationStatus;
  verificationNotes: string;
  editorialFlags: string[];
  groundingSources: GroundingSource[];
  visualConcept: VisualConcept;
}

export async function verifyStoryWithSearch(article: DiscoveredArticle): Promise<{
  notes: string;
  sources: GroundingSource[];
}> {
  const ai = getClient();
  const prompt = `Verify the following recent news report using Google Search. Briefly state (3-4 sentences max) what facts are confirmed by credible reporting, what remains developing or alleged, and whether there are any conflicting reports. Never invent facts or quotes.

Title: ${article.title}
Source: ${article.source}
Published: ${article.publishedAt}
Summary: ${article.summary}`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    }),
  );

  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const sources: GroundingSource[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    const uri = chunk.web?.uri;
    const title = chunk.web?.title;
    if (uri && !seen.has(uri) && (uri.startsWith('https://') || uri.startsWith('http://'))) {
      seen.add(uri);
      sources.push({ title: title || uri, url: uri });
    }
  }

  return {
    notes: (response.text ?? '').trim(),
    sources: sources.slice(0, 6),
  };
}

export async function generateNewsPost(params: {
  article: DiscoveredArticle;
  languagePreference: LanguagePreference;
  tone: 'editorial' | 'breaking' | 'explainer';
  length: 'concise' | 'standard' | 'detailed';
  includeSourceLink: boolean;
  includeHashtags: boolean;
  verifyWithSearch: boolean;
}): Promise<GeneratedNewsDraft> {
  const ai = getClient();
  const { article, languagePreference, tone, length, includeSourceLink, includeHashtags, verifyWithSearch } = params;

  let searchContext = '';
  let groundingSources: GroundingSource[] = [];

  if (verifyWithSearch) {
    try {
      const check = await verifyStoryWithSearch(article);
      if (check.notes) {
        searchContext = `\nLive web verification notes:\n${check.notes}\n`;
      }
      groundingSources = check.sources;
    } catch {
      // Proceed gracefully with the RSS source metadata if search grounding is throttled
      searchContext = '\nLive web verification check was unavailable; rely strictly on the provided source facts.\n';
    }
  }

  const languageRule =
    languagePreference === 'ur'
      ? 'Write the headline, summary, facebookCaption, sourceAttribution, and visualConcept text strictly in clear, natural, modern journalistic URDU (Nastaliq-friendly standard Urdu script, RTL). Set suggestedLanguage to "ur".'
      : languagePreference === 'en'
        ? 'Write all fields strictly in clear, natural, modern journalistic ENGLISH. Set suggestedLanguage to "en".'
        : `Automatically choose between English ("en") and Urdu ("ur") based on the story and its audience:
- Choose "ur" if the source is already in Urdu (like BBC Urdu), OR if the story is a domestic Pakistani human-interest, national politics, public policy, education, or local breaking story best appreciated by a Pakistani Urdu-reading Facebook audience.
- Choose "en" for global technology/AI, international business, science, or global world affairs stories suited to an English-reading audience.
Explain your choice briefly in languageReason (in English).`;

  const corroboratingText =
    article.corroboratingSources.length > 0
      ? `\nCorroborating outlets (${article.corroborationCount} total): ${article.corroboratingSources.map((s) => `${s.source} ("${s.title}")`).join('; ')}`
      : '\nCorroborating outlets: Single source discovered so far.';

  const lengthGuide =
    length === 'concise'
      ? 'Facebook caption: 2 short crisp paragraphs (around 50–80 words).'
      : length === 'detailed'
        ? 'Facebook caption: 3–4 informative paragraphs (around 140–200 words) with key context.'
        : 'Facebook caption: 2–3 engaging, well-structured paragraphs (around 90–130 words).';

  const toneGuide =
    tone === 'breaking'
      ? 'Urgent, factual wire-service tone without sensationalism.'
      : tone === 'explainer'
        ? 'Analytical, clear explainer tone helping everyday readers understand why this matters.'
        : 'Authoritative, balanced broadsheet journalism tone.';

  const systemInstruction = `You are a senior newsroom editor at TrendPulse AI preparing original, accurate Facebook Page news posts.
Strict editorial rules:
1. NEVER fabricate quotations, statistics, dates, names, or claims not supported by the provided source or verification notes.
2. NEVER copy the complete source text; write completely original journalistic prose preserving the exact meaning.
3. Explicitly distinguish confirmed facts from allegations, claims, or developing reports.
4. No clickbait, no misleading headlines, no exaggerated superlatives, no emojis overload (at most subtle clean punctuation).
5. ${languageRule}
6. Tone: ${toneGuide}
7. ${lengthGuide}
8. ${includeSourceLink ? 'End the caption with a brief source line referencing the original outlet (do not invent a different URL).' : 'Mention the source attribution naturally without pasting raw URLs inside the caption.'}
9. ${includeHashtags ? 'Provide 4 to 6 relevant, clean hashtags (without # prefix issues — include leading #).' : 'Return an empty hashtags array.'}
10. Set verificationStatus honestly:
    - "verified" ONLY when corroborated by >=2 independent credible sources or confirmed in live verification notes.
    - "developing" if the event is actively unfolding or awaiting official confirmation.
    - "needs_review" if single-source, sensitive, high-impact breaking news, contains serious allegations, or lacks confirmation.
11. Include concise editorialFlags (in English) whenever a human editor should double-check before publishing (e.g., "Single-source report", "Developing situation", "Contains unconfirmed allegation", "High-impact breaking news"). Return [] if clean and corroborated.
12. For visualConcept.graphicHeadline, write a punchy, faithful editorial card headline of 5 to 11 words in the same language as the post.`;

  const userPrompt = `Source article metadata:
Title: ${article.title}
Outlet: ${article.source}
Category: ${article.category}
Region/Country: ${article.country}
Source Language: ${article.language}
Published At: ${article.publishedAt}
Original URL: ${article.url}
Excerpt/Summary: ${article.summary}${corroboratingText}${searchContext}`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: MODEL,
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING, description: 'Original engaging factual headline.' },
            summary: { type: Type.STRING, description: 'Concise 2-3 sentence newsroom summary.' },
            facebookCaption: { type: Type.STRING, description: 'Original Facebook post caption ready to publish.' },
            hashtags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Relevant hashtags starting with #.',
            },
            sourceAttribution: { type: Type.STRING, description: 'Clean attribution line crediting the original source(s).' },
            suggestedLanguage: { type: Type.STRING, description: 'Either "en" or "ur".' },
            languageReason: { type: Type.STRING, description: 'Short reason why English or Urdu was chosen.' },
            verificationStatus: { type: Type.STRING, description: 'One of: verified, developing, needs_review.' },
            verificationNotes: { type: Type.STRING, description: 'Short factual verification summary in English.' },
            editorialFlags: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'Editorial review flags if any.',
            },
            visualConcept: {
              type: Type.OBJECT,
              properties: {
                kicker: { type: Type.STRING, description: 'Short 1-3 word category kicker for the graphic.' },
                graphicHeadline: { type: Type.STRING, description: 'Crisp headline (5-11 words) tailored for the news image card.' },
                subline: { type: Type.STRING, description: 'One brief context line (max 12 words) for the image card.' },
                template: { type: Type.STRING, description: 'One of: broadsheet, breaking, masthead, split, minimal.' },
                moodColor: { type: Type.STRING, description: 'Deep dark hex color matching the story mood (e.g. #0B1424, #141B2D, #1A1423, #0D1F22, #231418).' },
                accentStyle: { type: Type.STRING, description: 'One of: gold, crimson, emerald, slate.' },
                motif: { type: Type.STRING, description: 'One of: globe, chart, circuit, scale, leaf, broadcast, cap, trophy, pulse, spark.' },
              },
              required: ['kicker', 'graphicHeadline', 'subline', 'template', 'moodColor', 'accentStyle', 'motif'],
            },
          },
          required: [
            'headline',
            'summary',
            'facebookCaption',
            'hashtags',
            'sourceAttribution',
            'suggestedLanguage',
            'languageReason',
            'verificationStatus',
            'verificationNotes',
            'editorialFlags',
            'visualConcept',
          ],
        },
      },
    }),
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response. Please try generating again.');
  }

  const parsed = JSON.parse(rawText) as GeneratedNewsDraft;
  const lang: ContentLanguage =
    languagePreference === 'ur'
      ? 'ur'
      : languagePreference === 'en'
        ? 'en'
        : parsed.suggestedLanguage === 'ur'
          ? 'ur'
          : 'en';

  const validStatus: VerificationStatus =
    parsed.verificationStatus === 'verified' ||
    parsed.verificationStatus === 'developing' ||
    parsed.verificationStatus === 'needs_review'
      ? parsed.verificationStatus
      : 'needs_review';

  const validTemplates = new Set(['broadsheet', 'breaking', 'masthead', 'split', 'minimal']);
  const validAccents = new Set(['gold', 'crimson', 'emerald', 'slate']);
  const validMotifs = new Set(['globe', 'chart', 'circuit', 'scale', 'leaf', 'broadcast', 'cap', 'trophy', 'pulse', 'spark']);

  const vc = parsed.visualConcept;
  const safeMood = /^#[0-9a-fA-F]{6}$/.test(vc?.moodColor ?? '') ? vc.moodColor : '#0B1424';

  return {
    headline: parsed.headline.trim(),
    summary: parsed.summary.trim(),
    facebookCaption: parsed.facebookCaption.trim(),
    hashtags: (Array.isArray(parsed.hashtags) ? parsed.hashtags : [])
      .map((h) => h.trim())
      .filter(Boolean)
      .map((h) => (h.startsWith('#') ? h : `#${h}`)),
    sourceAttribution: parsed.sourceAttribution.trim() || `Source: ${article.source}`,
    suggestedLanguage: lang,
    languageReason: parsed.languageReason?.trim() || `Selected ${lang === 'ur' ? 'Urdu' : 'English'} for audience fit.`,
    verificationStatus: validStatus,
    verificationNotes: parsed.verificationNotes?.trim() || 'Reviewed against provided source excerpt.',
    editorialFlags: Array.isArray(parsed.editorialFlags) ? parsed.editorialFlags.map((f) => String(f).trim()).filter(Boolean) : [],
    groundingSources,
    visualConcept: {
      kicker: vc?.kicker?.trim() || article.category,
      graphicHeadline: vc?.graphicHeadline?.trim() || parsed.headline.trim(),
      subline: vc?.subline?.trim() || `Reported by ${article.source}`,
      template: (validTemplates.has(vc?.template) ? vc.template : 'broadsheet') as VisualConcept['template'],
      moodColor: safeMood,
      accentStyle: (validAccents.has(vc?.accentStyle) ? vc.accentStyle : 'gold') as VisualConcept['accentStyle'],
      motif: (validMotifs.has(vc?.motif) ? vc.motif : 'globe') as VisualConcept['motif'],
    },
  };
}

export async function regenerateVisualConcept(params: {
  headline: string;
  category: string;
  sourceName: string;
  language: ContentLanguage;
  directionHint?: string;
}): Promise<VisualConcept> {
  const ai = getClient();
  const prompt = `Create a fresh editorial news graphic art-direction concept for Facebook publishing.
Language: ${params.language === 'ur' ? 'Urdu (write kicker, graphicHeadline, and subline in crisp Urdu script)' : 'English'}
Headline: ${params.headline}
Category: ${params.category}
Source: ${params.sourceName}
${params.directionHint ? `Editor instruction: ${params.directionHint}` : 'Give it a refined, distinct newsroom layout variation.'}
Avoid misleading sensationalism. Keep graphicHeadline to 5-11 faithful words.`;

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            kicker: { type: Type.STRING },
            graphicHeadline: { type: Type.STRING },
            subline: { type: Type.STRING },
            template: { type: Type.STRING, description: 'broadsheet | breaking | masthead | split | minimal' },
            moodColor: { type: Type.STRING, description: 'Deep dark hex color such as #0B1424, #131E33, #0F2027, #1E1526, #241417' },
            accentStyle: { type: Type.STRING, description: 'gold | crimson | emerald | slate' },
            motif: { type: Type.STRING, description: 'globe | chart | circuit | scale | leaf | broadcast | cap | trophy | pulse | spark' },
          },
          required: ['kicker', 'graphicHeadline', 'subline', 'template', 'moodColor', 'accentStyle', 'motif'],
        },
      },
    }),
  );

  const vc = JSON.parse((response.text ?? '{}').trim()) as VisualConcept;
  const validTemplates = new Set(['broadsheet', 'breaking', 'masthead', 'split', 'minimal']);
  const validAccents = new Set(['gold', 'crimson', 'emerald', 'slate']);
  const validMotifs = new Set(['globe', 'chart', 'circuit', 'scale', 'leaf', 'broadcast', 'cap', 'trophy', 'pulse', 'spark']);

  return {
    kicker: vc.kicker?.trim() || params.category,
    graphicHeadline: vc.graphicHeadline?.trim() || params.headline,
    subline: vc.subline?.trim() || params.sourceName,
    template: (validTemplates.has(vc.template) ? vc.template : 'broadsheet') as VisualConcept['template'],
    moodColor: /^#[0-9a-fA-F]{6}$/.test(vc.moodColor ?? '') ? vc.moodColor : '#0B1424',
    accentStyle: (validAccents.has(vc.accentStyle) ? vc.accentStyle : 'gold') as VisualConcept['accentStyle'],
    motif: (validMotifs.has(vc.motif) ? vc.motif : 'globe') as VisualConcept['motif'],
  };
}
