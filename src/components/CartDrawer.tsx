import React from 'react';
import { X, Trash2, Plus, Minus, ShoppingBag, MessageCircle, ArrowRight, ShieldCheck, Truck, Check } from 'lucide-react';
import { useShop, formatPKR } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { OptimizedImage } from './OptimizedImage';

export const CartDrawer: React.FC = () => {
  const {
    cart,
    isCartOpen,
    setIsCartOpen,
    updateCartQuantity,
    removeFromCart,
    cartSubtotal,
    cartTotal,
    generateWhatsAppOrderUrl,
    storeSettings,
    currency,
    exchangeRatePkrPerUsd,
    formatPrice,
  } = useShop();

  const { navigateTo } = useNavigation();

  if (!isCartOpen) return null;

  const handleWhatsAppCheckout = () => {
    const url = generateWhatsAppOrderUrl();
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCodCheckout = () => {
    setIsCartOpen(false);
    navigateTo('checkout');
  };

  const handleViewCart = () => {
    setIsCartOpen(false);
    navigateTo('cart');
  };

  const freeShippingThreshold = storeSettings?.freeShippingThreshold ?? 5000;
  const standardShippingFee = storeSettings?.shippingFee ?? 250;
  const freeShippingProgress = Math.min(100, Math.round((cartSubtotal / freeShippingThreshold) * 100));
  const amountNeeded = freeShippingThreshold - cartSubtotal;
  const isFreeShippingUnlocked = amountNeeded <= 0;

  const getItemPrice = (item: any) => {
    let addon = 0;
    if (item.selectedDesign && item.product.designOptions) {
      const opt = item.product.designOptions.find(
        (d: any) => d.name === item.selectedDesign || d.id === item.selectedDesign
      );
      if (opt && opt.additionalPrice) {
        addon = opt.additionalPrice;
      }
    }
    return (item.product.price + addon) * item.quantity;
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      {/* Solid Opacity Backdrop */}
      <div
        className="fixed inset-0 bg-black/80 transition-opacity"
        onClick={() => setIsCartOpen(false)}
      />

      <div className="fixed inset-y-0 right-0 max-w-full flex pl-0 sm:pl-10 w-full sm:w-auto">
        <div className="w-full sm:max-w-md bg-[#0B0B0F] text-[#F7F4EE] shadow-2xl flex flex-col justify-between border-l border-[#D4AF37]/30">
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-white/10 flex items-center justify-between bg-[#060608]">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 bg-[#D4AF37] text-[#060608] flex items-center justify-center">
                <ShoppingBag className="w-4 h-4 stroke-[2]" />
              </div>
              <div>
                <h2 id="cart-drawer-title" className="font-serif text-base font-semibold text-[#F7F4EE]">
                  Shopping Cart
                </h2>
                <p className="text-[10px] tracking-[0.18em] text-[#D4AF37] font-bold uppercase">
                  {cart.reduce((c, i) => c + i.quantity, 0)} {cart.reduce((c, i) => c + i.quantity, 0) === 1 ? 'Item' : 'Items'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsCartOpen(false)}
              className="w-10 h-10 flex items-center justify-center text-[#F7F4EE] hover:text-[#D4AF37] transition-colors"
              aria-label="Close cart drawer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Free Shipping Meter */}
          <div className="bg-[#0E0E13] px-5 py-3 border-b border-white/10 text-xs">
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#F7F4EE]">
                <Truck className="w-3.5 h-3.5 text-[#D4AF37]" />
                {isFreeShippingUnlocked ? (
                  <span className="text-emerald-300 font-semibold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" /> Free Delivery in Pakistan Unlocked
                  </span>
                ) : (
                  <span>
                    Add <strong className="text-[#D4AF37] font-mono">{formatPrice(amountNeeded)}</strong> for Free Delivery
                  </span>
                )}
              </div>
              <span className="text-[10px] text-[#B8B0A2] font-mono">{freeShippingProgress}%</span>
            </div>
            <div className="w-full h-1 bg-[#1C1C24] overflow-hidden">
              <div
                className="h-full bg-[#D4AF37] transition-all duration-500 ease-out"
                style={{ width: `${freeShippingProgress}%` }}
              />
            </div>
          </div>

          {/* Cart Items List */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5">
            {cart.length === 0 ? (
              <div className="py-20 text-center space-y-4">
                <div className="w-16 h-16 mx-auto bg-[#0E0E13] border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
                  <ShoppingBag className="w-7 h-7 stroke-[1.75]" />
                </div>
                <div>
                  <h3 className="font-serif text-xl font-semibold text-[#F7F4EE]">
                    Your Cart is Empty
                  </h3>
                  <p className="text-xs text-[#B8B0A2] mt-1 max-w-xs mx-auto leading-relaxed">
                    View our unstitched women&apos;s embroidered lawn, printed suits, and men&apos;s pure Boski silk.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsCartOpen(false);
                    navigateTo('shop');
                  }}
                  className="px-7 py-3 bg-[#D4AF37] text-[#060608] hover:bg-[#E5C158] text-[11px] font-bold tracking-[0.18em] uppercase transition-colors"
                >
                  Start Shopping
                </button>
              </div>
            ) : (
              cart.map((item) => (
                <div
                  key={`${item.product.id}-${item.selectedColor}-${item.selectedDesign}`}
                  className="flex gap-3.5 p-3.5 bg-[#0E0E13] border border-white/10 relative group"
                >
                  <OptimizedImage
                    src={item.product.primaryImage}
                    alt={item.product.title}
                    width={80}
                    height={96}
                    maxWidth={400}
                    sizes="80px"
                    loading="lazy"
                    pictureClassName="w-20 h-24 shrink-0 border border-white/10 bg-[#14141A] block overflow-hidden"
                    className="w-full h-full object-cover"
                  />

                  <div className="flex-1 flex flex-col justify-between min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <span className="text-[10px] font-bold tracking-[0.14em] uppercase text-[#D4AF37] min-w-0 break-words [overflow-wrap:anywhere]">
                          {item.product.brand || item.product.gender}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            removeFromCart(item.product.id, {
                              selectedColor: item.selectedColor,
                              selectedDesign: item.selectedDesign,
                            })
                          }
                          className="text-[#B8B0A2] hover:text-red-300 transition-colors p-1 shrink-0"
                          title="Remove article"
                          aria-label={`Remove ${item.product.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <h4 className="text-xs font-semibold text-[#F7F4EE] line-clamp-2 break-words [overflow-wrap:anywhere] leading-snug mt-0.5" title={item.product.title}>
                        {item.product.title}
                      </h4>

                      <div className="flex items-start gap-1.5 mt-1 text-[11px] text-[#B8B0A2] min-w-0">
                        {item.selectedColorHex && (
                          <span
                            className="w-2.5 h-2.5 rounded-full border border-white/25 inline-block shrink-0 mt-0.5"
                            style={{ backgroundColor: item.selectedColorHex }}
                          />
                        )}
                        <span className="min-w-0 break-words [overflow-wrap:anywhere] leading-snug">
                          {item.selectedColor || item.product.color} · {item.selectedDesign || 'Standard Cut'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 mt-2 min-w-0">
                      <div className="flex items-center border border-white/20 bg-[#121216] shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            updateCartQuantity(item.product.id, item.quantity - 1, {
                              selectedColor: item.selectedColor,
                              selectedDesign: item.selectedDesign,
                            })
                          }
                          className="w-7 h-7 flex items-center justify-center hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="px-2.5 text-xs font-bold text-[#D4AF37] font-mono">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateCartQuantity(item.product.id, item.quantity + 1, {
                              selectedColor: item.selectedColor,
                              selectedDesign: item.selectedDesign,
                            })
                          }
                          className="w-7 h-7 flex items-center justify-center hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors"
                          aria-label="Increase quantity"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <span className="text-xs font-bold text-[#D4AF37] font-mono break-words">
                        {formatPrice(getItemPrice(item))}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Footer Actions */}
          {cart.length > 0 && (
            <div className="p-4 sm:p-5 border-t border-white/10 bg-[#060608] space-y-3">
              <div className="space-y-1.5 text-xs">
                <div className="flex justify-between items-baseline">
                  <span className="text-[#B8B0A2] uppercase tracking-[0.14em] font-semibold text-[10px]">Subtotal</span>
                  <span className="text-sm font-semibold text-[#F7F4EE] font-mono">
                    {formatPrice(cartSubtotal)}
                  </span>
                </div>

                <div className="flex justify-between items-center text-[11px]">
                  <span className="text-[#B8B0A2] uppercase tracking-[0.14em] font-semibold text-[10px]">Shipping</span>
                  <span className="font-semibold">
                    {isFreeShippingUnlocked ? (
                      <span className="text-emerald-300">FREE DELIVERY</span>
                    ) : (
                      <span className="text-[#F7F4EE] font-mono">{formatPrice(standardShippingFee)}</span>
                    )}
                  </span>
                </div>

                <div className="flex justify-between items-baseline pt-2 border-t border-white/15">
                  <span className="text-[#F7F4EE] font-serif text-base font-semibold">Estimated Total</span>
                  <span className="text-base font-bold text-[#D4AF37] font-mono">
                    {formatPrice(cartTotal)}
                  </span>
                </div>
                {currency === 'USD' && (
                  <p className="text-[10px] text-[#8C8478] text-right font-mono">
                    Market rate 1 USD = ₨ {exchangeRatePkrPerUsd.toFixed(2)} · Settled as {formatPKR(cartTotal)}
                  </p>
                )}
              </div>

              <div className="pt-2 space-y-2">
                <button
                  type="button"
                  onClick={handleCodCheckout}
                  className="w-full min-h-[44px] py-3 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold tracking-[0.18em] uppercase transition-colors flex items-center justify-center gap-2"
                >
                  <span>Proceed to Checkout</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={handleViewCart}
                  className="w-full min-h-[42px] py-2.5 px-4 border border-[#D4AF37]/50 bg-[#0E0E13] hover:border-[#D4AF37] text-[#F7F4EE] text-[11px] font-bold tracking-[0.16em] uppercase transition-colors flex items-center justify-center gap-2"
                >
                  <span>View Shopping Cart</span>
                </button>

                <button
                  type="button"
                  onClick={handleWhatsAppCheckout}
                  className="w-full min-h-[42px] py-2.5 px-4 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] text-[11px] font-bold tracking-[0.14em] uppercase transition-colors flex items-center justify-center gap-2"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Order via WhatsApp (0334-6565636)</span>
                </button>
              </div>

              <p className="text-[10px] text-center text-[#8C8478] pt-1 flex items-center justify-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Original Quality Fabrics · Paris Bazaar, Rawalpindi</span>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
