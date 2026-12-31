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
  type SmsDeliveryLogRecord,
  type StockMovementRecord,
  type StoreSettings,
  type SupplierRecord,
} from '../../src/types.ts';
import { ROOT_DIR } from '../config/env.ts';

export class CorruptStoreError extends Error {
  public readonly filePath: string;
  public readonly quarantinePath: string | null;

  constructor(message: string, filePath: string, quarantinePath: string | null) {
    super(message);
    this.name = 'CorruptStoreError';
    this.filePath = filePath;
    this.quarantinePath = quarantinePath;
  }
}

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

export interface RefundIdempotencyRecord {
  key: string;
  refundId: string;
  orderId: string;
  createdAt: string;
}

export interface AdminCredentialsRecord {
  username: string;
  passwordHash: string;
  fullName: string;
  role: string;
  updatedAt: string;
  sessionVersion?: number;
  passwordChangedAt?: string;
  mfaEnabled?: boolean;
  mfaSecretEncrypted?: string;
  mfaPendingSecretEncrypted?: string;
  mfaPendingCreatedAt?: string;
  mfaEnrolledAt?: string;
  mfaLastUsedStep?: number;
  mfaRecoveryCodeHashes?: string[];
}

export interface EnvAdminSecurityState {
  username: string;
  sessionVersion: number;
  passwordChangedAt?: string;
  mfaEnabled?: boolean;
  mfaSecretEncrypted?: string;
  mfaPendingSecretEncrypted?: string;
  mfaPendingCreatedAt?: string;
  mfaEnrolledAt?: string;
  mfaLastUsedStep?: number;
  mfaRecoveryCodeHashes?: string[];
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

export interface PersistentStoreContract {
  getSnapshot(): StoreDatabaseState;
  flush(): Promise<void>;
  withMutation<T>(fn: (state: StoreDatabaseState) => T | Promise<T>): Promise<T>;
  createBackupSnapshot(): BackupMetaRecord;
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
  smsLogs: SmsDeliveryLogRecord[];
  confirmedSmsDedupeKeys: string[];
  reviews: StoredReview[];
  storeSettings: StoreSettings;
  idempotencyRecords: IdempotencyRecord[];
  refundIdempotencyRecords: RefundIdempotencyRecord[];
  callbackReplayNonces: Record<string, number>;
  revokedAdminJtis: Record<string, number>;
  whatsappSyncLogs: WhatsAppSyncLogEntry[];
  backups: BackupMetaRecord[];
  adminAccount: AdminCredentialsRecord | null;
  envAdminSecurityState: EnvAdminSecurityState | null;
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
    const fileDir = path.dirname(this.filePath);
    this.backupsDir =
      path.basename(fileDir) === 'data'
        ? path.resolve(fileDir, '..', 'backups')
        : path.join(fileDir, 'backups');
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
      version: 3,
      products,
      orders: [],
      stockMovements: initialMovements,
      suppliers: defaultSuppliers(),
      purchaseOrders: [],
      paymentTransactions: [],
      refunds: [],
      smsLogs: [],
      confirmedSmsDedupeKeys: [],
      reviews: defaultReviews(),
      storeSettings: { ...DEFAULT_STORE_SETTINGS },
      idempotencyRecords: [],
      refundIdempotencyRecords: [],
      callbackReplayNonces: {},
      revokedAdminJtis: {},
      whatsappSyncLogs: [],
      backups: [],
      adminAccount: null,
      envAdminSecurityState: null,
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
      let parsed: Partial<StoreDatabaseState>;
      try {
        const raw = fs.readFileSync(this.filePath, 'utf8');
        const maybeObj: unknown = JSON.parse(raw);
        if (!maybeObj || typeof maybeObj !== 'object' || Array.isArray(maybeObj)) {
          throw new Error('Root store JSON must be a non-null object.');
        }
        parsed = maybeObj as Partial<StoreDatabaseState>;
      } catch (err) {
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const quarantinePath = `${this.filePath}.corrupt.${ts}.bak`;
        let copiedPath: string | null = null;
        try {
          fs.copyFileSync(this.filePath, quarantinePath);
          try {
            fs.chmodSync(quarantinePath, 0o600);
          } catch {
            // Non-POSIX filesystems may ignore chmod
          }
          copiedPath = quarantinePath;
        } catch {
          copiedPath = null;
        }
        // Structured critical log without exposing raw file contents or customer data
        console.error(
          JSON.stringify({
            level: 'CRITICAL',
            event: 'STORE_CORRUPT_LOAD_ABORTED',
            timestamp: new Date().toISOString(),
            filePath: this.filePath,
            quarantinePath: copiedPath,
            errorName: err instanceof Error ? err.name : 'UnknownError',
            errorMessage: err instanceof Error ? err.message : 'Failed to parse store JSON',
          })
        );
        throw new CorruptStoreError(
          `Corrupt store file detected at ${this.filePath}. Startup aborted to prevent data loss; explicit recovery is required.`,
          this.filePath,
          copiedPath
        );
      }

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
      const parsedSmsLogs = Array.isArray(parsed.smsLogs) ? parsed.smsLogs : [];
      const existingConfirmedKeys = new Set<string>(
        Array.isArray(parsed.confirmedSmsDedupeKeys) ? parsed.confirmedSmsDedupeKeys : []
      );
      for (const entry of parsedSmsLogs) {
        if (entry?.status === 'confirmed' && entry.dedupeKey) {
          existingConfirmedKeys.add(entry.dedupeKey);
        }
      }
      return {
        ...seeded,
        ...parsed,
        products: mergedProducts,
        storeSettings: { ...DEFAULT_STORE_SETTINGS, ...(parsed.storeSettings || {}) },
        smsLogs: parsedSmsLogs,
        confirmedSmsDedupeKeys: Array.from(existingConfirmedKeys),
        refundIdempotencyRecords: Array.isArray(parsed.refundIdempotencyRecords) ? parsed.refundIdempotencyRecords : [],
        callbackReplayNonces:
          parsed.callbackReplayNonces && typeof parsed.callbackReplayNonces === 'object' && !Array.isArray(parsed.callbackReplayNonces)
            ? parsed.callbackReplayNonces
            : {},
        revokedAdminJtis:
          parsed.revokedAdminJtis && typeof parsed.revokedAdminJtis === 'object' && !Array.isArray(parsed.revokedAdminJtis)
            ? parsed.revokedAdminJtis
            : {},
        envAdminSecurityState:
          parsed.envAdminSecurityState && typeof parsed.envAdminSecurityState === 'object'
            ? parsed.envAdminSecurityState
            : null,
        suppliers: parsed.suppliers && parsed.suppliers.length > 0 ? parsed.suppliers : seeded.suppliers,
      };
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
    const serialized = JSON.stringify(nextState, null, 2);
    const fd = fs.openSync(tempPath, 'w', 0o600);
    try {
      fs.writeFileSync(fd, serialized, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempPath, this.filePath);
  }

  public getSnapshot(): StoreDatabaseState {
    return this.state;
  }

  public async flush(): Promise<void> {
    await this.mutationQueue;
  }

  public async withMutation<T>(fn: (state: StoreDatabaseState) => T | Promise<T>): Promise<T> {
    const task = this.mutationQueue.then(async () => {
      // Capture an isolated snapshot so any thrown error or write failure rolls back in-memory state cleanly.
      const rollbackSnapshot = structuredClone(this.state);
      try {
        const result = await fn(this.state);
        // Prune expired revoked JTIs
        const now = Date.now();
        for (const [jti, exp] of Object.entries(this.state.revokedAdminJtis)) {
          if (exp < now) delete this.state.revokedAdminJtis[jti];
        }
        // Prune expired callback replay nonces
        for (const [nonce, expiresAt] of Object.entries(this.state.callbackReplayNonces)) {
          if (expiresAt < now) delete this.state.callbackReplayNonces[nonce];
        }
        // Preserve confirmed SMS dedupe keys independently so log capping never allows duplicate SMS sends.
        if (!Array.isArray(this.state.confirmedSmsDedupeKeys)) {
          this.state.confirmedSmsDedupeKeys = [];
        }
        const confirmedKeys = new Set(this.state.confirmedSmsDedupeKeys);
        for (const entry of this.state.smsLogs) {
          if (entry?.status === 'confirmed' && entry.dedupeKey) {
            confirmedKeys.add(entry.dedupeKey);
          }
        }
        this.state.confirmedSmsDedupeKeys = Array.from(confirmedKeys);

        // Cap verbose operational logs safely without evicting active idempotency records or confirmed dedupe keys.
        if (this.state.stockMovements.length > 2000) {
          this.state.stockMovements = this.state.stockMovements.slice(0, 2000);
        }
        const idempotencyRetentionMs = 30 * 24 * 60 * 60 * 1000;
        const retentionCutoff = now - idempotencyRetentionMs;
        if (this.state.idempotencyRecords.length > 5000) {
          this.state.idempotencyRecords = this.state.idempotencyRecords.filter((rec, idx) => {
            if (idx < 5000) return true;
            const created = Date.parse(rec.createdAt);
            return Number.isFinite(created) && created >= retentionCutoff;
          });
        }
        if (this.state.refundIdempotencyRecords.length > 5000) {
          this.state.refundIdempotencyRecords = this.state.refundIdempotencyRecords.filter((rec, idx) => {
            if (idx < 5000) return true;
            const created = Date.parse(rec.createdAt);
            return Number.isFinite(created) && created >= retentionCutoff;
          });
        }
        if (this.state.smsLogs.length > 1000) {
          this.state.smsLogs = this.state.smsLogs.slice(0, 1000);
        }
        this.writeAtomic(this.state);
        return result;
      } catch (err) {
        this.state = rollbackSnapshot;
        throw err;
      }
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
      schemaVersion: this.state.version,
      store: 'Niaz Cloth House (Est. 1970)',
      state: {
        products: this.state.products,
        orders: this.state.orders,
        stockMovements: this.state.stockMovements,
        suppliers: this.state.suppliers,
        purchaseOrders: this.state.purchaseOrders,
        paymentTransactions: this.state.paymentTransactions,
        refunds: this.state.refunds,
        smsLogs: this.state.smsLogs,
        confirmedSmsDedupeKeys: this.state.confirmedSmsDedupeKeys,
        reviews: this.state.reviews,
        storeSettings: this.state.storeSettings,
        idempotencyRecords: this.state.idempotencyRecords,
        refundIdempotencyRecords: this.state.refundIdempotencyRecords,
        callbackReplayNonces: this.state.callbackReplayNonces,
        revokedAdminJtis: this.state.revokedAdminJtis,
        whatsappSyncLogs: this.state.whatsappSyncLogs,
        adminAccount: this.state.adminAccount,
        envAdminSecurityState: this.state.envAdminSecurityState,
      },
    };
    const serialized = JSON.stringify(payload, null, 2);
    const tempPath = `${fullPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    const fd = fs.openSync(tempPath, 'w', 0o600);
    try {
      fs.writeFileSync(fd, serialized, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempPath, fullPath);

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
    const rollbackBackups = [...this.state.backups];
    try {
      this.state.backups.unshift(meta);
      if (this.state.backups.length > 25) this.state.backups.pop();
      this.writeAtomic(this.state);
    } catch (err) {
      this.state.backups = rollbackBackups;
      throw err;
    }
    return meta;
  }
}
