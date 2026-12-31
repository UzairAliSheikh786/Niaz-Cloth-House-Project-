import crypto from 'crypto';
import type {
  Product,
  PurchaseOrderRecord,
  StockMovementRecord,
  SupplierRecord,
} from '../../src/types.ts';
import { sanitizeString } from '../middleware/security.ts';
import type { PersistentStore } from '../store/persistentStore.ts';

export class InventoryServiceError extends Error {
  public readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function createInventoryService(store: PersistentStore) {
  function queryProducts(params: {
    page?: number;
    limit?: number;
    gender?: string;
    fabric?: string;
    season?: string;
    search?: string;
    sortBy?: string;
    inStockOnly?: boolean;
    includeArchived?: boolean;
  }) {
    const snap = store.getSnapshot();
    const page = Math.max(1, Number(params.page) || 1);
    const limit = Math.min(200, Math.max(1, Number(params.limit) || 24));
    const gender = sanitizeString(params.gender, 40);
    const fabric = sanitizeString(params.fabric, 80);
    const season = sanitizeString(params.season, 40);
    const q = sanitizeString(params.search, 120).toLowerCase();

    const filtered = snap.products.filter((p) => {
      if (!params.includeArchived && p.archived) return false;
      if (params.inStockOnly && (!p.inStock || (p.stockQuantity ?? 0) <= 0)) return false;
      if (gender && gender !== 'All' && p.gender !== gender) return false;
      if (fabric && fabric !== 'All' && p.fabric.toLowerCase() !== fabric.toLowerCase()) return false;
      if (season && season !== 'All' && p.season !== season) return false;
      if (q) {
        const hay = `${p.title} ${p.fabric} ${p.collection} ${p.brand || ''} ${p.sku || ''} ${p.subtitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortBy = params.sortBy || 'featured';
    const sorted = [...filtered].sort((a, b) => {
      if (sortBy === 'price-asc') return a.price - b.price;
      if (sortBy === 'price-desc') return b.price - a.price;
      if (sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      if (sortBy === 'newest') return (b.newArrival ? 1 : 0) - (a.newArrival ? 1 : 0);
      return (b.featured ? 1 : 0) - (a.featured ? 1 : 0);
    });

    const total = sorted.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * limit;
    const items = sorted.slice(start, start + limit);

    return {
      items,
      pagination: {
        page: safePage,
        limit,
        total,
        totalPages,
      },
    };
  }

  async function upsertProduct(raw: Partial<Product>, actor: string): Promise<Product> {
    const id = sanitizeString(raw.id, 128) || `nch-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    const title = sanitizeString(raw.title, 180);
    const price = Number(raw.price);
    if (!title || !Number.isFinite(price) || price <= 0) {
      throw new InventoryServiceError(400, 'Product title and positive price are required.');
    }

    return store.withMutation((state) => {
      const idx = state.products.findIndex((p) => p.id === id);
      const stockQty =
        typeof raw.stockQuantity === 'number' && Number.isFinite(raw.stockQuantity)
          ? Math.max(0, Math.floor(raw.stockQuantity))
          : idx >= 0
            ? state.products[idx].stockQuantity ?? 10
            : 12;

      const primaryImg = sanitizeString(raw.primaryImage, 400);
      if (primaryImg.startsWith('data:image/')) {
        throw new InventoryServiceError(
          400,
          'Inline base64 image payloads are not permitted in catalog records. Upload via /api/admin/upload-image first.'
        );
      }

      if (idx >= 0) {
        const existing = state.products[idx];
        const prevStock = existing.stockQuantity ?? 0;
        const nextFabric = raw.fabric ? sanitizeString(String(raw.fabric), 80) : existing.fabric;
        const allowedGenders = ['Men', 'Women', 'Unisex'] as const;
        const nextGender =
          raw.gender && allowedGenders.includes(raw.gender) ? raw.gender : existing.gender;
        const nextGallery = Array.isArray(raw.galleryImages)
          ? raw.galleryImages
              .filter((g): g is string => typeof g === 'string' && !g.startsWith('data:image/'))
              .map((g) => sanitizeString(g, 400))
              .filter(Boolean)
          : existing.galleryImages;
        const nextProduct: Product = {
          ...existing,
          id,
          sku: raw.sku !== undefined ? sanitizeString(raw.sku, 60) || existing.sku : existing.sku,
          title,
          slug: raw.slug !== undefined ? sanitizeString(raw.slug, 180) || existing.slug : existing.slug,
          subtitle: raw.subtitle !== undefined ? sanitizeString(raw.subtitle, 180) : existing.subtitle,
          gender: nextGender,
          brand: raw.brand !== undefined ? sanitizeString(raw.brand, 80) : existing.brand,
          craftType: raw.craftType !== undefined ? raw.craftType : existing.craftType,
          fabric: nextFabric || existing.fabric,
          collection: raw.collection !== undefined ? sanitizeString(raw.collection, 100) : existing.collection,
          season: raw.season !== undefined ? raw.season : existing.season,
          price: Math.round(price),
          originalPrice:
            raw.originalPrice !== undefined
              ? raw.originalPrice && raw.originalPrice > price
                ? Math.round(raw.originalPrice)
                : undefined
              : existing.originalPrice,
          costPrice:
            raw.costPrice !== undefined && Number.isFinite(raw.costPrice) && raw.costPrice >= 0
              ? Math.round(raw.costPrice)
              : existing.costPrice,
          stockQuantity: stockQty,
          lowStockThreshold:
            raw.lowStockThreshold !== undefined && Number.isFinite(raw.lowStockThreshold)
              ? Math.max(0, Math.floor(raw.lowStockThreshold))
              : existing.lowStockThreshold,
          supplierId: raw.supplierId !== undefined ? sanitizeString(raw.supplierId, 80) : existing.supplierId,
          archived: typeof raw.archived === 'boolean' ? raw.archived : existing.archived,
          inStock: typeof raw.inStock === 'boolean' ? raw.inStock && stockQty > 0 : stockQty > 0,
          featured: typeof raw.featured === 'boolean' ? raw.featured : existing.featured,
          newArrival: typeof raw.newArrival === 'boolean' ? raw.newArrival : existing.newArrival,
          primaryImage: primaryImg || existing.primaryImage,
          galleryImages: nextGallery.length > 0 ? nextGallery : existing.galleryImages,
          description: raw.description !== undefined ? sanitizeString(raw.description, 1200) : existing.description,
          cutDetails: raw.cutDetails && typeof raw.cutDetails === 'object' ? raw.cutDetails : existing.cutDetails,
          weightGrade: raw.weightGrade !== undefined ? sanitizeString(raw.weightGrade, 80) : existing.weightGrade,
          fabricWeight: raw.fabricWeight !== undefined ? sanitizeString(raw.fabricWeight, 80) : existing.fabricWeight,
          fabricWeightCategory:
            raw.fabricWeightCategory !== undefined ? raw.fabricWeightCategory : existing.fabricWeightCategory,
          threadCount: raw.threadCount !== undefined ? sanitizeString(raw.threadCount, 80) : existing.threadCount,
          threadCountCategory:
            raw.threadCountCategory !== undefined ? raw.threadCountCategory : existing.threadCountCategory,
          weaveType: raw.weaveType !== undefined ? sanitizeString(raw.weaveType, 80) : existing.weaveType,
          weaveTypeCategory:
            raw.weaveTypeCategory !== undefined ? raw.weaveTypeCategory : existing.weaveTypeCategory,
          color: raw.color !== undefined ? sanitizeString(raw.color, 60) : existing.color,
          colorHex: raw.colorHex !== undefined ? sanitizeString(raw.colorHex, 20) : existing.colorHex,
          colorOptions: Array.isArray(raw.colorOptions) ? raw.colorOptions : existing.colorOptions,
          designOptions: Array.isArray(raw.designOptions) ? raw.designOptions : existing.designOptions,
          care: raw.care && typeof raw.care === 'object' ? raw.care : existing.care,
          heritageNotes:
            raw.heritageNotes !== undefined ? sanitizeString(raw.heritageNotes, 600) : existing.heritageNotes,
        };
        state.products[idx] = nextProduct;
        if (prevStock !== stockQty) {
          state.stockMovements.unshift({
            id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            timestamp: new Date().toISOString(),
            productId: id,
            sku: nextProduct.sku || id,
            productTitle: nextProduct.title,
            type: 'manual_adjustment',
            delta: stockQty - prevStock,
            previousStock: prevStock,
            newStock: stockQty,
            referenceId: 'PRODUCT-EDIT',
            actor,
            note: 'Updated via product editor',
          });
        }
        return nextProduct;
      }

      const slug =
        sanitizeString(raw.slug, 180) ||
        title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + `-${id.slice(-4)}`;

      const created: Product = {
        id,
        sku: sanitizeString(raw.sku, 60) || `NCH-SKU-${Date.now().toString().slice(-6)}`,
        title,
        slug,
        subtitle: sanitizeString(raw.subtitle || 'Signature Unstitched Pakistani Textile', 180),
        gender: raw.gender === 'Men' || raw.gender === 'Women' || raw.gender === 'Unisex' ? raw.gender : 'Men',
        brand: raw.brand ? sanitizeString(raw.brand, 80) : 'Niaz Cloth House',
        craftType: raw.craftType || 'Plain / Solid',
        fabric: sanitizeString(String(raw.fabric || 'Cotton'), 80) || 'Cotton',
        collection: sanitizeString(raw.collection || 'Heritage Collection', 100),
        season: raw.season || 'All Season',
        price: Math.round(price),
        originalPrice: raw.originalPrice && raw.originalPrice > price ? Math.round(raw.originalPrice) : undefined,
        costPrice: raw.costPrice && raw.costPrice > 0 ? Math.round(raw.costPrice) : Math.round(price * 0.68),
        stockQuantity: stockQty,
        reservedQuantity: 0,
        lowStockThreshold: raw.lowStockThreshold ?? 5,
        supplierId: raw.supplierId,
        archived: false,
        inStock: stockQty > 0,
        featured: Boolean(raw.featured),
        newArrival: Boolean(raw.newArrival),
        rating: 5.0,
        reviewsCount: 0,
        primaryImage: primaryImg || '/images/hero_niaz_luxury_fabric_1791569218384.jpg',
        galleryImages: Array.isArray(raw.galleryImages) && raw.galleryImages.length > 0
          ? raw.galleryImages.filter((g) => !String(g).startsWith('data:image/'))
          : [primaryImg || '/images/hero_niaz_luxury_fabric_1791569218384.jpg'],
        description: sanitizeString(raw.description || title, 1200),
        cutDetails: raw.cutDetails || { length: '4.5 Meters', width: '54 inches (Double Width)' },
        color: sanitizeString(raw.color || 'Natural Ivory', 60),
        colorHex: sanitizeString(raw.colorHex || '#F7F4EE', 20),
        care: raw.care || {
          washing: 'Gentle cold hand wash separately.',
          shrinkage: 'Pre-shrunk mill finished cloth.',
          ironing: 'Medium steam press on reverse.',
          preservation: 'Store folded in breathable muslin wrap.',
        },
        heritageNotes: sanitizeString(raw.heritageNotes || 'Curated by Niaz Cloth House (Est. 1970).', 600),
      };
      state.products.unshift(created);
      state.stockMovements.unshift({
        id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: new Date().toISOString(),
        productId: created.id,
        sku: created.sku || created.id,
        productTitle: created.title,
        type: 'manual_adjustment',
        delta: stockQty,
        previousStock: 0,
        newStock: stockQty,
        referenceId: 'PRODUCT-CREATE',
        actor,
        note: 'Initial stock on SKU creation',
      });
      return created;
    });
  }

  async function adjustStock(input: {
    productId: string;
    delta: number;
    note: string;
    actor: string;
  }): Promise<{ product: Product; movement: StockMovementRecord }> {
    const deltaInt = Math.trunc(Number(input.delta));
    if (!Number.isFinite(deltaInt) || deltaInt === 0) {
      throw new InventoryServiceError(400, 'Non-zero integer stock adjustment delta is required.');
    }
    return store.withMutation((state) => {
      const prod = state.products.find((p) => p.id === input.productId);
      if (!prod) {
        throw new InventoryServiceError(404, 'Product not found.');
      }
      const prev = typeof prod.stockQuantity === 'number' ? prod.stockQuantity : 0;
      const next = prev + deltaInt;
      if (next < 0) {
        throw new InventoryServiceError(400, `Cannot reduce stock below zero (current: ${prev}).`);
      }
      prod.stockQuantity = next;
      prod.inStock = next > 0;
      const movement: StockMovementRecord = {
        id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: new Date().toISOString(),
        productId: prod.id,
        sku: prod.sku || prod.id,
        productTitle: prod.title,
        type: 'manual_adjustment',
        delta: deltaInt,
        previousStock: prev,
        newStock: next,
        referenceId: 'ADMIN-ADJUST',
        actor: input.actor,
        note: sanitizeString(input.note || 'Manual stock reconciliation', 200),
      };
      state.stockMovements.unshift(movement);
      return { product: prod, movement };
    });
  }

  async function addSupplier(raw: Partial<SupplierRecord>): Promise<SupplierRecord> {
    const name = sanitizeString(raw.name, 120);
    const city = sanitizeString(raw.city || 'Faisalabad', 80);
    const phone = sanitizeString(raw.phone, 40);
    if (!name || !phone) {
      throw new InventoryServiceError(400, 'Supplier name and phone are required.');
    }
    const supplier: SupplierRecord = {
      id: sanitizeString(raw.id, 64) || `sup-${Date.now().toString(36)}`,
      name,
      city,
      phone,
      email: raw.email ? sanitizeString(raw.email, 120) : undefined,
      specialtyFabrics: Array.isArray(raw.specialtyFabrics)
        ? raw.specialtyFabrics.map((s) => sanitizeString(s, 40)).filter(Boolean)
        : ['Cotton'],
      leadTimeDays: Math.max(1, Math.min(90, Number(raw.leadTimeDays) || 7)),
      status: 'Active',
    };
    await store.withMutation((state) => {
      state.suppliers.unshift(supplier);
    });
    return supplier;
  }

  async function createPurchaseOrder(input: {
    supplierId: string;
    items: { productId: string; quantity: number; unitCost: number }[];
    notes?: string;
  }): Promise<PurchaseOrderRecord> {
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new InventoryServiceError(400, 'Purchase order requires at least one product line.');
    }
    return store.withMutation((state) => {
      const supplier = state.suppliers.find((s) => s.id === input.supplierId);
      if (!supplier) {
        throw new InventoryServiceError(404, 'Supplier not found.');
      }
      const resolvedItems: PurchaseOrderRecord['items'] = [];
      let totalCost = 0;

      for (const line of input.items) {
        const prod = state.products.find((p) => p.id === line.productId);
        if (!prod) {
          throw new InventoryServiceError(404, `Product '${line.productId}' not found.`);
        }
        const qty = Math.max(1, Math.floor(Number(line.quantity) || 0));
        const unitCost = Math.max(1, Math.round(Number(line.unitCost) || prod.costPrice || prod.price * 0.68));
        totalCost += qty * unitCost;
        resolvedItems.push({
          productId: prod.id,
          title: prod.title,
          sku: prod.sku || prod.id,
          quantity: qty,
          unitCost,
        });
      }

      const po: PurchaseOrderRecord = {
        id: `PO-${Date.now().toString().slice(-6)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: resolvedItems,
        totalCost,
        status: 'Ordered',
        createdAt: new Date().toISOString(),
        notes: input.notes ? sanitizeString(input.notes, 240) : undefined,
      };
      state.purchaseOrders.unshift(po);
      return po;
    });
  }

  async function receivePurchaseOrder(poId: string, actor: string): Promise<PurchaseOrderRecord> {
    return store.withMutation((state) => {
      const po = state.purchaseOrders.find((p) => p.id === poId);
      if (!po) {
        throw new InventoryServiceError(404, 'Purchase order not found.');
      }
      if (po.status === 'Received') {
        throw new InventoryServiceError(409, 'Purchase order has already been received.');
      }
      if (po.status === 'Cancelled') {
        throw new InventoryServiceError(400, 'Cannot receive a cancelled purchase order.');
      }
      const nowIso = new Date().toISOString();
      po.status = 'Received';
      po.receivedAt = nowIso;

      for (const line of po.items) {
        const prod = state.products.find((p) => p.id === line.productId);
        if (!prod) continue;
        const prev = prod.stockQuantity ?? 0;
        const next = prev + line.quantity;
        prod.stockQuantity = next;
        prod.inStock = next > 0;
        prod.costPrice = line.unitCost;
        state.stockMovements.unshift({
          id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          timestamp: nowIso,
          productId: prod.id,
          sku: prod.sku || prod.id,
          productTitle: prod.title,
          type: 'purchase_restock',
          delta: line.quantity,
          previousStock: prev,
          newStock: next,
          referenceId: po.id,
          actor,
          note: `Received from ${po.supplierName}`,
        });
      }
      return po;
    });
  }

  function exportInventoryCsv(): string {
    const header = ['id', 'sku', 'title', 'gender', 'fabric', 'price_pkr', 'cost_pkr', 'stock_quantity', 'low_stock_threshold', 'in_stock'];
    const rows = store.getSnapshot().products.map((p) =>
      [
        p.id,
        p.sku || '',
        `"${String(p.title).replace(/"/g, '""')}"`,
        p.gender,
        p.fabric,
        p.price,
        p.costPrice ?? Math.round(p.price * 0.68),
        p.stockQuantity ?? 0,
        p.lowStockThreshold ?? 5,
        p.inStock ? 'true' : 'false',
      ].join(',')
    );
    return `\uFEFF${[header.join(','), ...rows].join('\n')}`;
  }

  async function importStockCsvUpdates(csvText: string, actor: string): Promise<{ updatedCount: number }> {
    const lines = String(csvText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      throw new InventoryServiceError(400, 'CSV must include a header row and at least one product row.');
    }

    let updatedCount = 0;
    await store.withMutation((state) => {
      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
        const idOrSku = cols[0];
        const nextPrice = Number(cols[1]);
        const nextStock = Number(cols[2]);
        const prod = state.products.find((p) => p.id === idOrSku || p.sku === idOrSku);
        if (!prod) continue;
        if (Number.isFinite(nextPrice) && nextPrice > 0) {
          prod.price = Math.round(nextPrice);
        }
        if (Number.isInteger(nextStock) && nextStock >= 0) {
          const prev = prod.stockQuantity ?? 0;
          if (prev !== nextStock) {
            prod.stockQuantity = nextStock;
            prod.inStock = nextStock > 0;
            state.stockMovements.unshift({
              id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              timestamp: new Date().toISOString(),
              productId: prod.id,
              sku: prod.sku || prod.id,
              productTitle: prod.title,
              type: 'manual_adjustment',
              delta: nextStock - prev,
              previousStock: prev,
              newStock: nextStock,
              referenceId: 'BULK-CSV-IMPORT',
              actor,
              note: 'Bulk CSV import stock/price update',
            });
          }
        }
        updatedCount++;
      }
    });
    return { updatedCount };
  }

  async function setProductArchived(
    productId: string,
    archived: boolean,
    actor: string
  ): Promise<Product> {
    return store.withMutation((state) => {
      const prod = state.products.find((p) => p.id === productId);
      if (!prod) {
        throw new InventoryServiceError(404, 'Product not found.');
      }
      prod.archived = Boolean(archived);
      state.stockMovements.unshift({
        id: `mov-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: new Date().toISOString(),
        productId: prod.id,
        sku: prod.sku || prod.id,
        productTitle: prod.title,
        type: 'manual_adjustment',
        delta: 0,
        previousStock: prod.stockQuantity ?? 0,
        newStock: prod.stockQuantity ?? 0,
        referenceId: archived ? 'PRODUCT-ARCHIVE' : 'PRODUCT-RESTORE',
        actor,
        note: archived ? 'Product archived from storefront' : 'Product restored to storefront',
      });
      return prod;
    });
  }

  return {
    queryProducts,
    upsertProduct,
    setProductArchived,
    adjustStock,
    addSupplier,
    createPurchaseOrder,
    receivePurchaseOrder,
    exportInventoryCsv,
    importStockCsvUpdates,
  };
}
