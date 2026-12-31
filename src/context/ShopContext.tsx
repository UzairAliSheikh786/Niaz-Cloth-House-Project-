import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Product,
  ProductSummary,
  ProductCardItem,
  CartItem,
  Order,
  CustomerDetails,
  OrderStatus,
  PaymentMethod,
  OrderPaymentDetails,
  StoreSettings,
  DEFAULT_STORE_SETTINGS,
} from '../types';
import { INITIAL_PRODUCTS } from '../data/products';
import { db, auth } from '../firebase';
import {
  doc,
  setDoc,
  QueryDocumentSnapshot,
  DocumentData,
} from 'firebase/firestore';
import {
  cartStore,
  preferenceStore,
  recentlyViewedStore,
  UserPreferences,
  DEFAULT_USER_PREFERENCES,
} from '../core/storage/IndexedDBStore';
import { PricingEngine } from '../core/domain/PricingEngine';
import {
  fetchProductSummariesPage,
  projectProductSummary,
  invalidateProductCaches,
  primeProductDetailCache,
} from '../services/firestoreProductService';
import {
  CurrencyCode,
  ExchangeRateSnapshot,
  getDefaultExchangeRateSnapshot,
  getStoredCurrency,
  saveStoredCurrency,
  getStoredExchangeRate,
  isExchangeRateStale,
  fetchDailyMarketRate,
  convertFromPKR,
  formatCurrencyAmount,
} from '../utils/currency';
import { adminFetch, hasInMemoryAdminSession } from '../utils/adminApi';

export const PRODUCTS_PAGE_SIZE = 12;
const OFFLINE_QUEUE_KEY = 'niaz_offline_order_queue_v1';

export interface OrderTrackingResponse {
  id: string;
  date: string;
  status: OrderStatus;
  subtotal: number;
  discountTotal: number;
  shipping: number;
  total: number;
  currency: 'PKR' | 'USD';
  itemsCount: number;
  items: Array<{
    title: string;
    fabric: string;
    quantity: number;
    selectedColor?: string;
  }>;
  city: string;
  paymentMethod: PaymentMethod;
  paymentStatus: string;
  timeline: Array<{
    timestamp: string;
    status: string;
    action: string;
  }>;
}

export interface ShopProductPageFilters {
  gender?: string;
  fabric?: string;
  brand?: string;
  craftType?: string;
  collection?: string;
  priceRange?: string;
  inStockOnly?: boolean;
  sortBy?: 'featured' | 'price-asc' | 'price-desc' | 'rating' | 'newest';
  searchQuery?: string;
  favoritesOnly?: boolean;
  saleOnly?: boolean;
  newArrivalsOnly?: boolean;
}

interface ShopContextType {
  products: Product[];
  refreshCatalogFromServer: () => Promise<void>;
  refreshAdminOrdersFromServer: () => Promise<void>;
  cart: CartItem[];
  orders: Order[];
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  isSearchOpen: boolean;
  setIsSearchOpen: (open: boolean) => void;
  isCheckoutOpen: boolean;
  setIsCheckoutOpen: (open: boolean) => void;
  toast: string | null;
  showToast: (msg: string) => void;
  addToCart: (
    product: ProductCardItem,
    quantity?: number,
    options?: {
      selectedColor?: string;
      selectedColorHex?: string;
      selectedDesign?: string;
      openDrawer?: boolean;
    }
  ) => void;
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  cartSubtotal: number;
  cartTotal: number;
  cartCount: number;
  wishlist: string[];
  toggleWishlist: (productId: string) => void;
  createOrder: (
    customer: CustomerDetails,
    paymentMethod: PaymentMethod,
    paymentDetails?: OrderPaymentDetails
  ) => Promise<Order>;
  trackOrder: (orderId: string, phone: string) => Promise<OrderTrackingResponse>;
  updateOrderStatus: (orderId: string, status: OrderStatus, note?: string) => Promise<Order | void>;
  updateOrderDetails: (orderId: string, details: Partial<Order>) => Promise<void>;
  deleteOrder: (orderId: string) => Promise<void>;
  createManualOrder: (order: Order) => Promise<Order>;
  addProduct: (product: Product) => Promise<void>;
  updateProduct: (product: Product) => Promise<void>;
  archiveProduct: (id: string, archived?: boolean) => Promise<Product>;
  deleteProduct: (id: string) => Promise<void>;
  resetDefaultCatalog: () => void;
  formatPKR: (amount: number) => string;
  currency: CurrencyCode;
  setCurrency: (currency: CurrencyCode) => void;
  toggleCurrency: () => void;
  exchangeRatePkrPerUsd: number;
  exchangeRateSource: 'live' | 'cache' | 'fallback';
  exchangeRateMarketDate: string;
  isRefreshingRate: boolean;
  refreshExchangeRate: (force?: boolean) => Promise<void>;
  convertPrice: (amountPkr: number) => number;
  formatPrice: (amountPkr: number) => string;
  generateWhatsAppOrderUrl: (customer?: CustomerDetails) => string;
  userPreferences: UserPreferences;
  updatePreferences: (prefs: Partial<UserPreferences>) => Promise<void>;
  recentlyViewed: Product[];
  recordProductView: (product: Product) => void;
  storeSettings: StoreSettings;
  updateStoreSettings: (newSettings: Partial<StoreSettings>) => Promise<void>;
  paginatedProducts: ProductSummary[];
  hasMoreProducts: boolean;
  isLoadingProducts: boolean;
  isLoadingMoreProducts: boolean;
  totalCatalogCount: number;
  fetchInitialProductPage: (filters?: ShopProductPageFilters) => Promise<void>;
  fetchNextProductPage: () => Promise<void>;
}

const ShopContext = createContext<ShopContextType | undefined>(undefined);

export const formatPKR = (amount: number): string => {
  return `₨ ${Math.round(amount).toLocaleString('en-PK')}`;
};

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const ShopProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [products, setProducts] = useState<Product[]>(() => {
    try {
      const saved = localStorage.getItem('nch_products_v3');
      if (saved) {
        const parsed: Product[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // fallback
    }
    return INITIAL_PRODUCTS;
  });

  const [paginatedProducts, setPaginatedProducts] = useState<ProductSummary[]>(() =>
    products.slice(0, PRODUCTS_PAGE_SIZE).map(projectProductSummary)
  );
  const [hasMoreProducts, setHasMoreProducts] = useState<boolean>(
    products.length > PRODUCTS_PAGE_SIZE
  );
  const [isLoadingProducts, setIsLoadingProducts] = useState<boolean>(false);
  const [isLoadingMoreProducts, setIsLoadingMoreProducts] = useState<boolean>(false);
  const lastVisibleProductDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(null);
  const activeSourceCollectionRef = useRef<'productSummaries' | 'products' | 'local'>('productSummaries');
  const activeLocalOffsetRef = useRef<number>(Math.min(PRODUCTS_PAGE_SIZE, products.length));
  const activeShopFiltersRef = useRef<ShopProductPageFilters>({});
  const activePaginationEpochRef = useRef<number>(0);

  const [currency, setCurrencyState] = useState<CurrencyCode>(() => getStoredCurrency());
  const [exchangeRateSnapshot, setExchangeRateSnapshot] = useState<ExchangeRateSnapshot>(
    () => getStoredExchangeRate() ?? getDefaultExchangeRateSnapshot()
  );
  const [isRefreshingRate, setIsRefreshingRate] = useState<boolean>(false);
  const exchangeRateSnapshotRef = useRef<ExchangeRateSnapshot>(exchangeRateSnapshot);
  exchangeRateSnapshotRef.current = exchangeRateSnapshot;

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('niaz_cart_v2');
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return [];
  });

  const [storeSettings, setStoreSettings] = useState<StoreSettings>(() => {
    try {
      const saved = localStorage.getItem('nch_store_settings_v1');
      if (saved) return { ...DEFAULT_STORE_SETTINGS, ...JSON.parse(saved) };
    } catch {
      // fallback
    }
    return DEFAULT_STORE_SETTINGS;
  });

  const [userPreferences, setUserPreferences] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [recentlyViewed, setRecentlyViewed] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      const saved = localStorage.getItem('niaz_orders_v2');
      if (saved) {
        const parsed: Order[] = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // fallback
    }
    return [];
  });

  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [wishlist, setWishlist] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('nch_wishlist_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return [];
  });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3400);
  }, []);

  // Hydrate authoritative catalog + store settings from backend server on mount
  const refreshCatalogFromServer = useCallback(async () => {
    try {
      const [prodResp, storeResp] = await Promise.all([
        fetch('/api/products?limit=150'),
        fetch('/api/store-info'),
      ]);
      if (prodResp.ok) {
        const prodData = await prodResp.json();
        if (Array.isArray(prodData?.items) && prodData.items.length > 0) {
          setProducts(prodData.items as Product[]);
          invalidateProductCaches();
        }
      }
      if (storeResp.ok) {
        const storeData = await storeResp.json();
        if (storeData?.settings) {
          setStoreSettings((prev) => {
            const next = { ...DEFAULT_STORE_SETTINGS, ...prev, ...storeData.settings };
            try {
              localStorage.setItem('nch_store_settings_v1', JSON.stringify(next));
            } catch {}
            return next;
          });
        }
      }
    } catch {
      // Offline / dev cold-start fallback keeps cached catalog
    }
  }, []);

  useEffect(() => {
    void refreshCatalogFromServer();
  }, [refreshCatalogFromServer]);

  const refreshAdminOrdersFromServer = useCallback(async () => {
    if (!hasInMemoryAdminSession()) return;
    try {
      const resp = await adminFetch('/api/orders?limit=200');
      if (!resp.ok) return;
      const data = await resp.json();
      if (Array.isArray(data)) {
        setOrders(data as Order[]);
      } else if (Array.isArray(data?.orders)) {
        setOrders(data.orders as Order[]);
      } else if (Array.isArray(data?.items)) {
        setOrders(data.items as Order[]);
      }
    } catch {
      // Keep local orders if unreachable
    }
  }, []);

  const refreshExchangeRate = useCallback(async (force = false) => {
    setIsRefreshingRate(true);
    try {
      const latest = await fetchDailyMarketRate(force);
      setExchangeRateSnapshot(latest);
    } catch {
      // Keep stored or baseline snapshot when offline
    } finally {
      setIsRefreshingRate(false);
    }
  }, []);

  useEffect(() => {
    if (isExchangeRateStale(exchangeRateSnapshotRef.current)) {
      void refreshExchangeRate(false);
    }

    const handleVisibilityOrOnline = () => {
      if (
        (typeof document === 'undefined' || document.visibilityState === 'visible') &&
        isExchangeRateStale(exchangeRateSnapshotRef.current)
      ) {
        void refreshExchangeRate(false);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', handleVisibilityOrOnline);
    }

    const intervalId = setInterval(() => {
      if (isExchangeRateStale(exchangeRateSnapshotRef.current)) {
        void refreshExchangeRate(false);
      }
    }, 60 * 60 * 1000);

    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleVisibilityOrOnline);
      }
      clearInterval(intervalId);
    };
  }, [refreshExchangeRate]);

  const setCurrency = useCallback((nextCurrency: CurrencyCode) => {
    setCurrencyState(nextCurrency);
    saveStoredCurrency(nextCurrency);
  }, []);

  const toggleCurrency = useCallback(() => {
    setCurrencyState((prev) => {
      const next: CurrencyCode = prev === 'PKR' ? 'USD' : 'PKR';
      saveStoredCurrency(next);
      return next;
    });
  }, []);

  const exchangeRatePkrPerUsd = exchangeRateSnapshot.pkrPerUsd;

  const convertPrice = useCallback(
    (amountPkr: number) => convertFromPKR(amountPkr, currency, exchangeRatePkrPerUsd),
    [currency, exchangeRatePkrPerUsd]
  );

  const formatPrice = useCallback(
    (amountPkr: number) => formatCurrencyAmount(amountPkr, currency, exchangeRatePkrPerUsd),
    [currency, exchangeRatePkrPerUsd]
  );

  const updateStoreSettings = useCallback(
    async (newSettings: Partial<StoreSettings>) => {
      let mergedSnapshot = { ...storeSettings, ...newSettings };
      setStoreSettings((prev) => {
        mergedSnapshot = { ...prev, ...newSettings };
        try {
          localStorage.setItem('nch_store_settings_v1', JSON.stringify(mergedSnapshot));
        } catch {}
        return mergedSnapshot;
      });

      if (hasInMemoryAdminSession()) {
        try {
          const resp = await adminFetch('/api/admin/settings', {
            method: 'PUT',
            body: JSON.stringify(mergedSnapshot),
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data?.settings) {
              setStoreSettings(data.settings);
            }
          }
        } catch {
          // fallback persisted in memory/local
        }
      }

      if (auth.currentUser?.emailVerified) {
        setDoc(doc(db, 'storeSettings', 'main'), mergedSnapshot, { merge: true }).catch(() => {});
      }
      showToast('Store settings saved cleanly');
    },
    [showToast, storeSettings]
  );

  useEffect(() => {
    async function hydrateFromIndexedDB() {
      try {
        const idbCartItems = await cartStore.loadCartItems();
        if (idbCartItems && idbCartItems.length > 0) {
          setCart(idbCartItems);
        }
        const prefs = await preferenceStore.getPreferences();
        setUserPreferences(prefs);
        const viewed = await recentlyViewedStore.getRecentlyViewed();
        setRecentlyViewed(viewed);
      } catch (err) {
        console.warn('IndexedDB initial hydration note:', err);
      }
    }
    void hydrateFromIndexedDB();
  }, []);

  const updatePreferences = useCallback(
    async (partial: Partial<UserPreferences>) => {
      try {
        const updated = await preferenceStore.savePreferences(partial);
        setUserPreferences(updated);
        showToast('Personalization preferences updated');
      } catch {
        setUserPreferences((prev) => ({ ...prev, ...partial }));
      }
    },
    [showToast]
  );

  const recordProductView = useCallback(async (product: Product) => {
    try {
      await recentlyViewedStore.recordView(product);
      setRecentlyViewed((prev) => {
        const filtered = prev.filter((p) => p.id !== product.id);
        return [product, ...filtered].slice(0, 10);
      });
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('nch_wishlist_v1', JSON.stringify(wishlist));
    } catch {
      // ignore
    }
  }, [wishlist]);

  const wishlistRef = useRef<string[]>(wishlist);
  useEffect(() => {
    wishlistRef.current = wishlist;
  }, [wishlist]);

  const toggleWishlist = useCallback(
    (productId: string) => {
      const exists = wishlistRef.current.includes(productId);
      const next = exists
        ? wishlistRef.current.filter((id) => id !== productId)
        : [...wishlistRef.current, productId];
      wishlistRef.current = next;
      setWishlist(next);
      if (activeShopFiltersRef.current.favoritesOnly && exists) {
        setPaginatedProducts((curr) => curr.filter((p) => p.id !== productId));
      }
      showToast(exists ? 'Removed from Wishlist' : 'Saved to Wishlist');
    },
    [showToast]
  );

  const filterAndSortSummaries = useCallback(
    (
      source: ProductSummary[],
      filters: ShopProductPageFilters,
      wishlistIds: string[]
    ): ProductSummary[] => {
      const sortBy = filters.sortBy || 'featured';
      return source
        .filter((p) => {
          if (filters.favoritesOnly && !wishlistIds.includes(p.id)) return false;

          if (filters.collection) {
            if (filters.collection === 'Stitched') {
              const isCouture =
                p.collection === 'Stitched' ||
                p.collection === 'Bridal & Formal Soiree' ||
                p.collection === 'Wedding & Festive Formals' ||
                p.craftType === 'Embroidery';
              if (!isCouture) return false;
            } else if (p.collection !== filters.collection) {
              return false;
            }
          }

          if (filters.searchQuery?.trim()) {
            const q = filters.searchQuery.toLowerCase();
            const matchTitle = p.title.toLowerCase().includes(q);
            const matchBrand = (p.brand || '').toLowerCase().includes(q);
            const matchFabric = p.fabric.toLowerCase().includes(q);
            const matchSubtitle = (p.subtitle || '').toLowerCase().includes(q);
            if (!matchTitle && !matchBrand && !matchFabric && !matchSubtitle) return false;
          }

          if (filters.gender && filters.gender !== 'All' && p.gender !== filters.gender) return false;
          if (filters.craftType && filters.craftType !== 'All' && p.craftType !== filters.craftType)
            return false;
          if (filters.fabric && filters.fabric !== 'All' && p.fabric !== filters.fabric) return false;
          if (filters.brand && filters.brand !== 'All' && p.brand !== filters.brand) return false;
          if (filters.inStockOnly && !p.inStock) return false;

          if (filters.saleOnly && !(p.originalPrice && p.originalPrice > p.price)) return false;
          if (filters.newArrivalsOnly && !p.newArrival) return false;

          if (filters.priceRange === 'under-4000' && p.price >= 4000) return false;
          if (filters.priceRange === '4000-7000' && (p.price < 4000 || p.price > 7000))
            return false;
          if (filters.priceRange === '7000-12000' && (p.price < 7000 || p.price > 12000))
            return false;
          if (filters.priceRange === 'above-12000' && p.price <= 12000) return false;

          return true;
        })
        .sort((a, b) => {
          if (sortBy === 'price-asc') return a.price - b.price;
          if (sortBy === 'price-desc') return b.price - a.price;
          if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
          if (sortBy === 'newest') return (b.newArrival ? 1 : 0) - (a.newArrival ? 1 : 0);
          return (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
        });
    },
    []
  );

  const fetchInitialProductPage = useCallback(
    async (filters: ShopProductPageFilters = {}) => {
      const epoch = ++activePaginationEpochRef.current;
      activeShopFiltersRef.current = filters;
      lastVisibleProductDocRef.current = null;
      activeLocalOffsetRef.current = 0;
      setIsLoadingProducts(true);

      const currentWishlist = wishlistRef.current;
      const activeLocalPool = products.filter((p) => !p.archived).map(projectProductSummary);
      const filteredLocalSummaries = filterAndSortSummaries(
        activeLocalPool,
        filters,
        currentWishlist
      );
      const initialLocalChunk = filteredLocalSummaries.slice(0, PRODUCTS_PAGE_SIZE);
      setPaginatedProducts(initialLocalChunk);
      setHasMoreProducts(filteredLocalSummaries.length > initialLocalChunk.length);

      // Use the hydrated authoritative full catalog for accurate global sorting, search,
      // and multi-attribute filtering across every product (eliminating partial-page sorts).
      const requiresFullCatalogSortOrFilter = Boolean(
        filters.searchQuery?.trim() ||
          (filters.brand && filters.brand !== 'All') ||
          (filters.craftType && filters.craftType !== 'All') ||
          (filters.collection && filters.collection !== 'All') ||
          (filters.priceRange && filters.priceRange !== 'All') ||
          filters.saleOnly ||
          filters.newArrivalsOnly ||
          filters.favoritesOnly ||
          !filters.sortBy ||
          filters.sortBy === 'featured' ||
          filters.sortBy === 'rating' ||
          filters.sortBy === 'newest'
      );

      if (requiresFullCatalogSortOrFilter) {
        activeSourceCollectionRef.current = 'local';
        activeLocalOffsetRef.current = initialLocalChunk.length;
        setIsLoadingProducts(false);
        return;
      }

      try {
        const res = await fetchProductSummariesPage({
          pageSize: PRODUCTS_PAGE_SIZE,
          gender: filters.gender,
          fabric: filters.fabric,
          inStockOnly: filters.inStockOnly,
          sortBy: filters.sortBy,
        });

        if (epoch !== activePaginationEpochRef.current) return;

        if (res.items.length > 0 && res.sourceCollection !== 'local') {
          activeSourceCollectionRef.current = res.sourceCollection;
          lastVisibleProductDocRef.current = res.lastDoc;
          const filteredRemote = filterAndSortSummaries(res.items, filters, wishlistRef.current);
          setPaginatedProducts(filteredRemote);
          setHasMoreProducts(res.hasMore);
        } else {
          activeSourceCollectionRef.current = 'local';
          activeLocalOffsetRef.current = initialLocalChunk.length;
          setPaginatedProducts(initialLocalChunk);
          setHasMoreProducts(filteredLocalSummaries.length > initialLocalChunk.length);
        }
      } catch {
        if (epoch !== activePaginationEpochRef.current) return;
        activeSourceCollectionRef.current = 'local';
        activeLocalOffsetRef.current = initialLocalChunk.length;
        setPaginatedProducts(initialLocalChunk);
        setHasMoreProducts(filteredLocalSummaries.length > initialLocalChunk.length);
      } finally {
        if (epoch === activePaginationEpochRef.current) {
          setIsLoadingProducts(false);
        }
      }
    },
    [products, filterAndSortSummaries]
  );

  const fetchNextProductPage = useCallback(async () => {
    if (!hasMoreProducts || isLoadingMoreProducts || isLoadingProducts) return;

    const epoch = activePaginationEpochRef.current;
    const filters = activeShopFiltersRef.current;
    setIsLoadingMoreProducts(true);

    const appendLocalNextChunk = () => {
      const filteredLocalSummaries = filterAndSortSummaries(
        products.filter((p) => !p.archived).map(projectProductSummary),
        filters,
        wishlistRef.current
      );
      const start = activeLocalOffsetRef.current;
      const nextChunk = filteredLocalSummaries.slice(start, start + PRODUCTS_PAGE_SIZE);
      const nextOffset = start + nextChunk.length;
      activeLocalOffsetRef.current = nextOffset;
      setHasMoreProducts(nextOffset < filteredLocalSummaries.length);

      if (nextChunk.length > 0) {
        setPaginatedProducts((prev) => {
          const byId = new Map<string, ProductSummary>();
          prev.forEach((p) => byId.set(p.id, p));
          nextChunk.forEach((p) => byId.set(p.id, p));
          return Array.from(byId.values());
        });
      }
    };

    try {
      if (activeSourceCollectionRef.current !== 'local' && lastVisibleProductDocRef.current) {
        const nextRes = await fetchProductSummariesPage({
          pageSize: PRODUCTS_PAGE_SIZE,
          cursor: lastVisibleProductDocRef.current,
          collectionName: activeSourceCollectionRef.current,
          gender: filters.gender,
          fabric: filters.fabric,
          inStockOnly: filters.inStockOnly,
          sortBy: filters.sortBy,
        });

        if (epoch !== activePaginationEpochRef.current) return;

        lastVisibleProductDocRef.current = nextRes.lastDoc;
        setHasMoreProducts(nextRes.hasMore);

        if (nextRes.items.length > 0) {
          const filteredChunk = filterAndSortSummaries(
            nextRes.items,
            filters,
            wishlistRef.current
          );
          setPaginatedProducts((prev) => {
            const byId = new Map<string, ProductSummary>();
            prev.forEach((p) => byId.set(p.id, p));
            filteredChunk.forEach((p) => byId.set(p.id, p));
            return Array.from(byId.values());
          });
        }
      } else {
        appendLocalNextChunk();
      }
    } catch {
      if (epoch !== activePaginationEpochRef.current) return;
      activeSourceCollectionRef.current = 'local';
      setHasMoreProducts(false);
    } finally {
      if (epoch === activePaginationEpochRef.current) {
        setIsLoadingMoreProducts(false);
      }
    }
  }, [
    hasMoreProducts,
    isLoadingMoreProducts,
    isLoadingProducts,
    products,
    filterAndSortSummaries,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem('nch_products_v3', JSON.stringify(products));
    } catch {
      // ignore
    }
  }, [products]);

  useEffect(() => {
    try {
      localStorage.setItem('niaz_cart_v2', JSON.stringify(cart));
      cartStore.syncCart(cart).catch(() => {});
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem('niaz_orders_v2', JSON.stringify(orders));
    } catch {
      // ignore
    }
  }, [orders]);

  // Replay queued offline orders idempotently when connectivity resumes
  useEffect(() => {
    const syncPendingOfflineOrders = async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      try {
        const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
        if (!raw) return;
        const queue = JSON.parse(raw) as Array<{
          localOrderId: string;
          payload: Record<string, unknown>;
        }>;
        if (!Array.isArray(queue) || queue.length === 0) return;

        const remaining: typeof queue = [];
        for (const entry of queue) {
          try {
            const resp = await fetch('/api/orders', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(entry.payload),
            });
            if (resp.ok) {
              const data = await resp.json();
              if (data?.order) {
                setOrders((prev) =>
                  prev.map((o) =>
                    o.id === entry.localOrderId ? { ...data.order, offlineQueued: false } : o
                  )
                );
              }
            } else if (resp.status >= 500) {
              remaining.push(entry);
            }
          } catch {
            remaining.push(entry);
          }
        }
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(remaining));
      } catch {
        // deferred until next connectivity event
      }
    };

    void syncPendingOfflineOrders();
    window.addEventListener('online', syncPendingOfflineOrders);
    return () => window.removeEventListener('online', syncPendingOfflineOrders);
  }, []);

  // Secondary Firestore orders listener removed: Express (/api/orders, /api/orders/track/:id)
  // is the single authoritative source of truth for orders and payment verification.

  const addToCart = useCallback(
    (
      productOrSummary: ProductCardItem,
      quantity = 1,
      options?: {
        selectedColor?: string;
        selectedColorHex?: string;
        selectedDesign?: string;
        openDrawer?: boolean;
      }
    ) => {
      const resolvedFullProduct: Product =
        'care' in productOrSummary
          ? productOrSummary
          : products.find((p) => p.id === productOrSummary.id) || {
              ...(productOrSummary as Product),
              galleryImages: [productOrSummary.primaryImage],
              description: productOrSummary.subtitle,
              care: {
                washing: 'Gentle hand wash or dry clean.',
                shrinkage: 'Pre-tested weave.',
                ironing: 'Medium heat inside-out.',
                preservation: 'Store cool and dry.',
              },
              heritageNotes: 'Curated at Niaz Cloth House, Paris Bazaar Rawalpindi.',
            };

      const maxStock =
        typeof resolvedFullProduct.stockQuantity === 'number'
          ? resolvedFullProduct.stockQuantity
          : resolvedFullProduct.inStock
          ? 20
          : 0;

      if (!resolvedFullProduct.inStock || maxStock <= 0) {
        showToast(`${resolvedFullProduct.title} is currently out of stock.`);
        return;
      }

      const chosenColor = options?.selectedColor || resolvedFullProduct.color;
      const chosenColorHex = options?.selectedColorHex || resolvedFullProduct.colorHex;
      const chosenDesign =
        options?.selectedDesign ||
        resolvedFullProduct.designOptions?.[0]?.name ||
        'Standard Cut';

      setCart((prev) => {
        const existingIndex = prev.findIndex(
          (item) =>
            item.product.id === resolvedFullProduct.id &&
            item.selectedColor === chosenColor &&
            item.selectedDesign === chosenDesign
        );
        if (existingIndex > -1) {
          const nextQty = Math.min(maxStock, prev[existingIndex].quantity + quantity);
          const next = [...prev];
          next[existingIndex] = { ...next[existingIndex], quantity: nextQty };
          return next;
        }
        return [
          ...prev,
          {
            product: resolvedFullProduct,
            quantity: Math.min(maxStock, quantity),
            selectedColor: chosenColor,
            selectedColorHex: chosenColorHex,
            selectedDesign: chosenDesign,
          },
        ];
      });
      showToast(`Added ${quantity} × ${resolvedFullProduct.title} (${chosenColor}) to bag`);
      if (options?.openDrawer !== false) {
        setIsCartOpen(true);
      }
    },
    [products, showToast]
  );

  const updateCartQuantity = useCallback(
    (productId: string, quantity: number) => {
      if (quantity <= 0) {
        setCart((prev) => prev.filter((item) => item.product.id !== productId));
        showToast('Removed item from shopping bag');
        return;
      }
      setCart((prev) =>
        prev.map((item) => {
          if (item.product.id !== productId) return item;
          const cap =
            typeof item.product.stockQuantity === 'number' ? item.product.stockQuantity : 25;
          return { ...item, quantity: Math.min(Math.max(1, quantity), Math.max(1, cap)) };
        })
      );
    },
    [showToast]
  );

  const removeFromCart = useCallback(
    (productId: string) => {
      setCart((prev) => prev.filter((item) => item.product.id !== productId));
      showToast('Removed item from shopping bag');
    },
    [showToast]
  );

  const clearCart = useCallback(() => {
    setCart([]);
  }, []);

  const { cartSubtotal, cartPricing, cartTotal, cartCount } = useMemo(() => {
    const getUnit = (item: CartItem): number => {
      let designAddon = 0;
      if (item.selectedDesign && item.product.designOptions) {
        const designOpt = item.product.designOptions.find(
          (d) => d.name === item.selectedDesign || d.id === item.selectedDesign
        );
        if (designOpt && designOpt.additionalPrice) {
          designAddon = designOpt.additionalPrice;
        }
      }
      return item.product.price + designAddon;
    };

    const subtotal = cart.reduce((sum, item) => sum + getUnit(item) * item.quantity, 0);
    const engine = new PricingEngine(
      storeSettings.freeShippingThreshold ?? 5000,
      storeSettings.shippingFee ?? 250
    );
    const pricing = engine.computeOrder(subtotal);
    const total = cart.length === 0 ? 0 : pricing.finalTotal;
    const count = cart.reduce((sum, item) => sum + item.quantity, 0);
    return { cartSubtotal: subtotal, cartPricing: pricing, cartTotal: total, cartCount: count };
  }, [cart, storeSettings.freeShippingThreshold, storeSettings.shippingFee]);

  const createOrder = useCallback(
    async (
      customer: CustomerDetails,
      paymentMethod: PaymentMethod,
      paymentDetails?: OrderPaymentDetails
    ): Promise<Order> => {
      const idempotencyKey = generateClientIdempotencyKey();
      const serverPayload = {
        customer,
        items: cart.map((i) => ({
          productId: i.product.id,
          quantity: i.quantity,
          selectedColor: i.selectedColor,
          selectedColorHex: i.selectedColorHex,
          selectedDesign: i.selectedDesign,
        })),
        paymentMethod,
        paymentDetails,
        idempotencyKey,
        currency,
        fxRate: exchangeRatePkrPerUsd,
        userId: auth.currentUser?.uid || undefined,
      };

      const isOfflineNow = typeof navigator !== 'undefined' && navigator.onLine === false;

      if (!isOfflineNow) {
        try {
          const resp = await fetch('/api/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(serverPayload),
          });

          const data = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            if (resp.status === 409) {
              void refreshCatalogFromServer();
            }
            throw new Error(
              data?.message || data?.error || `Order failed (${resp.status}). Please review details.`
            );
          }

          const verifiedOrder = data.order as Order;
          setOrders((prev) => [verifiedOrder, ...prev.filter((o) => o.id !== verifiedOrder.id)]);
          void refreshCatalogFromServer();

          // Express (/api/orders) is authoritative; do not mirror verified orders from the client SDK to Firestore.

          clearCart();
          setIsCartOpen(false);
          showToast(`Order ${verifiedOrder.id} registered cleanly!`);
          return verifiedOrder;
        } catch (err) {
          // If it was an explicit server validation/stock/gateway rejection, throw straight to Checkout UI
          if (err instanceof Error && !/failed to fetch|networkerror|network request failed/i.test(err.message)) {
            throw err;
          }
          // Otherwise fall through to explicit offline queue below
        }
      }

      // Honest Offline Queue (NEVER claims order is confirmed)
      const offlineOrderId = `NCH-OFFLINE-${Date.now().toString(36).toUpperCase()}`;
      const offlineOrder: Order = {
        id: offlineOrderId,
        date: new Date().toISOString(),
        customer,
        items: [...cart],
        subtotal: cartSubtotal,
        shipping: customer.isInternational
          ? storeSettings.internationalShippingFee ?? 4500
          : cartPricing.shippingFee,
        total:
          cartSubtotal +
          (customer.isInternational
            ? storeSettings.internationalShippingFee ?? 4500
            : cartPricing.shippingFee),
        currency,
        fxRateApplied: exchangeRatePkrPerUsd,
        status: 'Pending',
        paymentMethod,
        paymentDetails: {
          ...paymentDetails,
          paymentStatus: 'Pending Verification',
        },
        idempotencyKey,
        offlineQueued: true,
        auditEvents: [
          {
            id: `evt-${Date.now()}`,
            timestamp: new Date().toISOString(),
            actor: customer.fullName,
            actorRole: 'customer',
            toStatus: 'Pending',
            action: 'Saved Offline — Pending Server & Stock Confirmation once internet reconnects.',
          },
        ],
      };

      try {
        const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
        const queue = raw ? (JSON.parse(raw) as unknown[]) : [];
        queue.push({ localOrderId: offlineOrderId, payload: serverPayload });
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(queue));
      } catch {
        // ignore storage quota errors
      }

      setOrders((prev) => [offlineOrder, ...prev]);
      clearCart();
      setIsCartOpen(false);
      showToast(`Offline queued (${offlineOrderId}) — awaits internet reconnection to confirm.`);
      return offlineOrder;
    },
    [
      cart,
      cartPricing.shippingFee,
      cartSubtotal,
      clearCart,
      currency,
      exchangeRatePkrPerUsd,
      refreshCatalogFromServer,
      showToast,
      storeSettings.internationalShippingFee,
    ]
  );

  const trackOrder = useCallback(
    async (orderId: string, phone: string): Promise<OrderTrackingResponse> => {
      const cleanId = orderId.trim().replace(/^#/, '');
      const cleanPhone = phone.trim();
      const resp = await fetch(
        `/api/orders/track/${encodeURIComponent(cleanId)}?phone=${encodeURIComponent(cleanPhone)}`
      );
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(
          data?.message || data?.error || 'Order could not be verified. Check your Order ID and phone.'
        );
      }
      return data as OrderTrackingResponse;
    },
    []
  );

  const updateOrderStatus = useCallback(
    async (orderId: string, status: OrderStatus, note?: string) => {
      if (hasInMemoryAdminSession()) {
        const resp = await adminFetch(`/api/orders/${encodeURIComponent(orderId)}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status, note }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          throw new Error(data?.message || data?.error || 'Order transition rejected by server.');
        }
        const updatedOrder = data.order as Order;
        setOrders((prev) => prev.map((ord) => (ord.id === orderId ? updatedOrder : ord)));
        void refreshCatalogFromServer();
        showToast(`Order ${orderId} updated to ${status}`);
        return updatedOrder;
      }

      setOrders((prev) => prev.map((ord) => (ord.id === orderId ? { ...ord, status } : ord)));
      showToast(`Order ${orderId} updated to ${status}`);
    },
    [refreshCatalogFromServer, showToast]
  );

  const updateOrderDetails = useCallback(
    async (orderId: string, details: Partial<Order>) => {
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, ...details } : o)));
      showToast(`Order #${orderId} details updated`);
    },
    [showToast]
  );

  const deleteOrder = useCallback(
    async (orderId: string) => {
      setOrders((prev) => prev.filter((o) => o.id !== orderId));
      showToast(`Order #${orderId} removed`);
    },
    [showToast]
  );

  const createManualOrder = useCallback(
    async (order: Order): Promise<Order> => {
      if (!hasInMemoryAdminSession()) {
        throw new Error('Administrator sign-in is required to record counter/phone orders.');
      }

      const payload = {
        customer: order.customer,
        items: order.items.map((item) => ({
          productId: item.product.id,
          quantity: item.quantity,
          selectedColor: item.selectedColor,
          selectedColorHex: item.selectedColorHex,
          selectedDesign: item.selectedDesign,
        })),
        paymentMethod: order.paymentMethod,
        paymentDetails: order.paymentDetails,
        currency: order.currency || 'PKR',
        idempotencyKey: order.idempotencyKey || generateClientIdempotencyKey(),
      };

      const resp = await adminFetch('/api/admin/orders/manual', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.order) {
        throw new Error(data?.message || data?.error || 'Failed to record authoritative manual order.');
      }

      const savedOrder = data.order as Order;
      setOrders((prev) => [savedOrder, ...prev.filter((o) => o.id !== savedOrder.id)]);
      void refreshCatalogFromServer();
      showToast(`Manual order ${savedOrder.id} recorded & stock deducted.`);
      return savedOrder;
    },
    [refreshCatalogFromServer, showToast]
  );

  const addProduct = useCallback(
    async (product: Product) => {
      if (!hasInMemoryAdminSession()) {
        throw new Error('Administrator sign-in is required to add products.');
      }
      const resp = await adminFetch('/api/inventory/products', {
        method: 'POST',
        body: JSON.stringify(product),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.product) {
        throw new Error(data?.error || 'Failed to save product to server inventory.');
      }
      const savedProduct = data.product as Product;

      setProducts((prev) => [savedProduct, ...prev.filter((p) => p.id !== savedProduct.id)]);
      invalidateProductCaches(savedProduct.id);
      primeProductDetailCache(savedProduct);
      showToast(`Added "${savedProduct.title}" to inventory`);
    },
    [showToast]
  );

  const updateProduct = useCallback(
    async (product: Product) => {
      if (!hasInMemoryAdminSession()) {
        throw new Error('Administrator sign-in is required to update products.');
      }
      const resp = await adminFetch('/api/inventory/products', {
        method: 'POST',
        body: JSON.stringify(product),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.product) {
        throw new Error(data?.error || 'Failed to update product in server inventory.');
      }
      const savedProduct = data.product as Product;

      setProducts((prev) => prev.map((p) => (p.id === savedProduct.id ? savedProduct : p)));
      invalidateProductCaches(savedProduct.id);
      primeProductDetailCache(savedProduct);
      showToast(`Updated "${savedProduct.title}"`);
    },
    [showToast]
  );

  const archiveProduct = useCallback(
    async (id: string, archived = true): Promise<Product> => {
      if (!hasInMemoryAdminSession()) {
        throw new Error('Administrator sign-in is required to archive or restore products.');
      }
      const resp = await adminFetch(`/api/inventory/products/${encodeURIComponent(id)}/archive`, {
        method: 'PATCH',
        body: JSON.stringify({ archived }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok || !data?.product) {
        throw new Error(data?.error || 'Failed to update product archive status.');
      }
      const savedProduct = data.product as Product;
      setProducts((prev) => prev.map((p) => (p.id === savedProduct.id ? savedProduct : p)));
      invalidateProductCaches(savedProduct.id);
      showToast(
        archived
          ? `"${savedProduct.title}" archived from storefront`
          : `"${savedProduct.title}" restored to storefront`
      );
      return savedProduct;
    },
    [showToast]
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      await archiveProduct(id, true);
    },
    [archiveProduct]
  );

  const resetDefaultCatalog = useCallback(() => {
    invalidateProductCaches();
    setProducts(INITIAL_PRODUCTS);
    showToast('Catalog reset to heritage baseline');
  }, [showToast]);

  const generateWhatsAppOrderUrl = useCallback(
    (customer?: CustomerDetails): string => {
      const phoneNumber = '923346565636';
      const lines = [
        '*NIAZ CLOTH HOUSE (Est. 1970 - Dress To Impress)*',
        'Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi',
        'WhatsApp Desk: 0334-6565636',
        '',
        '*ORDER SUMMARY:*',
        ...cart.map((item, idx) => {
          const lineTotalPkr = item.product.price * item.quantity;
          const priceLabel =
            currency === 'USD'
              ? `${formatPKR(lineTotalPkr)} (~${formatPrice(lineTotalPkr)})`
              : formatPKR(lineTotalPkr);
          return `${idx + 1}. ${item.product.title}\n   Fabric: ${item.product.fabric} | Shade: ${item.selectedColor || item.product.color} | Qty: ${item.quantity} | ${priceLabel}`;
        }),
        '',
        `*Subtotal:* ${
          currency === 'USD'
            ? `${formatPKR(cartSubtotal)} (~${formatPrice(cartSubtotal)})`
            : formatPKR(cartSubtotal)
        }`,
        `*Payment Preference:* Cash on Delivery / EasyPaisa / JazzCash / Bank Transfer`,
      ];

      if (customer?.fullName) {
        lines.push(
          '',
          '*DELIVERY DETAILS:*',
          `Name: ${customer.fullName}`,
          `Phone: ${customer.phone}`,
          `City: ${customer.city}`,
          `Address: ${customer.address}`,
          customer.notes ? `Notes: ${customer.notes}` : ''
        );
      }

      lines.push('', 'Please confirm fabric bolt availability and dispatch timing.');
      const message = encodeURIComponent(lines.filter(Boolean).join('\n'));
      return `https://wa.me/${phoneNumber}?text=${message}`;
    },
    [cart, cartSubtotal, currency, formatPrice]
  );

  const contextValue = useMemo<ShopContextType>(
    () => ({
      products,
      refreshCatalogFromServer,
      refreshAdminOrdersFromServer,
      cart,
      orders,
      isCartOpen,
      setIsCartOpen,
      isSearchOpen,
      setIsSearchOpen,
      isCheckoutOpen,
      setIsCheckoutOpen,
      toast,
      showToast,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      cartSubtotal,
      cartTotal,
      cartCount,
      wishlist,
      toggleWishlist,
      createOrder,
      trackOrder,
      updateOrderStatus,
      updateOrderDetails,
      deleteOrder,
      createManualOrder,
      addProduct,
      updateProduct,
      archiveProduct,
      deleteProduct,
      resetDefaultCatalog,
      formatPKR,
      currency,
      setCurrency,
      toggleCurrency,
      exchangeRatePkrPerUsd,
      exchangeRateSource: exchangeRateSnapshot.source,
      exchangeRateMarketDate: exchangeRateSnapshot.marketDate,
      isRefreshingRate,
      refreshExchangeRate,
      convertPrice,
      formatPrice,
      generateWhatsAppOrderUrl,
      userPreferences,
      updatePreferences,
      recentlyViewed,
      recordProductView,
      storeSettings,
      updateStoreSettings,
      paginatedProducts,
      hasMoreProducts,
      isLoadingProducts,
      isLoadingMoreProducts,
      totalCatalogCount: products.length,
      fetchInitialProductPage,
      fetchNextProductPage,
    }),
    [
      products,
      refreshCatalogFromServer,
      refreshAdminOrdersFromServer,
      cart,
      orders,
      isCartOpen,
      isSearchOpen,
      isCheckoutOpen,
      toast,
      showToast,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      cartSubtotal,
      cartTotal,
      cartCount,
      wishlist,
      toggleWishlist,
      createOrder,
      trackOrder,
      updateOrderStatus,
      updateOrderDetails,
      deleteOrder,
      createManualOrder,
      addProduct,
      updateProduct,
      archiveProduct,
      deleteProduct,
      resetDefaultCatalog,
      currency,
      setCurrency,
      toggleCurrency,
      exchangeRatePkrPerUsd,
      exchangeRateSnapshot.source,
      exchangeRateSnapshot.marketDate,
      isRefreshingRate,
      refreshExchangeRate,
      convertPrice,
      formatPrice,
      generateWhatsAppOrderUrl,
      userPreferences,
      updatePreferences,
      recentlyViewed,
      recordProductView,
      storeSettings,
      updateStoreSettings,
      paginatedProducts,
      hasMoreProducts,
      isLoadingProducts,
      isLoadingMoreProducts,
      fetchInitialProductPage,
      fetchNextProductPage,
    ]
  );

  return (
    <ShopContext.Provider value={contextValue}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 flex items-center gap-3 bg-[#1F1F1F] text-[#FAF8F3] px-5 py-3 shadow-2xl border-l-2 border-[#D4AF37] animate-in fade-in slide-in-from-bottom-2 duration-200 max-w-sm"
        >
          <span className="text-[11px] uppercase tracking-widest text-[#D4AF37] font-semibold shrink-0">
            Notice
          </span>
          <span className="text-xs text-[#FAF8F3] break-words">{toast}</span>
        </div>
      )}
    </ShopContext.Provider>
  );
};

export const useShop = () => {
  const context = useContext(ShopContext);
  if (!context) {
    throw new Error('useShop must be used within a ShopProvider');
  }
  return context;
};
