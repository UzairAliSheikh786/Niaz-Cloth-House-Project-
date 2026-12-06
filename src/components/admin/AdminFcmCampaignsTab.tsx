import React, { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Check,
  Copy,
  Send,
  ShieldCheck,
  Sparkles,
  Tag,
  Users,
  Code2,
  Smartphone,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../firebase';
import { useAuth } from '../../context/AuthContext';
import { useShop } from '../../context/ShopContext';
import { Product } from '../../types';
import {
  buildCampaignPresetFromProduct,
  buildFcmHttpV1PayloadPreview,
  evaluateCampaignMatch,
  FABRIC_ALERT_OPTIONS,
  formatFirestoreDateLabel,
  type FCMSubscriptionProfile,
  type NotificationCampaignType,
  type PushCampaignRecord,
} from '../../services/fcmPersonalization';

interface AdminFcmCampaignsTabProps {
  presetProduct?: Product | null;
  presetMode?: NotificationCampaignType;
  onClearPreset?: () => void;
}

export const AdminFcmCampaignsTab: React.FC<AdminFcmCampaignsTabProps> = ({
  presetProduct,
  presetMode,
  onClearPreset,
}) => {
  const { user, isAdmin, signInWithGoogle } = useAuth();
  const { products, showToast } = useShop();

  const [subscribers, setSubscribers] = useState<FCMSubscriptionProfile[]>([]);
  const [campaigns, setCampaigns] = useState<PushCampaignRecord[]>([]);
  const [isDispatching, setIsDispatching] = useState(false);
  const [copiedPayloadId, setCopiedPayloadId] = useState<string | null>(null);
  const [expandedPayloadId, setExpandedPayloadId] = useState<string | null>(null);

  // Composer State
  const [campaignType, setCampaignType] = useState<NotificationCampaignType>(
    presetMode || 'new_arrival'
  );
  const [selectedProductId, setSelectedProductId] = useState<string>(
    presetProduct?.id || ''
  );
  const [title, setTitle] = useState<string>(
    'New Arrival: 6-Pound Pure Chinese Boski Silk'
  );
  const [body, setBody] = useState<string>(
    'Authentic ivory-cream Chinese Boski silk 4.5m unstitched cuts have arrived at Paris Bazaar. Reserve before allocation closes.'
  );
  const [seasonTag, setSeasonTag] = useState<string>('All Season Release');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [targetGenders, setTargetGenders] = useState<Array<'Men' | 'Women' | 'Unisex'>>([
    'Men',
  ]);
  const [targetFabrics, setTargetFabrics] = useState<string[]>(['Boski']);
  const [targetSeasons, setTargetSeasons] = useState<
    Array<'Summer' | 'Winter' | 'All Season'>
  >(['All Season']);
  const [imageUrl, setImageUrl] = useState<string>(
    '/images/product_mens_pure_boski_1791569243386.jpg'
  );
  const [targetUrl, setTargetUrl] = useState<string>('/shop?newArrivalsOnly=true');

  // Apply preset if triggered from Inventory or Pricing tabs
  useEffect(() => {
    if (!presetProduct) return;
    const mode = presetMode || 'new_arrival';
    const preset = buildCampaignPresetFromProduct(presetProduct, mode);
    setCampaignType(preset.type);
    setSelectedProductId(presetProduct.id);
    setTitle(preset.title);
    setBody(preset.body);
    setSeasonTag(preset.seasonTag);
    setDiscountPercent(preset.discountPercent);
    setTargetGenders(preset.targetGenders);
    setTargetFabrics(preset.targetFabrics);
    setTargetSeasons(preset.targetSeasons);
    setImageUrl(preset.imageUrl);
    setTargetUrl(preset.targetUrl);
  }, [presetProduct, presetMode]);

  // Listen to subscribers (verified Firebase Admin only) & campaigns
  useEffect(() => {
    const campQ = query(collection(db, 'pushCampaigns'), limit(25));
    const unsubCampaigns = onSnapshot(
      campQ,
      (snap) => {
        const list: PushCampaignRecord[] = [];
        snap.forEach((d) => list.push(d.data() as PushCampaignRecord));
        list.sort((a, b) => {
          const tA =
            typeof a.createdAt === 'object' && a.createdAt !== null && 'toMillis' in a.createdAt
              ? (a.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          const tB =
            typeof b.createdAt === 'object' && b.createdAt !== null && 'toMillis' in b.createdAt
              ? (b.createdAt as { toMillis: () => number }).toMillis()
              : 0;
          return tB - tA;
        });
        setCampaigns(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'pushCampaigns');
      }
    );

    if (!isAdmin || !user?.emailVerified) {
      return () => unsubCampaigns();
    }

    const subQ = query(collection(db, 'notificationSubscriptions'), limit(200));
    const unsubSubs = onSnapshot(
      subQ,
      (snap) => {
        const list: FCMSubscriptionProfile[] = [];
        snap.forEach((d) => list.push(d.data() as FCMSubscriptionProfile));
        setSubscribers(list);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'notificationSubscriptions');
      }
    );

    return () => {
      unsubCampaigns();
      unsubSubs();
    };
  }, [isAdmin, user?.emailVerified]);

  const handleProductPick = (prodId: string) => {
    setSelectedProductId(prodId);
    const prod = products.find((p) => p.id === prodId);
    if (!prod) return;
    const preset = buildCampaignPresetFromProduct(prod, campaignType);
    setTitle(preset.title);
    setBody(preset.body);
    setSeasonTag(preset.seasonTag);
    setDiscountPercent(preset.discountPercent);
    setTargetGenders(preset.targetGenders);
    setTargetFabrics(preset.targetFabrics);
    setTargetSeasons(preset.targetSeasons);
    setImageUrl(preset.imageUrl);
    setTargetUrl(preset.targetUrl);
  };

  const handleCampaignTypeSwitch = (mode: NotificationCampaignType) => {
    setCampaignType(mode);
    if (selectedProductId) {
      const prod = products.find((p) => p.id === selectedProductId);
      if (prod) {
        const preset = buildCampaignPresetFromProduct(prod, mode);
        setTitle(preset.title);
        setBody(preset.body);
        setSeasonTag(preset.seasonTag);
        setDiscountPercent(preset.discountPercent);
        setTargetUrl(preset.targetUrl);
        return;
      }
    }
    if (mode === 'seasonal_sale') {
      setTitle('Seasonal Archive Sale · Up to 25% Off Signature Cuts');
      setBody(
        'Limited seasonal markdowns across Summer Lawn, Embroidered Chiffon & Winter Khaddar unstitched suits.'
      );
      setSeasonTag('Seasonal Sale 2026');
      setDiscountPercent(25);
      setTargetUrl('/shop?saleOnly=true');
    } else {
      setTitle('New Arrival: Fresh Unstitched Collection');
      setBody(
        'Newly milled Pakistani unstitched fabrics and pure Chinese Boski silk are now live at Niaz Cloth House.'
      );
      setSeasonTag('New Arrivals');
      setDiscountPercent(0);
      setTargetUrl('/shop?newArrivalsOnly=true');
    }
  };

  const toggleGender = (g: 'Men' | 'Women') => {
    setTargetGenders((prev) =>
      prev.includes(g) ? prev.filter((item) => item !== g) : [...prev, g]
    );
  };

  const toggleSeason = (s: 'Summer' | 'Winter' | 'All Season') => {
    setTargetSeasons((prev) =>
      prev.includes(s) ? prev.filter((item) => item !== s) : [...prev, s]
    );
  };

  const toggleFabric = (f: string) => {
    setTargetFabrics((prev) =>
      prev.includes(f) ? prev.filter((item) => item !== f) : [...prev, f]
    );
  };

  const matchedAudience = useMemo(() => {
    return subscribers
      .map((sub) => ({
        sub,
        match: evaluateCampaignMatch(
          {
            type: campaignType,
            title,
            body,
            seasonTag,
            targetGenders,
            targetFabrics,
            targetSeasons,
            discountPercent,
          },
          sub
        ),
      }))
      .filter((entry) => entry.match.matches);
  }, [
    subscribers,
    campaignType,
    title,
    body,
    seasonTag,
    targetGenders,
    targetFabrics,
    targetSeasons,
    discountPercent,
  ]);

  const activeTokenSubscribersCount = useMemo(
    () => subscribers.filter((s) => Boolean(s.fcmToken)).length,
    [subscribers]
  );

  const matchedTokenCount = useMemo(
    () => matchedAudience.filter((m) => Boolean(m.sub.fcmToken)).length,
    [matchedAudience]
  );

  const handleDispatchCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !user || !user.emailVerified) {
      showToast('Connect your verified Admin Google account to dispatch FCM campaigns.');
      return;
    }

    const cleanTitle = title.trim().slice(0, 140);
    const cleanBody = body.trim().slice(0, 500);
    if (!cleanTitle || !cleanBody) {
      showToast('Campaign title and notification message are required.');
      return;
    }

    setIsDispatching(true);
    const campaignId = `camp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const selectedProduct = products.find((p) => p.id === selectedProductId);

    const campaignPayload = {
      id: campaignId,
      type: campaignType,
      title: cleanTitle,
      body: cleanBody,
      seasonTag: seasonTag.trim().slice(0, 60) || 'Signature Release',
      targetGenders: targetGenders.slice(0, 3),
      targetFabrics: targetFabrics.slice(0, 12),
      targetSeasons: targetSeasons.slice(0, 3),
      discountPercent: Math.max(0, Math.min(90, Number(discountPercent) || 0)),
      productId: selectedProduct?.id || '',
      productSlug: selectedProduct?.slug || '',
      imageUrl: (imageUrl.trim() || '/images/shahi_hero_banner.jpg').slice(0, 400),
      targetUrl: (targetUrl.trim() || '/shop?newArrivalsOnly=true').slice(0, 256),
      matchedRecipientsCount: matchedAudience.length,
      fcmTokensTargetedCount: matchedTokenCount,
      status: 'dispatched' as const,
      createdByUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(doc(db, 'pushCampaigns', campaignId), campaignPayload);

      // Fan out personalized notifications to matched opted-in subscribers
      const notifId = `notif-${campaignId}`;
      await Promise.all(
        matchedAudience.map(async ({ sub, match }) => {
          try {
            await setDoc(doc(db, 'users', sub.uid, 'notifications', notifId), {
              id: notifId,
              userId: sub.uid,
              campaignId,
              type: campaignType,
              title: match.personalizedTitle,
              body: match.personalizedBody,
              matchedReasons: match.reasons,
              targetUrl: campaignPayload.targetUrl,
              productId: campaignPayload.productId,
              imageUrl: campaignPayload.imageUrl,
              discountPercent: campaignPayload.discountPercent,
              read: false,
              deliveredVia: sub.fcmToken ? 'fcm_push' : 'in_app_feed',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (err) {
            handleFirestoreError(
              err,
              OperationType.CREATE,
              `users/${sub.uid}/notifications/${notifId}`
            );
          }
        })
      );

      showToast(
        `Personalized campaign dispatched to ${matchedAudience.length} matched patron(s)!`
      );
      onClearPreset?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `pushCampaigns/${campaignId}`);
      showToast('Failed to dispatch campaign. Verify admin permissions.');
    } finally {
      setIsDispatching(false);
    }
  };

  const handleCopyPayload = (camp: PushCampaignRecord) => {
    const tokens = subscribers
      .filter((s) => Boolean(s.fcmToken))
      .map((s) => s.fcmToken);
    const preview = buildFcmHttpV1PayloadPreview(camp, tokens);
    void navigator.clipboard?.writeText(JSON.stringify(preview, null, 2));
    setCopiedPayloadId(camp.id);
    setTimeout(() => setCopiedPayloadId(null), 2500);
  };

  return (
    <div className="space-y-6 text-[#1C1917]">
      {/* Firebase Admin Auth Notice if only staff password session active */}
      {(!isAdmin || !user?.emailVerified) && (
        <div className="p-4 bg-[#FAF7F2] border-l-4 border-[#D4AF37] border-y border-r border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 text-xs">
            <strong className="font-bold uppercase tracking-wider text-[#1C1917] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#B48A1E]" />
              <span>Connect Verified Firebase Admin Session</span>
            </strong>
            <p className="text-neutral-600">
              Firestore rules require your verified admin Google account ({' '}
              <code className="font-mono text-[11px] bg-black/5 px-1">
                uzairaliuzairali640@gmail.com
              </code>
              ) to read subscriber FCM tokens and dispatch personalized push campaigns.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            className="px-4 py-2 bg-[#1C1917] hover:bg-black text-[#D4AF37] text-xs font-bold uppercase tracking-wider shrink-0"
          >
            Connect Admin Google Account
          </button>
        </div>
      )}

      {/* Audience Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E8F0] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-neutral-500 uppercase tracking-wider font-semibold">
            <span>Opted-In Patrons</span>
            <Users className="w-4 h-4 text-[#0284C7]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#1C1917] tabular-nums">
            {subscribers.length}
          </p>
          <p className="text-[11px] text-neutral-500">Saved fabric preference profiles</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-neutral-500 uppercase tracking-wider font-semibold">
            <span>Active FCM Tokens</span>
            <Smartphone className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#1C1917] tabular-nums">
            {activeTokenSubscribersCount}
          </p>
          <p className="text-[11px] text-neutral-500">Web Push registered browsers</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-neutral-500 uppercase tracking-wider font-semibold">
            <span>New Arrival Opt-Ins</span>
            <Sparkles className="w-4 h-4 text-[#B48A1E]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#1C1917] tabular-nums">
            {subscribers.filter((s) => s.notifyNewArrivals).length}
          </p>
          <p className="text-[11px] text-neutral-500">Subscribed to fresh fabric drops</p>
        </div>

        <div className="bg-white border border-[#E2E8F0] p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-neutral-500 uppercase tracking-wider font-semibold">
            <span>Seasonal Sale Opt-Ins</span>
            <Tag className="w-4 h-4 text-[#8C4830]" />
          </div>
          <p className="text-2xl font-serif font-bold text-[#1C1917] tabular-nums">
            {subscribers.filter((s) => s.notifySeasonalSales).length}
          </p>
          <p className="text-[11px] text-neutral-500">Subscribed to Eid &amp; Winter sales</p>
        </div>
      </div>

      {/* Main Composer + Live Preview Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleDispatchCampaign}
          className="lg:col-span-7 bg-white border border-[#E2E8F0] p-5 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
            <div>
              <h3 className="font-serif text-lg font-bold text-[#1C1917]">
                Personalized FCM Campaign Composer
              </h3>
              <p className="text-xs text-neutral-500">
                Target patrons automatically by fabric weave, department, and season.
              </p>
            </div>
            <div className="flex border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => handleCampaignTypeSwitch('new_arrival')}
                className={`px-3 py-1.5 transition-colors ${
                  campaignType === 'new_arrival'
                    ? 'bg-[#1C1917] text-[#D4AF37]'
                    : 'text-neutral-600 hover:text-black'
                }`}
              >
                New Arrival
              </button>
              <button
                type="button"
                onClick={() => handleCampaignTypeSwitch('seasonal_sale')}
                className={`px-3 py-1.5 transition-colors ${
                  campaignType === 'seasonal_sale'
                    ? 'bg-[#8C4830] text-white'
                    : 'text-neutral-600 hover:text-black'
                }`}
              >
                Seasonal Sale
              </button>
            </div>
          </div>

          {/* Product Quick-Link Selector */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
              Link Catalog Fabric (Optional Quick-Fill)
            </label>
            <select
              value={selectedProductId}
              onChange={(e) => handleProductPick(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#E2E8F0] bg-[#F8FAFC] focus:outline-none focus:border-[#0284C7]"
            >
              <option value="">-- Custom Seasonal / Collection Campaign --</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title} ({p.gender} · {p.fabric} · ₨ {p.price.toLocaleString('en-PK')})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                Notification Headline
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-[#E2E8F0] bg-[#F8FAFC] focus:outline-none focus:border-[#0284C7]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                  Season Tag
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={seasonTag}
                  onChange={(e) => setSeasonTag(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-[#E2E8F0] bg-[#F8FAFC] focus:outline-none focus:border-[#0284C7]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                  Discount %
                </label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={discountPercent}
                  onChange={(e) => setDiscountPercent(Number(e.target.value))}
                  disabled={campaignType !== 'seasonal_sale'}
                  className="w-full px-3 py-2 text-xs border border-[#E2E8F0] bg-[#F8FAFC] focus:outline-none focus:border-[#0284C7] disabled:opacity-50"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
              Push Notification Message
            </label>
            <textarea
              rows={3}
              required
              maxLength={500}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-[#E2E8F0] bg-[#F8FAFC] focus:outline-none focus:border-[#0284C7]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                Deep-Link Destination URL
              </label>
              <input
                type="text"
                required
                value={targetUrl}
                onChange={(e) => setTargetUrl(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#E2E8F0] bg-[#F8FAFC] focus:outline-none focus:border-[#0284C7]"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-neutral-600">
                Thumbnail Image Path
              </label>
              <input
                type="text"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-[#E2E8F0] bg-[#F8FAFC] focus:outline-none focus:border-[#0284C7]"
              />
            </div>
          </div>

          {/* Personalization Segment Filters */}
          <div className="p-4 bg-[#F8FAFC] border border-[#E2E8F0] space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#1C1917]">
                Target Audience Segmentation
              </span>
              <span className="text-xs font-semibold text-[#0284C7] tabular-nums">
                Matches {matchedAudience.length} patron(s) · {matchedTokenCount} FCM token(s)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                  Departments
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(['Women', 'Men'] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => toggleGender(g)}
                      className={`px-2.5 py-1 text-xs border transition-colors ${
                        targetGenders.includes(g)
                          ? 'bg-[#1C1917] text-[#D4AF37] border-[#1C1917]'
                          : 'bg-white text-neutral-600 border-[#E2E8F0]'
                      }`}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                  Seasons
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {(['Summer', 'Winter', 'All Season'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => toggleSeason(s)}
                      className={`px-2.5 py-1 text-xs border transition-colors ${
                        targetSeasons.includes(s)
                          ? 'bg-[#1C1917] text-[#D4AF37] border-[#1C1917]'
                          : 'bg-white text-neutral-600 border-[#E2E8F0]'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500">
                Fabric Weaves (Leave empty to notify all selected departments)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {FABRIC_ALERT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => toggleFabric(opt.id)}
                    className={`px-2.5 py-1 text-[11px] border transition-colors ${
                      targetFabrics.includes(opt.id)
                        ? 'bg-[#8C4830] text-white border-[#8C4830]'
                        : 'bg-white text-neutral-600 border-[#E2E8F0]'
                    }`}
                  >
                    {opt.id}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isDispatching || !isAdmin || !user?.emailVerified}
            className="w-full py-3 px-4 bg-[#1C1917] hover:bg-black text-[#D4AF37] text-xs font-bold uppercase tracking-[0.16em] flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
          >
            <Send className="w-4 h-4" />
            <span>
              {isDispatching
                ? 'Dispatching Personalized Push...'
                : `Dispatch Personalized Push (${matchedAudience.length} Patrons)`}
            </span>
          </button>
        </form>

        {/* Live Push Notification Preview & Campaign History */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-[#0B0B0E] border border-[#C5A059]/30 p-5 text-[#F7F4EE] space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
                Device Push Preview
              </span>
              <BellRing className="w-4 h-4 text-[#D4AF37]" />
            </div>

            <div className="p-3.5 bg-[#15151C] border border-white/10 flex items-start gap-3 shadow-xl">
              <img
                src={imageUrl || '/pwa-192x192.png'}
                alt=""
                onError={(e) => {
                  (e.target as HTMLImageElement).src = '/pwa-192x192.png';
                }}
                className="w-12 h-14 object-cover border border-[#C5A059]/30 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2 text-[10px] text-[#F7F4EE]/55">
                  <span className="font-semibold text-[#D4AF37] uppercase tracking-wider">
                    Niaz Cloth House · Now
                  </span>
                  <span>{seasonTag}</span>
                </div>
                <p className="font-serif text-sm text-[#F7F4EE] font-medium mt-0.5 leading-snug">
                  {title || 'Notification Title'}
                </p>
                <p className="text-xs text-[#F7F4EE]/75 mt-1 leading-relaxed">
                  {targetFabrics[0]
                    ? `For your ${targetFabrics[0]} watchlist — ${body}`
                    : body}
                </p>
              </div>
            </div>

            <div className="text-[11px] text-[#F7F4EE]/60 flex flex-wrap gap-2">
              <span className="px-2 py-0.5 border border-[#C5A059]/30 text-[#E8D5A7]">
                Target: {targetGenders.join(', ') || 'All Departments'}
              </span>
              <span className="px-2 py-0.5 border border-[#C5A059]/30 text-[#E8D5A7]">
                Route: {targetUrl}
              </span>
            </div>
          </div>

          {/* Dispatched Campaign History */}
          <div className="bg-white border border-[#E2E8F0] p-5 space-y-3">
            <h4 className="font-serif text-base font-bold text-[#1C1917]">
              Recent Push Campaigns ({campaigns.length})
            </h4>

            {campaigns.length === 0 ? (
              <p className="text-xs text-neutral-500 py-6 text-center border border-dashed border-[#E2E8F0]">
                No FCM campaigns dispatched yet. Compose your first New Arrival or Seasonal Sale alert.
              </p>
            ) : (
              <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                {campaigns.map((camp) => (
                  <div key={camp.id} className="p-3 border border-[#E2E8F0] bg-[#F8FAFC] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          camp.type === 'seasonal_sale'
                            ? 'bg-[#8C4830] text-white'
                            : 'bg-[#1C1917] text-[#D4AF37]'
                        }`}
                      >
                        {camp.type === 'seasonal_sale'
                          ? `Sale${camp.discountPercent > 0 ? ` ${camp.discountPercent}%` : ''}`
                          : 'New Arrival'}
                      </span>
                      <span className="text-[10px] text-neutral-500">
                        {formatFirestoreDateLabel(camp.createdAt)}
                      </span>
                    </div>

                    <p className="text-xs font-bold text-[#1C1917]">{camp.title}</p>
                    <p className="text-[11px] text-neutral-600 line-clamp-2">{camp.body}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10px] text-neutral-500">
                      <span>
                        Matched: <strong>{camp.matchedRecipientsCount}</strong> · FCM Tokens:{' '}
                        <strong>{camp.fcmTokensTargetedCount}</strong>
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedPayloadId((prev) => (prev === camp.id ? null : camp.id))
                          }
                          className="text-[#0284C7] hover:underline inline-flex items-center gap-1 font-semibold"
                        >
                          <Code2 className="w-3 h-3" />
                          <span>FCM Payload</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyPayload(camp)}
                          className="text-[#1C1917] hover:text-[#0284C7] inline-flex items-center gap-1 font-semibold"
                        >
                          {copiedPayloadId === camp.id ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-600" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {expandedPayloadId === camp.id && (
                      <pre className="p-2.5 bg-[#0B0B0E] text-[#E8D5A7] text-[10px] font-mono overflow-x-auto border border-[#C5A059]/30">
                        {JSON.stringify(
                          buildFcmHttpV1PayloadPreview(
                            camp,
                            subscribers
                              .filter((s) => Boolean(s.fcmToken))
                              .map((s) => s.fcmToken)
                          ),
                          null,
                          2
                        )}
                      </pre>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
