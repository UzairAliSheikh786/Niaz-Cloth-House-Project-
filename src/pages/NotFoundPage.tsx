import React, { useState } from 'react';
import { Compass, Home, Search, ArrowRight, ShieldCheck, Sparkles, MapPin } from 'lucide-react';
import { useNavigation } from '../context/NavigationContext';

export const NotFoundPage: React.FC = () => {
  const { navigateTo } = useNavigation();
  const [searchQuery, setSearchQuery] = useState('');

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigateTo('shop', { search: searchQuery.trim() });
    }
  };

  return (
    <div className="w-full bg-[#060608] text-[#F7F4EE] min-h-[75vh] flex items-center justify-center py-16 px-4 sm:px-6 lg:px-8">
      <div className="max-w-2xl w-full text-center space-y-8 animate-in fade-in zoom-in-95 duration-200">
        {/* Heritage Monogram Crest Badge */}
        <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-[#0E0E13] border border-[#D4AF37]/40 shadow-md relative">
          <div className="w-16 h-16 rounded-full bg-[#14141A] text-[#D4AF37] flex flex-col items-center justify-center">
            <span className="font-serif font-bold text-xs tracking-widest">NCH</span>
            <span className="text-[9px] font-sans text-[#B8B0A2]">1970</span>
          </div>
          <span className="absolute -bottom-1 px-2 py-0.5 bg-[#D4AF37] text-[#060608] text-[10px] font-mono font-bold">
            ERROR 404
          </span>
        </div>

        {/* Heading */}
        <div className="space-y-3">
          <span className="text-xs font-sans uppercase tracking-[0.25em] text-[#D4AF37] font-semibold block">
            Page Not Found (404)
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold text-[#F7F4EE] tracking-tight">
            This Page or Fabric Is Not Available
          </h1>
          <p className="text-xs sm:text-sm text-[#B8B0A2] max-w-lg mx-auto leading-relaxed">
            The fabric suit or page link you are looking for may have moved or been updated. You can search our collection below or return to our homepage.
          </p>
        </div>

        {/* Quick Search */}
        <form onSubmit={handleSearchSubmit} className="max-w-md mx-auto flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 absolute left-3 top-3 text-[#8C8478]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Boski silk, Wash and Wear, Karandi..."
              className="w-full text-xs py-2.5 pl-9 pr-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37] shadow-2xs"
            />
          </div>
          <button
            type="submit"
            className="py-2.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold tracking-wider uppercase transition-colors shrink-0"
          >
            Find
          </button>
        </form>

        {/* Quick Destination Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 text-left">
          <button
            onClick={() => navigateTo('home')}
            className="p-4 bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] transition-all group block shadow-2xs"
          >
            <div className="flex items-center justify-between text-[#D4AF37] mb-1.5">
              <Home className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
            <strong className="block text-xs font-semibold text-[#F7F4EE]">Return to Home</strong>
            <span className="text-[11px] text-[#8C8478] block mt-0.5">Explore our flagship store overview</span>
          </button>

          <button
            onClick={() => navigateTo('men-summer')}
            className="p-4 bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] transition-all group block shadow-2xs"
          >
            <div className="flex items-center justify-between text-[#D4AF37] mb-1.5">
              <Sparkles className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
            <strong className="block text-xs font-semibold text-[#F7F4EE]">Men's Pure Boski</strong>
            <span className="text-[11px] text-[#8C8478] block mt-0.5">6lb, 8lb & 10lb Chinese silk bolts</span>
          </button>

          <button
            onClick={() => navigateTo('location')}
            className="p-4 bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] transition-all group block shadow-2xs"
          >
            <div className="flex items-center justify-between text-[#D4AF37] mb-1.5">
              <MapPin className="w-4 h-4" />
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </div>
            <strong className="block text-xs font-semibold text-[#F7F4EE]">Paris Bazaar Store</strong>
            <span className="text-[11px] text-[#8C8478] block mt-0.5">Shop # 166-C Rawalpindi timings &amp; map</span>
          </button>
        </div>

        {/* Support Hotline */}
        <p className="text-[11px] text-[#8C8478]">
          Need assistance finding a specific fabric cut? Contact our customer desk at <strong className="font-mono text-[#D4AF37]">0334-6565636</strong>.
        </p>
      </div>
    </div>
  );
};
