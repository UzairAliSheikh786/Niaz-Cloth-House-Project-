import React, { useState, useMemo, Suspense, lazy } from 'react';
import {
  ArrowRight,
  Globe,
  Video,
  ShieldCheck,
  MessageCircle,
  MapPin,
  Star,
  Truck,
} from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { useReviews } from '../context/ReviewContext';
import { ProductCard } from '../components/ProductCard';
import { OptimizedImage } from '../components/OptimizedImage';
import { ProductCardItem } from '../types';
import { ProductFactory } from '../core';

const QuickViewModal = lazy(() =>
  import('../components/QuickViewModal').then((m) => ({ default: m.QuickViewModal }))
);

export const HomePage: React.FC = () => {
  const { products, storeSettings, formatPrice } = useShop();
  const { navigateTo } = useNavigation();
  const { allReviews } = useReviews();

  const [quickViewProduct, setQuickViewProduct] = useState<ProductCardItem | null>(null);

  const domainProducts = useMemo(
    () => ProductFactory.createCollection(products).map((dp) => dp.toProduct()),
    [products]
  );

  // Best-selling products derived directly from catalog ratings & review counts
  const bestSellers = useMemo(() => {
    return [...domainProducts]
      .sort((a, b) => {
        const countDiff = (b.reviewsCount ?? 0) - (a.reviewsCount ?? 0);
        if (countDiff !== 0) return countDiff;
        return (b.rating ?? 0) - (a.rating ?? 0);
      })
      .slice(0, 4);
  }, [domainProducts]);

  // New arrivals distinct from best-sellers when catalog allows
  const newArrivals = useMemo(() => {
    const bestIds = new Set(bestSellers.map((p) => p.id));
    const distinct = domainProducts.filter((p) => !bestIds.has(p.id));
    const source = distinct.length >= 4 ? distinct : domainProducts;
    return [...source]
      .sort((a, b) => {
        const aNew = a.newArrival ? 1 : 0;
        const bNew = b.newArrival ? 1 : 0;
        return bNew - aNew;
      })
      .slice(0, 4);
  }, [domainProducts, bestSellers]);

  // Real customer reviews from Firestore / IndexedDB (never fabricated)
  const featuredReviews = useMemo(() => {
    return [...allReviews]
      .filter((r) => r.comment && r.comment.trim().length > 12)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 3);
  }, [allReviews]);

  const featuredCollections = [
    {
      title: 'The Shahi Collection',
      subtitle: 'Heirloom embroidered 3-piece ensembles',
      image: '/images/gulistan_embroidered_suit.jpg',
      alt: 'The Shahi Collection embroidered Pakistani unstitched suit',
      cta: 'Explore Shahi',
      action: () => navigateTo('shop', { collection: 'The Shahi Collection' }),
    },
    {
      title: 'Pure Chinese Boski',
      subtitle: '6lb, 8lb & 10lb signature men’s suiting',
      image: '/images/khaadi_mens_boski_display_1791657195697.jpg',
      alt: 'Pure Chinese Boski unstitched men’s suiting display',
      cta: 'Shop Mens Boski',
      action: () => navigateTo('shop', { gender: 'Men', fabric: 'Boski' }),
    },
    {
      title: 'Festive Lawn & Chiffon',
      subtitle: 'Seasonal printed & embroidered silhouettes',
      image: '/images/khaadi_editorial_hero_1791657181176.jpg',
      alt: 'Festive Pakistani lawn and chiffon unstitched fabrics',
      cta: 'Shop Womens',
      action: () => navigateTo('shop', { gender: 'Women' }),
    },
  ];

  const freeShippingThreshold = storeSettings?.freeShippingThreshold ?? 5000;

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE]">
      {/* 1. Bold Black & Gold Hero */}
      <section className="relative w-full overflow-hidden bg-[#060608] border-b border-[#D4AF37]/30">
        <div className="relative h-[500px] sm:h-[560px] lg:h-[640px] w-full">
          <OptimizedImage
            src="/images/shahi_hero_banner.jpg"
            alt="Niaz Cloth House authentic Pakistani unstitched luxury fabrics"
            width={1376}
            height={768}
            sizes="100vw"
            priority
            loading="eager"
            fetchPriority="high"
            decoding="sync"
            showPlaceholder={false}
            fallbackSrc="/images/hero_niaz_luxury_fabric_1791569218384.jpg"
            className="w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#060608]/92 via-[#060608]/60 to-[#060608]/20" />

          <div className="absolute inset-0 flex items-center">
            <div className="max-w-7xl mx-auto px-6 sm:px-10 lg:px-14 w-full">
              <div className="max-w-xl">
                <p className="text-[11px] font-sans font-bold tracking-[0.26em] uppercase text-[#D4AF37] mb-4">
                  Established 1970 · Rawalpindi
                </p>
                <h1
                  className="font-serif text-4xl sm:text-5xl lg:text-[62px] font-bold tracking-[0.02em] text-[#F7F4EE] leading-[1.08] mb-5"
                  style={{ textWrap: 'balance' }}
                >
                  Dress To <span className="text-[#D4AF37]">Impress</span>
                </h1>
                <p className="text-sm sm:text-base text-[#E8E2D6] leading-relaxed max-w-md mb-8 font-sans">
                  Authentic Pakistani unstitched fabrics, pure Chinese Boski, and curated seasonal ensembles from Paris Bazaar, Moti Bazar.
                </p>

                <div className="flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => navigateTo('shop')}
                    className="inline-flex items-center gap-2.5 px-7 py-3.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] sm:text-xs font-bold tracking-[0.2em] uppercase transition-colors"
                  >
                    <span>Shop Collection</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('shop', { gender: 'Men' })}
                    className="inline-flex items-center gap-2 px-6 py-3.5 border border-[#D4AF37]/75 bg-[#060608]/60 hover:bg-[#D4AF37] hover:text-[#060608] text-[#F7F4EE] text-[11px] sm:text-xs font-bold tracking-[0.2em] uppercase transition-colors"
                  >
                    <span>Explore Mens</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Collections (3-Column Grid) */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10 border-b border-white/10 pb-5">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#D4AF37] mb-2">
              Curated Edits
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] tracking-tight">
              Featured Collections
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigateTo('shop')}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4AF37] hover:text-[#E5C158] border-b border-[#D4AF37]/50 hover:border-[#E5C158] pb-1 transition-colors self-start sm:self-auto"
          >
            <span>View Full Catalog ({products.length})</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
          {featuredCollections.map((col) => (
            <button
              key={col.title}
              type="button"
              onClick={col.action}
              className="group text-left flex flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            >
              <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#14141A] border border-white/10 group-hover:border-[#D4AF37]/60 transition-colors mb-4">
                <OptimizedImage
                  src={col.image}
                  alt={col.alt}
                  width={520}
                  height={650}
                  sizes="(max-width: 768px) 100vw, 33vw"
                  loading="lazy"
                  className="w-full h-full object-cover object-center transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                />
              </div>
              <h3 className="font-serif text-xl sm:text-2xl font-semibold text-[#F7F4EE] group-hover:text-[#D4AF37] transition-colors">
                {col.title}
              </h3>
              <p className="text-xs sm:text-sm text-[#B8B0A2] mt-1 mb-3">
                {col.subtitle}
              </p>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4AF37] group-hover:text-[#E5C158] transition-colors">
                <span>{col.cta}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Best-Selling Products */}
      <section className="bg-[#0B0B0F] border-y border-white/10 py-16 sm:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#D4AF37] mb-2">
                House Signatures
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] tracking-tight">
                Best-Selling Fabrics
              </h2>
            </div>
            <button
              type="button"
              onClick={() => navigateTo('shop')}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4AF37] hover:text-[#E5C158] border-b border-[#D4AF37]/50 hover:border-[#E5C158] pb-1 transition-colors self-start sm:self-auto"
            >
              <span>Explore All</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
            {bestSellers.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
                onQuickView={(p) => setQuickViewProduct(p)}
              />
            ))}
          </div>
        </div>
      </section>

      {/* 4. New Arrivals */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#D4AF37] mb-2">
              Latest Mill Cuts
            </p>
            <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] tracking-tight">
              New Arrivals
            </h2>
          </div>
          <button
            type="button"
            onClick={() => navigateTo('shop', { newArrivalsOnly: true })}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#D4AF37] hover:text-[#E5C158] border-b border-[#D4AF37]/50 hover:border-[#E5C158] pb-1 transition-colors self-start sm:self-auto"
          >
            <span>Shop New In</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          {newArrivals.map((product) => (
            <ProductCard
              key={product.id}
              product={product}
              onQuickView={(p) => setQuickViewProduct(p)}
            />
          ))}
        </div>
      </section>

      {/* 5. Heritage Brand Story (Est. 1970) */}
      <section className="bg-[#0B0B0F] border-y border-white/10 py-16 sm:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center">
            <div className="lg:col-span-6">
              <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#14141A] border border-[#D4AF37]/30">
                <OptimizedImage
                  src="/images/heritage_unstitched_rolls_1791658049901.jpg"
                  alt="Unstitched heritage fabric rolls at Niaz Cloth House Rawalpindi"
                  width={720}
                  height={540}
                  sizes="(max-width: 1024px) 100vw, 50vw"
                  loading="lazy"
                  className="w-full h-full object-cover object-center"
                />
              </div>
            </div>

            <div className="lg:col-span-6 space-y-6 max-w-xl">
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#D4AF37]">
                  Our Heritage · Est. 1970
                </p>
                <h2
                  className="font-serif text-3xl sm:text-4xl lg:text-[42px] font-semibold text-[#F7F4EE] leading-[1.15]"
                  style={{ textWrap: 'balance' }}
                >
                  Over Five Decades of Fine Pakistani Cloth
                </h2>
              </div>

              <div className="h-0.5 w-16 bg-[#D4AF37]" />

              <p className="text-sm sm:text-[15px] text-[#C8C0B2] leading-relaxed">
                Founded by <strong className="font-semibold text-[#F7F4EE]">Haji Sh. Niaz Ahmed</strong> in 1970 at Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi. Today managed by his sons, Niaz Cloth House continues its family promise: genuine mill cuts, honest pricing, and attentive service for every household and occasion.
              </p>

              <p className="text-sm sm:text-[15px] text-[#C8C0B2] leading-relaxed">
                Whether selecting pure Chinese Boski for a wedding, breathable Egyptian cotton latha, or festive embroidered 3-piece lawn, every length is inspected personally before dispatch.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <button
                  type="button"
                  onClick={() => navigateTo('location')}
                  className="inline-flex items-center gap-2 px-7 py-3.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold tracking-[0.2em] uppercase transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Visit Our Store</span>
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('track-order')}
                  className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#E8D5A7] hover:text-[#D4AF37] border-b border-[#D4AF37]/50 hover:border-[#D4AF37] pb-1 transition-colors"
                >
                  <span>Track Your Order</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Bold Gold-Accented Promotional Band */}
      <section className="bg-[#0E0E13] text-[#F7F4EE] border-b border-[#D4AF37]/35 py-16 sm:py-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <p className="text-[11px] font-bold uppercase tracking-[0.24em] text-[#D4AF37]">
                Complimentary Service
              </p>
              <h2
                className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] leading-tight"
                style={{ textWrap: 'balance' }}
              >
                Free Nationwide Delivery Over <span className="text-[#D4AF37]">{formatPrice(freeShippingThreshold)}</span>
              </h2>
              <p className="text-sm text-[#B8B0A2] leading-relaxed max-w-xl">
                Every order includes Cash on Delivery across Pakistan, optional live WhatsApp video verification of your exact fabric bolt before cutting, and express worldwide dispatch to the UK, USA, UAE, and Canada.
              </p>
            </div>

            <div className="lg:col-span-5 flex flex-col sm:flex-row lg:flex-col gap-3 lg:items-end">
              <a
                href="https://wa.me/923346565636?text=Hello%20Niaz%20Cloth%20House!%20I%20would%20like%20to%20see%20a%20live%20video%20of%20your%20latest%20fabrics."
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto lg:min-w-[280px] py-3.5 px-6 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] text-[11px] font-bold tracking-[0.18em] uppercase inline-flex items-center justify-center gap-2 transition-colors"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>WhatsApp · 0334-6565636</span>
              </a>
              <button
                type="button"
                onClick={() => navigateTo('shop', { saleOnly: true })}
                className="w-full sm:w-auto lg:min-w-[280px] py-3.5 px-6 border border-[#D4AF37] hover:bg-[#D4AF37] hover:text-[#060608] text-[#D4AF37] text-[11px] font-bold tracking-[0.18em] uppercase inline-flex items-center justify-center gap-2 transition-colors"
              >
                <span>View Seasonal Sale</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 7. Customer Reviews & Trust Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
        {featuredReviews.length > 0 && (
          <div className="mb-16 sm:mb-20">
            <div className="text-center max-w-xl mx-auto mb-12">
              <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#D4AF37] mb-2">
                Patron Impressions
              </p>
              <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE]">
                From Our Clients
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
              {featuredReviews.map((review) => (
                <article
                  key={review.id}
                  className="bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37]/40 transition-colors p-6 sm:p-8 flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center gap-1 mb-4" aria-label={`${review.rating} out of 5 stars`}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < Math.round(review.rating)
                              ? 'fill-[#D4AF37] text-[#D4AF37]'
                              : 'text-white/20'
                          }`}
                        />
                      ))}
                    </div>
                    {review.title && (
                      <h3 className="font-serif text-lg text-[#F7F4EE] mb-2 leading-snug">
                        {review.title}
                      </h3>
                    )}
                    <p className="text-sm text-[#C8C0B2] leading-relaxed">
                      &ldquo;{review.comment}&rdquo;
                    </p>
                  </div>

                  <div className="pt-5 mt-6 border-t border-white/10 flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#F7F4EE]">{review.authorName}</span>
                    {review.authorCity && (
                      <span className="text-[#D4AF37] uppercase tracking-[0.12em] text-[10px]">
                        {review.authorCity}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* 4-Column Hairline Trust Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border border-white/10 divide-y sm:divide-y-0 sm:divide-x divide-white/10 bg-[#0E0E13]">
          <div className="p-6 sm:p-7 flex flex-col items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-[#D4AF37] stroke-[1.75]" />
            <h3 className="font-serif text-base font-semibold text-[#F7F4EE]">Original Mill Cuts</h3>
            <p className="text-xs text-[#B8B0A2] leading-relaxed">
              Verified authenticity from trusted Pakistani and imported mills since 1970.
            </p>
          </div>
          <div className="p-6 sm:p-7 flex flex-col items-start gap-2.5">
            <Truck className="w-5 h-5 text-[#D4AF37] stroke-[1.75]" />
            <h3 className="font-serif text-base font-semibold text-[#F7F4EE]">Nationwide COD</h3>
            <p className="text-xs text-[#B8B0A2] leading-relaxed">
              Reliable Cash on Delivery across Pakistan with careful protective packaging.
            </p>
          </div>
          <div className="p-6 sm:p-7 flex flex-col items-start gap-2.5">
            <Video className="w-5 h-5 text-[#D4AF37] stroke-[1.75]" />
            <h3 className="font-serif text-base font-semibold text-[#F7F4EE]">WhatsApp Concierge</h3>
            <p className="text-xs text-[#B8B0A2] leading-relaxed">
              Direct fabric photos and live video inspection before dispatch on 0334-6565636.
            </p>
          </div>
          <div className="p-6 sm:p-7 flex flex-col items-start gap-2.5">
            <Globe className="w-5 h-5 text-[#D4AF37] stroke-[1.75]" />
            <h3 className="font-serif text-base font-semibold text-[#F7F4EE]">Worldwide Dispatch</h3>
            <p className="text-xs text-[#B8B0A2] leading-relaxed">
              Express international delivery to the UK, USA, UAE, Canada, and Europe.
            </p>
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
