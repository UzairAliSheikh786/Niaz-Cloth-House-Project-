import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  Database,
  DollarSign,
  Package,
  Share2,
  TrendingUp,
  Truck,
} from 'lucide-react';
import type { Order, Product } from '../../types';
import { formatPKR } from '../../context/ShopContext';

export interface InventoryOverviewData {
  productsCount: number;
  totalUnitsInStock: number;
  lowStockCount: number;
  lowStockProducts: Product[];
  totalInventoryRetailValue: number;
  totalInventoryCostValue: number;
  projectedGrossMarginPkr: number;
}

interface AdminOverviewTabProps {
  products: Product[];
  orders: Order[];
  overview: InventoryOverviewData | null;
  onNavigateTab: (tab: 'inventory' | 'stock-ledger' | 'orders' | 'payments' | 'settings') => void;
  onOpenWhatsAppSync: () => void;
}

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  products,
  orders,
  overview,
  onNavigateTab,
  onOpenWhatsAppSync,
}) => {
  const nonCancelledOrders = orders.filter(
    (o) => o.status !== 'Cancelled' && o.status !== 'Failed' && o.status !== 'Returned'
  );
  const grossRevenue = nonCancelledOrders.reduce((sum, o) => sum + (o.total || 0), 0);
  const avgOrderValue =
    nonCancelledOrders.length > 0 ? Math.round(grossRevenue / nonCancelledOrders.length) : 0;

  const pendingDispatchCount = orders.filter(
    (o) => o.status === 'Pending' || o.status === 'Confirmed' || o.status === 'Processing'
  ).length;
  const deliveredCount = orders.filter((o) => o.status === 'Delivered').length;

  const fallbackRetailValue = products.reduce(
    (sum, p) => sum + p.price * Math.max(0, p.stockQuantity ?? 0),
    0
  );
  const fallbackCostValue = products.reduce(
    (sum, p) => sum + (p.costPrice ?? Math.round(p.price * 0.68)) * Math.max(0, p.stockQuantity ?? 0),
    0
  );
  const retailValuation = overview?.totalInventoryRetailValue ?? fallbackRetailValue;
  const costValuation = overview?.totalInventoryCostValue ?? fallbackCostValue;
  const grossMargin = overview?.projectedGrossMarginPkr ?? retailValuation - costValuation;

  const lowStockItems =
    overview?.lowStockProducts ??
    products.filter((p) => !p.archived && (p.stockQuantity ?? 0) <= (p.lowStockThreshold ?? 5));

  const outOfStockItems = products.filter((p) => !p.inStock || (p.stockQuantity ?? 0) <= 0);

  return (
    <div className="space-y-6">
      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-2 shadow-xl">
          <div className="flex items-center justify-between text-xs text-[#B8B0A2] uppercase tracking-wider font-semibold">
            <span>Net Active Revenue</span>
            <DollarSign className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#F7F4EE] tabular-nums">
            {formatPKR(grossRevenue)}
          </p>
          <p className="text-[11px] text-[#8C8478]">
            Avg Order: <strong className="text-[#F7F4EE]">{formatPKR(avgOrderValue)}</strong> across{' '}
            {nonCancelledOrders.length} active orders
          </p>
        </div>

        <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-2 shadow-xl">
          <div className="flex items-center justify-between text-xs text-[#B8B0A2] uppercase tracking-wider font-semibold">
            <span>Inventory Retail Value</span>
            <Boxes className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#F7F4EE] tabular-nums">
            {formatPKR(retailValuation)}
          </p>
          <p className="text-[11px] text-[#8C8478]">
            {overview?.totalUnitsInStock ?? products.reduce((s, p) => s + (p.stockQuantity ?? 0), 0)}{' '}
            total units in stock
          </p>
        </div>

        <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-2 shadow-xl">
          <div className="flex items-center justify-between text-xs text-[#B8B0A2] uppercase tracking-wider font-semibold">
            <span>Projected Gross Margin</span>
            <TrendingUp className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-serif font-bold text-emerald-300 tabular-nums">
            {formatPKR(grossMargin)}
          </p>
          <p className="text-[11px] text-[#8C8478]">
            Wholesale Cost Basis: <strong className="text-[#F7F4EE]">{formatPKR(costValuation)}</strong>
          </p>
        </div>

        <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-2 shadow-xl">
          <div className="flex items-center justify-between text-xs text-[#B8B0A2] uppercase tracking-wider font-semibold">
            <span>Fulfillment Queue</span>
            <Truck className="w-4 h-4 text-[#D4AF37]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#F7F4EE] tabular-nums">
            {pendingDispatchCount} <span className="text-sm font-sans font-normal text-[#B8B0A2]">awaiting dispatch</span>
          </p>
          <p className="text-[11px] text-[#8C8478]">
            {deliveredCount} completed deliveries · {lowStockItems.length} low-stock alerts
          </p>
        </div>
      </div>

      {/* Action Shortcuts & Low Stock Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#0E0E13] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <h3 className="font-serif text-base font-bold text-[#F7F4EE]">
                Low Stock &amp; Replenishment Alerts ({lowStockItems.length})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('stock-ledger')}
              className="text-xs font-semibold text-[#D4AF37] hover:underline inline-flex items-center gap-1"
            >
              <span>Adjust in Stock Ledger</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {lowStockItems.length === 0 && outOfStockItems.length === 0 ? (
            <div className="p-6 text-center bg-[#121216] border border-white/10 text-xs text-[#B8B0A2]">
              <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
              All active fabric bolts are safely above their reorder thresholds.
            </div>
          ) : (
            <div className="divide-y divide-white/10 max-h-72 overflow-y-auto text-xs">
              {lowStockItems.map((item) => {
                const qty = item.stockQuantity ?? 0;
                return (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#F7F4EE] truncate">{item.title}</p>
                      <p className="text-[11px] text-[#8C8478] font-mono">
                        {item.sku || item.id} · {item.fabric} · Threshold: {item.lowStockThreshold ?? 5}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 font-mono font-bold text-[11px] shrink-0 ${
                        qty <= 0
                          ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                          : 'bg-amber-500/15 text-amber-200 border border-amber-500/30'
                      }`}
                    >
                      {qty <= 0 ? 'Out of Stock' : `${qty} left`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Store Operations Quick Controls */}
        <div className="lg:col-span-5 bg-[#0E0E13] border border-white/10 p-5 space-y-4">
          <div className="border-b border-white/10 pb-3">
            <h3 className="font-serif text-base font-bold text-[#F7F4EE]">Store Operations Quick Links</h3>
            <p className="text-xs text-[#B8B0A2]">Jump directly to core retail workflows</p>
          </div>

          <div className="grid grid-cols-1 gap-2.5 text-xs">
            <button
              type="button"
              onClick={onOpenWhatsAppSync}
              className="p-3 border border-[#25D366]/35 bg-[#25D366]/10 hover:bg-[#25D366]/15 text-left flex items-center justify-between transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Share2 className="w-4 h-4 text-[#25D366]" />
                <div>
                  <strong className="block text-[#F7F4EE]">Sync Inventory to WhatsApp Catalog</strong>
                  <span className="text-[11px] text-[#B8B0A2]">Generate Meta CSV feed or batch messages</span>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#25D366]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('orders')}
              className="p-3 border border-white/10 bg-[#121216] hover:bg-[#1C1C24] hover:border-[#D4AF37]/40 text-left flex items-center justify-between transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Truck className="w-4 h-4 text-[#D4AF37]" />
                <div>
                  <strong className="block text-[#F7F4EE]">Process Dispatch &amp; Order State Machine</strong>
                  <span className="text-[11px] text-[#B8B0A2]">{orders.length} total recorded orders</span>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#8C8478]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('inventory')}
              className="p-3 border border-white/10 bg-[#121216] hover:bg-[#1C1C24] hover:border-[#D4AF37]/40 text-left flex items-center justify-between transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Package className="w-4 h-4 text-[#D4AF37]" />
                <div>
                  <strong className="block text-[#F7F4EE]">Manage Fabric Catalog &amp; Photo Uploads</strong>
                  <span className="text-[11px] text-[#B8B0A2]">{products.length} listed SKUs</span>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#8C8478]" />
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('payments')}
              className="p-3 border border-white/10 bg-[#121216] hover:bg-[#1C1C24] hover:border-[#D4AF37]/40 text-left flex items-center justify-between transition-colors"
            >
              <div className="flex items-center gap-2.5">
                <Database className="w-4 h-4 text-[#D4AF37]" />
                <div>
                  <strong className="block text-[#F7F4EE]">Payment Ledger &amp; Wallet Reconciliation</strong>
                  <span className="text-[11px] text-[#B8B0A2]">Verify EasyPaisa, JazzCash &amp; issue refunds</span>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-[#8C8478]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
