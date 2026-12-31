import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  db,
  isMessagingSupported,
  registerFcmServiceWorker,
  requestFcmDeviceToken,
  revokeFcmDeviceToken,
  subscribeForegroundFcmMessages,
} from '../firebase';
import { useAuth } from './AuthContext';
import { useShop } from './ShopContext';
import { useNavigation } from './NavigationContext';
import {
  DEFAULT_FCM_PREFERENCES,
  detectDeviceLabel,
  evaluateCampaignMatch,
  type FCMSubscriptionProfile,
  type NotificationPermissionState,
  type PatronNotificationRecord,
  type PushCampaignRecord,
} from '../services/fcmPersonalization';

const LOCAL_PREFS_KEY = 'nch_fcm_preferences_v1';
const LOCAL_ALERTS_KEY = 'nch_patron_alerts_v1';

interface NotificationContextType {
  isSupported: boolean;
  permissionState: NotificationPermissionState;
  fcmToken: string;
  fcmTokenStatus: 'idle' | 'registering' | 'active' | 'vapid_missing' | 'denied' | 'unsupported';
  subscription: FCMSubscriptionProfile;
  notifications: PatronNotificationRecord[];
  unreadCount: number;
  activeForegroundAlert: PatronNotificationRecord | null;
  dismissForegroundAlert: () => void;
  isPushPanelOpen: boolean;
  setIsPushPanelOpen: (open: boolean) => void;
  pushPanelTab: 'alerts' | 'preferences';
  setPushPanelTab: (tab: 'alerts' | 'preferences') => void;
  openPushPanel: (tab?: 'alerts' | 'preferences') => void;
  enablePushNotifications: () => Promise<boolean>;
  disablePushNotifications: () => Promise<void>;
  updatePreferences: (
    partial: Partial<
      Pick<
        FCMSubscriptionProfile,
        'notifyNewArrivals' | 'notifySeasonalSales' | 'preferredGenders' | 'preferredFabrics' | 'preferredSeasons' | 'city'
      >
    >
  ) => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  navigateToNotificationTarget: (targetUrl: string, notificationId?: string) => void;
  sendPreviewPersonalizedAlert: () => Promise<void>;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);

function loadStoredPrefs(): Omit<FCMSubscriptionProfile, 'uid'> {
  try {
    const raw = localStorage.getItem(LOCAL_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_FCM_PREFERENCES,
        ...parsed,
        preferredGenders: Array.isArray(parsed.preferredGenders)
          ? parsed.preferredGenders.slice(0, 3)
          : DEFAULT_FCM_PREFERENCES.preferredGenders,
        preferredFabrics: Array.isArray(parsed.preferredFabrics)
          ? parsed.preferredFabrics.slice(0, 12)
          : DEFAULT_FCM_PREFERENCES.preferredFabrics,
        preferredSeasons: Array.isArray(parsed.preferredSeasons)
          ? parsed.preferredSeasons.slice(0, 3)
          : DEFAULT_FCM_PREFERENCES.preferredSeasons,
      };
    }
  } catch {
    // fallback
  }
  return DEFAULT_FCM_PREFERENCES;
}

function loadStoredAlerts(): PatronNotificationRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_ALERTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // fallback
  }
  return [];
}

function getCurrentPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as NotificationPermissionState;
}

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, userProfile } = useAuth();
  const { products, showToast } = useShop();
  const { navigateTo } = useNavigation();

  const [isSupported, setIsSupported] = useState<boolean>(true);
  const [permissionState, setPermissionState] = useState<NotificationPermissionState>(() =>
    getCurrentPermission()
  );
  const [fcmTokenStatus, setFcmTokenStatus] = useState<
    'idle' | 'registering' | 'active' | 'vapid_missing' | 'denied' | 'unsupported'
  >('idle');
  const [subscription, setSubscription] = useState<FCMSubscriptionProfile>(() => ({
    uid: 'guest',
    ...loadStoredPrefs(),
    permissionStatus: getCurrentPermission(),
  }));

  const [notifications, setNotifications] = useState<PatronNotificationRecord[]>(() =>
    loadStoredAlerts()
  );
  const [activeForegroundAlert, setActiveForegroundAlert] =
    useState<PatronNotificationRecord | null>(null);
  const [isPushPanelOpen, setIsPushPanelOpen] = useState<boolean>(false);
  const [pushPanelTab, setPushPanelTab] = useState<'alerts' | 'preferences'>('alerts');

  const swRegRef = useRef<ServiceWorkerRegistration | null>(null);
  const seenAlertIdsRef = useRef<Set<string>>(new Set(notifications.map((n) => n.id)));
  const initialHydrationDoneRef = useRef<boolean>(false);
  const subscriptionRef = useRef<FCMSubscriptionProfile>(subscription);
  subscriptionRef.current = subscription;
  const notificationsRef = useRef<PatronNotificationRecord[]>(notifications);
  notificationsRef.current = notifications;
  const navigateToTargetRef = useRef<(targetUrl: string, notificationId?: string) => void>(() => {});

  const showDeviceNotification = useCallback(
    async (record: PatronNotificationRecord) => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;

      const options: NotificationOptions = {
        body: record.body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png',
        tag: record.campaignId || record.id,
        data: {
          url: record.targetUrl || '/shop?newArrivalsOnly=true',
          campaignId: record.campaignId,
          productId: record.productId,
          type: record.type,
        },
      };

      try {
        const reg = swRegRef.current || (await registerFcmServiceWorker());
        if (reg && 'showNotification' in reg) {
          swRegRef.current = reg;
          await reg.showNotification(record.title, options);
          return;
        }
      } catch {
        // Fallback to standard Notification API
      }

      try {
        const notif = new Notification(record.title, options);
        notif.onclick = () => {
          window.focus();
          navigateToTargetRef.current(record.targetUrl, record.id);
          notif.close();
        };
      } catch {
        // Ignore browser notification restrictions inside nested frames
      }
    },
    []
  );

  const persistLocalPrefs = useCallback((next: FCMSubscriptionProfile) => {
    try {
      const { uid: _uid, createdAt: _c, updatedAt: _u, ...rest } = next;
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(rest));
    } catch {
      // ignore
    }
  }, []);

  const persistSubscriptionToFirestore = useCallback(
    async (target: FCMSubscriptionProfile) => {
      if (!user || !user.emailVerified) return;
      const subRef = doc(db, 'notificationSubscriptions', user.uid);
      try {
        const existingSnap = await getDoc(subRef);
        const city = (target.city || userProfile?.city || 'Rawalpindi').slice(0, 80);
        const deviceLabel = (target.deviceLabel || detectDeviceLabel()).slice(0, 120);

        if (!existingSnap.exists()) {
          await setDoc(subRef, {
            uid: user.uid,
            fcmToken: target.fcmToken || '',
            permissionStatus: target.permissionStatus,
            notifyNewArrivals: target.notifyNewArrivals,
            notifySeasonalSales: target.notifySeasonalSales,
            preferredGenders: target.preferredGenders.slice(0, 3),
            preferredFabrics: target.preferredFabrics.slice(0, 12),
            preferredSeasons: target.preferredSeasons.slice(0, 3),
            city,
            deviceLabel,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(subRef, {
            fcmToken: target.fcmToken || '',
            permissionStatus: target.permissionStatus,
            notifyNewArrivals: target.notifyNewArrivals,
            notifySeasonalSales: target.notifySeasonalSales,
            preferredGenders: target.preferredGenders.slice(0, 3),
            preferredFabrics: target.preferredFabrics.slice(0, 12),
            preferredSeasons: target.preferredSeasons.slice(0, 3),
            city,
            deviceLabel,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.warn('Notification preference sync note:', err);
      }
    },
    [user, userProfile?.city]
  );

  // Detect FCM capability & register SW silently if permission already granted
  useEffect(() => {
    let active = true;
    let unsubscribeForeground = () => {};

    async function initMessaging() {
      const supported = await isMessagingSupported();
      if (!active) return;
      setIsSupported(supported);
      const currentPerm = getCurrentPermission();
      setPermissionState(currentPerm);

      if (!supported) {
        setFcmTokenStatus('unsupported');
        return;
      }

      if (currentPerm === 'granted') {
        const tokenRes = await requestFcmDeviceToken();
        if (!active) return;
        swRegRef.current = tokenRes.registration;
        if (tokenRes.token) {
          setFcmTokenStatus('active');
          setSubscription((prev) => {
            const next: FCMSubscriptionProfile = {
              ...prev,
              fcmToken: tokenRes.token!,
              permissionStatus: 'granted',
              deviceLabel: detectDeviceLabel(),
            };
            persistLocalPrefs(next);
            return next;
          });
        } else if (tokenRes.status === 'vapid_missing') {
          setFcmTokenStatus('vapid_missing');
        }
      } else if (currentPerm === 'denied') {
        setFcmTokenStatus('denied');
      }

      unsubscribeForeground = await subscribeForegroundFcmMessages((payload) => {
        const title = payload.notification?.title || payload.data?.title || 'Niaz Cloth House';
        const body =
          payload.notification?.body ||
          payload.data?.body ||
          'New fabric arrival or seasonal offer available.';
        const campaignId = payload.data?.campaignId || `fcm-${Date.now()}`;
        const alertItem: PatronNotificationRecord = {
          id: `fcm-${campaignId}`,
          userId: user?.uid || 'guest',
          campaignId,
          type: payload.data?.type === 'seasonal_sale' ? 'seasonal_sale' : 'new_arrival',
          title,
          body,
          matchedReasons: ['Firebase Cloud Messaging Push'],
          targetUrl: payload.data?.url || '/shop?newArrivalsOnly=true',
          productId: payload.data?.productId || '',
          imageUrl: payload.notification?.image || payload.data?.imageUrl || '',
          discountPercent: Number(payload.data?.discountPercent || 0),
          read: false,
          deliveredVia: 'fcm_push',
          createdAt: new Date().toISOString(),
        };
        setNotifications((prev) => {
          if (prev.some((n) => n.id === alertItem.id)) return prev;
          const next = [alertItem, ...prev].slice(0, 30);
          try {
            localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(next));
          } catch {}
          return next;
        });
        setActiveForegroundAlert(alertItem);
      });
    }

    void initMessaging();
    return () => {
      active = false;
      unsubscribeForeground();
    };
  }, [persistLocalPrefs, user?.uid]);

  // Sync verified patron subscription + personal notification inbox from Firestore
  useEffect(() => {
    initialHydrationDoneRef.current = false;

    if (!user) {
      setSubscription((prev) => ({ ...prev, uid: 'guest' }));
      return;
    }

    setSubscription((prev) => ({
      ...prev,
      uid: user.uid,
      city: prev.city || userProfile?.city || 'Rawalpindi',
    }));

    if (!user.emailVerified) {
      return;
    }

    const subRef = doc(db, 'notificationSubscriptions', user.uid);
    const unsubSub = onSnapshot(
      subRef,
      (snap) => {
        if (snap.exists()) {
          const remote = snap.data() as FCMSubscriptionProfile;
          setSubscription((prev) => {
            const merged: FCMSubscriptionProfile = {
              ...prev,
              ...remote,
              uid: user.uid,
              fcmToken: prev.fcmToken || remote.fcmToken || '',
              permissionStatus: getCurrentPermission(),
            };
            persistLocalPrefs(merged);
            return merged;
          });
        } else {
          void persistSubscriptionToFirestore({
            ...subscriptionRef.current,
            uid: user.uid,
            permissionStatus: getCurrentPermission(),
          });
        }
      },
      (err) => {
        console.warn('Notification subscription listener fallback:', err?.message || err);
      }
    );

    const notifQuery = query(
      collection(db, 'users', user.uid, 'notifications'),
      where('userId', '==', user.uid),
      limit(30)
    );

    const unsubNotifs = onSnapshot(
      notifQuery,
      (snapshot) => {
        const list: PatronNotificationRecord[] = [];
        const newlyAdded: PatronNotificationRecord[] = [];

        snapshot.forEach((docSnap) => {
          const item = docSnap.data() as PatronNotificationRecord;
          list.push(item);
        });

        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const item = change.doc.data() as PatronNotificationRecord;
            if (initialHydrationDoneRef.current && !seenAlertIdsRef.current.has(item.id) && !item.read) {
              newlyAdded.push(item);
            }
            seenAlertIdsRef.current.add(item.id);
          }
        });

        list.sort((a, b) => {
          const tA =
            typeof a.createdAt === 'object' && a.createdAt !== null && 'toMillis' in a.createdAt
              ? (a.createdAt as { toMillis: () => number }).toMillis()
              : new Date(String(a.createdAt || 0)).getTime();
          const tB =
            typeof b.createdAt === 'object' && b.createdAt !== null && 'toMillis' in b.createdAt
              ? (b.createdAt as { toMillis: () => number }).toMillis()
              : new Date(String(b.createdAt || 0)).getTime();
          return tB - tA;
        });

        setNotifications(list);
        try {
          localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(list));
        } catch {}

        if (newlyAdded.length > 0) {
          const latest = newlyAdded[0];
          setActiveForegroundAlert(latest);
          void showDeviceNotification(latest);
        }

        initialHydrationDoneRef.current = true;
      },
      (err) => {
        console.warn('User notifications listener fallback:', err?.message || err);
      }
    );

    return () => {
      unsubSub();
      unsubNotifs();
    };
  }, [user, userProfile?.city, persistLocalPrefs, persistSubscriptionToFirestore, showDeviceNotification]);

  // Real-time dispatched campaigns feed for guest shoppers & live personalization sync
  useEffect(() => {
    if (user && user.emailVerified) {
      // Verified users receive personalized subcollection writes directly; also watch dispatched campaigns for guest parity
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return;
    }

    const campaignsQ = query(
      collection(db, 'pushCampaigns'),
      where('status', 'in', ['dispatched', 'queued_in_app']),
      limit(15)
    );

    let cancelled = false;
    void getDocs(campaignsQ)
      .then((snapshot) => {
        if (cancelled) return;
        const matchedItems: PatronNotificationRecord[] = [];
        const newPushes: PatronNotificationRecord[] = [];

        snapshot.forEach((docSnap) => {
          const campaign = docSnap.data() as PushCampaignRecord;
          const match = evaluateCampaignMatch(campaign, subscriptionRef.current);
          if (!match.matches) return;

          const notifId = `notif-${campaign.id}`;
          const alreadyRead = notificationsRef.current.find((n) => n.id === notifId)?.read ?? false;
          const record: PatronNotificationRecord = {
            id: notifId,
            userId: 'guest',
            campaignId: campaign.id,
            type: campaign.type,
            title: match.personalizedTitle,
            body: match.personalizedBody,
            matchedReasons: match.reasons,
            targetUrl: campaign.targetUrl,
            productId: campaign.productId,
            imageUrl: campaign.imageUrl,
            discountPercent: campaign.discountPercent,
            read: alreadyRead,
            deliveredVia: permissionState === 'granted' ? 'foreground_push' : 'in_app_feed',
            createdAt: campaign.createdAt,
          };
          matchedItems.push(record);
          if (!seenAlertIdsRef.current.has(record.id)) {
            newPushes.push(record);
          }
          seenAlertIdsRef.current.add(record.id);
        });

        if (matchedItems.length > 0) {
          setNotifications((prev) => {
            const byId = new Map<string, PatronNotificationRecord>();
            prev.forEach((p) => byId.set(p.id, p));
            matchedItems.forEach((m) => {
              const existing = byId.get(m.id);
              byId.set(m.id, existing ? { ...m, read: existing.read } : m);
            });
            const merged = Array.from(byId.values()).slice(0, 30);
            try {
              localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }

        if (newPushes.length > 0 && seenAlertIdsRef.current.size > newPushes.length) {
          setActiveForegroundAlert(newPushes[0]);
          void showDeviceNotification(newPushes[0]);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.warn('Push campaigns feed fetch fallback:', err?.message || err);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [user, permissionState, showDeviceNotification]);

  const enablePushNotifications = useCallback(async (): Promise<boolean> => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermissionState('unsupported');
      setFcmTokenStatus('unsupported');
      showToast('Push notifications are not supported by this browser.');
      return false;
    }

    setFcmTokenStatus('registering');
    let perm = Notification.permission;
    if (perm === 'default') {
      try {
        perm = await Notification.requestPermission();
      } catch {
        perm = 'denied';
      }
    }

    const mappedPerm = perm as NotificationPermissionState;
    setPermissionState(mappedPerm);

    if (mappedPerm !== 'granted') {
      setFcmTokenStatus('denied');
      const nextSub: FCMSubscriptionProfile = {
        ...subscriptionRef.current,
        permissionStatus: mappedPerm,
      };
      setSubscription(nextSub);
      persistLocalPrefs(nextSub);
      await persistSubscriptionToFirestore(nextSub);
      showToast('Browser notification permission was blocked. In-app alerts remain active.');
      return false;
    }

    const tokenRes = await requestFcmDeviceToken();
    swRegRef.current = tokenRes.registration;

    if (tokenRes.token) {
      setFcmTokenStatus('active');
    } else if (tokenRes.status === 'vapid_missing') {
      setFcmTokenStatus('vapid_missing');
    } else {
      setFcmTokenStatus('idle');
    }

    const nextSub: FCMSubscriptionProfile = {
      ...subscriptionRef.current,
      uid: user?.uid || 'guest',
      fcmToken: tokenRes.token || subscriptionRef.current.fcmToken || '',
      permissionStatus: 'granted',
      deviceLabel: detectDeviceLabel(),
    };
    setSubscription(nextSub);
    persistLocalPrefs(nextSub);
    await persistSubscriptionToFirestore(nextSub);

    const welcomeAlert: PatronNotificationRecord = {
      id: `welcome-${Date.now()}`,
      userId: user?.uid || 'guest',
      campaignId: 'welcome-fcm',
      type: 'new_arrival',
      title: 'Personalized Fabric Alerts Active',
      body: `You will be notified first for ${nextSub.preferredFabrics.slice(0, 2).join(' & ') || 'new unstitched'} drops and seasonal sales.`,
      matchedReasons: ['Push Enabled', ...nextSub.preferredFabrics.slice(0, 2)],
      targetUrl: '/shop?newArrivalsOnly=true',
      productId: '',
      imageUrl: '/images/shahi_hero_banner.jpg',
      discountPercent: 0,
      read: true,
      deliveredVia: tokenRes.token ? 'fcm_push' : 'foreground_push',
      createdAt: new Date().toISOString(),
    };

    void showDeviceNotification(welcomeAlert);
    showToast(
      tokenRes.token
        ? 'Firebase Cloud Messaging connected for personalized fabric alerts!'
        : 'Personalized fabric & sale alerts enabled on this device!'
    );
    return true;
  }, [user?.uid, persistLocalPrefs, persistSubscriptionToFirestore, showDeviceNotification, showToast]);

  const disablePushNotifications = useCallback(async () => {
    await revokeFcmDeviceToken();
    const nextSub: FCMSubscriptionProfile = {
      ...subscriptionRef.current,
      fcmToken: '',
      notifyNewArrivals: false,
      notifySeasonalSales: false,
    };
    setFcmTokenStatus('idle');
    setSubscription(nextSub);
    persistLocalPrefs(nextSub);
    await persistSubscriptionToFirestore(nextSub);
    showToast('Personalized push alerts paused');
  }, [persistLocalPrefs, persistSubscriptionToFirestore, showToast]);

  const updatePreferences = useCallback(
    async (
      partial: Partial<
        Pick<
          FCMSubscriptionProfile,
          'notifyNewArrivals' | 'notifySeasonalSales' | 'preferredGenders' | 'preferredFabrics' | 'preferredSeasons' | 'city'
        >
      >
    ) => {
      const nextSub: FCMSubscriptionProfile = {
        ...subscriptionRef.current,
        ...partial,
        uid: user?.uid || 'guest',
        permissionStatus: getCurrentPermission(),
      };
      setSubscription(nextSub);
      persistLocalPrefs(nextSub);
      await persistSubscriptionToFirestore(nextSub);
      showToast('Fabric alert preferences saved');
    },
    [user?.uid, persistLocalPrefs, persistSubscriptionToFirestore, showToast]
  );

  const markAsRead = useCallback(
    async (notificationId: string) => {
      setNotifications((prev) => {
        const next = prev.map((n) => (n.id === notificationId ? { ...n, read: true } : n));
        try {
          localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });

      if (user && user.emailVerified && !notificationId.startsWith('preview-') && !notificationId.startsWith('fcm-')) {
        try {
          const notifRef = doc(db, 'users', user.uid, 'notifications', notificationId);
          await updateDoc(notifRef, {
            read: true,
            updatedAt: serverTimestamp(),
          });
        } catch {
          // ignore if local-only alert
        }
      }
    },
    [user]
  );

  const markAllAsRead = useCallback(async () => {
    const unread = notifications.filter((n) => !n.read);
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      try {
        localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

    if (user && user.emailVerified) {
      await Promise.all(
        unread
          .filter((n) => !n.id.startsWith('preview-') && !n.id.startsWith('fcm-'))
          .map((n) =>
            updateDoc(doc(db, 'users', user.uid, 'notifications', n.id), {
              read: true,
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
      );
    }
  }, [notifications, user]);

  const navigateToNotificationTarget = useCallback(
    (targetUrl: string, notificationId?: string) => {
      if (notificationId) {
        void markAsRead(notificationId);
      }
      setActiveForegroundAlert(null);
      setIsPushPanelOpen(false);

      if (targetUrl.startsWith('/product/')) {
        const slug = targetUrl.replace('/product/', '').split('?')[0];
        navigateTo('product-detail', { slug });
        return;
      }

      if (targetUrl.includes('saleOnly=true')) {
        navigateTo('shop', { saleOnly: true });
        return;
      }

      if (targetUrl.includes('newArrivalsOnly=true')) {
        navigateTo('shop', { newArrivalsOnly: true });
        return;
      }

      navigateTo('shop');
    },
    [markAsRead, navigateTo]
  );

  navigateToTargetRef.current = navigateToNotificationTarget;

  const sendPreviewPersonalizedAlert = useCallback(async () => {
    const prefs = subscriptionRef.current;
    const preferredFabric = prefs.preferredFabrics[0] || 'Boski';
    const matchingProduct =
      products.find(
        (p) =>
          p.fabric.toLowerCase().includes(preferredFabric.toLowerCase()) ||
          prefs.preferredGenders.includes(p.gender)
      ) || products[0];

    const isSale = prefs.notifySeasonalSales && !prefs.notifyNewArrivals;
    const previewAlert: PatronNotificationRecord = {
      id: `preview-${Date.now()}`,
      userId: user?.uid || 'guest',
      campaignId: 'preview-sample',
      type: isSale ? 'seasonal_sale' : 'new_arrival',
      title: isSale
        ? `Seasonal Privilege: 15% Off ${matchingProduct?.fabric || preferredFabric}`
        : `New Arrival: ${matchingProduct?.title || `Pure ${preferredFabric} Collection`}`,
      body: `Tailored to your ${preferredFabric} preference — ${matchingProduct?.cutDetails.length || 'Unstitched Cut'} now available at Niaz Cloth House.`,
      matchedReasons: [`Fabric: ${preferredFabric}`, isSale ? 'Seasonal Sale Alert' : 'New Arrival Alert'],
      targetUrl: matchingProduct ? `/product/${matchingProduct.slug}` : '/shop?newArrivalsOnly=true',
      productId: matchingProduct?.id || '',
      imageUrl: matchingProduct?.primaryImage || '/images/shahi_hero_banner.jpg',
      discountPercent: isSale ? 15 : 0,
      read: false,
      deliveredVia: permissionState === 'granted' ? 'foreground_push' : 'in_app_feed',
      createdAt: new Date().toISOString(),
    };

    setNotifications((prev) => {
      const next = [previewAlert, ...prev].slice(0, 30);
      try {
        localStorage.setItem(LOCAL_ALERTS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
    setActiveForegroundAlert(previewAlert);
    await showDeviceNotification(previewAlert);
  }, [permissionState, products, showDeviceNotification, user?.uid]);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const openPushPanel = useCallback((tab: 'alerts' | 'preferences' = 'alerts') => {
    setPushPanelTab(tab);
    setIsPushPanelOpen(true);
  }, []);

  const dismissForegroundAlert = useCallback(() => {
    setActiveForegroundAlert(null);
  }, []);

  const value = useMemo<NotificationContextType>(
    () => ({
      isSupported,
      permissionState,
      fcmToken: subscription.fcmToken,
      fcmTokenStatus,
      subscription,
      notifications,
      unreadCount,
      activeForegroundAlert,
      dismissForegroundAlert,
      isPushPanelOpen,
      setIsPushPanelOpen,
      pushPanelTab,
      setPushPanelTab,
      openPushPanel,
      enablePushNotifications,
      disablePushNotifications,
      updatePreferences,
      markAsRead,
      markAllAsRead,
      navigateToNotificationTarget,
      sendPreviewPersonalizedAlert,
    }),
    [
      isSupported,
      permissionState,
      subscription,
      fcmTokenStatus,
      notifications,
      unreadCount,
      activeForegroundAlert,
      dismissForegroundAlert,
      isPushPanelOpen,
      pushPanelTab,
      openPushPanel,
      enablePushNotifications,
      disablePushNotifications,
      updatePreferences,
      markAsRead,
      markAllAsRead,
      navigateToNotificationTarget,
      sendPreviewPersonalizedAlert,
    ]
  );

  return <NotificationContext.Provider value={value}>{children}</NotificationContext.Provider>;
};

export const useNotifications = () => {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within NotificationProvider');
  }
  return ctx;
};
