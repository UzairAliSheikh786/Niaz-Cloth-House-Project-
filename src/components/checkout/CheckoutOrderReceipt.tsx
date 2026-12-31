import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MessageCircle,
  MessageSquare,
  PackageSearch,
  Printer,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { formatPKR, useShop } from '../../context/ShopContext';
import { useNavigation } from '../../context/NavigationContext';
import type { Order } from '../../types';

interface CheckoutOrderReceiptProps {
  order: Order;
  whatsappUrl: string;
  onClose: () => void;
  onOrderUpdated?: (updated: Order) => void;
}

export function formatDisplayPaymentStatus(
  status?: string,
  paymentMethod?: string
): string {
  if (status === 'Paid') return 'Paid';
  if (status === 'Partially Paid') return 'Partially Paid';
  if (status === 'Overpaid') return 'Overpaid (Review)';
  if (status === 'Refunded') return 'Refunded';
  if (status === 'Partially Refunded') return 'Partially Refunded';
  if (status === 'COD (Pending Collection)' || status === 'COD') return 'Unpaid (COD)';
  if (status === 'Failed' || status === 'Cancelled' || status === 'Expired') return 'Payment Failed';
  if (status === 'Pending Verification' || status === 'Authorized') {
    return paymentMethod === 'Cash on Delivery' ? 'Unpaid (COD)' : 'Pending Payment';
  }
  return paymentMethod === 'Cash on Delivery' ? 'Unpaid (COD)' : 'Pending Payment';
}

export function mergeStatusRefreshIntoOrder(
  order: Order,
  data: Record<string, any>
): Order {
  const currentPaymentStatus =
    order.paymentDetails?.paymentStatus ||
    (order.paymentMethod === 'Cash on Delivery' ? 'COD (Pending Collection)' : 'Pending Verification');
  const expectedAmountPkr =
    typeof data.expectedAmountPkr === 'number'
      ? data.expectedAmountPkr
      : order.expectedAmountPkr ?? order.paymentDetails?.expectedAmountPkr ?? order.total;
  const verifiedAmountReceivedPkr =
    typeof data.verifiedAmountReceivedPkr === 'number'
      ? data.verifiedAmountReceivedPkr
      : order.verifiedAmountReceivedPkr ?? order.paymentDetails?.verifiedAmountReceivedPkr;
  const balanceDuePkr =
    typeof data.balanceDuePkr === 'number'
      ? data.balanceDuePkr
      : order.balanceDuePkr ?? order.paymentDetails?.balanceDuePkr;
  const overpaymentPkr =
    typeof data.overpaymentPkr === 'number'
      ? data.overpaymentPkr
      : order.overpaymentPkr ?? order.paymentDetails?.overpaymentPkr;
  const overpaymentFlag =
    typeof data.overpaymentFlag === 'boolean'
      ? data.overpaymentFlag
      : order.paymentDetails?.overpaymentFlag;

  return {
    ...order,
    status: data.orderStatus || order.status,
    expectedAmountPkr,
    verifiedAmountReceivedPkr,
    balanceDuePkr,
    overpaymentPkr,
    paymentDetails: {
      ...(order.paymentDetails || {}),
      paymentStatus: data.paymentStatus || currentPaymentStatus,
      gatewayReference: data.gatewayReference || order.paymentDetails?.gatewayReference,
      gatewayResponseCode: data.responseCode || order.paymentDetails?.gatewayResponseCode,
      gatewayResponseMessage: data.responseMessage || order.paymentDetails?.gatewayResponseMessage,
      paidAt: data.paidAt || order.paymentDetails?.paidAt,
      smsNotification: data.smsNotification || order.paymentDetails?.smsNotification,
      expectedAmountPkr,
      verifiedAmountReceivedPkr,
      balanceDuePkr,
      overpaymentPkr,
      overpaymentFlag,
      mismatchFlag:
        typeof data.mismatchFlag === 'boolean'
          ? data.mismatchFlag
          : order.paymentDetails?.mismatchFlag,
      mismatchReason:
        data.mismatchFlag === false
          ? undefined
          : data.mismatchReason ?? order.paymentDetails?.mismatchReason,
    },
  };
}

export const CheckoutOrderReceipt: React.FC<CheckoutOrderReceiptProps> = ({
  order,
  whatsappUrl,
  onClose,
  onOrderUpdated,
}) => {
  const { currency, formatPrice } = useShop();
  const { navigateTo } = useNavigation();

  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryMobile, setRetryMobile] = useState(order.paymentDetails?.senderNumber || order.customer.phone);
  const [retryCnic, setRetryCnic] = useState('');
  const [showRetryForm, setShowRetryForm] = useState(false);

  const isOfflineQueued = Boolean(order.offlineQueued);
  const payStatus = order.paymentDetails?.paymentStatus || (order.paymentMethod === 'Cash on Delivery' ? 'COD (Pending Collection)' : 'Pending Verification');
  const displayPayStatus = formatDisplayPaymentStatus(payStatus, order.paymentMethod);
  const isPaid = payStatus === 'Paid';
  const isCod = order.paymentMethod === 'Cash on Delivery';
  const isFailed = payStatus === 'Failed' || payStatus === 'Cancelled' || payStatus === 'Expired';
  const isOnlineWallet =
    order.paymentDetails?.gatewayProvider === 'Easypaisa REST API v4' ||
    order.paymentDetails?.gatewayProvider === 'JazzCash MWALLET v2.0';
  const smsInfo = order.paymentDetails?.smsNotification;

  const advanceDiscountAmt = Number(order.advanceDiscountAmount) || 0;
  const advanceDiscountPct = Number(order.advanceDiscountPercent) || 0;
  const promoDiscountAmt =
    order.promoDiscountAmount !== undefined
      ? Number(order.promoDiscountAmount) || 0
      : Math.max(0, (Number(order.discountTotal) || 0) - advanceDiscountAmt);

  const handleCheckStatus = async () => {
    setCheckingStatus(true);
    setStatusMessage(null);
    try {
      const resp = await fetch(
        `/api/payments/status/${encodeURIComponent(order.id)}?phone=${encodeURIComponent(
          order.customer.phone
        )}&verify=true`
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setStatusMessage(data?.message || 'Could not verify payment status right now.');
        return;
      }
      const nextOrder = mergeStatusRefreshIntoOrder(order, data);
      onOrderUpdated?.(nextOrder);
      setStatusMessage(
        data.paymentStatus === 'Paid'
          ? 'Payment verified successfully!'
          : data.responseMessage || `Current status: ${formatDisplayPaymentStatus(data.paymentStatus, order.paymentMethod)}`
      );
    } catch {
      setStatusMessage('Network error while checking payment status. Please try again.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleRetryPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setRetrying(true);
    setStatusMessage(null);
    const gateway = order.paymentMethod === 'JazzCash' ? 'jazzcash' : 'easypaisa';
    try {
      const resp = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: order.id,
          phone: order.customer.phone,
          gateway,
          mobileNumber: retryMobile,
          cnicLast6: gateway === 'jazzcash' ? retryCnic : undefined,
        }),
      });
      const data = await resp.json().catch(() => ({}));
      if (data?.order) {
        onOrderUpdated?.(data.order as Order);
        setShowRetryForm(false);
        setStatusMessage(data.instructions || data.responseMessage || 'Payment retry submitted.');
      } else {
        setStatusMessage(data?.message || 'Unable to retry payment. Check mobile number and try again.');
      }
    } catch {
      setStatusMessage('Network error while retrying payment.');
    } finally {
      setRetrying(false);
    }
  };

  const headerTitle = isOfflineQueued
    ? 'Saved Offline — Pending Confirmation'
    : isPaid
    ? 'Payment Successful'
    : isFailed
    ? `Payment ${payStatus}`
    : isOnlineWallet
    ? 'Awaiting Wallet Authorization'
    : 'Order Registered Successfully';

  const providerTxRef =
    order.paymentDetails?.gatewayReference ||
    order.paymentDetails?.merchantTxnRef ||
    order.paymentDetails?.transactionId ||
    'Not assigned yet';

  return (
    <div className="p-5 sm:p-8 space-y-6 bg-[#0B0B0F] text-[#F7F4EE] print:bg-white print:text-black print:p-6">
      <div className="text-center space-y-3">
        <div
          className={`w-14 h-14 mx-auto flex items-center justify-center border print:hidden ${
            isOfflineQueued
              ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
              : isPaid
              ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
              : isFailed
              ? 'bg-red-500/15 border-red-500/35 text-red-300'
              : 'bg-[#D4AF37]/15 border-[#D4AF37]/40 text-[#D4AF37]'
          }`}
        >
          {isOfflineQueued ? (
            <AlertTriangle className="w-7 h-7" />
          ) : isPaid ? (
            <CheckCircle2 className="w-7 h-7" />
          ) : isFailed ? (
            <XCircle className="w-7 h-7" />
          ) : (
            <Clock className="w-7 h-7" />
          )}
        </div>

        <p className="text-[11px] uppercase tracking-[0.22em] font-bold text-[#D4AF37] print:text-black">
          {isOfflineQueued
            ? 'Offline Queue Notice'
            : order.paymentDetails?.gatewayEnvironment === 'sandbox'
            ? 'Niaz Cloth House · Sandbox Test Receipt'
            : 'Niaz Cloth House · Est. 1970 · Rawalpindi'}
        </p>

        <h3 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F4EE] print:text-black">
          {headerTitle}
        </h3>

        <p className="text-xs text-[#B8B0A2] max-w-md mx-auto leading-relaxed print:text-neutral-700">
          {isOfflineQueued
            ? 'Your internet connection was unavailable. This request has been saved locally and will submit automatically when you reconnect.'
            : isPaid
            ? 'Your payment has been verified directly with the payment gateway. Save or print this itemized receipt for dispatch tracking.'
            : isFailed
            ? order.paymentDetails?.failureReason || 'The transaction did not complete. Your stock reservation is held briefly so you can safely retry below.'
            : isOnlineWallet
            ? `Approve the official ${order.paymentMethod} request sent to your phone, then click "Check Payment Status" below. Never enter your MPIN or OTP on this website.`
            : isCod
            ? 'Thank you for ordering from Niaz Cloth House. Your Cash on Delivery order is currently Unpaid and will be collected in PKR upon delivery.'
            : 'Thank you for ordering from Niaz Cloth House, Shop # 166-C Paris Bazaar, Rawalpindi. Save your Order Reference ID below to track dispatch status anytime.'}
        </p>
      </div>

      {/* Live Status Check / Retry Panel for Online Wallets */}
      {isOnlineWallet && !isPaid && !isOfflineQueued && (
        <div className="bg-[#0E0E13] border border-[#D4AF37]/35 p-4 space-y-3 text-xs print:hidden">
          {statusMessage && (
            <p className="p-2.5 bg-[#121216] border border-white/15 text-[#F7F4EE]">
              {statusMessage}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={checkingStatus}
              onClick={() => void handleCheckStatus()}
              className="px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] font-bold uppercase tracking-wider inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
              <span>{checkingStatus ? 'Checking Gateway...' : 'Check Payment Status'}</span>
            </button>
            {isFailed && (
              <button
                type="button"
                onClick={() => setShowRetryForm((v) => !v)}
                className="px-4 py-2 bg-[#121216] border border-[#D4AF37]/50 text-[#F7F4EE] hover:border-[#D4AF37] font-semibold uppercase tracking-wider"
              >
                Retry {order.paymentMethod} Payment
              </button>
            )}
          </div>

          {showRetryForm && (
            <form onSubmit={handleRetryPayment} className="pt-3 border-t border-white/10 space-y-3 max-w-md mx-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="tel"
                  required
                  value={retryMobile}
                  onChange={(e) => setRetryMobile(e.target.value)}
                  placeholder="03XXXXXXXXX"
                  className="px-3 py-2 bg-[#121216] border border-white/15 font-mono text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                />
                {order.paymentMethod === 'JazzCash' && (
                  <input
                    type="text"
                    required
                    maxLength={6}
                    value={retryCnic}
                    onChange={(e) => setRetryCnic(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Last 6 CNIC digits"
                    className="px-3 py-2 bg-[#121216] border border-white/15 font-mono text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                  />
                )}
              </div>
              <button
                type="submit"
                disabled={retrying}
                className="w-full py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider disabled:opacity-50"
              >
                {retrying ? 'Sending Request...' : `Send New ${order.paymentMethod} Prompt`}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Printable Itemized Receipt Card */}
      <div className="bg-[#0E0E13] border border-[#D4AF37]/30 p-5 sm:p-6 space-y-5 print:bg-white print:border-black print:text-black">
        {/* Receipt Metadata Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-white/10 print:border-black/20 text-xs">
          <div>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block">
              Order ID
            </span>
            <span className="font-mono text-base font-bold text-[#D4AF37] print:text-black">{order.id}</span>
          </div>
          <div className="sm:text-right">
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block">
              Payment Status
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-semibold border ${
                isPaid
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 print:text-emerald-800 print:border-emerald-700'
                  : isFailed
                  ? 'bg-red-500/15 border-red-500/35 text-red-300 print:text-red-800 print:border-red-700'
                  : 'bg-[#14141A] border-white/15 text-[#F7F4EE] print:bg-neutral-100 print:text-black print:border-black/40'
              }`}
            >
              {isPaid ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3 text-[#D4AF37] print:text-black" />}
              {displayPayStatus}
            </span>
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block">
              Payment Method
            </span>
            <span className="font-semibold text-[#F7F4EE] print:text-black">{order.paymentMethod}</span>
          </div>
          <div className="sm:text-right">
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block">
              Provider Transaction ID
            </span>
            <span className="font-mono text-[#F7F4EE] print:text-black break-all">{providerTxRef}</span>
          </div>

          <div>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block">
              Order Date
            </span>
            <span className="font-mono text-[#F7F4EE] print:text-black">
              {new Date(order.date).toLocaleString('en-PK')}
            </span>
          </div>
          <div className="sm:text-right">
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block">
              Order Status
            </span>
            <span className="font-semibold text-[#D4AF37] print:text-black">{order.status}</span>
          </div>
        </div>

        {/* Customer Details Block */}
        <div className="p-3.5 bg-[#121216] border border-white/10 print:bg-neutral-50 print:border-black/20 text-xs grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block mb-1">
              Customer
            </span>
            <p className="font-semibold text-[#F7F4EE] print:text-black">{order.customer.fullName}</p>
            <p className="font-mono text-[#C8C0B2] print:text-neutral-800">{order.customer.phone}</p>
            {order.customer.email && (
              <p className="text-[#8C8478] print:text-neutral-600 break-all">{order.customer.email}</p>
            )}
          </div>
          <div>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#B8B0A2] print:text-neutral-600 font-semibold block mb-1">
              Delivery Address
            </span>
            <p className="text-[#F7F4EE] print:text-black">{order.customer.address}</p>
            <p className="text-[#C8C0B2] print:text-neutral-800">
              {order.customer.city}
              {order.customer.province ? `, ${order.customer.province}` : ''}
              {order.customer.country ? `, ${order.customer.country}` : ''}
            </p>
          </div>
        </div>

        {/* Honest SMS Confirmation Status */}
        {smsInfo && (
          <div className="flex items-start gap-2 p-3 bg-[#121216] border border-white/10 print:hidden text-[11px]">
            <MessageSquare className="w-3.5 h-3.5 text-[#D4AF37] shrink-0 mt-0.5" />
            <span className="text-[#C8C0B2]">
              {smsInfo.status === 'confirmed'
                ? `SMS confirmation sent via ${smsInfo.provider} to ${smsInfo.recipientMasked} (Ref: ${smsInfo.messageId || 'confirmed'}).`
                : smsInfo.status === 'not_configured'
                ? 'SMS gateway is not configured yet — keep this receipt reference for your records.'
                : `SMS confirmation could not be delivered (${smsInfo.error || smsInfo.status}). Your order receipt remains valid above.`}
            </span>
          </div>
        )}

        {/* Itemized Order Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/15 print:border-black/40 text-[10px] uppercase tracking-[0.12em] text-[#B8B0A2] print:text-neutral-700">
                <th className="py-2 pr-3 font-semibold">Product / Suit</th>
                <th className="py-2 px-2 font-semibold">Fabric / Color</th>
                <th className="py-2 px-2 text-center font-semibold">Qty</th>
                <th className="py-2 px-2 text-right font-semibold">Unit Price</th>
                <th className="py-2 pl-2 text-right font-semibold">Line Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 print:divide-black/15">
              {order.items.map((item, idx) => {
                const unitPrice = Number(item.product.price) || 0;
                const lineTotal = unitPrice * item.quantity;
                return (
                  <tr key={idx}>
                    <td className="py-2.5 pr-3 font-semibold text-[#F7F4EE] print:text-black">
                      {item.product.title}
                    </td>
                    <td className="py-2.5 px-2 text-[#B8B0A2] print:text-neutral-700">
                      {item.product.fabric} · {item.selectedColor || item.product.color}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-[#F7F4EE] print:text-black">
                      {item.quantity}
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono text-[#C8C0B2] print:text-neutral-800 whitespace-nowrap">
                      {currency === 'USD' ? formatPrice(unitPrice) : formatPKR(unitPrice)}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono font-semibold text-[#D4AF37] print:text-black whitespace-nowrap">
                      {currency === 'USD' ? formatPrice(lineTotal) : formatPKR(lineTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Totals Breakdown */}
        <div className="pt-3 border-t border-white/10 print:border-black/20 space-y-1.5 text-xs">
          <div className="flex justify-between text-[#B8B0A2] print:text-neutral-700">
            <span>Subtotal</span>
            <span className="font-mono text-[#F7F4EE] print:text-black">
              {currency === 'USD' ? formatPrice(order.subtotal) : formatPKR(order.subtotal)}
            </span>
          </div>
          {promoDiscountAmt > 0 && (
            <div className="flex justify-between text-emerald-300 print:text-emerald-800 font-semibold">
              <span>Promotion Savings{order.promotionTitle ? ` (${order.promotionTitle})` : ''}</span>
              <span className="font-mono">-{formatPKR(promoDiscountAmt)}</span>
            </div>
          )}
          {advanceDiscountAmt > 0 && (
            <div className="flex justify-between text-emerald-300 print:text-emerald-800 font-semibold">
              <span>
                Advance Payment Discount{advanceDiscountPct > 0 ? ` (${advanceDiscountPct}%)` : ''}
              </span>
              <span className="font-mono">-{formatPKR(advanceDiscountAmt)}</span>
            </div>
          )}
          <div className="flex justify-between text-[#B8B0A2] print:text-neutral-700">
            <span>Delivery Charges ({order.customer.city})</span>
            <span className="font-mono text-[#F7F4EE] print:text-black">
              {order.shipping === 0
                ? 'FREE'
                : currency === 'USD'
                ? formatPrice(order.shipping)
                : formatPKR(order.shipping)}
            </span>
          </div>
          <div className="flex justify-between items-baseline text-sm font-bold text-[#F7F4EE] print:text-black pt-2.5 border-t border-white/15 print:border-black/40">
            <span>
              {isPaid ? 'Order Total (Paid)' : isCod ? 'Total Due on Delivery (Unpaid)' : 'Expected Payable Total'}
            </span>
            <span className="font-mono text-base text-[#D4AF37] print:text-black">
              {currency === 'USD'
                ? `${formatPrice(order.expectedAmountPkr ?? order.total)} (${formatPKR(order.expectedAmountPkr ?? order.total)})`
                : formatPKR(order.expectedAmountPkr ?? order.total)}
            </span>
          </div>
          {(() => {
            const expectedAmt = order.expectedAmountPkr ?? order.paymentDetails?.expectedAmountPkr ?? order.total;
            const receivedAmt =
              order.verifiedAmountReceivedPkr ??
              order.paymentDetails?.verifiedAmountReceivedPkr ??
              (isPaid ? expectedAmt : 0);
            const balanceDue =
              order.balanceDuePkr ??
              order.paymentDetails?.balanceDuePkr ??
              Math.max(0, expectedAmt - receivedAmt);
            const overpaymentAmt =
              order.overpaymentPkr ??
              order.paymentDetails?.overpaymentPkr ??
              Math.max(0, receivedAmt - expectedAmt);
            return (
              <div className="pt-2 space-y-1 text-[11px] border-t border-white/10 print:border-black/20">
                <div className="flex justify-between text-[#B8B0A2] print:text-neutral-700">
                  <span>Expected Amount</span>
                  <span className="font-mono text-[#F7F4EE] print:text-black">{formatPKR(expectedAmt)}</span>
                </div>
                <div className="flex justify-between text-[#B8B0A2] print:text-neutral-700">
                  <span>Verified Amount Received</span>
                  <span className="font-mono text-emerald-300 print:text-emerald-800">{formatPKR(receivedAmt)}</span>
                </div>
                {balanceDue > 0 && (
                  <div className="flex justify-between text-amber-300 print:text-amber-800 font-semibold">
                    <span>Balance Due</span>
                    <span className="font-mono">{formatPKR(balanceDue)}</span>
                  </div>
                )}
                {overpaymentAmt > 0 && (
                  <div className="flex justify-between text-red-300 print:text-red-800 font-semibold">
                    <span>Overpayment (Pending Admin Review)</span>
                    <span className="font-mono">{formatPKR(overpaymentAmt)}</span>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        <p className="hidden print:block text-[10px] text-neutral-600 pt-2 border-t border-black/15 text-center">
          Niaz Cloth House · Shop # 166-C Paris Bazaar, Rawalpindi · WhatsApp: 0334-6565636 · Official Computer-Generated Receipt
        </p>
      </div>

      {/* Actions */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-[11px] print:hidden">
        <button
          type="button"
          onClick={() => {
            onClose();
            navigateTo('shop');
          }}
          className="min-h-[44px] py-3 px-4 bg-[#121216] border border-white/20 hover:border-[#D4AF37] text-[#F7F4EE] font-bold uppercase tracking-[0.14em] flex items-center justify-center gap-2 transition-colors"
        >
          <span>Continue Shopping</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            navigateTo('track-order');
          }}
          className="min-h-[44px] py-3 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-[0.14em] flex items-center justify-center gap-2 transition-colors"
        >
          <PackageSearch className="w-4 h-4" />
          <span>Track Order</span>
        </button>

        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-[44px] py-3 px-4 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] font-bold uppercase tracking-[0.14em] flex items-center justify-center gap-2 transition-colors"
        >
          <MessageCircle className="w-4 h-4" />
          <span>WhatsApp Desk</span>
        </a>

        <button
          type="button"
          onClick={() => window.print()}
          className="min-h-[44px] py-3 px-4 bg-[#121216] border border-white/20 hover:border-[#D4AF37] text-[#F7F4EE] font-bold uppercase tracking-[0.14em] flex items-center justify-center gap-2 transition-colors"
        >
          <Printer className="w-4 h-4 text-[#D4AF37]" />
          <span>Print Receipt</span>
        </button>
      </div>

      <div className="flex items-center justify-center gap-2 text-[11px] text-[#B8B0A2] print:hidden">
        <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
        <span>Phone verification ({order.customer.phone}) is required to inspect order status publicly.</span>
      </div>
    </div>
  );
};
