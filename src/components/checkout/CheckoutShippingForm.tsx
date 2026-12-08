import React from 'react';
import { Globe, MapPin, Phone, ShieldCheck, Truck, User } from 'lucide-react';
import { useNavigation } from '../../context/NavigationContext';
import type { CustomerDetails } from '../../types';

export const MAJOR_PAKISTANI_CITIES = [
  'Rawalpindi',
  'Islamabad',
  'Lahore',
  'Karachi',
  'Faisalabad',
  'Multan',
  'Peshawar',
  'Sialkot',
  'Gujranwala',
  'Quetta',
  'Hyderabad',
  'Bahawalpur',
  'Sargodha',
  'Abbottabad',
  'Gujrat',
  'Mirpur (AJK)',
  'Wah Cantt',
  'Attock',
  'Other City',
];

export const INTERNATIONAL_COUNTRIES = [
  'United Kingdom (UK)',
  'United States (USA)',
  'United Arab Emirates (UAE)',
  'Saudi Arabia (KSA)',
  'Canada',
  'Australia',
  'Qatar',
  'Oman',
  'Bahrain',
  'Germany',
  'Other International Country',
];

interface CheckoutShippingFormProps {
  destinationType: 'domestic' | 'international';
  onDestinationChange: (type: 'domestic' | 'international') => void;
  formData: CustomerDetails;
  onChange: (updater: (prev: CustomerDetails) => CustomerDetails) => void;
  consentAgreed: boolean;
  onConsentChange: (agreed: boolean) => void;
}

export const CheckoutShippingForm: React.FC<CheckoutShippingFormProps> = ({
  destinationType,
  onDestinationChange,
  formData,
  onChange,
  consentAgreed,
  onConsentChange,
}) => {
  const { navigateTo } = useNavigation();

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <h3 className="font-serif text-base font-bold text-[#F7F4EE] flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#D4AF37]" />
          <span>1. Delivery Destination &amp; Contact</span>
        </h3>
      </div>

      {/* Domestic vs International Switcher */}
      <div className="grid grid-cols-2 gap-2 text-xs">
        <button
          type="button"
          onClick={() => onDestinationChange('domestic')}
          className={`p-3 border text-left transition-all ${
            destinationType === 'domestic'
              ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37]'
              : 'bg-[#121216] text-[#F7F4EE] border-white/15 hover:border-[#D4AF37]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-bold">
            <Truck className={`w-3.5 h-3.5 ${destinationType === 'domestic' ? 'text-[#060608]' : 'text-[#D4AF37]'}`} />
            <span>Pakistan Nationwide</span>
          </div>
          <p className={`text-[11px] mt-1 ${destinationType === 'domestic' ? 'text-[#060608]/80 font-medium' : 'text-[#B8B0A2]'}`}>
            Cash on Delivery, Wallets &amp; Bank
          </p>
        </button>

        <button
          type="button"
          onClick={() => onDestinationChange('international')}
          className={`p-3 border text-left transition-all ${
            destinationType === 'international'
              ? 'bg-[#D4AF37] text-[#060608] border-[#D4AF37]'
              : 'bg-[#121216] text-[#F7F4EE] border-white/15 hover:border-[#D4AF37]'
          }`}
        >
          <div className="flex items-center gap-1.5 font-bold">
            <Globe className={`w-3.5 h-3.5 ${destinationType === 'international' ? 'text-[#060608]' : 'text-[#D4AF37]'}`} />
            <span>International DHL / Skynet</span>
          </div>
          <p className={`text-[11px] mt-1 ${destinationType === 'international' ? 'text-[#060608]/80 font-medium' : 'text-[#B8B0A2]'}`}>
            UK, USA, UAE, KSA, Canada, EU
          </p>
        </button>
      </div>

      {/* Customer Identity & Contact */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div>
          <label className="block font-semibold text-[#F7F4EE] mb-1">Full Name *</label>
          <div className="relative">
            <User className="w-3.5 h-3.5 text-[#8C8478] absolute left-3 top-2.5" />
            <input
              type="text"
              required
              minLength={2}
              value={formData.fullName}
              onChange={(e) => onChange((p) => ({ ...p, fullName: e.target.value }))}
              placeholder="e.g. Tariq Mehmood"
              className="w-full py-2 pl-9 pr-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>

        <div>
          <label className="block font-semibold text-[#F7F4EE] mb-1">Mobile / Phone Number *</label>
          <div className="relative">
            <Phone className="w-3.5 h-3.5 text-[#8C8478] absolute left-3 top-2.5" />
            <input
              type="tel"
              required
              value={formData.phone}
              onChange={(e) => onChange((p) => ({ ...p, phone: e.target.value }))}
              placeholder={destinationType === 'domestic' ? '03XX-XXXXXXX' : '+44 7XXX XXXXXX'}
              className="w-full py-2 pl-9 pr-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div>
          <label className="block font-semibold text-[#F7F4EE] mb-1">WhatsApp Number (for dispatch tracking)</label>
          <input
            type="tel"
            value={formData.whatsapp || ''}
            onChange={(e) => onChange((p) => ({ ...p, whatsapp: e.target.value }))}
            placeholder="Same as mobile if blank"
            className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>

        <div>
          <label className="block font-semibold text-[#F7F4EE] mb-1">Email (optional)</label>
          <input
            type="email"
            value={formData.email || ''}
            onChange={(e) => onChange((p) => ({ ...p, email: e.target.value }))}
            placeholder="you@example.com"
            className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
      </div>

      {destinationType === 'domestic' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-[#F7F4EE] mb-1">City in Pakistan *</label>
            <select
              value={formData.city}
              onChange={(e) => onChange((p) => ({ ...p, city: e.target.value, country: 'Pakistan', isInternational: false }))}
              className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            >
              {MAJOR_PAKISTANI_CITIES.map((city) => (
                <option key={city} value={city} className="bg-[#14141A] text-[#F7F4EE]">
                  {city}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-[#F7F4EE] mb-1">Province / Region</label>
            <input
              type="text"
              value={formData.province || 'Punjab'}
              onChange={(e) => onChange((p) => ({ ...p, province: e.target.value }))}
              placeholder="Punjab, Sindh, KPK, Balochistan, AJK"
              className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold text-[#F7F4EE] mb-1">Country *</label>
            <select
              value={formData.country || 'United Kingdom (UK)'}
              onChange={(e) => onChange((p) => ({ ...p, country: e.target.value, isInternational: true }))}
              className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] focus:outline-none focus:border-[#D4AF37]"
            >
              {INTERNATIONAL_COUNTRIES.map((c) => (
                <option key={c} value={c} className="bg-[#14141A] text-[#F7F4EE]">
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[#F7F4EE] mb-1">City *</label>
            <input
              type="text"
              required
              value={formData.city}
              onChange={(e) => onChange((p) => ({ ...p, city: e.target.value }))}
              placeholder="London, Dubai, Toronto..."
              className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#F7F4EE] mb-1">Postal / ZIP Code *</label>
            <input
              type="text"
              required
              value={formData.postalCode || ''}
              onChange={(e) => onChange((p) => ({ ...p, postalCode: e.target.value }))}
              placeholder="Postal Code"
              className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
            />
          </div>
        </div>
      )}

      <div className="text-xs">
        <label className="block font-semibold text-[#F7F4EE] mb-1">Complete Delivery Address *</label>
        <textarea
          required
          minLength={5}
          rows={2}
          value={formData.address}
          onChange={(e) => onChange((p) => ({ ...p, address: e.target.value }))}
          placeholder="House / Street / Sector / Plaza / Nearby Landmark"
          className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
        />
      </div>

      <div className="text-xs">
        <label className="block font-semibold text-[#F7F4EE] mb-1">Cutting / Delivery Instructions (optional)</label>
        <input
          type="text"
          value={formData.notes || ''}
          onChange={(e) => onChange((p) => ({ ...p, notes: e.target.value }))}
          placeholder="e.g. Custom shirt/shalwar cut split notes, preferred delivery hours"
          className="w-full py-2 px-3 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
        />
      </div>

      {/* Consent */}
      <label className="flex items-start gap-2.5 p-3 bg-[#121216] border border-white/10 text-xs cursor-pointer">
        <input
          type="checkbox"
          checked={consentAgreed}
          onChange={(e) => onConsentChange(e.target.checked)}
          className="mt-0.5 accent-[#D4AF37]"
        />
        <span className="text-[#B8B0A2] leading-relaxed">
          <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37] inline mr-1" />
          I consent to Niaz Cloth House using my delivery details strictly to fulfill and track my order in accordance with the{' '}
          <button
            type="button"
            onClick={() => navigateTo('privacy')}
            className="text-[#F7F4EE] font-semibold underline hover:text-[#D4AF37]"
          >
            Privacy Policy
          </button>
          .
        </span>
      </label>
    </div>
  );
};
