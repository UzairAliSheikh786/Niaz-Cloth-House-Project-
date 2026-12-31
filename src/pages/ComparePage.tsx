import React, { useMemo, useState } from 'react';
import { ArrowLeft, ShoppingBag } from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { OptimizedImage } from '../components/OptimizedImage';

export const ComparePage: React.FC = () => {
  const { products, addToCart, formatPrice } = useShop();
  const { navigateTo } = useNavigation();

  const initialIds = useMemo(() => products.slice(0, 3).map((p) => p.id), [products]);
  const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);

  const selectedProducts = useMemo(
    () =>
      selectedIds
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p)),
    [selectedIds, products]
  );

  const updateSlot = (slotIdx: number, nextId: string) => {
    setSelectedIds((prev) => {
      const next = [...prev];
      next[slotIdx] = nextId;
      return next;
    });
  };

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] min-h-[75vh] pb-20">
      <div className="border-b border-white/10 bg-[#0B0B0F]">
        <Breadcrumbs
          items={[
            { name: 'Home', path: '/', page: 'home' },
            { name: 'Compare Fabrics', path: '/compare' },
          ]}
        />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-6">
          <div>
            <p className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-semibold">
              Side-by-Side Textile Comparison
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-[#F7F4EE] mt-1 tracking-tight">
              Compare Unstitched Fabrics
            </h1>
          </div>
          <a
            href="/shop"
            onClick={(e) => {
              e.preventDefault();
              navigateTo('shop');
            }}
            className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
          >
            <ArrowLeft className="w-4 h-4 text-[#D4AF37]" />
            <span>Back to Catalog</span>
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {[0, 1, 2].map((slot) => (
            <div key={slot} className="space-y-2 text-xs">
              <label className="text-[10px] uppercase tracking-[0.16em] text-[#C8C0B2] font-semibold block">
                Fabric Slot {slot + 1}
              </label>
              <select
                value={selectedIds[slot] || ''}
                onChange={(e) => updateSlot(slot, e.target.value)}
                className="w-full px-3 py-2.5 bg-[#121216] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#0E0E13] text-[#F7F4EE]">
                    {p.title} ({formatPrice(p.price)})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>

        <div className="overflow-x-auto bg-[#0E0E13] border border-white/10">
          <table className="w-full text-left text-xs min-w-[680px]">
            <thead>
              <tr className="border-b border-white/10 bg-[#0B0B0F]">
                <th className="p-5 text-[10px] uppercase tracking-[0.16em] text-[#D4AF37] w-44 font-semibold">
                  Specification
                </th>
                {selectedProducts.map((p) => (
                  <th key={p.id} className="p-5 align-top font-normal">
                    <a
                      href={`/product/${p.slug}`}
                      onClick={(e) => {
                        e.preventDefault();
                        navigateTo('product-detail', { id: p.id, slug: p.slug });
                      }}
                      className="block space-y-3 group"
                    >
                      <div className="aspect-[4/3] bg-[#14141A] border border-white/10 overflow-hidden">
                        <OptimizedImage
                          src={p.primaryImage}
                          alt={p.title}
                          width={260}
                          height={195}
                          maxWidth={400}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
                        />
                      </div>
                      <span className="font-serif text-base font-semibold text-[#F7F4EE] group-hover:text-[#D4AF37] transition-colors block">
                        {p.title}
                      </span>
                    </a>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Price</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4 font-mono font-semibold text-[#D4AF37]">
                    {formatPrice(p.price)}
                    {p.originalPrice && p.originalPrice > p.price && (
                      <span className="ml-2 text-[#8C8478] line-through font-normal">
                        {formatPrice(p.originalPrice)}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Department</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4 text-[#F7F4EE]">{p.gender}</td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Fabric Type</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4 text-[#F7F4EE]">{p.fabric}</td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Cut Length</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4 text-[#F7F4EE]">{p.cutDetails?.length || '—'}</td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Bolt Width</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4 text-[#F7F4EE]">{p.cutDetails?.width || '—'}</td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Included Pieces</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4 text-[#B8B0A2]">
                    {p.cutDetails?.suitPieces?.length ? (
                      <ul className="list-disc list-inside space-y-0.5">
                        {p.cutDetails.suitPieces.map((piece) => (
                          <li key={piece}>{piece}</li>
                        ))}
                      </ul>
                    ) : (
                      'Standard Unstitched Cut'
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Season</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4 text-[#F7F4EE]">{p.season || 'All Season'}</td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Availability</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4">
                    <span
                      className={`px-2 py-0.5 text-[10px] uppercase tracking-[0.12em] font-semibold border ${
                        p.inStock
                          ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                          : 'bg-red-500/15 text-red-300 border-red-500/30'
                      }`}
                    >
                      {p.inStock ? 'In Stock' : 'Sold Out'}
                    </span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="p-4 font-semibold text-[#C8C0B2]">Action</td>
                {selectedProducts.map((p) => (
                  <td key={p.id} className="p-4">
                    <button
                      type="button"
                      disabled={!p.inStock}
                      onClick={() => addToCart(p, 1)}
                      className="px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-40 text-[#060608] text-[11px] font-bold uppercase tracking-[0.14em] inline-flex items-center gap-1.5 transition-colors"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>{p.inStock ? 'Add to Bag' : 'Sold Out'}</span>
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
