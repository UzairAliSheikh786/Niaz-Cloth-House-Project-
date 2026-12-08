import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { INITIAL_PRODUCTS } from '../../src/data/products.ts';
import {
  DEFAULT_STORE_SETTINGS,
  type Order,
  type PaymentTransactionRecord,
  type Product,
  type PurchaseOrderRecord,
  type RefundRecord,
  type StockMovementRecord,
  type StoreSettings,
  type SupplierRecord,
} from '../../src/types.ts';
import { ROOT_DIR } from '../config/env.ts';

export interface StoredReview {
  id: string;
  productId?: string;
  authorName: string;
  rating: number;
  comment: string;
  city: string;
  createdAt: string;
  verified: boolean;
}

export interface WhatsAppSyncLogEntry {
  id: string;
  timestamp: string;
  adminName: string;
  format: string;
  itemCount: number;
  targetPhone: string;
  status: string;
}

export interface IdempotencyRecord {
  key: string;
  orderId: string;
  createdAt: string;
}

export interface AdminCredentialsRecord {
  username: string;
  passwordHash: string;
  fullName: string;
  role: string;
  updatedAt: string;
}

export interface BackupMetaRecord {
  id: string;
  timestamp: string;
  fileName: string;
  fileSizeKb: number;
  recordCounts: {
    products: number;
    orders: number;
    transactions: number;
    stockMovements: number;
  };
}

export interface StoreDatabaseState {
  version: number;
  products: Product[];
  orders: Order[];
  stockMovements: StockMovementRecord[];
  suppliers: SupplierRecord[];
  purchaseOrders: PurchaseOrderRecord[];
  paymentTransactions: PaymentTransactionRecord[];
  refunds: RefundRecord[];
  reviews: StoredReview[];
  storeSettings: StoreSettings;
  idempotencyRecords: IdempotencyRecord[];
  revokedAdminJtis: Record<string, number>;
  whatsappSyncLogs: WhatsAppSyncLogEntry[];
  backups: BackupMetaRecord[];
  adminAccount: AdminCredentialsRecord | null;
}

function defaultSuppliers(): SupplierRecord[] {
  return [
    {
      id: 'sup-suzhou-silk',
      name: 'Suzhou Heritage Silk Importers',
      city: 'Karachi / Suzhou',
      phone: '+92-300-2214890',
      email: 'imports@suzhou-boski.example',
      specialtyFabrics: ['Boski', 'Boski Silk', 'Silk Jacquard'],
      leadTimeDays: 14,
      status: 'Active',
    },
    {
      id: 'sup-kamalia-loom',
      name: 'Kamalia Handloom Weaver Guild',
      city: 'Kamalia, Punjab',
      phone: '+92-321-7764102',
      specialtyFabrics: ['Khaddar', 'Handwoven Karandi'],
      leadTimeDays: 7,
      status: 'Active',
    },
    {
      id: 'sup-faisalabad-mills',
      name: 'Faisalabad Fine Cotton & Lawn Mills',
      city: 'Faisalabad, Punjab',
      phone: '+92-333-8841205',
      specialtyFabrics: ['Cotton', 'Luxury Lawn', 'Wash & Wear', 'Lelan'],
      leadTimeDays: 5,
      status: 'Active',
    },
    {
      id: 'sup-lahore-atelier',
      name: 'Lahore Couture Embroidery House',
      city: 'Lahore, Punjab',
      phone: '+92-345-4410923',
      specialtyFabrics: ['Embroidered Chiffon', 'Swiss Voile', 'Luxury Lawn'],
      leadTimeDays: 10,
      status: 'Active',
    },
  ];
}

function seedProductsWithInventory(): Product[] {
  return INITIAL_PRODUCTS.map((p, index) => {
    const skuCode =
      p.sku ||
      `NCH-${p.gender.slice(0, 1).toUpperCase()}-${p.fabric
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 4)
        .toUpperCase()}-${String(index + 1).padStart(3, '0')}`;
    const defaultQty = p.inStock === false ? 0 : typeof p.stockQuantity === 'number' ? p.stockQuantity : 18 + (index % 7) * 3;
    const supplierId =
      p.fabric.includes('Boski') || p.fabric.includes('Silk')
        ? 'sup-suzhou-silk'
        : p.fabric.includes('Khaddar') || p.fabric.includes('Karandi')
          ? 'sup-kamalia-loom'
          : p.fabric.includes('Chiffon') || p.craftType === 'Embroidery'
            ? 'sup-lahore-atelier'
            : 'sup-faisalabad-mills';
    return {
      ...p,
      sku: skuCode,
      stockQuantity: defaultQty,
      reservedQuantity: 0,
      lowStockThreshold: p.lowStockThreshold ?? 5,
      costPrice: p.costPrice ?? Math.round(p.price * 0.68),
      supplierId,
      archived: false,
      inStock: defaultQty > 0,
    };
  });
}

function defaultReviews(): StoredReview[] {
  return [
    {
      id: 'rev-google-01',
      authorName: 'Kaleemullah Danish',
      rating: 5,
      comment:
        'Niaz Cloth House in Paris Bazaar is the most reliable shop for pure unstitched suiting in Rawalpindi. Genuine Boski silk weight and top quality Latha cotton cuts. 100% recommended for authentic unstitched fabrics.',
      city: 'Rawalpindi',
      createdAt: '2026-09-18T10:00:00.000Z',
      verified: true,
    },
  ];
}

export class PersistentStore {
  private readonly filePath: string;
  private readonly backupsDir: string;
  private state: StoreDatabaseState;
  private mutationQueue: Promise<unknown> = Promise.resolve();

  constructor(filePath?: string) {
    this.filePath = filePath || path.resolve(ROOT_DIR, 'data', 'store.json');
    this.backupsDir = path.resolve(path.dirname(this.filePath), '..', 'backups');
    this.state = this.loadOrInitialize();
  }

  private createInitialState(): StoreDatabaseState {
    const products = seedProductsWithInventory();
    const initialMovements: StockMovementRecord[] = products.slice(0, 12).map((p) => ({
      id: `mov-seed-${p.id}`,
      timestamp: new Date().toISOString(),
      productId: p.id,
      sku: p.sku || p.id,
      productTitle: p.title,
      type: 'initial_seed',
      delta: p.stockQuantity ?? 0,
      previousStock: 0,
      newStock: p.stockQuantity ?? 0,
      referenceId: 'CATALOG-INIT-1970',
      actor: 'System',
      note: 'Initial bolt inventory baseline synchronized',
    }));

    return {
      version: 2,
      products,
      orders: [],
      stockMovements: initialMovements,
      suppliers: defaultSuppliers(),
      purchaseOrders: [],
      paymentTransactions: [],
      refunds: [],
      reviews: defaultReviews(),
      storeSettings: { ...DEFAULT_STORE_SETTINGS },
      idempotencyRecords: [],
      revokedAdminJtis: {},
      whatsappSyncLogs: [],
      backups: [],
      adminAccount: null,
    };
  }

  private loadOrInitialize(): StoreDatabaseState {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(this.backupsDir)) {
      fs.mkdirSync(this.backupsDir, { recursive: true });
    }

    if (fs.existsSync(this.filePath)) {
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoreDatabaseState>;
        const seeded = this.createInitialState();
        const existingMap = new Map((parsed.products || []).map((p) => [p.id, p]));
        const mergedProducts = seeded.products.map((sp) => {
          const saved = existingMap.get(sp.id);
          return saved ? { ...sp, ...saved } : sp;
        });
        // Append admin-created products not present in INITIAL_PRODUCTS
        for (const p of parsed.products || []) {
          if (!mergedProducts.some((mp) => mp.id === p.id)) {
            mergedProducts.push(p);
          }
        }
        return {
          ...seeded,
          ...parsed,
          products: mergedProducts,
          storeSettings: { ...DEFAULT_STORE_SETTINGS, ...(parsed.storeSettings || {}) },
          suppliers: parsed.suppliers && parsed.suppliers.length > 0 ? parsed.suppliers : seeded.suppliers,
        };
      } catch (err) {
        console.warn('[NCH Store] Corrupt store.json encountered, re-initializing cleanly:', err);
      }
    }

    const fresh = this.createInitialState();
    this.writeAtomic(fresh);
    return fresh;
  }

  private writeAtomic(nextState: StoreDatabaseState): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tempPath = `${this.filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(nextState, null, 2), 'utf8');
    fs.renameSync(tempPath, this.filePath);
  }

  public getSnapshot(): StoreDatabaseState {
    return this.state;
  }

  public async withMutation<T>(fn: (state: StoreDatabaseState) => T | Promise<T>): Promise<T> {
    const task = this.mutationQueue.then(async () => {
      const result = await fn(this.state);
      // Prune expired revoked JTIs
      const now = Date.now();
      for (const [jti, exp] of Object.entries(this.state.revokedAdminJtis)) {
        if (exp < now) delete this.state.revokedAdminJtis[jti];
      }
      // Cap unbounded arrays cleanly
      if (this.state.stockMovements.length > 1000) {
        this.state.stockMovements = this.state.stockMovements.slice(0, 1000);
      }
      if (this.state.idempotencyRecords.length > 500) {
        this.state.idempotencyRecords = this.state.idempotencyRecords.slice(0, 500);
      }
      this.writeAtomic(this.state);
      return result;
    });

    this.mutationQueue = task.catch(() => undefined);
    return task;
  }

  public createBackupSnapshot(): BackupMetaRecord {
    if (!fs.existsSync(this.backupsDir)) {
      fs.mkdirSync(this.backupsDir, { recursive: true });
    }
    const id = `nch-backup-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const fileName = `${id}.json`;
    const fullPath = path.resolve(this.backupsDir, fileName);
    const payload = {
      exportedAt: new Date().toISOString(),
      store: 'Niaz Cloth House (Est. 1970)',
      state: {
        products: this.state.products,
        orders: this.state.orders,
        stockMovements: this.state.stockMovements,
        suppliers: this.state.suppliers,
        purchaseOrders: this.state.purchaseOrders,
        paymentTransactions: this.state.paymentTransactions,
        refunds: this.state.refunds,
        reviews: this.state.reviews,
        storeSettings: this.state.storeSettings,
      },
    };
    const serialized = JSON.stringify(payload, null, 2);
    fs.writeFileSync(fullPath, serialized, 'utf8');
    const meta: BackupMetaRecord = {
      id,
      timestamp: payload.exportedAt,
      fileName,
      fileSizeKb: Math.max(1, Math.round(Buffer.byteLength(serialized, 'utf8') / 1024)),
      recordCounts: {
        products: this.state.products.length,
        orders: this.state.orders.length,
        transactions: this.state.paymentTransactions.length,
        stockMovements: this.state.stockMovements.length,
      },
    };
    this.state.backups.unshift(meta);
    if (this.state.backups.length > 25) this.state.backups.pop();
    this.writeAtomic(this.state);
    return meta;
  }
}
