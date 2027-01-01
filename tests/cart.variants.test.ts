import { describe, expect, it } from 'vitest';
import type { CartItem, Product } from '../src/types';
import {
  matchesCartVariant,
  removeCartItem,
  updateCartItemQuantity,
} from '../src/utils/cartVariants';

const makeProduct = (id: string, stockQuantity = 10): Product => ({
  id,
  slug: id,
  title: `Test Suit ${id}`,
  subtitle: 'Unstitched Cotton',
  gender: 'Men',
  fabric: 'Cotton',
  collection: 'Summer',
  season: 'Summer',
  price: 5000,
  color: 'Ivory',
  description: 'Test description',
  cutDetails: { length: '4.5m', width: '54in', pieces: '1 Piece' },
  careInstructions: 'Gentle wash',
  inStock: true,
  stockQuantity,
  featured: false,
  newArrival: false,
  rating: 4.8,
  reviewsCount: 5,
  primaryImage: '/images/test.jpg',
  galleryImages: ['/images/test.jpg'],
});

const createMultiVariantCart = (): CartItem[] => {
  const suitA = makeProduct('nch-001', 5);
  const suitB = makeProduct('nch-002', 8);
  return [
    {
      product: suitA,
      quantity: 2,
      selectedColor: 'Ivory',
      selectedDesign: 'Standard Cut',
    },
    {
      product: suitA,
      quantity: 1,
      selectedColor: 'Navy',
      selectedDesign: 'Standard Cut',
    },
    {
      product: suitA,
      quantity: 3,
      selectedColor: 'Ivory',
      selectedDesign: 'Embroidered Cuff',
    },
    {
      product: suitB,
      quantity: 1,
      selectedColor: 'Ivory',
      selectedDesign: 'Standard Cut',
    },
  ];
};

describe('P0 #3 — Cart Variant Targeting', () => {
  it('matches exact (productId, selectedColor, selectedDesign) tuples', () => {
    const [ivoryStd, navyStd, ivoryEmb] = createMultiVariantCart();
    expect(
      matchesCartVariant(ivoryStd, 'nch-001', {
        selectedColor: 'Ivory',
        selectedDesign: 'Standard Cut',
      })
    ).toBe(true);
    expect(
      matchesCartVariant(navyStd, 'nch-001', {
        selectedColor: 'Ivory',
        selectedDesign: 'Standard Cut',
      })
    ).toBe(false);
    expect(
      matchesCartVariant(ivoryEmb, 'nch-001', {
        selectedColor: 'Ivory',
        selectedDesign: 'Standard Cut',
      })
    ).toBe(false);
  });

  it('updates quantity for only the targeted color and design variant', () => {
    const cart = createMultiVariantCart();
    const updated = updateCartItemQuantity(cart, 'nch-001', 4, {
      selectedColor: 'Ivory',
      selectedDesign: 'Standard Cut',
    });

    expect(updated).toHaveLength(4);
    expect(updated[0].quantity).toBe(4);
    expect(updated[1].quantity).toBe(1);
    expect(updated[2].quantity).toBe(3);
    expect(updated[3].quantity).toBe(1);
    // Original array remains immutable
    expect(cart[0].quantity).toBe(2);
  });

  it('clamps updated quantity to product stockQuantity for only the targeted variant', () => {
    const cart = createMultiVariantCart();
    const updated = updateCartItemQuantity(cart, 'nch-001', 99, {
      selectedColor: 'Navy',
      selectedDesign: 'Standard Cut',
    });

    expect(updated[0].quantity).toBe(2);
    expect(updated[1].quantity).toBe(5);
    expect(updated[2].quantity).toBe(3);
  });

  it('removes only the targeted variant when quantity drops to 0 or below', () => {
    const cart = createMultiVariantCart();
    const updated = updateCartItemQuantity(cart, 'nch-001', 0, {
      selectedColor: 'Ivory',
      selectedDesign: 'Embroidered Cuff',
    });

    expect(updated).toHaveLength(3);
    expect(
      updated.find(
        (i) => i.product.id === 'nch-001' && i.selectedColor === 'Ivory' && i.selectedDesign === 'Standard Cut'
      )?.quantity
    ).toBe(2);
    expect(
      updated.find(
        (i) => i.product.id === 'nch-001' && i.selectedColor === 'Navy' && i.selectedDesign === 'Standard Cut'
      )?.quantity
    ).toBe(1);
    expect(
      updated.find(
        (i) => i.product.id === 'nch-001' && i.selectedColor === 'Ivory' && i.selectedDesign === 'Embroidered Cuff'
      )
    ).toBeUndefined();
  });

  it('removes only the targeted variant when calling removeCartItem', () => {
    const cart = createMultiVariantCart();
    const updated = removeCartItem(cart, 'nch-001', {
      selectedColor: 'Navy',
      selectedDesign: 'Standard Cut',
    });

    expect(updated).toHaveLength(3);
    expect(updated.map((i) => `${i.product.id}:${i.selectedColor}:${i.selectedDesign}`)).toEqual([
      'nch-001:Ivory:Standard Cut',
      'nch-001:Ivory:Embroidered Cuff',
      'nch-002:Ivory:Standard Cut',
    ]);
  });

  it('distinguishes undefined/empty variant fields from populated variant fields', () => {
    const suit = makeProduct('nch-003', 10);
    const cart: CartItem[] = [
      { product: suit, quantity: 1, selectedColor: undefined, selectedDesign: undefined },
      { product: suit, quantity: 2, selectedColor: 'Emerald', selectedDesign: 'Standard Cut' },
    ];
    const updated = removeCartItem(cart, 'nch-003', {
      selectedColor: undefined,
      selectedDesign: undefined,
    });
    expect(updated).toHaveLength(1);
    expect(updated[0].selectedColor).toBe('Emerald');
    expect(updated[0].quantity).toBe(2);
  });

  it('preserves productId-only removal fallback when variant descriptor is omitted', () => {
    const cart = createMultiVariantCart();
    const updated = removeCartItem(cart, 'nch-001');
    expect(updated).toHaveLength(1);
    expect(updated[0].product.id).toBe('nch-002');
  });
});
