import crypto from 'crypto';
import type {
  Order,
  OrderPaymentStatus,
  PaymentTransactionRecord,
  RefundRecord,
} from '../../src/types.ts';
import { getEnvConfig, timingSafeCompare } from '../config/env.ts';
import { sanitizeString } from '../middleware/security.ts';
import type { PersistentStore } from '../store/persistentStore.ts';
import { DomainOrder } from '../../src/core/domain/OrderState.ts';
import {
  getEasypaisaPublicStatus,
  initiateEasypaisaMA,
  inquireEasypaisaTransaction,
  isEasypaisaConfigured,
  refundEasypaisaTransaction,
  verifyEasypaisaWebhookSignature,
} from './payments/easypaisa.ts';
import {
  getJazzCashPublicStatus,
  initiateJazzCashMWallet,
  inquireJazzCashTransaction,
  isJazzCashConfigured,
  refundJazzCashTransaction,
  verifyJazzCashSecureHash,
} from './payments/jazzcash.ts';
import { getSmsPublicStatus, sendDeduplicatedPaymentSms } from './payments/smsService.ts';
import {
  canTransitionPaymentTxStatus,
  findDuplicateTidConflict,
  resolveTidProviderFamily,
} from './payments/tidUtils.ts';
import {
  containsForbiddenWalletSecretFields,
  generateMerchantTxnRef,
  normalizePakistaniMobile,
  validateCnicLast6,
  type NormalizedPaymentOutcome,
  type WalletGatewayKey,
} from './payments/types.ts';
import { logSecurityEvent } from './securityLogger.ts';

export class PaymentServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, message: string, code = 'PAYMENT_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function createPaymentService(store: PersistentStore) {
  function getGatewayCapabilities() {
    const settings = store.getSnapshot().storeSettings;
    const ep = getEasypaisaPublicStatus();
    const jc = getJazzCashPublicStatus();
    const sms = getSmsPublicStatus();
    const livePaymentsConfigured =
      (ep.apiConfigured && ep.environment === 'production') ||
      (jc.apiConfigured && jc.environment === 'production');
    const advanceDiscountEnabled = settings.advancePaymentDiscountEnabled !== false;
    const advanceDiscountPercent: 3 | 5 =
      Number(settings.advancePaymentDiscountPercent) === 5 ? 5 : 3;

    return {
      livePaymentsConfigured,
      advancePaymentDiscount: {
        enabled: advanceDiscountEnabled,
        percent: advanceDiscountPercent,
        eligibleMethods: ['EasyPaisa', 'JazzCash'],
      },
      cashOnDelivery: { enabled: true, settlementType: 'COD (Pending Collection)' },
      easypaisa: {
        enabled: true,
        apiConfigured: ep.apiConfigured,
        environment: ep.environment,
        mode: ep.mode,
        refundApiSupported: ep.refundApiSupported,
        accountNumber: settings.easypaisaNumber,
        accountTitle: settings.easypaisaTitle,
        settlementType: ep.apiConfigured
          ? `Easypaisa REST API v4 (${ep.environment})`
          : 'Manual TID Verification (API credentials pending)',
      },
      jazzcash: {
        enabled: true,
        apiConfigured: jc.apiConfigured,
        environment: jc.environment,
        mode: jc.mode,
        refundApiSupported: jc.refundApiSupported,
        accountNumber: settings.jazzcashNumber,
        accountTitle: settings.jazzcashTitle,
        settlementType: jc.apiConfigured
          ? `JazzCash MWALLET v2.0 (${jc.environment})`
          : 'Manual TID Verification (API credentials pending)',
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
        enabled: false,
        webhookProtected: false,
        provider: 'Disabled (Easypaisa & JazzCash only)',
      },
      smsNotifications: sms,
    };
  }

  function mapOutcomeToOrderPaymentStatus(outcome: NormalizedPaymentOutcome): OrderPaymentStatus {
    switch (outcome) {
      case 'paid':
        return 'Paid';
      case 'cancelled':
        return 'Cancelled';
      case 'expired':
        return 'Expired';
      case 'failed':
        return 'Failed';
      case 'timeout':
      case 'pending':
      case 'unconfigured':
      default:
        return 'Pending Verification';
    }
  }

  function mapOutcomeToTxStatus(
    outcome: NormalizedPaymentOutcome
  ): PaymentTransactionRecord['status'] {
    switch (outcome) {
      case 'paid':
        return 'Settled';
      case 'cancelled':
        return 'Cancelled';
      case 'expired':
        return 'Expired';
      case 'failed':
        return 'Failed';
      default:
        return 'Pending Verification';
    }
  }

  function phoneMatchesOrder(order: Order, rawPhone?: string): boolean {
    const cleanPhone = String(rawPhone || '').replace(/\D/g, '');
    if (cleanPhone.length < 7) return false;
    const suffix = cleanPhone.slice(-7);
    const customerDigits = String(order.customer?.phone || '').replace(/\D/g, '');
    const waDigits = String(order.customer?.whatsapp || '').replace(/\D/g, '');
    return (
      (customerDigits.length >= 7 && timingSafeCompare(customerDigits.slice(-7), suffix)) ||
      (waDigits.length >= 7 && timingSafeCompare(waDigits.slice(-7), suffix))
    );
  }

  /**
   * Idempotently applies a verified gateway outcome to an Order and its PaymentTransactionRecord.
   * NEVER downgrades an already-Paid/Settled order back to Pending or Failed.
   */
  async function applyVerifiedOutcome(input: {
    orderId: string;
    merchantTxnRef?: string;
    gatewayProvider: 'Easypaisa REST API v4' | 'JazzCash MWALLET v2.0';
    environment: 'sandbox' | 'production';
    outcome: NormalizedPaymentOutcome;
    gatewayReference?: string;
    responseCode: string;
    responseMessage: string;
    verifiedBy: string;
    amountPkrFromProvider?: number;
    currencyFromProvider?: string;
    storeIdFromProvider?: string;
    expectedStoreId?: string;
    merchantIdFromProvider?: string;
    expectedMerchantId?: string;
    billReferenceFromProvider?: string;
    expectedBillReference?: string;
    providerOrderId?: string;
    requireExactAmount?: boolean;
    requireStoreId?: boolean;
    requireMerchantId?: boolean;
    requireCurrency?: boolean;
    requireProviderOrderId?: boolean;
    expiresAt?: string;
    correlationId?: string;
  }): Promise<{
    order: Order;
    transaction?: PaymentTransactionRecord;
    alreadyPaid: boolean;
    newlyPaid: boolean;
    mismatchDetected: boolean;
  }> {
    const result = await store.withMutation((state) => {
      const idx = state.orders.findIndex((o) => o.id === input.orderId);
      if (idx === -1) {
        throw new PaymentServiceError(404, `Order '${input.orderId}' not found.`, 'ORDER_NOT_FOUND');
      }
      const order = state.orders[idx];
      const existingPaid =
        order.paymentDetails?.paymentStatus === 'Paid' ||
        order.paymentDetails?.paymentStatus === 'Refunded' ||
        order.paymentDetails?.paymentStatus === 'Partially Refunded';

      // Locate matching transaction strictly by merchantTxnRef when provided —
      // NEVER fall back to an unrelated newest transaction when an explicit ref does not match.
      const tx = input.merchantTxnRef
        ? state.paymentTransactions.find(
            (t) => t.orderId === order.id && t.merchantTxnRef === input.merchantTxnRef
          )
        : state.paymentTransactions.find((t) => t.orderId === order.id);

      // Strict idempotency: never downgrade a paid order or settled transaction
      if (existingPaid || (tx && tx.status === 'Settled')) {
        return {
          order,
          transaction: tx,
          alreadyPaid: true,
          newlyPaid: false,
          mismatchDetected: false,
        };
      }

      // Atomic provider-scoped TID uniqueness check for external gateway references (P1-01)
      if (input.gatewayReference) {
        const dupConflict = findDuplicateTidConflict(state, {
          providerOrMethod: input.gatewayProvider,
          rawTid: input.gatewayReference,
          excludeOrderId: order.id,
          excludeTxId: tx?.id,
        });
        if (dupConflict) {
          logSecurityEvent({
            event: 'duplicate_tid_attempt',
            outcome: 'blocked',
            level: 'WARN',
            correlationId: input.correlationId,
            actor: input.verifiedBy,
            orderId: order.id,
            provider: resolveTidProviderFamily(input.gatewayProvider),
            reason: 'Gateway transaction reference already assigned to another order.',
            metadata: { conflictingOrderId: dupConflict.orderId },
          });
          throw new PaymentServiceError(
            409,
            'External gateway transaction reference is already linked to another order.',
            'DUPLICATE_TRANSACTION_ID'
          );
        }
      }

      const nowIso = new Date().toISOString();

      // Verify store ID / merchant ID, order reference, bill ref, currency, and exact amount
      let mismatchDetected = false;
      let mismatchReason: string | undefined;
      if (
        input.expectedStoreId &&
        (input.requireStoreId || input.storeIdFromProvider !== undefined) &&
        input.storeIdFromProvider !== input.expectedStoreId
      ) {
        mismatchDetected = true;
        mismatchReason = `Store ID mismatch: expected ${input.expectedStoreId}, provider reported ${input.storeIdFromProvider || 'missing'}.`;
      } else if (
        input.expectedMerchantId &&
        (input.requireMerchantId || input.merchantIdFromProvider !== undefined) &&
        input.merchantIdFromProvider !== input.expectedMerchantId
      ) {
        mismatchDetected = true;
        mismatchReason = `Merchant ID mismatch: expected ${input.expectedMerchantId}, provider reported ${input.merchantIdFromProvider || 'missing'}.`;
      } else if (
        input.merchantTxnRef &&
        (input.requireProviderOrderId || input.providerOrderId !== undefined) &&
        input.providerOrderId !== input.merchantTxnRef
      ) {
        mismatchDetected = true;
        mismatchReason = `Order reference mismatch: expected ${input.merchantTxnRef}, provider reported ${input.providerOrderId || 'missing'}.`;
      } else if (
        input.expectedBillReference &&
        input.billReferenceFromProvider !== undefined &&
        input.billReferenceFromProvider !== input.expectedBillReference
      ) {
        mismatchDetected = true;
        mismatchReason = `Bill reference mismatch: expected ${input.expectedBillReference}, provider reported ${input.billReferenceFromProvider}.`;
      } else if (input.requireCurrency && !input.currencyFromProvider) {
        mismatchDetected = true;
        mismatchReason = `Currency verification failed: provider did not return transaction currency for order ${order.id}.`;
      } else if (
        input.currencyFromProvider &&
        input.currencyFromProvider.toUpperCase() !== 'PKR'
      ) {
        mismatchDetected = true;
        mismatchReason = `Currency mismatch: expected PKR, provider reported ${input.currencyFromProvider}.`;
      } else if (
        input.requireExactAmount &&
        input.outcome === 'paid' &&
        (input.amountPkrFromProvider === undefined ||
          !Number.isFinite(input.amountPkrFromProvider) ||
          input.amountPkrFromProvider <= 0)
      ) {
        mismatchDetected = true;
        mismatchReason = `Amount verification failed: provider did not return a valid positive transaction amount for order ${order.id}.`;
      } else if (
        input.amountPkrFromProvider !== undefined &&
        Math.abs(input.amountPkrFromProvider - order.total) > 0.009
      ) {
        mismatchDetected = true;
        mismatchReason = `Amount mismatch: order total PKR ${order.total}, provider reported PKR ${input.amountPkrFromProvider}.`;
      }

      const effectiveOutcome: NormalizedPaymentOutcome =
        input.outcome === 'paid' && mismatchDetected
          ? 'pending'
          : mismatchDetected
          ? 'pending'
          : input.outcome;
      const nextPaymentStatus = mapOutcomeToOrderPaymentStatus(effectiveOutcome);
      const nextCandidateTxStatus = mismatchDetected
        ? 'Pending Verification'
        : mapOutcomeToTxStatus(effectiveOutcome);

      // Enforce explicit payment transaction state machine (P1-03)
      if (tx && !canTransitionPaymentTxStatus(tx.status, nextCandidateTxStatus)) {
        logSecurityEvent({
          event: 'payment_mismatch',
          outcome: 'blocked',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: input.verifiedBy,
          orderId: order.id,
          provider: input.gatewayProvider,
          reason: `Rejected invalid payment state transition from ${tx.status} to ${nextCandidateTxStatus}.`,
        });
        throw new PaymentServiceError(
          409,
          `Invalid payment state transition from '${tx.status}' to '${nextCandidateTxStatus}'.`,
          'INVALID_PAYMENT_TRANSITION'
        );
      }

      if (mismatchDetected) {
        logSecurityEvent({
          event: 'payment_mismatch',
          outcome: 'flagged',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: input.verifiedBy,
          orderId: order.id,
          provider: input.gatewayProvider,
          reason: mismatchReason || 'Provider inquiry data did not match authoritative order.',
        });
      }

      const newlyPaid = effectiveOutcome === 'paid';

      const expectedPkr = order.expectedAmountPkr ?? order.total;
      const receivedOnPaid = newlyPaid
        ? Number.isFinite(input.amountPkrFromProvider) && (input.amountPkrFromProvider as number) > 0
          ? Number(input.amountPkrFromProvider)
          : expectedPkr
        : order.verifiedAmountReceivedPkr ?? 0;
      const balanceOnUpdate = newlyPaid ? 0 : expectedPkr;

      if (newlyPaid) {
        order.expectedAmountPkr = expectedPkr;
        order.verifiedAmountReceivedPkr = receivedOnPaid;
        order.balanceDuePkr = 0;
        order.overpaymentPkr = 0;
      }

      order.paymentDetails = {
        ...(order.paymentDetails || {}),
        gatewayProvider: input.gatewayProvider,
        gatewayEnvironment: input.environment,
        merchantTxnRef: input.merchantTxnRef || order.paymentDetails?.merchantTxnRef,
        gatewayReference: input.gatewayReference || order.paymentDetails?.gatewayReference,
        transactionId:
          input.gatewayReference || input.merchantTxnRef || order.paymentDetails?.transactionId,
        gatewayResponseCode: input.responseCode,
        gatewayResponseMessage: mismatchReason || input.responseMessage,
        paymentStatus: nextPaymentStatus,
        paidAt: newlyPaid ? nowIso : order.paymentDetails?.paidAt,
        cancelledAt: effectiveOutcome === 'cancelled' ? nowIso : order.paymentDetails?.cancelledAt,
        expiresAt: input.expiresAt || order.paymentDetails?.expiresAt,
        failureReason:
          effectiveOutcome === 'failed' || effectiveOutcome === 'cancelled' || effectiveOutcome === 'expired'
            ? input.responseMessage
            : undefined,
        mismatchFlag: mismatchDetected,
        mismatchReason,
        expectedAmountPkr: expectedPkr,
        verifiedAmountReceivedPkr: receivedOnPaid,
        balanceDuePkr: balanceOnUpdate,
        overpaymentPkr: newlyPaid ? 0 : order.paymentDetails?.overpaymentPkr ?? 0,
        overpaymentFlag: newlyPaid ? false : order.paymentDetails?.overpaymentFlag ?? false,
      };

      const domain = new DomainOrder(order);
      if (newlyPaid && domain.getStatus() === 'Pending' && domain.canTransitionTo('Confirmed')) {
        domain.transitionTo(
          'Confirmed',
          input.verifiedBy,
          'webhook',
          `Verified ${input.gatewayProvider} payment (${input.gatewayReference || input.merchantTxnRef})`
        );
      } else if (
        newlyPaid &&
        domain.getStatus() === 'Failed'
      ) {
        domain.confirmVerifiedPaymentRetry(
          input.verifiedBy,
          `Verified payment retry via ${input.gatewayProvider} (${input.gatewayReference || input.merchantTxnRef})`
        );
        state.orders[idx] = domain.toOrder();
      } else {
        order.auditEvents = [
          ...(order.auditEvents || []),
          {
            id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: nowIso,
            actor: input.verifiedBy,
            actorRole: 'system',
            toStatus: order.status,
            action: mismatchDetected
              ? `Payment mismatch flagged: ${mismatchReason}`
              : `${input.gatewayProvider} status: ${nextPaymentStatus} (${input.responseCode})`,
          },
        ];
        state.orders[idx] = domain.toOrder();
      }
      if (newlyPaid && order.status === 'Pending') {
        state.orders[idx] = domain.toOrder();
      }

      if (tx) {
        tx.provider = input.gatewayProvider;
        tx.gatewayEnvironment = input.environment;
        tx.status = mismatchDetected ? 'Pending Verification' : mapOutcomeToTxStatus(effectiveOutcome);
        tx.merchantTxnRef = input.merchantTxnRef || tx.merchantTxnRef;
        tx.externalReference = input.gatewayReference || tx.externalReference;
        tx.gatewayResponseCode = input.responseCode;
        tx.gatewayResponseMessage = mismatchReason || input.responseMessage;
        tx.mismatchFlag = mismatchDetected;
        tx.mismatchReason = mismatchReason;
        tx.lastInquiryAt = nowIso;
        if (newlyPaid) {
          tx.expectedAmountPkr = tx.expectedAmountPkr ?? expectedPkr;
          tx.verifiedAmountReceivedPkr = receivedOnPaid;
          tx.balanceDuePkr = 0;
          tx.overpaymentPkr = 0;
          tx.overpaymentFlag = false;
          tx.verifiedAt = nowIso;
          tx.verifiedBy = input.verifiedBy;
          tx.reconciled = true;
        }
      }

      return {
        order: state.orders[idx],
        transaction: tx,
        alreadyPaid: false,
        newlyPaid,
        mismatchDetected,
      };
    });

    // Trigger deduplicated transactional SMS notification strictly after verified Paid transition
    if (result.newlyPaid) {
      const smsInfo = await sendDeduplicatedPaymentSms(store, {
        orderId: result.order.id,
        eventType: 'payment_confirmed',
        recipientPhone: result.order.customer.phone,
        amountPkr: result.order.total,
        paymentMethod: result.order.paymentMethod,
        transactionRef: result.order.paymentDetails?.gatewayReference || result.order.paymentDetails?.merchantTxnRef,
      });

      await store.withMutation((state) => {
        const ord = state.orders.find((o) => o.id === result.order.id);
        if (ord) {
          ord.paymentDetails = {
            ...(ord.paymentDetails || {}),
            smsNotification: smsInfo,
          };
        }
        if (result.transaction) {
          const t = state.paymentTransactions.find((x) => x.id === result.transaction!.id);
          if (t) {
            t.smsStatus = smsInfo.status;
            t.smsProvider = smsInfo.provider;
            t.smsMessageId = smsInfo.messageId;
          }
        }
      });

      const refreshedOrder = store.getSnapshot().orders.find((o) => o.id === result.order.id) || result.order;
      return { ...result, order: refreshedOrder };
    }

    return result;
  }

  /**
   * Initiates or retries an online Easypaisa or JazzCash wallet payment for an existing authoritative order.
   * NEVER accepts client-supplied totals, NEVER collects MPIN/PIN/OTP, and verifies phone ownership.
   */
  async function initiateWalletPayment(input: {
    orderId: string;
    phone: string;
    gateway: WalletGatewayKey;
    mobileNumber: string;
    cnicLast6?: string;
    rawBody?: Record<string, unknown>;
    skipPhoneCheck?: boolean;
    correlationId?: string;
  }) {
    const forbiddenKey = containsForbiddenWalletSecretFields(input.rawBody);
    if (forbiddenKey) {
      throw new PaymentServiceError(
        400,
        `Security error: '${forbiddenKey}' must never be sent to Niaz Cloth House. Authorize payments exclusively inside your official Easypaisa or JazzCash app prompt.`,
        'FORBIDDEN_WALLET_SECRET'
      );
    }

    const normalizedMobile = normalizePakistaniMobile(input.mobileNumber);
    if (!normalizedMobile) {
      throw new PaymentServiceError(
        400,
        'Enter a valid 11-digit Pakistani mobile wallet number (format: 03XXXXXXXXX).',
        'INVALID_MOBILE_NUMBER'
      );
    }

    let cnicLast6: string | null = null;
    if (input.gateway === 'jazzcash') {
      cnicLast6 = validateCnicLast6(input.cnicLast6);
      if (!cnicLast6) {
        throw new PaymentServiceError(
          400,
          'JazzCash MWALLET v2.0 requires the last 6 digits of the account holder CNIC.',
          'INVALID_CNIC_DIGITS'
        );
      }
    }

    const snap = store.getSnapshot();
    const order = snap.orders.find((o) => o.id === input.orderId);
    if (!order) {
      throw new PaymentServiceError(404, `Order '${input.orderId}' not found.`, 'ORDER_NOT_FOUND');
    }
    if (!input.skipPhoneCheck && !phoneMatchesOrder(order, input.phone)) {
      throw new PaymentServiceError(403, 'Order verification failed for this phone number.', 'VERIFICATION_FAILED');
    }
    if (!Number.isFinite(order.total) || order.total <= 0) {
      throw new PaymentServiceError(400, 'Order total must be greater than PKR 0.', 'INVALID_AMOUNT');
    }
    if (order.paymentDetails?.paymentStatus === 'Paid') {
      throw new PaymentServiceError(409, 'This order has already been paid and verified.', 'ALREADY_PAID');
    }

    const configured =
      input.gateway === 'easypaisa' ? isEasypaisaConfigured() : isJazzCashConfigured();
    if (!configured) {
      throw new PaymentServiceError(
        503,
        `${input.gateway === 'easypaisa' ? 'Easypaisa' : 'JazzCash'} online API credentials are not configured on this server yet. Please complete checkout with Cash on Delivery or manual wallet transfer.`,
        'GATEWAY_NOT_CONFIGURED'
      );
    }

    const existingAttempts = snap.paymentTransactions.filter((t) => t.orderId === order.id).length;
    const attemptNumber = Math.max(1, existingAttempts);
    const merchantTxnRef = generateMerchantTxnRef(input.gateway, attemptNumber + 1);
    const gatewayProvider =
      input.gateway === 'easypaisa' ? 'Easypaisa REST API v4' : 'JazzCash MWALLET v2.0';
    const env = getEnvConfig()[input.gateway].env;
    const nowIso = new Date().toISOString();

    // Keep original order financial snapshot immutable (subtotal, discount, shipping, total).
    // Never recalculate or apply advance discount retroactively when initiating on an existing order.
    let createdTxId = '';
    const authoritativeChargePkr = order.expectedAmountPkr ?? order.total;
    await store.withMutation((state) => {
      const ord = state.orders.find((o) => o.id === order.id)!;
      ord.paymentMethod = input.gateway === 'easypaisa' ? 'EasyPaisa' : 'JazzCash';

      ord.paymentDetails = {
        ...(ord.paymentDetails || {}),
        gatewayProvider,
        gatewayEnvironment: env,
        merchantTxnRef,
        senderNumber: normalizedMobile,
        cnicLast6Provided: input.gateway === 'jazzcash' ? true : undefined,
        paymentStatus: 'Pending Verification',
      };

      // Preserve every previous payment attempt as a separate immutable record (P1-03).
      // Only attach merchantTxnRef to the initial placeholder row created at checkout if it has never been attempted.
      const existingInitialTx = state.paymentTransactions.find(
        (t) =>
          t.orderId === order.id &&
          !t.merchantTxnRef &&
          !t.externalReference &&
          t.status === 'Pending Verification' &&
          t.attemptNumber === 1
      );
      if (existingInitialTx) {
        existingInitialTx.provider = gatewayProvider;
        existingInitialTx.method = ord.paymentMethod;
        existingInitialTx.amountPkr = ord.total;
        existingInitialTx.advanceDiscountPercent = ord.advanceDiscountPercent;
        existingInitialTx.advanceDiscountAmount = ord.advanceDiscountAmount;
        existingInitialTx.merchantTxnRef = merchantTxnRef;
        existingInitialTx.senderNumber = normalizedMobile;
        existingInitialTx.gatewayEnvironment = env;
        existingInitialTx.status = 'Pending Verification';
        createdTxId = existingInitialTx.id;
      } else {
        const orderAttempts = state.paymentTransactions.filter((t) => t.orderId === order.id).length;
        createdTxId = `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        state.paymentTransactions.unshift({
          id: createdTxId,
          orderId: order.id,
          provider: gatewayProvider,
          method: ord.paymentMethod,
          amountPkr: ord.total,
          expectedAmountPkr: authoritativeChargePkr,
          verifiedAmountReceivedPkr: 0,
          balanceDuePkr: authoritativeChargePkr,
          overpaymentPkr: 0,
          overpaymentFlag: false,
          advanceDiscountPercent: ord.advanceDiscountPercent,
          advanceDiscountAmount: ord.advanceDiscountAmount,
          status: 'Pending Verification',
          merchantTxnRef,
          senderNumber: normalizedMobile,
          customerName: order.customer.fullName,
          customerPhone: order.customer.phone,
          gatewayEnvironment: env,
          attemptNumber: orderAttempts + 1,
          createdAt: nowIso,
          reconciled: false,
        });
      }
    });

    const gatewayResult =
      input.gateway === 'easypaisa'
        ? await initiateEasypaisaMA({
            merchantTxnRef,
            amountPkr: authoritativeChargePkr,
            mobileAccountNo: normalizedMobile,
            emailAddress: order.customer.email || 'orders@niazclothhouse.com',
          })
        : await initiateJazzCashMWallet({
            orderId: order.id,
            merchantTxnRef,
            amountPkr: authoritativeChargePkr,
            mobileNumber: normalizedMobile,
            cnicLast6: cnicLast6!,
            description: `Niaz Cloth House Order ${order.id}`,
          });

    const isEasypaisaInit = input.gateway === 'easypaisa';
    const isPaidInit = gatewayResult.outcome === 'paid';
    const applied = await applyVerifiedOutcome({
      orderId: order.id,
      merchantTxnRef,
      gatewayProvider,
      environment: gatewayResult.environment,
      outcome: gatewayResult.outcome,
      gatewayReference: gatewayResult.gatewayReference,
      responseCode: gatewayResult.responseCode,
      responseMessage: gatewayResult.responseMessage,
      verifiedBy: `api:${input.gateway}`,
      amountPkrFromProvider: gatewayResult.amountPkr,
      currencyFromProvider: gatewayResult.currency,
      storeIdFromProvider: isEasypaisaInit ? gatewayResult.storeId : undefined,
      expectedStoreId: isEasypaisaInit ? getEnvConfig().easypaisa.storeId : undefined,
      merchantIdFromProvider: !isEasypaisaInit ? gatewayResult.merchantId : undefined,
      expectedMerchantId: !isEasypaisaInit ? getEnvConfig().jazzcash.merchantId : undefined,
      providerOrderId: gatewayResult.providerOrderId,
      requireExactAmount: isPaidInit,
      requireStoreId: isPaidInit && isEasypaisaInit,
      requireMerchantId: isPaidInit && !isEasypaisaInit,
      requireCurrency: isPaidInit,
      requireProviderOrderId: isPaidInit,
      expiresAt: gatewayResult.expiresAt,
      correlationId: input.correlationId,
    });

    return {
      orderId: order.id,
      transactionId: createdTxId,
      merchantTxnRef,
      gateway: input.gateway,
      gatewayProvider,
      environment: gatewayResult.environment,
      outcome: gatewayResult.outcome,
      paymentStatus: applied.order.paymentDetails?.paymentStatus || 'Pending Verification',
      responseCode: gatewayResult.responseCode,
      responseMessage: gatewayResult.responseMessage,
      instructions: gatewayResult.instructions,
      expiresAt: gatewayResult.expiresAt,
      amountPkr: applied.order.total,
      gatewayReference: applied.order.paymentDetails?.gatewayReference,
      smsNotification: applied.order.paymentDetails?.smsNotification,
      order: applied.order,
    };
  }

  /**
   * Processes an Easypaisa webhook/IPN callback with optional HMAC-SHA256 verification
   * (when EASYPAISA_WEBHOOK_SECRET is configured) and mandatory server-to-server
   * inquire-transaction verification of status, store ID, order ref, and exact amount.
   */
  async function processEasypaisaCallback(input: {
    rawPayload: string;
    signatureHeader: string;
    body: Record<string, unknown>;
    correlationId?: string;
  }) {
    const envCfg = getEnvConfig();
    const cfg = envCfg.easypaisa;
    if (!cfg.webhookSecret && !isEasypaisaConfigured()) {
      throw new PaymentServiceError(
        503,
        'Easypaisa REST API v4 credentials are not configured on this server.',
        'GATEWAY_NOT_CONFIGURED'
      );
    }

    // Fail closed in production when Easypaisa live callbacks are enabled without a webhook signing secret (P1-07)
    if (envCfg.isProduction && cfg.env === 'production' && !cfg.webhookSecret) {
      logSecurityEvent({
        event: 'production_config_failure',
        outcome: 'blocked',
        level: 'CRITICAL',
        correlationId: input.correlationId,
        actor: 'webhook:easypaisa',
        provider: 'easypaisa',
        reason: 'EASYPAISA_WEBHOOK_SECRET is required for production callbacks.',
      });
      throw new PaymentServiceError(
        503,
        'Easypaisa production webhook verification secret is not configured.',
        'WEBHOOK_SECRET_REQUIRED'
      );
    }

    if (cfg.webhookSecret) {
      if (!input.signatureHeader) {
        logSecurityEvent({
          event: 'invalid_callback_signature',
          outcome: 'blocked',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: 'webhook:easypaisa',
          provider: 'easypaisa',
          reason: 'Missing Easypaisa webhook signature header.',
        });
        throw new PaymentServiceError(401, 'Missing Easypaisa webhook signature.', 'MISSING_SIGNATURE');
      }
      if (!verifyEasypaisaWebhookSignature(input.rawPayload, input.signatureHeader)) {
        logSecurityEvent({
          event: 'invalid_callback_signature',
          outcome: 'blocked',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: 'webhook:easypaisa',
          provider: 'easypaisa',
          reason: 'Invalid Easypaisa webhook HMAC signature.',
        });
        throw new PaymentServiceError(401, 'Invalid Easypaisa webhook signature.', 'INVALID_SIGNATURE');
      }
    }

    const merchantTxnRef = sanitizeString(input.body.orderId || input.body.orderRefNum, 64);
    if (!merchantTxnRef) {
      throw new PaymentServiceError(400, 'Missing orderId / merchant transaction reference.', 'VALIDATION_ERROR');
    }

    const callbackStoreId =
      input.body.storeId !== undefined ? sanitizeString(input.body.storeId, 64) : '';
    if (callbackStoreId && cfg.storeId && callbackStoreId !== cfg.storeId) {
      throw new PaymentServiceError(
        400,
        'Easypaisa callback storeId does not match configured merchant store.',
        'STORE_ID_MISMATCH'
      );
    }

    const snap = store.getSnapshot();
    const tx = snap.paymentTransactions.find(
      (t) => t.merchantTxnRef === merchantTxnRef || t.orderId === merchantTxnRef
    );
    const order = tx
      ? snap.orders.find((o) => o.id === tx.orderId)
      : snap.orders.find(
          (o) => o.paymentDetails?.merchantTxnRef === merchantTxnRef || o.id === merchantTxnRef
        );

    if (!order) {
      throw new PaymentServiceError(404, `Order matching reference '${merchantTxnRef}' not found.`, 'ORDER_NOT_FOUND');
    }

    // Prevent cross-gateway callback confusion (e.g., JazzCash or COD order hit on Easypaisa callback)
    const belongsToEasypaisa =
      order.paymentMethod === 'EasyPaisa' ||
      order.paymentDetails?.gatewayProvider === 'Easypaisa REST API v4' ||
      tx?.provider === 'Easypaisa REST API v4';
    if (!belongsToEasypaisa) {
      throw new PaymentServiceError(
        409,
        `Order '${order.id}' is not associated with Easypaisa REST API v4.`,
        'GATEWAY_MISMATCH'
      );
    }

    // Strict duplicate/idempotency guard: already-settled orders never re-transition or re-send SMS
    const alreadySettled =
      order.paymentDetails?.paymentStatus === 'Paid' ||
      order.paymentDetails?.paymentStatus === 'Refunded' ||
      order.paymentDetails?.paymentStatus === 'Partially Refunded';
    if (alreadySettled) {
      return {
        order,
        transaction: tx,
        alreadyPaid: true,
        newlyPaid: false,
        mismatchDetected: false,
      };
    }

    // Mandatory server-to-server inquire-transaction verification — never trust callback body alone
    if (!isEasypaisaConfigured()) {
      throw new PaymentServiceError(
        503,
        'Easypaisa REST API v4 credentials (EASYPAISA_STORE_ID, EASYPAISA_USERNAME, EASYPAISA_PASSWORD) are required for server-to-server inquire-transaction verification.',
        'INQUIRY_UNAVAILABLE'
      );
    }

    const inquiry = await inquireEasypaisaTransaction(merchantTxnRef);
    if (inquiry.outcome === 'unconfigured') {
      throw new PaymentServiceError(
        503,
        'Easypaisa REST API v4 credentials are not configured on this server.',
        'INQUIRY_UNAVAILABLE'
      );
    }

    const verifiedOutcome: NormalizedPaymentOutcome =
      inquiry.outcome === 'timeout' ? 'pending' : inquiry.outcome;
    const isInquiryResolved = inquiry.outcome !== 'timeout';
    const isPaidInquiry = verifiedOutcome === 'paid';

    const storeIdMismatch =
      isInquiryResolved && inquiry.storeId !== undefined && inquiry.storeId !== cfg.storeId;
    const missingRequiredStoreId = isPaidInquiry && !inquiry.storeId;
    const orderRefMismatch =
      isInquiryResolved &&
      inquiry.providerOrderId !== undefined &&
      inquiry.providerOrderId !== merchantTxnRef;
    const missingRequiredOrderRef = isPaidInquiry && !inquiry.providerOrderId;
    const missingRequiredAmount =
      isPaidInquiry && (inquiry.amountPkr === undefined || !Number.isFinite(inquiry.amountPkr));
    const amountMismatch =
      isPaidInquiry &&
      inquiry.amountPkr !== undefined &&
      Number.isFinite(inquiry.amountPkr) &&
      Math.abs(inquiry.amountPkr - order.total) > 0.009;
    const missingRequiredCurrency = isPaidInquiry && !inquiry.currency;
    const currencyMismatch =
      isInquiryResolved &&
      Boolean(inquiry.currency) &&
      inquiry.currency!.toUpperCase() !== 'PKR';

    // Atomically reject exact duplicate callback payload digests on unpaid orders while allowing idempotent already-paid retries.
    const callbackDigest = crypto
      .createHash('sha256')
      .update(`easypaisa:${input.rawPayload}`, 'utf8')
      .digest('hex');
    const isDuplicateCallback = await store.withMutation((state) => {
      const existingExpiry = state.callbackReplayNonces[callbackDigest];
      if (typeof existingExpiry === 'number' && existingExpiry > Date.now()) {
        return true;
      }
      state.callbackReplayNonces[callbackDigest] = Date.now() + 24 * 60 * 60 * 1000;
      return false;
    });
    if (isDuplicateCallback) {
      logSecurityEvent({
        event: 'invalid_callback_signature',
        outcome: 'blocked',
        level: 'WARN',
        correlationId: input.correlationId,
        actor: 'webhook:easypaisa',
        orderId: order.id,
        provider: 'easypaisa',
        reason: 'Duplicate replayed Easypaisa callback payload rejected.',
      });
      throw new PaymentServiceError(
        409,
        'Duplicate Easypaisa callback payload rejected.',
        'DUPLICATE_CALLBACK_REPLAY'
      );
    }

    const applied = await applyVerifiedOutcome({
      orderId: order.id,
      merchantTxnRef,
      gatewayProvider: 'Easypaisa REST API v4',
      environment: cfg.env,
      outcome: verifiedOutcome,
      gatewayReference: inquiry.gatewayReference,
      responseCode: inquiry.responseCode,
      responseMessage: inquiry.responseMessage,
      verifiedBy: 'webhook:easypaisa',
      amountPkrFromProvider: inquiry.amountPkr,
      // Never hardcode 'PKR': preserve explicit provider currency verbatim so missing/non-PKR values are rejected.
      currencyFromProvider: inquiry.currency,
      storeIdFromProvider: inquiry.storeId,
      expectedStoreId: cfg.storeId,
      providerOrderId: inquiry.providerOrderId,
      requireExactAmount: isPaidInquiry,
      requireStoreId: isPaidInquiry,
      requireCurrency: isPaidInquiry,
      requireProviderOrderId: isPaidInquiry,
      correlationId: input.correlationId,
    });

    if (storeIdMismatch || missingRequiredStoreId) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'Easypaisa inquiry storeId did not match configured merchant store.',
        'STORE_ID_MISMATCH'
      );
    }
    if (orderRefMismatch || missingRequiredOrderRef) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'Easypaisa inquiry orderId did not match merchant transaction reference.',
        'ORDER_REF_MISMATCH'
      );
    }
    if (currencyMismatch || missingRequiredCurrency) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'Easypaisa inquiry currency did not match PKR.',
        'CURRENCY_MISMATCH'
      );
    }
    if (missingRequiredAmount || amountMismatch || applied.mismatchDetected) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'Easypaisa inquiry amount or currency did not match authoritative order total.',
        'AMOUNT_MISMATCH'
      );
    }

    return applied;
  }

  /**
   * Processes a JazzCash IPN / return callback with timing-safe HMAC-SHA256 pp_SecureHash verification
   * and mandatory server-to-server PaymentInquiry/Inquire verification of code, hash, merchant ID,
   * order reference, explicit currency, and exact amount.
   */
  async function processJazzCashCallback(body: Record<string, unknown>, correlationId?: string) {
    const cfg = getEnvConfig().jazzcash;
    if (!isJazzCashConfigured()) {
      throw new PaymentServiceError(
        503,
        'JazzCash API credentials are not configured on this server.',
        'GATEWAY_NOT_CONFIGURED'
      );
    }

    if (!body.pp_SecureHash) {
      logSecurityEvent({
        event: 'invalid_callback_signature',
        outcome: 'blocked',
        level: 'WARN',
        correlationId,
        actor: 'webhook:jazzcash',
        provider: 'jazzcash',
        reason: 'Missing JazzCash pp_SecureHash signature.',
      });
      throw new PaymentServiceError(401, 'Missing JazzCash pp_SecureHash signature.', 'MISSING_SIGNATURE');
    }
    if (!verifyJazzCashSecureHash(body)) {
      logSecurityEvent({
        event: 'invalid_callback_signature',
        outcome: 'blocked',
        level: 'WARN',
        correlationId,
        actor: 'webhook:jazzcash',
        provider: 'jazzcash',
        reason: 'Invalid JazzCash pp_SecureHash signature.',
      });
      throw new PaymentServiceError(401, 'Invalid JazzCash pp_SecureHash signature.', 'INVALID_SIGNATURE');
    }

    const txnRefNo = sanitizeString(body.pp_TxnRefNo, 64);
    const billRef = sanitizeString(body.pp_BillReference, 64);
    if (!txnRefNo) {
      throw new PaymentServiceError(400, 'Missing pp_TxnRefNo in JazzCash callback.', 'VALIDATION_ERROR');
    }

    const callbackMerchantId =
      body.pp_MerchantID !== undefined ? sanitizeString(body.pp_MerchantID, 64) : '';
    if (callbackMerchantId && callbackMerchantId !== cfg.merchantId) {
      throw new PaymentServiceError(
        400,
        'JazzCash callback pp_MerchantID does not match configured merchant.',
        'MERCHANT_ID_MISMATCH'
      );
    }

    const snap = store.getSnapshot();
    const tx = snap.paymentTransactions.find((t) => t.merchantTxnRef === txnRefNo);
    const order = tx
      ? snap.orders.find((o) => o.id === tx.orderId)
      : snap.orders.find(
          (o) =>
            o.paymentDetails?.merchantTxnRef === txnRefNo ||
            (billRef && o.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) === billRef)
        );

    if (!order) {
      throw new PaymentServiceError(404, `Order matching JazzCash ref '${txnRefNo}' not found.`, 'ORDER_NOT_FOUND');
    }

    // Prevent cross-gateway callback confusion (e.g., Easypaisa or COD order hit on JazzCash callback)
    const belongsToJazzCash =
      order.paymentMethod === 'JazzCash' ||
      order.paymentDetails?.gatewayProvider === 'JazzCash MWALLET v2.0' ||
      tx?.provider === 'JazzCash MWALLET v2.0';
    if (!belongsToJazzCash) {
      throw new PaymentServiceError(
        409,
        `Order '${order.id}' is not associated with JazzCash MWALLET v2.0.`,
        'GATEWAY_MISMATCH'
      );
    }

    // Validate callback bill reference matches the resolved NCH order ID if provided
    const expectedBillRef = order.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
    if (billRef && billRef !== expectedBillRef && billRef !== order.id) {
      await applyVerifiedOutcome({
        orderId: order.id,
        merchantTxnRef: txnRefNo,
        gatewayProvider: 'JazzCash MWALLET v2.0',
        environment: cfg.env,
        outcome: 'pending',
        responseCode: 'ORDER_REF_MISMATCH',
        responseMessage: `Callback pp_BillReference '${billRef}' did not match order '${order.id}'.`,
        verifiedBy: 'webhook:jazzcash',
        billReferenceFromProvider: billRef,
        expectedBillReference: expectedBillRef,
      });
      throw new PaymentServiceError(
        422,
        `JazzCash callback bill reference '${billRef}' did not match order '${order.id}'.`,
        'ORDER_REF_MISMATCH'
      );
    }

    // Early duplicate/idempotency guard: already-settled orders never trigger redundant inquiry calls or re-send SMS
    const alreadySettled =
      order.paymentDetails?.paymentStatus === 'Paid' ||
      order.paymentDetails?.paymentStatus === 'Refunded' ||
      order.paymentDetails?.paymentStatus === 'Partially Refunded';
    if (alreadySettled) {
      return {
        order,
        transaction: tx,
        alreadyPaid: true,
        newlyPaid: false,
        mismatchDetected: false,
      };
    }

    // Mandatory server-to-server PaymentInquiry/Inquire verification — never trust callback body alone
    const inquiry = await inquireJazzCashTransaction(txnRefNo);
    if (inquiry.outcome === 'unconfigured') {
      throw new PaymentServiceError(
        503,
        'JazzCash API credentials are not configured for server-to-server inquiry verification.',
        'INQUIRY_UNAVAILABLE'
      );
    }

    const isUnverifiedInquiry =
      inquiry.outcome === 'timeout' ||
      inquiry.responseCode.startsWith('HTTP_') ||
      inquiry.responseCode === 'INVALID_RESPONSE_HASH' ||
      inquiry.responseCode === 'MISSING_RESPONSE_HASH';
    const isResolvedInquiry = !isUnverifiedInquiry;
    const isPaidInquiry = isResolvedInquiry && inquiry.outcome === 'paid';

    const merchantIdMismatch =
      isResolvedInquiry && inquiry.merchantId !== undefined && inquiry.merchantId !== cfg.merchantId;
    const missingRequiredMerchantId = isPaidInquiry && !inquiry.merchantId;

    const txnRefMismatch =
      isResolvedInquiry && inquiry.providerOrderId !== undefined && inquiry.providerOrderId !== txnRefNo;
    const missingRequiredTxnRef = isPaidInquiry && !inquiry.providerOrderId;
    const billRefMismatch =
      isResolvedInquiry &&
      inquiry.billReference !== undefined &&
      inquiry.billReference !== expectedBillRef &&
      inquiry.billReference !== order.id;

    const missingRequiredCurrency = isPaidInquiry && !inquiry.currency;
    const currencyMismatch =
      isResolvedInquiry && Boolean(inquiry.currency) && inquiry.currency!.toUpperCase() !== 'PKR';

    const missingRequiredAmount =
      isPaidInquiry &&
      (inquiry.amountPkr === undefined || !Number.isFinite(inquiry.amountPkr) || inquiry.amountPkr <= 0);
    const amountMismatch =
      isResolvedInquiry &&
      inquiry.amountPkr !== undefined &&
      Number.isFinite(inquiry.amountPkr) &&
      Math.abs(inquiry.amountPkr - order.total) > 0.009;

    const applied = await applyVerifiedOutcome({
      orderId: order.id,
      merchantTxnRef: txnRefNo,
      gatewayProvider: 'JazzCash MWALLET v2.0',
      environment: cfg.env,
      outcome: inquiry.outcome === 'timeout' ? 'pending' : inquiry.outcome,
      gatewayReference: inquiry.gatewayReference,
      responseCode: inquiry.responseCode,
      responseMessage: inquiry.responseMessage,
      verifiedBy: 'webhook:jazzcash',
      amountPkrFromProvider: isResolvedInquiry ? inquiry.amountPkr : undefined,
      currencyFromProvider: isResolvedInquiry ? inquiry.currency : undefined,
      merchantIdFromProvider: isResolvedInquiry ? inquiry.merchantId : undefined,
      expectedMerchantId: cfg.merchantId,
      billReferenceFromProvider:
        isResolvedInquiry &&
        inquiry.billReference !== undefined &&
        inquiry.billReference !== order.id
          ? inquiry.billReference
          : undefined,
      expectedBillReference: expectedBillRef,
      providerOrderId: isResolvedInquiry ? inquiry.providerOrderId : undefined,
      requireExactAmount: isPaidInquiry,
      requireMerchantId: isPaidInquiry,
      requireCurrency: isPaidInquiry,
      requireProviderOrderId: isPaidInquiry,
      correlationId,
    });

    if (merchantIdMismatch || missingRequiredMerchantId) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'JazzCash inquiry pp_MerchantID did not match configured merchant.',
        'MERCHANT_ID_MISMATCH'
      );
    }
    if (txnRefMismatch || missingRequiredTxnRef || billRefMismatch) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'JazzCash inquiry reference did not match order transaction reference.',
        'ORDER_REF_MISMATCH'
      );
    }
    if (currencyMismatch || missingRequiredCurrency) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'JazzCash inquiry did not return explicit PKR currency.',
        'CURRENCY_MISMATCH'
      );
    }
    if (missingRequiredAmount || amountMismatch) {
      throw new PaymentServiceError(
        422,
        applied.order.paymentDetails?.mismatchReason ||
          'JazzCash inquiry amount did not match authoritative order total.',
        'AMOUNT_MISMATCH'
      );
    }

    return applied;
  }

  /**
   * Runs live provider inquiry for an order and syncs state idempotently.
   */
  async function inquireAndSyncOrderPayment(input: {
    orderId: string;
    phone?: string;
    skipPhoneCheck?: boolean;
    actor: string;
    correlationId?: string;
  }) {
    const snap = store.getSnapshot();
    const order = snap.orders.find((o) => o.id === input.orderId);
    if (!order) {
      throw new PaymentServiceError(404, `Order '${input.orderId}' not found.`, 'ORDER_NOT_FOUND');
    }
    if (!input.skipPhoneCheck && !phoneMatchesOrder(order, input.phone)) {
      throw new PaymentServiceError(403, 'Order verification failed for this phone number.', 'VERIFICATION_FAILED');
    }

    const provider = order.paymentDetails?.gatewayProvider;
    const merchantTxnRef = order.paymentDetails?.merchantTxnRef;
    const alreadyPaid = order.paymentDetails?.paymentStatus === 'Paid';

    if (alreadyPaid || !merchantTxnRef || (provider !== 'Easypaisa REST API v4' && provider !== 'JazzCash MWALLET v2.0')) {
      return {
        orderId: order.id,
        orderStatus: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentDetails?.paymentStatus || 'Pending Verification',
        merchantTxnRef,
        gatewayReference: order.paymentDetails?.gatewayReference,
        gatewayProvider: provider,
        gatewayEnvironment: order.paymentDetails?.gatewayEnvironment,
        amountPkr: order.total,
        paidAt: order.paymentDetails?.paidAt,
        date: order.date,
        responseCode: order.paymentDetails?.gatewayResponseCode,
        responseMessage: order.paymentDetails?.gatewayResponseMessage,
        smsNotification: order.paymentDetails?.smsNotification,
        mismatchFlag: order.paymentDetails?.mismatchFlag,
        mismatchReason: order.paymentDetails?.mismatchReason,
        inquiryPerformed: false,
      };
    }

    const inquiry =
      provider === 'Easypaisa REST API v4'
        ? await inquireEasypaisaTransaction(merchantTxnRef)
        : await inquireJazzCashTransaction(merchantTxnRef);

    if (inquiry.outcome !== 'unconfigured') {
      const isEasypaisa = provider === 'Easypaisa REST API v4';
      const isPaidEasypaisa = isEasypaisa && inquiry.outcome === 'paid';
      const isJazzCash = provider === 'JazzCash MWALLET v2.0';
      const isPaidJazzCash = isJazzCash && inquiry.outcome === 'paid';
      const expectedBillRef = order.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
      const applied = await applyVerifiedOutcome({
        orderId: order.id,
        merchantTxnRef,
        gatewayProvider: provider,
        environment: order.paymentDetails?.gatewayEnvironment || 'sandbox',
        outcome: inquiry.outcome,
        gatewayReference: inquiry.gatewayReference,
        responseCode: inquiry.responseCode,
        responseMessage: inquiry.responseMessage,
        verifiedBy: input.actor,
        amountPkrFromProvider: inquiry.amountPkr,
        currencyFromProvider: inquiry.currency,
        storeIdFromProvider: isEasypaisa ? inquiry.storeId : undefined,
        expectedStoreId: isEasypaisa ? getEnvConfig().easypaisa.storeId : undefined,
        merchantIdFromProvider: isJazzCash ? inquiry.merchantId : undefined,
        expectedMerchantId: isJazzCash ? getEnvConfig().jazzcash.merchantId : undefined,
        billReferenceFromProvider:
          isJazzCash && inquiry.billReference !== undefined && inquiry.billReference !== order.id
            ? inquiry.billReference
            : undefined,
        expectedBillReference: isJazzCash ? expectedBillRef : undefined,
        providerOrderId: inquiry.providerOrderId,
        requireExactAmount: isPaidEasypaisa || isPaidJazzCash,
        requireStoreId: isPaidEasypaisa,
        requireMerchantId: isPaidJazzCash,
        requireCurrency: isPaidEasypaisa || isPaidJazzCash,
        requireProviderOrderId: isPaidEasypaisa || isPaidJazzCash,
        correlationId: input.correlationId,
      });

      const refreshed = applied.order;
      return {
        orderId: refreshed.id,
        orderStatus: refreshed.status,
        paymentMethod: refreshed.paymentMethod,
        paymentStatus: refreshed.paymentDetails?.paymentStatus || 'Pending Verification',
        merchantTxnRef,
        gatewayReference: refreshed.paymentDetails?.gatewayReference,
        gatewayProvider: provider,
        gatewayEnvironment: refreshed.paymentDetails?.gatewayEnvironment,
        amountPkr: refreshed.total,
        expectedAmountPkr: refreshed.expectedAmountPkr ?? refreshed.total,
        verifiedAmountReceivedPkr: refreshed.verifiedAmountReceivedPkr ?? refreshed.paymentDetails?.verifiedAmountReceivedPkr ?? 0,
        balanceDuePkr: refreshed.balanceDuePkr ?? refreshed.paymentDetails?.balanceDuePkr,
        overpaymentPkr: refreshed.overpaymentPkr ?? refreshed.paymentDetails?.overpaymentPkr ?? 0,
        overpaymentFlag: refreshed.paymentDetails?.overpaymentFlag ?? false,
        paidAt: refreshed.paymentDetails?.paidAt,
        date: refreshed.date,
        responseCode: inquiry.responseCode,
        responseMessage: inquiry.responseMessage,
        smsNotification: refreshed.paymentDetails?.smsNotification,
        mismatchFlag: refreshed.paymentDetails?.mismatchFlag,
        mismatchReason: refreshed.paymentDetails?.mismatchReason,
        inquiryPerformed: true,
      };
    }

    return {
      orderId: order.id,
      orderStatus: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentDetails?.paymentStatus || 'Pending Verification',
      merchantTxnRef,
      gatewayReference: order.paymentDetails?.gatewayReference,
      gatewayProvider: provider,
      gatewayEnvironment: order.paymentDetails?.gatewayEnvironment,
      amountPkr: order.total,
      expectedAmountPkr: order.expectedAmountPkr ?? order.total,
      verifiedAmountReceivedPkr: order.verifiedAmountReceivedPkr ?? order.paymentDetails?.verifiedAmountReceivedPkr ?? 0,
      balanceDuePkr: order.balanceDuePkr ?? order.paymentDetails?.balanceDuePkr,
      overpaymentPkr: order.overpaymentPkr ?? order.paymentDetails?.overpaymentPkr ?? 0,
      overpaymentFlag: order.paymentDetails?.overpaymentFlag ?? false,
      paidAt: order.paymentDetails?.paidAt,
      date: order.date,
      responseCode: inquiry.responseCode,
      responseMessage: inquiry.responseMessage,
      smsNotification: order.paymentDetails?.smsNotification,
      mismatchFlag: order.paymentDetails?.mismatchFlag,
      mismatchReason: order.paymentDetails?.mismatchReason,
      inquiryPerformed: false,
    };
  }

  function getReconciliationSummary() {
    const snap = store.getSnapshot();
    const transactions = snap.paymentTransactions;
    const refunds = snap.refunds;
    return {
      totalTransactions: transactions.length,
      settledCount: transactions.filter((t) => t.status === 'Settled').length,
      pendingCount: transactions.filter(
        (t) =>
          t.status === 'Pending Verification' ||
          t.status === 'COD Pending' ||
          t.status === 'Partially Paid' ||
          t.status === 'Overpaid'
      ).length,
      failedCount: transactions.filter((t) => t.status === 'Failed' || t.status === 'Cancelled' || t.status === 'Expired').length,
      mismatchCount: transactions.filter((t) => Boolean(t.mismatchFlag) || Boolean(t.overpaymentFlag)).length,
      settledVolumePkr: transactions
        .filter((t) => t.status === 'Settled')
        .reduce(
          (sum, t) =>
            sum +
            (typeof t.verifiedAmountReceivedPkr === 'number' && t.verifiedAmountReceivedPkr > 0
              ? t.verifiedAmountReceivedPkr
              : t.amountPkr),
          0
        ),
      pendingVolumePkr: transactions
        .filter(
          (t) => t.status === 'Pending Verification' || t.status === 'Partially Paid'
        )
        .reduce((sum, t) => sum + (t.balanceDuePkr ?? t.expectedAmountPkr ?? t.amountPkr), 0),
      refundedVolumePkr: refunds
        .filter((r) => r.status === 'Processed')
        .reduce((sum, r) => sum + r.amountPkr, 0),
      pendingRefundVolumePkr: refunds
        .filter((r) => r.status === 'Pending Manual Refund' || r.status === 'Pending')
        .reduce((sum, r) => sum + r.amountPkr, 0),
      smsConfirmedCount: snap.smsLogs.filter((l) => l.status === 'confirmed').length,
      smsFailedCount: snap.smsLogs.filter((l) => l.status === 'failed').length,
    };
  }

  async function processSignedWebhook(input: {
    provider: string;
    rawPayload: string;
    signatureHeader: string;
    body: any;
  }) {
    const normalizedProvider = input.provider.toLowerCase();
    if (normalizedProvider === 'easypaisa') {
      return processEasypaisaCallback({
        rawPayload: input.rawPayload,
        signatureHeader: input.signatureHeader,
        body: input.body || {},
      });
    }
    if (normalizedProvider === 'jazzcash') {
      return processJazzCashCallback(input.body || {});
    }

    throw new PaymentServiceError(
      400,
      `Unsupported webhook provider '${sanitizeString(input.provider, 40)}'. Only Easypaisa and JazzCash webhooks are enabled.`
    );
  }

  async function reconcileTransaction(input: {
    transactionId: string;
    targetStatus: 'Settled' | 'Failed' | 'Pending Verification';
    externalReference?: string;
    verifiedAmountReceivedPkr?: number;
    adminUsername: string;
    correlationId?: string;
  }): Promise<{ transaction: PaymentTransactionRecord; orderPaymentStatus: OrderPaymentStatus }> {
    return store.withMutation((state) => {
      const tx = state.paymentTransactions.find((t) => t.id === input.transactionId);
      if (!tx) {
        throw new PaymentServiceError(404, 'Payment transaction record not found.');
      }

      const isVerifiedApiGateway =
        (tx.provider === 'Easypaisa REST API v4' || tx.provider === 'JazzCash MWALLET v2.0') &&
        (tx.status === 'Settled' || tx.reconciled);
      if (isVerifiedApiGateway) {
        throw new PaymentServiceError(
          403,
          'Verified gateway payment records cannot be manually altered. Use the Refund workflow or live API inquiry instead.',
          'VERIFIED_GATEWAY_LOCKED'
        );
      }

      const orderIdx = state.orders.findIndex((o) => o.id === tx.orderId);
      const order = orderIdx !== -1 ? state.orders[orderIdx] : undefined;

      // Option B — Immutable financial snapshot:
      // NEVER apply/revert advance discounts and NEVER rewrite order.total or tx.amountPkr here.
      const expectedAmount =
        typeof tx.expectedAmountPkr === 'number' && tx.expectedAmountPkr > 0
          ? tx.expectedAmountPkr
          : typeof order?.expectedAmountPkr === 'number' && order.expectedAmountPkr > 0
          ? order.expectedAmountPkr
          : Number(tx.amountPkr) || Number(order?.total) || 0;

      // Repeated reconciliation on an already-settled manual record must never alter financial amounts
      if (tx.status === 'Settled' && tx.reconciled && input.targetStatus === 'Settled') {
        const preservedStatus: OrderPaymentStatus =
          (order?.paymentDetails?.paymentStatus as OrderPaymentStatus) || 'Paid';
        return { transaction: tx, orderPaymentStatus: preservedStatus };
      }

      const prevTxStatus = tx.status;
      const nowIso = new Date().toISOString();
      const cleanedExternalRef = input.externalReference
        ? sanitizeString(input.externalReference, 120)
        : undefined;

      // Enforce provider-scoped uniqueness on admin-entered externalReference across orders (P1-01)
      if (cleanedExternalRef) {
        const dupConflict = findDuplicateTidConflict(state, {
          providerOrMethod: tx.provider || tx.method,
          rawTid: cleanedExternalRef,
          excludeOrderId: tx.orderId,
          excludeTxId: tx.id,
        });
        if (dupConflict) {
          logSecurityEvent({
            event: 'duplicate_tid_attempt',
            outcome: 'blocked',
            level: 'WARN',
            correlationId: input.correlationId,
            actor: input.adminUsername,
            orderId: tx.orderId,
            provider: resolveTidProviderFamily(tx.provider || tx.method),
            reason: 'Admin reconciliation reference already assigned to another order.',
            metadata: { conflictingOrderId: dupConflict.orderId },
          });
          throw new PaymentServiceError(
            409,
            'This external transaction reference is already assigned to another order.',
            'DUPLICATE_TRANSACTION_ID'
          );
        }
      }

      let mappedStatus: OrderPaymentStatus = 'Pending Verification';
      let nextTxStatus: PaymentTransactionRecord['status'] = input.targetStatus;
      let reconciliationNote = '';
      let isReconciled = false;
      let verifiedReceived = tx.verifiedAmountReceivedPkr ?? 0;
      let balanceDue = tx.balanceDuePkr ?? expectedAmount;
      let overpayment = tx.overpaymentPkr ?? 0;
      let overpaymentFlag = Boolean(tx.overpaymentFlag);
      let mismatchFlag = Boolean(tx.mismatchFlag);
      let mismatchReason = tx.mismatchReason;

      if (input.targetStatus === 'Settled') {
        const isCod = tx.method === 'Cash on Delivery';
        const rawAmount = input.verifiedAmountReceivedPkr;
        const hasValidAmount =
          typeof rawAmount === 'number' && Number.isFinite(rawAmount) && rawAmount > 0;

        if (!isCod && !hasValidAmount) {
          throw new PaymentServiceError(
            400,
            'Enter the actual verified PKR amount confirmed in the official merchant portal before marking Settled.',
            'VERIFIED_AMOUNT_REQUIRED'
          );
        }

        const received = hasValidAmount ? Number(Number(rawAmount).toFixed(2)) : expectedAmount;
        verifiedReceived = received;

        if (received < expectedAmount - 0.009) {
          // Underpayment — never mark Paid; record explicit balance due
          nextTxStatus = 'Partially Paid';
          mappedStatus = 'Partially Paid';
          balanceDue = Number((expectedAmount - received).toFixed(2));
          overpayment = 0;
          overpaymentFlag = false;
          mismatchFlag = true;
          mismatchReason = `Underpayment: expected PKR ${expectedAmount.toLocaleString()}, verified received PKR ${received.toLocaleString()} (balance due PKR ${balanceDue.toLocaleString()}).`;
          isReconciled = false;
          reconciliationNote = `, Underpaid: received PKR ${received.toLocaleString()} of PKR ${expectedAmount.toLocaleString()}, balance due PKR ${balanceDue.toLocaleString()}`;
        } else if (received > expectedAmount + 0.009) {
          // Overpayment — preserve original order.total & tx.amountPkr, record excess explicitly & flag for admin review
          nextTxStatus = 'Overpaid';
          mappedStatus = 'Overpaid';
          balanceDue = 0;
          overpayment = Number((received - expectedAmount).toFixed(2));
          overpaymentFlag = true;
          mismatchFlag = true;
          mismatchReason = `Overpayment flagged for admin review: expected PKR ${expectedAmount.toLocaleString()}, verified received PKR ${received.toLocaleString()} (excess PKR ${overpayment.toLocaleString()}).`;
          isReconciled = false;
          reconciliationNote = `, Overpaid: received PKR ${received.toLocaleString()} vs expected PKR ${expectedAmount.toLocaleString()}, excess PKR ${overpayment.toLocaleString()} flagged for review`;
        } else {
          // Exact match — allow settlement without mutating order.total or applying any discount
          nextTxStatus = 'Settled';
          mappedStatus = 'Paid';
          balanceDue = 0;
          overpayment = 0;
          overpaymentFlag = false;
          mismatchFlag = false;
          mismatchReason = undefined;
          isReconciled = true;
          reconciliationNote = `, Verified received PKR ${received.toLocaleString()} (exact match)`;
        }
      } else if (input.targetStatus === 'Failed') {
        nextTxStatus = 'Failed';
        mappedStatus = 'Failed';
        isReconciled = false;
        balanceDue = expectedAmount;
        overpayment = 0;
        overpaymentFlag = false;
      } else {
        nextTxStatus = 'Pending Verification';
        mappedStatus = 'Pending Verification';
        isReconciled = false;
        balanceDue = Math.max(0, Number((expectedAmount - verifiedReceived).toFixed(2)));
        overpayment = Math.max(0, Number((verifiedReceived - expectedAmount).toFixed(2)));
        overpaymentFlag = overpayment > 0.009;
      }

      // Enforce explicit payment transaction state machine (P1-03)
      if (!canTransitionPaymentTxStatus(prevTxStatus, nextTxStatus)) {
        throw new PaymentServiceError(
          409,
          `Invalid payment state transition from '${prevTxStatus}' to '${nextTxStatus}'.`,
          'INVALID_PAYMENT_TRANSITION'
        );
      }

      if (cleanedExternalRef) {
        tx.externalReference = cleanedExternalRef;
      }

      tx.expectedAmountPkr = expectedAmount;
      tx.verifiedAmountReceivedPkr = verifiedReceived;
      tx.balanceDuePkr = balanceDue;
      tx.overpaymentPkr = overpayment;
      tx.overpaymentFlag = overpaymentFlag;
      tx.mismatchFlag = mismatchFlag;
      tx.mismatchReason = mismatchReason;
      tx.status = nextTxStatus;
      tx.verifiedAt = nowIso;
      tx.verifiedBy = input.adminUsername;
      tx.reconciled = isReconciled;

      if (orderIdx !== -1 && order) {
        const prevPayStatus = order.paymentDetails?.paymentStatus || 'Pending Verification';
        order.expectedAmountPkr = expectedAmount;
        order.verifiedAmountReceivedPkr = verifiedReceived;
        order.balanceDuePkr = balanceDue;
        order.overpaymentPkr = overpayment;
        order.paymentDetails = {
          ...(order.paymentDetails || {}),
          paymentStatus: mappedStatus,
          transactionId: tx.externalReference || order.paymentDetails?.transactionId,
          paidAt: nextTxStatus === 'Settled' ? nowIso : order.paymentDetails?.paidAt,
          expectedAmountPkr: expectedAmount,
          verifiedAmountReceivedPkr: verifiedReceived,
          balanceDuePkr: balanceDue,
          overpaymentPkr: overpayment,
          overpaymentFlag,
          mismatchFlag,
          mismatchReason,
        };
        const domain = new DomainOrder(order);
        if (nextTxStatus === 'Settled' && domain.getStatus() === 'Pending' && domain.canTransitionTo('Confirmed')) {
          domain.transitionTo('Confirmed', input.adminUsername, 'admin', `Payment verified (${tx.id})`);
        }
        const updatedOrder = domain.toOrder();
        updatedOrder.auditEvents = [
          ...(updatedOrder.auditEvents || []),
          {
            id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: nowIso,
            actor: input.adminUsername,
            actorRole: 'admin',
            toStatus: updatedOrder.status,
            action: `Payment status updated: ${prevPayStatus} → ${mappedStatus} (Tx ${tx.id}: ${prevTxStatus} → ${tx.status}${tx.externalReference ? `, Ref: ${tx.externalReference}` : ''}${reconciliationNote})`,
          },
        ];
        state.orders[orderIdx] = updatedOrder;
      }

      if (mismatchFlag) {
        logSecurityEvent({
          event: 'payment_mismatch',
          outcome: 'flagged',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: input.adminUsername,
          orderId: tx.orderId,
          provider: tx.provider,
          amountPkr: verifiedReceived,
          reason: mismatchReason || 'Manual reconciliation amount mismatch flagged.',
        });
      }

      return { transaction: tx, orderPaymentStatus: mappedStatus };
    });
  }

  const REFUND_ELIGIBLE_PAYMENT_STATUSES: readonly OrderPaymentStatus[] = [
    'Paid',
    'Partially Refunded',
    'Overpaid',
  ];

  async function recordRefund(input: {
    orderId: string;
    amountPkr: number;
    reason: string;
    adminUsername: string;
    idempotencyKey?: string;
    correlationId?: string;
  }): Promise<RefundRecord> {
    const cleanReason = sanitizeString(input.reason, 240);
    const cleanIdemKey = input.idempotencyKey
      ? sanitizeString(input.idempotencyKey, 128)
      : undefined;
    const rawAmount = Number(input.amountPkr);
    if (!cleanReason || !Number.isFinite(rawAmount) || rawAmount <= 0) {
      throw new PaymentServiceError(
        400,
        'Valid positive refund amount and reason are required.',
        'INVALID_REFUND_INPUT'
      );
    }
    const amount = Math.round(rawAmount);

    logSecurityEvent({
      event: 'refund_request',
      outcome: 'success',
      level: 'INFO',
      correlationId: input.correlationId,
      actor: input.adminUsername,
      orderId: input.orderId,
      amountPkr: amount,
      reason: cleanReason,
    });

    // Step 1: Atomically validate eligibility, idempotency, and refundable cap, and RESERVE the refund record
    const reservation = await store.withMutation((state) => {
      if (cleanIdemKey) {
        const existingIdem = state.refundIdempotencyRecords.find((r) => r.key === cleanIdemKey);
        if (existingIdem) {
          const existingRefund = state.refunds.find((r) => r.id === existingIdem.refundId);
          if (existingRefund) {
            return {
              replayed: true as const,
              refund: existingRefund,
              orderSnapshot: state.orders.find((o) => o.id === existingRefund.orderId)!,
              shouldCallApi: false,
              apiProvider: undefined as undefined | 'easypaisa' | 'jazzcash',
              merchantTxnRef: undefined as string | undefined,
            };
          }
        }
      }

      const orderIdx = state.orders.findIndex((o) => o.id === input.orderId);
      if (orderIdx === -1) {
        throw new PaymentServiceError(404, 'Order not found for refund.', 'ORDER_NOT_FOUND');
      }
      const order = state.orders[orderIdx];
      const paymentStatus = order.paymentDetails?.paymentStatus || 'Pending Verification';

      if (!REFUND_ELIGIBLE_PAYMENT_STATUSES.includes(paymentStatus)) {
        logSecurityEvent({
          event: 'refund_outcome',
          outcome: 'blocked',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: input.adminUsername,
          orderId: order.id,
          amountPkr: amount,
          reason: `Refund rejected for ineligible payment status: ${paymentStatus}.`,
        });
        throw new PaymentServiceError(
          409,
          `Order with payment status '${paymentStatus}' is not eligible for refund. Only verified paid orders can be refunded.`,
          'REFUND_NOT_ELIGIBLE'
        );
      }

      // Strictly cap refundable amount against verified amount actually received (never untrusted client amount)
      const verifiedReceived = Number(
        order.verifiedAmountReceivedPkr ?? order.paymentDetails?.verifiedAmountReceivedPkr ?? 0
      );
      if (!Number.isFinite(verifiedReceived) || verifiedReceived <= 0) {
        throw new PaymentServiceError(
          409,
          'Order has no verified received payment amount recorded and cannot be refunded.',
          'REFUND_NO_VERIFIED_FUNDS'
        );
      }

      const reservedOrProcessedTotal = state.refunds
        .filter((r) => r.orderId === order.id && r.status !== 'Failed')
        .reduce((sum, r) => sum + r.amountPkr, 0);

      const remainingRefundable = Math.max(0, Number((verifiedReceived - reservedOrProcessedTotal).toFixed(2)));
      if (reservedOrProcessedTotal + amount > verifiedReceived + 0.009) {
        logSecurityEvent({
          event: 'refund_outcome',
          outcome: 'blocked',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: input.adminUsername,
          orderId: order.id,
          amountPkr: amount,
          reason: `Refund exceeds remaining verified refundable balance (PKR ${remainingRefundable}).`,
        });
        throw new PaymentServiceError(
          400,
          `Refund exceeds verified refundable balance (Remaining refundable: PKR ${remainingRefundable.toLocaleString()}).`,
          'REFUND_EXCEEDS_BALANCE'
        );
      }

      const gatewayProvider = order.paymentDetails?.gatewayProvider;
      const merchantTxnRef = order.paymentDetails?.merchantTxnRef;
      const tx =
        state.paymentTransactions.find((t) => t.orderId === order.id && t.status === 'Settled') ||
        state.paymentTransactions.find((t) => t.orderId === order.id);

      let apiProvider: 'easypaisa' | 'jazzcash' | undefined;
      if (
        gatewayProvider === 'JazzCash MWALLET v2.0' &&
        merchantTxnRef &&
        paymentStatus === 'Paid' &&
        isJazzCashConfigured()
      ) {
        apiProvider = 'jazzcash';
      } else if (
        gatewayProvider === 'Easypaisa REST API v4' &&
        merchantTxnRef &&
        paymentStatus === 'Paid'
      ) {
        apiProvider = 'easypaisa';
      }

      const nowIso = new Date().toISOString();
      const refund: RefundRecord = {
        id: `ref-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        orderId: order.id,
        transactionId: tx?.id,
        amountPkr: amount,
        reason: cleanReason,
        status: apiProvider ? 'Pending' : 'Pending Manual Refund',
        providerConfirmed: false,
        provider: gatewayProvider || order.paymentMethod,
        refundMode: 'manual',
        idempotencyKey: cleanIdemKey,
        processedBy: input.adminUsername,
        createdAt: nowIso,
      };
      state.refunds.unshift(refund);

      if (cleanIdemKey) {
        state.refundIdempotencyRecords.unshift({
          key: cleanIdemKey,
          refundId: refund.id,
          orderId: order.id,
          createdAt: nowIso,
        });
      }

      if (!apiProvider) {
        order.auditEvents = [
          ...(order.auditEvents || []),
          {
            id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: nowIso,
            actor: input.adminUsername,
            actorRole: 'admin',
            toStatus: order.status,
            action: `Manual refund of PKR ${refund.amountPkr.toLocaleString()} reserved as Pending Manual Refund — awaiting external disbursement & admin confirmation (${cleanReason})`,
          },
        ];
      }

      return {
        replayed: false as const,
        refund,
        orderSnapshot: { ...order, customer: { ...order.customer } },
        shouldCallApi: Boolean(apiProvider),
        apiProvider,
        merchantTxnRef,
      };
    });

    if (reservation.replayed) {
      return reservation.refund;
    }

    // Step 2: Execute optional automated provider refund outside the store mutation lock
    if (reservation.shouldCallApi && reservation.apiProvider && reservation.merchantTxnRef) {
      const gwResult =
        reservation.apiProvider === 'jazzcash'
          ? await refundJazzCashTransaction({
              merchantTxnRef: reservation.merchantTxnRef,
              amountPkr: amount,
            })
          : await refundEasypaisaTransaction({
              merchantTxnRef: reservation.merchantTxnRef,
              amountPkr: amount,
              reason: cleanReason,
            });

      const finalized = await store.withMutation((state) => {
        const ref = state.refunds.find((r) => r.id === reservation.refund.id);
        const order = state.orders.find((o) => o.id === reservation.orderSnapshot.id);
        if (!ref) return reservation.refund;

        ref.refundMode = gwResult.supported ? 'api' : 'manual';
        ref.status = gwResult.status;
        ref.providerConfirmed = gwResult.providerConfirmed;
        ref.providerRefundRef = gwResult.providerRefundRef;
        ref.providerResponseCode = gwResult.responseCode;
        ref.providerResponseMessage = gwResult.responseMessage;

        if (order) {
          // Only update order paymentStatus to Refunded/Partially Refunded when refund is CONFIRMED by provider
          if (ref.providerConfirmed && ref.status === 'Processed') {
            const verifiedReceived = Number(
              order.verifiedAmountReceivedPkr ?? order.paymentDetails?.verifiedAmountReceivedPkr ?? order.total
            );
            const confirmedTotal = state.refunds
              .filter((r) => r.orderId === order.id && r.status === 'Processed' && r.providerConfirmed)
              .reduce((sum, r) => sum + r.amountPkr, 0);
            const isFullRefund = confirmedTotal >= verifiedReceived - 0.009;
            order.paymentDetails = {
              ...(order.paymentDetails || {}),
              paymentStatus: isFullRefund ? 'Refunded' : 'Partially Refunded',
            };
            const tx = state.paymentTransactions.find((t) => t.id === ref.transactionId);
            if (isFullRefund && tx && canTransitionPaymentTxStatus(tx.status, 'Refunded')) {
              tx.status = 'Refunded';
            }
          }

          order.auditEvents = [
            ...(order.auditEvents || []),
            {
              id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              timestamp: new Date().toISOString(),
              actor: input.adminUsername,
              actorRole: 'admin',
              toStatus: order.status,
              action: ref.providerConfirmed
                ? `Provider-confirmed ${(ref.refundMode || 'api').toUpperCase()} refund of PKR ${ref.amountPkr.toLocaleString()} (${ref.providerRefundRef || ref.id}): ${cleanReason}`
                : ref.status === 'Failed'
                ? `Gateway refund attempt failed (${ref.providerResponseCode || 'ERR'}): ${ref.providerResponseMessage || cleanReason}`
                : `Manual refund of PKR ${ref.amountPkr.toLocaleString()} recorded as Pending Manual Refund — awaiting external disbursement & confirmation (${cleanReason})`,
            },
          ];
        }

        return ref;
      });

      logSecurityEvent({
        event: 'refund_outcome',
        outcome: finalized.status === 'Failed' ? 'failure' : 'success',
        level: finalized.status === 'Failed' ? 'WARN' : 'INFO',
        correlationId: input.correlationId,
        actor: input.adminUsername,
        orderId: finalized.orderId,
        provider: finalized.provider,
        amountPkr: finalized.amountPkr,
        reason: `Refund status: ${finalized.status}`,
        metadata: { refundId: finalized.id, refundMode: finalized.refundMode || 'manual', providerConfirmed: Boolean(finalized.providerConfirmed) },
      });

      if (finalized.providerConfirmed) {
        await sendDeduplicatedPaymentSms(store, {
          orderId: reservation.orderSnapshot.id,
          eventType: 'refund_processed',
          recipientPhone: reservation.orderSnapshot.customer.phone,
          amountPkr: finalized.amountPkr,
          paymentMethod: reservation.orderSnapshot.paymentMethod,
          transactionRef: finalized.providerRefundRef || finalized.id,
        });
      }

      return finalized;
    }

    logSecurityEvent({
      event: 'refund_outcome',
      outcome: 'success',
      level: 'INFO',
      correlationId: input.correlationId,
      actor: input.adminUsername,
      orderId: reservation.refund.orderId,
      provider: reservation.refund.provider,
      amountPkr: reservation.refund.amountPkr,
      reason: 'Refund reserved as Pending Manual Refund.',
      metadata: { refundId: reservation.refund.id, refundMode: 'manual', providerConfirmed: false },
    });

    return reservation.refund;
  }

  /**
   * Confirms a previously reserved Pending Manual Refund after an authorized admin
   * completes external disbursement in the merchant portal or bank.
   */
  async function confirmManualRefund(input: {
    refundId: string;
    adminUsername: string;
    confirmationRef: string;
    correlationId?: string;
  }): Promise<RefundRecord> {
    const cleanRef = sanitizeString(input.confirmationRef, 120);
    if (!cleanRef) {
      throw new PaymentServiceError(
        400,
        'External refund confirmation reference is required.',
        'CONFIRMATION_REF_REQUIRED'
      );
    }
    const normalizedConfirmRef = cleanRef.replace(/[\s\-_]+/g, '').toUpperCase();

    const result = await store.withMutation((state) => {
      const ref = state.refunds.find((r) => r.id === input.refundId);
      if (!ref) {
        throw new PaymentServiceError(404, 'Refund record not found.', 'REFUND_NOT_FOUND');
      }
      if (ref.status === 'Processed') {
        return { refund: ref, alreadyProcessed: true };
      }
      if (ref.status !== 'Pending Manual Refund') {
        throw new PaymentServiceError(
          409,
          `Only 'Pending Manual Refund' records can be manually confirmed (current: '${ref.status}').`,
          'INVALID_REFUND_STATE'
        );
      }

      // Enforce uniqueness of external confirmation reference across refunds.
      const dupRefund = state.refunds.find((r) => {
        if (r.id === ref.id) return false;
        const existingRef = r.manualConfirmRef || r.providerRefundRef;
        if (!existingRef) return false;
        return existingRef.replace(/[\s\-_]+/g, '').toUpperCase() === normalizedConfirmRef;
      });
      if (dupRefund) {
        logSecurityEvent({
          event: 'refund_outcome',
          outcome: 'blocked',
          level: 'WARN',
          correlationId: input.correlationId,
          actor: input.adminUsername,
          orderId: ref.orderId,
          provider: ref.provider,
          amountPkr: ref.amountPkr,
          reason: 'Manual refund confirmation reference is already assigned to another refund.',
          metadata: { refundId: ref.id, conflictingRefundId: dupRefund.id },
        });
        throw new PaymentServiceError(
          409,
          'This refund confirmation reference has already been used for another refund.',
          'DUPLICATE_REFUND_REF'
        );
      }

      const nowIso = new Date().toISOString();
      ref.status = 'Processed';
      ref.providerConfirmed = true;
      ref.manualConfirmRef = cleanRef;
      ref.providerRefundRef = cleanRef;
      ref.confirmedBy = input.adminUsername;
      ref.confirmedAt = nowIso;

      const order = state.orders.find((o) => o.id === ref.orderId);
      if (order) {
        const verifiedReceived = Number(
          order.verifiedAmountReceivedPkr ?? order.paymentDetails?.verifiedAmountReceivedPkr ?? order.total
        );
        const confirmedTotal = state.refunds
          .filter((r) => r.orderId === order.id && r.status === 'Processed')
          .reduce((sum, r) => sum + r.amountPkr, 0);
        const isFullRefund = confirmedTotal >= verifiedReceived - 0.009;
        order.paymentDetails = {
          ...(order.paymentDetails || {}),
          paymentStatus: isFullRefund ? 'Refunded' : 'Partially Refunded',
        };
        const tx = state.paymentTransactions.find((t) => t.id === ref.transactionId);
        if (isFullRefund && tx && canTransitionPaymentTxStatus(tx.status, 'Refunded')) {
          tx.status = 'Refunded';
        }
        order.auditEvents = [
          ...(order.auditEvents || []),
          {
            id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: nowIso,
            actor: input.adminUsername,
            actorRole: 'admin',
            toStatus: order.status,
            action: `Manual refund ${ref.id} (PKR ${ref.amountPkr.toLocaleString()}) confirmed externally (Ref: ${cleanRef})`,
          },
        ];
      }
      return { refund: ref, alreadyProcessed: false };
    });

    if (result.alreadyProcessed) {
      logSecurityEvent({
        event: 'refund_outcome',
        outcome: 'flagged',
        level: 'WARN',
        correlationId: input.correlationId,
        actor: input.adminUsername,
        orderId: result.refund.orderId,
        provider: result.refund.provider,
        amountPkr: result.refund.amountPkr,
        reason: 'Ignored duplicate manual refund confirmation attempt; existing confirmation preserved.',
        metadata: { refundId: result.refund.id, existingManualConfirmRef: result.refund.manualConfirmRef || null },
      });
      return result.refund;
    }

    logSecurityEvent({
      event: 'refund_outcome',
      outcome: 'success',
      level: 'INFO',
      correlationId: input.correlationId,
      actor: input.adminUsername,
      orderId: result.refund.orderId,
      provider: result.refund.provider,
      amountPkr: result.refund.amountPkr,
      reason: 'Manual refund confirmed by administrator.',
      metadata: { refundId: result.refund.id, manualConfirmRef: cleanRef },
    });

    return result.refund;
  }

  return {
    getGatewayCapabilities,
    initiateWalletPayment,
    processEasypaisaCallback,
    processJazzCashCallback,
    inquireAndSyncOrderPayment,
    getReconciliationSummary,
    processSignedWebhook,
    reconcileTransaction,
    recordRefund,
    confirmManualRefund,
  };
}
