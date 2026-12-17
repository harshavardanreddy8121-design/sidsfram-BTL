import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = String(process.env.GEMINI_API_KEY || process.env.API_KEY || '').trim();
  if (!apiKey || apiKey.startsWith('MY_')) {
    throw new Error('GEMINI_API_KEY is not configured. Check your API key in Settings > Secrets.');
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

export const AI_MODEL_NAME = 'gemini-4-hydrogen';
export const FALLBACK_AI_MODEL_NAME = 'gemini-3.5-flash-lite';

function parseJsonResponse<T = Record<string, any>>(rawText: string | undefined): T {
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) return {} as T;
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as T;
  } catch {
    const start = unfenced.indexOf('{');
    const end = unfenced.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(unfenced.slice(start, end + 1)) as T;
    }
    throw new Error('AI response could not be parsed as JSON.');
  }
}

export function isDailyQuotaExhausted(err: any): boolean {
  const msg = String(err?.message || '');
  return /GenerateRequestsPerDay|exceeded your current quota|RESOURCE_EXHAUSTED|quota exceeded/i.test(msg);
}

export function isQuotaOrRateLimitError(err: any): boolean {
  const msg = String(err?.message || '');
  const status = Number(err?.status || err?.code || 0);
  return (
    status === 429 ||
    /429|RESOURCE_EXHAUSTED|exceeded your current quota|quota|rate limit|too many requests/i.test(msg)
  );
}

export function formatAiError(err: any): { status: number; message: string } {
  const rawMsg = String(err?.message || 'AI request failed.');
  const rawStatus = Number(err?.status || err?.code || 0);
  if (isQuotaOrRateLimitError(err)) {
    const retryMatch = rawMsg.match(/retry in ([0-9a-zA-Z.]+)/i);
    const waitText = retryMatch ? ` Retry window: ${retryMatch[1]}.` : '';
    return {
      status: 429,
      message: `Gemini AI request quota reached for now.${waitText} Please try again shortly or enable a paid API plan for higher daily limits.`,
    };
  }
  const jsonStart = rawMsg.indexOf('{');
  if (jsonStart !== -1) {
    try {
      const parsed = JSON.parse(rawMsg.slice(jsonStart));
      const innerMsg = String(parsed?.error?.message || '').trim();
      const innerCode = Number(parsed?.error?.code || rawStatus || 500);
      if (innerMsg) {
        return {
          status: innerCode >= 400 && innerCode < 600 ? innerCode : 500,
          message: innerMsg.split('\n')[0].slice(0, 260),
        };
      }
    } catch {
      // fall through
    }
  }
  return {
    status: rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500,
    message: rawMsg.split('\n')[0].slice(0, 260) || 'AI request failed.',
  };
}

async function withAiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      // Never waste quota or latency retrying daily-quota exhaustion errors
      if (isDailyQuotaExhausted(err)) {
        throw err;
      }
      const msg = String(err?.message || '');
      const status = Number(err?.status || err?.code || 0);
      const isRetryable =
        status === 429 ||
        status === 500 ||
        status === 502 ||
        status === 503 ||
        status === 504 ||
        /429|500|502|503|504|rate limit|overloaded|unavailable|temporarily|ECONNRESET|ETIMEDOUT|socket|timeout|fetch failed/i.test(
          msg
        );
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      const jitter = Math.floor(Math.random() * 250);
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt) + jitter));
    }
  }
  throw lastError;
}

async function generateContentWithFallback(
  ai: GoogleGenAI,
  buildParams: (model: string, isFallback: boolean) => Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const modelsToTry = [AI_MODEL_NAME, FALLBACK_AI_MODEL_NAME];
  let lastErr: any;
  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    const isFallback = i > 0;
    try {
      // Fail fast on primary so 429/503 immediately cascades to the flash-lite fallback model
      return await withAiRetry(() => ai.models.generateContent(buildParams(model, isFallback)), isFallback ? 1 : 0);
    } catch (err: any) {
      lastErr = err;
      const status = Number(err?.status || err?.code || 0);
      const canFallback =
        !isFallback &&
        (isQuotaOrRateLimitError(err) || status === 503 || status === 404 || /not found|overload|unavailable/i.test(String(err?.message || '')));
      if (canFallback) {
        console.warn(`Primary model ${model} unavailable (${status || 'quota/limit'}), falling back to ${FALLBACK_AI_MODEL_NAME}.`);
        continue;
      }
      break;
    }
  }
  const formatted = formatAiError(lastErr);
  const cleanErr = new Error(formatted.message) as Error & { status?: number };
  cleanErr.status = formatted.status;
  throw cleanErr;
}

function normalizeImageMimeType(mimeType: string): string {
  const clean = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (clean === 'image/jpg' || clean === 'image/pjpeg') return 'image/jpeg';
  if (clean === 'image/jpeg' || clean === 'image/png' || clean === 'image/webp' || clean === 'image/gif' || clean === 'image/heic' || clean === 'image/heif') {
    return clean;
  }
  return 'image/jpeg';
}

const SIDS_FARM_BRAND_CONTEXT = `COMPANY CONTEXT (sidsfarm.com):
- Sid's Farm Private Limited (founded 2013 by Dr. Kishore Indukuri, IIT Kharagpur & UMass Amherst alumnus, HQ Hyderabad).
- Promise: Pure, batch-tested dairy — no antibiotics, no induced hormones, no preservatives, no adulterants. Every milk batch undergoes 45+ daily quality tests (10,000+ tests/day); A2 Desi Cow Milk is RTPCR verified; Ghee is Gas Chromatography tested; Cereals are tested for 200+ pesticides & 7 heavy metals.
- Footprint: 60,000+ families served daily (4:00 AM–7:30 AM D2C delivery) across Hyderabad, Bengaluru, Pune & Vijayawada, plus quick-commerce (Zepto, Blinkit, Swiggy Instamart, BigBasket) and pan-India Ghee & Cereals.
- Core Categories: Milk (A2 Desi Cow, Buffalo, Cow, Toned, Double Toned A2 Buffalo, Skim), Daily Pro+ (High Protein Milk 25g protein, High Protein Toned Milk, High Protein Curd), Curd (Buffalo, Cow, Probiotic 10^8 CFU, 1kg Tub), Ghee (Desi Cow, Cow, Buffalo, Spout packs), Butter (Salted & Cultured Cow/Buffalo), Malai Paneer, Beverages (Buttermilk, Sweet Lassi), and Cereals (Honey Fruit & Nut Muesli, Choco Ragi Crunchers, Mango Millet Pops).`;

function normalizePhotoAnalysisFields(parsed: Record<string, any>) {
  const summary = String(parsed?.summary || '').trim();
  const brandingVisibility = String(parsed?.brandingVisibility || '').trim();
  const displayQuality = String(parsed?.displayQuality || '').trim();
  if (!summary && !brandingVisibility && !displayQuality) {
    throw new Error('Gemini visual analysis returned incomplete fields for this photograph.');
  }
  const rawAttire = String(parsed?.attireCompliance || '').trim();
  const attireCompliance = ['Compliant', 'Partial', 'Non-Compliant', 'Team Not Visible'].includes(rawAttire)
    ? rawAttire
    : 'Team Not Visible';

  const arrangementMistakes = Array.isArray(parsed?.arrangementMistakes)
    ? parsed.arrangementMistakes
        .map((m: unknown) => String(m || '').trim())
        .filter((m: string) => Boolean(m) && !/^none$/i.test(m) && !/^no mistakes/i.test(m))
    : [];

  return {
    brandingVisibility: brandingVisibility || 'Not clearly visible in frame.',
    productPlacement: String(parsed?.productPlacement || 'Not clearly visible in frame.').trim(),
    displayQuality: displayQuality || 'Standard field execution.',
    activitiesObserved: Array.isArray(parsed?.activitiesObserved)
      ? parsed.activitiesObserved.map((a: unknown) => String(a || '').trim()).filter(Boolean)
      : [],
    competitorVisibility: String(parsed?.competitorVisibility || 'None observed.').trim(),
    arrangementMistakes,
    attireCompliance,
    tshirtCheck: String(parsed?.tshirtCheck || 'Not clearly visible in frame.').trim(),
    idCardCheck: String(parsed?.idCardCheck || 'Not clearly visible in frame.').trim(),
    footwearCheck: String(parsed?.footwearCheck || 'Not clearly visible in frame.').trim(),
    interactionQuality: String(parsed?.interactionQuality || 'No active customer interaction visible in frame.').trim(),
    summary: summary || `${brandingVisibility} ${displayQuality}`.trim(),
    analyzedAt: new Date().toISOString(),
  };
}

const PHOTO_AUDIT_RUBRIC = `Perform a thorough field execution & compliance audit covering:
1. Branding & Stall Setup: Canopy/banner alignment, Sid's Farm logo visibility, pricing/communication boards.
2. Product & Chiller Arrangement: Product/ice-box/chiller arrangement, sampling cup hygiene, table neatness. Flag EVERY visible mistake in "arrangementMistakes" (e.g., crooked/obscured banner, cluttered table, missing ice/chilling, unlabeled samples, blocked walkway, messy boxes). Return an empty array [] ONLY if stall/product setup has zero visible mistakes.
3. Team Uniform & Attire Compliance (for any visible staff/intern/expert):
   - Yellow Sid's Farm T-shirt ("tshirtCheck"): state clearly if wearing yellow Sid's Farm t-shirt, wearing wrong color/casual shirt, or team not visible.
   - ID Card / Lanyard ("idCardCheck"): state clearly if Sid's Farm ID card/lanyard is worn visibly, missing/not worn despite torso being visible, or not visible.
   - Footwear / Shoes ("footwearCheck"): state clearly if closed shoes are worn, open sandals/slippers are worn, or lower legs/feet are out of frame.
   - Overall "attireCompliance": one of "Compliant", "Partial", "Non-Compliant", or "Team Not Visible".
4. Customer Engagement ("interactionQuality"): how staff/interns or product experts are engaging visitors (eye contact, active demo/sampling, helpful posture, crowd handling — or note if team/visitors are not interacting).
5. Competitor visibility & observable BTL activities.

STRICT PRIVACY RULE: Do NOT identify, name, describe personal traits/ethnicity/age of, or speculate about any individual customer or bystander.`;

export async function analyzeEventPhoto(
  imageBase64: string,
  mimeType: string,
  eventContext: { eventName: string; category: string; venueName: string; mediaCategory: string }
) {
  const ai = getAiClient();
  const normalizedMime = normalizeImageMimeType(mimeType);

  const prompt = `You are a strict retail & BTL dairy field-execution auditor for Sid's Farm.
Analyze this field marketing photograph from event "${eventContext.eventName}" (${eventContext.category} at ${eventContext.venueName}).
Photo category: ${eventContext.mediaCategory}.

${PHOTO_AUDIT_RUBRIC}`;

  const response = await generateContentWithFallback(ai, (model, isFallback) => ({
    model,
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: normalizedMime,
            data: imageBase64,
          },
        },
        { text: prompt },
      ],
    },
    config: {
      ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          brandingVisibility: {
            type: Type.STRING,
            description: 'Assessment of Sid\'s Farm signage, canopy, and visual prominence.',
          },
          productPlacement: {
            type: Type.STRING,
            description: 'Assessment of chilled bottles, dairy cartons, or sampling tray arrangement.',
          },
          displayQuality: {
            type: Type.STRING,
            description: 'Cleanliness, lighting, ice/chilling presentation, and overall stall neatness.',
          },
          arrangementMistakes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Specific setup, stall arrangement, banner, table clutter, or chiller mistakes detected (empty array if spotless).',
          },
          attireCompliance: {
            type: Type.STRING,
            description: 'Exactly one of: Compliant, Partial, Non-Compliant, Team Not Visible',
          },
          tshirtCheck: {
            type: Type.STRING,
            description: 'Whether staff/intern is wearing the official yellow Sid\'s Farm t-shirt.',
          },
          idCardCheck: {
            type: Type.STRING,
            description: 'Whether staff/intern is visibly wearing a Sid\'s Farm ID card / lanyard.',
          },
          footwearCheck: {
            type: Type.STRING,
            description: 'Whether staff/intern is wearing closed shoes (vs sandals/slippers or feet out of frame).',
          },
          interactionQuality: {
            type: Type.STRING,
            description: 'Assessment of how staff/intern or product expert is speaking with and engaging visitors.',
          },
          activitiesObserved: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'List of observable BTL execution activities (e.g., product sampling, app onboarding, shelf talkers).',
          },
          competitorVisibility: {
            type: Type.STRING,
            description: 'Any visible competitor dairy brands, promotions, or shelf presence; otherwise None observed.',
          },
          summary: {
            type: Type.STRING,
            description: 'Concise 2-sentence audit summary covering setup quality, any mistakes, and uniform compliance.',
          },
        },
        required: [
          'brandingVisibility',
          'productPlacement',
          'displayQuality',
          'arrangementMistakes',
          'attireCompliance',
          'tshirtCheck',
          'idCardCheck',
          'footwearCheck',
          'interactionQuality',
          'activitiesObserved',
          'competitorVisibility',
          'summary',
        ],
      },
    },
  }));

  const rawText = String(response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response while analyzing this photograph.');
  }
  const parsed = parseJsonResponse<Record<string, any>>(rawText);
  return normalizePhotoAnalysisFields(parsed);
}

export async function analyzeEventPhotosBatch(
  images: {
    key: string;
    imageBase64: string;
    mimeType: string;
    fileName?: string;
    mediaCategory?: string;
    eventName?: string;
    eventCategory?: string;
    venueName?: string;
  }[]
): Promise<{
  analysesByKey: Map<string, ReturnType<typeof normalizePhotoAnalysisFields>>;
  errorsByKey: Map<string, string>;
}> {
  const analysesByKey = new Map<string, ReturnType<typeof normalizePhotoAnalysisFields>>();
  const errorsByKey = new Map<string, string>();
  if (images.length === 0) return { analysesByKey, errorsByKey };

  const ai = getAiClient();
  const CHUNK_SIZE = 5;

  for (let start = 0; start < images.length; start += CHUNK_SIZE) {
    const chunk = images.slice(start, start + CHUNK_SIZE);
    if (chunk.length === 1) {
      const single = chunk[0];
      try {
        const res = await analyzeEventPhoto(single.imageBase64, single.mimeType, {
          eventName: single.eventName || 'BTL Activation',
          category: single.eventCategory || 'Community Activation',
          venueName: single.venueName || 'Field Venue',
          mediaCategory: single.mediaCategory || 'Event Photo',
        });
        analysesByKey.set(single.key, res);
      } catch (err: any) {
        errorsByKey.set(single.key, formatAiError(err).message);
      }
      continue;
    }

    const parts: any[] = [];
    chunk.forEach((img, idx) => {
      parts.push({
        text: `Photo #${idx + 1} (Category: ${img.mediaCategory || 'Event Photo'}, Event: ${img.eventName || 'BTL Activation'}, Venue: ${img.venueName || 'Field Venue'}):`,
      });
      parts.push({
        inlineData: {
          mimeType: normalizeImageMimeType(img.mimeType),
          data: img.imageBase64,
        },
      });
    });

    parts.push({
      text: `You are a strict retail & BTL dairy field-execution auditor for Sid's Farm.
Inspect ALL ${chunk.length} numbered photographs above individually and return one analysis object for every photo index 1..${chunk.length}.

${PHOTO_AUDIT_RUBRIC}`,
    });

    try {
      const response = await generateContentWithFallback(ai, (model, isFallback) => ({
        model,
        contents: { parts },
        config: {
          ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              analyses: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    photoIndex: { type: Type.INTEGER, description: '1-based index of the photograph (1..N).' },
                    brandingVisibility: { type: Type.STRING },
                    productPlacement: { type: Type.STRING },
                    displayQuality: { type: Type.STRING },
                    arrangementMistakes: { type: Type.ARRAY, items: { type: Type.STRING } },
                    attireCompliance: { type: Type.STRING },
                    tshirtCheck: { type: Type.STRING },
                    idCardCheck: { type: Type.STRING },
                    footwearCheck: { type: Type.STRING },
                    interactionQuality: { type: Type.STRING },
                    activitiesObserved: { type: Type.ARRAY, items: { type: Type.STRING } },
                    competitorVisibility: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: [
                    'photoIndex',
                    'brandingVisibility',
                    'productPlacement',
                    'displayQuality',
                    'arrangementMistakes',
                    'attireCompliance',
                    'tshirtCheck',
                    'idCardCheck',
                    'footwearCheck',
                    'interactionQuality',
                    'activitiesObserved',
                    'competitorVisibility',
                    'summary',
                  ],
                },
              },
            },
            required: ['analyses'],
          },
        },
      }));

      const parsed = parseJsonResponse<{ analyses?: any[] }>(response.text);
      const list = Array.isArray(parsed?.analyses) ? parsed.analyses : [];

      chunk.forEach((img, idx) => {
        const match = list.find((a) => Number(a?.photoIndex) === idx + 1) || list[idx];
        if (match) {
          try {
            analysesByKey.set(img.key, normalizePhotoAnalysisFields(match));
          } catch (e: any) {
            errorsByKey.set(img.key, e?.message || 'Incomplete photo analysis.');
          }
        } else {
          errorsByKey.set(img.key, 'Photo analysis omitted in batch response.');
        }
      });
    } catch (batchErr: any) {
      const formatted = formatAiError(batchErr);
      if (formatted.status === 429) {
        chunk.forEach((img) => errorsByKey.set(img.key, formatted.message));
        for (const rem of images.slice(start + CHUNK_SIZE)) {
          errorsByKey.set(rem.key, formatted.message);
        }
        break;
      }
      for (const img of chunk) {
        try {
          const singleRes = await analyzeEventPhoto(img.imageBase64, img.mimeType, {
            eventName: img.eventName || 'BTL Activation',
            category: img.eventCategory || 'Community Activation',
            venueName: img.venueName || 'Field Venue',
            mediaCategory: img.mediaCategory || 'Event Photo',
          });
          analysesByKey.set(img.key, singleRes);
        } catch (singleErr: any) {
          errorsByKey.set(img.key, formatAiError(singleErr).message);
        }
      }
    }
  }

  return { analysesByKey, errorsByKey };
}

export async function classifyCustomerFeedback(feedbackText: string, product: string) {
  const ai = getAiClient();

  const response = await generateContentWithFallback(ai, (model) => ({
    model,
    contents: `Classify this customer feedback recorded at a Sids Farm BTL marketing event for product "${product}":
"${feedbackText}"

Return exact classification using only the allowed enum values.`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          category: {
            type: Type.STRING,
            description:
              'One of: Product Quality, Pricing, Packaging, Taste, Availability, Distribution, Delivery, Customer Service, Competitor Comparison, Other',
          },
          sentiment: {
            type: Type.STRING,
            description: 'One of: Positive, Negative, Neutral',
          },
          severity: {
            type: Type.STRING,
            description: 'One of: Low, Medium, High, Critical',
          },
          followUpRequired: {
            type: Type.BOOLEAN,
          },
          suggestedAction: {
            type: Type.STRING,
            description: 'Brief 1-sentence recommended team follow-up.',
          },
        },
        required: ['category', 'sentiment', 'severity', 'followUpRequired', 'suggestedAction'],
      },
    },
  }));

  return parseJsonResponse(response.text);
}

export interface EventDataBundle {
  event: Record<string, unknown>;
  teamMembers: Record<string, unknown>[];
  attendance?: Record<string, unknown>[];
  products: Record<string, unknown>[];
  feedback: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  trials: Record<string, unknown>[];
  leads: Record<string, unknown>[];
  competitors: Record<string, unknown>[];
  media: Record<string, unknown>[];
}

export async function generateEventIntelligenceReport(bundle: EventDataBundle) {
  const ai = getAiClient();

  // Strip personal customer contact numbers before passing to AI or generating leadership reports
  const sanitizedFeedback = bundle.feedback.map((f) => ({
    feedbackCode: f.feedbackCode,
    product: f.product,
    category: f.category,
    sentiment: f.sentiment,
    severity: f.severity,
    feedbackText: f.feedbackText,
    followUpRequired: f.followUpRequired,
    resolutionStatus: f.resolutionStatus,
  }));

  const sanitizedMedia = bundle.media.map((m) => ({
    category: m.category,
    eventDay: m.eventDay || null,
    fileName: m.fileName,
    aiAnalysis: m.aiAnalysis,
  }));

  const sanitizedAttendance = (bundle.attendance || []).map((a) => ({
    eventDay: a.eventDay,
    attendanceDate: a.attendanceDate,
    memberName: a.memberName,
    roleInEvent: a.roleInEvent,
    status: a.status,
    checkInTime: a.checkInTime,
  }));

  const ev = bundle.event || {};
  const sanitizedEvent = {
    eventCode: ev.eventCode,
    fmNumber: ev.fmNumber || ev.smNumber || null,
    name: ev.name,
    category: ev.category,
    eventDate: ev.eventDate,
    endDate: ev.endDate,
    weekendDays: ev.weekendDays,
    planningDay: ev.planningDay,
    plannedDate: ev.plannedDate,
    startTime: ev.startTime,
    endTime: ev.endTime,
    location: ev.location,
    venueName: ev.venueName,
    targetAudience: ev.targetAudience,
    actualFootfall: ev.actualFootfall,
    samplesDistributed: ev.samplesDistributed,
    eventBudget: ev.eventBudget,
    eventExpenses: ev.eventExpenses,
    teamLeaderName: ev.teamLeaderName,
    pocName: ev.pocName,
    assignedMemberNames: ev.assignedMemberNames,
    objectives: ev.objectives,
    description: ev.description,
    status: ev.status,
  };

  const sanitizedTeam = bundle.teamMembers.map((t) => ({
    memberName: t.memberName,
    roleInEvent: t.roleInEvent,
  }));

  const sanitizedProducts = bundle.products.map((p) => ({
    productName: p.productName,
    samplesAllocated: p.samplesAllocated,
  }));

  const sanitizedSales = bundle.sales.map((s) => ({
    salesDate: s.salesDate,
    productName: s.productName,
    productCategory: s.productCategory,
    recordType: s.recordType,
    unitsSold: s.unitsSold,
    unitPrice: s.unitPrice,
    totalRevenue: s.totalRevenue,
    purchasersCount: s.purchasersCount,
    retailerOrders: s.retailerOrders,
  }));

  const sanitizedTrials = bundle.trials.map((t) => ({
    productName: t.productName,
    trialsCount: t.trialsCount,
    convertedCount: t.convertedCount,
    trialDate: t.trialDate,
  }));

  const sanitizedCompetitors = bundle.competitors.map((c) => ({
    competitorBrand: c.competitorBrand,
    competitorProduct: c.competitorProduct,
    competitorPrice: c.competitorPrice,
    packagingSize: c.packagingSize,
    promotionalOffers: c.promotionalOffers,
    shelfVisibility: c.shelfVisibility,
    consumerOpinion: c.consumerOpinion,
    competitorActivities: c.competitorActivities,
  }));

  const prompt = `You are the Sids Farm BTL Marketing Intelligence Engine.
${SIDS_FARM_BRAND_CONTEXT}

Analyze the following structured database records for one BTL marketing event.

CRITICAL GROUNDING RULES:
1. Never invent statistics, percentages, revenue numbers, or customer quotes that are not present in the provided records.
2. Explicitly distinguish between:
   - Recorded operational facts (footfall, samples, revenue, units sold, team attendance)
   - Customer opinions (verbatim/summarized feedback and unverified competitor mentions)
   - AI recommendations (clearly labeled as recommendations).
3. If any expected data category (e.g., sales records, customer feedback, competitor observations, event photos, expenses) is empty or zero, list it clearly in "missingDataFlags" rather than making unsupported conclusions.
4. Never include personal customer phone numbers or private contact info.

EVENT RECORD:
${JSON.stringify(sanitizedEvent, null, 2)}

TEAM MEMBERS (${sanitizedTeam.length}):
${JSON.stringify(sanitizedTeam, null, 2)}

TEAM ATTENDANCE LOGS (${sanitizedAttendance.length}):
${JSON.stringify(sanitizedAttendance, null, 2)}

PRODUCTS ALLOCATED (${sanitizedProducts.length}):
${JSON.stringify(sanitizedProducts, null, 2)}

CUSTOMER FEEDBACK (${sanitizedFeedback.length}):
${JSON.stringify(sanitizedFeedback, null, 2)}

SALES & SAMPLING RECORDS (${sanitizedSales.length}):
${JSON.stringify(sanitizedSales, null, 2)}

PRODUCT TRIALS (${sanitizedTrials.length}):
${JSON.stringify(sanitizedTrials, null, 2)}

LEADS GENERATED (${bundle.leads.length}):
${JSON.stringify(bundle.leads.map((l) => ({ leadType: l.leadType, interestedProducts: l.interestedProducts, status: l.status })), null, 2)}

COMPETITOR OBSERVATIONS (${sanitizedCompetitors.length}):
${JSON.stringify(sanitizedCompetitors, null, 2)}

EVENT MEDIA & VISUAL ANALYSES (${sanitizedMedia.length}):
${JSON.stringify(sanitizedMedia, null, 2)}`;

  const response = await generateContentWithFallback(ai, (model) => ({
    model,
    contents: prompt,
    config: {
      systemInstruction:
        'Produce accurate, executive-grade dairy BTL marketing intelligence strictly grounded in the database records provided.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING, description: 'Executive 3-sentence summary grounded in recorded figures.' },
          missingDataFlags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Any missing or incomplete data categories detected in this event.',
          },
          customerIntelligence: {
            type: Type.OBJECT,
            properties: {
              recurringComplaints: { type: Type.ARRAY, items: { type: Type.STRING } },
              positiveThemes: { type: Type.ARRAY, items: { type: Type.STRING } },
              expectations: { type: Type.ARRAY, items: { type: Type.STRING } },
              packagingRequests: { type: Type.ARRAY, items: { type: Type.STRING } },
              improvementOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['recurringComplaints', 'positiveThemes', 'expectations', 'packagingRequests', 'improvementOpportunities'],
          },
          productIntelligence: {
            type: Type.OBJECT,
            properties: {
              strongAcceptanceProducts: { type: Type.ARRAY, items: { type: Type.STRING } },
              negativeFeedbackProducts: { type: Type.ARRAY, items: { type: Type.STRING } },
              availabilityIssues: { type: Type.ARRAY, items: { type: Type.STRING } },
              salesComparisonNote: { type: Type.STRING },
            },
            required: ['strongAcceptanceProducts', 'negativeFeedbackProducts', 'availabilityIssues', 'salesComparisonNote'],
          },
          locationIntelligence: {
            type: Type.OBJECT,
            properties: {
              venueAssessment: { type: Type.STRING },
              engagementObservation: { type: Type.STRING },
            },
            required: ['venueAssessment', 'engagementObservation'],
          },
          competitorIntelligence: {
            type: Type.OBJECT,
            properties: {
              mentionedBrands: { type: Type.ARRAY, items: { type: Type.STRING } },
              pricingAndPromoSummary: { type: Type.STRING },
              switchingReasonsReported: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['mentionedBrands', 'pricingAndPromoSummary', 'switchingReasonsReported'],
          },
          marketingIntelligence: {
            type: Type.OBJECT,
            properties: {
              executionHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
              photographicHighlights: { type: Type.ARRAY, items: { type: Type.STRING } },
              businessOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
              recommendedActions: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['executionHighlights', 'photographicHighlights', 'businessOpportunities', 'recommendedActions'],
          },
        },
        required: [
          'summary',
          'missingDataFlags',
          'customerIntelligence',
          'productIntelligence',
          'locationIntelligence',
          'competitorIntelligence',
          'marketingIntelligence',
        ],
      },
    },
  }));

  return parseJsonResponse(response.text);
}

export async function generateCrossEventInsights(dataset: {
  events: Record<string, unknown>[];
  feedback: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  competitors: Record<string, unknown>[];
  media?: Record<string, unknown>[];
}) {
  const ai = getAiClient();
  const mediaList = Array.isArray(dataset.media) ? dataset.media : [];

  const response = await generateContentWithFallback(ai, (model) => ({
    model,
    contents: `Analyze Sids Farm's consolidated BTL marketing database across all recorded events AND uploaded event photos.
Strictly cite only figures and patterns supported by these records. Distinguish recorded facts, customer opinions, visual audit findings, and AI recommendations.

EVENTS (${dataset.events.length}):
${JSON.stringify(dataset.events, null, 2)}

FEEDBACK (${dataset.feedback.length}):
${JSON.stringify(
  dataset.feedback.map((f) => ({
    eventId: f.eventId,
    location: f.location,
    product: f.product,
    category: f.category,
    sentiment: f.sentiment,
    severity: f.severity,
    feedbackText: f.feedbackText,
  })),
  null,
  2
)}

SALES (${dataset.sales.length}):
${JSON.stringify(dataset.sales, null, 2)}

COMPETITORS (${dataset.competitors.length}):
${JSON.stringify(dataset.competitors, null, 2)}

UPLOADED EVENT PHOTOS & VISUAL AUDIT LOGS (${mediaList.length}):
${JSON.stringify(mediaList, null, 2)}`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          executiveSummary: { type: Type.STRING },
          customerIntelligence: {
            type: Type.OBJECT,
            properties: {
              topComplaints: { type: Type.ARRAY, items: { type: Type.STRING } },
              expectations: { type: Type.ARRAY, items: { type: Type.STRING } },
              packagingOpportunities: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['topComplaints', 'expectations', 'packagingOpportunities'],
          },
          productIntelligence: {
            type: Type.OBJECT,
            properties: {
              topPerformingProducts: { type: Type.ARRAY, items: { type: Type.STRING } },
              productsNeedingAttention: { type: Type.ARRAY, items: { type: Type.STRING } },
              availabilityGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['topPerformingProducts', 'productsNeedingAttention', 'availabilityGaps'],
          },
          locationIntelligence: {
            type: Type.OBJECT,
            properties: {
              highPerformingLocations: { type: Type.ARRAY, items: { type: Type.STRING } },
              complaintHotspots: { type: Type.ARRAY, items: { type: Type.STRING } },
              formatComparison: { type: Type.STRING },
            },
            required: ['highPerformingLocations', 'complaintHotspots', 'formatComparison'],
          },
          competitorIntelligence: {
            type: Type.OBJECT,
            properties: {
              frequentCompetitors: { type: Type.ARRAY, items: { type: Type.STRING } },
              pricingPatterns: { type: Type.STRING },
              switchingDrivers: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['frequentCompetitors', 'pricingPatterns', 'switchingDrivers'],
          },
          visualMediaIntelligence: {
            type: Type.OBJECT,
            properties: {
              overallSummary: {
                type: Type.STRING,
                description: 'Overall field-execution synthesis across all uploaded event photographs (or note if no photos uploaded yet).',
              },
              attireComplianceSummary: {
                type: Type.STRING,
                description: 'Summary of team uniform adherence across photos (yellow Sid\'s Farm T-shirt, ID cards, closed shoes).',
              },
              recurringArrangementMistakes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Repeated stall arrangement, banner, chiller, display, or hygiene mistakes spotted across event images.',
              },
              brandingAndDisplayHighlights: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Strong stall setups, signage visibility, and active sampling highlights observed in photos.',
              },
              visualRecommendations: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
                description: 'Concrete SOP fixes for field stall layout, uniform compliance, and visual merchandising.',
              },
            },
            required: [
              'overallSummary',
              'attireComplianceSummary',
              'recurringArrangementMistakes',
              'brandingAndDisplayHighlights',
              'visualRecommendations',
            ],
          },
          marketingRecommendations: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: [
          'executiveSummary',
          'customerIntelligence',
          'productIntelligence',
          'locationIntelligence',
          'competitorIntelligence',
          'visualMediaIntelligence',
          'marketingRecommendations',
        ],
      },
    },
  }));

  return parseJsonResponse(response.text);
}

export async function answerLeadershipChat(
  question: string,
  history: { role: 'user' | 'assistant'; text: string }[],
  dbContext: {
    events: Record<string, unknown>[];
    feedback: Record<string, unknown>[];
    sales: Record<string, unknown>[];
    competitors: Record<string, unknown>[];
    trials: Record<string, unknown>[];
    leadsCount: number;
    coupons?: Record<string, unknown>[];
    recharges?: Record<string, unknown>[];
    travelTrips?: Record<string, unknown>[];
  }
) {
  const ai = getAiClient();

  const sanitizedEvents = (dbContext.events || []).map((e) => ({
    id: e.id,
    eventCode: e.eventCode,
    fmNumber: e.fmNumber || e.smNumber || null,
    name: e.name,
    category: e.category,
    eventDate: e.eventDate,
    endDate: e.endDate || null,
    location: e.location,
    venueName: e.venueName,
    pocName: e.pocName || e.teamLeaderName,
    assignedMemberNames: e.assignedMemberNames || [],
    actualFootfall: Number(e.actualFootfall || 0),
    samplesDistributed: Number(e.samplesDistributed || 0),
    eventExpenses: Number(e.eventExpenses || 0),
    status: e.status,
  }));

  const sanitizedFeedback = (dbContext.feedback || []).map((f) => ({
    feedbackCode: f.feedbackCode,
    eventId: f.eventId,
    location: f.location,
    product: f.product,
    date: f.feedbackDate,
    category: f.category,
    sentiment: f.sentiment,
    severity: f.severity,
    text: f.feedbackText,
    member: f.assignedMemberName || null,
  }));

  const sanitizedSales = (dbContext.sales || []).map((s) => ({
    eventId: s.eventId,
    productName: s.productName,
    productCategory: s.productCategory,
    recordType: s.recordType,
    unitsSold: Number(s.unitsSold || 0),
    unitPrice: Number(s.unitPrice || 0),
    totalRevenue: Number(s.totalRevenue || 0),
    purchasersCount: Number(s.purchasersCount || 0),
    salesDate: s.salesDate,
    location: s.salesLocation,
  }));

  const sanitizedTrials = (dbContext.trials || []).map((t) => ({
    eventId: t.eventId,
    productName: t.productName,
    trialsCount: Number(t.trialsCount || 0),
    convertedCount: Number(t.convertedCount || 0),
    trialDate: t.trialDate,
  }));

  const sanitizedCompetitors = (dbContext.competitors || []).map((c) => ({
    eventId: c.eventId,
    competitorBrand: c.competitorBrand,
    competitorProduct: c.competitorProduct,
    competitorPrice: c.competitorPrice,
    packagingSize: c.packagingSize,
    promotionalOffers: c.promotionalOffers,
    shelfVisibility: c.shelfVisibility,
    consumerOpinion: c.consumerOpinion,
    location: c.location,
  }));

  const sanitizedCoupons = (dbContext.coupons || []).map((c) => ({
    eventId: c.eventId,
    couponsCount: Number(c.couponsCount || 0),
    issuedDate: c.issuedDate,
    preferredVisitDate: c.preferredVisitDate,
    recordedByName: c.recordedByName,
  }));

  const sanitizedRecharges = (dbContext.recharges || []).map((r) => ({
    eventId: r.eventId,
    appInstalled: Boolean(r.appInstalled),
    recharged: Boolean(r.recharged),
    rechargeAmount: Number(r.rechargeAmount || 0),
    planType: r.planType,
    rechargeDate: r.rechargeDate,
    recordedByName: r.recordedByName,
  }));

  const sanitizedTrips = (dbContext.travelTrips || []).map((t) => ({
    eventCode: t.eventCode,
    eventName: t.eventName,
    userName: t.userName,
    userTier: t.userTier,
    tripDate: t.tripDate,
    status: t.status,
    trackedDistanceKm: Number(t.trackedDistanceKm || 0),
    allowanceAmountInr: Number(t.allowanceAmountInr || 0),
  }));

  const contextBlock = `LIVE SIDS FARM BTL DATABASE SNAPSHOT:
- Events (${sanitizedEvents.length}): ${JSON.stringify(sanitizedEvents)}
- Customer Feedback (${sanitizedFeedback.length}): ${JSON.stringify(sanitizedFeedback)}
- Sales Records (${sanitizedSales.length}): ${JSON.stringify(sanitizedSales)}
- Product Trials (${sanitizedTrials.length}): ${JSON.stringify(sanitizedTrials)}
- Farm Visit Coupons (${sanitizedCoupons.length}): ${JSON.stringify(sanitizedCoupons)}
- App Installs & Recharges (${sanitizedRecharges.length}): ${JSON.stringify(sanitizedRecharges)}
- Travel Allowance Trips (${sanitizedTrips.length}): ${JSON.stringify(sanitizedTrips)}
- Total Leads Recorded: ${dbContext.leadsCount}
- Competitor Observations (${sanitizedCompetitors.length}): ${JSON.stringify(sanitizedCompetitors)}`;

  const conversationStr = (history || [])
    .slice(-6)
    .map((m) => `${String(m.role || 'user').toUpperCase()}: ${m.text}`)
    .join('\n');

  const response = await generateContentWithFallback(ai, (model, isFallback) => ({
    model,
    contents: `${contextBlock}

RECENT CONVERSATION:
${conversationStr || 'None'}

LEADERSHIP QUESTION:
${question}`,
    config: {
      ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
      systemInstruction:
        `You are the Sids Farm BTL Leadership Intelligence Assistant. ${SIDS_FARM_BRAND_CONTEXT} Answer ONLY using facts, metrics, and quotes from the LIVE DATABASE SNAPSHOT provided (use company context only for product/brand understanding, never to invent event metrics). Always distinguish recorded facts from customer opinions and recommendations. Cite specific event codes, feedback codes, product names, or locations in the evidence array. If the database lacks data to answer part of the question, state that clearly in dataLimitations.`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answer: {
            type: Type.STRING,
            description: 'Clear, structured executive answer grounded strictly in database records.',
          },
          evidence: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sourceType: { type: Type.STRING, description: 'Event | Feedback | Sales | Competitor | Coupons | Travel' },
                reference: { type: Type.STRING, description: 'Event code, feedback code, or brand/product name' },
                detail: { type: Type.STRING, description: 'Supporting metric or verbatim customer insight' },
              },
              required: ['sourceType', 'reference', 'detail'],
            },
          },
          dataLimitations: {
            type: Type.STRING,
            description: 'Any gaps or caveats in the current dataset.',
          },
        },
        required: ['answer', 'evidence', 'dataLimitations'],
      },
    },
  }));

  const rawText = String(response.text ?? '').trim();
  if (!rawText) {
    throw new Error('The AI model returned an empty response. Please retry.');
  }

  try {
    const parsed = parseJsonResponse<{
      answer?: string;
      evidence?: { sourceType: string; reference: string; detail: string }[];
      dataLimitations?: string;
    }>(rawText);
    return {
      answer: String(parsed.answer || rawText).trim(),
      evidence: Array.isArray(parsed.evidence) ? parsed.evidence : [],
      dataLimitations: String(parsed.dataLimitations || '').trim(),
    };
  } catch {
    return {
      answer: rawText,
      evidence: [],
      dataLimitations: '',
    };
  }
}

export interface FounderBriefPayload {
  timeframeLabel: string;
  categoryFilter: string;
  localityFilter: string;
  kpis: {
    eventsCount: number;
    totalFootfall: number;
    totalSamples: number;
    totalLeads: number;
    totalConversions: number;
    totalRevenueInr: number;
    totalSpendInr: number;
    travelSpendInr: number;
    sampleCostInr: number;
    trueCacInr: number | null;
    samplingConversionPct: number;
    kprAttainmentPct: number;
  };
  channels: {
    channel: string;
    events: number;
    spendInr: number;
    leads: number;
    conversions: number;
    revenueInr: number;
    cacInr: number | null;
  }[];
  topLocalities: {
    locality: string;
    events: number;
    conversions: number;
    spendInr: number;
    cacInr: number | null;
    recceApproved: number;
    recceActivated: number;
  }[];
  topEvents: { name: string; locality: string; spendInr: number; conversions: number; roiScore: number }[];
  bottomEvents: { name: string; locality: string; spendInr: number; conversions: number; cpcInr: number | null }[];
  feedbackHighlights: {
    total: number;
    positive: number;
    negative: number;
    topProducts: string[];
    topComplaints: string[];
    topCompetitors: string[];
  };
}

export async function generateFounderWeeklyBrief(payload: FounderBriefPayload) {
  const ai = getAiClient();

  const prompt = `You are generating the "Founder's Weekly Briefing" for Sid's Farm Leadership.
Philosophy: Position BTL not just as an offline channel, but as a Customer Intelligence, Product/Brand Intelligence, Event/Team Intelligence, and Location/Market Intelligence System answering: What happened? Why did it happen? What should we do next?

FILTERED LEADERSHIP SNAPSHOT (${payload.timeframeLabel} · Category: ${payload.categoryFilter} · Locality: ${payload.localityFilter}):
${JSON.stringify(payload)}

Produce a razor-sharp executive briefing strictly grounded in the numbers above.
Rules:
- Reference exact rupee figures (INR), conversion %, event names, localities, and products present in the snapshot.
- Never invent numbers or events not present in the snapshot.
- If a dataset slice has zero records, state that honestly in dataGaps.`;

  const response = await generateContentWithFallback(ai, (model, isFallback) => ({
    model,
    contents: prompt,
    config: {
      ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
      systemInstruction: `You are Sid's Farm Chief BTL Intelligence Officer. ${SIDS_FARM_BRAND_CONTEXT}`,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: {
            type: Type.STRING,
            description: 'One concise executive sentence summarizing What Happened and Net ROI efficiency.',
          },
          biggestWins: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2-3 specific quantified wins across top channels, localities, or events.',
          },
          budgetLeaks: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2-3 specific budget leaks, high-CAC pockets, funnel drop-offs, or travel spend anomalies.',
          },
          territoryShifts: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '2-3 actionable territory, recce-activation, or channel reallocation moves for next week.',
          },
          productAndCustomerPulse: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: '1-2 synthesized takeaways on SKU demand, customer complaints, or competitor pressure.',
          },
          dataGaps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Honest gaps or missing data points observed in this filtered snapshot.',
          },
        },
        required: [
          'headline',
          'biggestWins',
          'budgetLeaks',
          'territoryShifts',
          'productAndCustomerPulse',
          'dataGaps',
        ],
      },
    },
  }));

  const parsed = parseJsonResponse<{
    headline?: string;
    biggestWins?: string[];
    budgetLeaks?: string[];
    territoryShifts?: string[];
    productAndCustomerPulse?: string[];
    dataGaps?: string[];
  }>(response.text);

  if (!parsed?.headline && !Array.isArray(parsed?.biggestWins)) {
    throw new Error('Gemini returned an incomplete Founder Brief. Please retry.');
  }

  return {
    modelVersion: AI_MODEL_NAME,
    generatedAt: new Date().toISOString(),
    headline: String(parsed.headline || '').trim(),
    biggestWins: Array.isArray(parsed.biggestWins) ? parsed.biggestWins.map(String).filter(Boolean) : [],
    budgetLeaks: Array.isArray(parsed.budgetLeaks) ? parsed.budgetLeaks.map(String).filter(Boolean) : [],
    territoryShifts: Array.isArray(parsed.territoryShifts) ? parsed.territoryShifts.map(String).filter(Boolean) : [],
    productAndCustomerPulse: Array.isArray(parsed.productAndCustomerPulse)
      ? parsed.productAndCustomerPulse.map(String).filter(Boolean)
      : [],
    dataGaps: Array.isArray(parsed.dataGaps) ? parsed.dataGaps.map(String).filter(Boolean) : [],
  };
}

export const DEFAULT_RADAR_BRANDS = [
  'Akshayakalpa Organic',
  'Amul',
  'Country Delight',
  'Heritage Foods',
  'Milky Mist',
  'Provilac',
  'Dodla Dairy',
];

const MARKET_PULSE_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const GOOGLE_SEARCH_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
const MARKET_PULSE_CACHE_TTL_MS = 3 * 60 * 1000;
const MARKET_PULSE_UNCHANGED_RSS_TTL_MS = 10 * 60 * 1000;

let googleSearchCooldownUntil = 0;
const marketPulseCache = new Map<
  string,
  { timestamp: number; headlineSignature: string; payload: any }
>();
const hyderabadEventsCache = new Map<
  string,
  { timestamp: number; headlineSignature: string; payload: any }
>();
const HYDERABAD_EVENTS_CACHE_TTL_MS = 5 * 60 * 1000;
const HYDERABAD_EVENTS_UNCHANGED_RSS_TTL_MS = 15 * 60 * 1000;

const MARKET_PULSE_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    marketSummary: { type: Type.STRING },
    brandStrategies: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          brand: { type: Type.STRING },
          headline: { type: Type.STRING },
          primaryChannels: { type: Type.ARRAY, items: { type: Type.STRING } },
          activeCampaignOrMove: { type: Type.STRING },
          threatOrOpportunity: { type: Type.STRING },
        },
        required: ['brand', 'headline', 'primaryChannels', 'activeCampaignOrMove', 'threatOrOpportunity'],
      },
    },
    trendPulse: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          trendTitle: { type: Type.STRING },
          category: { type: Type.STRING },
          description: { type: Type.STRING },
          brandsInvolved: { type: Type.ARRAY, items: { type: Type.STRING } },
          sidsFarmAction: { type: Type.STRING },
        },
        required: ['trendTitle', 'category', 'description', 'brandsInvolved', 'sidsFarmAction'],
      },
    },
    updates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          brand: { type: Type.STRING },
          platform: { type: Type.STRING },
          updateType: { type: Type.STRING },
          title: { type: Type.STRING },
          summary: { type: Type.STRING },
          marketingTakeaway: { type: Type.STRING },
          publishedHint: { type: Type.STRING },
          sourceTitle: { type: Type.STRING },
          sourceUrl: { type: Type.STRING },
          priority: { type: Type.STRING },
        },
        required: [
          'brand',
          'platform',
          'updateType',
          'title',
          'summary',
          'marketingTakeaway',
          'publishedHint',
          'sourceTitle',
          'sourceUrl',
          'priority',
        ],
      },
    },
  },
  required: ['marketSummary', 'brandStrategies', 'trendPulse', 'updates'],
};

function decodeXmlEntities(text: string): string {
  return String(text || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return 'web';
  }
}

function hashStableId(input: string): string {
  let h = 2166136261;
  const s = input.toLowerCase().trim();
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `mru_${(h >>> 0).toString(36)}`;
}

async function fetchLiveDairyNewsHeadlines(brands: string[], focusTopic?: string): Promise<
  { title: string; link: string; pubDate: string; source: string; channelHint: string; queryLabel: string }[]
> {
  const brandTerms = brands
    .slice(0, 7)
    .map((b) => `"${b.replace(/["<>]/g, '').trim()}"`)
    .filter((b) => b.length > 2)
    .join(' OR ');
  const safeBrandGroup = brandTerms || '"Akshayakalpa Organic" OR "Amul" OR "Country Delight" OR "Heritage Foods" OR "Milky Mist"';
  const topicSuffix = focusTopic?.trim() ? ` ${focusTopic.trim()}` : '';

  const queryConfigs = [
    {
      label: 'Brand launches & dairy industry news',
      channelHint: 'Web News',
      q: `(${safeBrandGroup}) (dairy OR milk OR curd OR paneer OR ghee OR launch OR expansion)${topicSuffix}`,
    },
    {
      label: 'LinkedIn posts & executive announcements',
      channelHint: 'LinkedIn',
      q: `(site:linkedin.com OR LinkedIn) (${safeBrandGroup})${topicSuffix}`,
    },
    {
      label: 'YouTube & Instagram brand campaigns',
      channelHint: 'YouTube / Instagram',
      q: `(site:youtube.com OR YouTube OR Instagram OR campaign OR film OR ad) (${safeBrandGroup})${topicSuffix}`,
    },
    {
      label: 'Quick-Commerce & protein dairy trends',
      channelHint: 'Quick-Commerce',
      q: `(Zepto OR Blinkit OR Instamart OR BigBasket OR "high protein" OR "A2 milk") (${safeBrandGroup})${topicSuffix}`,
    },
  ];

  const items: {
    title: string;
    link: string;
    pubDate: string;
    source: string;
    channelHint: string;
    queryLabel: string;
  }[] = [];
  const seenLinks = new Set<string>();
  const seenTitles = new Set<string>();

  await Promise.all(
    queryConfigs.map(async (cfg) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      try {
        const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cfg.q)}&hl=en-IN&gl=IN&ceid=IN:en`;
        const resp = await fetch(rssUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': 'SidsFarm-MarketRadar/1.0' },
        });
        if (!resp.ok) return;
        const xml = await resp.text();
        const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);
        let count = 0;
        for (const m of itemMatches) {
          if (count >= 10) break;
          const block = m[1];
          const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
          const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
          const rawPubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
          const rawSource = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '';
          const title = decodeXmlEntities(rawTitle);
          const link = decodeXmlEntities(rawLink);
          const pubDate = decodeXmlEntities(rawPubDate);
          const source = decodeXmlEntities(rawSource) || extractDomain(link);
          const titleKey = title.toLowerCase().slice(0, 90);
          if (!title || !link.startsWith('http') || seenLinks.has(link) || seenTitles.has(titleKey)) continue;
          seenLinks.add(link);
          seenTitles.add(titleKey);
          items.push({
            title,
            link,
            pubDate,
            source,
            channelHint: cfg.channelHint,
            queryLabel: cfg.label,
          });
          count++;
        }
      } catch {
        // RSS enrichment continues cleanly across remaining feeds
      } finally {
        clearTimeout(timer);
      }
    })
  );

  items.sort((a, b) => {
    const ta = Date.parse(a.pubDate) || 0;
    const tb = Date.parse(b.pubDate) || 0;
    return tb - ta;
  });

  return items.slice(0, 32);
}

function normalizePlatform(raw: string, url?: string):
  | 'LinkedIn'
  | 'Instagram'
  | 'YouTube'
  | 'Web News'
  | 'Quick-Commerce'
  | 'X / Twitter' {
  const s = `${raw || ''} ${url || ''}`.toLowerCase();
  if (s.includes('linkedin')) return 'LinkedIn';
  if (s.includes('instagram') || s.includes('reel')) return 'Instagram';
  if (s.includes('youtube') || s.includes('youtu.be')) return 'YouTube';
  if (s.includes('x.com') || s.includes('twitter')) return 'X / Twitter';
  if (s.includes('zepto') || s.includes('blinkit') || s.includes('instamart') || s.includes('bigbasket') || s.includes('q-commerce') || s.includes('quick')) {
    return 'Quick-Commerce';
  }
  return 'Web News';
}

function normalizeUpdateType(raw: string):
  | 'Product Launch'
  | 'Campaign / Ad'
  | 'Retail / Q-Commerce'
  | 'Expansion / Funding'
  | 'Packaging / Pricing'
  | 'Social Trend' {
  const s = String(raw || '').toLowerCase();
  if (s.includes('launch') || s.includes('product') || s.includes('sku')) return 'Product Launch';
  if (s.includes('campaign') || s.includes('ad') || s.includes('video') || s.includes('reel') || s.includes('film')) return 'Campaign / Ad';
  if (s.includes('retail') || s.includes('commerce') || s.includes('zepto') || s.includes('blinkit') || s.includes('instamart') || s.includes('store')) {
    return 'Retail / Q-Commerce';
  }
  if (s.includes('fund') || s.includes('expan') || s.includes('plant') || s.includes('partner') || s.includes('ceo') || s.includes('leader')) {
    return 'Expansion / Funding';
  }
  if (s.includes('pack') || s.includes('pric') || s.includes('discount') || s.includes('offer')) return 'Packaging / Pricing';
  return 'Social Trend';
}

export async function scanDairyMarketSocialPulse(options?: {
  brands?: string[];
  platforms?: string[];
  focusTopic?: string;
  force?: boolean;
}) {
  const ai = getAiClient();
  const cleanBrands = (options?.brands && options.brands.length > 0 ? options.brands : DEFAULT_RADAR_BRANDS)
    .map((b) => String(b || '').trim())
    .filter(Boolean)
    .slice(0, 12);
  const cleanPlatforms =
    options?.platforms && options.platforms.length > 0
      ? options.platforms.map((p) => String(p).trim()).filter(Boolean)
      : ['LinkedIn', 'Instagram', 'YouTube', 'Web News', 'Quick-Commerce'];
  const focusTopic = String(options?.focusTopic || '').trim();
  const nowIso = new Date().toISOString();

  // Fetch live external news, LinkedIn, YouTube & Q-commerce RSS headlines in parallel (zero Gemini quota cost)
  const rssHeadlines = await fetchLiveDairyNewsHeadlines(cleanBrands, focusTopic);
  const headlineSignature = rssHeadlines
    .slice(0, 10)
    .map((h) => h.title)
    .join('|');
  const cacheKey = `${cleanBrands.map((b) => b.toLowerCase()).sort().join(',')}|${cleanPlatforms.join(',')}|${focusTopic.toLowerCase()}`;

  if (!options?.force) {
    const cached = marketPulseCache.get(cacheKey);
    const ageMs = cached ? Date.now() - cached.timestamp : Number.POSITIVE_INFINITY;
    const withinShortTtl = ageMs < MARKET_PULSE_CACHE_TTL_MS;
    const sameLiveHeadlines =
      Boolean(cached && headlineSignature && cached.headlineSignature === headlineSignature) &&
      ageMs < MARKET_PULSE_UNCHANGED_RSS_TTL_MS;

    if (cached && (withinShortTtl || sameLiveHeadlines)) {
      return {
        ...cached.payload,
        scannedAt: nowIso,
        rssHeadlineCount: rssHeadlines.length || cached.payload.rssHeadlineCount,
      };
    }
  }

  const prompt = `You are Sid's Farm Competitive Dairy Market & Social Media Intelligence Scanner.
Current timestamp: ${nowIso}.

TASK:
Analyze live external web and social platform signals (LinkedIn posts & executive announcements, Instagram campaigns/reels, YouTube brand films/launches, Twitter/X, quick-commerce listings, and dairy/FMCG business news) for the LATEST real-world competitive moves and market trends in the Indian dairy & clean-nutrition industry.

STRICT DATA ISOLATION RULE:
- Use ONLY external public internet & social media sources (LinkedIn, Instagram, YouTube, news portals, quick-commerce announcements, official brand updates).
- NEVER reference, fabricate, or pull from internal field events or offline BTL event logs.

TRACKED COMPETITOR BRANDS:
${cleanBrands.map((b, i) => `${i + 1}. ${b}`).join('\n')}

TARGET PLATFORMS TO COVER:
${cleanPlatforms.join(', ')}
${focusTopic ? `\nSPECIAL FOCUS QUERY: ${focusTopic}` : ''}

LIVE EXTERNAL NEWS & SOCIAL FEED CONTEXT (${rssHeadlines.length} recent items fetched live from Google News, LinkedIn, YouTube & Q-Commerce web coverage):
${rssHeadlines.length > 0 ? JSON.stringify(rssHeadlines, null, 2) : 'Use live Google Search grounding to retrieve latest updates.'}

Synthesize recent LinkedIn, Instagram, YouTube, and market news activity for Akshayakalpa Organic, Amul, and the other listed dairy brands, plus macro Indian dairy trends (high-protein milk/curd/paneer, A2 organic, quick-commerce expansion, festive/sustainability campaigns, price changes, new SKUs). Every update item MUST use a real sourceUrl from the live feed context or search grounding (never invent fake URLs). Cover as many distinct brands and platforms as present in the live context (aim for 8-14 updates across LinkedIn, YouTube, Quick-Commerce, Instagram, and Web News, a brandStrategies entry for each brand present, and 3-5 macro trendPulse items).

OUTPUT FORMAT:
Return ONLY a valid JSON object (no markdown fences outside JSON) with this exact structure:
{
  "marketSummary": "3-sentence executive synthesis of what competitors (especially Akshayakalpa & Amul) and the dairy market are doing right now across LinkedIn, Instagram, YouTube, and retail.",
  "brandStrategies": [
    {
      "brand": "Brand name (e.g., Akshayakalpa Organic, Amul, Country Delight, ...)",
      "headline": "Short 1-line summary of their current positioning/activity",
      "primaryChannels": ["LinkedIn", "Instagram", "YouTube"],
      "activeCampaignOrMove": "Concrete recent product launch, reel campaign, leadership LinkedIn post, or distribution move found in the live feed",
      "threatOrOpportunity": "Strategic implication for Sid's Farm leadership"
    }
  ],
  "trendPulse": [
    {
      "trendTitle": "Name of emerging market/social trend (e.g., High-Protein Clean Dairy, 10-Min Q-Commerce Packs)",
      "category": "Product Innovation | Social Campaign | Quick-Commerce | Pricing & Packaging | Sustainability",
      "description": "What is happening across the Indian dairy industry on social & news",
      "brandsInvolved": ["Amul", "Akshayakalpa Organic"],
      "sidsFarmAction": "Recommended strategic counter-move or content angle for Sid's Farm"
    }
  ],
  "updates": [
    {
      "brand": "Brand name or Industry Trend",
      "platform": "LinkedIn | Instagram | YouTube | Web News | Quick-Commerce | X / Twitter",
      "updateType": "Product Launch | Campaign / Ad | Retail / Q-Commerce | Expansion / Funding | Packaging / Pricing | Social Trend",
      "title": "Concise update headline describing the real post, launch, video, or news item",
      "summary": "2-sentence factual summary of the post/announcement",
      "marketingTakeaway": "1-sentence actionable takeaway for Sid's Farm leadership",
      "publishedHint": "Approximate recency/date found (e.g., Dec 2026, Recent LinkedIn post, Latest YouTube campaign)",
      "sourceTitle": "Publication, handle, or platform title",
      "sourceUrl": "Real https:// URL from live feed or search results (never invent fake URLs)",
      "priority": "High | Medium | Watch"
    }
  ]
}`;

  let groundedResponse: any = null;
  let structuredJsonFromLiveRss = false;
  let usedModel = AI_MODEL_NAME;
  let lastErr: any;

  // Step 1: Try Google Search Grounding if not currently in quota cooldown
  if (Date.now() >= googleSearchCooldownUntil) {
    const modelsToTry = [AI_MODEL_NAME, MARKET_PULSE_FALLBACK_MODEL];
    for (let i = 0; i < modelsToTry.length; i++) {
      const model = modelsToTry[i];
      const isFallback = i > 0;
      try {
        groundedResponse = await withAiRetry(
          () =>
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
                tools: [{ googleSearch: {} }],
              },
            }),
          0
        );
        usedModel = model;
        break;
      } catch (err: any) {
        lastErr = err;
        const status = Number(err?.status || err?.code || 0);
        if (isQuotaOrRateLimitError(err)) {
          // Put Google Search Grounding into cooldown and immediately fall back to live-RSS + Gemini synthesis
          googleSearchCooldownUntil = Date.now() + GOOGLE_SEARCH_QUOTA_COOLDOWN_MS;
          console.warn(
            `Google Search Grounding quota/rate-limit hit on ${model}; switching to live RSS + Gemini synthesis.`
          );
          break;
        }
        const canFallback =
          !isFallback &&
          (status === 503 || status === 404 || /not found|overload|unavailable/i.test(String(err?.message || '')));
        if (canFallback) {
          console.warn(`Market pulse primary model ${model} unavailable (${status}), falling back to ${MARKET_PULSE_FALLBACK_MODEL}.`);
          continue;
        }
        break;
      }
    }
  }

  // Step 2: If Search Grounding was unavailable/quota-limited, synthesize from freshly fetched live RSS & social feeds using Gemini structured JSON (no search tool quota needed)
  if (!groundedResponse && rssHeadlines.length > 0) {
    try {
      groundedResponse = await generateContentWithFallback(ai, (model, isFallback) => ({
        model,
        contents: prompt,
        config: {
          ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
          responseMimeType: 'application/json',
          responseSchema: MARKET_PULSE_RESPONSE_SCHEMA,
        },
      }));
      usedModel = `${FALLBACK_AI_MODEL_NAME} (live-web-rss)`;
      structuredJsonFromLiveRss = true;
    } catch (rssSynthesisErr: any) {
      lastErr = rssSynthesisErr;
    }
  }

  if (!groundedResponse) {
    const formatted = formatAiError(lastErr);
    const cleanErr = new Error(formatted.message) as Error & { status?: number };
    cleanErr.status = formatted.status;
    throw cleanErr;
  }

  const rawText = String(groundedResponse.text ?? '').trim();
  const groundingMeta = groundedResponse.candidates?.[0]?.groundingMetadata;
  const groundingChunks: any[] = Array.isArray(groundingMeta?.groundingChunks)
    ? groundingMeta.groundingChunks
    : [];
  const rawSearchQueries: string[] = Array.isArray(groundingMeta?.webSearchQueries)
    ? groundingMeta.webSearchQueries.map((q: any) => String(q || '').trim()).filter(Boolean)
    : [];
  const searchQueries =
    rawSearchQueries.length > 0
      ? rawSearchQueries
      : Array.from(new Set(rssHeadlines.map((r) => r.queryLabel))).slice(0, 6);

  const webSourcesMap = new Map<string, { title: string; url: string; domain: string }>();
  for (const ch of groundingChunks) {
    const uri = String(ch?.web?.uri || '').trim();
    const title = String(ch?.web?.title || '').trim();
    if (uri && /^https?:\/\//i.test(uri) && !webSourcesMap.has(uri)) {
      webSourcesMap.set(uri, {
        title: title || extractDomain(uri),
        url: uri,
        domain: extractDomain(uri),
      });
    }
  }
  for (const rss of rssHeadlines) {
    if (!webSourcesMap.has(rss.link)) {
      webSourcesMap.set(rss.link, {
        title: `${rss.source}: ${rss.title}`.slice(0, 120),
        url: rss.link,
        domain: extractDomain(rss.link),
      });
    }
  }
  const webSources = Array.from(webSourcesMap.values()).slice(0, 18);

  let parsed: Record<string, any> | null = null;
  try {
    parsed = parseJsonResponse<Record<string, any>>(rawText);
  } catch {
    parsed = null;
  }

  // If grounded search returned markdown/prose instead of JSON, convert cleanly using JSON schema
  if (!structuredJsonFromLiveRss && (!parsed || (!Array.isArray(parsed.updates) && !Array.isArray(parsed.brandStrategies)))) {
    try {
      const structuredResp = await generateContentWithFallback(ai, (model) => ({
        model,
        contents: `Convert this grounded dairy competitive intelligence research into clean structured JSON without losing any verified facts or URLs:

RESEARCH TEXT:
${rawText}

VERIFIED WEB SOURCES:
${JSON.stringify(webSources, null, 2)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: MARKET_PULSE_RESPONSE_SCHEMA,
        },
      }));
      parsed = parseJsonResponse<Record<string, any>>(structuredResp.text);
    } catch {
      parsed = {
        marketSummary: rawText.slice(0, 700),
        brandStrategies: [],
        trendPulse: [],
        updates: [],
      };
    }
  }

  const rawUpdates = Array.isArray(parsed?.updates) ? parsed.updates : [];
  const updates = rawUpdates
    .map((u: any, idx: number) => {
      const brand = String(u?.brand || 'Dairy Industry').trim();
      const title = String(u?.title || '').trim();
      const summary = String(u?.summary || '').trim();
      if (!title && !summary) return null;

      let sourceUrl = String(u?.sourceUrl || '').trim();
      if (!/^https?:\/\//i.test(sourceUrl)) {
        const lowerBrand = brand.toLowerCase();
        const matchingWeb = webSources.find(
          (w) =>
            w.title.toLowerCase().includes(lowerBrand) ||
            w.url.toLowerCase().includes(lowerBrand.split(' ')[0])
        );
        sourceUrl =
          matchingWeb?.url ||
          webSources[idx % Math.max(1, webSources.length)]?.url ||
          `https://www.google.com/search?q=${encodeURIComponent(`${brand} ${title}`)}`;
      }

      const platform = normalizePlatform(String(u?.platform || ''), sourceUrl);
      const updateType = normalizeUpdateType(String(u?.updateType || ''));
      const rawPriority = String(u?.priority || '').trim();
      const priority: 'High' | 'Medium' | 'Watch' =
        rawPriority === 'High' || rawPriority === 'Medium' || rawPriority === 'Watch'
          ? rawPriority
          : /launch|campaign|protein|akshayakalpa|amul/i.test(`${brand} ${title}`)
          ? 'High'
          : 'Medium';

      return {
        id: hashStableId(`${brand}|${platform}|${title}`),
        brand,
        platform,
        updateType,
        title: title.slice(0, 220),
        summary: summary.slice(0, 600),
        marketingTakeaway: String(u?.marketingTakeaway || '').trim().slice(0, 320),
        publishedHint: String(u?.publishedHint || 'Live web scan').trim().slice(0, 64),
        sourceTitle: String(u?.sourceTitle || extractDomain(sourceUrl)).trim().slice(0, 120),
        sourceUrl: sourceUrl.slice(0, 600),
        priority,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
      };
    })
    .filter((x: any): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 24);

  const brandStrategies = (Array.isArray(parsed?.brandStrategies) ? parsed.brandStrategies : [])
    .map((b: any) => ({
      brand: String(b?.brand || '').trim(),
      headline: String(b?.headline || '').trim(),
      primaryChannels: Array.isArray(b?.primaryChannels)
        ? b.primaryChannels.map((c: any) => String(c || '').trim()).filter(Boolean).slice(0, 6)
        : [],
      activeCampaignOrMove: String(b?.activeCampaignOrMove || '').trim(),
      threatOrOpportunity: String(b?.threatOrOpportunity || '').trim(),
    }))
    .filter((b: any) => Boolean(b.brand && (b.headline || b.activeCampaignOrMove)))
    .slice(0, 12);

  const trendPulse = (Array.isArray(parsed?.trendPulse) ? parsed.trendPulse : [])
    .map((t: any) => ({
      trendTitle: String(t?.trendTitle || '').trim(),
      category: String(t?.category || 'Social Trend').trim(),
      description: String(t?.description || '').trim(),
      brandsInvolved: Array.isArray(t?.brandsInvolved)
        ? t.brandsInvolved.map((b: any) => String(b || '').trim()).filter(Boolean).slice(0, 8)
        : [],
      sidsFarmAction: String(t?.sidsFarmAction || '').trim(),
    }))
    .filter((t: any) => Boolean(t.trendTitle && t.description))
    .slice(0, 8);

  const resultPayload = {
    modelVersion: usedModel,
    scannedAt: nowIso,
    marketSummary:
      String(parsed?.marketSummary || '').trim() ||
      `Live competitive dairy scan completed across ${cleanPlatforms.join(', ')} for ${cleanBrands.join(', ')}.`,
    brandStrategies,
    trendPulse,
    updates,
    webSources,
    searchQueries,
    rssHeadlineCount: rssHeadlines.length,
  };

  marketPulseCache.set(cacheKey, {
    timestamp: Date.now(),
    headlineSignature,
    payload: resultPayload,
  });

  return resultPayload;
}

const HYDERABAD_EVENTS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    citySummary: { type: Type.STRING },
    events: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          category: { type: Type.STRING },
          eventDateText: { type: Type.STRING },
          sortDateIso: { type: Type.STRING },
          timeWindow: { type: Type.STRING },
          venue: { type: Type.STRING },
          area: { type: Type.STRING },
          organizer: { type: Type.STRING },
          expectedFootfall: { type: Type.STRING },
          entryType: { type: Type.STRING },
          audienceFit: { type: Type.STRING },
          btlPitchIdea: { type: Type.STRING },
          summary: { type: Type.STRING },
          sourceTitle: { type: Type.STRING },
          sourceUrl: { type: Type.STRING },
        },
        required: [
          'title',
          'category',
          'eventDateText',
          'venue',
          'area',
          'summary',
          'sourceTitle',
          'sourceUrl',
        ],
      },
    },
  },
  required: ['citySummary', 'events'],
};

function normalizeHyderabadCategory(
  raw: string,
  titleAndSummary: string
):
  | 'Corporate & Tech'
  | 'Kids & Family'
  | 'Marathon & Fitness'
  | 'Schools, Colleges & Universities'
  | 'Food & Lifestyle'
  | 'Community & Cultural'
  | 'Other' {
  const s = `${raw || ''} ${titleAndSummary || ''}`.toLowerCase();
  if (
    /marathon|10k|5k|21k|half marathon|run |running|walkathon|cyclothon|triathlon|fitness|yoga/.test(
      s
    )
  ) {
    return 'Marathon & Fitness';
  }
  if (
    /school|college|university|campus|inter-school|interschool|intercollegiate|college fest|tech fest|cultural fest|annual day|convocation|science fair|alumni|freshers|student fest|iiit|iith|bits pilani|bits hyderabad|osmania|jntu|cbit|vnr|isb|woxsen|mahindra university|gitam|uoh|oakridge|chirec|dps |meridian|gaudium|nalsar|nift|loyola|st\.?\s*francis|sreenidhi/.test(
      s
    )
  ) {
    return 'Schools, Colleges & Universities';
  }
  if (
    /kid|child|children|family|carnival|parent|baby|toddler|junior|toy/.test(s)
  ) {
    return 'Kids & Family';
  }
  if (
    /corporate|tech|summit|conference|conclave|b2b|startup|t-hub|hitex|hicc|cxo|enterprise|expo|trade fair/.test(
      s
    )
  ) {
    return 'Corporate & Tech';
  }
  if (
    /food|culinary|farmers market|organic|flea|bazaar|mela|pop-up|lifestyle|wellness|gastronomy|milk|dairy/.test(
      s
    )
  ) {
    return 'Food & Lifestyle';
  }
  if (
    /festival|concert|cultural|music|art|comedy|theatre|community|gated/.test(s)
  ) {
    return 'Community & Cultural';
  }
  return 'Other';
}

function normalizeHyderabadArea(rawArea: string, venueAndTitle: string): string {
  const text = `${rawArea || ''} ${venueAndTitle || ''}`.toLowerCase();
  if (/hitec|hi-tech|madhapur|hitex|hicc|cyber towers|kothaguda|kondapur/.test(text)) {
    return 'Hitec City / Madhapur';
  }
  if (/gachibowli|financial district|nanakramguda|t-hub|iiit|raidurg|dlf/.test(text)) {
    return 'Gachibowli / Financial Dist';
  }
  if (/jubilee hills|banjara hills|film nagar|kbr park/.test(text)) {
    return 'Jubilee / Banjara Hills';
  }
  if (/necklace road|tank bund|hussain sagar|khairatabad|somajiguda|nampally|abids/.test(text)) {
    return 'Necklace Rd / Central';
  }
  if (/secunderabad|begumpet|parade grounds|trimulgherry|sainikpuri|kompally/.test(text)) {
    return 'Secunderabad / North';
  }
  if (/kukatpally|kphb|miyapur|chandanagar|bachupally|pragathi nagar/.test(text)) {
    return 'Kukatpally / Miyapur';
  }
  if (/kokapet|narsingi|gandipet|tellapur|manikonda|puppalaguda/.test(text)) {
    return 'Kokapet / Narsingi';
  }
  if (/shamshabad|novotel airport|rgia|rajendranagar|uppal|lb nagar/.test(text)) {
    return 'East / Airport Corridor';
  }
  const clean = String(rawArea || '').trim();
  return clean && clean.length <= 42 ? clean : 'Hyderabad Metro';
}

function normalizeIsoEventDate(rawIso: string, textHint: string): string {
  const clean = String(rawIso || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  const parsed = Date.parse(textHint || clean);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return '';
}

async function fetchLiveHyderabadEventHeadlines(
  focusQuery?: string,
  categoryFocus?: string,
  areaFocus?: string
): Promise<
  { title: string; link: string; pubDate: string; source: string; categoryHint: string; queryLabel: string }[]
> {
  const extraParts = [focusQuery, areaFocus, categoryFocus && categoryFocus !== 'All' ? categoryFocus : '']
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  const extraSuffix = extraParts.length > 0 ? ` ${extraParts.join(' ')}` : '';

  const queryConfigs = [
    {
      label: 'Hyderabad Corporate, Tech Summits & Expos',
      categoryHint: 'Corporate & Tech',
      q: `Hyderabad (HITEX OR HICC OR "T-Hub" OR "corporate event" OR conference OR summit OR expo OR conclave) upcoming${extraSuffix}`,
    },
    {
      label: 'Hyderabad Kids, Family Carnivals & Workshops',
      categoryHint: 'Kids & Family',
      q: `Hyderabad ("kids event" OR "kids carnival" OR "family festival" OR children OR "play" OR "summer camp" OR "kids workshop")${extraSuffix}`,
    },
    {
      label: 'Hyderabad Marathons, 10K/5K Runs & Cyclothons',
      categoryHint: 'Marathon & Fitness',
      q: `Hyderabad (marathon OR "10K" OR "5K" OR walkathon OR cyclothon OR "running event" OR "fitness fest") upcoming${extraSuffix}`,
    },
    {
      label: 'Hyderabad Schools, Colleges & University Events',
      categoryHint: 'Schools, Colleges & Universities',
      q: `Hyderabad (school OR college OR university OR "college fest" OR "annual day" OR "campus fest" OR "IIIT Hyderabad" OR "BITS Hyderabad" OR "Osmania" OR "JNTU" OR "ISB" OR "CBIT") (event OR fest OR carnival OR expo OR sports) upcoming${extraSuffix}`,
    },
    {
      label: 'Hyderabad Food, Organic & Lifestyle Exhibitions',
      categoryHint: 'Food & Lifestyle',
      q: `Hyderabad ("food festival" OR "flea market" OR "farmers market" OR "organic market" OR "lifestyle exhibition" OR "wellness fest")${extraSuffix}`,
    },
    {
      label: 'Hyderabad Ticketed & Public Weekend Events',
      categoryHint: 'Community & Cultural',
      q: `Hyderabad upcoming events (site:bookmyshow.com OR site:allevents.in OR site:townscript.com OR site:district.in OR site:insider.in OR "this weekend")${extraSuffix}`,
    },
  ];

  if (focusQuery?.trim() || areaFocus?.trim() || (categoryFocus && categoryFocus !== 'All')) {
    const focusParts = [
      focusQuery,
      areaFocus,
      categoryFocus === 'Schools, Colleges & Universities'
        ? 'school college university campus fest annual day'
        : categoryFocus && categoryFocus !== 'All'
        ? categoryFocus
        : '',
    ].filter(Boolean);
    queryConfigs.unshift({
      label: `Targeted Search: ${[focusQuery, categoryFocus !== 'All' ? categoryFocus : '', areaFocus].filter(Boolean).join(' · ')}`,
      categoryHint: categoryFocus && categoryFocus !== 'All' ? categoryFocus : 'Hyderabad Search',
      q: `Hyderabad ${focusParts.join(' ')} upcoming events`,
    });
  }

  const items: {
    title: string;
    link: string;
    pubDate: string;
    source: string;
    categoryHint: string;
    queryLabel: string;
  }[] = [];
  const seenLinks = new Set<string>();
  const seenTitles = new Set<string>();

  await Promise.all(
    queryConfigs.map(async (cfg) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(cfg.q)}&hl=en-IN&gl=IN&ceid=IN:en`;
        const resp = await fetch(rssUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': 'SidsFarm-HyderabadEvents/1.0' },
        });
        if (!resp.ok) return;
        const xml = await resp.text();
        const itemMatches = xml.matchAll(/<item>([\s\S]*?)<\/item>/g);
        let count = 0;
        for (const m of itemMatches) {
          if (count >= 8) break;
          const block = m[1];
          const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
          const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
          const rawPubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
          const rawSource = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '';
          const title = decodeXmlEntities(rawTitle);
          const link = decodeXmlEntities(rawLink);
          const pubDate = decodeXmlEntities(rawPubDate);
          const source = decodeXmlEntities(rawSource) || extractDomain(link);
          const titleKey = title.toLowerCase().slice(0, 90);
          if (!title || !link.startsWith('http') || seenLinks.has(link) || seenTitles.has(titleKey)) continue;
          seenLinks.add(link);
          seenTitles.add(titleKey);
          items.push({
            title,
            link,
            pubDate,
            source,
            categoryHint: cfg.categoryHint,
            queryLabel: cfg.label,
          });
          count++;
        }
      } catch {
        // Continue cleanly across remaining feeds
      } finally {
        clearTimeout(timer);
      }
    })
  );

  items.sort((a, b) => {
    const ta = Date.parse(a.pubDate) || 0;
    const tb = Date.parse(b.pubDate) || 0;
    return tb - ta;
  });

  return items.slice(0, 42);
}

export async function scanHyderabadUpcomingEvents(options?: {
  focusQuery?: string;
  categoryFocus?: string;
  areaFocus?: string;
  force?: boolean;
}) {
  const ai = getAiClient();
  const focusQuery = String(options?.focusQuery || '').trim();
  const categoryFocus = String(options?.categoryFocus || '').trim();
  const areaFocus = String(options?.areaFocus || '').trim();
  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);

  // Fetch live Hyderabad event announcements across corporate, kids, marathons, food & ticketing RSS (zero Gemini quota cost)
  const rssHeadlines = await fetchLiveHyderabadEventHeadlines(focusQuery, categoryFocus, areaFocus);
  const headlineSignature = rssHeadlines
    .slice(0, 10)
    .map((h) => h.title)
    .join('|');
  const cacheKey = `${focusQuery.toLowerCase()}|${categoryFocus.toLowerCase()}|${areaFocus.toLowerCase()}`;

  if (!options?.force) {
    const cached = hyderabadEventsCache.get(cacheKey);
    const ageMs = cached ? Date.now() - cached.timestamp : Number.POSITIVE_INFINITY;
    const withinShortTtl = ageMs < HYDERABAD_EVENTS_CACHE_TTL_MS;
    const sameLiveHeadlines =
      Boolean(cached && headlineSignature && cached.headlineSignature === headlineSignature) &&
      ageMs < HYDERABAD_EVENTS_UNCHANGED_RSS_TTL_MS;

    if (cached && (withinShortTtl || sameLiveHeadlines)) {
      return {
        ...cached.payload,
        scannedAt: nowIso,
        rssHeadlineCount: rssHeadlines.length || cached.payload.rssHeadlineCount,
      };
    }
  }

  const prompt = `You are Sid's Farm Hyderabad Field Events & BTL Opportunity Intelligence Scanner.
Current date: ${todayIso} (timestamp: ${nowIso}).

MISSION:
Discover REAL, UPCOMING & ACTIVE public & campus events happening in Hyderabad (including HITEX, HICC Novotel, T-Hub, Gachibowli Stadium, Necklace Road / People's Plaza, KBR Park, Jubilee/Banjara Hills, Secunderabad, Kukatpally, Kokapet, gated community carnivals, mall pop-ups, and Hyderabad schools, colleges & universities) that Sid's Farm's Leadership, Marketing Executives, and Field Interns can scout or partner with for BTL stalls, tastings, app installs, and community activations.

COVER ALL PRIORITY EVENT TYPES:
1. Corporate & Tech (IT park activations, conferences, B2B/startup summits, HITEX/HICC expos)
2. Kids & Family (children's festivals, family carnivals, parenting workshops, gated community kids melas)
3. Marathon & Fitness (Hyderabad marathons, 5K/10K runs, walkathons, cyclothons, wellness mornings)
4. Schools, Colleges & Universities (school annual days, school carnivals/science fairs, inter-school sports meets, college cultural & tech fests, university campus expos across IIIT-H, BITS Pilani Hyderabad, ISB, Osmania, JNTU, CBIT, UoH, Mahindra University, Woxsen, Oakridge, CHIREC, DPS, Meridian, etc.)
5. Food & Lifestyle (farmers markets, flea markets, culinary fests, organic/clean-food pop-ups, exhibitions)
6. Community & Cultural (concerts, cultural fests, weekend markets)
${focusQuery ? `\nUSER FOCUS QUERY: "${focusQuery}"` : ''}
${categoryFocus && categoryFocus !== 'All' ? `\nPRIORITY CATEGORY: ${categoryFocus}` : ''}
${areaFocus && areaFocus !== 'All Hyderabad' ? `\nPRIORITY HYDERABAD MICRO-AREA: ${areaFocus}` : ''}

LIVE EXTERNAL HYDERABAD EVENT HEADLINES & ANNOUNCEMENTS (${rssHeadlines.length} real web/news items fetched live):
${rssHeadlines.length > 0 ? JSON.stringify(rssHeadlines, null, 2) : 'Use live Google Search grounding to retrieve upcoming Hyderabad events.'}

STRICT GROUNDING RULES:
- Include ONLY real events found in live Google Search grounding or the live web feed context above.
- NEVER fabricate or invent fake events, fake venues, or fake URLs.
- Every item MUST include a real sourceUrl from the live feed context or Google Search grounding.
- Exclude past events clearly from prior years unless it is an upcoming edition explicitly scheduled ahead.
- For each event, provide actionable BTL scouting value: expected audienceFit, likely venue/area in Hyderabad, and a crisp btlPitchIdea tailored to Sid's Farm (pure A2 milk, paneer, curd, ghee, butter, kids nutrition, campus flavored milk/curd sampling, or runner recovery hydration).
- Aim for 12 to 20 distinct upcoming Hyderabad events spread across Corporate & Tech, Kids & Family, Marathon & Fitness, Schools, Colleges & Universities, Food & Lifestyle, and Community & Cultural.

OUTPUT FORMAT:
Return ONLY valid JSON matching:
{
  "citySummary": "2-3 sentence briefing on upcoming event clusters across Hyderabad right now (corporate expos, kids carnivals, marathons, school/college/university fests, and weekend markets) and best BTL scouting zones.",
  "events": [
    {
      "title": "Exact event name",
      "category": "Corporate & Tech | Kids & Family | Marathon & Fitness | Schools, Colleges & Universities | Food & Lifestyle | Community & Cultural | Other",
      "eventDateText": "Human-readable date or weekend window (e.g., Dec 20–21, 2026 or Upcoming Weekend)",
      "sortDateIso": "YYYY-MM-DD best estimate of start date, or empty string if unconfirmed",
      "timeWindow": "Morning 6:00 AM - 10:00 AM / Full Day / Weekend Evening, etc.",
      "venue": "Specific Hyderabad venue or campus (e.g., HITEX Exhibition Centre, IIIT Hyderabad, BITS Pilani Hyderabad, Oakridge International School)",
      "area": "Hyderabad locality (e.g., Hitec City / Madhapur, Gachibowli / Financial Dist, Necklace Rd / Central, Jubilee / Banjara Hills)",
      "organizer": "Organizer, institution, or host name if mentioned",
      "expectedFootfall": "Realistic estimate band from announcement (e.g., 2,000+ runners or 500+ students & parents)",
      "entryType": "Free Entry | Ticketed | Registration | Corporate Pass | Campus Event",
      "audienceFit": "Target demographic (e.g., School Parents & Kids, College Students & Youth, Tech Professionals, Runners)",
      "btlPitchIdea": "1-sentence Sid's Farm BTL activation idea (e.g., Early-morning chilled A2 milk & paneer sampling booth near finish zone or campus fest stall)",
      "summary": "2-sentence factual overview of the event from source.",
      "sourceTitle": "News/portal source name",
      "sourceUrl": "Real https:// URL from live feed or search results"
    }
  ]
}`;

  let groundedResponse: any = null;
  let structuredJsonFromLiveRss = false;
  let usedModel = AI_MODEL_NAME;
  let lastErr: any;

  // Step 1: Try Google Search Grounding if not in cooldown
  if (Date.now() >= googleSearchCooldownUntil) {
    const modelsToTry = [AI_MODEL_NAME, MARKET_PULSE_FALLBACK_MODEL];
    for (let i = 0; i < modelsToTry.length; i++) {
      const model = modelsToTry[i];
      const isFallback = i > 0;
      try {
        groundedResponse = await withAiRetry(
          () =>
            ai.models.generateContent({
              model,
              contents: prompt,
              config: {
                ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
                tools: [{ googleSearch: {} }],
              },
            }),
          0
        );
        usedModel = model;
        break;
      } catch (err: any) {
        lastErr = err;
        const status = Number(err?.status || err?.code || 0);
        if (isQuotaOrRateLimitError(err)) {
          googleSearchCooldownUntil = Date.now() + GOOGLE_SEARCH_QUOTA_COOLDOWN_MS;
          console.warn(
            `Google Search Grounding quota/rate-limit hit on ${model} for Hyderabad Events; falling back to live RSS + Gemini synthesis.`
          );
          break;
        }
        const canFallback =
          !isFallback &&
          (status === 503 || status === 404 || /not found|overload|unavailable/i.test(String(err?.message || '')));
        if (canFallback) {
          continue;
        }
        break;
      }
    }
  }

  // Step 2: Live RSS + Gemini Structured JSON fallback when Search Grounding is unavailable/quota-limited
  if (!groundedResponse && rssHeadlines.length > 0) {
    try {
      groundedResponse = await generateContentWithFallback(ai, (model, isFallback) => ({
        model,
        contents: prompt,
        config: {
          ...(isFallback ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
          responseMimeType: 'application/json',
          responseSchema: HYDERABAD_EVENTS_RESPONSE_SCHEMA,
        },
      }));
      usedModel = `${FALLBACK_AI_MODEL_NAME} (live-web-rss)`;
      structuredJsonFromLiveRss = true;
    } catch (rssErr: any) {
      lastErr = rssErr;
    }
  }

  if (!groundedResponse) {
    const formatted = formatAiError(lastErr);
    const cleanErr = new Error(formatted.message) as Error & { status?: number };
    cleanErr.status = formatted.status;
    throw cleanErr;
  }

  const rawText = String(groundedResponse.text ?? '').trim();
  const groundingMeta = groundedResponse.candidates?.[0]?.groundingMetadata;
  const groundingChunks: any[] = Array.isArray(groundingMeta?.groundingChunks)
    ? groundingMeta.groundingChunks
    : [];
  const rawSearchQueries: string[] = Array.isArray(groundingMeta?.webSearchQueries)
    ? groundingMeta.webSearchQueries.map((q: any) => String(q || '').trim()).filter(Boolean)
    : [];
  const searchQueries =
    rawSearchQueries.length > 0
      ? rawSearchQueries
      : Array.from(new Set(rssHeadlines.map((r) => r.queryLabel))).slice(0, 6);

  const webSourcesMap = new Map<string, { title: string; url: string; domain: string }>();
  for (const ch of groundingChunks) {
    const uri = String(ch?.web?.uri || '').trim();
    const title = String(ch?.web?.title || '').trim();
    if (uri && /^https?:\/\//i.test(uri) && !webSourcesMap.has(uri)) {
      webSourcesMap.set(uri, {
        title: title || extractDomain(uri),
        url: uri,
        domain: extractDomain(uri),
      });
    }
  }
  for (const rss of rssHeadlines) {
    if (!webSourcesMap.has(rss.link)) {
      webSourcesMap.set(rss.link, {
        title: `${rss.source}: ${rss.title}`.slice(0, 120),
        url: rss.link,
        domain: extractDomain(rss.link),
      });
    }
  }
  const webSources = Array.from(webSourcesMap.values()).slice(0, 22);

  let parsed: Record<string, any> | null = null;
  try {
    parsed = parseJsonResponse<Record<string, any>>(rawText);
  } catch {
    parsed = null;
  }

  if (!structuredJsonFromLiveRss && (!parsed || !Array.isArray(parsed.events))) {
    try {
      const structuredResp = await generateContentWithFallback(ai, (model) => ({
        model,
        contents: `Convert this grounded Hyderabad upcoming events research into clean structured JSON without losing any verified event titles, dates, venues, or URLs:

RESEARCH TEXT:
${rawText}

VERIFIED WEB SOURCES:
${JSON.stringify(webSources, null, 2)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: HYDERABAD_EVENTS_RESPONSE_SCHEMA,
        },
      }));
      parsed = parseJsonResponse<Record<string, any>>(structuredResp.text);
    } catch {
      parsed = {
        citySummary: rawText.slice(0, 700),
        events: [],
      };
    }
  }

  const rawEvents = Array.isArray(parsed?.events) ? parsed.events : [];
  const seenEventIds = new Set<string>();
  const events = rawEvents
    .map((ev: any, idx: number) => {
      const title = String(ev?.title || '').trim();
      const summary = String(ev?.summary || '').trim();
      if (!title && !summary) return null;

      let sourceUrl = String(ev?.sourceUrl || '').trim();
      if (!/^https?:\/\//i.test(sourceUrl)) {
        const keywords = title
          .toLowerCase()
          .split(/\s+/)
          .filter((w) => w.length >= 4)
          .slice(0, 3);
        const matchedSource = webSources.find((w) =>
          keywords.some((kw) => w.title.toLowerCase().includes(kw))
        );
        sourceUrl =
          matchedSource?.url ||
          webSources[idx % Math.max(1, webSources.length)]?.url ||
          `https://www.google.com/search?q=${encodeURIComponent(`${title} Hyderabad event`)}`;
      }

      const venue = String(ev?.venue || 'Hyderabad Venue').trim().slice(0, 140);
      const eventDateText = String(ev?.eventDateText || 'Upcoming').trim().slice(0, 80);
      const category = normalizeHyderabadCategory(
        String(ev?.category || ''),
        `${title} ${summary} ${venue}`
      );
      const area = normalizeHyderabadArea(String(ev?.area || ''), `${venue} ${title}`);
      const sortDateIso = normalizeIsoEventDate(String(ev?.sortDateIso || ''), eventDateText);
      const id = `hyd_${hashStableId(`${title}|${venue}|${sortDateIso || eventDateText}`).replace(/^mru_/, '')}`;
      if (seenEventIds.has(id)) return null;
      seenEventIds.add(id);

      return {
        id,
        title: title.slice(0, 200),
        category,
        eventDateText,
        sortDateIso,
        timeWindow: String(ev?.timeWindow || 'Check listing').trim().slice(0, 80),
        venue,
        area,
        city: 'Hyderabad',
        organizer: String(ev?.organizer || '').trim().slice(0, 120),
        expectedFootfall: String(ev?.expectedFootfall || 'Open public crowd').trim().slice(0, 80),
        entryType: String(ev?.entryType || 'Check listing').trim().slice(0, 60),
        audienceFit: String(ev?.audienceFit || 'Hyderabad Residents & Families').trim().slice(0, 120),
        btlPitchIdea: String(ev?.btlPitchIdea || 'Set up Sid’s Farm taste sampling & QR app install counter.').trim().slice(0, 280),
        summary: (summary || `${title} at ${venue}, ${area}.`).slice(0, 500),
        sourceTitle: String(ev?.sourceTitle || extractDomain(sourceUrl)).trim().slice(0, 100),
        sourceUrl: sourceUrl.slice(0, 600),
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
      };
    })
    .filter((x: any): x is NonNullable<typeof x> => Boolean(x))
    .slice(0, 28);

  const resultPayload = {
    modelVersion: usedModel,
    scannedAt: nowIso,
    citySummary:
      String(parsed?.citySummary || '').trim() ||
      `Live Hyderabad upcoming events radar scanned ${events.length} opportunities across corporate expos, kids carnivals, marathons, schools, colleges, universities, and community markets.`,
    events,
    webSources,
    searchQueries,
    rssHeadlineCount: rssHeadlines.length,
  };

  hyderabadEventsCache.set(cacheKey, {
    timestamp: Date.now(),
    headlineSignature,
    payload: resultPayload,
  });

  return resultPayload;
}



