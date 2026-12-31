import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
} from 'lucide-react';
import { formatPKR, useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import type { CustomerDetails, Order, PaymentMethod } from '../types';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { CheckoutShippingForm } from '../components/checkout/CheckoutShippingForm';
import {
  CheckoutPaymentSelector,
  type GatewayCapabilitiesState,
} from '../components/checkout/CheckoutPaymentSelector';
import { CheckoutOrderReceipt } from '../components/checkout/CheckoutOrderReceipt';

export const CheckoutPage: React.FC = () => {
  const {
    cart,
    cartSubtotal,
    createOrder,
    clearCart,
    refreshCatalogFromServer,
    generateWhatsAppOrderUrl,
    storeSettings,
    currency,
    formatPrice,
  } = useShop();
  const { navigateTo } = useNavigation();

  const [destinationType, setDestinationType] = useState<'domestic' | 'international'>('domestic');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash on Delivery');
  const [capabilities, setCapabilities] = useState<GatewayCapabilitiesState | null>(null);
  const [walletNumber, setWalletNumber] = useState('');
  const [cnicLast6, setCnicLast6] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [consentAgreed, setConsentAgreed] = useState(false);

  const [formData, setFormData] = useState<CustomerDetails>({
    fullName: '',
    phone: '',
    whatsapp: '',
    email: '',
    address: '',
    city: 'Rawalpindi',
    province: 'Punjab',
    country: 'Pakistan',
    isInternational: false,
    postalCode: '',
    notes: '',
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [completedOrder, setCompletedOrder] = useState<Order | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/payments/gateways')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setCapabilities(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const freeShippingThreshold = storeSettings?.freeShippingThreshold ?? 5000;
  const domesticFee = storeSettings?.shippingFee ?? 250;
  const intlFee = storeSettings?.internationalShippingFee ?? 4500;

  const shippingFee = useMemo(() => {
    if (destinationType === 'international') return intlFee;
    return cartSubtotal >= freeShippingThreshold ? 0 : domesticFee;
  }, [cartSubtotal, destinationType, domesticFee, freeShippingThreshold, intlFee]);

  const advanceDiscountEnabled =
    capabilities?.advancePaymentDiscount?.enabled ??
    (storeSettings?.advancePaymentDiscountEnabled !== false);
  const configuredAdvancePct: 3 | 5 =
    capabilities?.advancePaymentDiscount?.percent === 5 ||
    Number(storeSettings?.advancePaymentDiscountPercent) === 5
      ? 5
      : 3;
  const isAdvanceOnlineMethod = paymentMethod === 'EasyPaisa' || paymentMethod === 'JazzCash';
  const isSelectedWalletApiMode =
    (paymentMethod === 'EasyPaisa' && Boolean(capabilities?.easypaisa?.apiConfigured)) ||
    (paymentMethod === 'JazzCash' && Boolean(capabilities?.jazzcash?.apiConfigured));
  const advanceDiscountPercent =
    isAdvanceOnlineMethod && isSelectedWalletApiMode && advanceDiscountEnabled
      ? configuredAdvancePct
      : 0;
  const advanceDiscountAmount =
    advanceDiscountPercent > 0 ? Math.round((cartSubtotal * advanceDiscountPercent) / 100) : 0;

  const totalPayable = Math.max(0, cartSubtotal - advanceDiscountAmount + shippingFee);

  const handleDestinationChange = (nextType: 'domestic' | 'international') => {
    setDestinationType(nextType);
    if (nextType === 'international') {
      setFormData((p) => ({
        ...p,
        country: p.country && p.country !== 'Pakistan' ? p.country : 'United Kingdom (UK)',
        city: p.city === 'Rawalpindi' ? '' : p.city,
        isInternational: true,
      }));
      if (paymentMethod === 'Cash on Delivery') {
        setPaymentMethod('Direct Bank Transfer');
      }
    } else {
      setFormData((p) => ({
        ...p,
        country: 'Pakistan',
        city: p.city || 'Rawalpindi',
        isInternational: false,
      }));
    }
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedField(label);
    setTimeout(() => setCopiedField(null), 2200);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckoutError(null);

    if (cart.length === 0) {
      setCheckoutError('Your shopping bag is empty.');
      return;
    }
    if (!consentAgreed) {
      setCheckoutError('Please confirm delivery data consent before submitting your order.');
      return;
    }
    if (formData.fullName.trim().length < 2 || formData.phone.replace(/\D/g, '').length < 7) {
      setCheckoutError('Please enter your full name and a valid 7+ digit phone number.');
      return;
    }
    if (formData.address.trim().length < 5) {
      setCheckoutError('Please enter a complete street or sector delivery address.');
      return;
    }
    if (!formData.city.trim()) {
      setCheckoutError('Please enter or select your delivery city.');
      return;
    }

    const isEpApi = paymentMethod === 'EasyPaisa' && Boolean(capabilities?.easypaisa?.apiConfigured);
    const isJcApi = paymentMethod === 'JazzCash' && Boolean(capabilities?.jazzcash?.apiConfigured);
    const useLiveWalletApi = isEpApi || isJcApi;

    if (useLiveWalletApi) {
      const mobileDigits = walletNumber.replace(/\D/g, '');
      if (mobileDigits.length < 10) {
        setCheckoutError(`Enter a valid 11-digit ${paymentMethod} mobile account number (03XXXXXXXXX).`);
        return;
      }
      if (isJcApi && !/^\d{6}$/.test(cnicLast6.replace(/\D/g, ''))) {
        setCheckoutError('JazzCash MWALLET v2.0 requires the last 6 digits of your CNIC.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const customerPayload = {
        ...formData,
        isInternational: destinationType === 'international',
        country:
          destinationType === 'domestic' ? 'Pakistan' : formData.country || 'International',
      };

      if (useLiveWalletApi) {
        const resp = await fetch('/api/payments/initiate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            gateway: isJcApi ? 'jazzcash' : 'easypaisa',
            mobileNumber: walletNumber.trim(),
            cnicLast6: isJcApi ? cnicLast6.trim() : undefined,
            customer: customerPayload,
            items: cart.map((i) => ({
              productId: i.product.id,
              quantity: i.quantity,
              selectedColor: i.selectedColor,
              selectedColorHex: i.selectedColorHex,
              selectedDesign: i.selectedDesign,
            })),
            idempotencyKey:
              typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
                ? crypto.randomUUID()
                : `pay-${Date.now()}`,
            currency,
          }),
        });
        const data = await resp.json().catch(() => ({}));
        if (data?.order) {
          setCompletedOrder(data.order as Order);
          clearCart();
          void refreshCatalogFromServer();
          return;
        }
        throw new Error(
          data?.message || data?.error || `${paymentMethod} payment request could not be started.`
        );
      }

      const order = await createOrder(customerPayload, paymentMethod, {
        senderNumber: walletNumber.trim() || undefined,
        transactionId: transactionId.trim() || undefined,
      });
      setCompletedOrder(order);
    } catch (err) {
      setCheckoutError(
        err instanceof Error
          ? err.message
          : 'Your order could not be completed. Please review details or try another payment method.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] min-h-[75vh] pb-16">
      <div className="border-b border-white/10 bg-[#0B0B0F]">
        <Breadcrumbs
          items={[
            { name: 'Home', path: '/', page: 'home' },
            { name: 'Shopping Bag', path: '/cart', page: 'cart' },
            { name: 'Checkout', path: '/checkout' },
          ]}
        />
      </div>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 sm:pt-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#14141A] border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F4EE]">
                {completedOrder ? 'Order Confirmation' : 'Secure Checkout'}
              </h1>
              <p className="text-xs text-[#B8B0A2]">
                Server-verified pricing &amp; stock · Shop # 166-C Paris Bazaar, Rawalpindi
              </p>
            </div>
          </div>

          {!completedOrder && (
            <a
              href="/cart"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('cart');
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.16em] text-[#B8B0A2] hover:text-[#D4AF37]"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Back to Bag</span>
            </a>
          )}
        </div>

        <div className="bg-[#0B0B0F] border border-white/10 overflow-hidden">
          {completedOrder ? (
            <CheckoutOrderReceipt
              order={completedOrder}
              whatsappUrl={generateWhatsAppOrderUrl(completedOrder.customer)}
              onClose={() => navigateTo('shop')}
              onOrderUpdated={(updated) => setCompletedOrder(updated)}
            />
          ) : cart.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-4 bg-[#0E0E13]">
              <div className="w-14 h-14 mx-auto bg-[#14141A] border border-[#D4AF37]/40 flex items-center justify-center text-[#D4AF37]">
                <ShoppingBag className="w-7 h-7 stroke-[1.75]" />
              </div>
              <h2 className="font-serif text-2xl font-semibold text-[#F7F4EE]">
                Your bag is empty
              </h2>
              <p className="text-xs text-[#B8B0A2] max-w-md mx-auto">
                Add at least one unstitched fabric article to your bag before proceeding to checkout.
              </p>
              <button
                type="button"
                onClick={() => navigateTo('shop')}
                className="px-7 py-3 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold uppercase tracking-[0.18em]"
              >
                Browse Catalog
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12">
              <div className="lg:col-span-7 p-5 sm:p-8 space-y-6 bg-[#0B0B0F]">
                {checkoutError && (
                  <div
                    role="alert"
                    className="p-4 bg-red-500/15 border border-red-500/35 text-red-200 space-y-2 text-xs"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold text-red-200">Order Could Not Be Completed</p>
                        <p className="text-red-300 mt-0.5 leading-relaxed">{checkoutError}</p>
                      </div>
                    </div>
                  </div>
                )}

                <CheckoutShippingForm
                  destinationType={destinationType}
                  onDestinationChange={handleDestinationChange}
                  formData={formData}
                  onChange={setFormData}
                  consentAgreed={consentAgreed}
                  onConsentChange={setConsentAgreed}
                />

                <CheckoutPaymentSelector
                  destinationType={destinationType}
                  paymentMethod={paymentMethod}
                  onSelectMethod={setPaymentMethod}
                  capabilities={capabilities}
                  storeSettings={storeSettings}
                  walletNumber={walletNumber}
                  onWalletNumberChange={setWalletNumber}
                  cnicLast6={cnicLast6}
                  onCnicLast6Change={setCnicLast6}
                  transactionId={transactionId}
                  onTransactionIdChange={setTransactionId}
                  copiedField={copiedField}
                  onCopy={handleCopy}
                />
              </div>

              <div className="lg:col-span-5 bg-[#0E0E13] border-t lg:border-t-0 lg:border-l border-white/10 p-5 sm:p-8 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <h2 className="font-serif text-xl font-semibold text-[#F7F4EE] border-b border-white/10 pb-3">
                    Order Summary ({cart.reduce((s, i) => s + i.quantity, 0)} Items)
                  </h2>

                  <div className="space-y-3 max-h-72 overflow-y-auto pr-1 text-xs">
                    {cart.map((item, idx) => (
                      <div
                        key={`${item.product.id}-${idx}`}
                        className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10 last:border-0"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-[#F7F4EE] truncate">{item.product.title}</p>
                          <p className="text-[11px] text-[#B8B0A2]">
                            {item.product.fabric} · {item.selectedColor || item.product.color} · Qty {item.quantity}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-[#D4AF37] shrink-0">
                          {currency === 'USD'
                            ? formatPrice(item.product.price * item.quantity)
                            : formatPKR(item.product.price * item.quantity)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
                    <div className="flex justify-between text-[#B8B0A2]">
                      <span>Fabric Subtotal</span>
                      <span className="font-mono font-semibold text-[#F7F4EE]">
                        {currency === 'USD' ? formatPrice(cartSubtotal) : formatPKR(cartSubtotal)}
                      </span>
                    </div>
                    {advanceDiscountAmount > 0 && (
                      <div className="flex justify-between text-emerald-300 font-semibold">
                        <span>Advance Payment Discount ({advanceDiscountPercent}%)</span>
                        <span className="font-mono">
                          -{currency === 'USD' ? formatPrice(advanceDiscountAmount) : formatPKR(advanceDiscountAmount)}
                        </span>
                      </div>
                    )}
                    {isAdvanceOnlineMethod && !isSelectedWalletApiMode && (
                      <p className="text-[11px] text-[#E8D5A7] bg-[#14141A] border border-[#D4AF37]/30 px-2.5 py-2 leading-snug">
                        Manual wallet transfers have 0% advance discount. Please transfer the exact payable total shown below and enter your TID for verification.
                      </p>
                    )}
                    <div className="flex justify-between text-[#B8B0A2]">
                      <span>
                        {destinationType === 'international'
                          ? 'International DHL / Skynet'
                          : 'Domestic Courier'}
                      </span>
                      <span className="font-mono font-semibold text-[#F7F4EE]">
                        {shippingFee === 0
                          ? 'FREE'
                          : currency === 'USD'
                          ? formatPrice(shippingFee)
                          : formatPKR(shippingFee)}
                      </span>
                    </div>
                    <div className="flex justify-between items-baseline pt-3 border-t border-white/15">
                      <span className="font-serif text-lg font-semibold text-[#F7F4EE]">
                        Payable Total
                      </span>
                      <div className="text-right">
                        <span className="font-mono text-xl font-bold text-[#D4AF37] block">
                          {currency === 'USD' ? formatPrice(totalPayable) : formatPKR(totalPayable)}
                        </span>
                        {currency === 'USD' && (
                          <span className="text-[10px] font-mono text-[#8C8478]">
                            Settled in {formatPKR(totalPayable)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  <button
                    type="submit"
                    disabled={isSubmitting || cart.length === 0}
                    className="w-full min-h-[48px] py-3.5 px-5 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-[11px] font-bold uppercase tracking-[0.18em] transition-colors flex items-center justify-center gap-2"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>
                          {(paymentMethod === 'EasyPaisa' && capabilities?.easypaisa?.apiConfigured) ||
                          (paymentMethod === 'JazzCash' && capabilities?.jazzcash?.apiConfigured)
                            ? `Contacting ${paymentMethod}...`
                            : 'Verifying Stock & Totals...'}
                        </span>
                      </>
                    ) : (
                      <>
                        <span>
                          {(paymentMethod === 'EasyPaisa' && capabilities?.easypaisa?.apiConfigured) ||
                          (paymentMethod === 'JazzCash' && capabilities?.jazzcash?.apiConfigured)
                            ? `Pay Now via ${paymentMethod} (${formatPKR(totalPayable)})`
                            : paymentMethod === 'Cash on Delivery'
                            ? `Place Order (COD · ${formatPKR(totalPayable)})`
                            : `Place Order (${paymentMethod.split(' ')[0]})`}
                        </span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>

                  <a
                    href={generateWhatsAppOrderUrl(formData)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[44px] py-2.5 px-4 bg-[#121216] border border-[#25D366]/50 hover:border-[#25D366] text-[#F7F4EE] text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 text-[#25D366]" />
                    <span>Or Order via WhatsApp (0334-6565636)</span>
                  </a>

                  <p className="text-[11px] text-[#8C8478] flex items-center justify-center gap-1.5 text-center">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    <span>Authoritative server validation prevents duplicate orders &amp; overselling.</span>
                  </p>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
