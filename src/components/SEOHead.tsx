import React, { useEffect } from 'react';
import { useNavigation } from '../context/NavigationContext';
import { useShop } from '../context/ShopContext';
import {
  STATIC_ROUTE_SEO,
  getProductSEOMetadata,
  generateProductJSONLD,
  generateBreadcrumbsJSONLD,
  BASE_SITE_URL,
} from '../utils/seoData';

export const SEOHead: React.FC = () => {
  const { currentPage, productId } = useNavigation();
  const { products } = useShop();

  useEffect(() => {
    let metadata;
    let productJSONLD: Record<string, any> | null = null;

    if (currentPage === 'product-detail') {
      const product = products.find((p) => p.id === productId || p.slug === productId) || products[0];
      if (product) {
        metadata = getProductSEOMetadata(product);
        productJSONLD = generateProductJSONLD(product);
      } else {
        metadata = STATIC_ROUTE_SEO.shop;
      }
    } else {
      metadata = STATIC_ROUTE_SEO[currentPage] || STATIC_ROUTE_SEO.home;
    }

    document.title = metadata.title;

    const setMetaTag = (attribute: string, key: string, content: string) => {
      let meta = document.querySelector(`meta[${attribute}="${key}"]`);
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute(attribute, key);
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', content);
    };

    const setLinkTag = (rel: string, href: string) => {
      let link = document.querySelector(`link[rel="${rel}"]`);
      if (!link) {
        link = document.createElement('link');
        link.setAttribute('rel', rel);
        document.head.appendChild(link);
      }
      link.setAttribute('href', href);
    };

    setMetaTag('name', 'description', metadata.description);

    const hostname = typeof window !== 'undefined' ? window.location.hostname : '';
    const isProductionHost =
      hostname === 'niazcloth.ai.studio' ||
      hostname === 'www.niazcloth.ai.studio' ||
      hostname === 'niazclothhouse.com' ||
      hostname === 'www.niazclothhouse.com' ||
      hostname.endsWith('.run.app');

    const effectiveRobots = isProductionHost ? metadata.robots : 'noindex, nofollow';
    setMetaTag('name', 'robots', effectiveRobots);

    const originBase =
      typeof window !== 'undefined' && isProductionHost ? window.location.origin : BASE_SITE_URL;
    const canonicalFullUrl = `${originBase}${metadata.canonicalPath}`;
    setLinkTag('canonical', canonicalFullUrl);

    if (currentPage === 'product-detail') {
      const product = products.find((p) => p.id === productId || p.slug === productId) || products[0];
      if (product) {
        productJSONLD = generateProductJSONLD(product, originBase);
      }
    }

    setMetaTag('property', 'og:title', metadata.title);
    setMetaTag('property', 'og:description', metadata.description);
    setMetaTag('property', 'og:type', metadata.ogType);
    setMetaTag('property', 'og:url', canonicalFullUrl);
    setMetaTag(
      'property',
      'og:image',
      metadata.ogImage.startsWith('http') ? metadata.ogImage : `${originBase}${metadata.ogImage}`
    );

    setMetaTag('name', 'twitter:title', metadata.title);
    setMetaTag('name', 'twitter:description', metadata.description);
    setMetaTag(
      'name',
      'twitter:image',
      metadata.ogImage.startsWith('http') ? metadata.ogImage : `${originBase}${metadata.ogImage}`
    );

    const existingProductScript = document.getElementById('product-schema-jsonld');
    if (productJSONLD) {
      if (!existingProductScript) {
        const script = document.createElement('script');
        script.id = 'product-schema-jsonld';
        script.type = 'application/ld+json';
        script.textContent = JSON.stringify(productJSONLD);
        document.head.appendChild(script);
      } else {
        existingProductScript.textContent = JSON.stringify(productJSONLD);
      }
    } else if (existingProductScript) {
      existingProductScript.remove();
    }

    const breadcrumbPayload = generateBreadcrumbsJSONLD(metadata.breadcrumbs, originBase);
    let breadcrumbScript = document.getElementById('breadcrumb-schema-jsonld');
    if (!breadcrumbScript) {
      breadcrumbScript = document.createElement('script');
      breadcrumbScript.id = 'breadcrumb-schema-jsonld';
      breadcrumbScript.setAttribute('type', 'application/ld+json');
      document.head.appendChild(breadcrumbScript);
    }
    breadcrumbScript.textContent = JSON.stringify(breadcrumbPayload);
  }, [currentPage, productId, products]);

  return null;
};
