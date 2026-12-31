import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Database,
  Download,
  RefreshCw,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import type { Order, Product, StoreSettings } from '../../types';
import { adminFetch } from '../../utils/adminApi';

interface DiagnosticsPayload {
  overallStatus: string;
  environmentMode: string;
  checks?: Array<{ key: string; label: string; status: string; detail: string }>;
  maskedSecrets?: Record<string, string>;
  catalogProductsCount?: number;
  ordersCount?: number;
}

interface BackupRecord {
  id: string;
  createdAt: string;
  filename: string;
  bytes: number;
  productsCount: number;
  ordersCount: number;
}

interface WhatsAppSyncLog {
  id: string;
  timestamp: string;
  adminName: string;
  format: string;
  itemCount: number;
  targetPhone: string;
  status: string;
}

interface AdminSettingsBackupsTabProps {
  storeSettings: StoreSettings;
  products: Product[];
  orders: Order[];
  onSaveSettings: (patch: Partial<StoreSettings>) => Promise<void> | void;
  showToast: (msg: string) => void;
}

export const AdminSettingsBackupsTab: React.FC<AdminSettingsBackupsTabProps> = ({
  storeSettings,
  products,
  orders,
  onSaveSettings,
  showToast,
}) => {
  const [form, setForm] = useState<StoreSettings>(storeSettings);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsPayload | null>(null);
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [syncLogs, setSyncLogs] = useState<WhatsAppSyncLog[]>([]);
  const [isLoadingDiag, setIsLoadingDiag] = useState(false);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);

  useEffect(() => {
    setForm(storeSettings);
  }, [storeSettings]);

  const loadDiagnosticsAndBackups = useCallback(async () => {
    setIsLoadingDiag(true);
    try {
      const [diagRes, bkpRes, waRes] = await Promise.all([
        adminFetch('/api/diagnostics'),
        adminFetch('/api/admin/backups'),
        adminFetch('/api/admin/whatsapp-sync/log'),
      ]);
      if (diagRes.ok) setDiagnostics(await diagRes.json());
      if (bkpRes.ok) {
        const bData = await bkpRes.json();
        setBackups(bData.backups || []);
      }
      if (waRes.ok) {
        const wData = await waRes.json();
        setSyncLogs(wData.logs || []);
      }
    } catch {
      // keep silent if offline
    } finally {
      setIsLoadingDiag(false);
    }
  }, []);

  useEffect(() => {
    void loadDiagnosticsAndBackups();
  }, [loadDiagnosticsAndBackups]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveSettings(form);
    showToast('Store settings saved & persisted to server.');
  };

  const handleCreateServerBackup = async () => {
    setIsCreatingBackup(true);
    try {
      const res = await adminFetch('/api/admin/backups/create', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Backup failed');
      showToast('Server backup snapshot persisted to disk.');
      await loadDiagnosticsAndBackups();
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Backup creation failed');
    } finally {
      setIsCreatingBackup(false);
    }
  };

  const handleDownloadJsonSnapshot = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      store: form.storeName,
      settings: form,
      products,
      orders,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `niaz_cloth_house_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Local JSON export downloaded.');
  };

  return (
    <div className="space-y-6 text-xs">
      {/* Store Identity, Wallets & Shipping Form */}
      <form onSubmit={handleSave} className="bg-[#0E0E13] border border-white/10 p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2 border-b border-white/10 pb-3">
          <Settings className="w-4 h-4 text-[#D4AF37]" />
          <h3 className="font-serif text-lg font-bold text-[#F7F4EE]">
            Store Settings, Wallets &amp; Courier Shipping
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Store Name</label>
            <input
              type="text"
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Tagline</label>
            <input
              type="text"
              value={form.tagline}
              onChange={(e) => setForm({ ...form, tagline: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-[#B8B0A2] mb-1">Physical Address</label>
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Official WhatsApp</label>
            <input
              type="text"
              value={form.whatsapp}
              onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Voice Phone</label>
            <input
              type="text"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">EasyPaisa Number</label>
            <input
              type="text"
              value={form.easypaisaNumber}
              onChange={(e) => setForm({ ...form, easypaisaNumber: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">EasyPaisa Account Title</label>
            <input
              type="text"
              value={form.easypaisaTitle}
              onChange={(e) => setForm({ ...form, easypaisaTitle: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">JazzCash Number</label>
            <input
              type="text"
              value={form.jazzcashNumber}
              onChange={(e) => setForm({ ...form, jazzcashNumber: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">JazzCash Account Title</label>
            <input
              type="text"
              value={form.jazzcashTitle}
              onChange={(e) => setForm({ ...form, jazzcashTitle: e.target.value })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Domestic Shipping Fee (PKR)</label>
            <input
              type="number"
              min={0}
              value={form.shippingFee}
              onChange={(e) => setForm({ ...form, shippingFee: Number(e.target.value) })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">
              Free Shipping Threshold (PKR)
            </label>
            <input
              type="number"
              min={0}
              value={form.freeShippingThreshold}
              onChange={(e) => setForm({ ...form, freeShippingThreshold: Number(e.target.value) })}
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>
        </div>

        <div className="flex justify-end pt-3 border-t border-white/10">
          <button
            type="submit"
            className="px-6 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider transition-colors"
          >
            Save Store Settings
          </button>
        </div>
      </form>

      {/* Server Diagnostics & Backups */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-[#0E0E13] border border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#D4AF37]" />
              <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
                Server Environment &amp; Readiness
              </h4>
            </div>
            <button
              type="button"
              onClick={() => void loadDiagnosticsAndBackups()}
              className="text-[11px] font-semibold text-[#D4AF37] inline-flex items-center gap-1 hover:underline"
            >
              <RefreshCw className={`w-3 h-3 ${isLoadingDiag ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>

          {diagnostics ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between p-2.5 bg-[#121216] border border-white/10">
                <span className="text-[#B8B0A2]">Mode / Overall Readiness</span>
                <strong className="font-mono text-[#F7F4EE]">
                  {diagnostics.environmentMode} · {diagnostics.overallStatus}
                </strong>
              </div>
              {diagnostics.maskedSecrets &&
                Object.entries(diagnostics.maskedSecrets).map(([key, val]) => (
                  <div key={key} className="flex items-center justify-between py-1 border-b border-white/10">
                    <span className="font-mono text-[#B8B0A2]">{key}</span>
                    <span className="font-mono text-[#F7F4EE]">{val}</span>
                  </div>
                ))}
              <p className="pt-2 text-[11px] leading-relaxed text-[#B8B0A2]">
                Easypaisa uses <strong className="text-[#F7F4EE]">REST API v4</strong>:{' '}
                <span className="font-mono text-[#E8D5A7]">EASYPAISA_STORE_ID</span>,{' '}
                <span className="font-mono text-[#E8D5A7]">EASYPAISA_USERNAME</span>, and{' '}
                <span className="font-mono text-[#E8D5A7]">EASYPAISA_PASSWORD</span> are required (no Hash Key is used).{' '}
                <span className="font-mono text-[#E8D5A7]">EASYPAISA_ACCOUNT_NUM</span> is optional unless your merchant contract requires it for inquiry,{' '}
                <span className="font-mono text-[#E8D5A7]">EASYPAISA_WEBHOOK_SECRET</span> is optional for signed callbacks only, and{' '}
                <span className="font-mono text-[#E8D5A7]">EASYPAISA_REFUND_ENABLED</span> defaults to{' '}
                <span className="font-mono text-[#E8D5A7]">false</span>.
              </p>
            </div>
          ) : (
            <p className="text-[#8C8478]">Loading server diagnostics...</p>
          )}
        </div>

        <div className="lg:col-span-6 bg-[#0E0E13] border border-white/10 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#D4AF37]" />
              <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
                Backups &amp; Export ({backups.length})
              </h4>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isCreatingBackup}
                onClick={() => void handleCreateServerBackup()}
                className="px-3 py-1.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-50"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>{isCreatingBackup ? 'Saving...' : 'Create Server Backup'}</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJsonSnapshot}
                className="px-3 py-1.5 bg-[#14141A] border border-white/15 hover:border-[#D4AF37]/50 hover:bg-[#1C1C24] text-[#F7F4EE] font-semibold inline-flex items-center gap-1 transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Export JSON</span>
              </button>
            </div>
          </div>

          {backups.length === 0 ? (
            <p className="text-[#8C8478]">No disk snapshots created yet in this environment.</p>
          ) : (
            <div className="divide-y divide-white/10 max-h-44 overflow-y-auto">
              {backups.map((b) => (
                <div key={b.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <strong className="font-mono text-[#F7F4EE] block">{b.filename}</strong>
                    <span className="text-[11px] text-[#8C8478]">
                      {b.productsCount} products · {b.ordersCount} orders
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-mono text-[11px]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Saved</span>
                  </span>
                </div>
              ))}
            </div>
          )}

          {syncLogs.length > 0 && (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <span className="font-bold text-[#F7F4EE] block">Recent WhatsApp Catalog Exports</span>
              {syncLogs.slice(0, 4).map((l) => (
                <div key={l.id} className="flex justify-between text-[11px] text-[#B8B0A2]">
                  <span>
                    {l.adminName} · {l.format} ({l.itemCount} items)
                  </span>
                  <span className="font-mono text-[#8C8478]">{new Date(l.timestamp).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
