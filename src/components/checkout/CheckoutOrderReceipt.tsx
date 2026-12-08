import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MessageCircle,
  PackageSearch,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import { formatPKR, useShop } from '../../context/ShopContext';
import { useNavigation } from '../../context/NavigationContext';
import type { Order } from '../../types';

interface CheckoutOrderReceiptProps {
  order: Order;
  whatsappUrl: string;
  onClose: () => void;
}

export const CheckoutOrderReceipt: React.FC<CheckoutOrderReceiptProps> = ({
  order,
  whatsappUrl,
  onClose,
}) => {
  const { currency, formatPrice } = useShop();
  const { navigateTo } = useNavigation();

  const isOfflineQueued = Boolean(order.offlineQueued);

  return (
    <div className="p-5 sm:p-8 space-y-6 bg-[#0B0B0F] text-[#F7F4EE]">
      <div className="text-center space-y-3">
        <div
          className={`w-14 h-14 rounded-full mx-auto flex items-center justify-center border ${
            isOfflineQueued
              ? 'bg-amber-500/15 border-amber-500/30 text-amber-400'
              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
          }`}
        >
          {isOfflineQueued ? (
            <AlertTriangle className="w-7 h-7" />
          ) : (
            <CheckCircle2 className="w-7 h-7" />
          )}
        </div>

        <p className="text-[11px] uppercase tracking-[0.22em] font-semibold text-[#D4AF37]">
          {isOfflineQueued ? 'Offline Queue Notice' : 'Niaz Cloth House · Est. 1970'}
        </p>

        <h3 className="font-serif text-2xl font-bold text-[#F7F4EE]">
          {isOfflineQueued
            ? 'Saved Offline — Pending Confirmation'
            : 'Order Registered Cleanly'}
        </h3>

        <p className="text-xs text-[#B8B0A2] max-w-md mx-auto leading-relaxed">
          {isOfflineQueued
            ? 'Your internet connection was unavailable. This request has been saved locally and will submit automatically for server stock & total verification when you reconnect.'
            : 'Thank you for ordering from Niaz Cloth House, Shop # 166-C Paris Bazaar, Rawalpindi. Save your Order Reference ID below to track dispatch status anytime.'}
        </p>
      </div>

      {/* Reference Card */}
      <div className="bg-[#121216] border border-white/10 p-5 space-y-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div>
            <span className="text-[10px] uppercase tracking-wider text-[#8C8478] font-semibold block">
              Order Reference ID
            </span>
            <span className="font-mono text-base font-bold text-[#D4AF37]">{order.id}</span>
          </div>
          <div className="text-right">
            <span className="text-[10px] uppercase tracking-wider text-[#8C8478] font-semibold block">
              Payment Status
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold bg-[#14141A] border border-[#D4AF37]/40 text-[#F7F4EE]">
              <Clock className="w-3 h-3 text-[#D4AF37]" />
              {order.paymentDetails?.paymentStatus || 'Pending Verification'}
            </span>
          </div>
        </div>

        <div className="space-y-2 text-xs">
          {order.items.map((item, idx) => (
            <div key={idx} className="flex items-center justify-between gap-3 py-1.5 border-b border-white/10 last:border-0">
              <div className="min-w-0">
                <p className="font-semibold text-[#F7F4EE] truncate">{item.product.title}</p>
                <p className="text-[11px] text-[#B8B0A2]">
                  {item.product.fabric} · {item.selectedColor || item.product.color} · Qty: {item.quantity}
                </p>
              </div>
              <span className="font-mono font-semibold text-[#F7F4EE] shrink-0">
                {currency === 'USD'
                  ? formatPrice(item.product.price * item.quantity)
                  : formatPKR(item.product.price * item.quantity)}
              </span>
            </div>
          ))}
        </div>

        <div className="pt-3 border-t border-white/10 space-y-1.5 text-xs">
          <div className="flex justify-between text-[#B8B0A2]">
            <span>Subtotal</span>
            <span className="font-mono text-[#F7F4EE]">{currency === 'USD' ? formatPrice(order.subtotal) : formatPKR(order.subtotal)}</span>
          </div>
          {order.discountTotal && order.discountTotal > 0 ? (
            <div className="flex justify-between text-emerald-400 font-semibold">
              <span>Promotion Savings ({order.promotionTitle})</span>
              <span className="font-mono">-{formatPKR(order.discountTotal)}</span>
            </div>
          ) : null}
          <div className="flex justify-between text-[#B8B0A2]">
            <span>Shipping ({order.customer.city})</span>
            <span className="font-mono text-[#F7F4EE]">
              {order.shipping === 0
                ? 'FREE'
                : currency === 'USD'
                ? formatPrice(order.shipping)
                : formatPKR(order.shipping)}
            </span>
          </div>
          <div className="flex justify-between text-sm font-bold text-[#F7F4EE] pt-2 border-t border-white/10">
            <span>Total ({order.paymentMethod})</span>
            <span className="font-mono text-[#D4AF37]">
              {currency === 'USD' ? `${formatPrice(order.total)} (${formatPKR(order.total)})` : formatPKR(order.total)}
            </span>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <button
          type="button"
          onClick={() => {
            onClose();
            navigateTo('track-order');
          }}
          className="py-3 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
        >
          <PackageSearch className="w-4 h-4 text-[#060608]" />
          <span>Track Order</span>
        </button>

        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="py-3 px-4 bg-[#25D366] hover:bg-[#1FB858] text-[#060608] font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
        >
          <MessageCircle className="w-4 h-4" />
          <span>Confirm on WhatsApp</span>
        </a>

        <button
          type="button"
          onClick={() => window.print()}
          className="py-3 px-4 bg-[#14141A] border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] font-semibold uppercase tracking-wider flex items-center justify-center gap-2 transition-colors"
        >
          <Printer className="w-4 h-4" />
          <span>Print Receipt</span>
        </button>
      </div>

      <div className="flex items-center justify-center gap-2 text-[11px] text-[#B8B0A2]">
        <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
        <span>Phone verification ({order.customer.phone}) is required to inspect order status publicly.</span>
      </div>
    </div>
  );
};
