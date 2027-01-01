import React, { useState, useEffect } from 'react';
import {
  X,
  ShoppingBag,
  MessageCircle,
  Star,
  Check,
  ArrowRight,
  Plus,
  Minus,
} from 'lucide-react';
import { Product, ProductCardItem } from '../types';
import { useShop, formatPKR } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { OptimizedImage } from './OptimizedImage';
import { fetchProductByIdMemoized } from '../services/firestoreProductService';

interface QuickViewModalProps {
  product: ProductCardItem | null;
  isOpen: boolean;
  onClose: () => void;
}

export const QuickViewModal: React.FC<QuickViewModalProps> = ({
  product,
  isOpen,
  onClose,
}) => {
  const { products, addToCart, showToast, recordProductView, currency, formatPrice } = useShop();
  const { navigateTo } = useNavigation();

  const fallbackImage = '/images/hero_niaz_luxury_fabric_1791569218384.jpg';
  const [fullProduct, setFullProduct] = useState<Product | null>(null);
  const [selectedImage, setSelectedImage] = useState<string>('');
  const [quantity, setQuantity] = useState<number>(1);
  const [selectedColor, setSelectedColor] = useState<string>('');
  const [selectedColorHex, setSelectedColorHex] = useState<string>('');
  const [selectedDesignId, setSelectedDesignId] = useState<string>('std');
  const [addedAnimation, setAddedAnimation] = useState(false);

  useEffect(() => {
    if (!product || !isOpen) return;
    let cancelled = false;

    const localMatch =
      ('care' in product ? product : products.find((p) => p.id === product.id)) || null;

    if (localMatch) {
      setFullProduct(localMatch);
      recordProductView(localMatch);
    }

    fetchProductByIdMemoized(product.id, localMatch).then(({ product: resolved }) => {
      if (cancelled || !resolved) return;
      setFullProduct(resolved);
      if (!localMatch) {
        recordProductView(resolved);
      }
    });

    setSelectedImage(product.primaryImage || fallbackImage);
    setQuantity(1);
    setSelectedColor(localMatch?.colorOptions?.[0]?.name || product.color || '');
    setSelectedColorHex(localMatch?.colorOptions?.[0]?.hex || product.colorHex || '#111111');
    setSelectedDesignId(localMatch?.designOptions?.[0]?.id || 'std');
    setAddedAnimation(false);

    return () => {
      cancelled = true;
    };
  }, [product?.id, isOpen, products]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !product) return null;

  const activeProduct = fullProduct || (product as Product);
  const activeDesign = activeProduct.designOptions?.find((d) => d.id === selectedDesignId);
  const additionalPrice = activeDesign?.additionalPrice || 0;
  const unitPrice = activeProduct.price + additionalPrice;
  const totalPrice = unitPrice * quantity;
  const maxStock = activeProduct.stockQuantity ?? (activeProduct.inStock ? 25 : 0);
  const isOutOfStock = !activeProduct.inStock || maxStock <= 0;

  const handleAddToCart = () => {
    if (isOutOfStock) return;
    addToCart(activeProduct, quantity, {
      selectedColor,
      selectedColorHex,
      selectedDesign: activeDesign?.name || 'Standard Cut',
    });
    setAddedAnimation(true);
    showToast(`Added ${quantity}x ${product.title} to your cart`);
    setTimeout(() => {
      setAddedAnimation(false);
      onClose();
    }, 600);
  };

  const handleWhatsAppOrder = () => {
    const priceNote =
      currency === 'USD'
        ? `${formatPKR(totalPrice)} (~${formatPrice(totalPrice)})`
        : formatPKR(totalPrice);
    const waMessage = encodeURIComponent(
      `Hello Niaz Cloth House! I would like to order this suit:\n*${product.title}*\nBrand: ${product.brand || product.gender}\nFabric: ${product.fabric}\nColor: ${selectedColor}\nCut: ${activeDesign?.name || 'Standard'}\nQuantity: ${quantity}\nPrice: ${priceNote}\nSKU: ${product.id}\nPlease confirm availability and shipping details.`
    );
    window.open(`https://wa.me/923346565636?text=${waMessage}`, '_blank', 'noopener,noreferrer');
  };

  const handleViewFullDetails = () => {
    onClose();
    navigateTo('product-detail', { id: product.id, slug: product.slug });
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 flex items-center justify-center p-2 sm:p-4 md:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quickview-title"
    >
      <div className="fixed inset-0" onClick={onClose} />

      <div className="relative bg-[#0E0E13] text-[#F7F4EE] w-full max-w-4xl max-h-[92vh] overflow-y-auto shadow-2xl z-10 border border-[#D4AF37]/40">
        <button
          onClick={onClose}
          className="absolute top-3 right-3 z-30 p-2 bg-[#0B0B0F] hover:bg-[#D4AF37] hover:text-[#060608] transition-colors text-[#F7F4EE] border border-white/15 focus:outline-none"
          aria-label="Close Quick View"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="grid grid-cols-1 md:grid-cols-12 min-h-0">
          <div className="md:col-span-6 bg-[#0B0B0F] p-4 sm:p-6 flex flex-col justify-between border-b md:border-b-0 md:border-r border-white/10">
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#14141A] border border-white/10">
              <OptimizedImage
                src={selectedImage || product.primaryImage || fallbackImage}
                alt={product.title}
                width={600}
                height={800}
                maxWidth={896}
                sizes="(max-width: 768px) 92vw, 420px"
                priority
                showPlaceholder={false}
                fallbackSrc={fallbackImage}
                className="w-full h-full object-cover object-center"
              />
              {product.originalPrice && product.originalPrice > product.price && (
                <div className="absolute top-3 left-3 bg-[#D4AF37] text-[#060608] text-[10px] font-bold tracking-[0.16em] uppercase px-2.5 py-1">
                  Sale
                </div>
              )}
            </div>

            {activeProduct.galleryImages && activeProduct.galleryImages.length > 1 && (
              <div className="flex items-center gap-2 mt-3 overflow-x-auto pb-1">
                {activeProduct.galleryImages.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedImage(img)}
                    className={`w-14 h-18 shrink-0 overflow-hidden border transition-all ${
                      selectedImage === img ? 'border-[#D4AF37] opacity-100' : 'border-white/15 opacity-60 hover:opacity-100'
                    }`}
                  >
                    <OptimizedImage
                      src={img}
                      alt={`Thumbnail ${idx + 1}`}
                      width={56}
                      height={72}
                      maxWidth={400}
                      sizes="64px"
                      loading="lazy"
                      fallbackSrc={fallbackImage}
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="md:col-span-6 p-5 sm:p-8 flex flex-col justify-between space-y-5 min-w-0 bg-[#0E0E13]">
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2 mb-2 min-w-0 pr-8">
                <span className="text-[11px] font-semibold tracking-[0.2em] uppercase text-[#D4AF37] truncate">
                  {product.brand || product.gender}
                </span>
                {product.rating && (
                  <div className="flex items-center gap-1 text-xs font-semibold text-[#F7F4EE] shrink-0">
                    <Star className="w-3.5 h-3.5 fill-[#D4AF37] text-[#D4AF37]" />
                    <span>{product.rating.toFixed(1)}</span>
                  </div>
                )}
              </div>

              <h2 id="quickview-title" className="font-serif text-xl sm:text-2xl font-semibold text-[#F7F4EE] leading-snug">
                {product.title}
              </h2>

              <p className="text-xs text-[#B8B0A2] mt-1">
                {product.subtitle || `${product.fabric} · Unstitched Fabric`}
              </p>

              <div className="mt-4 pt-3.5 border-t border-white/10 flex flex-wrap items-baseline gap-2.5">
                <span className="text-2xl font-semibold text-[#D4AF37] tabular-nums">
                  {formatPrice(unitPrice)}
                </span>
                {product.originalPrice && product.originalPrice > product.price && (
                  <span className="text-sm text-[#8C8478] line-through tabular-nums">
                    {formatPrice(product.originalPrice + additionalPrice)}
                  </span>
                )}
                <span
                  className={`text-[10px] font-semibold tracking-[0.12em] uppercase px-2 py-0.5 sm:ml-auto border ${
                    isOutOfStock
                      ? 'text-red-300 bg-red-500/15 border-red-500/30'
                      : 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30'
                  }`}
                >
                  {isOutOfStock ? 'Out of Stock' : `In Stock (${maxStock})`}
                </span>
              </div>

              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 mt-4 text-[11px] bg-[#121216] p-3.5 border border-white/10">
                <div className="min-w-0">
                  <span className="text-[#8C8478] uppercase tracking-[0.1em] text-[10px] block">Cut Length</span>
                  <span className="font-semibold text-[#F7F4EE]">{product.cutDetails.length}</span>
                </div>
                <div className="min-w-0">
                  <span className="text-[#8C8478] uppercase tracking-[0.1em] text-[10px] block">Width (Arz)</span>
                  <span className="font-semibold text-[#F7F4EE]">{product.cutDetails.width}</span>
                </div>
                <div className="min-w-0">
                  <span className="text-[#8C8478] uppercase tracking-[0.1em] text-[10px] block">Fabric Type</span>
                  <span className="font-semibold text-[#F7F4EE]">{product.fabric}</span>
                </div>
                <div className="min-w-0">
                  <span className="text-[#8C8478] uppercase tracking-[0.1em] text-[10px] block">Product Code</span>
                  <span className="font-mono font-semibold text-[#D4AF37] uppercase">{product.id}</span>
                </div>
              </div>

              {activeProduct.colorOptions && activeProduct.colorOptions.length > 0 && (
                <div className="mt-4 space-y-2">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold uppercase tracking-[0.12em] text-[#C8C0B2]">Color / Shade:</span>
                    <span className="font-semibold text-[#D4AF37]">{selectedColor}</span>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {activeProduct.colorOptions.map((opt) => (
                      <button
                        key={opt.name}
                        type="button"
                        onClick={() => {
                          setSelectedColor(opt.name);
                          setSelectedColorHex(opt.hex);
                        }}
                        className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs border transition-colors ${
                          selectedColor === opt.name
                            ? 'border-[#D4AF37] bg-[#1C1C24] text-[#F7F4EE] font-semibold'
                            : 'border-white/15 bg-[#121216] text-[#B8B0A2] hover:border-[#D4AF37]/60'
                        }`}
                        title={opt.name}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full border border-white/25 shrink-0"
                          style={{ backgroundColor: opt.hex }}
                        />
                        <span>{opt.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {activeProduct.designOptions && activeProduct.designOptions.length > 1 && (
                <div className="mt-4 space-y-2">
                  <span className="block text-xs font-semibold uppercase tracking-[0.12em] text-[#C8C0B2]">
                    Cut Option:
                  </span>
                  <div className="space-y-1.5">
                    {activeProduct.designOptions.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => setSelectedDesignId(d.id)}
                        className={`w-full text-left p-2.5 border text-xs flex flex-wrap items-center justify-between gap-2 transition-colors ${
                          selectedDesignId === d.id
                            ? 'border-[#D4AF37] bg-[#1C1C24] text-[#F7F4EE] font-semibold'
                            : 'border-white/15 bg-[#121216] text-[#B8B0A2] hover:border-[#D4AF37]/60'
                        }`}
                      >
                        <span>{d.name}</span>
                        {d.additionalPrice ? (
                          <span className="text-[#D4AF37] font-mono shrink-0">+{formatPrice(d.additionalPrice)}</span>
                        ) : (
                          <span className="text-[10px] text-[#8C8478] uppercase shrink-0">Included</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-4 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#C8C0B2]">Quantity:</span>
                <div className="flex items-center border border-white/15 bg-[#121216]">
                  <button
                    type="button"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    className="p-2 hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors"
                    aria-label="Decrease quantity"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-4 text-xs font-mono font-bold tabular-nums text-[#F7F4EE]">{quantity}</span>
                  <button
                    type="button"
                    disabled={isOutOfStock || quantity >= maxStock}
                    onClick={() => setQuantity(Math.min(Math.max(1, maxStock), quantity + 1))}
                    className="p-2 hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors disabled:opacity-40"
                    aria-label="Increase quantity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-2.5 pt-4 border-t border-white/10">
              <button
                type="button"
                onClick={handleAddToCart}
                disabled={addedAnimation || isOutOfStock}
                className="w-full py-3.5 px-6 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold tracking-[0.16em] uppercase transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isOutOfStock ? (
                  <span>Out of Stock</span>
                ) : addedAnimation ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Added to Cart</span>
                  </>
                ) : (
                  <>
                    <ShoppingBag className="w-4 h-4" />
                    <span>Add to Cart · {formatPrice(totalPrice)}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleWhatsAppOrder}
                className="w-full py-3 px-6 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] text-xs font-bold tracking-[0.14em] uppercase transition-colors flex items-center justify-center gap-2"
              >
                <MessageCircle className="w-4 h-4" />
                <span>Instant Order on WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleViewFullDetails}
                className="w-full py-2 text-center text-xs font-semibold uppercase tracking-[0.14em] text-[#D4AF37] hover:text-[#E5C158] hover:underline flex items-center justify-center gap-1 transition-colors pt-1"
              >
                <span>View Full Fabric Details &amp; Care Guide</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
