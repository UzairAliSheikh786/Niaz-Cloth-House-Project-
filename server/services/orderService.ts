import crypto from 'crypto';
import { DomainOrder } from '../../src/core/domain/OrderState.ts';
import {
  PricingEngine,
  PromotionalSalePricingStrategy,
  StandardRetailPricingStrategy,
} from '../../src/core/domain/PricingEngine.ts';
import { PaymentGatewayFactory } from '../../src/core/payments/PaymentGateways.ts';
import type {
  CartItem,
  Order,
  OrderAuditEvent,
  OrderPaymentStatus,
  OrderStatus,
  PaymentMethod,
  PaymentTransactionRecord,
  StockMovementRecord,
} from '../../src/types.ts';
import { getEnvConfig, timingSafeCompare } from '../config/env.ts';
import { sanitizeString } from '../middleware/security.ts';
import type { PersistentStore } from '../store/persistentStore.ts';
import { sendDeduplicatedPaymentSms } from './payments/smsService.ts';
import { findDuplicateTidConflict, resolveTidProviderFamily } from './payments/tidUtils.ts';
import { logSecurityEvent } from './securityLogger.ts';

const ALLOWED_PAYMENT_METHODS: PaymentMethod[] = [
  'Cash on Delivery',
  'EasyPaisa',
  'JazzCash',
  'Direct Bank Transfer',
  'WhatsApp Direct',
  'Online Payment Gateway (Debit/Credit Card)',
];

export class OrderServiceError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function createOrderService(store: PersistentStore) {
  function generateSecureOrderId(): string {
    return `NCH-70-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  }

  function resolveActivePromotion(promotions: { id: string; title: string; discountPercent: number; startDate: string; endDate: string; active: boolean }[]) {
    const now = Date.now();
    return (
      promotions.find((p) => {
        if (!p.active || p.discountPercent <= 0) return false;
        const start = p.startDate ? new Date(p.startDate).getTime() : 0;
        const end = p.endDate ? new Date(p.endDate).getTime() : Number.MAX_SAFE_INTEGER;
        return now >= start && now <= end;
      }) || null
    );
  }

  function generateTrackingToken(orderId: string, ttlSeconds = 30 * 24 * 60 * 60): string | undefined {
    const key = getEnvConfig().sessionKey;
    if (!key) return undefined;
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const payload = `${orderId.toUpperCase()}.${exp}`;
    const sig = crypto.createHmac('sha256', `nch-track:${key}`).update(payload).digest('base64url');
    return `${exp}.${sig}`;
  }

  function verifyTrackingToken(orderId: string, rawToken: string | undefined): boolean {
    if (!rawToken) return false;
    const key = getEnvConfig().sessionKey;
    if (!key) return false;
    const trimmed = String(rawToken).trim();
    const parts = trimmed.split('.');
    if (parts.length !== 2) return false;
    const [expStr, receivedSig] = parts;
    const exp = Number(expStr);
    if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;
    const payload = `${orderId.toUpperCase()}.${exp}`;
    const expectedSig = crypto.createHmac('sha256', `nch-track:${key}`).update(payload).digest('base64url');
    return timingSafeCompare(receivedSig, expectedSig);
  }

  async function placeAuthoritativeOrder(input: {
    customer: any;
    items: any[];
    paymentMethod?: string;
    paymentDetails?: any;
    idempotencyKey?: string;
    currency?: string;
    fxRate?: number;
    userId?: string;
    correlationId?: string;
    /** Server-only flag set exclusively by POST /api/payments/initiate (never accepted from public POST /api/orders). */
    isApiGatewayInitiation?: boolean;
  }): Promise<{ order: Order; idempotentReplay: boolean; trackingToken?: string }> {
    const customerRaw = input.customer || {};
    const fullName = sanitizeString(customerRaw.fullName, 100);
    const phone = sanitizeString(customerRaw.phone, 32);
    const whatsapp = sanitizeString(customerRaw.whatsapp || customerRaw.phone, 32);
    const address = sanitizeString(customerRaw.address, 260);
    const city = sanitizeString(customerRaw.city || 'Rawalpindi', 80);
    const province = sanitizeString(customerRaw.province || 'Punjab', 80);
    const country = sanitizeString(customerRaw.country || 'Pakistan', 80);
    const email = customerRaw.email ? sanitizeString(customerRaw.email, 120) : undefined;
    const notes = customerRaw.notes ? sanitizeString(customerRaw.notes, 300) : '';
    const isInternational = Boolean(customerRaw.isInternational) || country.toLowerCase() !== 'pakistan';

    if (fullName.length < 2 || phone.replace(/\D/g, '').length < 7 || address.length < 5) {
      throw new OrderServiceError(
        400,
        'VALIDATION_ERROR',
        'Valid customer name, phone number (7+ digits), and complete delivery address are required.'
      );
    }

    if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 50) {
      throw new OrderServiceError(
        400,
        'VALIDATION_ERROR',
        'Order must contain between 1 and 50 line items.'
      );
    }

    const methodRaw = sanitizeString(input.paymentMethod || 'Cash on Delivery', 60) as PaymentMethod;
    if (!ALLOWED_PAYMENT_METHODS.includes(methodRaw)) {
      throw new OrderServiceError(400, 'INVALID_PAYMENT_METHOD', 'Unsupported payment method.');
    }

    if (methodRaw === 'Online Payment Gateway (Debit/Credit Card)') {
      throw new OrderServiceError(
        501,
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
        'Card gateway is not enabled on this store. Please choose EasyPaisa, JazzCash, Bank Transfer, Cash on Delivery, or WhatsApp Direct.'
      );
    }

    const idempotencyKey = sanitizeString(input.idempotencyKey, 128) || undefined;

    const result = await store.withMutation(async (state) => {
      // 1. Check idempotency key first
      if (idempotencyKey) {
        const existingIdem = state.idempotencyRecords.find((r) => r.key === idempotencyKey);
        if (existingIdem) {
          const existingOrder = state.orders.find((o) => o.id === existingIdem.orderId);
          if (existingOrder) {
            return { order: existingOrder, idempotentReplay: true };
          }
        }
      }

      // 1b. Enforce provider-scoped uniqueness for manually submitted external TIDs atomically
      const candidateTxRef = sanitizeString(input.paymentDetails?.transactionId, 80);
      if (candidateTxRef) {
        const conflict = findDuplicateTidConflict(state, {
          providerOrMethod: methodRaw,
          rawTid: candidateTxRef,
        });
        if (conflict) {
          logSecurityEvent({
            event: 'duplicate_tid_attempt',
            outcome: 'blocked',
            level: 'WARN',
            correlationId: input.correlationId,
            actor: 'customer',
            provider: resolveTidProviderFamily(methodRaw),
            orderId: conflict.orderId,
            reason: 'Manual transaction reference already associated with another order.',
          });
          throw new OrderServiceError(
            409,
            'DUPLICATE_TRANSACTION_ID',
            'This transaction reference ID has already been submitted for another order. Verify your receipt or contact support.'
          );
        }
      }

      // 2. Validate quantities & stock before mutating inventory
      const requestedStockByProductId = new Map<string, number>();
      const preparedItems: { productIndex: number; qty: number; selectedColor: string; selectedColorHex?: string; selectedDesign: string; designAddon: number }[] = [];

      for (const rawItem of input.items) {
        const productId = sanitizeString(rawItem?.productId || rawItem?.product?.id || rawItem?.id, 128);
        const qtyRaw = Number(rawItem?.quantity);
        if (!Number.isInteger(qtyRaw) || qtyRaw <= 0 || qtyRaw > 50) {
          throw new OrderServiceError(
            400,
            'INVALID_QUANTITY',
            `Invalid item quantity (${String(rawItem?.quantity)}). Must be an integer between 1 and 50.`
          );
        }

        const pIndex = state.products.findIndex((p) => p.id === productId);
        if (pIndex === -1) {
          throw new OrderServiceError(400, 'PRODUCT_NOT_FOUND', `Product '${productId}' was not found in catalog.`);
        }
        const product = state.products[pIndex];
        if (product.archived) {
          throw new OrderServiceError(400, 'PRODUCT_ARCHIVED', `Product '${product.title}' is archived and unavailable.`);
        }

        const currentStock = typeof product.stockQuantity === 'number' ? product.stockQuantity : product.inStock ? 10 : 0;
        const totalNeeded = (requestedStockByProductId.get(product.id) || 0) + qtyRaw;
        if (!product.inStock || currentStock < totalNeeded) {
          throw new OrderServiceError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient stock for '${product.title}'. Available: ${Math.max(0, currentStock)}, requested: ${totalNeeded}.`
          );
        }
        requestedStockByProductId.set(product.id, totalNeeded);

        let designAddon = 0;
        let selectedDesignName = sanitizeString(rawItem?.selectedDesign, 100);
        if (selectedDesignName && Array.isArray(product.designOptions)) {
          const opt = product.designOptions.find(
            (d) => d.name === selectedDesignName || d.id === selectedDesignName
          );
          if (opt) {
            selectedDesignName = opt.name;
            designAddon = Math.max(0, Number(opt.additionalPrice) || 0);
          }
        } else {
          selectedDesignName = product.designOptions?.[0]?.name || 'Standard Unstitched Cut';
        }

        preparedItems.push({
          productIndex: pIndex,
          qty: qtyRaw,
          selectedColor: sanitizeString(rawItem?.selectedColor || product.color, 60),
          selectedColorHex: rawItem?.selectedColorHex ? sanitizeString(rawItem.selectedColorHex, 20) : product.colorHex,
          selectedDesign: selectedDesignName,
          designAddon,
        });
      }

      // 3. Authoritative Pricing Calculation
      let itemsSubtotal = 0;
      const orderItems: CartItem[] = [];

      for (const prep of preparedItems) {
        const product = state.products[prep.productIndex];
        const unitPrice = Math.max(0, Number(product.price));
        itemsSubtotal += (unitPrice + prep.designAddon) * prep.qty;
        orderItems.push({
          product: { ...product },
          quantity: prep.qty,
          selectedColor: prep.selectedColor,
          selectedColorHex: prep.selectedColorHex,
          selectedDesign: prep.selectedDesign,
        });
      }

      const activePromo = resolveActivePromotion(state.storeSettings.promotions || []);
      const strategy = activePromo
        ? new PromotionalSalePricingStrategy(activePromo.discountPercent)
        : new StandardRetailPricingStrategy();
      const pricingEngine = new PricingEngine(
        Number(state.storeSettings.freeShippingThreshold) || 5000,
        isInternational
          ? Number(state.storeSettings.internationalShippingFee) || 4500
          : Number(state.storeSettings.shippingFee) || 250
      );
      const breakdown = pricingEngine.computeOrder(itemsSubtotal, strategy);
      const shippingFee = isInternational
        ? Number(state.storeSettings.internationalShippingFee) || 4500
        : breakdown.shippingFee;

      // Authoritative Advance Online Payment Discount (Option B — STRICT policy):
      // - Easypaisa REST API v4 / JazzCash MWALLET v2.0 API-initiated orders (isApiGatewayInitiation === true,
      //   set strictly server-side by POST /api/payments/initiate) receive the configured 3% or 5% discount snapshot
      //   at order creation before shipping.
      // - Manual Easypaisa / JazzCash TID transfers, COD, Direct Bank Transfer, and WhatsApp Direct ALWAYS receive 0% discount.
      // - Never recalculated retroactively during reconciliation or from future StoreSettings changes.
      const isAdvanceOnlineMethod = methodRaw === 'EasyPaisa' || methodRaw === 'JazzCash';
      const advanceDiscountEnabled = state.storeSettings.advancePaymentDiscountEnabled !== false;
      const configuredAdvancePct =
        Number(state.storeSettings.advancePaymentDiscountPercent) === 5 ? 5 : 3;
      const eligibleSubtotal = Math.max(0, breakdown.subtotal - breakdown.discountTotal);
      const isEligibleForImmediateApiDiscount =
        isAdvanceOnlineMethod && Boolean(input.isApiGatewayInitiation) && advanceDiscountEnabled;
      const advanceDiscountPercent = isEligibleForImmediateApiDiscount ? configuredAdvancePct : 0;
      const advanceDiscountAmount =
        advanceDiscountPercent > 0
          ? Math.round((eligibleSubtotal * advanceDiscountPercent) / 100)
          : 0;
      const totalDiscountCombined = breakdown.discountTotal + advanceDiscountAmount;
      const finalTotal = Math.max(0, eligibleSubtotal - advanceDiscountAmount + shippingFee);

      const orderId = generateSecureOrderId();
      const nowIso = new Date().toISOString();

      // 4. Atomic stock deduction & StockMovement ledger
      for (const [pid, deductQty] of requestedStockByProductId.entries()) {
        const prod = state.products.find((p) => p.id === pid)!;
        const prevStock = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 10;
        const nextStock = Math.max(0, prevStock - deductQty);
        prod.stockQuantity = nextStock;
        prod.inStock = nextStock > 0;

        const movement: StockMovementRecord = {
          id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: nowIso,
          productId: prod.id,
          sku: prod.sku || prod.id,
          productTitle: prod.title,
          type: 'sale_deduction',
          delta: -deductQty,
          previousStock: prevStock,
          newStock: nextStock,
          referenceId: orderId,
          actor: fullName,
          note: `Order reservation/deduction (${methodRaw})`,
        };
        state.stockMovements.unshift(movement);
      }

      // 5. Gateway Processing (Server-authoritative: never accepts client "Paid")
      const gateway = PaymentGatewayFactory.getGateway(methodRaw);
      const customerObj = {
        fullName,
        phone,
        whatsapp,
        email,
        address,
        city,
        province,
        country,
        isInternational,
        postalCode: customerRaw.postalCode ? sanitizeString(customerRaw.postalCode, 20) : undefined,
        notes,
      };
      const cleanPaymentDetails = input.paymentDetails || {};
      const gatewayCheck = gateway.validate({ amount: finalTotal, customer: customerObj });
      if (!gatewayCheck.isValid) {
        throw new OrderServiceError(400, 'GATEWAY_VALIDATION_FAILED', gatewayCheck.error || 'Invalid payment input.');
      }

      const txRef = sanitizeString(cleanPaymentDetails.transactionId, 80) || undefined;
      const senderNum = sanitizeString(cleanPaymentDetails.senderNumber, 32) || undefined;
      const paymentStatus: OrderPaymentStatus =
        methodRaw === 'Cash on Delivery' ? 'COD (Pending Collection)' : 'Pending Verification';

      const auditEvent: OrderAuditEvent = {
        id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: nowIso,
        actor: fullName,
        actorRole: 'customer',
        toStatus: 'Pending',
        action:
          advanceDiscountAmount > 0
            ? `Order created (${methodRaw} API) — ${advanceDiscountPercent}% advance discount (-PKR ${advanceDiscountAmount.toLocaleString()}), expected total PKR ${finalTotal.toLocaleString()}`
            : isAdvanceOnlineMethod
            ? `Order created (${methodRaw} manual transfer${txRef ? `, unverified TID: ${txRef}` : ''}) — 0% advance discount (Option B), expected total PKR ${finalTotal.toLocaleString()}`
            : `Order created (${methodRaw}) — 0% advance discount, expected total PKR ${finalTotal.toLocaleString()}`,
      };

      const order: Order = {
        id: orderId,
        userId: input.userId ? sanitizeString(input.userId, 128) : undefined,
        date: nowIso,
        customer: customerObj,
        items: orderItems,
        subtotal: breakdown.subtotal,
        discountTotal: totalDiscountCombined,
        promoDiscountAmount: breakdown.discountTotal,
        advanceDiscountPercent,
        advanceDiscountAmount,
        advanceDiscountRateSnapshot: advanceDiscountPercent,
        promotionTitle: activePromo?.title,
        shipping: shippingFee,
        total: finalTotal,
        expectedAmountPkr: finalTotal,
        verifiedAmountReceivedPkr: 0,
        balanceDuePkr: finalTotal,
        overpaymentPkr: 0,
        currency: input.currency === 'USD' ? 'USD' : 'PKR',
        fxRateApplied: typeof input.fxRate === 'number' && input.fxRate > 0 ? input.fxRate : undefined,
        status: 'Pending',
        paymentMethod: methodRaw,
        paymentDetails: {
          transactionId: txRef,
          senderNumber: senderNum,
          paymentStatus,
          expectedAmountPkr: finalTotal,
          verifiedAmountReceivedPkr: 0,
          balanceDuePkr: finalTotal,
          overpaymentPkr: 0,
          overpaymentFlag: false,
        },
        idempotencyKey,
        auditEvents: [auditEvent],
      };

      state.orders.unshift(order);
      if (state.orders.length > 2000) state.orders.pop();

      const txRecord: PaymentTransactionRecord = {
        id: `txn-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        orderId: order.id,
        provider: methodRaw,
        method: methodRaw,
        amountPkr: finalTotal,
        expectedAmountPkr: finalTotal,
        verifiedAmountReceivedPkr: 0,
        balanceDuePkr: finalTotal,
        overpaymentPkr: 0,
        overpaymentFlag: false,
        advanceDiscountPercent,
        advanceDiscountAmount,
        status: methodRaw === 'Cash on Delivery' ? 'COD Pending' : 'Pending Verification',
        externalReference: txRef,
        senderNumber: senderNum,
        customerName: fullName,
        customerPhone: phone,
        attemptNumber: 1,
        createdAt: nowIso,
        reconciled: false,
      };
      state.paymentTransactions.unshift(txRecord);

      if (idempotencyKey) {
        state.idempotencyRecords.unshift({ key: idempotencyKey, orderId: order.id, createdAt: nowIso });
      }

      return { order, idempotentReplay: false };
    });

    // Send honest COD order-registered SMS (never a payment-success message) outside mutation lock
    if (!result.idempotentReplay && result.order.paymentMethod === 'Cash on Delivery') {
      try {
        const smsInfo = await sendDeduplicatedPaymentSms(store, {
          orderId: result.order.id,
          eventType: 'order_confirmed_cod',
          recipientPhone: result.order.customer.phone,
          amountPkr: result.order.total,
          paymentMethod: 'Cash on Delivery',
        });
        await store.withMutation((state) => {
          const ord = state.orders.find((o) => o.id === result.order.id);
          if (ord) {
            ord.paymentDetails = {
              ...(ord.paymentDetails || {}),
              smsNotification: smsInfo,
            };
          }
          const tx = state.paymentTransactions.find((t) => t.orderId === result.order.id);
          if (tx) {
            tx.smsStatus = smsInfo.status;
            tx.smsProvider = smsInfo.provider;
            tx.smsMessageId = smsInfo.messageId;
          }
        });
        result.order.paymentDetails = {
          ...(result.order.paymentDetails || {}),
          smsNotification: smsInfo,
        };
      } catch {
        // Non-blocking SMS failure never cancels a confirmed order
      }
    }

    return {
      ...result,
      trackingToken: generateTrackingToken(result.order.id),
    };
  }

  async function transitionOrderStatus(
    orderId: string,
    nextStatus: OrderStatus,
    actor: string,
    note?: string
  ): Promise<Order> {
    return store.withMutation((state) => {
      const idx = state.orders.findIndex((o) => o.id === orderId);
      if (idx === -1) {
        throw new OrderServiceError(404, 'ORDER_NOT_FOUND', `Order '${orderId}' was not found.`);
      }

      const currentOrder = state.orders[idx];
      const domain = new DomainOrder(currentOrder);
      if (!domain.canTransitionTo(nextStatus)) {
        throw new OrderServiceError(
          400,
          'INVALID_TRANSITION',
          `Cannot transition order from '${currentOrder.status}' to '${nextStatus}'. Allowed next stages: ${
            domain.getAllowedNextStatuses().join(', ') || 'None (terminal state)'
          }.`
        );
      }

      const previousStatus = currentOrder.status;
      domain.transitionTo(nextStatus, actor, 'admin', note ? sanitizeString(note, 240) : undefined);
      const updated = domain.toOrder();

      // Auto-restore stock on entering Cancelled or Returned from non-restored stage
      const alreadyRestored = ['Cancelled', 'Returned', 'Failed'].includes(previousStatus);
      if (!alreadyRestored && (nextStatus === 'Cancelled' || nextStatus === 'Returned')) {
        const movementType = nextStatus === 'Cancelled' ? 'cancel_restock' : 'return_restock';
        for (const item of updated.items) {
          const prod = state.products.find((p) => p.id === item.product.id);
          if (!prod) continue;
          const prevStock = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 0;
          const nextStock = prevStock + item.quantity;
          prod.stockQuantity = nextStock;
          prod.inStock = nextStock > 0;
          state.stockMovements.unshift({
            id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: new Date().toISOString(),
            productId: prod.id,
            sku: prod.sku || prod.id,
            productTitle: prod.title,
            type: movementType,
            delta: item.quantity,
            previousStock: prevStock,
            newStock: nextStock,
            referenceId: updated.id,
            actor,
            note: `Automatic restock on order ${nextStatus}`,
          });
        }
      }

      // If COD order is delivered cleanly and pending payment, reflect collected cash
      if (nextStatus === 'Delivered' && updated.paymentMethod === 'Cash on Delivery') {
        const expected = updated.expectedAmountPkr ?? updated.total;
        updated.expectedAmountPkr = expected;
        updated.verifiedAmountReceivedPkr = expected;
        updated.balanceDuePkr = 0;
        updated.overpaymentPkr = 0;
        updated.paymentDetails = {
          ...(updated.paymentDetails || {}),
          paymentStatus: 'Paid',
          paidAt: new Date().toISOString(),
          expectedAmountPkr: expected,
          verifiedAmountReceivedPkr: expected,
          balanceDuePkr: 0,
          overpaymentPkr: 0,
          overpaymentFlag: false,
        };
        const tx = state.paymentTransactions.find((t) => t.orderId === updated.id);
        if (tx && tx.status === 'COD Pending') {
          tx.status = 'Settled';
          tx.expectedAmountPkr = tx.expectedAmountPkr ?? tx.amountPkr;
          tx.verifiedAmountReceivedPkr = tx.expectedAmountPkr;
          tx.balanceDuePkr = 0;
          tx.overpaymentPkr = 0;
          tx.overpaymentFlag = false;
          tx.verifiedAt = new Date().toISOString();
          tx.verifiedBy = actor;
          tx.reconciled = true;
        }
      }

      state.orders[idx] = updated;
      return updated;
    });
  }

  async function expireAbandonedPendingOrders(options?: {
    maxAgeMinutes?: number;
    actor?: string;
  }): Promise<{ expiredCount: number; expiredOrderIds: string[]; restockedUnits: number }> {
    const maxAgeMinutes = Math.max(5, Math.min(Number(options?.maxAgeMinutes) || 60, 7 * 24 * 60));
    const actor = sanitizeString(options?.actor || 'system:reservation-expiry', 80) || 'system:reservation-expiry';
    const cutoffMs = Date.now() - maxAgeMinutes * 60 * 1000;

    return store.withMutation((state) => {
      const expiredOrderIds: string[] = [];
      let restockedUnits = 0;
      const nowIso = new Date().toISOString();

      for (let i = 0; i < state.orders.length; i++) {
        const ord = state.orders[i];
        if (ord.status !== 'Pending') continue;
        // Never expire COD or WhatsApp Direct orders awaiting offline fulfillment
        if (ord.paymentMethod === 'Cash on Delivery' || ord.paymentMethod === 'WhatsApp Direct') continue;
        // Never expire any order that has verified funds received or a settled/partial/overpaid status
        const payStatus = ord.paymentDetails?.paymentStatus || 'Pending Verification';
        if (payStatus !== 'Pending Verification') continue;
        const verifiedReceived = Number(
          ord.verifiedAmountReceivedPkr ?? ord.paymentDetails?.verifiedAmountReceivedPkr ?? 0
        );
        if (verifiedReceived > 0) continue;

        const createdMs = Date.parse(ord.date);
        if (!Number.isFinite(createdMs) || createdMs > cutoffMs) continue;

        // If any transaction for this order has received funds or settled, leave untouched
        const hasFundedTx = state.paymentTransactions.some(
          (t) =>
            t.orderId === ord.id &&
            (t.status === 'Settled' ||
              t.status === 'Partially Paid' ||
              t.status === 'Overpaid' ||
              t.status === 'Refunded' ||
              (t.verifiedAmountReceivedPkr ?? 0) > 0)
        );
        if (hasFundedTx) continue;

        const domain = new DomainOrder(ord);
        if (!domain.canTransitionTo('Cancelled')) continue;
        domain.transitionTo(
          'Cancelled',
          actor,
          'system',
          `Auto-expired unpaid online order reservation after ${maxAgeMinutes} minutes`
        );
        const updated = domain.toOrder();
        updated.paymentDetails = {
          ...(updated.paymentDetails || {}),
          paymentStatus: 'Expired',
          failureReason: `Order reservation expired after ${maxAgeMinutes} minutes without verified payment.`,
        };
        state.orders[i] = updated;

        for (const tx of state.paymentTransactions) {
          if (tx.orderId === ord.id && tx.status === 'Pending Verification') {
            tx.status = 'Expired';
          }
        }

        for (const item of updated.items) {
          const prod = state.products.find((p) => p.id === item.product.id);
          if (!prod) continue;
          const prevStock = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 0;
          const nextStock = prevStock + item.quantity;
          prod.stockQuantity = nextStock;
          prod.inStock = nextStock > 0;
          restockedUnits += item.quantity;
          state.stockMovements.unshift({
            id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: nowIso,
            productId: prod.id,
            sku: prod.sku || prod.id,
            productTitle: prod.title,
            type: 'cancel_restock',
            delta: item.quantity,
            previousStock: prevStock,
            newStock: nextStock,
            referenceId: updated.id,
            actor,
            note: `Automatic restock after abandoned reservation expired (${maxAgeMinutes}m)`,
          });
        }

        expiredOrderIds.push(updated.id);
      }

      return {
        expiredCount: expiredOrderIds.length,
        expiredOrderIds,
        restockedUnits,
      };
    });
  }

  function trackOrderSecure(
    orderIdRaw: string,
    phoneQueryRaw?: string,
    trackingTokenRaw?: string
  ) {
    const normalizedId = sanitizeString(orderIdRaw, 64).replace(/^#/, '').toUpperCase();
    const cleanPhone = String(phoneQueryRaw || '').replace(/\D/g, '');
    const cleanToken = sanitizeString(trackingTokenRaw, 256);

    if (!normalizedId || (!cleanToken && cleanPhone.length < 7)) {
      throw new OrderServiceError(
        400,
        'VERIFICATION_REQUIRED',
        'Order Reference ID and either a valid tracking token or at least 7 digits of your customer phone number are required to track an order.'
      );
    }

    const order = store.getSnapshot().orders.find((o) => o.id.toUpperCase() === normalizedId);
    // Uniform 403 for both missing orders and failed verification prevents order-ID enumeration.
    if (!order) {
      throw new OrderServiceError(403, 'VERIFICATION_FAILED', 'Order not found or verification failed.');
    }

    const tokenMatches = cleanToken ? verifyTrackingToken(order.id, cleanToken) : false;
    let phoneMatches = false;
    if (!tokenMatches && cleanPhone.length >= 7) {
      const customerPhoneDigits = String(order.customer?.phone || '').replace(/\D/g, '');
      const customerWaDigits = String(order.customer?.whatsapp || '').replace(/\D/g, '');
      const suffix = cleanPhone.slice(-7);
      phoneMatches =
        (customerPhoneDigits.length >= 7 && timingSafeCompare(customerPhoneDigits.slice(-7), suffix)) ||
        (customerWaDigits.length >= 7 && timingSafeCompare(customerWaDigits.slice(-7), suffix));
    }

    if (!tokenMatches && !phoneMatches) {
      throw new OrderServiceError(403, 'VERIFICATION_FAILED', 'Order not found or verification failed.');
    }

    // Never leak street address, full phone, or email in public tracking endpoint
    return {
      id: order.id,
      date: order.date,
      status: order.status,
      subtotal: order.subtotal,
      discountTotal: order.discountTotal || 0,
      promoDiscountAmount: order.promoDiscountAmount || 0,
      advanceDiscountPercent: order.advanceDiscountPercent || 0,
      advanceDiscountAmount: order.advanceDiscountAmount || 0,
      shipping: order.shipping,
      total: order.total,
      currency: order.currency || 'PKR',
      itemsCount: order.items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0),
      items: order.items.map((item) => ({
        title: item.product?.title || 'Unstitched Fabric Ensemble',
        fabric: item.product?.fabric || 'Signature Unstitched',
        quantity: Number(item.quantity) || 1,
        selectedColor: item.selectedColor,
      })),
      city: order.customer?.city || 'Pakistan',
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentDetails?.paymentStatus || 'Pending Verification',
      timeline: (order.auditEvents || []).map((evt) => ({
        timestamp: evt.timestamp,
        status: evt.toStatus,
        action: evt.action,
      })),
    };
  }

  return {
    placeAuthoritativeOrder,
    transitionOrderStatus,
    expireAbandonedPendingOrders,
    generateTrackingToken,
    verifyTrackingToken,
    trackOrderSecure,
  };
}
