import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { getEnvConfig, STORE_CANONICAL_METADATA } from '../config/env.ts';
import { sanitizeString } from '../middleware/security.ts';
import type { PersistentStore } from '../store/persistentStore.ts';

export class GeminiServiceError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface GeminiClientLike {
  models: {
    generateContent: (params: any) => Promise<any>;
  };
  interactions?: {
    create: (params: any) => Promise<any>;
  };
}

export type SupportedChatModel = 'gemini-helium' | 'gemini-3.5-flash-lite' | 'gemini-4-hydrogen';

const ALLOWED_CHAT_MODELS = new Set<SupportedChatModel>([
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
]);

export interface GroundingSource {
  url: string;
  title?: string;
  sourceType?: 'web' | 'place';
  reviewSnippets?: string[];
}

function extractFullOutputText(interaction: any): string {
  const direct = typeof interaction?.output_text === 'string' ? interaction.output_text.trim() : '';
  if (direct) return direct;
  let combined = '';
  for (const step of interaction?.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          combined += block.text;
        }
      }
    }
  }
  return combined.trim();
}

function extractSearchSources(interaction: any): GroundingSource[] {
  const seen = new Set<string>();
  const sources: GroundingSource[] = [];
  for (const step of interaction?.steps ?? []) {
    if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === 'url_citation' && typeof ann.url === 'string' && ann.url && !seen.has(ann.url)) {
              seen.add(ann.url);
              sources.push({
                url: ann.url,
                title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : undefined,
                sourceType: 'web',
              });
            }
          }
        }
      }
    }
  }
  return sources;
}

function extractMapsSources(interaction: any): GroundingSource[] {
  const byUrl = new Map<string, GroundingSource>();

  const toSnippetStrings = (raw: unknown): string[] | undefined => {
    if (!Array.isArray(raw)) return undefined;
    const out = raw
      .map((item) => {
        if (typeof item === 'string') return item.trim();
        if (item && typeof item === 'object' && 'text' in item && typeof (item as any).text === 'string') {
          return String((item as any).text).trim();
        }
        return '';
      })
      .filter(Boolean)
      .slice(0, 3);
    return out.length > 0 ? out : undefined;
  };

  for (const step of interaction?.steps ?? []) {
    if (step?.type === 'google_maps_result') {
      for (const res of step.result ?? []) {
        for (const place of res?.places ?? []) {
          if (place?.url && typeof place.url === 'string') {
            byUrl.set(place.url, {
              url: place.url,
              title: typeof place.name === 'string' ? place.name : undefined,
              sourceType: 'place',
              reviewSnippets: toSnippetStrings(place.review_snippets),
            });
          }
        }
      }
    } else if (step?.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block?.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann?.type === 'place_citation' && typeof ann.url === 'string' && ann.url && !byUrl.has(ann.url)) {
              byUrl.set(ann.url, {
                url: ann.url,
                title: typeof ann.name === 'string' ? ann.name : undefined,
                sourceType: 'place',
                reviewSnippets: toSnippetStrings(ann.review_snippets),
              });
            } else if (ann?.type === 'url_citation' && typeof ann.url === 'string' && ann.url && !byUrl.has(ann.url)) {
              byUrl.set(ann.url, {
                url: ann.url,
                title: typeof ann.title === 'string' ? ann.title : undefined,
                sourceType: 'web',
              });
            }
          }
        }
      }
    }
  }

  return Array.from(byUrl.values());
}

function mapUpstreamGeminiError(err: unknown, fallbackMessage: string): GeminiServiceError {
  if (err instanceof GeminiServiceError) return err;
  const raw = err instanceof Error ? err.message : String(err || '');
  const status = (err as any)?.status || (err as any)?.statusCode;
  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(raw)) {
    return new GeminiServiceError(
      429,
      'Gemini API quota reached. Please retry shortly or check your plan in Settings > Secrets.'
    );
  }
  if (status === 403 || status === 401 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(raw)) {
    return new GeminiServiceError(
      502,
      'Gemini API key could not be authorized. Please check GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GeminiServiceError(502, fallbackMessage);
}

export function createGeminiService(store: PersistentStore, injectedClient?: GeminiClientLike) {
  function getClient(): GeminiClientLike {
    if (injectedClient) return injectedClient;
    const cfg = getEnvConfig();
    if (!cfg.geminiApiKey) {
      throw new GeminiServiceError(
        503,
        'AI Concierge is unavailable because GEMINI_API_KEY is not configured on the server.'
      );
    }
    return new GoogleGenAI({
      apiKey: cfg.geminiApiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    }) as unknown as GeminiClientLike;
  }

  function buildCatalogGroundingContext(): string {
    const snap = store.getSnapshot();
    const activeProducts = snap.products.filter((p) => !p.archived);
    const catalogLines = activeProducts.slice(0, 60).map(
      (p) =>
        `- [${p.id}] ${p.title} | ${p.gender} | Fabric: ${p.fabric} | Price: PKR ${p.price} | Cut: ${p.cutDetails?.length || '4.5m'} | Season: ${p.season || 'All Season'} | Stock: ${p.inStock ? `${p.stockQuantity ?? 10} available` : 'Out of Stock'}`
    );

    const activePromos = (snap.storeSettings.promotions || [])
      .filter((pr) => pr.active)
      .map((pr) => `${pr.title} (${pr.discountPercent}% off)`);

    return [
      `Store: ${STORE_CANONICAL_METADATA.name} (${STORE_CANONICAL_METADATA.tagline}, Est. ${STORE_CANONICAL_METADATA.founded})`,
      `Address: ${STORE_CANONICAL_METADATA.address.street}, ${STORE_CANONICAL_METADATA.address.city}, ${STORE_CANONICAL_METADATA.address.country}`,
      `Hours: ${STORE_CANONICAL_METADATA.hours}`,
      `Phone / WhatsApp / EasyPaisa / JazzCash: ${STORE_CANONICAL_METADATA.contact.phone}`,
      `Free Shipping Threshold (Pakistan): PKR ${snap.storeSettings.freeShippingThreshold}, Standard Fee: PKR ${snap.storeSettings.shippingFee}`,
      `Active Promotions: ${activePromos.length > 0 ? activePromos.join(', ') : 'None (Regular retail pricing applies)'}`,
      `Verified In-Store Catalog Items (${activeProducts.length} total):`,
      ...catalogLines,
    ].join('\n');
  }

  async function chatConcierge(input: {
    message: string;
    history?: { role: string; text: string }[];
    model?: string;
    useSearch?: boolean;
  }) {
    const cleanMessage = sanitizeString(input.message, 800);
    if (!cleanMessage) {
      throw new GeminiServiceError(400, 'A message prompt is required.');
    }

    const requestedModel = sanitizeString(input.model || 'gemini-4-hydrogen', 40) as SupportedChatModel;
    const selectedModel: SupportedChatModel = ALLOWED_CHAT_MODELS.has(requestedModel)
      ? requestedModel
      : 'gemini-4-hydrogen';
    const enableSearch = Boolean(input.useSearch && selectedModel === 'gemini-helium');

    const client = getClient();
    const context = buildCatalogGroundingContext();

    const safeHistory = Array.isArray(input.history)
      ? input.history
          .slice(-10)
          .map((m) => ({
            role: m.role === 'user' ? 'user' : 'model',
            text: sanitizeString(m.text, 600),
          }))
          .filter((m) => Boolean(m.text))
      : [];

    const rolePersona =
      selectedModel === 'gemini-3.5-flash-lite'
        ? 'You are the Express Counter Specialist at Niaz Cloth House. Give crisp, concise answers in 2-4 short sentences.'
        : selectedModel === 'gemini-helium'
        ? 'You are the Senior Textile Advisor at Niaz Cloth House. Combine verified catalog knowledge with clear tailoring, fabric care, and seasonal styling guidance.'
        : 'You are the Master Textile Specialist at Niaz Cloth House (Est. 1970, Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi).';

    const systemInstruction = `${rolePersona}
CRITICAL FACTUALITY RULES:
1. For Niaz Cloth House inventory, pricing, stock, hours, and policies, answer ONLY using the verified store facts and catalog products provided below.
2. NEVER invent store prices, discounts, stock quantities, or branch locations not present in the catalog context.
3. Recommend exact matching product names and PKR prices from the catalog when relevant.
4. Keep guidance practical (4.0m vs 4.5m unstitched cut lengths, 6lb/8lb/10lb Boski care, seasonal suitability, Cash on Delivery & EasyPaisa/JazzCash/WhatsApp ordering on 0334-6565636).
${enableSearch ? '5. Use Google Search when answering questions about general textile standards, current weather/seasonal dress trends in Pakistan, or fabric care best practices.' : ''}

${context}`;

    const groundedCatalogCount = store.getSnapshot().products.filter((p) => !p.archived).length;

    try {
      // Use Interactions API whenever available (all real SDK runtime calls)
      if (client.interactions?.create) {
        const inputTurns: Array<Record<string, unknown>> = [
          ...safeHistory.map((m) =>
            m.role === 'user'
              ? { type: 'user_input', content: [{ type: 'text', text: m.text }] }
              : { type: 'model_output', content: [{ type: 'text', text: m.text }] }
          ),
          { type: 'user_input', content: [{ type: 'text', text: cleanMessage }] },
        ];

        const params: Record<string, unknown> = {
          model: selectedModel,
          input: inputTurns,
          system_instruction: systemInstruction,
          store: false,
        };

        if (enableSearch) {
          params.tools = [{ type: 'google_search' }];
        } else if (selectedModel === 'gemini-helium') {
          params.generation_config = { thinking_level: 'low' };
        }

        const interaction = await client.interactions.create(params);
        const replyText = extractFullOutputText(interaction);
        if (!replyText) {
          throw new GeminiServiceError(502, 'AI service returned an empty response.');
        }

        const sources = enableSearch ? extractSearchSources(interaction) : [];
        return {
          reply: replyText,
          model: selectedModel,
          groundedCatalogCount,
          sources,
          searchGrounded: enableSearch,
        };
      }

      // Compatibility path for injected mocks implementing models.generateContent
      const historyText = safeHistory
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'Customer' : 'Concierge'}: ${m.text}`)
        .join('\n');

      const response = await client.models.generateContent({
        model: selectedModel,
        contents: `${historyText ? `Recent Context:\n${historyText}\n\n` : ''}Customer Question: ${cleanMessage}`,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          temperature: 0.4,
          maxOutputTokens: 700,
        },
      });

      const replyText = String(response?.text || '').trim();
      if (!replyText) {
        throw new GeminiServiceError(502, 'AI service returned an empty response.');
      }

      return {
        reply: replyText,
        model: selectedModel,
        groundedCatalogCount,
        sources: [],
        searchGrounded: false,
      };
    } catch (err) {
      throw mapUpstreamGeminiError(
        err,
        'Unable to reach Gemini AI service right now. Please try again or contact WhatsApp 0334-6565636.'
      );
    }
  }

  async function mapsGroundingQuery(queryRaw: string, coords?: { latitude?: number; longitude?: number }) {
    const cleanQuery = sanitizeString(queryRaw, 400);
    if (!cleanQuery) {
      throw new GeminiServiceError(400, 'Location or directions query is required.');
    }

    const client = getClient();
    const lat = Number.isFinite(Number(coords?.latitude)) ? Number(coords?.latitude) : 33.6062;
    const lng = Number.isFinite(Number(coords?.longitude)) ? Number(coords?.longitude) : 73.0645;
    const safeLat = Math.max(-90, Math.min(90, lat));
    const safeLng = Math.max(-180, Math.min(180, lng));

    const systemInstruction = `You are Niaz Cloth House Flagship Navigator.
Verified Destination: Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000, Pakistan.
Plus Code: J375+HM Rawalpindi.
GPS: 33.6062, 73.0645.
Hours: Monday to Sunday, 10:00 AM - 9:00 PM PKT (Friday Jummah break 1:00 PM - 2:30 PM).
Phone/WhatsApp: 0334-6565636.
Provide clear, accurate route, nearby landmark, transit (Committee Chowk Metro Bus Station), and parking guidance using Google Maps grounding without inventing street numbers.`;

    const fallbackStoreChunk = {
      web: {
        title: 'Niaz Cloth House — Shop # 166-C Paris Bazaar, Rawalpindi',
        uri: 'https://www.google.com/maps/search/?api=1&query=33.6062,73.0645',
      },
    };

    try {
      if (client.interactions?.create) {
        const interaction = await client.interactions.create({
          model: 'gemini-helium',
          input: `Answer this store-visit, route, or nearby landmark question for reaching Niaz Cloth House (Shop # 166-C, Paris Bazaar, Committee Chowk, Rawalpindi): "${cleanQuery}"`,
          system_instruction: systemInstruction,
          tools: [
            {
              type: 'google_maps',
              latitude: safeLat,
              longitude: safeLng,
            },
          ],
          store: false,
        });

        const text = extractFullOutputText(interaction);
        if (!text) {
          throw new GeminiServiceError(502, 'Google Maps grounding returned an empty response.');
        }
        const places = extractMapsSources(interaction);
        const chunks =
          places.length > 0
            ? places.map((p) => ({
                web: {
                  title: p.title || 'Google Maps Place',
                  uri: p.url,
                  reviewSnippets: p.reviewSnippets,
                  sourceType: p.sourceType,
                },
              }))
            : [fallbackStoreChunk];

        return {
          text,
          model: 'gemini-helium',
          places,
          groundingMetadata: { groundingChunks: chunks },
        };
      }

      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Answer this customer store-visit/location question using verified store coordinates and landmarks: "${cleanQuery}"`,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          temperature: 0.2,
          maxOutputTokens: 500,
        },
      });

      return {
        text: String(response?.text || '').trim(),
        model: 'gemini-4-hydrogen',
        places: [],
        groundingMetadata: { groundingChunks: [fallbackStoreChunk] },
      };
    } catch (err) {
      throw mapUpstreamGeminiError(
        err,
        'Store directions AI lookup failed. Use Google Maps coordinates 33.6062, 73.0645.'
      );
    }
  }

  async function searchGroundingQuery(queryRaw: string) {
    const cleanQuery = sanitizeString(queryRaw, 400);
    if (!cleanQuery) {
      throw new GeminiServiceError(400, 'Textile research query is required.');
    }

    const client = getClient();
    const context = buildCatalogGroundingContext();

    const systemInstruction = `You are a master Pakistani textile archivist at Niaz Cloth House (Est. 1970, Rawalpindi).
Explain Boski silk weights, Kamalia Khaddar weaves, Egyptian Latha cotton counts, Wash & Wear composition, fabric care, and current textile market facts clearly using Google Search grounding.
When recommending products to purchase, only cite exact titles and PKR prices from the verified Niaz Cloth House catalog below:\n${context}`;

    try {
      if (client.interactions?.create) {
        const interaction = await client.interactions.create({
          model: 'gemini-helium',
          input: `Research and answer this textile & fabric inquiry with grounded, up-to-date information: "${cleanQuery}"`,
          system_instruction: systemInstruction,
          tools: [{ type: 'google_search' }],
          store: false,
        });

        const text = extractFullOutputText(interaction);
        if (!text) {
          throw new GeminiServiceError(502, 'Google Search grounding returned an empty response.');
        }

        const sources = extractSearchSources(interaction);
        return {
          text,
          model: 'gemini-helium',
          sources,
          groundingMetadata: {
            groundingChunks: sources.map((s) => ({
              web: {
                title: s.title || s.url,
                uri: s.url,
              },
            })),
          },
        };
      }

      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Answer this textile & fabric inquiry accurately using verified Niaz Cloth House inventory and genuine Pakistani fabric expertise: "${cleanQuery}"`,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          temperature: 0.3,
          maxOutputTokens: 600,
        },
      });

      return {
        text: String(response?.text || '').trim(),
        model: 'gemini-4-hydrogen',
        sources: [],
        groundingMetadata: {
          groundingChunks: [
            {
              web: {
                title: 'Niaz Cloth House Curated Fabric Shop',
                uri: '/shop',
              },
            },
          ],
        },
      };
    } catch (err) {
      throw mapUpstreamGeminiError(err, 'Textile search grounding query failed.');
    }
  }

  async function recommendProducts(input: { occasion?: string; season?: string; budgetMaxPkr?: number; gender?: string }) {
    const snap = store.getSnapshot();
    const active = snap.products.filter((p) => !p.archived && p.inStock);
    const matches = active
      .filter((p) => (!input.gender || input.gender === 'All' || p.gender === input.gender))
      .filter((p) => (!input.season || input.season === 'All' || p.season === input.season || p.season === 'All Season'))
      .filter((p) => (!input.budgetMaxPkr || p.price <= Number(input.budgetMaxPkr)))
      .slice(0, 6);

    const cfg = getEnvConfig();
    if (!cfg.geminiApiKey && !injectedClient) {
      return {
        recommendedIds: matches.map((m) => m.id),
        rationale: 'Matched directly against active stocked fabrics for your filters.',
        source: 'catalog-filter',
      };
    }

    try {
      const client = getClient();
      const candidatesSummary = matches
        .map((m) => `${m.id}: ${m.title} (${m.fabric}, PKR ${m.price})`)
        .join('\n');

      const prompt = `Select the top 3 best-suited unstitched suits for occasion="${sanitizeString(input.occasion || 'Formal / Festive', 80)}", season="${sanitizeString(input.season || 'All Season', 40)}" from these stocked candidates:\n${candidatesSummary}`;

      let rawJson = '{}';
      if (client.interactions?.create) {
        const interaction = await client.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                recommendedIds: { type: 'array', items: { type: 'string' } },
                rationale: { type: 'string' },
              },
              required: ['recommendedIds', 'rationale'],
            },
          },
        });
        rawJson = extractFullOutputText(interaction) || '{}';
      } else {
        const response = await client.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                recommendedIds: { type: Type.ARRAY, items: { type: Type.STRING } },
                rationale: { type: Type.STRING },
              },
              required: ['recommendedIds', 'rationale'],
            },
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
            temperature: 0.2,
          },
        });
        rawJson = String(response?.text || '{}');
      }

      const parsed = JSON.parse(rawJson);
      const validIds = (Array.isArray(parsed.recommendedIds) ? parsed.recommendedIds : []).filter((id: string) =>
        matches.some((m) => m.id === id)
      );
      return {
        recommendedIds: validIds.length > 0 ? validIds : matches.slice(0, 3).map((m) => m.id),
        rationale: sanitizeString(parsed.rationale || 'Curated for your season and occasion.', 300),
        source: client.interactions?.create ? 'gemini-helium' : 'gemini-4-hydrogen',
      };
    } catch {
      return {
        recommendedIds: matches.slice(0, 3).map((m) => m.id),
        rationale: 'Selected from currently in-stock signature fabrics.',
        source: 'catalog-filter',
      };
    }
  }

  return {
    chatConcierge,
    mapsGroundingQuery,
    searchGroundingQuery,
    recommendProducts,
  };
}
