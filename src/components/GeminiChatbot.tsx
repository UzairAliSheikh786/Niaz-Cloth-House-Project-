import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  X,
  RotateCcw,
  Bot,
  User,
  Crown,
  Scissors,
  AlertCircle,
  MessageCircle,
  Globe,
  ExternalLink,
  Zap,
} from 'lucide-react';
import { useShop } from '../context/ShopContext';
import { SearchGroundingAssistant } from './SearchGroundingAssistant';

export interface ChatSource {
  url: string;
  title?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  modelUsed?: string;
  sources?: ChatSource[];
  isError?: boolean;
}

type ChatModelId = 'gemini-helium' | 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen';

const MODEL_OPTIONS: Array<{ id: ChatModelId; label: string; hint: string }> = [
  { id: 'gemini-helium', label: 'General', hint: 'Gemini Helium · Balanced & Web Search' },
  { id: 'gemini-3.5-flash-lite', label: 'Fast', hint: 'Gemini 3.5 Flash-Lite · Quick answers' },
  { id: 'gemini-4-hydrogen', label: 'Catalog', hint: 'Gemini 4 Hydrogen · Store specialist' },
];

const QUICK_PROMPTS = [
  "How much fabric cut do I need for 5'10\" height?",
  'Difference between 8-pound and 10-pound Boski',
  'How to properly pre-shrink (Tarr-Karna) Latha?',
  'Which cotton or wash & wear suits summer weather?',
];

export const GeminiChatbot: React.FC = () => {
  const { isCheckoutOpen } = useShop();
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'search'>('chat');
  const [selectedModel, setSelectedModel] = useState<ChatModelId>('gemini-helium');
  const [useSearchGrounding, setUseSearchGrounding] = useState(true);
  const [inputMessage, setInputMessage] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'msg-welcome',
      role: 'model',
      text: 'Welcome to Niaz Cloth House (Shop # 166-C, Paris Bazaar, Rawalpindi · Est. 1970). Ask me about unstitched suit lengths, 6lb/8lb/10lb Chinese Boski silk, pre-shrinkage care, or current catalog prices.',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      modelUsed: 'gemini-helium',
    },
  ]);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen && activeTab === 'chat') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, activeTab]);

  if (isCheckoutOpen) return null;

  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || isLoading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputMessage('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          model: selectedModel,
          useSearch: selectedModel === 'gemini-helium' && useSearchGrounding,
          messages: nextHistory
            .filter((m) => !m.isError)
            .map((m) => ({
              role: m.role,
              text: m.text,
            })),
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const errMessage =
          typeof data?.error === 'string'
            ? data.error
            : `Concierge service returned status ${response.status}.`;
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: 'model',
            text: errMessage,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            isError: true,
          },
        ]);
        return;
      }

      const replyText = String(data.reply || data.text || '').trim();
      if (!replyText) {
        throw new Error('Empty concierge response.');
      }

      const sources: ChatSource[] = Array.isArray(data.sources)
        ? data.sources.filter((s: any) => s && typeof s.url === 'string' && s.url)
        : [];

      setMessages((prev) => [
        ...prev,
        {
          id: `model-${Date.now()}`,
          role: 'model',
          text: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          modelUsed: data.model || data.modelUsed || selectedModel,
          sources,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'model',
          text: 'Unable to connect to the live Fabric Concierge right now. Please reach our Paris Bazaar desk directly on WhatsApp (0334-6565636).',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          isError: true,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetChat = () => {
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'model',
        text: 'Conversation cleared. How may I assist you with Niaz Cloth House fabrics today?',
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        modelUsed: selectedModel,
      },
    ]);
  };

  const activeModelMeta = MODEL_OPTIONS.find((m) => m.id === selectedModel) || MODEL_OPTIONS[0];

  return (
    <>
      {/* Floating Concierge Launcher Button */}
      <div className="fixed bottom-5 right-36 sm:bottom-6 sm:right-40 z-40 select-none print:hidden">
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          aria-label="Open Fabric Concierge Chat"
          className="group flex items-center gap-2 bg-[#0B0B0F] hover:bg-[#D4AF37] text-[#F7F4EE] hover:text-[#060608] px-3.5 py-2.5 shadow-lg transition-colors border border-[#D4AF37]/60 hover:border-[#D4AF37] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
        >
          <Sparkles className="w-4 h-4 text-[#D4AF37] group-hover:text-[#060608]" />
          <span className="hidden sm:inline text-[11px] font-semibold uppercase tracking-[0.12em]">
            Fabric Concierge
          </span>
        </button>
      </div>

      {/* Floating Chat & Search Drawer */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Niaz Fabric Concierge"
          className="fixed bottom-20 right-4 sm:bottom-22 sm:right-6 w-[92vw] sm:w-[440px] max-h-[82vh] sm:max-h-[660px] bg-[#0E0E13] border border-[#D4AF37]/50 shadow-2xl flex flex-col z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="bg-[#0B0B0F] text-[#F7F4EE] p-3.5 sm:p-4 border-b border-white/10 space-y-3 shrink-0">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-[#121216] border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
                  <Crown className="w-4 h-4 text-[#D4AF37]" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <h3 className="font-serif text-sm font-semibold text-[#F7F4EE]">Niaz Fabric Concierge</h3>
                    <span className="text-[9px] uppercase font-bold px-1.5 py-0.5 bg-[#D4AF37] text-[#060608]">
                      AI
                    </span>
                  </div>
                  <p className="text-[10px] text-[#B8B0A2]">
                    {activeTab === 'chat' ? activeModelMeta.hint : 'Live Google Search Grounding'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {activeTab === 'chat' && (
                  <button
                    type="button"
                    onClick={handleResetChat}
                    title="Reset conversation"
                    aria-label="Reset conversation"
                    className="p-1.5 text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  title="Close concierge"
                  aria-label="Close concierge"
                  className="p-1.5 text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-[#121216] p-1 border border-white/10">
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                className={`py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'chat'
                    ? 'bg-[#D4AF37] text-[#060608] font-bold'
                    : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Multi-Turn Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className={`py-1.5 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  activeTab === 'search'
                    ? 'bg-[#D4AF37] text-[#060608] font-bold'
                    : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                <span>Web Search</span>
              </button>
            </div>

            {activeTab === 'chat' && (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1">
                  {MODEL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSelectedModel(opt.id)}
                      className={`px-2 py-1 text-[10px] font-semibold border transition-colors inline-flex items-center gap-1 ${
                        selectedModel === opt.id
                          ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#D4AF37]'
                          : 'border-white/15 bg-[#121216] text-[#B8B0A2] hover:text-[#F7F4EE]'
                      }`}
                    >
                      {opt.id === 'gemini-3.5-flash-lite' && <Zap className="w-2.5 h-2.5" />}
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>

                {selectedModel === 'gemini-helium' && (
                  <button
                    type="button"
                    onClick={() => setUseSearchGrounding((v) => !v)}
                    aria-pressed={useSearchGrounding}
                    className={`px-2 py-1 text-[10px] font-semibold border transition-colors inline-flex items-center gap-1 ${
                      useSearchGrounding
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/15 bg-[#121216] text-[#B8B0A2]'
                    }`}
                  >
                    <Globe className="w-3 h-3" />
                    <span>{useSearchGrounding ? 'Search On' : 'Search Off'}</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {activeTab === 'search' ? (
            <div className="flex-1 overflow-y-auto bg-[#060608] p-3">
              <SearchGroundingAssistant />
            </div>
          ) : (
            <>
              <div className="flex-1 p-3.5 sm:p-4 overflow-y-auto space-y-3.5 bg-[#060608]">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div
                      key={msg.id}
                      className={`flex items-start gap-2.5 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
                    >
                      <div
                        className={`w-7 h-7 flex items-center justify-center shrink-0 text-xs font-bold ${
                          isUser
                            ? 'bg-[#D4AF37] text-[#060608]'
                            : msg.isError
                            ? 'bg-red-500/15 text-red-300 border border-red-500/30'
                            : 'bg-[#0E0E13] text-[#D4AF37] border border-[#D4AF37]/40'
                        }`}
                      >
                        {isUser ? (
                          <User className="w-3.5 h-3.5" />
                        ) : msg.isError ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Bot className="w-3.5 h-3.5" />
                        )}
                      </div>

                      <div className={`max-w-[82%] space-y-1 ${isUser ? 'items-end text-right' : 'items-start text-left'}`}>
                        <div
                          className={`p-3 text-xs leading-relaxed whitespace-pre-line ${
                            isUser
                              ? 'bg-[#D4AF37] text-[#060608] font-medium'
                              : msg.isError
                              ? 'bg-red-500/15 border border-red-500/30 text-red-300'
                              : 'bg-[#0E0E13] border border-white/10 text-[#F7F4EE]'
                          }`}
                        >
                          {msg.text}
                          {msg.sources && msg.sources.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap gap-1.5">
                              {msg.sources.map((src, i) => (
                                <a
                                  key={i}
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 bg-[#121216] border border-white/15 hover:border-[#D4AF37] text-[#D4AF37]"
                                >
                                  <span className="truncate max-w-[160px]">{src.title || 'Source'}</span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                </a>
                              ))}
                            </div>
                          )}
                          {msg.isError && (
                            <div className="mt-2 pt-2 border-t border-red-500/30">
                              <a
                                href="https://wa.me/923346565636?text=Hello%20Niaz%20Cloth%20House%2C%20I%20have%20a%20fabric%20inquiry."
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#25D366] hover:underline"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>Chat on WhatsApp (0334-6565636)</span>
                              </a>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-[9px] text-[#8C8478] font-mono px-1">
                          <span>{msg.timestamp}</span>
                          {msg.modelUsed && !isUser && <span>· {msg.modelUsed}</span>}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {isLoading && (
                  <div className="flex items-start gap-2.5">
                    <div className="w-7 h-7 bg-[#0E0E13] border border-[#D4AF37]/40 text-[#D4AF37] flex items-center justify-center shrink-0">
                      <Bot className="w-3.5 h-3.5" />
                    </div>
                    <div className="bg-[#0E0E13] border border-white/10 p-3 text-xs text-[#B8B0A2] flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] animate-pulse" />
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] animate-pulse" />
                        <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] animate-pulse" />
                      </div>
                      <span className="text-[11px] font-sans">
                        {selectedModel === 'gemini-helium' && useSearchGrounding
                          ? 'Checking catalog & live web...'
                          : 'Consulting live catalog...'}
                      </span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              <div className="p-2.5 bg-[#0B0B0F] border-t border-white/10 shrink-0">
                <div className="text-[10px] text-[#C8C0B2] font-semibold mb-1.5 flex items-center gap-1 uppercase tracking-[0.1em]">
                  <Scissors className="w-3 h-3 text-[#D4AF37]" />
                  <span>Common Questions:</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map((prompt, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={isLoading}
                      onClick={() => handleSendMessage(prompt)}
                      className="text-[10px] bg-[#121216] hover:border-[#D4AF37] text-[#F7F4EE] px-2 py-1 border border-white/15 transition-colors truncate max-w-full disabled:opacity-50"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3 bg-[#0E0E13] border-t border-white/10 shrink-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    placeholder="Ask about fabric length, Boski weight, or care..."
                    disabled={isLoading}
                    className="flex-1 text-xs py-2 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37] transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={!inputMessage.trim() || isLoading}
                    className="p-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                    title="Send message"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
};
