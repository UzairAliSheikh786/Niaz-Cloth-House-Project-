import React, { useState } from 'react';
import { Building2, CheckCircle2, ClipboardList, Plus, Truck } from 'lucide-react';
import type { Product, PurchaseOrderRecord, SupplierRecord } from '../../types';
import { adminFetch } from '../../utils/adminApi';
import { formatPKR } from '../../context/ShopContext';

interface AdminSuppliersTabProps {
  suppliers: SupplierRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  products: Product[];
  onRefreshData: () => Promise<void>;
  showToast: (msg: string) => void;
}

export const AdminSuppliersTab: React.FC<AdminSuppliersTabProps> = ({
  suppliers,
  purchaseOrders,
  products,
  onRefreshData,
  showToast,
}) => {
  const [supplierForm, setSupplierForm] = useState({
    name: '',
    city: 'Faisalabad',
    phone: '',
    specialtyFabrics: 'Cotton, Khaddar, Boski',
    leadTimeDays: 5,
  });
  const [poSupplierId, setPoSupplierId] = useState(suppliers[0]?.id || '');
  const [poProductId, setPoProductId] = useState(products[0]?.id || '');
  const [poQty, setPoQty] = useState(10);
  const [poUnitCost, setPoUnitCost] = useState(4500);
  const [poNotes, setPoNotes] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierForm.name.trim() || !supplierForm.phone.trim()) {
      showToast('Supplier name and phone are required.');
      return;
    }
    try {
      const res = await adminFetch('/api/inventory/suppliers', {
        method: 'POST',
        body: JSON.stringify({
          name: supplierForm.name.trim(),
          city: supplierForm.city.trim(),
          phone: supplierForm.phone.trim(),
          specialtyFabrics: supplierForm.specialtyFabrics
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          leadTimeDays: Number(supplierForm.leadTimeDays) || 5,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to add supplier');
      setSupplierForm({ name: '', city: 'Faisalabad', phone: '', specialtyFabrics: '', leadTimeDays: 5 });
      await onRefreshData();
      showToast(`Added mill supplier "${data.supplier?.name || 'Supplier'}"`);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Unable to add supplier');
    }
  };

  const handleCreatePO = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSupplier = poSupplierId || suppliers[0]?.id;
    const targetProduct = poProductId || products[0]?.id;
    if (!targetSupplier || !targetProduct) {
      showToast('Select both a supplier and a fabric SKU.');
      return;
    }
    try {
      const res = await adminFetch('/api/inventory/purchase-orders', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: targetSupplier,
          items: [{ productId: targetProduct, quantity: Number(poQty) || 1, unitCost: Number(poUnitCost) || 1000 }],
          notes: poNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create Purchase Order');
      setPoNotes('');
      await onRefreshData();
      showToast(`Purchase Order ${data.purchaseOrder?.id} created`);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Unable to create purchase order');
    }
  };

  const handleReceivePO = async (poId: string) => {
    setBusyId(poId);
    try {
      const res = await adminFetch(`/api/inventory/purchase-orders/${encodeURIComponent(poId)}/receive`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to receive PO');
      await onRefreshData();
      showToast(`Received Purchase Order ${poId} & incremented catalog stock!`);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Unable to receive PO');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Add Supplier */}
        <form onSubmit={handleAddSupplier} className="lg:col-span-5 bg-[#0E0E13] border border-white/10 p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
            <Building2 className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="font-serif text-base font-bold text-[#F7F4EE]">Register Mill / Wholesale Supplier</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="block font-semibold text-[#B8B0A2] mb-1">Supplier / Mill Name *</label>
              <input
                type="text"
                required
                value={supplierForm.name}
                onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })}
                placeholder="e.g. Faisalabad Fine Looms"
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">City</label>
              <input
                type="text"
                value={supplierForm.city}
                onChange={(e) => setSupplierForm({ ...supplierForm, city: e.target.value })}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Phone *</label>
              <input
                type="text"
                required
                value={supplierForm.phone}
                onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })}
                placeholder="0300-XXXXXXX"
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
            <div className="col-span-2">
              <label className="block font-semibold text-[#B8B0A2] mb-1">Specialty Fabrics (comma-separated)</label>
              <input
                type="text"
                value={supplierForm.specialtyFabrics}
                onChange={(e) => setSupplierForm({ ...supplierForm, specialtyFabrics: e.target.value })}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Save Mill Supplier</span>
          </button>
        </form>

        {/* Create Purchase Order */}
        <form onSubmit={handleCreatePO} className="lg:col-span-7 bg-[#0E0E13] border border-white/10 p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
            <ClipboardList className="w-4 h-4 text-[#D4AF37]" />
            <h3 className="font-serif text-base font-bold text-[#F7F4EE]">Create Mill Purchase Order</h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Supplier</label>
              <select
                value={poSupplierId || suppliers[0]?.id || ''}
                onChange={(e) => setPoSupplierId(e.target.value)}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
              >
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.city})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Catalog SKU to Replenish</label>
              <select
                value={poProductId || products[0]?.id || ''}
                onChange={(e) => setPoProductId(e.target.value)}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} (Stock: {p.stockQuantity ?? 0})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Order Quantity (Suits/Bolts)</label>
              <input
                type="number"
                min={1}
                value={poQty}
                onChange={(e) => setPoQty(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Wholesale Unit Cost (PKR)</label>
              <input
                type="number"
                min={100}
                value={poUnitCost}
                onChange={(e) => setPoUnitCost(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#B8B0A2] mb-1">Dispatch / Dye Lot Notes</label>
              <input
                type="text"
                value={poNotes}
                onChange={(e) => setPoNotes(e.target.value)}
                placeholder="Optional bale tracking or shade reference"
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={suppliers.length === 0 || products.length === 0}
            className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Issue Purchase Order ({formatPKR((poQty || 1) * (poUnitCost || 0))})</span>
          </button>
        </form>
      </div>

      {/* Suppliers Directory */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3">
        <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
          Approved Textile Mills &amp; Suppliers ({suppliers.length})
        </h4>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          {suppliers.map((sup) => (
            <div key={sup.id} className="p-3.5 bg-[#121216] border border-white/10 space-y-1">
              <div className="flex items-center justify-between">
                <strong className="text-[#F7F4EE]">{sup.name}</strong>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {sup.status}
                </span>
              </div>
              <p className="text-[#B8B0A2]">{sup.city} · Lead time: {sup.leadTimeDays} days</p>
              <p className="font-mono text-[11px] text-[#D4AF37]">{sup.phone}</p>
              <p className="text-[11px] text-[#8C8478]">{sup.specialtyFabrics?.join(', ')}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Purchase Orders Table */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3">
        <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
          Purchase Orders ({purchaseOrders.length})
        </h4>
        {purchaseOrders.length === 0 ? (
          <p className="text-xs text-[#8C8478] py-4">No purchase orders created yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[640px]">
              <thead className="bg-[#121216] border-b border-white/10 text-[10px] uppercase tracking-wider text-[#B8B0A2]">
                <tr>
                  <th className="py-2.5 px-3">PO Reference</th>
                  <th className="py-2.5 px-3">Supplier</th>
                  <th className="py-2.5 px-3">Items</th>
                  <th className="py-2.5 px-3">Total Cost</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {purchaseOrders.map((po) => (
                  <tr key={po.id} className="hover:bg-[#14141A]/70">
                    <td className="py-2.5 px-3 font-mono font-bold text-[#F7F4EE]">{po.id}</td>
                    <td className="py-2.5 px-3 text-[#F7F4EE]">{po.supplierName}</td>
                    <td className="py-2.5 px-3 text-[#B8B0A2]">
                      {po.items.map((it) => `${it.title} × ${it.quantity}`).join(', ')}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-semibold text-[#F7F4EE]">
                      {formatPKR(po.totalCost)}
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase border ${
                          po.status === 'Received'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                        }`}
                      >
                        {po.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {po.status === 'Ordered' ? (
                        <button
                          type="button"
                          disabled={busyId === po.id}
                          onClick={() => void handleReceivePO(po.id)}
                          className="px-3 py-1 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold inline-flex items-center gap-1 transition-colors"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{busyId === po.id ? 'Receiving...' : 'Mark Received (+Stock)'}</span>
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#8C8478]">Stocked</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
