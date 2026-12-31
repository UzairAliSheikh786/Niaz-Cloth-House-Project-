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

const EPHEMERAL_DEV_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

export const ALLOWED_PUBLIC_HOSTS = new Set([
  'niazcloth.ai.studio',
  'www.niazcloth.ai.studio',
  'niazclothhouse.com',
  'www.niazclothhouse.com',
]);

const AI_STUDIO_CLOUD_RUN_HOST_REGEX = /^(?:ais-(?:dev|pre)|niaz-cloth-house)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app$/;

export function isAiStudioCloudRunHost(hostname: string): boolean {
  return AI_STUDIO_CLOUD_RUN_HOST_REGEX.test(hostname.trim().toLowerCase());
}

export function getAllowedAppHosts(): Set<string> {
  const hosts = new Set(ALLOWED_PUBLIC_HOSTS);
  const extra = (process.env.ALLOWED_APP_HOSTS || '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter((h) => h.length > 0 && /^[a-z0-9.-]+$/.test(h));
  for (const h of extra) {
    hosts.add(h);
  }
  return hosts;
}

export function isAllowedAppHost(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase();
  if (!clean) return false;
  return getAllowedAppHosts().has(clean) || isAiStudioCloudRunHost(clean);
}

export function isWeakSessionSecret(secret: string): boolean {
  const trimmed = secret.trim();
  if (trimmed.length < 32) return true;
  if (new Set(trimmed).size < 8) return true;
  if (/^(changeme|secret|password|default|admin|placeholder|your[-_])/i.test(trimmed)) return true;
  return false;
}

export function validateAppUrl(rawUrl: string, isProduction: boolean): {
  valid: boolean;
  origin: string | null;
  reason?: string;
} {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return { valid: false, origin: null, reason: 'APP_URL is empty' };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, origin: null, reason: 'APP_URL is not a valid URL' };
  }
  if (parsed.username || parsed.password) {
    return { valid: false, origin: null, reason: 'APP_URL must not contain credentials' };
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLocal = hostname === 'localhost' || hostname === '127.0.0.1';
  if (isProduction && parsed.protocol !== 'https:') {
    return { valid: false, origin: null, reason: 'APP_URL must use https:// in production' };
  }
  if (!isProduction && parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    return { valid: false, origin: null, reason: 'APP_URL must use https:// (or http:// for localhost in dev)' };
  }
  if (!isAllowedAppHost(hostname) && !(!isProduction && isLocal)) {
    return { valid: false, origin: null, reason: `APP_URL hostname '${hostname}' is not in the allowlist` };
  }
  return { valid: true, origin: parsed.origin };
}

export function getEnvConfig() {
  const rawNodeEnv = (process.env.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = rawNodeEnv === 'production';
  const rawPort = Number(process.env.PORT);
  const port = Number.isInteger(rawPort) && rawPort > 0 && rawPort <= 65535
    ? rawPort
    : isProduction
      ? 8080
      : 3000;
  const rawSessionSecret = (process.env.ADMIN_SESSION_SECRET || '').trim();
  const hasConfiguredSessionSecret = isProduction
    ? rawSessionSecret.length >= 32 && !isWeakSessionSecret(rawSessionSecret)
    : rawSessionSecret.length >= 16;
  // Production never falls back to an insecure ephemeral session secret.
  const sessionKey = rawSessionSecret && (!isProduction || hasConfiguredSessionSecret)
    ? crypto.createHmac('sha256', 'nch-1970-session-kdf').update(rawSessionSecret).digest('hex')
    : isProduction
      ? ''
      : EPHEMERAL_DEV_SESSION_SECRET;
  const rawAppUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const appUrlCheck = rawAppUrl ? validateAppUrl(rawAppUrl, isProduction) : { valid: false, origin: null };

  return {
    nodeEnv: rawNodeEnv,
    isProduction,
    port,
    rawAppUrl,
    appUrl: appUrlCheck.valid && appUrlCheck.origin ? appUrlCheck.origin : '',
    geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
    adminUsername: (process.env.ADMIN_USERNAME || '').trim(),
    adminPassword: (process.env.ADMIN_PASSWORD || '').trim(),
    sessionKey,
    hasConfiguredSessionSecret,
    mfaEncryptionKey: (() => {
      const dedicated = (process.env.ADMIN_MFA_ENCRYPTION_KEY || '').trim();
      if (dedicated.length >= 32 && (!isProduction || !isWeakSessionSecret(dedicated))) {
        return dedicated;
      }
      // Production MUST NEVER fall back to ADMIN_SESSION_SECRET for MFA encryption.
      return isProduction ? '' : dedicated || sessionKey;
    })(),
    hasDedicatedMfaEncryptionKey: (() => {
      const dedicated = (process.env.ADMIN_MFA_ENCRYPTION_KEY || '').trim();
      return dedicated.length >= 32 && !isWeakSessionSecret(dedicated);
    })(),
    easypaisa: {
      env: ((process.env.EASYPAISA_ENV || 'sandbox').trim().toLowerCase() === 'production'
        ? 'production'
        : 'sandbox') as 'sandbox' | 'production',
      storeId: (process.env.EASYPAISA_STORE_ID || '').trim(),
      username: (process.env.EASYPAISA_USERNAME || '').trim(),
      password: (process.env.EASYPAISA_PASSWORD || '').trim(),
      accountNum: (process.env.EASYPAISA_ACCOUNT_NUM || '').trim(),
      webhookSecret: (process.env.EASYPAISA_WEBHOOK_SECRET || '').trim(),
      refundEnabled: (process.env.EASYPAISA_REFUND_ENABLED || '').trim().toLowerCase() === 'true',
    },
    jazzcash: {
      env: ((process.env.JAZZCASH_ENV || 'sandbox').trim().toLowerCase() === 'production'
        ? 'production'
        : 'sandbox') as 'sandbox' | 'production',
      merchantId: (process.env.JAZZCASH_MERCHANT_ID || '').trim(),
      password: (process.env.JAZZCASH_PASSWORD || '').trim(),
      integritySalt: (process.env.JAZZCASH_INTEGRITY_SALT || '').trim(),
      returnUrl: (process.env.JAZZCASH_RETURN_URL || '').trim(),
      refundEnabled: (process.env.JAZZCASH_REFUND_ENABLED || '').trim().toLowerCase() === 'true',
    },
    sms: {
      provider: (() => {
        const p = (process.env.SMS_PROVIDER || 'none').trim().toLowerCase();
        if (p === 'veevotech' || p === 'sendpk' || p === 'twilio') return p;
        return 'none';
      })() as 'none' | 'veevotech' | 'sendpk' | 'twilio',
      apiKey: (process.env.SMS_API_KEY || '').trim(),
      apiId: (process.env.SMS_API_ID || '').trim(),
      apiPassword: (process.env.SMS_API_PASSWORD || '').trim(),
      senderId: (process.env.SMS_SENDER_ID || '').trim(),
    },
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
    errors.push('ADMIN_SESSION_SECRET (32+ chars, strong secret) is required in production.');
  } else if (!cfg.hasConfiguredSessionSecret) {
    warnings.push('Ephemeral session key active in development (set ADMIN_SESSION_SECRET for multi-restart persistence).');
  }
  if (cfg.isProduction && (!cfg.adminUsername || !cfg.adminPassword)) {
    errors.push('ADMIN_USERNAME and ADMIN_PASSWORD must be pre-provisioned via environment secrets in production.');
  } else if (cfg.isProduction && cfg.adminPassword.length < 12) {
    errors.push('ADMIN_PASSWORD must be at least 12 characters in production.');
  }
  if (cfg.isProduction && cfg.rawAppUrl) {
    const appUrlCheck = validateAppUrl(cfg.rawAppUrl, true);
    if (!appUrlCheck.valid) {
      errors.push(`Invalid APP_URL in production: ${appUrlCheck.reason}`);
    }
  }
  if (cfg.isProduction && !fs.existsSync(distIndexPath)) {
    errors.push('dist/index.html missing in production; run build first.');
  }
  if (
    cfg.isProduction &&
    cfg.easypaisa.env === 'production' &&
    cfg.easypaisa.storeId &&
    cfg.easypaisa.username &&
    cfg.easypaisa.password &&
    !cfg.easypaisa.webhookSecret
  ) {
    errors.push('EASYPAISA_WEBHOOK_SECRET is required when Easypaisa production API is enabled.');
  }
  if (cfg.isProduction && !cfg.hasDedicatedMfaEncryptionKey) {
    errors.push(
      'ADMIN_MFA_ENCRYPTION_KEY (32+ chars, strong secret distinct from ADMIN_SESSION_SECRET) is required in production.'
    );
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
      ADMIN_MFA_ENCRYPTION_KEY: cfg.hasDedicatedMfaEncryptionKey,
      EASYPAISA_API_CONFIGURED: Boolean(cfg.easypaisa.storeId && cfg.easypaisa.username && cfg.easypaisa.password),
      EASYPAISA_ENV: cfg.easypaisa.env,
      EASYPAISA_WEBHOOK_SECRET: Boolean(cfg.easypaisa.webhookSecret),
      JAZZCASH_API_CONFIGURED: Boolean(cfg.jazzcash.merchantId && cfg.jazzcash.password && cfg.jazzcash.integritySalt),
      JAZZCASH_ENV: cfg.jazzcash.env,
      SMS_PROVIDER: cfg.sms.provider,
    },
  };
}
