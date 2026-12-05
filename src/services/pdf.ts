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

export function generateEventReportPdfBuffer(input: PdfReportInput): Buffer {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const { event, sales, feedback, competitors, trials, leadsCount, reportData, reportVersion } = input;

  // Brand header bar (Sids Farm Forest Green)
  doc.setFillColor(22, 101, 52);
  doc.rect(0, 0, 210, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('SIDS FARM — BTL MARKETING INTELLIGENCE REPORT', 14, 13);
  doc.setFontSize(9.5);
  doc.text(
    `${event.eventCode || ''} | ${event.name || ''} | Date: ${event.eventDate || ''} | Version v${reportVersion}`,
    14,
    21
  );

  let y = 36;
  doc.setTextColor(17, 28, 20);
  doc.setFontSize(12);
  doc.text('1. Event Overview & Engagement', 14, y);
  y += 4;

  const totalRevenue = sales.reduce((sum, s) => sum + Number(s.totalRevenue || 0), 0);
  const totalUnits = sales.reduce((sum, s) => sum + Number(s.unitsSold || 0), 0);
  const totalTrials = trials.reduce((sum, t) => sum + Number(t.trialsCount || 0), 0);
  const positiveCount = feedback.filter((f) => f.sentiment === 'Positive').length;
  const negativeCount = feedback.filter((f) => f.sentiment === 'Negative').length;

  autoTable(doc, {
    startY: y,
    theme: 'grid',
    headStyles: { fillColor: [22, 101, 52], textColor: 255, fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    head: [['Metric', 'Recorded Value', 'Metric', 'Recorded Value']],
    body: [
      ['Event Category', String(event.category || '-'), 'FM Number (Facility Manager)', String(event.fmNumber || event.smNumber || '-')],
      ['Location / Venue', `${event.location || '-'} (${event.venueName || '-'})`, 'Team Leader / POC', String(event.pocName || event.teamLeaderName || '-')],
      ['Actual Footfall', String(event.actualFootfall ?? 0), 'Samples / Trials', `${event.samplesDistributed ?? 0} samples / ${totalTrials} trials`],
      ['Total Sales Revenue', `INR ${totalRevenue.toLocaleString('en-IN')}`, 'Units Sold', String(totalUnits)],
      ['Leads Generated', String(leadsCount), 'Feedback (Pos / Neg)', `${positiveCount} Pos / ${negativeCount} Neg`],
    ],
  });

  y = (doc as any).lastAutoTable.finalY + 8;

  // Executive AI Summary
  doc.setFontSize(12);
  doc.text('2. Executive Summary', 14, y);
  y += 5;
  doc.setFontSize(9.5);
  const summaryLines = doc.splitTextToSize(String(reportData.summary || 'No summary generated.'), 182);
  doc.text(summaryLines, 14, y);
  y += summaryLines.length * 4.5 + 4;

  if (Array.isArray(reportData.missingDataFlags) && reportData.missingDataFlags.length > 0) {
    doc.setTextColor(180, 83, 9);
    doc.setFontSize(9);
    const flagText = doc.splitTextToSize(
      `Data Completeness Flags: ${reportData.missingDataFlags.join('; ')}`,
      182
    );
    doc.text(flagText, 14, y);
    doc.setTextColor(17, 28, 20);
    y += flagText.length * 4.2 + 4;
  }

  // Sales Table
  if (sales.length > 0) {
    doc.setFontSize(12);
    doc.text('3. Product Sales & Sampling Breakdown', 14, y);
    y += 4;
    autoTable(doc, {
      startY: y,
      theme: 'striped',
      headStyles: { fillColor: [21, 128, 61], textColor: 255, fontSize: 8.5 },
      styles: { fontSize: 8, cellPadding: 2 },
      head: [['Product', 'Category', 'Type', 'Units', 'Revenue (INR)', 'Purchasers']],
      body: sales.map((s) => [
        String(s.productName),
        String(s.productCategory),
        String(s.recordType),
        String(s.unitsSold),
        String(s.totalRevenue),
        String(s.purchasersCount),
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 8;
  }

  // Customer Feedback (Personal contacts strictly excluded!)
  if (feedback.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFontSize(12);
    doc.text('4. Customer Feedback (Anonymized for Leadership)', 14, y);
    y += 4;
    autoTable(doc, {
      startY: y,
      theme: 'striped',
      headStyles: { fillColor: [21, 128, 61], textColor: 255, fontSize: 8.5 },
      styles: { fontSize: 8, cellPadding: 2 },
      head: [['Code', 'Product', 'Category', 'Sentiment', 'Severity', 'Customer Voice']],
      body: feedback.slice(0, 25).map((f) => [
        String(f.feedbackCode || ''),
        String(f.product || ''),
        String(f.category || ''),
        String(f.sentiment || ''),
        String(f.severity || ''),
        String(f.feedbackText || '').slice(0, 140),
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 8;
  }

  // Competitor Observations
  if (competitors.length > 0) {
    if (y > 235) {
      doc.addPage();
      y = 18;
    }
    doc.setFontSize(12);
    doc.text('5. Competitor Intelligence', 14, y);
    y += 4;
    autoTable(doc, {
      startY: y,
      theme: 'striped',
      headStyles: { fillColor: [21, 128, 61], textColor: 255, fontSize: 8.5 },
      styles: { fontSize: 8, cellPadding: 2 },
      head: [['Brand', 'Product', 'Price (INR)', 'Pack', 'Consumer Opinion / Promo']],
      body: competitors.map((c) => [
        String(c.competitorBrand),
        String(c.competitorProduct),
        String(c.competitorPrice),
        String(c.packagingSize),
        `${c.promotionalOffers || ''} ${c.consumerOpinion ? '— ' + c.consumerOpinion : ''}`.trim(),
      ]),
    });
    y = (doc as any).lastAutoTable.finalY + 8;
  }

  // Key Findings, Opportunities & Recommended Actions
  if (y > 220) {
    doc.addPage();
    y = 18;
  }
  doc.setFontSize(12);
  doc.text('6. Opportunities & Recommended Management Actions', 14, y);
  y += 5;
  doc.setFontSize(9);

  const opps: string[] = reportData?.marketingIntelligence?.businessOpportunities || [];
  const actions: string[] = reportData?.marketingIntelligence?.recommendedActions || [];
  const bullets = [
    ...opps.map((o) => `Opportunity: ${o}`),
    ...actions.map((a) => `Action: ${a}`),
  ];

  for (const line of bullets) {
    if (y > 275) {
      doc.addPage();
      y = 18;
    }
    const wrapped = doc.splitTextToSize(`• ${line}`, 180);
    doc.text(wrapped, 16, y);
    y += wrapped.length * 4.2 + 1.5;
  }

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
}
