import crypto from 'crypto';
import { getEnvConfig, timingSafeCompare } from '../../config/env.ts';
import {
  buildSafeGatewaySummary,
  fetchAllowlistedHttps,
  formatPktTimestamp,
  paisasToPkr,
  pkrToPaisasString,
  type GatewayEnvMode,
  type GatewayInitiateResult,
  type GatewayInquiryResult,
  type GatewayRefundResult,
  type NormalizedPaymentOutcome,
} from './types.ts';

const JAZZCASH_ALLOWED_HOSTS: Record<GatewayEnvMode, readonly string[]> = {
  sandbox: ['sandbox.jazzcash.com.pk'],
  production: ['payments.jazzcash.com.pk'],
};

const JAZZCASH_BASE_URLS: Record<GatewayEnvMode, string> = {
  sandbox: 'https://sandbox.jazzcash.com.pk/ApplicationAPI/API',
  production: 'https://payments.jazzcash.com.pk/ApplicationAPI/API',
};

const JAZZCASH_RESPONSE_CODES: Record<string, { outcome: NormalizedPaymentOutcome; message: string }> = {
  '000': { outcome: 'paid', message: 'Transaction approved and confirmed by JazzCash.' },
  '121': { outcome: 'paid', message: 'Transaction completed successfully per JazzCash inquiry.' },
  '124': { outcome: 'pending', message: 'Transaction is pending customer MPIN authorization in JazzCash app.' },
  '157': { outcome: 'pending', message: 'Transaction is awaiting confirmation from JazzCash.' },
  '200': { outcome: 'pending', message: 'Transaction received and pending final status.' },
  '101': { outcome: 'failed', message: 'Invalid field value submitted to JazzCash.' },
  '110': { outcome: 'failed', message: 'Invalid merchant credentials configured.' },
  '111': { outcome: 'failed', message: 'Invalid JazzCash secure hash signature.' },
  '115': { outcome: 'failed', message: 'Transaction amount exceeds wallet limit.' },
  '118': { outcome: 'failed', message: 'Insufficient balance in JazzCash wallet.' },
  '120': { outcome: 'failed', message: 'Duplicate transaction reference number.' },
  '122': { outcome: 'failed', message: 'Invalid mobile number or CNIC digits for JazzCash account.' },
  '123': { outcome: 'cancelled', message: 'Customer cancelled the JazzCash authorization prompt.' },
  '125': { outcome: 'expired', message: 'JazzCash authorization request expired.' },
  '199': { outcome: 'failed', message: 'JazzCash transaction failed or invalid merchant configuration.' },
  '210': { outcome: 'failed', message: 'Invalid JazzCash transaction status response.' },
  '999': { outcome: 'failed', message: 'JazzCash service error. Please try again shortly.' },
};

const JAZZCASH_SAFE_KEYS = [
  'pp_MerchantID',
  'pp_TxnRefNo',
  'pp_Amount',
  'pp_TxnCurrency',
  'pp_TxnDateTime',
  'pp_TxnType',
  'pp_BillReference',
  'pp_ResponseCode',
  'pp_ResponseMessage',
  'pp_RetreivalReferenceNo',
  'pp_AuthCode',
  'pp_Status',
  'pp_PaymentResponseCode',
  'pp_PaymentResponseMessage',
  'pp_RefundAmount',
] as const;

export function isJazzCashConfigured(): boolean {
  const cfg = getEnvConfig().jazzcash;
  return Boolean(cfg.merchantId && cfg.password && cfg.integritySalt);
}

export function getJazzCashPublicStatus() {
  const cfg = getEnvConfig().jazzcash;
  const configured = isJazzCashConfigured();
  return {
    apiConfigured: configured,
    environment: cfg.env,
    mode: configured ? 'api' : 'manual_tid',
    // Disabled until provider confirms Refund API access and approved merchant flow (do not request MPIN prematurely).
    refundApiSupported: false,
    baseUrlHost: new URL(JAZZCASH_BASE_URLS[cfg.env]).hostname,
    webhookSecretConfigured: Boolean(cfg.integritySalt),
  };
}

/**
 * Generates canonical JazzCash HMAC-SHA256 pp_SecureHash:
 * 1. Collect all non-empty `pp_*` keys excluding `pp_SecureHash`
 * 2. Sort keys ascending (ASCII order)
 * 3. Concatenate values joined by `&`, prepended with `${integritySalt}&`
 * 4. Compute HMAC-SHA256 with `integritySalt` and return uppercase hex
 */
export function buildJazzCashSecureHash(
  params: Record<string, unknown>,
  integritySalt: string
): string {
  const keys = Object.keys(params)
    .filter((k) => k.startsWith('pp_') && k !== 'pp_SecureHash')
    .filter((k) => params[k] !== undefined && params[k] !== null && String(params[k]) !== '')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const valueString = keys.map((k) => String(params[k])).join('&');
  const hashInput = `${integritySalt}&${valueString}`;

  return crypto
    .createHmac('sha256', integritySalt)
    .update(hashInput, 'utf8')
    .digest('hex')
    .toUpperCase();
}

/**
 * Verifies an incoming JazzCash callback/IPN payload using timing-safe HMAC-SHA256 comparison.
 */
export function verifyJazzCashSecureHash(payload: Record<string, unknown>): boolean {
  const salt = getEnvConfig().jazzcash.integritySalt;
  const receivedHash = String(payload.pp_SecureHash || '').trim().toUpperCase();
  if (!salt || !receivedHash) return false;
  const expectedHash = buildJazzCashSecureHash(payload, salt);
  return timingSafeCompare(receivedHash, expectedHash);
}

function parseJazzCashPaisas(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const str = String(raw).trim();
  if (!/^\d+$/.test(str)) return undefined;
  const pkr = paisasToPkr(str);
  return Number.isFinite(pkr) && pkr > 0 ? pkr : undefined;
}

function mapNonPaidStatus(paymentStatus?: string): {
  outcome: NormalizedPaymentOutcome;
  message: string;
} | null {
  const upperStatus = String(paymentStatus || '').trim().toUpperCase();
  if (upperStatus === 'PENDING' || upperStatus === 'INPROGRESS') {
    return { outcome: 'pending', message: 'Awaiting customer MPIN approval in JazzCash app.' };
  }
  if (upperStatus === 'CANCELLED' || upperStatus === 'CANCELED') {
    return { outcome: 'cancelled', message: 'Customer cancelled JazzCash payment.' };
  }
  if (upperStatus === 'EXPIRED') {
    return { outcome: 'expired', message: 'JazzCash payment authorization expired.' };
  }
  if (upperStatus === 'FAILED' || upperStatus === 'REJECTED' || upperStatus === 'REVERSED') {
    return { outcome: 'failed', message: `JazzCash reported status: ${upperStatus}.` };
  }
  return null;
}

function mapJazzCashNonPaidCode(code: string): {
  outcome: NormalizedPaymentOutcome;
  message: string;
} {
  const entry = JAZZCASH_RESPONSE_CODES[code];
  if (entry && entry.outcome !== 'paid') {
    return entry;
  }
  return {
    outcome: 'failed',
    message: `JazzCash declined or returned code ${code || 'UNKNOWN'}.`,
  };
}

/**
 * Initiates a JazzCash Mobile Wallet (MWALLET) v2.0 REST payment request.
 * Note: Customer MPIN entry occurs solely on the customer's JazzCash mobile prompt.
 */
export async function initiateJazzCashMWallet(input: {
  orderId: string;
  merchantTxnRef: string;
  amountPkr: number;
  mobileNumber: string;
  cnicLast6: string;
  description: string;
}): Promise<GatewayInitiateResult> {
  const cfg = getEnvConfig().jazzcash;
  const env = cfg.env;

  if (!isJazzCashConfigured()) {
    return {
      outcome: 'unconfigured',
      gatewayProvider: 'JazzCash MWALLET v2.0',
      environment: env,
      merchantTxnRef: input.merchantTxnRef,
      responseCode: 'NOT_CONFIGURED',
      responseMessage:
        'JazzCash API merchant credentials are not configured on this server. Add JAZZCASH_MERCHANT_ID, JAZZCASH_PASSWORD, and JAZZCASH_INTEGRITY_SALT in server secrets.',
      instructions:
        'Online JazzCash wallet push is awaiting merchant API credentials. Please choose Cash on Delivery or complete verified manual wallet transfer.',
      rawSummary: { configured: false, environment: env },
    };
  }

  const now = new Date();
  const expiry = new Date(now.getTime() + 60 * 60 * 1000);
  const endpoint = `${JAZZCASH_BASE_URLS[env]}/2.0/Purchase/DoMWalletTransaction`;

  const params: Record<string, string> = {
    pp_Amount: pkrToPaisasString(input.amountPkr),
    pp_BillReference: input.orderId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20),
    pp_CNIC: input.cnicLast6,
    pp_Description: input.description.replace(/[^a-zA-Z0-9 ._-]/g, '').slice(0, 100) || 'Niaz Cloth House Order',
    pp_Language: 'EN',
    pp_MerchantID: cfg.merchantId,
    pp_MobileNumber: input.mobileNumber,
    pp_Password: cfg.password,
    pp_TxnCurrency: 'PKR',
    pp_TxnDateTime: formatPktTimestamp(now),
    pp_TxnExpiryDateTime: formatPktTimestamp(expiry),
    pp_TxnRefNo: input.merchantTxnRef,
    pp_TxnType: 'MWALLET',
    pp_Version: '2.0',
  };

  if (cfg.returnUrl) {
    params.pp_ReturnURL = cfg.returnUrl;
  }

  params.pp_SecureHash = buildJazzCashSecureHash(params, cfg.integritySalt);

  try {
    const resp = await fetchAllowlistedHttps(endpoint, JAZZCASH_ALLOWED_HOSTS[env], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
    });

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const responseCode = String(data.pp_ResponseCode || '').trim();
    const responseMessage = String(data.pp_ResponseMessage || '').trim();
    const statusStr = String(data.pp_Status || '').trim().toUpperCase();
    const rrn = data.pp_RetreivalReferenceNo ? String(data.pp_RetreivalReferenceNo).trim() : undefined;

    if (!resp.ok) {
      return {
        outcome: 'failed',
        gatewayProvider: 'JazzCash MWALLET v2.0',
        environment: env,
        merchantTxnRef: input.merchantTxnRef,
        gatewayReference: rrn,
        responseCode: responseCode || `HTTP_${resp.status}`,
        responseMessage: responseMessage || `JazzCash initiation returned HTTP ${resp.status}.`,
        instructions: responseMessage || 'JazzCash could not initiate this payment right now.',
        expiresAt: expiry.toISOString(),
        rawSummary: buildSafeGatewaySummary(data, JAZZCASH_SAFE_KEYS),
      };
    }

    // Verify response integrity hash whenever present
    if (data.pp_SecureHash && !verifyJazzCashSecureHash(data)) {
      return {
        outcome: 'pending',
        gatewayProvider: 'JazzCash MWALLET v2.0',
        environment: env,
        merchantTxnRef: input.merchantTxnRef,
        gatewayReference: rrn,
        responseCode: 'INVALID_RESPONSE_HASH',
        responseMessage:
          'JazzCash response signature could not be verified. Order held safely as Pending Verification.',
        instructions: 'Do not pay again until status inquiry verifies this transaction.',
        expiresAt: expiry.toISOString(),
        rawSummary: buildSafeGatewaySummary(data, JAZZCASH_SAFE_KEYS),
      };
    }

    // Verify echoed identity & exact amount fields when returned by provider
    const returnedMerchantId = data.pp_MerchantID !== undefined ? String(data.pp_MerchantID).trim() : '';
    const returnedTxnRef = data.pp_TxnRefNo !== undefined ? String(data.pp_TxnRefNo).trim() : '';
    const returnedCurrency = data.pp_TxnCurrency !== undefined ? String(data.pp_TxnCurrency).trim().toUpperCase() : '';
    const returnedAmount = data.pp_Amount !== undefined ? parseJazzCashPaisas(data.pp_Amount) : undefined;
    const hasMismatch =
      (returnedMerchantId !== '' && returnedMerchantId !== cfg.merchantId) ||
      (returnedTxnRef !== '' && returnedTxnRef !== input.merchantTxnRef) ||
      (returnedCurrency !== '' && returnedCurrency !== 'PKR') ||
      (data.pp_Amount !== undefined &&
        (returnedAmount === undefined || Math.abs(returnedAmount - input.amountPkr) > 0.009));

    if (hasMismatch) {
      return {
        outcome: 'pending',
        gatewayProvider: 'JazzCash MWALLET v2.0',
        environment: env,
        merchantTxnRef: input.merchantTxnRef,
        gatewayReference: rrn,
        responseCode: 'RESPONSE_MISMATCH',
        responseMessage:
          'JazzCash initiation response did not match merchant ID, transaction reference, currency, or exact amount. Held for verification.',
        instructions: 'Do not pay again until server-to-server inquiry verifies this transaction.',
        expiresAt: expiry.toISOString(),
        rawSummary: buildSafeGatewaySummary(data, JAZZCASH_SAFE_KEYS),
      };
    }

    const nonPaidStatus = mapNonPaidStatus(statusStr);
    let outcome: NormalizedPaymentOutcome;
    let message = responseMessage;

    // Never mark paid solely from pp_Status === COMPLETED.
    // Initiation paid outcome requires HTTP 2xx, pp_ResponseCode === '000', valid pp_SecureHash, and non-conflicting status.
    if (nonPaidStatus) {
      outcome = nonPaidStatus.outcome;
      message = message || nonPaidStatus.message;
    } else if (responseCode === '000') {
      if (!data.pp_SecureHash) {
        outcome = 'pending';
        message =
          'JazzCash initiation response omitted pp_SecureHash. Held safely as Pending Verification pending server inquiry.';
      } else {
        outcome = 'paid';
        message = message || 'Transaction approved and confirmed by JazzCash.';
      }
    } else {
      const mapped = mapJazzCashNonPaidCode(responseCode);
      outcome = mapped.outcome;
      message = message || mapped.message;
    }

    return {
      outcome,
      gatewayProvider: 'JazzCash MWALLET v2.0',
      environment: env,
      merchantTxnRef: input.merchantTxnRef,
      providerOrderId: returnedTxnRef || undefined,
      merchantId: returnedMerchantId || undefined,
      amountPkr: returnedAmount,
      currency: returnedCurrency || undefined,
      gatewayReference: rrn,
      responseCode:
        responseCode === '000' && outcome === 'pending' && !data.pp_SecureHash
          ? 'MISSING_RESPONSE_HASH'
          : responseCode || `HTTP_${resp.status}`,
      responseMessage: message,
      instructions:
        outcome === 'paid'
          ? 'Payment verified successfully by JazzCash.'
          : outcome === 'pending'
          ? 'Open your JazzCash app or approve the official JazzCash prompt on your mobile phone. Never share or enter your MPIN on this website.'
          : message,
      expiresAt: expiry.toISOString(),
      rawSummary: buildSafeGatewaySummary(data, JAZZCASH_SAFE_KEYS),
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      outcome: isTimeout ? 'timeout' : 'pending',
      gatewayProvider: 'JazzCash MWALLET v2.0',
      environment: env,
      merchantTxnRef: input.merchantTxnRef,
      responseCode: isTimeout ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR',
      responseMessage: isTimeout
        ? 'JazzCash gateway timed out. Order is held as Pending Verification — check status before retrying.'
        : 'Unable to reach JazzCash gateway right now. Order remains Pending Verification.',
      instructions:
        'Please wait a moment and click "Check Payment Status" before attempting another payment.',
      rawSummary: { errorType: isTimeout ? 'timeout' : 'network_error' },
    };
  }
}

/**
 * Performs live server-to-server status inquiry via JazzCash PaymentInquiry/Inquire API.
 */
export async function inquireJazzCashTransaction(merchantTxnRef: string): Promise<GatewayInquiryResult> {
  const cfg = getEnvConfig().jazzcash;
  const env = cfg.env;

  if (!isJazzCashConfigured()) {
    return {
      outcome: 'unconfigured',
      merchantTxnRef,
      responseCode: 'NOT_CONFIGURED',
      responseMessage: 'JazzCash API credentials are not configured on this server.',
      rawSummary: { configured: false },
    };
  }

  const endpoint = `${JAZZCASH_BASE_URLS[env]}/PaymentInquiry/Inquire`;
  const params: Record<string, string> = {
    pp_MerchantID: cfg.merchantId,
    pp_Password: cfg.password,
    pp_TxnRefNo: merchantTxnRef,
  };
  params.pp_SecureHash = buildJazzCashSecureHash(params, cfg.integritySalt);

  try {
    const resp = await fetchAllowlistedHttps(endpoint, JAZZCASH_ALLOWED_HOSTS[env], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
    });

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const apiCode = String(data.pp_ResponseCode || '').trim();
    const paymentCode = String(data.pp_PaymentResponseCode || '').trim();
    const paymentMsg = String(data.pp_PaymentResponseMessage || data.pp_ResponseMessage || '').trim();
    const statusStr = String(data.pp_Status || '').trim().toUpperCase();
    const providerOrderId =
      data.pp_TxnRefNo !== undefined && String(data.pp_TxnRefNo).trim()
        ? String(data.pp_TxnRefNo).trim()
        : undefined;
    const merchantId =
      data.pp_MerchantID !== undefined && String(data.pp_MerchantID).trim()
        ? String(data.pp_MerchantID).trim()
        : undefined;
    const billReference =
      data.pp_BillReference !== undefined && String(data.pp_BillReference).trim()
        ? String(data.pp_BillReference).trim()
        : undefined;
    const amountPkr = parseJazzCashPaisas(data.pp_Amount);
    const currency =
      data.pp_TxnCurrency !== undefined && String(data.pp_TxnCurrency).trim()
        ? String(data.pp_TxnCurrency).trim().toUpperCase()
        : undefined;
    const rrn = data.pp_RetreivalReferenceNo ? String(data.pp_RetreivalReferenceNo).trim() : undefined;
    const safeSummary = buildSafeGatewaySummary(data, JAZZCASH_SAFE_KEYS);

    // 1. Reject any non-2xx HTTP response regardless of body status fields
    if (!resp.ok) {
      return {
        outcome: 'pending',
        merchantTxnRef,
        providerOrderId,
        merchantId,
        billReference,
        gatewayReference: rrn,
        amountPkr,
        currency,
        responseCode: `HTTP_${resp.status}`,
        responseMessage: paymentMsg || `JazzCash inquiry returned HTTP ${resp.status}.`,
        rawSummary: safeSummary,
      };
    }

    // 2. Verify inquiry response pp_SecureHash strictly
    if (!data.pp_SecureHash) {
      return {
        outcome: 'pending',
        merchantTxnRef,
        providerOrderId,
        merchantId,
        billReference,
        gatewayReference: rrn,
        amountPkr,
        currency,
        responseCode: 'MISSING_RESPONSE_HASH',
        responseMessage: 'JazzCash inquiry response is missing required pp_SecureHash.',
        rawSummary: safeSummary,
      };
    }
    if (!verifyJazzCashSecureHash(data)) {
      return {
        outcome: 'pending',
        merchantTxnRef,
        providerOrderId,
        merchantId,
        billReference,
        gatewayReference: rrn,
        amountPkr,
        currency,
        responseCode: 'INVALID_RESPONSE_HASH',
        responseMessage: 'JazzCash inquiry response signature verification failed.',
        rawSummary: safeSummary,
      };
    }

    // 3. API pp_ResponseCode === '000' alone NEVER means payment success.
    // Settlement requires API '000' + pp_PaymentResponseCode === '121' + explicit Completed/Paid status.
    if (apiCode !== '000') {
      const nonPaid = mapJazzCashNonPaidCode(apiCode);
      return {
        outcome: nonPaid.outcome,
        merchantTxnRef,
        providerOrderId,
        merchantId,
        billReference,
        gatewayReference: rrn,
        amountPkr,
        currency,
        responseCode: apiCode || 'MISSING_API_RESPONSE_CODE',
        responseMessage: paymentMsg || nonPaid.message,
        rawSummary: safeSummary,
      };
    }

    if (!paymentCode) {
      return {
        outcome: 'pending',
        merchantTxnRef,
        providerOrderId,
        merchantId,
        billReference,
        gatewayReference: rrn,
        amountPkr,
        currency,
        responseCode: 'MISSING_PAYMENT_RESPONSE_CODE',
        responseMessage:
          paymentMsg || 'JazzCash inquiry returned API code 000 without pp_PaymentResponseCode.',
        rawSummary: safeSummary,
      };
    }

    const nonPaidStatus = mapNonPaidStatus(statusStr);
    let outcome: NormalizedPaymentOutcome;
    let effectiveCode = paymentCode;
    let effectiveMessage = paymentMsg;

    if (paymentCode === '121') {
      if (statusStr === 'COMPLETED' || statusStr === 'PAID') {
        outcome = 'paid';
        effectiveMessage = effectiveMessage || 'Transaction completed and verified by JazzCash inquiry.';
      } else if (nonPaidStatus) {
        outcome = nonPaidStatus.outcome;
        effectiveMessage = effectiveMessage || nonPaidStatus.message;
      } else {
        // Missing or unrecognized payment status must NEVER be interpreted as Paid
        outcome = 'pending';
        effectiveCode = 'MISSING_PAYMENT_STATUS';
        effectiveMessage =
          effectiveMessage || 'JazzCash inquiry omitted a confirmed Completed/Paid pp_Status.';
      }
    } else if (nonPaidStatus) {
      outcome = nonPaidStatus.outcome;
      effectiveMessage = effectiveMessage || nonPaidStatus.message;
    } else if (JAZZCASH_RESPONSE_CODES[paymentCode] && JAZZCASH_RESPONSE_CODES[paymentCode].outcome !== 'paid') {
      outcome = JAZZCASH_RESPONSE_CODES[paymentCode].outcome;
      effectiveMessage = effectiveMessage || JAZZCASH_RESPONSE_CODES[paymentCode].message;
    } else {
      // Any code other than '121' (including '000' or unknown/malformed codes) cannot mark Paid
      outcome = 'pending';
      effectiveCode = 'MALFORMED_PAYMENT_RESPONSE_CODE';
      effectiveMessage =
        effectiveMessage || `Unrecognized JazzCash inquiry payment code (${paymentCode}).`;
    }

    return {
      outcome,
      merchantTxnRef,
      providerOrderId,
      merchantId,
      billReference,
      gatewayReference: rrn,
      amountPkr,
      currency,
      responseCode: effectiveCode,
      responseMessage: effectiveMessage,
      rawSummary: safeSummary,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      outcome: isTimeout ? 'timeout' : 'pending',
      merchantTxnRef,
      responseCode: isTimeout ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR',
      responseMessage: isTimeout
        ? 'JazzCash inquiry timed out. Please retry shortly.'
        : 'Unable to reach JazzCash inquiry API.',
      rawSummary: { errorType: isTimeout ? 'timeout' : 'network_error' },
    };
  }
}

/**
 * JazzCash API refunds remain disabled by default until the provider confirms
 * Refund API access and the approved secure contract (do not request merchant MPIN prematurely).
 */
export async function refundJazzCashTransaction(input: {
  merchantTxnRef: string;
  amountPkr: number;
}): Promise<GatewayRefundResult> {
  const cfg = getEnvConfig().jazzcash;
  const env = cfg.env;

  if (!cfg.refundEnabled || !isJazzCashConfigured()) {
    return {
      supported: false,
      success: false,
      status: 'Pending Manual Refund',
      providerConfirmed: false,
      responseCode: !isJazzCashConfigured() ? 'NOT_CONFIGURED' : 'REFUND_API_DISABLED',
      responseMessage:
        'Automated JazzCash refunds are disabled until official provider refund API activation and contract flow are confirmed. Process refund manually in the JazzCash Business Portal.',
    };
  }

  const endpoint = `${JAZZCASH_BASE_URLS[env]}/2.0/Purchase/Refund/MobileAccount`;
  const params: Record<string, string> = {
    pp_TxnRefNo: input.merchantTxnRef,
    pp_Amount: pkrToPaisasString(input.amountPkr),
    pp_TxnCurrency: 'PKR',
    pp_MerchantID: cfg.merchantId,
    pp_Password: cfg.password,
  };
  params.pp_SecureHash = buildJazzCashSecureHash(params, cfg.integritySalt);

  try {
    const resp = await fetchAllowlistedHttps(endpoint, JAZZCASH_ALLOWED_HOSTS[env], {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(params),
    });

    const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
    const code = String(data.pp_ResponseCode || '').trim();
    const msg = String(data.pp_ResponseMessage || '').trim();
    const hashValid = Boolean(data.pp_SecureHash) && verifyJazzCashSecureHash(data);
    const returnedMerchantId = data.pp_MerchantID !== undefined ? String(data.pp_MerchantID).trim() : '';
    const returnedTxnRef = data.pp_TxnRefNo !== undefined ? String(data.pp_TxnRefNo).trim() : '';
    const identityOk =
      (!returnedMerchantId || returnedMerchantId === cfg.merchantId) &&
      (!returnedTxnRef || returnedTxnRef === input.merchantTxnRef);
    const ok = resp.ok && hashValid && identityOk && code === '000';

    return {
      supported: true,
      success: ok,
      status: ok ? 'Processed' : !hashValid || !identityOk ? 'Pending Manual Refund' : 'Failed',
      providerConfirmed: ok,
      providerRefundRef: data.pp_RetreivalReferenceNo ? String(data.pp_RetreivalReferenceNo).trim() : undefined,
      responseCode: !hashValid
        ? 'INVALID_REFUND_HASH'
        : !identityOk
        ? 'REFUND_IDENTITY_MISMATCH'
        : code || `HTTP_${resp.status}`,
      responseMessage: !hashValid
        ? 'JazzCash refund response signature could not be verified; confirm manually in JazzCash Business Portal.'
        : !identityOk
        ? 'JazzCash refund response merchant ID or reference did not match; confirm manually.'
        : msg || (ok ? 'JazzCash refund confirmed.' : 'JazzCash refund rejected.'),
    };
  } catch (err) {
    return {
      supported: true,
      success: false,
      status: 'Pending Manual Refund',
      providerConfirmed: false,
      responseCode: err instanceof Error && err.name === 'AbortError' ? 'NETWORK_TIMEOUT' : 'NETWORK_ERROR',
      responseMessage: 'JazzCash refund API timed out. Verify in JazzCash Business Portal before retrying.',
    };
  }
}
