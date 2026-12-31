import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';
import { buildJazzCashSecureHash } from '../server/services/payments/jazzcash.ts';
import { pkrToPaisasString } from '../server/services/payments/types.ts';

describe('Payment Lifecycle & Option B Reconciliation Suite (Exact, Under, Over, Pending, Failed, Duplicate Callbacks, Manual TID)', () => {
  const tmpFile = path.join(
    os.tmpdir(),
    `nch-pay-lifecycle-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`
  );
  const originalFetch = globalThis.fetch;
  let baseUrl = '';
  let server: http.Server;
  let storeRef: ReturnType<typeof createNchApp>['store'];
  let adminBearer = '';
  const exact10kProductId = 'prod-lifecycle-10k';

  const EP_WEBHOOK_SECRET = 'ep_lifecycle_test_secret_1970';
  const JC_SALT = 'jc_lifecycle_test_salt_1970';

  function installExternalFetchMock(
    handler: (url: string, init?: RequestInit) => Response | Promise<Response>
  ) {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (urlStr.startsWith('http://127.0.0.1:')) {
        return originalFetch(input, init);
      }
      return handler(urlStr, init);
    }) as typeof fetch;
  }

  async function createManualOrder(params: {
    paymentMethod: 'EasyPaisa' | 'JazzCash';
    tid: string;
    senderNumber: string;
    spoof?: Record<string, unknown>;
  }) {
    const res = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: params.paymentMethod,
        paymentDetails: {
          transactionId: params.tid,
          senderNumber: params.senderNumber,
          paymentStatus: 'Paid', // spoof attempt must be ignored
        },
        ...(params.spoof || {}),
        customer: {
          fullName: 'Lifecycle Patron',
          phone: params.senderNumber,
          address: 'Street 12, Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: exact10kProductId, quantity: 1 }],
      }),
    });
    expect(res.status).toBe(201);
    const { order } = await res.json();
    const tx = storeRef.getSnapshot().paymentTransactions.find((t) => t.orderId === order.id)!;
    return { order, tx };
  }

  async function reconcileTx(body: Record<string, unknown>) {
    return originalFetch(`${baseUrl}/api/payments/reconcile`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify(body),
    });
  }

  beforeAll(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_SESSION_SECRET = 'test-lifecycle-secret-32-chars-min!';

    process.env.EASYPAISA_ENV = 'sandbox';
    process.env.EASYPAISA_STORE_ID = '67890';
    process.env.EASYPAISA_USERNAME = 'nch_lc_ep';
    process.env.EASYPAISA_PASSWORD = 'nch_lc_ep_password';
    process.env.EASYPAISA_WEBHOOK_SECRET = EP_WEBHOOK_SECRET;
    process.env.EASYPAISA_REFUND_ENABLED = 'false';

    process.env.JAZZCASH_ENV = 'sandbox';
    process.env.JAZZCASH_MERCHANT_ID = 'MC67890';
    process.env.JAZZCASH_PASSWORD = 'jc_lc_password';
    process.env.JAZZCASH_INTEGRITY_SALT = JC_SALT;

    process.env.SMS_PROVIDER = 'veevotech';
    process.env.SMS_API_KEY = 'vt_lc_test_key';
    process.env.SMS_SENDER_ID = 'NiazCloth';

    const { app, store } = createNchApp({
      dataFilePath: tmpFile,
      disableRateLimits: true,
    });
    storeRef = store;

    // Seed an explicit PKR 10,000 product (qualifies for free domestic shipping -> exact total PKR 10,000)
    await store.withMutation((state) => {
      const template = state.products[0];
      state.products.unshift({
        ...template,
        id: exact10kProductId,
        sku: 'NCH-LC-10K',
        title: 'Lifecycle Test Boski Suit (10K)',
        price: 10000,
        stockQuantity: 50,
        inStock: true,
      });
    });

    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const setupRes = await originalFetch(`${baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'lcadmin',
        password: 'LifecyclePassword#1970',
        fullName: 'Lifecycle Admin',
      }),
    });
    const setupJson = await setupRes.json();
    adminBearer = setupJson.token;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    globalThis.fetch = originalFetch;
    delete process.env.EASYPAISA_STORE_ID;
    delete process.env.EASYPAISA_USERNAME;
    delete process.env.EASYPAISA_PASSWORD;
    delete process.env.EASYPAISA_WEBHOOK_SECRET;
    delete process.env.EASYPAISA_REFUND_ENABLED;
    delete process.env.JAZZCASH_MERCHANT_ID;
    delete process.env.JAZZCASH_PASSWORD;
    delete process.env.JAZZCASH_INTEGRITY_SALT;
    delete process.env.SMS_PROVIDER;
    delete process.env.SMS_API_KEY;
    delete process.env.SMS_SENDER_ID;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it('1. Manual TID submission: preserves PKR 10,000, 0% discount, ignores spoofing, requires verified amount, and resists later discount-rate changes', async () => {
    const { order, tx } = await createManualOrder({
      paymentMethod: 'EasyPaisa',
      tid: 'EP-CUST-TID-10001',
      senderNumber: '0345-1000001',
      spoof: {
        isApiGatewayInitiation: true,
        advanceDiscountPercent: 5,
        advanceDiscountAmount: 500,
        total: 1,
      },
    });

    expect(order.subtotal).toBe(10000);
    expect(order.shipping).toBe(0);
    expect(order.total).toBe(10000);
    expect(order.expectedAmountPkr).toBe(10000);
    expect(order.verifiedAmountReceivedPkr).toBe(0);
    expect(order.balanceDuePkr).toBe(10000);
    expect(order.overpaymentPkr).toBe(0);
    expect(order.advanceDiscountPercent).toBe(0);
    expect(order.advanceDiscountAmount).toBe(0);
    expect(order.advanceDiscountRateSnapshot).toBe(0);
    expect(order.status).toBe('Pending');
    expect(order.paymentDetails.paymentStatus).toBe('Pending Verification');
    expect(order.paymentDetails.transactionId).toBe('EP-CUST-TID-10001');
    expect(tx.externalReference).toBe('EP-CUST-TID-10001');
    expect(tx.status).toBe('Pending Verification');

    // Attempt to mark Settled without admin entering verifiedAmountReceivedPkr
    const missingAmtRes = await reconcileTx({
      transactionId: tx.id,
      status: 'Settled',
      externalReference: 'EP-PORTAL-TID-10001',
    });
    expect(missingAmtRes.status).toBe(400);
    expect((await missingAmtRes.json()).code).toBe('VERIFIED_AMOUNT_REQUIRED');

    // Changing store advance discount 3% -> 5% AFTER order creation must NOT alter this pre-existing manual order
    const rateRes = await originalFetch(`${baseUrl}/api/payments/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
      body: JSON.stringify({ advancePaymentDiscountEnabled: true, advancePaymentDiscountPercent: 5 }),
    });
    expect(rateRes.status).toBe(200);

    try {
      const settleRes = await reconcileTx({
        transactionId: tx.id,
        status: 'Settled',
        externalReference: 'EP-PORTAL-TID-10001',
        verifiedAmountReceivedPkr: 10000,
      });
      expect(settleRes.status).toBe(200);
      const updatedOrder = storeRef.getSnapshot().orders.find((o) => o.id === order.id)!;
      expect(updatedOrder.total).toBe(10000);
      expect(updatedOrder.advanceDiscountPercent).toBe(0);
      expect(updatedOrder.advanceDiscountAmount).toBe(0);
      expect(updatedOrder.advanceDiscountRateSnapshot).toBe(0);
      expect(updatedOrder.verifiedAmountReceivedPkr).toBe(10000);
    } finally {
      await originalFetch(`${baseUrl}/api/payments/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminBearer}` },
        body: JSON.stringify({ advancePaymentDiscountEnabled: true, advancePaymentDiscountPercent: 3 }),
      });
    }
  });

  it('2. Exact payment: settles PKR 10,000 cleanly, confirms order, logs audit event, and keeps repeat Settled immutable', async () => {
    const { order, tx } = await createManualOrder({
      paymentMethod: 'JazzCash',
      tid: 'JC-EXACT-10002',
      senderNumber: '0300-1000002',
    });

    const settleRes = await reconcileTx({
      transactionId: tx.id,
      status: 'Settled',
      externalReference: 'JC-PORTAL-EXACT-10002',
      verifiedAmountReceivedPkr: 10000,
    });
    expect(settleRes.status).toBe(200);
    const json = await settleRes.json();
    expect(json.orderPaymentStatus).toBe('Paid');
    expect(json.transaction.status).toBe('Settled');
    expect(json.transaction.reconciled).toBe(true);
    expect(json.transaction.expectedAmountPkr).toBe(10000);
    expect(json.transaction.verifiedAmountReceivedPkr).toBe(10000);
    expect(json.transaction.balanceDuePkr).toBe(0);
    expect(json.transaction.overpaymentPkr).toBe(0);
    expect(json.transaction.overpaymentFlag).toBe(false);
    expect(json.transaction.mismatchFlag).toBe(false);

    const updatedOrder = storeRef.getSnapshot().orders.find((o) => o.id === order.id)!;
    expect(updatedOrder.status).toBe('Confirmed');
    expect(updatedOrder.total).toBe(10000);
    expect(updatedOrder.paymentDetails?.paymentStatus).toBe('Paid');
    expect(updatedOrder.verifiedAmountReceivedPkr).toBe(10000);
    expect(updatedOrder.balanceDuePkr).toBe(0);
    expect(updatedOrder.overpaymentPkr).toBe(0);
    expect(updatedOrder.auditEvents?.some((e) => e.action.includes('exact match'))).toBe(true);

    // Repeated Settled call must be idempotent and never alter totals
    const repeatRes = await reconcileTx({
      transactionId: tx.id,
      status: 'Settled',
      verifiedAmountReceivedPkr: 10000,
    });
    expect(repeatRes.status).toBe(200);
    const repeatedOrder = storeRef.getSnapshot().orders.find((o) => o.id === order.id)!;
    expect(repeatedOrder.total).toBe(10000);
    expect(repeatedOrder.verifiedAmountReceivedPkr).toBe(10000);
    expect(repeatedOrder.advanceDiscountAmount).toBe(0);
  });

  it('3. Underpayment: marks Partially Paid, records PKR 500 balance due, flags mismatch, and never confirms order', async () => {
    const { order, tx } = await createManualOrder({
      paymentMethod: 'EasyPaisa',
      tid: 'EP-UNDER-10003',
      senderNumber: '0345-1000003',
    });

    const res = await reconcileTx({
      transactionId: tx.id,
      status: 'Settled',
      externalReference: 'EP-PORTAL-UNDER-10003',
      verifiedAmountReceivedPkr: 9500,
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.orderPaymentStatus).toBe('Partially Paid');
    expect(json.transaction.status).toBe('Partially Paid');
    expect(json.transaction.reconciled).toBe(false);
    expect(json.transaction.amountPkr).toBe(10000);
    expect(json.transaction.expectedAmountPkr).toBe(10000);
    expect(json.transaction.verifiedAmountReceivedPkr).toBe(9500);
    expect(json.transaction.balanceDuePkr).toBe(500);
    expect(json.transaction.overpaymentPkr).toBe(0);
    expect(json.transaction.overpaymentFlag).toBe(false);
    expect(json.transaction.mismatchFlag).toBe(true);
    expect(json.transaction.mismatchReason).toContain('Underpayment');

    const updatedOrder = storeRef.getSnapshot().orders.find((o) => o.id === order.id)!;
    expect(updatedOrder.status).toBe('Pending');
    expect(updatedOrder.total).toBe(10000);
    expect(updatedOrder.paymentDetails?.paymentStatus).toBe('Partially Paid');
    expect(updatedOrder.balanceDuePkr).toBe(500);
    expect(updatedOrder.verifiedAmountReceivedPkr).toBe(9500);
  });

  it('4. Overpayment: marks Overpaid, records PKR 500 excess, flags review, and preserves original PKR 10,000 total', async () => {
    const { order, tx } = await createManualOrder({
      paymentMethod: 'JazzCash',
      tid: 'JC-OVER-10004',
      senderNumber: '0300-1000004',
    });

    const res = await reconcileTx({
      transactionId: tx.id,
      status: 'Settled',
      externalReference: 'JC-PORTAL-OVER-10004',
      verifiedAmountReceivedPkr: 10500,
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.orderPaymentStatus).toBe('Overpaid');
    expect(json.transaction.status).toBe('Overpaid');
    expect(json.transaction.reconciled).toBe(false);
    expect(json.transaction.amountPkr).toBe(10000);
    expect(json.transaction.expectedAmountPkr).toBe(10000);
    expect(json.transaction.verifiedAmountReceivedPkr).toBe(10500);
    expect(json.transaction.balanceDuePkr).toBe(0);
    expect(json.transaction.overpaymentPkr).toBe(500);
    expect(json.transaction.overpaymentFlag).toBe(true);
    expect(json.transaction.mismatchFlag).toBe(true);
    expect(json.transaction.mismatchReason).toContain('Overpayment');

    const updatedOrder = storeRef.getSnapshot().orders.find((o) => o.id === order.id)!;
    expect(updatedOrder.status).toBe('Pending');
    expect(updatedOrder.total).toBe(10000);
    expect(updatedOrder.paymentDetails?.paymentStatus).toBe('Overpaid');
    expect(updatedOrder.verifiedAmountReceivedPkr).toBe(10500);
    expect(updatedOrder.overpaymentPkr).toBe(500);
    expect(updatedOrder.paymentDetails?.overpaymentFlag).toBe(true);
  });

  it('5. Pending payment: holds both API pending response and manual Pending Verification state unpaid', async () => {
    // 5a. Manual order explicitly reconciled back to Pending Verification
    const { order: manualOrder, tx: manualTx } = await createManualOrder({
      paymentMethod: 'EasyPaisa',
      tid: 'EP-PEND-10005',
      senderNumber: '0345-1000005',
    });
    const manualRes = await reconcileTx({
      transactionId: manualTx.id,
      status: 'Pending Verification',
      externalReference: 'EP-PEND-10005',
    });
    expect(manualRes.status).toBe(200);
    const manualJson = await manualRes.json();
    expect(manualJson.orderPaymentStatus).toBe('Pending Verification');
    expect(manualJson.transaction.reconciled).toBe(false);
    expect(manualJson.transaction.balanceDuePkr).toBe(10000);
    expect(storeRef.getSnapshot().orders.find((o) => o.id === manualOrder.id)?.status).toBe('Pending');

    // 5b. API-initiated JazzCash pending MPIN response -> 202, Pending Verification, 3% API discount snapshot (PKR 9,700)
    installExternalFetchMock((url, init) => {
      const sent = JSON.parse(String(init?.body || '{}'));
      if (url.includes('DoMWalletTransaction')) {
        expect(sent.pp_Amount).toBe(pkrToPaisasString(9700));
        return new Response(
          JSON.stringify({
            pp_TxnRefNo: sent.pp_TxnRefNo,
            pp_ResponseCode: '124',
            pp_ResponseMessage: 'Pending customer MPIN authorization',
            pp_Status: 'PENDING',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });
    const apiRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '0300-1000005',
        cnicLast6: '123456',
        customer: {
          fullName: 'Pending API Buyer',
          phone: '0300-1000005',
          address: 'Street 12, Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: exact10kProductId, quantity: 1 }],
      }),
    });
    expect(apiRes.status).toBe(202);
    const apiJson = await apiRes.json();
    expect(apiJson.paymentStatus).toBe('Pending Verification');
    expect(apiJson.order.status).toBe('Pending');
    expect(apiJson.order.total).toBe(9700);
    expect(apiJson.order.balanceDuePkr).toBe(9700);
    expect(apiJson.order.verifiedAmountReceivedPkr).toBe(0);
  });

  it('6. Failed payment: marks both API decline and admin-rejected manual TID Failed without confirming order', async () => {
    // 6a. Admin marks manual TID Failed
    const { order: manualOrder, tx: manualTx } = await createManualOrder({
      paymentMethod: 'EasyPaisa',
      tid: 'EP-FAIL-10006',
      senderNumber: '0345-1000006',
    });
    const failManualRes = await reconcileTx({
      transactionId: manualTx.id,
      status: 'Failed',
      externalReference: 'EP-FAIL-NOT-FOUND',
    });
    expect(failManualRes.status).toBe(200);
    const failManualJson = await failManualRes.json();
    expect(failManualJson.orderPaymentStatus).toBe('Failed');
    expect(failManualJson.transaction.reconciled).toBe(false);
    expect(failManualJson.transaction.balanceDuePkr).toBe(10000);
    expect(failManualJson.transaction.overpaymentFlag).toBe(false);
    expect(storeRef.getSnapshot().orders.find((o) => o.id === manualOrder.id)?.status).toBe('Pending');

    // 6b. API gateway declines initiation -> 402 Failed
    installExternalFetchMock((url) => {
      if (url.includes('initiate-ma-transaction')) {
        return new Response(
          JSON.stringify({ responseCode: '0013', responseDesc: 'Insufficient balance' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });
    const apiFailRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '0345-1000006',
        customer: {
          fullName: 'Failed API Buyer',
          phone: '0345-1000006',
          address: 'Street 12, Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: exact10kProductId, quantity: 1 }],
      }),
    });
    expect(apiFailRes.status).toBe(402);
    const apiFailJson = await apiFailRes.json();
    expect(apiFailJson.paymentStatus).toBe('Failed');
    const failedOrder = storeRef.getSnapshot().orders.find((o) => o.id === apiFailJson.orderId)!;
    expect(failedOrder.status).toBe('Pending');
    expect(failedOrder.paymentDetails?.paymentStatus).toBe('Failed');
  });

  it('7. Duplicate callbacks: processes both Easypaisa and JazzCash signed callbacks idempotently (single inquiry, single settlement, single SMS)', async () => {
    // 7a. Easypaisa duplicate callback
    let epInquireCount = 0;
    let epSmsCount = 0;
    installExternalFetchMock((url, init) => {
      const sent = url.includes('veevotech') ? {} : JSON.parse(String(init?.body || '{}'));
      if (url.includes('initiate-ma-transaction')) {
        return new Response(
          JSON.stringify({
            orderId: sent.orderId,
            storeId: sent.storeId,
            transactionId: 'EP-DUP-01',
            transactionStatus: 'PENDING',
            responseCode: '0008',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('inquire-transaction')) {
        epInquireCount += 1;
        return new Response(
          JSON.stringify({
            orderId: sent.orderId,
            storeId: '67890',
            transactionId: 'EP-DUP-01',
            transactionStatus: 'PAID',
            transactionAmount: 9700,
            currency: 'PKR',
            responseCode: '0000',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.veevotech.com/v3/sendsms')) {
        epSmsCount += 1;
        return new Response(
          JSON.stringify({ STATUS: 'SUCCESSFUL', message_id: `VT-LC-EP-${epSmsCount}` }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });

    const epInitRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '0345-1000007',
        customer: {
          fullName: 'Dup EP Buyer',
          phone: '0345-1000007',
          address: 'Street 12, Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: exact10kProductId, quantity: 1 }],
      }),
    });
    expect(epInitRes.status).toBe(202);
    const epInit = await epInitRes.json();

    const epRaw = JSON.stringify({ orderId: epInit.merchantTxnRef, transactionStatus: 'PAID' });
    const epSig = crypto.createHmac('sha256', EP_WEBHOOK_SECRET).update(epRaw).digest('hex');

    const epCb1 = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': epSig },
      body: epRaw,
    });
    expect(epCb1.status).toBe(200);
    expect((await epCb1.json()).newlyPaid).toBe(true);

    const epCb2 = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': epSig },
      body: epRaw,
    });
    expect(epCb2.status).toBe(200);
    expect((await epCb2.json()).alreadyPaid).toBe(true);
    expect(epInquireCount).toBe(1);
    expect(epSmsCount).toBe(1);
    const epTxCount = storeRef
      .getSnapshot()
      .paymentTransactions.filter((t) => t.orderId === epInit.orderId && t.status === 'Settled').length;
    expect(epTxCount).toBe(1);

    // 7b. JazzCash duplicate callback
    let jcInquireCount = 0;
    let jcSmsCount = 0;
    installExternalFetchMock((url, init) => {
      const sent = url.includes('veevotech') ? {} : JSON.parse(String(init?.body || '{}'));
      if (url.includes('DoMWalletTransaction')) {
        return new Response(
          JSON.stringify({
            pp_TxnRefNo: sent.pp_TxnRefNo,
            pp_ResponseCode: '124',
            pp_Status: 'PENDING',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('PaymentInquiry/Inquire')) {
        jcInquireCount += 1;
        const payload: Record<string, string> = {
          pp_MerchantID: 'MC67890',
          pp_ResponseCode: '000',
          pp_PaymentResponseCode: '121',
          pp_Status: 'Completed',
          pp_TxnRefNo: sent.pp_TxnRefNo,
          pp_Amount: pkrToPaisasString(9700),
          pp_TxnCurrency: 'PKR',
          pp_RetreivalReferenceNo: 'JC-DUP-RRN-01',
        };
        payload.pp_SecureHash = buildJazzCashSecureHash(payload, JC_SALT);
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.includes('api.veevotech.com/v3/sendsms')) {
        jcSmsCount += 1;
        return new Response(
          JSON.stringify({ STATUS: 'SUCCESSFUL', message_id: `VT-LC-JC-${jcSmsCount}` }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });

    const jcInitRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '0300-1000007',
        cnicLast6: '123456',
        customer: {
          fullName: 'Dup JC Buyer',
          phone: '0300-1000007',
          address: 'Street 12, Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: exact10kProductId, quantity: 1 }],
      }),
    });
    expect(jcInitRes.status).toBe(202);
    const jcInit = await jcInitRes.json();

    const jcCbPayload: Record<string, string> = {
      pp_MerchantID: 'MC67890',
      pp_TxnRefNo: jcInit.merchantTxnRef,
      pp_BillReference: jcInit.orderId,
      pp_Amount: pkrToPaisasString(9700),
      pp_TxnCurrency: 'PKR',
      pp_ResponseCode: '000',
    };
    jcCbPayload.pp_SecureHash = buildJazzCashSecureHash(jcCbPayload, JC_SALT);

    const jcCb1 = await originalFetch(`${baseUrl}/api/payments/jazzcash/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(jcCbPayload),
    });
    expect(jcCb1.status).toBe(200);
    expect((await jcCb1.json()).newlyPaid).toBe(true);

    const jcCb2 = await originalFetch(`${baseUrl}/api/payments/jazzcash/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(jcCbPayload),
    });
    expect(jcCb2.status).toBe(200);
    expect((await jcCb2.json()).alreadyPaid).toBe(true);
    expect(jcInquireCount).toBe(1);
    expect(jcSmsCount).toBe(1);
    const jcTxCount = storeRef
      .getSnapshot()
      .paymentTransactions.filter((t) => t.orderId === jcInit.orderId && t.status === 'Settled').length;
    expect(jcTxCount).toBe(1);
  });
});
