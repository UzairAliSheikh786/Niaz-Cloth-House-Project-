import React, { useState, useMemo, useEffect, Suspense, lazy } from 'react';
import {
  SlidersHorizontal,
  X,
  RotateCcw,
  LayoutGrid,
  Grid3X3,
  Grid2X2,
  Square,
  ChevronDown,
  ChevronUp,
  Heart,
  Search,
} from 'lucide-react';
import { useShop, ShopProductPageFilters } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import {
  ProductCardItem,
  WOMEN_EMBROIDERY_BRANDS,
  WOMEN_PRINTED_BRANDS,
  MENS_FABRICS,
} from '../types';
import { ProductCard } from '../components/ProductCard';
import { ProductCardSkeleton } from '../components/RouteSkeletons';
import { Breadcrumbs, BreadcrumbItem } from '../components/Breadcrumbs';
import { OptimizedImage } from '../components/OptimizedImage';

const QuickViewModal = lazy(() =>
  import('../components/QuickViewModal').then((m) => ({ default: m.QuickViewModal }))
);

export const ShopPage: React.FC = () => {
  const {
    paginatedProducts,
    hasMoreProducts,
    isLoadingProducts,
    isLoadingMoreProducts,
    totalCatalogCount,
    fetchInitialProductPage,
    fetchNextProductPage,
    recentlyViewed,
    currency,
    formatPrice,
  } = useShop();
  const { filterParams, navigateTo } = useNavigation();

  const [quickViewProduct, setQuickViewProduct] = useState<ProductCardItem | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>(filterParams.search || '');
  const [debouncedSearch, setDebouncedSearch] = useState<string>(filterParams.search || '');
  const [selectedGender, setSelectedGender] = useState<string>(filterParams.gender || 'All');
  const [selectedFabric, setSelectedFabric] = useState<string>(filterParams.fabric || 'All');
  const [selectedBrand, setSelectedBrand] = useState<string>(filterParams.brand || 'All');
  const [selectedCraft, setSelectedCraft] = useState<string>(filterParams.craftType || 'All');
  const [priceRange, setPriceRange] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'featured' | 'price-asc' | 'price-desc' | 'rating' | 'newest'>('featured');
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [gridCols, setGridCols] = useState<1 | 2 | 3 | 4>(4);

  const [openSections, setOpenSections] = useState<{ [key: string]: boolean }>({
    gender: true,
    craft: true,
    brands: true,
    fabric: true,
    price: true,
  });

  const toggleSection = (sec: string) => {
    setOpenSections((prev) => ({ ...prev, [sec]: !prev[sec] }));
  };

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery), 180);
    return () => clearTimeout(t);
  }, [searchQuery]);

  useEffect(() => {
    setSelectedGender(filterParams.gender || 'All');
    setSelectedFabric(filterParams.fabric || 'All');
    setSelectedBrand(filterParams.brand || 'All');
    setSelectedCraft(filterParams.craftType || 'All');
    setSearchQuery(filterParams.search || '');
    setDebouncedSearch(filterParams.search || '');
  }, [filterParams]);

  const activeFilters = useMemo<ShopProductPageFilters>(
    () => ({
      gender: selectedGender,
      fabric: selectedFabric,
      brand: selectedBrand,
      craftType: selectedCraft,
      collection: filterParams.collection,
      priceRange,
      inStockOnly,
      sortBy,
      searchQuery: debouncedSearch,
      favoritesOnly: filterParams.favoritesOnly,
      saleOnly: filterParams.saleOnly,
      newArrivalsOnly: filterParams.newArrivalsOnly,
    }),
    [
      selectedGender,
      selectedFabric,
      selectedBrand,
      selectedCraft,
      filterParams.collection,
      filterParams.favoritesOnly,
      filterParams.saleOnly,
      filterParams.newArrivalsOnly,
      priceRange,
      inStockOnly,
      sortBy,
      debouncedSearch,
    ]
  );

  useEffect(() => {
    void fetchInitialProductPage(activeFilters);
  }, [activeFilters, fetchInitialProductPage]);

  const allBrands = useMemo(() => {
    return Array.from(new Set([...WOMEN_EMBROIDERY_BRANDS, ...WOMEN_PRINTED_BRANDS]));
  }, []);

  const filteredProducts = paginatedProducts;

  const hasActiveFilters =
    selectedGender !== 'All' ||
    selectedCraft !== 'All' ||
    selectedFabric !== 'All' ||
    selectedBrand !== 'All' ||
    priceRange !== 'All' ||
    inStockOnly ||
    Boolean(filterParams.collection) ||
    Boolean(filterParams.favoritesOnly) ||
    Boolean(filterParams.saleOnly) ||
    Boolean(filterParams.newArrivalsOnly) ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setSelectedGender('All');
    setSelectedCraft('All');
    setSelectedFabric('All');
    setSelectedBrand('All');
    setPriceRange('All');
    setInStockOnly(false);
    setSearchQuery('');
    setDebouncedSearch('');
    if (
      filterParams.collection ||
      filterParams.favoritesOnly ||
      filterParams.saleOnly ||
      filterParams.newArrivalsOnly
    ) {
      navigateTo('shop');
    }
  };

  const getHeaderTitle = () => {
    if (filterParams.favoritesOnly) return 'Saved Wishlist';
    if (filterParams.collection === 'The Shahi Collection') return 'The Shahi Collection';
    if (filterParams.newArrivalsOnly) return 'New Arrivals';
    if (filterParams.saleOnly) return 'Seasonal Archive Sale';
    if (searchQuery.trim()) return `Search: "${searchQuery}"`;
    if (selectedBrand !== 'All') return `${selectedBrand} Collection`;
    if (selectedCraft === 'Embroidery') return "Women's Embroidered Collection";
    if (selectedCraft === 'Printed') return "Women's Printed Lawn Collection";
    if (selectedFabric !== 'All') return `${selectedFabric} Suiting`;
    if (selectedGender === 'Women') return "Women's Collection";
    if (selectedGender === 'Men') return "Men's Collection";
    return 'All Collections';
  };

  const breadcrumbItems = useMemo<BreadcrumbItem[]>(() => {
    const items: BreadcrumbItem[] = [
      { name: 'Home', path: '/', page: 'home' },
      { name: 'Catalog', path: '/shop', page: 'shop' },
    ];
    if (filterParams.collection) {
      items.push({ name: filterParams.collection, path: '/shop', page: 'shop' });
    } else if (selectedGender !== 'All') {
      items.push({ name: selectedGender, path: '/shop', page: 'shop' });
    }
    if (selectedBrand !== 'All') {
      items.push({ name: selectedBrand, path: '/shop', page: 'shop' });
    }
    return items;
  }, [filterParams.collection, selectedGender, selectedBrand]);

  const tabClass = (active: boolean) =>
    `max-w-full min-w-0 px-3.5 py-2 text-[11px] font-bold uppercase tracking-[0.14em] border transition-colors ${
      active
        ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37]'
        : 'bg-[#0E0E13] text-[#E8E2D6] border-white/15 hover:border-[#D4AF37] hover:text-[#D4AF37]'
    }`;

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] min-h-screen pb-16 overflow-x-clip">
      {/* 1. Breadcrumbs Strip */}
      <div className="border-b border-white/10 bg-[#0B0B0F]">
        <Breadcrumbs items={breadcrumbItems} />
      </div>

      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-8 sm:pt-12 min-w-0">
        {/* 2. Catalog Header */}
        <div className="text-center mb-7 sm:mb-9 pb-7 border-b border-white/10 px-1 sm:px-2 min-w-0">
          <p className="text-[11px] text-[#D4AF37] uppercase tracking-[0.22em] font-bold mb-2">
            Niaz Cloth House · Paris Bazaar
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl md:text-[42px] text-[#F7F4EE] font-semibold tracking-tight mb-2 break-words max-w-full">
            {getHeaderTitle()}
          </h1>
          <p className="text-xs text-[#B8B0A2] mb-6 tabular-nums">
            Showing {filteredProducts.length}{hasMoreProducts ? '+' : ''} of {totalCatalogCount} curated articles
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2 max-w-full min-w-0">
            <button type="button" onClick={resetFilters} className={tabClass(!hasActiveFilters)}>
              All Collections
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shop', { gender: 'Men' })}
              className={tabClass(selectedGender === 'Men' && !filterParams.collection)}
            >
              Mens
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shop', { gender: 'Women' })}
              className={tabClass(selectedGender === 'Women' && selectedCraft === 'All' && !filterParams.collection)}
            >
              Womens
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shop', { collection: 'The Shahi Collection' })}
              className={tabClass(filterParams.collection === 'The Shahi Collection')}
            >
              The Shahi Edit
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shop', { gender: 'Women', craftType: 'Embroidery' })}
              className={tabClass(selectedCraft === 'Embroidery')}
            >
              Embroidered
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shop', { gender: 'Women', craftType: 'Printed' })}
              className={tabClass(selectedCraft === 'Printed')}
            >
              Printed Lawn
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shop', { newArrivalsOnly: true })}
              className={tabClass(Boolean(filterParams.newArrivalsOnly))}
            >
              New In
            </button>
            <button
              type="button"
              onClick={() => navigateTo('shop', { saleOnly: true })}
              className={tabClass(Boolean(filterParams.saleOnly))}
            >
              Sale
            </button>
          </div>

          {(selectedBrand !== 'All' || selectedFabric !== 'All' || priceRange !== 'All' || inStockOnly || searchQuery.trim().length > 0) && (
            <div className="flex flex-wrap items-center justify-center gap-1.5 mt-4 max-w-full min-w-0">
              {selectedBrand !== 'All' && (
                <button
                  type="button"
                  onClick={() => setSelectedBrand('All')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#14141A] border border-[#D4AF37]/40 text-[#E8D5A7] text-[10px] font-semibold uppercase tracking-wider hover:border-[#D4AF37]"
                >
                  <span>Brand: {selectedBrand}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
              )}
              {selectedFabric !== 'All' && (
                <button
                  type="button"
                  onClick={() => setSelectedFabric('All')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#14141A] border border-[#D4AF37]/40 text-[#E8D5A7] text-[10px] font-semibold uppercase tracking-wider hover:border-[#D4AF37]"
                >
                  <span>Fabric: {selectedFabric}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
              )}
              {priceRange !== 'All' && (
                <button
                  type="button"
                  onClick={() => setPriceRange('All')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#14141A] border border-[#D4AF37]/40 text-[#E8D5A7] text-[10px] font-semibold uppercase tracking-wider hover:border-[#D4AF37]"
                >
                  <span>Price: {priceRange}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
              )}
              {inStockOnly && (
                <button
                  type="button"
                  onClick={() => setInStockOnly(false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#14141A] border border-[#D4AF37]/40 text-[#E8D5A7] text-[10px] font-semibold uppercase tracking-wider hover:border-[#D4AF37]"
                >
                  <span>In Stock Only</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
              )}
              {searchQuery.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#14141A] border border-[#D4AF37]/40 text-[#E8D5A7] text-[10px] font-semibold uppercase tracking-wider hover:border-[#D4AF37]"
                >
                  <span>Search: {searchQuery}</span>
                  <X className="w-3 h-3 shrink-0" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* 3. Control Strip with Debounced Search */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-4 mb-6 border-b border-white/10 text-xs min-w-0">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 min-w-0 flex-1 max-w-full">
            <button
              type="button"
              onClick={() => setMobileFiltersOpen(true)}
              className="lg:hidden min-h-[40px] py-2 px-3.5 border border-[#D4AF37]/50 bg-[#0E0E13] text-[#F7F4EE] font-bold tracking-[0.14em] uppercase flex items-center gap-1.5 text-[11px] hover:border-[#D4AF37]"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <span>Filters {hasActiveFilters ? '· Active' : ''}</span>
            </button>

            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-[#D4AF37] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter catalog (Boski, Lawn, Brand)..."
                aria-label="Filter catalog items"
                className="w-full pl-9 pr-8 py-2.5 bg-[#121216] border border-white/15 text-xs text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear inline search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#B8B0A2] hover:text-[#D4AF37]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-[11px] font-bold text-[#D4AF37] hover:text-[#E5C158] flex items-center gap-1.5 uppercase tracking-[0.14em]"
              >
                <RotateCcw className="w-3 h-3 shrink-0" />
                <span>Clear Filters</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-4 min-w-0 max-w-full">
            <div className="flex items-center border border-white/15 bg-[#0E0E13] p-0.5 gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => setGridCols(1)}
                className={`p-1.5 transition-colors sm:hidden ${
                  gridCols === 1 ? 'bg-[#D4AF37] text-[#060608]' : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
                aria-label="1 Column Stacked View"
              >
                <Square className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setGridCols(2)}
                className={`p-1.5 transition-colors ${
                  gridCols === 2 ? 'bg-[#D4AF37] text-[#060608]' : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
                aria-label="2 Columns Grid"
              >
                <Grid2X2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </button>
              <button
                type="button"
                onClick={() => setGridCols(3)}
                className={`hidden sm:inline-flex p-1.5 transition-colors ${
                  gridCols === 3 ? 'bg-[#D4AF37] text-[#060608]' : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
                aria-label="3 Columns Grid"
              >
                <Grid3X3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setGridCols(4)}
                className={`hidden md:inline-flex p-1.5 transition-colors ${
                  gridCols === 4 ? 'bg-[#D4AF37] text-[#060608]' : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
                aria-label="4 Columns Grid"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[#B8B0A2] uppercase tracking-[0.14em] text-[10px] font-semibold hidden md:inline shrink-0">
                Sort:
              </span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="min-w-0 truncate py-2.5 px-3 bg-[#121216] border border-white/15 text-[11px] font-semibold tracking-[0.12em] uppercase text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37] cursor-pointer"
                aria-label="Sort products"
              >
                <option value="featured">Featured</option>
                <option value="price-asc">Price: Low to High</option>
                <option value="price-desc">Price: High to Low</option>
                <option value="rating">Highest Rated</option>
                <option value="newest">New Arrivals</option>
              </select>
            </div>
          </div>
        </div>

        {/* 4. Sidebar + Product Grid */}
        <div className="flex items-start gap-8 min-w-0">
          <aside className="hidden lg:block w-64 shrink-0 space-y-5 bg-[#0E0E13] border border-white/10 p-5 min-w-0 overflow-hidden">
            {/* Department */}
            <div className="border-b border-white/10 pb-4">
              <button
                type="button"
                onClick={() => toggleSection('gender')}
                className="w-full flex items-center justify-between gap-2 text-[11px] font-bold tracking-[0.18em] uppercase text-[#F7F4EE] mb-3"
              >
                <span>Department</span>
                {openSections.gender ? <ChevronUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#D4AF37]" />}
              </button>
              {openSections.gender && (
                <div className="space-y-2 text-xs text-[#C8C0B2]">
                  {['All', 'Women', 'Men'].map((g) => (
                    <label key={g} className="flex items-center gap-2.5 cursor-pointer hover:text-[#D4AF37]">
                      <input
                        type="radio"
                        name="gender"
                        checked={selectedGender === g}
                        onChange={() => setSelectedGender(g)}
                        className="accent-[#D4AF37] shrink-0"
                      />
                      <span>{g === 'All' ? 'All Collections' : g}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Craft Type */}
            <div className="border-b border-white/10 pb-4">
              <button
                type="button"
                onClick={() => toggleSection('craft')}
                className="w-full flex items-center justify-between gap-2 text-[11px] font-bold tracking-[0.18em] uppercase text-[#F7F4EE] mb-3"
              >
                <span>Collection Craft</span>
                {openSections.craft ? <ChevronUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#D4AF37]" />}
              </button>
              {openSections.craft && (
                <div className="space-y-2 text-xs text-[#C8C0B2]">
                  {[
                    { label: 'All Crafts', val: 'All' },
                    { label: 'Embroidered Collection', val: 'Embroidery' },
                    { label: 'Printed Collection', val: 'Printed' },
                  ].map((c) => (
                    <label key={c.val} className="flex items-center gap-2.5 cursor-pointer hover:text-[#D4AF37]">
                      <input
                        type="radio"
                        name="craft"
                        checked={selectedCraft === c.val}
                        onChange={() => setSelectedCraft(c.val)}
                        className="accent-[#D4AF37] shrink-0"
                      />
                      <span>{c.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Fabric Type */}
            <div className="border-b border-white/10 pb-4">
              <button
                type="button"
                onClick={() => toggleSection('fabric')}
                className="w-full flex items-center justify-between gap-2 text-[11px] font-bold tracking-[0.18em] uppercase text-[#F7F4EE] mb-3"
              >
                <span>Fabric Type</span>
                {openSections.fabric ? <ChevronUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#D4AF37]" />}
              </button>
              {openSections.fabric && (
                <div className="space-y-2 text-xs text-[#C8C0B2] max-h-48 overflow-y-auto pr-1">
                  <label className="flex items-center gap-2.5 cursor-pointer hover:text-[#D4AF37]">
                    <input
                      type="radio"
                      name="fabric"
                      checked={selectedFabric === 'All'}
                      onChange={() => setSelectedFabric('All')}
                      className="accent-[#D4AF37] shrink-0"
                    />
                    <span>All Fabrics</span>
                  </label>
                  {[...MENS_FABRICS, 'Luxury Lawn', 'Embroidered Chiffon', 'Silk Jacquard'].map((f) => (
                    <label key={f} className="flex items-center gap-2.5 cursor-pointer hover:text-[#D4AF37]">
                      <input
                        type="radio"
                        name="fabric"
                        checked={selectedFabric === f}
                        onChange={() => setSelectedFabric(f)}
                        className="accent-[#D4AF37] shrink-0"
                      />
                      <span>{f}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Brands */}
            <div className="border-b border-white/10 pb-4">
              <button
                type="button"
                onClick={() => toggleSection('brands')}
                className="w-full flex items-center justify-between gap-2 text-[11px] font-bold tracking-[0.18em] uppercase text-[#F7F4EE] mb-3"
              >
                <span>Brand</span>
                {openSections.brands ? <ChevronUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#D4AF37]" />}
              </button>
              {openSections.brands && (
                <div className="space-y-2 text-xs text-[#C8C0B2] max-h-56 overflow-y-auto pr-1">
                  <label className="flex items-center gap-2.5 cursor-pointer hover:text-[#D4AF37]">
                    <input
                      type="radio"
                      name="brand"
                      checked={selectedBrand === 'All'}
                      onChange={() => setSelectedBrand('All')}
                      className="accent-[#D4AF37] shrink-0"
                    />
                    <span>All Brands</span>
                  </label>
                  {allBrands.map((b) => (
                    <label key={b} className="flex items-center gap-2.5 cursor-pointer hover:text-[#D4AF37]">
                      <input
                        type="radio"
                        name="brand"
                        checked={selectedBrand === b}
                        onChange={() => setSelectedBrand(b)}
                        className="accent-[#D4AF37] shrink-0"
                      />
                      <span>{b}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Price Brackets */}
            <div className="border-b border-white/10 pb-4">
              <button
                type="button"
                onClick={() => toggleSection('price')}
                className="w-full flex items-center justify-between gap-2 text-[11px] font-bold tracking-[0.18em] uppercase text-[#F7F4EE] mb-3"
              >
                <span>Price ({currency})</span>
                {openSections.price ? <ChevronUp className="w-3.5 h-3.5 text-[#D4AF37]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#D4AF37]" />}
              </button>
              {openSections.price && (
                <div className="space-y-2 text-xs text-[#C8C0B2]">
                  {[
                    { label: 'All Prices', val: 'All' },
                    { label: `Under ${formatPrice(4000)}`, val: 'under-4000' },
                    { label: `${formatPrice(4000)} – ${formatPrice(7000)}`, val: '4000-7000' },
                    { label: `${formatPrice(7000)} – ${formatPrice(12000)}`, val: '7000-12000' },
                    { label: `Above ${formatPrice(12000)}`, val: 'above-12000' },
                  ].map((p) => (
                    <label key={p.val} className="flex items-center gap-2.5 cursor-pointer hover:text-[#D4AF37]">
                      <input
                        type="radio"
                        name="price"
                        checked={priceRange === p.val}
                        onChange={() => setPriceRange(p.val)}
                        className="accent-[#D4AF37] shrink-0"
                      />
                      <span>{p.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* In Stock */}
            <div className="pt-1">
              <label className="flex items-center gap-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-[#F7F4EE] cursor-pointer">
                <input
                  type="checkbox"
                  checked={inStockOnly}
                  onChange={(e) => setInStockOnly(e.target.checked)}
                  className="w-4 h-4 accent-[#D4AF37] shrink-0"
                />
                <span>In Stock Only</span>
              </label>
            </div>
          </aside>

          {/* Product Grid */}
          <div className="flex-1 min-w-0">
            {isLoadingProducts && filteredProducts.length === 0 ? (
              <div className="grid gap-4 sm:gap-5 lg:gap-6 grid-cols-1 min-[340px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 min-w-0">
                {Array.from({ length: 8 }).map((_, i) => (
                  <ProductCardSkeleton key={i} />
                ))}
              </div>
            ) : filteredProducts.length === 0 ? (
              filterParams.favoritesOnly ? (
                <div className="text-center py-20 border border-white/10 bg-[#0E0E13] p-6 sm:p-8 min-w-0">
                  <div className="w-14 h-14 mx-auto mb-5 bg-[#14141A] border border-[#D4AF37]/40 flex items-center justify-center">
                    <Heart className="w-6 h-6 text-[#D4AF37] stroke-[1.75]" />
                  </div>
                  <h3 className="font-serif text-2xl text-[#F7F4EE] font-semibold mb-2 break-words">
                    Your Wishlist Is Empty
                  </h3>
                  <p className="text-xs sm:text-sm text-[#B8B0A2] mb-6 max-w-md mx-auto break-words">
                    You haven&apos;t saved any fabrics yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => navigateTo('shop')}
                    className="py-3 px-8 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold tracking-[0.18em] uppercase transition-colors"
                  >
                    Explore Our Collection
                  </button>
                </div>
              ) : (
                <div className="text-center py-20 border border-white/10 bg-[#0E0E13] p-6 sm:p-8 min-w-0">
                  <h3 className="font-serif text-2xl text-[#F7F4EE] font-semibold mb-2 break-words">
                    No Fabrics Found
                  </h3>
                  <p className="text-xs sm:text-sm text-[#B8B0A2] mb-6 max-w-md mx-auto break-words">
                    No unstitched articles matched your current filters. Reset filters to view the full Paris Bazaar catalog.
                  </p>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="py-3 px-8 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold tracking-[0.18em] uppercase transition-colors"
                  >
                    Reset All Filters
                  </button>
                </div>
              )
            ) : (
              <>
                <div
                  className={`grid gap-4 sm:gap-5 lg:gap-6 min-w-0 ${
                    gridCols === 1
                      ? 'grid-cols-1 max-w-md mx-auto'
                      : gridCols === 2
                      ? 'grid-cols-1 min-[340px]:grid-cols-2'
                      : gridCols === 3
                      ? 'grid-cols-1 min-[340px]:grid-cols-2 md:grid-cols-3'
                      : 'grid-cols-1 min-[340px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4'
                  }`}
                >
                  {filteredProducts.map((product, index) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      priority={index < 4}
                      onQuickView={(p) => setQuickViewProduct(p)}
                    />
                  ))}
                </div>

                {hasMoreProducts && (
                  <div className="mt-12 flex flex-col items-center gap-3 min-w-0">
                    <p className="text-[11px] font-sans uppercase tracking-[0.2em] text-[#B8B0A2] tabular-nums text-center">
                      Loaded {filteredProducts.length} Articles · More Available
                    </p>
                    <button
                      type="button"
                      disabled={isLoadingMoreProducts}
                      onClick={() => void fetchNextProductPage()}
                      className="max-w-full min-w-0 py-3.5 px-8 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold tracking-[0.18em] uppercase transition-colors disabled:opacity-50"
                    >
                      {isLoadingMoreProducts ? 'Loading Next Articles...' : 'Load More Articles'}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Recently Viewed */}
        {recentlyViewed && recentlyViewed.length > 0 && (
          <section className="mt-16 pt-12 border-t border-white/10 min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-2 mb-6 min-w-0">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#D4AF37] block mb-1">
                  Your Session
                </span>
                <h3 className="font-serif text-2xl font-semibold text-[#F7F4EE] break-words">
                  Recently Viewed Fabrics
                </h3>
              </div>
              <span className="text-xs text-[#B8B0A2] font-mono tabular-nums shrink-0">
                {recentlyViewed.length} viewed
              </span>
            </div>

            <div className="grid grid-cols-1 min-[340px]:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 sm:gap-4 min-w-0">
              {recentlyViewed.slice(0, 6).map((item) => (
                <div
                  key={item.id}
                  className="group relative bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37]/50 p-2.5 text-left flex flex-col justify-between min-w-0 overflow-hidden transition-colors"
                >
                  <div className="min-w-0">
                    <div className="aspect-[3/4] overflow-hidden bg-[#14141A] relative mb-2.5">
                      <OptimizedImage
                        src={item.primaryImage}
                        alt={item.title}
                        width={240}
                        height={320}
                        maxWidth={400}
                        sizes="(max-width: 640px) 45vw, 180px"
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="space-y-1 text-xs min-w-0">
                      <div className="text-[10px] text-[#B8B0A2] font-semibold uppercase tracking-[0.12em] truncate">
                        {item.brand || item.fabric}
                      </div>
                      <div className="font-medium text-[#F7F4EE] line-clamp-2 leading-snug min-h-[2.4em]">
                        {item.title}
                      </div>
                      <div className="font-bold text-[#D4AF37] text-xs tabular-nums">
                        {formatPrice(item.price)}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQuickViewProduct(item)}
                    className="mt-3 w-full py-1.5 px-2 bg-transparent border border-[#D4AF37]/40 hover:bg-[#D4AF37] text-[#D4AF37] hover:text-[#060608] text-[10px] font-bold uppercase tracking-[0.14em] transition-colors"
                  >
                    Quick View
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Mobile Filter Drawer (Solid Obsidian) */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-black/80"
            onClick={() => setMobileFiltersOpen(false)}
          />
          <div className="fixed inset-y-0 right-0 w-full max-w-[min(20rem,100vw)] bg-[#0B0B0F] border-l border-[#D4AF37]/30 text-[#F7F4EE] shadow-2xl flex flex-col z-50 p-5 sm:p-6 overflow-y-auto overflow-x-hidden">
            <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/10 mb-6 min-w-0">
              <span className="font-serif text-base font-semibold text-[#D4AF37]">
                Filters &amp; Refinements
              </span>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="w-10 h-10 flex items-center justify-center text-[#F7F4EE] hover:text-[#D4AF37]"
                aria-label="Close filters"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mb-6">
              <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D4AF37] mb-3">
                Department
              </h4>
              <div className="space-y-2.5 text-xs text-[#C8C0B2]">
                {['All', 'Women', 'Men'].map((g) => (
                  <label key={g} className="flex items-center gap-2.5 cursor-pointer min-h-[32px]">
                    <input
                      type="radio"
                      name="m-gender"
                      checked={selectedGender === g}
                      onChange={() => setSelectedGender(g)}
                      className="accent-[#D4AF37] shrink-0"
                    />
                    <span>{g === 'All' ? 'All Collections' : g}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mb-6">
              <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D4AF37] mb-3">
                Craft Type
              </h4>
              <div className="space-y-2.5 text-xs text-[#C8C0B2]">
                {[
                  { label: 'All Crafts', val: 'All' },
                  { label: 'Embroidered Collection', val: 'Embroidery' },
                  { label: 'Printed Collection', val: 'Printed' },
                ].map((c) => (
                  <label key={c.val} className="flex items-center gap-2.5 cursor-pointer min-h-[32px]">
                    <input
                      type="radio"
                      name="m-craft"
                      checked={selectedCraft === c.val}
                      onChange={() => setSelectedCraft(c.val)}
                      className="accent-[#D4AF37] shrink-0"
                    />
                    <span>{c.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="mb-6">
              <h4 className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#D4AF37] mb-3">
                Fabric Type
              </h4>
              <div className="space-y-2 text-xs text-[#C8C0B2] max-h-44 overflow-y-auto">
                <label className="flex items-center gap-2.5 cursor-pointer min-h-[30px]">
                  <input
                    type="radio"
                    name="m-fabric"
                    checked={selectedFabric === 'All'}
                    onChange={() => setSelectedFabric('All')}
                    className="accent-[#D4AF37] shrink-0"
                  />
                  <span>All Fabrics</span>
                </label>
                {[...MENS_FABRICS, 'Luxury Lawn', 'Embroidered Chiffon', 'Silk Jacquard'].map((f) => (
                  <label key={f} className="flex items-center gap-2.5 cursor-pointer min-h-[30px]">
                    <input
                      type="radio"
                      name="m-fabric"
                      checked={selectedFabric === f}
                      onChange={() => setSelectedFabric(f)}
                      className="accent-[#D4AF37] shrink-0"
                    />
                    <span>{f}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="pt-6 border-t border-white/10 mt-auto space-y-3">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="w-full min-h-[44px] py-3 px-3 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold tracking-[0.18em] uppercase text-center"
              >
                Apply Filters ({filteredProducts.length} Items)
              </button>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="w-full min-h-[44px] py-2.5 px-3 bg-transparent border border-white/20 text-[#F7F4EE] text-[11px] font-bold tracking-[0.16em] uppercase hover:border-[#D4AF37] hover:text-[#D4AF37] text-center"
                >
                  Reset All Filters
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {quickViewProduct && (
        <Suspense fallback={null}>
          <QuickViewModal
            product={quickViewProduct}
            isOpen={!!quickViewProduct}
            onClose={() => setQuickViewProduct(null)}
          />
        </Suspense>
      )}
    </div>
  );
};
