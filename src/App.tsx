import React, { Suspense, lazy, useEffect, useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { ShopProvider, useShop } from './context/ShopContext';
import { ReviewProvider } from './context/ReviewContext';
import { NavigationProvider, useNavigation } from './context/NavigationContext';
import { NotificationProvider } from './context/NotificationContext';
import { PushNotificationPanel } from './components/PushNotificationPanel';
import { Header } from './components/Header';
import { Footer } from './components/Footer';
import { HomePage } from './pages/HomePage';
import { FloatingWhatsAppButton } from './components/FloatingWhatsAppButton';
import { FloatingCurrencyDock } from './components/FloatingCurrencyDock';
import { SEOHead } from './components/SEOHead';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAUpdatePrompt } from './components/PWAUpdatePrompt';
import { RouteLoadingFallback } from './components/RouteSkeletons';

// Route-level code splitting (loaded on demand)
const ShopPage = lazy(() => import('./pages/ShopPage').then((m) => ({ default: m.ShopPage })));
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
);
const LocationPage = lazy(() =>
  import('./pages/LocationPage').then((m) => ({ default: m.LocationPage }))
);
const AdminPage = lazy(() => import('./pages/AdminPage').then((m) => ({ default: m.AdminPage })));
const LegalPage = lazy(() => import('./pages/LegalPage').then((m) => ({ default: m.LegalPage })));
const UXDesignReelPage = lazy(() =>
  import('./pages/UXDesignReelPage').then((m) => ({ default: m.UXDesignReelPage }))
);
const OrderTrackingPage = lazy(() =>
  import('./pages/OrderTrackingPage').then((m) => ({ default: m.OrderTrackingPage }))
);
const CartPage = lazy(() => import('./pages/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() =>
  import('./pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage }))
);
const ComparePage = lazy(() =>
  import('./pages/ComparePage').then((m) => ({ default: m.ComparePage }))
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage }))
);

// Modal & secondary overlay code splitting (loaded only when needed or idle)
const CartDrawer = lazy(() =>
  import('./components/CartDrawer').then((m) => ({ default: m.CartDrawer }))
);
const SearchModal = lazy(() =>
  import('./components/SearchModal').then((m) => ({ default: m.SearchModal }))
);
const CheckoutModal = lazy(() =>
  import('./components/CheckoutModal').then((m) => ({ default: m.CheckoutModal }))
);
const InteractiveStoreMapModal = lazy(() =>
  import('./components/InteractiveStoreMapModal').then((m) => ({
    default: m.InteractiveStoreMapModal,
  }))
);
const PatronAuthModal = lazy(() =>
  import('./components/PatronAuthModal').then((m) => ({ default: m.PatronAuthModal }))
);
const CookieConsent = lazy(() =>
  import('./components/CookieConsent').then((m) => ({ default: m.CookieConsent }))
);
const GeminiChatbot = lazy(() =>
  import('./components/GeminiChatbot').then((m) => ({ default: m.GeminiChatbot }))
);

const AppContent: React.FC = () => {
  const { currentPage, isMapAgentOpen, setIsMapAgentOpen } = useNavigation();
  const { isCartOpen, isSearchOpen, setIsSearchOpen, isCheckoutOpen } = useShop();

  const [idleReady, setIdleReady] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Global '/' keyboard shortcut to open search without keeping SearchModal mounted
  useEffect(() => {
    const handleSlashShortcut = (e: KeyboardEvent) => {
      if (e.key === '/' && !isSearchOpen) {
        const target = e.target as HTMLElement | null;
        if (target && target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA') {
          e.preventDefault();
          setIsSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', handleSlashShortcut);
    return () => window.removeEventListener('keydown', handleSlashShortcut);
  }, [isSearchOpen, setIsSearchOpen]);

  // Defer non-critical background widgets until after initial paint/idle
  useEffect(() => {
    const w = window as unknown as {
      requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(() => setIdleReady(true), { timeout: 1400 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(() => setIdleReady(true), 1200);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#060608] text-[#F7F4EE] w-full max-w-full overflow-x-hidden relative selection:bg-[#D4AF37]/30 selection:text-[#F7F4EE]">
      {/* Central Technical SEO & Schema Head Engine */}
      <SEOHead />

      {/* WCAG Accessibility Skip Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2.5 focus:bg-[#D4AF37] focus:text-[#060608] focus:outline-none focus:ring-2 focus:ring-[#E5C158] text-xs font-bold uppercase tracking-wider"
      >
        Skip to main content
      </a>

      {/* Top-level Google Maps Platform Quota Notice (persists across route/modal changes) */}
      {gmpQuotaExceeded && (
        <div
          role="status"
          className="bg-amber-950 border-b border-amber-500/40 text-amber-200 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50"
        >
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-[#D4AF37] hover:text-[#E5C158]"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Top Navigation & Header */}
      <Header />

      {/* Main Page & Footer Container */}
      <div className="flex-1 flex flex-col w-full min-w-0">
        <main className="flex-1 w-full max-w-full min-w-0 overflow-x-hidden relative" id="main-content" tabIndex={-1}>
          {currentPage === 'home' ? (
            <HomePage />
          ) : (
            <Suspense fallback={<RouteLoadingFallback currentPage={currentPage} />}>
              {(currentPage === 'men-summer' ||
                currentPage === 'men-winter' ||
                currentPage === 'women-summer' ||
                currentPage === 'women-winter' ||
                currentPage === 'shop') && <ShopPage />}
              {currentPage === 'location' && <LocationPage />}
              {currentPage === 'product-detail' && <ProductDetailPage />}
              {currentPage === 'track-order' && <OrderTrackingPage />}
              {currentPage === 'cart' && <CartPage />}
              {currentPage === 'checkout' && <CheckoutPage />}
              {currentPage === 'compare' && <ComparePage />}
              {currentPage === 'admin' && (
                <div className="bg-[#060608] text-[#F7F4EE] min-h-screen w-full">
                  <AdminPage />
                </div>
              )}
              {(currentPage === 'privacy' ||
                currentPage === 'terms' ||
                currentPage === 'cookies' ||
                currentPage === 'refund' ||
                currentPage === 'legal') && (
                <LegalPage initialTab={currentPage === 'legal' ? 'privacy' : currentPage} />
              )}
              {currentPage === 'ux-reel' && <UXDesignReelPage />}
              {currentPage === 'not-found' && <NotFoundPage />}
            </Suspense>
          )}
        </main>

        <Footer />
      </div>

      {/* On-Demand Drawers & Modals (0 KB downloaded until triggered) */}
      {isCartOpen && (
        <Suspense fallback={null}>
          <CartDrawer />
        </Suspense>
      )}

      {isSearchOpen && (
        <Suspense fallback={null}>
          <SearchModal />
        </Suspense>
      )}

      {isCheckoutOpen && (
        <Suspense fallback={null}>
          <CheckoutModal />
        </Suspense>
      )}

      {isMapAgentOpen && (
        <Suspense fallback={null}>
          <InteractiveStoreMapModal
            isOpen={isMapAgentOpen}
            onClose={() => setIsMapAgentOpen(false)}
          />
        </Suspense>
      )}

      {/* Lightweight Side Currency Converter, WhatsApp CTA, Push Alerts & Offline Mode Indicator */}
      <PushNotificationPanel />
      <FloatingCurrencyDock />
      <FloatingWhatsAppButton />
      <OfflineIndicator />
      <PWAUpdatePrompt />

      {/* Deferred Secondary Overlays (Loaded post-idle so LCP/TBT remain pristine) */}
      {idleReady && (
        <Suspense fallback={null}>
          <CookieConsent />
          <GeminiChatbot />
          <PatronAuthModal />
        </Suspense>
      )}
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <ShopProvider>
        <ReviewProvider>
          <NavigationProvider>
            <NotificationProvider>
              <AppContent />
            </NotificationProvider>
          </NavigationProvider>
        </ReviewProvider>
      </ShopProvider>
    </AuthProvider>
  );
}
