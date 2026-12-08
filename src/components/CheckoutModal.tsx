import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatPKR, useShop } from '../context/ShopContext';
import type { CustomerDetails, Order, PaymentMethod } from '../types';
import { CheckoutShippingForm } from './checkout/CheckoutShippingForm';
import {
  CheckoutPaymentSelector,
  type GatewayCapabilitiesState,
} from './checkout/CheckoutPaymentSelector';
import { CheckoutOrderReceipt } from './checkout/CheckoutOrderReceipt';

export const CheckoutModal: React.FC = () => {
  const {
    isCheckoutOpen,
    setIsCheckoutOpen,
    cart,
    cartSubtotal,
    createOrder,
    generateWhatsAppOrderUrl,
    storeSettings,
    currency,
    formatPrice,
  } = useShop();

  const [destinationType, setDestinationType] = useState<'domestic' | 'international'>('domestic');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash on Delivery');
  const [capabilities, setCapabilities] = useState<GatewayCapabilitiesState | null>(null);
  const [walletNumber, setWalletNumber] = useState('');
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
    if (!isCheckoutOpen) return;
    setCheckoutError(null);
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
  }, [isCheckoutOpen]);

  const freeShippingThreshold = storeSettings?.freeShippingThreshold ?? 5000;
  const domesticFee = storeSettings?.shippingFee ?? 250;
  const intlFee = storeSettings?.internationalShippingFee ?? 4500;

  const shippingFee = useMemo(() => {
    if (destinationType === 'international') return intlFee;
    return cartSubtotal >= freeShippingThreshold ? 0 : domesticFee;
  }, [cartSubtotal, destinationType, domesticFee, freeShippingThreshold, intlFee]);

  const totalPayable = cartSubtotal + shippingFee;

  if (!isCheckoutOpen) return null;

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

    setIsSubmitting(true);
    try {
      const order = await createOrder(
        {
          ...formData,
          isInternational: destinationType === 'international',
          country: destinationType === 'domestic' ? 'Pakistan' : formData.country || 'International',
        },
        paymentMethod,
        {
          senderNumber: walletNumber.trim() || undefined,
          transactionId: transactionId.trim() || undefined,
        }
      );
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

  const handleClose = () => {
    setCompletedOrder(null);
    setCheckoutError(null);
    setIsCheckoutOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="checkout-modal-title"
    >
      <div className="bg-[#0E0E13] max-w-4xl w-full border border-[#D4AF37]/30 shadow-2xl overflow-hidden my-4 sm:my-6 animate-in zoom-in-95 duration-200 max-h-[94vh] flex flex-col">
        {/* Header Bar */}
        <div className="bg-[#060608] text-[#F7F4EE] px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/50 flex items-center justify-center text-[#D4AF37]">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h2 id="checkout-modal-title" className="font-serif text-base sm:text-lg font-bold tracking-wide text-[#F7F4EE]">
                {completedOrder ? 'Order Confirmation Receipt' : 'Secure Checkout · Niaz Cloth House'}
              </h2>
              <p className="text-[11px] text-[#B8B0A2]">
                Server-verified inventory &amp; pricing · Shop # 166-C Paris Bazaar, Rawalpindi
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="p-2 text-[#B8B0A2] hover:text-[#F7F4EE] hover:bg-white/10 transition-colors"
            aria-label="Close checkout"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1">
          {completedOrder ? (
            <CheckoutOrderReceipt
              order={completedOrder}
              whatsappUrl={generateWhatsAppOrderUrl(completedOrder.customer)}
              onClose={handleClose}
            />
          ) : (
            <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12">
              {/* Left Column: Shipping & Payment (7 cols) */}
              <div className="lg:col-span-7 p-5 sm:p-6 space-y-6 bg-[#0E0E13]">
                {checkoutError && (
                  <div
                    role="alert"
                    className="p-4 bg-red-500/15 border border-red-500/30 text-red-200 space-y-2.5 text-xs"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-red-300">Order Could Not Be Completed</p>
                        <p className="text-red-200 mt-0.5 leading-relaxed">{checkoutError}</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setCheckoutError(null);
                          setPaymentMethod('Cash on Delivery');
                        }}
                        className="px-3 py-1.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] font-semibold hover:border-[#D4AF37]"
                      >
                        Choose Cash on Delivery
                      </button>
                      <a
                        href={generateWhatsAppOrderUrl(formData)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] font-bold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Order Through WhatsApp</span>
                      </a>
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
                  transactionId={transactionId}
                  onTransactionIdChange={setTransactionId}
                  copiedField={copiedField}
                  onCopy={handleCopy}
                />
              </div>

              {/* Right Column: Order Summary & Submit (5 cols) */}
              <div className="lg:col-span-5 bg-[#0B0B0F] border-t lg:border-t-0 lg:border-l border-white/10 p-5 sm:p-6 flex flex-col justify-between space-y-5">
                <div className="space-y-4">
                  <h3 className="font-serif text-base font-bold text-[#F7F4EE] border-b border-white/10 pb-2">
                    Order Summary ({cart.reduce((s, i) => s + i.quantity, 0)} Items)
                  </h3>

                  <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1 text-xs">
                    {cart.map((item, idx) => (
                      <div key={`${item.product.id}-${idx}`} className="flex items-start justify-between gap-2 pb-2 border-b border-white/10 last:border-0">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#F7F4EE] truncate">{item.product.title}</p>
                          <p className="text-[11px] text-[#B8B0A2]">
                            {item.selectedColor || item.product.color} · Qty {item.quantity}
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

                    <div className="flex justify-between text-[#B8B0A2]">
                      <span>
                        {destinationType === 'international' ? 'International DHL / Skynet' : 'Domestic Courier'}
                      </span>
                      <span className="font-mono font-semibold text-[#F7F4EE]">
                        {shippingFee === 0
                          ? 'FREE'
                          : currency === 'USD'
                          ? formatPrice(shippingFee)
                          : formatPKR(shippingFee)}
                      </span>
                    </div>

                    <div className="flex justify-between items-baseline pt-3 border-t border-white/10">
                      <span className="font-serif text-sm font-bold text-[#F7F4EE]">Payable Total</span>
                      <div className="text-right">
                        <span className="font-mono text-lg font-bold text-[#D4AF37] block">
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
                    className="w-full py-3.5 px-5 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-xs font-bold uppercase tracking-[0.16em] transition-colors flex items-center justify-center gap-2 shadow-md"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin text-[#060608]" />
                        <span>Verifying Stock &amp; Totals...</span>
                      </>
                    ) : (
                      <>
                        <span>Confirm Order via {paymentMethod.split(' ')[0]}</span>
                        <ArrowRight className="w-4 h-4 text-[#060608]" />
                      </>
                    )}
                  </button>

                  <a
                    href={generateWhatsAppOrderUrl(formData)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full py-2.5 px-4 bg-[#14141A] border border-white/15 hover:border-[#25D366] hover:bg-[#1C1C24] text-[#F7F4EE] text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <MessageCircle className="w-4 h-4 text-[#25D366]" />
                    <span>Or Order Directly via WhatsApp (0334-6565636)</span>
                  </a>

                  <p className="text-[11px] text-[#8C8478] flex items-center justify-center gap-1.5 text-center">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                    <span>Final prices, promos &amp; stock are verified server-side.</span>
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
