export interface ChartSeriesItem {
  label: string;
  value: number;
  secondaryValue?: number;
  color?: string;
}

export interface DatasetVisualProfile {
  title: string;
  totalRecords: number;
  primaryNumCol: string | null;
  secondaryNumCol: string | null;
  labelCol: string;
  dateCol: string | null;
  categoryCol: string | null;
  totalPrimaryVal: number | null;
  avgPrimaryVal: number | null;
  peakPrimaryVal: number | null;
  topEntityName: string;
  isCurrency: boolean;
  barItems: ChartSeriesItem[];
  pieItems: ChartSeriesItem[];
  trendItems: ChartSeriesItem[];
  insights: string[];
}

const PALETTE = [
  '#0D6E47',
  '#10B981',
  '#0284C7',
  '#D97706',
  '#7C3AED',
  '#DC2626',
  '#0F766E',
  '#2563EB',
];

export function formatChartValue(val: number, isCurrency: boolean): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.abs(val) >= 100 ? Math.round(val) : Number(val.toFixed(1));
  const formatted = rounded.toLocaleString('en-IN');
  return isCurrency ? `INR ${formatted}` : formatted;
}

export function analyzeDatasetForVisuals(
  title: string,
  rows: Record<string, any>[]
): DatasetVisualProfile {
  if (!rows || rows.length === 0) {
    return {
      title,
      totalRecords: 0,
      primaryNumCol: null,
      secondaryNumCol: null,
      labelCol: 'Item',
      dateCol: null,
      categoryCol: null,
      totalPrimaryVal: null,
      avgPrimaryVal: null,
      peakPrimaryVal: null,
      topEntityName: 'N/A',
      isCurrency: false,
      barItems: [],
      pieItems: [],
      trendItems: [],
      insights: ['No records available for the selected scope.'],
    };
  }

  const keys = Object.keys(rows[0] || {});
  const numericCols = keys.filter((k) => {
    if (/code|phone|mobile|pin|zip|id$/i.test(k)) return false;
    return rows.some((r) => typeof r[k] === 'number' && !Number.isNaN(r[k])) ||
      /revenue|amount|units|sales|footfall|samples|trials|converted|coupons|recharge|price|cost|inr|count|allowance|distance|rate|rating|score/i.test(k);
  });

  // Prioritize revenue/amount/sales/units/footfall as primary KPI
  const priorityPattern = /revenue|amount|sales|total|footfall|units|trials|coupons|recharge|allowance|count/i;
  const primaryNumCol =
    numericCols.find((k) => priorityPattern.test(k)) || numericCols[0] || null;
  const secondaryNumCol =
    numericCols.find((k) => k !== primaryNumCol) || null;

  const isCurrency = Boolean(
    primaryNumCol && /revenue|amount|price|cost|inr|recharge|allowance|budget|expense/i.test(primaryNumCol)
  );

  const dateCol =
    keys.find((k) => /date|createdAt|uploadedAt/i.test(k)) || null;

  const labelCol =
    keys.find(
      (k) =>
        typeof rows[0]?.[k] === 'string' &&
        !/date|id|code|phone|mobile|notes|feedback|comments|url|link/i.test(k)
    ) ||
    keys.find((k) => !/date|id/i.test(k)) ||
    keys[0];

  const categoryCol =
    keys.find((k) =>
      /sentiment|category|status|product|brand|location|city|area|type|tier|severity/i.test(k)
    ) || labelCol;

  // Aggregate Bar Items by labelCol
  const barAgg = new Map<string, { val: number; sec: number }>();
  for (const r of rows) {
    const label = String(r[labelCol] || 'Other').trim() || 'Other';
    const val = primaryNumCol ? Number(r[primaryNumCol]) || 0 : 1;
    const sec = secondaryNumCol ? Number(r[secondaryNumCol]) || 0 : 0;
    const prev = barAgg.get(label) || { val: 0, sec: 0 };
    barAgg.set(label, { val: prev.val + val, sec: prev.sec + sec });
  }

  const barItems: ChartSeriesItem[] = Array.from(barAgg.entries())
    .map(([label, d]) => ({
      label: label.length > 22 ? `${label.slice(0, 20)}..` : label,
      value: d.val,
      secondaryValue: d.sec,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 10)
    .map((item, idx) => ({ ...item, color: PALETTE[idx % PALETTE.length] }));

  // Aggregate Pie / Donut Items by categoryCol
  const pieAgg = new Map<string, number>();
  for (const r of rows) {
    const cat = String(r[categoryCol] || 'Other').trim() || 'Other';
    const val = primaryNumCol && categoryCol !== 'Sentiment' && categoryCol !== 'Status'
      ? Math.max(Number(r[primaryNumCol]) || 0, 1)
      : 1;
    pieAgg.set(cat, (pieAgg.get(cat) || 0) + val);
  }
  const pieSorted = Array.from(pieAgg.entries()).sort((a, b) => b[1] - a[1]);
  const topPie = pieSorted.slice(0, 6);
  const restPieSum = pieSorted.slice(6).reduce((s, [, v]) => s + v, 0);
  if (restPieSum > 0) topPie.push(['Others', restPieSum]);
  const pieItems: ChartSeriesItem[] = topPie.map(([label, value], idx) => ({
    label: label.length > 20 ? `${label.slice(0, 18)}..` : label,
    value,
    color:
      label === 'Positive'
        ? '#16A34A'
        : label === 'Negative'
          ? '#DC2626'
          : label === 'Neutral'
            ? '#D97706'
            : PALETTE[idx % PALETTE.length],
  }));

  // Aggregate Trend Line Items by dateCol
  const trendAgg = new Map<string, number>();
  if (dateCol) {
    for (const r of rows) {
      const rawDate = String(r[dateCol] || '').trim().slice(0, 10);
      if (!rawDate || rawDate.length < 7) continue;
      const val = primaryNumCol ? Number(r[primaryNumCol]) || 0 : 1;
      trendAgg.set(rawDate, (trendAgg.get(rawDate) || 0) + val);
    }
  }
  const trendItems: ChartSeriesItem[] = Array.from(trendAgg.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([label, value]) => ({ label, value, color: '#0D6E47' }));

  const values = primaryNumCol
    ? rows.map((r) => Number(r[primaryNumCol]) || 0)
    : [];
  const totalPrimaryVal = primaryNumCol
    ? values.reduce((s, v) => s + v, 0)
    : null;
  const avgPrimaryVal =
    totalPrimaryVal !== null && rows.length > 0
      ? Number((totalPrimaryVal / rows.length).toFixed(1))
      : null;
  const peakPrimaryVal = values.length > 0 ? Math.max(...values) : null;
  const topEntityName = barItems[0]?.label || String(rows[0]?.[labelCol] || 'Leader');

  const insights: string[] = [
    `Analyzed ${rows.length} record(s) grouped by ${labelCol}${categoryCol !== labelCol ? ` and ${categoryCol}` : ''}.`,
  ];
  if (totalPrimaryVal !== null && primaryNumCol) {
    insights.push(
      `Total ${primaryNumCol} equals ${formatChartValue(totalPrimaryVal, isCurrency)} with a mean of ${formatChartValue(avgPrimaryVal || 0, isCurrency)} per entry.`
    );
  }
  if (barItems.length > 0) {
    const shareTotal = barItems.reduce((s, i) => s + i.value, 0) || 1;
    const topShare = Math.round((barItems[0].value / shareTotal) * 100);
    insights.push(
      `Top performer "${barItems[0].label}" drives ${formatChartValue(barItems[0].value, isCurrency)} (${topShare}% of top-10 volume).`
    );
  }
  if (pieItems.length > 1) {
    const pieTotal = pieItems.reduce((s, i) => s + i.value, 0) || 1;
    insights.push(
      `Dominant segment by ${categoryCol}: "${pieItems[0].label}" (${Math.round((pieItems[0].value / pieTotal) * 100)}% share).`
    );
  }

  return {
    title,
    totalRecords: rows.length,
    primaryNumCol,
    secondaryNumCol,
    labelCol,
    dateCol,
    categoryCol,
    totalPrimaryVal,
    avgPrimaryVal,
    peakPrimaryVal,
    topEntityName,
    isCurrency,
    barItems,
    pieItems,
    trendItems,
    insights,
  };
}

function createCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const scale = 2;
  canvas.width = w * scale;
  canvas.height = h * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);
  return { canvas, ctx };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawCardFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  title: string,
  subtitle: string
) {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#D7E2D8';
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 2, 2, w - 4, h - 4, 12);
  ctx.stroke();

  // Top accent bar
  ctx.fillStyle = '#166534';
  ctx.fillRect(2, 2, w - 4, 6);

  ctx.fillStyle = '#0C1C12';
  ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(title, 20, 32);

  ctx.fillStyle = '#526658';
  ctx.font = '12px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, 20, 50);
}

export function renderColumnBarChartPng(
  title: string,
  subtitle: string,
  items: ChartSeriesItem[],
  isCurrency = false,
  width = 760,
  height = 400
): string | null {
  const setup = createCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  drawCardFrame(ctx, width, height, title, subtitle);

  const chartLeft = 72;
  const chartTop = 76;
  const chartWidth = width - 100;
  const chartHeight = height - 150;

  if (!items || items.length === 0) {
    ctx.fillStyle = '#617869';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('No numerical series available for column chart.', chartLeft, chartTop + 80);
    return canvas.toDataURL('image/png');
  }

  const maxVal = Math.max(...items.map((i) => i.value), 1);

  // Horizontal grid lines + Y axis ticks
  const steps = 4;
  ctx.font = '11px system-ui, sans-serif';
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const gy = chartTop + chartHeight - frac * chartHeight;
    ctx.strokeStyle = i === 0 ? '#94A3B8' : '#E2EAE3';
    ctx.lineWidth = i === 0 ? 1.2 : 1;
    ctx.beginPath();
    ctx.moveTo(chartLeft, gy);
    ctx.lineTo(chartLeft + chartWidth, gy);
    ctx.stroke();

    const tickVal = Math.round(maxVal * frac);
    ctx.fillStyle = '#526658';
    ctx.textAlign = 'right';
    ctx.fillText(
      isCurrency && tickVal >= 1000
        ? `₹${(tickVal / 1000).toFixed(tickVal % 1000 === 0 ? 0 : 1)}k`
        : tickVal.toLocaleString('en-IN'),
      chartLeft - 8,
      gy + 4
    );
  }
  ctx.textAlign = 'left';

  const slotW = chartWidth / items.length;
  const barW = Math.min(48, Math.max(18, slotW * 0.62));

  items.forEach((item, idx) => {
    const barH = Math.max(4, (item.value / maxVal) * chartHeight);
    const bx = chartLeft + idx * slotW + (slotW - barW) / 2;
    const by = chartTop + chartHeight - barH;

    const grad = ctx.createLinearGradient(0, by, 0, by + barH);
    grad.addColorStop(0, item.color || '#0D6E47');
    grad.addColorStop(1, '#10B981');
    ctx.fillStyle = grad;
    drawRoundedRect(ctx, bx, by, barW, barH, 5);
    ctx.fill();

    // Value label above bar
    ctx.fillStyle = '#0C1C12';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    const valStr =
      isCurrency && item.value >= 1000
        ? `₹${(item.value / 1000).toFixed(1)}k`
        : String(Math.round(item.value).toLocaleString('en-IN'));
    ctx.fillText(valStr, bx + barW / 2, by - 6);

    // X-axis label
    ctx.save();
    ctx.translate(bx + barW / 2, chartTop + chartHeight + 14);
    ctx.rotate(-Math.PI / 8);
    ctx.fillStyle = '#425B4B';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(item.label.slice(0, 15), 4, 6);
    ctx.restore();
  });

  ctx.textAlign = 'left';
  return canvas.toDataURL('image/png');
}

export function renderDonutChartPng(
  title: string,
  subtitle: string,
  items: ChartSeriesItem[],
  isCurrency = false,
  width = 760,
  height = 400
): string | null {
  const setup = createCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  drawCardFrame(ctx, width, height, title, subtitle);

  const total = items.reduce((s, i) => s + Math.max(i.value, 0), 0);
  if (items.length === 0 || total <= 0) {
    ctx.fillStyle = '#617869';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('No category breakdown available.', 32, 130);
    return canvas.toDataURL('image/png');
  }

  const cx = 200;
  const cy = 228;
  const outerR = 115;
  const innerR = 62;
  let startAngle = -Math.PI / 2;

  items.forEach((slice, idx) => {
    const frac = Math.max(slice.value, 0) / total;
    const sweep = frac * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, outerR, startAngle, startAngle + sweep);
    ctx.closePath();
    ctx.fillStyle = slice.color || PALETTE[idx % PALETTE.length];
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (frac >= 0.06) {
      const mid = startAngle + sweep / 2;
      const lx = cx + Math.cos(mid) * (outerR * 0.78);
      const ly = cy + Math.sin(mid) * (outerR * 0.78);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${Math.round(frac * 100)}%`, lx, ly + 4);
    }

    startAngle += sweep;
  });

  // Donut center cutout
  ctx.beginPath();
  ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#526658';
  ctx.font = '11px system-ui, sans-serif';
  ctx.fillText('TOTAL', cx, cy - 6);
  ctx.fillStyle = '#0C1C12';
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText(formatChartValue(total, isCurrency), cx, cy + 14);
  ctx.textAlign = 'left';

  // Legend Table on right side
  const lx = 365;
  let ly = 96;
  ctx.fillStyle = '#F3F7F4';
  drawRoundedRect(ctx, lx - 10, ly - 18, width - lx - 16, 26, 6);
  ctx.fill();
  ctx.fillStyle = '#425B4B';
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.fillText('Segment / Category', lx + 14, ly);
  ctx.textAlign = 'right';
  ctx.fillText('Share', width - 100, ly);
  ctx.fillText('Value', width - 28, ly);
  ctx.textAlign = 'left';
  ly += 28;

  items.slice(0, 7).forEach((slice, idx) => {
    const pct = Math.round((slice.value / total) * 100);
    ctx.fillStyle = slice.color || PALETTE[idx % PALETTE.length];
    drawRoundedRect(ctx, lx, ly - 10, 12, 12, 3);
    ctx.fill();

    ctx.fillStyle = '#0C1C12';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(slice.label.slice(0, 22), lx + 20, ly);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0D6E47';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText(`${pct}%`, width - 100, ly);

    ctx.fillStyle = '#425B4B';
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillText(formatChartValue(slice.value, isCurrency), width - 28, ly);
    ctx.textAlign = 'left';

    ctx.strokeStyle = '#EEF3EF';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(lx, ly + 10);
    ctx.lineTo(width - 24, ly + 10);
    ctx.stroke();

    ly += 34;
  });

  return canvas.toDataURL('image/png');
}

export function renderHorizontalRankingPng(
  title: string,
  subtitle: string,
  items: ChartSeriesItem[],
  isCurrency = false,
  width = 760,
  height = 400
): string | null {
  const setup = createCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  drawCardFrame(ctx, width, height, title, subtitle);

  const list = items.slice(0, 8);
  if (list.length === 0) return canvas.toDataURL('image/png');

  const maxVal = Math.max(...list.map((i) => i.value), 1);
  const sumVal = list.reduce((s, i) => s + i.value, 0) || 1;
  const labelX = 22;
  const barX = 195;
  const barMaxW = width - barX - 130;
  let ry = 88;
  const rowStep = Math.min(38, (height - 108) / list.length);

  list.forEach((item, idx) => {
    const pctOfMax = Math.max(item.value / maxVal, 0.03);
    const pctShare = Math.round((item.value / sumVal) * 100);

    ctx.fillStyle = '#0C1C12';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`${idx + 1}. ${item.label.slice(0, 20)}`, labelX, ry + 14);

    // Track background
    ctx.fillStyle = '#EDF3EE';
    drawRoundedRect(ctx, barX, ry + 2, barMaxW, 18, 5);
    ctx.fill();

    // Fill bar
    ctx.fillStyle = item.color || PALETTE[idx % PALETTE.length];
    drawRoundedRect(ctx, barX, ry + 2, Math.max(8, barMaxW * pctOfMax), 18, 5);
    ctx.fill();

    ctx.fillStyle = '#0C1C12';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillText(`${formatChartValue(item.value, isCurrency)} (${pctShare}%)`, barX + barMaxW + 10, ry + 15);

    ry += rowStep;
  });

  return canvas.toDataURL('image/png');
}

export function renderTrendLineChartPng(
  title: string,
  subtitle: string,
  points: ChartSeriesItem[],
  isCurrency = false,
  width = 760,
  height = 400
): string | null {
  const setup = createCanvas(width, height);
  if (!setup) return null;
  const { canvas, ctx } = setup;

  drawCardFrame(ctx, width, height, title, subtitle);

  const chartLeft = 72;
  const chartTop = 76;
  const chartWidth = width - 105;
  const chartHeight = height - 140;

  if (points.length < 2) {
    ctx.fillStyle = '#526658';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('Timeline trend requires at least 2 distinct dates in scope.', chartLeft, chartTop + 80);
    return canvas.toDataURL('image/png');
  }

  const maxVal = Math.max(...points.map((p) => p.value), 1);

  for (let i = 0; i <= 4; i++) {
    const frac = i / 4;
    const gy = chartTop + chartHeight - frac * chartHeight;
    ctx.strokeStyle = i === 0 ? '#94A3B8' : '#E2EAE3';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(chartLeft, gy);
    ctx.lineTo(chartLeft + chartWidth, gy);
    ctx.stroke();

    ctx.fillStyle = '#526658';
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(maxVal * frac).toLocaleString('en-IN'), chartLeft - 8, gy + 4);
  }
  ctx.textAlign = 'left';

  const coords = points.map((p, idx) => ({
    x: chartLeft + (idx / Math.max(points.length - 1, 1)) * chartWidth,
    y: chartTop + chartHeight - (p.value / maxVal) * chartHeight,
    label: p.label,
    value: p.value,
  }));

  // Shaded Area Fill
  const areaGrad = ctx.createLinearGradient(0, chartTop, 0, chartTop + chartHeight);
  areaGrad.addColorStop(0, 'rgba(13, 110, 71, 0.28)');
  areaGrad.addColorStop(1, 'rgba(16, 185, 129, 0.02)');
  ctx.beginPath();
  ctx.moveTo(coords[0].x, chartTop + chartHeight);
  coords.forEach((c) => ctx.lineTo(c.x, c.y));
  ctx.lineTo(coords[coords.length - 1].x, chartTop + chartHeight);
  ctx.closePath();
  ctx.fillStyle = areaGrad;
  ctx.fill();

  // Line stroke
  ctx.beginPath();
  coords.forEach((c, idx) => (idx === 0 ? ctx.moveTo(c.x, c.y) : ctx.lineTo(c.x, c.y)));
  ctx.strokeStyle = '#0D6E47';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Dots + Labels
  coords.forEach((c) => {
    ctx.beginPath();
    ctx.arc(c.x, c.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.strokeStyle = '#0D6E47';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = '#0C1C12';
    ctx.font = 'bold 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(formatChartValue(c.value, isCurrency), c.x, c.y - 10);

    ctx.fillStyle = '#526658';
    ctx.font = '9.5px system-ui, sans-serif';
    ctx.fillText(c.label.slice(5), c.x, chartTop + chartHeight + 18);
  });

  ctx.textAlign = 'left';
  return canvas.toDataURL('image/png');
}
