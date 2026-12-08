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
});
