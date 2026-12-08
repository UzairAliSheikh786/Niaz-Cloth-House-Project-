import React from 'react';
import type { PageRoute } from '../context/NavigationContext';

const BreadcrumbSkeletonStrip: React.FC<{ itemsCount?: number }> = ({ itemsCount = 3 }) => (
  <div className="border-b border-white/10 bg-[#0B0B0F]" aria-hidden="true">
    <div className="w-full py-3 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto min-w-0">
      <div className="flex items-center flex-wrap gap-2 h-4 animate-pulse">
        <div className="h-3 w-12 rounded-xs bg-[#1C1C24]" />
        {Array.from({ length: Math.max(1, itemsCount - 1) }).map((_, idx) => (
          <React.Fragment key={idx}>
            <span className="text-[#D4AF37]/40 text-[10px]">›</span>
            <div
              className={`h-3 rounded-xs ${
                idx === itemsCount - 2 ? 'w-28 sm:w-40 bg-[#D4AF37]/25' : 'w-20 bg-[#1C1C24]'
              }`}
            />
          </React.Fragment>
        ))}
      </div>
    </div>
  </div>
);

export const ProductCardSkeleton: React.FC = () => (
  <div
    className="flex flex-col w-full min-w-0 max-w-full overflow-hidden h-full animate-pulse"
    aria-hidden="true"
  >
    <div className="relative aspect-[3/4] w-full overflow-hidden rounded-md bg-[#121216] border border-white/10">
      <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-nch-shimmer" />
    </div>

    <div className="pt-3 flex flex-col flex-grow justify-between min-w-0 w-full">
      <div className="min-w-0 w-full">
        <div className="space-y-1.5 min-h-[2.4em]">
          <div className="h-3.5 w-11/12 rounded-xs bg-[#1C1C24]" />
          <div className="h-3.5 w-2/3 rounded-xs bg-[#1C1C24]" />
        </div>

        <div className="mt-1.5 flex items-baseline gap-2">
          <div className="h-3.5 w-20 rounded-xs bg-[#D4AF37]/25" />
          <div className="h-3 w-14 rounded-xs bg-[#1C1C24]" />
        </div>
      </div>

      <div className="mt-2.5 w-full h-[36px] rounded-xs border border-white/10 bg-[#0E0E13]" />
    </div>
  </div>
);

export const ShopGridSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="Loading fabric catalog"
    className="w-full bg-[#060608] text-[#F7F4EE] min-h-screen pb-16 overflow-x-clip"
  >
    <span className="sr-only">Loading fabric catalog...</span>
    <BreadcrumbSkeletonStrip itemsCount={3} />

    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-6 sm:pt-9 min-w-0">
      <div className="text-center mb-5 sm:mb-7 pb-5 sm:pb-6 border-b border-white/10 px-1 sm:px-2 animate-pulse">
        <div className="h-7 sm:h-9 md:h-10 w-56 sm:w-80 mx-auto rounded-xs bg-[#D4AF37]/20 mb-2.5" />
        <div className="h-3.5 w-48 sm:w-64 mx-auto rounded-xs bg-[#1C1C24] mb-4" />

        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 max-w-full">
          {[96, 112, 124, 108, 92, 98, 68, 56].map((width, idx) => (
            <div
              key={idx}
              style={{ width: `${width}px` }}
              className={`h-7 border ${
                idx === 0 ? 'bg-[#D4AF37]/25 border-[#D4AF37]/50' : 'bg-[#0E0E13] border-white/10'
              }`}
            />
          ))}
        </div>
      </div>

      <div className="flex items-start gap-8 min-w-0">
        <aside className="hidden lg:block w-64 shrink-0 space-y-6 pr-4 min-w-0 animate-pulse" aria-hidden="true">
          {[3, 3, 5, 4].map((rows, sectionIdx) => (
            <div key={sectionIdx} className="border-b border-white/10 pb-5 space-y-3">
              <div className="h-3.5 w-28 rounded-xs bg-[#D4AF37]/25" />
              <div className="space-y-2.5">
                {Array.from({ length: rows }).map((_, rowIdx) => (
                  <div key={rowIdx} className="flex items-center gap-2.5">
                    <div className="w-3.5 h-3.5 rounded-full bg-[#1C1C24] shrink-0" />
                    <div className="h-3 rounded-xs bg-[#1C1C24]" style={{ width: `${55 + ((rowIdx * 13) % 35)}%` }} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </aside>

        <div className="flex-1 min-w-0">
          <div className="grid gap-4 sm:gap-5 lg:gap-6 grid-cols-1 min-[340px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 min-w-0">
            {Array.from({ length: 8 }).map((_, i) => (
              <ProductCardSkeleton key={i} />
            ))}
          </div>
        </div>
      </div>
    </div>
  </div>
);

export const ProductDetailSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="Loading fabric details"
    className="w-full bg-[#060608] text-[#F7F4EE] pb-16"
  >
    <span className="sr-only">Loading fabric details...</span>
    <BreadcrumbSkeletonStrip itemsCount={4} />

    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 animate-pulse">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
        <div className="lg:col-span-7 space-y-4">
          <div className="aspect-[3/4] w-full bg-[#121216] border border-white/10" />
          <div className="flex items-center gap-2.5 sm:gap-3 overflow-hidden pb-1">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="aspect-[4/3] w-20 sm:w-24 shrink-0 bg-[#121216] border border-white/10" />
            ))}
          </div>
        </div>
        <div className="lg:col-span-5 space-y-6">
          <div className="h-8 w-11/12 rounded-xs bg-[#1C1C24]" />
          <div className="h-8 w-36 rounded-xs bg-[#D4AF37]/25" />
          <div className="h-28 w-full bg-[#0E0E13] border border-white/10" />
          <div className="h-12 w-full bg-[#D4AF37]/20" />
        </div>
      </div>
    </div>
  </div>
);

export const EditorialPageSkeleton: React.FC = () => (
  <div
    role="status"
    aria-label="Loading page"
    className="w-full bg-[#060608] text-[#F7F4EE] min-h-[75vh] pb-16"
  >
    <span className="sr-only">Loading page...</span>
    <BreadcrumbSkeletonStrip itemsCount={2} />

    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 animate-pulse space-y-8">
      <div className="border-b border-white/10 pb-6 space-y-3">
        <div className="h-3 w-32 rounded-xs bg-[#D4AF37]/25" />
        <div className="h-8 sm:h-10 w-64 sm:w-96 rounded-xs bg-[#1C1C24]" />
        <div className="h-4 w-full max-w-xl rounded-xs bg-[#1C1C24]" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-7 h-72 sm:h-96 bg-[#0E0E13] border border-white/10" />
        <div className="lg:col-span-5 space-y-4">
          <div className="h-32 bg-[#0E0E13] border border-white/10" />
          <div className="h-40 bg-[#0E0E13] border border-white/10" />
        </div>
      </div>
    </div>
  </div>
);

export const RouteLoadingFallback: React.FC<{ currentPage: PageRoute }> = ({ currentPage }) => {
  if (currentPage === 'product-detail') {
    return <ProductDetailSkeleton />;
  }

  if (
    currentPage === 'shop' ||
    currentPage === 'men-summer' ||
    currentPage === 'men-winter' ||
    currentPage === 'women-summer' ||
    currentPage === 'women-winter'
  ) {
    return <ShopGridSkeleton />;
  }

  return <EditorialPageSkeleton />;
};
