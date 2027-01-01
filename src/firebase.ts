import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import {
  getMessaging,
  getToken,
  deleteToken,
  onMessage,
  isSupported as isFcmSupported,
  type Messaging,
  type MessagePayload,
} from 'firebase/messaging';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// Force HTTP long-polling in browser environments so WebChannel bypasses stalled
// streaming GET probes behind buffering proxies, VPNs, firewalls, and embedded
// preview iframes. Keep timeoutSeconds at 15s (valid range 5-30s) so idle polls
// cycle cleanly before stricter proxy timeouts without excessive churn.
// Note: experimentalAutoDetectLongPolling is already true by default since Firebase
// JS SDK v9.22.0 and cannot be combined with experimentalForceLongPolling.
const isBrowser = typeof window !== 'undefined';
const isEmbeddedIframe =
  isBrowser &&
  (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

const transportSettings = isBrowser
  ? {
      experimentalForceLongPolling: true,
      experimentalLongPollingOptions: {
        timeoutSeconds: 15,
      },
    }
  : {};

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      ...transportSettings,
      ignoreUndefinedProperties: true,
      localCache: isEmbeddedIframe
        ? memoryLocalCache()
        : persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  try {
    dbInstance = initializeFirestore(
      app,
      {
        ...transportSettings,
        ignoreUndefinedProperties: true,
        localCache: memoryLocalCache(),
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

// CRITICAL: Named Firestore database instance with offline IndexedDB persistence
export const db = dbInstance;

export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

let messagingInstance: Messaging | null = null;
let fcmSwRegistration: ServiceWorkerRegistration | null = null;

export async function isMessagingSupported(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return false;
  try {
    return await isFcmSupported();
  } catch {
    return false;
  }
}

export async function getFirebaseMessaging(): Promise<Messaging | null> {
  const supported = await isMessagingSupported();
  if (!supported) return null;
  if (!messagingInstance) {
    try {
      messagingInstance = getMessaging(app);
    } catch (err) {
      console.warn('[NCH FCM] Unable to initialize Firebase Messaging:', err);
      return null;
    }
  }
  return messagingInstance;
}

export async function registerFcmServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  if (fcmSwRegistration) return fcmSwRegistration;
  try {
    fcmSwRegistration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
      scope: '/firebase-cloud-messaging-push-scope',
    });
    return fcmSwRegistration;
  } catch (err) {
    console.warn('[NCH FCM] Service worker registration note:', err);
    return null;
  }
}

export interface FcmTokenResult {
  token: string | null;
  registration: ServiceWorkerRegistration | null;
  status: 'active' | 'vapid_missing' | 'denied' | 'unsupported' | 'error';
  message?: string;
}

export async function requestFcmDeviceToken(): Promise<FcmTokenResult> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { token: null, registration: null, status: 'unsupported', message: 'Browser does not support notifications.' };
  }

  if (Notification.permission === 'denied') {
    return { token: null, registration: null, status: 'denied', message: 'Notification permission is blocked in browser settings.' };
  }

  const registration = await registerFcmServiceWorker();
  const messaging = await getFirebaseMessaging();
  if (!messaging || !registration) {
    return {
      token: null,
      registration,
      status: 'unsupported',
      message: 'Firebase Cloud Messaging is not supported in this browser context.',
    };
  }

  const vapidKey = (import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim() || undefined;

  try {
    const token = await getToken(messaging, {
      ...(vapidKey ? { vapidKey } : {}),
      serviceWorkerRegistration: registration,
    });
    if (token) {
      return { token, registration, status: 'active' };
    }
    return {
      token: null,
      registration,
      status: 'vapid_missing',
      message: 'Web Push token requires a Firebase Web Push VAPID certificate key (VITE_FIREBASE_VAPID_KEY).',
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    const isVapidIssue =
      msg.toLowerCase().includes('vapid') ||
      msg.toLowerCase().includes('applicationserverkey') ||
      msg.toLowerCase().includes('missing-or-invalid');
    console.warn('[NCH FCM] getToken fallback:', msg);
    return {
      token: null,
      registration,
      status: isVapidIssue ? 'vapid_missing' : 'error',
      message: msg,
    };
  }
}

export async function revokeFcmDeviceToken(): Promise<void> {
  try {
    const messaging = await getFirebaseMessaging();
    if (messaging) {
      await deleteToken(messaging);
    }
  } catch (err) {
    console.warn('[NCH FCM] Token deletion note:', err);
  }
}

export async function subscribeForegroundFcmMessages(
  callback: (payload: MessagePayload) => void
): Promise<() => void> {
  const messaging = await getFirebaseMessaging();
  if (!messaging) return () => {};
  try {
    return onMessage(messaging, callback);
  } catch {
    return () => {};
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection() {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    const msg = error instanceof Error ? error.message : String(error);
    if (
      code === 'unavailable' ||
      msg.includes('the client is offline') ||
      msg.includes('Could not reach Cloud Firestore')
    ) {
      console.warn('Firestore backend temporarily unavailable; using local cache / offline persistence.');
    }
  }
}

if (isBrowser) {
  void testFirestoreConnection();
}
