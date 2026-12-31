import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  PackageCheck,
  PackageSearch,
  Phone,
  Search,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { formatPKR, useShop, type OrderTrackingResponse } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';

const TRACKING_MILESTONES = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered'] as const;

export const OrderTrackingPage: React.FC = () => {
  const { trackOrder } = useShop();
  const { navigateTo } = useNavigation();

  const [orderId, setOrderId] = useState('');
  const [phone, setPhone] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OrderTrackingResponse | null>(null);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);

    if (!orderId.trim() || phone.replace(/\D/g, '').length < 7) {
      setError('Please enter your Order Reference ID and at least 7 digits of your order phone number.');
      return;
    }

    setIsLoading(true);
    try {
      const data = await trackOrder(orderId, phone);
      setResult(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Order not found or phone number did not match our records.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const activeMilestoneIndex = result
    ? TRACKING_MILESTONES.indexOf(result.status as (typeof TRACKING_MILESTONES)[number])
    : -1;

  return (
    <div className="min-h-[80vh] bg-[#060608] text-[#F7F4EE] py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto space-y-8">
        <button
          type="button"
          onClick={() => navigateTo('shop')}
          className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.14em] text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
        >
          <ArrowLeft className="w-4 h-4 text-[#D4AF37]" />
          <span>Back to Unstitched Catalog</span>
        </button>

        <div className="bg-[#0E0E13] border border-white/10 p-6 sm:p-10 space-y-8">
          <div className="border-b border-white/10 pb-6 space-y-2">
            <span className="text-[11px] uppercase tracking-[0.22em] font-semibold text-[#D4AF37] block">
              Customer Dispatch Verification
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] tracking-tight">
              Track Your Niaz Cloth House Order
            </h1>
            <p className="text-xs sm:text-sm text-[#B8B0A2] leading-relaxed">
              To protect your privacy, both your Order Reference ID and matching customer phone number are required before order timeline details are displayed.
            </p>
          </div>

          <form onSubmit={handleTrack} className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end text-xs">
            <div className="sm:col-span-5">
              <label className="block font-semibold uppercase tracking-[0.1em] text-[10px] text-[#C8C0B2] mb-2">
                Order Reference ID *
              </label>
              <div className="relative">
                <PackageSearch className="w-4 h-4 text-[#8C8478] absolute left-3 top-3" />
                <input
                  type="text"
                  required
                  value={orderId}
                  onChange={(e) => setOrderId(e.target.value)}
                  placeholder="e.g. NCH-70-XXXXXXXX"
                  className="w-full py-2.5 pl-9 pr-3 bg-[#121216] border border-white/15 font-mono text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            <div className="sm:col-span-4">
              <label className="block font-semibold uppercase tracking-[0.1em] text-[10px] text-[#C8C0B2] mb-2">
                Order Phone (last 7+ digits) *
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-[#8C8478] absolute left-3 top-3" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="03XX-XXXXXXX"
                  className="w-full py-2.5 pl-9 pr-3 bg-[#121216] border border-white/15 font-mono text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>

            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] font-bold uppercase tracking-[0.14em] flex items-center justify-center gap-2 transition-colors"
              >
                <Search className="w-3.5 h-3.5" />
                <span>{isLoading ? 'Verifying...' : 'Track Order'}</span>
              </button>
            </div>
          </form>

          {error && (
            <div role="alert" className="p-4 bg-red-500/15 border border-red-500/30 text-xs text-red-300 flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="pt-6 border-t border-white/10 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 bg-[#0B0B0F] p-5 border border-[#D4AF37]/30">
                <div>
                  <span className="text-[10px] uppercase tracking-[0.16em] text-[#B8B0A2] block">
                    Verified Order Reference
                  </span>
                  <span className="font-mono text-lg font-bold text-[#D4AF37]">{result.id}</span>
                  <span className="block text-[11px] text-[#B8B0A2] mt-0.5">
                    Destination: {result.city} · {new Date(result.date).toLocaleDateString('en-PK')}
                  </span>
                </div>

                <div className="text-right space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-[#D4AF37] text-[#060608] text-[11px] font-bold uppercase tracking-[0.14em]">
                    <Truck className="w-3.5 h-3.5" />
                    <span>{result.status}</span>
                  </span>
                  <span className="block text-[11px] text-[#B8B0A2]">
                    Payment: <strong className="text-[#F7F4EE]">{result.paymentStatus}</strong> ({result.paymentMethod})
                  </span>
                </div>
              </div>

              {activeMilestoneIndex >= 0 && (
                <div className="grid grid-cols-5 gap-2 text-center">
                  {TRACKING_MILESTONES.map((step, idx) => {
                    const completed = idx <= activeMilestoneIndex;
                    return (
                      <div key={step} className="space-y-2">
                        <div
                          className={`h-1 w-full ${
                            completed ? 'bg-[#D4AF37]' : 'bg-white/15'
                          }`}
                        />
                        <span
                          className={`block text-[10px] font-semibold uppercase tracking-[0.1em] ${
                            completed ? 'text-[#D4AF37]' : 'text-[#8C8478]'
                          }`}
                        >
                          {step}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2.5 text-xs">
                <h2 className="font-serif text-base font-semibold text-[#F7F4EE]">Articles in Order</h2>
                {result.items.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3.5 bg-[#121216] border border-white/10">
                    <div>
                      <p className="font-semibold text-[#F7F4EE]">{item.title}</p>
                      <p className="text-[11px] text-[#B8B0A2]">
                        {item.fabric} {item.selectedColor ? `· ${item.selectedColor}` : ''}
                      </p>
                    </div>
                    <span className="font-mono font-semibold text-[#D4AF37]">Qty × {item.quantity}</span>
                  </div>
                ))}
                <div className="flex justify-between items-center pt-3 border-t border-white/10 text-sm font-semibold text-[#F7F4EE]">
                  <span>Order Total</span>
                  <span className="font-mono text-[#D4AF37]">{formatPKR(result.total)}</span>
                </div>
              </div>

              {result.timeline.length > 0 && (
                <div className="space-y-3">
                  <h2 className="font-serif text-base font-semibold text-[#F7F4EE]">Order Activity Timeline</h2>
                  <div className="space-y-3 border-l border-[#D4AF37]/40 pl-4">
                    {result.timeline.map((evt, idx) => (
                      <div key={idx} className="text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          {idx === 0 ? (
                            <PackageCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                          ) : (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                          )}
                          <span className="font-semibold text-[#F7F4EE]">{evt.status}</span>
                          <span className="text-[10px] font-mono text-[#8C8478] flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {new Date(evt.timestamp).toLocaleString('en-PK')}
                          </span>
                        </div>
                        <p className="text-[#B8B0A2] mt-0.5">{evt.action}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 text-[11px] text-[#B8B0A2] pt-4 border-t border-white/10">
                <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0" />
                <span>Personal street address and phone numbers are masked from public lookups.</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
