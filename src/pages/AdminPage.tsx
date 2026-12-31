import React, { useCallback, useEffect, useState } from 'react';
import {
  BellRing,
  Building2,
  ClipboardList,
  CreditCard,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Package,
  Percent,
  Settings,
  Share2,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { collection, onSnapshot } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { useAuth, type PatronProfile } from '../context/AuthContext';
import { useShop } from '../context/ShopContext';
import { useReviews } from '../context/ReviewContext';
import { AdminInactivityManager } from '../core/security/AdminInactivityManager';
import {
  type AdminSessionUser,
  adminFetch,
  changeAdminPassword,
  logoutAdminSession,
  verifyAdminSession,
} from '../utils/adminApi';
import type {
  Product,
  PurchaseOrderRecord,
  StockMovementRecord,
  SupplierRecord,
} from '../types';
import type { NotificationCampaignType } from '../services/fcmPersonalization';
import { WhatsAppCatalogSyncModal } from '../components/WhatsAppCatalogSyncModal';
import { AdminFcmCampaignsTab } from '../components/admin/AdminFcmCampaignsTab';
import { AdminLoginGate } from '../components/admin/AdminLoginGate';
import {
  AdminOverviewTab,
  type InventoryOverviewData,
} from '../components/admin/AdminOverviewTab';
import { AdminInventoryTab } from '../components/admin/AdminInventoryTab';
import { AdminStockLedgerTab } from '../components/admin/AdminStockLedgerTab';
import { AdminSuppliersTab } from '../components/admin/AdminSuppliersTab';
import { AdminOrdersTab } from '../components/admin/AdminOrdersTab';
import { AdminPaymentsRefundsTab } from '../components/admin/AdminPaymentsRefundsTab';
import { AdminPricingPromosTab } from '../components/admin/AdminPricingPromosTab';
import { AdminUsersReviewsTab } from '../components/admin/AdminUsersReviewsTab';
import { AdminSettingsBackupsTab } from '../components/admin/AdminSettingsBackupsTab';

type AdminTab =
  | 'overview'
  | 'inventory'
  | 'stock-ledger'
  | 'suppliers'
  | 'orders'
  | 'payments'
  | 'pricing'
  | 'users'
  | 'push'
  | 'settings';

export const AdminPage: React.FC = () => {
  const {
    products,
    orders,
    storeSettings,
    addProduct,
    updateProduct,
    archiveProduct,
    deleteProduct,
    updateOrderStatus,
    createManualOrder,
    updateStoreSettings,
    refreshCatalogFromServer,
    refreshAdminOrdersFromServer,
    showToast,
  } = useShop();

  const { allReviews, newsletterSubscribers } = useReviews();
  const { user: firebaseUser } = useAuth();

  const [currentAdmin, setCurrentAdmin] = useState<AdminSessionUser | null>(null);
  const [isVerifyingSession, setIsVerifyingSession] = useState(true);
  const [inactivityNotice, setInactivityNotice] = useState<string | null>(null);
  const [inactivityRemainingSeconds, setInactivityRemainingSeconds] = useState<number | null>(null);
  const inactivityRef = React.useRef<AdminInactivityManager | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [isWhatsAppSyncOpen, setIsWhatsAppSyncOpen] = useState(false);
  const [selectedSyncProductId, setSelectedSyncProductId] = useState<string | null>(null);
  const [pushPresetProduct, setPushPresetProduct] = useState<Product | null>(null);
  const [pushPresetMode, setPushPresetMode] = useState<NotificationCampaignType>('new_arrival');

  // Authoritative Inventory Overview State
  const [overview, setOverview] = useState<InventoryOverviewData | null>(null);
  const [stockMovements, setStockMovements] = useState<StockMovementRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderRecord[]>([]);
  const [adminProducts, setAdminProducts] = useState<Product[]>([]);
  const [registeredUsers, setRegisteredUsers] = useState<PatronProfile[]>([]);

  // Password Change Modal
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPwInput, setCurrentPwInput] = useState('');
  const [newPwInput, setNewPwInput] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  const loadInventoryOverview = useCallback(async () => {
    try {
      const res = await adminFetch('/api/inventory/overview');
      if (!res.ok) return;
      const data = await res.json();
      setOverview({
        productsCount: data.productsCount,
        totalUnitsInStock: data.totalUnitsInStock,
        lowStockCount: data.lowStockCount,
        lowStockProducts: data.lowStockProducts || [],
        totalInventoryRetailValue: data.totalInventoryRetailValue || 0,
        totalInventoryCostValue: data.totalInventoryCostValue || 0,
        projectedGrossMarginPkr: data.projectedGrossMarginPkr || 0,
      });
      setStockMovements(data.stockMovements || []);
      setSuppliers(data.suppliers || []);
      setPurchaseOrders(data.purchaseOrders || []);
    } catch {
      // ignore offline
    }
  }, []);

  const loadAdminInventoryProducts = useCallback(async () => {
    try {
      const res = await adminFetch('/api/inventory/products?includeArchived=true');
      if (!res.ok) return;
      const data = await res.json();
      const list = Array.isArray(data?.items)
        ? data.items
        : Array.isArray(data?.products)
        ? data.products
        : null;
      if (list) {
        setAdminProducts(list as Product[]);
      }
    } catch {
      // ignore offline
    }
  }, []);

  const refreshAdminWorkspace = useCallback(async () => {
    await Promise.all([
      refreshCatalogFromServer(),
      refreshAdminOrdersFromServer(),
      loadInventoryOverview(),
      loadAdminInventoryProducts(),
    ]);
  }, [
    refreshCatalogFromServer,
    refreshAdminOrdersFromServer,
    loadInventoryOverview,
    loadAdminInventoryProducts,
  ]);

  // Verify HttpOnly cookie session cleanly on mount (zero localStorage/sessionStorage tokens)
  useEffect(() => {
    let active = true;
    verifyAdminSession()
      .then((res) => {
        if (!active) return;
        if (res.authenticated && res.user) {
          setCurrentAdmin(res.user);
        } else {
          setCurrentAdmin(null);
        }
      })
      .finally(() => {
        if (active) setIsVerifyingSession(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load authoritative orders & stock overview once admin authenticated
  useEffect(() => {
    if (!currentAdmin) return;
    void refreshAdminWorkspace();
  }, [currentAdmin, refreshAdminWorkspace]);

  // Real-time Firestore registered users listener (strictly if Firebase Super Admin signed in)
  useEffect(() => {
    if (!firebaseUser || firebaseUser.email !== 'uzairaliuzairali640@gmail.com') return;
    const unsub = onSnapshot(
      collection(db, 'users'),
      (snap) => {
        const list: PatronProfile[] = [];
        snap.forEach((d) => list.push(d.data() as PatronProfile));
        setRegisteredUsers(list);
      },
      (err) => console.warn('[Admin] Users listener:', err?.message || err)
    );
    return () => unsub();
  }, [firebaseUser]);

  // 30-Minute Inactivity Auto-Timeout
  useEffect(() => {
    if (!currentAdmin) {
      inactivityRef.current?.stop();
      inactivityRef.current = null;
      return;
    }

    const manager = new AdminInactivityManager({
      onWarning: (rem) => setInactivityRemainingSeconds(rem),
      onTimeout: async () => {
        setInactivityRemainingSeconds(null);
        setInactivityNotice(
          'Your administrative session timed out after 30 minutes of inactivity. Please sign in again.'
        );
        await logoutAdminSession();
        setCurrentAdmin(null);
        showToast('Admin session expired after 30 minutes of inactivity.');
      },
      onActivity: () => setInactivityRemainingSeconds(null),
    });
    inactivityRef.current = manager;
    manager.start();

    return () => {
      manager.stop();
      inactivityRef.current = null;
    };
  }, [currentAdmin, showToast]);

  const handleLogout = async () => {
    await logoutAdminSession();
    setCurrentAdmin(null);
    showToast('Administrator signed out securely.');
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPwInput.length < 10) {
      showToast('New administrator password must be at least 10 characters.');
      return;
    }
    setIsUpdatingPassword(true);
    try {
      const msg = await changeAdminPassword(currentPwInput, newPwInput);
      setCurrentPwInput('');
      setNewPwInput('');
      setIsPasswordModalOpen(false);
      showToast(msg);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Password change failed');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  if (isVerifyingSession) {
    return (
      <div className="w-full bg-[#0B0B0F] min-h-[75vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-8 h-8 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin mb-4" />
        <span className="text-xs uppercase tracking-widest text-[#D4AF37] font-semibold">
          Verifying Store Session
        </span>
      </div>
    );
  }

  if (!currentAdmin) {
    return (
      <AdminLoginGate
        inactivityNotice={inactivityNotice}
        onAuthenticated={(user) => {
          setCurrentAdmin(user);
          setInactivityNotice(null);
          showToast(`Welcome back, ${user.fullName || user.username}`);
        }}
      />
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'inventory', label: `Catalog (${products.length})`, icon: <Package className="w-4 h-4" /> },
    { id: 'stock-ledger', label: 'Stock Ledger', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'suppliers', label: `Suppliers (${suppliers.length})`, icon: <Building2 className="w-4 h-4" /> },
    { id: 'orders', label: `Orders (${orders.length})`, icon: <Truck className="w-4 h-4" /> },
    { id: 'payments', label: 'Payments & Refunds', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'pricing', label: 'Pricing & Banners', icon: <Percent className="w-4 h-4" /> },
    { id: 'users', label: 'Customers & Reviews', icon: <Users className="w-4 h-4" /> },
    { id: 'push', label: 'Push Alerts (FCM)', icon: <BellRing className="w-4 h-4" /> },
    { id: 'settings', label: 'Settings & Backups', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="w-full max-w-full overflow-x-hidden bg-[#0B0B0F] text-[#F7F4EE] min-h-screen py-8 sm:py-10">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Inactivity Warning Banner */}
        {inactivityRemainingSeconds !== null && (
          <div className="p-3 bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs flex items-center justify-between gap-3">
            <span>
              Your admin session will lock in <strong>{inactivityRemainingSeconds}s</strong> due to inactivity.
            </span>
            <button
              type="button"
              onClick={() => {
                inactivityRef.current?.resetActivity();
                setInactivityRemainingSeconds(null);
              }}
              className="px-3 py-1 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold"
            >
              Stay Signed In
            </button>
          </div>
        )}

        {/* Header Strip */}
        <div className="bg-[#0E0E13] border border-white/10 p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-2xl">
          <div>
            <span className="text-[11px] uppercase tracking-[0.2em] text-[#D4AF37] font-semibold block">
              Paris Bazaar · Rawalpindi · Est. 1970
            </span>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#F7F4EE] mt-0.5">
              Niaz Cloth House · Retail Operations
            </h1>
            <p className="text-xs text-[#B8B0A2] mt-0.5">
              Signed in as <strong className="text-[#F7F4EE]">{currentAdmin.fullName}</strong> (@{currentAdmin.username} · {currentAdmin.role})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedSyncProductId(null);
                setIsWhatsAppSyncOpen(true);
              }}
              className="px-3.5 py-2 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Sync to WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPasswordModalOpen(true)}
              className="px-3.5 py-2 bg-[#14141A] border border-white/15 hover:border-[#D4AF37]/50 hover:bg-[#1C1C24] text-[#F7F4EE] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Change Password</span>
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-3.5 py-2 bg-[#060608] hover:bg-[#14141A] border border-[#D4AF37]/40 text-[#D4AF37] text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-2 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors border ${
                activeTab === tab.id
                  ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37] font-bold'
                  : 'bg-[#121216] text-[#B8B0A2] border-white/10 hover:text-[#F7F4EE] hover:border-white/25'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* Tab Workspace */}
        {activeTab === 'overview' && (
          <AdminOverviewTab
            products={products}
            orders={orders}
            overview={overview}
            onNavigateTab={(t) => setActiveTab(t)}
            onOpenWhatsAppSync={() => {
              setSelectedSyncProductId(null);
              setIsWhatsAppSyncOpen(true);
            }}
          />
        )}

        {activeTab === 'inventory' && (
          <AdminInventoryTab
            products={adminProducts.length > 0 ? adminProducts : products}
            onAddProduct={async (prod) => {
              await addProduct(prod);
              await loadAdminInventoryProducts();
            }}
            onUpdateProduct={async (prod) => {
              await updateProduct(prod);
              await loadAdminInventoryProducts();
            }}
            onDeleteProduct={async (id) => {
              await deleteProduct(id);
              await loadAdminInventoryProducts();
            }}
            onArchiveProduct={async (id, archived) => {
              await archiveProduct(id, archived);
              await loadAdminInventoryProducts();
            }}
            onOpenWhatsAppSyncForProduct={(id) => {
              setSelectedSyncProductId(id);
              setIsWhatsAppSyncOpen(true);
            }}
            onOpenPushForProduct={(prod, mode) => {
              setPushPresetProduct(prod);
              setPushPresetMode(mode);
              setActiveTab('push');
            }}
            showToast={showToast}
          />
        )}

        {activeTab === 'stock-ledger' && (
          <AdminStockLedgerTab
            products={products}
            movements={stockMovements}
            onRefreshData={refreshAdminWorkspace}
            showToast={showToast}
          />
        )}

        {activeTab === 'suppliers' && (
          <AdminSuppliersTab
            suppliers={suppliers}
            purchaseOrders={purchaseOrders}
            products={products}
            onRefreshData={refreshAdminWorkspace}
            showToast={showToast}
          />
        )}

        {activeTab === 'orders' && (
          <AdminOrdersTab
            orders={orders}
            products={products}
            onTransitionStatus={async (orderId, newStatus, note) => {
              await updateOrderStatus(orderId, newStatus, note);
            }}
            onCreateManualOrder={async (order) => {
              await createManualOrder(order);
            }}
            showToast={showToast}
          />
        )}

        {activeTab === 'payments' && (
          <AdminPaymentsRefundsTab
            onOrderMutated={refreshAdminWorkspace}
            showToast={showToast}
          />
        )}

        {activeTab === 'pricing' && (
          <AdminPricingPromosTab
            products={products}
            storeSettings={storeSettings}
            onUpdateProduct={updateProduct}
            onUpdateSettings={updateStoreSettings}
            showToast={showToast}
          />
        )}

        {activeTab === 'users' && (
          <AdminUsersReviewsTab
            orders={orders}
            registeredUsers={registeredUsers}
            reviews={allReviews}
            subscribers={newsletterSubscribers}
            onToggleVerifyReview={async (reviewId, verified) => {
              try {
                const res = await adminFetch(`/api/reviews/${encodeURIComponent(reviewId)}`, {
                  method: 'PATCH',
                  body: JSON.stringify({ verified }),
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data?.error || 'Failed to update review.');
                showToast(verified ? 'Review marked verified.' : 'Review unverified.');
              } catch (err: unknown) {
                showToast(err instanceof Error ? err.message : 'Review update failed.');
              }
            }}
            onDeleteReview={async (reviewId) => {
              try {
                const res = await adminFetch(`/api/reviews/${encodeURIComponent(reviewId)}`, {
                  method: 'DELETE',
                });
                const data = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(data?.error || 'Failed to delete review.');
                showToast('Review removed from catalog.');
              } catch (err: unknown) {
                showToast(err instanceof Error ? err.message : 'Review deletion failed.');
              }
            }}
          />
        )}

        {activeTab === 'push' && (
          <AdminFcmCampaignsTab
            presetProduct={pushPresetProduct}
            presetMode={pushPresetMode}
            onClearPreset={() => setPushPresetProduct(null)}
          />
        )}

        {activeTab === 'settings' && (
          <AdminSettingsBackupsTab
            storeSettings={storeSettings}
            products={products}
            orders={orders}
            onSaveSettings={updateStoreSettings}
            showToast={showToast}
          />
        )}
      </div>

      {/* WhatsApp Business Catalog Sync Modal */}
      <WhatsAppCatalogSyncModal
        isOpen={isWhatsAppSyncOpen}
        onClose={() => setIsWhatsAppSyncOpen(false)}
        products={products}
        currentAdminName={currentAdmin.fullName}
        initialSelectedProductId={selectedSyncProductId}
        defaultWhatsAppNumber={storeSettings.whatsapp}
      />

      {/* Real Authoritative Password Change Modal */}
      {isPasswordModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handlePasswordChange}
            className="bg-[#0E0E13] border border-white/15 max-w-md w-full p-6 space-y-4 text-xs text-[#F7F4EE] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="font-serif text-lg font-bold text-[#F7F4EE]">
                Change Administrator Password
              </h3>
              <button
                type="button"
                onClick={() => setIsPasswordModalOpen(false)}
                className="text-[#8C8478] hover:text-[#F7F4EE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Current Password *</label>
              <input
                type="password"
                required
                value={currentPwInput}
                onChange={(e) => setCurrentPwInput(e.target.value)}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">New Password (min 10 characters) *</label>
              <input
                type="password"
                required
                minLength={10}
                value={newPwInput}
                onChange={(e) => setNewPwInput(e.target.value)}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsPasswordModalOpen(false)}
                className="px-4 py-2 bg-[#14141A] border border-white/15 text-[#B8B0A2] hover:text-[#F7F4EE]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isUpdatingPassword}
                className="px-5 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider disabled:opacity-50"
              >
                {isUpdatingPassword ? 'Updating...' : 'Save New Password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
