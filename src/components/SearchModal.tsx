import React, { useState, useEffect, useRef } from 'react';
import { Search, X } from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { OptimizedImage } from './OptimizedImage';

export const SearchModal: React.FC = () => {
  const { isSearchOpen, setIsSearchOpen, products, formatPrice } = useShop();
  const { navigateTo } = useNavigation();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !isSearchOpen) {
        const target = e.target as HTMLElement;
        if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault();
          setIsSearchOpen(true);
        }
      } else if (e.key === 'Escape' && isSearchOpen) {
        setIsSearchOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isSearchOpen, setIsSearchOpen]);

  useEffect(() => {
    if (isSearchOpen) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    } else {
      setQuery('');
    }
  }, [isSearchOpen]);

  if (!isSearchOpen) return null;

  const filtered = query.trim()
    ? products.filter((p) => {
        const q = query.toLowerCase();
        return (
          p.title.toLowerCase().includes(q) ||
          p.fabric.toLowerCase().includes(q) ||
          (p.brand && p.brand.toLowerCase().includes(q)) ||
          p.collection.toLowerCase().includes(q) ||
          p.gender.toLowerCase().includes(q) ||
          p.subtitle.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q)
        );
      })
    : [];

  const handleSelectProduct = (id: string, slug?: string) => {
    setIsSearchOpen(false);
    navigateTo('product-detail', { id, slug });
  };

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto bg-black/80 flex items-start justify-center pt-16 sm:pt-24 px-4 select-none"
      role="dialog"
      aria-modal="true"
    >
      <div className="fixed inset-0" onClick={() => setIsSearchOpen(false)} />
      <div className="relative z-10 bg-[#0E0E13] text-[#F7F4EE] max-w-2xl w-full border border-[#D4AF37]/40 shadow-2xl overflow-hidden">
        {/* Search Input Bar */}
        <div className="p-4 sm:p-5 border-b border-white/10 flex items-center gap-3 bg-[#0B0B0F]">
          <Search className="w-5 h-5 text-[#D4AF37] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            placeholder="Search suits: Johara, Bin Rashid, Wash & Wear, Boski, Lawn..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full text-sm sm:text-base bg-transparent border-none focus:outline-none placeholder:text-[#8C8478] text-[#F7F4EE] font-medium"
            aria-label="Search products"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="p-1 text-[#8C8478] hover:text-[#F7F4EE] transition-colors"
              aria-label="Clear search"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            onClick={() => setIsSearchOpen(false)}
            aria-label="Close search"
            className="text-[11px] px-2.5 py-1 bg-[#121216] border border-white/15 text-[#B8B0A2] hover:text-[#060608] hover:bg-[#D4AF37] hover:border-[#D4AF37] transition-colors font-semibold uppercase tracking-[0.12em]"
          >
            ESC
          </button>
        </div>

        {/* Results / Suggestions Container */}
        <div className="max-h-96 overflow-y-auto p-4 sm:p-5">
          {query.trim() === '' ? (
            <div className="space-y-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
                Popular Searches
              </div>
              <div className="flex flex-wrap gap-2">
                {[
                  'Johara Embroidered',
                  'Bin Rashid Lawn',
                  'Tawakkal 3-Piece',
                  'Bin Saeed Printed',
                  'Men Wash & Wear',
                  'Pure Chinese Boski',
                  'Kamalia Khaddar',
                  'Textured Lelan',
                ].map((item) => (
                  <button
                    key={item}
                    onClick={() => setQuery(item)}
                    className="text-xs px-3 py-1.5 bg-[#121216] border border-white/15 hover:bg-[#D4AF37] hover:text-[#060608] hover:border-[#D4AF37] text-[#F7F4EE] transition-colors font-medium"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#B8B0A2]">
              No suits found matching &quot;{query}&quot;. Try searching by brand (e.g. Johara, Tawakkal, Bin Saeed) or fabric (Wash &amp; Wear, Boski).
            </div>
          ) : (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#D4AF37] pb-1">
                Found {filtered.length} Suit{filtered.length > 1 ? 's' : ''}:
              </div>
              {filtered.map((item) => {
                const stocked = item.inStock && (item.stockQuantity ?? 1) > 0;
                return (
                  <div
                    key={item.id}
                    onClick={() => handleSelectProduct(item.id, item.slug)}
                    className="flex items-center gap-3 p-2.5 bg-[#121216] hover:border-[#D4AF37] border border-white/10 cursor-pointer transition-colors group"
                  >
                    <OptimizedImage
                      src={item.primaryImage}
                      alt={`${item.title}`}
                      width={48}
                      height={64}
                      maxWidth={400}
                      sizes="48px"
                      loading="lazy"
                      pictureClassName="w-12 h-16 shrink-0 bg-[#14141A] block overflow-hidden"
                      className="w-full h-full object-cover"
                    />
                    <div className="flex-1 min-w-0">
                      <span className="text-[10px] font-semibold tracking-[0.14em] uppercase text-[#D4AF37] block truncate">
                        {item.brand || item.gender}
                      </span>
                      <h4 className="font-semibold text-xs text-[#F7F4EE] group-hover:text-[#D4AF37] line-clamp-2 leading-snug">
                        {item.title}
                      </h4>
                      <p className="text-[11px] text-[#B8B0A2] leading-snug">
                        {item.fabric} · {item.cutDetails.length}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-semibold text-[#D4AF37] tabular-nums">
                        {formatPrice(item.price)}
                      </div>
                      <span
                        className={`text-[10px] font-semibold uppercase ${
                          stocked ? 'text-emerald-300' : 'text-red-300'
                        }`}
                      >
                        {stocked ? 'In Stock' : 'Out of Stock'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
