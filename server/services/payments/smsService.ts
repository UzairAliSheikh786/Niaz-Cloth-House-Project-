import crypto from 'crypto';
import type { OrderSmsNotificationInfo, SmsDeliveryLogRecord } from '../../../src/types.ts';
import { getEnvConfig } from '../../config/env.ts';
import type { PersistentStore } from '../../store/persistentStore.ts';
import {
  fetchAllowlistedHttps,
  maskPhoneNumber,
  normalizePakistaniMobile,
  toInternationalPkMobile,
} from './types.ts';

const SMS_ALLOWED_HOSTS = {
  veevotech: ['api.veevotech.com'],
  sendpk: ['sendpk.com', 'www.sendpk.com'],
  twilio: ['api.twilio.com'],
} as const;

export function getSmsPublicStatus() {
  const cfg = getEnvConfig().sms;
  let configured = false;
  if (cfg.provider === 'veevotech') {
    configured = Boolean(cfg.apiKey && cfg.senderId);
  } else if (cfg.provider === 'sendpk') {
    configured = Boolean(cfg.apiId && cfg.apiPassword && cfg.senderId);
  } else if (cfg.provider === 'twilio') {
    configured = Boolean(cfg.apiId && cfg.apiKey && cfg.senderId);
  }
  return {
    provider: cfg.provider,
    configured,
    senderConfigured: Boolean(cfg.senderId),
  };
}

/**
 * Sends a deduplicated transactional SMS after a verified payment confirmation or refund.
 * Never claims an SMS was delivered unless the configured provider confirms HTTP 2xx + accepted body.
 */
export async function sendDeduplicatedPaymentSms(
  store: PersistentStore,
  input: {
    orderId: string;
    eventType: 'payment_confirmed' | 'refund_processed' | 'order_confirmed_cod';
    recipientPhone: string;
    amountPkr: number;
    paymentMethod: string;
    transactionRef?: string;
  }
): Promise<OrderSmsNotificationInfo> {
  const dedupeKey = `${input.orderId}:${input.eventType}`;
  const recipientMasked = maskPhoneNumber(input.recipientPhone);

  // Atomically check & reserve dedupeKey inside the mutation queue before any network call
  const reservation = await store.withMutation((state) => {
    const confirmed = state.smsLogs.find((l) => l.dedupeKey === dedupeKey && l.status === 'confirmed');
    if (confirmed) {
      return { action: 'already_confirmed' as const, existing: confirmed };
    }
    if (Array.isArray(state.confirmedSmsDedupeKeys) && state.confirmedSmsDedupeKeys.includes(dedupeKey)) {
      return {
        action: 'already_confirmed' as const,
        existing: {
          provider: getEnvConfig().sms.provider,
          messageId: undefined,
          createdAt: new Date().toISOString(),
          recipientMasked,
        },
      };
    }
    const inFlight = state.smsLogs.find(
      (l) =>
        l.dedupeKey === dedupeKey &&
        l.status === 'skipped' &&
        l.messagePreview === '__IN_FLIGHT__' &&
        Date.now() - new Date(l.createdAt).getTime() < 60_000
    );
    if (inFlight) {
      return { action: 'in_flight' as const, existing: inFlight };
    }
    const reservationId = `sms-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const placeholder: SmsDeliveryLogRecord = {
      id: reservationId,
      dedupeKey,
      orderId: input.orderId,
      eventType: input.eventType,
      provider: getEnvConfig().sms.provider,
      recipientMasked,
      messagePreview: '__IN_FLIGHT__',
      status: 'skipped',
      createdAt: new Date().toISOString(),
    };
    state.smsLogs.unshift(placeholder);
    return { action: 'reserved' as const, reservationId };
  });

  if (reservation.action === 'already_confirmed') {
    return {
      status: 'confirmed',
      provider: reservation.existing.provider,
      messageId: reservation.existing.messageId,
      sentAt: reservation.existing.createdAt,
      recipientMasked: reservation.existing.recipientMasked,
    };
  }
  if (reservation.action === 'in_flight') {
    return {
      status: 'skipped',
      provider: reservation.existing.provider,
      recipientMasked: reservation.existing.recipientMasked,
      error: 'Duplicate concurrent SMS dispatch suppressed.',
    };
  }

  const reservationId = reservation.reservationId;
  const normalizedLocal = normalizePakistaniMobile(input.recipientPhone);
  const cfg = getEnvConfig().sms;
  const providerStatus = getSmsPublicStatus();

  const messageText =
    input.eventType === 'payment_confirmed'
      ? `Niaz Cloth House: Payment of PKR ${Math.round(input.amountPkr).toLocaleString()} received via ${input.paymentMethod} for Order ${input.orderId}.${input.transactionRef ? ` Ref: ${input.transactionRef}.` : ''} Thank you for shopping with us. Help: 0334-6565636`
      : input.eventType === 'order_confirmed_cod'
      ? `Niaz Cloth House: Order ${input.orderId} confirmed (Cash on Delivery - Unpaid). Amount due on delivery: PKR ${Math.round(input.amountPkr).toLocaleString()}. We will contact you before dispatch. Help: 0334-6565636`
      : `Niaz Cloth House: Refund of PKR ${Math.round(input.amountPkr).toLocaleString()} processed for Order ${input.orderId}.${input.transactionRef ? ` Ref: ${input.transactionRef}.` : ''} Support: 0334-6565636`;

  const recordLog = async (info: OrderSmsNotificationInfo) => {
    const entry: SmsDeliveryLogRecord = {
      id: reservationId,
      dedupeKey,
      orderId: input.orderId,
      eventType: input.eventType,
      provider: info.provider,
      recipientMasked,
      messagePreview: messageText.slice(0, 120),
      status: info.status,
      messageId: info.messageId,
      error: info.error,
      createdAt: info.sentAt || new Date().toISOString(),
    };
    await store.withMutation((state) => {
      const idx = state.smsLogs.findIndex((l) => l.id === reservationId);
      if (idx !== -1) {
        state.smsLogs[idx] = entry;
      } else {
        state.smsLogs.unshift(entry);
      }
      if (entry.status === 'confirmed') {
        if (!Array.isArray(state.confirmedSmsDedupeKeys)) {
          state.confirmedSmsDedupeKeys = [];
        }
        if (!state.confirmedSmsDedupeKeys.includes(dedupeKey)) {
          state.confirmedSmsDedupeKeys.push(dedupeKey);
        }
      }
    });
    return info;
  };

  if (!providerStatus.configured) {
    return recordLog({
      status: 'not_configured',
      provider: cfg.provider,
      recipientMasked,
      error:
        cfg.provider === 'none'
          ? 'No SMS gateway configured (set SMS_PROVIDER to veevotech, sendpk, or twilio with credentials in server secrets).'
          : `SMS provider "${cfg.provider}" is missing required credentials or sender ID.`,
    });
  }

  if (!normalizedLocal) {
    return recordLog({
      status: 'skipped',
      provider: cfg.provider,
      recipientMasked,
      error: 'Customer phone number is not a valid Pakistani mobile number (03XXXXXXXXX).',
    });
  }

  const intlNumber = toInternationalPkMobile(normalizedLocal);
  const nowIso = new Date().toISOString();

  try {
    if (cfg.provider === 'veevotech') {
      const resp = await fetchAllowlistedHttps(
        'https://api.veevotech.com/v3/sendsms',
        SMS_ALLOWED_HOSTS.veevotech,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            hash: cfg.apiKey,
            receivernum: intlNumber,
            sendernum: cfg.senderId,
            textmessage: messageText,
          }),
        },
        8000
      );
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      const statusUpper = String(data.STATUS || data.status || '').toUpperCase();
      const confirmed = resp.ok && (statusUpper === 'SUCCESSFUL' || statusUpper === 'SENT' || Boolean(data.message_id));
      return recordLog({
        status: confirmed ? 'confirmed' : 'failed',
        provider: 'veevotech',
        messageId: data.message_id ? String(data.message_id) : undefined,
        sentAt: nowIso,
        recipientMasked,
        error: confirmed ? undefined : String(data.ERROR_DESCRIPTION || data.message || `HTTP ${resp.status}`),
      });
    }

    if (cfg.provider === 'sendpk') {
      const body = new URLSearchParams({
        username: cfg.apiId,
        password: cfg.apiPassword,
        sender: cfg.senderId,
        mobile: intlNumber,
        message: messageText,
        format: 'json',
      });
      const resp = await fetchAllowlistedHttps(
        'https://sendpk.com/api/sms.php',
        SMS_ALLOWED_HOSTS.sendpk,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: body.toString(),
        },
        8000
      );
      const text = await resp.text();
      const confirmed = resp.ok && /"success"\s*:\s*true|\bOK\b|\bsent\b/i.test(text);
      let messageId: string | undefined;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        if (parsed.id || parsed.message_id) messageId = String(parsed.id || parsed.message_id);
      } catch {
        // plain-text OK response
      }
      return recordLog({
        status: confirmed ? 'confirmed' : 'failed',
        provider: 'sendpk',
        messageId,
        sentAt: nowIso,
        recipientMasked,
        error: confirmed ? undefined : text.slice(0, 140) || `HTTP ${resp.status}`,
      });
    }

    if (cfg.provider === 'twilio') {
      const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.apiId)}/Messages.json`;
      const authHeader = Buffer.from(`${cfg.apiId}:${cfg.apiKey}`, 'utf8').toString('base64');
      const body = new URLSearchParams({
        To: `+${intlNumber}`,
        From: cfg.senderId,
        Body: messageText,
      });
      const resp = await fetchAllowlistedHttps(
        endpoint,
        SMS_ALLOWED_HOSTS.twilio,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
        },
        8000
      );
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      const confirmed = resp.ok && Boolean(data.sid);
      return recordLog({
        status: confirmed ? 'confirmed' : 'failed',
        provider: 'twilio',
        messageId: data.sid ? String(data.sid) : undefined,
        sentAt: nowIso,
        recipientMasked,
        error: confirmed ? undefined : String(data.message || `HTTP ${resp.status}`),
      });
    }
  } catch (err) {
    return recordLog({
      status: 'failed',
      provider: cfg.provider,
      sentAt: nowIso,
      recipientMasked,
      error: err instanceof Error && err.name === 'AbortError' ? 'SMS request timed out.' : 'SMS gateway unreachable.',
    });
  }

  return recordLog({
    status: 'not_configured',
    provider: cfg.provider,
    recipientMasked,
    error: 'Unsupported SMS provider.',
  });
}
