import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Plus,
  Search,
  Truck,
  X,
} from 'lucide-react';
import type { Order, OrderStatus, PaymentMethod, Product } from '../../types';
import { DomainOrder } from '../../core';
import { formatPKR } from '../../context/ShopContext';
import { formatDisplayPaymentStatus } from '../checkout/CheckoutOrderReceipt';

const ALL_STATUSES: Array<'All' | OrderStatus> = [
  'All',
  'Pending',
  'Confirmed',
  'Processing',
  'Shipped',
  'Delivered',
  'Cancelled',
  'Failed',
  'Returned',
];

interface AdminOrdersTabProps {
  orders: Order[];
  products: Product[];
  onTransitionStatus: (orderId: string, newStatus: OrderStatus, note?: string) => Promise<void>;
  onCreateManualOrder: (order: Order) => Promise<void>;
  showToast: (msg: string) => void;
}

export const AdminOrdersTab: React.FC<AdminOrdersTabProps> = ({
  orders,
  products,
  onTransitionStatus,
  onCreateManualOrder,
  showToast,
}) => {
  const [statusFilter, setStatusFilter] = useState<'All' | OrderStatus>('All');
  const [paymentFilter, setPaymentFilter] = useState<'All' | 'COD' | 'Online'>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedAuditId, setExpandedAuditId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [isManualModalOpen, setIsManualModalOpen] = useState(false);

  const [manualForm, setManualForm] = useState({
    fullName: '',
    phone: '',
    city: 'Rawalpindi',
    address: '',
    productId: products[0]?.id || '',
    quantity: 1,
    paymentMethod: 'Cash on Delivery' as PaymentMethod,
  });

  const filteredOrders = orders.filter((o) => {
    if (statusFilter !== 'All' && o.status !== statusFilter) return false;
    if (paymentFilter === 'COD' && o.paymentMethod !== 'Cash on Delivery') return false;
    if (paymentFilter === 'Online' && o.paymentMethod !== 'EasyPaisa' && o.paymentMethod !== 'JazzCash') return false;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      o.id.toLowerCase().includes(q) ||
      o.customer.fullName.toLowerCase().includes(q) ||
      o.customer.phone.toLowerCase().includes(q) ||
      o.customer.city.toLowerCase().includes(q)
    );
  });

  const handleTransition = async (orderId: string, nextStatus: OrderStatus) => {
    setBusyOrderId(orderId);
    try {
      await onTransitionStatus(orderId, nextStatus, `Admin changed status to ${nextStatus}`);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.fullName.trim() || !manualForm.phone.trim()) {
      showToast('Customer name and phone are required.');
      return;
    }
    const chosen = products.find((p) => p.id === manualForm.productId) || products[0];
    if (!chosen) {
      showToast('Select a fabric article.');
      return;
    }
    const subtotal = chosen.price * Math.max(1, manualForm.quantity);
    const shipping = subtotal >= 5000 ? 0 : 250;
    const manualOrder: Order = {
      id: `NCH-70-${Date.now().toString().slice(-6)}`,
      date: new Date().toISOString(),
      customer: {
        fullName: manualForm.fullName.trim(),
        phone: manualForm.phone.trim(),
        whatsapp: manualForm.phone.trim(),
        address: manualForm.address.trim() || 'Paris Bazaar Counter Order',
        city: manualForm.city.trim() || 'Rawalpindi',
        country: 'Pakistan',
      },
      items: [{ product: chosen, quantity: Math.max(1, manualForm.quantity), selectedColor: chosen.color }],
      subtotal,
      shipping,
      total: subtotal + shipping,
      status: 'Pending',
      paymentMethod: manualForm.paymentMethod,
    };
    try {
      await onCreateManualOrder(manualOrder);
      setIsManualModalOpen(false);
      setManualForm({
        fullName: '',
        phone: '',
        city: 'Rawalpindi',
        address: '',
        productId: products[0]?.id || '',
        quantity: 1,
        paymentMethod: 'Cash on Delivery',
      });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to record manual order.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-[#0E0E13] border border-white/10 p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#8C8478] absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Order ID, customer name, phone, or city..."
              className="w-full pl-9 pr-3 py-2 bg-[#14141A] border border-white/15 text-xs text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <button
            type="button"
            onClick={() => setIsManualModalOpen(true)}
            className="px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>Record Counter / Phone Order</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex flex-wrap gap-1.5">
            {ALL_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 border font-semibold transition-colors ${
                  statusFilter === st
                    ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37] font-bold'
                    : 'bg-[#121216] text-[#B8B0A2] border-white/10 hover:text-[#F7F4EE] hover:border-white/25'
                }`}
              >
                {st} ({st === 'All' ? orders.length : orders.filter((o) => o.status === st).length})
              </button>
            ))}
          </div>
          <div className="flex gap-1">
            {([
              { id: 'All', label: 'All Payments' },
              { id: 'COD', label: 'COD' },
              { id: 'Online', label: 'Online (EP/JC)' },
            ] as const).map((pm) => (
              <button
                key={pm.id}
                type="button"
                onClick={() => setPaymentFilter(pm.id)}
                className={`px-2.5 py-1 border font-semibold transition-colors ${
                  paymentFilter === pm.id
                    ? 'bg-[#D4AF37]/20 text-[#D4AF37] border-[#D4AF37]/60'
                    : 'bg-[#121216] text-[#B8B0A2] border-white/10 hover:text-[#F7F4EE]'
                }`}
              >
                {pm.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <div className="bg-[#0E0E13] border border-white/10 p-8 text-center text-xs text-[#B8B0A2]">
          <Truck className="w-8 h-8 text-[#D4AF37] mx-auto mb-2" />
          No orders match your current filter.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const domain = new DomainOrder(order);
            const allowedTransitions = domain.getAllowedNextStatuses();
            const isAuditOpen = expandedAuditId === order.id;

            return (
              <div key={order.id} className="bg-[#0E0E13] border border-white/10 p-4 sm:p-5 space-y-3 text-xs">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-sm text-[#F7F4EE]">{order.id}</span>
                      <span className="px-2 py-0.5 bg-[#D4AF37]/15 border border-[#D4AF37]/30 text-[#D4AF37] font-semibold text-[11px]">
                        {order.status}
                      </span>
                      <span className="text-[11px] text-[#8C8478] font-mono">
                        {new Date(order.date).toLocaleString('en-PK')}
                      </span>
                    </div>
                    <p className="text-[#B8B0A2] mt-1">
                      <strong className="text-[#F7F4EE]">{order.customer.fullName}</strong> ·{' '}
                      <span className="font-mono">{order.customer.phone}</span> · {order.customer.city}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-serif text-base font-bold text-[#F7F4EE] mr-2">
                      {formatPKR(order.total)}
                    </span>

                    <select
                      aria-label={`Change status for ${order.id}`}
                      value={order.status}
                      disabled={busyOrderId === order.id || allowedTransitions.length === 0}
                      onChange={(e) => void handleTransition(order.id, e.target.value as OrderStatus)}
                      className="px-2.5 py-1.5 bg-[#14141A] border border-white/15 font-semibold text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                    >
                      <option value={order.status}>{order.status} (Current)</option>
                      {allowedTransitions.map((next) => (
                        <option key={next} value={next}>
                          Move to: {next}
                        </option>
                      ))}
                    </select>

                    <a
                      href={`https://wa.me/${order.customer.phone.replace(/\D/g, '')}?text=${encodeURIComponent(
                        `Assalam-o-Alaikum ${order.customer.fullName}, update on your Niaz Cloth House order ${order.id}: current status is ${order.status}.`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1.5 border border-[#25D366]/40 text-[#25D366] hover:bg-[#25D366]/15 font-semibold inline-flex items-center gap-1 transition-colors"
                    >
                      <span>WhatsApp</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* Items + Payment summary */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-[#B8B0A2]">
                  <div>
                    <span className="font-semibold text-[#F7F4EE]">Items: </span>
                    {order.items.map((it) => `${it.product.title} × ${it.quantity}`).join(' · ')}
                  </div>
                  <div className="font-mono text-[#8C8478] text-right">
                    <div>
                      {order.paymentMethod} ·{' '}
                      <span
                        className={
                          order.paymentDetails?.paymentStatus === 'Paid'
                            ? 'text-emerald-300 font-semibold'
                            : order.paymentDetails?.paymentStatus === 'Failed' ||
                              order.paymentDetails?.paymentStatus === 'Cancelled' ||
                              order.paymentDetails?.paymentStatus === 'Overpaid'
                            ? 'text-red-300 font-semibold'
                            : 'text-[#D4AF37]'
                        }
                      >
                        {formatDisplayPaymentStatus(
                          order.paymentDetails?.paymentStatus,
                          order.paymentMethod
                        )}
                      </span>
                    </div>
                    {Number(order.advanceDiscountAmount) > 0 && (
                      <div className="text-[10px] text-emerald-300 font-semibold">
                        Advance Discount ({order.advanceDiscountPercent || 0}%): -{formatPKR(Number(order.advanceDiscountAmount))}
                      </div>
                    )}
                    <div className="text-[10px] text-[#B8B0A2]">
                      Expected: {formatPKR(order.expectedAmountPkr ?? order.total)} · Received:{' '}
                      {formatPKR(
                        order.verifiedAmountReceivedPkr ??
                          order.paymentDetails?.verifiedAmountReceivedPkr ??
                          (order.paymentDetails?.paymentStatus === 'Paid' ? order.total : 0)
                      )}
                    </div>
                    {(order.balanceDuePkr ?? order.paymentDetails?.balanceDuePkr ?? 0) > 0 && (
                      <div className="text-[10px] text-amber-300 font-semibold">
                        Balance Due: {formatPKR(order.balanceDuePkr ?? order.paymentDetails?.balanceDuePkr ?? 0)}
                      </div>
                    )}
                    {(order.overpaymentPkr ?? order.paymentDetails?.overpaymentPkr ?? 0) > 0 && (
                      <div className="text-[10px] text-red-300 font-semibold">
                        Overpaid (Review): +{formatPKR(order.overpaymentPkr ?? order.paymentDetails?.overpaymentPkr ?? 0)}
                      </div>
                    )}
                    {(order.paymentDetails?.gatewayReference ||
                      order.paymentDetails?.merchantTxnRef ||
                      order.paymentDetails?.transactionId) && (
                      <div className="text-[10px] text-[#B8B0A2]">
                        Ref:{' '}
                        {order.paymentDetails.gatewayReference ||
                          order.paymentDetails.merchantTxnRef ||
                          order.paymentDetails.transactionId}
                      </div>
                    )}
                  </div>
                </div>

                {/* Audit Timeline Toggle */}
                <div>
                  <button
                    type="button"
                    onClick={() => setExpandedAuditId(isAuditOpen ? null : order.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#D4AF37] hover:underline"
                  >
                    {isAuditOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    <span>Order Audit Timeline ({order.auditEvents?.length ?? 0} events)</span>
                  </button>

                  {isAuditOpen && (
                    <div className="mt-2 p-3 bg-[#121216] border border-white/10 space-y-1.5 text-[11px] text-[#B8B0A2]">
                      {(order.auditEvents || []).length === 0 ? (
                        <p className="text-[#8C8478]">No transition events logged yet.</p>
                      ) : (
                        (order.auditEvents || []).map((ev) => (
                          <div key={ev.id} className="flex items-center justify-between gap-2">
                            <span>
                              <strong className="text-[#F7F4EE]">{ev.toStatus}</strong> — {ev.action} ({ev.actorRole}: {ev.actor})
                              {ev.note ? ` · "${ev.note}"` : ''}
                            </span>
                            <span className="font-mono text-[#8C8478] shrink-0">
                              {new Date(ev.timestamp).toLocaleString('en-PK')}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Counter Order Modal */}
      {isManualModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleManualSubmit}
            className="bg-[#0E0E13] border border-white/15 max-w-lg w-full p-6 space-y-4 text-xs text-[#F7F4EE] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-serif text-lg font-bold text-[#F7F4EE]">
                Record Phone / Counter Order
              </h3>
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className="text-[#8C8478] hover:text-[#F7F4EE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#B8B0A2] mb-1">Customer Name *</label>
                <input
                  type="text"
                  required
                  value={manualForm.fullName}
                  onChange={(e) => setManualForm({ ...manualForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#B8B0A2] mb-1">Phone Number *</label>
                <input
                  type="tel"
                  required
                  value={manualForm.phone}
                  onChange={(e) => setManualForm({ ...manualForm, phone: e.target.value })}
                  placeholder="03XX-XXXXXXX"
                  className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#B8B0A2] mb-1">Fabric Article</label>
                <select
                  value={manualForm.productId}
                  onChange={(e) => setManualForm({ ...manualForm, productId: e.target.value })}
                  className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                >
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title} · {formatPKR(p.price)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[#B8B0A2] mb-1">Quantity</label>
                <input
                  type="number"
                  min={1}
                  value={manualForm.quantity}
                  onChange={(e) => setManualForm({ ...manualForm, quantity: Number(e.target.value) })}
                  className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#B8B0A2] mb-1">City</label>
                <input
                  type="text"
                  value={manualForm.city}
                  onChange={(e) => setManualForm({ ...manualForm, city: e.target.value })}
                  className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-[#B8B0A2] mb-1">Delivery Address</label>
                <input
                  type="text"
                  value={manualForm.address}
                  onChange={(e) => setManualForm({ ...manualForm, address: e.target.value })}
                  className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setIsManualModalOpen(false)}
                className="px-4 py-2 bg-[#14141A] border border-white/15 text-[#B8B0A2] hover:text-[#F7F4EE]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider transition-colors"
              >
                Create Order
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
