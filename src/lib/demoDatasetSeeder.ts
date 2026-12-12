import {
  collection,
  doc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { DbUser, TRAVEL_RATE_PER_KM } from '../types';
import { getTodayIsoLocal, getWeekBounds } from './weekUtils';

function shiftIso(baseIso: string, deltaDays: number): string {
  const parts = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function trunc(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

async function commitBatch(stepName: string, batch: ReturnType<typeof writeBatch>) {
  try {
    await batch.commit();
  } catch (err) {
    if (err && typeof err === 'object') {
      (err as any).batchStep = stepName;
    }
    throw err;
  }
}

export interface OneMonthSeedResult {
  eventsCount: number;
  salesCount: number;
  feedbackCount: number;
  trialsCount: number;
  couponsCount: number;
  rechargesCount: number;
  leadsCount: number;
  competitorsCount: number;
  attendanceCount: number;
  travelTripsCount: number;
  reportsCount: number;
}

export async function writeOneMonthDemoDataset(params: {
  uid: string;
  currentUser: DbUser;
  authorizedUids: string[];
}): Promise<OneMonthSeedResult> {
  const { uid, currentUser, authorizedUids } = params;
  const userName = trunc(currentUser.name || 'Executive Lead', 120) || 'Executive Lead';
  const userTier = currentUser.memberTier === 'Intern' ? 'Intern' : 'Full-Timer';

  const todayIso = getTodayIsoLocal();
  const currentWeek = getWeekBounds(todayIso);
  const curMon = currentWeek.startDate;

  // Week -4 (approx 24-28 days ago)
  const w4Fri = shiftIso(curMon, -24);
  const w4Sat = shiftIso(curMon, -23);
  const w4Sun = shiftIso(curMon, -22);

  // Week -3 (approx 17-21 days ago)
  const w3Fri = shiftIso(curMon, -17);
  const w3Sat = shiftIso(curMon, -16);
  const w3Sun = shiftIso(curMon, -15);

  // Week -2 (approx 10-14 days ago)
  const w2Fri = shiftIso(curMon, -10);
  const w2Sat = shiftIso(curMon, -9);
  const w2Sun = shiftIso(curMon, -8);

  // Week -1 (approx 3-7 days ago)
  const w1Fri = shiftIso(curMon, -3);
  const w1Sat = shiftIso(curMon, -2);
  const w1Sun = shiftIso(curMon, -1);

  // Current Week dates (guaranteed inside currentWeek and including todayIso)
  const curEnd = currentWeek.endDate;
  const curFri = shiftIso(curMon, 4) <= curEnd ? shiftIso(curMon, 4) : curEnd;
  const runTag = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const dId = (suffix: string) => `demo_${runTag}_${suffix}`;
  const evIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => dId(`ev_${n}`));

  const demoEvents = [
    {
      id: evIds[0],
      eventCode: 'SF-BTL-2026-001',
      fmNumber: 'FM-1008',
      name: 'My Home Avatar Morning Dairy Tasting',
      category: 'Community Activation',
      eventDate: w4Fri,
      endDate: w4Sun,
      weekendDays: ['Friday', 'Saturday', 'Sunday'],
      planningDay: 'Thursday',
      plannedDate: shiftIso(w4Fri, -1),
      startTime: '06:30',
      endTime: '10:30',
      location: 'Puppalaguda, Hyderabad',
      venueName: 'My Home Avatar Central Clubhouse',
      targetAudience: 'Young tech families & health-conscious apartment residents',
      actualFootfall: 410,
      teamLeaderId: uid,
      teamLeaderName: 'Karthik Rao',
      pocName: 'Karthik Rao',
      assignedMemberNames: ['Karthik Rao', 'Priya Sharma', 'Rohan Kulkarni', userName],
      weekKey: getWeekBounds(w4Fri).weekKey,
      samplesDistributed: 345,
      eventBudget: 24000,
      eventExpenses: 11800,
      objectives: 'Drive A2 Desi Cow Milk & Buffalo Cup Curd morning trial subscriptions.',
      description: '3-day courtyard canopy with chilled glass bottles, instant QR app onboarding, and milk purity explainer cards.',
      status: 'COMPLETED',
      reportStatus: 'EMAILED',
    },
    {
      id: evIds[1],
      eventCode: 'SF-BTL-2026-002',
      fmNumber: 'FM-1009',
      name: 'Ratnadeep Jubilee Hills Ghee & Butter Fest',
      category: 'Retail Store Activation',
      eventDate: w4Sat,
      endDate: w4Sun,
      weekendDays: ['Saturday', 'Sunday'],
      planningDay: 'Thursday',
      plannedDate: shiftIso(w4Fri, -1),
      startTime: '16:00',
      endTime: '20:30',
      location: 'Jubilee Hills, Hyderabad',
      venueName: 'Ratnadeep Select Road No. 45',
      targetAudience: 'Premium weekend grocery shoppers',
      actualFootfall: 460,
      teamLeaderId: uid,
      teamLeaderName: 'Arjun Nair',
      pocName: 'Arjun Nair',
      assignedMemberNames: ['Arjun Nair', 'Ananya Intern'],
      weekKey: getWeekBounds(w4Sat).weekKey,
      samplesDistributed: 330,
      eventBudget: 18000,
      eventExpenses: 10500,
      objectives: 'Accelerate Desi Cow Ghee & Cultured Buffalo Butter modern trade velocity.',
      description: 'Dedicated retail end-cap sampling kiosk beside dairy chillers with aroma test & price-per-liter comparison.',
      status: 'COMPLETED',
      reportStatus: 'GENERATED',
    },
    {
      id: evIds[2],
      eventCode: 'SF-BTL-2026-003',
      fmNumber: 'FM-1012',
      name: 'Golds Gym Madhapur High-Protein Dairy Bar',
      category: 'Gym Activation',
      eventDate: w3Fri,
      endDate: w3Sat,
      weekendDays: ['Friday', 'Saturday'],
      planningDay: 'Wednesday',
      plannedDate: shiftIso(w3Fri, -2),
      startTime: '06:00',
      endTime: '10:30',
      location: 'Madhapur, Hyderabad',
      venueName: 'Golds Gym Hi-Tech City Main Road',
      targetAudience: 'Strength athletes, trainers & IT fitness members',
      actualFootfall: 325,
      teamLeaderId: uid,
      teamLeaderName: 'Sneha Reddy',
      pocName: 'Sneha Reddy',
      assignedMemberNames: ['Sneha Reddy', 'Meera Verma'],
      weekKey: getWeekBounds(w3Fri).weekKey,
      samplesDistributed: 280,
      eventBudget: 20000,
      eventExpenses: 9600,
      objectives: 'Launch High Protein Milk (250ml) & High Protein Curd among gym members.',
      description: 'Post-workout tasting counter serving chilled 25g-protein shots and grilled Malai Paneer cubes.',
      status: 'COMPLETED',
      reportStatus: 'EMAILED',
    },
    {
      id: evIds[3],
      eventCode: 'SF-BTL-2026-004',
      fmNumber: 'FM-1014',
      name: 'Prestige High Fields Weekend Dairy Bazaar',
      category: 'Community Activation',
      eventDate: w3Sat,
      endDate: w3Sun,
      weekendDays: ['Saturday', 'Sunday'],
      planningDay: 'Thursday',
      plannedDate: shiftIso(w3Fri, -1),
      startTime: '07:00',
      endTime: '12:00',
      location: 'Kokapet, Hyderabad',
      venueName: 'Prestige High Fields Amphitheatre Lawn',
      targetAudience: 'Affluent multi-tower families & parents',
      actualFootfall: 540,
      teamLeaderId: uid,
      teamLeaderName: 'Priya Sharma',
      pocName: 'Priya Sharma',
      assignedMemberNames: ['Priya Sharma', 'Karthik Rao', 'Rohan Kulkarni'],
      weekKey: getWeekBounds(w3Sat).weekKey,
      samplesDistributed: 430,
      eventBudget: 26000,
      eventExpenses: 13200,
      objectives: 'Acquire 60+ monthly A2 milk wallet recharges and issue Shadnagar Farm Visit passes.',
      description: 'Full Sids Farm canopy experience featuring cereals, curd, ghee & live antibiotic-free quality showcase.',
      status: 'COMPLETED',
      reportStatus: 'GENERATED',
    },
    {
      id: evIds[4],
      eventCode: 'SF-BTL-2026-005',
      fmNumber: 'FM-1018',
      name: 'Aparna Sarovar Zenith Morning Sampling',
      category: 'Community Activation',
      eventDate: w2Fri,
      endDate: w2Sun,
      weekendDays: ['Friday', 'Saturday', 'Sunday'],
      planningDay: 'Thursday',
      plannedDate: shiftIso(w2Fri, -1),
      startTime: '06:30',
      endTime: '10:30',
      location: 'Nallagandla, Hyderabad',
      venueName: 'Aparna Sarovar Zenith Courtyard',
      targetAudience: 'Young families & health-conscious apartment residents',
      actualFootfall: 510,
      teamLeaderId: uid,
      teamLeaderName: 'Karthik Rao',
      pocName: 'Karthik Rao',
      assignedMemberNames: ['Karthik Rao', 'Priya Sharma', 'Ananya Intern'],
      weekKey: getWeekBounds(w2Fri).weekKey,
      samplesDistributed: 425,
      eventBudget: 25000,
      eventExpenses: 12000,
      objectives: 'Drive A2 Desi Cow Milk & Buffalo Cup Curd trial subscriptions in gated community.',
      description: 'Morning tasting kiosk near Block A clubhouse with chilled bottle display and instant subscription onboarding.',
      status: 'COMPLETED',
      reportStatus: 'EMAILED',
    },
    {
      id: evIds[5],
      eventCode: 'SF-BTL-2026-006',
      fmNumber: 'FM-1019',
      name: 'Cult.fit Jubilee Hills Protein & Paneer Drive',
      category: 'Gym Activation',
      eventDate: w2Sun,
      endDate: w2Sun,
      weekendDays: ['Sunday'],
      planningDay: 'Thursday',
      plannedDate: shiftIso(w2Fri, -1),
      startTime: '06:00',
      endTime: '11:00',
      location: 'Jubilee Hills, Hyderabad',
      venueName: 'Cult.fit Road No. 36 Flagship',
      targetAudience: 'Runners, functional fitness members & coaches',
      actualFootfall: 345,
      teamLeaderId: uid,
      teamLeaderName: 'Sneha Reddy',
      pocName: 'Sneha Reddy',
      assignedMemberNames: ['Sneha Reddy', 'Meera Verma'],
      weekKey: getWeekBounds(w2Sun).weekKey,
      samplesDistributed: 295,
      eventBudget: 22000,
      eventExpenses: 11500,
      objectives: 'Promote High Protein Milk (250ml), Skim Milk & Malai Paneer among post-workout members.',
      description: 'Post-workout chilled protein bar & spiced paneer cube tasting counter at reception lounge.',
      status: 'COMPLETED',
      reportStatus: 'GENERATED',
    },
    {
      id: evIds[6],
      eventCode: 'SF-BTL-2026-007',
      fmNumber: 'FM-1024',
      name: 'Ratnadeep Kondapur Retail Shelf Activation',
      category: 'Retail Store Activation',
      eventDate: w1Fri,
      endDate: w1Sun,
      weekendDays: ['Friday', 'Saturday', 'Sunday'],
      planningDay: 'Thursday',
      plannedDate: shiftIso(w1Fri, -1),
      startTime: '16:00',
      endTime: '20:30',
      location: 'Kondapur, Hyderabad',
      venueName: 'Ratnadeep Supermarket Botanical Garden Rd',
      targetAudience: 'Evening grocery shoppers & families',
      actualFootfall: 585,
      teamLeaderId: uid,
      teamLeaderName: 'Arjun Nair',
      pocName: 'Arjun Nair',
      assignedMemberNames: ['Arjun Nair', 'Rohan Kulkarni'],
      weekKey: getWeekBounds(w1Fri).weekKey,
      samplesDistributed: 450,
      eventBudget: 21000,
      eventExpenses: 13800,
      objectives: 'Boost shelf velocity for Cow Ghee (500ml) & Honey Fruit & Nut Muesli and capture retail restocks.',
      description: 'Promoter desk beside dairy chiller with purity testing strip handouts and ghee aroma sampling.',
      status: 'COMPLETED',
      reportStatus: 'GENERATED',
    },
    {
      id: evIds[7],
      eventCode: 'SF-BTL-2026-008',
      fmNumber: 'FM-1026',
      name: 'Vijetha Supermarkets Gachibowli Dairy Fest',
      category: 'Retail Store Activation',
      eventDate: w1Sat,
      endDate: w1Sun,
      weekendDays: ['Saturday', 'Sunday'],
      planningDay: 'Wednesday',
      plannedDate: shiftIso(w1Fri, -2),
      startTime: '09:00',
      endTime: '14:00',
      location: 'Gachibowli, Hyderabad',
      venueName: 'Vijetha Mart Telecom Nagar',
      targetAudience: 'Morning household shoppers',
      actualFootfall: 470,
      teamLeaderId: uid,
      teamLeaderName: 'Priya Sharma',
      pocName: 'Priya Sharma',
      assignedMemberNames: ['Priya Sharma', 'Ananya Intern'],
      weekKey: getWeekBounds(w1Sat).weekKey,
      samplesDistributed: 380,
      eventBudget: 17000,
      eventExpenses: 9400,
      objectives: 'Expand Probiotic Cup Curd & Sweet Lassi trial conversions in Gachibowli retail catchment.',
      description: 'Store entrance tasting table paired with weekend breakfast combo shelf barkers.',
      status: 'COMPLETED',
      reportStatus: 'PENDING',
    },
    {
      id: evIds[8],
      eventCode: 'SF-BTL-2026-009',
      fmNumber: 'FM-1031',
      name: 'Shadnagar Organic Dairy Farm Visit',
      category: 'Farm Visit',
      eventDate: curMon,
      endDate: curMon,
      weekendDays: ['Friday'],
      planningDay: 'Thursday',
      plannedDate: shiftIso(curMon, -4),
      startTime: '07:00',
      endTime: '12:00',
      location: 'Shadnagar, Telangana',
      venueName: 'Sids Farm Partner Dairy & Testing Lab',
      targetAudience: 'Loyal subscribers & resident welfare association leads',
      actualFootfall: 195,
      teamLeaderId: uid,
      teamLeaderName: 'Karthik Rao',
      pocName: 'Karthik Rao',
      assignedMemberNames: ['Karthik Rao', 'Sneha Reddy', userName],
      weekKey: currentWeek.weekKey,
      samplesDistributed: 195,
      eventBudget: 15000,
      eventExpenses: 8500,
      objectives: 'Demonstrate 45+ parameter antibiotic-free milk testing lab and convert families to annual plans.',
      description: 'Guided farm walk, live milk quality lab testing demo, and wholesome breakfast tasting.',
      status: 'COMPLETED',
      reportStatus: 'EMAILED',
    },
    {
      id: evIds[9],
      eventCode: 'SF-BTL-2026-010',
      fmNumber: 'FM-1032',
      name: 'My Home Bhooja Weekend Dairy Carnival',
      category: 'Promotional Campaign',
      eventDate: curMon,
      endDate: curEnd,
      weekendDays: ['Friday', 'Saturday', 'Sunday'],
      planningDay: 'Thursday',
      plannedDate: todayIso,
      startTime: '07:30',
      endTime: '13:00',
      location: 'Raidurg, Hyderabad',
      venueName: 'My Home Bhooja Central Plaza',
      targetAudience: 'Premium gated community families & young parents',
      actualFootfall: 650,
      teamLeaderId: uid,
      teamLeaderName: 'Sneha Reddy',
      pocName: 'Sneha Reddy',
      assignedMemberNames: ['Sneha Reddy', 'Arjun Nair', 'Ananya Intern', 'Meera Verma', userName],
      weekKey: currentWeek.weekKey,
      samplesDistributed: 520,
      eventBudget: 28000,
      eventExpenses: 14200,
      objectives: 'Capture 100+ morning delivery subscriptions & showcase complete A2 + Daily Pro+ portfolio.',
      description: 'Flagship multi-product sampling carnival featuring A2 Milk, Buffalo Milk, High Protein Curd, Paneer, Ghee & Cereals.',
      status: 'IN_PROGRESS',
      reportStatus: 'GENERATED',
    },
    {
      id: evIds[10],
      eventCode: 'SF-BTL-2026-011',
      fmNumber: 'FM-1033',
      name: 'Lodha Bellezza KPHB Weekend Milk & Ghee Launch',
      category: 'Community Activation',
      eventDate: curFri,
      endDate: curEnd,
      weekendDays: ['Friday', 'Saturday', 'Sunday'],
      planningDay: 'Thursday',
      plannedDate: todayIso,
      startTime: '06:30',
      endTime: '11:00',
      location: 'KPHB Phase 4, Hyderabad',
      venueName: 'Lodha Bellezza Club Lounge Courtyard',
      targetAudience: 'High-rise apartment families & health-conscious parents',
      actualFootfall: 240,
      teamLeaderId: uid,
      teamLeaderName: 'Priya Sharma',
      pocName: 'Priya Sharma',
      assignedMemberNames: ['Priya Sharma', 'Rohan Kulkarni', userName],
      weekKey: currentWeek.weekKey,
      samplesDistributed: 180,
      eventBudget: 19000,
      eventExpenses: 7200,
      objectives: 'Launch A2 Desi Cow Milk & Desi Cow Ghee morning subscriptions with pre-booked farm coupons.',
      description: 'Scheduled current-week apartment launch booth with pre-registered society leads and tasting kits.',
      status: 'PLANNED',
      reportStatus: 'PENDING',
    },
  ];

  // -------------------- BATCH 1: Events + AI Analyses + Reports + Email Logs + Notifications --------------------
  const batch1 = writeBatch(db);

  for (const ev of demoEvents) {
    const { id, ...rest } = ev;
    const totalExp = Number(rest.eventExpenses || 0);
    const communityFeeInr = Math.round(totalExp * 0.62);
    const porterCostInr = Math.round(totalExp * 0.22);
    const miscExpenseInr = Math.max(0, totalExp - communityFeeInr - porterCostInr);
    batch1.set(doc(db, 'events', id), {
      ...rest,
      communityFeeInr,
      porterCostInr,
      miscExpenseInr,
      expenseNotes:
        'Venue/society stall fee, Porter goods transfer from marketing room to event venue, ice & tasting consumables.',
      closedAtIso: rest.status === 'COMPLETED' ? new Date().toISOString() : null,
      closedByName: rest.status === 'COMPLETED' ? rest.teamLeaderName : null,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Event AI Analyses (4 flagship events) + 1 Cross-Event Monthly Synthesis
  const aiCrossId = dId('ai_cross_1m');
  batch1.set(doc(db, 'ai_analyses', aiCrossId), {
    eventId: null,
    eventCode: null,
    eventName: null,
    analysisType: 'CROSS_EVENT',
    modelVersion: 'gemini-4-hydrogen',
    summary:
      'Over the 30-day BTL cycle across 10 Hyderabad activations (4,575 consumers reached, 3,655 samples poured), gated Community Activations and Promotional Carnivals delivered 2.1x higher subscription conversion than retail end-caps, led by A2 Desi Cow Milk (500ml), Malai Paneer (200g), and High Protein Milk (250ml). Morning 6:30–9:30 AM canopy slots outperformed evening retail shifts on app wallet recharges.',
    customerIntelligence: {
      topComplaints: [
        'Early-morning delivery delay after 7:30 AM raised twice in Nallagandla & Kondapur.',
        '2 corner pouch-seal leaks flagged on Buffalo Milk (500ml) during high-volume chiller loading.',
        'Price gap perception (INR 15–25 vs Heritage/Dodla) on 500ml Cow Ghee among walk-in retail shoppers.',
      ],
      packagingOpportunities: [
        'Strong demand for a 1-liter family glass bottle SKU for A2 Desi Cow Milk in My Home Bhooja & Prestige High Fields.',
        'Single-serve 250ml High Protein Milk combo packs resonated strongly at Golds Gym & Cult.fit.',
      ],
    },
    productIntelligence: {
      topPerformingProducts: [
        'A2 Desi Cow Milk (500ml) — Highest trial-to-purchase rate (58%) & #1 repeat subscription driver.',
        'Malai Paneer (200g) — Softness post-grilling praised across Gym & Community booths.',
        'Cow Ghee (500ml) & Desi Cow Ghee — Highest single-ticket retail revenue contributor.',
        'High Protein Milk (250ml) — 64% gym sampler conversion with strong trainer endorsement.',
      ],
      productsNeedingAttention: [
        'Buffalo Milk (500ml) — Corner seal integrity check needed before summer peak.',
      ],
      availabilityGaps: [
        'Honey Fruit & Nut Muesli stocked out by 10 AM at Prestige High Fields & Aparna Zenith.',
      ],
    },
    locationIntelligence: {
      formatComparison:
        'Community Activations & Carnivals achieved 41% trial-to-buyer conversion with INR 1,850 average wallet recharge, while Gyms excelled for Daily Pro+ SKUs and Retail Stores delivered strong Ghee/Butter off-take.',
      highPerformingLocations: [
        'Raidurg (My Home Bhooja) — 650 visitors, highest single-event app recharges.',
        'Nallagandla (Aparna Sarovar Zenith) — 510 visitors, strong RWA bulk inquiries.',
        'Kokapet (Prestige High Fields) — High family basket size & farm visit coupon uptake.',
      ],
      complaintHotspots: [
        'Kondapur Ratnadeep — Two chiller pouch-seal observations logged.',
        'Nallagandla — Morning delivery ETA consistency flagged by 2 existing subscribers.',
      ],
    },
    competitorIntelligence: {
      pricingPatterns:
        'Country Delight competes aggressively via 40% wallet cashback hooks (450ml packs vs Sids Farm 500ml), while Heritage Foods runs INR 20 festive tags on 500ml Ghee.',
    },
    visualMediaIntelligence: {
      overallSummary:
        '6 audited field photos across community canopies, gym bars, retail shelves, and Shadnagar farm tour show 92% brand visibility compliance and clean cold-chain handling.',
      attireComplianceSummary:
        'Field executives wore branded Sid’s Farm yellow/green polo shirts and ID lanyards across community & gym booths; one evening retail shift missed visible name badge.',
      recurringArrangementMistakes: [
        'Keep 1-liter tester placards eye-level rather than flat on the table edge during rush hours.',
      ],
      topCompliantAreas: [
        'Consistent ice-crate chilling temperature & clean sampling cup hygiene at morning booths.',
        'Prominent Sid’s Farm backdrop positioning near clubhouse entries.',
      ],
      actionableVisualRecommendations: [
        'Standardize portable A-frame price comparison standee (450ml vs 500ml honesty card) at all retail booths.',
      ],
    },
    marketingIntelligence: {
      recommendedActions: [
        'Scale 15-day A2 + Curd starter subscription bundles to counter Country Delight wallet cashback offers.',
        'Double Muesli & High Protein Milk inventory buffers for weekend gated community carnivals.',
        'Pair Shadnagar Farm Visit passes with family recharges >= INR 1,500 to lock 90-day retention.',
      ],
    },
    missingDataFlags: [],
    isDemo: true,
    createdBy: uid,
    authorizedUids,
    createdAt: serverTimestamp(),
  });

  const reportSpecs = [
    {
      repId: dId('rep_1'),
      aiId: dId('ai_ev_1'),
      emailId: dId('email_1'),
      ev: demoEvents[0],
      rev: 24840,
      units: 312,
      trials: 240,
      conv: 108,
      fbCount: 4,
      posPct: 75,
      status: 'EMAILED' as const,
      summary: 'Strong Week-4 launch at My Home Avatar with 410 visitors, 345 chilled A2 milk & curd samples, and INR 24,840 in spot sales plus 3 wallet recharges.',
      topProduct: 'A2 Desi Cow Milk (500ml)',
      recommendation: 'Schedule follow-up Tower-C door-drop with 15-day trial pass.',
    },
    {
      repId: dId('rep_2'),
      aiId: dId('ai_ev_3'),
      emailId: dId('email_2'),
      ev: demoEvents[2],
      rev: 22950,
      units: 195,
      trials: 185,
      conv: 118,
      fbCount: 3,
      posPct: 100,
      status: 'EMAILED' as const,
      summary: 'High-Protein gym activation at Golds Gym Madhapur converted 64% of samplers into buyers of High Protein Milk (250ml) & Malai Paneer (200g).',
      topProduct: 'High Protein Milk (250ml)',
      recommendation: 'Place recurring 15-day cooler standee with gym trainer referral code.',
    },
    {
      repId: dId('rep_3'),
      aiId: dId('ai_ev_5'),
      emailId: dId('email_3'),
      ev: demoEvents[4],
      rev: 26395,
      units: 365,
      trials: 250,
      conv: 112,
      fbCount: 4,
      posPct: 75,
      status: 'EMAILED' as const,
      summary: 'Aparna Sarovar Zenith 3-day morning sampling reached 510 residents, driving INR 26,395 spot sales and INR 4,500 wallet recharges.',
      topProduct: 'A2 Desi Cow Milk (500ml)',
      recommendation: 'Address morning delivery cut-off feedback for Block B & scale 1L bottle pre-orders.',
    },
    {
      repId: dId('rep_4'),
      aiId: dId('ai_ev_7'),
      emailId: null,
      ev: demoEvents[6],
      rev: 46204,
      units: 148,
      trials: 210,
      conv: 74,
      fbCount: 3,
      posPct: 33,
      status: 'GENERATED' as const,
      summary: 'Ratnadeep Kondapur retail activation led all stores in revenue (INR 46,204) driven by Cow Ghee (500ml) & Cultured Buffalo Butter restock orders.',
      topProduct: 'Cow Ghee (500ml)',
      recommendation: 'Audit Buffalo Milk pouch seals in chiller crate & highlight 500ml vs competitor 450ml value.',
    },
    {
      repId: dId('rep_5'),
      aiId: dId('ai_ev_9'),
      emailId: dId('email_4'),
      ev: demoEvents[8],
      rev: 27831,
      units: 309,
      trials: 165,
      conv: 98,
      fbCount: 2,
      posPct: 100,
      status: 'EMAILED' as const,
      summary: 'Shadnagar Dairy Farm Visit showcased live 45-parameter antibiotic residue testing to RWA leads, generating 100% positive trust sentiment.',
      topProduct: 'A2 Desi Cow Milk (500ml)',
      recommendation: 'Capture short video testimonials from visiting apartment committee leads.',
    },
    {
      repId: dId('rep_6'),
      aiId: dId('ai_ev_10'),
      emailId: null,
      ev: demoEvents[9],
      rev: 67180,
      units: 676,
      trials: 520,
      conv: 248,
      fbCount: 5,
      posPct: 60,
      status: 'GENERATED' as const,
      summary: 'Current-week flagship carnival at My Home Bhooja engaged 650 residents with INR 67,180 spot sales plus INR 6,000+ wallet recharges.',
      topProduct: 'Cultured Buffalo Butter',
      recommendation: 'Double 1-liter bottle pre-order sheets and deploy extra pouch clips on high-volume bundles.',
    },
  ];

  for (const r of reportSpecs) {
    batch1.set(doc(db, 'ai_analyses', r.aiId), {
      eventId: r.ev.id,
      eventCode: r.ev.eventCode,
      eventName: r.ev.name,
      analysisType: 'EVENT',
      modelVersion: 'gemini-4-hydrogen',
      summary: r.summary,
      customerIntelligence: {
        sentimentBreakdown: `${r.posPct}% Positive across ${r.fbCount} logged customer interactions.`,
        keyThemes: ['Fresh taste & thickness', 'Lab testing transparency', 'Morning delivery timing'],
      },
      productIntelligence: {
        topProduct: r.topProduct,
        totalUnitsSold: r.units,
        totalRevenueInr: r.rev,
      },
      locationIntelligence: {
        venue: r.ev.venueName,
        location: r.ev.location,
        footfall: r.ev.actualFootfall,
      },
      competitorIntelligence: {
        primaryCompetitor: 'Country Delight / Heritage Foods',
        winFactor: 'Batch-tested purity & full 500ml fill quantity',
      },
      marketingIntelligence: {
        recommendedActions: [r.recommendation],
      },
      missingDataFlags: [],
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });

    const subject = `Sids Farm BTL Intelligence Report – ${r.ev.name} – ${r.ev.eventDate}`;
    const reportData = {
      summary: r.summary,
      eventCode: r.ev.eventCode,
      eventDate: r.ev.eventDate,
      location: r.ev.location,
      kpiSnapshot: {
        footfall: r.ev.actualFootfall,
        samplesDistributed: r.ev.samplesDistributed,
        totalRevenueInr: r.rev,
        unitsSold: r.units,
        trialsCount: r.trials,
        trialsConverted: r.conv,
        positiveSentimentPct: r.posPct,
      },
      marketingIntelligence: {
        recommendedActions: [r.recommendation, 'Follow up with converted leads within 48 hours via WhatsApp onboarding.'],
      },
      missingDataFlags: [],
    };

    batch1.set(doc(db, 'event_reports', r.repId), {
      eventId: r.ev.id,
      eventCode: r.ev.eventCode,
      eventName: r.ev.name,
      aiAnalysisId: r.aiId,
      reportVersion: 1,
      idempotencyKey: `demo-rep-${r.ev.id}-v1`,
      title: subject,
      reportData,
      emailSubject: subject,
      emailBody: `Dear Leadership Team,\n\nExecutive Summary for ${r.ev.name} (${r.ev.eventCode}):\n${r.summary}\n\nKey Metrics: Footfall ${r.ev.actualFootfall} | Revenue INR ${r.rev.toLocaleString('en-IN')} | Top SKU: ${r.topProduct}.\n\nRecommended Next Step: ${r.recommendation}\n\nRegards,\nSids Farm BTL Marketing Team.`,
      status: r.status,
      generatedBy: uid,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (r.emailId) {
      batch1.set(doc(db, 'email_logs', r.emailId), {
        reportId: r.repId,
        eventId: r.ev.id,
        eventCode: r.ev.eventCode,
        recipients: [currentUser.email || 'leadership@sidsfarm.com'],
        ccRecipients: ['marketing-ops@sidsfarm.com'],
        subject,
        deliveryStatus: 'SENT',
        provider: 'gmail_workspace',
        failureReason: null,
        idempotencyKey: `demo-email-${r.repId}-v1`,
        sentBy: uid,
        isDemo: true,
        createdBy: uid,
        authorizedUids,
        sentAt: serverTimestamp(),
      });
    }
  }

  const demoNotifs = [
    {
      id: 'demo_n1',
      targetRole: 'ALL',
      eventId: evIds[6],
      type: 'HIGH_SEVERITY_COMPLAINT',
      title: 'Critical Packaging Alert — Ratnadeep Kondapur',
      message: 'FB-2026-112 flagged minor pouch corner leak on Buffalo Milk (500ml) in retail chiller crate.',
      severity: 'critical',
    },
    {
      id: 'demo_n2',
      targetRole: 'Leadership Team',
      eventId: evIds[9],
      type: 'MILESTONE_EVENT_REVENUE',
      title: '1-Month Revenue Milestone Crossed — My Home Bhooja Carnival',
      message: 'My Home Bhooja & 30-day BTL activations crossed INR 2,40,000+ combined field & wallet revenue.',
      severity: 'success',
    },
    {
      id: 'demo_n3',
      targetRole: 'Leadership Team',
      eventId: evIds[8],
      type: 'AI_REPORT_GENERATED',
      title: 'AI Intelligence Report Ready — SF-BTL-2026-009',
      message: 'Shadnagar Organic Dairy Farm Visit visual PDF & Excel analytics report is ready in Reports.',
      severity: 'info',
    },
    {
      id: 'demo_n4',
      targetRole: 'ALL',
      eventId: evIds[9],
      type: 'EVENT_ACTIVE',
      title: 'Live Current Week Activation — My Home Bhooja',
      message: 'App installs, recharges, and farm visit coupons are actively logging today.',
      severity: 'success',
    },
    {
      id: 'demo_n5',
      targetRole: 'ALL',
      eventId: evIds[10],
      type: 'EVENT_PLANNED',
      title: 'Weekend Launch Ready — Lodha Bellezza KPHB',
      message: 'Pre-event canopy inventory and farm visit coupon sheets scheduled for Friday morning.',
      severity: 'info',
    },
  ];
  for (const n of demoNotifs) {
    const { id, ...rest } = n;
    batch1.set(doc(db, 'notifications', dId(id)), {
      ...rest,
      isRead: false,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  await commitBatch('demo_seed/batch1_events_reports', batch1);

  // -------------------- BATCH 2A: Subcollections + Media + Feedback (+ Private Contacts) --------------------
  const batch2a = writeBatch(db);

  const teamSubs: { id: string; eventId: string; memberName: string; roleInEvent: string }[] = [
    { id: 'tm1', eventId: evIds[0], memberName: 'Karthik Rao', roleInEvent: 'POC / Event Lead' },
    { id: 'tm2', eventId: evIds[0], memberName: 'Priya Sharma', roleInEvent: 'Marketing Executive' },
    { id: 'tm3', eventId: evIds[0], memberName: 'Rohan Kulkarni', roleInEvent: 'Field Intern' },
    { id: 'tm4', eventId: evIds[1], memberName: 'Arjun Nair', roleInEvent: 'POC / Event Lead' },
    { id: 'tm5', eventId: evIds[1], memberName: 'Ananya Intern', roleInEvent: 'Field Intern' },
    { id: 'tm6', eventId: evIds[2], memberName: 'Sneha Reddy', roleInEvent: 'POC / Event Lead' },
    { id: 'tm7', eventId: evIds[2], memberName: 'Meera Verma', roleInEvent: 'Field Intern' },
    { id: 'tm8', eventId: evIds[3], memberName: 'Priya Sharma', roleInEvent: 'POC / Event Lead' },
    { id: 'tm9', eventId: evIds[3], memberName: 'Karthik Rao', roleInEvent: 'Marketing Executive' },
    { id: 'tm10', eventId: evIds[3], memberName: 'Rohan Kulkarni', roleInEvent: 'Field Intern' },
    { id: 'tm11', eventId: evIds[4], memberName: 'Karthik Rao', roleInEvent: 'POC / Event Lead' },
    { id: 'tm12', eventId: evIds[4], memberName: 'Priya Sharma', roleInEvent: 'Sampling Executive' },
    { id: 'tm13', eventId: evIds[4], memberName: 'Ananya Intern', roleInEvent: 'Field Intern' },
    { id: 'tm14', eventId: evIds[5], memberName: 'Sneha Reddy', roleInEvent: 'POC / Event Lead' },
    { id: 'tm15', eventId: evIds[5], memberName: 'Meera Verma', roleInEvent: 'Field Intern' },
    { id: 'tm16', eventId: evIds[6], memberName: 'Arjun Nair', roleInEvent: 'POC / Event Lead' },
    { id: 'tm17', eventId: evIds[6], memberName: 'Rohan Kulkarni', roleInEvent: 'Field Intern' },
    { id: 'tm18', eventId: evIds[7], memberName: 'Priya Sharma', roleInEvent: 'POC / Event Lead' },
    { id: 'tm19', eventId: evIds[7], memberName: 'Ananya Intern', roleInEvent: 'Field Intern' },
    { id: 'tm20', eventId: evIds[8], memberName: 'Karthik Rao', roleInEvent: 'POC / Farm Host' },
    { id: 'tm21', eventId: evIds[8], memberName: userName, roleInEvent: 'Leadership Lead' },
    { id: 'tm22', eventId: evIds[9], memberName: 'Sneha Reddy', roleInEvent: 'POC / Event Lead' },
    { id: 'tm23', eventId: evIds[9], memberName: 'Arjun Nair', roleInEvent: 'Marketing Executive' },
    { id: 'tm24', eventId: evIds[9], memberName: 'Ananya Intern', roleInEvent: 'Field Intern' },
    { id: 'tm25', eventId: evIds[9], memberName: 'Meera Verma', roleInEvent: 'Field Intern' },
    { id: 'tm26', eventId: evIds[10], memberName: 'Priya Sharma', roleInEvent: 'POC / Event Lead' },
    { id: 'tm27', eventId: evIds[10], memberName: userName, roleInEvent: 'Supervisor' },
  ];
  for (const tm of teamSubs) {
    batch2a.set(doc(db, 'events', tm.eventId, 'team_members', dId(tm.id)), {
      eventId: tm.eventId,
      memberName: tm.memberName,
      roleInEvent: tm.roleInEvent,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
  }

  // Attendance records across all 5 weeks
  const attSubs: {
    id: string;
    eventId: string;
    eventDay: 'Friday' | 'Saturday' | 'Sunday';
    attendanceDate: string;
    memberName: string;
    roleInEvent: string;
    status: 'Present' | 'Late' | 'Absent' | 'Pending';
    checkInTime: string;
    checkOutTime: string;
    notes: string;
  }[] = [
    { id: 'att_1', eventId: evIds[0], eventDay: 'Friday', attendanceDate: w4Fri, memberName: 'Karthik Rao', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '06:20', checkOutTime: '10:40', notes: 'Canopy set up on time.' },
    { id: 'att_2', eventId: evIds[0], eventDay: 'Friday', attendanceDate: w4Fri, memberName: 'Rohan Kulkarni', roleInEvent: 'Field Intern', status: 'Present', checkInTime: '06:25', checkOutTime: '10:35', notes: 'Handled A2 milk sampling counter.' },
    { id: 'att_3', eventId: evIds[0], eventDay: 'Saturday', attendanceDate: w4Sat, memberName: 'Priya Sharma', roleInEvent: 'Marketing Executive', status: 'Present', checkInTime: '06:22', checkOutTime: '10:45', notes: 'Managed app recharge desk.' },
    { id: 'att_4', eventId: evIds[1], eventDay: 'Saturday', attendanceDate: w4Sat, memberName: 'Arjun Nair', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '15:50', checkOutTime: '20:40', notes: 'Chiller end-cap ready.' },
    { id: 'att_5', eventId: evIds[1], eventDay: 'Sunday', attendanceDate: w4Sun, memberName: 'Ananya Intern', roleInEvent: 'Field Intern', status: 'Late', checkInTime: '16:18', checkOutTime: '20:35', notes: 'Traffic delay near Film Nagar.' },
    { id: 'att_6', eventId: evIds[2], eventDay: 'Friday', attendanceDate: w3Fri, memberName: 'Sneha Reddy', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '05:50', checkOutTime: '10:35', notes: 'Morning gym batch peak coverage.' },
    { id: 'att_7', eventId: evIds[2], eventDay: 'Saturday', attendanceDate: w3Sat, memberName: 'Meera Verma', roleInEvent: 'Field Intern', status: 'Present', checkInTime: '05:55', checkOutTime: '10:30', notes: 'Served protein milk & paneer cubes.' },
    { id: 'att_8', eventId: evIds[3], eventDay: 'Saturday', attendanceDate: w3Sat, memberName: 'Priya Sharma', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '06:50', checkOutTime: '12:10', notes: 'High RWA visitor turnout.' },
    { id: 'att_9', eventId: evIds[3], eventDay: 'Sunday', attendanceDate: w3Sun, memberName: 'Karthik Rao', roleInEvent: 'Marketing Executive', status: 'Present', checkInTime: '06:52', checkOutTime: '12:05', notes: 'Issued 14 farm visit passes.' },
    { id: 'att_10', eventId: evIds[3], eventDay: 'Sunday', attendanceDate: w3Sun, memberName: 'Rohan Kulkarni', roleInEvent: 'Field Intern', status: 'Absent', checkInTime: '-', checkOutTime: '-', notes: 'Approved medical leave.' },
    { id: 'att_11', eventId: evIds[4], eventDay: 'Friday', attendanceDate: w2Fri, memberName: 'Karthik Rao', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '06:18', checkOutTime: '10:40', notes: 'Zero stockout morning shift.' },
    { id: 'att_12', eventId: evIds[4], eventDay: 'Saturday', attendanceDate: w2Sat, memberName: 'Priya Sharma', roleInEvent: 'Sampling Executive', status: 'Present', checkInTime: '06:24', checkOutTime: '10:35', notes: 'Curd & A2 milk tasting.' },
    { id: 'att_13', eventId: evIds[4], eventDay: 'Sunday', attendanceDate: w2Sun, memberName: 'Ananya Intern', roleInEvent: 'Field Intern', status: 'Present', checkInTime: '06:26', checkOutTime: '10:35', notes: 'App onboarding & QR scans.' },
    { id: 'att_14', eventId: evIds[5], eventDay: 'Sunday', attendanceDate: w2Sun, memberName: 'Sneha Reddy', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '05:48', checkOutTime: '11:05', notes: 'Cult.fit Road 36 booth setup.' },
    { id: 'att_15', eventId: evIds[5], eventDay: 'Sunday', attendanceDate: w2Sun, memberName: 'Meera Verma', roleInEvent: 'Field Intern', status: 'Present', checkInTime: '05:56', checkOutTime: '11:00', notes: 'Handled protein trials.' },
    { id: 'att_16', eventId: evIds[6], eventDay: 'Friday', attendanceDate: w1Fri, memberName: 'Arjun Nair', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '15:52', checkOutTime: '20:35', notes: 'Ghee & butter showcase.' },
    { id: 'att_17', eventId: evIds[6], eventDay: 'Saturday', attendanceDate: w1Sat, memberName: 'Rohan Kulkarni', roleInEvent: 'Field Intern', status: 'Present', checkInTime: '15:56', checkOutTime: '20:35', notes: 'Retail checkout sampling.' },
    { id: 'att_18', eventId: evIds[7], eventDay: 'Saturday', attendanceDate: w1Sat, memberName: 'Priya Sharma', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '08:50', checkOutTime: '14:10', notes: 'Vijetha entrance bay active.' },
    { id: 'att_19', eventId: evIds[7], eventDay: 'Sunday', attendanceDate: w1Sun, memberName: 'Ananya Intern', roleInEvent: 'Field Intern', status: 'Late', checkInTime: '09:16', checkOutTime: '14:05', notes: 'Metro delay; stayed extra 15m.' },
    { id: 'att_20', eventId: evIds[8], eventDay: 'Friday', attendanceDate: todayIso, memberName: 'Karthik Rao', roleInEvent: 'POC / Farm Host', status: 'Present', checkInTime: '06:45', checkOutTime: '12:15', notes: 'Hosted 45+ lab testing tour.' },
    { id: 'att_21', eventId: evIds[9], eventDay: 'Friday', attendanceDate: todayIso, memberName: 'Sneha Reddy', roleInEvent: 'POC / Event Lead', status: 'Present', checkInTime: '07:15', checkOutTime: '13:05', notes: 'Carnival central plaza active.' },
    { id: 'att_22', eventId: evIds[9], eventDay: 'Saturday', attendanceDate: todayIso, memberName: 'Ananya Intern', roleInEvent: 'Field Intern', status: 'Present', checkInTime: '07:22', checkOutTime: '13:00', notes: 'Logged 18 app downloads & wallet recharges.' },
    { id: 'att_23', eventId: evIds[9], eventDay: 'Sunday', attendanceDate: todayIso, memberName: userName, roleInEvent: 'Leadership Lead', status: 'Present', checkInTime: '07:20', checkOutTime: '12:45', notes: 'Executive supervision & RWA signoff.' },
    { id: 'att_24', eventId: evIds[8], eventDay: 'Friday', attendanceDate: curMon, memberName: userName, roleInEvent: 'Leadership Lead', status: 'Present', checkInTime: '06:55', checkOutTime: '12:10', notes: 'Farm quality audit tour supervision.' },
    { id: 'att_25', eventId: evIds[10], eventDay: 'Friday', attendanceDate: curFri, memberName: 'Priya Sharma', roleInEvent: 'POC / Event Lead', status: 'Pending', checkInTime: '06:15', checkOutTime: '-', notes: 'Scheduled Friday launch briefing.' },
  ];
  for (const att of attSubs) {
    batch2a.set(doc(db, 'events', att.eventId, 'attendance', dId(att.id)), {
      eventId: att.eventId,
      eventDay: att.eventDay,
      attendanceDate: att.attendanceDate,
      memberName: att.memberName,
      roleInEvent: att.roleInEvent,
      status: att.status,
      checkInTime: att.checkInTime,
      checkOutTime: att.checkOutTime,
      notes: att.notes,
      recordedBy: uid,
      recordedByName: userName,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Event product allocations (using exact catalog names)
  const prodSubs = [
    { id: 'p1', eventId: evIds[0], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', samplesAllocated: 220, samplesDistributed: 205 },
    { id: 'p2', eventId: evIds[0], productName: 'Buffalo Cup Curd (400g)', productCategory: 'Curd', samplesAllocated: 150, samplesDistributed: 140 },
    { id: 'p3', eventId: evIds[1], productName: 'Cow Ghee (500ml)', productCategory: 'Ghee', samplesAllocated: 180, samplesDistributed: 165 },
    { id: 'p4', eventId: evIds[1], productName: 'Cultured Buffalo Butter', productCategory: 'Butter', samplesAllocated: 180, samplesDistributed: 165 },
    { id: 'p5', eventId: evIds[2], productName: 'High Protein Milk (250ml)', productCategory: 'Daily Pro+', samplesAllocated: 180, samplesDistributed: 170 },
    { id: 'p6', eventId: evIds[2], productName: 'Malai Paneer (200g)', productCategory: 'Paneer', samplesAllocated: 120, samplesDistributed: 110 },
    { id: 'p7', eventId: evIds[3], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', samplesAllocated: 260, samplesDistributed: 245 },
    { id: 'p8', eventId: evIds[3], productName: 'Honey Fruit & Nut Muesli', productCategory: 'Cereals', samplesAllocated: 200, samplesDistributed: 185 },
    { id: 'p9', eventId: evIds[4], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', samplesAllocated: 260, samplesDistributed: 245 },
    { id: 'p10', eventId: evIds[4], productName: 'Buffalo Cup Curd (400g)', productCategory: 'Curd', samplesAllocated: 190, samplesDistributed: 180 },
    { id: 'p11', eventId: evIds[5], productName: 'Malai Paneer (200g)', productCategory: 'Paneer', samplesAllocated: 160, samplesDistributed: 155 },
    { id: 'p12', eventId: evIds[5], productName: 'High Protein Curd', productCategory: 'Daily Pro+', samplesAllocated: 150, samplesDistributed: 140 },
    { id: 'p13', eventId: evIds[6], productName: 'Cow Ghee (500ml)', productCategory: 'Ghee', samplesAllocated: 240, samplesDistributed: 230 },
    { id: 'p14', eventId: evIds[6], productName: 'Buffalo Milk (500ml)', productCategory: 'Milk', samplesAllocated: 230, samplesDistributed: 220 },
    { id: 'p15', eventId: evIds[7], productName: 'Probiotic Cup Curd', productCategory: 'Curd', samplesAllocated: 200, samplesDistributed: 190 },
    { id: 'p16', eventId: evIds[7], productName: 'Sweet Lassi', productCategory: 'Beverages', samplesAllocated: 200, samplesDistributed: 190 },
    { id: 'p17', eventId: evIds[8], productName: 'Desi Cow Ghee', productCategory: 'Ghee', samplesAllocated: 100, samplesDistributed: 95 },
    { id: 'p18', eventId: evIds[8], productName: 'Buttermilk (Spiced)', productCategory: 'Beverages', samplesAllocated: 110, samplesDistributed: 100 },
    { id: 'p19', eventId: evIds[9], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', samplesAllocated: 300, samplesDistributed: 290 },
    { id: 'p20', eventId: evIds[9], productName: 'Cultured Buffalo Butter', productCategory: 'Butter', samplesAllocated: 240, samplesDistributed: 230 },
    { id: 'p21', eventId: evIds[10], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', samplesAllocated: 120, samplesDistributed: 110 },
    { id: 'p22', eventId: evIds[10], productName: 'Desi Cow Ghee', productCategory: 'Ghee', samplesAllocated: 80, samplesDistributed: 70 },
  ];
  for (const p of prodSubs) {
    const { id, ...rest } = p;
    batch2a.set(doc(db, 'events', p.eventId, 'products', dId(id)), {
      ...rest,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
  }

  // Event Media (using local high-res assets + AI visual audits on 6 items)
  const mediaDocs = [
    {
      id: 'demo_med_1',
      eventId: evIds[0],
      eventDay: 'Friday',
      mediaType: 'image',
      category: 'Stall Photo',
      fileName: 'my_home_avatar_morning_canopy.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/dashboard_canopy_banner_1796401181384.jpg',
      fileSize: 425000,
      aiAnalysis: {
        brandingVisibility: 'Clear forest green Sid’s Farm canopy & feather flag at main clubhouse path.',
        productPlacement: 'A2 Desi Cow Milk bottles neatly chilled in insulated ice display.',
        displayQuality: 'Crisp table skirt, sanitary tasting trays, clear nutritional placards.',
        activitiesObserved: ['Morning bottle sampling', 'Subscription QR scan onboarding'],
        competitorVisibility: 'No competitor presence inside gate.',
        summary: 'High-compliance community launch canopy with clean chill-chain presentation.',
        analyzedAt: new Date().toISOString(),
      },
    },
    {
      id: 'demo_med_2',
      eventId: evIds[2],
      eventDay: 'Friday',
      mediaType: 'image',
      category: 'Product Sampling',
      fileName: 'golds_gym_high_protein_bar.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/sids_farm_gym_activation_1796216563816.jpg',
      fileSize: 398000,
      aiAnalysis: {
        brandingVisibility: 'Daily Pro+ 25g Protein standee clearly visible near gym reception.',
        productPlacement: '250ml High Protein Milk & grilled paneer sample cups evenly spaced.',
        displayQuality: 'Clean white serving trays with calorie/protein macro cards.',
        activitiesObserved: ['Post-workout protein tasting', 'Trainer referral capture'],
        competitorVisibility: 'Whey sachet display nearby; dairy milk stood out as clean whole-food protein.',
        summary: 'Effective gym reception positioning driving 64% protein shot conversion.',
        analyzedAt: new Date().toISOString(),
      },
    },
    {
      id: 'demo_med_3',
      eventId: evIds[4],
      eventDay: 'Saturday',
      mediaType: 'image',
      category: 'Stall Photo',
      fileName: 'aparna_sarovar_sampling_booth.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/sids_farm_community_event_1796216564249.jpg',
      fileSize: 412000,
      aiAnalysis: {
        brandingVisibility: 'Strong forest green canopy branding visible at courtyard entrance.',
        productPlacement: 'Chilled glass bottles arranged in ice crates alongside tasting cups.',
        displayQuality: 'High hygiene and crisp layout with clear sampling organization.',
        activitiesObserved: ['Product sampling setup', 'Chilled dairy display', 'Consumer engagement'],
        competitorVisibility: 'None observed in immediate courtyard zone.',
        summary: 'Well-executed morning community booth with prominent branding and chilled bottle display.',
        analyzedAt: new Date().toISOString(),
      },
    },
    {
      id: 'demo_med_4',
      eventId: evIds[5],
      eventDay: 'Sunday',
      mediaType: 'image',
      category: 'Group Photo',
      fileName: 'cultfit_jubilee_protein_counter.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/dairy_showcase_still_1796401181558.jpg',
      fileSize: 389000,
      aiAnalysis: {
        brandingVisibility: 'Consistent yellow & green team apparel with clean badge visibility.',
        productPlacement: 'Curd tubs and paneer packs well chilled in portable cooler.',
        displayQuality: 'Clean hygienic tasting table inside indoor reception area.',
        activitiesObserved: ['Group promoter briefing', 'Post-class gym tasting'],
        competitorVisibility: 'None in reception area.',
        summary: 'Strong team uniform compliance and disciplined indoor activation.',
        analyzedAt: new Date().toISOString(),
      },
    },
    {
      id: 'demo_med_5',
      eventId: evIds[6],
      eventDay: 'Saturday',
      mediaType: 'image',
      category: 'Retail Shelf',
      fileName: 'ratnadeep_kondapur_chiller_shelf.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/sids_farm_retail_shelf_1796216563814.jpg',
      fileSize: 405000,
      aiAnalysis: {
        brandingVisibility: 'Sid’s Farm shelf strips prominent at eye-level in modern trade dairy bay.',
        productPlacement: 'A2 Milk, Cow Ghee jars, and Cup Curd well-stocked at front facing.',
        displayQuality: 'Stock rotation orderly; minor shelf tag realignment needed on bottom rack.',
        activitiesObserved: ['Retail merchandising audit', 'Chiller facing check'],
        competitorVisibility: 'Heritage & Dodla adjacent on lower shelves.',
        summary: 'Prime retail chiller eye-level dominance with strong ghee jar visibility.',
        analyzedAt: new Date().toISOString(),
      },
    },
    {
      id: 'demo_med_6',
      eventId: evIds[8],
      eventDay: 'Friday',
      mediaType: 'image',
      category: 'Stall Photo',
      fileName: 'shadnagar_farm_visit_morning.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/sids_farm_pasture_hero_1796216565143.jpg',
      fileSize: 448000,
      aiAnalysis: {
        brandingVisibility: 'Welcome arch & lab quality charter banners clearly framed.',
        productPlacement: 'Live antibiotic testing kit & farm-fresh breakfast table displayed.',
        displayQuality: 'Spotless open pasture hospitality zone.',
        activitiesObserved: ['Lab quality demonstration', 'RWA family farm tour'],
        competitorVisibility: 'Zero competitors.',
        summary: 'High-trust educational farm tour validating 45-parameter daily testing promise.',
        analyzedAt: new Date().toISOString(),
      },
    },
    {
      id: 'demo_med_7',
      eventId: evIds[9],
      eventDay: 'Friday',
      mediaType: 'image',
      category: 'Customer Interaction',
      fileName: 'bhooja_carnival_family_crowd.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/sids_farm_community_event_1796216564249.jpg',
      fileSize: 432000,
      aiAnalysis: null,
    },
    {
      id: 'demo_med_8',
      eventId: evIds[7],
      eventDay: 'Sunday',
      mediaType: 'image',
      category: 'Retail Shelf',
      fileName: 'vijetha_gachibowli_curd_display.jpg',
      mimeType: 'image/jpeg',
      fileUrl: '/src/assets/images/sids_farm_retail_shelf_1796216563814.jpg',
      fileSize: 391000,
      aiAnalysis: null,
    },
  ];
  for (const m of mediaDocs) {
    const { id, ...rest } = m;
    batch2a.set(doc(db, 'event_media', dId(id)), {
      ...rest,
      uploadedBy: uid,
      uploadedByName: userName,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      uploadedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Customer Feedback (22 entries spanning all 5 weeks across sentiments & categories)
  const fbDocs = [
    { id: 'demo_fb_1', feedbackCode: 'FB-2026-101', eventId: evIds[0], customerName: 'Madhavi Latha', contactConsent: true, location: 'Puppalaguda, Hyderabad', product: 'A2 Desi Cow Milk (500ml)', feedbackDate: w4Fri, category: 'Taste', feedbackText: 'Rich natural sweetness with zero watery aftertaste. My toddler loves it plain every morning.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_2', feedbackCode: 'FB-2026-102', eventId: evIds[0], customerName: 'Srinivas Rao', contactConsent: true, location: 'Puppalaguda, Hyderabad', product: 'Buffalo Cup Curd (400g)', feedbackDate: w4Sat, category: 'Product Quality', feedbackText: 'Set curd is thick like homemade dahi with zero sourness even after 2 days refrigerated.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_3', feedbackCode: 'FB-2026-103', eventId: evIds[1], customerName: 'Deepak Chawla', contactConsent: false, location: 'Jubilee Hills, Hyderabad', product: 'Cow Ghee (500ml)', feedbackDate: w4Sun, category: 'Pricing', feedbackText: 'Aroma and granulation are top class, though INR 20 above Heritage jar slows impulse retail trials.', sentiment: 'Neutral', severity: 'Medium', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_4', feedbackCode: 'FB-2026-104', eventId: evIds[2], customerName: 'Coach Vivek Nair', contactConsent: true, location: 'Madhapur, Hyderabad', product: 'High Protein Milk (250ml)', feedbackDate: w3Fri, category: 'Product Quality', feedbackText: '25g natural dairy protein without chalky artificial sweetener is a game changer for our gym members.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_5', feedbackCode: 'FB-2026-105', eventId: evIds[2], customerName: 'Niharika Joshi', contactConsent: true, location: 'Madhapur, Hyderabad', product: 'Malai Paneer (200g)', feedbackDate: w3Sat, category: 'Taste', feedbackText: 'Stays remarkably soft in air-fried protein bowls without turning chewy.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_6', feedbackCode: 'FB-2026-106', eventId: evIds[3], customerName: 'Arvind Subramanian', contactConsent: true, location: 'Kokapet, Hyderabad', product: 'Honey Fruit & Nut Muesli', feedbackDate: w3Sun, category: 'Availability', feedbackText: 'Muesli stocks finished by 10 AM at our society stall; please carry more boxes on Sundays.', sentiment: 'Negative', severity: 'Medium', followUpRequired: true, assignedMemberName: 'Priya Sharma', resolutionStatus: 'Resolved' },
    { id: 'demo_fb_7', feedbackCode: 'FB-2026-107', eventId: evIds[3], customerName: 'Swetha Hegde', contactConsent: false, location: 'Kokapet, Hyderabad', product: 'Desi Cow Ghee', feedbackDate: w3Sun, category: 'Product Quality', feedbackText: 'Gas chromatography purity certificate QR code on the jar gave our family strong confidence.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_8', feedbackCode: 'FB-2026-108', eventId: evIds[4], customerName: 'Ananya Deshmukh', contactConsent: true, location: 'Nallagandla, Hyderabad', product: 'A2 Desi Cow Milk (500ml)', feedbackDate: w2Fri, category: 'Taste', feedbackText: 'Genuinely fresh and light; kids finished the whole glass at the morning booth.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_9', feedbackCode: 'FB-2026-109', eventId: evIds[4], customerName: 'Rajesh Kulkarni', contactConsent: true, location: 'Nallagandla, Hyderabad', product: 'A2 Desi Cow Milk (500ml)', feedbackDate: w2Sat, category: 'Delivery', feedbackText: 'Subscription bags arrived after 7:45 AM twice in Block B, which is late for school mornings.', sentiment: 'Negative', severity: 'High', followUpRequired: true, assignedMemberName: 'Karthik Rao', resolutionStatus: 'In Progress' },
    { id: 'demo_fb_10', feedbackCode: 'FB-2026-110', eventId: evIds[5], customerName: 'Siddharth Verma', contactConsent: true, location: 'Jubilee Hills, Hyderabad', product: 'High Protein Curd', feedbackDate: w2Sun, category: 'Product Quality', feedbackText: 'Double protein tub with natural homemade dahi texture fits my macro plan effortlessly.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_11', feedbackCode: 'FB-2026-111', eventId: evIds[6], customerName: 'Prakash Gupta', contactConsent: false, location: 'Kondapur, Hyderabad', product: 'Cow Ghee (500ml)', feedbackDate: w1Fri, category: 'Pricing', feedbackText: 'Superior traditional aroma; combo discount on 2 jars would drive faster retail adoption.', sentiment: 'Neutral', severity: 'Medium', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_12', feedbackCode: 'FB-2026-112', eventId: evIds[6], customerName: 'Lakshmi Narayanan', contactConsent: true, location: 'Kondapur, Hyderabad', product: 'Buffalo Milk (500ml)', feedbackDate: w1Sat, category: 'Packaging', feedbackText: 'One pouch had a minor pin-hole leak near the bottom corner seal in the store chiller.', sentiment: 'Negative', severity: 'Critical', followUpRequired: true, assignedMemberName: 'Arjun Nair', resolutionStatus: 'Open' },
    { id: 'demo_fb_13', feedbackCode: 'FB-2026-113', eventId: evIds[6], customerName: 'Venkatachalam Iyer', contactConsent: true, location: 'Kondapur, Hyderabad', product: 'Cultured Buffalo Butter', feedbackDate: w1Sun, category: 'Taste', feedbackText: 'White cultured butter tastes just like freshly churned makhan at home.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_14', feedbackCode: 'FB-2026-114', eventId: evIds[7], customerName: 'Keerthi Reddy', contactConsent: true, location: 'Gachibowli, Hyderabad', product: 'Probiotic Cup Curd', feedbackDate: w1Sat, category: 'Taste', feedbackText: 'Creamy, zero tanginess, and noticeably gentler on digestion.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_15', feedbackCode: 'FB-2026-115', eventId: evIds[7], customerName: 'Tarun Bose', contactConsent: false, location: 'Gachibowli, Hyderabad', product: 'Sweet Lassi', feedbackDate: w1Sun, category: 'Delivery', feedbackText: 'Requested early 6 AM slot coverage for Telecom Nagar lanes.', sentiment: 'Neutral', severity: 'Medium', followUpRequired: true, assignedMemberName: 'Priya Sharma', resolutionStatus: 'Open' },
    { id: 'demo_fb_16', feedbackCode: 'FB-2026-116', eventId: evIds[8], customerName: 'Dr. Kavita Rao', contactConsent: false, location: 'Shadnagar, Telangana', product: 'A2 Desi Cow Milk (500ml)', feedbackDate: curMon, category: 'Product Quality', feedbackText: 'Seeing the antibiotic residue test demo live gave our apartment families total trust in Sids Farm.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_17', feedbackCode: 'FB-2026-117', eventId: evIds[8], customerName: 'Mahesh Babu P.', contactConsent: true, location: 'Shadnagar, Telangana', product: 'Buttermilk (Spiced)', feedbackDate: todayIso, category: 'Taste', feedbackText: 'Real crushed ginger and curry leaf aroma—refreshing after the farm tour.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_18', feedbackCode: 'FB-2026-118', eventId: evIds[9], customerName: 'Rohan Malhotra', contactConsent: false, location: 'Raidurg, Hyderabad', product: 'Cultured Buffalo Butter', feedbackDate: todayIso, category: 'Competitor Comparison', feedbackText: 'Country Delight pushes cashback wallet passes; a 15-day Sids Farm breakfast combo would convert me right away.', sentiment: 'Neutral', severity: 'Low', followUpRequired: true, assignedMemberName: 'Sneha Reddy', resolutionStatus: 'Open' },
    { id: 'demo_fb_19', feedbackCode: 'FB-2026-119', eventId: evIds[9], customerName: 'Divya Krishnan', contactConsent: false, location: 'Raidurg, Hyderabad', product: 'A2 Desi Cow Milk (500ml)', feedbackDate: todayIso, category: 'Packaging', feedbackText: 'Would love a 1-liter family glass bottle option for A2 Cow Milk in My Home Bhooja.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_20', feedbackCode: 'FB-2026-120', eventId: evIds[9], customerName: 'Nikhil Chatterjee', contactConsent: true, location: 'Raidurg, Hyderabad', product: 'Buffalo Milk (500ml)', feedbackDate: todayIso, category: 'Packaging', feedbackText: 'One pouch clip snapped slightly when picking up a 4-pack bundle.', sentiment: 'Negative', severity: 'High', followUpRequired: true, assignedMemberName: 'Sneha Reddy', resolutionStatus: 'Open' },
    { id: 'demo_fb_21', feedbackCode: 'FB-2026-121', eventId: evIds[9], customerName: 'Shruthi Kothari', contactConsent: true, location: 'Raidurg, Hyderabad', product: 'Malai Paneer (200g)', feedbackDate: todayIso, category: 'Product Quality', feedbackText: 'Super clean ingredient label and stays fluffy in palak paneer.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
    { id: 'demo_fb_22', feedbackCode: 'FB-2026-122', eventId: evIds[10], customerName: 'Padmavathi Devi', contactConsent: true, location: 'KPHB Phase 4, Hyderabad', product: 'Desi Cow Ghee', feedbackDate: todayIso, category: 'Customer Service', feedbackText: 'Pre-booked 2 jars and weekend tasting kit for our Lodha tower WhatsApp group.', sentiment: 'Positive', severity: 'Low', followUpRequired: false, resolutionStatus: 'Closed' },
  ];
  fbDocs.forEach((f, idx) => {
    const { id, ...rest } = f;
    const fbDocId = dId(id);
    batch2a.set(doc(db, 'customer_feedback', fbDocId), {
      ...rest,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (f.contactConsent) {
      batch2a.set(doc(db, 'customer_feedback', fbDocId, 'private', 'contact'), {
        ownerUid: uid,
        contactValue: `+91 98490 ${String(10100 + idx * 17).slice(0, 5)}`,
        contactConsent: true,
        createdAt: serverTimestamp(),
      });
    }
  });

  await commitBatch('demo_seed/batch2a_subcollections_media_feedback', batch2a);

  // -------------------- BATCH 2B: Sales + Trials + Coupons + Recharges + Leads + Competitors --------------------
  const batch2b = writeBatch(db);

  // Sales Records (28 entries across 5 weeks & multiple dates so trend line & bar charts look continuous!)
  const salesDocs = [
    // Week -4
    { id: 'demo_s1', eventId: evIds[0], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', recordType: 'promotional_sale', unitsSold: 190, unitPrice: 75, totalRevenue: 14250, purchasersCount: 118, retailerOrders: 0, salesDate: w4Fri, salesLocation: 'Puppalaguda, Hyderabad' },
    { id: 'demo_s2', eventId: evIds[0], productName: 'Buffalo Cup Curd (400g)', productCategory: 'Curd', recordType: 'promotional_sale', unitsSold: 122, unitPrice: 85, totalRevenue: 10370, purchasersCount: 89, retailerOrders: 0, salesDate: w4Sat, salesLocation: 'Puppalaguda, Hyderabad' },
    { id: 'demo_s3', eventId: evIds[0], productName: 'Sweet Lassi', productCategory: 'Beverages', recordType: 'promotional_sale', unitsSold: 74, unitPrice: 30, totalRevenue: 2220, purchasersCount: 61, retailerOrders: 0, salesDate: w4Sun, salesLocation: 'Puppalaguda, Hyderabad' },
    { id: 'demo_s4', eventId: evIds[1], productName: 'Cow Ghee (500ml)', productCategory: 'Ghee', recordType: 'confirmed_order', unitsSold: 48, unitPrice: 516, totalRevenue: 24768, purchasersCount: 41, retailerOrders: 3, salesDate: w4Sat, salesLocation: 'Jubilee Hills, Hyderabad' },
    { id: 'demo_s5', eventId: evIds[1], productName: 'Cultured Buffalo Butter', productCategory: 'Butter', recordType: 'promotional_sale', unitsSold: 54, unitPrice: 230, totalRevenue: 12420, purchasersCount: 46, retailerOrders: 1, salesDate: w4Sun, salesLocation: 'Jubilee Hills, Hyderabad' },

    // Week -3
    { id: 'demo_s6', eventId: evIds[2], productName: 'High Protein Milk (250ml)', productCategory: 'Daily Pro+', recordType: 'promotional_sale', unitsSold: 135, unitPrice: 100, totalRevenue: 13500, purchasersCount: 92, retailerOrders: 0, salesDate: w3Fri, salesLocation: 'Madhapur, Hyderabad' },
    { id: 'demo_s7', eventId: evIds[2], productName: 'Malai Paneer (200g)', productCategory: 'Paneer', recordType: 'promotional_sale', unitsSold: 63, unitPrice: 150, totalRevenue: 9450, purchasersCount: 54, retailerOrders: 0, salesDate: w3Sat, salesLocation: 'Madhapur, Hyderabad' },
    { id: 'demo_s8', eventId: evIds[3], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', recordType: 'promotional_sale', unitsSold: 220, unitPrice: 75, totalRevenue: 16500, purchasersCount: 132, retailerOrders: 0, salesDate: w3Sat, salesLocation: 'Kokapet, Hyderabad' },
    { id: 'demo_s9', eventId: evIds[3], productName: 'Honey Fruit & Nut Muesli', productCategory: 'Cereals', recordType: 'promotional_sale', unitsSold: 95, unitPrice: 152, totalRevenue: 14440, purchasersCount: 78, retailerOrders: 0, salesDate: w3Sun, salesLocation: 'Kokapet, Hyderabad' },
    { id: 'demo_s10', eventId: evIds[3], productName: 'Desi Cow Ghee', productCategory: 'Ghee', recordType: 'confirmed_order', unitsSold: 18, unitPrice: 879, totalRevenue: 15822, purchasersCount: 18, retailerOrders: 0, salesDate: w3Sun, salesLocation: 'Kokapet, Hyderabad' },

    // Week -2
    { id: 'demo_s11', eventId: evIds[4], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', recordType: 'promotional_sale', unitsSold: 215, unitPrice: 75, totalRevenue: 16125, purchasersCount: 129, retailerOrders: 0, salesDate: w2Fri, salesLocation: 'Nallagandla, Hyderabad' },
    { id: 'demo_s12', eventId: evIds[4], productName: 'Buffalo Cup Curd (400g)', productCategory: 'Curd', recordType: 'promotional_sale', unitsSold: 145, unitPrice: 85, totalRevenue: 12325, purchasersCount: 98, retailerOrders: 0, salesDate: w2Sat, salesLocation: 'Nallagandla, Hyderabad' },
    { id: 'demo_s13', eventId: evIds[4], productName: 'Buffalo Milk (500ml)', productCategory: 'Milk', recordType: 'promotional_sale', unitsSold: 110, unitPrice: 60, totalRevenue: 6600, purchasersCount: 72, retailerOrders: 0, salesDate: w2Sun, salesLocation: 'Nallagandla, Hyderabad' },
    { id: 'demo_s14', eventId: evIds[5], productName: 'Malai Paneer (200g)', productCategory: 'Paneer', recordType: 'promotional_sale', unitsSold: 125, unitPrice: 150, totalRevenue: 18750, purchasersCount: 88, retailerOrders: 0, salesDate: w2Sun, salesLocation: 'Jubilee Hills, Hyderabad' },
    { id: 'demo_s15', eventId: evIds[5], productName: 'High Protein Curd', productCategory: 'Daily Pro+', recordType: 'promotional_sale', unitsSold: 110, unitPrice: 99, totalRevenue: 10890, purchasersCount: 82, retailerOrders: 0, salesDate: w2Sun, salesLocation: 'Jubilee Hills, Hyderabad' },

    // Week -1
    { id: 'demo_s16', eventId: evIds[6], productName: 'Cow Ghee (500ml)', productCategory: 'Ghee', recordType: 'confirmed_order', unitsSold: 68, unitPrice: 516, totalRevenue: 35088, purchasersCount: 54, retailerOrders: 4, salesDate: w1Fri, salesLocation: 'Kondapur, Hyderabad' },
    { id: 'demo_s17', eventId: evIds[6], productName: 'Buffalo Milk (500ml)', productCategory: 'Milk', recordType: 'promotional_sale', unitsSold: 185, unitPrice: 60, totalRevenue: 11100, purchasersCount: 112, retailerOrders: 2, salesDate: w1Sat, salesLocation: 'Kondapur, Hyderabad' },
    { id: 'demo_s18', eventId: evIds[6], productName: 'Cultured Buffalo Butter', productCategory: 'Butter', recordType: 'promotional_sale', unitsSold: 62, unitPrice: 230, totalRevenue: 14260, purchasersCount: 51, retailerOrders: 1, salesDate: w1Sun, salesLocation: 'Kondapur, Hyderabad' },
    { id: 'demo_s19', eventId: evIds[7], productName: 'Probiotic Cup Curd', productCategory: 'Curd', recordType: 'promotional_sale', unitsSold: 165, unitPrice: 80, totalRevenue: 13200, purchasersCount: 115, retailerOrders: 2, salesDate: w1Sat, salesLocation: 'Gachibowli, Hyderabad' },
    { id: 'demo_s20', eventId: evIds[7], productName: 'Sweet Lassi', productCategory: 'Beverages', recordType: 'promotional_sale', unitsSold: 180, unitPrice: 30, totalRevenue: 5400, purchasersCount: 140, retailerOrders: 0, salesDate: w1Sun, salesLocation: 'Gachibowli, Hyderabad' },

    // Current Week (includes curMon and todayIso!)
    { id: 'demo_s21', eventId: evIds[8], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', recordType: 'confirmed_order', unitsSold: 175, unitPrice: 75, totalRevenue: 13125, purchasersCount: 68, retailerOrders: 0, salesDate: curMon, salesLocation: 'Shadnagar, Telangana' },
    { id: 'demo_s22', eventId: evIds[8], productName: 'Desi Cow Ghee', productCategory: 'Ghee', recordType: 'confirmed_order', unitsSold: 14, unitPrice: 879, totalRevenue: 12306, purchasersCount: 14, retailerOrders: 0, salesDate: todayIso, salesLocation: 'Shadnagar, Telangana' },
    { id: 'demo_s23', eventId: evIds[8], productName: 'Buttermilk (Spiced)', productCategory: 'Beverages', recordType: 'promotional_sale', unitsSold: 120, unitPrice: 20, totalRevenue: 2400, purchasersCount: 95, retailerOrders: 0, salesDate: todayIso, salesLocation: 'Shadnagar, Telangana' },
    { id: 'demo_s24', eventId: evIds[9], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', recordType: 'promotional_sale', unitsSold: 260, unitPrice: 75, totalRevenue: 19500, purchasersCount: 158, retailerOrders: 0, salesDate: curMon, salesLocation: 'Raidurg, Hyderabad' },
    { id: 'demo_s25', eventId: evIds[9], productName: 'Cultured Buffalo Butter', productCategory: 'Butter', recordType: 'promotional_sale', unitsSold: 96, unitPrice: 230, totalRevenue: 22080, purchasersCount: 79, retailerOrders: 0, salesDate: todayIso, salesLocation: 'Raidurg, Hyderabad' },
    { id: 'demo_s26', eventId: evIds[9], productName: 'Malai Paneer (200g)', productCategory: 'Paneer', recordType: 'promotional_sale', unitsSold: 112, unitPrice: 150, totalRevenue: 16800, purchasersCount: 84, retailerOrders: 0, salesDate: todayIso, salesLocation: 'Raidurg, Hyderabad' },
    { id: 'demo_s27', eventId: evIds[9], productName: 'High Protein Milk (250ml)', productCategory: 'Daily Pro+', recordType: 'promotional_sale', unitsSold: 88, unitPrice: 100, totalRevenue: 8800, purchasersCount: 64, retailerOrders: 0, salesDate: todayIso, salesLocation: 'Raidurg, Hyderabad' },
    { id: 'demo_s28', eventId: evIds[9], productName: 'Honey Fruit & Nut Muesli', productCategory: 'Cereals', recordType: 'sampling', unitsSold: 120, unitPrice: 152, totalRevenue: 0, purchasersCount: 0, retailerOrders: 0, salesDate: todayIso, salesLocation: 'Raidurg, Hyderabad' },
    { id: 'demo_s29', eventId: evIds[10], productName: 'A2 Desi Cow Milk (500ml)', productCategory: 'Milk', recordType: 'confirmed_order', unitsSold: 80, unitPrice: 75, totalRevenue: 6000, purchasersCount: 42, retailerOrders: 1, salesDate: todayIso, salesLocation: 'KPHB Phase 4, Hyderabad' },
    { id: 'demo_s30', eventId: evIds[10], productName: 'Desi Cow Ghee', productCategory: 'Ghee', recordType: 'confirmed_order', unitsSold: 12, unitPrice: 879, totalRevenue: 10548, purchasersCount: 12, retailerOrders: 1, salesDate: todayIso, salesLocation: 'KPHB Phase 4, Hyderabad' },
  ];
  for (const s of salesDocs) {
    const { id, ...rest } = s;
    batch2b.set(doc(db, 'sales_records', dId(id)), {
      ...rest,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
  }

  // Product Trials (14 records across 5 weeks)
  const trialDocs = [
    { id: 'demo_t1', eventId: evIds[0], productName: 'A2 Desi Cow Milk (500ml)', trialsCount: 205, convertedCount: 98, trialDate: w4Fri },
    { id: 'demo_t2', eventId: evIds[1], productName: 'Cow Ghee (500ml)', trialsCount: 165, convertedCount: 48, trialDate: w4Sat },
    { id: 'demo_t3', eventId: evIds[2], productName: 'High Protein Milk (250ml)', trialsCount: 170, convertedCount: 109, trialDate: w3Fri },
    { id: 'demo_t4', eventId: evIds[3], productName: 'Honey Fruit & Nut Muesli', trialsCount: 185, convertedCount: 95, trialDate: w3Sat },
    { id: 'demo_t5', eventId: evIds[4], productName: 'A2 Desi Cow Milk (500ml)', trialsCount: 245, convertedCount: 118, trialDate: w2Fri },
    { id: 'demo_t6', eventId: evIds[4], productName: 'Buffalo Cup Curd (400g)', trialsCount: 180, convertedCount: 94, trialDate: w2Sat },
    { id: 'demo_t7', eventId: evIds[5], productName: 'Malai Paneer (200g)', trialsCount: 155, convertedCount: 102, trialDate: w2Sun },
    { id: 'demo_t8', eventId: evIds[6], productName: 'Cow Ghee (500ml)', trialsCount: 230, convertedCount: 68, trialDate: w1Fri },
    { id: 'demo_t9', eventId: evIds[7], productName: 'Probiotic Cup Curd', trialsCount: 190, convertedCount: 108, trialDate: w1Sat },
    { id: 'demo_t10', eventId: evIds[8], productName: 'Desi Cow Ghee', trialsCount: 95, convertedCount: 42, trialDate: curMon },
    { id: 'demo_t11', eventId: evIds[9], productName: 'A2 Desi Cow Milk (500ml)', trialsCount: 290, convertedCount: 152, trialDate: todayIso },
    { id: 'demo_t12', eventId: evIds[9], productName: 'Cultured Buffalo Butter', trialsCount: 230, convertedCount: 96, trialDate: todayIso },
    { id: 'demo_t13', eventId: evIds[10], productName: 'A2 Desi Cow Milk (500ml)', trialsCount: 110, convertedCount: 54, trialDate: todayIso },
    { id: 'demo_t14', eventId: evIds[10], productName: 'Desi Cow Ghee', trialsCount: 70, convertedCount: 24, trialDate: todayIso },
  ];
  for (const t of trialDocs) {
    const { id, ...rest } = t;
    batch2b.set(doc(db, 'product_trials', dId(id)), {
      ...rest,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
  }

  // Farm Visit Coupons (14 entries across 5 weeks + private contact)
  const couponDocs = [
    { id: 'demo_cpn_1', eventId: evIds[0], weekKey: getWeekBounds(w4Fri).weekKey, customerName: 'Raghavendra Prasad', mobileMasked: '••••••3011', couponsCount: 4, preferredVisitDate: shiftIso(w4Fri, 8), issuedDate: w4Fri, notes: 'Family of 4 booked Shadnagar visit', recordedBy: uid, recordedByName: 'Karthik Rao' },
    { id: 'demo_cpn_2', eventId: evIds[0], weekKey: getWeekBounds(w4Sat).weekKey, customerName: 'Meenakshi Sundaram', mobileMasked: '••••••7821', couponsCount: 3, preferredVisitDate: shiftIso(w4Sat, 7), issuedDate: w4Sat, notes: 'Requested antibiotic testing demo', recordedBy: uid, recordedByName: 'Priya Sharma' },
    { id: 'demo_cpn_3', eventId: evIds[3], weekKey: getWeekBounds(w3Sat).weekKey, customerName: 'Aravind Narasimhan', mobileMasked: '••••••6402', couponsCount: 5, preferredVisitDate: shiftIso(w3Sat, 7), issuedDate: w3Sat, notes: 'RWA committee family batch', recordedBy: uid, recordedByName: 'Priya Sharma' },
    { id: 'demo_cpn_4', eventId: evIds[3], weekKey: getWeekBounds(w3Sun).weekKey, customerName: 'Deepthi Reddy', mobileMasked: '••••••1904', couponsCount: 3, preferredVisitDate: shiftIso(w3Sun, 6), issuedDate: w3Sun, notes: 'Children weekend dairy tour', recordedBy: uid, recordedByName: 'Karthik Rao' },
    { id: 'demo_cpn_5', eventId: evIds[4], weekKey: getWeekBounds(w2Fri).weekKey, customerName: 'Sandeep Deshpande', mobileMasked: '••••••5518', couponsCount: 4, preferredVisitDate: shiftIso(w2Fri, 8), issuedDate: w2Fri, notes: 'Interested in A2 calf farm', recordedBy: uid, recordedByName: 'Karthik Rao' },
    { id: 'demo_cpn_6', eventId: evIds[5], weekKey: getWeekBounds(w2Sun).weekKey, customerName: 'Nitin Varma', mobileMasked: '••••••3349', couponsCount: 2, preferredVisitDate: shiftIso(w2Sun, 7), issuedDate: w2Sun, notes: 'Cult.fit member nutrition visit pass', recordedBy: uid, recordedByName: 'Sneha Reddy' },
    { id: 'demo_cpn_7', eventId: evIds[6], weekKey: getWeekBounds(w1Fri).weekKey, customerName: 'Suresh Menon', mobileMasked: '••••••4120', couponsCount: 4, preferredVisitDate: shiftIso(todayIso, 5), issuedDate: w1Fri, notes: 'Family of 4 confirmed for Sunday tour', recordedBy: uid, recordedByName: 'Arjun Nair' },
    { id: 'demo_cpn_8', eventId: evIds[7], weekKey: getWeekBounds(w1Sat).weekKey, customerName: 'Kavitha Krishnan', mobileMasked: '••••••8730', couponsCount: 2, preferredVisitDate: shiftIso(todayIso, 6), issuedDate: w1Sat, notes: 'Senior couple interested in ghee lab', recordedBy: uid, recordedByName: 'Ananya Intern' },
    { id: 'demo_cpn_9', eventId: evIds[8], weekKey: currentWeek.weekKey, customerName: 'Dr. Anand Kulkarni', mobileMasked: '••••••2278', couponsCount: 4, preferredVisitDate: shiftIso(todayIso, 5), issuedDate: curMon, notes: 'Referred apartment neighbors after Shadnagar lab tour', recordedBy: uid, recordedByName: userName },
    { id: 'demo_cpn_10', eventId: evIds[9], weekKey: currentWeek.weekKey, customerName: 'Priya Nair', mobileMasked: '••••••8834', couponsCount: 4, preferredVisitDate: shiftIso(todayIso, 6), issuedDate: todayIso, notes: 'Requested morning lab testing tour', recordedBy: uid, recordedByName: 'Sneha Reddy' },
    { id: 'demo_cpn_11', eventId: evIds[9], weekKey: currentWeek.weekKey, customerName: 'Vikram Aditya', mobileMasked: '••••••9215', couponsCount: 3, preferredVisitDate: shiftIso(todayIso, 12), issuedDate: todayIso, notes: 'Interested in next weekend visit', recordedBy: uid, recordedByName: 'Ananya Intern' },
    { id: 'demo_cpn_12', eventId: evIds[9], weekKey: currentWeek.weekKey, customerName: 'Shalini Verma', mobileMasked: '••••••6091', couponsCount: 2, preferredVisitDate: shiftIso(todayIso, 13), issuedDate: todayIso, notes: 'Couple signed up at carnival booth', recordedBy: uid, recordedByName: 'Meera Verma' },
    { id: 'demo_cpn_13', eventId: evIds[9], weekKey: currentWeek.weekKey, customerName: 'Ramesh Babu G.', mobileMasked: '••••••4412', couponsCount: 5, preferredVisitDate: shiftIso(todayIso, 7), issuedDate: curMon, notes: 'My Home Bhooja Tower 2 family group', recordedBy: uid, recordedByName: userName },
    { id: 'demo_cpn_14', eventId: evIds[10], weekKey: currentWeek.weekKey, customerName: 'Swapna Challa', mobileMasked: '••••••7190', couponsCount: 3, preferredVisitDate: shiftIso(todayIso, 10), issuedDate: todayIso, notes: 'Pre-booked coupon for Lodha KPHB launch', recordedBy: uid, recordedByName: 'Priya Sharma' },
  ];
  for (const c of couponDocs) {
    const { id, ...rest } = c;
    const cpnId = dId(id);
    batch2b.set(doc(db, 'farm_visit_coupons', cpnId), {
      ...rest,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
    const last4 = c.mobileMasked.slice(-4);
    batch2b.set(doc(db, 'farm_visit_coupons', cpnId, 'private', 'contact'), {
      ownerUid: uid,
      contactValue: `+91 984901${last4}`,
      contactConsent: true,
      createdAt: serverTimestamp(),
    });
  }

  // App Installs & Recharges (16 entries across 5 weeks + private contact)
  const rechargeDocs = [
    { id: 'demo_rch_1', eventId: evIds[0], weekKey: getWeekBounds(w4Fri).weekKey, customerName: 'Padma S.', appInstalled: true, recharged: true, rechargeAmount: 2000, planType: '30-Day A2 Subscription', rechargeDate: w4Fri, notes: 'Onboarded at Avatar clubhouse', recordedBy: uid, recordedByName: 'Karthik Rao' },
    { id: 'demo_rch_2', eventId: evIds[0], weekKey: getWeekBounds(w4Sat).weekKey, customerName: 'Harsha Vardhan B.', appInstalled: true, recharged: true, rechargeAmount: 1500, planType: 'Monthly Wallet', rechargeDate: w4Sat, notes: 'Subscribed to A2 milk + curd', recordedBy: uid, recordedByName: 'Priya Sharma' },
    { id: 'demo_rch_3', eventId: evIds[1], weekKey: getWeekBounds(w4Sun).weekKey, customerName: 'Nitin Agarwal', appInstalled: true, recharged: true, rechargeAmount: 1000, planType: 'Trial Starter Pack', rechargeDate: w4Sun, notes: 'Retail checkout scan install', recordedBy: uid, recordedByName: 'Arjun Nair' },
    { id: 'demo_rch_4', eventId: evIds[2], weekKey: getWeekBounds(w3Fri).weekKey, customerName: 'Rohan Saxena', appInstalled: true, recharged: true, rechargeAmount: 1500, planType: 'Daily Pro+ Gym Pack', rechargeDate: w3Fri, notes: 'High protein morning plan', recordedBy: uid, recordedByName: 'Sneha Reddy' },
    { id: 'demo_rch_5', eventId: evIds[3], weekKey: getWeekBounds(w3Sat).weekKey, customerName: 'Vasudha Rao', appInstalled: true, recharged: true, rechargeAmount: 3000, planType: '60-Day Family Wallet', rechargeDate: w3Sat, notes: 'Prestige family daily delivery', recordedBy: uid, recordedByName: 'Priya Sharma' },
    { id: 'demo_rch_6', eventId: evIds[3], weekKey: getWeekBounds(w3Sun).weekKey, customerName: 'Gautam Menon', appInstalled: true, recharged: true, rechargeAmount: 2000, planType: '30-Day A2 Subscription', rechargeDate: w3Sun, notes: 'Switched from Country Delight', recordedBy: uid, recordedByName: 'Karthik Rao' },
    { id: 'demo_rch_7', eventId: evIds[4], weekKey: getWeekBounds(w2Fri).weekKey, customerName: 'Bhavana Hegde', appInstalled: true, recharged: true, rechargeAmount: 2500, planType: '30-Day Family Combo', rechargeDate: w2Fri, notes: 'Aparna Zenith Tower 3 subscriber', recordedBy: uid, recordedByName: 'Karthik Rao' },
    { id: 'demo_rch_8', eventId: evIds[4], weekKey: getWeekBounds(w2Sat).weekKey, customerName: 'Tejaswi K.', appInstalled: true, recharged: true, rechargeAmount: 1500, planType: 'Monthly Wallet', rechargeDate: w2Sat, notes: 'Weekend stall conversion', recordedBy: uid, recordedByName: 'Ananya Intern' },
    { id: 'demo_rch_9', eventId: evIds[5], weekKey: getWeekBounds(w2Sun).weekKey, customerName: 'Aditya Kapoor', appInstalled: true, recharged: false, rechargeAmount: 0, planType: 'App Installed (Trial)', rechargeDate: w2Sun, notes: 'Installed app after gym bar sampling', recordedBy: uid, recordedByName: 'Meera Verma' },
    { id: 'demo_rch_10', eventId: evIds[6], weekKey: getWeekBounds(w1Fri).weekKey, customerName: 'Kiran Rao', appInstalled: true, recharged: true, rechargeAmount: 1500, planType: 'Monthly Wallet', rechargeDate: w1Fri, notes: 'Activated A2 Cow Milk daily plan', recordedBy: uid, recordedByName: 'Arjun Nair' },
    { id: 'demo_rch_11', eventId: evIds[7], weekKey: getWeekBounds(w1Sat).weekKey, customerName: 'Sailaja Devi', appInstalled: true, recharged: true, rechargeAmount: 1000, planType: 'Trial Starter Pack', rechargeDate: w1Sat, notes: 'Probiotic curd morning delivery', recordedBy: uid, recordedByName: 'Priya Sharma' },
    { id: 'demo_rch_12', eventId: evIds[8], weekKey: currentWeek.weekKey, customerName: 'Suresh Chandra K.', appInstalled: true, recharged: true, rechargeAmount: 3000, planType: '60-Day Family Wallet', rechargeDate: curMon, notes: 'Subscribed post Shadnagar lab testing tour', recordedBy: uid, recordedByName: userName },
    { id: 'demo_rch_13', eventId: evIds[9], weekKey: currentWeek.weekKey, customerName: 'Nandini Sharma', appInstalled: true, recharged: true, rechargeAmount: 2500, planType: '30-Day A2 Subscription', rechargeDate: todayIso, notes: 'Installed Sid’s Farm app at booth & recharged INR 2500', recordedBy: uid, recordedByName: 'Ananya Intern' },
    { id: 'demo_rch_14', eventId: evIds[9], weekKey: currentWeek.weekKey, customerName: 'Harish Reddy', appInstalled: true, recharged: true, rechargeAmount: 1500, planType: 'Monthly Wallet', rechargeDate: todayIso, notes: 'First-time wallet recharge at carnival', recordedBy: uid, recordedByName: 'Sneha Reddy' },
    { id: 'demo_rch_15', eventId: evIds[9], weekKey: currentWeek.weekKey, customerName: 'Pooja Deshmukh', appInstalled: true, recharged: true, rechargeAmount: 2000, planType: 'Daily Pro+ Family Pack', rechargeDate: curMon, notes: 'Onboarded during morning tasting', recordedBy: uid, recordedByName: 'Meera Verma' },
    { id: 'demo_rch_16', eventId: evIds[10], weekKey: currentWeek.weekKey, customerName: 'Kalyan Varma', appInstalled: true, recharged: true, rechargeAmount: 1500, planType: '30-Day A2 Subscription', rechargeDate: todayIso, notes: 'Pre-registered society resident wallet top-up', recordedBy: uid, recordedByName: 'Priya Sharma' },
  ];
  rechargeDocs.forEach((r, idx) => {
    const { id, ...rest } = r;
    const rchId = dId(id);
    const phoneDigits = String(8100 + idx * 13).slice(0, 4);
    batch2b.set(doc(db, 'app_recharges', rchId), {
      ...rest,
      mobileMasked: `••••••${phoneDigits}`,
      contactConsent: true,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
    batch2b.set(doc(db, 'app_recharges', rchId, 'private', 'contact'), {
      ownerUid: uid,
      contactValue: `+91 984802${phoneDigits}`,
      contactConsent: true,
      createdAt: serverTimestamp(),
    });
  });

  // Leads (12 entries across 5 weeks + private contacts where consented)
  const leadDocs = [
    { id: 'demo_l1', eventId: evIds[0], leadName: 'My Home Avatar Block 4 Families', leadType: 'Society Bulk', contactConsent: true, location: 'Puppalaguda', interestedProducts: 'A2 Desi Cow Milk, Buffalo Cup Curd', status: 'Converted' },
    { id: 'demo_l2', eventId: evIds[1], leadName: 'Jubilee Organic Mart Store', leadType: 'Retailer Inquiry', contactConsent: true, location: 'Jubilee Hills', interestedProducts: 'Cow Ghee (500ml), Cultured Buffalo Butter', status: 'Converted' },
    { id: 'demo_l3', eventId: evIds[2], leadName: 'Golds Gym Trainer Nutrition Circle', leadType: 'Consumer Subscription', contactConsent: true, location: 'Madhapur', interestedProducts: 'High Protein Milk (250ml), Malai Paneer', status: 'Converted' },
    { id: 'demo_l4', eventId: evIds[3], leadName: 'Prestige High Fields RWA Wing B', leadType: 'Society Bulk', contactConsent: true, location: 'Kokapet', interestedProducts: 'A2 Desi Cow Milk, Honey Fruit & Nut Muesli', status: 'Contacted' },
    { id: 'demo_l5', eventId: evIds[4], leadName: 'Aparna Zenith Block C RWA', leadType: 'Society Bulk', contactConsent: true, location: 'Nallagandla', interestedProducts: 'A2 Desi Cow Milk, Buffalo Cup Curd', status: 'Converted' },
    { id: 'demo_l6', eventId: evIds[5], leadName: 'Cult.fit Road 36 Member Group', leadType: 'Consumer Subscription', contactConsent: false, location: 'Jubilee Hills', interestedProducts: 'High Protein Curd, Malai Paneer', status: 'Contacted' },
    { id: 'demo_l7', eventId: evIds[6], leadName: 'Ratnadeep Kondapur Dairy Desk', leadType: 'Retailer Inquiry', contactConsent: true, location: 'Kondapur', interestedProducts: 'Cow Ghee (500ml), Buffalo Milk', status: 'Converted' },
    { id: 'demo_l8', eventId: evIds[7], leadName: 'Telecom Nagar Morning Walkers', leadType: 'Consumer Subscription', contactConsent: true, location: 'Gachibowli', interestedProducts: 'Probiotic Cup Curd, Sweet Lassi', status: 'New' },
    { id: 'demo_l9', eventId: evIds[8], leadName: 'Shadnagar Eco Apartment Group', leadType: 'Society Bulk', contactConsent: true, location: 'Shadnagar', interestedProducts: 'A2 Desi Cow Milk, Desi Cow Ghee', status: 'Converted' },
    { id: 'demo_l10', eventId: evIds[9], leadName: 'Bhooja Tower 4 Group', leadType: 'Consumer Subscription', contactConsent: false, location: 'Raidurg', interestedProducts: 'A2 Desi Cow Milk, Cultured Buffalo Butter', status: 'New' },
    { id: 'demo_l11', eventId: evIds[9], leadName: 'Bhooja Sports Club Nutrition Desk', leadType: 'Retailer Inquiry', contactConsent: true, location: 'Raidurg', interestedProducts: 'High Protein Milk (250ml), Malai Paneer', status: 'Contacted' },
    { id: 'demo_l12', eventId: evIds[10], leadName: 'Lodha Bellezza Cultural Committee', leadType: 'Society Bulk', contactConsent: true, location: 'KPHB Phase 4', interestedProducts: 'A2 Desi Cow Milk, Desi Cow Ghee', status: 'New' },
  ];
  leadDocs.forEach((l, idx) => {
    const { id, ...rest } = l;
    const leadId = dId(id);
    batch2b.set(doc(db, 'leads', leadId), {
      ...rest,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
    if (l.contactConsent) {
      batch2b.set(doc(db, 'leads', leadId, 'private', 'contact'), {
        ownerUid: uid,
        contactValue: `+91 98660${String(40100 + idx * 19).slice(0, 5)}`,
        contactConsent: true,
        createdAt: serverTimestamp(),
      });
    }
  });

  // Competitor Observations (11 entries across brands & weeks)
  const compDocs = [
    { id: 'demo_c1', eventId: evIds[0], competitorBrand: 'Country Delight', competitorProduct: 'A2 Cow Milk (450ml)', competitorPrice: 68, packagingSize: '450ml Pouch', promotionalOffers: '40% wallet cashback for first 7 days', shelfVisibility: 'Not Applicable', consumerOpinion: 'Customers appreciated learning Country Delight pouch is 450ml vs Sids Farm full 500ml.', competitorActivities: 'Door-to-door morning flyer drop', location: 'Puppalaguda, Hyderabad', recordedByName: 'Karthik Rao' },
    { id: 'demo_c2', eventId: evIds[1], competitorBrand: 'Heritage Foods', competitorProduct: 'Cow Ghee (500ml)', competitorPrice: 495, packagingSize: '500ml Jar', promotionalOffers: 'INR 20 off shelf neck hanger', shelfVisibility: 'High', consumerOpinion: 'Price-sensitive shoppers compare INR 21 shelf gap before tasting.', competitorActivities: 'Eye-level chiller header card', location: 'Jubilee Hills, Hyderabad', recordedByName: 'Arjun Nair' },
    { id: 'demo_c3', eventId: evIds[2], competitorBrand: 'Amul', competitorProduct: 'Pro Milk Shake (200ml)', competitorPrice: 50, packagingSize: '200ml Tetra Pack', promotionalOffers: 'Multi-buy 4-pack offer', shelfVisibility: 'High', consumerOpinion: 'Gym members prefer Sids Farm High Protein Milk (25g fresh milk protein) over UHT shakes.', competitorActivities: 'Gym vending machine placement', location: 'Madhapur, Hyderabad', recordedByName: 'Sneha Reddy' },
    { id: 'demo_c4', eventId: evIds[3], competitorBrand: 'Akshayakalpa', competitorProduct: 'Organic A2 Milk (500ml)', competitorPrice: 78, packagingSize: '500ml Bottle', promotionalOffers: 'Free weekend yogurt sample', shelfVisibility: 'Medium', consumerOpinion: 'Sids Farm priced slightly lower while matching RTPCR & 45-parameter testing transparency.', competitorActivities: 'Clubhouse noticeboard poster', location: 'Kokapet, Hyderabad', recordedByName: 'Priya Sharma' },
    { id: 'demo_c5', eventId: evIds[4], competitorBrand: 'Country Delight', competitorProduct: 'Cow Milk (450ml)', competitorPrice: 40, packagingSize: '450ml Pouch', promotionalOffers: 'Refer-a-friend INR 150 credit', shelfVisibility: 'Not Applicable', consumerOpinion: 'Morning delivery punctuality decides retention between both brands.', competitorActivities: 'App push notifications in society', location: 'Nallagandla, Hyderabad', recordedByName: 'Karthik Rao' },
    { id: 'demo_c6', eventId: evIds[6], competitorBrand: 'Heritage Foods', competitorProduct: 'Full Cream Buffalo Milk (500ml)', competitorPrice: 54, packagingSize: '500ml Pouch', promotionalOffers: 'Retailer margin +2%', shelfVisibility: 'High', consumerOpinion: 'Shoppers prefer Sids Farm for thicker malai yield.', competitorActivities: 'Store aisle chiller branding', location: 'Kondapur, Hyderabad', recordedByName: 'Arjun Nair' },
    { id: 'demo_c7', eventId: evIds[7], competitorBrand: 'Dodla Dairy', competitorProduct: 'Cup Curd (400g)', competitorPrice: 68, packagingSize: '400g Cup', promotionalOffers: 'Buy 2 get 1 small buttermilk', shelfVisibility: 'High', consumerOpinion: 'Sids Farm Probiotic Cup Curd wins clearly on smooth non-sour taste.', competitorActivities: 'End-cap freezer placement', location: 'Gachibowli, Hyderabad', recordedByName: 'Priya Sharma' },
    { id: 'demo_c8', eventId: evIds[9], competitorBrand: 'Dodla Dairy', competitorProduct: 'Full Cream Milk (500ml)', competitorPrice: 52, packagingSize: '500ml Pouch', promotionalOffers: 'Retailer early delivery discount', shelfVisibility: 'High', consumerOpinion: 'Sids Farm wins hands down on antibiotic-free lab testing trust.', competitorActivities: 'Morning crates outside main gate', location: 'Raidurg, Hyderabad', recordedByName: 'Sneha Reddy' },
    { id: 'demo_c9', eventId: evIds[9], competitorBrand: 'Country Delight', competitorProduct: 'Malai Paneer (200g)', competitorPrice: 145, packagingSize: '200g Vacuum Pack', promotionalOffers: 'Combo offer with milk', shelfVisibility: 'Not Applicable', consumerOpinion: 'Bhooja families rated Sids Farm Malai Paneer softer after grilling.', competitorActivities: 'Digital gate flyer', location: 'Raidurg, Hyderabad', recordedByName: 'Arjun Nair' },
    { id: 'demo_c10', eventId: evIds[9], competitorBrand: 'Akshayakalpa', competitorProduct: 'Artisanal Cow Ghee (500ml)', competitorPrice: 560, packagingSize: '500ml Glass Jar', promotionalOffers: 'Flat INR 35 loyalty coupon', shelfVisibility: 'Medium', consumerOpinion: 'Sids Farm Desi Cow Ghee preferred on taste-to-price balance during carnival sampling.', competitorActivities: 'Resident WhatsApp banner', location: 'Raidurg, Hyderabad', recordedByName: userName },
    { id: 'demo_c11', eventId: evIds[10], competitorBrand: 'Heritage Foods', competitorProduct: 'A2 Cow Milk (500ml)', competitorPrice: 70, packagingSize: '500ml Pouch', promotionalOffers: 'Apartment bulk weekend bundle', shelfVisibility: 'High', consumerOpinion: 'Residents curious to compare lab testing transparency vs Heritage pouch.', competitorActivities: 'Lobby standee near gate B', location: 'KPHB Phase 4, Hyderabad', recordedByName: 'Priya Sharma' },
  ];
  for (const c of compDocs) {
    const { id, ...rest } = c;
    batch2b.set(doc(db, 'competitor_observations', dId(id)), {
      ...rest,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      createdAt: serverTimestamp(),
    });
  }

  await commitBatch('demo_seed/batch2b_sales_engagement_competitors', batch2b);

  // -------------------- BATCH 3A + 3B: Travel Allowance Trips (Two-step per firestore.rules) --------------------
  const travelSpecs = [
    { id: 'demo_trip_1', event: demoEvents[0], tripDate: w4Fri, tripDirection: 'TO_EVENT' as const, startLat: 17.441, startLng: 78.389, endLat: 17.405, endLng: 78.342, km: 14.2, pts: 118, method: 'GPS_LIVE' as const, notes: 'Hitec hub to My Home Avatar morning setup' },
    { id: 'demo_trip_2', event: demoEvents[0], tripDate: w4Fri, tripDirection: 'TO_HOME' as const, startLat: 17.405, startLng: 78.342, endLat: 17.441, endLng: 78.389, km: 14.5, pts: 122, method: 'GPS_LIVE' as const, notes: 'Return leg after morning canopy close' },
    { id: 'demo_trip_3', event: demoEvents[2], tripDate: w3Fri, tripDirection: 'TO_EVENT' as const, startLat: 17.428, startLng: 78.371, endLat: 17.448, endLng: 78.391, km: 9.6, pts: 84, method: 'GPS_LIVE' as const, notes: 'Morning gym activation run' },
    { id: 'demo_trip_4', event: demoEvents[3], tripDate: w3Sat, tripDirection: 'TO_EVENT' as const, startLat: 17.442, startLng: 78.379, endLat: 17.392, endLng: 78.334, km: 16.8, pts: 136, method: 'ROUTE_VERIFIED' as const, notes: 'ORR service road to Prestige High Fields' },
    { id: 'demo_trip_5', event: demoEvents[4], tripDate: w2Fri, tripDirection: 'TO_EVENT' as const, startLat: 17.444, startLng: 78.374, endLat: 17.469, endLng: 78.316, km: 13.4, pts: 112, method: 'GPS_LIVE' as const, notes: 'Morning travel to Aparna Sarovar Zenith' },
    { id: 'demo_trip_6', event: demoEvents[4], tripDate: w2Fri, tripDirection: 'TO_HOME' as const, startLat: 17.469, startLng: 78.316, endLat: 17.444, endLng: 78.374, km: 13.1, pts: 109, method: 'GPS_LIVE' as const, notes: 'Return after courtyard sampling' },
    { id: 'demo_trip_7', event: demoEvents[6], tripDate: w1Fri, tripDirection: 'TO_EVENT' as const, startLat: 17.435, startLng: 78.382, endLat: 17.462, endLng: 78.356, km: 11.8, pts: 94, method: 'GPS_LIVE' as const, notes: 'Evening chiller activation commute' },
    { id: 'demo_trip_8', event: demoEvents[8], tripDate: curMon, tripDirection: 'TO_EVENT' as const, startLat: 17.434, startLng: 78.373, endLat: 17.071, endLng: 78.209, km: 48.4, pts: 310, method: 'GPS_LIVE' as const, notes: 'Hyderabad to Shadnagar Partner Dairy Farm Tour' },
    { id: 'demo_trip_9', event: demoEvents[8], tripDate: curMon, tripDirection: 'TO_HOME' as const, startLat: 17.071, startLng: 78.209, endLat: 17.434, endLng: 78.373, km: 48.1, pts: 304, method: 'GPS_LIVE' as const, notes: 'Return leg from Shadnagar Partner Dairy Farm Tour' },
    { id: 'demo_trip_10', event: demoEvents[9], tripDate: todayIso, tripDirection: 'TO_EVENT' as const, startLat: 17.452, startLng: 78.368, endLat: 17.434, endLng: 78.373, km: 8.6, pts: 72, method: 'GPS_LIVE' as const, notes: 'Morning arrival at My Home Bhooja Carnival' },
    { id: 'demo_trip_11', event: demoEvents[9], tripDate: todayIso, tripDirection: 'TO_HOME' as const, startLat: 17.434, startLng: 78.373, endLat: 17.452, endLng: 78.368, km: 8.9, pts: 75, method: 'GPS_LIVE' as const, notes: 'Afternoon return post carnival wrap-up' },
    { id: 'demo_trip_12', event: demoEvents[10], tripDate: todayIso, tripDirection: 'TO_EVENT' as const, startLat: 17.434, startLng: 78.373, endLat: 17.484, endLng: 78.389, km: 10.4, pts: 88, method: 'ROUTE_VERIFIED' as const, notes: 'Site readiness inspection to Lodha Bellezza KPHB' },
  ];

  const batch3a = writeBatch(db);
  for (const t of travelSpecs) {
    batch3a.set(doc(db, 'travel_trips', dId(t.id)), {
      eventId: t.event.id,
      eventCode: t.event.eventCode,
      eventName: t.event.name,
      eventLocation: t.event.location,
      tripDate: t.tripDate,
      tripDirection: t.tripDirection,
      userId: uid,
      userName,
      userTier,
      status: 'IN_PROGRESS',
      startLat: t.startLat,
      startLng: t.startLng,
      gpsTrackedKm: 0,
      trackedDistanceKm: 0,
      trackedPointsCount: 1,
      ratePerKm: TRAVEL_RATE_PER_KM,
      allowanceAmountInr: 0,
      verificationMethod: t.method,
      startedAtIso: `${t.tripDate}T06:00:00.000Z`,
      notes: t.notes,
      isDemo: true,
      createdBy: uid,
      authorizedUids,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await commitBatch('demo_seed/batch3a_travel_start', batch3a);

  const batch3b = writeBatch(db);
  for (const t of travelSpecs) {
    const allowance = Number((t.km * TRAVEL_RATE_PER_KM).toFixed(2));
    batch3b.update(doc(db, 'travel_trips', dId(t.id)), {
      status: 'COMPLETED',
      endLat: t.endLat,
      endLng: t.endLng,
      routeDistanceKm: t.km,
      gpsTrackedKm: t.km,
      trackedDistanceKm: t.km,
      trackedPointsCount: t.pts,
      allowanceAmountInr: allowance,
      verificationMethod: t.method,
      endedAtIso: `${t.tripDate}T06:45:00.000Z`,
      notes: t.notes,
      updatedAt: serverTimestamp(),
    });
  }
  await commitBatch('demo_seed/batch3b_travel_complete', batch3b);

  return {
    eventsCount: demoEvents.length,
    salesCount: salesDocs.length,
    feedbackCount: fbDocs.length,
    trialsCount: trialDocs.length,
    couponsCount: couponDocs.length,
    rechargesCount: rechargeDocs.length,
    leadsCount: leadDocs.length,
    competitorsCount: compDocs.length,
    attendanceCount: attSubs.length,
    travelTripsCount: travelSpecs.length,
    reportsCount: reportSpecs.length,
  };
}
