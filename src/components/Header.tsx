import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  ShoppingCart,
  Heart,
  User as UserIcon,
  Menu,
  X,
  ChevronRight,
  Phone,
  MapPin,
  LogOut,
  ArrowRight,
  Bell,
  PackageSearch,
} from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { WOMEN_EMBROIDERY_BRANDS, WOMEN_PRINTED_BRANDS, MENS_FABRICS } from '../types';
import { PWAInstallPrompt } from './PWAInstallPrompt';
import { CurrencyConverterToggle } from './CurrencyConverterToggle';

export const Header: React.FC = () => {
  const { cartCount, setIsCartOpen, setIsSearchOpen, wishlist, storeSettings } = useShop();
  const { currentPage, filterParams, navigateTo } = useNavigation();
  const { user, openAuthModal, logout } = useAuth();
  const { unreadCount, openPushPanel } = useNotifications();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [drawerMounted, setDrawerMounted] = useState(false);
  const [drawerVisible, setDrawerVisible] = useState(false);
  const [mobileActiveTab, setMobileActiveTab] = useState<'women' | 'men'>('women');
  const [mobileAccordion, setMobileAccordion] = useState<{
    womenEmbroidered: boolean;
    womenPrinted: boolean;
  }>({
    womenEmbroidered: true,
    womenPrinted: false,
  });
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);

  const openMobileMenu = useCallback(() => {
    setMobileMenuOpen(true);
    setDrawerMounted(true);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        setDrawerVisible(true);
      });
    });
  }, []);

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
    setDrawerVisible(false);
  }, []);

  useEffect(() => {
    if (mobileMenuOpen || drawerVisible) return;
    if (!drawerMounted) return;
    const timer = window.setTimeout(() => {
      setDrawerMounted(false);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [mobileMenuOpen, drawerVisible, drawerMounted]);

  useEffect(() => {
    if (!drawerMounted) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerMounted]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeMobileMenu();
        setUserDropdownOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeMobileMenu]);

  const freeShippingLabel = storeSettings?.freeShippingThreshold
    ? `PKR ${Number(storeSettings.freeShippingThreshold).toLocaleString('en-PK')}`
    : 'PKR 5,000';

  const isNavActive = (key: string) => {
    switch (key) {
      case 'all':
        return (
          currentPage === 'shop' &&
          !filterParams.newArrivalsOnly &&
          !filterParams.gender &&
          !filterParams.collection &&
          !filterParams.saleOnly &&
          !filterParams.favoritesOnly
        );
      case 'new-in':
        return currentPage === 'shop' && Boolean(filterParams.newArrivalsOnly);
      case 'mens':
        return currentPage === 'shop' && filterParams.gender === 'Men';
      case 'womens':
        return currentPage === 'shop' && filterParams.gender === 'Women';
      case 'luxury':
        return currentPage === 'shop' && filterParams.collection === 'The Shahi Collection';
      case 'sale':
        return currentPage === 'shop' && Boolean(filterParams.saleOnly);
      case 'track-order':
        return currentPage === 'track-order';
      case 'location':
        return currentPage === 'location';
      default:
        return false;
    }
  };

  const navLinkClass = (active: boolean) =>
    `inline-flex items-center h-8 px-1 whitespace-nowrap shrink-0 leading-none transition-colors border-b-2 ${
      active
        ? 'text-[#D4AF37] font-semibold border-[#D4AF37]'
        : 'text-[#F7F4EE]/90 border-transparent hover:text-[#D4AF37] hover:border-[#D4AF37]/60'
    }`;

  const mobileGroupLinkClass = (active: boolean) =>
    `min-h-[44px] px-3 py-2 flex items-center justify-center text-center text-xs font-medium tracking-wide transition-colors border ${
      active
        ? 'bg-[#D4AF37] border-[#D4AF37] text-[#060608] font-bold'
        : 'bg-[#121216] border-white/15 text-[#F7F4EE] hover:border-[#D4AF37] hover:text-[#D4AF37]'
    }`;

  return (
    <header className="w-full sticky top-0 z-40">
      {/* Slim Top Announcement Bar */}
      <div className="w-full bg-[#060608] border-b border-[#D4AF37]/25 text-[#E8D5A7] text-[10px] sm:text-[11px] py-1.5 px-4 text-center tracking-[0.16em] uppercase">
        Free Delivery Across Pakistan Over <span className="text-[#D4AF37] font-semibold">{freeShippingLabel}</span> · Est. 1970 Rawalpindi
      </div>

      {/* Main Solid Obsidian Navigation Bar */}
      <div className="w-full bg-[#0B0B0F] border-b border-white/10 text-[#F7F4EE]">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-2 lg:gap-4 h-16 sm:h-[68px]">
            {/* Zone 1: Brand Wordmark (Always Left-Aligned) */}
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                navigateTo('home');
              }}
              className="flex flex-col justify-center text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] shrink-0"
              aria-label="Niaz Cloth House Home"
            >
              <span className="font-serif text-lg sm:text-[22px] xl:text-[24px] font-bold tracking-[0.14em] sm:tracking-[0.2em] text-[#D4AF37] group-hover:text-[#E5C158] transition-colors leading-none whitespace-nowrap">
                NIAZ
              </span>
              <span className="text-[7.5px] sm:text-[8.5px] tracking-[0.16em] sm:tracking-[0.28em] font-sans font-semibold text-[#E8D5A7] uppercase mt-1 leading-none whitespace-nowrap">
                CLOTH HOUSE · 1970
              </span>
            </a>

            {/* Zone 2: Compact Single-Row Grouped Desktop Navigation */}
            <nav
              aria-label="Primary Navigation"
              className="hidden lg:flex flex-1 items-center justify-center gap-2 xl:gap-3.5 text-[11.5px] xl:text-[12.5px] font-sans font-medium tracking-[0.04em] min-w-0"
            >
              {/* Group 1: All Collections & New In */}
              <div className="flex items-center gap-2 xl:gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => navigateTo('shop')}
                  className={navLinkClass(isNavActive('all'))}
                >
                  All Products
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('shop', { newArrivalsOnly: true })}
                  className={navLinkClass(isNavActive('new-in'))}
                >
                  New Arrivals
                </button>
              </div>

              <span aria-hidden="true" className="h-3.5 w-px bg-white/15 shrink-0" />

              {/* Group 2: Mens & Womens */}
              <div className="flex items-center gap-2 xl:gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => navigateTo('shop', { gender: 'Men' })}
                  className={navLinkClass(isNavActive('mens'))}
                >
                  Men
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('shop', { gender: 'Women' })}
                  className={navLinkClass(isNavActive('womens'))}
                >
                  Women
                </button>
              </div>

              <span aria-hidden="true" className="h-3.5 w-px bg-white/15 shrink-0" />

              {/* Group 3: Shahi Edit & Sale */}
              <div className="flex items-center gap-2 xl:gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => navigateTo('shop', { collection: 'The Shahi Collection' })}
                  className={navLinkClass(isNavActive('luxury'))}
                >
                  Shahi Collection
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('shop', { saleOnly: true })}
                  className={navLinkClass(isNavActive('sale'))}
                >
                  Sale
                </button>
              </div>

              <span aria-hidden="true" className="h-3.5 w-px bg-white/15 shrink-0" />

              {/* Group 4: Track Order & Store */}
              <div className="flex items-center gap-2 xl:gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => navigateTo('track-order')}
                  className={navLinkClass(isNavActive('track-order'))}
                >
                  Track Order
                </button>
                <button
                  type="button"
                  onClick={() => navigateTo('location')}
                  className={navLinkClass(isNavActive('location'))}
                >
                  Our Shop
                </button>
              </div>
            </nav>

            {/* Zone 3: Right-Aligned Actions, Cart & Tablet/Mobile Hamburger */}
            <div className="flex items-center justify-end gap-0.5 sm:gap-1.5 shrink-0">
              <div className="hidden sm:flex items-center shrink-0 mr-1">
                <PWAInstallPrompt />
              </div>

              <button
                type="button"
                onClick={() => setIsSearchOpen(true)}
                className="w-9 h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] shrink-0"
                aria-label="Search fabrics"
                title="Search"
              >
                <Search className="w-[18px] h-[18px]" />
              </button>

              <button
                type="button"
                onClick={() => navigateTo('shop', { favoritesOnly: true })}
                className="w-9 h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] relative transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] shrink-0"
                aria-label={`Wishlist (${wishlist.length} items)`}
                title="Wishlist"
              >
                <Heart className="w-[18px] h-[18px]" />
                {wishlist.length > 0 && (
                  <span className="absolute top-1 right-0.5 bg-[#D4AF37] text-[#060608] text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-bold tabular-nums leading-none">
                    {wishlist.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => openPushPanel('alerts')}
                className="w-9 h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] relative transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] shrink-0"
                aria-label={`Fabric & Sale Alerts (${unreadCount} unread)`}
                title="Personalized Fabric & Seasonal Sale Alerts"
              >
                <Bell className="w-[18px] h-[18px]" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-0.5 bg-[#D4AF37] text-[#060608] text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-bold tabular-nums leading-none">
                    {unreadCount}
                  </span>
                )}
              </button>

              <div className="relative flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (user) {
                      setUserDropdownOpen((prev) => !prev);
                    } else {
                      openAuthModal();
                    }
                  }}
                  className="w-9 h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                  aria-label="Account and store manager login"
                  title={user ? user.displayName || 'Account' : 'Sign In'}
                >
                  <UserIcon className="w-[18px] h-[18px]" />
                </button>

                {user && userDropdownOpen && (
                  <div className="absolute right-0 top-full mt-2 w-56 max-w-[calc(100vw-2rem)] bg-[#0E0E13] border border-[#D4AF37]/35 shadow-xl py-1.5 z-50 text-xs text-[#F7F4EE]">
                    <div className="px-4 py-2 border-b border-white/10">
                      <p className="font-semibold text-[#F7F4EE] truncate">{user.displayName || 'Customer'}</p>
                      <p className="text-[11px] text-[#B8B0A2] truncate">{user.email}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        openAuthModal('profile');
                        setUserDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-2.5 hover:bg-[#1C1C24] font-medium text-[#F7F4EE]"
                    >
                      My Profile
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateTo('track-order');
                        setUserDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-2.5 hover:bg-[#1C1C24] font-medium text-[#F7F4EE]"
                    >
                      Track Order
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigateTo('admin');
                        setUserDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-2.5 hover:bg-[#1C1C24] font-semibold text-[#D4AF37]"
                    >
                      Admin Panel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        logout();
                        setUserDropdownOpen(false);
                      }}
                      className="w-full text-left px-4 py-2.5 hover:bg-red-950/60 text-red-300 flex items-center gap-2"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" />
                      <span>Log Out</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Shopping Cart Button (Bold Gold Primary) */}
              <button
                type="button"
                onClick={() => setIsCartOpen(true)}
                className="flex items-center justify-center gap-1.5 h-9 px-2.5 sm:px-3.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] transition-colors text-[11px] uppercase tracking-[0.12em] font-bold whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E5C158]"
                aria-label={`Open shopping cart with ${cartCount} items`}
              >
                <ShoppingCart className="w-3.5 h-3.5 shrink-0 text-[#060608]" />
                <span className="hidden min-[440px]:inline">Cart</span>
                <span className="tabular-nums">({cartCount})</span>
              </button>

              {/* Tablet & Mobile Hamburger Toggle */}
              <button
                type="button"
                onClick={() => (mobileMenuOpen ? closeMobileMenu() : openMobileMenu())}
                className="lg:hidden w-10 h-10 ml-0.5 text-[#F7F4EE] hover:text-[#D4AF37] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] shrink-0"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-navigation-drawer"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Tablet & Mobile Slide-Out Drawer (Solid Obsidian) */}
      {drawerMounted && (
        <div
          id="mobile-navigation-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Menu"
          className="fixed inset-0 z-50 lg:hidden"
        >
          {/* Solid Opacity Backdrop */}
          <div
            onClick={closeMobileMenu}
            className={`fixed inset-0 bg-black/80 transition-opacity duration-300 ease-out ${
              drawerVisible ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* Slide-In Panel */}
          <div
            className={`fixed inset-y-0 left-0 w-full max-w-[min(24rem,90vw)] bg-[#0B0B0F] border-r border-[#D4AF37]/30 shadow-2xl flex flex-col z-50 text-[#F7F4EE] overflow-hidden transform transition-transform duration-300 ease-out ${
              drawerVisible ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {/* Drawer Header */}
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 bg-[#060608]">
              <div className="flex flex-col min-w-0">
                <span className="font-serif font-bold tracking-[0.16em] uppercase text-sm text-[#D4AF37] truncate leading-none">
                  NIAZ CLOTH HOUSE
                </span>
                <span className="text-[8px] tracking-[0.26em] text-[#E8D5A7] uppercase mt-1 leading-none">
                  Est. 1970 · Rawalpindi
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="sm:hidden">
                  <PWAInstallPrompt />
                </div>
                <button
                  type="button"
                  onClick={closeMobileMenu}
                  className="w-11 h-11 text-[#F7F4EE] hover:text-[#D4AF37] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                  aria-label="Close navigation menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Currency Rate Switcher */}
            <div className="px-4 py-3 border-b border-white/10 bg-[#0E0E13]">
              <CurrencyConverterToggle variant="expanded" tone="dark" />
            </div>

            {/* Scrollable Navigation Body */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-5">
              {/* Grouped Navigation Pairs */}
              <div className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]">
                  Shop Menu
                </p>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop');
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('all'))}
                  >
                    All Products
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { newArrivalsOnly: true });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('new-in'))}
                  >
                    New Arrivals
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { gender: 'Men' });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('mens'))}
                  >
                    Men
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { gender: 'Women' });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('womens'))}
                  >
                    Women
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { collection: 'The Shahi Collection' });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('luxury'))}
                  >
                    Shahi Collection
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { saleOnly: true });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('sale'))}
                  >
                    Sale
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('track-order');
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('track-order'))}
                  >
                    Track Order
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('location');
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('location'))}
                  >
                    Our Shop
                  </button>
                </div>
              </div>

              {/* Department Tabs */}
              <div className="border border-white/15 bg-[#0E0E13]">
                <div className="grid grid-cols-2 border-b border-white/15 text-center font-semibold text-xs uppercase tracking-widest bg-[#060608]">
                  <button
                    type="button"
                    onClick={() => setMobileActiveTab('women')}
                    className={`min-h-[44px] px-2 py-2.5 transition-colors border-b-2 ${
                      mobileActiveTab === 'women'
                        ? 'border-[#D4AF37] text-[#D4AF37] bg-[#0E0E13]'
                        : 'border-transparent text-[#B8B0A2] hover:text-[#F7F4EE]'
                    }`}
                  >
                    Women&apos;s
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileActiveTab('men')}
                    className={`min-h-[44px] px-2 py-2.5 transition-colors border-b-2 ${
                      mobileActiveTab === 'men'
                        ? 'border-[#D4AF37] text-[#D4AF37] bg-[#0E0E13]'
                        : 'border-transparent text-[#B8B0A2] hover:text-[#F7F4EE]'
                    }`}
                  >
                    Men&apos;s Suiting
                  </button>
                </div>

                <div className="p-3 space-y-3 bg-[#0E0E13]">
                  {mobileActiveTab === 'women' ? (
                    <>
                      <div className="border border-white/10">
                        <button
                          type="button"
                          onClick={() =>
                            setMobileAccordion((p) => ({
                              ...p,
                              womenEmbroidered: !p.womenEmbroidered,
                            }))
                          }
                          className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 bg-[#14141A] text-xs font-semibold tracking-wider uppercase text-[#F7F4EE] text-left"
                        >
                          <span>Embroidered Collection</span>
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 text-[#D4AF37] transition-transform duration-200 ${
                              mobileAccordion.womenEmbroidered ? 'rotate-90' : ''
                            }`}
                          />
                        </button>
                        {mobileAccordion.womenEmbroidered && (
                          <div className="p-2.5 grid grid-cols-2 gap-1.5 text-xs text-[#F7F4EE]/85">
                            {WOMEN_EMBROIDERY_BRANDS.map((b) => (
                              <button
                                key={b}
                                type="button"
                                onClick={() => {
                                  navigateTo('shop', {
                                    gender: 'Women',
                                    craftType: 'Embroidery',
                                    brand: b,
                                  });
                                  closeMobileMenu();
                                }}
                                className="min-h-[40px] px-2 py-1.5 text-left hover:text-[#D4AF37] leading-snug"
                              >
                                {b}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="border border-white/10">
                        <button
                          type="button"
                          onClick={() =>
                            setMobileAccordion((p) => ({ ...p, womenPrinted: !p.womenPrinted }))
                          }
                          className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 bg-[#14141A] text-xs font-semibold tracking-wider uppercase text-[#F7F4EE] text-left"
                        >
                          <span>Printed Collection</span>
                          <ChevronRight
                            className={`w-4 h-4 shrink-0 text-[#D4AF37] transition-transform duration-200 ${
                              mobileAccordion.womenPrinted ? 'rotate-90' : ''
                            }`}
                          />
                        </button>
                        {mobileAccordion.womenPrinted && (
                          <div className="p-2.5 grid grid-cols-2 gap-1.5 text-xs text-[#F7F4EE]/85">
                            {WOMEN_PRINTED_BRANDS.map((b) => (
                              <button
                                key={b}
                                type="button"
                                onClick={() => {
                                  navigateTo('shop', {
                                    gender: 'Women',
                                    craftType: 'Printed',
                                    brand: b,
                                  });
                                  closeMobileMenu();
                                }}
                                className="min-h-[40px] px-2 py-1.5 text-left hover:text-[#D4AF37] leading-snug"
                              >
                                {b}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          navigateTo('shop', { gender: 'Women' });
                          closeMobileMenu();
                        }}
                        className="w-full min-h-[44px] py-2.5 px-3 bg-[#14141A] border border-[#D4AF37]/40 hover:border-[#D4AF37] hover:bg-[#1C1C24] text-xs font-semibold uppercase tracking-wider text-[#F7F4EE] flex items-center justify-between gap-2"
                      >
                        <span>All Women&apos;s Fabrics</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="border border-white/10">
                        <div className="px-3 py-2.5 bg-[#14141A] text-xs font-semibold tracking-wider uppercase text-[#F7F4EE] border-b border-white/10">
                          Men&apos;s Fabrics
                        </div>
                        <div className="p-2.5 space-y-1 text-xs text-[#F7F4EE]/85">
                          {MENS_FABRICS.map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => {
                                navigateTo('shop', { gender: 'Men', fabric: f });
                                closeMobileMenu();
                              }}
                              className="w-full min-h-[44px] px-1.5 py-1.5 text-left flex items-center justify-between gap-2 hover:text-[#D4AF37] border-b border-white/10 last:border-0"
                            >
                              <span>{f} Suiting</span>
                              <span className="text-[10px] text-[#B8B0A2] shrink-0">4.5m Cut</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          navigateTo('shop', { gender: 'Men' });
                          closeMobileMenu();
                        }}
                        className="w-full min-h-[44px] py-2.5 px-3 bg-[#14141A] border border-[#D4AF37]/40 hover:border-[#D4AF37] hover:bg-[#1C1C24] text-xs font-semibold uppercase tracking-wider text-[#F7F4EE] flex items-center justify-between gap-2"
                      >
                        <span>All Men&apos;s Fabrics</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {/* Customer Utilities & Contact */}
              <div className="pt-3 border-t border-white/10 space-y-2 text-xs text-[#F7F4EE]/85">
                <a
                  href="https://wa.me/923346565636?text=Hello%20Niaz%20Cloth%20House!%20I%20want%20to%20order%20fabrics"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] py-2.5 px-3 bg-[#25D366] hover:bg-[#1FB857] text-[#060608] flex items-center justify-center gap-2 font-bold uppercase tracking-wider text-[11px] transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>WhatsApp Support (0334-6565636)</span>
                </a>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('shop', { favoritesOnly: true });
                    closeMobileMenu();
                  }}
                  className="w-full min-h-[44px] px-2 py-2 text-left flex items-center gap-2.5 hover:text-[#D4AF37]"
                >
                  <Heart className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>Wishlist ({wishlist.length})</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('track-order');
                    closeMobileMenu();
                  }}
                  className="w-full min-h-[44px] px-2 py-2 text-left flex items-center gap-2.5 hover:text-[#D4AF37]"
                >
                  <PackageSearch className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>Track Order</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('location');
                    closeMobileMenu();
                  }}
                  className="w-full min-h-[44px] px-2 py-2 text-left flex items-center gap-2.5 hover:text-[#D4AF37]"
                >
                  <MapPin className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>Shop # 166-C, Paris Bazaar, Rawalpindi</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    navigateTo('admin');
                    closeMobileMenu();
                  }}
                  className="w-full min-h-[44px] px-2 py-2 text-left flex items-center gap-2.5 hover:text-[#D4AF37] font-semibold"
                >
                  <UserIcon className="w-4 h-4 text-[#D4AF37] shrink-0" />
                  <span>Admin Panel</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
