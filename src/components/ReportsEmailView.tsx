import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Globe,
  Layers,
  Mail,
  Phone,
  PieChart as PieChartIcon,
  Printer,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { downloadReportPdf } from '../lib/api';
import { analyzeDatasetForVisuals, formatChartValue } from '../lib/chartCanvasRenderer';
import {
  exportInteractiveHtmlReport,
  exportRowsToCsv,
  exportRowsToExcel,
  exportRowsToPdf,
} from '../lib/exportUtils';
import {
  exportReportToGoogleSheetsWithCharts,
  GoogleSheetExportResult,
} from '../lib/googleSheetsExport';
import { ensureGmailAccessToken } from '../lib/firebase';
import {
  dispatchReportEmailFs,
  getEmailSettingsFs,
  getEventBundleFs,
  getExportRowsFs,
  getProductDrilldownFs,
  listReportsAndEmailLogsFs,
  saveEmailSettingsFs,
} from '../lib/firestoreStore';
import { DbUser, UserRole } from '../types';
import { GoogleDriveSyncPanel } from './GoogleDriveSyncPanel';

const REPORT_TYPES = [
  'Individual Event Report',
  'Daily BTL Report',
  'Weekly BTL Performance Report',
  'Monthly Marketing Intelligence Report',
  'Customer Feedback Report',
  'Farm Visit Coupons Report',
  'App Installs & Recharges Report',
  'Product Performance Report',
  'Product-Wise Full Data Report',
  'Competitor Intelligence Report',
  'Location-wise Performance Report',
  'Team Performance Report',
];

const CHART_COLORS = ['#0D6E47', '#10B981', '#0284C7', '#D97706', '#7C3AED', '#DC2626', '#0F766E'];

export const ReportsView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [reports, setReports] = useState<any[]>([]);
  const [selectedType, setSelectedType] = useState(REPORT_TYPES[0]);
  const [previewRows, setPreviewRows] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportLoading, setExportLoading] = useState(false);
  const [busyExport, setBusyExport] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetResult, setSheetResult] = useState<GoogleSheetExportResult | null>(null);

  // Digital Intelligence Filters & Toggle
  const [dateFilter, setDateFilter] = useState<'all' | '30days' | '7days'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual');

  // Dedicated Product Search & Full SKU Data Explorer state
  const [productQuery, setProductQuery] = useState('');
  const [availableProducts, setAvailableProducts] = useState<string[]>([]);
  const [productData, setProductData] = useState<any>(null);
  const [productLoading, setProductLoading] = useState(false);
  const [productSubTab, setProductSubTab] = useState<'feedback' | 'sales' | 'trials' | 'competitors'>('feedback');

  const loadReports = async () => {
    setLoading(true);
    try {
      const [res, initProd] = await Promise.all([
        listReportsAndEmailLogsFs(),
        getProductDrilldownFs(''),
      ]);
      setReports(res.reports || []);
      setAvailableProducts(initProd.availableProducts || []);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const loadExportPreview = async (type: string) => {
    setExportLoading(true);
    try {
      const rows = await getExportRowsFs(type);
      setPreviewRows(rows);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setExportLoading(false);
    }
  };

  const runProductSearch = async (queryText: string) => {
    setProductQuery(queryText);
    const trimmed = queryText.trim();
    if (!trimmed) {
      setProductData(null);
      return;
    }
    setProductLoading(true);
    setError(null);
    try {
      const res = await getProductDrilldownFs(trimmed);
      setProductData(res);
      if (res.availableProducts?.length) {
        setAvailableProducts(res.availableProducts);
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load product records.');
    } finally {
      setProductLoading(false);
    }
  };

  const buildEventMultiSheets = (bundle: any) => {
    const salesRows = (bundle.sales || []).map((s: any) => ({
      Product: s.productName,
      Category: s.productCategory || 'Dairy',
      UnitsSold: Number(s.unitsSold || 0),
      UnitPriceINR: Number(s.unitPrice || 0),
      TotalRevenueINR: Number(s.totalRevenue || 0),
      Date: s.salesDate || '',
    }));
    const feedbackRows = (bundle.feedback || []).map((f: any) => ({
      Code: f.feedbackCode,
      Product: f.product,
      Sentiment: f.sentiment,
      Severity: f.severity,
      Category: f.category,
      Feedback: f.feedbackText,
      Date: f.feedbackDate || '',
    }));
    const competitorRows = (bundle.competitors || []).map((c: any) => ({
      Brand: c.competitorBrand,
      Product: c.competitorProduct,
      PriceINR: Number(c.competitorPrice || 0),
      PackSize: c.packagingSize || '',
      Offers: c.promotionalOffers || '',
      Opinion: c.consumerOpinion || '',
    }));
    const trialRows = (bundle.trials || []).map((t: any) => ({
      Product: t.productName,
      Trials: Number(t.trialsCount || 0),
      Converted: Number(t.convertedCount || 0),
      Date: t.trialDate || '',
    }));
    const leadRows = (bundle.leads || []).map((l: any) => ({
      LeadName: l.leadName,
      Type: l.leadType,
      Location: l.location,
      InterestedProducts: l.interestedProducts,
      Status: l.status,
    }));

    return {
      salesRows,
      multiSheets: {
        'Sales & Sampling': salesRows.length > 0 ? salesRows : [{ Note: 'No sales logged' }],
        'Customer Feedback': feedbackRows.length > 0 ? feedbackRows : [{ Note: 'No feedback logged' }],
        'Product Trials': trialRows.length > 0 ? trialRows : [{ Note: 'No trials logged' }],
        'Leads & Enquiries': leadRows.length > 0 ? leadRows : [{ Note: 'No leads logged' }],
        Competitors: competitorRows.length > 0 ? competitorRows : [{ Note: 'No competitor intel logged' }],
      } as Record<string, Record<string, any>[]>,
    };
  };

  const handleDownloadPdf = async (r: any) => {
    setDownloadingId(r.id);
    setError(null);
    try {
      const bundle = await getEventBundleFs(r.eventId, currentUser);
      if (!bundle) {
        setError('This event no longer exists or has been deleted.');
        return;
      }
      await downloadReportPdf(
        {
          event: bundle.event,
          sales: bundle.sales,
          feedback: bundle.feedback,
          competitors: bundle.competitors,
          trials: bundle.trials,
          leadsCount: bundle.leads.length,
          reportData: r.reportData || {},
          reportVersion: r.reportVersion || 1,
        },
        `${r.eventCode}_Intelligence_v${r.reportVersion}.pdf`
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadEventExcel = async (r: any) => {
    setDownloadingId(r.id);
    setError(null);
    try {
      const bundle = await getEventBundleFs(r.eventId, currentUser);
      if (!bundle) {
        setError('This event no longer exists or has been deleted.');
        return;
      }
      const { salesRows, multiSheets } = buildEventMultiSheets(bundle);
      const baseRows = salesRows.length > 0 ? salesRows : multiSheets['Customer Feedback'];
      await exportRowsToExcel(
        `${r.eventCode}_Visual_Intelligence_v${r.reportVersion}`,
        'Visual Dashboard',
        baseRows,
        multiSheets,
        {
          title: `${r.eventName || r.eventCode} BTL Intelligence Report`,
          filters: { Event: r.eventCode, Date: bundle.event.eventDate || '' },
        }
      );
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleExportEventGoogleSheet = async (r: any) => {
    setDownloadingId(r.id);
    setError(null);
    setSheetResult(null);
    try {
      const bundle = await getEventBundleFs(r.eventId, currentUser);
      if (!bundle) {
        setError('This event no longer exists or has been deleted.');
        return;
      }
      const { salesRows, multiSheets } = buildEventMultiSheets(bundle);
      const baseRows = salesRows.length > 0 ? salesRows : multiSheets['Customer Feedback'];
      const res = await exportReportToGoogleSheetsWithCharts(
        `${r.eventName || r.eventCode} Intelligence (v${r.reportVersion})`,
        baseRows,
        multiSheets,
        {
          filters: { Event: r.eventCode, Date: bundle.event.eventDate || '' },
          eventFolder: {
            eventName: r.eventName || bundle.event.name || r.eventCode,
            eventCode: r.eventCode || bundle.event.eventCode || '',
          },
        }
      );
      setSheetResult(res);
    } catch (err: any) {
      setError(err?.message || 'Failed creating Google Sheet.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleMainExcelExport = async () => {
    setBusyExport('excel');
    setError(null);
    try {
      await exportRowsToExcel(
        selectedType.replace(/\s+/g, '_'),
        selectedType,
        filteredRows,
        null,
        {
          title: selectedType,
          scope: `${dateFilter === 'all' ? 'All Time' : dateFilter} · ${filteredRows.length} rows`,
          filters: { Period: dateFilter, Search: searchQuery || 'None' },
        }
      );
    } catch (err: any) {
      setError(err?.message || 'Failed building Excel report.');
    } finally {
      setBusyExport(null);
    }
  };

  const handleMainGoogleSheetsExport = async () => {
    setBusyExport('gsheets');
    setError(null);
    setSheetResult(null);
    try {
      const res = await exportReportToGoogleSheetsWithCharts(
        selectedType,
        filteredRows,
        null,
        { filters: { Period: dateFilter, Search: searchQuery || 'None' } }
      );
      setSheetResult(res);
    } catch (err: any) {
      setError(err?.message || 'Failed creating Google Sheet with charts.');
    } finally {
      setBusyExport(null);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  useEffect(() => {
    loadExportPreview(selectedType);
  }, [selectedType]);

  // Dynamic client filtering
  const filteredRows = useMemo(() => {
    let rows = [...previewRows];
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      rows = rows.filter((r) =>
        Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q))
      );
    }
    if (dateFilter !== 'all') {
      const now = new Date();
      const cutoff = new Date();
      cutoff.setDate(now.getDate() - (dateFilter === '7days' ? 7 : 30));
      const cutoffStr = cutoff.toISOString().slice(0, 10);
      rows = rows.filter((r) => {
        const dateVal = Object.entries(r).find(([k]) => /date|time/i.test(k))?.[1];
        if (!dateVal) return true;
        return String(dateVal).slice(0, 10) >= cutoffStr;
      });
    }
    return rows;
  }, [previewRows, searchQuery, dateFilter]);

  const visualProfile = useMemo(
    () => analyzeDatasetForVisuals(selectedType, filteredRows),
    [selectedType, filteredRows]
  );

  const productSlug = (productQuery || 'Product').trim().replace(/[^a-zA-Z0-9]+/g, '_');

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5]">
          {error}
        </div>
      )}

      {sheetResult && (
        <div className="p-4 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#86EFAC] dark:border-[#1F3D2C] rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399] shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                Google Sheet Created with {sheetResult.chartsCreated} Live Interactive Charts &amp; Sparklines!
              </div>
              <div className="text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
                &ldquo;{sheetResult.title}&rdquo; includes native Column, Donut/Pie, Ranking Bar &amp; Trend Charts inside your Google Drive.
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {sheetResult.eventFolderLink && (
              <a
                href={sheetResult.eventFolderLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#0D6E47] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-semibold transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open Event Drive Folder
              </a>
            )}
            <a
              href={sheetResult.spreadsheetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] text-white rounded-xl font-semibold transition-colors"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Open in Google Sheets
            </a>
          </div>
        </div>
      )}

      {/* Multi-Format Visual Intelligence Report Builder */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-4">
          <div>
            <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4] flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
              Visual Intelligence Reports &amp; Graphical Exports
            </h2>
            <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Every Google Sheet, Excel (.xlsx), PDF, and Digital HTML export embeds live charts, bar graphs, donut distributions, and KPI summaries.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] font-medium focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              {REPORT_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleMainGoogleSheetsExport}
              disabled={filteredRows.length === 0 || busyExport !== null}
              className="flex items-center gap-1.5 px-3 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl font-semibold disabled:opacity-40 cursor-pointer transition-colors shadow-xs"
              title="Create live Google Sheet with interactive Bar, Pie, Column & Line charts"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {busyExport === 'gsheets' ? 'Creating Sheet...' : 'Google Sheets (Charts)'}
            </button>

            <button
              type="button"
              onClick={() =>
                exportRowsToPdf(selectedType.replace(/\s+/g, '_'), selectedType, filteredRows, {
                  scope: `${dateFilter === 'all' ? 'All Time' : dateFilter} · ${filteredRows.length} rows`,
                })
              }
              disabled={filteredRows.length === 0 || busyExport !== null}
              className="flex items-center gap-1.5 px-3 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-40 cursor-pointer transition-colors"
              title="Download PDF with embedded high-res charts, donut graph & KPI summary"
            >
              <FileText className="w-3.5 h-3.5" />
              PDF (Charts)
            </button>

            <button
              type="button"
              onClick={handleMainExcelExport}
              disabled={filteredRows.length === 0 || busyExport !== null}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-semibold hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer transition-colors"
              title="Download multi-sheet Excel (.xlsx) with embedded PNG charts, visual bars & formulas"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              {busyExport === 'excel' ? 'Building...' : 'Excel (.xlsx + Charts)'}
            </button>

            <button
              type="button"
              onClick={() =>
                exportInteractiveHtmlReport(selectedType.replace(/\s+/g, '_'), selectedType, filteredRows, {
                  scope: `${dateFilter === 'all' ? 'All Time' : dateFilter}`,
                })
              }
              disabled={filteredRows.length === 0 || busyExport !== null}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#0284C7] text-[#0284C7] dark:text-[#38BDF8] rounded-xl font-medium hover:bg-[#F0F9FF] dark:hover:bg-[#0F2331] disabled:opacity-40 cursor-pointer transition-colors"
              title="Download self-contained digital interactive dashboard HTML file"
            >
              <Globe className="w-3.5 h-3.5" />
              Digital HTML
            </button>

            <button
              type="button"
              onClick={() => exportRowsToCsv(selectedType.replace(/\s+/g, '_'), filteredRows)}
              disabled={filteredRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] cursor-pointer no-print transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        {/* Filter & View Switcher Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#617869] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter records by name, venue, product..."
                className="pl-8 pr-3 py-1.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-[#FAFDFB] dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] min-w-[230px] focus:outline-none focus:border-[#0D6E47]"
              />
            </div>
            <div className="flex items-center gap-1 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl p-1 bg-[#FAFDFB] dark:bg-[#122219]">
              <Calendar className="w-3.5 h-3.5 text-[#617869] ml-1.5" />
              {(['all', '30days', '7days'] as const).map((df) => (
                <button
                  key={df}
                  type="button"
                  onClick={() => setDateFilter(df)}
                  className={`px-2.5 py-1 rounded-lg font-medium cursor-pointer transition-colors ${
                    dateFilter === df
                      ? 'bg-[#0D6E47] text-white'
                      : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
                  }`}
                >
                  {df === 'all' ? 'All Time' : df === '30days' ? '30 Days' : '7 Days'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('visual')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                viewMode === 'visual'
                  ? 'bg-[#0D6E47] text-white'
                  : 'text-[#425B4B] dark:text-[#A6C0B0]'
              }`}
            >
              <PieChartIcon className="w-3.5 h-3.5" />
              Visual Dashboard &amp; Graphs
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold cursor-pointer transition-colors ${
                viewMode === 'table'
                  ? 'bg-[#0D6E47] text-white'
                  : 'text-[#425B4B] dark:text-[#A6C0B0]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Data Table ({filteredRows.length})
            </button>
          </div>
        </div>

        {/* Main Content Area: Visual Graphs vs Data Table */}
        {exportLoading ? (
          <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">
            Preparing visual report intelligence...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0] border border-dashed border-[#D7E2D8] dark:border-[#223A2C] rounded-xl">
            No matching records available for this report scope.
          </div>
        ) : viewMode === 'visual' ? (
          <div className="space-y-5">
            {/* 4 Executive KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-medium">
                  <span>Dataset Entries</span>
                  <Layers className="w-3.5 h-3.5 text-[#0D6E47]" />
                </div>
                <p className="text-lg font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-1 font-mono tabular-nums">
                  {visualProfile.totalRecords.toLocaleString('en-IN')}
                </p>
                <p className="text-[10px] text-[#617869] dark:text-[#7C9887] mt-0.5">Live Cloud Records</p>
              </div>

              <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-medium">
                  <span className="truncate">
                    {visualProfile.primaryNumCol ? `Total ${visualProfile.primaryNumCol}` : 'Segments'}
                  </span>
                  <TrendingUp className="w-3.5 h-3.5 text-[#10B981]" />
                </div>
                <p className="text-lg font-display font-bold text-[#0D6E47] dark:text-[#34D399] mt-1 font-mono tabular-nums">
                  {visualProfile.totalPrimaryVal !== null
                    ? formatChartValue(visualProfile.totalPrimaryVal, visualProfile.isCurrency)
                    : `${visualProfile.pieItems.length} Groups`}
                </p>
                <p className="text-[10px] text-[#617869] dark:text-[#7C9887] mt-0.5">
                  {visualProfile.avgPrimaryVal !== null
                    ? `Mean: ${formatChartValue(visualProfile.avgPrimaryVal, visualProfile.isCurrency)} / row`
                    : 'Category Distribution'}
                </p>
              </div>

              <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-medium">
                  <span>Top Driver ({visualProfile.labelCol})</span>
                  <Sparkles className="w-3.5 h-3.5 text-[#D97706]" />
                </div>
                <p className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-1 truncate">
                  {visualProfile.topEntityName}
                </p>
                <p className="text-[10px] text-[#617869] dark:text-[#7C9887] mt-0.5">Ranked #1 in Scope</p>
              </div>

              <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-3.5">
                <div className="flex items-center justify-between text-[11px] text-[#425B4B] dark:text-[#A6C0B0] font-medium">
                  <span>Export Visual Fidelity</span>
                  <BarChart3 className="w-3.5 h-3.5 text-[#0284C7]" />
                </div>
                <p className="text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-1">
                  Sheets, Excel &amp; PDF Charts
                </p>
                <p className="text-[10px] text-[#0D6E47] dark:text-[#34D399] mt-0.5">Graphs Embedded Automatically</p>
              </div>
            </div>

            {/* Interactive Recharts Graphs */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Bar Graph */}
              <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4] flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                    {visualProfile.primaryNumCol || 'Records'} by {visualProfile.labelCol}
                  </h3>
                  <span className="text-[10px] text-[#617869]">Top Performers</span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={visualProfile.barItems} margin={{ top: 10, right: 12, left: 0, bottom: 26 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#D7E2D8" opacity={0.35} />
                      <XAxis
                        dataKey="label"
                        tick={{ fontSize: 9.5, fill: '#425B4B' }}
                        angle={-20}
                        textAnchor="end"
                        interval={0}
                      />
                      <YAxis tick={{ fontSize: 10, fill: '#425B4B' }} />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F1C15',
                          border: '1px solid #1F3528',
                          borderRadius: 8,
                          fontSize: 11,
                          color: '#ECFDF4',
                        }}
                        formatter={(val: any) => [
                          formatChartValue(Number(val), visualProfile.isCurrency),
                          visualProfile.primaryNumCol || 'Count',
                        ]}
                      />
                      <Bar dataKey="value" fill="#0D6E47" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Pie / Donut Chart */}
              <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4] flex items-center gap-1.5">
                    <PieChartIcon className="w-3.5 h-3.5 text-[#10B981]" />
                    Share Distribution by {visualProfile.categoryCol || 'Category'}
                  </h3>
                  <span className="text-[10px] text-[#617869]">Proportional Breakdown</span>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={visualProfile.pieItems}
                        dataKey="value"
                        nameKey="label"
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={82}
                        paddingAngle={3}
                      >
                        {visualProfile.pieItems.map((entry, idx) => (
                          <Cell key={entry.label} fill={entry.color || CHART_COLORS[idx % CHART_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0F1C15',
                          border: '1px solid #1F3528',
                          borderRadius: 8,
                          fontSize: 11,
                          color: '#ECFDF4',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: 10 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Executive Insights Summary */}
            <div className="bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl p-4 text-xs space-y-1.5">
              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#0D6E47] dark:text-[#34D399]" />
                Executive Visual Intelligence Highlights
              </div>
              <ul className="space-y-1 text-[#425B4B] dark:text-[#A6C0B0] list-disc pl-4">
                {visualProfile.insights.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                <tr>
                  {Object.keys(filteredRows[0]).map((col) => (
                    <th key={col} className="py-2.5 px-3 font-medium whitespace-nowrap">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                {filteredRows.slice(0, 50).map((row, idx) => (
                  <tr key={idx}>
                    {Object.values(row).map((val, cIdx) => (
                      <td key={cIdx} className="py-2 px-3 text-[#0C1C12] dark:text-[#ECFDF4] whitespace-nowrap max-w-[260px] truncate">
                        {String(val ?? '')}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dedicated Product Search & SKU Data Explorer */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3.5">
          <div>
            <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Product-Wise Search &amp; Complete Data Export
            </h2>
            <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Search or pick any Sid&apos;s Farm SKU to view all sales, sampling, trials, customer feedbacks with phone numbers, and export with charts.
            </p>
          </div>
          {productData?.exportRows?.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={async () => {
                  setBusyExport('prod_gsheets');
                  setError(null);
                  setSheetResult(null);
                  try {
                    const res = await exportReportToGoogleSheetsWithCharts(
                      `${productQuery} SKU Report`,
                      productData.exportRows,
                      {
                        'Sales Records': productData.salesRows || [],
                        'Customer Feedback': productData.feedbackRows || [],
                        'Product Trials': productData.trialRows || [],
                        'Competitor Mentions': productData.competitorRows || [],
                      },
                      { filters: { Product: productQuery } }
                    );
                    setSheetResult(res);
                  } catch (err: any) {
                    setError(err?.message || 'Failed creating Product Google Sheet.');
                  } finally {
                    setBusyExport(null);
                  }
                }}
                disabled={busyExport !== null}
                className="flex items-center gap-1.5 px-3 py-2 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl font-semibold cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Product Google Sheet
              </button>
              <button
                type="button"
                onClick={() =>
                  exportRowsToPdf(`${productSlug}_Full_Report`, `${productQuery} — Complete Data`, productData.exportRows, {
                    scope: productQuery,
                  })
                }
                className="flex items-center gap-1.5 px-3 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                Product PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  exportRowsToExcel(
                    `${productSlug}_Full_Report`,
                    productQuery.slice(0, 31) || 'ProductData',
                    productData.exportRows,
                    {
                      'Sales Records': productData.salesRows || [],
                      'Customer Feedback': productData.feedbackRows || [],
                      'Product Trials': productData.trialRows || [],
                      'Competitor Mentions': productData.competitorRows || [],
                    },
                    { title: `${productQuery} SKU Intelligence`, filters: { Product: productQuery } }
                  )
                }
                className="flex items-center gap-1.5 px-3 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Product Excel
              </button>
              <button
                type="button"
                onClick={() =>
                  exportInteractiveHtmlReport(`${productSlug}_Full_Report`, `${productQuery} — Complete Data`, productData.exportRows, {
                    scope: productQuery,
                  })
                }
                className="flex items-center gap-1.5 px-3 py-2 border border-[#0284C7] text-[#0284C7] rounded-xl font-medium hover:bg-[#F0F9FF] cursor-pointer transition-colors"
              >
                <Globe className="w-3.5 h-3.5" />
                HTML
              </button>
              <button
                type="button"
                onClick={() => exportRowsToCsv(`${productSlug}_Full_Report`, productData.exportRows)}
                className="flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runProductSearch(productQuery);
          }}
          className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs"
        >
          <div className="md:col-span-6 relative">
            <Search className="w-4 h-4 text-[#617869] dark:text-[#7C9887] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Type product name (e.g., A2 Cow Milk, Ghee, Paneer, Curd, Butter)..."
              className="w-full min-h-[40px] pl-9 pr-8 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            />
            {productQuery && (
              <button
                type="button"
                onClick={() => runProductSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#617869] hover:text-[#0C1C12] cursor-pointer"
                aria-label="Clear product search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="md:col-span-4">
            <select
              value={availableProducts.includes(productQuery) ? productQuery : ''}
              onChange={(e) => runProductSearch(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399]"
            >
              <option value="">Choose a Sid&apos;s Farm Product...</option>
              {availableProducts.map((prod) => (
                <option key={prod} value={prod}>{prod}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={productLoading || !productQuery.trim()}
              className="w-full min-h-[40px] px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-50 cursor-pointer transition-colors"
            >
              {productLoading ? 'Searching...' : 'Search Product'}
            </button>
          </div>
        </form>

        {availableProducts.length > 0 && (
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {availableProducts.slice(0, 10).map((prod) => (
              <button
                key={prod}
                type="button"
                onClick={() => runProductSearch(prod)}
                className={`px-2.5 py-1 rounded-lg border cursor-pointer transition-colors ${
                  productQuery.trim().toLowerCase() === prod.toLowerCase()
                    ? 'bg-[#0D6E47] border-[#0D6E47] text-white dark:bg-[#10B981] dark:border-[#10B981] dark:text-[#04120B] font-semibold'
                    : 'bg-[#FAFDFB] dark:bg-[#122219] border-[#D7E2D8] dark:border-[#223A2C] text-[#425B4B] dark:text-[#A6C0B0] hover:border-[#0D6E47]'
                }`}
              >
                {prod}
              </button>
            ))}
          </div>
        )}

        {productLoading && (
          <div className="p-6 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">
            Gathering product sales, feedback, trials, and competitor records...
          </div>
        )}

        {!productLoading && productData?.summary && (
          <div className="space-y-4 pt-2">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Total Revenue</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
                  INR {Number(productData.summary.revenueInr || 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Units Sold</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                  {Number(productData.summary.unitsSold || 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Sampling Units</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                  {Number(productData.summary.samplingUnits || 0).toLocaleString('en-IN')}
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Trials &amp; Conversion</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                  {productData.summary.trialsCount} ({productData.summary.conversionRatePct}%)
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-[#FAFDFB] dark:bg-[#122219]">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">Customer Feedbacks</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
                  {productData.summary.feedbackCount} ({productData.summary.positiveCount} pos)
                </div>
              </div>
              <div className="p-3.5 rounded-xl border border-[#FECACA] dark:border-[#7F1D1D] bg-[#FEF2F2] dark:bg-[#2A1215]">
                <div className="text-[11px] text-[#991B1B] dark:text-[#FCA5A5]">Complaints Flagged</div>
                <div className="mt-1 text-base font-bold font-mono tabular-nums text-[#DC2626] dark:text-[#F87171]">
                  {productData.summary.complaintsCount}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#FAFDFB] dark:bg-[#122219] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-xs w-fit">
              {[
                { id: 'feedback', label: `Feedback & Complaints (${productData.feedbackRows?.length || 0})` },
                { id: 'sales', label: `Sales & Sampling (${productData.salesRows?.length || 0})` },
                { id: 'trials', label: `Trials (${productData.trialRows?.length || 0})` },
                { id: 'competitors', label: `Competitors (${productData.competitorRows?.length || 0})` },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setProductSubTab(st.id as any)}
                  className={`px-3 py-1.5 rounded-lg font-medium cursor-pointer transition-colors ${
                    productSubTab === st.id
                      ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B]'
                      : 'text-[#425B4B] dark:text-[#A6C0B0] hover:text-[#0C1C12]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {productSubTab === 'feedback' && (
              <div className="overflow-x-auto border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-xs">
                {(productData.feedbackRows || []).length === 0 ? (
                  <div className="p-6 text-center text-[#425B4B] dark:text-[#A6C0B0]">No customer feedback logged for this product yet.</div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Customer</th>
                        <th className="py-2.5 px-3 font-medium">Phone Number</th>
                        <th className="py-2.5 px-3 font-medium">Event &amp; Date</th>
                        <th className="py-2.5 px-3 font-medium">Category &amp; Sentiment</th>
                        <th className="py-2.5 px-3 font-medium">Feedback</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {productData.feedbackRows.map((f: any) => (
                        <tr key={f.id}>
                          <td className="py-2.5 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4] whitespace-nowrap">
                            {f.customerName || 'Anonymous'}
                          </td>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            {f.customerPhone && f.customerPhone !== 'Protected' ? (
                              <a href={`tel:${f.customerPhone}`} className="inline-flex items-center gap-1 text-[#0D6E47] dark:text-[#34D399] font-semibold hover:underline">
                                <Phone className="w-3 h-3" />
                                {f.customerPhone}
                              </a>
                            ) : (
                              <span className="text-[#617869] dark:text-[#7C9887]">{f.customerPhone || '-'}</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap text-[#425B4B] dark:text-[#A6C0B0]">
                            <div>{f.eventName || f.eventCode}</div>
                            <div className="font-mono text-[10px]">{f.feedbackDate}</div>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span className={`font-semibold ${f.sentiment === 'Negative' ? 'text-[#DC2626]' : f.sentiment === 'Positive' ? 'text-[#16A34A]' : 'text-[#425B4B]'}`}>
                              {f.sentiment} ({f.severity})
                            </span>
                            <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">{f.category}</div>
                          </td>
                          <td className="py-2.5 px-3 text-[#0C1C12] dark:text-[#ECFDF4] max-w-md">{f.feedbackText}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {productSubTab === 'sales' && (
              <div className="overflow-x-auto border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-xs">
                {(productData.salesRows || []).length === 0 ? (
                  <div className="p-6 text-center text-[#425B4B] dark:text-[#A6C0B0]">No sales or sampling rows logged for this product yet.</div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Event</th>
                        <th className="py-2.5 px-3 font-medium">Customer</th>
                        <th className="py-2.5 px-3 font-medium">Type</th>
                        <th className="py-2.5 px-3 font-medium text-right">Units</th>
                        <th className="py-2.5 px-3 font-medium text-right">Revenue (INR)</th>
                        <th className="py-2.5 px-3 font-medium">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {productData.salesRows.map((s: any) => (
                        <tr key={s.id}>
                          <td className="py-2.5 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{s.eventName || s.eventCode}</td>
                          <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{s.customerName || '-'}</td>
                          <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{s.recordType}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{s.unitsSold}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">{Number(s.totalRevenue || 0).toLocaleString('en-IN')}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">{s.salesDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {productSubTab === 'trials' && (
              <div className="overflow-x-auto border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-xs">
                {(productData.trialRows || []).length === 0 ? (
                  <div className="p-6 text-center text-[#425B4B] dark:text-[#A6C0B0]">No product trials logged for this product yet.</div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Event</th>
                        <th className="py-2.5 px-3 font-medium">Product</th>
                        <th className="py-2.5 px-3 font-medium text-right">Trials</th>
                        <th className="py-2.5 px-3 font-medium text-right">Converted</th>
                        <th className="py-2.5 px-3 font-medium">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {productData.trialRows.map((t: any) => (
                        <tr key={t.id}>
                          <td className="py-2.5 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{t.eventName || t.eventCode}</td>
                          <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{t.productName}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{t.trialsCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">{t.convertedCount}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums">{t.trialDate}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}

            {productSubTab === 'competitors' && (
              <div className="overflow-x-auto border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl text-xs">
                {(productData.competitorRows || []).length === 0 ? (
                  <div className="p-6 text-center text-[#425B4B] dark:text-[#A6C0B0]">No competitor mentions recorded for this product.</div>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                      <tr>
                        <th className="py-2.5 px-3 font-medium">Brand &amp; Product</th>
                        <th className="py-2.5 px-3 font-medium">Event &amp; Location</th>
                        <th className="py-2.5 px-3 font-medium text-right">Price (INR)</th>
                        <th className="py-2.5 px-3 font-medium">Consumer Opinion</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                      {productData.competitorRows.map((c: any) => (
                        <tr key={c.id}>
                          <td className="py-2.5 px-3 font-medium text-[#0C1C12] dark:text-[#ECFDF4]">
                            {c.competitorBrand} · {c.competitorProduct} ({c.packagingSize})
                          </td>
                          <td className="py-2.5 px-3 text-[#425B4B] dark:text-[#A6C0B0]">{c.eventName} · {c.location}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.competitorPrice}</td>
                          <td className="py-2.5 px-3 text-[#0C1C12] dark:text-[#ECFDF4]">{c.consumerOpinion || c.promotionalOffers || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Generated Individual Event Intelligence Reports */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
          AI-Generated Event Intelligence Reports ({reports.length})
        </div>
        {loading ? (
          <div className="p-6 text-xs text-[#425B4B] dark:text-[#A6C0B0]">Loading reports...</div>
        ) : reports.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">
            Mark an event COMPLETED or click &ldquo;Generate AI Report&rdquo; on any event profile to create an executive report.
          </div>
        ) : (
          <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
            {reports.map((r) => (
              <div key={r.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{r.title}</div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
                    {r.eventCode} · Version v{r.reportVersion} · Status: {r.status} · {new Date(r.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleExportEventGoogleSheet(r)}
                    disabled={downloadingId === r.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#16A34A] hover:bg-[#15803D] text-white rounded-xl font-medium cursor-pointer disabled:opacity-50 transition-colors"
                    title="Export directly to Google Sheets with live interactive charts"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Google Sheets
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(r)}
                    disabled={downloadingId === r.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    {downloadingId === r.id ? 'Generating...' : 'PDF (Charts)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadEventExcel(r)}
                    disabled={downloadingId === r.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0D6E47] hover:bg-[#095436] text-white rounded-xl font-medium cursor-pointer disabled:opacity-50 transition-colors"
                    title="Download Multi-Sheet Excel (.xlsx) with embedded chart images & formulas"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Excel (.xlsx)
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Google Drive Photo Archive & Full Data Backup */}
      <GoogleDriveSyncPanel currentUser={currentUser} />
    </div>
  );
};

export const EmailAutomationView: React.FC<{ currentUser: DbUser; userRole: UserRole }> = ({
  currentUser,
  userRole,
}) => {
  const [cfg, setCfg] = useState<any>(null);
  const [reports, setReports] = useState<any[]>([]);
  const [emailLogs, setEmailLogs] = useState<any[]>([]);
  const [recipientsText, setRecipientsText] = useState('');
  const [ccText, setCcText] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mailtoFallbackHref, setMailtoFallbackHref] = useState<string | null>(null);
  const [confirmReport, setConfirmReport] = useState<any>(null);

  const loadAll = async () => {
    try {
      const [settings, rRes] = await Promise.all([getEmailSettingsFs(), listReportsAndEmailLogsFs()]);
      setCfg(settings);
      setRecipientsText((settings.recipients || []).join(', '));
      setCcText((settings.ccRecipients || []).join(', '));
      setReports(rRes.reports || []);
      setEmailLogs(rRes.emailLogs || []);
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    setError(null);
    try {
      const updated = {
        ...cfg,
        recipients: recipientsText.split(',').map((s) => s.trim()).filter(Boolean),
        ccRecipients: ccText.split(',').map((s) => s.trim()).filter(Boolean),
      };
      await saveEmailSettingsFs(currentUser, updated);
      setCfg(updated);
      setMsg('Leadership distribution list and email template saved.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDispatchEmail = async (report: any) => {
    setConfirmReport(null);
    setMsg(null);
    setError(null);
    setMailtoFallbackHref(null);
    try {
      let authWarning: string | null = null;
      try {
        await ensureGmailAccessToken();
      } catch (authErr: any) {
        authWarning = authErr?.message || 'Gmail OAuth authorization is currently unavailable.';
      }

      const res = await dispatchReportEmailFs(report, currentUser);
      await loadAll();
      if (res.sendResult?.success) {
        const sentTo = (res.recipients?.length ? res.recipients : cfg?.recipients || []).join(', ');
        setMsg(`Email sent via ${res.sendResult.provider} to ${sentTo}.`);
      } else {
        const recipientsList = (res.recipients?.length ? res.recipients : cfg?.recipients || []).filter(Boolean);
        const toAddress = recipientsList.join(',');
        const subjectText = encodeURIComponent(String(report.emailSubject || "Sid's Farm BTL Report"));
        const bodyText = encodeURIComponent(String(report.emailBody || '').slice(0, 1800));
        setMailtoFallbackHref(`mailto:${encodeURIComponent(toAddress)}?subject=${subjectText}&body=${bodyText}`);
        setMsg(
          authWarning ||
            res.sendResult?.error ||
            'Direct Gmail delivery is paused until Gmail access and recipient emails are configured. Use Open in Mail App below to send right away.'
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to process report email.');
    }
  };

  if (!cfg) return <div className="p-8 text-xs text-[#425B4B] dark:text-[#A6C0B0]">Loading email automation settings...</div>;

  const canEdit = userRole === 'Leadership Team' || userRole === 'Team Leader';
  const inputCls =
    'w-full px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399] disabled:opacity-60';

  return (
    <div className="space-y-6">
      {msg && (
        <div className="p-3 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl text-xs text-[#0D6E47] dark:text-[#34D399] flex flex-wrap items-center justify-between gap-2">
          <span>{msg}</span>
          {mailtoFallbackHref && (
            <a
              href={mailtoFallbackHref}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0D6E47] text-white rounded-lg font-semibold"
            >
              <Mail className="w-3.5 h-3.5" />
              Open in Mail App
            </a>
          )}
        </div>
      )}
      {error && (
        <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5]">
          {error}
        </div>
      )}

      <form onSubmit={handleSaveConfig} className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4 text-xs">
        <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Leadership Email Automation (Gmail API)</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Leadership Recipients (comma-separated)</label>
            <input
              disabled={!canEdit}
              value={recipientsText}
              onChange={(e) => setRecipientsText(e.target.value)}
              placeholder="ceo@sidsfarm.com, marketing.head@sidsfarm.com"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">CC Recipients (comma-separated)</label>
            <input
              disabled={!canEdit}
              value={ccText}
              onChange={(e) => setCcText(e.target.value)}
              placeholder="btl.ops@sidsfarm.com"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Email Subject Template</label>
            <input
              disabled={!canEdit}
              value={cfg.subjectTemplate}
              onChange={(e) => setCfg({ ...cfg, subjectTemplate: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block font-medium text-[#0C1C12] dark:text-[#ECFDF4] mb-1">Sender Display Name</label>
            <input
              disabled={!canEdit}
              value={cfg.senderDisplayName}
              onChange={(e) => setCfg({ ...cfg, senderDisplayName: e.target.value })}
              className={inputCls}
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-1 text-[#0C1C12] dark:text-[#ECFDF4]">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={cfg.autoSendOnComplete}
              onChange={(e) => setCfg({ ...cfg, autoSendOnComplete: e.target.checked })}
              className="accent-[#0D6E47] dark:accent-[#10B981]"
            />
            Auto-send report email when event status becomes COMPLETED
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={cfg.includePdfAttachment}
              onChange={(e) => setCfg({ ...cfg, includePdfAttachment: e.target.checked })}
              className="accent-[#0D6E47] dark:accent-[#10B981]"
            />
            Attach generated PDF Intelligence Report
          </label>
        </div>

        {canEdit && (
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2.5 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors"
          >
            {saving ? 'Saving...' : 'Save Distribution Settings'}
          </button>
        )}
      </form>

      {/* Dispatch Queue & Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            Reports Available to Dispatch
          </div>
          <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
            {reports.map((r) => (
              <div key={r.id} className="p-4 text-xs flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[#0C1C12] dark:text-[#ECFDF4]">{r.eventName} (v{r.reportVersion})</div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0]">Status: {r.status}</div>
                </div>
                <button
                  onClick={() => setConfirmReport(r)}
                  className="flex items-center gap-1.5 px-3 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer shrink-0 transition-colors"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Send Email
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#D7E2D8] dark:border-[#1F3528] text-sm font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            Email Delivery Audit Trail
          </div>
          <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
            {emailLogs.length === 0 ? (
              <div className="p-6 text-xs text-[#425B4B] dark:text-[#A6C0B0]">No email dispatches logged yet.</div>
            ) : (
              emailLogs.map((log) => (
                <div key={log.id} className="p-4 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{log.eventCode} · {log.deliveryStatus}</span>
                    <span className="font-mono text-[11px] text-[#617869] dark:text-[#7C9887]">{new Date(log.sentAt).toLocaleString()}</span>
                  </div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0]">To: {(log.recipients || []).join(', ')} ({log.provider})</div>
                  {log.failureReason && <div className="text-[#92400E] dark:text-[#FDE68A] text-[11px]">{log.failureReason}</div>}
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {confirmReport && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl max-w-md w-full p-6 space-y-4 text-xs shadow-xl">
            <h3 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">Confirm Sending Leadership Email</h3>
            <p className="text-[#425B4B] dark:text-[#A6C0B0] leading-relaxed">
              Send <strong>{confirmReport.emailSubject}</strong> with PDF attachment to{' '}
              <strong>{recipientsText || 'configured recipients'}</strong> via Gmail?
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmReport(null)}
                className="px-4 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl cursor-pointer hover:bg-[#F3F7F4] dark:hover:bg-[#15261D]"
              >
                Cancel
              </button>
              <button
                onClick={() => handleDispatchEmail(confirmReport)}
                className="px-4 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer"
              >
                Confirm &amp; Send
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
