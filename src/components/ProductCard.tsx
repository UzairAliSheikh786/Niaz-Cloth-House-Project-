import React, { useState, memo } from 'react';
import { Heart, Eye, Check } from 'lucide-react';
import { ProductCardItem } from '../types';
import { useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { OptimizedImage } from './OptimizedImage';

interface ProductCardProps {
  product: ProductCardItem;
  onQuickView?: (product: ProductCardItem) => void;
  priority?: boolean;
}

const ProductCardComponent: React.FC<ProductCardProps> = ({
  product,
  onQuickView,
  priority = false,
}) => {
  const { addToCart, wishlist, toggleWishlist, formatPrice } = useShop();
  const { navigateTo } = useNavigation();

  const fallbackImage = '/images/hero_niaz_luxury_fabric_1791569218384.jpg';
  const [addedFeedback, setAddedFeedback] = useState(false);

  const isFavorite = wishlist.includes(product.id);
  const productUrl = `/product/${product.slug}`;
  const stockQty = product.stockQuantity ?? (product.inStock ? 25 : 0);
  const isOutOfStock = !product.inStock || stockQty <= 0;
  const isLowStock = !isOutOfStock && stockQty <= 3;

  const handleCardClick = (e?: React.MouseEvent) => {
    if (e) e.preventDefault();
    navigateTo('product-detail', { id: product.id, slug: product.slug });
  };

  const handleAddToCart = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (isOutOfStock) return;
    addToCart(product, 1);
    setAddedFeedback(true);
    setTimeout(() => setAddedFeedback(false), 1400);
  };

  return (
    <article className="group flex flex-col w-full min-w-0 max-w-full overflow-hidden h-full select-none bg-[#0E0E13] border border-white/10 hover:border-[#D4AF37] transition-all duration-200 hover:-translate-y-0.5 rounded-xs shadow-[0_6px_22px_rgba(0,0,0,0.45)]">
      {/* 1. 3:4 Portrait Image Container */}
      <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#14141A] border-b border-white/10">
        <a
          href={productUrl}
          onClick={handleCardClick}
          className="block w-full h-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
          aria-label={`View ${product.title}`}
        >
          <OptimizedImage
            src={product.primaryImage || fallbackImage}
            alt={`${product.title} - ${product.fabric} at Niaz Cloth House`}
            width={400}
            height={533}
            maxWidth={640}
            sizes="(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 280px"
            priority={priority}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            fallbackSrc={fallbackImage}
            className="h-full w-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-105"
          />
        </a>

        {/* Stock & Sale Status Tag (Top Left) */}
        {(isOutOfStock || isLowStock) && (
          <span
            className={`absolute top-2.5 left-2.5 z-10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              isOutOfStock
                ? 'bg-[#060608]/90 text-[#F7F4EE] border border-white/15'
                : 'bg-amber-600/95 text-white'
            }`}
          >
            {isOutOfStock ? 'Sold Out' : `Only ${stockQty} Left`}
          </span>
        )}

        {/* Quick Actions (Top Right) */}
        <div className="absolute top-2.5 right-2.5 z-10 flex flex-col gap-1.5 opacity-95 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity duration-200">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleWishlist(product.id);
            }}
            className={`p-2 rounded-full backdrop-blur-md transition-colors shadow-xs ${
              isFavorite
                ? 'bg-[#D4AF37] text-[#060608]'
                : 'bg-[#0B0B0F]/85 text-[#F7F4EE] hover:text-[#D4AF37] border border-white/15'
            }`}
            aria-label={isFavorite ? 'Remove from wishlist' : 'Add to wishlist'}
          >
            <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-current' : ''}`} />
          </button>

          {onQuickView && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onQuickView(product);
              }}
              className="p-2 rounded-full bg-[#0B0B0F]/85 backdrop-blur-md text-[#F7F4EE] hover:text-[#D4AF37] border border-white/15 shadow-xs transition-colors"
              aria-label={`Quick view ${product.title}`}
              title="Quick View"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* 2. Product Info & Action */}
      <div className="p-3 sm:p-3.5 flex flex-col flex-grow justify-between text-left min-w-0 w-full">
        <div className="min-w-0 w-full">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#D4AF37] mb-1 truncate">
            {product.brand || product.fabric}
          </p>
          <h3 className="text-[13px] sm:text-[14px] font-medium text-[#F7F4EE] group-hover:text-[#D4AF37] line-clamp-2 break-words leading-snug min-h-[2.4em] transition-colors min-w-0">
            <a
              href={productUrl}
              onClick={handleCardClick}
              title={product.title}
              className="block w-full min-w-0 break-words"
            >
              {product.title}
            </a>
          </h3>

          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 min-w-0">
            <span className="text-xs sm:text-[13px] font-bold text-[#F7F4EE] tabular-nums break-words">
              {formatPrice(product.price)}
            </span>
            {product.originalPrice && product.originalPrice > product.price && (
              <span className="text-[11px] text-[#F7F4EE]/45 line-through tabular-nums break-words">
                {formatPrice(product.originalPrice)}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={isOutOfStock}
          onClick={handleAddToCart}
          className={`mt-3 w-full min-w-0 max-w-full py-2 px-2.5 sm:px-4 text-[11px] sm:text-xs font-semibold tracking-wide transition-all duration-200 rounded-xs border flex items-center justify-center gap-1.5 text-center leading-tight break-words min-h-[38px] ${
            isOutOfStock
              ? 'bg-[#14141A] border-white/10 text-[#F7F4EE]/35 cursor-not-allowed'
              : addedFeedback
              ? 'bg-[#D4AF37] border-[#D4AF37] text-[#060608]'
              : 'bg-[#14141A] border-[#D4AF37]/40 hover:bg-[#D4AF37] hover:border-[#D4AF37] text-[#F7F4EE] hover:text-[#060608]'
          }`}
        >
          {isOutOfStock ? (
            <span>Out of Stock</span>
          ) : addedFeedback ? (
            <>
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span className="min-w-0 break-words">Added to Bag</span>
            </>
          ) : (
            <span className="min-w-0 break-words">Add to Bag</span>
          )}
        </button>
      </div>
    </article>
  );
};

export const ProductCard = memo(ProductCardComponent);
