import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Lock,
  MessageSquare,
  Percent,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  OrderAuditEvent,
  PaymentTransactionRecord,
  RefundRecord,
  SmsDeliveryLogRecord,
} from '../../types';
import { adminFetch } from '../../utils/adminApi';
import { formatPKR } from '../../context/ShopContext';
import type { GatewayCapabilitiesState } from '../checkout/CheckoutPaymentSelector';
import { formatDisplayPaymentStatus } from '../checkout/CheckoutOrderReceipt';

interface ReconciliationSummary {
  totalTransactions: number;
  settledCount: number;
  pendingCount: number;
  failedCount: number;
  mismatchCount: number;
  settledVolumePkr: number;
  pendingVolumePkr: number;
  refundedVolumePkr: number;
  smsConfirmedCount: number;
  smsFailedCount: number;
}

interface AdminPaymentsRefundsTabProps {
  onOrderMutated: () => Promise<void>;
  showToast: (msg: string) => void;
}

export const AdminPaymentsRefundsTab: React.FC<AdminPaymentsRefundsTabProps> = ({
  onOrderMutated,
  showToast,
}) => {
  const [transactions, setTransactions] = useState<PaymentTransactionRecord[]>([]);
  const [refunds, setRefunds] = useState<RefundRecord[]>([]);
  const [smsLogs, setSmsLogs] = useState<SmsDeliveryLogRecord[]>([]);
  const [auditByOrderId, setAuditByOrderId] = useState<Record<string, OrderAuditEvent[]>>({});
  const [summary, setSummary] = useState<ReconciliationSummary | null>(null);
  const [capabilities, setCapabilities] = useState<GatewayCapabilitiesState | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [methodFilter, setMethodFilter] = useState<'All' | 'COD' | 'Online'>('All');
  const [expandedAuditTxId, setExpandedAuditTxId] = useState<string | null>(null);
  const [refInputs, setRefInputs] = useState<Record<string, string>>({});
  const [amountInputs, setAmountInputs] = useState<Record<string, string>>({});

  const [discountEnabled, setDiscountEnabled] = useState<boolean>(true);
  const [discountPercent, setDiscountPercent] = useState<3 | 5>(3);
  const [savingDiscount, setSavingDiscount] = useState(false);

  const [refundOrderId, setRefundOrderId] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('Customer cancellation / fabric exchange');
  const [isIssuingRefund, setIsIssuingRefund] = useState(false);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminFetch('/api/payments/ledger');
      if (!res.ok) throw new Error('Unable to fetch ledger');
      const data = await res.json();
      setTransactions(data.transactions || []);
      setRefunds(data.refunds || []);
      setSmsLogs(data.smsLogs || []);
      setAuditByOrderId(data.auditByOrderId || {});
      setSummary(data.reconciliationSummary || null);
      setCapabilities(data.capabilities || null);
      if (data.capabilities?.advancePaymentDiscount) {
        setDiscountEnabled(Boolean(data.capabilities.advancePaymentDiscount.enabled));
        setDiscountPercent(data.capabilities.advancePaymentDiscount.percent === 5 ? 5 : 3);
      }
    } catch {
      showToast('Failed to load payment ledger.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  const handleSaveDiscountSettings = async () => {
    setSavingDiscount(true);
    try {
      const res = await adminFetch('/api/payments/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          advancePaymentDiscountEnabled: discountEnabled,
          advancePaymentDiscountPercent: discountPercent,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Could not update discount setting');
      showToast(
        discountEnabled
          ? `Advance payment discount saved: ${discountPercent}% (Easypaisa & JazzCash only).`
          : 'Advance payment discount disabled.'
      );
      await loadLedger();
      await onOrderMutated();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to save discount settings.');
    } finally {
      setSavingDiscount(false);
    }
  };

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handleLiveInquiry = async (tx: PaymentTransactionRecord) => {
    setBusyTxId(tx.id);
    try {
      const res = await adminFetch('/api/payments/inquire', {
        method: 'POST',
        body: JSON.stringify({ orderId: tx.orderId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || data.error || 'Gateway inquiry failed');
      showToast(
        `${tx.orderId}: ${data.paymentStatus}${data.responseCode ? ` (${data.responseCode})` : ''}`
      );
      await loadLedger();
      await onOrderMutated();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gateway inquiry failed');
    } finally {
      setBusyTxId(null);
    }
  };

  const handleReconcile = async (
    tx: PaymentTransactionRecord,
    status: 'Settled' | 'Failed'
  ) => {
    const manualRef = (refInputs[tx.id] ?? tx.externalReference ?? '').trim();
    const isCod = tx.method === 'Cash on Delivery';
    if (status === 'Settled' && !isCod && !manualRef) {
      showToast('Enter the verified bank/wallet receipt reference before marking Settled.');
      return;
    }

    const rawAmountStr = (amountInputs[tx.id] ?? '').trim();
    const parsedAmount = rawAmountStr ? Number(rawAmountStr) : undefined;
    if (status === 'Settled' && !isCod && (parsedAmount === undefined || !Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
      showToast('Enter the actual verified PKR amount confirmed in the official merchant portal.');
      return;
    }

    setBusyTxId(tx.id);
    try {
      const res = await adminFetch('/api/payments/reconcile', {
        method: 'POST',
        body: JSON.stringify({
          transactionId: tx.id,
          status,
          externalReference: manualRef || undefined,
          verifiedAmountReceivedPkr: status === 'Settled' ? parsedAmount : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reconciliation failed');
      const nextSt = data.orderPaymentStatus || status;
      showToast(
        nextSt === 'Partially Paid'
          ? `Underpayment recorded for ${tx.orderId} — balance due PKR ${data.transaction?.balanceDuePkr?.toLocaleString()}`
          : nextSt === 'Overpaid'
          ? `Overpayment flagged for ${tx.orderId} — excess PKR ${data.transaction?.overpaymentPkr?.toLocaleString()}`
          : `Transaction ${tx.orderId} marked ${status}`
      );
      await loadLedger();
      await onOrderMutated();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Reconciliation failed');
    } finally {
      setBusyTxId(null);
    }
  };

  const handleRefundSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundOrderId.trim() || Number(refundAmount) <= 0) {
      showToast('Enter a valid Order ID and refund amount (PKR).');
      return;
    }
    setIsIssuingRefund(true);
    try {
      const res = await adminFetch('/api/payments/refunds', {
        method: 'POST',
        body: JSON.stringify({
          orderId: refundOrderId.trim(),
          amountPkr: Number(refundAmount),
          reason: refundReason.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Refund rejected by server');
      showToast(
        `${data.refund?.status === 'Processed' ? 'Provider-confirmed' : 'Recorded'} refund ${
          data.refund?.id
        } (${formatPKR(Number(refundAmount))})`
      );
      setRefundOrderId('');
      setRefundAmount('');
      await loadLedger();
      await onOrderMutated();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Refund failed');
    } finally {
      setIsIssuingRefund(false);
    }
  };

  const filteredTx = transactions.filter((tx) => {
    if (methodFilter === 'COD' && tx.method !== 'Cash on Delivery') return false;
    if (methodFilter === 'Online' && tx.method !== 'EasyPaisa' && tx.method !== 'JazzCash') return false;
    if (statusFilter === 'All') return true;
    if (statusFilter === 'Mismatches') return Boolean(tx.mismatchFlag) || Boolean(tx.overpaymentFlag);
    if (statusFilter === 'Pending')
      return (
        tx.status === 'Pending Verification' ||
        tx.status === 'COD Pending' ||
        tx.status === 'Partially Paid' ||
        tx.status === 'Overpaid'
      );
    if (statusFilter === 'Failed') return tx.status === 'Failed' || tx.status === 'Cancelled' || tx.status === 'Expired';
    return tx.status === statusFilter;
  });

  const epReady = Boolean(capabilities?.easypaisa?.apiConfigured);
  const jcReady = Boolean(capabilities?.jazzcash?.apiConfigured);
  const smsReady = Boolean(capabilities?.smsNotifications?.configured);

  return (
    <div className="space-y-6">
      {/* Header & Gateway Readiness Strip */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-[#F7F4EE]">
              Payments Ledger, Reconciliation &amp; Refunds
            </h3>
            <p className="text-xs text-[#B8B0A2]">
              Server-verified Easypaisa REST v4, JazzCash MWALLET v2.0, reconciliation checks, SMS delivery logs, and capped refunds.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadLedger()}
            className="px-3.5 py-2 bg-[#14141A] border border-white/15 hover:border-[#D4AF37]/50 hover:bg-[#1C1C24] text-[#F7F4EE] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Ledger</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs pt-2 border-t border-white/10">
          <div className="p-3 bg-[#121216] border border-white/10 flex items-center justify-between">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">Easypaisa API v4</span>
              <strong className="text-[#F7F4EE]">
                {epReady ? `Active (${capabilities?.easypaisa?.environment})` : 'Manual TID (Keys Missing)'}
              </strong>
            </div>
            <span className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${epReady ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' : 'bg-[#D4AF37]/15 text-[#D4AF37] border-[#D4AF37]/35'}`}>
              {epReady ? 'API' : 'Manual'}
            </span>
          </div>
          <div className="p-3 bg-[#121216] border border-white/10 flex items-center justify-between">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">JazzCash MWALLET v2.0</span>
              <strong className="text-[#F7F4EE]">
                {jcReady ? `Active (${capabilities?.jazzcash?.environment})` : 'Manual TID (Keys Missing)'}
              </strong>
            </div>
            <span className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${jcReady ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' : 'bg-[#D4AF37]/15 text-[#D4AF37] border-[#D4AF37]/35'}`}>
              {jcReady ? 'API' : 'Manual'}
            </span>
          </div>
          <div className="p-3 bg-[#121216] border border-white/10 flex items-center justify-between">
            <div>
              <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">SMS Notifications</span>
              <strong className="text-[#F7F4EE]">
                {smsReady ? `Configured (${capabilities?.smsNotifications?.provider})` : 'Not Configured'}
              </strong>
            </div>
            <span className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${smsReady ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35' : 'bg-amber-500/15 text-amber-200 border-amber-500/35'}`}>
              {smsReady ? 'Ready' : 'Off'}
            </span>
          </div>
        </div>

        {capabilities && !capabilities.livePaymentsConfigured && (
          <div className="flex items-start gap-2.5 p-3 bg-[#14141A] border border-[#D4AF37]/40 text-xs text-[#E8D5A7]">
            <AlertTriangle className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
            <span>
              <strong className="text-[#F7F4EE]">Live payments are not yet configured.</strong>{' '}
              {epReady || jcReady
                ? 'Configured gateways are running in sandbox mode. Switch EASYPAISA_ENV / JAZZCASH_ENV to "production" with live merchant keys when ready.'
                : 'The storefront remains fully operational with Cash on Delivery, manual TID verification, Bank Transfer, and WhatsApp Direct until official Easypaisa and JazzCash credentials are supplied.'}
            </span>
          </div>
        )}
      </div>

      {/* Advance Online Payment Discount Settings */}
      <div className="bg-[#0E0E13] border border-[#D4AF37]/30 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-start gap-2.5">
            <Percent className="w-4 h-4 text-[#D4AF37] mt-0.5 shrink-0" />
            <div>
              <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
                Advance Online Payment Discount
              </h4>
              <p className="text-[11px] text-[#B8B0A2]">
                Calculated strictly on the server on eligible product subtotal before delivery charges. Applies only to API-verified Easypaisa &amp; JazzCash payments — manual TID transfers, COD, and Bank Transfer always receive 0%.
              </p>
            </div>
          </div>
          <span
            className={`px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider border shrink-0 self-start sm:self-center ${
              discountEnabled
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                : 'bg-[#14141A] text-[#B8B0A2] border-white/15'
            }`}
          >
            {discountEnabled ? `Active · ${discountPercent}%` : 'Disabled'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={discountEnabled}
              onChange={(e) => setDiscountEnabled(e.target.checked)}
              className="w-4 h-4 accent-[#D4AF37]"
            />
            <span className="font-semibold text-[#F7F4EE]">Enable advance online discount</span>
          </label>

          <div className="flex items-center gap-2">
            <span className="text-[#B8B0A2]">Rate:</span>
            {([3, 5] as const).map((rate) => (
              <button
                key={rate}
                type="button"
                disabled={!discountEnabled}
                onClick={() => setDiscountPercent(rate)}
                className={`px-3 py-1.5 border font-mono font-bold transition-colors disabled:opacity-40 ${
                  discountPercent === rate
                    ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37]'
                    : 'bg-[#121216] text-[#F7F4EE] border-white/15 hover:border-[#D4AF37]/60'
                }`}
              >
                {rate}%
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={savingDiscount}
            onClick={() => void handleSaveDiscountSettings()}
            className="sm:ml-auto px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-[11px] font-bold uppercase tracking-wider transition-colors"
          >
            {savingDiscount ? 'Saving...' : 'Save Discount Rule'}
          </button>
        </div>
      </div>

      {/* Reconciliation KPI Strip */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className="bg-[#0E0E13] border border-white/10 p-4">
            <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">Settled Volume</span>
            <strong className="font-mono text-lg text-emerald-300 block mt-1">{formatPKR(summary.settledVolumePkr)}</strong>
            <span className="text-[11px] text-[#8C8478]">{summary.settledCount} paid</span>
          </div>
          <div className="bg-[#0E0E13] border border-white/10 p-4">
            <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">Pending</span>
            <strong className="font-mono text-lg text-[#D4AF37] block mt-1">{summary.pendingCount}</strong>
            <span className="text-[11px] text-[#8C8478]">{formatPKR(summary.pendingVolumePkr)} unverified</span>
          </div>
          <div className="bg-[#0E0E13] border border-white/10 p-4">
            <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">Failed / Cancelled</span>
            <strong className="font-mono text-lg text-red-300 block mt-1">{summary.failedCount}</strong>
            <span className="text-[11px] text-[#8C8478]">attempts</span>
          </div>
          <div className={`bg-[#0E0E13] border p-4 ${summary.mismatchCount > 0 ? 'border-red-500/50' : 'border-white/10'}`}>
            <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">Mismatches</span>
            <strong className={`font-mono text-lg block mt-1 ${summary.mismatchCount > 0 ? 'text-red-300' : 'text-[#F7F4EE]'}`}>
              {summary.mismatchCount}
            </strong>
            <span className="text-[11px] text-[#8C8478]">amount/currency flags</span>
          </div>
          <div className="bg-[#0E0E13] border border-white/10 p-4">
            <span className="text-[10px] uppercase tracking-wider text-[#B8B0A2] block">Refunded / SMS</span>
            <strong className="font-mono text-lg text-[#F7F4EE] block mt-1">{formatPKR(summary.refundedVolumePkr)}</strong>
            <span className="text-[11px] text-[#8C8478]">{summary.smsConfirmedCount} SMS confirmed</span>
          </div>
        </div>
      )}

      {/* Transactions Table */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#D4AF37]" />
            <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
              Payment Transactions ({filteredTx.length})
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <div className="flex gap-1 border-r border-white/10 pr-2 mr-1">
              {([
                { id: 'All', label: 'All Methods' },
                { id: 'COD', label: 'COD' },
                { id: 'Online', label: 'Online (EP/JC)' },
              ] as const).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethodFilter(m.id)}
                  className={`px-2.5 py-1 border font-semibold ${
                    methodFilter === m.id
                      ? 'bg-[#D4AF37]/20 text-[#D4AF37] border-[#D4AF37]/60'
                      : 'bg-[#121216] text-[#B8B0A2] border-white/10 hover:border-white/25'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {['All', 'Settled', 'Pending', 'Failed', 'Mismatches', 'Refunded'].map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-2.5 py-1 border font-semibold ${
                  statusFilter === tab
                    ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37]'
                    : 'bg-[#121216] text-[#B8B0A2] border-white/10 hover:border-white/25'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {filteredTx.length === 0 ? (
          <p className="text-xs text-[#8C8478] py-6 text-center">
            No payment transactions match this filter.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[980px]">
              <thead className="bg-[#121216] border-b border-white/10 text-[10px] uppercase tracking-wider text-[#B8B0A2]">
                <tr>
                  <th className="py-2.5 px-3">Order / Customer</th>
                  <th className="py-2.5 px-3">Method / Gateway</th>
                  <th className="py-2.5 px-3">References / Response</th>
                  <th className="py-2.5 px-3">Discount</th>
                  <th className="py-2.5 px-3">Amount (PKR)</th>
                  <th className="py-2.5 px-3">Status / SMS</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredTx.map((tx) => {
                  const isApiWallet =
                    tx.provider === 'Easypaisa REST API v4' ||
                    tx.provider === 'JazzCash MWALLET v2.0';
                  const isVerifiedLocked =
                    isApiWallet && (tx.status === 'Settled' || Boolean(tx.reconciled));
                  const orderAudit = auditByOrderId[tx.orderId] || [];
                  const isAuditOpen = expandedAuditTxId === tx.id;
                  const advAmt = Number(tx.advanceDiscountAmount) || 0;
                  const advPct = Number(tx.advanceDiscountPercent) || 0;
                  const displayTxStatus =
                    tx.status === 'Settled'
                      ? 'Paid'
                      : tx.status === 'COD Pending'
                      ? 'Unpaid (COD)'
                      : formatDisplayPaymentStatus(tx.status, tx.method);

                  return (
                    <React.Fragment key={tx.id}>
                      <tr className="hover:bg-[#14141A]/70 align-top">
                        <td className="py-2.5 px-3">
                          <span className="font-mono font-bold text-[#F7F4EE] block">{tx.orderId}</span>
                          {tx.customerName && (
                            <span className="text-[11px] text-[#C8C0B2] block">{tx.customerName}</span>
                          )}
                          {tx.customerPhone && (
                            <span className="text-[10px] font-mono text-[#8C8478] block">{tx.customerPhone}</span>
                          )}
                          <span className="text-[10px] font-mono text-[#8C8478] block">
                            {new Date(tx.createdAt).toLocaleString('en-PK')}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <span className="font-semibold text-[#F7F4EE] block">{tx.method}</span>
                          <span className="text-[11px] text-[#B8B0A2] block">{tx.provider}</span>
                          {tx.gatewayEnvironment && (
                            <span className="text-[10px] font-mono uppercase text-[#D4AF37]">
                              {tx.gatewayEnvironment}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-[#B8B0A2]">
                          {tx.merchantTxnRef && (
                            <div className="text-[#F7F4EE]">Ref: {tx.merchantTxnRef}</div>
                          )}
                          {tx.externalReference && <div>GW: {tx.externalReference}</div>}
                          {tx.senderNumber && (
                            <div className="text-[10px] text-[#8C8478]">Sender: {tx.senderNumber}</div>
                          )}
                          {tx.gatewayResponseCode && (
                            <div className="text-[10px] text-[#C8C0B2] mt-0.5">
                              Code {tx.gatewayResponseCode}: {tx.gatewayResponseMessage || ''}
                            </div>
                          )}
                          {tx.mismatchFlag && (
                            <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 bg-red-500/15 border border-red-500/35 text-red-300 text-[10px]">
                              <AlertTriangle className="w-3 h-3" />
                              <span>{tx.mismatchReason || 'Mismatch flagged'}</span>
                            </div>
                          )}
                          {!isApiWallet &&
                            (tx.status === 'Pending Verification' ||
                              tx.status === 'Partially Paid' ||
                              tx.status === 'Overpaid') &&
                            tx.method !== 'Cash on Delivery' && (
                              <div className="mt-1 space-y-1">
                                <input
                                  type="text"
                                  value={refInputs[tx.id] ?? tx.externalReference ?? ''}
                                  onChange={(e) =>
                                    setRefInputs((prev) => ({ ...prev, [tx.id]: e.target.value }))
                                  }
                                  placeholder="Enter verified TID"
                                  className="w-44 px-2 py-1 bg-[#14141A] border border-white/15 text-[11px] text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] block"
                                />
                                <input
                                  type="number"
                                  min="1"
                                  step="0.01"
                                  value={amountInputs[tx.id] ?? ''}
                                  onChange={(e) =>
                                    setAmountInputs((prev) => ({ ...prev, [tx.id]: e.target.value }))
                                  }
                                  placeholder="Verified amount received (PKR)"
                                  className="w-44 px-2 py-1 bg-[#14141A] border border-white/15 text-[11px] text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] block"
                                />
                              </div>
                            )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          {advAmt > 0 ? (
                            <span className="text-emerald-300 font-semibold whitespace-nowrap">
                              -{formatPKR(advAmt)}{advPct > 0 ? ` (${advPct}%)` : ''}
                            </span>
                          ) : (
                            <span className="text-[#8C8478]">None (0%)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap space-y-0.5">
                          <div className="font-bold text-[#F7F4EE]">
                            Expected: {formatPKR(tx.expectedAmountPkr ?? tx.amountPkr)}
                          </div>
                          <div className="text-emerald-300">
                            Received:{' '}
                            {formatPKR(
                              tx.verifiedAmountReceivedPkr ??
                                (tx.status === 'Settled' ? tx.expectedAmountPkr ?? tx.amountPkr : 0)
                            )}
                          </div>
                          {(tx.balanceDuePkr ?? 0) > 0 && (
                            <div className="text-amber-300 font-semibold">
                              Balance: {formatPKR(tx.balanceDuePkr || 0)}
                            </div>
                          )}
                          {(tx.overpaymentPkr ?? 0) > 0 && (
                            <div className="text-red-300 font-semibold">
                              Overpaid: +{formatPKR(tx.overpaymentPkr || 0)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 text-[10px] font-bold uppercase border ${
                              tx.status === 'Settled'
                                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                : tx.status === 'Overpaid'
                                ? 'bg-red-500/20 text-red-200 border-red-500/45'
                                : tx.status === 'Failed' ||
                                  tx.status === 'Cancelled' ||
                                  tx.status === 'Expired' ||
                                  tx.status === 'Refunded'
                                ? 'bg-red-500/15 text-red-300 border-red-500/30'
                                : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                            }`}
                          >
                            {displayTxStatus}
                          </span>
                          {tx.verifiedBy && (
                            <div className="text-[10px] font-mono text-[#8C8478]">
                              by {tx.verifiedBy}
                            </div>
                          )}
                          {tx.smsStatus && (
                            <div className="text-[10px] font-mono text-[#8C8478] flex items-center gap-1">
                              <MessageSquare className="w-3 h-3 text-[#D4AF37]" />
                              <span>SMS: {tx.smsStatus}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex flex-wrap justify-end items-center gap-1.5">
                            {isApiWallet && tx.status !== 'Settled' && tx.status !== 'Refunded' && (
                              <button
                                type="button"
                                disabled={busyTxId === tx.id}
                                onClick={() => void handleLiveInquiry(tx)}
                                className="px-2.5 py-1 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold inline-flex items-center gap-1"
                              >
                                <ShieldCheck className="w-3 h-3" />
                                <span>Verify API</span>
                              </button>
                            )}
                            {isVerifiedLocked && (
                              <span
                                title="Verified gateway payment records cannot be manually altered. Use Refund workflow instead."
                                className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-500/10 border border-emerald-500/35 text-emerald-300 text-[10px] font-semibold"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Locked (Verified Gateway)</span>
                              </span>
                            )}
                            {(tx.status === 'Pending Verification' ||
                              tx.status === 'Partially Paid' ||
                              tx.status === 'Overpaid' ||
                              tx.status === 'COD Pending') &&
                              !isApiWallet && (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyTxId === tx.id}
                                    onClick={() => void handleReconcile(tx, 'Settled')}
                                    className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-[#060608] text-[11px] font-bold inline-flex items-center gap-1"
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>{tx.method === 'Cash on Delivery' ? 'Mark Cash Collected' : 'Mark Settled'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyTxId === tx.id}
                                    onClick={() => void handleReconcile(tx, 'Failed')}
                                    className="px-2.5 py-1 border border-red-500/30 text-red-300 hover:bg-red-500/15 text-[11px] font-semibold inline-flex items-center gap-1"
                                  >
                                    <XCircle className="w-3 h-3" />
                                    <span>Reject</span>
                                  </button>
                                </>
                              )}
                            {!isVerifiedLocked && tx.status === 'Settled' && (
                              <span className="text-[11px] text-emerald-300">
                                {tx.reconciled ? 'Verified' : 'Settled'}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedAuditTxId(isAuditOpen ? null : tx.id)}
                              className="px-2 py-1 border border-white/15 hover:border-[#D4AF37]/50 text-[#B8B0A2] hover:text-[#F7F4EE] text-[10px] font-semibold inline-flex items-center gap-1"
                            >
                              {isAuditOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                              <span>Audit ({orderAudit.length})</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isAuditOpen && (
                        <tr className="bg-[#121216]/80">
                          <td colSpan={7} className="px-4 py-3 text-[11px] text-[#B8B0A2]">
                            <p className="font-semibold text-[#D4AF37] uppercase tracking-wider text-[10px] mb-1.5">
                              Payment &amp; Order Audit Trail · {tx.orderId}
                            </p>
                            {orderAudit.length === 0 ? (
                              <p className="text-[#8C8478]">No audit events recorded yet for this order.</p>
                            ) : (
                              <div className="space-y-1">
                                {orderAudit.map((ev) => (
                                  <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-1 last:border-0">
                                    <span>
                                      <strong className="text-[#F7F4EE]">{ev.toStatus}</strong> — {ev.action}{' '}
                                      <span className="text-[#8C8478]">({ev.actorRole}: {ev.actor})</span>
                                    </span>
                                    <span className="font-mono text-[#8C8478]">
                                      {new Date(ev.timestamp).toLocaleString('en-PK')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Refunds Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleRefundSubmit}
          className="lg:col-span-5 bg-[#0E0E13] border border-white/10 p-5 space-y-3 text-xs"
        >
          <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
            <RotateCcw className="w-4 h-4 text-[#D4AF37]" />
            <h4 className="font-serif text-base font-bold text-[#F7F4EE]">Issue Order Refund</h4>
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Order Reference ID *</label>
            <input
              type="text"
              required
              value={refundOrderId}
              onChange={(e) => setRefundOrderId(e.target.value)}
              placeholder="e.g. NCH-70-XXXXXXXX"
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Refund Amount (PKR) *</label>
            <input
              type="number"
              required
              min={1}
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              placeholder="e.g. 5000"
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Reason *</label>
            <input
              type="text"
              required
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <button
            type="submit"
            disabled={isIssuingRefund}
            className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider disabled:opacity-50 transition-colors"
          >
            {isIssuingRefund ? 'Processing Refund...' : 'Issue Refund'}
          </button>
          <p className="text-[11px] text-[#8C8478] leading-relaxed">
            Verified JazzCash API orders invoke the official <strong className="text-[#F7F4EE]">Refund/MobileAccount</strong> endpoint automatically. Standard Easypaisa v4, COD, and manual orders are tracked as <strong className="text-amber-300">Pending Manual Refund</strong> for completion inside your merchant portal.
          </p>
        </form>

        <div className="lg:col-span-7 bg-[#0E0E13] border border-white/10 p-5 space-y-3">
          <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
            Recorded Refunds ({refunds.length})
          </h4>
          {refunds.length === 0 ? (
            <p className="text-xs text-[#8C8478] py-6 text-center">No refunds recorded.</p>
          ) : (
            <div className="divide-y divide-white/10 text-xs max-h-64 overflow-y-auto">
              {refunds.map((rf) => (
                <div key={rf.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <strong className="font-mono text-[#F7F4EE]">{rf.orderId}</strong>
                      <span
                        className={`px-1.5 py-0.5 text-[10px] font-bold uppercase border ${
                          rf.status === 'Processed'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : rf.status === 'Failed'
                            ? 'bg-red-500/15 text-red-300 border-red-500/30'
                            : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                        }`}
                      >
                        {rf.status}
                      </span>
                      {rf.refundMode && (
                        <span className="text-[10px] font-mono uppercase text-[#B8B0A2]">
                          {rf.refundMode}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#B8B0A2]">{rf.reason}</p>
                    {rf.providerRefundRef && (
                      <p className="text-[10px] font-mono text-emerald-300">
                        Provider Refund Ref: {rf.providerRefundRef}
                      </p>
                    )}
                    {rf.providerResponseMessage && (
                      <p className="text-[10px] text-[#8C8478]">{rf.providerResponseMessage}</p>
                    )}
                    <span className="text-[10px] font-mono text-[#8C8478] block">
                      {rf.id} · by {rf.processedBy}
                    </span>
                  </div>
                  <strong className="font-mono text-rose-400 shrink-0">
                    {formatPKR(rf.amountPkr)}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* SMS Notification Logs */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3">
        <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
          <MessageSquare className="w-4 h-4 text-[#D4AF37]" />
          <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
            Payment SMS Notification Log ({smsLogs.length})
          </h4>
        </div>
        {smsLogs.length === 0 ? (
          <p className="text-xs text-[#8C8478] py-4 text-center">
            No SMS notifications attempted yet. Verified payment confirmations appear here automatically.
          </p>
        ) : (
          <div className="divide-y divide-white/10 text-xs max-h-56 overflow-y-auto">
            {smsLogs.map((log) => (
              <div key={log.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-mono font-bold text-[#F7F4EE] mr-2">{log.orderId}</span>
                  <span className="text-[#B8B0A2] mr-2">{log.recipientMasked}</span>
                  <span className="text-[10px] font-mono text-[#8C8478]">
                    {log.provider} · {log.eventType}
                  </span>
                  {log.error && (
                    <span className="block text-[10px] text-amber-200 mt-0.5">{log.error}</span>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${
                    log.status === 'confirmed'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : log.status === 'failed'
                      ? 'bg-red-500/15 text-red-300 border-red-500/30'
                      : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                  }`}
                >
                  {log.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
