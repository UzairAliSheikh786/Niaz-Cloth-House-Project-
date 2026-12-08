import React, { useState } from 'react';
import {
  Download,
  History,
  Minus,
  Plus,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { Product, StockMovementRecord } from '../../types';
import { adminFetch } from '../../utils/adminApi';

interface AdminStockLedgerTabProps {
  products: Product[];
  movements: StockMovementRecord[];
  onRefreshData: () => Promise<void>;
  showToast: (msg: string) => void;
}

export const AdminStockLedgerTab: React.FC<AdminStockLedgerTabProps> = ({
  products,
  movements,
  onRefreshData,
  showToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [adjustmentNote, setAdjustmentNote] = useState('Physical stock count update');
  const [csvInput, setCsvInput] = useState('');
  const [isImportingCsv, setIsImportingCsv] = useState(false);

  const filtered = products.filter((p) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      p.fabric.toLowerCase().includes(q)
    );
  });

  const handleAdjustStock = async (productId: string, delta: number) => {
    setAdjustingId(productId);
    try {
      const res = await adminFetch('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          productId,
          delta,
          note: adjustmentNote.trim() || 'Manual stock adjustment',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to adjust stock');
      await onRefreshData();
      showToast(`Stock updated (${delta > 0 ? `+${delta}` : delta})`);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Stock adjustment failed');
    } finally {
      setAdjustingId(null);
    }
  };

  const handleDownloadCsv = async () => {
    try {
      const res = await adminFetch('/api/inventory/export.csv');
      if (!res.ok) throw new Error('Unable to export CSV');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nch_inventory_ledger_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Inventory CSV ledger downloaded');
    } catch {
      showToast('Failed to export inventory CSV');
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csvInput.trim()) return;
    setIsImportingCsv(true);
    try {
      const res = await adminFetch('/api/inventory/import-csv', {
        method: 'POST',
        body: JSON.stringify({ csvText: csvInput }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'CSV import failed');
      showToast(`Bulk CSV import updated ${data.updatedCount ?? 0} SKU(s)`);
      setCsvInput('');
      await onRefreshData();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'CSV import failed');
    } finally {
      setIsImportingCsv(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & CSV Controls */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h3 className="font-serif text-lg font-bold text-[#F7F4EE]">
            Stock Ledger &amp; Movement Audit
          </h3>
          <p className="text-xs text-[#B8B0A2]">
            Authoritative SKU stock counts, quick +/- adjustments, CSV ledger export/import, and real deduction/restock logs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="px-3.5 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Stock CSV</span>
          </button>
          <button
            type="button"
            onClick={() => void onRefreshData()}
            className="px-3 py-2 bg-[#14141A] border border-white/15 hover:border-[#D4AF37]/50 hover:bg-[#1C1C24] text-xs font-semibold text-[#F7F4EE] inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Live Stock Table */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter SKUs by title, SKU code, or fabric..."
            className="px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
          />
          <input
            type="text"
            value={adjustmentNote}
            onChange={(e) => setAdjustmentNote(e.target.value)}
            placeholder="Adjustment reason note (logged with change)"
            className="px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs min-w-[680px]">
            <thead className="bg-[#121216] border-b border-white/10 text-[10px] uppercase tracking-wider text-[#B8B0A2]">
              <tr>
                <th className="py-2.5 px-3">SKU</th>
                <th className="py-2.5 px-3">Fabric Article</th>
                <th className="py-2.5 px-3">Available</th>
                <th className="py-2.5 px-3">Threshold</th>
                <th className="py-2.5 px-3">Cost / Price</th>
                <th className="py-2.5 px-3 text-right">Quick Adjust</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filtered.map((p) => {
                const qty = p.stockQuantity ?? 0;
                const thresh = p.lowStockThreshold ?? 5;
                const isLow = qty <= thresh;
                return (
                  <tr key={p.id} className="hover:bg-[#14141A]/70 transition-colors">
                    <td className="py-2.5 px-3 font-mono text-[11px] text-[#8C8478]">
                      {p.sku || p.id}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-semibold text-[#F7F4EE] block">{p.title}</span>
                      <span className="text-[11px] text-[#B8B0A2]">{p.fabric}</span>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 font-mono font-bold text-[11px] border ${
                          qty <= 0
                            ? 'bg-red-500/15 text-red-300 border-red-500/30'
                            : isLow
                            ? 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        }`}
                      >
                        {qty} units
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[#B8B0A2]">{thresh}</td>
                    <td className="py-2.5 px-3 font-mono text-[#B8B0A2]">
                      ₨ {(p.costPrice ?? Math.round(p.price * 0.68)).toLocaleString('en-PK')} /{' '}
                      <strong className="text-[#F7F4EE]">₨ {p.price.toLocaleString('en-PK')}</strong>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={adjustingId === p.id || qty <= 0}
                          onClick={() => void handleAdjustStock(p.id, -1)}
                          className="p-1.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] hover:bg-[#1C1C24] disabled:opacity-40"
                          title="Decrease stock by 1"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={adjustingId === p.id}
                          onClick={() => void handleAdjustStock(p.id, 1)}
                          className="p-1.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] hover:bg-[#1C1C24] disabled:opacity-40"
                          title="Increase stock by 1"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={adjustingId === p.id}
                          onClick={() => void handleAdjustStock(p.id, 5)}
                          className="px-2 py-1 border border-[#D4AF37]/40 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[10px] font-mono font-bold text-[#D4AF37]"
                          title="Add 5 units"
                        >
                          +5
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bulk CSV Import + Stock Movements Log */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleImportCsv} className="lg:col-span-5 bg-[#0E0E13] border border-white/10 p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
            <Upload className="w-4 h-4 text-[#D4AF37]" />
            <h4 className="font-serif text-base font-bold text-[#F7F4EE]">Bulk CSV Stock Update</h4>
          </div>
          <p className="text-[11px] text-[#B8B0A2] leading-relaxed">
            Paste CSV rows formatted as <code className="font-mono bg-[#14141A] border border-white/10 text-[#D4AF37] px-1">sku,stockQuantity,price</code> (header optional) to update inventory levels in bulk.
          </p>
          <textarea
            rows={5}
            value={csvInput}
            onChange={(e) => setCsvInput(e.target.value)}
            placeholder={'sku,stockQuantity,price\nNCH-BOSKI-01,18,16500'}
            className="w-full p-2.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] font-mono text-xs focus:outline-none focus:border-[#D4AF37]"
          />
          <button
            type="submit"
            disabled={isImportingCsv || !csvInput.trim()}
            className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-xs font-bold uppercase tracking-wider transition-colors"
          >
            {isImportingCsv ? 'Importing CSV...' : 'Apply Bulk CSV Updates'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#0E0E13] border border-white/10 p-5 space-y-3">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
            <History className="w-4 h-4 text-[#D4AF37]" />
            <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
              Recent Stock Movements ({movements.length})
            </h4>
          </div>
          {movements.length === 0 ? (
            <p className="text-xs text-[#8C8478] py-6 text-center">
              No stock movements recorded yet. Orders, restocks, and manual counts appear here automatically.
            </p>
          ) : (
            <div className="max-h-64 overflow-y-auto divide-y divide-white/10 text-xs">
              {movements.map((m) => (
                <div key={m.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="font-semibold text-[#F7F4EE] block truncate">{m.productTitle}</span>
                    <span className="text-[11px] text-[#8C8478] font-mono">
                      {m.type} · Ref: {m.referenceId} · by {m.actor}
                    </span>
                    {m.note && <span className="text-[11px] text-[#B8B0A2] block">{m.note}</span>}
                  </div>
                  <div className="text-right shrink-0 font-mono">
                    <span
                      className={`font-bold ${m.delta >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}
                    >
                      {m.delta >= 0 ? `+${m.delta}` : m.delta}
                    </span>
                    <span className="block text-[10px] text-[#8C8478]">
                      {m.previousStock} → {m.newStock}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
