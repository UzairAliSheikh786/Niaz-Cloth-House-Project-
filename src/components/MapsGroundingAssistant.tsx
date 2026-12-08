import React, { useState } from 'react';
import { MapPin, Navigation, Send, Sparkles, ExternalLink, Compass, AlertCircle } from 'lucide-react';

export const MapsGroundingAssistant: React.FC = () => {
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [groundingMetadata, setGroundingMetadata] = useState<any>(null);

  const sampleQueries = [
    'How do I reach from Committee Chowk Metro station?',
    'Where can I park near Paris Bazaar, Rawalpindi?',
    'Landmarks near Shop # 166-C Moti Bazar Committee Chowk',
    'Route from Blue Area Islamabad to Paris Bazaar',
  ];

  const handleAskMaps = async (customPrompt?: string) => {
    const promptToSend = (customPrompt || query).trim();
    if (!promptToSend) return;

    setIsLoading(true);
    setResult(null);
    setErrorMsg(null);
    setGroundingMetadata(null);

    try {
      const response = await fetch('/api/gemini/maps-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: promptToSend }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrorMsg(
          typeof data?.error === 'string'
            ? data.error
            : 'Live Google Maps AI guidance is currently unavailable.'
        );
        return;
      }

      setResult(data.text || '');
      setGroundingMetadata(data.groundingMetadata);
    } catch {
      setErrorMsg('Network error reaching Google Maps AI service.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-[#0E0E13] border border-white/10 p-5 sm:p-6 shadow-2xs space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37]">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-serif text-base font-bold text-[#F7F4EE]">
                Live Google Maps Route &amp; Transit Guide
              </h3>
              <span className="px-2 py-0.5 bg-[#121216] text-[#D4AF37] text-[10px] font-mono font-bold border border-[#D4AF37]/30">
                Gemini 4 Hydrogen · Maps
              </span>
            </div>
            <p className="text-xs text-[#B8B0A2] font-sans mt-0.5">
              Verified directions to Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi.
            </p>
          </div>
        </div>

        <span className="text-[10px] font-mono font-bold text-emerald-300 bg-emerald-500/15 px-2 py-1 border border-emerald-500/30 shrink-0">
          Open Mon–Sun 10am-9pm
        </span>
      </div>

      {/* Suggested Quick Inquiries */}
      <div className="space-y-1.5">
        <span className="text-[10px] uppercase font-bold text-[#8C8478] tracking-wider block">
          Popular Navigation Questions:
        </span>
        <div className="flex flex-wrap gap-1.5">
          {sampleQueries.map((q, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setQuery(q);
                handleAskMaps(q);
              }}
              className="text-[11px] px-2.5 py-1 bg-[#121216] border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] transition-colors text-left"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAskMaps();
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask about directions from Islamabad, metro routes, or parking..."
          className="flex-1 px-3.5 py-2.5 bg-[#14141A] border border-white/15 text-xs text-[#F7F4EE] placeholder:text-[#8C8478] focus:border-[#D4AF37] focus:outline-none transition-colors"
        />
        <button
          type="submit"
          disabled={isLoading || !query.trim()}
          className="px-4 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-xs font-bold uppercase tracking-wider transition-colors inline-flex items-center gap-1.5 shrink-0"
        >
          {isLoading ? <Sparkles className="w-4 h-4 animate-spin text-[#060608]" /> : <Send className="w-4 h-4 text-[#060608]" />}
          <span>{isLoading ? 'Routing...' : 'Ask Maps'}</span>
        </button>
      </form>

      {errorMsg && (
        <div role="alert" className="p-4 bg-red-500/15 border border-red-500/30 text-xs text-red-200 space-y-2">
          <div className="flex items-center gap-2 font-semibold text-red-300">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <p className="text-[11px] text-red-200/90">
            Static Address: Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi (GPS: 33.6062° N, 73.0645° E · 0334-6565636).
          </p>
        </div>
      )}

      {result && (
        <div className="p-4 bg-[#121216] border border-[#D4AF37]/40 space-y-3">
          <div className="flex items-center justify-between text-xs pb-1.5 border-b border-white/10">
            <span className="font-semibold text-[#F7F4EE] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Grounded Google Maps Insights</span>
            </span>
            <span className="text-[10px] font-mono text-[#8C8478]">Verified Location Data</span>
          </div>

          <div className="text-xs text-[#F7F4EE]/90 font-sans leading-relaxed whitespace-pre-line">
            {result}
          </div>

          {groundingMetadata?.groundingChunks && groundingMetadata.groundingChunks.length > 0 && (
            <div className="pt-2 border-t border-white/10 space-y-1">
              <span className="text-[10px] uppercase font-bold text-[#D4AF37] tracking-wider block">
                Google Maps Sources:
              </span>
              <div className="flex flex-wrap gap-2 text-[11px]">
                {groundingMetadata.groundingChunks.map((chunk: any, i: number) => {
                  const web = chunk.web;
                  if (!web) return null;
                  return (
                    <a
                      key={i}
                      href={web.uri || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#F7F4EE] hover:text-[#D4AF37] bg-[#14141A] px-2 py-0.5 border border-white/15"
                    >
                      <Navigation className="w-3 h-3 text-[#D4AF37]" />
                      <span>{web.title || 'Google Maps Location'}</span>
                      <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
