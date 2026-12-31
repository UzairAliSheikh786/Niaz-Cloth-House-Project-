import crypto from 'crypto';

export type WalletGatewayKey = 'easypaisa' | 'jazzcash';
export type GatewayEnvMode = 'sandbox' | 'production';
export type NormalizedPaymentOutcome =
  | 'paid'
  | 'pending'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'timeout'
  | 'unconfigured';

export interface GatewayInitiateResult {
  outcome: NormalizedPaymentOutcome;
  gatewayProvider: 'Easypaisa REST API v4' | 'JazzCash MWALLET v2.0';
  environment: GatewayEnvMode;
  merchantTxnRef: string;
  providerOrderId?: string;
  storeId?: string;
  merchantId?: string;
  amountPkr?: number;
  currency?: string;
  gatewayReference?: string;
  responseCode: string;
  responseMessage: string;
  instructions: string;
  expiresAt?: string;
  redirectUrl?: string;
  rawSummary: Record<string, string | number | boolean | null>;
}

export interface GatewayInquiryResult {
  outcome: NormalizedPaymentOutcome;
  merchantTxnRef: string;
  providerOrderId?: string;
  storeId?: string;
  merchantId?: string;
  billReference?: string;
  gatewayReference?: string;
  amountPkr?: number;
  currency?: string;
  responseCode: string;
  responseMessage: string;
  rawSummary: Record<string, string | number | boolean | null>;
}

export interface GatewayRefundResult {
  supported: boolean;
  success: boolean;
  status: 'Processed' | 'Pending Manual Refund' | 'Failed';
  providerConfirmed: boolean;
  providerRefundRef?: string;
  responseCode: string;
  responseMessage: string;
}

export const DEFAULT_GATEWAY_TIMEOUT_MS = 12_000;

/**
 * Validates and normalizes Pakistani mobile wallet numbers to 11-digit local format (03XXXXXXXXX).
 * Returns null if the number is not a valid Pakistani mobile number.
 */
export function normalizePakistaniMobile(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (/^03\d{9}$/.test(digits)) return digits;
  if (/^923\d{9}$/.test(digits)) return `0${digits.slice(2)}`;
  if (/^00923\d{9}$/.test(digits)) return `0${digits.slice(4)}`;
  if (/^3\d{9}$/.test(digits)) return `0${digits}`;
  return null;
}

/**
 * Converts a valid Pakistani mobile number (03XXXXXXXXX) to international format (923XXXXXXXXX).
 */
export function toInternationalPkMobile(normalized03: string): string {
  const local = normalizePakistaniMobile(normalized03);
  if (!local) return '';
  return `92${local.slice(1)}`;
}

/**
 * Masks a phone number for safe logs/receipts (e.g., 0334-***-5636).
 */
export function maskPhoneNumber(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 4)}***${digits.slice(-3)}`;
}

/**
 * Validates last 6 digits of Pakistani CNIC (mandatory for JazzCash MWALLET v2.0).
 */
export function validateCnicLast6(raw: unknown): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}

/**
 * Rejects any client request containing MPIN, wallet PIN, or OTP fields.
 * Niaz Cloth House never collects wallet secrets on its website.
 */
export function containsForbiddenWalletSecretFields(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const forbiddenPattern = /^(mpin|pin|wallet_?pin|otp|one_?time_?password|secret_?pin)$/i;
  for (const key of Object.keys(payload as Record<string, unknown>)) {
    if (forbiddenPattern.test(key)) {
      return key;
    }
  }
  return null;
}

/**
 * Formats a Date into Pakistan Standard Time (UTC+5) YYYYMMDDHHmmss required by JazzCash.
 */
export function formatPktTimestamp(date: Date = new Date()): string {
  const pktMs = date.getTime() + 5 * 60 * 60 * 1000;
  const pkt = new Date(pktMs);
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    pkt.getUTCFullYear(),
    pad(pkt.getUTCMonth() + 1),
    pad(pkt.getUTCDate()),
    pad(pkt.getUTCHours()),
    pad(pkt.getUTCMinutes()),
    pad(pkt.getUTCSeconds()),
  ].join('');
}

/**
 * Generates a unique merchant transaction reference safe for both Easypaisa and JazzCash (<= 20 chars).
 */
export function generateMerchantTxnRef(gateway: WalletGatewayKey, attempt = 1): string {
  const ts = formatPktTimestamp();
  const rnd = crypto.randomBytes(2).toString('hex').toUpperCase();
  const prefix = gateway === 'jazzcash' ? 'T' : 'EP';
  // Example: T20261225141522A1B2 (19 chars) or EP20261225141522A1B (20 chars max)
  if (gateway === 'jazzcash') {
    return `${prefix}${ts}${rnd}`;
  }
  return `${prefix}${ts.slice(2)}${attempt}${rnd}`.slice(0, 20);
}

/**
 * Converts PKR integer/decimal amount to JazzCash paisas integer string (PKR 100.00 -> "10000").
 */
export function pkrToPaisasString(amountPkr: number): string {
  return String(Math.round(amountPkr * 100));
}

/**
 * Converts JazzCash paisas integer string back to PKR.
 */
export function paisasToPkr(paisas: string | number): number {
  const num = Number(paisas);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num) / 100;
}

/**
 * Safe outbound HTTPS POST/GET helper with explicit host allowlist and AbortController timeout.
 */
export async function fetchAllowlistedHttps(
  url: string,
  allowedHosts: readonly string[],
  init: RequestInit,
  timeoutMs = DEFAULT_GATEWAY_TIMEOUT_MS
): Promise<Response> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !allowedHosts.includes(parsed.hostname.toLowerCase())) {
    throw new Error(`Outbound payment request blocked for untrusted host: ${parsed.hostname}`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(parsed.toString(), {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Strips potentially sensitive fields from gateway responses before persisting summaries.
 */
export function buildSafeGatewaySummary(
  source: Record<string, unknown>,
  allowedKeys: readonly string[]
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  for (const key of allowedKeys) {
    if (!(key in source)) continue;
    const val = source[key];
    if (val === null || val === undefined) {
      out[key] = null;
    } else if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      out[key] = typeof val === 'string' ? val.slice(0, 200) : val;
    }
  }
  return out;
}
