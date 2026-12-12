import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  analyzeDatasetForVisuals,
  formatChartValue,
  renderColumnBarChartPng,
  renderDonutChartPng,
  renderHorizontalRankingPng,
  renderTrendLineChartPng,
} from './chartCanvasRenderer';

export interface ExportMetaOptions {
  title?: string;
  scope?: string;
  filters?: Record<string, string>;
  kpis?: Record<string, any>;
  summary?: string;
}

function triggerBlobDownload(blob: Blob, fullFilename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fullFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRowsToCsv(filename: string, rows: Record<string, any>[]) {
  if (!rows || rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (val: unknown) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };
  const csv = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, `${filename}.csv`);
}

function styleDataWorksheet(ws: ExcelJS.Worksheet, rows: Record<string, any>[]) {
  if (!rows || rows.length === 0) {
    ws.addRow(['No records available for this section']);
    return;
  }
  const headers = Object.keys(rows[0]);
  const headerRow = ws.addRow(headers);
  headerRow.height = 24;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF166534' },
    };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FF0D6E47' } },
    };
  });

  rows.forEach((rowObj, rIdx) => {
    const row = ws.addRow(headers.map((h) => rowObj[h] ?? ''));
    row.height = 19;
    row.eachCell((cell, colNumber) => {
      if (rIdx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF4F9F5' },
        };
      }
      const val = rowObj[headers[colNumber - 1]];
      if (typeof val === 'number') {
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
        cell.numFmt = '#,##0.##';
      } else {
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      }
      cell.font = { size: 9.5, color: { argb: 'FF0C1C12' } };
    });
  });

  ws.columns = headers.map((h) => {
    let maxLen = h.length + 4;
    rows.slice(0, 80).forEach((r) => {
      const len = String(r[h] ?? '').length;
      if (len + 3 > maxLen) maxLen = len + 3;
    });
    return { width: Math.min(Math.max(maxLen, 12), 42) };
  });

  ws.views = [{ state: 'frozen', ySplit: 1 }];
}

function sanitizeExcelSheetName(name: string, fallback: string, used: Set<string>): string {
  let clean = String(name || fallback)
    .replace(/[\\/?*\[\]:]/g, ' ')
    .trim()
    .slice(0, 31);
  if (!clean) clean = fallback;
  let candidate = clean;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${n++}`;
    candidate = `${clean.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

export async function exportRowsToExcel(
  filename: string,
  sheetName: string,
  rows: Record<string, any>[],
  multiSheets?: Record<string, Record<string, any>[]> | null,
  meta?: ExportMetaOptions
) {
  const targetRows =
    rows && rows.length > 0
      ? rows
      : Object.values(multiSheets || {}).find((r) => r && r.length > 0) || [];
  if (targetRows.length === 0) return;

  const wb = new ExcelJS.Workbook();
  wb.creator = "Sid's Farm BTL Marketing Intelligence Platform";
  wb.created = new Date();

  const reportTitle = meta?.title || sheetName || 'BTL Marketing Intelligence Report';
  const profile = analyzeDatasetForVisuals(reportTitle, targetRows);
  const usedNames = new Set<string>();

  // 1. Sheet 1: Visual Charts & Dashboard (with actual embedded Chart PNGs!)
  const wsVisual = wb.addWorksheet(
    sanitizeExcelSheetName('Visual Dashboard', 'Visual Dashboard', usedNames)
  );
  wsVisual.views = [{ showGridLines: true }];
  wsVisual.columns = [
    { width: 32 },
    { width: 20 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
    { width: 22 },
  ];

  // Brand Banner
  wsVisual.mergeCells('A1:H1');
  const titleCell = wsVisual.getCell('A1');
  titleCell.value = `SID'S FARM — ${reportTitle.toUpperCase()}`;
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF166534' } };
  titleCell.font = { bold: true, size: 14, color: { argb: 'FFFFFFFF' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsVisual.getRow(1).height = 30;

  wsVisual.mergeCells('A2:H2');
  const subCell = wsVisual.getCell('A2');
  const scopeDesc = meta?.filters
    ? Object.entries(meta.filters)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ')
    : meta?.scope || 'All Active Field Records';
  subCell.value = `Generated: ${new Date().toLocaleString('en-IN')}   |   Records: ${targetRows.length}   |   Scope: ${scopeDesc}`;
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF3EC' } };
  subCell.font = { size: 9.5, color: { argb: 'FF14532D' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  wsVisual.getRow(2).height = 20;

  // Executive KPI Table with Formulas
  const headers = Object.keys(targetRows[0] || {});
  const numIdx = profile.primaryNumCol ? headers.indexOf(profile.primaryNumCol) : -1;
  const colToExcelLetter = (idx: number) => {
    let s = '';
    let n = idx + 1;
    while (n > 0) {
      const m = (n - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      n = Math.floor((n - m) / 26);
    }
    return s;
  };

  const kpiHeaderRow = wsVisual.getRow(4);
  kpiHeaderRow.values = ['EXECUTIVE KPI METRIC', 'COMPUTED VALUE', 'LIVE FORMULA / BENCHMARK', 'NOTES'];
  kpiHeaderRow.height = 22;
  for (let c = 1; c <= 4; c++) {
    const cell = kpiHeaderRow.getCell(c);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D6E47' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  }

  const endRowNum = targetRows.length + 1;
  const kpiEntries: [string, any, any, string][] = [
    [
      'Total Records in Scope',
      targetRows.length,
      { formula: `COUNTA('Detailed Data'!A2:A${endRowNum})`, result: targetRows.length },
      'Verified Firestore Dataset',
    ],
  ];

  if (numIdx >= 0 && profile.primaryNumCol) {
    const colLetter = colToExcelLetter(numIdx);
    kpiEntries.push(
      [
        `Total ${profile.primaryNumCol}`,
        profile.totalPrimaryVal ?? 0,
        { formula: `SUM('Detailed Data'!${colLetter}2:${colLetter}${endRowNum})`, result: profile.totalPrimaryVal ?? 0 },
        profile.isCurrency ? 'INR Currency Sum' : 'Aggregate Total',
      ],
      [
        `Average ${profile.primaryNumCol}`,
        profile.avgPrimaryVal ?? 0,
        { formula: `AVERAGE('Detailed Data'!${colLetter}2:${colLetter}${endRowNum})`, result: profile.avgPrimaryVal ?? 0 },
        'Mean per Record',
      ],
      [
        `Peak ${profile.primaryNumCol}`,
        profile.peakPrimaryVal ?? 0,
        { formula: `MAX('Detailed Data'!${colLetter}2:${colLetter}${endRowNum})`, result: profile.peakPrimaryVal ?? 0 },
        `Top Driver: ${profile.topEntityName}`,
      ]
    );
  } else {
    kpiEntries.push(['Top Identified Entity', profile.topEntityName, 'Ranked #1', 'Primary Volume Leader']);
  }

  kpiEntries.forEach(([label, val, formulaObj, note], i) => {
    const r = wsVisual.getRow(5 + i);
    r.height = 19;
    r.getCell(1).value = label;
    r.getCell(1).font = { bold: true, size: 10, color: { argb: 'FF0C1C12' } };
    r.getCell(2).value = val;
    r.getCell(2).font = { bold: true, size: 10, color: { argb: 'FF0D6E47' } };
    if (typeof val === 'number') r.getCell(2).numFmt = '#,##0.##';
    r.getCell(3).value = formulaObj;
    if (typeof formulaObj === 'object' && 'formula' in formulaObj) {
      r.getCell(3).numFmt = '#,##0.##';
    }
    r.getCell(4).value = note;
    r.getCell(4).font = { size: 9.5, color: { argb: 'FF425B4B' } };
  });

  // Render & Embed 4 High-Res Canvas Chart PNGs right inside Sheet 1!
  const barPng = renderColumnBarChartPng(
    `${profile.primaryNumCol || 'Records'} by ${profile.labelCol}`,
    `Top Performers (${reportTitle})`,
    profile.barItems,
    profile.isCurrency
  );
  const donutPng = renderDonutChartPng(
    `Share Breakdown by ${profile.categoryCol || 'Category'}`,
    'Proportional Distribution & Percentages',
    profile.pieItems,
    profile.isCurrency
  );
  const rankPng = renderHorizontalRankingPng(
    `Ranked Performance Bars (${profile.labelCol})`,
    'Comparative Volume & Share (%)',
    profile.barItems,
    profile.isCurrency
  );
  const trendPng =
    profile.trendItems.length >= 2
      ? renderTrendLineChartPng(
          `Performance Timeline Trend`,
          `Daily Progression (${profile.primaryNumCol || 'Entries'})`,
          profile.trendItems,
          profile.isCurrency
        )
      : null;

  const sectionLabelRow = wsVisual.getRow(10);
  sectionLabelRow.getCell(1).value = 'EMBEDDED GRAPHICAL PERFORMANCE CHARTS';
  sectionLabelRow.getCell(1).font = { bold: true, size: 11, color: { argb: 'FF166534' } };

  if (barPng) {
    const imgId = wb.addImage({ base64: barPng, extension: 'png' });
    wsVisual.addImage(imgId, {
      tl: { col: 0, row: 11 },
      ext: { width: 520, height: 274 },
    });
  }
  if (donutPng) {
    const imgId = wb.addImage({ base64: donutPng, extension: 'png' });
    wsVisual.addImage(imgId, {
      tl: { col: 4, row: 11 },
      ext: { width: 520, height: 274 },
    });
  }
  if (rankPng) {
    const imgId = wb.addImage({ base64: rankPng, extension: 'png' });
    wsVisual.addImage(imgId, {
      tl: { col: 0, row: 26 },
      ext: { width: 520, height: 274 },
    });
  }
  if (trendPng) {
    const imgId = wb.addImage({ base64: trendPng, extension: 'png' });
    wsVisual.addImage(imgId, {
      tl: { col: 4, row: 26 },
      ext: { width: 520, height: 274 },
    });
  }

  // Management Findings below embedded charts
  const findingsStart = 42;
  wsVisual.getRow(findingsStart).getCell(1).value = 'KEY INTELLIGENCE FINDINGS & OBSERVATIONS';
  wsVisual.getRow(findingsStart).getCell(1).font = { bold: true, size: 11, color: { argb: 'FF166534' } };
  profile.insights.forEach((line, idx) => {
    const r = wsVisual.getRow(findingsStart + 1 + idx);
    r.getCell(1).value = `${idx + 1}. ${line}`;
    r.getCell(1).font = { size: 10, color: { argb: 'FF0C1C12' } };
  });

  // 2. Sheet 2: KPI & Visual Distribution Bars (including Unicode bars + Google Sheets SPARKLINE!)
  const wsDist = wb.addWorksheet(
    sanitizeExcelSheetName('KPI & Visual Bars', 'KPI & Visual Bars', usedNames)
  );
  const maxBarVal = Math.max(...profile.barItems.map((b) => b.value), 1);
  const sumBarVal = profile.barItems.reduce((s, b) => s + b.value, 0) || 1;
  const distHeader = wsDist.addRow([
    'Rank',
    profile.labelCol || 'Entity',
    profile.primaryNumCol || 'Value',
    'Share (%)',
    'Visual Bar Representation',
    'Spreadsheet Bar Formula',
  ]);
  distHeader.height = 24;
  distHeader.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF166534' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  });

  profile.barItems.forEach((item, idx) => {
    const blocks = Math.max(1, Math.round((item.value / maxBarVal) * 20));
    const visualBar = `${'█'.repeat(blocks)}${'░'.repeat(20 - blocks)}`;
    const sharePct = Math.round((item.value / sumBarVal) * 100);
    const rowIdx = idx + 2;
    const row = wsDist.addRow([
      idx + 1,
      item.label,
      item.value,
      sharePct / 100,
      `${visualBar} ${sharePct}%`,
      { formula: `REPT("█",MAX(1,ROUND(C${rowIdx}/MAX($C$2:$C$${profile.barItems.length + 1})*20,0)))`, result: visualBar },
    ]);
    row.getCell(3).numFmt = '#,##0.##';
    row.getCell(4).numFmt = '0%';
    row.getCell(5).font = { name: 'Consolas', size: 10, color: { argb: 'FF0D6E47' } };
    row.getCell(6).font = { name: 'Consolas', size: 10, color: { argb: 'FF10B981' } };
  });

  wsDist.columns = [
    { width: 8 },
    { width: 28 },
    { width: 18 },
    { width: 12 },
    { width: 32 },
    { width: 30 },
  ];
  wsDist.views = [{ state: 'frozen', ySplit: 1 }];

  // 3. Sheet 3: Detailed Data
  const wsDetailed = wb.addWorksheet(
    sanitizeExcelSheetName('Detailed Data', 'Detailed Data', usedNames)
  );
  styleDataWorksheet(wsDetailed, targetRows);

  // 4. Companion Subcategory Worksheets (Sales, Feedback, Trials, Leads, Competitors)
  if (multiSheets) {
    for (const [subName, subRows] of Object.entries(multiSheets)) {
      if (!subRows || subRows.length === 0) continue;
      const safeName = sanitizeExcelSheetName(subName, 'Sheet', usedNames);
      const wsSub = wb.addWorksheet(safeName);
      styleDataWorksheet(wsSub, subRows);
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerBlobDownload(blob, `${filename}.xlsx`);
}

export function exportRowsToPdf(
  filename: string,
  title: string,
  rows: Record<string, any>[],
  options?: ExportMetaOptions
) {
  if (!rows || rows.length === 0) return;
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const profile = analyzeDatasetForVisuals(title, rows);
  const genTimestamp = new Date().toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // 1. Corporate Brand Header Bar (Sid's Farm Forest Green)
  doc.setFillColor(22, 101, 52);
  doc.rect(0, 0, 297, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.text(`SIDS FARM — ${title.toUpperCase()}`, 14, 11);
  doc.setFontSize(8);
  doc.text(
    `Visual Intelligence Report · Generated: ${genTimestamp} · Records: ${rows.length} · Scope: ${options?.scope || 'Active Filter'}`,
    14,
    18
  );

  let y = 29;

  // 2. 4 Executive KPI Cards
  const cardW = 64;
  const cardH = 19;
  const cardGap = 4.3;
  const kpis = [
    {
      title: 'TOTAL DATASET RECORDS',
      val: `${rows.length} Entries`,
      sub: 'Live Cloud Synced',
      accent: [22, 101, 52],
    },
    {
      title: profile.primaryNumCol ? `TOTAL ${profile.primaryNumCol.toUpperCase()}` : 'SEGMENTS TRACKED',
      val:
        profile.totalPrimaryVal !== null
          ? formatChartValue(profile.totalPrimaryVal, profile.isCurrency)
          : `${profile.pieItems.length} Categories`,
      sub: profile.primaryNumCol ? `Across ${rows.length} records` : 'Categorized Breakdown',
      accent: [16, 185, 129],
    },
    {
      title: profile.primaryNumCol ? 'AVERAGE / ENTRY' : 'PEAK SEGMENT',
      val:
        profile.avgPrimaryVal !== null
          ? formatChartValue(profile.avgPrimaryVal, profile.isCurrency)
          : profile.pieItems[0]?.label || 'Balanced',
      sub:
        profile.peakPrimaryVal !== null
          ? `Peak: ${formatChartValue(profile.peakPrimaryVal, profile.isCurrency)}`
          : 'Distribution Mean',
      accent: [217, 119, 6],
    },
    {
      title: 'TOP PERFORMER',
      val: profile.topEntityName.slice(0, 18),
      sub: `Ranked #1 by ${profile.labelCol}`,
      accent: [37, 99, 235],
    },
  ];

  kpis.forEach((kpi, idx) => {
    const x = 14 + idx * (cardW + cardGap);
    doc.setFillColor(248, 251, 249);
    doc.setDrawColor(215, 230, 218);
    doc.roundedRect(x, y, cardW, cardH, 1.5, 1.5, 'FD');
    doc.setFillColor(kpi.accent[0], kpi.accent[1], kpi.accent[2]);
    doc.rect(x, y, 2, cardH, 'F');
    doc.setFontSize(6.8);
    doc.setTextColor(90, 115, 100);
    doc.text(kpi.title.slice(0, 32), x + 5, y + 5.5);
    doc.setFontSize(10.5);
    doc.setTextColor(12, 28, 18);
    doc.text(String(kpi.val).slice(0, 22), x + 5, y + 12);
    doc.setFontSize(6.5);
    doc.setTextColor(105, 125, 115);
    doc.text(kpi.sub.slice(0, 32), x + 5, y + 16.5);
  });

  y += 24;

  // 3. Embedded Visual Chart Grid (Page 1: Bar Chart + Donut Chart)
  const barPng = renderColumnBarChartPng(
    `${profile.primaryNumCol || 'Records'} by ${profile.labelCol}`,
    'Column Performance Comparison',
    profile.barItems,
    profile.isCurrency
  );
  const donutPng = renderDonutChartPng(
    `Share Breakdown by ${profile.categoryCol || 'Category'}`,
    'Proportional Share & Legend',
    profile.pieItems,
    profile.isCurrency
  );
  const rankPng = renderHorizontalRankingPng(
    `Leaderboard Ranking (${profile.labelCol})`,
    'Horizontal Progress Comparison',
    profile.barItems,
    profile.isCurrency
  );
  const trendPng =
    profile.trendItems.length >= 2
      ? renderTrendLineChartPng(
          `Performance Timeline Trend`,
          `Date Progression (${profile.primaryNumCol || 'Entries'})`,
          profile.trendItems,
          profile.isCurrency
        )
      : null;

  const chartW = 132;
  const chartH = 69.5;
  if (barPng) {
    doc.addImage(barPng, 'PNG', 14, y, chartW, chartH);
  }
  if (donutPng) {
    doc.addImage(donutPng, 'PNG', 151, y, chartW, chartH);
  }
  y += chartH + 4;

  // Key Executive Findings Banner at bottom of Page 1
  doc.setFillColor(242, 248, 244);
  doc.setDrawColor(210, 228, 214);
  doc.roundedRect(14, y, 269, 24, 1.5, 1.5, 'FD');
  doc.setFontSize(8.5);
  doc.setTextColor(22, 101, 52);
  doc.text('EXECUTIVE FINDINGS & VISUAL INTELLIGENCE SUMMARY', 18, y + 5.5);
  doc.setFontSize(7.5);
  doc.setTextColor(25, 45, 32);
  profile.insights.slice(0, 3).forEach((line, idx) => {
    doc.text(`• ${line}`, 18, y + 10.5 + idx * 4.5);
  });

  // Page 2: Horizontal Comparison Bars & Trend Line + Detailed Table
  doc.addPage();
  y = 16;
  if (rankPng) {
    doc.addImage(rankPng, 'PNG', 14, y, trendPng ? chartW : 185, trendPng ? chartH : 82);
  }
  if (trendPng) {
    doc.addImage(trendPng, 'PNG', 151, y, chartW, chartH);
  }
  y += (trendPng ? chartH : 82) + 6;

  doc.setFontSize(10);
  doc.setTextColor(17, 28, 20);
  doc.text(`Detailed Numerical Records (${rows.length} entries)`, 14, y);
  y += 3;

  const headers = Object.keys(rows[0]);
  autoTable(doc, {
    startY: y,
    theme: 'striped',
    headStyles: { fillColor: [22, 101, 52], textColor: 255, fontSize: 7.5 },
    styles: { fontSize: 7, cellPadding: 1.8 },
    head: [headers],
    body: rows.map((r) => headers.map((h) => String(r[h] ?? ''))),
  });

  // Global Page Numbering & Footer
  const totalPages = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(7);
    doc.setTextColor(120, 140, 130);
    doc.setDrawColor(220, 230, 222);
    doc.line(14, 200, 283, 200);
    doc.text(
      `Page ${i} of ${totalPages} · Sid's Farm BTL Marketing Intelligence Platform · Management Visual Report`,
      14,
      205
    );
  }

  doc.save(`${filename}.pdf`);
}

export function exportInteractiveHtmlReport(
  filename: string,
  title: string,
  rows: Record<string, any>[],
  options?: ExportMetaOptions
) {
  if (!rows || rows.length === 0) return;
  const profile = analyzeDatasetForVisuals(title, rows);
  const barPng = renderColumnBarChartPng(
    `${profile.primaryNumCol || 'Records'} by ${profile.labelCol}`,
    'Column Performance Comparison',
    profile.barItems,
    profile.isCurrency
  );
  const donutPng = renderDonutChartPng(
    `Share Breakdown by ${profile.categoryCol || 'Category'}`,
    'Proportional Share & Legend',
    profile.pieItems,
    profile.isCurrency
  );
  const rankPng = renderHorizontalRankingPng(
    `Leaderboard Ranking (${profile.labelCol})`,
    'Horizontal Progress Bars',
    profile.barItems,
    profile.isCurrency
  );
  const trendPng =
    profile.trendItems.length >= 2
      ? renderTrendLineChartPng(
          `Performance Timeline Trend`,
          `Date Progression`,
          profile.trendItems,
          profile.isCurrency
        )
      : null;

  const esc = (s: unknown) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const headers = Object.keys(rows[0] || {});
  const genDate = new Date().toLocaleString('en-IN');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Sid's Farm — ${esc(title)}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #F3F6F3; color: #0C1C12; margin: 0; padding: 24px; }
  .wrap { max-width: 1240px; margin: 0 auto; }
  .banner { background: #166534; color: #fff; padding: 22px 28px; border-radius: 16px; margin-bottom: 20px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
  .banner h1 { margin: 0; font-size: 20px; }
  .banner p { margin: 4px 0 0; font-size: 12px; opacity: 0.9; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
  .card { background: #fff; border: 1px solid #D7E2D8; border-radius: 14px; padding: 16px; }
  .card .lbl { font-size: 11px; color: #526658; font-weight: 600; text-transform: uppercase; }
  .card .val { font-size: 22px; font-weight: 800; color: #0D6E47; margin-top: 6px; }
  .charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(480px, 1fr)); gap: 18px; margin-bottom: 20px; }
  .charts img { width: 100%; border-radius: 14px; border: 1px solid #D7E2D8; background: #fff; }
  .insights { background: #fff; border: 1px solid #D7E2D8; border-radius: 14px; padding: 18px 22px; margin-bottom: 20px; }
  .insights h2 { font-size: 14px; margin: 0 0 10px; color: #166534; }
  .insights ul { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.65; }
  .table-box { background: #fff; border: 1px solid #D7E2D8; border-radius: 14px; overflow: hidden; }
  .table-top { padding: 14px 18px; border-bottom: 1px solid #D7E2D8; display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
  .table-top input { padding: 8px 12px; border: 1px solid #D7E2D8; border-radius: 8px; font-size: 12px; min-width: 240px; }
  .scroll { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th { background: #166534; color: #fff; text-align: left; padding: 10px 12px; white-space: nowrap; }
  td { padding: 9px 12px; border-bottom: 1px solid #EEF3EF; white-space: nowrap; }
  tr:nth-child(even) td { background: #F8FBF9; }
</style>
</head>
<body>
<div class="wrap">
  <div class="banner">
    <div>
      <h1>SID'S FARM — ${esc(title)}</h1>
      <p>Digital Visual Intelligence Report &bull; Generated: ${esc(genDate)} &bull; Scope: ${esc(options?.scope || 'All Active Records')}</p>
    </div>
    <button onclick="window.print()" style="background:#fff;color:#166534;border:none;padding:9px 16px;border-radius:10px;font-weight:700;cursor:pointer;">Print / Save PDF</button>
  </div>

  <div class="kpis">
    <div class="card"><div class="lbl">Total Records</div><div class="val">${rows.length}</div></div>
    <div class="card"><div class="lbl">${esc(profile.primaryNumCol ? `Total ${profile.primaryNumCol}` : 'Categories')}</div><div class="val">${esc(profile.totalPrimaryVal !== null ? formatChartValue(profile.totalPrimaryVal, profile.isCurrency) : String(profile.pieItems.length))}</div></div>
    <div class="card"><div class="lbl">${esc(profile.primaryNumCol ? `Mean ${profile.primaryNumCol}` : 'Peak Segment')}</div><div class="val">${esc(profile.avgPrimaryVal !== null ? formatChartValue(profile.avgPrimaryVal, profile.isCurrency) : profile.pieItems[0]?.label || '-')}</div></div>
    <div class="card"><div class="lbl">Top Driver</div><div class="val">${esc(profile.topEntityName)}</div></div>
  </div>

  <div class="charts">
    ${barPng ? `<img src="${barPng}" alt="Bar Chart" />` : ''}
    ${donutPng ? `<img src="${donutPng}" alt="Donut Chart" />` : ''}
    ${rankPng ? `<img src="${rankPng}" alt="Ranking Chart" />` : ''}
    ${trendPng ? `<img src="${trendPng}" alt="Trend Chart" />` : ''}
  </div>

  <div class="insights">
    <h2>Executive Key Findings</h2>
    <ul>${profile.insights.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>
  </div>

  <div class="table-box">
    <div class="table-top">
      <strong>Detailed Numerical Records (${rows.length})</strong>
      <input type="text" placeholder="Filter records..." oninput="filterRows(this.value)" />
    </div>
    <div class="scroll">
      <table id="dataTbl">
        <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${headers.map((h) => `<td>${esc(r[h])}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
  </div>
</div>
<script>
function filterRows(q) {
  var term = (q || '').toLowerCase();
  var trs = document.querySelectorAll('#dataTbl tbody tr');
  trs.forEach(function(tr) {
    tr.style.display = tr.textContent.toLowerCase().indexOf(term) >= 0 ? '' : 'none';
  });
}
</script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  triggerBlobDownload(blob, `${filename}_Interactive_Report.html`);
}

export async function compressImageFile(
  file: File,
  maxWidth = 1400,
  quality = 0.8
): Promise<File> {
  const lowerName = String(file.name || '').toLowerCase();
  const isImageByType = file.type.startsWith('image/');
  const isImageByExt = /\.(jpe?g|png|webp|bmp|avif|heic|heif)$/i.test(lowerName);
  if ((!isImageByType && !isImageByExt) || file.type === 'image/gif') return file;
  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(file);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          const outName = /\.[^.]+$/.test(file.name)
            ? file.name.replace(/\.[^.]+$/, '.jpg')
            : `${file.name || 'photo'}.jpg`;
          resolve(new File([blob], outName, { type: 'image/jpeg' }));
        },
        'image/jpeg',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}
