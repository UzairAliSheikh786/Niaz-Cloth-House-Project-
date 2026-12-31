import type { StoreDatabaseState } from '../../store/persistentStore.ts';
import type { PaymentTransactionRecord } from '../../../src/types.ts';

export type ProviderTidFamily = 'easypaisa' | 'jazzcash' | 'bank_transfer' | 'other';

/**
 * Maps payment method / gateway provider names into canonical uniqueness scopes.
 * External transaction IDs are enforced unique within each provider family across different orders.
 */
export function resolveTidProviderFamily(providerOrMethod: string | undefined): ProviderTidFamily {
  const raw = String(providerOrMethod || '').trim().toLowerCase();
  if (raw.includes('easypaisa')) return 'easypaisa';
  if (raw.includes('jazzcash')) return 'jazzcash';
  if (raw.includes('bank')) return 'bank_transfer';
  return 'other';
}

/**
 * Normalizes an external transaction ID for provider-scoped duplicate detection.
 * Trims whitespace, strips separators (spaces, hyphens, underscores), and uppercases.
 */
export function normalizeExternalTid(rawTid: string | undefined): string {
  return String(rawTid ?? '')
    .trim()
    .replace(/[\s\-_]+/g, '')
    .toUpperCase();
}

/**
 * Checks whether a normalized external TID already belongs to a DIFFERENT order
 * within the same provider family.
 * Historical records are never deleted or rewritten; callers must reject new duplicates safely.
 */
export function findDuplicateTidConflict(
  state: StoreDatabaseState,
  input: {
    providerOrMethod: string;
    rawTid: string;
    excludeOrderId?: string;
    excludeTxId?: string;
  }
): { orderId: string; transactionId?: string; source: 'transaction' | 'order' } | null {
  const normalized = normalizeExternalTid(input.rawTid);
  if (!normalized || normalized.length < 2) return null;

  const targetFamily = resolveTidProviderFamily(input.providerOrMethod);
  if (targetFamily === 'other') return null;

  for (const tx of state.paymentTransactions) {
    if (input.excludeTxId && tx.id === input.excludeTxId) continue;
    if (input.excludeOrderId && tx.orderId === input.excludeOrderId) continue;
    const txFamily = resolveTidProviderFamily(tx.provider || tx.method);
    if (txFamily !== targetFamily) continue;
    if (tx.externalReference && normalizeExternalTid(tx.externalReference) === normalized) {
      return { orderId: tx.orderId, transactionId: tx.id, source: 'transaction' };
    }
  }

  for (const order of state.orders) {
    if (input.excludeOrderId && order.id === input.excludeOrderId) continue;
    const orderFamily = resolveTidProviderFamily(
      order.paymentDetails?.gatewayProvider || order.paymentMethod
    );
    if (orderFamily !== targetFamily) continue;
    const orderTxId = order.paymentDetails?.transactionId;
    const orderGwRef = order.paymentDetails?.gatewayReference;
    if (orderTxId && normalizeExternalTid(orderTxId) === normalized) {
      return { orderId: order.id, source: 'order' };
    }
    if (orderGwRef && normalizeExternalTid(orderGwRef) === normalized) {
      return { orderId: order.id, source: 'order' };
    }
  }

  return null;
}

/**
 * Explicit payment transaction state machine (P1-03).
 * Prevents invalid transitions such as downgrading a Settled transaction to Failed
 * or jumping directly from Cancelled/Expired to Settled.
 */
export const ALLOWED_PAYMENT_TX_TRANSITIONS: Record<
  PaymentTransactionRecord['status'],
  readonly PaymentTransactionRecord['status'][]
> = {
  'Pending Verification': [
    'Pending Verification',
    'Partially Paid',
    'Overpaid',
    'Settled',
    'Failed',
    'Cancelled',
    'Expired',
  ],
  'COD Pending': [
    'COD Pending',
    'Settled',
    'Partially Paid',
    'Overpaid',
    'Failed',
    'Cancelled',
  ],
  // A partially paid transaction has verified received funds and must never transition to Failed
  // (which would reset balanceDue to expectedAmount and obscure received funds).
  'Partially Paid': ['Partially Paid', 'Settled', 'Overpaid', 'Refunded'],
  'Overpaid': ['Overpaid', 'Settled', 'Refunded'],
  'Settled': ['Settled', 'Refunded'],
  'Failed': ['Failed', 'Pending Verification'],
  'Cancelled': ['Cancelled'],
  'Expired': ['Expired'],
  'Refunded': ['Refunded'],
};

export function canTransitionPaymentTxStatus(
  from: PaymentTransactionRecord['status'],
  to: PaymentTransactionRecord['status']
): boolean {
  const allowed = ALLOWED_PAYMENT_TX_TRANSITIONS[from];
  if (!allowed) return false;
  return allowed.includes(to);
}
