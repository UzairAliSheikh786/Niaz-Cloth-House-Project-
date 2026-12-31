import React, { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BellRing,
  Camera,
  Edit3,
  Package,
  Plus,
  Search,
  Share2,
  X,
} from 'lucide-react';
import {
  type FabricType,
  type FabricWeightCategory,
  type Gender,
  MENS_FABRICS,
  type Product,
  type ThreadCountCategory,
  type WeaveTypeCategory,
  WOMEN_EMBROIDERY_BRANDS,
  WOMEN_PRINTED_BRANDS,
} from '../../types';
import { adminFetch } from '../../utils/adminApi';
import { formatPKR } from '../../context/ShopContext';
import type { NotificationCampaignType } from '../../services/fcmPersonalization';

export const PRESET_FABRIC_IMAGES = [
  { label: 'Festive Embroidered Lawn', url: '/images/khaadi_editorial_hero_1791657181176.jpg' },
  { label: 'Luxury Lawn & Chiffon Dupatta', url: '/images/product_womens_lawn_chiffon_1791569231005.jpg' },
  { label: 'Printed Summer Lawn Collection', url: '/images/khaadi_unstitched_boutique_1791657162979.jpg' },
  { label: "Men's Pure Imperial Chinese Boski Silk", url: '/images/product_mens_pure_boski_1791569243386.jpg' },
  { label: "Men's Luxury Boski Display", url: '/images/khaadi_mens_boski_display_1791657195697.jpg' },
  { label: "Men's Executive Wash & Wear / Cotton", url: '/images/product_mens_latha_cotton_1791569254348.jpg' },
  { label: 'Authentic Unstitched Rolls (Paris Bazaar)', url: '/images/heritage_unstitched_rolls_1791658049901.jpg' },
  { label: 'Boutique Fabric Wall', url: '/images/khaadi_unstitched_palace_1791658025090.jpg' },
  { label: 'Niaz 1970 Master Heritage Fabric', url: '/images/hero_niaz_luxury_fabric_1791569218384.jpg' },
];

interface AdminInventoryTabProps {
  products: Product[];
  initialSearchQuery?: string;
  onAddProduct: (product: Product) => Promise<void> | void;
  onUpdateProduct: (product: Product) => Promise<void> | void;
  onDeleteProduct: (productId: string) => Promise<void> | void;
  onArchiveProduct?: (productId: string, archived: boolean) => Promise<void> | void;
  onOpenWhatsAppSyncForProduct: (productId: string) => void;
  onOpenPushForProduct: (product: Product, mode: NotificationCampaignType) => void;
  showToast: (msg: string) => void;
}

const DEFAULT_NEW_PRODUCT: Partial<Product> = {
  title: '',
  gender: 'Men',
  fabric: 'Boski',
  collection: 'Royal Heirloom Men',
  season: 'All Season',
  price: 15000,
  costPrice: 10200,
  stockQuantity: 15,
  lowStockThreshold: 5,
  inStock: true,
  featured: false,
  newArrival: true,
  rating: 5.0,
  reviewsCount: 1,
  primaryImage: '/images/product_mens_pure_boski_1791569243386.jpg',
  description: 'Master unstitched Pakistani fabric cut.',
  cutDetails: { length: '4.5 Standard Meters', width: '54 Inches (Double Width)' },
  weightGrade: '8-Pound Heavy Drape',
  fabricWeight: 'Heavy Weight (220 GSM)',
  fabricWeightCategory: 'Heavy Weight',
  threadCount: 'Super 120s High Count',
  threadCountCategory: 'Superfine (100s-120s)',
  weaveType: 'Sateen / Boski Weave',
  weaveTypeCategory: 'Sateen / Boski Weave',
  color: 'Ivory Cream',
  colorHex: '#FAF8F3',
  care: {
    washing: 'Dry clean recommended.',
    shrinkage: 'Pre-treated.',
    ironing: 'Steam iron inside out.',
    preservation: 'Keep in muslin cover.',
  },
  heritageNotes: 'Hand-inspected by master artisans at Paris Bazaar.',
};

export const AdminInventoryTab: React.FC<AdminInventoryTabProps> = ({
  products,
  initialSearchQuery = '',
  onAddProduct,
  onUpdateProduct,
  onDeleteProduct,
  onArchiveProduct,
  onOpenWhatsAppSyncForProduct,
  onOpenPushForProduct,
  showToast,
}) => {
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [genderFilter, setGenderFilter] = useState<'All' | 'Women' | 'Men'>('All');
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived' | 'all'>('active');
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newProductForm, setNewProductForm] = useState<Partial<Product>>(DEFAULT_NEW_PRODUCT);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isUploadingImage, setIsUploadingImage] = useState(false);

  const filteredProducts = products.filter((p) => {
    if (archiveFilter === 'active' && p.archived) return false;
    if (archiveFilter === 'archived' && !p.archived) return false;
    if (genderFilter !== 'All' && p.gender !== genderFilter) return false;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      p.title.toLowerCase().includes(q) ||
      p.fabric.toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.brand || '').toLowerCase().includes(q) ||
      (p.craftType || '').toLowerCase().includes(q)
    );
  });

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'edit' | 'new'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showToast('Only PNG, JPEG, or WebP images are permitted.');
      e.target.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      showToast('Image file exceeds 5 MB security limit.');
      e.target.value = '';
      return;
    }

    setIsUploadingImage(true);
    const reader = new FileReader();
    reader.onload = async () => {
      const base64Data = String(reader.result || '');
      try {
        const res = await adminFetch('/api/admin/upload-image', {
          method: 'POST',
          body: JSON.stringify({
            imageData: base64Data,
            filename: target === 'edit' ? editingProduct?.title || 'suit' : newProductForm.title || 'suit',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.url) {
          throw new Error(data.message || data.error || 'Upload rejected by server.');
        }

        if (target === 'edit' && editingProduct) {
          const gallery = editingProduct.galleryImages || [];
          setEditingProduct({
            ...editingProduct,
            primaryImage: data.url,
            galleryImages: gallery.includes(data.url) ? gallery : [data.url, ...gallery],
          });
        } else {
          const gallery = newProductForm.galleryImages || [];
          setNewProductForm((prev) => ({
            ...prev,
            primaryImage: data.url,
            galleryImages: gallery.includes(data.url) ? gallery : [data.url, ...gallery],
          }));
        }
        showToast('Fabric photograph verified and saved to /images/');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Image upload failed');
      } finally {
        setIsUploadingImage(false);
        e.target.value = '';
      }
    };
    reader.readAsDataURL(file);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProductForm.title?.trim() || !newProductForm.price) return;

    const created: Product = {
      id: `nch-${Date.now().toString().slice(-5)}`,
      sku:
        newProductForm.sku?.trim() ||
        `NCH-${(newProductForm.gender || 'M').slice(0, 1).toUpperCase()}-${Date.now().toString().slice(-4)}`,
      slug: `${newProductForm.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')}-${Date.now().toString().slice(-3)}`,
      title: newProductForm.title.trim(),
      subtitle: newProductForm.subtitle?.trim() || 'Unstitched Luxury Collection',
      gender: (newProductForm.gender as Gender) || 'Men',
      fabric: (newProductForm.fabric as FabricType) || 'Boski',
      brand:
        newProductForm.brand ||
        (newProductForm.gender === 'Women' ? 'Johara' : 'Niaz Signature Men'),
      craftType:
        newProductForm.craftType ||
        (newProductForm.gender === 'Women' ? 'Embroidery' : 'Plain / Solid'),
      collection: newProductForm.collection || 'Royal Heirloom',
      season: newProductForm.season || 'All Season',
      price: Number(newProductForm.price),
      originalPrice: newProductForm.originalPrice ? Number(newProductForm.originalPrice) : undefined,
      costPrice: Number(newProductForm.costPrice ?? Math.round(Number(newProductForm.price) * 0.68)),
      stockQuantity: Math.max(0, Number(newProductForm.stockQuantity ?? 10)),
      lowStockThreshold: Math.max(1, Number(newProductForm.lowStockThreshold ?? 5)),
      inStock: (newProductForm.stockQuantity ?? 10) > 0,
      featured: Boolean(newProductForm.featured),
      newArrival: Boolean(newProductForm.newArrival ?? true),
      rating: 5.0,
      reviewsCount: 1,
      primaryImage: newProductForm.primaryImage || PRESET_FABRIC_IMAGES[0].url,
      galleryImages:
        newProductForm.galleryImages && newProductForm.galleryImages.length > 0
          ? newProductForm.galleryImages
          : [newProductForm.primaryImage || PRESET_FABRIC_IMAGES[0].url],
      description: newProductForm.description || 'Authentic unstitched Pakistani fabric cut.',
      cutDetails: newProductForm.cutDetails || {
        length: '4.5 Standard Meters',
        width: '54 Inches (Double Width)',
      },
      weightGrade: newProductForm.weightGrade || 'Authentic Grade',
      fabricWeight: newProductForm.fabricWeight || 'Medium Weight (160 GSM)',
      fabricWeightCategory: (newProductForm.fabricWeightCategory as FabricWeightCategory) || 'Medium Weight',
      threadCount: newProductForm.threadCount || 'Super 120s High Count',
      threadCountCategory:
        (newProductForm.threadCountCategory as ThreadCountCategory) || 'Superfine (100s-120s)',
      weaveType: newProductForm.weaveType || 'Plain Weave',
      weaveTypeCategory: (newProductForm.weaveTypeCategory as WeaveTypeCategory) || 'Plain Weave',
      color: newProductForm.color || 'Ivory Cream',
      colorHex: newProductForm.colorHex || '#FAF8F3',
      care: newProductForm.care || DEFAULT_NEW_PRODUCT.care!,
      heritageNotes: newProductForm.heritageNotes || 'Archived since 1970.',
    };

    try {
      await onAddProduct(created);
      setNewProductForm(DEFAULT_NEW_PRODUCT);
      setIsAddModalOpen(false);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to create fabric article.');
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    try {
      await onUpdateProduct({
        ...editingProduct,
        fabric: (editingProduct.fabric || '').trim() || 'Cotton',
        inStock: (editingProduct.stockQuantity ?? 0) > 0 && editingProduct.inStock,
      });
      setEditingProduct(null);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Failed to update fabric article.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-[#0E0E13] border border-white/10 p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-[#8C8478] absolute left-3 top-2.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search title, SKU, fabric, or mill brand..."
              className="w-full pl-9 pr-3 py-2 bg-[#14141A] border border-white/15 text-xs text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>

          <div className="flex border border-white/15 bg-[#121216] p-0.5 text-xs">
            {(['All', 'Women', 'Men'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGenderFilter(g)}
                className={`px-3 py-1.5 font-semibold transition-colors ${
                  genderFilter === g
                    ? 'bg-[#D4AF37] text-[#060608] font-bold'
                    : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          <div className="flex border border-white/15 bg-[#121216] p-0.5 text-xs">
            {([
              { id: 'active', label: 'Active' },
              { id: 'archived', label: 'Archived' },
              { id: 'all', label: 'All' },
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setArchiveFilter(opt.id)}
                className={`px-2.5 py-1.5 font-semibold transition-colors ${
                  archiveFilter === opt.id
                    ? 'bg-[#D4AF37] text-[#060608] font-bold'
                    : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsAddModalOpen(true)}
          className="px-4 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
        >
          <Plus className="w-4 h-4" />
          <span>Add Fabric Article</span>
        </button>
      </div>

      {/* Inventory Table */}
      <div className="bg-[#0E0E13] border border-white/10 overflow-x-auto">
        <table className="w-full text-left text-xs min-w-[780px]">
          <thead className="bg-[#121216] border-b border-white/10 text-[10px] uppercase tracking-wider text-[#B8B0A2]">
            <tr>
              <th className="py-3 px-3">Fabric Article</th>
              <th className="py-3 px-3">Dept / Mill</th>
              <th className="py-3 px-3">Selling Price</th>
              <th className="py-3 px-3">Stock Qty</th>
              <th className="py-3 px-3">Visibility</th>
              <th className="py-3 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {filteredProducts.map((item) => (
              <tr key={item.id} className="hover:bg-[#14141A]/70 transition-colors">
                <td className="py-3 px-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={item.primaryImage}
                      alt={item.title}
                      className="w-11 h-12 object-cover border border-white/15 shrink-0"
                    />
                    <div className="min-w-0">
                      <strong className="text-[#F7F4EE] block truncate max-w-[230px]">{item.title}</strong>
                      <span className="text-[11px] font-mono text-[#8C8478]">
                        {item.sku || item.id} · {item.fabric}
                      </span>
                    </div>
                  </div>
                </td>
                <td className="py-3 px-3 text-[#B8B0A2]">
                  <span className="font-semibold text-[#F7F4EE] block">{item.gender}</span>
                  <span className="text-[11px]">{item.brand || item.collection}</span>
                </td>
                <td className="py-3 px-3 font-mono">
                  <strong className="text-[#F7F4EE]">{formatPKR(item.price)}</strong>
                  {item.originalPrice && item.originalPrice > item.price && (
                    <span className="block text-[10px] text-[#8C8478] line-through">
                      {formatPKR(item.originalPrice)}
                    </span>
                  )}
                </td>
                <td className="py-3 px-3 font-mono">
                  <span
                    className={`px-2 py-0.5 text-[11px] font-bold border ${
                      !item.inStock || (item.stockQuantity ?? 0) <= 0
                        ? 'bg-red-500/15 text-red-300 border-red-500/30'
                        : (item.stockQuantity ?? 0) <= (item.lowStockThreshold ?? 5)
                        ? 'bg-amber-500/15 text-amber-200 border-amber-500/30'
                        : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    }`}
                  >
                    {item.stockQuantity ?? (item.inStock ? 10 : 0)} units
                  </span>
                </td>
                <td className="py-3 px-3 text-[11px]">
                  <div className="flex flex-wrap gap-1">
                    {item.archived && (
                      <span className="px-1.5 py-0.5 bg-red-500/20 text-red-300 border border-red-500/35 font-semibold">
                        Archived
                      </span>
                    )}
                    {item.featured && (
                      <span className="px-1.5 py-0.5 bg-[#D4AF37]/20 text-[#D4AF37] border border-[#D4AF37]/30 font-semibold">
                        Featured
                      </span>
                    )}
                    {item.newArrival && (
                      <span className="px-1.5 py-0.5 bg-[#D4AF37] text-[#060608] font-bold">
                        New Arrival
                      </span>
                    )}
                  </div>
                </td>
                <td className="py-3 px-3 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenWhatsAppSyncForProduct(item.id)}
                      className="p-1.5 border border-[#25D366]/40 text-[#25D366] hover:bg-[#25D366]/15 transition-colors"
                      title="Share fabric card to WhatsApp"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenPushForProduct(item, 'new_arrival')}
                      className="p-1.5 border border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/15 transition-colors"
                      title="Create FCM Push Campaign"
                    >
                      <BellRing className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingProduct(item)}
                      className="p-1.5 border border-white/15 text-[#F7F4EE] hover:bg-[#1C1C24] hover:border-[#D4AF37]/40 transition-colors"
                      title="Edit product"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    {item.archived ? (
                      <button
                        type="button"
                        onClick={() => {
                          if (onArchiveProduct) {
                            void Promise.resolve(onArchiveProduct(item.id, false)).catch((err: unknown) =>
                              showToast(err instanceof Error ? err.message : 'Restore failed')
                            );
                          }
                        }}
                        className="p-1.5 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/15 transition-colors"
                        title="Restore article to storefront"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setProductToDelete(item)}
                        className="p-1.5 border border-red-500/30 text-red-300 hover:bg-red-500/15 transition-colors"
                        title="Archive product from storefront"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Modal */}
      {(isAddModalOpen || editingProduct) && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={editingProduct ? handleEditSubmit : handleCreateSubmit}
            className="bg-[#0E0E13] border border-white/15 max-w-2xl w-full p-6 space-y-4 my-8 shadow-2xl text-xs text-[#F7F4EE]"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-[#D4AF37]" />
                <h3 className="font-serif text-lg font-bold text-[#F7F4EE]">
                  {editingProduct ? `Edit Fabric: ${editingProduct.title}` : 'Add New Unstitched Fabric'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsAddModalOpen(false);
                  setEditingProduct(null);
                }}
                className="p-1 text-[#8C8478] hover:text-[#F7F4EE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const target = editingProduct || newProductForm;
              const setTarget = (patch: Partial<Product>) => {
                if (editingProduct) setEditingProduct({ ...editingProduct, ...patch });
                else setNewProductForm((prev) => ({ ...prev, ...patch }));
              };

              return (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-semibold text-[#B8B0A2] mb-1">Title *</label>
                      <input
                        type="text"
                        required
                        value={target.title || ''}
                        onChange={(e) => setTarget({ title: e.target.value })}
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">SKU</label>
                      <input
                        type="text"
                        value={target.sku || ''}
                        onChange={(e) => setTarget({ sku: e.target.value })}
                        placeholder="NCH-SKU-01"
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">Department *</label>
                      <select
                        value={target.gender || 'Men'}
                        onChange={(e) => setTarget({ gender: e.target.value as Gender })}
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                      >
                        <option value="Men">Men</option>
                        <option value="Women">Women</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">
                        Fabric Type * (Type any custom fabric)
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        list="nch-fabric-suggestions"
                        value={target.fabric || ''}
                        onChange={(e) => setTarget({ fabric: e.target.value as FabricType })}
                        placeholder="e.g. Boski, Raw Jamawar, Pure Tissue Silk"
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <datalist id="nch-fabric-suggestions">
                        {[
                          ...MENS_FABRICS,
                          'Boski Silk',
                          'Luxury Lawn',
                          'Embroidered Chiffon',
                          'Swiss Voile',
                          'Silk Jacquard',
                          'Handwoven Karandi',
                          'Raw Silk',
                          'Organza',
                          'Marina',
                          'Jamawar',
                        ].map((f) => (
                          <option key={f} value={f} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">Mill / Brand</label>
                      <input
                        list="nch-brand-suggestions"
                        value={target.brand || ''}
                        onChange={(e) => setTarget({ brand: e.target.value })}
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <datalist id="nch-brand-suggestions">
                        {WOMEN_EMBROIDERY_BRANDS.concat(WOMEN_PRINTED_BRANDS as unknown as typeof WOMEN_EMBROIDERY_BRANDS).map((b) => (
                          <option key={b} value={b} />
                        ))}
                        <option value="Niaz Signature Men" />
                      </datalist>
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">Selling Price (PKR) *</label>
                      <input
                        type="number"
                        required
                        min={100}
                        value={target.price || 0}
                        onChange={(e) => setTarget({ price: Number(e.target.value) })}
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">Stock Quantity</label>
                      <input
                        type="number"
                        min={0}
                        value={target.stockQuantity ?? 10}
                        onChange={(e) => setTarget({ stockQuantity: Number(e.target.value) })}
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">Cost Price (PKR)</label>
                      <input
                        type="number"
                        min={0}
                        value={target.costPrice ?? Math.round((target.price || 0) * 0.68)}
                        onChange={(e) => setTarget({ costPrice: Number(e.target.value) })}
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-[#B8B0A2] mb-1">Primary Color</label>
                      <input
                        type="text"
                        value={target.color || ''}
                        onChange={(e) => setTarget({ color: e.target.value })}
                        className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                      />
                    </div>
                  </div>

                  {/* Image Upload + Preset Picker */}
                  <div className="p-3 bg-[#121216] border border-white/10 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#F7F4EE]">
                        Fabric Photograph (PNG / JPEG / WebP up to 5MB)
                      </span>
                      <label className="px-3 py-1.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold cursor-pointer inline-flex items-center gap-1.5 transition-colors">
                        <Camera className="w-3.5 h-3.5" />
                        <span>{isUploadingImage ? 'Uploading...' : 'Upload Photo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={isUploadingImage}
                          onChange={(e) =>
                            void handleImageUpload(e, editingProduct ? 'edit' : 'new')
                          }
                          className="sr-only"
                        />
                      </label>
                    </div>
                    <select
                      value={target.primaryImage || ''}
                      onChange={(e) => setTarget({ primaryImage: e.target.value })}
                      className="w-full px-3 py-2 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
                    >
                      {PRESET_FABRIC_IMAGES.map((img) => (
                        <option key={img.url} value={img.url}>
                          Preset: {img.label}
                        </option>
                      ))}
                      {target.primaryImage &&
                        !PRESET_FABRIC_IMAGES.some((p) => p.url === target.primaryImage) && (
                          <option value={target.primaryImage}>
                            Uploaded: {target.primaryImage}
                          </option>
                        )}
                    </select>
                  </div>

                  <div className="flex flex-wrap gap-4 text-[#B8B0A2]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(target.featured)}
                        onChange={(e) => setTarget({ featured: e.target.checked })}
                        className="accent-[#D4AF37]"
                      />
                      <span>Featured on Homepage</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(target.newArrival)}
                        onChange={(e) => setTarget({ newArrival: e.target.checked })}
                        className="accent-[#D4AF37]"
                      />
                      <span>Mark as New Arrival</span>
                    </label>
                  </div>

                  <div className="flex justify-end gap-2 pt-3 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAddModalOpen(false);
                        setEditingProduct(null);
                      }}
                      className="px-4 py-2 bg-[#14141A] border border-white/15 text-[#B8B0A2] hover:text-[#F7F4EE] font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-wider transition-colors"
                    >
                      {editingProduct ? 'Save Changes' : 'Create Product'}
                    </button>
                  </div>
                </>
              );
            })()}
          </form>
        </div>
      )}

      {/* Archive Confirmation */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-[#0E0E13] border border-white/15 max-w-md w-full p-6 space-y-4 text-xs text-[#F7F4EE] shadow-2xl">
            <h4 className="font-serif text-lg font-bold text-[#F7F4EE]">Archive Fabric Article?</h4>
            <p className="text-[#B8B0A2]">
              <strong className="text-[#F7F4EE]">{productToDelete.title}</strong> will be hidden from the live storefront and kept safely in your archive (historical orders preserved). You can restore it anytime.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                className="px-4 py-2 bg-[#14141A] border border-white/15 text-[#B8B0A2] hover:text-[#F7F4EE]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = onArchiveProduct
                    ? Promise.resolve(onArchiveProduct(productToDelete.id, true))
                    : Promise.resolve(onDeleteProduct(productToDelete.id));
                  void action.catch((err: unknown) =>
                    showToast(err instanceof Error ? err.message : 'Archive failed')
                  );
                  setProductToDelete(null);
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-500 text-[#F7F4EE] font-bold"
              >
                Archive Article
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
