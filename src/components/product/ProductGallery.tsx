import React, { useState } from 'react';
import { ShieldCheck, ZoomIn, ZoomOut } from 'lucide-react';
import { OptimizedImage } from '../OptimizedImage';
import type { Product } from '../../types';

interface ProductGalleryProps {
  product: Product;
  selectedImage: string;
  selectedColor: string;
  onSelectImage: (img: string) => void;
}

export const ProductGallery: React.FC<ProductGalleryProps> = ({
  product,
  selectedImage,
  selectedColor,
  onSelectImage,
}) => {
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomOrigin, setZoomOrigin] = useState<{ x: number; y: number }>({ x: 50, y: 50 });

  return (
    <div className="lg:col-span-7 space-y-4">
      {/* Gallery Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-[0.18em] text-[#F7F4EE]">
            Fabric Presentation
          </span>
          <span className="text-[11px] text-[#D4AF37] font-medium">
            {product.gender === 'Women' ? '3-Piece Unstitched Ensemble' : "Men's Unstitched Suiting"}
          </span>
        </div>

        <span className="text-[11px] font-sans text-[#B8B0A2] hidden sm:inline">
          Paris Bazaar Studio Photography
        </span>
      </div>

      {/* Interactive 3:4 Portrait Photo Display with Weave Zoom */}
      <div
        onClick={() => setIsZoomed((prev) => !prev)}
        onMouseMove={(e) => {
          if (!isZoomed) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
          const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
          setZoomOrigin({ x, y });
        }}
        onMouseLeave={() => {
          if (isZoomed) setIsZoomed(false);
        }}
        className={`aspect-[3/4] w-full overflow-hidden bg-[#14141A] border border-white/10 relative group ${
          isZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
        }`}
      >
        <OptimizedImage
          src={selectedImage}
          alt={`${product.title} - ${product.fabric} unstitched suit fabric in ${selectedColor}`}
          width={896}
          height={1200}
          sizes="(max-width: 1024px) 100vw, 55vw"
          priority
          showPlaceholder={false}
          fallbackSrc="/images/shahi_hero_banner.jpg"
          style={
            isZoomed
              ? { transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`, transform: 'scale(2)' }
              : undefined
          }
          className={`w-full h-full object-cover object-center transition-transform ${
            isZoomed ? 'duration-150 ease-out' : 'duration-500 group-hover:scale-[1.02]'
          }`}
        />

        {product.weightGrade && (
          <div className="absolute top-4 left-4 bg-[#D4AF37] text-[#060608] text-[10px] font-sans tracking-[0.18em] uppercase px-3 py-1 font-bold pointer-events-none">
            {product.weightGrade}
          </div>
        )}

        <div className="absolute bottom-3 right-3 flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsZoomed((prev) => !prev);
            }}
            aria-label={isZoomed ? 'Exit fabric zoom' : 'Inspect fabric weave zoom'}
            className="bg-[#0B0B0F] hover:bg-[#D4AF37] hover:text-[#060608] border border-[#D4AF37]/50 text-[#F7F4EE] px-3 py-1.5 text-[10px] uppercase tracking-[0.14em] font-bold font-sans flex items-center gap-1.5 transition-colors group/btn"
          >
            {isZoomed ? (
              <ZoomOut className="w-3.5 h-3.5 text-[#D4AF37] group-hover/btn:text-[#060608]" />
            ) : (
              <ZoomIn className="w-3.5 h-3.5 text-[#D4AF37] group-hover/btn:text-[#060608]" />
            )}
            <span>{isZoomed ? 'Reset Zoom' : 'Inspect Weave'}</span>
          </button>
        </div>
      </div>

      {/* Thumbnail Selectors */}
      {product.galleryImages.length > 1 && (
        <div className="flex items-center gap-2.5 sm:gap-3 overflow-x-auto pb-1 no-scrollbar">
          {product.galleryImages.map((img, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                onSelectImage(img);
                setIsZoomed(false);
              }}
              aria-label={`Select fabric gallery view ${idx + 1} for ${product.title}`}
              className={`aspect-[4/3] w-20 sm:w-24 shrink-0 overflow-hidden border bg-[#14141A] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] ${
                selectedImage === img
                  ? 'border-[#D4AF37] ring-1 ring-[#D4AF37]'
                  : 'border-white/15 opacity-70 hover:opacity-100'
              }`}
            >
              <OptimizedImage
                src={img}
                alt={`${product.title} unstitched texture presentation view ${idx + 1}`}
                width={100}
                height={75}
                maxWidth={400}
                sizes="100px"
                loading="lazy"
                fallbackSrc="/images/shahi_hero_banner.jpg"
                className="w-full h-full object-cover"
              />
            </button>
          ))}
        </div>
      )}

      {/* Fabric Purity Verification Callout */}
      <div className="p-4 bg-[#0E0E13] border border-[#D4AF37]/30 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5 stroke-[1.75]" />
        <div className="text-xs text-[#C8C0B2] leading-relaxed">
          <strong className="text-[#D4AF37] font-semibold">Niaz 1970 Purity Guarantee:</strong> Every unstitched bolt is
          inspected for thread density and fiber integrity. Authentic weave with zero synthetic
          adulteration on natural silk and cotton grades.
        </div>
      </div>
    </div>
  );
};
