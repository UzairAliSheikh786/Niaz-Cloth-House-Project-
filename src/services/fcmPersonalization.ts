import { Product } from '../types';

export type NotificationCampaignType = 'new_arrival' | 'seasonal_sale';
export type NotificationPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';
export type NotificationDeliveryChannel = 'fcm_push' | 'foreground_push' | 'in_app_feed';

export interface FabricAlertOption {
  id: string;
  label: string;
  department: 'Men' | 'Women' | 'Both';
  season: 'Summer' | 'Winter' | 'All Season';
}

export const FABRIC_ALERT_OPTIONS: FabricAlertOption[] = [
  { id: 'Boski', label: 'Pure Chinese Boski Silk', department: 'Men', season: 'All Season' },
  { id: 'Wash & Wear', label: 'Executive Wash & Wear', department: 'Men', season: 'All Season' },
  { id: 'Cotton', label: 'Combed Egyptian & Latha Cotton', department: 'Men', season: 'Summer' },
  { id: 'Khaddar', label: 'Kamalia Winter Khaddar', department: 'Both', season: 'Winter' },
  { id: 'Lelan', label: 'Heritage Lelan Suiting', department: 'Men', season: 'Winter' },
  { id: 'Luxury Lawn', label: 'Swiss & Designer 3-Piece Lawn', department: 'Women', season: 'Summer' },
  { id: 'Embroidered Chiffon', label: 'Embroidered Chiffon & Bridal', department: 'Women', season: 'All Season' },
  { id: 'Silk Jacquard', label: 'Festive Silk Jacquard', department: 'Women', season: 'All Season' },
  { id: 'Handwoven Karandi', label: 'Winter Karandi & Marina', department: 'Women', season: 'Winter' },
];

export interface FCMSubscriptionProfile {
  uid: string;
  fcmToken: string;
  permissionStatus: NotificationPermissionState;
  notifyNewArrivals: boolean;
  notifySeasonalSales: boolean;
  preferredGenders: Array<'Men' | 'Women' | 'Unisex'>;
  preferredFabrics: string[];
  preferredSeasons: Array<'Summer' | 'Winter' | 'All Season'>;
  city?: string;
  deviceLabel?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PushCampaignRecord {
  id: string;
  type: NotificationCampaignType;
  title: string;
  body: string;
  seasonTag: string;
  targetGenders: Array<'Men' | 'Women' | 'Unisex'>;
  targetFabrics: string[];
  targetSeasons: Array<'Summer' | 'Winter' | 'All Season'>;
  discountPercent: number;
  productId: string;
  productSlug: string;
  imageUrl: string;
  targetUrl: string;
  matchedRecipientsCount: number;
  fcmTokensTargetedCount: number;
  status: 'scheduled' | 'queued_in_app' | 'dispatched' | 'archived';
  createdByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PatronNotificationRecord {
  id: string;
  userId: string;
  campaignId: string;
  type: NotificationCampaignType;
  title: string;
  body: string;
  matchedReasons: string[];
  targetUrl: string;
  productId: string;
  imageUrl: string;
  discountPercent: number;
  read: boolean;
  deliveredVia: NotificationDeliveryChannel;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export const DEFAULT_FCM_PREFERENCES: Omit<FCMSubscriptionProfile, 'uid'> = {
  fcmToken: '',
  permissionStatus: 'default',
  notifyNewArrivals: true,
  notifySeasonalSales: true,
  preferredGenders: ['Women', 'Men'],
  preferredFabrics: ['Boski', 'Luxury Lawn', 'Embroidered Chiffon', 'Cotton'],
  preferredSeasons: ['Summer', 'Winter', 'All Season'],
};

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(ua);
  const browser = /Edg/i.test(ua)
    ? 'Edge'
    : /Chrome/i.test(ua)
    ? 'Chrome'
    : /Firefox/i.test(ua)
    ? 'Firefox'
    : /Safari/i.test(ua)
    ? 'Safari'
    : 'Browser';
  return `${isMobile ? 'Mobile' : 'Desktop'} · ${browser}`.slice(0, 120);
}

export function formatFirestoreDateLabel(value: unknown): string {
  if (!value) return 'Just now';
  try {
    if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
      return (value as { toDate: () => Date }).toDate().toLocaleString('en-PK', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
    if (typeof value === 'string' || typeof value === 'number') {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleString('en-PK', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    }
  } catch {
    // ignore
  }
  return 'Just now';
}

export interface CampaignMatchResult {
  matches: boolean;
  reasons: string[];
  personalizedTitle: string;
  personalizedBody: string;
}

export function evaluateCampaignMatch(
  campaign: Pick<
    PushCampaignRecord,
    'type' | 'title' | 'body' | 'seasonTag' | 'targetGenders' | 'targetFabrics' | 'targetSeasons' | 'discountPercent'
  >,
  prefs: Pick<
    FCMSubscriptionProfile,
    'notifyNewArrivals' | 'notifySeasonalSales' | 'preferredGenders' | 'preferredFabrics' | 'preferredSeasons'
  >
): CampaignMatchResult {
  if (campaign.type === 'new_arrival' && !prefs.notifyNewArrivals) {
    return {
      matches: false,
      reasons: [],
      personalizedTitle: campaign.title,
      personalizedBody: campaign.body,
    };
  }

  if (campaign.type === 'seasonal_sale' && !prefs.notifySeasonalSales) {
    return {
      matches: false,
      reasons: [],
      personalizedTitle: campaign.title,
      personalizedBody: campaign.body,
    };
  }

  const reasons: string[] = [];

  // Gender match check (if targetGenders specified and patron has preferences)
  const genderMatches =
    campaign.targetGenders.length === 0 ||
    prefs.preferredGenders.length === 0 ||
    campaign.targetGenders.some((g) => g === 'Unisex' || prefs.preferredGenders.includes(g));

  // Season match check
  const seasonMatches =
    campaign.targetSeasons.length === 0 ||
    prefs.preferredSeasons.length === 0 ||
    campaign.targetSeasons.some((s) => s === 'All Season' || prefs.preferredSeasons.includes(s));

  if (!genderMatches || !seasonMatches) {
    return {
      matches: false,
      reasons: [],
      personalizedTitle: campaign.title,
      personalizedBody: campaign.body,
    };
  }

  // Fabric affinity check
  const matchedFabrics = campaign.targetFabrics.filter((tf) =>
    prefs.preferredFabrics.some(
      (pf) =>
        pf.toLowerCase() === tf.toLowerCase() ||
        tf.toLowerCase().includes(pf.toLowerCase()) ||
        pf.toLowerCase().includes(tf.toLowerCase())
    )
  );

  // If campaign targets specific fabrics and patron selected fabrics, require overlap unless patron has all/empty
  if (
    campaign.targetFabrics.length > 0 &&
    prefs.preferredFabrics.length > 0 &&
    matchedFabrics.length === 0
  ) {
    return {
      matches: false,
      reasons: [],
      personalizedTitle: campaign.title,
      personalizedBody: campaign.body,
    };
  }

  reasons.push(
    campaign.type === 'new_arrival' ? 'New Fabric Arrival' : `Seasonal Sale${campaign.discountPercent > 0 ? ` (${campaign.discountPercent}% Off)` : ''}`
  );

  if (matchedFabrics.length > 0) {
    reasons.push(`Fabric: ${matchedFabrics[0]}`);
  }
  const matchedGenders = campaign.targetGenders.filter((g) => prefs.preferredGenders.includes(g));
  if (matchedGenders.length > 0) {
    reasons.push(`${matchedGenders[0]}'s Edit`);
  }
  if (campaign.seasonTag) {
    reasons.push(campaign.seasonTag);
  }

  const personalizedPrefix =
    matchedFabrics.length > 0
      ? `For your ${matchedFabrics[0]} watchlist — `
      : matchedGenders.length > 0
      ? `Curated for your ${matchedGenders[0]}'s wardrobe — `
      : '';

  const personalizedBody =
    personalizedPrefix && !campaign.body.toLowerCase().includes(matchedFabrics[0]?.toLowerCase() || '')
      ? `${personalizedPrefix}${campaign.body}`
      : campaign.body;

  return {
    matches: true,
    reasons: reasons.slice(0, 6),
    personalizedTitle: campaign.title.slice(0, 140),
    personalizedBody: personalizedBody.slice(0, 500),
  };
}

export function buildCampaignPresetFromProduct(
  product: Product,
  mode: NotificationCampaignType
): Omit<
  PushCampaignRecord,
  'id' | 'matchedRecipientsCount' | 'fcmTokensTargetedCount' | 'status' | 'createdByUid' | 'createdAt' | 'updatedAt'
> {
  const hasDiscount = product.originalPrice && product.originalPrice > product.price;
  const discountPercent =
    mode === 'seasonal_sale'
      ? hasDiscount
        ? Math.round(((product.originalPrice! - product.price) / product.originalPrice!) * 100)
        : 15
      : 0;

  const season = product.season || 'All Season';

  if (mode === 'new_arrival') {
    return {
      type: 'new_arrival',
      title: `New Arrival: ${product.title}`.slice(0, 140),
      body: `Fresh ${product.fabric} cut (${product.cutDetails.length}) just arrived in ${product.gender}'s ${product.collection} — ₨ ${product.price.toLocaleString('en-PK')}.`.slice(0, 500),
      seasonTag: `${season} Drop`,
      targetGenders: [product.gender],
      targetFabrics: [product.fabric],
      targetSeasons: [season],
      discountPercent: 0,
      productId: product.id,
      productSlug: product.slug,
      imageUrl: product.primaryImage,
      targetUrl: `/product/${product.slug}`,
    };
  }

  return {
    type: 'seasonal_sale',
    title: `${discountPercent}% Off ${product.fabric}: ${product.title}`.slice(0, 140),
    body: `Limited seasonal offer on ${product.brand || 'Niaz Signature'} ${product.fabric}. Order unstitched cut at ₨ ${product.price.toLocaleString('en-PK')} before stock closes.`.slice(0, 500),
    seasonTag: `${season} Sale`,
    targetGenders: [product.gender],
    targetFabrics: [product.fabric],
    targetSeasons: [season],
    discountPercent,
    productId: product.id,
    productSlug: product.slug,
    imageUrl: product.primaryImage,
    targetUrl: `/product/${product.slug}`,
  };
}

export function buildFcmHttpV1PayloadPreview(
  campaign: PushCampaignRecord,
  sampleTokens: string[]
) {
  return {
    message: {
      notification: {
        title: campaign.title,
        body: campaign.body,
        ...(campaign.imageUrl ? { image: campaign.imageUrl } : {}),
      },
      data: {
        campaignId: campaign.id,
        type: campaign.type,
        url: campaign.targetUrl,
        productId: campaign.productId,
        seasonTag: campaign.seasonTag,
        discountPercent: String(campaign.discountPercent),
      },
      webpush: {
        fcm_options: {
          link: campaign.targetUrl,
        },
      },
      ...(sampleTokens.length > 0
        ? { token: sampleTokens[0] }
        : { topic: campaign.type === 'new_arrival' ? 'nch_new_arrivals' : 'nch_seasonal_sales' }),
    },
    targetedTokenCount: sampleTokens.length,
  };
}
