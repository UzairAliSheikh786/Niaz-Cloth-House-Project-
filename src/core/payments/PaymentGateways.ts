import type { CustomerDetails, OrderPaymentDetails, OrderPaymentStatus, PaymentMethod } from '../../types.ts';

export interface PaymentProcessingResult {
  success: boolean;
  transactionId?: string;
  status: OrderPaymentStatus;
  instructions: string;
  requiresServerWebhook?: boolean;
  error?: string;
}

export abstract class AbstractPaymentGateway {
  protected readonly gatewayName: PaymentMethod;
  protected readonly officialContactNumber: string = '0334-6565636';
  protected readonly officialAccountTitle: string = 'Niaz Cloth House / Muhammad Niaz';

  constructor(name: PaymentMethod) {
    this.gatewayName = name;
  }

  public getName(): PaymentMethod {
    return this.gatewayName;
  }

  public getOfficialNumber(): string {
    return this.officialContactNumber;
  }

  public getOfficialTitle(): string {
    return this.officialAccountTitle;
  }

  abstract validate(input: {
    amount: number;
    customer: CustomerDetails;
    paymentDetails?: OrderPaymentDetails;
  }): { isValid: boolean; error?: string };

  abstract process(input: {
    orderId: string;
    amount: number;
    customer: CustomerDetails;
    paymentDetails?: OrderPaymentDetails;
  }): Promise<PaymentProcessingResult>;

  abstract getInstructions(amount: number): string;
}

export class EasyPaisaGateway extends AbstractPaymentGateway {
  constructor() {
    super('EasyPaisa');
  }

  public validate(input: {
    amount: number;
    customer: CustomerDetails;
    paymentDetails?: OrderPaymentDetails;
  }): { isValid: boolean; error?: string } {
    if (input.amount <= 0) {
      return { isValid: false, error: 'Order total must be greater than zero.' };
    }
    return { isValid: true };
  }

  public async process(input: {
    orderId: string;
    amount: number;
    customer: CustomerDetails;
    paymentDetails?: OrderPaymentDetails;
  }): Promise<PaymentProcessingResult> {
    const tid = input.paymentDetails?.transactionId?.trim() || `EP-WAIT-${input.orderId.slice(-6)}`;
    return {
      success: true,
      transactionId: tid,
      status: 'Pending Verification',
      instructions: `Transfer PKR ${input.amount.toLocaleString()} via EasyPaisa to ${this.officialContactNumber} (${this.officialAccountTitle}). Your order enters confirmation once verified by our Paris Bazaar desk.`,
    };
  }

  public getInstructions(amount: number): string {
    return `Send PKR ${amount.toLocaleString()} to EasyPaisa Account ${this.officialContactNumber} (${this.officialAccountTitle}).`;
  }
}

export class JazzCashGateway extends AbstractPaymentGateway {
  constructor() {
    super('JazzCash');
  }

  public validate(input: {
    amount: number;
    customer: CustomerDetails;
    paymentDetails?: OrderPaymentDetails;
  }): { isValid: boolean; error?: string } {
    if (input.amount <= 0) {
      return { isValid: false, error: 'Order total must be greater than zero.' };
    }
    return { isValid: true };
  }

  public async process(input: {
    orderId: string;
    amount: number;
    customer: CustomerDetails;
    paymentDetails?: OrderPaymentDetails;
  }): Promise<PaymentProcessingResult> {
    const tid = input.paymentDetails?.transactionId?.trim() || `JC-WAIT-${input.orderId.slice(-6)}`;
    return {
      success: true,
      transactionId: tid,
      status: 'Pending Verification',
      instructions: `Transfer PKR ${input.amount.toLocaleString()} via JazzCash to ${this.officialContactNumber} (${this.officialAccountTitle}). Our team verifies your TID before dispatch.`,
    };
  }

  public getInstructions(amount: number): string {
    return `Send PKR ${amount.toLocaleString()} to JazzCash Account ${this.officialContactNumber} (${this.officialAccountTitle}).`;
  }
}

export class DirectBankTransferGateway extends AbstractPaymentGateway {
  constructor() {
    super('Direct Bank Transfer');
  }

  public validate(input: { amount: number; customer: CustomerDetails }): { isValid: boolean; error?: string } {
    if (input.amount <= 0) {
      return { isValid: false, error: 'Order total must be greater than zero.' };
    }
    return { isValid: true };
  }

  public async process(input: {
    orderId: string;
    amount: number;
    customer: CustomerDetails;
    paymentDetails?: OrderPaymentDetails;
  }): Promise<PaymentProcessingResult> {
    const tid = input.paymentDetails?.transactionId?.trim() || `IBFT-WAIT-${input.orderId.slice(-6)}`;
    return {
      success: true,
      transactionId: tid,
      status: 'Pending Verification',
      instructions: `Send IBFT/Raast transfer of PKR ${input.amount.toLocaleString()} and share your reference number with WhatsApp ${this.officialContactNumber}.`,
    };
  }

  public getInstructions(amount: number): string {
    return `IBFT / Raast transfer for PKR ${amount.toLocaleString()}. WhatsApp confirmation to ${this.officialContactNumber}.`;
  }
}

export class CashOnDeliveryGateway extends AbstractPaymentGateway {
  constructor() {
    super('Cash on Delivery');
  }

  public validate(input: { amount: number; customer: CustomerDetails }): { isValid: boolean; error?: string } {
    if (!input.customer.address || input.customer.address.trim().length < 5) {
      return { isValid: false, error: 'A complete delivery address is required for Cash on Delivery.' };
    }
    return { isValid: true };
  }

  public async process(input: { orderId: string; amount: number; customer: CustomerDetails }): Promise<PaymentProcessingResult> {
    return {
      success: true,
      status: 'COD (Pending Collection)',
      instructions: `Pay PKR ${input.amount.toLocaleString()} in cash upon parcel arrival after inspecting your unstitched fabric seal.`,
    };
  }

  public getInstructions(amount: number): string {
    return `Pay PKR ${amount.toLocaleString()} in cash upon parcel delivery.`;
  }
}

export class WhatsAppDirectGateway extends AbstractPaymentGateway {
  constructor() {
    super('WhatsApp Direct');
  }

  public validate(input: { amount: number; customer: CustomerDetails }): { isValid: boolean; error?: string } {
    if (!input.customer.phone || input.customer.phone.trim().length < 7) {
      return { isValid: false, error: 'A valid phone/WhatsApp number is required.' };
    }
    return { isValid: true };
  }

  public async process(input: { orderId: string; amount: number; customer: CustomerDetails }): Promise<PaymentProcessingResult> {
    return {
      success: true,
      status: 'Pending Verification',
      instructions: `Order ${input.orderId} (PKR ${input.amount.toLocaleString()}) reserved pending confirmation with our Paris Bazaar concierge on ${this.officialContactNumber}.`,
    };
  }

  public getInstructions(amount: number): string {
    return `Coordinate directly via WhatsApp ${this.officialContactNumber} for order total PKR ${amount.toLocaleString()}.`;
  }
}

export class OnlineCardWebhookGateway extends AbstractPaymentGateway {
  constructor() {
    super('Online Payment Gateway (Debit/Credit Card)');
  }

  public validate(input: { amount: number; customer: CustomerDetails }): { isValid: boolean; error?: string } {
    if (input.amount <= 0) {
      return { isValid: false, error: 'Order total must be greater than zero.' };
    }
    return { isValid: true };
  }

  public async process(input: { orderId: string; amount: number; customer: CustomerDetails }): Promise<PaymentProcessingResult> {
    return {
      success: true,
      status: 'Pending Verification',
      requiresServerWebhook: true,
      instructions: `Order ${input.orderId} awaits verified gateway settlement webhook confirmation for PKR ${input.amount.toLocaleString()}.`,
    };
  }

  public getInstructions(amount: number): string {
    return `Online card payment for PKR ${amount.toLocaleString()} settles exclusively via server-verified webhook callback.`;
  }
}

export class PaymentGatewayFactory {
  private static gateways: Map<PaymentMethod, AbstractPaymentGateway> = new Map();

  static {
    this.gateways.set('EasyPaisa', new EasyPaisaGateway());
    this.gateways.set('JazzCash', new JazzCashGateway());
    this.gateways.set('Direct Bank Transfer', new DirectBankTransferGateway());
    this.gateways.set('Cash on Delivery', new CashOnDeliveryGateway());
    this.gateways.set('WhatsApp Direct', new WhatsAppDirectGateway());
    this.gateways.set('Online Payment Gateway (Debit/Credit Card)', new OnlineCardWebhookGateway());
  }

  public static getGateway(method: PaymentMethod): AbstractPaymentGateway {
    return this.gateways.get(method) || this.gateways.get('Cash on Delivery')!;
  }
}
