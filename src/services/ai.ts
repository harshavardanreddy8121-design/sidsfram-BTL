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
export const FALLBACK_AI_MODEL_NAME = 'gemini-3.1-flash-lite';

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
      return await withAiRetry(() => ai.models.generateContent(buildParams(model, isFallback)), isFallback ? 1 : 2);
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
