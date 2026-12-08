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
  const { cartCount, setIsCartOpen, setIsSearchOpen, wishlist } = useShop();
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
        : 'text-[#F7F4EE]/85 border-transparent hover:text-[#D4AF37] hover:border-[#D4AF37]/50'
    }`;

  const mobileGroupLinkClass = (active: boolean) =>
    `min-h-[44px] px-3 py-2 flex items-center justify-center text-center text-xs font-medium transition-colors border ${
      active
        ? 'bg-[#D4AF37]/15 border-[#D4AF37] text-[#D4AF37] font-semibold'
        : 'bg-[#0E0E13] border-white/10 text-[#F7F4EE] hover:border-[#D4AF37]/60 hover:text-[#D4AF37]'
    }`;

  return (
    <header className="w-full bg-[#0B0B0F]/95 backdrop-blur-md border-b border-[#D4AF37]/25 sticky top-0 z-40 text-[#F7F4EE]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 lg:gap-4 h-16 sm:h-[68px]">
          {/* Zone 1: Brand Wordmark (Always Left-Aligned) */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigateTo('home');
            }}
            className="flex flex-col justify-center text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-xs shrink-0"
            aria-label="Niaz Cloth House Home"
          >
            <span className="font-serif text-lg sm:text-[22px] xl:text-[24px] font-bold tracking-[0.14em] sm:tracking-[0.2em] text-[#F7F4EE] group-hover:text-[#D4AF37] transition-colors leading-none whitespace-nowrap">
              NIAZ
            </span>
            <span className="text-[7.5px] sm:text-[8.5px] tracking-[0.16em] sm:tracking-[0.28em] font-sans font-semibold text-[#D4AF37] uppercase mt-1 leading-none whitespace-nowrap">
              CLOTH HOUSE · 1970
            </span>
          </a>

          {/* Zone 2: Compact Single-Row Grouped Desktop Navigation */}
          <nav
            aria-label="Primary Navigation"
            className="hidden lg:flex flex-1 items-center justify-center gap-2 xl:gap-3.5 text-[11.5px] xl:text-[13px] font-sans font-medium tracking-wide min-w-0"
          >
            {/* Group 1: All Collections & New In */}
            <div className="flex items-center gap-2 xl:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => navigateTo('shop')}
                className={navLinkClass(isNavActive('all'))}
              >
                All Collections
              </button>
              <button
                type="button"
                onClick={() => navigateTo('shop', { newArrivalsOnly: true })}
                className={navLinkClass(isNavActive('new-in'))}
              >
                New In
              </button>
            </div>

            <span aria-hidden="true" className="h-3.5 w-px bg-[#D4AF37]/25 shrink-0" />

            {/* Group 2: Mens & Womens */}
            <div className="flex items-center gap-2 xl:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => navigateTo('shop', { gender: 'Men' })}
                className={navLinkClass(isNavActive('mens'))}
              >
                Mens
              </button>
              <button
                type="button"
                onClick={() => navigateTo('shop', { gender: 'Women' })}
                className={navLinkClass(isNavActive('womens'))}
              >
                Womens
              </button>
            </div>

            <span aria-hidden="true" className="h-3.5 w-px bg-[#D4AF37]/25 shrink-0" />

            {/* Group 3: Shahi Edit & Sale */}
            <div className="flex items-center gap-2 xl:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => navigateTo('shop', { collection: 'The Shahi Collection' })}
                className={navLinkClass(isNavActive('luxury'))}
              >
                Shahi Edit
              </button>
              <button
                type="button"
                onClick={() => navigateTo('shop', { saleOnly: true })}
                className={navLinkClass(isNavActive('sale'))}
              >
                Sale
              </button>
            </div>

            <span aria-hidden="true" className="h-3.5 w-px bg-[#D4AF37]/25 shrink-0" />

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
                Store
              </button>
            </div>
          </nav>

          {/* Zone 3: Right-Aligned Actions, Cart & Tablet/Mobile Hamburger */}
          <div className="flex items-center justify-end gap-0.5 sm:gap-1.5 shrink-0">
            <div className="hidden sm:flex items-center shrink-0 mr-0.5">
              <PWAInstallPrompt />
            </div>

            <button
              type="button"
              onClick={() => setIsSearchOpen(true)}
              className="w-8 h-9 sm:w-9 sm:h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-xs shrink-0"
              aria-label="Search fabrics"
              title="Search"
            >
              <Search className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={() => navigateTo('shop', { favoritesOnly: true })}
              className="w-8 h-9 sm:w-9 sm:h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] relative transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-xs shrink-0"
              aria-label={`Wishlist (${wishlist.length} items)`}
              title="Saved Fabrics"
            >
              <Heart className="w-[18px] h-[18px]" />
              {wishlist.length > 0 && (
                <span className="absolute top-0.5 right-0 sm:right-0.5 bg-[#D4AF37] text-[#060608] text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-bold tabular-nums leading-none">
                  {wishlist.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => openPushPanel('alerts')}
              className="w-8 h-9 sm:w-9 sm:h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] relative transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-xs shrink-0"
              aria-label={`Fabric & Sale Alerts (${unreadCount} unread)`}
              title="Personalized Fabric & Seasonal Sale Alerts"
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute top-0.5 right-0 sm:right-0.5 bg-[#D4AF37] text-[#060608] text-[9px] w-4 h-4 rounded-full flex items-center justify-center font-bold tabular-nums leading-none">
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
                className="w-8 h-9 sm:w-9 sm:h-9 text-[#F7F4EE]/85 hover:text-[#D4AF37] transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-xs"
                aria-label="Account and store manager login"
                title={user ? user.displayName || 'Account' : 'Sign In'}
              >
                <UserIcon className="w-[18px] h-[18px]" />
              </button>

              {user && userDropdownOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 max-w-[calc(100vw-2rem)] bg-[#0E0E13] border border-[#D4AF37]/30 shadow-2xl py-2 z-50 text-xs text-[#F7F4EE]">
                  <div className="px-4 py-2 border-b border-white/10">
                    <p className="font-semibold text-[#F7F4EE] truncate">{user.displayName || 'Patron'}</p>
                    <p className="text-[11px] text-[#F7F4EE]/60 truncate">{user.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('track-order');
                      setUserDropdownOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#16161E] font-medium text-[#F7F4EE]"
                  >
                    Track My Order
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('admin');
                      setUserDropdownOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-[#16161E] font-semibold text-[#D4AF37]"
                  >
                    Store Management Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      logout();
                      setUserDropdownOpen(false);
                    }}
                    className="w-full text-left px-4 py-2.5 hover:bg-red-500/15 text-red-300 flex items-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>

            {/* Shopping Bag Button */}
            <button
              type="button"
              onClick={() => setIsCartOpen(true)}
              className="flex items-center justify-center gap-1.5 h-9 px-2 sm:px-3.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] transition-colors text-xs font-bold whitespace-nowrap shrink-0 rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
              aria-label={`Open shopping bag with ${cartCount} items`}
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span className="hidden min-[440px]:inline">Bag</span>
              <span className="tabular-nums">({cartCount})</span>
            </button>

            {/* Tablet & Mobile Hamburger Toggle */}
            <button
              type="button"
              onClick={() => (mobileMenuOpen ? closeMobileMenu() : openMobileMenu())}
              className="lg:hidden w-9 h-9 sm:w-10 sm:h-10 ml-0.5 text-[#F7F4EE] hover:text-[#D4AF37] flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37] rounded-xs shrink-0"
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation-drawer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Tablet & Mobile Slide-Out Drawer with Smooth Open/Close Transitions */}
      {drawerMounted && (
        <div
          id="mobile-navigation-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation Menu"
          className="fixed inset-0 z-50 lg:hidden"
        >
          {/* Backdrop */}
          <div
            onClick={closeMobileMenu}
            className={`fixed inset-0 bg-black/75 backdrop-blur-xs transition-opacity duration-300 ease-out ${
              drawerVisible ? 'opacity-100' : 'opacity-0'
            }`}
          />

          {/* Slide-In Panel */}
          <div
            className={`fixed inset-y-0 left-0 w-full max-w-[min(24rem,90vw)] bg-[#060608] border-r border-[#D4AF37]/25 shadow-2xl flex flex-col z-50 text-[#F7F4EE] overflow-hidden transform transition-transform duration-300 ease-out ${
              drawerVisible ? 'translate-x-0' : '-translate-x-full'
            }`}
          >
            {/* Drawer Header */}
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 bg-[#0B0B0F]">
              <div className="flex flex-col min-w-0">
                <span className="font-serif font-bold tracking-[0.16em] uppercase text-sm text-[#F7F4EE] truncate leading-none">
                  NIAZ CLOTH HOUSE
                </span>
                <span className="text-[8px] tracking-[0.26em] text-[#D4AF37] uppercase mt-1 leading-none">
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
                  className="w-11 h-11 text-[#F7F4EE] hover:text-[#D4AF37] flex items-center justify-center rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
                  aria-label="Close navigation menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Currency Rate Switcher */}
            <div className="px-4 py-2.5 border-b border-white/10 bg-[#0B0B0F]">
              <CurrencyConverterToggle variant="expanded" />
            </div>

            {/* Scrollable Navigation Body */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 space-y-4">
              {/* Grouped Navigation Pairs */}
              <div className="space-y-2">
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37]/80">
                  Browse &amp; Essentials
                </p>

                {/* Group 1: All Collections, New In */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop');
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('all'))}
                  >
                    All Collections
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { newArrivalsOnly: true });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('new-in'))}
                  >
                    New In
                  </button>
                </div>

                {/* Group 2: Mens, Womens */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { gender: 'Men' });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('mens'))}
                  >
                    Mens
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { gender: 'Women' });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('womens'))}
                  >
                    Womens
                  </button>
                </div>

                {/* Group 3: Shahi Edit, Sale */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateTo('shop', { collection: 'The Shahi Collection' });
                      closeMobileMenu();
                    }}
                    className={mobileGroupLinkClass(isNavActive('luxury'))}
                  >
                    Shahi Edit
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

                {/* Group 4: Track Order, Store */}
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
                    Store
                  </button>
                </div>
              </div>

              {/* Department Tabs */}
              <div className="border border-white/10 bg-[#0B0B0F]">
                <div className="grid grid-cols-2 border-b border-white/10 text-center font-semibold text-xs uppercase tracking-widest">
                  <button
                    type="button"
                    onClick={() => setMobileActiveTab('women')}
                    className={`min-h-[44px] px-2 py-2.5 transition-colors ${
                      mobileActiveTab === 'women'
                        ? 'border-b-2 border-[#D4AF37] text-[#D4AF37] bg-[#060608]'
                        : 'text-[#F7F4EE]/60 hover:text-[#F7F4EE]'
                    }`}
                  >
                    Women&apos;s
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileActiveTab('men')}
                    className={`min-h-[44px] px-2 py-2.5 transition-colors ${
                      mobileActiveTab === 'men'
                        ? 'border-b-2 border-[#D4AF37] text-[#D4AF37] bg-[#060608]'
                        : 'text-[#F7F4EE]/60 hover:text-[#F7F4EE]'
                    }`}
                  >
                    Men&apos;s Suiting
                  </button>
                </div>

                <div className="p-3 space-y-3 bg-[#060608]">
                  {mobileActiveTab === 'women' ? (
                    <>
                      <div className="border border-white/10 bg-[#0E0E13]">
                        <button
                          type="button"
                          onClick={() =>
                            setMobileAccordion((p) => ({
                              ...p,
                              womenEmbroidered: !p.womenEmbroidered,
                            }))
                          }
                          className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 bg-[#121216] text-xs font-semibold tracking-wider uppercase text-[#F7F4EE] text-left"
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
                                className="min-h-[38px] px-2 py-1.5 text-left hover:text-[#D4AF37] leading-snug"
                              >
                                {b}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="border border-white/10 bg-[#0E0E13]">
                        <button
                          type="button"
                          onClick={() =>
                            setMobileAccordion((p) => ({ ...p, womenPrinted: !p.womenPrinted }))
                          }
                          className="w-full min-h-[44px] flex items-center justify-between gap-2 px-3 py-2.5 bg-[#121216] text-xs font-semibold tracking-wider uppercase text-[#F7F4EE] text-left"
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
                                className="min-h-[38px] px-2 py-1.5 text-left hover:text-[#D4AF37] leading-snug"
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
                        className="w-full min-h-[44px] py-2.5 px-3 bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] text-xs font-semibold uppercase tracking-wider text-[#F7F4EE] flex items-center justify-between gap-2"
                      >
                        <span>All Women&apos;s Fabrics</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                      </button>
                    </>
                  ) : (
                    <>
                      <div className="border border-white/10 bg-[#0E0E13]">
                        <div className="px-3 py-2.5 bg-[#121216] text-xs font-semibold tracking-wider uppercase text-[#F7F4EE] border-b border-white/10">
                          Men&apos;s Signature Cuts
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
                              className="w-full min-h-[40px] px-1.5 py-1.5 text-left flex items-center justify-between gap-2 hover:text-[#D4AF37] border-b border-white/5 last:border-0"
                            >
                              <span>{f} Suiting</span>
                              <span className="text-[10px] text-[#F7F4EE]/50 shrink-0">4.5m Cut</span>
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
                        className="w-full min-h-[44px] py-2.5 px-3 bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] text-xs font-semibold uppercase tracking-wider text-[#F7F4EE] flex items-center justify-between gap-2"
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
                  className="w-full min-h-[44px] py-2.5 px-3 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] flex items-center justify-center gap-2 font-bold uppercase tracking-wider text-[11px] transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span>WhatsApp Concierge (0334-6565636)</span>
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
                  <span>Saved Wishlist ({wishlist.length})</span>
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
                  <span>Track Existing Order</span>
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
                  <span>Store Management Portal</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </header>
  );
};
