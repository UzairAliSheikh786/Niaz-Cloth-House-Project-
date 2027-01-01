import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  MessageCircle,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Truck,
} from 'lucide-react';
import { formatPKR, useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { OptimizedImage } from '../components/OptimizedImage';
import type { CartItem } from '../types';

function getItemUnitPrice(item: CartItem): number {
  let addon = 0;
  if (item.selectedDesign && item.product.designOptions) {
    const opt = item.product.designOptions.find(
      (d) => d.name === item.selectedDesign || d.id === item.selectedDesign
    );
    if (opt && opt.additionalPrice) addon = opt.additionalPrice;
  }
  return item.product.price + addon;
}

export const CartPage: React.FC = () => {
  const {
    cart,
    updateCartQuantity,
    removeFromCart,
    clearCart,
    cartSubtotal,
    cartTotal,
    cartCount,
    storeSettings,
    currency,
    exchangeRatePkrPerUsd,
    formatPrice,
    generateWhatsAppOrderUrl,
  } = useShop();
  const { navigateTo } = useNavigation();

  const freeShippingThreshold = storeSettings?.freeShippingThreshold ?? 5000;
  const standardShippingFee = storeSettings?.shippingFee ?? 250;
  const amountNeeded = freeShippingThreshold - cartSubtotal;
  const isFreeShippingUnlocked = cartSubtotal >= freeShippingThreshold;
  const freeShippingProgress = Math.min(
    100,
    Math.round((cartSubtotal / Math.max(1, freeShippingThreshold)) * 100)
  );

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] min-h-[75vh] pb-16">
      <div className="border-b border-white/10 bg-[#0B0B0F]">
        <Breadcrumbs
          items={[
            { name: 'Home', path: '/', page: 'home' },
            { name: 'Shopping Cart', path: '/cart' },
          ]}
        />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-bold">
              Niaz Cloth House · Unstitched Fabrics
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] mt-1">
              Shopping Cart ({cartCount})
            </h1>
          </div>
          <div className="flex items-center gap-4">
            <a
              href="/shop"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('shop');
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#B8B0A2] hover:text-[#D4AF37]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Continue Shopping</span>
            </a>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="text-[11px] uppercase tracking-[0.14em] text-red-300 hover:bg-red-950/60 font-semibold border border-red-500/30 px-3 py-1.5"
              >
                Clear Cart
              </button>
            )}
          </div>
        </div>

        {cart.length === 0 ? (
          <div className="bg-[#0E0E13] border border-white/10 py-20 px-6 text-center space-y-5">
            <div className="w-16 h-16 mx-auto bg-[#14141A] border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
              <ShoppingBag className="w-7 h-7 stroke-[1.75]" />
            </div>
            <div className="space-y-2">
              <h2 className="font-serif text-2xl font-semibold text-[#F7F4EE]">
                Your shopping cart is empty
              </h2>
              <p className="text-xs sm:text-sm text-[#B8B0A2] max-w-md mx-auto leading-relaxed">
                Browse original Chinese Boski silk, Egyptian cotton Latha, Kamalia Khaddar, and embroidered 3-piece suits.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigateTo('shop')}
              className="px-8 py-3.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold uppercase tracking-[0.18em] transition-colors"
            >
              Start Shopping
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Cart Line Items */}
            <div className="lg:col-span-8 space-y-4">
              {/* Free shipping indicator */}
              <div className="bg-[#0E0E13] border border-white/10 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-medium text-[#F7F4EE]">
                    <Truck className="w-4 h-4 text-[#D4AF37]" />
                    {isFreeShippingUnlocked ? (
                      <span className="text-emerald-300 inline-flex items-center gap-1 font-semibold">
                        <Check className="w-3.5 h-3.5" /> Free Delivery Across Pakistan Unlocked
                      </span>
                    ) : (
                      <span>
                        Add <strong className="text-[#D4AF37] font-mono">{formatPrice(amountNeeded)}</strong> more for free delivery in Pakistan
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[#B8B0A2]">{freeShippingProgress}%</span>
                </div>
                <div className="w-full h-1.5 bg-[#1C1C24] overflow-hidden">
                  <div
                    className="h-full bg-[#D4AF37] transition-all duration-500"
                    style={{ width: `${freeShippingProgress}%` }}
                  />
                </div>
              </div>

              {cart.map((item) => {
                const unitPrice = getItemUnitPrice(item);
                const lineSubtotal = unitPrice * item.quantity;
                const stockCap =
                  typeof item.product.stockQuantity === 'number'
                    ? item.product.stockQuantity
                    : item.product.inStock
                    ? 25
                    : 0;
                const isAtStockCap = stockCap > 0 && item.quantity >= stockCap;

                return (
                  <article
                    key={`${item.product.id}-${item.selectedColor || ''}-${item.selectedDesign || ''}`}
                    className="bg-[#0E0E13] border border-white/10 p-4 sm:p-5 flex flex-col sm:flex-row gap-4 sm:gap-5"
                  >
                    <a
                      href={`/product/${item.product.slug}`}
                      onClick={(e) => {
                        e.preventDefault();
                        navigateTo('product-detail', {
                          id: item.product.id,
                          slug: item.product.slug,
                        });
                      }}
                      className="w-24 h-28 sm:w-28 sm:h-36 shrink-0 border border-white/10 bg-[#14141A] overflow-hidden block"
                    >
                      <OptimizedImage
                        src={item.product.primaryImage}
                        alt={item.product.title}
                        width={112}
                        height={144}
                        maxWidth={400}
                        sizes="112px"
                        className="w-full h-full object-cover"
                      />
                    </a>

                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <span className="text-[10px] uppercase tracking-[0.16em] font-bold text-[#D4AF37] block">
                            {item.product.fabric} · {item.product.gender}
                          </span>
                          <a
                            href={`/product/${item.product.slug}`}
                            onClick={(e) => {
                              e.preventDefault();
                              navigateTo('product-detail', {
                                id: item.product.id,
                                slug: item.product.slug,
                              });
                            }}
                            className="font-serif text-lg font-semibold text-[#F7F4EE] hover:text-[#D4AF37] transition-colors block leading-snug"
                          >
                            {item.product.title}
                          </a>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#B8B0A2]">
                            {item.selectedColorHex && (
                              <span
                                className="w-3 h-3 rounded-full border border-white/25 inline-block shrink-0"
                                style={{ backgroundColor: item.selectedColorHex }}
                              />
                            )}
                            <span>{item.selectedColor || item.product.color}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.selectedDesign || item.product.cutDetails?.length || 'Standard Cut'}</span>
                          </div>
                          <p className="text-[11px] font-mono text-[#B8B0A2]">
                            Unit Price: {formatPrice(unitPrice)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            removeFromCart(item.product.id, {
                              selectedColor: item.selectedColor,
                              selectedDesign: item.selectedDesign,
                            })
                          }
                          className="p-2 text-[#B8B0A2] hover:text-red-300 hover:bg-red-950/60 transition-colors shrink-0"
                          aria-label={`Remove ${item.product.title} from cart`}
                          title="Remove item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/10">
                        <div className="flex items-center gap-3">
                          <div className="flex items-center border border-white/20 bg-[#121216]">
                            <button
                              type="button"
                              onClick={() =>
                                updateCartQuantity(item.product.id, item.quantity - 1, {
                                  selectedColor: item.selectedColor,
                                  selectedDesign: item.selectedDesign,
                                })
                              }
                              className="w-9 h-9 flex items-center justify-center hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors"
                              aria-label="Decrease quantity"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span
                              className="px-4 text-xs font-mono font-bold text-[#D4AF37] tabular-nums"
                              data-testid="cart-item-qty"
                            >
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={isAtStockCap}
                              onClick={() =>
                                updateCartQuantity(item.product.id, item.quantity + 1, {
                                  selectedColor: item.selectedColor,
                                  selectedDesign: item.selectedDesign,
                                })
                              }
                              className="w-9 h-9 flex items-center justify-center hover:bg-[#1C1C24] text-[#F7F4EE] transition-colors disabled:opacity-40"
                              aria-label="Increase quantity"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {typeof item.product.stockQuantity === 'number' && (
                            <span className="text-[11px] text-[#B8B0A2]">
                              {item.product.stockQuantity > 0
                                ? `${item.product.stockQuantity} in stock`
                                : 'Out of stock'}
                            </span>
                          )}
                        </div>

                        <div className="text-right">
                          <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] block">
                            Subtotal
                          </span>
                          <span className="font-mono text-base font-bold text-[#D4AF37]">
                            {formatPrice(lineSubtotal)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Order Summary Sidebar */}
            <aside className="lg:col-span-4">
              <div className="bg-[#0E0E13] border border-[#D4AF37]/30 p-6 space-y-5 sticky top-28">
                <h2 className="font-serif text-xl font-semibold text-[#F7F4EE] border-b border-white/10 pb-3">
                  Order Summary
                </h2>

                <div className="space-y-2.5 text-xs">
                  <div className="flex justify-between items-baseline">
                    <span className="text-[#B8B0A2]">Items Subtotal ({cartCount})</span>
                    <span className="font-mono font-semibold text-[#F7F4EE]">
                      {formatPrice(cartSubtotal)}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline">
                    <span className="text-[#B8B0A2]">Delivery (Pakistan)</span>
                    <span className="font-mono font-semibold">
                      {isFreeShippingUnlocked ? (
                        <span className="text-emerald-300">FREE</span>
                      ) : (
                        <span className="text-[#F7F4EE]">{formatPrice(standardShippingFee)}</span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline pt-3 border-t border-white/15">
                    <span className="font-serif text-lg font-semibold text-[#F7F4EE]">
                      Estimated Total
                    </span>
                    <span className="font-mono text-xl font-bold text-[#D4AF37]">
                      {formatPrice(cartTotal)}
                    </span>
                  </div>
                  {currency === 'USD' && (
                    <p className="text-[10px] text-[#8C8478] text-right font-mono">
                      1 USD = ₨ {exchangeRatePkrPerUsd.toFixed(2)} · Settled as {formatPKR(cartTotal)}
                    </p>
                  )}
                </div>

                <div className="space-y-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => navigateTo('checkout')}
                    className="w-full min-h-[46px] py-3.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold uppercase tracking-[0.18em] flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Proceed to Checkout</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <a
                    href={generateWhatsAppOrderUrl()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] py-3 px-4 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] text-[11px] font-bold uppercase tracking-[0.16em] flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>Order via WhatsApp</span>
                  </a>
                </div>

                <p className="text-[11px] text-[#8C8478] flex items-center justify-center gap-1.5 text-center pt-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                  <span>Prices and stock are confirmed when you place your order.</span>
                </p>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
};
