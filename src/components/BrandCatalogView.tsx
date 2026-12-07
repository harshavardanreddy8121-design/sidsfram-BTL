import React, { useState } from 'react';
import { Award, CheckCircle2, ExternalLink, MapPin, ShieldCheck, Truck } from 'lucide-react';
import {
  SIDS_FARM_COMPANY,
  SIDS_FARM_PRODUCTS,
  SIDS_PRODUCT_CATEGORIES,
} from '../data/sidsFarmCatalog';

export const BrandCatalogView: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [imgBroken, setImgBroken] = useState(false);

  const filteredProducts =
    selectedCategory === 'ALL'
      ? SIDS_FARM_PRODUCTS
      : SIDS_FARM_PRODUCTS.filter((p) => p.category === selectedCategory);

  return (
    <div className="space-y-6">
      {/* Editorial Company Profile Split */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-5 relative min-h-[220px] bg-gradient-to-br from-[#EAF0EA] to-[#D7E2D8] dark:from-[#12241A] dark:to-[#0A1710] overflow-hidden">
          {!imgBroken && (
            <img
              src="/src/assets/images/dairy_showcase_still_1796401181558.jpg"
              alt="Sid's Farm fresh A2 cow milk and golden ghee on travertine stone"
              referrerPolicy="no-referrer"
              onError={() => setImgBroken(true)}
              className="w-full h-full object-cover"
            />
          )}
        </div>

        <div className="lg:col-span-7 p-5 sm:p-6 lg:p-7 flex flex-col justify-between gap-5">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/image_7cc9fec6.png"
                alt="Sid's Farm Logo"
                referrerPolicy="no-referrer"
                className="w-12 h-12 object-contain rounded-xl border border-[#D7E2D8] dark:border-[#1F3528] p-1 bg-white shrink-0"
              />
              <div>
                <h2 className="font-display text-lg sm:text-xl font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
                  {SIDS_FARM_COMPANY.legalEntity}
                </h2>
                <p className="text-xs text-[#0D6E47] dark:text-[#34D399] font-medium">
                  {SIDS_FARM_COMPANY.tagline}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#0C1C12] dark:text-[#ECFDF4] pt-1">
              <div>
                <span className="text-[#425B4B] dark:text-[#A6C0B0]">Founder &amp; CEO:</span>{' '}
                <span className="font-semibold">{SIDS_FARM_COMPANY.founder}</span>
              </div>
              <div>
                <span className="text-[#425B4B] dark:text-[#A6C0B0]">Founded:</span>{' '}
                <span className="font-mono font-semibold">{SIDS_FARM_COMPANY.foundedYear}</span>
              </div>
              <div>
                <span className="text-[#425B4B] dark:text-[#A6C0B0]">HQ:</span>{' '}
                <span className="font-semibold">{SIDS_FARM_COMPANY.headquarters}</span>
              </div>
              <a
                href={SIDS_FARM_COMPANY.website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[#0D6E47] dark:text-[#34D399] font-semibold hover:underline"
              >
                sidsfarm.com <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#D7E2D8] dark:border-[#1F3528]">
            {SIDS_FARM_COMPANY.scaleMetrics.map((m) => (
              <div key={m.label} className="pt-2">
                <div className="text-[11px] text-[#425B4B] dark:text-[#A6C0B0]">{m.label}</div>
                <div className="text-sm font-bold font-mono tabular-nums text-[#0D6E47] dark:text-[#34D399] mt-0.5 leading-snug">
                  {m.value}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Testing Standards & Market Footprint */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 sm:p-6 space-y-3.5">
          <div className="flex items-center gap-2 font-display text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            <ShieldCheck className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
            Quality &amp; Lab Testing Benchmarks (Field Reference)
          </div>
          <ul className="space-y-2.5 text-[#425B4B] dark:text-[#A6C0B0]">
            {SIDS_FARM_COMPANY.qualityStandards.map((item) => (
              <li key={item} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#10B981] shrink-0 mt-0.5" />
                <span className="leading-relaxed text-[#0C1C12] dark:text-[#ECFDF4]">{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2 font-display text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
            <MapPin className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
            Operating Hubs &amp; Distribution Channels
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3.5 bg-[#F7FAF7] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
              <div className="font-medium text-[#425B4B] dark:text-[#A6C0B0] mb-1">D2C Dairy Cities</div>
              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                {SIDS_FARM_COMPANY.operatingCities.join(' · ')}
              </div>
            </div>
            <div className="p-3.5 bg-[#F7FAF7] dark:bg-[#15261D] border border-[#D7E2D8] dark:border-[#1F3528] rounded-xl">
              <div className="font-medium text-[#425B4B] dark:text-[#A6C0B0] mb-1">Pan-India Shipping</div>
              <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                {SIDS_FARM_COMPANY.panIndiaCategories.join(' & ')}
              </div>
            </div>
          </div>
          <div className="flex items-start gap-2 p-3.5 bg-[#FFFBEB] dark:bg-[#241A08] border border-[#FDE68A] dark:border-[#92400E] rounded-xl text-[#92400E] dark:text-[#FDE68A]">
            <Truck className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Morning Cold-Chain SLA:</span> {SIDS_FARM_COMPANY.deliveryWindow}
            </div>
          </div>
          <div className="space-y-1 text-[#425B4B] dark:text-[#A6C0B0]">
            <div className="font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">Active Channels</div>
            <ul className="list-disc pl-4 space-y-1">
              {SIDS_FARM_COMPANY.salesChannels.map((ch) => (
                <li key={ch}>{ch}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Product Catalog Table */}
      <div className="bg-white dark:bg-[#0F1C15] border border-[#D7E2D8] dark:border-[#1F3528] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D7E2D8] dark:border-[#1F3528] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#0D6E47] dark:text-[#34D399]" />
            <h3 className="font-display text-base font-bold text-[#0C1C12] dark:text-[#ECFDF4]">
              Official Product Portfolio ({filteredProducts.length} SKUs)
            </h3>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SIDS_PRODUCT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[#0D6E47] dark:bg-[#10B981] text-white dark:text-[#04120B] border-[#0D6E47] dark:border-[#10B981]'
                    : 'bg-[#F7FAF7] dark:bg-[#15261D] text-[#425B4B] dark:text-[#A6C0B0] border-[#D7E2D8] dark:border-[#1F3528] hover:text-[#0C1C12] dark:hover:text-white'
                }`}
              >
                {cat === 'ALL' ? 'All Categories' : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F7FAF7] dark:bg-[#15261D] text-[#425B4B] dark:text-[#A6C0B0] border-b border-[#D7E2D8] dark:border-[#1F3528]">
              <tr>
                <th className="py-3 px-4 font-semibold">SKU Name</th>
                <th className="py-3 px-4 font-semibold">Category</th>
                <th className="py-3 px-4 font-semibold">Pack</th>
                <th className="py-3 px-4 font-semibold text-right">Official Price (INR)</th>
                <th className="py-3 px-4 font-semibold">Key Positioning &amp; Testing Claim</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D7E2D8] dark:divide-[#1F3528]">
              {filteredProducts.map((p) => (
                <tr key={p.name} className="hover:bg-[#EAF0EA]/50 dark:hover:bg-[#15261D] transition-colors">
                  <td className="py-3 px-4 font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">{p.name}</td>
                  <td className="py-3 px-4 text-[#0D6E47] dark:text-[#34D399] font-medium">{p.category}</td>
                  <td className="py-3 px-4 text-[#425B4B] dark:text-[#A6C0B0] font-mono">{p.packSize}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#0C1C12] dark:text-[#ECFDF4]">
                    INR {p.priceInr}
                  </td>
                  <td className="py-3 px-4 text-[#425B4B] dark:text-[#A6C0B0]">{p.highlight}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
