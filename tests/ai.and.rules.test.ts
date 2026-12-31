import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';

describe('Gemini AI Concierge Grounding & Firestore Security Rules Verification', () => {
  it('returns 503 when GEMINI_API_KEY is absent rather than fabricated advice', async () => {
    const tmpFile = path.join(os.tmpdir(), `nch-ai-unconf-${Date.now()}.json`);
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    const { app } = createNchApp({ dataFilePath: tmpFile, disableRateLimits: true });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/gemini/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Suggest a winter fabric' }),
      });
      expect(res.status).toBe(503);
      const json = await res.json();
      expect(json.error).toContain('GEMINI_API_KEY');
    } finally {
      if (prevKey) process.env.GEMINI_API_KEY = prevKey;
      await new Promise<void>((r) => server.close(() => r()));
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  it('grounds /api/gemini/chat prompt with live catalog prices using gemini-4-hydrogen', async () => {
    const tmpFile = path.join(
      os.tmpdir(),
      `nch-ai-ok-${Date.now()}-${crypto.randomBytes(2).toString('hex')}.json`
    );
    const generateContentMock = vi.fn().mockResolvedValue({
      text: 'We carry authentic 8-Pound Chinese Boski Silk in our Paris Bazaar catalog.',
    });
    const { app } = createNchApp({
      dataFilePath: tmpFile,
      disableRateLimits: true,
      geminiClient: {
        models: { generateContent: generateContentMock },
      },
    });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/gemini/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'Do you have 8-pound Boski?' }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.model).toBe('gemini-4-hydrogen');
      expect(json.reply).toContain('Boski');
      expect(json.groundedCatalogCount).toBeGreaterThan(0);

      expect(generateContentMock).toHaveBeenCalledTimes(1);
      const callArg = generateContentMock.mock.calls[0][0];
      expect(callArg.model).toBe('gemini-4-hydrogen');
      expect(callArg.config.systemInstruction).toContain('Shop # 166-C, Paris Bazaar');
      expect(callArg.config.systemInstruction).toContain('PKR');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  it('enforces strict least-privilege clauses in firestore.rules', () => {
    const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
    const rules = fs.readFileSync(rulesPath, 'utf-8');

    expect(rules).toContain("rules_version = '2';");
    expect(rules).toContain('allow read, write: if false;');
    expect(rules).toContain('function isAdmin()');
    expect(rules).toContain('uzairaliuzairali640@gmail.com');
    expect(rules).toContain('request.auth.token.email_verified == true');
    expect(rules).toContain('match /orders/{orderId}');
    expect(rules).toContain('match /products/{productId}');
    expect(rules).toContain('match /users/{userId}');
    expect(rules).toContain('match /notificationSubscriptions/{userId}');
    expect(rules).toContain('match /pushCampaigns/{campaignId}');
    expect(rules).not.toContain('allow read, write: if true');
  });

  it('supports Interactions API multi-turn search grounding and Maps grounding place citations', async () => {
    const tmpFile = path.join(
      os.tmpdir(),
      `nch-ai-int-${Date.now()}-${crypto.randomBytes(2).toString('hex')}.json`
    );
    const interactionsCreateMock = vi.fn().mockImplementation(async (params: any) => {
      if (params.tools?.some((t: any) => t.type === 'google_maps')) {
        return {
          output_text: 'Take Murree Road to Committee Chowk Metro Station, then walk 300m into Paris Bazaar.',
          steps: [
            {
              type: 'google_maps_result',
              result: [
                {
                  places: [
                    {
                      name: 'Committee Chowk Metro Station',
                      url: 'https://maps.google.com/?cid=12345',
                      review_snippets: ['Convenient access to Moti Bazar and Paris Bazaar.'],
                    },
                  ],
                },
              ],
            },
          ],
        };
      }
      if (params.tools?.some((t: any) => t.type === 'google_search')) {
        return {
          output_text: 'Pure Chinese Boski is typically weighted in pounds such as 6lb, 8lb, and 10lb.',
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: 'Pure Chinese Boski is typically weighted in pounds such as 6lb, 8lb, and 10lb.',
                  annotations: [
                    {
                      type: 'url_citation',
                      url: 'https://example.com/boski-guide',
                      title: 'Boski Silk Weight Guide',
                    },
                  ],
                },
              ],
            },
          ],
        };
      }
      return {
        output_text: 'For 5\'10" height, 4.5 meters is recommended.',
        steps: [
          {
            type: 'model_output',
            content: [{ type: 'text', text: 'For 5\'10" height, 4.5 meters is recommended.' }],
          },
        ],
      };
    });

    const { app } = createNchApp({
      dataFilePath: tmpFile,
      disableRateLimits: true,
      geminiClient: {
        models: { generateContent: vi.fn() },
        interactions: { create: interactionsCreateMock },
      },
    });
    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as { port: number }).port;

    try {
      // 1. Multi-turn gemini-helium chat with Google Search enabled
      const chatRes = await fetch(`http://127.0.0.1:${port}/api/gemini/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini-helium',
          useSearch: true,
          message: 'Explain 8lb vs 10lb Boski',
          history: [{ role: 'user', text: 'Hi, I want formal menswear.' }],
        }),
      });
      expect(chatRes.status).toBe(200);
      const chatJson = await chatRes.json();
      expect(chatJson.model).toBe('gemini-helium');
      expect(chatJson.searchGrounded).toBe(true);
      expect(chatJson.sources[0]?.url).toBe('https://example.com/boski-guide');

      // 2. Fast mode gemini-3.5-flash-lite chat
      const fastRes = await fetch(`http://127.0.0.1:${port}/api/gemini/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'gemini-3.5-flash-lite',
          message: 'Cut length for 5\'10"?',
        }),
      });
      expect(fastRes.status).toBe(200);
      const fastJson = await fastRes.json();
      expect(fastJson.model).toBe('gemini-3.5-flash-lite');

      // 3. Search Grounding endpoint
      const searchRes = await fetch(`http://127.0.0.1:${port}/api/gemini/search-grounding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'Compare pure Chinese Boski silk weights' }),
      });
      expect(searchRes.status).toBe(200);
      const searchJson = await searchRes.json();
      expect(searchJson.model).toBe('gemini-helium');
      expect(searchJson.sources).toHaveLength(1);
      expect(searchJson.sources[0].title).toBe('Boski Silk Weight Guide');

      // 4. Maps Grounding endpoint with coordinates
      const mapsRes = await fetch(`http://127.0.0.1:${port}/api/gemini/maps-grounding`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: 'Route from Committee Chowk Metro',
          latitude: 33.606,
          longitude: 73.065,
        }),
      });
      expect(mapsRes.status).toBe(200);
      const mapsJson = await mapsRes.json();
      expect(mapsJson.model).toBe('gemini-helium');
      expect(mapsJson.places[0].title).toBe('Committee Chowk Metro Station');
      expect(mapsJson.places[0].reviewSnippets[0]).toContain('Moti Bazar');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });
});
