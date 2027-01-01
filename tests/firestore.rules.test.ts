import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const shopContextPath = path.resolve(process.cwd(), 'src/context/ShopContext.tsx');
const rulesText = fs.readFileSync(rulesPath, 'utf-8');
const shopContextText = fs.readFileSync(shopContextPath, 'utf-8');

const ordersMatchStart = rulesText.indexOf('match /orders/{orderId}');
const ordersMatchEnd = rulesText.indexOf('match /reviews/{reviewId}');
if (ordersMatchStart === -1 || ordersMatchEnd === -1) {
  throw new Error('Could not locate /orders/{orderId} match block in firestore.rules');
}
const ordersMatchBlock = rulesText.slice(ordersMatchStart, ordersMatchEnd);

interface MockAuth {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

function isValidId(id: string): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

const clientWritesDenied = /allow\s+create\s*,\s*update\s*,\s*delete\s*:\s*if\s+false\s*;/.test(
  ordersMatchBlock
);

function evalOrderGet(
  auth: MockAuth | null,
  orderId: string,
  existingDoc: Record<string, unknown>
): boolean {
  if (!isValidId(orderId)) return false;
  if (!auth) return false;
  return auth.isAdmin || existingDoc.userId === auth.uid;
}

function evalOrderList(auth: MockAuth | null, existingDoc: Record<string, unknown>): boolean {
  if (!auth) return false;
  return auth.isAdmin || existingDoc.userId === auth.uid;
}

function evalOrderCreate(
  _auth: MockAuth | null,
  _orderId: string,
  _data: Record<string, unknown>
): boolean {
  return !clientWritesDenied;
}

function evalOrderUpdate(
  _auth: MockAuth | null,
  _orderId: string,
  _data: Record<string, unknown>
): boolean {
  return !clientWritesDenied;
}

function evalOrderDelete(_auth: MockAuth | null, _orderId: string): boolean {
  return !clientWritesDenied;
}

const CUSTOMER: MockAuth = {
  uid: 'cust_123',
  email: 'patron@example.com',
  emailVerified: true,
  isAdmin: false,
};

const OTHER_CUSTOMER: MockAuth = {
  uid: 'cust_999',
  email: 'other@example.com',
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

describe('Firestore Orders Security Rules — Deny-All Client Writes & Owner/Admin Reads', () => {
  it('keeps zero direct Firestore order reads/writes in ShopContext and preserves Express API calls', () => {
    expect(shopContextText).not.toContain("collection(db, 'orders')");
    expect(shopContextText).not.toContain("doc(db, 'orders'");
    expect(shopContextText).not.toContain('onSnapshot(');
    expect(shopContextText).not.toContain('deleteDoc(');
    expect(shopContextText).toContain("fetch('/api/orders'");
    expect(shopContextText).toContain("adminFetch('/api/orders?limit=200'");
  });

  it('enforces allow create, update, delete: if false; with strict owner/admin read rules and removes dead order helpers', () => {
    expect(ordersMatchBlock).toContain(
      'allow get: if isValidId(orderId) && (isAdmin() || (isSignedIn() && existing().userId == request.auth.uid));'
    );
    expect(ordersMatchBlock).toContain(
      'allow list: if isAdmin() || (isSignedIn() && existing().userId == request.auth.uid);'
    );
    expect(ordersMatchBlock).toContain('allow create, update, delete: if false;');
    expect(ordersMatchBlock).not.toMatch(/allow\s+(create|update|delete|write)\s*:\s*if\s+(?!false\b)/);

    // Unused order-write helper functions are cleanly removed
    expect(rulesText).not.toContain('function isValidCustomerPaymentDetails');
    expect(rulesText).not.toContain('function isValidAdminPaymentDetails');
    expect(rulesText).not.toContain('function isValidBaseOrderFields');
    expect(rulesText).not.toContain('function isValidCustomerOrderRecord');
    expect(rulesText).not.toContain('function isValidAdminOrderRecord');

    // Unrelated helper functions remain intact
    expect(rulesText).toContain('function isValidUserProfile');
    expect(rulesText).toContain('function isValidReview');
    expect(rulesText).toContain('function isValidNotificationSubscription');
    expect(rulesText).toContain('function isValidPushCampaign');
    expect(rulesText).toContain('function isValidPatronNotification');
  });

  it('denies all client-side order creation including manipulated prices and payment spoofing', () => {
    const tamperedPriceOrder = {
      ...BASE_ORDER,
      subtotal: 1,
      shipping: 0,
      total: 1,
      status: 'Confirmed',
      paymentDetails: { paymentStatus: 'Paid', verifiedAmountReceivedPkr: 10000 },
    };

    expect(clientWritesDenied).toBe(true);
    expect(evalOrderCreate(null, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderCreate(CUSTOMER, 'NCH-ORDER-1001', tamperedPriceOrder)).toBe(false);
    expect(evalOrderCreate(ADMIN, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
  });

  it('denies all client-side order updates and deletions for anonymous, customer, and admin clients', () => {
    expect(evalOrderUpdate(null, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderUpdate(CUSTOMER, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderUpdate(ADMIN, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);

    expect(evalOrderDelete(null, 'NCH-ORDER-1001')).toBe(false);
    expect(evalOrderDelete(CUSTOMER, 'NCH-ORDER-1001')).toBe(false);
    expect(evalOrderDelete(ADMIN, 'NCH-ORDER-1001')).toBe(false);
  });

  it('preserves owner-only customer read access and admin read access', () => {
    // Owner can read own order only
    expect(evalOrderGet(CUSTOMER, 'NCH-ORDER-1001', BASE_ORDER)).toBe(true);
    expect(evalOrderList(CUSTOMER, BASE_ORDER)).toBe(true);

    // Invalid IDs denied
    expect(evalOrderGet(CUSTOMER, 'bad/id', BASE_ORDER)).toBe(false);

    // Other signed-in customer and anonymous users denied
    expect(evalOrderGet(OTHER_CUSTOMER, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderList(OTHER_CUSTOMER, BASE_ORDER)).toBe(false);
    expect(evalOrderGet(null, 'NCH-ORDER-1001', BASE_ORDER)).toBe(false);
    expect(evalOrderList(null, BASE_ORDER)).toBe(false);

    // Admin can read any valid order
    expect(evalOrderGet(ADMIN, 'NCH-ORDER-1001', BASE_ORDER)).toBe(true);
    expect(evalOrderList(ADMIN, BASE_ORDER)).toBe(true);
  });
});
