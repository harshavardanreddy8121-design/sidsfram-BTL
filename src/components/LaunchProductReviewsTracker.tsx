import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Download,
  FlaskConical,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { exportRowsToCsv } from '../lib/exportUtils';
import { DEFAULT_LAUNCH_PRODUCTS, saveLaunchCatalogConfigFs } from '../lib/firestoreStore';
import { VoiceMicButton, VoiceTextField } from './VoiceInputTools';
import {
  BtlEvent,
  DbUser,
  LaunchCatalogConfig,
  LaunchProductCatalogItem,
  LaunchProductReviewItem,
} from '../types';

interface LaunchProductReviewsTrackerProps {
  currentUser: DbUser;
  reviews: LaunchProductReviewItem[];
  launchCatalogConfig: LaunchCatalogConfig;
  events: BtlEvent[];
  onCatalogSaved?: () => void;
}

interface ProductScorecardRow {
  productName: string;
  category: string;
  samplesGiven: number;
  reviewCount: number;
  avgRating: number;
  willBuyCount: number;
  maybeCount: number;
  notInterestedCount: number;
  willBuyPct: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  priceWorthPct: number;
  avgExpectedPriceInr: number | null;
  verdict: 'Launch Ready' | 'Promising — Refine' | 'Needs Rework' | 'Collecting Data';
}

export const LaunchProductReviewsTracker: React.FC<LaunchProductReviewsTrackerProps> = ({
  currentUser,
  reviews,
  launchCatalogConfig,
  events,
  onCatalogSaved,
}) => {
  const [selectedProduct, setSelectedProduct] = useState<string>('ALL');
  const [sentimentFilter, setSentimentFilter] = useState<'ALL' | 'Positive' | 'Neutral' | 'Negative'>('ALL');
  const [intentFilter, setIntentFilter] = useState<'ALL' | 'Will Buy' | 'Maybe' | 'Not Interested'>('ALL');
  const [roleFilter, setRoleFilter] = useState<'ALL' | 'Intern' | 'Full-Timer'>('ALL');
  const [searchTerm, setSearchTerm] = useState('');

  const [showSkuManager, setShowSkuManager] = useState(false);
  const [newSkuName, setNewSkuName] = useState('');
  const [newSkuCategory, setNewSkuCategory] = useState('Upcoming Launch');
  const [newSkuWindow, setNewSkuWindow] = useState('Pre-Launch Trial');
  const [newSkuPrice, setNewSkuPrice] = useState('');
  const [savingCatalog, setSavingCatalog] = useState(false);
  const [catalogMsg, setCatalogMsg] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const catalogProducts: LaunchProductCatalogItem[] = useMemo(() => {
    return Array.isArray(launchCatalogConfig?.products) && launchCatalogConfig.products.length > 0
      ? launchCatalogConfig.products
      : DEFAULT_LAUNCH_PRODUCTS;
  }, [launchCatalogConfig]);

  const productOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of catalogProducts) names.add(p.name);
    for (const r of reviews) {
      if (r.productName) names.add(r.productName);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [catalogProducts, reviews]);

  const filteredReviews = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return reviews.filter((r) => {
      if (selectedProduct !== 'ALL' && r.productName !== selectedProduct) return false;
      if (sentimentFilter !== 'ALL' && r.sentiment !== sentimentFilter) return false;
      if (intentFilter !== 'ALL' && r.purchaseIntent !== intentFilter) return false;
      if (roleFilter !== 'ALL' && r.recordedByRole !== roleFilter) return false;
      if (q) {
        const haystack = [
          r.productName,
          r.productCategory,
          r.batchCode,
          r.reviewText,
          r.customerName,
          r.eventName,
          r.location,
          r.recordedByName,
          r.reviewCode,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [reviews, selectedProduct, sentimentFilter, intentFilter, roleFilter, searchTerm]);

  const summary = useMemo(() => {
    const totalSamples = filteredReviews.reduce((s, r) => s + Math.max(1, Number(r.samplesGiven || 1)), 0);
    const totalReviews = filteredReviews.length;
    const internReviews = filteredReviews.filter((r) => r.recordedByRole === 'Intern').length;
    const execReviews = totalReviews - internReviews;
    const avgTasteRating =
      totalReviews > 0
        ? Number((filteredReviews.reduce((s, r) => s + Number(r.tasteRating || 0), 0) / totalReviews).toFixed(1))
        : 0;
    const positiveCount = filteredReviews.filter((r) => r.sentiment === 'Positive').length;
    const positivePct = totalReviews > 0 ? Math.round((positiveCount / totalReviews) * 100) : 0;
    const willBuyCount = filteredReviews.filter((r) => r.purchaseIntent === 'Will Buy').length;
    const maybeCount = filteredReviews.filter((r) => r.purchaseIntent === 'Maybe').length;
    const willBuyPct = totalReviews > 0 ? Math.round((willBuyCount / totalReviews) * 100) : 0;
    const priceRated = filteredReviews.filter((r) => Boolean(r.priceFeedback));
    const priceWorthCount = priceRated.filter(
      (r) => r.priceFeedback === 'Worth It' || r.priceFeedback === 'Value Deal'
    ).length;
    const priceWorthPct = priceRated.length > 0 ? Math.round((priceWorthCount / priceRated.length) * 100) : 0;
    const uniqueEventsCount = new Set(filteredReviews.map((r) => r.eventId).filter(Boolean)).size;

    return {
      totalSamples,
      totalReviews,
      internReviews,
      execReviews,
      avgTasteRating,
      positivePct,
      willBuyCount,
      maybeCount,
      willBuyPct,
      priceWorthPct,
      uniqueEventsCount,
    };
  }, [filteredReviews]);

  const productScorecard: ProductScorecardRow[] = useMemo(() => {
    const byProd = new Map<string, LaunchProductReviewItem[]>();
    for (const r of reviews) {
      const key = r.productName || 'New Launch Product';
      const arr = byProd.get(key) || [];
      arr.push(r);
      byProd.set(key, arr);
    }

    const rows: ProductScorecardRow[] = [];
    for (const [productName, list] of byProd.entries()) {
      const samplesGiven = list.reduce((s, r) => s + Math.max(1, Number(r.samplesGiven || 1)), 0);
      const reviewCount = list.length;
      const avgRating =
        reviewCount > 0
          ? Number((list.reduce((s, r) => s + Number(r.tasteRating || 0), 0) / reviewCount).toFixed(1))
          : 0;
      const willBuyCount = list.filter((r) => r.purchaseIntent === 'Will Buy').length;
      const maybeCount = list.filter((r) => r.purchaseIntent === 'Maybe').length;
      const notInterestedCount = list.filter((r) => r.purchaseIntent === 'Not Interested').length;
      const willBuyPct = reviewCount > 0 ? Math.round((willBuyCount / reviewCount) * 100) : 0;
      const positiveCount = list.filter((r) => r.sentiment === 'Positive').length;
      const neutralCount = list.filter((r) => r.sentiment === 'Neutral').length;
      const negativeCount = list.filter((r) => r.sentiment === 'Negative').length;
      const priceRated = list.filter((r) => Boolean(r.priceFeedback));
      const priceWorthPct =
        priceRated.length > 0
          ? Math.round(
              (priceRated.filter((r) => r.priceFeedback === 'Worth It' || r.priceFeedback === 'Value Deal').length /
                priceRated.length) *
                100
            )
          : 0;
      const expectedPrices = list
        .map((r) => r.expectedPriceInr)
        .filter((v): v is number => typeof v === 'number' && v > 0);
      const avgExpectedPriceInr =
        expectedPrices.length > 0
          ? Math.round(expectedPrices.reduce((s, v) => s + v, 0) / expectedPrices.length)
          : null;

      let verdict: ProductScorecardRow['verdict'] = 'Collecting Data';
      if (reviewCount >= 3) {
        if (avgRating >= 4.0 && willBuyPct >= 55) verdict = 'Launch Ready';
        else if (avgRating >= 3.2) verdict = 'Promising — Refine';
        else verdict = 'Needs Rework';
      }

      const matchedCat =
        list[0]?.productCategory ||
        catalogProducts.find((c) => c.name === productName)?.category ||
        'Upcoming Launch';

      rows.push({
        productName,
        category: matchedCat,
        samplesGiven,
        reviewCount,
        avgRating,
        willBuyCount,
        maybeCount,
        notInterestedCount,
        willBuyPct,
        positiveCount,
        neutralCount,
        negativeCount,
        priceWorthPct,
        avgExpectedPriceInr,
        verdict,
      });
    }

    return rows.sort((a, b) => b.samplesGiven - a.samplesGiven || b.avgRating - a.avgRating);
  }, [reviews, catalogProducts]);

  const handleAddSku = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newSkuName.trim();
    if (!cleanName) return;
    setSavingCatalog(true);
    setCatalogMsg(null);
    setCatalogError(null);
    try {
      const nextItem: LaunchProductCatalogItem = {
        id: `launch_${Date.now()}`,
        name: cleanName,
        category: newSkuCategory.trim() || 'Upcoming Launch',
        targetLaunchWindow: newSkuWindow.trim() || 'Pre-Launch Trial',
        targetPriceInr: newSkuPrice ? Math.round(Number(newSkuPrice)) : null,
        isActive: true,
      };
      await saveLaunchCatalogConfigFs(currentUser, [nextItem, ...catalogProducts]);
      setNewSkuName('');
      setNewSkuPrice('');
      setCatalogMsg(`Published "${cleanName}" to Intern & Executive taste-sampling forms.`);
      onCatalogSaved?.();
    } catch (err: any) {
      setCatalogError(err?.message || 'Unable to save upcoming launch SKU.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleToggleSkuActive = async (skuId: string) => {
    setSavingCatalog(true);
    setCatalogMsg(null);
    setCatalogError(null);
    try {
      const updated = catalogProducts.map((p) =>
        p.id === skuId ? { ...p, isActive: p.isActive === false } : p
      );
      await saveLaunchCatalogConfigFs(currentUser, updated);
      setCatalogMsg('Updated upcoming product tasting roster for field teams.');
      onCatalogSaved?.();
    } catch (err: any) {
      setCatalogError(err?.message || 'Unable to update SKU status.');
    } finally {
      setSavingCatalog(false);
    }
  };

  const handleExportCsv = () => {
    const rows = filteredReviews.map((r) => ({
      'Review Code': r.reviewCode,
      Date: r.reviewDate,
      Product: r.productName,
      Category: r.productCategory || 'Upcoming Launch',
      Batch: r.batchCode || '',
      'Samples Given': r.samplesGiven,
      'Taste Rating (/5)': r.tasteRating,
      'Purchase Intent': r.purchaseIntent,
      'Price Feedback': r.priceFeedback || '',
      'Expected Price (INR)': r.expectedPriceInr ?? '',
      Sentiment: r.sentiment,
      'Customer Name': r.customerName || 'Anonymous',
      'Customer Review': r.reviewText,
      Event: r.eventName || r.eventId,
      Location: r.location,
      'Logged By': r.recordedByName,
      Role: r.recordedByRole === 'Full-Timer' ? 'Executive' : 'Intern',
    }));
    exportRowsToCsv('sids-farm-new-launch-product-reviews.csv', rows);
  };

  const eventLookup = useMemo(() => new Map(events.map((e) => [e.id, e])), [events]);

  return (
    <div className="space-y-6 text-xs">
      {/* Header & Controls Card */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#D7E2D8] dark:border-[#1F3528]">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399]">
              <FlaskConical className="w-4 h-4" />
              <span>Pre-Launch R&amp;D &amp; Market Validation</span>
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#0C1C12] dark:text-[#ECFDF4] mt-0.5">
              New Product Launch Tasting &amp; Consumer Review Tracker
            </h2>
            <p className="text-xs text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Track live taste-sampling volumes, star ratings, pricing reactions, and customer product reviews collected by Interns and Marketing Executives before commercial launch.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSkuManager((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0D6E47] dark:border-[#34D399] text-[#0D6E47] dark:text-[#34D399] bg-[#F0F7F2] dark:bg-[#13291E] font-semibold cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{showSkuManager ? 'Hide Launch SKUs' : `Manage Upcoming SKUs (${catalogProducts.length})`}</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredReviews.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0D6E47] hover:bg-[#095436] dark:bg-[#10B981] dark:text-[#04120B] text-white font-semibold cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export Reviews CSV</span>
            </button>
          </div>
        </div>

        {/* Upcoming Product Catalog Manager */}
        {showSkuManager && (
          <div className="p-4 rounded-xl border border-[#BBF7D0] dark:border-[#1F3D2C] bg-[#F8FCF9] dark:bg-[#122219] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  Upcoming Launch Product Test Roster
                </h3>
                <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                  Active products appear immediately in Intern &amp; Executive tasting forms across all BTL events.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSkuManager(false)}
                className="p-1 text-[#425B4B] dark:text-[#A6C0B0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {catalogMsg && (
              <div className="p-2.5 rounded-lg border border-[#BBF7D0] bg-[#ECFDF5] text-[#065F46] text-[11px] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>{catalogMsg}</span>
              </div>
            )}
            {catalogError && (
              <div className="p-2.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] text-[11px]">
                {catalogError}
              </div>
            )}

            <form onSubmit={handleAddSku} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
              <VoiceTextField
                required
                wrapperClassName="lg:col-span-2"
                value={newSkuName}
                onValueChange={setNewSkuName}
                placeholder="Upcoming Product Name *"
                className="px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
              />
              <VoiceTextField
                value={newSkuCategory}
                onValueChange={setNewSkuCategory}
                placeholder="Category (e.g., Cultured Ghee)"
                className="px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
              />
              <VoiceTextField
                value={newSkuWindow}
                onValueChange={setNewSkuWindow}
                placeholder="Window (e.g., Next Month)"
                className="px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] text-[#0C1C12] dark:text-[#ECFDF4]"
              />
              <div className="flex gap-2">
                <input
                  type="number"
                  min={0}
                  value={newSkuPrice}
                  onChange={(e) => setNewSkuPrice(e.target.value)}
                  placeholder="MRP ₹"
                  className="w-24 px-2.5 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#223A2C] bg-white dark:bg-[#0F1C15] font-mono text-[#0C1C12] dark:text-[#ECFDF4]"
                />
                <button
                  type="submit"
                  disabled={savingCatalog || !newSkuName.trim()}
                  className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#0D6E47] hover:bg-[#095436] text-white font-semibold disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add SKU</span>
                </button>
              </div>
            </form>

            <div className="flex flex-wrap gap-2">
              {catalogProducts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={savingCatalog}
                  onClick={() => handleToggleSkuActive(p.id)}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border text-[11px] font-medium cursor-pointer transition-colors ${
                    p.isActive !== false
                      ? 'bg-white dark:bg-[#0F1C15] border-[#0D6E47] text-[#0C1C12] dark:text-[#ECFDF4]'
                      : 'bg-[#F3F4F6] dark:bg-[#1B2A21] border-[#D1D5DB] dark:border-[#2A3F32] text-[#6B7280] line-through'
                  }`}
                >
                  <span>{p.name}</span>
                  <span className="text-[10px] font-mono text-[#0D6E47] dark:text-[#34D399]">
                    {p.isActive !== false ? 'Active' : 'Paused'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="flex items-center gap-1.5 lg:col-span-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#617869] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                data-has-voice="true"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search product review, keyword, event, intern or customer..."
                className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4]"
              />
            </div>
            <VoiceMicButton
              value={searchTerm}
              onValueChange={setSearchTerm}
              mode="search"
              ariaLabel="Voice search product reviews"
            />
          </div>
          <select
            value={selectedProduct}
            onChange={(e) => setSelectedProduct(e.target.value)}
            className="px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4]"
          >
            <option value="ALL">All Upcoming Products</option>
            {productOptions.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={intentFilter}
            onChange={(e) => setIntentFilter(e.target.value as any)}
            className="px-3 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4]"
          >
            <option value="ALL">All Purchase Intents</option>
            <option value="Will Buy">Will Buy</option>
            <option value="Maybe">Maybe</option>
            <option value="Not Interested">Not Interested</option>
          </select>
          <div className="flex gap-2">
            <select
              value={sentimentFilter}
              onChange={(e) => setSentimentFilter(e.target.value as any)}
              className="flex-1 px-2.5 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4]"
            >
              <option value="ALL">All Sentiments</option>
              <option value="Positive">Positive</option>
              <option value="Neutral">Neutral</option>
              <option value="Negative">Negative</option>
            </select>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as any)}
              className="flex-1 px-2.5 py-2 rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] bg-white dark:bg-[#15261D] text-[#0C1C12] dark:text-[#ECFDF4]"
            >
              <option value="ALL">All Roles</option>
              <option value="Intern">Intern</option>
              <option value="Full-Timer">Executive</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
            Total Taste Samples Given
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
            {summary.totalSamples.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-[11px] text-[#617869] dark:text-[#7C9887]">
            Across {summary.uniqueEventsCount} activation event{summary.uniqueEventsCount === 1 ? '' : 's'}
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
            Verified Product Reviews
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0C1C12] dark:text-[#ECFDF4]">
            {summary.totalReviews.toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-[11px] text-[#617869] dark:text-[#7C9887]">
            {summary.internReviews} by Interns · {summary.execReviews} by Executives
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
            Average Taste Rating
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#D97706] flex items-center gap-1.5">
            <span>{summary.avgTasteRating ? `${summary.avgTasteRating} / 5` : '—'}</span>
            {summary.avgTasteRating > 0 && <Star className="w-5 h-5 fill-[#F59E0B] text-[#F59E0B]" />}
          </div>
          <div className="mt-1 text-[11px] text-[#617869] dark:text-[#7C9887]">
            {summary.positivePct}% positive consumer sentiment
          </div>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-4">
          <div className="text-[11px] font-medium text-[#425B4B] dark:text-[#A6C0B0]">
            Purchase Intent &amp; Value
          </div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399]">
            {summary.willBuyPct}% Will Buy
          </div>
          <div className="mt-1 text-[11px] text-[#617869] dark:text-[#7C9887]">
            {summary.maybeCount} Maybe · {summary.priceWorthPct}% rate price Worth It
          </div>
        </div>
      </div>

      {/* Product-by-Product Scorecard + Comparison Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                Launch Readiness Scorecard by Upcoming Product ({productScorecard.length})
              </h3>
              <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">
                Click any product row to filter the customer review feed below.
              </p>
            </div>
            {selectedProduct !== 'ALL' && (
              <button
                type="button"
                onClick={() => setSelectedProduct('ALL')}
                className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
              >
                Show All SKUs
              </button>
            )}
          </div>

          {productScorecard.length === 0 ? (
            <div className="p-8 text-center text-[#617869] dark:text-[#7C9887]">
              No new-product tasting reviews have been submitted yet. Interns and Executives can log taste samples &amp; reviews from their dashboards.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-[#F8FAF8] dark:bg-[#122219] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Upcoming Product</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Samples</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Reviews</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Taste ★</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Will Buy %</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Price Fair %</th>
                    <th className="py-2.5 px-4 font-semibold">Verdict</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124]">
                  {productScorecard.map((row) => {
                    const isSelected = selectedProduct === row.productName;
                    return (
                      <tr
                        key={row.productName}
                        onClick={() =>
                          setSelectedProduct((prev) => (prev === row.productName ? 'ALL' : row.productName))
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#F0FDF4] dark:bg-[#13291E]'
                            : 'hover:bg-[#FAFDFB] dark:hover:bg-[#122219]'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                            {row.productName}
                          </div>
                          <div className="text-[11px] text-[#617869] dark:text-[#7C9887]">
                            {row.category}
                            {row.avgExpectedPriceInr ? ` · Avg fair price ₹${row.avgExpectedPriceInr}` : ''}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                          {row.samplesGiven}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                          {row.reviewCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#D97706]">
                          {row.avgRating}/5
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0D6E47] dark:text-[#34D399]">
                          {row.willBuyPct}%
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#425B4B] dark:text-[#A6C0B0]">
                          {row.priceWorthPct}%
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap ${
                              row.verdict === 'Launch Ready'
                                ? 'bg-[#DCFCE7] text-[#166534] dark:bg-[#10261A] dark:text-[#34D399]'
                                : row.verdict === 'Promising — Refine'
                                  ? 'bg-[#FEF3C7] text-[#92400E] dark:bg-[#231C0F] dark:text-[#FBBF24]'
                                  : row.verdict === 'Needs Rework'
                                    ? 'bg-[#FEE2E2] text-[#991B1B] dark:bg-[#241215] dark:text-[#FCA5A5]'
                                    : 'bg-[#F3F4F6] text-[#374151] dark:bg-[#1F2937] dark:text-[#D1D5DB]'
                            }`}
                          >
                            {row.verdict}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Chart */}
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 flex flex-col justify-between space-y-3">
          <div>
            <h3 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4] flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
              <span>Samples vs Will-Buy Intent</span>
            </h3>
            <p className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0] mt-0.5">
              Compare pre-launch SKU tasting volume and buyer conversion readiness.
            </p>
          </div>
          {productScorecard.length === 0 ? (
            <div className="h-56 border border-dashed border-[#D7E2D8] dark:border-[#1F3528] rounded-xl flex items-center justify-center text-[#617869] dark:text-[#7C9887]">
              No tasting data available yet.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={productScorecard.slice(0, 6)} layout="vertical" margin={{ left: 6, right: 12 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2EAE3" />
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#526658' }} />
                  <YAxis
                    type="category"
                    dataKey="productName"
                    width={110}
                    tick={{ fontSize: 10, fill: '#0C1C12' }}
                  />
                  <Tooltip />
                  <Bar dataKey="samplesGiven" name="Samples Tasted" fill="#0D6E47" radius={[0, 4, 4, 0]} />
                  <Bar dataKey="willBuyCount" name="Will Buy Votes" fill="#F59E0B" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Verbatim Customer Reviews Feed */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
            <h3 className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Consumer Tasting Feedback &amp; Reviews ({filteredReviews.length})
            </h3>
          </div>
          {(selectedProduct !== 'ALL' ||
            sentimentFilter !== 'ALL' ||
            intentFilter !== 'ALL' ||
            roleFilter !== 'ALL' ||
            searchTerm.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setSelectedProduct('ALL');
                setSentimentFilter('ALL');
                setIntentFilter('ALL');
                setRoleFilter('ALL');
                setSearchTerm('');
              }}
              className="text-[11px] font-semibold text-[#0D6E47] dark:text-[#34D399] hover:underline cursor-pointer"
            >
              Reset All Filters
            </button>
          )}
        </div>

        {filteredReviews.length === 0 ? (
          <div className="p-8 text-center text-[#617869] dark:text-[#7C9887]">
            No product tasting reviews match the current filters.
          </div>
        ) : (
          <div className="divide-y divide-[#E2EAE3] dark:divide-[#1B3124]">
            {filteredReviews.map((rev) => {
              const ev = eventLookup.get(rev.eventId);
              return (
                <div
                  key={rev.id}
                  className="p-4 sm:p-5 hover:bg-[#FAFDFB] dark:hover:bg-[#122219] space-y-2 transition-colors"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#0D6E47] dark:text-[#34D399]">
                        {rev.reviewCode}
                      </span>
                      <span className="font-display text-sm font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                        {rev.productName}
                      </span>
                      {rev.batchCode && (
                        <span className="px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] text-[10px] font-mono text-[#425B4B] dark:text-[#A6C0B0]">
                          {rev.batchCode}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-[#F0F7F2] dark:bg-[#13291E] text-[10px] font-mono font-semibold text-[#0D6E47] dark:text-[#34D399]">
                        {rev.samplesGiven} taste sample{rev.samplesGiven === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`w-3.5 h-3.5 ${
                              star <= rev.tasteRating
                                ? 'fill-[#F59E0B] text-[#F59E0B]'
                                : 'text-[#CBD5E1] dark:text-[#334155]'
                            }`}
                          />
                        ))}
                        <span className="ml-1 font-mono font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                          {rev.tasteRating}/5
                        </span>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                          rev.purchaseIntent === 'Will Buy'
                            ? 'bg-[#DCFCE7] text-[#166534] dark:bg-[#10261A] dark:text-[#34D399]'
                            : rev.purchaseIntent === 'Not Interested'
                              ? 'bg-[#FEE2E2] text-[#991B1B] dark:bg-[#241215] dark:text-[#FCA5A5]'
                              : 'bg-[#FEF3C7] text-[#92400E] dark:bg-[#231C0F] dark:text-[#FBBF24]'
                        }`}
                      >
                        {rev.purchaseIntent}
                      </span>

                      {rev.priceFeedback && (
                        <span className="px-2 py-0.5 rounded-md border border-[#D7E2D8] dark:border-[#1F3528] text-[10px] text-[#425B4B] dark:text-[#A6C0B0]">
                          {rev.priceFeedback}
                          {rev.expectedPriceInr ? ` (₹${rev.expectedPriceInr})` : ''}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-[#0C1C12] dark:text-[#ECFDF4] leading-relaxed">
                    &ldquo;{rev.reviewText}&rdquo;
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#617869] dark:text-[#7C9887]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>
                        Customer:{' '}
                        <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">
                          {rev.customerName || 'Taster'}
                        </strong>
                        {rev.mobileMasked ? ` (${rev.mobileMasked})` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {ev?.name || rev.eventName || 'Event'} ({rev.location || ev?.location || 'Hyderabad'})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Logged by{' '}
                        <strong className="text-[#0C1C12] dark:text-[#ECFDF4]">
                          {rev.recordedByName}
                        </strong>{' '}
                        ({rev.recordedByRole === 'Full-Timer' ? 'Executive' : 'Intern'})
                      </span>
                    </div>
                    <span className="font-mono tabular-nums">{rev.reviewDate}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
