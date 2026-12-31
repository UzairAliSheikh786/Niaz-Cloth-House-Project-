import React, { useState } from 'react';
import { MapPin, Navigation, Send, Sparkles, ExternalLink, Compass, AlertCircle, LocateFixed } from 'lucide-react';

interface MapsPlaceSource {
  url: string;
  title?: string;
  sourceType?: 'web' | 'place';
  reviewSnippets?: string[];
}

export const MapsGroundingAssistant: React.FC = () => {
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sources, setSources] = useState<MapsPlaceSource[]>([]);
  const [userCoords, setUserCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);

  const sampleQueries = [
    'How do I reach from Committee Chowk Metro station?',
    'Where can I park near Paris Bazaar, Rawalpindi?',
    'Landmarks near Shop # 166-C Moti Bazar Committee Chowk',
    'Route from Blue Area Islamabad to Paris Bazaar',
  ];

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setGeoStatus('Location unavailable in this browser.');
      return;
    }
    setGeoStatus('Locating...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setUserCoords({
          latitude: Number(pos.coords.latitude.toFixed(5)),
          longitude: Number(pos.coords.longitude.toFixed(5)),
        });
        setGeoStatus('Using your current location');
      },
      () => {
        setGeoStatus('Location permission declined');
      },
      { timeout: 8000 }
    );
  };

  const handleAskMaps = async (customPrompt?: string) => {
    const promptToSend = (customPrompt || query).trim();
    if (!promptToSend) return;

    setIsLoading(true);
    setResult(null);
    setErrorMsg(null);
    setSources([]);

    try {
      const response = await fetch('/api/gemini/maps-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: promptToSend,
          ...(userCoords ? { latitude: userCoords.latitude, longitude: userCoords.longitude } : {}),
        }),
      });

      if (response.status === 429) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }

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
      const parsedPlaces: MapsPlaceSource[] = Array.isArray(data.places) && data.places.length > 0
        ? data.places.filter((p: any) => p && typeof p.url === 'string')
        : Array.isArray(data.groundingMetadata?.groundingChunks)
        ? data.groundingMetadata.groundingChunks
            .filter((c: any) => c?.web?.uri)
            .map((c: any) => ({
              url: c.web.uri,
              title: c.web.title,
              reviewSnippets: c.web.reviewSnippets,
              sourceType: c.web.sourceType,
            }))
        : [];
      setSources(parsedPlaces);
    } catch {
      setErrorMsg('Network error reaching Google Maps AI service.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="bg-[#0E0E13] border border-white/10 p-5 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37]">
            <Compass className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-serif text-base font-semibold text-[#F7F4EE]">
                Live Google Maps Route &amp; Transit Guide
              </h3>
              <span className="px-2 py-0.5 bg-[#121216] text-[#D4AF37] text-[10px] font-mono font-semibold border border-[#D4AF37]/30">
                Gemini Helium · Maps Grounded
              </span>
            </div>
            <p className="text-xs text-[#B8B0A2] font-sans mt-0.5">
              Verified directions to Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleUseMyLocation}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[10px] font-semibold border border-white/15 bg-[#121216] hover:border-[#D4AF37] text-[#F7F4EE] transition-colors shrink-0"
        >
          <LocateFixed className={`w-3.5 h-3.5 ${userCoords ? 'text-emerald-300' : 'text-[#D4AF37]'}`} />
          <span>{geoStatus || 'Use My Location'}</span>
        </button>
      </div>

      <div className="space-y-1.5">
        <span className="text-[10px] uppercase font-semibold text-[#8C8478] tracking-[0.14em] block">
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
          className="flex-1 px-3.5 py-2.5 bg-[#121216] border border-white/15 text-xs text-[#F7F4EE] placeholder:text-[#8C8478] focus:border-[#D4AF37] focus:outline-none transition-colors"
        />
        <button
          type="submit"
          disabled={isLoading || !query.trim()}
          className="px-4 py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-xs font-bold uppercase tracking-[0.12em] transition-colors inline-flex items-center gap-1.5 shrink-0"
        >
          {isLoading ? <Sparkles className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          <span>{isLoading ? 'Routing...' : 'Ask Maps'}</span>
        </button>
      </form>

      {errorMsg && (
        <div role="alert" className="p-4 bg-red-500/15 border border-red-500/30 text-xs text-red-300 space-y-2">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <p className="text-[11px]">
            Static Address: Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi (GPS: 33.6062° N, 73.0645° E · 0334-6565636).
          </p>
        </div>
      )}

      {result && (
        <div className="p-4 bg-[#121216] border border-[#D4AF37]/30 space-y-3">
          <div className="flex items-center justify-between text-xs pb-1.5 border-b border-white/10">
            <span className="font-semibold text-[#F7F4EE] flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Grounded Google Maps Insights</span>
            </span>
            <span className="text-[10px] font-mono text-[#8C8478]">Google Maps</span>
          </div>

          <div className="text-xs text-[#F7F4EE] font-sans leading-relaxed whitespace-pre-line">
            {result}
          </div>

          {sources.length > 0 && (
            <div className="pt-2 border-t border-white/10 space-y-2">
              <span className="text-[10px] uppercase font-semibold text-[#D4AF37] tracking-[0.14em] block">
                Google Maps Places &amp; Sources:
              </span>
              <div className="flex flex-col gap-2 text-[11px]">
                {sources.map((src, i) => (
                  <div key={i} className="space-y-1">
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[#F7F4EE] hover:text-[#D4AF37] bg-[#0B0B0F] px-2.5 py-1 border border-white/15"
                    >
                      <Navigation className="w-3 h-3 text-[#D4AF37] shrink-0" />
                      <span>{src.title || 'Google Maps Location'}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                    {src.reviewSnippets && src.reviewSnippets.length > 0 && (
                      <p className="text-[10px] text-[#B8B0A2] italic pl-2 border-l border-[#D4AF37]/40">
                        &ldquo;{src.reviewSnippets[0]}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
