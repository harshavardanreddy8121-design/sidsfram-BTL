import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface PdfReportInput {
  event: Record<string, any>;
  sales: Record<string, any>[];
  feedback: Record<string, any>[];
  competitors: Record<string, any>[];
  trials: Record<string, any>[];
  leadsCount: number;
  reportData: Record<string, any>;
  reportVersion: number;
}

function drawVectorPieSlice(
  doc: jsPDF,
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
  color: [number, number, number]
) {
  const step = 4;
  const points: [number, number][] = [];
  for (let deg = startDeg; deg <= endDeg; deg += step) {
    const rad = ((deg - 90) * Math.PI) / 180;
    points.push([cx + r * Math.cos(rad), cy + r * Math.sin(rad)]);
  }
  const endRad = ((endDeg - 90) * Math.PI) / 180;
  points.push([cx + r * Math.cos(endRad), cy + r * Math.sin(endRad)]);

  doc.setFillColor(color[0], color[1], color[2]);
  for (let i = 0; i < points.length - 1; i++) {
    doc.triangle(cx, cy, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], 'F');
  }
}

export function generateEventReportPdfBuffer(input: PdfReportInput): Buffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { event, sales, feedback, competitors, trials, leadsCount, reportData, reportVersion } = input;
  const genDate = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // 1. Corporate Brand Header Bar (Sid's Farm Forest Green #166534)
  doc.setFillColor(22, 101, 52);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14.5);
  doc.text('SIDS FARM — VISUAL BTL INTELLIGENCE REPORT', 14, 12);
  doc.setFontSize(8.5);
  doc.text(
    `${event.eventCode || ''} · ${event.name || ''} · Event Date: ${event.eventDate || '-'} · Version v${reportVersion}`,
    14,
    18.5
  );
  doc.setFontSize(7.5);
  doc.text(`Generated: ${genDate} · Location: ${event.venueName || event.location || '-'}`, 14, 24);

  const totalRevenue = sales.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
  const totalUnits = sales.reduce((sum, s) => sum + Number(s.unitsSold || 0), 0);
  const totalTrials = trials.reduce((sum, t) => sum + Number(t.trialsCount || 0), 0);
  const totalConverted = trials.reduce((sum, t) => sum + Number(t.convertedCount || 0), 0);
  const convRate = totalTrials > 0 ? Math.round((totalConverted / totalTrials) * 100) : 0;
  const positiveCount = feedback.filter((f) => f.sentiment === 'Positive').length;
  const neutralCount = feedback.filter((f) => f.sentiment === 'Neutral').length;
  const negativeCount = feedback.filter((f) => f.sentiment === 'Negative').length;
  const totalFeedback = feedback.length;
  const posShare = totalFeedback > 0 ? Math.round((positiveCount / totalFeedback) * 100) : 0;
  const footfall = Number(event.actualFootfall ?? 0);
  const samplesDist = Number(event.samplesDistributed ?? 0);

  let y = 34;

  // 2. 4 Executive KPI Cards
  const cardW = 43.5;
  const cardH = 19;
  const cardGap = 2.6;
  const kpiCards = [
    {
      label: 'SALES REVENUE',
      val: `INR ${totalRevenue.toLocaleString('en-IN')}`,
      sub: `${totalUnits} units sold`,
      accent: [22, 101, 52] as [number, number, number],
    },
    {
      label: 'FOOTFALL & SAMPLING',
      val: `${footfall.toLocaleString('en-IN')} Visitors`,
      sub: `${samplesDist.toLocaleString('en-IN')} samples given`,
      accent: [16, 185, 129] as [number, number, number],
    },
    {
      label: 'TRIAL CONVERSION',
      val: `${convRate}% Rate`,
      sub: `${totalConverted} / ${totalTrials} converted`,
      accent: [2, 132, 199] as [number, number, number],
    },
    {
      label: 'SENTIMENT & LEADS',
      val: `${posShare}% Positive`,
      sub: `${totalFeedback} fb · ${leadsCount} leads`,
      accent: [217, 119, 6] as [number, number, number],
    },
  ];

  kpiCards.forEach((c, idx) => {
    const x = 14 + idx * (cardW + cardGap);
    doc.setFillColor(248, 251, 249);
    doc.setDrawColor(215, 230, 218);
    doc.roundedRect(x, y, cardW, cardH, 1.5, 1.5, 'FD');
    doc.setFillColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.rect(x, y, 1.8, cardH, 'F');
    doc.setFontSize(6.5);
    doc.setTextColor(90, 115, 100);
    doc.text(c.label, x + 4, y + 5);
    doc.setFontSize(9.5);
    doc.setTextColor(12, 28, 18);
    doc.text(c.val, x + 4, y + 11.5);
    doc.setFontSize(6.5);
    doc.setTextColor(105, 125, 115);
    doc.text(c.sub, x + 4, y + 16.5);
  });

  y += 24;

  // 3. Embedded 2x2 Visual Performance Charts Section
  doc.setFontSize(10.5);
  doc.setTextColor(17, 28, 20);
  doc.text('1. Executive Performance Charts & Visual Analytics', 14, y);
  y += 4;

  // --- Row 1 Left: Product Revenue Column Bar Chart (x: 14..103, w=89, h=52) ---
  const c1x = 14;
  const c1y = y;
  const boxW = 89;
  const boxH = 52;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(215, 226, 216);
  doc.roundedRect(c1x, c1y, boxW, boxH, 1.5, 1.5, 'FD');
  doc.setFillColor(22, 101, 52);
  doc.rect(c1x, c1y, boxW, 1.2, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(17, 28, 20);
  doc.text('Product Sales & Revenue Comparison', c1x + 3, c1y + 5.5);

  const productRevMap = new Map<string, number>();
  for (const s of sales) {
    const p = String(s.productName || 'SKU').trim();
    productRevMap.set(p, (productRevMap.get(p) || 0) + Number(s.totalRevenue || 0));
  }
  const topProdBars = Array.from(productRevMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  if (topProdBars.length > 0) {
    const maxRev = Math.max(...topProdBars.map((p) => p[1]), 1);
    const chartLeft = c1x + 6;
    const chartBottom = c1y + 42;
    const chartMaxH = 26;
    const slot = (boxW - 12) / topProdBars.length;
    const barW = Math.min(11, slot * 0.6);

    doc.setDrawColor(232, 238, 233);
    doc.line(chartLeft, chartBottom - chartMaxH, c1x + boxW - 4, chartBottom - chartMaxH);
    doc.line(chartLeft, chartBottom - chartMaxH / 2, c1x + boxW - 4, chartBottom - chartMaxH / 2);
    doc.setDrawColor(160, 180, 165);
    doc.line(chartLeft, chartBottom, c1x + boxW - 4, chartBottom);

    topProdBars.forEach(([name, rev], idx) => {
      const h = Math.max(2, (rev / maxRev) * chartMaxH);
      const bx = chartLeft + idx * slot + (slot - barW) / 2;
      const by = chartBottom - h;
      doc.setFillColor(idx % 2 === 0 ? 13 : 16, idx % 2 === 0 ? 110 : 185, idx % 2 === 0 ? 71 : 129);
      doc.roundedRect(bx, by, barW, h, 0.8, 0.8, 'F');
      doc.setFontSize(5.5);
      doc.setTextColor(12, 28, 18);
      doc.text(rev >= 1000 ? `${(rev / 1000).toFixed(1)}k` : String(rev), bx + barW / 2, by - 1.2, {
        align: 'center',
      });
      doc.setTextColor(70, 95, 78);
      doc.text(name.slice(0, 9), bx + barW / 2, chartBottom + 4, { align: 'center' });
    });
  } else {
    doc.setFontSize(7);
    doc.setTextColor(120, 135, 125);
    doc.text('No sales records logged for this event yet.', c1x + 8, c1y + 28);
  }

  // --- Row 1 Right: Customer Sentiment Donut Chart (x: 107..196, w=89, h=52) ---
  const c2x = 107;
  const c2y = y;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(215, 226, 216);
  doc.roundedRect(c2x, c2y, boxW, boxH, 1.5, 1.5, 'FD');
  doc.setFillColor(16, 185, 129);
  doc.rect(c2x, c2y, boxW, 1.2, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(17, 28, 20);
  doc.text('Customer Voice & Sentiment Donut', c2x + 3, c2y + 5.5);

  if (totalFeedback > 0) {
    const cx = c2x + 22;
    const cy = c2y + 29;
    const r = 14;
    const slices: { label: string; count: number; color: [number, number, number] }[] = [
      { label: 'Positive', count: positiveCount, color: [22, 163, 74] },
      { label: 'Neutral', count: neutralCount, color: [217, 119, 6] },
      { label: 'Negative', count: negativeCount, color: [220, 38, 38] },
    ];
    let curDeg = 0;
    slices.forEach((sl) => {
      if (sl.count <= 0) return;
      const sweep = (sl.count / totalFeedback) * 360;
      drawVectorPieSlice(doc, cx, cy, r, curDeg, curDeg + sweep, sl.color);
      curDeg += sweep;
    });
    // Inner Donut Cutout
    doc.setFillColor(255, 255, 255);
    doc.circle(cx, cy, 7.5, 'F');
    doc.setFontSize(6.5);
    doc.setTextColor(12, 28, 18);
    doc.text(`${posShare}%`, cx, cy + 1, { align: 'center' });
    doc.setFontSize(4.8);
    doc.setTextColor(90, 115, 100);
    doc.text('POS', cx, cy + 4, { align: 'center' });

    // Legend
    let ly = c2y + 18;
    slices.forEach((sl) => {
      const pct = Math.round((sl.count / totalFeedback) * 100);
      doc.setFillColor(sl.color[0], sl.color[1], sl.color[2]);
      doc.roundedRect(c2x + 42, ly - 2.5, 3, 3, 0.5, 0.5, 'F');
      doc.setFontSize(6.8);
      doc.setTextColor(17, 28, 20);
      doc.text(`${sl.label}: ${sl.count} (${pct}%)`, c2x + 47, ly);
      ly += 8.5;
    });
  } else {
    doc.setFontSize(7);
    doc.setTextColor(120, 135, 125);
    doc.text('No customer feedback captured yet.', c2x + 8, c2y + 28);
  }

  y += boxH + 4;

  // --- Row 2 Left: BTL Engagement & Conversion Funnel Bars ---
  const c3x = 14;
  const c3y = y;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(215, 226, 216);
  doc.roundedRect(c3x, c3y, boxW, 44, 1.5, 1.5, 'FD');
  doc.setFillColor(2, 132, 199);
  doc.rect(c3x, c3y, boxW, 1.2, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(17, 28, 20);
  doc.text('BTL Engagement & Conversion Funnel', c3x + 3, c3y + 5.5);

  const funnelStages = [
    { label: 'Actual Footfall', val: footfall, color: [22, 101, 52] as [number, number, number] },
    { label: 'Samples Given', val: samplesDist, color: [16, 185, 129] as [number, number, number] },
    { label: 'Product Trials', val: totalTrials, color: [2, 132, 199] as [number, number, number] },
    { label: 'Units / Leads', val: totalUnits + leadsCount, color: [217, 119, 6] as [number, number, number] },
  ];
  const maxFunnel = Math.max(...funnelStages.map((s) => s.val), 1);
  let fy = c3y + 13;
  funnelStages.forEach((st) => {
    doc.setFontSize(6.2);
    doc.setTextColor(40, 60, 48);
    doc.text(st.label, c3x + 3, fy + 2.6);
    doc.setFillColor(238, 243, 239);
    doc.roundedRect(c3x + 28, fy, 42, 4, 0.8, 0.8, 'F');
    const fw = Math.max(2, (st.val / maxFunnel) * 42);
    doc.setFillColor(st.color[0], st.color[1], st.color[2]);
    doc.roundedRect(c3x + 28, fy, fw, 4, 0.8, 0.8, 'F');
    doc.setTextColor(17, 28, 20);
    doc.text(st.val.toLocaleString('en-IN'), c3x + 73, fy + 2.8);
    fy += 7.5;
  });

  // --- Row 2 Right: Competitor Pricing OR Trial Conversion Horizontal Bars ---
  const c4x = 107;
  const c4y = y;
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(215, 226, 216);
  doc.roundedRect(c4x, c4y, boxW, 44, 1.5, 1.5, 'FD');
  doc.setFillColor(217, 119, 6);
  doc.rect(c4x, c4y, boxW, 1.2, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(17, 28, 20);

  if (competitors.length > 0) {
    doc.text('Competitor Price Benchmark (INR)', c4x + 3, c4y + 5.5);
    const compBars = competitors.slice(0, 4);
    const maxPrice = Math.max(...compBars.map((c) => Number(c.competitorPrice || 0)), 1);
    let cy2 = c4y + 13;
    compBars.forEach((c) => {
      const price = Number(c.competitorPrice || 0);
      const lbl = `${String(c.competitorBrand || '').slice(0, 11)}`;
      doc.setFontSize(6.2);
      doc.setTextColor(40, 60, 48);
      doc.text(lbl, c4x + 3, cy2 + 2.6);
      doc.setFillColor(238, 243, 239);
      doc.roundedRect(c4x + 28, cy2, 42, 4, 0.8, 0.8, 'F');
      doc.setFillColor(217, 119, 6);
      doc.roundedRect(c4x + 28, cy2, Math.max(2, (price / maxPrice) * 42), 4, 0.8, 0.8, 'F');
      doc.setTextColor(17, 28, 20);
      doc.text(`INR ${price}`, c4x + 73, cy2 + 2.8);
      cy2 += 7.5;
    });
  } else {
    doc.text('Product Trial Conversion Rates', c4x + 3, c4y + 5.5);
    const tBars = trials.slice(0, 4);
    if (tBars.length > 0) {
      let cy2 = c4y + 13;
      tBars.forEach((t) => {
        const cnt = Number(t.trialsCount || 0);
        const conv = Number(t.convertedCount || 0);
        const pct = cnt > 0 ? Math.round((conv / cnt) * 100) : 0;
        doc.setFontSize(6.2);
        doc.setTextColor(40, 60, 48);
        doc.text(String(t.productName || 'SKU').slice(0, 12), c4x + 3, cy2 + 2.6);
        doc.setFillColor(238, 243, 239);
        doc.roundedRect(c4x + 28, cy2, 42, 4, 0.8, 0.8, 'F');
        doc.setFillColor(13, 110, 71);
        doc.roundedRect(c4x + 28, cy2, Math.max(2, (pct / 100) * 42), 4, 0.8, 0.8, 'F');
        doc.setTextColor(17, 28, 20);
        doc.text(`${pct}%`, c4x + 73, cy2 + 2.8);
        cy2 += 7.5;
      });
    } else {
      doc.setFontSize(7);
      doc.setTextColor(120, 135, 125);
      doc.text('No competitor or trial benchmarks logged.', c4x + 8, c4y + 24);
    }
  }

  y += 49;

  // 4. AI Executive Summary Callout Box
  doc.setFontSize(10.5);
  doc.setTextColor(17, 28, 20);
  doc.text('2. Executive Summary & AI Intelligence', 14, y);
  y += 3.5;

  const summaryStr = String(reportData.summary || reportData.executiveSummary || 'No AI summary generated.');
  const summaryLines = doc.splitTextToSize(summaryStr, 174);
  const sumBoxH = Math.max(16, summaryLines.length * 4 + 6);
  if (y + sumBoxH > 272) {
    doc.addPage();
    y = 18;
  }
  doc.setFillColor(244, 249, 245);
  doc.setDrawColor(210, 228, 214);
  doc.roundedRect(14, y, 182, sumBoxH, 1.5, 1.5, 'FD');
  doc.setFontSize(8.2);
  doc.setTextColor(22, 40, 28);
  doc.text(summaryLines, 18, y + 5.5);
  y += sumBoxH + 5;

  if (Array.isArray(reportData.missingDataFlags) && reportData.missingDataFlags.length > 0) {
    if (y > 265) {
      doc.addPage();
      y = 18;
    }
    doc.setTextColor(180, 83, 9);
    doc.setFontSize(8);
    const flagText = doc.splitTextToSize(
      `Data Completeness Flags: ${reportData.missingDataFlags.join('; ')}`,
      182
    );
    doc.text(flagText, 14, y);
    doc.setTextColor(17, 28, 20);
    y += flagText.length * 4 + 4;
  }

  // 5. Event Overview Table
  if (y > 225) {
    doc.addPage();
    y = 18;
  }
  doc.setFontSize(10.5);
  doc.text('3. Event Overview & Field Metrics', 14, y);
  y += 3;
  autoTable(doc, {
    startY: y,
    theme: 'grid',
    headStyles: { fillColor: [22, 101, 52], textColor: 255, fontSize: 8 },
    styles: { fontSize: 7.8, cellPadding: 2 },
    head: [['Metric', 'Recorded Value', 'Metric', 'Recorded Value']],
    body: [
      ['Event Category', String(event.category || '-'), 'FM / SM Number', String(event.fmNumber || event.smNumber || '-')],
      ['Location / Venue', `${event.location || '-'} (${event.venueName || '-'})`, 'Team Leader / POC', String(event.pocName || event.teamLeaderName || '-')],
      ['Actual Footfall', String(footfall), 'Samples / Trials', `${samplesDist} samples / ${totalTrials} trials`],
      ['Total Sales Revenue', `INR ${totalRevenue.toLocaleString('en-IN')}`, 'Units Sold', String(totalUnits)],
      ['Leads Generated', String(leadsCount), 'Feedback (Pos / Neu / Neg)', `${positiveCount} / ${neutralCount} / ${negativeCount}`],
    ],
  });
  y = (doc as any).lastAutoTable.finalY + 7;

  // 6. Product Sales Table
  if (sales.length > 0) {
    if (y > 225) {
      doc.addPage();
      y = 18;
    }
    doc.setFontSize(10.5);
    doc.text('4. Product Sales & Sampling Breakdown', 14, y);
    y += 3;
    autoTable(doc, {
      startY: y,
      theme: 'striped',
      headStyles: { fillColor: [22, 101, 52], textColor: 255, fontSize: 8 },
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      head: [['Product', 'Category', 'Type', 'Units', 'Revenue (INR)', 'Purchasers']],
      body: sales.map((s) => [
        String(s.productName || ''),
        String(s.productCategory || ''),
        String(s.recordType || ''),
        String(s.unitsSold ?? 0),
        `INR ${Number(s.totalRevenue || 0).toLocaleString('en-IN')}`,
        String(s.purchasersCount ?? 0),
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 7;
  }

  // 7. Customer Feedback Table
  if (feedback.length > 0) {
    if (y > 225) {
      doc.addPage();
      y = 18;
    }
    doc.setFontSize(10.5);
    doc.text('5. Customer Voice & Feedback (Anonymized)', 14, y);
    y += 3;
    autoTable(doc, {
      startY: y,
      theme: 'striped',
      headStyles: { fillColor: [22, 101, 52], textColor: 255, fontSize: 8 },
      styles: { fontSize: 7.2, cellPadding: 1.8 },
      head: [['Code', 'Product', 'Category', 'Sentiment', 'Severity', 'Customer Feedback Voice']],
      body: feedback.slice(0, 30).map((f) => [
        String(f.feedbackCode || ''),
        String(f.product || ''),
        String(f.category || ''),
        String(f.sentiment || ''),
        String(f.severity || ''),
        String(f.feedbackText || '').slice(0, 135),
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 7;
  }

  // 8. Competitor Intelligence Table
  if (competitors.length > 0) {
    if (y > 225) {
      doc.addPage();
      y = 18;
    }
    doc.setFontSize(10.5);
    doc.text('6. Competitor Intelligence & Benchmarking', 14, y);
    y += 3;
    autoTable(doc, {
      startY: y,
      theme: 'striped',
      headStyles: { fillColor: [22, 101, 52], textColor: 255, fontSize: 8 },
      styles: { fontSize: 7.2, cellPadding: 1.8 },
      head: [['Brand', 'Product', 'Price (INR)', 'Pack', 'Promotional Offers & Consumer Opinion']],
      body: competitors.map((c) => [
        String(c.competitorBrand || ''),
        String(c.competitorProduct || ''),
        `INR ${Number(c.competitorPrice || 0)}`,
        String(c.packagingSize || ''),
        `${c.promotionalOffers || ''} ${c.consumerOpinion ? '· ' + c.consumerOpinion : ''}`.trim(),
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 7;
  }

  // 9. Key Findings & Management Actions
  if (y > 225) {
    doc.addPage();
    y = 18;
  }
  doc.setFontSize(10.5);
  doc.setTextColor(17, 28, 20);
  doc.text('7. Opportunities & Recommended Management Actions', 14, y);
  y += 4;

  const opps: string[] = reportData?.marketingIntelligence?.businessOpportunities || [];
  const actions: string[] = reportData?.marketingIntelligence?.recommendedActions || [];
  const bullets = [
    ...opps.map((o) => `Opportunity: ${o}`),
    ...actions.map((a) => `Action: ${a}`),
  ];

  if (bullets.length === 0) {
    doc.setFontSize(7.8);
    doc.setTextColor(90, 110, 98);
    doc.text('• Continue ongoing product quality tracking, sampling conversion optimization, and lead follow-ups.', 16, y);
  } else {
    doc.setFontSize(7.8);
    doc.setTextColor(20, 35, 25);
    for (const line of bullets) {
      if (y > 274) {
        doc.addPage();
        y = 18;
      }
      const wrapped = doc.splitTextToSize(`• ${line}`, 178);
      doc.text(wrapped, 16, y);
      y += wrapped.length * 3.8 + 1.4;
    }
  }

  // 10. Global Page Numbering & Footer across all pages
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(120, 140, 130);
    doc.setDrawColor(220, 230, 222);
    doc.line(14, 286, 196, 286);
    doc.text(
      `Page ${i} of ${totalPages} · Sid's Farm BTL Marketing Intelligence Platform · Visual Executive PDF`,
      14,
      291
    );
  }

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
}
