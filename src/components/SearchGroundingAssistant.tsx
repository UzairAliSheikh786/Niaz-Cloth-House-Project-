import React, { useState } from 'react';
import { Search, Sparkles, ExternalLink, Globe, BookOpen, ShieldCheck, AlertCircle } from 'lucide-react';

export const SearchGroundingAssistant: React.FC = () => {
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [groundingMetadata, setGroundingMetadata] = useState<any>(null);

  const sampleSearchQueries = [
    'What is the difference between 8-pound and 10-pound Chinese Boski?',
    'How to care for pure Chinese Boski silk vs Wash and Wear?',
    'How to verify weave density on Pakistani unstitched cotton?',
    'How to properly pre-shrink (Tarr-Karna) unstitched cotton Latha before stitching?',
  ];

  const handleAskSearch = async (customPrompt?: string) => {
    const promptToSend = (customPrompt || query).trim();
    if (!promptToSend) return;

    setIsLoading(true);
    setResult(null);
    setErrorMsg(null);
    setGroundingMetadata(null);

    try {
      const response = await fetch('/api/gemini/search-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: promptToSend }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setErrorMsg(
          typeof data?.error === 'string'
            ? data.error
            : 'Live Search Grounding service is currently unavailable.'
        );
        return;
      }

      setResult(data.text || '');
      const nextSources = Array.isArray(data.sources) && data.sources.length > 0
        ? data.sources.filter((s: any) => s && typeof s.url === 'string' && s.url)
        : Array.isArray(data.groundingMetadata?.groundingChunks)
        ? data.groundingMetadata.groundingChunks
            .filter((c: any) => c?.web?.uri)
            .map((c: any) => ({ url: c.web.uri, title: c.web.title }))
        : [];
      setGroundingMetadata({ sources: nextSources });
    } catch {
      setErrorMsg('Network error reaching textile research service.');
    } finally {
      setIsLoading(false);
    }
  };

  const sources: Array<{ url: string; title?: string }> = Array.isArray(groundingMetadata?.sources)
    ? groundingMetadata.sources
    : [];

  return (
    <div className="bg-[#0E0E13] border border-white/10 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-white/10">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37]">
            <Globe className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-serif text-sm font-semibold text-[#F7F4EE]">
                Live Fabric Intelligence &amp; Market Search
              </h3>
              <span className="px-2 py-0.5 bg-emerald-500/15 text-emerald-300 text-[9px] font-mono font-semibold border border-emerald-500/30">
                Google Search
              </span>
            </div>
            <p className="text-[11px] text-[#B8B0A2] font-sans mt-0.5">
              Real-time Pakistani textile care, Chinese Boski silk grades, and seasonal suiting research.
            </p>
          </div>
        </div>

        <span className="text-[10px] font-mono font-semibold text-[#D4AF37] bg-[#121216] px-2 py-0.5 border border-[#D4AF37]/30 shrink-0">
          Gemini Helium
        </span>
      </div>

      <div className="space-y-1.5">
        <span className="text-[10px] uppercase font-semibold text-[#8C8478] tracking-[0.14em] block">
          Frequent Fabric Research Queries:
        </span>
        <div className="flex flex-wrap gap-1.5">
          {sampleSearchQueries.map((q, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                setQuery(q);
                handleAskSearch(q);
              }}
              className="text-[10px] px-2 py-1 bg-[#121216] border border-white/15 hover:border-[#D4AF37] text-[#F7F4EE] transition-colors text-left"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAskSearch();
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Ask about silk weights, khaddar weaving, or textile care..."
          className="flex-1 px-3 py-2 bg-[#121216] border border-white/15 text-xs text-[#F7F4EE] placeholder:text-[#8C8478] focus:border-[#D4AF37] focus:outline-none transition-colors"
        />
        <button
          type="submit"
          disabled={isLoading || !query.trim()}
          className="px-3.5 py-2 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-xs font-bold uppercase tracking-[0.12em] transition-colors inline-flex items-center gap-1.5 shrink-0"
        >
          {isLoading ? <Sparkles className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          <span>{isLoading ? 'Searching...' : 'Search'}</span>
        </button>
      </form>

      {errorMsg && (
        <div role="alert" className="p-3 bg-red-500/15 border border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {result && (
        <div className="p-3.5 bg-[#121216] border border-[#D4AF37]/30 space-y-3">
          <div className="flex items-center justify-between text-xs pb-1.5 border-b border-white/10">
            <span className="font-semibold text-[#F7F4EE] flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
              <span>Grounded Google Search Results</span>
            </span>
            <span className="text-[10px] font-mono text-[#8C8478]">Live Web Sources</span>
          </div>

          <div className="text-xs text-[#F7F4EE] font-sans leading-relaxed whitespace-pre-line">
            {result}
          </div>

          {sources.length > 0 && (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <span className="text-[10px] uppercase font-semibold text-[#D4AF37] tracking-[0.14em] block">
                Sources:
              </span>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                {sources.map((src, i) => (
                  <a
                    key={i}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#F7F4EE] hover:text-[#D4AF37] bg-[#0B0B0F] px-2 py-0.5 border border-white/15"
                  >
                    <BookOpen className="w-3 h-3 text-[#D4AF37] shrink-0" />
                    <span className="truncate max-w-[200px]">{src.title || src.url}</span>
                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
