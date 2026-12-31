import React, { useState } from 'react';
import {
  MapPin,
  Navigation,
  Phone,
  MessageCircle,
  Clock,
  Car,
  Compass,
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Share2,
  Building,
  Sparkles,
} from 'lucide-react';
import { APIProvider, Map as GoogleMap, AdvancedMarker, Pin } from '@vis.gl/react-google-maps';
import { useNavigation } from '../context/NavigationContext';
import { useShop } from '../context/ShopContext';
import { Breadcrumbs } from '../components/Breadcrumbs';
import { MapsGroundingAssistant } from '../components/MapsGroundingAssistant';

export const LocationPage: React.FC = () => {
  const { navigateTo, setIsMapAgentOpen } = useNavigation();
  const { showToast } = useShop();
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const storeWhatsApp = '0334-6565636';
  const storePhone = '0334-6565636';
  const storePhoneClean = '03346565636';
  const founderName = 'Haji Sh. Niaz Ahmed';
  const managementTitle = 'Sons of Haji Niaz Ahmed';
  const proprietorPhone = '0334-6565636';

  const whatsappUrl = 'https://wa.me/923346565636?text=Hello%20Niaz%20Cloth%20House%2C%20I%20am%20inquiring%20about%20unstitched%20fabrics.';
  const googleMapsDirectionsUrl = 'https://www.google.com/maps/dir/?api=1&destination=Shop+166-C+Paris+Bazaar,+Moti+Bazar,+Committee+Chowk,+Rawalpindi';
  const googleMapsViewUrl = 'https://maps.google.com/?q=Shop+166-C+Paris+Bazaar,+Moti+Bazar,+Committee+Chowk,+Rawalpindi';

  const fullAddress = 'Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000';
  const coordinates = '33.6062° N, 73.0645° E';
  const storeLatLng = { lat: 33.6062, lng: 73.0645 };
  const mapsApiKey = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_MAPS_API_KEY || '';

  const handleCopy = (text: string, label: string) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedField(label);
      showToast(`${label} copied to clipboard`);
      setTimeout(() => setCopiedField(null), 2500);
    }
  };

  const handleShare = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      showToast('Store location link copied to clipboard');
    }
  };

  const breadcrumbItems = [
    { name: 'Home', path: '/', page: 'home' as const },
    { name: 'Store Location & Timings', path: '/location' },
  ];

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] min-h-screen pb-20">
      <div className="border-b border-white/10 bg-[#0B0B0F]">
        <Breadcrumbs items={breadcrumbItems} />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 space-y-10">
        {/* Header */}
        <div className="border-b border-white/10 pb-7">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
            <div>
              <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4AF37] mb-2">
                <MapPin className="w-3.5 h-3.5" />
                <span>Historic Paris Bazaar · Rawalpindi · Est. 1970</span>
              </div>
              <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-semibold text-[#F7F4EE] tracking-tight">
                Visit Niaz Cloth House
              </h1>
              <p className="text-xs sm:text-sm text-[#B8B0A2] font-sans mt-2 max-w-2xl leading-relaxed">
                Step inside our flagship cloth house founded in 1970 by Haji Sh. Niaz Ahmed. Inspect authentic Chinese Boski bolts, Wash and Wear Suiting, and Ladies, Gents &amp; Children cloth variety in person at Shop # 166-C.
              </p>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => setIsMapAgentOpen(true)}
                className="px-4 py-2.5 bg-[#0E0E13] hover:bg-[#1C1C24] text-[#F7F4EE] border border-[#D4AF37]/40 hover:border-[#D4AF37] text-xs font-semibold uppercase tracking-[0.12em] flex items-center gap-1.5 transition-colors"
              >
                <Compass className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Live Route &amp; Places Agent</span>
              </button>

              <button
                type="button"
                onClick={handleShare}
                className="px-3.5 py-2.5 bg-[#0E0E13] border border-white/15 hover:border-[#D4AF37] text-xs font-semibold text-[#F7F4EE] flex items-center gap-1.5 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Share Location</span>
              </button>

              <a
                href={googleMapsDirectionsUrl}
                target="_blank"
                rel="noreferrer"
                className="px-4 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.12em] flex items-center gap-1.5 transition-colors"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Get Directions</span>
              </a>
            </div>
          </div>
        </div>

        {/* Store Identity Box */}
        <div className="bg-[#0B0B0F] border border-[#D4AF37]/30 p-6 sm:p-8">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-6 border-b border-white/10">
            <div className="space-y-1.5">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-[11px] uppercase tracking-[0.2em] font-semibold text-[#D4AF37]">
                  Verified Shop Identity · Established 1970
                </span>
                <span className="bg-emerald-500/15 text-emerald-300 text-[10px] font-semibold uppercase tracking-[0.12em] px-2 py-0.5 border border-emerald-500/30">
                  Verified Store Details
                </span>
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[#F7F4EE]">
                Niaz Cloth House
              </h2>
              <p className="text-sm font-serif italic text-[#C8C0B2]">
                &ldquo;Dress To Impress&rdquo; — Ladies, Gents &amp; Children Cloth Variety
              </p>
            </div>

            <div className="p-4 bg-[#0E0E13] border border-[#D4AF37]/30 text-right space-y-1 shrink-0">
              <span className="text-[10px] uppercase tracking-[0.14em] font-semibold text-[#8C8478] block font-sans">
                Primary Rawalpindi Branch
              </span>
              <p className="font-serif text-base font-semibold text-[#F7F4EE]">
                Shop # 166-C Paris Bazaar
              </p>
              <p className="text-xs font-mono font-semibold text-[#D4AF37]">
                Call / WhatsApp: 0334-6565636
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-6 text-xs">
            <div className="bg-[#0E0E13] p-4 border border-white/10 space-y-1">
              <span className="text-[10px] uppercase tracking-[0.14em] text-[#8C8478] font-semibold block">
                Founder Legacy
              </span>
              <p className="font-semibold text-sm text-[#F7F4EE]">{founderName}</p>
              <p className="text-[11px] text-[#E8D5A7] font-medium">
                Managed by His Sons (Name Unchanged)
              </p>
              <a href="tel:03346565636" className="text-xs font-mono font-semibold text-[#F7F4EE] hover:text-[#D4AF37] hover:underline flex items-center gap-1 pt-0.5">
                <Phone className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>0334-6565636</span>
              </a>
            </div>

            <div className="bg-[#0E0E13] p-4 border border-white/10 space-y-1">
              <span className="text-[10px] uppercase tracking-[0.14em] text-[#8C8478] font-semibold block">
                Direct WhatsApp Support
              </span>
              <p className="font-semibold text-sm text-[#F7F4EE]">Instant Video &amp; Cuts</p>
              <a href="https://wa.me/923346565636" target="_blank" rel="noreferrer" className="text-xs font-mono font-semibold text-[#25D366] hover:underline flex items-center gap-1 pt-0.5">
                <MessageCircle className="w-3.5 h-3.5" />
                <span>0334-6565636</span>
              </a>
            </div>

            <div className="bg-[#0E0E13] p-4 border border-white/10 space-y-1">
              <span className="text-[10px] uppercase tracking-[0.14em] text-[#8C8478] font-semibold block">
                Shop Timings
              </span>
              <p className="font-semibold text-sm text-[#F7F4EE]">All 7 Days</p>
              <p className="text-xs font-medium text-[#C8C0B2] flex items-center gap-1 pt-0.5">
                <Clock className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Monday to Sunday 10am-9pm</span>
              </p>
            </div>

            <div className="bg-[#0E0E13] p-4 border border-white/10 space-y-1">
              <span className="text-[10px] uppercase tracking-[0.14em] text-[#8C8478] font-semibold block">
                Fabrics In Stock
              </span>
              <p className="font-semibold text-sm text-[#F7F4EE]">All 3 Departments</p>
              <p className="text-[11px] text-[#B8B0A2] leading-normal">
                Ladies, Gents &amp; Children: Pure Silk Boski, Wash and Wear &amp; Karandi.
              </p>
            </div>
          </div>
        </div>

        {/* Main Grid: Google Map Left / Info Cards Right */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Interactive Map & Live Navigation (7 cols) */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-[#0E0E13] border border-white/10 p-2 relative overflow-hidden">
              <div className="w-full h-[320px] sm:h-[380px] bg-[#14141A] relative overflow-hidden">
                {mapsApiKey ? (
                  <APIProvider apiKey={mapsApiKey} language="en" region="PK">
                    <GoogleMap
                      defaultCenter={storeLatLng}
                      defaultZoom={16}
                      mapId="DEMO_MAP_ID"
                      internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                      gestureHandling="cooperative"
                      disableDefaultUI={false}
                      style={{ width: '100%', height: '100%' }}
                    >
                      <AdvancedMarker position={storeLatLng} title="Niaz Cloth House — Shop # 166-C Paris Bazaar">
                        <Pin background="#060608" borderColor="#D4AF37" glyphColor="#D4AF37" scale={1.15} />
                      </AdvancedMarker>
                    </GoogleMap>
                  </APIProvider>
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0B0B0F] gap-3">
                    <MapPin className="w-8 h-8 text-[#D4AF37]" />
                    <p className="text-sm font-serif font-semibold text-[#F7F4EE]">
                      Niaz Cloth House · Shop # 166-C Paris Bazaar
                    </p>
                    <p className="text-xs text-[#B8B0A2] max-w-sm">
                      Moti Bazar, Committee Chowk, Rawalpindi ({coordinates})
                    </p>
                    <a
                      href={googleMapsDirectionsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.14em]"
                    >
                      Open in Google Maps
                    </a>
                  </div>
                )}

                {/* Solid Floating Map Label Badge */}
                <div className="absolute top-3 left-3 bg-[#0B0B0F] text-[#F7F4EE] p-2.5 border border-[#D4AF37]/50 max-w-xs pointer-events-none">
                  <div className="text-[10px] uppercase tracking-[0.16em] font-semibold text-[#D4AF37]">
                    Flagship Shop # 166-C
                  </div>
                  <div className="font-serif text-xs font-semibold truncate">
                    Niaz Cloth House Since 1970
                  </div>
                  <div className="text-[10px] text-[#B8B0A2]">
                    Paris Bazaar, Moti Bazar, Committee Chowk
                  </div>
                </div>
              </div>

              <div className="px-3 pt-2 text-[10px] text-[#8C8478] font-sans">
                Interactive map powered by Google Maps Platform. Subject to the Google Maps End User Terms and Privacy Policy.
              </div>

              <div className="p-3 bg-[#0B0B0F] border-t border-white/10 mt-2 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-[#B8B0A2]">
                  <Compass className="w-4 h-4 text-[#D4AF37]" />
                  <span>GPS: <strong className="font-mono text-[#F7F4EE]">{coordinates}</strong></span>
                  <button
                    onClick={() => handleCopy(coordinates, 'GPS Coordinates')}
                    className="p-1 text-[#D4AF37] hover:text-[#E5C158]"
                    title="Copy coordinates"
                  >
                    {copiedField === 'GPS Coordinates' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                <a
                  href={googleMapsViewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#D4AF37] hover:text-[#E5C158] hover:underline"
                >
                  <span>Open in Google Maps App</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>

            {/* Quick Actions Panel */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <a
                href={googleMapsDirectionsUrl}
                target="_blank"
                rel="noreferrer"
                className="p-4 bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] transition-colors flex flex-col justify-between"
              >
                <div className="flex items-center justify-between text-[#D4AF37] mb-2">
                  <Navigation className="w-4 h-4" />
                  <span className="text-[10px] uppercase tracking-[0.14em] font-semibold">Turn-by-Turn</span>
                </div>
                <div>
                  <h4 className="font-serif text-sm font-semibold text-[#F7F4EE]">Google Maps</h4>
                  <p className="text-[11px] text-[#B8B0A2] mt-0.5">Live routing to Shop # 166-C</p>
                </div>
              </a>

              <a
                href={`tel:${proprietorPhone}`}
                className="p-4 bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] transition-colors flex flex-col justify-between"
              >
                <div className="flex items-center justify-between text-[#D4AF37] mb-2">
                  <Phone className="w-4 h-4" />
                  <span className="text-[10px] uppercase tracking-[0.14em] font-semibold">Management Desk</span>
                </div>
                <div>
                  <h4 className="font-serif text-sm font-semibold text-[#F7F4EE]">{proprietorPhone}</h4>
                  <p className="text-[11px] text-[#B8B0A2] mt-0.5">{managementTitle}</p>
                </div>
              </a>

              <a
                href={whatsappUrl}
                target="_blank"
                rel="noreferrer"
                className="p-4 bg-[#0E0E13] border border-white/10 hover:border-[#25D366] transition-colors flex flex-col justify-between"
              >
                <div className="flex items-center justify-between text-[#25D366] mb-2">
                  <MessageCircle className="w-4 h-4" />
                  <span className="text-[10px] uppercase tracking-[0.14em] font-semibold">WhatsApp Desk</span>
                </div>
                <div>
                  <h4 className="font-serif text-sm font-semibold text-[#F7F4EE]">{storeWhatsApp}</h4>
                  <p className="text-[11px] text-[#B8B0A2] mt-0.5">Instant fabric photos &amp; orders</p>
                </div>
              </a>
            </div>

            {/* Landmark Arrival Instructions */}
            <div className="bg-[#0E0E13] border border-white/10 p-6 space-y-4">
              <h3 className="font-serif text-lg font-semibold text-[#F7F4EE] flex items-center gap-2">
                <Car className="w-4 h-4 text-[#D4AF37]" />
                <span>How to Reach Shop # 166-C (Landmark Guide)</span>
              </h3>

              <div className="space-y-3 text-xs text-[#B8B0A2]">
                <div className="p-3.5 bg-[#121216] border border-white/10">
                  <strong className="text-[#D4AF37] block font-semibold mb-0.5">
                    1. By Metro Bus Transit:
                  </strong>
                  <p className="leading-relaxed">
                    Disembark at <strong className="text-[#F7F4EE]">Committee Chowk Metro Station</strong>. Walk towards Moti Bazar gate (5 minutes). Enter Paris Bazaar textile lane — <strong className="text-[#F7F4EE]">Shop # 166-C</strong> is situated centrally with prominent heritage Urdu signboards.
                  </p>
                </div>

                <div className="p-3.5 bg-[#121216] border border-white/10">
                  <strong className="text-[#D4AF37] block font-semibold mb-0.5">
                    2. By Car, Uber, or Yango:
                  </strong>
                  <p className="leading-relaxed">
                    Set drop-off at <strong className="text-[#F7F4EE]">Liaquat Road / Committee Chowk Entrance</strong> or <strong className="text-[#F7F4EE]">Moti Bazar Chowk</strong>. Valet/public vehicle parking is accessible adjacent to Committee Chowk Plaza.
                  </p>
                </div>

                <div className="p-3.5 bg-[#121216] border border-white/10">
                  <strong className="text-[#D4AF37] block font-semibold mb-0.5">
                    3. Landmark Recognition:
                  </strong>
                  <p className="leading-relaxed">
                    Ask any Paris Bazaar shopkeeper for <em>&ldquo;Haji Sh. Niaz Ahmed Cloth House (Dukaan No. 166-C)&rdquo;</em>. Our establishment has been operating at this exact location since 1970.
                  </p>
                </div>
              </div>
            </div>

            {/* Live Google Maps Grounding Assistant */}
            <MapsGroundingAssistant />
          </div>

          {/* Right Column: Contact, Payments, Timings (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="bg-[#0E0E13] border border-white/10 p-6 space-y-5">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-[#F7F4EE]">
                    Store Address &amp; Details
                  </h3>
                  <p className="text-[11px] text-[#D4AF37] font-sans font-medium">
                    Central Wholesale &amp; Retail Bazaar
                  </p>
                </div>
                <Building className="w-5 h-5 text-[#D4AF37]" />
              </div>

              <div className="space-y-1.5 text-xs">
                <span className="text-[#8C8478] block font-semibold uppercase tracking-[0.14em] text-[10px]">
                  Physical Store Address
                </span>
                <p className="font-serif text-sm font-semibold text-[#F7F4EE] leading-snug">
                  {fullAddress}
                </p>
                <button
                  onClick={() => handleCopy(fullAddress, 'Address')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D4AF37] hover:underline pt-1"
                >
                  {copiedField === 'Address' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedField === 'Address' ? 'Address Copied!' : 'Copy Address for Driver'}</span>
                </button>
              </div>

              <div className="pt-4 border-t border-white/10 space-y-2">
                <span className="text-[#8C8478] block font-semibold uppercase tracking-[0.14em] text-[10px]">
                  Direct Shop Hotline / WhatsApp
                </span>
                <div className="flex items-center justify-between p-3.5 bg-[#121216] border border-white/10">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-[#25D366]/15 border border-[#25D366]/30 flex items-center justify-center text-[#25D366]">
                      <Phone className="w-4 h-4" />
                    </div>
                    <div>
                      <span className="font-mono text-base font-bold text-[#F7F4EE] block">
                        {storePhone}
                      </span>
                      <span className="text-[10px] text-[#25D366] font-semibold block">
                        Call · WhatsApp · EasyPaisa · JazzCash
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => handleCopy(storePhoneClean, 'Phone Number')}
                    className="p-2 hover:bg-[#1C1C24] text-[#D4AF37] transition-colors"
                    title="Copy phone number"
                  >
                    {copiedField === 'Phone Number' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold uppercase tracking-[0.14em] text-[#F7F4EE] text-[10px]">
                    Verified Payment Gateways
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-300 bg-emerald-500/15 px-2 py-0.5 border border-emerald-500/30">
                    <ShieldCheck className="w-3 h-3 shrink-0" />
                    Verified Merchant
                  </span>
                </div>

                <div className="p-3.5 bg-[#121216] border border-white/10 space-y-2 text-xs">
                  <div className="flex flex-wrap justify-between items-center gap-2 pb-1.5 border-b border-white/10">
                    <span className="font-semibold text-[#F7F4EE]">EasyPaisa Account:</span>
                    <strong className="font-mono text-[#D4AF37]">{storePhone}</strong>
                  </div>
                  <div className="flex flex-wrap justify-between items-center gap-2 pb-1.5 border-b border-white/10">
                    <span className="font-semibold text-[#F7F4EE]">JazzCash Account:</span>
                    <strong className="font-mono text-[#D4AF37]">{storePhone}</strong>
                  </div>
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="text-[#B8B0A2]">Account Title:</span>
                    <span className="font-medium text-[#F7F4EE] break-words">Muhammad Niaz / Niaz Cloth House</span>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-white/10 space-y-2">
                <span className="text-[#8C8478] block font-semibold uppercase tracking-[0.14em] text-[10px]">
                  Store Visiting Hours
                </span>
                <div className="space-y-1.5 text-xs text-[#F7F4EE]">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="text-[#B8B0A2]">Store Timings:</span>
                    <strong className="font-semibold text-[#D4AF37]">Monday to Sunday 10am-9pm</strong>
                  </div>
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="text-[#B8B0A2]">Friday Jummah Break:</span>
                    <span className="font-medium text-[#F7F4EE]">1:00 PM – 2:30 PM</span>
                  </div>
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <span className="text-[#B8B0A2]">Website Orders:</span>
                    <span className="font-medium text-[#F7F4EE]">Dispatch cutoff at 9:00 PM</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-[#0B0B0F] border border-[#D4AF37]/30 p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-[#D4AF37] font-semibold text-xs uppercase tracking-[0.1em]">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span>What Awaits You at Paris Bazaar</span>
              </div>
              <ul className="space-y-1.5 text-[#C8C0B2] list-disc list-inside leading-relaxed">
                <li>Touch and drape all 8, 10, and 6-pound pure Chinese Boski bolts.</li>
                <li>Feel the weight and premium hand of authentic Boski silk and Wash and Wear bolts.</li>
                <li>Custom unstitched cuts tailored to individual height and width preferences.</li>
                <li>Complimentary traditional Kahwa &amp; cold refreshment for visiting families.</li>
              </ul>
            </div>

            <div className="bg-[#0E0E13] border border-white/10 p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
                <strong className="font-serif text-sm font-semibold text-[#F7F4EE]">Registered Business Identity</strong>
                <span className="text-[10px] font-mono font-semibold text-emerald-300 bg-emerald-500/15 px-2 py-0.5 border border-emerald-500/30 shrink-0">
                  Est. 1970
                </span>
              </div>
              <div className="space-y-1.5 text-[11px] text-[#B8B0A2]">
                <p><strong className="text-[#F7F4EE]">Legal Trade Name:</strong> Niaz Cloth House</p>
                <p><strong className="text-[#F7F4EE]">Founding Legacy:</strong> Haji Sh. Niaz Ahmed · Stewarded by His Sons (Name Unchanged)</p>
                <p><strong className="text-[#F7F4EE]">Registered Address:</strong> Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000</p>
                <p><strong className="text-[#F7F4EE]">Contact Desk:</strong> 0334-6565636 · info@niazcloth.ai.studio</p>
              </div>
              <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <button
                  onClick={() => navigateTo('privacy')}
                  className="text-[#D4AF37] hover:underline font-semibold"
                >
                  DPDP Privacy Policy
                </button>
                <button
                  onClick={() => navigateTo('terms')}
                  className="text-[#D4AF37] hover:underline font-semibold"
                >
                  Terms &amp; Conditions
                </button>
                <button
                  onClick={() => navigateTo('refund')}
                  className="text-[#D4AF37] hover:underline font-semibold"
                >
                  Order &amp; Dispatch Policy
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
