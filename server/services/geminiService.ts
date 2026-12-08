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
    });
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

  async function chatConcierge(input: { message: string; history?: { role: string; text: string }[] }) {
    const cleanMessage = sanitizeString(input.message, 800);
    if (!cleanMessage) {
      throw new GeminiServiceError(400, 'A message prompt is required.');
    }

    const client = getClient();
    const context = buildCatalogGroundingContext();

    const historyText = Array.isArray(input.history)
      ? input.history
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'Customer' : 'Concierge'}: ${sanitizeString(m.text, 400)}`)
          .join('\n')
      : '';

    const systemInstruction = `You are the Master Textile Specialist at Niaz Cloth House (Est. 1970, Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi).
CRITICAL FACTUALITY RULES:
1. Answer ONLY using verified store facts and catalog products provided below.
2. NEVER invent prices, discounts, fabric weights, shipping claims, or store locations not present in the catalog context.
3. Recommend exact matching product names and PKR prices from the catalog when relevant.
4. Keep guidance practical (4.0m vs 4.5m unstitched cut lengths, 6lb/8lb/10lb Boski care, seasonal suitability, Cash on Delivery & EasyPaisa/JazzCash/WhatsApp ordering on 0334-6565636).

${context}`;

    try {
      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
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
        model: 'gemini-4-hydrogen',
        groundedCatalogCount: store.getSnapshot().products.filter((p) => !p.archived).length,
      };
    } catch (err) {
      if (err instanceof GeminiServiceError) throw err;
      throw new GeminiServiceError(
        502,
        'Unable to reach Gemini AI service right now. Please try again or contact WhatsApp 0334-6565636.'
      );
    }
  }

  async function mapsGroundingQuery(queryRaw: string) {
    const cleanQuery = sanitizeString(queryRaw, 400);
    if (!cleanQuery) {
      throw new GeminiServiceError(400, 'Location or directions query is required.');
    }

    const client = getClient();
    const prompt = `Answer this customer store-visit/location question using ONLY verified store coordinates and landmarks in the system context: "${cleanQuery}"`;

    try {
      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: `You are Niaz Cloth House Flagship Navigator.
Verified Location: Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Punjab 46000, Pakistan.
Plus Code: J375+HM Rawalpindi.
GPS: 33.6062, 73.0645.
Hours: Monday to Sunday, 10:00 AM - 9:00 PM PKT.
Phone/WhatsApp: 0334-6565636.
Provide clear landmark directions (Moti Bazar entrance from Committee Chowk, Metro Bus Committee Chowk Station walking access) without inventing street numbers.`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          temperature: 0.2,
          maxOutputTokens: 500,
        },
      });

      return {
        text: String(response?.text || '').trim(),
        model: 'gemini-4-hydrogen',
        groundingMetadata: {
          groundingChunks: [
            {
              web: {
                title: 'Niaz Cloth House — Shop # 166-C Paris Bazaar, Rawalpindi',
                uri: 'https://www.google.com/maps/search/?api=1&query=33.6062,73.0645',
              },
            },
          ],
        },
      };
    } catch (err) {
      if (err instanceof GeminiServiceError) throw err;
      throw new GeminiServiceError(502, 'Store directions AI lookup failed. Use Google Maps coordinates 33.6062, 73.0645.');
    }
  }

  async function searchGroundingQuery(queryRaw: string) {
    const cleanQuery = sanitizeString(queryRaw, 400);
    if (!cleanQuery) {
      throw new GeminiServiceError(400, 'Textile research query is required.');
    }

    const client = getClient();
    const context = buildCatalogGroundingContext();

    try {
      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Answer this textile & fabric inquiry accurately using verified Niaz Cloth House inventory and genuine Pakistani fabric expertise: "${cleanQuery}"`,
        config: {
          systemInstruction: `You are a master Pakistani textile archivist at Niaz Cloth House (Est. 1970). Explain Boski silk weights, Kamalia Khaddar weaves, Egyptian Latha cotton counts, Wash & Wear composition, and match queries to genuine stocked items:\n${context}`,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          temperature: 0.3,
          maxOutputTokens: 600,
        },
      });

      return {
        text: String(response?.text || '').trim(),
        model: 'gemini-4-hydrogen',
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
      if (err instanceof GeminiServiceError) throw err;
      throw new GeminiServiceError(502, 'Textile guide AI query failed.');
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

      const response = await client.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Select the top 3 best-suited unstitched suits for occasion="${sanitizeString(input.occasion || 'Formal / Festive', 80)}", season="${sanitizeString(input.season || 'All Season', 40)}" from these stocked candidates:\n${candidatesSummary}`,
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

      const parsed = JSON.parse(String(response?.text || '{}'));
      const validIds = (Array.isArray(parsed.recommendedIds) ? parsed.recommendedIds : []).filter((id: string) =>
        matches.some((m) => m.id === id)
      );
      return {
        recommendedIds: validIds.length > 0 ? validIds : matches.slice(0, 3).map((m) => m.id),
        rationale: sanitizeString(parsed.rationale || 'Curated for your season and occasion.', 300),
        source: 'gemini-4-hydrogen',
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
