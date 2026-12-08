import React, { useEffect, useState } from 'react';
import { Percent, Plus, Sparkles, Tag, Trash2 } from 'lucide-react';
import type { Product, StoreSettings } from '../../types';
import { formatPKR } from '../../context/ShopContext';

interface AdminPricingPromosTabProps {
  products: Product[];
  storeSettings: StoreSettings;
  onUpdateProduct: (product: Product) => Promise<void> | void;
  onUpdateSettings: (patch: Partial<StoreSettings>) => Promise<void> | void;
  showToast: (msg: string) => void;
}

export const AdminPricingPromosTab: React.FC<AdminPricingPromosTabProps> = ({
  products,
  storeSettings,
  onUpdateProduct,
  onUpdateSettings,
  showToast,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [newPromoTitle, setNewPromoTitle] = useState('');
  const [newPromoPercent, setNewPromoPercent] = useState(10);
  const [newPromoEnd, setNewPromoEnd] = useState('2026-12-31');
  const [announcementInput, setAnnouncementInput] = useState(storeSettings.announcementText || '');
  const [heroInput, setHeroInput] = useState(storeSettings.heroAnnouncement || '');

  useEffect(() => {
    setAnnouncementInput(storeSettings.announcementText || '');
    setHeroInput(storeSettings.heroAnnouncement || '');
  }, [storeSettings]);

  const filtered = products.filter((p) =>
    p.title.toLowerCase().includes(searchQuery.toLowerCase().trim())
  );

  const handleSetDiscount = async (item: Product, pct: number) => {
    const basePrice =
      item.originalPrice && item.originalPrice > item.price ? item.originalPrice : item.price;
    const discountedPrice = Math.round((basePrice * (1 - pct / 100)) / 50) * 50;
    await onUpdateProduct({
      ...item,
      originalPrice: basePrice,
      price: discountedPrice,
    });
    showToast(`Applied ${pct}% approved markdown on ${item.title}`);
  };

  const handleClearDiscount = async (item: Product) => {
    const restoredPrice =
      item.originalPrice && item.originalPrice > item.price ? item.originalPrice : item.price;
    await onUpdateProduct({
      ...item,
      price: restoredPrice,
      originalPrice: undefined,
    });
    showToast(`Cleared discount on ${item.title}`);
  };

  const handleCreatePromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPromoTitle.trim()) return;
    const existing = storeSettings.promotions || [];
    const nextPromo = {
      id: `promo-${Date.now()}`,
      title: newPromoTitle.trim(),
      discountPercent: Math.max(1, Math.min(70, Number(newPromoPercent) || 10)),
      startDate: new Date().toISOString().slice(0, 10),
      endDate: newPromoEnd || '2026-12-31',
      active: true,
    };
    await onUpdateSettings({ promotions: [...existing, nextPromo] });
    setNewPromoTitle('');
    showToast(`Created promotion "${nextPromo.title}"`);
  };

  return (
    <div className="space-y-6">
      {/* Storefront Announcements & Hero */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-4 text-xs">
        <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
          <Sparkles className="w-4 h-4 text-[#D4AF37]" />
          <h3 className="font-serif text-base font-bold text-[#F7F4EE]">
            Storefront Banners &amp; Announcement Bar
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block font-semibold text-[#B8B0A2]">Top Announcement Ribbon</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={announcementInput}
                onChange={(e) => setAnnouncementInput(e.target.value)}
                className="flex-1 px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="button"
                onClick={() => void onUpdateSettings({ announcementText: announcementInput.trim() })}
                className="px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold shrink-0 transition-colors"
              >
                Save
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block font-semibold text-[#B8B0A2]">Hero Collection Headline</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={heroInput}
                onChange={(e) => setHeroInput(e.target.value)}
                className="flex-1 px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
              />
              <button
                type="button"
                onClick={() => void onUpdateSettings({ heroAnnouncement: heroInput.trim() })}
                className="px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold shrink-0 transition-colors"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Store-Wide Promotional Campaigns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form onSubmit={handleCreatePromo} className="lg:col-span-5 bg-[#0E0E13] border border-white/10 p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 border-b border-white/10 pb-2.5">
            <Tag className="w-4 h-4 text-[#D4AF37]" />
            <h4 className="font-serif text-base font-bold text-[#F7F4EE]">Seasonal Campaign Discount</h4>
          </div>
          <p className="text-[11px] text-[#B8B0A2]">
            Active campaigns are evaluated authoritatively on the server during checkout calculation.
          </p>
          <div>
            <label className="block font-semibold text-[#B8B0A2] mb-1">Campaign Title *</label>
            <input
              type="text"
              required
              value={newPromoTitle}
              onChange={(e) => setNewPromoTitle(e.target.value)}
              placeholder="e.g. Eid Al-Adha Heritage Week"
              className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Discount %</label>
              <input
                type="number"
                min={1}
                max={70}
                value={newPromoPercent}
                onChange={(e) => setNewPromoPercent(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[#B8B0A2] mb-1">Valid Until</label>
              <input
                type="date"
                value={newPromoEnd}
                onChange={(e) => setNewPromoEnd(e.target.value)}
                className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Activate Promotion</span>
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#0E0E13] border border-white/10 p-5 space-y-3 text-xs">
          <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
            Configured Promotions ({storeSettings.promotions?.length || 0})
          </h4>
          {!storeSettings.promotions || storeSettings.promotions.length === 0 ? (
            <p className="text-[#B8B0A2] py-6 text-center bg-[#121216] border border-white/10">
              No active promotional campaigns. Store runs strictly at regular catalog mill prices.
            </p>
          ) : (
            <div className="space-y-2.5">
              {storeSettings.promotions.map((promo) => (
                <div
                  key={promo.id}
                  className="p-3 border border-white/10 bg-[#121216] flex items-center justify-between gap-3"
                >
                  <div>
                    <strong className="text-[#F7F4EE] block">{promo.title}</strong>
                    <span className="text-[11px] text-[#8C8478] font-mono">
                      -{promo.discountPercent}% · Ends {promo.endDate}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const updated = storeSettings.promotions.map((p) =>
                          p.id === promo.id ? { ...p, active: !p.active } : p
                        );
                        void onUpdateSettings({ promotions: updated });
                      }}
                      className={`px-2.5 py-1 text-[11px] font-bold border ${
                        promo.active
                          ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                          : 'bg-[#14141A] border-white/15 text-[#B8B0A2]'
                      }`}
                    >
                      {promo.active ? 'Active' : 'Paused'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const updated = storeSettings.promotions.filter((p) => p.id !== promo.id);
                        void onUpdateSettings({ promotions: updated });
                      }}
                      className="p-1.5 text-red-300 hover:bg-red-500/15 border border-red-500/30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Per-Product Markdown Controls */}
      <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-4 text-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <Percent className="w-4 h-4 text-[#D4AF37]" />
            <h4 className="font-serif text-base font-bold text-[#F7F4EE]">
              Per-Article Sale Markdowns
            </h4>
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter fabrics..."
            className="px-3 py-1.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] sm:w-64"
          />
        </div>

        <div className="divide-y divide-white/10">
          {filtered.map((item) => {
            const hasDiscount = Boolean(item.originalPrice && item.originalPrice > item.price);
            const discountPct = hasDiscount
              ? Math.round(((item.originalPrice! - item.price) / item.originalPrice!) * 100)
              : 0;

            return (
              <div key={item.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <strong className="text-[#F7F4EE]">{item.title}</strong>
                  <div className="text-[11px] font-mono text-[#B8B0A2] mt-0.5">
                    Selling: <strong className="text-[#F7F4EE]">{formatPKR(item.price)}</strong>
                    {hasDiscount && (
                      <span className="ml-2 text-emerald-400">
                        (Regular {formatPKR(item.originalPrice!)} · -{discountPct}% off)
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSetDiscount(item, 10)}
                    className="px-2.5 py-1 border border-white/15 bg-[#14141A] text-[#F7F4EE] hover:border-[#D4AF37] font-semibold transition-colors"
                  >
                    10% Off
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSetDiscount(item, 15)}
                    className="px-2.5 py-1 border border-white/15 bg-[#14141A] text-[#F7F4EE] hover:border-[#D4AF37] font-semibold transition-colors"
                  >
                    15% Off
                  </button>
                  {hasDiscount && (
                    <button
                      type="button"
                      onClick={() => void handleClearDiscount(item)}
                      className="px-2.5 py-1 border border-red-500/30 text-red-300 hover:bg-red-500/15 font-semibold transition-colors"
                    >
                      Clear Sale
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
