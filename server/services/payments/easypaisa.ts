import crypto from 'crypto';
import { getEnvConfig, timingSafeCompare } from '../../config/env.ts';
import {
  buildSafeGatewaySummary,
  fetchAllowlistedHttps,
  type GatewayEnvMode,
  type GatewayInitiateResult,
  type GatewayInquiryResult,
  type GatewayRefundResult,
  type NormalizedPaymentOutcome,
} from './types.ts';

const EASYPAISA_ALLOWED_HOSTS: Record<GatewayEnvMode, readonly string[]> = {
  sandbox: ['easypaystg.easypaisa.com.pk'],
  production: ['easypay.easypaisa.com.pk'],
};

const EASYPAISA_BASE_URLS: Record<GatewayEnvMode, string> = {
  sandbox: 'https://easypaystg.easypaisa.com.pk/easypay-service/rest/v4',
  production: 'https://easypay.easypaisa.com.pk/easypay-service/rest/v4',
};

const EASYPAISA_RESPONSE_CODES: Record<string, { outcome: NormalizedPaymentOutcome; message: string }> = {
  '0000': {
    outcome: 'pending',
    message: 'Easypaisa accepted the request; awaiting explicit PAID/SETTLED status confirmation.',
  },
  '0001': { outcome: 'failed', message: 'Easypaisa system error. Please try again.' },
  '0002': { outcome: 'failed', message: 'Required transaction field missing.' },
  '0003': { outcome: 'failed', message: 'Invalid transaction amount or format.' },
  '0004': { outcome: 'cancelled', message: 'Transaction cancelled by customer.' },
  '0005': { outcome: 'failed', message: 'Merchant account is not active on Easypaisa.' },
  '0006': { outcome: 'failed', message: 'Order ID already exists or duplicate request.' },
  '0007': { outcome: 'expired', message: 'Transaction authorization expired.' },
  '0008': { outcome: 'pending', message: 'Transaction is pending customer wallet authorization.' },
  '0010': { outcome: 'failed', message: 'Invalid merchant API credentials.' },
  '0011': { outcome: 'failed', message: 'Transaction limit exceeded on Easypaisa wallet.' },
  '0013': { outcome: 'failed', message: 'Insufficient balance in Easypaisa wallet.' },
  '0014': { outcome: 'failed', message: 'Easypaisa mobile account does not exist.' },
  '0017': { outcome: 'failed', message: 'Incomplete merchant information configured.' },
  '0018': { outcome: 'cancelled', message: 'Transaction declined or cancelled on customer handset.' },
};

const EASYPAISA_SAFE_KEYS = [
  'orderId',
  'storeId',
  'transactionId',
  'transactionStatus',
  'transactionAmount',
  'currency',
  'transactionCurrency',
  'currencyCode',
  'responseCode',
  'responseDesc',
  'paymentToken',
  'paymentTokenExpiryDateTime',
  'paidDateTime',
] as const;

export function isEasypaisaConfigured(): boolean {
  const cfg = getEnvConfig().easypaisa;
  return Boolean(cfg.storeId && cfg.username && cfg.password);
}

export function getEasypaisaPublicStatus() {
  const cfg = getEnvConfig().easypaisa;
  const configured = isEasypaisaConfigured();
  return {
    apiConfigured: configured,
    environment: cfg.env,
    mode: configured ? 'api' : 'manual_tid',
    refundApiSupported: configured && cfg.refundEnabled,
    baseUrlHost: new URL(EASYPAISA_BASE_URLS[cfg.env]).hostname,
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
  };
}

function buildCredentialsHeader(username: string, password: string): string {
  return Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
}

function parseEasypaisaAmount(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : undefined;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function mapEasypaisaOutcome(responseCode: string, txStatus?: string): {
  outcome: NormalizedPaymentOutcome;
  message: string;
} {
  const upperStatus = String(txStatus || '').trim().toUpperCase();
  if (upperStatus === 'PAID' || upperStatus === 'SETTLED') {
    return { outcome: 'paid', message: 'Payment confirmed as PAID by Easypaisa.' };
  }
  if (upperStatus === 'CANCELLED' || upperStatus === 'CANCELED') {
    return { outcome: 'cancelled', message: 'Payment cancelled by customer in Easypaisa.' };
  }
  if (upperStatus === 'EXPIRED') {
    return { outcome: 'expired', message: 'Payment authorization request expired.' };
  }
  if (upperStatus === 'FAILED' || upperStatus === 'DROPPED' || upperStatus === 'REVERSED') {
    return { outcome: 'failed', message: `Easypaisa reported status: ${upperStatus}.` };
  }
  if (upperStatus === 'PENDING' || upperStatus === 'INITIATED' || upperStatus === 'UNPAID') {
    return {
      outcome: 'pending',
      message: 'Awaiting customer confirmation on Easypaisa mobile app / USSD prompt.',
    };
  }
  return (
    EASYPAISA_RESPONSE_CODES[responseCode] || {
      outcome: 'failed',
      message: `Easypaisa returned unrecognized response code (${responseCode || 'empty'}).`,
    }
  );
}

/**
 * Initiates a Mobile Account (MA) pull payment request via Easypay REST API v4.
 * Note: MPIN/OTP prompt happens exclusively inside the customer's Easypaisa app / Telenor USSD prompt.
 */
export async function initiateEasypaisaMA(input: {
  merchantTxnRef: string;
  amountPkr: number;
  mobileAccountNo: string;
  emailAddress: string;
}): Promise<GatewayInitiateResult> {
  const cfg = getEnvConfig().easypaisa;
  const env = cfg.env;

  if (!isEasypaisaConfigured()) {
    return {
      outcome: 'unconfigured',
      gatewayProvider: 'Easypaisa REST API v4',
      environment: env,
      merchantTxnRef: input.merchantTxnRef,
      responseCode: 'NOT_CONFIGURED',
      responseMessage:
        'Easypaisa API merchant credentials are not configured on this server. Add EASYPAISA_STORE_ID, EASYPAISA_USERNAME, and EASYPAISA_PASSWORD in server secrets.',
      instructions:
        'Online Easypaisa wallet push is awaiting merchant API credentials. Please choose Cash on Delivery or complete verified manual wallet transfer.',
      rawSummary: { configured: false, environment: env },
    };
  }

  const endpoint = `${EASYPAISA_BASE_URLS[env]}/initiate-ma-transaction`;
  const payload = {
    orderId: input.merchantTxnRef,
    storeId: cfg.storeId,
    transactionAmount: Number(input.amountPkr).toFixed(2),
    transactionType: 'MA',
    mobileAccountNo: input.mobileAccountNo,
    emailAddress: input.emailAddress || 'orders@niazclothhouse.com',
  };

  try {
    const resp = await fetchAllowlistedHttps(endpoint, EASYPAISA_ALLOWED_HOSTS[env], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Credentials: buildCredentialsHeader(cfg.username, cfg.password),
      },
      body: JSON.stringify(payload),
    });

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const responseCode = String(data.responseCode || '');
    const responseDesc = String(data.responseDesc || '');
    const txId = data.transactionId ? String(data.transactionId) : undefined;
    const mapped = mapEasypaisaOutcome(responseCode, String(data.transactionStatus || ''));
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    const returnedStoreId = data.storeId !== undefined ? String(data.storeId).trim() : undefined;
    const returnedOrderId = data.orderId !== undefined ? String(data.orderId).trim() : undefined;
    const returnedAmount = parseEasypaisaAmount(data.transactionAmount);
    const hasIdentityMismatch =
      (returnedStoreId !== undefined && returnedStoreId !== '' && returnedStoreId !== cfg.storeId) ||
      (returnedOrderId !== undefined && returnedOrderId !== '' && returnedOrderId !== input.merchantTxnRef) ||
      (returnedAmount !== undefined && Math.abs(returnedAmount - input.amountPkr) > 0.009);

    const rawInitCurrency = data.currency ?? data.transactionCurrency ?? data.currencyCode;
    const explicitInitCurrency =
      rawInitCurrency !== undefined && rawInitCurrency !== null && String(rawInitCurrency).trim() !== ''
        ? String(rawInitCurrency).trim().toUpperCase()
        : undefined;
    const txStatusUpper = String(data.transactionStatus || '').trim().toUpperCase();
    const explicitPaidStatus = txStatusUpper === 'PAID' || txStatusUpper === 'SETTLED';

    // Only treat initiation as paid when HTTP is 2xx, responseCode is 0000,
    // transactionStatus is explicitly PAID/SETTLED, and no identity/amount/currency mismatch exists.
    const outcome: NormalizedPaymentOutcome = !resp.ok
      ? 'failed'
      : hasIdentityMismatch
      ? 'pending'
      : explicitPaidStatus && responseCode === '0000'
      ? 'paid'
      : mapped.outcome === 'paid'
      ? 'pending'
      : mapped.outcome;

    return {
      outcome,
      gatewayProvider: 'Easypaisa REST API v4',
      environment: env,
      merchantTxnRef: input.merchantTxnRef,
      providerOrderId: returnedOrderId || undefined,
      storeId: returnedStoreId || undefined,
      amountPkr: returnedAmount,
      currency: explicitInitCurrency,
      gatewayReference: txId,
      responseCode: responseCode || `HTTP_${resp.status}`,
      responseMessage: hasIdentityMismatch
        ? 'Easypaisa initiation response did not match order reference, store ID, or exact amount. Held for verification.'
        : responseCode === '0000' && outcome === 'pending' && !explicitPaidStatus
        ? 'Easypaisa returned code 0000 without an explicit PAID/SETTLED transactionStatus. Held safely as Pending Verification.'
        : responseDesc || mapped.message,
      instructions:
        outcome === 'paid'
          ? 'Payment verified successfully by Easypaisa.'
          : outcome === 'pending'
          ? 'Open your Easypaisa app or respond to the official Easypaisa prompt on your mobile phone to authorize this payment. Never enter your MPIN on this website.'
          : responseDesc || mapped.message,
      expiresAt,
      rawSummary: buildSafeGatewaySummary(data, EASYPAISA_SAFE_KEYS),
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      outcome: isTimeout ? 'timeout' : 'pending',
      gatewayProvider: 'Easypaisa REST API v4',
      environment: env,
      merchantTxnRef: input.merchantTxnRef,
      responseCode: isTimeout ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR',
      responseMessage: isTimeout
        ? 'Easypaisa gateway did not respond before timeout. Your order is held as Pending Verification — do NOT pay twice before checking status.'
        : 'Unable to reach Easypaisa gateway right now. Order remains Pending Verification.',
      instructions:
        'Please wait a moment and click "Check Payment Status" before retrying so you are never charged twice.',
      rawSummary: { errorType: isTimeout ? 'timeout' : 'network_error' },
    };
  }
}

/**
 * Queries real-time transaction status directly from Easypaisa REST API v4.
 */
export async function inquireEasypaisaTransaction(merchantTxnRef: string): Promise<GatewayInquiryResult> {
  const cfg = getEnvConfig().easypaisa;
  const env = cfg.env;

  if (!isEasypaisaConfigured()) {
    return {
      outcome: 'unconfigured',
      merchantTxnRef,
      responseCode: 'NOT_CONFIGURED',
      responseMessage: 'Easypaisa API credentials are not configured on this server.',
      rawSummary: { configured: false },
    };
  }

  const endpoint = `${EASYPAISA_BASE_URLS[env]}/inquire-transaction`;
  const payload: Record<string, string> = {
    orderId: merchantTxnRef,
    storeId: cfg.storeId,
  };
  if (cfg.accountNum) {
    payload.accountNum = cfg.accountNum;
  }

  try {
    const resp = await fetchAllowlistedHttps(endpoint, EASYPAISA_ALLOWED_HOSTS[env], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Credentials: buildCredentialsHeader(cfg.username, cfg.password),
      },
      body: JSON.stringify(payload),
    });

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const responseCode = String(data.responseCode || '').trim();
    const txStatus = String(data.transactionStatus || '').trim();
    const mapped = mapEasypaisaOutcome(responseCode, txStatus);
    const parsedAmount = parseEasypaisaAmount(data.transactionAmount);
    const providerOrderId = data.orderId !== undefined && String(data.orderId).trim()
      ? String(data.orderId).trim()
      : undefined;
    const providerStoreId = data.storeId !== undefined && String(data.storeId).trim()
      ? String(data.storeId).trim()
      : undefined;

    // Never mark an order paid from a non-2xx HTTP response or non-0000 responseCode.
    const verifiedOutcome: NormalizedPaymentOutcome = !resp.ok
      ? 'pending'
      : mapped.outcome === 'paid' && responseCode !== '0000'
      ? 'pending'
      : mapped.outcome;

    const rawCurrency =
      data.currency ?? data.transactionCurrency ?? data.currencyCode;
    const explicitCurrency =
      rawCurrency !== undefined && rawCurrency !== null && String(rawCurrency).trim() !== ''
        ? String(rawCurrency).trim().toUpperCase()
        : undefined;

    return {
      outcome: verifiedOutcome,
      merchantTxnRef,
      providerOrderId,
      storeId: providerStoreId,
      gatewayReference: data.transactionId ? String(data.transactionId) : undefined,
      amountPkr: parsedAmount,
      currency: explicitCurrency,
      responseCode: responseCode || `HTTP_${resp.status}`,
      responseMessage: String(data.responseDesc || mapped.message),
      rawSummary: buildSafeGatewaySummary(data, EASYPAISA_SAFE_KEYS),
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      outcome: isTimeout ? 'timeout' : 'pending',
      merchantTxnRef,
      responseCode: isTimeout ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR',
      responseMessage: isTimeout
        ? 'Easypaisa inquiry timed out. Please retry inquiry shortly.'
        : 'Unable to reach Easypaisa inquiry service right now.',
      rawSummary: { errorType: isTimeout ? 'timeout' : 'network_error' },
    };
  }
}

/**
 * Verifies Easypaisa webhook/IPN signature using HMAC-SHA256 and timing-safe comparison.
 * Uses only EASYPAISA_WEBHOOK_SECRET (never falls back to EASYPAISA_HASH_KEY).
 */
export function verifyEasypaisaWebhookSignature(rawPayload: string, providedSignature: string): boolean {
  const secret = getEnvConfig().easypaisa.webhookSecret;
  if (!secret || !providedSignature) return false;
  const trimmed = providedSignature.trim();
  if (!trimmed) return false;
  const expectedHex = crypto.createHmac('sha256', secret).update(rawPayload).digest('hex');
  const expectedB64 = crypto.createHmac('sha256', secret).update(rawPayload).digest('base64');
  return (
    timingSafeCompare(trimmed.toLowerCase(), expectedHex.toLowerCase()) ||
    timingSafeCompare(trimmed, expectedB64)
  );
}

/**
 * Standard Easypay REST API v4 does not expose a public merchant reversal endpoint.
 * Unless Easypaisa enables enterprise reversal API for the merchant account, refunds are recorded
 * as Pending Manual Refund for execution in the Easypaisa Merchant Portal.
 */
export async function refundEasypaisaTransaction(input: {
  merchantTxnRef: string;
  amountPkr: number;
  reason: string;
}): Promise<GatewayRefundResult> {
  const cfg = getEnvConfig().easypaisa;
  if (!cfg.refundEnabled || !isEasypaisaConfigured()) {
    return {
      supported: false,
      success: false,
      status: 'Pending Manual Refund',
      providerConfirmed: false,
      responseCode: 'MANUAL_PORTAL_REQUIRED',
      responseMessage:
        'Standard Easypaisa REST API v4 does not expose automated merchant reversals. Complete this refund inside the Easypaisa Merchant Portal / Settlement Desk using the transaction reference.',
    };
  }

  const endpoint = `${EASYPAISA_BASE_URLS[cfg.env]}/reverse-transaction`;
  try {
    const resp = await fetchAllowlistedHttps(endpoint, EASYPAISA_ALLOWED_HOSTS[cfg.env], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Credentials: buildCredentialsHeader(cfg.username, cfg.password),
      },
      body: JSON.stringify({
        orderId: input.merchantTxnRef,
        storeId: cfg.storeId,
        transactionAmount: Number(input.amountPkr).toFixed(2),
        reason: input.reason.slice(0, 120),
      }),
    });
    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const code = String(data.responseCode || '');
    const ok = resp.ok && code === '0000';
    return {
      supported: true,
      success: ok,
      status: ok ? 'Processed' : 'Failed',
      providerConfirmed: ok,
      providerRefundRef: data.transactionId ? String(data.transactionId) : undefined,
      responseCode: code || `HTTP_${resp.status}`,
      responseMessage: String(data.responseDesc || (ok ? 'Easypaisa reversal confirmed.' : 'Easypaisa reversal rejected.')),
    };
  } catch (err) {
    return {
      supported: true,
      success: false,
      status: 'Pending Manual Refund',
      providerConfirmed: false,
      responseCode: err instanceof Error && err.name === 'AbortError' ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR',
      responseMessage: 'Easypaisa reversal API request timed out; verify in Easypaisa Merchant Portal before retrying.',
    };
  }
}
