import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createNchApp } from '../server/app.ts';
import { buildJazzCashSecureHash } from '../server/services/payments/jazzcash.ts';
import { sendDeduplicatedPaymentSms } from '../server/services/payments/smsService.ts';
import { pkrToPaisasString } from '../server/services/payments/types.ts';
import { mergeStatusRefreshIntoOrder } from '../src/components/checkout/CheckoutOrderReceipt.tsx';

describe('Easypaisa & JazzCash Real Gateway Integration Suite (Sandbox Boundary Tests)', () => {
  const tmpFile = path.join(
    os.tmpdir(),
    `nch-pay-gw-test-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`
  );
  const originalFetch = globalThis.fetch;
  let baseUrl = '';
  let server: http.Server;
  let storeRef: ReturnType<typeof createNchApp>['store'];
  let adminBearer = '';

  const EP_WEBHOOK_SECRET = 'ep_test_hmac_secret_1970';
  const JC_SALT = 'jc_test_salt_1970';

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

  beforeAll(async () => {
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    process.env.ADMIN_SESSION_SECRET = 'test-payment-gw-secret-32-chars-min!';

    process.env.EASYPAISA_ENV = 'sandbox';
    process.env.EASYPAISA_STORE_ID = '12345';
    process.env.EASYPAISA_USERNAME = 'nch_ep_user';
    process.env.EASYPAISA_PASSWORD = 'nch_ep_password';
    process.env.EASYPAISA_WEBHOOK_SECRET = EP_WEBHOOK_SECRET;
    process.env.EASYPAISA_REFUND_ENABLED = 'false';

    process.env.JAZZCASH_ENV = 'sandbox';
    process.env.JAZZCASH_MERCHANT_ID = 'MC12345';
    process.env.JAZZCASH_PASSWORD = 'jc_test_password';
    process.env.JAZZCASH_INTEGRITY_SALT = JC_SALT;

    process.env.SMS_PROVIDER = 'veevotech';
    process.env.SMS_API_KEY = 'vt_test_hash_123';
    process.env.SMS_SENDER_ID = 'NiazCloth';

    const { app, store } = createNchApp({
      dataFilePath: tmpFile,
      disableRateLimits: true,
    });
    storeRef = store;
    server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;

    const setupRes = await originalFetch(`${baseUrl}/api/admin/setup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'payadmin',
        password: 'PayPassword#1970',
        fullName: 'Payment Admin',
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
    delete process.env.JAZZCASH_MERCHANT_ID;
    delete process.env.JAZZCASH_PASSWORD;
    delete process.env.JAZZCASH_INTEGRITY_SALT;
    delete process.env.SMS_PROVIDER;
    delete process.env.SMS_API_KEY;
    delete process.env.SMS_SENDER_ID;
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  it('exposes gateway capabilities safely without leaking any credentials', async () => {
    const res = await originalFetch(`${baseUrl}/api/payments/gateways`);
    expect(res.status).toBe(200);
    const json = await res.json();
    const raw = JSON.stringify(json);
    expect(json.easypaisa.apiConfigured).toBe(true);
    expect(json.easypaisa.environment).toBe('sandbox');
    expect(json.easypaisa.refundApiSupported).toBe(false);
    expect(json.jazzcash.apiConfigured).toBe(true);
    expect(json.jazzcash.refundApiSupported).toBe(false);
    expect(json.smsNotifications.configured).toBe(true);
    expect(raw).not.toContain('nch_ep_password');
    expect(raw).not.toContain(JC_SALT);
    expect(raw).not.toContain('vt_test_hash_123');
  });

  it('blocks MPIN/OTP fields, invalid mobile numbers, and missing JazzCash CNIC digits', async () => {
    const product = storeRef.getSnapshot().products[0];

    const mpinRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '03001234567',
        mpin: '1234',
        customer: {
          fullName: 'Test Buyer',
          phone: '03001234567',
          address: 'Street 1, Rawalpindi',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(mpinRes.status).toBe(400);
    expect((await mpinRes.json()).error).toBe('FORBIDDEN_WALLET_SECRET');

    const badMobileRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '12345',
        customer: {
          fullName: 'Bad Mobile',
          phone: '03001234567',
          address: 'Street 1, Rawalpindi',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(badMobileRes.status).toBe(400);
    expect((await badMobileRes.json()).error).toBe('INVALID_MOBILE_NUMBER');

    const badCnicRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '03001234567',
        cnicLast6: '12',
        customer: {
          fullName: 'Missing CNIC',
          phone: '03001234567',
          address: 'Street 1, Rawalpindi',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(badCnicRes.status).toBe(400);
    expect((await badCnicRes.json()).error).toBe('INVALID_CNIC_DIGITS');
  });

  it('completes Easypaisa MA success flow, ignores tampered client amount, deduplicates callbacks & SMS', async () => {
    const product = storeRef.getSnapshot().products[0];
    let smsCallCount = 0;

    installExternalFetchMock((url, init) => {
      if (url.includes('easypaystg.easypaisa.com.pk/easypay-service/rest/v4/initiate-ma-transaction')) {
        const sent = JSON.parse(String(init?.body || '{}'));
        // Authoritative amount must be product price (never tampered PKR 5)
        expect(Number(sent.transactionAmount)).toBeGreaterThanOrEqual(product.price);
        return new Response(
          JSON.stringify({
            orderId: sent.orderId,
            storeId: sent.storeId,
            transactionId: 'EP-SBX-9001',
            transactionStatus: 'PENDING',
            responseCode: '0008',
            responseDesc: 'Pending customer MPIN approval',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('easypaystg.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction')) {
        const sent = JSON.parse(String(init?.body || '{}'));
        const epShipping = product.price >= 5000 ? 0 : 250;
        const epExpected = product.price - Math.round(product.price * 0.03) + epShipping;
        return new Response(
          JSON.stringify({
            orderId: sent.orderId,
            storeId: sent.storeId,
            transactionId: 'EP-SBX-9001',
            transactionStatus: 'PAID',
            transactionAmount: epExpected,
            currency: 'PKR',
            responseCode: '0000',
            responseDesc: 'SUCCESS',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('api.veevotech.com/v3/sendsms')) {
        smsCallCount += 1;
        return new Response(
          JSON.stringify({ STATUS: 'SUCCESSFUL', message_id: `VT-MSG-${smsCallCount}` }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });

    const initRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '0345-1234567',
        total: 5, // Tampered amount must be ignored
        customer: {
          fullName: 'Ahsan Ali',
          phone: '0345-1234567',
          address: 'Saddar Bazaar Rawalpindi',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(initRes.status).toBe(202);
    const initJson = await initRes.json();
    expect(initJson.paymentStatus).toBe('Pending Verification');
    const epShipping = product.price >= 5000 ? 0 : 250;
    const epDiscount = Math.round(product.price * 0.03);
    expect(initJson.order.advanceDiscountPercent).toBe(3);
    expect(initJson.order.advanceDiscountAmount).toBe(epDiscount);
    expect(initJson.order.total).toBe(product.price - epDiscount + epShipping);

    // Invalid webhook signature -> 401
    const cbBody = JSON.stringify({ orderId: initJson.merchantTxnRef, transactionStatus: 'PAID' });
    const badCb = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': 'wrongsig' },
      body: cbBody,
    });
    expect(badCb.status).toBe(401);

    // Valid signed callback -> verifies via inquire-transaction -> Paid + Confirmed + SMS sent
    const goodSig = crypto.createHmac('sha256', EP_WEBHOOK_SECRET).update(cbBody).digest('hex');
    const okCb = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': goodSig },
      body: cbBody,
    });
    expect(okCb.status).toBe(200);
    const okJson = await okCb.json();
    expect(okJson.newlyPaid).toBe(true);
    expect(okJson.order.status).toBe('Confirmed');
    expect(okJson.order.paymentDetails.paymentStatus).toBe('Paid');
    expect(okJson.order.paymentDetails.smsNotification.status).toBe('confirmed');
    expect(smsCallCount).toBe(1);

    // Duplicate callback -> idempotent, never sends duplicate SMS
    const dupCb = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': goodSig },
      body: cbBody,
    });
    expect(dupCb.status).toBe(200);
    const dupJson = await dupCb.json();
    expect(dupJson.alreadyPaid).toBe(true);
    expect(smsCallCount).toBe(1);

    // Easypaisa manual refund -> Pending Manual Refund (honest, never faked)
    const epRefund = await originalFetch(`${baseUrl}/api/payments/refunds`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        orderId: initJson.orderId,
        amountPkr: 500,
        reason: 'Partial fabric adjustment',
      }),
    });
    expect(epRefund.status).toBe(201);
    const epRefundJson = await epRefund.json();
    expect(epRefundJson.refund.status).toBe('Pending Manual Refund');
    expect(epRefundJson.refund.providerConfirmed).toBe(false);
    expect(epRefundJson.refund.refundMode).toBe('manual');
  });

  it('completes JazzCash MWALLET v2.0 payment, verifies pp_SecureHash, and keeps automated API refund disabled', async () => {
    const product = storeRef.getSnapshot().products[1];
    const shippingFee = product.price >= 5000 ? 0 : 250;
    const expectedTotal = product.price - Math.round(product.price * 0.03) + shippingFee;
    let lastTxnRef = '';

    installExternalFetchMock((url, init) => {
      const sent = url.includes('veevotech') ? {} : JSON.parse(String(init?.body || '{}'));
      if (url.includes('sandbox.jazzcash.com.pk/ApplicationAPI/API/2.0/Purchase/DoMWalletTransaction')) {
        expect(sent.pp_SecureHash).toBe(buildJazzCashSecureHash(sent, JC_SALT));
        expect(sent.pp_Amount).toBe(pkrToPaisasString(expectedTotal));
        expect(sent.pp_CNIC).toBe('123456');
        lastTxnRef = sent.pp_TxnRefNo;
        return new Response(
          JSON.stringify({
            pp_TxnRefNo: lastTxnRef,
            pp_ResponseCode: '124',
            pp_ResponseMessage: 'Pending customer MPIN authorization',
            pp_Status: 'PENDING',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('sandbox.jazzcash.com.pk/ApplicationAPI/API/PaymentInquiry/Inquire')) {
        const inqPayload: Record<string, string> = {
          pp_MerchantID: 'MC12345',
          pp_ResponseCode: '000',
          pp_PaymentResponseCode: '121',
          pp_PaymentResponseMessage: 'Completed',
          pp_Status: 'Completed',
          pp_TxnRefNo: sent.pp_TxnRefNo,
          pp_Amount: pkrToPaisasString(expectedTotal),
          pp_TxnCurrency: 'PKR',
          pp_RetreivalReferenceNo: 'JC-RRN-778899',
        };
        inqPayload.pp_SecureHash = buildJazzCashSecureHash(inqPayload, JC_SALT);
        return new Response(
          JSON.stringify(inqPayload),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('sandbox.jazzcash.com.pk/ApplicationAPI/API/2.0/Purchase/Refund/MobileAccount')) {
        throw new Error('JazzCash refund API must remain disabled by default');
      }
      if (url.includes('api.veevotech.com/v3/sendsms')) {
        return new Response(
          JSON.stringify({ STATUS: 'SUCCESSFUL', message_id: 'VT-JC-01' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });

    const initRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '0300-7654321',
        cnicLast6: '123456',
        customer: {
          fullName: 'Usman Tariq',
          phone: '0300-7654321',
          address: 'Bahria Town Phase 4',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(initRes.status).toBe(202);
    const initJson = await initRes.json();

    // Tampered pp_SecureHash callback -> 401
    const badHashCb = await originalFetch(`${baseUrl}/api/payments/jazzcash/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pp_TxnRefNo: lastTxnRef, pp_ResponseCode: '000', pp_SecureHash: 'BADHASH' }),
    });
    expect(badHashCb.status).toBe(401);

    // Valid signed JazzCash IPN callback -> verifies via Inquire -> Paid + SMS
    const cbPayload: Record<string, string> = {
      pp_TxnRefNo: lastTxnRef,
      pp_BillReference: initJson.orderId,
      pp_Amount: pkrToPaisasString(expectedTotal),
      pp_TxnCurrency: 'PKR',
      pp_ResponseCode: '000',
      pp_ResponseMessage: 'Transaction successful',
    };
    cbPayload.pp_SecureHash = buildJazzCashSecureHash(cbPayload, JC_SALT);

    const okCb = await originalFetch(`${baseUrl}/api/payments/jazzcash/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cbPayload),
    });
    expect(okCb.status).toBe(200);
    const okJson = await okCb.json();
    expect(okJson.order.paymentDetails.paymentStatus).toBe('Paid');
    expect(okJson.order.paymentDetails.gatewayReference).toBe('JC-RRN-778899');
    expect(okJson.order.paymentDetails.smsNotification.status).toBe('confirmed');

    // IDOR check on public status endpoint
    const wrongPhone = await originalFetch(
      `${baseUrl}/api/payments/status/${encodeURIComponent(initJson.orderId)}?phone=03110000000`
    );
    expect(wrongPhone.status).toBe(403);

    // JazzCash API Refund is disabled by default -> Pending Manual Refund (honest, never faked)
    const jcRefund = await originalFetch(`${baseUrl}/api/payments/refunds`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminBearer}`,
      },
      body: JSON.stringify({
        orderId: initJson.orderId,
        amountPkr: expectedTotal,
        reason: 'Full customer cancellation refund',
      }),
    });
    expect(jcRefund.status).toBe(201);
    const jcRefundJson = await jcRefund.json();
    expect(jcRefundJson.refund.status).toBe('Pending Manual Refund');
    expect(jcRefundJson.refund.providerConfirmed).toBe(false);
    expect(jcRefundJson.refund.refundMode).toBe('manual');
    expect(jcRefundJson.refund.providerResponseCode).toBe('REFUND_API_DISABLED');
  });

  it('handles failed, cancelled, timeout, retry (no double stock deduction), and amount mismatch reconciliation', async () => {
    const product = storeRef.getSnapshot().products[2];
    const startStock = product.stockQuantity ?? 10;

    // 1. Failed payment (insufficient balance 0013)
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({ responseCode: '0013', responseDesc: 'Insufficient balance' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const failRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '03331234567',
        customer: {
          fullName: 'Retry Patron',
          phone: '03331234567',
          address: 'Commercial Market',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(failRes.status).toBe(402);
    const failJson = await failRes.json();
    expect(failJson.paymentStatus).toBe('Failed');
    const stockAfterFail = storeRef.getSnapshot().products.find((p) => p.id === product.id)?.stockQuantity;
    expect(stockAfterFail).toBe(startStock - 1);

    // 2. Customer retries payment with timeout -> stays Pending Verification, stock NOT deducted twice!
    installExternalFetchMock(() => {
      const err = new Error('Aborted');
      err.name = 'AbortError';
      throw err;
    });
    const retryRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderId: failJson.orderId,
        phone: '03331234567',
        gateway: 'easypaisa',
        mobileNumber: '03331234567',
      }),
    });
    expect(retryRes.status).toBe(202);
    const retryJson = await retryRes.json();
    expect(retryJson.outcome).toBe('timeout');
    expect(retryJson.paymentStatus).toBe('Pending Verification');
    expect(retryJson.merchantTxnRef).not.toBe(failJson.merchantTxnRef);
    const stockAfterRetry = storeRef.getSnapshot().products.find((p) => p.id === product.id)?.stockQuantity;
    expect(stockAfterRetry).toBe(startStock - 1);

    // 3. Amount mismatch during inquiry -> flagged, NOT marked Paid!
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({
          orderId: retryJson.merchantTxnRef,
          transactionStatus: 'PAID',
          transactionAmount: 100, // Mismatch vs full order total!
          responseCode: '0000',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const checkRes = await originalFetch(
      `${baseUrl}/api/payments/status/${encodeURIComponent(failJson.orderId)}?phone=03331234567&verify=true`
    );
    expect(checkRes.status).toBe(200);
    const checkJson = await checkRes.json();
    expect(checkJson.paymentStatus).toBe('Pending Verification');
    expect(checkJson.mismatchFlag).toBe(true);

    // 4. Reconciliation endpoint requires admin auth & reports mismatch
    const unauthRecon = await originalFetch(`${baseUrl}/api/payments/reconciliation`);
    expect(unauthRecon.status).toBe(401);

    const reconRes = await originalFetch(`${baseUrl}/api/payments/reconciliation`, {
      headers: { Authorization: `Bearer ${adminBearer}` },
    });
    expect(reconRes.status).toBe(200);
    const reconJson = await reconRes.json();
    expect(reconJson.summary.mismatchCount).toBeGreaterThanOrEqual(1);

    // 5. Cancelled outcome
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({ responseCode: '0004', responseDesc: 'Cancelled by customer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const cancelRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '03211234567',
        customer: {
          fullName: 'Cancel Patron',
          phone: '03211234567',
          address: 'Sector G-9',
          city: 'Islamabad',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(cancelRes.status).toBe(402);
    expect((await cancelRes.json()).paymentStatus).toBe('Cancelled');
  });

  it('honestly marks SMS as not_configured when SMS provider is disabled', async () => {
    const prevProvider = process.env.SMS_PROVIDER;
    process.env.SMS_PROVIDER = 'none';
    try {
      const product = storeRef.getSnapshot().products[3];
      installExternalFetchMock((url, init) => {
        const sent = JSON.parse(String(init?.body || '{}'));
        if (url.includes('easypaystg.easypaisa.com.pk')) {
          return new Response(
            JSON.stringify({
              orderId: sent.orderId,
              storeId: sent.storeId,
              transactionId: 'EP-NO-SMS-1',
              transactionStatus: 'PAID',
              transactionAmount: sent.transactionAmount,
              currency: 'PKR',
              responseCode: '0000',
              responseDesc: 'SUCCESS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected external fetch: ${url}`);
      });

      const res = await originalFetch(`${baseUrl}/api/payments/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gateway: 'easypaisa',
          mobileNumber: '03111234567',
          customer: {
            fullName: 'No SMS Buyer',
            phone: '03111234567',
            address: 'F-8 Markaz',
            city: 'Islamabad',
          },
          items: [{ productId: product.id, quantity: 1 }],
        }),
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.paymentStatus).toBe('Paid');
      expect(json.smsNotification.status).toBe('not_configured');
    } finally {
      process.env.SMS_PROVIDER = prevProvider;
    }
  });

  it('ignores EASYPAISA_HASH_KEY, rejects mismatched/unverified callbacks, and omits Hash Key from diagnostics', async () => {
    // 1. Diagnostics exposes REST API v4 env vars and never requests EASYPAISA_HASH_KEY
    const diagRes = await originalFetch(`${baseUrl}/api/diagnostics`, {
      headers: { Authorization: `Bearer ${adminBearer}` },
    });
    expect(diagRes.status).toBe(200);
    const diagJson = await diagRes.json();
    expect(diagJson.maskedSecrets).toHaveProperty('EASYPAISA_ENV', 'sandbox');
    expect(diagJson.maskedSecrets).toHaveProperty('EASYPAISA_STORE_ID');
    expect(diagJson.maskedSecrets).toHaveProperty('EASYPAISA_USERNAME');
    expect(diagJson.maskedSecrets).toHaveProperty('EASYPAISA_PASSWORD');
    expect(diagJson.maskedSecrets).toHaveProperty('EASYPAISA_ACCOUNT_NUM');
    expect(diagJson.maskedSecrets).toHaveProperty('EASYPAISA_WEBHOOK_SECRET');
    expect(diagJson.maskedSecrets).toHaveProperty('EASYPAISA_REFUND_ENABLED', 'false');
    expect(diagJson.maskedSecrets).not.toHaveProperty('EASYPAISA_HASH_KEY');

    // 2. EASYPAISA_HASH_KEY does NOT fall back into EASYPAISA_WEBHOOK_SECRET
    const prevWebhookSecret = process.env.EASYPAISA_WEBHOOK_SECRET;
    delete process.env.EASYPAISA_WEBHOOK_SECRET;
    process.env.EASYPAISA_HASH_KEY = 'legacy_hosted_hash_key_ignored';
    try {
      const { getEnvConfig } = await import('../server/config/env.ts');
      const { verifyEasypaisaWebhookSignature } = await import('../server/services/payments/easypaisa.ts');
      const epCfg = getEnvConfig().easypaisa;
      expect(epCfg.webhookSecret).toBe('');
      expect('hashKey' in epCfg).toBe(false);
      const forgedSig = crypto
        .createHmac('sha256', 'legacy_hosted_hash_key_ignored')
        .update('{"orderId":"EP123"}')
        .digest('hex');
      expect(verifyEasypaisaWebhookSignature('{"orderId":"EP123"}', forgedSig)).toBe(false);
    } finally {
      delete process.env.EASYPAISA_HASH_KEY;
      if (prevWebhookSecret !== undefined) process.env.EASYPAISA_WEBHOOK_SECRET = prevWebhookSecret;
    }

    // 3. Create a pending Easypaisa order via initiate-ma-transaction
    const product = storeRef.getSnapshot().products[0];
    const epShipping = product.price >= 5000 ? 0 : 250;
    const epExpected = product.price - Math.round(product.price * 0.03) + epShipping;

    installExternalFetchMock((url, init) => {
      const sent = JSON.parse(String(init?.body || '{}'));
      if (url.includes('initiate-ma-transaction')) {
        return new Response(
          JSON.stringify({
            orderId: sent.orderId,
            storeId: sent.storeId,
            transactionId: 'EP-VERIFY-INIT',
            transactionStatus: 'PENDING',
            responseCode: '0008',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });

    const initRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'easypaisa',
        mobileNumber: '03459990001',
        customer: {
          fullName: 'Verify Buyer',
          phone: '03459990001',
          address: 'Moti Bazar',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(initRes.status).toBe(202);
    const { merchantTxnRef, orderId } = await initRes.json();

    const makeSignedBody = (payload: Record<string, unknown>) => {
      const raw = JSON.stringify(payload);
      const sig = crypto.createHmac('sha256', EP_WEBHOOK_SECRET).update(raw).digest('hex');
      return { raw, sig };
    };

    // 3a. Body-only signature (no header) must be rejected with 401
    const bodyOnlyPayload = JSON.stringify({
      orderId: merchantTxnRef,
      signature: crypto
        .createHmac('sha256', EP_WEBHOOK_SECRET)
        .update(JSON.stringify({ orderId: merchantTxnRef }))
        .digest('hex'),
    });
    const noHdrRes = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: bodyOnlyPayload,
    });
    expect(noHdrRes.status).toBe(401);

    // 3b. Callback with mismatched storeId in inquiry -> 422 STORE_ID_MISMATCH, order stays Pending Verification
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({
          orderId: merchantTxnRef,
          storeId: 'WRONG_STORE',
          transactionId: 'EP-FAKE-STORE',
          transactionStatus: 'PAID',
          transactionAmount: epExpected,
          responseCode: '0000',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const cbStore = makeSignedBody({ orderId: merchantTxnRef, transactionStatus: 'PAID' });
    const storeMismatchRes = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': cbStore.sig },
      body: cbStore.raw,
    });
    expect(storeMismatchRes.status).toBe(422);
    expect((await storeMismatchRes.json()).error).toBe('STORE_ID_MISMATCH');

    // 3c. Callback with mismatched orderId in inquiry -> 422 ORDER_REF_MISMATCH
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({
          orderId: 'EP-OTHER-ORDER',
          storeId: '12345',
          transactionId: 'EP-FAKE-ORD',
          transactionStatus: 'PAID',
          transactionAmount: epExpected,
          responseCode: '0000',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const cbOrd = makeSignedBody({ orderId: merchantTxnRef, transactionStatus: 'PAID', eventId: 'evt-ord-mismatch' });
    const ordMismatchRes = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': cbOrd.sig },
      body: cbOrd.raw,
    });
    expect(ordMismatchRes.status).toBe(422);
    expect((await ordMismatchRes.json()).error).toBe('ORDER_REF_MISMATCH');

    // 3d. Callback with exact-amount delta (0.10 PKR off) -> 422 AMOUNT_MISMATCH & mismatchFlag set
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({
          orderId: merchantTxnRef,
          storeId: '12345',
          transactionId: 'EP-FAKE-AMT',
          transactionStatus: 'PAID',
          transactionAmount: (epExpected - 0.1).toFixed(2),
          currency: 'PKR',
          responseCode: '0000',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const cbAmt = makeSignedBody({ orderId: merchantTxnRef, transactionStatus: 'PAID', eventId: 'evt-amt-mismatch' });
    const amtMismatchRes = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': cbAmt.sig },
      body: cbAmt.raw,
    });
    expect(amtMismatchRes.status).toBe(422);
    expect((await amtMismatchRes.json()).error).toBe('AMOUNT_MISMATCH');

    const heldOrder = storeRef.getSnapshot().orders.find((o) => o.id === orderId)!;
    expect(heldOrder.paymentDetails?.paymentStatus).toBe('Pending Verification');
    expect(heldOrder.paymentDetails?.mismatchFlag).toBe(true);
    expect(heldOrder.status).toBe('Pending');

    // 3e. Callback when REST API v4 creds are missing (even with webhook secret set) -> 503 INQUIRY_UNAVAILABLE
    const prevStoreId = process.env.EASYPAISA_STORE_ID;
    delete process.env.EASYPAISA_STORE_ID;
    try {
      const cbNoCreds = makeSignedBody({ orderId: merchantTxnRef, transactionStatus: 'PAID', eventId: 'evt-no-creds' });
      const noCredsRes = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': cbNoCreds.sig },
        body: cbNoCreds.raw,
      });
      expect(noCredsRes.status).toBe(503);
      expect((await noCredsRes.json()).error).toBe('INQUIRY_UNAVAILABLE');
    } finally {
      if (prevStoreId !== undefined) process.env.EASYPAISA_STORE_ID = prevStoreId;
    }

    // 3f. Cross-gateway order (COD) sent to Easypaisa callback -> 409 GATEWAY_MISMATCH
    const codRes = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'Cash on Delivery',
        customer: {
          fullName: 'COD Cross Buyer',
          phone: '03009998877',
          address: 'Saddar',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(codRes.status).toBe(201);
    const codOrder = (await codRes.json()).order;
    const cbCod = makeSignedBody({ orderId: codOrder.id, transactionStatus: 'PAID' });
    const crossGwRes = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': cbCod.sig },
      body: cbCod.raw,
    });
    expect(crossGwRes.status).toBe(409);
    expect((await crossGwRes.json()).error).toBe('GATEWAY_MISMATCH');

    // 3g. Valid inquiry returning non-0000 responseCode with PAID status must NEVER mark Paid
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({
          orderId: merchantTxnRef,
          storeId: '12345',
          transactionId: 'EP-BAD-CODE',
          transactionStatus: 'PAID',
          transactionAmount: epExpected.toFixed(2),
          responseCode: '0010',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const cbBadCode = makeSignedBody({ orderId: merchantTxnRef, transactionStatus: 'PAID', eventId: 'evt-bad-code' });
    const badCodeCbRes = await originalFetch(`${baseUrl}/api/payments/easypaisa/callback`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-easypaisa-signature': cbBadCode.sig },
      body: cbBadCode.raw,
    });
    expect(badCodeCbRes.status).toBe(200);
    const badCodeJson = await badCodeCbRes.json();
    expect(badCodeJson.order.paymentDetails.paymentStatus).toBe('Pending Verification');
    expect(badCodeJson.newlyPaid).toBe(false);
  });

  it('enforces all JazzCash MWALLET v2.0 security remediation rules (inquiry, exact matching, forged/duplicate/cross-gateway callbacks, refunds disabled, rate limiting)', async () => {
    const product = storeRef.getSnapshot().products[0];
    const shippingFee = product.price >= 5000 ? 0 : 250;
    const expectedTotal = product.price - Math.round(product.price * 0.03) + shippingFee;
    const expectedPaisas = pkrToPaisasString(expectedTotal);

    const signJc = (payload: Record<string, string>) => ({
      ...payload,
      pp_SecureHash: buildJazzCashSecureHash(payload, JC_SALT),
    });

    // 1. Initiation response with pp_Status=COMPLETED but non-000 code must NOT mark Paid
    installExternalFetchMock((url, init) => {
      const sent = JSON.parse(String(init?.body || '{}'));
      if (url.includes('DoMWalletTransaction')) {
        return new Response(
          JSON.stringify(
            signJc({
              pp_MerchantID: 'MC12345',
              pp_TxnRefNo: sent.pp_TxnRefNo,
              pp_Amount: expectedPaisas,
              pp_TxnCurrency: 'PKR',
              pp_ResponseCode: '124',
              pp_Status: 'COMPLETED',
            })
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });
    const forgedInitRes = await originalFetch(`${baseUrl}/api/payments/initiate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: 'jazzcash',
        mobileNumber: '03001112233',
        cnicLast6: '123456',
        customer: {
          fullName: 'JC Remediation Buyer',
          phone: '03001112233',
          address: 'Moti Bazar',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    expect(forgedInitRes.status).toBe(202);
    const { orderId, merchantTxnRef } = await forgedInitRes.json();
    expect(storeRef.getSnapshot().orders.find((o) => o.id === orderId)?.paymentDetails?.paymentStatus).toBe(
      'Pending Verification'
    );

    const signedCb = signJc({
      pp_MerchantID: 'MC12345',
      pp_TxnRefNo: merchantTxnRef,
      pp_BillReference: orderId,
      pp_Amount: expectedPaisas,
      pp_TxnCurrency: 'PKR',
      pp_ResponseCode: '000',
    });

    const postCb = (payload: Record<string, unknown>) =>
      originalFetch(`${baseUrl}/api/payments/jazzcash/callback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

    // 2. Forged callback (missing or bad pp_SecureHash) -> 401
    expect((await postCb({ pp_TxnRefNo: merchantTxnRef, pp_ResponseCode: '000' })).status).toBe(401);
    expect(
      (await postCb({ pp_TxnRefNo: merchantTxnRef, pp_ResponseCode: '000', pp_SecureHash: 'FORGED' })).status
    ).toBe(401);

    // 3. Inquiry API code 000 WITHOUT pp_PaymentResponseCode -> NEVER Paid
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify(
          signJc({
            pp_MerchantID: 'MC12345',
            pp_TxnRefNo: merchantTxnRef,
            pp_Amount: expectedPaisas,
            pp_TxnCurrency: 'PKR',
            pp_ResponseCode: '000',
            pp_Status: 'Completed',
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const noPayCodeJson = await (await postCb(signedCb)).json();
    expect(noPayCodeJson.newlyPaid).toBe(false);
    expect(noPayCodeJson.order.paymentDetails.paymentStatus).toBe('Pending Verification');
    expect(noPayCodeJson.order.paymentDetails.gatewayResponseCode).toBe('MISSING_PAYMENT_RESPONSE_CODE');

    // 4. Inquiry code 121 WITHOUT confirmed Completed/Paid status -> NEVER Paid
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify(
          signJc({
            pp_MerchantID: 'MC12345',
            pp_TxnRefNo: merchantTxnRef,
            pp_Amount: expectedPaisas,
            pp_TxnCurrency: 'PKR',
            pp_ResponseCode: '000',
            pp_PaymentResponseCode: '121',
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const noStatusJson = await (await postCb(signedCb)).json();
    expect(noStatusJson.newlyPaid).toBe(false);
    expect(noStatusJson.order.paymentDetails.paymentStatus).toBe('Pending Verification');
    expect(noStatusJson.order.paymentDetails.gatewayResponseCode).toBe('MISSING_PAYMENT_STATUS');

    // 5. Invalid inquiry hash -> NEVER Paid
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify({
          pp_MerchantID: 'MC12345',
          pp_TxnRefNo: merchantTxnRef,
          pp_Amount: expectedPaisas,
          pp_TxnCurrency: 'PKR',
          pp_ResponseCode: '000',
          pp_PaymentResponseCode: '121',
          pp_Status: 'Completed',
          pp_SecureHash: 'BAD_INQUIRY_HASH',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const badHashJson = await (await postCb(signedCb)).json();
    expect(badHashJson.newlyPaid).toBe(false);
    expect(badHashJson.order.paymentDetails.paymentStatus).toBe('Pending Verification');
    expect(badHashJson.order.paymentDetails.gatewayResponseCode).toBe('INVALID_RESPONSE_HASH');

    // 6. Non-2xx inquiry response with misleading Completed/121 body -> NEVER Paid
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify(
          signJc({
            pp_MerchantID: 'MC12345',
            pp_TxnRefNo: merchantTxnRef,
            pp_Amount: expectedPaisas,
            pp_TxnCurrency: 'PKR',
            pp_ResponseCode: '000',
            pp_PaymentResponseCode: '121',
            pp_Status: 'Completed',
          })
        ),
        { status: 502, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const httpErrJson = await (await postCb(signedCb)).json();
    expect(httpErrJson.newlyPaid).toBe(false);
    expect(httpErrJson.order.paymentDetails.paymentStatus).toBe('Pending Verification');
    expect(httpErrJson.order.paymentDetails.gatewayResponseCode).toBe('HTTP_502');

    // 7. Wrong pp_MerchantID in inquiry -> 422 MERCHANT_ID_MISMATCH
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify(
          signJc({
            pp_MerchantID: 'MC_WRONG',
            pp_TxnRefNo: merchantTxnRef,
            pp_Amount: expectedPaisas,
            pp_TxnCurrency: 'PKR',
            pp_ResponseCode: '000',
            pp_PaymentResponseCode: '121',
            pp_Status: 'Completed',
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const wrongMerchantRes = await postCb(signedCb);
    expect(wrongMerchantRes.status).toBe(422);
    expect((await wrongMerchantRes.json()).error).toBe('MERCHANT_ID_MISMATCH');

    // 8. Wrong pp_TxnRefNo in inquiry -> 422 ORDER_REF_MISMATCH
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify(
          signJc({
            pp_MerchantID: 'MC12345',
            pp_TxnRefNo: 'T_OTHER_ORDER_999',
            pp_Amount: expectedPaisas,
            pp_TxnCurrency: 'PKR',
            pp_ResponseCode: '000',
            pp_PaymentResponseCode: '121',
            pp_Status: 'Completed',
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const wrongRefRes = await postCb(signedCb);
    expect(wrongRefRes.status).toBe(422);
    expect((await wrongRefRes.json()).error).toBe('ORDER_REF_MISMATCH');

    // 9. Missing currency in inquiry -> 422 CURRENCY_MISMATCH (never defaults to PKR)
    installExternalFetchMock(() =>
      new Response(
        JSON.stringify(
          signJc({
            pp_MerchantID: 'MC12345',
            pp_TxnRefNo: merchantTxnRef,
            pp_Amount: expectedPaisas,
            pp_ResponseCode: '000',
            pp_PaymentResponseCode: '121',
            pp_Status: 'Completed',
          })
        ),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const missingCurRes = await postCb(signedCb);
    expect(missingCurRes.status).toBe(422);
    expect((await missingCurRes.json()).error).toBe('CURRENCY_MISMATCH');

    // 10. Missing / zero / wrong amount in inquiry -> 422 AMOUNT_MISMATCH
    for (const badAmt of [undefined, '0', pkrToPaisasString(expectedTotal - 1)]) {
      installExternalFetchMock(() => {
        const bodyObj: Record<string, string> = {
          pp_MerchantID: 'MC12345',
          pp_TxnRefNo: merchantTxnRef,
          pp_TxnCurrency: 'PKR',
          pp_ResponseCode: '000',
          pp_PaymentResponseCode: '121',
          pp_Status: 'Completed',
        };
        if (badAmt !== undefined) bodyObj.pp_Amount = badAmt;
        return new Response(JSON.stringify(signJc(bodyObj)), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });
      const badAmtRes = await postCb(signedCb);
      expect(badAmtRes.status).toBe(422);
      expect((await badAmtRes.json()).error).toBe('AMOUNT_MISMATCH');
    }

    // 11. Cross-gateway callback (COD order sent to JazzCash callback) -> 409 GATEWAY_MISMATCH
    const codRes = await originalFetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentMethod: 'Cash on Delivery',
        customer: {
          fullName: 'COD For JC Test',
          phone: '03005556677',
          address: 'Commercial Market',
          city: 'Rawalpindi',
        },
        items: [{ productId: product.id, quantity: 1 }],
      }),
    });
    const codOrder = (await codRes.json()).order;
    const crossRes = await postCb(
      signJc({
        pp_MerchantID: 'MC12345',
        pp_TxnRefNo: 'T_CROSS_COD_1',
        pp_BillReference: codOrder.id,
        pp_Amount: pkrToPaisasString(codOrder.total),
        pp_TxnCurrency: 'PKR',
        pp_ResponseCode: '000',
      })
    );
    expect(crossRes.status).toBe(409);
    expect((await crossRes.json()).error).toBe('GATEWAY_MISMATCH');

    // 12. Valid inquiry settles once; duplicate callback does NOT call Inquire a second time
    let inquireCalls = 0;
    installExternalFetchMock((url) => {
      if (url.includes('PaymentInquiry/Inquire')) {
        inquireCalls += 1;
        return new Response(
          JSON.stringify(
            signJc({
              pp_MerchantID: 'MC12345',
              pp_TxnRefNo: merchantTxnRef,
              pp_BillReference: orderId,
              pp_Amount: expectedPaisas,
              pp_TxnCurrency: 'PKR',
              pp_ResponseCode: '000',
              pp_PaymentResponseCode: '121',
              pp_Status: 'Completed',
              pp_RetreivalReferenceNo: 'JC-REM-OK-1',
            })
          ),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected external fetch: ${url}`);
    });
    const firstOk = await postCb(signedCb);
    expect(firstOk.status).toBe(200);
    expect((await firstOk.json()).newlyPaid).toBe(true);
    expect(inquireCalls).toBe(1);

    const dupOk = await postCb(signedCb);
    expect(dupOk.status).toBe(200);
    expect((await dupOk.json()).alreadyPaid).toBe(true);
    expect(inquireCalls).toBe(1);

    // 13. Rate limiting enforced on /api/payments/jazzcash/callback (429 Too Many Requests)
    const rlTmp = path.join(os.tmpdir(), `nch-jc-rl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.json`);
    const { app: rlApp } = createNchApp({ dataFilePath: rlTmp, disableRateLimits: false });
    const rlServer = http.createServer(rlApp);
    await new Promise<void>((resolve) => rlServer.listen(0, '127.0.0.1', resolve));
    const rlPort = (rlServer.address() as { port: number }).port;
    const rlUrl = `http://127.0.0.1:${rlPort}/api/payments/jazzcash/callback`;
    try {
      let saw429 = false;
      for (let i = 0; i < 35; i += 1) {
        const r = await originalFetch(rlUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.77' },
          body: JSON.stringify({ pp_TxnRefNo: 'T_RL_TEST' }),
        });
        if (r.status === 429) {
          saw429 = true;
          break;
        }
      }
      expect(saw429).toBe(true);
    } finally {
      await new Promise<void>((resolve) => rlServer.close(() => resolve()));
      if (fs.existsSync(rlTmp)) fs.unlinkSync(rlTmp);
    }
  });

  it('enforces rate limiting and no-store headers on Easypaisa callback & generic webhook while preserving valid signed callbacks', async () => {
    const rlTmp = path.join(os.tmpdir(), `nch-cb-rl-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.json`);
    const { app: rlApp, store: rlStore } = createNchApp({ dataFilePath: rlTmp, disableRateLimits: false });
    const rlServer = http.createServer(rlApp);
    await new Promise<void>((resolve) => rlServer.listen(0, '127.0.0.1', resolve));
    const rlPort = (rlServer.address() as { port: number }).port;
    const rlBase = `http://127.0.0.1:${rlPort}`;

    try {
      // 1. Legitimate signed Easypaisa callback via generic webhook route still passes raw-body HMAC verification
      const product = rlStore.getSnapshot().products[0];
      const shippingFee = product.price >= 5000 ? 0 : 250;
      const expectedTotal = product.price - Math.round(product.price * 0.03) + shippingFee;
      let epOrderRef = '';

      installExternalFetchMock((url, init) => {
        const sent = JSON.parse(String(init?.body || '{}'));
        if (url.includes('initiate-ma-transaction')) {
          epOrderRef = sent.orderId;
          return new Response(
            JSON.stringify({
              orderId: sent.orderId,
              transactionId: 'EP-CB-OK-1',
              transactionStatus: 'PENDING',
              responseCode: '0001',
              responseDesc: 'Pending approval',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.includes('inquire-transaction')) {
          return new Response(
            JSON.stringify({
              storeId: process.env.EASYPAISA_STORE_ID,
              orderId: epOrderRef,
              transactionId: 'EP-CB-OK-1',
              transactionStatus: 'PAID',
              transactionAmount: String(expectedTotal),
              currency: 'PKR',
              responseCode: '0000',
              responseDesc: 'SUCCESS',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected external fetch: ${url}`);
      });

      const initRes = await originalFetch(`${rlBase}/api/payments/initiate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.10' },
        body: JSON.stringify({
          gateway: 'easypaisa',
          mobileNumber: '03451234567',
          customer: {
            fullName: 'Callback Compat Buyer',
            phone: '03451234567',
            address: 'Saddar Bazaar',
            city: 'Rawalpindi',
          },
          items: [{ productId: product.id, quantity: 1 }],
        }),
      });
      expect(initRes.status).toBe(202);

      const cbRaw = JSON.stringify({
        storeId: process.env.EASYPAISA_STORE_ID,
        orderId: epOrderRef,
        transactionId: 'EP-CB-OK-1',
        transactionStatus: 'PAID',
      });
      const validSig = crypto
        .createHmac('sha256', EP_WEBHOOK_SECRET)
        .update(cbRaw)
        .digest('hex');

      const validCbRes = await originalFetch(`${rlBase}/api/payments/webhook/easypaisa`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Signature': validSig,
          'X-Forwarded-For': '203.0.113.11',
        },
        body: cbRaw,
      });
      expect(validCbRes.status).toBe(200);
      expect(validCbRes.headers.get('cache-control')).toContain('no-store');
      expect((await validCbRes.json()).newlyPaid).toBe(true);

      // 2. Easypaisa callback route enforces privateNoStoreMiddleware + 429 rate limiting
      let epSaw429 = false;
      let epNoStoreHeader = '';
      for (let i = 0; i < 35; i += 1) {
        const r = await originalFetch(`${rlBase}/api/payments/easypaisa/callback`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.88' },
          body: JSON.stringify({ orderId: 'EP-RL-TEST' }),
        });
        epNoStoreHeader = r.headers.get('cache-control') || '';
        if (r.status === 429) {
          epSaw429 = true;
          break;
        }
      }
      expect(epNoStoreHeader).toContain('no-store');
      expect(epSaw429).toBe(true);

      // 3. Generic webhook route enforces privateNoStoreMiddleware + 429 rate limiting
      let whSaw429 = false;
      let whNoStoreHeader = '';
      for (let i = 0; i < 35; i += 1) {
        const r = await originalFetch(`${rlBase}/api/payments/webhook/easypaisa`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.99' },
          body: JSON.stringify({ orderId: 'WH-RL-TEST' }),
        });
        whNoStoreHeader = r.headers.get('cache-control') || '';
        if (r.status === 429) {
          whSaw429 = true;
          break;
        }
      }
      expect(whNoStoreHeader).toContain('no-store');
      expect(whSaw429).toBe(true);
    } finally {
      await new Promise<void>((resolve) => rlServer.close(() => resolve()));
      if (fs.existsSync(rlTmp)) fs.unlinkSync(rlTmp);
    }
  });

  it('sends only required SendPK credentials (no api_key) and refreshes receipt mismatchFlag & mismatchReason cleanly', async () => {
    const prev = {
      SMS_PROVIDER: process.env.SMS_PROVIDER,
      SMS_API_KEY: process.env.SMS_API_KEY,
      SMS_API_ID: process.env.SMS_API_ID,
      SMS_API_PASSWORD: process.env.SMS_API_PASSWORD,
      SMS_SENDER_ID: process.env.SMS_SENDER_ID,
    };
    try {
      process.env.SMS_PROVIDER = 'sendpk';
      process.env.SMS_API_KEY = 'should-not-be-sent';
      process.env.SMS_API_ID = 'sendpk_user';
      process.env.SMS_API_PASSWORD = 'sendpk_password';
      process.env.SMS_SENDER_ID = 'NiazCloth';

      let capturedBody = '';
      installExternalFetchMock((url, init) => {
        expect(url).toBe('https://sendpk.com/api/sms.php');
        capturedBody = String(init?.body || '');
        return new Response(JSON.stringify({ success: true, id: 'SPK-123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      });

      const smsRes = await sendDeduplicatedPaymentSms(storeRef, {
        orderId: `NCH-SPK-${Date.now()}`,
        eventType: 'payment_confirmed',
        recipientPhone: '03001234567',
        amountPkr: 5000,
        paymentMethod: 'EasyPaisa',
        transactionRef: 'EP-SPK-1',
      });
      expect(smsRes.status).toBe('confirmed');
      const params = new URLSearchParams(capturedBody);
      expect(params.get('username')).toBe('sendpk_user');
      expect(params.get('password')).toBe('sendpk_password');
      expect(params.get('sender')).toBe('NiazCloth');
      expect(params.has('api_key')).toBe(false);
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }

    // Verify receipt refresh merge preserves existing fields while updating/clearing mismatchFlag & mismatchReason
    const baseOrder = storeRef.getSnapshot().orders[0];
    const flagged = mergeStatusRefreshIntoOrder(baseOrder, {
      orderStatus: baseOrder.status,
      paymentStatus: 'Pending Verification',
      gatewayReference: 'GW-REF-77',
      mismatchFlag: true,
      mismatchReason: 'Amount mismatch: expected PKR 5000, provider reported PKR 4000.',
    });
    expect(flagged.id).toBe(baseOrder.id);
    expect(flagged.total).toBe(baseOrder.total);
    expect(flagged.paymentDetails?.gatewayReference).toBe('GW-REF-77');
    expect(flagged.paymentDetails?.mismatchFlag).toBe(true);
    expect(flagged.paymentDetails?.mismatchReason).toContain('Amount mismatch');

    const cleared = mergeStatusRefreshIntoOrder(flagged, {
      paymentStatus: 'Paid',
      mismatchFlag: false,
    });
    expect(cleared.paymentDetails?.paymentStatus).toBe('Paid');
    expect(cleared.paymentDetails?.gatewayReference).toBe('GW-REF-77');
    expect(cleared.paymentDetails?.mismatchFlag).toBe(false);
    expect(cleared.paymentDetails?.mismatchReason).toBeUndefined();
  });
});
