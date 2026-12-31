export type Gender = 'Men' | 'Women' | 'Unisex';

export type FabricType =
  | 'Wash & Wear'
  | 'Cotton'
  | 'Khaddar'
  | 'Lelan'
  | 'Boski'
  | 'Boski Silk'
  | 'Luxury Lawn'
  | 'Embroidered Chiffon'
  | 'Swiss Voile'
  | 'Silk Jacquard'
  | 'Handwoven Karandi'
  | (string & {});

export const MENS_FABRICS = [
  'Wash & Wear',
  'Cotton',
  'Khaddar',
  'Lelan',
  'Boski',
] as const;

export type MensFabric = (typeof MENS_FABRICS)[number];

export interface FabricCare {
  washing: string;
  shrinkage: string;
  ironing: string;
  preservation: string;
}

export interface ProductColorOption {
  name: string;
  hex: string;
  previewLabel?: string;
}

export interface ProductDesignOption {
  id: string;
  name: string;
  description: string;
  additionalPrice?: number;
}

export type FabricWeightCategory = 'Ultra-Lightweight' | 'Lightweight' | 'Medium Weight' | 'Heavy Weight';

export type ThreadCountCategory =
  | 'Coarse / Traditional (30s-40s)'
  | 'High Count (60s-80s)'
  | 'Superfine (100s-120s)'
  | 'Royal Grade (140s+)';

export type WeaveTypeCategory =
  | 'Plain Weave'
  | 'Sateen / Boski Weave'
  | 'Cambric / Lawn Weave'
  | 'Chiffon / Crepe Weave'
  | 'Jacquard Weave'
  | 'Handloom Textured Weave'
  | 'Twill Weave';

export type WomenCraftType = 'Embroidery' | 'Printed';

export const WOMEN_EMBROIDERY_BRANDS = [
  'Johara',
  'Bin Rashid',
  'Safa Marwa',
  'Sana Noor',
  'Bonanza',
  'Krizma',
  'Tawakkal',
  'Bin Saeed',
  'Zam Zam',
  'Rana Arts',
  'Ghani Arts',
  'Sobia Waseem',
] as const;

export const WOMEN_PRINTED_BRANDS = [
  'Bin Saeed',
  'H.Z',
  'Safina',
  'Salina',
  'Rawayat',
  'Zam Zam',
  'Five Star',
  'Ajwa',
  'Al-Hamda',
  'Designer Classic',
] as const;

export type WomenEmbroideryBrand = (typeof WOMEN_EMBROIDERY_BRANDS)[number];
export type WomenPrintedBrand = (typeof WOMEN_PRINTED_BRANDS)[number];

export interface Product {
  id: string;
  sku?: string;
  title: string;
  slug: string;
  subtitle: string;
  gender: Gender;
  brand?: string;
  craftType?: 'Embroidery' | 'Printed' | 'Plain / Solid' | 'Self-Dobby';
  fabric: FabricType;
  collection: string;
  season?: 'Summer' | 'Winter' | 'All Season';
  price: number;
  originalPrice?: number;
  costPrice?: number;
  stockQuantity?: number;
  reservedQuantity?: number;
  lowStockThreshold?: number;
  supplierId?: string;
  archived?: boolean;
  inStock: boolean;
  featured: boolean;
  newArrival: boolean;
  rating: number;
  reviewsCount: number;
  primaryImage: string;
  galleryImages: string[];
  description: string;
  cutDetails: {
    length: string;
    width: string;
    suitPieces?: string[];
  };
  weightGrade?: string;
  fabricWeight?: string;
  fabricWeightCategory?: FabricWeightCategory;
  threadCount?: string;
  threadCountCategory?: ThreadCountCategory;
  weaveType?: string;
  weaveTypeCategory?: WeaveTypeCategory;
  color: string;
  colorHex: string;
  colorOptions?: ProductColorOption[];
  designOptions?: ProductDesignOption[];
  care: FabricCare;
  heritageNotes: string;
}

export interface ProductSummary {
  id: string;
  sku?: string;
  title: string;
  slug: string;
  subtitle: string;
  gender: Gender;
  brand?: string;
  craftType?: 'Embroidery' | 'Printed' | 'Plain / Solid' | 'Self-Dobby';
  fabric: FabricType;
  collection: string;
  season?: 'Summer' | 'Winter' | 'All Season';
  price: number;
  originalPrice?: number;
  stockQuantity?: number;
  lowStockThreshold?: number;
  inStock: boolean;
  featured: boolean;
  newArrival: boolean;
  rating: number;
  reviewsCount: number;
  primaryImage: string;
  color: string;
  colorHex: string;
  weightGrade?: string;
  cutDetails: {
    length: string;
    width: string;
  };
}

export type ProductCardItem = Product | ProductSummary;

export interface CartItem {
  product: Product;
  quantity: number;
  selectedColor?: string;
  selectedColorHex?: string;
  selectedDesign?: string;
}

export type OrderStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Processing'
  | 'Shipped'
  | 'Delivered'
  | 'Cancelled'
  | 'Failed'
  | 'Returned';

export interface OrderAuditEvent {
  id: string;
  timestamp: string;
  actor: string;
  actorRole: 'customer' | 'admin' | 'system' | 'webhook';
  fromStatus?: OrderStatus;
  toStatus: OrderStatus;
  action: string;
  note?: string;
}

export interface CustomerDetails {
  fullName: string;
  phone: string;
  whatsapp: string;
  email?: string;
  address: string;
  city: string;
  province?: string;
  country?: string;
  isInternational?: boolean;
  postalCode?: string;
  notes?: string;
}

export type PaymentMethod =
  | 'Cash on Delivery'
  | 'Online Payment Gateway (Debit/Credit Card)'
  | 'EasyPaisa'
  | 'JazzCash'
  | 'Direct Bank Transfer'
  | 'WhatsApp Direct';

export type OrderPaymentStatus =
  | 'COD (Pending Collection)'
  | 'Pending Verification'
  | 'Partially Paid'
  | 'Overpaid'
  | 'Authorized'
  | 'Paid'
  | 'COD'
  | 'Failed'
  | 'Cancelled'
  | 'Expired'
  | 'Refunded'
  | 'Partially Refunded';

export type SmsNotificationStatus = 'confirmed' | 'failed' | 'not_configured' | 'skipped';

export interface OrderSmsNotificationInfo {
  status: SmsNotificationStatus;
  provider: string;
  messageId?: string;
  sentAt?: string;
  recipientMasked?: string;
  error?: string;
}

export interface OrderPaymentDetails {
  transactionId?: string;
  merchantTxnRef?: string;
  senderNumber?: string;
  accountTitle?: string;
  paidAt?: string;
  paymentStatus?: OrderPaymentStatus;
  gatewayProvider?:
    | 'Easypaisa REST API v4'
    | 'JazzCash MWALLET v2.0'
    | 'PayMob'
    | 'Bank Alfalah'
    | 'CyberSource'
    | 'Manual Wallet';
  gatewayEnvironment?: 'sandbox' | 'production';
  gatewayResponseCode?: string;
  gatewayResponseMessage?: string;
  cardBrand?: 'Visa' | 'Mastercard' | 'PayPak' | 'UnionPay';
  cardLast4?: string;
  cardholderName?: string;
  authCode?: string;
  gatewayReference?: string;
  receiptNumber?: string;
  cnicLast6Provided?: boolean;
  failureReason?: string;
  cancelledAt?: string;
  expiresAt?: string;
  mismatchFlag?: boolean;
  mismatchReason?: string;
  expectedAmountPkr?: number;
  verifiedAmountReceivedPkr?: number;
  balanceDuePkr?: number;
  overpaymentPkr?: number;
  overpaymentFlag?: boolean;
  smsNotification?: OrderSmsNotificationInfo;
}

export interface Order {
  id: string;
  userId?: string;
  date: string;
  customer: CustomerDetails;
  items: CartItem[];
  subtotal: number;
  discountTotal?: number;
  promoDiscountAmount?: number;
  advanceDiscountPercent?: number;
  advanceDiscountAmount?: number;
  advanceDiscountRateSnapshot?: number;
  promotionTitle?: string;
  shipping: number;
  total: number;
  expectedAmountPkr?: number;
  verifiedAmountReceivedPkr?: number;
  balanceDuePkr?: number;
  overpaymentPkr?: number;
  currency?: 'PKR' | 'USD';
  fxRateApplied?: number;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentDetails?: OrderPaymentDetails;
  idempotencyKey?: string;
  auditEvents?: OrderAuditEvent[];
  offlineQueued?: boolean;
}

export interface StockMovementRecord {
  id: string;
  timestamp: string;
  productId: string;
  sku: string;
  productTitle: string;
  type: 'sale_deduction' | 'cancel_restock' | 'return_restock' | 'manual_adjustment' | 'purchase_restock' | 'initial_seed';
  delta: number;
  previousStock: number;
  newStock: number;
  referenceId: string;
  actor: string;
  note?: string;
}

export interface SupplierRecord {
  id: string;
  name: string;
  city: string;
  phone: string;
  email?: string;
  specialtyFabrics: string[];
  leadTimeDays: number;
  status: 'Active' | 'Inactive';
}

export interface PurchaseOrderRecord {
  id: string;
  supplierId: string;
  supplierName: string;
  items: { productId: string; title: string; sku: string; quantity: number; unitCost: number }[];
  totalCost: number;
  status: 'Ordered' | 'Received' | 'Cancelled';
  createdAt: string;
  receivedAt?: string;
  notes?: string;
}

export interface PaymentTransactionRecord {
  id: string;
  orderId: string;
  provider: string;
  method: PaymentMethod;
  amountPkr: number;
  expectedAmountPkr?: number;
  verifiedAmountReceivedPkr?: number;
  balanceDuePkr?: number;
  overpaymentPkr?: number;
  overpaymentFlag?: boolean;
  advanceDiscountPercent?: number;
  advanceDiscountAmount?: number;
  status:
    | 'Pending Verification'
    | 'Partially Paid'
    | 'Overpaid'
    | 'Settled'
    | 'COD Pending'
    | 'Failed'
    | 'Cancelled'
    | 'Expired'
    | 'Refunded';
  externalReference?: string;
  merchantTxnRef?: string;
  senderNumber?: string;
  customerName?: string;
  customerPhone?: string;
  gatewayEnvironment?: 'sandbox' | 'production';
  gatewayResponseCode?: string;
  gatewayResponseMessage?: string;
  attemptNumber?: number;
  mismatchFlag?: boolean;
  mismatchReason?: string;
  lastInquiryAt?: string;
  smsStatus?: SmsNotificationStatus;
  smsProvider?: string;
  smsMessageId?: string;
  createdAt: string;
  verifiedAt?: string;
  verifiedBy?: string;
  reconciled: boolean;
}

export interface RefundRecord {
  id: string;
  orderId: string;
  transactionId?: string;
  amountPkr: number;
  reason: string;
  status: 'Processed' | 'Pending' | 'Pending Manual Refund' | 'Failed';
  providerConfirmed?: boolean;
  provider?: string;
  providerRefundRef?: string;
  providerResponseCode?: string;
  providerResponseMessage?: string;
  refundMode?: 'api' | 'manual';
  idempotencyKey?: string;
  confirmedBy?: string;
  confirmedAt?: string;
  manualConfirmRef?: string;
  processedBy: string;
  createdAt: string;
}

export interface SmsDeliveryLogRecord {
  id: string;
  dedupeKey: string;
  orderId: string;
  eventType: 'payment_confirmed' | 'refund_processed' | 'order_confirmed_cod';
  provider: string;
  recipientMasked: string;
  messagePreview: string;
  status: SmsNotificationStatus;
  messageId?: string;
  error?: string;
  createdAt: string;
}

export interface FilterState {
  gender: string;
  fabric: string;
  collection: string;
  season?: string;
  maxPrice: number;
  searchQuery: string;
  sortBy: 'featured' | 'price-low' | 'price-high' | 'newest';
}

export interface ProductReview {
  id: string;
  productId: string;
  authorName: string;
  authorCity?: string;
  rating: number;
  title?: string;
  comment: string;
  createdAt: string;
  verifiedBuyer?: boolean;
}

export interface NewsletterSubscriber {
  email: string;
  name?: string;
  subscribedAt: string;
  source?: string;
}

export interface StorePromotion {
  id: string;
  title: string;
  discountPercent: number;
  startDate: string;
  endDate: string;
  active: boolean;
}

export interface StoreSettings {
  storeName: string;
  tagline: string;
  phone: string;
  whatsapp: string;
  address: string;
  announcementText: string;
  easypaisaNumber: string;
  easypaisaTitle: string;
  jazzcashNumber: string;
  jazzcashTitle: string;
  shippingFee: number;
  freeShippingThreshold: number;
  internationalShippingFee?: number;
  advancePaymentDiscountEnabled?: boolean;
  advancePaymentDiscountPercent?: 3 | 5;
  heroAnnouncement: string;
  promotions: StorePromotion[];
}

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  storeName: 'Niaz Cloth House',
  tagline: 'Dress To Impress · Established 1970',
  phone: '0334-6565636',
  whatsapp: '0334-6565636',
  address: 'Shop # 166-C, Paris Bazaar, Moti Bazar, Committee Chowk, Rawalpindi, Pakistan',
  announcementText: 'Authentic Pakistani Mills & Pure Chinese Boski Silk · Established 1970 · Paris Bazaar, Rawalpindi · Free Shipping over PKR 5,000',
  easypaisaNumber: '0334-6565636',
  easypaisaTitle: 'Muhammad Niaz / Niaz Cloth House',
  jazzcashNumber: '0334-6565636',
  jazzcashTitle: 'Muhammad Niaz / Niaz Cloth House',
  shippingFee: 250,
  freeShippingThreshold: 5000,
  internationalShippingFee: 4500,
  advancePaymentDiscountEnabled: true,
  advancePaymentDiscountPercent: 3,
  heroAnnouncement: 'Authentic Unstitched Lawn, Embroidered & Pure Boski Collections',
  promotions: [],
};
