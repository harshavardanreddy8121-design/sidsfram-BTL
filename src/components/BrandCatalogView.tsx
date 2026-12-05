import React, { useState } from 'react';
import { Award, CheckCircle2, ExternalLink, MapPin, ShieldCheck, Truck } from 'lucide-react';
import {
  SIDS_FARM_COMPANY,
  SIDS_FARM_PRODUCTS,
  SIDS_PRODUCT_CATEGORIES,
} from '../data/sidsFarmCatalog';

export const BrandCatalogView: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  const filteredProducts =
    selectedCategory === 'ALL'
      ? SIDS_FARM_PRODUCTS
      : SIDS_FARM_PRODUCTS.filter((p) => p.category === selectedCategory);

  return (
    <div className="space-y-6">
      {/* Company Profile Header */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-8 space-y-3">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/image_7cc9fec6.png"
              alt="Sid's Farm Logo"
              className="w-12 h-12 object-contain rounded-lg border border-[#E2EAE3] p-1 bg-white shrink-0"
            />
            <div>
              <h2 className="text-lg font-bold text-[#111C14]">{SIDS_FARM_COMPANY.legalEntity}</h2>
              <p className="text-xs text-[#166534] font-medium">{SIDS_FARM_COMPANY.tagline}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#111C14] pt-1">
            <div>
              <span className="text-[#526658]">Founder &amp; CEO:</span>{' '}
              <span className="font-semibold">{SIDS_FARM_COMPANY.founder}</span>
            </div>
            <div>
              <span className="text-[#526658]">Founded:</span>{' '}
              <span className="font-mono font-semibold">{SIDS_FARM_COMPANY.foundedYear}</span>
            </div>
            <div>
              <span className="text-[#526658]">HQ:</span>{' '}
              <span className="font-semibold">{SIDS_FARM_COMPANY.headquarters}</span>
            </div>
            <a
              href={SIDS_FARM_COMPANY.website}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-[#166534] font-medium hover:underline"
            >
              sidsfarm.com <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>

        <div className="lg:col-span-4 grid grid-cols-2 gap-3">
          {SIDS_FARM_COMPANY.scaleMetrics.map((m) => (
            <div key={m.label} className="p-3.5 bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg">
              <div className="text-[11px] text-[#526658]">{m.label}</div>
              <div className="text-sm font-bold text-[#166534] mt-1 leading-snug">{m.value}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Testing Standards & Market Footprint */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111C14]">
            <ShieldCheck className="w-4 h-4 text-[#166534]" />
            Quality &amp; Lab Testing Benchmarks (Field Reference)
          </div>
          <ul className="space-y-2.5 text-[#526658]">
            {SIDS_FARM_COMPANY.qualityStandards.map((item) => (
              <li key={item} className="flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                <span className="leading-relaxed text-[#111C14]">{item}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-white border border-[#E2EAE3] rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#111C14]">
            <MapPin className="w-4 h-4 text-[#166534]" />
            Operating Hubs &amp; Distribution Channels
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg">
              <div className="font-medium text-[#526658] mb-1">D2C Dairy Cities</div>
              <div className="font-semibold text-[#111C14]">
                {SIDS_FARM_COMPANY.operatingCities.join(' · ')}
              </div>
            </div>
            <div className="p-3 bg-[#F8FAF8] border border-[#E2EAE3] rounded-lg">
              <div className="font-medium text-[#526658] mb-1">Pan-India Shipping</div>
              <div className="font-semibold text-[#111C14]">
                {SIDS_FARM_COMPANY.panIndiaCategories.join(' & ')}
              </div>
            </div>
          </div>
          <div className="flex items-start gap-2 p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-[#92400E]">
            <Truck className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold">Morning Cold-Chain SLA:</span> {SIDS_FARM_COMPANY.deliveryWindow}
            </div>
          </div>
          <div className="space-y-1 text-[#526658]">
            <div className="font-medium text-[#111C14]">Active Channels</div>
            <ul className="list-disc pl-4 space-y-1">
              {SIDS_FARM_COMPANY.salesChannels.map((ch) => (
                <li key={ch}>{ch}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Product Catalog Table */}
      <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2EAE3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Award className="w-4 h-4 text-[#166534]" />
            <h3 className="text-sm font-semibold text-[#111C14]">
              Official Product Portfolio ({filteredProducts.length} SKUs)
            </h3>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SIDS_PRODUCT_CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                  selectedCategory === cat
                    ? 'bg-[#166534] text-white border-[#166534]'
                    : 'bg-[#F8FAF8] text-[#526658] border-[#E2EAE3] hover:text-[#111C14]'
                }`}
              >
                {cat === 'ALL' ? 'All Categories' : cat}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F8FAF8] text-[#526658] border-b border-[#E2EAE3]">
              <tr>
                <th className="py-2.5 px-4 font-medium">SKU Name</th>
                <th className="py-2.5 px-4 font-medium">Category</th>
                <th className="py-2.5 px-4 font-medium">Pack</th>
                <th className="py-2.5 px-4 font-medium text-right">Official Price (INR)</th>
                <th className="py-2.5 px-4 font-medium">Key Positioning &amp; Testing Claim</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2EAE3]">
              {filteredProducts.map((p) => (
                <tr key={p.name} className="hover:bg-[#F8FAF8]">
                  <td className="py-2.5 px-4 font-semibold text-[#111C14]">{p.name}</td>
                  <td className="py-2.5 px-4 text-[#166534] font-medium">{p.category}</td>
                  <td className="py-2.5 px-4 text-[#526658] font-mono">{p.packSize}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-[#111C14]">
                    INR {p.priceInr}
                  </td>
                  <td className="py-2.5 px-4 text-[#526658]">{p.highlight}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
