import { describe, expect, it } from 'vitest';
import {
  PricingEngine,
  PromotionalSalePricingStrategy,
  StandardRetailPricingStrategy,
} from '../src/core/domain/PricingEngine';
import { DomainOrder } from '../src/core/domain/OrderState';
import { PaymentGatewayFactory } from '../src/core/payments/PaymentGateways';
import { convertFromPKR, formatCurrencyAmount } from '../src/utils/currency';
import { escapeHtml, sanitizeString } from '../server/middleware/security';
import type { CustomerDetails, Order } from '../src/types';

const sampleCustomer: CustomerDetails = {
  fullName: 'Tariq Mehmood',
  phone: '0300-1234567',
  address: 'House 12, Street 4, Satellite Town',
  city: 'Rawalpindi',
};

describe('Domain Unit Tests: PricingEngine, OrderState, PaymentGateways, Currency & Security Helpers', () => {
  it('computes free shipping above threshold and standard fee below threshold', () => {
    const engine = new PricingEngine(5000, 250);
    const strategy = new StandardRetailPricingStrategy();

    const lowSubtotal = engine.computeOrder(3200, strategy);
    expect(lowSubtotal.subtotal).toBe(3200);
    expect(lowSubtotal.shippingFee).toBe(250);
    expect(lowSubtotal.finalTotal).toBe(3450);
    expect(lowSubtotal.isFreeShipping).toBe(false);

    const highSubtotal = engine.computeOrder(8500, strategy);
    expect(highSubtotal.shippingFee).toBe(0);
    expect(highSubtotal.finalTotal).toBe(8500);
    expect(highSubtotal.isFreeShipping).toBe(true);
  });

  it('applies promotional discount accurately before shipping threshold evaluation', () => {
    const engine = new PricingEngine(5000, 250);
    const promo = new PromotionalSalePricingStrategy(20);
    const breakdown = engine.computeOrder(6000, promo);

    expect(breakdown.discountTotal).toBe(1200);
    expect(breakdown.shippingFee).toBe(250); // 4800 < 5000 threshold after 20% discount
    expect(breakdown.finalTotal).toBe(5050);
    expect(breakdown.appliedDiscountPercentage).toBe(20);
  });

  it('enforces valid 8-state Order transitions and rejects invalid direct jumps', () => {
    const baseOrder: Order = {
      id: 'NCH-70-TEST01A2',
      customer: sampleCustomer,
      items: [],
      subtotal: 12500,
      shipping: 0,
      total: 12500,
      status: 'Pending',
      paymentMethod: 'Cash on Delivery',
      date: new Date().toISOString(),
    };

    const domain = new DomainOrder(baseOrder);
    expect(domain.canTransitionTo('Confirmed')).toBe(true);
    expect(domain.canTransitionTo('Delivered')).toBe(false);

    const jumped = domain.transitionTo('Delivered', 'tester');
    expect(jumped).toBe(false);
    expect(domain.getStatus()).toBe('Pending');

    expect(domain.transitionTo('Confirmed', 'admin', 'admin', 'Verified call')).toBe(true);
    expect(domain.transitionTo('Processing', 'admin', 'admin', 'Cut from master bolt')).toBe(true);
    expect(domain.transitionTo('Shipped', 'admin', 'admin', 'Dispatched via TCS')).toBe(true);
    expect(domain.transitionTo('Delivered', 'courier', 'system', 'Handed to recipient')).toBe(true);

    expect(domain.getStatus()).toBe('Delivered');
    expect(domain.getAllowedNextStatuses()).toEqual(['Returned']);
    expect(domain.canTransitionTo('Pending')).toBe(false);
  });

  it('processes COD and requires server webhook settlement for online card gateway', async () => {
    const cod = PaymentGatewayFactory.getGateway('Cash on Delivery');
    const codCheck = cod.validate({ amount: 9000, customer: sampleCustomer });
    expect(codCheck.isValid).toBe(true);
    const codRes = await cod.process({
      orderId: 'NCH-70-COD00001',
      amount: 9000,
      customer: sampleCustomer,
    });
    expect(codRes.success).toBe(true);
    expect(codRes.status).toBe('COD (Pending Collection)');

    const card = PaymentGatewayFactory.getGateway('Online Payment Gateway (Debit/Credit Card)');
    const cardRes = await card.process({
      orderId: 'NCH-70-CARD0001',
      amount: 9000,
      customer: sampleCustomer,
    });
    expect(cardRes.success).toBe(true);
    expect(cardRes.status).toBe('Pending Verification');
    expect(cardRes.requiresServerWebhook).toBe(true);
  });

  it('converts PKR to USD using daily market rate and sanitizes/escapes untrusted strings', () => {
    const usd = convertFromPKR(28000, 'USD', 280);
    expect(usd).toBe(100);
    expect(formatCurrencyAmount(28000, 'USD', 280)).toBe('$100.00');
    expect(formatCurrencyAmount(12500, 'PKR', 280)).toContain('12,500');

    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
    expect(sanitizeString('  Niaz\u0000 Cloth\nHouse  ', 40)).toBe('Niaz  Cloth House');
  });
});
