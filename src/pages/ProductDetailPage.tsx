import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import {
  ShoppingBag,
  MessageCircle,
  Ruler,
  Truck,
  Sparkles,
  Check,
  Star,
  ArrowLeft,
  Share2,
  Palette,
  Layers,
  Scissors,
  Heart,
} from 'lucide-react';
import { useShop, formatPKR } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { useReviews } from '../context/ReviewContext';
import { useAuth } from '../context/AuthContext';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { ProductGallery } from '../components/product/ProductGallery';
import { ProductSpecsTable, type ProductSpecTab } from '../components/product/ProductSpecsTable';
import { ProductReviewsSection } from '../components/product/ProductReviewsSection';
import { RelatedProductsStrip } from '../components/product/RelatedProductsStrip';
import type { Product, ProductSummary } from '../types';
import {
  fetchProductByIdMemoized,
  fetchRelatedProductsMemoized,
  projectProductSummary,
} from '../services/firestoreProductService';

const REVIEWS_PAGE_SIZE = 6;

export const ProductDetailPage: React.FC = () => {
  const {
    products,
    addToCart,
    wishlist,
    toggleWishlist,
    showToast,
    recentlyViewed,
    recordProductView,
    storeSettings,
    currency,
    formatPrice,
  } = useShop();
  const { productId, navigateTo } = useNavigation();
  const {
    getReviewsForProduct,
    getProductStats,
    loadProductReviewsPage,
    submitReview,
    isSubmittingReview,
  } = useReviews();
  const { user } = useAuth();

  const localFallbackProduct = useMemo(
    () => products.find((p) => p.id === productId || p.slug === productId) || products[0],
    [products, productId]
  );

  const [fetchedProduct, setFetchedProduct] = useState<Product | null>(null);
  const product =
    fetchedProduct &&
    (fetchedProduct.id === localFallbackProduct.id ||
      fetchedProduct.id === productId ||
      fetchedProduct.slug === productId)
      ? fetchedProduct
      : localFallbackProduct;

  useEffect(() => {
    let cancelled = false;
    const targetKey = productId || localFallbackProduct?.id;
    if (!targetKey) return;

    fetchProductByIdMemoized(targetKey, localFallbackProduct).then(({ product: resolved }) => {
      if (!cancelled && resolved) {
        setFetchedProduct(resolved);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [productId, localFallbackProduct]);

  useEffect(() => {
    if (product) {
      recordProductView(product);
    }
  }, [product?.id]);

  const [selectedImage, setSelectedImage] = useState<string>(product.primaryImage);
  const [quantity, setQuantity] = useState<number>(1);
  const [selectedColor, setSelectedColor] = useState<string>(
    product.colorOptions?.[0]?.name || product.color
  );
  const [selectedColorHex, setSelectedColorHex] = useState<string>(
    product.colorOptions?.[0]?.hex || product.colorHex
  );
  const [selectedDesignId, setSelectedDesignId] = useState<string>(
    product.designOptions?.[0]?.id || 'std'
  );
  const [selectedPartTab, setSelectedPartTab] = useState<'all' | 'kameez' | 'dupatta' | 'shalwar'>('all');
  const [activeTab, setActiveTab] = useState<ProductSpecTab>('care');

  const stats = getProductStats(product.id);
  const reviews = getReviewsForProduct(product.id);
  const reviewsCursorRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreReviews, setHasMoreReviews] = useState<boolean>(false);
  const [isLoadingReviews, setIsLoadingReviews] = useState<boolean>(false);

  useEffect(() => {
    if (activeTab !== 'reviews') return;
    let cancelled = false;
    reviewsCursorRef.current = null;
    setIsLoadingReviews(true);

    loadProductReviewsPage(product.id, { pageSize: REVIEWS_PAGE_SIZE })
      .then((res) => {
        if (cancelled) return;
        reviewsCursorRef.current = res.lastDoc;
        setHasMoreReviews(res.hasMore);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingReviews(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, product.id, loadProductReviewsPage]);

  const handleLoadMoreReviews = useCallback(async () => {
    if (!hasMoreReviews || !reviewsCursorRef.current || isLoadingReviews) return;
    setIsLoadingReviews(true);
    try {
      const next = await loadProductReviewsPage(product.id, {
        pageSize: REVIEWS_PAGE_SIZE,
        cursor: reviewsCursorRef.current,
      });
      reviewsCursorRef.current = next.lastDoc;
      setHasMoreReviews(next.hasMore);
    } finally {
      setIsLoadingReviews(false);
    }
  }, [hasMoreReviews, isLoadingReviews, loadProductReviewsPage, product.id]);

  useEffect(() => {
    setSelectedImage(product.primaryImage);
    setQuantity(1);
    setSelectedColor(product.colorOptions?.[0]?.name || product.color);
    setSelectedColorHex(product.colorOptions?.[0]?.hex || product.colorHex);
    setSelectedDesignId(product.designOptions?.[0]?.id || 'std');
  }, [product.id, product.primaryImage]);

  const maxOrderableQty =
    typeof product.stockQuantity === 'number'
      ? Math.max(0, product.stockQuantity)
      : product.inStock
      ? 99
      : 0;
  const isAvailable = product.inStock && maxOrderableQty > 0;
  const isLowStock =
    isAvailable && typeof product.stockQuantity === 'number' && product.stockQuantity <= 5;
  const isFavorited = wishlist.includes(product.id);

  const activeDesign = product.designOptions?.find((d) => d.id === selectedDesignId);
  const additionalPrice = activeDesign?.additionalPrice || 0;
  const unitPrice = product.price + additionalPrice;
  const totalPrice = unitPrice * quantity;

  const extractPieceCut = (keywords: string[], fallback: string) => {
    const pieces = product.cutDetails?.suitPieces || [];
    const matched = pieces.find((piece) =>
      keywords.some((kw) => piece.toLowerCase().includes(kw))
    );
    if (!matched) return { label: fallback, detail: '' };
    const parenMatch = matched.match(/\(([^)]+)\)/);
    return {
      label: parenMatch ? parenMatch[1].trim() : matched,
      detail: matched,
    };
  };

  const shirtCut = extractPieceCut(['shirt', 'kameez', 'kurta', 'top'], product.cutDetails?.length || 'Unstitched Cut');
  const dupattaCut = extractPieceCut(['dupatta', 'shawl', 'veil', 'stole'], 'Matched Cut');
  const trouserCut = extractPieceCut(['trouser', 'shalwar', 'bottom', 'izhar'], 'Matched Cut');

  const handleBuyNow = () => {
    if (!isAvailable) return;
    addToCart(product, quantity, {
      selectedColor,
      selectedColorHex,
      selectedDesign: activeDesign?.name || 'Standard Cut',
      openDrawer: false,
    });
    navigateTo('checkout');
  };

  const fallbackRelated = useMemo<ProductSummary[]>(
    () =>
      products
        .filter((p) => p.id !== product.id && (p.gender === product.gender || p.fabric === product.fabric))
        .slice(0, 3)
        .map(projectProductSummary),
    [products, product.id, product.gender, product.fabric]
  );

  const [relatedProducts, setRelatedProducts] = useState<ProductSummary[]>(fallbackRelated);

  useEffect(() => {
    let cancelled = false;
    setRelatedProducts(fallbackRelated);
    fetchRelatedProductsMemoized(product, products, 3).then((items) => {
      if (!cancelled && items.length > 0) {
        setRelatedProducts(items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [product.id, product.gender, product.fabric, products, fallbackRelated]);

  const handleDirectWhatsAppBuy = () => {
    const message = [
      `Hello Niaz Cloth House,`,
      ``,
      `I would like to order this unstitched fabric from your catalog:`,
      `*Product:* ${product.title}`,
      `*Article Code:* ${product.id.toUpperCase()}`,
      `*Fabric:* ${product.fabric}`,
      `*Selected Color / Shade:* ${selectedColor}`,
      `*Selected Cut Style:* ${activeDesign?.name || 'Standard Cut'}`,
      `*Cut Length:* ${product.cutDetails.length}`,
      `*Quantity:* ${quantity} suit(s)`,
      `*Total Price:* ${
        currency === 'USD'
          ? `${formatPKR(totalPrice)} (~${formatPrice(totalPrice)})`
          : formatPKR(totalPrice)
      }`,
      ``,
      `Please confirm stock availability and shipping details.`,
    ].join('\n');

    const text = encodeURIComponent(message);
    window.open(`https://wa.me/923346565636?text=${text}`, '_blank', 'noopener,noreferrer');
  };

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href).catch(() => {});
      showToast('Product link copied to clipboard');
    }
  };

  const returnRoute =
    product.gender === 'Men'
      ? product.season === 'Winter'
        ? 'men-winter'
        : 'men-summer'
      : product.season === 'Winter'
      ? 'women-winter'
      : 'women-summer';

  const returnLabel =
    product.gender === 'Men'
      ? product.season === 'Winter'
        ? "Men's Winter Suiting"
        : "Men's Summer Suiting"
      : product.season === 'Winter'
      ? "Women's Winter Festive"
      : "Women's Summer Festive";

  const returnPath = `/collections/${returnRoute}`;

  const breadcrumbItems = [
    { name: 'Home', path: '/', page: 'home' as const },
    { name: 'Unstitched Suiting', path: '/shop', page: 'shop' as const },
    { name: returnLabel, path: returnPath, page: returnRoute as any },
    { name: product.title, path: `/product/${product.slug}` },
  ];

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] pb-16">
      {/* Crawlable Breadcrumb Navigation */}
      <div className="border-b border-white/10 bg-[#0B0B0F]">
        <Breadcrumbs items={breadcrumbItems} />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        {/* Navigation Action Bar */}
        <div className="flex items-center justify-between pb-4 mb-8 border-b border-white/10">
          <a
            href={returnPath}
            onClick={(e) => {
              e.preventDefault();
              navigateTo(returnRoute);
            }}
            className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Return to {returnLabel}</span>
          </a>

          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => toggleWishlist(product.id)}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
              aria-label={isFavorited ? 'Remove from wishlist' : 'Save to wishlist'}
            >
              <Heart className={`w-4 h-4 ${isFavorited ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
              <span>{isFavorited ? 'Saved' : 'Save'}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
              title="Share this fabric"
            >
              <Share2 className="w-4 h-4" />
              <span>Share</span>
            </button>
          </div>
        </div>

        {/* PDP Main Grid: Gallery Left + Contiguous Purchase Module Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
          <ProductGallery
            product={product}
            selectedImage={selectedImage}
            selectedColor={selectedColor}
            onSelectImage={setSelectedImage}
          />

          {/* Contiguous Purchase Module (PDP Right Column) */}
          <div className="lg:col-span-5 space-y-6 min-w-0">
            <div className="border-b border-white/10 pb-6 space-y-3 min-w-0">
              {/* Quiet Metadata Row */}
              <div className="flex items-center gap-2 text-[11px] font-sans font-medium text-[#B8B0A2] uppercase tracking-[0.14em] flex-wrap min-w-0">
                {product.brand ? (
                  <span className="font-bold text-[#D4AF37] max-w-full break-words [overflow-wrap:anywhere]">
                    {product.brand}
                  </span>
                ) : (
                  <span className="break-words">{product.gender}&apos;s Unstitched</span>
                )}
                {product.craftType && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="break-words">{product.craftType}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="break-words">{product.fabric}</span>
                {product.season && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="break-words">{product.season} Edition</span>
                  </>
                )}
              </div>

              {/* Title */}
              <h1 className="font-serif text-3xl sm:text-[34px] font-semibold text-[#F7F4EE] leading-[1.18] break-words [overflow-wrap:anywhere] min-w-0">
                {product.title}
              </h1>

              {/* Subtitle */}
              <p className="text-xs sm:text-sm text-[#B8B0A2] font-sans leading-relaxed break-words [overflow-wrap:anywhere] min-w-0">
                {product.subtitle}
              </p>

              {/* Price & Rating */}
              <div className="pt-2 flex flex-col sm:flex-row sm:items-baseline justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-2.5 sm:gap-3">
                  <span className="font-sans text-2xl sm:text-[26px] font-bold text-[#D4AF37] tabular-nums">
                    {formatPrice(unitPrice)}
                  </span>
                  {product.originalPrice && (
                    <span className="font-sans text-sm text-[#8C8478] line-through tabular-nums">
                      {formatPrice(product.originalPrice + additionalPrice)}
                    </span>
                  )}
                  {additionalPrice > 0 && (
                    <span className="text-[11px] font-mono text-[#E8D5A7]">
                      (+{formatPrice(additionalPrice)} design upgrade)
                    </span>
                  )}
                  {currency === 'USD' && (
                    <span className="text-[11px] font-mono text-[#B8B0A2] tabular-nums">
                      ({formatPKR(unitPrice)})
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('reviews');
                      const el = document.getElementById('product-tabs-section');
                      el?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="flex items-center gap-1.5 text-xs hover:underline cursor-pointer group"
                    title="Read customer reviews"
                  >
                    <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                    <span className="font-bold tabular-nums text-[#F7F4EE]">
                      {stats.averageRating.toFixed(1)}
                    </span>
                    <span className="text-[#B8B0A2] group-hover:text-[#D4AF37]">
                      ({stats.totalReviews} reviews)
                    </span>
                  </button>
                </div>
              </div>

              {/* Availability Line */}
              <div className="text-xs font-semibold pt-1">
                {isAvailable ? (
                  isLowStock ? (
                    <span className="text-amber-300 inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      <span>Only {product.stockQuantity} Suits Left</span>
                    </span>
                  ) : (
                    <span className="text-emerald-300 inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      <span>In Stock — Ready to Dispatch</span>
                    </span>
                  )
                ) : (
                  <span className="text-red-300 font-semibold">Sold Out</span>
                )}
              </div>
            </div>

            {/* Dynamic Suit Breakdown / Shade Selector */}
            {product.gender === 'Women' ? (
              <div className="space-y-5 pb-5 border-b border-white/10">
                {product.colorOptions && product.colorOptions.length > 0 && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 font-bold uppercase tracking-[0.14em] text-[#F7F4EE]">
                        <Palette className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>Suit Colour / Shade</span>
                      </div>
                      <span className="font-semibold text-[#D4AF37]">{selectedColor}</span>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {product.colorOptions.map((opt) => {
                        const isSelected = selectedColor === opt.name;
                        return (
                          <button
                            key={opt.name}
                            type="button"
                            onClick={() => {
                              setSelectedColor(opt.name);
                              setSelectedColorHex(opt.hex);
                            }}
                            className={`flex items-center gap-2 px-3 py-2 border text-xs transition-colors ${
                              isSelected
                                ? 'border-[#D4AF37] bg-[#14141A] text-[#F7F4EE] font-semibold'
                                : 'border-white/15 bg-[#0E0E13] text-[#B8B0A2] hover:border-[#D4AF37]/60'
                            }`}
                            title={opt.previewLabel || opt.name}
                          >
                            <span
                              className="w-4 h-4 rounded-full border border-white/25 shrink-0"
                              style={{ backgroundColor: opt.hex }}
                            />
                            <span>{opt.name}</span>
                            {isSelected && <Check className="w-3 h-3 text-[#D4AF37]" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="space-y-3 pt-3 border-t border-white/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#F7F4EE] min-w-0">
                      <Layers className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      <span>3-Piece Suit Breakdown</span>
                    </div>
                    <span className="text-[11px] text-[#B8B0A2]">Unstitched Fabric Cuts</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1 bg-[#0E0E13] border border-white/10 p-1 text-[11px] font-sans font-semibold">
                    {(
                      [
                        { id: 'all', label: 'All Parts' },
                        { id: 'kameez', label: 'Kameez' },
                        { id: 'dupatta', label: 'Dupatta' },
                        { id: 'shalwar', label: 'Shalwar' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setSelectedPartTab(t.id)}
                        className={`px-3 py-1.5 transition-colors text-center ${
                          selectedPartTab === t.id
                            ? 'bg-[#D4AF37] text-[#060608] font-bold'
                            : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-2 text-xs">
                    {(selectedPartTab === 'all' || selectedPartTab === 'kameez') && (
                      <div className="p-3 bg-[#0E0E13] border border-white/10">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-white/10">
                          <div className="flex items-center gap-1.5 font-semibold text-[#F7F4EE] min-w-0">
                            <Scissors className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <span>1. Kameez (Shirt / Kurta)</span>
                          </div>
                          <span className="font-mono text-[11px] font-medium text-[#D4AF37] bg-[#14141A] px-2 py-0.5 border border-[#D4AF37]/30 shrink-0">
                            {shirtCut.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#B8B0A2] mt-1.5 leading-relaxed">
                          {shirtCut.detail ? `${shirtCut.detail}. ` : ''}
                          {product.craftType === 'Embroidery'
                            ? 'Delicate resham needlework on front shirt panel, with matching back and full sleeves cut.'
                            : 'High-definition floral & geometric design on combed textile, featuring separate front, back, and sleeves.'}
                        </p>
                      </div>
                    )}

                    {(selectedPartTab === 'all' || selectedPartTab === 'dupatta') && (
                      <div className="p-3 bg-[#0E0E13] border border-white/10">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-white/10">
                          <div className="flex items-center gap-1.5 font-semibold text-[#F7F4EE] min-w-0">
                            <Sparkles className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <span>2. Dupatta (Draped Shawl)</span>
                          </div>
                          <span className="font-mono text-[11px] font-medium text-[#D4AF37] bg-[#14141A] px-2 py-0.5 border border-[#D4AF37]/30 shrink-0">
                            {dupattaCut.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#B8B0A2] mt-1.5 leading-relaxed">
                          {dupattaCut.detail ? `${dupattaCut.detail}. ` : ''}
                          {product.fabric.includes('Chiffon')
                            ? 'Pure crinkle chiffon with 4-sided finished borders and airy fall.'
                            : product.fabric.includes('Silk')
                            ? 'Luxury silk dupatta with coordinated borders and natural sheen.'
                            : 'Lightweight matched shawl/dupatta with coordinated border motifs.'}
                        </p>
                      </div>
                    )}

                    {(selectedPartTab === 'all' || selectedPartTab === 'shalwar') && (
                      <div className="p-3 bg-[#0E0E13] border border-white/10">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-white/10">
                          <div className="flex items-center gap-1.5 font-semibold text-[#F7F4EE] min-w-0">
                            <Ruler className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            <span>3. Shalwar (Trouser / Bottom)</span>
                          </div>
                          <span className="font-mono text-[11px] font-medium text-[#D4AF37] bg-[#14141A] px-2 py-0.5 border border-[#D4AF37]/30 shrink-0">
                            {trouserCut.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#B8B0A2] mt-1.5 leading-relaxed">
                          {trouserCut.detail ? `${trouserCut.detail}. ` : ''}
                          Solid dyed matched cambric, silk, or cotton trouser cut suitable for shalwar, culottes, or straight trousers.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-5 pb-5 border-b border-white/10">
                {product.colorOptions && product.colorOptions.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 font-bold uppercase tracking-[0.14em] text-[#F7F4EE]">
                        <Palette className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                        <span>Fabric Colour &amp; Shade</span>
                      </div>
                      <span className="font-semibold text-[#D4AF37] text-xs">{selectedColor}</span>
                    </div>

                    <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {product.colorOptions.map((opt) => {
                        const isSelected = selectedColor === opt.name;
                        return (
                          <button
                            key={opt.name}
                            type="button"
                            onClick={() => {
                              setSelectedColor(opt.name);
                              setSelectedColorHex(opt.hex);
                            }}
                            className={`flex items-center gap-2 p-2.5 border text-left transition-colors min-w-0 ${
                              isSelected
                                ? 'border-[#D4AF37] bg-[#14141A]'
                                : 'border-white/15 bg-[#0E0E13] hover:border-[#D4AF37]/60'
                            }`}
                          >
                            <span
                              className="w-5 h-5 rounded-full border border-white/25 shrink-0 flex items-center justify-center"
                              style={{ backgroundColor: opt.hex }}
                            >
                              {isSelected && <Check className="w-3 h-3 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <span className="block text-xs font-medium text-[#F7F4EE] break-words leading-tight">
                                {opt.name}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="p-3 bg-[#0E0E13] border border-white/10 flex items-center gap-3">
                      <span
                        className="w-8 h-8 rounded-full border border-white/25 shrink-0"
                        style={{ backgroundColor: selectedColorHex }}
                      />
                      <div className="text-xs text-[#B8B0A2] min-w-0">
                        <strong className="text-[#F7F4EE] block break-words">
                          Selected Shade: {selectedColor}
                        </strong>
                        <span className="text-[11px] text-[#8C8478]">
                          Vat-dyed reactive fastness across washes.
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div className="p-4 bg-[#0E0E13] border border-white/10 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                    <div className="flex items-center gap-1.5 font-bold uppercase tracking-[0.14em] text-[#F7F4EE] min-w-0">
                      <Ruler className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      <span>Men&apos;s Suiting Cut &amp; Yardage</span>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#D4AF37] shrink-0">
                      {product.cutDetails.length}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 text-[11px] pt-1">
                    <div className="min-w-0">
                      <span className="text-[#B8B0A2] block">Fabric Width (Bada Arz):</span>
                      <strong className="text-[#F7F4EE] font-semibold break-words block">
                        {product.cutDetails.width}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[#B8B0A2] block">Weave &amp; Texture:</span>
                      <strong className="text-[#F7F4EE] font-semibold break-words block">
                        {product.weaveType || product.fabric}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[#B8B0A2] block">Fabric Weight:</span>
                      <strong className="text-[#F7F4EE] font-semibold break-words block">
                        {product.fabricWeight || 'Medium Weight'}
                      </strong>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[#B8B0A2] block">Thread Quality:</span>
                      <strong className="text-[#F7F4EE] font-semibold break-words block">
                        {product.threadCount || 'High Count Master Grade'}
                      </strong>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Design & Cut Style Options */}
            {product.designOptions && product.designOptions.length > 0 && (
              <div className="space-y-2.5 pb-4 border-b border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold uppercase tracking-[0.14em] text-[#F7F4EE]">
                    Design &amp; Cut Style
                  </span>
                  <span className="text-[11px] text-[#B8B0A2]">
                    {product.designOptions.length} Options
                  </span>
                </div>

                <div className="space-y-2">
                  {product.designOptions.map((design) => {
                    const isSelected = selectedDesignId === design.id;
                    return (
                      <button
                        key={design.id}
                        type="button"
                        onClick={() => setSelectedDesignId(design.id)}
                        className={`w-full text-left p-3 border transition-colors ${
                          isSelected
                            ? 'border-[#D4AF37] bg-[#14141A]'
                            : 'border-white/15 bg-[#0E0E13] hover:border-[#D4AF37]/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-xs text-[#F7F4EE] min-w-0 break-words">
                            {design.name}
                          </span>
                          {design.additionalPrice ? (
                            <span className="text-[11px] font-mono font-bold text-[#D4AF37] shrink-0">
                              +{formatPrice(design.additionalPrice)}
                            </span>
                          ) : (
                            <span className="text-[10px] text-[#B8B0A2] font-medium uppercase tracking-wider shrink-0">
                              Included
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#B8B0A2] mt-1 leading-normal font-sans">
                          {design.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Quantity Selector & Purchase CTAs */}
            <div className="space-y-4 pt-2">
              <div className="flex items-center gap-4">
                <span className="text-xs font-bold uppercase tracking-[0.14em] text-[#F7F4EE]">
                  Quantity
                </span>
                <div className="flex items-center border border-white/20 bg-[#121216]">
                  <button
                    type="button"
                    disabled={!isAvailable}
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    className="w-10 h-10 text-base hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors disabled:opacity-40"
                    aria-label="Decrease quantity"
                  >
                    −
                  </button>
                  <span className="px-4 text-xs font-mono font-bold tabular-nums text-[#D4AF37]">
                    {isAvailable ? quantity : 0}
                  </span>
                  <button
                    type="button"
                    disabled={!isAvailable || quantity >= maxOrderableQty}
                    onClick={() => setQuantity(Math.min(maxOrderableQty, quantity + 1))}
                    className="w-10 h-10 text-base hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors disabled:opacity-40"
                    aria-label="Increase quantity"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={!isAvailable}
                    onClick={() =>
                      addToCart(product, quantity, {
                        selectedColor,
                        selectedColorHex,
                        selectedDesign: activeDesign?.name || 'Standard Cut',
                      })
                    }
                    className="w-full min-h-[48px] py-3.5 px-5 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-45 disabled:cursor-not-allowed text-[#060608] text-[11px] font-bold tracking-[0.16em] uppercase transition-colors flex items-center justify-center gap-2"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>{isAvailable ? `Add to Bag · ${formatPrice(totalPrice)}` : 'Sold Out'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={!isAvailable}
                    onClick={handleBuyNow}
                    className="w-full min-h-[48px] py-3.5 px-5 border border-[#D4AF37] bg-transparent hover:bg-[#D4AF37]/15 disabled:opacity-45 disabled:cursor-not-allowed text-[#D4AF37] text-[11px] font-bold tracking-[0.16em] uppercase transition-colors flex items-center justify-center gap-2"
                  >
                    <span>Buy Now</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleDirectWhatsAppBuy}
                  className="w-full min-h-[46px] py-3.5 px-6 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] text-[11px] font-bold tracking-[0.16em] uppercase transition-colors flex items-center justify-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Order via WhatsApp (0334-6565636)</span>
                </button>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#B8B0A2]">
                <div className="flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                  <span>Nationwide Express COD Dispatch</span>
                </div>
                <span>Free Shipping over {formatPrice(storeSettings?.freeShippingThreshold ?? 5000)}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Tabbed Technical & Care Specifications */}
        <div id="product-tabs-section" className="mt-16 sm:mt-20 border-t border-white/10 pt-12">
          <div className="flex flex-wrap border-b border-white/10 gap-x-6 gap-y-2.5 pb-0.5">
            {(
              [
                { id: 'care', label: 'Fabric Details & Care' },
                { id: 'guide', label: 'Suiting Cut & Dimensions' },
                { id: 'heritage', label: 'Niaz Guarantee' },
                { id: 'reviews', label: `Customer Reviews (${stats.totalReviews})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`pb-3 text-[11px] sm:text-xs font-bold tracking-[0.16em] uppercase transition-colors border-b-2 ${
                  activeTab === tab.id
                    ? 'border-[#D4AF37] text-[#D4AF37]'
                    : 'border-transparent text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="py-8">
            <ProductSpecsTable product={product} activeTab={activeTab} />

            {activeTab === 'reviews' && (
              <ProductReviewsSection
                productId={product.id}
                stats={stats}
                reviews={reviews}
                defaultName={user?.displayName || undefined}
                isSubmittingReview={isSubmittingReview}
                isLoadingReviews={isLoadingReviews}
                hasMoreReviews={hasMoreReviews}
                onLoadMoreReviews={handleLoadMoreReviews}
                onSubmitReview={submitReview}
                onSuccessToast={showToast}
              />
            )}
          </div>
        </div>

        <RelatedProductsStrip
          gender={product.gender}
          relatedProducts={relatedProducts}
          recentlyViewed={recentlyViewed}
          currentProductId={product.id}
          onViewAll={() => navigateTo('shop')}
        />
      </div>
    </div>
  );
};
