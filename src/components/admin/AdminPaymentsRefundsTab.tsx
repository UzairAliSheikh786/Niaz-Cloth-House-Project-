import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import type { PaymentTransactionRecord, RefundRecord } from '../../types';
import { adminFetch } from '../../utils/adminApi';
import { formatPKR } from '../../context/ShopContext';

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
  const [loading, setLoading] = useState(true);
  const [busyTxId, setBusyTxId] = useState<string | null>(null);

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
    } catch {
      showToast('Failed to load payment ledger.');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handleReconcile = async (
    tx: PaymentTransactionRecord,
    status: 'Settled' | 'Failed'
  ) => {
    setBusyTxId(tx.id);
    try {
      const res = await adminFetch('/api/payments/reconcile', {
        method: 'POST',
        body: JSON.stringify({
          transactionId: tx.id,
          status,
          externalReference: tx.externalReference || `TID-${Date.now().toString().slice(-6)}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Reconciliation failed');
      showToast(`Transaction ${tx.orderId} marked ${status}`);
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
      showToast(`Recorded refund ${data.refund?.id} (${formatPKR(Number(refundAmount))})`);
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

  return (
    <div className="space-y-6">
      <div className="bg-[#0E0E13] border border-white/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="font-serif text-lg font-bold text-[#F7F4EE]">
            Payments Ledger, Reconciliation &amp; Refunds
          </h3>
          <p className="text-xs text-[#B8B0A2]">
            Verify EasyPaisa, JazzCash, and Bank Transfer receipts or record capped customer refunds.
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

      {/* Transactions Table */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3">
        <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
          <CreditCard className="w-4 h-4 text-[#D4AF37]" />
          <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
            Payment Transactions ({transactions.length})
          </h4>
        </div>

        {transactions.length === 0 ? (
          <p className="text-xs text-[#8C8478] py-6 text-center">
            No payment transactions recorded yet. Authoritative checkout submissions populate this ledger automatically.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[700px]">
              <thead className="bg-[#121216] border-b border-white/10 text-[10px] uppercase tracking-wider text-[#B8B0A2]">
                <tr>
                  <th className="py-2.5 px-3">Order ID</th>
                  <th className="py-2.5 px-3">Method / Provider</th>
                  <th className="py-2.5 px-3">TID / Sender</th>
                  <th className="py-2.5 px-3">Amount (PKR)</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Reconcile</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {transactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-[#14141A]/70">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#F7F4EE]">{tx.orderId}</td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-[#F7F4EE] block">{tx.method}</span>
                      <span className="text-[11px] text-[#B8B0A2]">{tx.provider}</span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-[#B8B0A2]">
                      {tx.externalReference || '—'}
                      {tx.senderNumber ? ` · ${tx.senderNumber}` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-[#F7F4EE]">
                      {formatPKR(tx.amountPkr)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${
                          tx.status === 'Settled'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : tx.status === 'Failed' || tx.status === 'Refunded'
                            ? 'bg-red-500/15 text-red-300 border-red-500/30'
                            : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                        }`}
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {tx.status === 'Pending Verification' || tx.status === 'COD Pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyTxId === tx.id}
                            onClick={() => void handleReconcile(tx, 'Settled')}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-[#060608] text-[11px] font-bold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Mark Settled</span>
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
                        </div>
                      ) : (
                        <span className="text-[11px] text-[#8C8478]">
                          {tx.reconciled ? 'Reconciled' : 'Closed'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Refunds Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleRefundSubmit} className="lg:col-span-5 bg-[#0E0E13] border border-white/10 p-5 space-y-3 text-xs">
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
            {isIssuingRefund ? 'Processing Refund...' : 'Record Authoritative Refund'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#0E0E13] border border-white/10 p-5 space-y-3">
          <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
            Processed Refunds ({refunds.length})
          </h4>
          {refunds.length === 0 ? (
            <p className="text-xs text-[#8C8478] py-6 text-center">No refunds issued.</p>
          ) : (
            <div className="divide-y divide-white/10 text-xs max-h-60 overflow-y-auto">
              {refunds.map((rf) => (
                <div key={rf.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <strong className="font-mono text-[#F7F4EE]">{rf.orderId}</strong>
                    <p className="text-[11px] text-[#B8B0A2]">{rf.reason}</p>
                    <span className="text-[10px] font-mono text-[#8C8478]">
                      {rf.id} · by {rf.processedBy}
                    </span>
                  </div>
                  <strong className="font-mono text-rose-400">{formatPKR(rf.amountPkr)}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
