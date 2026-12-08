import React from 'react';
import { ProductCard } from '../ProductCard';
import type { Product, ProductSummary } from '../../types';

interface RelatedProductsStripProps {
  gender: string;
  relatedProducts: ProductSummary[];
  recentlyViewed: Product[];
  currentProductId: string;
  onViewAll: () => void;
}

export const RelatedProductsStrip: React.FC<RelatedProductsStripProps> = ({
  gender,
  relatedProducts,
  recentlyViewed,
  currentProductId,
  onViewAll,
}) => {
  const recentOthers = recentlyViewed.filter((p) => p.id !== currentProductId).slice(0, 3);

  return (
    <div className="space-y-14">
      {relatedProducts.length > 0 && (
        <div className="mt-16 pt-12 border-t border-white/10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-8">
            <div>
              <h2 className="font-serif text-2xl font-bold text-[#F7F4EE]">
                Related Luxury Varieties
              </h2>
              <p className="text-xs text-[#B8B0A2] font-sans mt-0.5">
                Complementary {gender.toLowerCase()}&apos;s fabrics from our 1970 archive
              </p>
            </div>
            <button
              type="button"
              onClick={onViewAll}
              className="text-xs font-semibold text-[#D4AF37] hover:text-[#E8D5A7] hover:underline self-start sm:self-auto"
            >
              View Full Collection →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {relatedProducts.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}

      {recentOthers.length > 0 && (
        <div className="pt-10 border-t border-white/10">
          <div className="flex items-center justify-between gap-3 mb-6">
            <div>
              <h2 className="font-serif text-xl font-bold text-[#F7F4EE]">
                Recently Inspected Fabrics
              </h2>
              <p className="text-xs text-[#B8B0A2] font-sans mt-0.5">
                Continue comparing unstitched cuts from your session
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {recentOthers.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
