import React from 'react';
import type { Product } from '../../types';

export type ProductSpecTab = 'care' | 'guide' | 'heritage' | 'reviews';

interface ProductSpecsTableProps {
  product: Product;
  activeTab: ProductSpecTab;
}

export const ProductSpecsTable: React.FC<ProductSpecsTableProps> = ({ product, activeTab }) => {
  if (activeTab === 'care') {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-w-4xl">
        <div className="p-5 bg-[#0E0E13] border border-white/10">
          <h3 className="font-serif text-sm font-bold text-[#F7F4EE]">Washing Instructions</h3>
          <p className="text-xs text-[#B8B0A2] mt-1.5 leading-relaxed">{product.care.washing}</p>
        </div>

        <div className="p-5 bg-[#0E0E13] border border-white/10">
          <h3 className="font-serif text-sm font-bold text-[#F7F4EE]">Shrinkage Allowance</h3>
          <p className="text-xs text-[#B8B0A2] mt-1.5 leading-relaxed">{product.care.shrinkage}</p>
        </div>

        <div className="p-5 bg-[#0E0E13] border border-white/10">
          <h3 className="font-serif text-sm font-bold text-[#F7F4EE]">Ironing &amp; Press Guidelines</h3>
          <p className="text-xs text-[#B8B0A2] mt-1.5 leading-relaxed">{product.care.ironing}</p>
        </div>

        <div className="p-5 bg-[#0E0E13] border border-white/10">
          <h3 className="font-serif text-sm font-bold text-[#F7F4EE]">Long-Term Preservation</h3>
          <p className="text-xs text-[#B8B0A2] mt-1.5 leading-relaxed">{product.care.preservation}</p>
        </div>
      </div>
    );
  }

  if (activeTab === 'guide') {
    return (
      <div className="max-w-3xl space-y-4 text-xs text-[#B8B0A2] leading-relaxed">
        <div className="p-6 bg-[#0E0E13] border border-white/10 space-y-3">
          <h3 className="font-serif text-base font-bold text-[#F7F4EE]">
            Fabric Cut &amp; Yardage Guide for Unstitched Suiting
          </h3>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 py-2 border-y border-white/10">
            <div>
              <dt className="text-[10px] uppercase tracking-wider text-[#8C8478] font-semibold">Standard Cut Length</dt>
              <dd className="font-mono text-xs font-semibold text-[#F7F4EE] mt-0.5">{product.cutDetails.length}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wider text-[#8C8478] font-semibold">Bolt Width (Arz)</dt>
              <dd className="font-mono text-xs font-semibold text-[#F7F4EE] mt-0.5">{product.cutDetails.width}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wider text-[#8C8478] font-semibold">Primary Textile</dt>
              <dd className="text-xs font-semibold text-[#F7F4EE] mt-0.5">{product.fabric}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wider text-[#8C8478] font-semibold">Weave &amp; Weight</dt>
              <dd className="text-xs font-semibold text-[#F7F4EE] mt-0.5">
                {product.weaveType || product.fabric} · {product.fabricWeight || 'Standard Grade'}
              </dd>
            </div>
          </dl>
          <p>
            Niaz unstitched men&apos;s fabrics are supplied in generous 4.5-meter lengths on double width (54&quot;), providing ample yardage for a full-cut Shalwar Kameez including collar, cuffs, placket facings, and matching trouser.
          </p>
          <p>
            Ladies&apos; 3-piece ensembles include 3.0m–3.2m shirt cuts along with matched dupatta and trouser lengths to allow A-line, straight, or kalidar tailoring without piecing.
          </p>
          <p className="text-[#D4AF37] font-semibold pt-1">
            * Niaz Cloth House provides authentic unstitched cuts and seasonal ensembles directly from Shop # 166-C, Paris Bazaar, Rawalpindi.
          </p>
        </div>
      </div>
    );
  }

  if (activeTab === 'heritage') {
    return (
      <div className="max-w-3xl space-y-4 text-xs text-[#B8B0A2] leading-relaxed">
        <div className="p-6 bg-[#0E0E13] border border-white/10 space-y-2.5">
          <h3 className="font-serif text-base font-bold text-[#F7F4EE]">Archival Provenance (Est. 1970)</h3>
          <p>{product.heritageNotes}</p>
          <p>
            Founded in 1970 by Haji Sh. Niaz Ahmed and stewarded today by his sons with the shop name unchanged, our pledge remains unaltered: authentic unstitched textiles, honest yardage, and courteous family-run service at Paris Bazaar, Moti Bazar, Rawalpindi.
          </p>
        </div>
      </div>
    );
  }

  return null;
};
