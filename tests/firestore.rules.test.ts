import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const shopContextPath = path.resolve(process.cwd(), 'src/context/ShopContext.tsx');
const rulesText = fs.readFileSync(rulesPath, 'utf-8');
const shopContextText = fs.readFileSync(shopContextPath, 'utf-8');

function extractFunctionBody(source: string, fnName: string): string {
  const start = source.indexOf(`function ${fnName}(`);
  if (start === -1) throw new Error(`Function ${fnName} not found in firestore.rules`);
  const braceStart = source.indexOf('{', start);
  let depth = 0;
  for (let i = braceStart; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(braceStart + 1, i);
    }
  }
  throw new Error(`Closing brace for ${fnName} not found`);
}

function extractStringList(block: string, marker: string): string[] {
  const idx = block.indexOf(marker);
  if (idx === -1) throw new Error(`Marker '${marker}' not found in block`);
  const bracketStart = block.indexOf('[', idx);
  const bracketEnd = block.indexOf(']', bracketStart);
  const raw = block.slice(bracketStart + 1, bracketEnd);
  return [...raw.matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

// Parse exact allowlists directly from firestore.rules (static policy evaluator — no emulator required)
const customerPaymentBody = extractFunctionBody(rulesText, 'isValidCustomerPaymentDetails');
const adminPaymentBody = extractFunctionBody(rulesText, 'isValidAdminPaymentDetails');
const baseOrderBody = extractFunctionBody(rulesText, 'isValidBaseOrderFields');
const customerOrderBody = extractFunctionBody(rulesText, 'isValidCustomerOrderRecord');
const adminOrderBody = extractFunctionBody(rulesText, 'isValidAdminOrderRecord');

const customerPaymentAllowedKeys = extractStringList(customerPaymentBody, 'details.keys().hasOnly(');
const customerPaymentAllowedStatuses = extractStringList(customerPaymentBody, 'details.paymentStatus in ');
const adminPaymentAllowedKeys = extractStringList(adminPaymentBody, 'details.keys().hasOnly(');
const adminPaymentAllowedStatuses = extractStringList(adminPaymentBody, 'details.paymentStatus in ');
const requiredOrderKeys = extractStringList(baseOrderBody, 'data.keys().hasAll(');
const allowedOrderStatuses = extractStringList(baseOrderBody, 'data.status in ');
const allowedPaymentMethods = extractStringList(baseOrderBody, 'data.paymentMethod in ');
const customerOrderAllowedKeys = extractStringList(customerOrderBody, 'data.keys().hasOnly(');
const adminOrderAllowedKeys = extractStringList(adminOrderBody, 'data.keys().hasOnly(');

const ordersMatchStart = rulesText.indexOf('match /orders/{orderId}');
const ordersMatchBlock = rulesText.slice(ordersMatchStart, rulesText.indexOf('match /reviews/{reviewId}'));

interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function evalCustomerPaymentDetails(details: Record<string, unknown>): boolean {
  const keys = Object.keys(details);
  if (!keys.every((k) => customerPaymentAllowedKeys.includes(k))) return false;
  if ('transactionId' in details && (typeof details.transactionId !== 'string' || details.transactionId.length > 80)) return false;
  if ('senderNumber' in details && (typeof details.senderNumber !== 'string' || details.senderNumber.length > 32)) return false;
  if ('paymentStatus' in details && !customerPaymentAllowedStatuses.includes(String(details.paymentStatus))) return false;
  return true;
}

function evalAdminPaymentDetails(details: Record<string, unknown>): boolean {
  const keys = Object.keys(details);
  if (!keys.every((k) => adminPaymentAllowedKeys.includes(k))) return false;
  if ('paymentStatus' in details && !adminPaymentAllowedStatuses.includes(String(details.paymentStatus))) return false;
  for (const numKey of ['expectedAmountPkr', 'verifiedAmountReceivedPkr', 'balanceDuePkr', 'overpaymentPkr']) {
    if (numKey in details && (typeof details[numKey] !== 'number' || (details[numKey] as number) < 0)) return false;
  }
  for (const boolKey of ['mismatchFlag', 'overpaymentFlag']) {
    if (boolKey in details && typeof details[boolKey] !== 'boolean') return false;
  }
  return true;
}

function evalBaseOrderFields(data: Record<string, unknown>, orderId: string): boolean {
  if (!requiredOrderKeys.every((k) => k in data)) return false;
  if (data.id !== orderId || !isValidId(String(data.id))) return false;
  if (!Array.isArray(data.items) || data.items.length === 0 || data.items.length > 50) return false;
  if (typeof data.subtotal !== 'number' || data.subtotal <= 0) return false;
  if (typeof data.shipping !== 'number' || data.shipping < 0) return false;
  if (typeof data.total !== 'number' || data.total <= 0) return false;
  if (!allowedOrderStatuses.includes(String(data.status))) return false;
  if (!allowedPaymentMethods.includes(String(data.paymentMethod))) return false;
  return true;
}

function evalOrderCreate(auth: MockAuth | null, orderId: string, data: Record<string, unknown>): boolean {
  if (!isValidId(orderId)) return false;
  if (auth?.isAdmin) {
    if (!evalBaseOrderFields(data, orderId)) return false;
    if (!Object.keys(data).every((k) => adminOrderAllowedKeys.includes(k))) return false;
    if ('advanceDiscountPercent' in data && ![0, 3, 5].includes(data.advanceDiscountPercent as number)) return false;
    if ('advanceDiscountRateSnapshot' in data && ![0, 3, 5].includes(data.advanceDiscountRateSnapshot as number)) return false;
    for (const numKey of ['promoDiscountAmount', 'advanceDiscountAmount', 'expectedAmountPkr', 'verifiedAmountReceivedPkr', 'balanceDuePkr', 'overpaymentPkr']) {
      if (numKey in data && (typeof data[numKey] !== 'number' || (data[numKey] as number) < 0)) return false;
    }
    if ('paymentDetails' in data && !evalAdminPaymentDetails(data.paymentDetails as Record<string, unknown>)) return false;
    return true;
  }
  if (!auth) return false;
  if (data.userId !== auth.uid) return false;
  if (!evalBaseOrderFields(data, orderId)) return false;
  if (!Object.keys(data).every((k) => customerOrderAllowedKeys.includes(k))) return false;
  if (data.status !== 'Pending') return false;
  if ('paymentDetails' in data && !evalCustomerPaymentDetails(data.paymentDetails as Record<string, unknown>)) return false;
  return true;
}

function evalOrderUpdate(auth: MockAuth | null, orderId: string, data: Record<string, unknown>): boolean {
  if (!auth?.isAdmin || !isValidId(orderId)) return false;
  return evalOrderCreate(auth, orderId, data);
}

function evalOrderDelete(auth: MockAuth | null, orderId: string): boolean {
  return Boolean(auth?.isAdmin && isValidId(orderId));
}

const CUSTOMER: MockAuth = {
  uid: 'cust_123',
  email: 'patron@example.com',
  emailVerified: true,
  isAdmin: false,
};

const ADMIN: MockAuth = {
  uid: 'admin_001',
  email: 'uzairaliuzairali640@gmail.com',
  emailVerified: true,
  isAdmin: true,
};

const BASE_ORDER: Record<string, unknown> = {
  id: 'NCH-ORDER-1001',
  userId: CUSTOMER.uid,
  customer: { fullName: 'Ahsan Ali', phone: '03001234567' },
  items: [{ productId: 'p1', quantity: 1 }],
  subtotal: 10000,
  shipping: 0,
  total: 10000,
  status: 'Pending',
  paymentMethod: 'EasyPaisa',
  paymentDetails: {
    transactionId: 'EP-TID-12345',
    senderNumber: '03451234567',
    paymentStatus: 'Pending Verification',
  },
};

describe('Firestore Orders Security Rules & Disabled Client Mirror Suite', () => {
  it('removes unnecessary secondary Firestore orders listener and client-side order writes from ShopContext', () => {
    expect(shopContextText).not.toContain("collection(db, 'orders')");
    expect(shopContextText).not.toContain("doc(db, 'orders'");
    expect(shopContextText).not.toContain('onSnapshot(');
    expect(shopContextText).not.toContain('deleteDoc(');
    // Express API remains intact
    expect(shopContextText).toContain("fetch('/api/orders'");
    expect(shopContextText).toContain("adminFetch('/api/orders?limit=200'");
  });

  it('keeps strict rules structure enforcing separate customer and admin validators in firestore.rules', () => {
    expect(ordersMatchBlock).toContain('isAdmin() && isValidAdminOrderRecord(incoming(), orderId)');
    expect(ordersMatchBlock).toContain('isValidCustomerOrderRecord(incoming(), orderId)');
    expect(ordersMatchBlock).toContain('allow update: if isAdmin() && isValidId(orderId) && isValidAdminOrderRecord(incoming(), orderId);');
    expect(ordersMatchBlock).toContain('allow delete: if isAdmin() && isValidId(orderId);');
    expect(ordersMatchBlock).not.toContain('allow update: if isSignedIn()');
    expect(ordersMatchBlock).not.toContain('allow delete: if isSignedIn()');
  });

  it('1. allows legitimate signed-in customer order creation with safe unverified paymentDetails only', () => {
    expect(evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', BASE_ORDER)).toBe(true);
    expect(
      evalOrderCreate(CUSTOMER, 'NCH-ORDER-1002', {
        ...BASE_ORDER,
        id: 'NCH-ORDER-1002',
        paymentMethod: 'Cash on Delivery',
        paymentDetails: { paymentStatus: 'COD (Pending Collection)' },
      })
    ).toBe(true);
    // Unauthenticated client cannot create order directly in Firestore
    expect(evalOrderCreate(null, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    // Customer cannot spoof another userId
    expect(evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', { ...BASE_ORDER, userId: 'other_user' })).toBe(false);
  });

  it('2. blocks customers from spoofing any trusted top-level or nested paymentDetails accounting fields', () => {
    const trustedNestedSpoofs = [
      { verifiedAmountReceivedPkr: 10000 },
      { balanceDuePkr: 0 },
      { overpaymentPkr: 500 },
      { overpaymentFlag: true },
      { mismatchFlag: false },
      { mismatchReason: 'Cleared by attacker' },
      { paidAt: '2026-12-26T00:00:00.000Z' },
      { gatewayReference: 'FAKE-GW-REF-999' },
      { expectedAmountPkr: 100 },
      { gatewayResponseCode: '0000' },
    ];
    for (const spoof of trustedNestedSpoofs) {
      const key = Object.keys(spoof)[0];
      expect(customerPaymentAllowedKeys).not.toContain(key);
      expect(
        evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', {
          ...BASE_ORDER,
          paymentDetails: {
            ...(BASE_ORDER.paymentDetails as Record<string, unknown>),
            ...spoof,
          },
        })
      ).toBe(false);
    }

    const trustedTopLevelSpoofs = [
      { promoDiscountAmount: 5000 },
      { advanceDiscountPercent: 5 },
      { advanceDiscountAmount: 500 },
      { advanceDiscountRateSnapshot: 5 },
      { expectedAmountPkr: 100 },
      { verifiedAmountReceivedPkr: 10000 },
      { balanceDuePkr: 0 },
      { overpaymentPkr: 0 },
    ];
    for (const spoof of trustedTopLevelSpoofs) {
      const key = Object.keys(spoof)[0];
      expect(customerOrderAllowedKeys).not.toContain(key);
      expect(
        evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', {
          ...BASE_ORDER,
          ...spoof,
        })
      ).toBe(false);
    }
  });

  it('3. blocks customers from setting paymentStatus to Paid, Partially Paid, Overpaid, or Refunded', () => {
    for (const forbiddenStatus of ['Paid', 'Partially Paid', 'Overpaid', 'Refunded', 'Partially Refunded']) {
      expect(customerPaymentAllowedStatuses).not.toContain(forbiddenStatus);
      expect(
        evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', {
          ...BASE_ORDER,
          paymentDetails: {
            transactionId: 'EP-SPOOF',
            paymentStatus: forbiddenStatus,
          },
        })
      ).toBe(false);
    }
    // Customer also cannot set order status to Confirmed
    expect(evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', { ...BASE_ORDER, status: 'Confirmed' })).toBe(false);
  });

  it('4. blocks non-admin customers from updating or deleting existing orders', () => {
    expect(evalOrderUpdate(CUSTOMER, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderDelete(CUSTOMER, 'NCH-ORDER-1001')).toBe(false);
    expect(evalOrderUpdate(null, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderDelete(null, 'NCH-ORDER-1001')).toBe(false);
  });

  it('5. allows authorized admins to create/update orders with valid accounting fields and delete orders, while still rejecting unknown fields', () => {
    const adminOrder: Record<string, unknown> = {
      ...BASE_ORDER,
      status: 'Confirmed',
      promoDiscountAmount: 0,
      advanceDiscountPercent: 0,
      advanceDiscountAmount: 0,
      advanceDiscountRateSnapshot: 0,
      expectedAmountPkr: 10000,
      verifiedAmountReceivedPkr: 10000,
      balanceDuePkr: 0,
      overpaymentPkr: 0,
      paymentDetails: {
        transactionId: 'EP-TID-12345',
        senderNumber: '03451234567',
        paymentStatus: 'Paid',
        paidAt: '2026-12-26T00:00:00.000Z',
        gatewayReference: 'EP-PORTAL-REF-1',
        expectedAmountPkr: 10000,
        verifiedAmountReceivedPkr: 10000,
        balanceDuePkr: 0,
        overpaymentPkr: 0,
        overpaymentFlag: false,
        mismatchFlag: false,
      },
    };
    expect(evalOrderCreate(ADMIN, 'NCH-ORDER-1001', adminOrder)).toBe(true);
    expect(evalOrderUpdate(ADMIN, 'NCH-ORDER-1001', adminOrder)).toBe(true);
    expect(evalOrderDelete(ADMIN, 'NCH-ORDER-1001')).toBe(true);

    // Admin still rejected for invalid shadow fields or negative amounts
    expect(evalOrderUpdate(ADMIN, 'NCH-ORDER-1001', { ...adminOrder, shadowAdminField: true })).toBe(false);
    expect(evalOrderUpdate(ADMIN, 'NCH-ORDER-1001', { ...adminOrder, verifiedAmountReceivedPkr: -10 })).toBe(false);
    expect(
      evalOrderUpdate(ADMIN, 'NCH-ORDER-1001', {
        ...adminOrder,
        paymentDetails: { ...(adminOrder.paymentDetails as Record<string, unknown>), shadowNested: 1 },
      })
    ).toBe(false);
  });
});
