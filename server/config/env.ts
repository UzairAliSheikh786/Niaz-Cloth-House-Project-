import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '../..');

export function maskSecret(val: string | undefined): string {
  if (!val) return '[NOT CONFIGURED]';
  if (val.length <= 8) return '********';
  return `${val.slice(0, 4)}...${val.slice(-4)} (${val.length} chars)`;
}

export function timingSafeCompare(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export function getEnvConfig() {
  const rawNodeEnv = (process.env.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = rawNodeEnv === 'production';
  const port = isProduction ? Number(process.env.PORT) || 8080 : 3000;
  const rawSessionSecret = (process.env.ADMIN_SESSION_SECRET || '').trim();
  const sessionKey = rawSessionSecret
    ? crypto.createHmac('sha256', 'nch-1970-session-kdf').update(rawSessionSecret).digest('hex')
    : EPHEMERAL_SESSION_SECRET;

  return {
    nodeEnv: rawNodeEnv,
    isProduction,
    port,
    appUrl: (process.env.APP_URL || '').trim().replace(/\/+$/, ''),
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    adminUsername: (process.env.ADMIN_USERNAME || '').trim(),
    adminPassword: (process.env.ADMIN_PASSWORD || '').trim(),
    sessionKey,
    hasConfiguredSessionSecret: rawSessionSecret.length >= 16,
    paymentWebhookSecret: (process.env.PAYMENT_WEBHOOK_SECRET || '').trim(),
    payfastMerchantId: (process.env.PAYFAST_MERCHANT_ID || '').trim(),
    disableHmr: process.env.DISABLE_HMR === 'true',
  };
}

export const STORE_CANONICAL_METADATA = {
  name: 'Niaz Cloth House',
  tagline: 'Dress To Impress',
  founder: 'Haji Sh. Niaz Ahmed (Est. 1970)',
  type: 'Authentic Cloth House & Unstitched Fabrics (Since 1970)',
  founded: 1970,
  address: {
    shopNumber: 'Shop # 166-C',
    street: 'Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk',
    city: 'Rawalpindi',
    state: 'Punjab',
    postalCode: '46000',
    country: 'Pakistan',
    plusCode: 'J375+HM Rawalpindi, Pakistan',
    coordinates: { lat: 33.6062, lng: 73.0645 },
  },
  contact: {
    phone: '0334-6565636',
    whatsapp: '0334-6565636',
    easypaisa: '0334-6565636',
    jazzcash: '0334-6565636',
    email: 'info@niazclothhouse.com',
  },
  hours: 'Monday to Sunday, 10:00 AM - 9:00 PM PKT',
  googleRating: {
    rating: 5.0,
    reviewsCount: 1,
    featuredReview: {
      author: 'Kaleemullah Danish',
      stars: 5,
      text: 'Niaz Cloth House in Paris Bazaar is the most reliable shop for pure unstitched suiting in Rawalpindi. Genuine Boski silk weight and top quality Latha cotton cuts. 100% recommended for authentic unstitched fabrics.',
    },
  },
  firestoreDbId: 'ai-studio-niazclothhousehe-2f3e4db8-6c1d-431a-acbf-143f22a9756b',
};

export function runEnvironmentValidation() {
  const cfg = getEnvConfig();
  const firebaseCfgPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
  const distIndexPath = path.resolve(ROOT_DIR, 'dist', 'index.html');
  const imagesPath = path.resolve(ROOT_DIR, 'public', 'images');

  const warnings: string[] = [];
  const errors: string[] = [];

  if (!fs.existsSync(firebaseCfgPath)) {
    errors.push('firebase-applet-config.json is missing.');
  }
  if (!cfg.geminiApiKey) {
    warnings.push('GEMINI_API_KEY is not configured; AI routes will report unconfigured state.');
  }
  if (!cfg.hasConfiguredSessionSecret && cfg.isProduction) {
    errors.push('ADMIN_SESSION_SECRET (16+ chars) is required in production.');
  } else if (!cfg.hasConfiguredSessionSecret) {
    warnings.push('Ephemeral session key active in development (set ADMIN_SESSION_SECRET for multi-restart persistence).');
  }
  if (cfg.isProduction && !fs.existsSync(distIndexPath)) {
    errors.push('dist/index.html missing in production; run npm run build first.');
  }
  if (!fs.existsSync(imagesPath)) {
    warnings.push('public/images directory missing.');
  }

  return {
    timestamp: new Date().toISOString(),
    environmentMode: cfg.isProduction ? 'PRODUCTION' : cfg.nodeEnv === 'test' ? 'TEST' : 'DEVELOPMENT',
    port: cfg.port,
    overallStatus: errors.length > 0 ? 'FAILED' : warnings.length > 0 ? 'DEGRADED' : 'HEALTHY',
    errors,
    warnings,
    envFlags: {
      NODE_ENV: cfg.nodeEnv,
      GEMINI_API_KEY: Boolean(cfg.geminiApiKey),
      ADMIN_USERNAME: Boolean(cfg.adminUsername),
      ADMIN_PASSWORD: Boolean(cfg.adminPassword),
      ADMIN_SESSION_SECRET: cfg.hasConfiguredSessionSecret,
      PAYMENT_WEBHOOK_SECRET: Boolean(cfg.paymentWebhookSecret),
      PAYFAST_MERCHANT_ID: Boolean(cfg.payfastMerchantId),
    },
  };
}
