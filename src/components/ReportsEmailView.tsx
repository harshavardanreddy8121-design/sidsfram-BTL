import React, { useEffect, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Mail, Phone, Printer, Search, X } from 'lucide-react';
import { downloadReportPdf } from '../lib/api';
import { exportRowsToCsv, exportRowsToExcel, exportRowsToPdf } from '../lib/exportUtils';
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

export const ReportsView: React.FC<{ currentUser: DbUser }> = ({ currentUser }) => {
  const [reports, setReports] = useState<any[]>([]);
  const [selectedType, setSelectedType] = useState(REPORT_TYPES[0]);
  const [previewRows, setPreviewRows] = useState<Record<string, any>[]>([]);
  const [loading, setLoading] = useState(true);
  const [exportLoading, setExportLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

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

  useEffect(() => {
    loadReports();
  }, []);

  useEffect(() => {
    loadExportPreview(selectedType);
  }, [selectedType]);

  const productSlug = (productQuery || 'Product').trim().replace(/[^a-zA-Z0-9]+/g, '_');

  return (
    <div className="space-y-6">
      {error && (
        <div className="p-3 bg-[#FEF2F2] dark:bg-[#2A1215] border border-[#FECACA] dark:border-[#7F1D1D] rounded-xl text-xs text-[#991B1B] dark:text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* Multi-Format Report Builder */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">BTL Reports &amp; Data Exports</h2>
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
              onClick={() => exportRowsToPdf(selectedType.replace(/\s+/g, '_'), selectedType, previewRows)}
              disabled={previewRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold disabled:opacity-40 cursor-pointer transition-colors"
            >
              <FileText className="w-3.5 h-3.5" />
              PDF
            </button>
            <button
              onClick={() => exportRowsToExcel(selectedType.replace(/\s+/g, '_'), selectedType, previewRows)}
              disabled={previewRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Excel
            </button>
            <button
              onClick={() => exportRowsToCsv(selectedType.replace(/\s+/g, '_'), previewRows)}
              disabled={previewRows.length === 0}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] disabled:opacity-40 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] cursor-pointer no-print transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
          </div>
        </div>

        <div className="overflow-x-auto border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
          {exportLoading ? (
            <div className="p-6 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">Preparing report dataset...</div>
          ) : previewRows.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#425B4B] dark:text-[#A6C0B0]">No records available for this report type.</div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-[#FAFDFB] dark:bg-[#122219] border-b border-[#D7E2D8] dark:border-[#1F3528] text-[#425B4B] dark:text-[#A6C0B0]">
                <tr>
                  {Object.keys(previewRows[0]).map((col) => (
                    <th key={col} className="py-2.5 px-3 font-medium whitespace-nowrap">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
                {previewRows.slice(0, 20).map((row, idx) => (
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
          )}
        </div>
      </div>

      {/* Dedicated Product Search & SKU Data Explorer */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-[#D7E2D8] dark:border-[#1F3528] pb-3.5">
          <div>
            <h2 className="text-base font-display font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Product-Wise Search &amp; Complete Data Export
            </h2>
            <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Search or pick any Sid&apos;s Farm SKU to view all sales, sampling, trials, customer feedbacks with phone numbers, and export.
            </p>
          </div>
          {productData?.exportRows?.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => exportRowsToPdf(`${productSlug}_Full_Report`, `${productQuery} — Complete Data`, productData.exportRows)}
                className="flex items-center gap-1.5 px-3 py-2 bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:hover:bg-[#059669] text-white dark:text-[#04120B] rounded-xl font-semibold cursor-pointer transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                Product PDF
              </button>
              <button
                type="button"
                onClick={() => exportRowsToExcel(`${productSlug}_Full_Report`, productQuery.slice(0, 31) || 'ProductData', productData.exportRows)}
                className="flex items-center gap-1.5 px-3 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Product Excel
              </button>
              <button
                type="button"
                onClick={() => exportRowsToCsv(`${productSlug}_Full_Report`, productData.exportRows)}
                className="flex items-center gap-1.5 px-3 py-2 border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] rounded-xl font-medium hover:bg-[#F3F7F4] dark:hover:bg-[#15261D] cursor-pointer transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Product CSV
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
            Mark an event COMPLETED or click "Generate AI Report" on any event profile to create an executive PDF report.
          </div>
        ) : (
          <div className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
            {reports.map((r) => (
              <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{r.title}</div>
                  <div className="text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
                    {r.eventCode} · Version v{r.reportVersion} · Status: {r.status} · {new Date(r.createdAt).toLocaleString()}
                  </div>
                </div>
                <button
                  onClick={() => handleDownloadPdf(r)}
                  disabled={downloadingId === r.id}
                  className="flex items-center gap-1.5 px-3.5 py-2 border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] rounded-xl font-medium hover:bg-[#F0F7F2] dark:hover:bg-[#15261D] cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  {downloadingId === r.id ? 'Generating...' : 'Download PDF'}
                </button>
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
    try {
      const res = await dispatchReportEmailFs(report, currentUser);
      await loadAll();
      if (res.sendResult?.success) {
        setMsg(`Email sent via ${res.sendResult.provider} to ${(cfg?.recipients || []).join(', ')}.`);
      } else {
        setError(res.sendResult?.error || 'Email delivery pending authorization.');
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (!cfg) return <div className="p-8 text-xs text-[#425B4B] dark:text-[#A6C0B0]">Loading email automation settings...</div>;

  const canEdit = userRole === 'Leadership Team' || userRole === 'Team Leader';
  const inputCls =
    'w-full px-3 py-2.5 border border-[#D7E2D8] dark:border-[#223A2C] rounded-xl bg-white dark:bg-[#122219] text-[#0C1C12] dark:text-[#ECFDF4] placeholder:text-[#617869] dark:placeholder:text-[#7C9887] focus:outline-none focus:border-[#0D6E47] dark:focus:border-[#34D399] disabled:opacity-60';

  return (
    <div className="space-y-6">
      {msg && (
        <div className="p-3 bg-[#F0F7F2] dark:bg-[#13291E] border border-[#BBF7D0] dark:border-[#1F3D2C] rounded-xl text-xs text-[#0D6E47] dark:text-[#34D399]">
          {msg}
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
