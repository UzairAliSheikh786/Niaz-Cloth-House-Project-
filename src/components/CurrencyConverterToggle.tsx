import React from 'react';
import { Globe, RefreshCw } from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { CurrencyCode } from '../utils/currency';

interface CurrencyConverterToggleProps {
  variant?: 'compact' | 'expanded';
  tone?: 'light' | 'dark';
  className?: string;
}

export const CurrencyConverterToggle: React.FC<CurrencyConverterToggleProps> = ({
  variant = 'compact',
  tone = 'dark',
  className = '',
}) => {
  const {
    currency,
    setCurrency,
    exchangeRatePkrPerUsd,
    exchangeRateSource,
    exchangeRateMarketDate,
    isRefreshingRate,
    refreshExchangeRate,
    showToast,
  } = useShop();

  const handleSelect = (next: CurrencyCode) => {
    if (next === currency) return;
    setCurrency(next);
    showToast(
      next === 'USD'
        ? `Prices converted to USD (Market rate: 1 USD = ₨ ${exchangeRatePkrPerUsd.toFixed(2)})`
        : 'Prices switched back to PKR (₨)'
    );
  };

  const rateCaption =
    exchangeRateSource === 'fallback'
      ? `Baseline rate: 1 USD = ₨ ${exchangeRatePkrPerUsd.toFixed(2)} PKR`
      : `Daily market rate (${exchangeRateMarketDate}): 1 USD = ₨ ${exchangeRatePkrPerUsd.toFixed(2)} PKR`;

  const isDark = tone === 'dark';

  if (variant === 'expanded') {
    return (
      <div className={`space-y-1.5 min-w-0 ${className}`}>
        <div className="flex items-center justify-between gap-2 flex-wrap min-w-0">
          <div
            className={`flex items-center gap-1.5 text-[11px] uppercase tracking-wider font-semibold ${
              isDark ? 'text-[#E8D5A7]' : 'text-[#59554F]'
            }`}
          >
            <Globe className={`w-3.5 h-3.5 shrink-0 ${isDark ? 'text-[#D4AF37]' : 'text-[#9A7B22]'}`} />
            <span>Display Currency</span>
          </div>

          <div
            role="group"
            aria-label="Currency selector"
            className={`inline-flex items-center p-0.5 shrink-0 border ${
              isDark ? 'bg-[#121216] border-white/15' : 'bg-[#EFEAE0] border-[#D9D1C3]'
            }`}
          >
            {(['PKR', 'USD'] as const).map((code) => {
              const active = currency === code;
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => handleSelect(code)}
                  aria-pressed={active}
                  className={`px-2.5 py-1 text-[11px] font-bold tracking-wider uppercase transition-colors ${
                    active
                      ? isDark
                        ? 'bg-[#D4AF37] text-[#060608]'
                        : 'bg-[#1F1F1F] text-[#F8F6F0]'
                      : isDark
                      ? 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                      : 'text-[#59554F] hover:text-[#1F1F1F]'
                  }`}
                >
                  {code === 'PKR' ? 'PKR ₨' : 'USD $'}
                </button>
              );
            })}
          </div>
        </div>
        <div
          className={`flex items-center justify-between gap-2 text-[10px] tabular-nums ${
            isDark ? 'text-[#8C8478]' : 'text-[#6B665D]'
          }`}
        >
          <span className="min-w-0 break-words">{rateCaption}</span>
          <button
            type="button"
            onClick={() => refreshExchangeRate(true)}
            disabled={isRefreshingRate}
            title="Sync latest market rate"
            className={`inline-flex items-center gap-1 shrink-0 disabled:opacity-50 ${
              isDark ? 'text-[#D4AF37] hover:text-[#E5C158]' : 'text-[#9A7B22] hover:text-[#1F1F1F]'
            }`}
          >
            <RefreshCw className={`w-3 h-3 ${isRefreshingRate ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label="Display currency toggle"
      title={`Switch display currency (Daily market rate: 1 USD = ₨ ${exchangeRatePkrPerUsd.toFixed(2)})`}
      className={`inline-flex items-center p-0.5 shrink-0 border ${
        isDark ? 'bg-[#121216] border-white/15' : 'bg-[#EFEAE0] border-[#D9D1C3]'
      } ${className}`}
    >
      {(['PKR', 'USD'] as const).map((code) => {
        const active = currency === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => handleSelect(code)}
            aria-pressed={active}
            className={`px-2 py-1 text-[10px] sm:text-[11px] font-bold tracking-wider uppercase transition-colors leading-none ${
              active
                ? isDark
                  ? 'bg-[#D4AF37] text-[#060608]'
                  : 'bg-[#1F1F1F] text-[#F8F6F0]'
                : isDark
                ? 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                : 'text-[#59554F] hover:text-[#1F1F1F]'
            }`}
          >
            {code === 'PKR' ? 'PKR' : 'USD'}
          </button>
        );
      })}
    </div>
  );
};
