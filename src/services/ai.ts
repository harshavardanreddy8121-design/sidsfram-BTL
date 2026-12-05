import { GoogleGenAI, Type } from '@google/genai';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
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

async function withAiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastError = err;
      const msg = String(err?.message || '');
      const status = Number(err?.status || err?.code || 0);
      const isRetryable =
        status === 429 ||
        status === 500 ||
        status === 503 ||
        /429|503|rate limit|temporarily|ECONNRESET|ETIMEDOUT|fetch failed/i.test(msg);
      if (!isRetryable || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 600 * Math.pow(2, attempt)));
    }
  }
  throw lastError;
}

const SIDS_FARM_BRAND_CONTEXT = `COMPANY CONTEXT (sidsfarm.com):
- Sid's Farm Private Limited (founded 2013 by Dr. Kishore Indukuri, IIT Kharagpur & UMass Amherst alumnus, HQ Hyderabad).
- Promise: Pure, batch-tested dairy — no antibiotics, no induced hormones, no preservatives, no adulterants. Every milk batch undergoes 45+ daily quality tests (10,000+ tests/day); A2 Desi Cow Milk is RTPCR verified; Ghee is Gas Chromatography tested; Cereals are tested for 200+ pesticides & 7 heavy metals.
- Footprint: 60,000+ families served daily (4:00 AM–7:30 AM D2C delivery) across Hyderabad, Bengaluru, Pune & Vijayawada, plus quick-commerce (Zepto, Blinkit, Swiggy Instamart, BigBasket) and pan-India Ghee & Cereals.
- Core Categories: Milk (A2 Desi Cow, Buffalo, Cow, Toned, Double Toned A2 Buffalo, Skim), Daily Pro+ (High Protein Milk 25g protein, High Protein Toned Milk, High Protein Curd), Curd (Buffalo, Cow, Probiotic 10^8 CFU, 1kg Tub), Ghee (Desi Cow, Cow, Buffalo, Spout packs), Butter (Salted & Cultured Cow/Buffalo), Malai Paneer, Beverages (Buttermilk, Sweet Lassi), and Cereals (Honey Fruit & Nut Muesli, Choco Ragi Crunchers, Mango Millet Pops).`;

export async function analyzeEventPhoto(
  imageBase64: string,
  mimeType: string,
  eventContext: { eventName: string; category: string; venueName: string; mediaCategory: string }
) {
  const ai = getAiClient();

  const prompt = `You are a retail & BTL dairy marketing auditor for Sids Farm.
Analyze this field marketing photograph from event "${eventContext.eventName}" (${eventContext.category} at ${eventContext.venueName}).
Photo category: ${eventContext.mediaCategory}.

STRICT PRIVACY RULE: Do NOT identify, name, describe personal traits of, or speculate about individual customers or bystanders. Focus strictly on branding visibility, product placement, display quality, promotional activities, and competitor shelf/activity visibility.`;

  const response = await withAiRetry(() =>
    ai.models.generateContent({
      model: AI_MODEL_NAME,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: mimeType || 'image/jpeg',
              data: imageBase64,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            brandingVisibility: {
              type: Type.STRING,
              description: 'Assessment of Sids Farm or brand signage, canopy, and visual prominence.',
            },
            productPlacement: {
              type: Type.STRING,
              description: 'Assessment of chilled bottle, dairy product, or sampling tray arrangement.',
            },
            displayQuality: {
              type: Type.STRING,
              description: 'Cleanliness, lighting, ice/chilling presentation, and overall execution standard.',
            },
            activitiesObserved: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of observable BTL execution activities (e.g., product sampling, shelf talkers).',
            },
            competitorVisibility: {
              type: Type.STRING,
              description: 'Any visible competitor dairy brands, promotions, or shelf presence if observable; otherwise None observed.',
            },
            summary: {
              type: Type.STRING,
              description: 'Concise 2-sentence operational summary of the photo.',
            },
          },
          required: [
            'brandingVisibility',
            'productPlacement',
            'displayQuality',
            'activitiesObserved',
            'competitorVisibility',
            'summary',
          ],
        },
      },
    })
  );

  const parsed = parseJsonResponse<Record<string, any>>(response.text);
  return {
    ...parsed,
    analyzedAt: new Date().toISOString(),
  };
}

export async function classifyCustomerFeedback(feedbackText: string, product: string) {
  const ai = getAiClient();

  const response = await withAiRetry(() =>
    ai.models.generateContent({
      model: AI_MODEL_NAME,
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
    })
  );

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

  const response = await withAiRetry(() =>
    ai.models.generateContent({
      model: AI_MODEL_NAME,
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
  })
  );

  return parseJsonResponse(response.text);
}

export async function generateCrossEventInsights(dataset: {
  events: Record<string, unknown>[];
  feedback: Record<string, unknown>[];
  sales: Record<string, unknown>[];
  competitors: Record<string, unknown>[];
}) {
  const ai = getAiClient();

  const response = await withAiRetry(() =>
    ai.models.generateContent({
      model: AI_MODEL_NAME,
    contents: `Analyze Sids Farm's consolidated BTL marketing database across all recorded events.
Strictly cite only figures and patterns supported by these records. Distinguish recorded facts, customer opinions, and AI recommendations.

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
${JSON.stringify(dataset.competitors, null, 2)}`,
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
          'marketingRecommendations',
        ],
      },
    },
  })
  );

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
  }
) {
  const ai = getAiClient();

  const sanitizedFeedback = dbContext.feedback.map((f) => ({
    feedbackCode: f.feedbackCode,
    eventId: f.eventId,
    location: f.location,
    product: f.product,
    date: f.feedbackDate,
    category: f.category,
    sentiment: f.sentiment,
    severity: f.severity,
    text: f.feedbackText,
  }));

  const contextBlock = `LIVE SIDS FARM BTL DATABASE SNAPSHOT:
- Events (${dbContext.events.length}): ${JSON.stringify(dbContext.events)}
- Customer Feedback (${sanitizedFeedback.length}): ${JSON.stringify(sanitizedFeedback)}
- Sales Records (${dbContext.sales.length}): ${JSON.stringify(dbContext.sales)}
- Product Trials (${dbContext.trials.length}): ${JSON.stringify(dbContext.trials)}
- Total Leads Recorded: ${dbContext.leadsCount}
- Competitor Observations (${dbContext.competitors.length}): ${JSON.stringify(dbContext.competitors)}`;

  const conversationStr = history
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.text}`)
    .join('\n');

  const response = await withAiRetry(() =>
    ai.models.generateContent({
      model: AI_MODEL_NAME,
      contents: `${contextBlock}

RECENT CONVERSATION:
${conversationStr}

LEADERSHIP QUESTION:
${question}`,
      config: {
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
                  sourceType: { type: Type.STRING, description: 'Event | Feedback | Sales | Competitor' },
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
    })
  );

  return parseJsonResponse(response.text);
}
