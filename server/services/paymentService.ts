import crypto from 'crypto';
import type { OrderPaymentStatus, PaymentTransactionRecord, RefundRecord } from '../../src/types.ts';
import { getEnvConfig, timingSafeCompare } from '../config/env.ts';
import { sanitizeString } from '../middleware/security.ts';
import type { PersistentStore } from '../store/persistentStore.ts';
import { DomainOrder } from '../../src/core/domain/OrderState.ts';

export class PaymentServiceError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function createPaymentService(store: PersistentStore) {
  function getGatewayCapabilities() {
    const cfg = getEnvConfig();
    const settings = store.getSnapshot().storeSettings;
    return {
      cashOnDelivery: { enabled: true, settlementType: 'COD (Pending Collection)' },
      easypaisa: {
        enabled: true,
        accountNumber: settings.easypaisaNumber,
        accountTitle: settings.easypaisaTitle,
        settlementType: 'Manual TID Verification',
      },
      jazzcash: {
        enabled: true,
        accountNumber: settings.jazzcashNumber,
        accountTitle: settings.jazzcashTitle,
        settlementType: 'Manual TID Verification',
      },
      bankTransfer: {
        enabled: true,
        settlementType: 'IBFT / Raast Verification',
      },
      whatsappDirect: {
        enabled: true,
        whatsappNumber: settings.whatsapp,
        settlementType: 'Concierge Verification',
      },
      onlineCardGateway: {
        enabled: Boolean(cfg.payfastMerchantId && cfg.paymentWebhookSecret),
        webhookProtected: Boolean(cfg.paymentWebhookSecret),
        provider: cfg.payfastMerchantId ? 'PayFast 1Link (Webhook Verified)' : 'Not Configured',
      },
    };
  }

  async function processSignedWebhook(input: {
    provider: string;
    rawPayload: string;
    signatureHeader: string;
    body: any;
  }) {
    const cfg = getEnvConfig();
    if (!cfg.paymentWebhookSecret) {
      throw new PaymentServiceError(503, 'Payment webhook secret is not configured on this server.');
    }

    const sig = String(input.signatureHeader || '').trim();
    if (!sig) {
      throw new PaymentServiceError(401, 'Missing webhook signature.');
    }

    const expectedSig = crypto
      .createHmac('sha256', cfg.paymentWebhookSecret)
      .update(input.rawPayload)
      .digest('hex');

    if (!timingSafeCompare(sig, expectedSig)) {
      throw new PaymentServiceError(401, 'Webhook signature verification failed.');
    }

    const orderId = sanitizeString(input.body?.orderId, 64);
    const eventStatus = sanitizeString(input.body?.status, 32).toUpperCase();
    const externalReference = sanitizeString(input.body?.transactionId || input.body?.gatewayReference, 120);
    const paidAmount = Number(input.body?.amountPkr);

    return store.withMutation((state) => {
      const orderIdx = state.orders.findIndex((o) => o.id === orderId);
      if (orderIdx === -1) {
        throw new PaymentServiceError(404, `Order '${orderId}' not found.`);
      }
      const order = state.orders[orderIdx];
      if (!Number.isFinite(paidAmount) || paidAmount < order.total) {
        throw new PaymentServiceError(400, 'Paid webhook amount does not match authoritative order total.');
      }

      const nowIso = new Date().toISOString();
      const tx = state.paymentTransactions.find((t) => t.orderId === order.id);

      if (eventStatus === 'PAID' || eventStatus === 'SUCCESS' || eventStatus === 'SETTLED') {
        order.paymentDetails = {
          ...(order.paymentDetails || {}),
          paymentStatus: 'Paid',
          gatewayReference: externalReference || order.paymentDetails?.gatewayReference,
          paidAt: nowIso,
        };

        const domain = new DomainOrder(order);
        if (domain.getStatus() === 'Pending' && domain.canTransitionTo('Confirmed')) {
          domain.transitionTo('Confirmed', `Webhook:${input.provider}`, 'webhook', `Verified gateway ref ${externalReference}`);
        }
        state.orders[orderIdx] = domain.toOrder();

        if (tx) {
          tx.status = 'Settled';
          tx.externalReference = externalReference || tx.externalReference;
          tx.verifiedAt = nowIso;
          tx.verifiedBy = `webhook:${input.provider}`;
          tx.reconciled = true;
        }
        return { order: state.orders[orderIdx], settled: true };
      }

      if (eventStatus === 'FAILED') {
        order.paymentDetails = {
          ...(order.paymentDetails || {}),
          paymentStatus: 'Failed',
          gatewayReference: externalReference,
        };
        const domain = new DomainOrder(order);
        if (domain.canTransitionTo('Failed')) {
          domain.transitionTo('Failed', `Webhook:${input.provider}`, 'webhook', 'Gateway reported payment failure');
        }
        state.orders[orderIdx] = domain.toOrder();
        if (tx) {
          tx.status = 'Failed';
          tx.externalReference = externalReference || tx.externalReference;
        }
        return { order: state.orders[orderIdx], settled: false };
      }

      throw new PaymentServiceError(400, 'Unsupported webhook event status.');
    });
  }

  async function reconcileTransaction(input: {
    transactionId: string;
    targetStatus: 'Settled' | 'Failed' | 'Pending Verification';
    externalReference?: string;
    adminUsername: string;
  }): Promise<{ transaction: PaymentTransactionRecord; orderPaymentStatus: OrderPaymentStatus }> {
    return store.withMutation((state) => {
      const tx = state.paymentTransactions.find((t) => t.id === input.transactionId);
      if (!tx) {
        throw new PaymentServiceError(404, 'Payment transaction record not found.');
      }

      const nowIso = new Date().toISOString();
      tx.status = input.targetStatus;
      if (input.externalReference) {
        tx.externalReference = sanitizeString(input.externalReference, 120);
      }
      tx.verifiedAt = nowIso;
      tx.verifiedBy = input.adminUsername;
      tx.reconciled = input.targetStatus === 'Settled';

      const orderIdx = state.orders.findIndex((o) => o.id === tx.orderId);
      let mappedStatus: OrderPaymentStatus = 'Pending Verification';
      if (input.targetStatus === 'Settled') mappedStatus = 'Paid';
      if (input.targetStatus === 'Failed') mappedStatus = 'Failed';

      if (orderIdx !== -1) {
        const order = state.orders[orderIdx];
        order.paymentDetails = {
          ...(order.paymentDetails || {}),
          paymentStatus: mappedStatus,
          transactionId: tx.externalReference || order.paymentDetails?.transactionId,
          paidAt: input.targetStatus === 'Settled' ? nowIso : order.paymentDetails?.paidAt,
        };
        const domain = new DomainOrder(order);
        if (input.targetStatus === 'Settled' && domain.getStatus() === 'Pending' && domain.canTransitionTo('Confirmed')) {
          domain.transitionTo('Confirmed', input.adminUsername, 'admin', `Payment verified (${tx.id})`);
        }
        state.orders[orderIdx] = domain.toOrder();
      }

      return { transaction: tx, orderPaymentStatus: mappedStatus };
    });
  }

  async function recordRefund(input: {
    orderId: string;
    amountPkr: number;
    reason: string;
    adminUsername: string;
  }): Promise<RefundRecord> {
    const cleanReason = sanitizeString(input.reason, 240);
    const amount = Number(input.amountPkr);
    if (!cleanReason || !Number.isFinite(amount) || amount <= 0) {
      throw new PaymentServiceError(400, 'Valid positive refund amount and reason are required.');
    }

    return store.withMutation((state) => {
      const orderIdx = state.orders.findIndex((o) => o.id === input.orderId);
      if (orderIdx === -1) {
        throw new PaymentServiceError(404, 'Order not found for refund.');
      }
      const order = state.orders[orderIdx];
      const existingRefundsTotal = state.refunds
        .filter((r) => r.orderId === order.id)
        .reduce((sum, r) => sum + r.amountPkr, 0);

      if (existingRefundsTotal + amount > order.total) {
        throw new PaymentServiceError(
          400,
          `Refund exceeds order total (Remaining refundable: PKR ${(order.total - existingRefundsTotal).toLocaleString()}).`
        );
      }

      const tx = state.paymentTransactions.find((t) => t.orderId === order.id);
      const refund: RefundRecord = {
        id: `ref-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        orderId: order.id,
        transactionId: tx?.id,
        amountPkr: Math.round(amount),
        reason: cleanReason,
        status: 'Processed',
        processedBy: input.adminUsername,
        createdAt: new Date().toISOString(),
      };
      state.refunds.unshift(refund);

      const newTotalRefunded = existingRefundsTotal + refund.amountPkr;
      const isFullRefund = newTotalRefunded >= order.total;
      order.paymentDetails = {
        ...(order.paymentDetails || {}),
        paymentStatus: isFullRefund ? 'Refunded' : 'Partially Refunded',
      };
      order.auditEvents = [
        ...(order.auditEvents || []),
        {
          id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: refund.createdAt,
          actor: input.adminUsername,
          actorRole: 'admin',
          toStatus: order.status,
          action: `${isFullRefund ? 'Full' : 'Partial'} refund of PKR ${refund.amountPkr.toLocaleString()} processed (${cleanReason})`,
        },
      ];

      if (isFullRefund && tx) {
        tx.status = 'Refunded';
      }

      return refund;
    });
  }

  return {
    getGatewayCapabilities,
    processSignedWebhook,
    reconcileTransaction,
    recordRefund,
  };
}
