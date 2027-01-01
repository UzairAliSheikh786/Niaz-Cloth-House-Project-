import type { CartItem } from '../types';

export interface CartVariantKey {
  selectedColor?: string;
  selectedDesign?: string;
}

/**
 * Matches a cart item by product ID and, when a variant descriptor is provided,
 * by exact selected color and selected design.
 */
export function matchesCartVariant(
  item: CartItem,
  productId: string,
  variant?: CartVariantKey
): boolean {
  if (item.product.id !== productId) {
    return false;
  }
  if (variant === undefined) {
    return true;
  }
  return (
    (item.selectedColor ?? '') === (variant.selectedColor ?? '') &&
    (item.selectedDesign ?? '') === (variant.selectedDesign ?? '')
  );
}

/**
 * Returns a new cart array with the matching variant's quantity updated
 * (clamped to available stock), or removes only that variant when quantity <= 0.
 */
export function updateCartItemQuantity(
  cart: CartItem[],
  productId: string,
  quantity: number,
  variant?: CartVariantKey
): CartItem[] {
  if (quantity <= 0) {
    return cart.filter((item) => !matchesCartVariant(item, productId, variant));
  }
  return cart.map((item) => {
    if (!matchesCartVariant(item, productId, variant)) {
      return item;
    }
    const cap = typeof item.product.stockQuantity === 'number' ? item.product.stockQuantity : 25;
    return { ...item, quantity: Math.min(Math.max(1, quantity), Math.max(1, cap)) };
  });
}

/**
 * Returns a new cart array with only the matching variant removed.
 */
export function removeCartItem(
  cart: CartItem[],
  productId: string,
  variant?: CartVariantKey
): CartItem[] {
  return cart.filter((item) => !matchesCartVariant(item, productId, variant));
}
