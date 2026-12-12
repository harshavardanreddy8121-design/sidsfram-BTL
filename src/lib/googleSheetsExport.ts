import { apiFetch } from './api';
import { analyzeDatasetForVisuals, formatChartValue } from './chartCanvasRenderer';
import { getGoogleWorkspaceAccessToken, reconnectGoogleWorkspace } from './firebase';

export interface GoogleSheetExportResult {
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  chartsCreated: number;
  eventFolderLink?: string | null;
}

async function getValidSheetsToken(): Promise<string> {
  let token = getGoogleWorkspaceAccessToken();
  if (!token) {
    token = await reconnectGoogleWorkspace();
  }
  if (!token) {
    throw new Error(
      'Google Sheets authorization was cancelled. Please allow Google Sheets / Drive access to export interactive charts.'
    );
  }
  return token;
}

function sanitizeSheetTitle(name: string, fallback: string): string {
  const clean = String(name || fallback)
    .replace(/[\[\]\*\?\/\\:']/g, ' ')
    .trim()
    .slice(0, 31);
  return clean || fallback;
}

function sanitizeCellValue(v: unknown): string | number | boolean {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? v : '';
  if (typeof v === 'boolean') return v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v).slice(0, 500);
    } catch {
      return String(v);
    }
  }
  return String(v);
}

export async function exportReportToGoogleSheetsWithCharts(
  title: string,
  rows: Record<string, any>[],
  multiSheets?: Record<string, Record<string, any>[]> | null,
  meta?: { filters?: Record<string, string>; eventFolder?: { eventName?: string; eventCode?: string } }
): Promise<GoogleSheetExportResult> {
  const targetRows =
    rows && rows.length > 0
      ? rows
      : Object.values(multiSheets || {}).find((r) => r && r.length > 0) || [];

  if (targetRows.length === 0) {
    throw new Error('No data records available to export to Google Sheets.');
  }

  let token = await getValidSheetsToken();
  const profile = analyzeDatasetForVisuals(title, targetRows);
  const stamp = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const docTitle = `Sid's Farm — ${title} (${stamp})`;

  // Prepare sheet tabs
  const extraSheetEntries = multiSheets
    ? Object.entries(multiSheets)
        .filter(([, sRows]) => Array.isArray(sRows) && sRows.length > 0)
        .slice(0, 8)
        .map(([name, sRows]) => ({
          title: sanitizeSheetTitle(name, 'SubData'),
          rows: sRows,
        }))
    : [];

  const usedTitles = new Set(['Visual Dashboard', 'Chart Data', 'Detailed Data']);
  const uniqueExtras = extraSheetEntries.map((e, idx) => {
    let t = e.title;
    if (usedTitles.has(t)) t = `${t.slice(0, 27)}_${idx + 1}`;
    usedTitles.add(t);
    return { title: t, rows: e.rows };
  });

  const sheetsConfig = [
    { properties: { title: 'Visual Dashboard', gridProperties: { rowCount: 65, columnCount: 16 } } },
    { properties: { title: 'Chart Data', gridProperties: { rowCount: 60, columnCount: 10 } } },
    { properties: { title: 'Detailed Data', gridProperties: { rowCount: Math.max(targetRows.length + 10, 50), columnCount: Math.max(Object.keys(targetRows[0] || {}).length + 2, 10) } } },
    ...uniqueExtras.map((e) => ({
      properties: {
        title: e.title,
        gridProperties: {
          rowCount: Math.max(e.rows.length + 10, 40),
          columnCount: Math.max(Object.keys(e.rows[0] || {}).length + 2, 8),
        },
      },
    })),
  ];

  // 1. Create Spreadsheet
  let createResp = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: { title: docTitle },
      sheets: sheetsConfig,
    }),
  });

  if (createResp.status === 401 || createResp.status === 403) {
    token = (await reconnectGoogleWorkspace('all')) || '';
    if (!token) throw new Error('Google Sheets authorization expired or is missing. Please try again.');
    createResp = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: { title: docTitle },
        sheets: sheetsConfig,
      }),
    });
  }

  if (!createResp.ok) {
    const errText = await createResp.text();
    throw new Error(`Google Sheets API error (${createResp.status}): ${errText}`);
  }

  const created = await createResp.json();
  const spreadsheetId = created.spreadsheetId as string;
  const spreadsheetUrl = created.spreadsheetUrl as string;

  const sheetIdByTitle = new Map<string, number>();
  for (const s of created.sheets || []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      sheetIdByTitle.set(s.properties.title, s.properties.sheetId);
    }
  }

  const dashboardId = sheetIdByTitle.get('Visual Dashboard') ?? 0;
  const chartDataId = sheetIdByTitle.get('Chart Data') ?? 1;
  const detailedId = sheetIdByTitle.get('Detailed Data') ?? 2;

  // 2. Build Values for Chart Data (Powers native Google Charts!)
  const barItems = profile.barItems.length > 0 ? profile.barItems : [{ label: 'Records', value: targetRows.length }];
  const pieItems = profile.pieItems.length > 0 ? profile.pieItems : [{ label: 'All Records', value: targetRows.length }];
  const trendItems = profile.trendItems;

  const chartDataValues: any[][] = [];
  // Columns A:B -> Bar Ranking (Rows 1..11)
  // Columns D:E -> Pie Share (Rows 1..9)
  // Columns G:H -> Trend Timeline (Rows 1..14)
  const maxChartRows = Math.max(barItems.length, pieItems.length, trendItems.length, 1) + 1;
  chartDataValues.push([
    profile.labelCol || 'Entity',
    profile.primaryNumCol || 'Count',
    '',
    profile.categoryCol || 'Category',
    'Share Volume',
    '',
    'Date',
    profile.primaryNumCol || 'Timeline Metric',
  ]);

  for (let i = 0; i < maxChartRows - 1; i++) {
    const b = barItems[i];
    const p = pieItems[i];
    const t = trendItems[i];
    chartDataValues.push([
      b ? b.label : '',
      b ? b.value : '',
      '',
      p ? p.label : '',
      p ? p.value : '',
      '',
      t ? t.label : '',
      t ? t.value : '',
    ]);
  }

  // 3. Build Values for Visual Dashboard (KPI Cards + Sparklines + Findings)
  const scopeStr = meta?.filters
    ? Object.entries(meta.filters)
        .filter(([, v]) => Boolean(v))
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ')
    : 'All Active Records';

  const dashboardValues: any[][] = [
    ["SID'S FARM — VISUAL INTELLIGENCE REPORT", '', '', '', '', '', '', ''],
    [`Report: ${title}`, '', `Generated: ${new Date().toLocaleString('en-IN')}`, '', `Scope: ${scopeStr}`, '', '', ''],
    [],
    ['KPI SUMMARY METRIC', 'VALUE', 'VISUAL SPARKLINE BAR', 'BENCHMARK / NOTE'],
    [
      'Total Records',
      targetRows.length,
      `=SPARKLINE(B5,{"charttype","bar";"max",${Math.max(targetRows.length, 10)};"color1","#0D6E47"})`,
      'Live Firestore Snapshot',
    ],
    [
      profile.primaryNumCol ? `Total ${profile.primaryNumCol}` : 'Active Entities',
      profile.totalPrimaryVal !== null ? profile.totalPrimaryVal : barItems.length,
      `=SPARKLINE(B6,{"charttype","bar";"max",${Math.max(profile.totalPrimaryVal || barItems.length, 10)};"color1","#10B981"})`,
      profile.isCurrency ? 'INR Currency Total' : 'Cumulative Volume',
    ],
    [
      profile.primaryNumCol ? `Average ${profile.primaryNumCol}` : 'Top Segment Share',
      profile.avgPrimaryVal !== null ? profile.avgPrimaryVal : pieItems[0]?.value || 0,
      `=SPARKLINE(B7,{"charttype","bar";"max",${Math.max(profile.peakPrimaryVal || 10, 10)};"color1","#0284C7"})`,
      `Peak: ${profile.peakPrimaryVal !== null ? formatChartValue(profile.peakPrimaryVal, profile.isCurrency) : '-'}`,
    ],
    [
      'Top Performance Driver',
      profile.topEntityName,
      `=SPARKLINE({'Chart Data'!B2:B${Math.min(barItems.length + 1, 11)}},{"charttype","column";"color","#0D6E47"})`,
      'Mini Distribution Across Top Items',
    ],
    [],
    ['KEY INTELLIGENCE FINDINGS'],
    ...profile.insights.map((line) => [line]),
    [],
    ['INTERACTIVE CHARTS & GRAPHS BELOW (Auto-linked to Chart Data & Detailed Data)'],
  ];

  // 4. Build Detailed Data & Extra Sheet values
  const toSheetMatrix = (sRows: Record<string, any>[]) => {
    const cols = Object.keys(sRows[0] || {});
    if (cols.length === 0) return [['Info'], ['No records available']];
    return [cols, ...sRows.map((r) => cols.map((c) => sanitizeCellValue(r[c])))];
  };

  const valueRanges: { range: string; values: any[][] }[] = [
    { range: "'Visual Dashboard'!A1", values: dashboardValues },
    { range: "'Chart Data'!A1", values: chartDataValues },
    { range: "'Detailed Data'!A1", values: toSheetMatrix(targetRows) },
    ...uniqueExtras.map((e) => ({
      range: `'${e.title}'!A1`,
      values: toSheetMatrix(e.rows),
    })),
  ];

  const valResp = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: valueRanges,
      }),
    }
  );

  if (!valResp.ok) {
    const errText = await valResp.text();
    throw new Error(`Failed writing Google Sheets rows (${valResp.status}): ${errText}`);
  }

  // 5. Add Styling, Frozen Headers, and NATIVE GOOGLE CHARTS via batchUpdate!
  const barEndRow = barItems.length + 1;
  const pieEndRow = pieItems.length + 1;
  const trendEndRow = trendItems.length + 1;

  const batchRequests: any[] = [
    // Brand Header row on Visual Dashboard
    {
      repeatCell: {
        range: { sheetId: dashboardId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 8 },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.086, green: 0.396, blue: 0.204 },
            textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 13 },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    },
    // KPI table header styling on Visual Dashboard
    {
      repeatCell: {
        range: { sheetId: dashboardId, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 4 },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.051, green: 0.431, blue: 0.278 },
            textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 10 },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    },
    // Style Detailed Data Header + Freeze Row 1
    {
      repeatCell: {
        range: { sheetId: detailedId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: Object.keys(targetRows[0] || {}).length },
        cell: {
          userEnteredFormat: {
            backgroundColor: { red: 0.086, green: 0.396, blue: 0.204 },
            textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true },
          },
        },
        fields: 'userEnteredFormat(backgroundColor,textFormat)',
      },
    },
    {
      updateSheetProperties: {
        properties: { sheetId: detailedId, gridProperties: { frozenRowCount: 1 } },
        fields: 'gridProperties.frozenRowCount',
      },
    },
    // Native Chart 1: Column Bar Chart on Visual Dashboard (Top Right/Left below summary)
    {
      addChart: {
        chart: {
          spec: {
            title: `${profile.primaryNumCol || 'Performance'} by ${profile.labelCol}`,
            basicChart: {
              chartType: 'COLUMN',
              legendPosition: 'BOTTOM_LEGEND',
              axis: [
                { position: 'BOTTOM_AXIS', title: profile.labelCol },
                { position: 'LEFT_AXIS', title: profile.primaryNumCol || 'Volume' },
              ],
              domains: [
                {
                  domain: {
                    sourceRange: {
                      sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: barEndRow, startColumnIndex: 0, endColumnIndex: 1 }],
                    },
                  },
                },
              ],
              series: [
                {
                  series: {
                    sourceRange: {
                      sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: barEndRow, startColumnIndex: 1, endColumnIndex: 2 }],
                    },
                  },
                  targetAxis: 'LEFT_AXIS',
                  color: { red: 0.051, green: 0.431, blue: 0.278 },
                },
              ],
              headerCount: 1,
            },
          },
          position: {
            overlayPosition: {
              anchorCell: { sheetId: dashboardId, rowIndex: 14, columnIndex: 0 },
              widthPixels: 560,
              heightPixels: 340,
            },
          },
        },
      },
    },
    // Native Chart 2: Donut / Pie Chart on Visual Dashboard (Right side)
    {
      addChart: {
        chart: {
          spec: {
            title: `Share Distribution by ${profile.categoryCol || 'Category'}`,
            pieChart: {
              legendPosition: 'RIGHT_LEGEND',
              pieHole: 0.45,
              domain: {
                sourceRange: {
                  sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: pieEndRow, startColumnIndex: 3, endColumnIndex: 4 }],
                },
              },
              series: {
                sourceRange: {
                  sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: pieEndRow, startColumnIndex: 4, endColumnIndex: 5 }],
                },
              },
            },
          },
          position: {
            overlayPosition: {
              anchorCell: { sheetId: dashboardId, rowIndex: 14, columnIndex: 6 },
              widthPixels: 520,
              heightPixels: 340,
            },
          },
        },
      },
    },
    // Native Chart 3: Horizontal Ranking Bar Chart
    {
      addChart: {
        chart: {
          spec: {
            title: `Leaderboard Ranking (${profile.labelCol})`,
            basicChart: {
              chartType: 'BAR',
              legendPosition: 'NO_LEGEND',
              axis: [
                { position: 'BOTTOM_AXIS', title: profile.primaryNumCol || 'Value' },
                { position: 'LEFT_AXIS', title: profile.labelCol },
              ],
              domains: [
                {
                  domain: {
                    sourceRange: {
                      sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: barEndRow, startColumnIndex: 0, endColumnIndex: 1 }],
                    },
                  },
                },
              ],
              series: [
                {
                  series: {
                    sourceRange: {
                      sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: barEndRow, startColumnIndex: 1, endColumnIndex: 2 }],
                    },
                  },
                  targetAxis: 'BOTTOM_AXIS',
                  color: { red: 0.063, green: 0.725, blue: 0.506 },
                },
              ],
              headerCount: 1,
            },
          },
          position: {
            overlayPosition: {
              anchorCell: { sheetId: dashboardId, rowIndex: 33, columnIndex: 0 },
              widthPixels: 560,
              heightPixels: 320,
            },
          },
        },
      },
    },
  ];

  let chartsCreated = 3;

  // Native Chart 4: Timeline Line Chart (if >= 2 distinct dates exist)
  if (trendItems.length >= 2) {
    chartsCreated = 4;
    batchRequests.push({
      addChart: {
        chart: {
          spec: {
            title: `Performance Trend Over Time`,
            basicChart: {
              chartType: 'LINE',
              legendPosition: 'BOTTOM_LEGEND',
              axis: [
                { position: 'BOTTOM_AXIS', title: 'Date' },
                { position: 'LEFT_AXIS', title: profile.primaryNumCol || 'Value' },
              ],
              domains: [
                {
                  domain: {
                    sourceRange: {
                      sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: trendEndRow, startColumnIndex: 6, endColumnIndex: 7 }],
                    },
                  },
                },
              ],
              series: [
                {
                  series: {
                    sourceRange: {
                      sources: [{ sheetId: chartDataId, startRowIndex: 0, endRowIndex: trendEndRow, startColumnIndex: 7, endColumnIndex: 8 }],
                    },
                  },
                  targetAxis: 'LEFT_AXIS',
                  color: { red: 0.051, green: 0.431, blue: 0.278 },
                },
              ],
              headerCount: 1,
            },
          },
          position: {
            overlayPosition: {
              anchorCell: { sheetId: dashboardId, rowIndex: 33, columnIndex: 6 },
              widthPixels: 520,
              heightPixels: 320,
            },
          },
        },
      },
    });
  }

  // Auto-resize columns on Visual Dashboard & Detailed Data
  const detailColCount = Object.keys(targetRows[0] || {}).length;
  batchRequests.push({
    autoResizeDimensions: {
      dimensions: { sheetId: dashboardId, dimension: 'COLUMNS', startIndex: 0, endIndex: 6 },
    },
  });
  if (detailColCount > 0) {
    batchRequests.push({
      autoResizeDimensions: {
        dimensions: { sheetId: detailedId, dimension: 'COLUMNS', startIndex: 0, endIndex: Math.min(detailColCount, 15) },
      },
    });
  }

  // Freeze & style extra tabs
  for (const ex of uniqueExtras) {
    const sid = sheetIdByTitle.get(ex.title);
    if (typeof sid === 'number') {
      batchRequests.push({
        updateSheetProperties: {
          properties: { sheetId: sid, gridProperties: { frozenRowCount: 1 } },
          fields: 'gridProperties.frozenRowCount',
        },
      });
    }
  }

  const batchResp = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests: batchRequests }),
    }
  );

  if (!batchResp.ok) {
    const errText = await batchResp.text();
    throw new Error(`Created sheet, but failed adding interactive charts (${batchResp.status}): ${errText}`);
  }

  // File event spreadsheets cleanly inside that event's named Google Drive folder
  let eventFolderLink: string | null = null;
  if (meta?.eventFolder && (meta.eventFolder.eventName || meta.eventFolder.eventCode)) {
    try {
      const folderRes = await apiFetch<{
        dataFolderId: string;
        eventFolderLink?: string;
      }>('/api/drive/ensure-event-folder', {
        method: 'POST',
        body: JSON.stringify({
          eventName: meta.eventFolder.eventName || '',
          eventCode: meta.eventFolder.eventCode || '',
        }),
      });
      if (folderRes?.dataFolderId) {
        await apiFetch('/api/drive/move-file', {
          method: 'POST',
          body: JSON.stringify({
            fileId: spreadsheetId,
            targetFolderId: folderRes.dataFolderId,
          }),
        });
        eventFolderLink = folderRes.eventFolderLink || null;
      }
    } catch {
      // Non-fatal: spreadsheet was still created successfully in Google Drive
    }
  }

  return {
    spreadsheetId,
    spreadsheetUrl,
    title: docTitle,
    chartsCreated,
    eventFolderLink,
  };
}
