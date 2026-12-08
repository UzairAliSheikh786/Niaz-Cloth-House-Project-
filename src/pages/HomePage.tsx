import React, { useState, useEffect, useMemo, Suspense, lazy } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Globe,
  Video,
  ShieldCheck,
  MessageCircle,
  MapPin,
  PlayCircle,
  BellRing,
  PackageSearch,
} from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { useNotifications } from '../context/NotificationContext';
import { ProductCard } from '../components/ProductCard';
import { OptimizedImage } from '../components/OptimizedImage';
import { Interactive3DStorefronts } from '../components/3d/Interactive3DStorefronts';
import { ProductCardItem } from '../types';
import { ProductFactory } from '../core';

const QuickViewModal = lazy(() =>
  import('../components/QuickViewModal').then((m) => ({ default: m.QuickViewModal }))
);

export const HomePage: React.FC = () => {
  const { products } = useShop();
  const { navigateTo } = useNavigation();
  const { openPushPanel } = useNotifications();

  const [quickViewProduct, setQuickViewProduct] = useState<ProductCardItem | null>(null);
  const [activeSlide, setActiveSlide] = useState(0);
  const [mountedSlides, setMountedSlides] = useState<Set<number>>(() => new Set([0]));
  const [showcaseMode, setShowcaseMode] = useState<'mens' | 'womens'>('womens');
  const [subFilter, setSubFilter] = useState<'all' | 'shahi' | 'embroidery' | 'printed' | 'boski'>('shahi');

  const heroSlides = [
    {
      title: 'THE SHAHI COLLECTION',
      kicker: 'Established 1970 · Dress To Impress',
      ctaLabel: 'Shop Now',
      action: () => navigateTo('shop', { collection: 'The Shahi Collection' }),
      image: '/images/shahi_hero_banner.jpg',
    },
    {
      title: 'PURE CHINESE BOSKI',
      kicker: 'Authentic 6lb, 8lb & 10lb Heirloom Bolts',
      ctaLabel: 'Explore Mens',
      action: () => navigateTo('shop', { gender: 'Men', fabric: 'Boski' }),
      image: '/images/khaadi_mens_boski_display_1791657195697.jpg',
    },
    {
      title: 'FESTIVE LAWN & CHIFFON',
      kicker: '3-Piece Embroidered & Printed Ensembles',
      ctaLabel: 'Shop Collection',
      action: () => navigateTo('shop', { gender: 'Women', craftType: 'Embroidery' }),
      image: '/images/khaadi_editorial_hero_1791657181176.jpg',
    },
  ];

  useEffect(() => {
    setMountedSlides((prev) => {
      if (prev.has(activeSlide)) return prev;
      const next = new Set(prev);
      next.add(activeSlide);
      return next;
    });
  }, [activeSlide]);

  useEffect(() => {
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % heroSlides.length);
    }, 6500);
    return () => clearInterval(timer);
  }, [heroSlides.length]);

  const domainCollection = useMemo(() => ProductFactory.createCollection(products), [products]);

  const displayedProducts = useMemo(() => {
    const allRaw = domainCollection.map((dp) => dp.toProduct());

    if (showcaseMode === 'mens') {
      const mens = allRaw.filter((p) => p.gender === 'Men');
      if (subFilter === 'boski') {
        return mens.filter((p) => p.fabric.toLowerCase().includes('boski')).slice(0, 8);
      }
      return mens.slice(0, 8);
    }

    const womens = allRaw.filter((p) => p.gender === 'Women');
    if (subFilter === 'embroidery') {
      return womens.filter((p) => p.craftType === 'Embroidery').slice(0, 8);
    }
    if (subFilter === 'printed') {
      return womens.filter((p) => p.craftType === 'Printed').slice(0, 8);
    }
    const shahi = womens.filter((p) => p.collection === 'The Shahi Collection');
    const others = womens.filter((p) => p.collection !== 'The Shahi Collection');
    return [...shahi, ...others].slice(0, 8);
  }, [domainCollection, showcaseMode, subFilter]);

  const sectionHeading = showcaseMode === 'mens' ? 'Mens Collection' : 'Womens Collection';

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] select-none">
      {/* 1. Editorial Hero Banner */}
      <section className="relative w-full overflow-hidden bg-[#060608] border-b border-[#D4AF37]/25">
        <div className="relative h-[380px] sm:h-[460px] lg:h-[540px] w-full">
          {heroSlides.map((slide, index) => {
            const isActive = index === activeSlide;
            const shouldMountSlide = index === 0 || isActive || mountedSlides.has(index);
            return (
              <div
                key={slide.title}
                className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                  isActive ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                }`}
              >
                {shouldMountSlide && (
                  <OptimizedImage
                    src={slide.image}
                    alt={slide.title}
                    width={1376}
                    height={768}
                    sizes="100vw"
                    priority={index === 0}
                    loading={index === 0 ? 'eager' : 'lazy'}
                    fetchPriority={index === 0 ? 'high' : 'low'}
                    decoding={index === 0 ? 'sync' : 'async'}
                    showPlaceholder={index !== 0}
                    fallbackSrc="/images/hero_niaz_luxury_fabric_1791569218384.jpg"
                    className="w-full h-full object-cover object-center"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-[#060608]/95 via-[#060608]/65 to-transparent" />

                <div className="absolute inset-0 flex items-center">
                  <div className="max-w-7xl mx-auto px-6 sm:px-10 lg:px-14 w-full">
                    <div className="max-w-xl">
                      <p className="text-[11px] sm:text-xs font-sans font-semibold tracking-[0.22em] uppercase text-[#E8D5A7] mb-3">
                        {slide.kicker}
                      </p>
                      <h1
                        className="font-serif text-3xl sm:text-5xl lg:text-[54px] font-normal tracking-[0.06em] uppercase text-[#D4AF37] leading-[1.12] mb-6"
                        style={{ textWrap: 'balance' }}
                      >
                        {slide.title}
                      </h1>

                      <div className="flex flex-wrap items-center gap-4">
                        <button
                          type="button"
                          onClick={slide.action}
                          className="inline-flex items-center gap-2 px-6 py-3 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs sm:text-sm font-bold tracking-[0.16em] uppercase transition-colors rounded-xs shadow-sm"
                        >
                          <span>{slide.ctaLabel}</span>
                          <ArrowRight className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => navigateTo('track-order')}
                          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#F7F4EE]/90 hover:text-[#D4AF37] border-b border-[#F7F4EE]/40 hover:border-[#D4AF37] pb-0.5 transition-colors tracking-wide"
                        >
                          <PackageSearch className="w-4 h-4" />
                          <span>Track Order</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setActiveSlide((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)}
            className="hidden md:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 p-2 text-[#FAF8F3]/80 hover:text-[#D4AF37] bg-[#1F1F1F]/50 hover:bg-[#1F1F1F]/80 rounded-full transition-colors"
            aria-label="Previous Slide"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveSlide((prev) => (prev + 1) % heroSlides.length)}
            className="hidden md:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 p-2 text-[#FAF8F3]/80 hover:text-[#D4AF37] bg-[#1F1F1F]/50 hover:bg-[#1F1F1F]/80 rounded-full transition-colors"
            aria-label="Next Slide"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2.5">
            {heroSlides.map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setActiveSlide(i)}
                className={`w-2.5 h-2.5 rounded-full transition-all ${
                  i === activeSlide
                    ? 'bg-[#D4AF37] scale-110'
                    : 'bg-[#FAF8F3]/45 hover:bg-[#FAF8F3]/80'
                }`}
                aria-label={`Slide ${i + 1}`}
              />
            ))}
          </div>
        </div>
      </section>

      {/* 2. Dual Category Selector Strip & Curated Grid (Obsidian Black + Heritage Gold) */}
      <section className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-8 pb-14 sm:pb-18">
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 sm:gap-6 mb-9 sm:mb-11">
          <button
            type="button"
            onClick={() => {
              setShowcaseMode('mens');
              setSubFilter('all');
            }}
            className={`py-3.5 sm:py-4 px-3 sm:px-5 text-[11px] sm:text-sm font-sans font-semibold tracking-[0.12em] sm:tracking-[0.2em] uppercase border transition-all duration-200 rounded-xs text-center leading-snug break-words min-w-0 ${
              showcaseMode === 'mens'
                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#060608] font-bold shadow-[0_0_24px_rgba(212,175,55,0.2)]'
                : 'border-white/15 bg-[#0E0E13] text-[#F7F4EE]/80 hover:border-[#D4AF37]/60 hover:text-[#F7F4EE]'
            }`}
          >
            MENS COLLECTION
          </button>

          <button
            type="button"
            onClick={() => {
              setShowcaseMode('womens');
              setSubFilter('shahi');
            }}
            className={`py-3.5 sm:py-4 px-3 sm:px-5 text-[11px] sm:text-sm font-sans font-semibold tracking-[0.12em] sm:tracking-[0.2em] uppercase border transition-all duration-200 rounded-xs text-center leading-snug break-words min-w-0 ${
              showcaseMode === 'womens'
                ? 'border-[#D4AF37] bg-[#D4AF37] text-[#060608] font-bold shadow-[0_0_24px_rgba(212,175,55,0.2)]'
                : 'border-white/15 bg-[#0E0E13] text-[#F7F4EE]/80 hover:border-[#D4AF37]/60 hover:text-[#F7F4EE]'
            }`}
          >
            WOMENS COLLECTION
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 mb-6 min-w-0">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
              Paris Bazaar Selection
            </p>
            <h2 className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-[#F7F4EE] min-w-0 break-words">
              {sectionHeading}
            </h2>
          </div>

          <div className="flex items-center flex-wrap gap-x-4 gap-y-2 text-xs font-semibold min-w-0 max-w-full">
            {showcaseMode === 'womens' ? (
              <>
                <button
                  type="button"
                  onClick={() => setSubFilter('shahi')}
                  className={`min-w-0 max-w-full break-words pb-1 border-b-2 transition-colors ${
                    subFilter === 'shahi'
                      ? 'text-[#D4AF37] border-[#D4AF37]'
                      : 'text-[#F7F4EE]/60 border-transparent hover:text-[#F7F4EE]'
                  }`}
                >
                  The Shahi Edit
                </button>
                <button
                  type="button"
                  onClick={() => setSubFilter('embroidery')}
                  className={`min-w-0 max-w-full break-words pb-1 border-b-2 transition-colors ${
                    subFilter === 'embroidery'
                      ? 'text-[#D4AF37] border-[#D4AF37]'
                      : 'text-[#F7F4EE]/60 border-transparent hover:text-[#F7F4EE]'
                  }`}
                >
                  Embroidered
                </button>
                <button
                  type="button"
                  onClick={() => setSubFilter('printed')}
                  className={`min-w-0 max-w-full break-words pb-1 border-b-2 transition-colors ${
                    subFilter === 'printed'
                      ? 'text-[#D4AF37] border-[#D4AF37]'
                      : 'text-[#F7F4EE]/60 border-transparent hover:text-[#F7F4EE]'
                  }`}
                >
                  Printed Lawn
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setSubFilter('all')}
                  className={`min-w-0 max-w-full break-words pb-1 border-b-2 transition-colors ${
                    subFilter === 'all'
                      ? 'text-[#D4AF37] border-[#D4AF37]'
                      : 'text-[#F7F4EE]/60 border-transparent hover:text-[#F7F4EE]'
                  }`}
                >
                  All Mens Suiting
                </button>
                <button
                  type="button"
                  onClick={() => setSubFilter('boski')}
                  className={`min-w-0 max-w-full break-words pb-1 border-b-2 transition-colors ${
                    subFilter === 'boski'
                      ? 'text-[#D4AF37] border-[#D4AF37]'
                      : 'text-[#F7F4EE]/60 border-transparent hover:text-[#F7F4EE]'
                  }`}
                >
                  Pure Boski
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() =>
                navigateTo('shop', {
                  gender: showcaseMode === 'mens' ? 'Men' : 'Women',
                })
              }
              className="min-w-0 text-[#D4AF37] hover:text-[#E8D5A7] flex items-center gap-1 pb-1 transition-colors"
            >
              <span>View All ({products.length})</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-6 min-w-0">
          {displayedProducts.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onQuickView={(p) => setQuickViewProduct(p)}
            />
          ))}
        </div>
      </section>

      {/* 3. Interactive 3D Couture Storefronts */}
      <Interactive3DStorefronts />

      {/* 4. Heritage Flagship & Overseas Concierge */}
      <section className="py-14 sm:py-16 bg-[#0B0B0F] border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4 min-w-0">
              <p className="text-xs font-semibold tracking-[0.18em] sm:tracking-[0.22em] uppercase text-[#D4AF37] break-words">
                Shop # 166-C, Paris Bazaar, Rawalpindi · Established 1970
              </p>
              <h2
                className="font-serif text-2xl sm:text-4xl font-bold text-[#F7F4EE] leading-tight"
                style={{ textWrap: 'balance' }}
              >
                Certified Pakistani Textiles, Shipped Worldwide
              </h2>
              <p className="text-sm text-[#B8B0A2] leading-relaxed max-w-2xl">
                Serving distinguished patrons from Shop # 166-C, Paris Bazaar, Committee Chowk, Rawalpindi for over five decades. Every unstitched cut and luxury ensemble is inspected live before nationwide Cash on Delivery or express dispatch to the UK, USA, UAE, and Canada.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 text-xs font-medium text-[#F7F4EE]">
                <div className="flex items-center gap-2 min-w-0 p-3 bg-[#121216] border border-white/10">
                  <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>100% Original Mill Cuts</span>
                </div>
                <div className="flex items-center gap-2 min-w-0 p-3 bg-[#121216] border border-white/10">
                  <Video className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>Live Video Verification</span>
                </div>
                <div className="flex items-center gap-2 min-w-0 p-3 bg-[#121216] border border-white/10">
                  <Globe className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>3–5 Days Global Shipping</span>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col gap-3 lg:items-end min-w-0">
              <a
                href="https://wa.me/923346565636?text=Hello%20Niaz%20Cloth%20House!%20I%20would%20like%20to%20inquire%20about%20your%20collections."
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto lg:min-w-[290px] max-w-full py-3.5 px-5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold tracking-[0.14em] sm:tracking-[0.18em] uppercase flex items-center justify-center gap-2 transition-colors rounded-xs text-center"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>WhatsApp Desk · 0334-6565636</span>
              </a>

              <button
                type="button"
                onClick={() => navigateTo('track-order')}
                className="w-full sm:w-auto lg:min-w-[290px] max-w-full py-3.5 px-5 bg-[#121216] border border-[#D4AF37]/60 hover:bg-[#D4AF37] hover:text-[#060608] text-[#D4AF37] text-xs font-semibold tracking-[0.14em] sm:tracking-[0.18em] uppercase flex items-center justify-center gap-2 transition-colors rounded-xs text-center"
              >
                <PackageSearch className="w-4 h-4 shrink-0" />
                <span>Track Existing Order</span>
              </button>

              <button
                type="button"
                onClick={() => navigateTo('location')}
                className="w-full sm:w-auto lg:min-w-[290px] max-w-full py-3.5 px-5 bg-[#121216] border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] text-xs font-semibold tracking-[0.14em] sm:tracking-[0.18em] uppercase flex items-center justify-center gap-2 transition-colors rounded-xs text-center"
              >
                <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>Visit Paris Bazaar Flagship</span>
              </button>

              <button
                type="button"
                onClick={() => openPushPanel('preferences')}
                className="w-full sm:w-auto lg:min-w-[290px] max-w-full py-3.5 px-5 bg-[#121216] border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] text-xs font-semibold tracking-[0.14em] sm:tracking-[0.18em] uppercase flex items-center justify-center gap-2 transition-colors rounded-xs text-center"
              >
                <BellRing className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>Fabric &amp; Sale Push Alerts</span>
              </button>

              <button
                type="button"
                onClick={() => navigateTo('ux-reel')}
                className="w-full sm:w-auto lg:min-w-[290px] max-w-full py-3.5 px-5 bg-[#121216] border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] text-xs font-semibold tracking-[0.14em] sm:tracking-[0.18em] uppercase flex items-center justify-center gap-2 transition-colors rounded-xs text-center"
              >
                <PlayCircle className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>10 Essential UX States Reel</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {quickViewProduct && (
        <Suspense fallback={null}>
          <QuickViewModal
            product={quickViewProduct}
            isOpen={!!quickViewProduct}
            onClose={() => setQuickViewProduct(null)}
          />
        </Suspense>
      )}
    </div>
  );
};
