import { registerSW } from 'virtual:pwa-register';

export interface AppUpdateState {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  isUpdating: boolean;
  offlineReady: boolean;
  dismissedForSession: boolean;
  lastCheckedAt: string | null;
}

export interface UpdateSafetyContext {
  isCheckoutOpen: boolean;
  isCartOpen: boolean;
  isAuthModalOpen: boolean;
  isAdminPage: boolean;
}

type StateListener = (state: AppUpdateState) => void;

const STALE_MANUAL_CACHES = [
  'nch-offline-app-v1',
  'nch-product-images',
  'nch-store-metadata',
  'nch-exchange-rate',
];

const RELOAD_GUARD_KEY = 'nch_sw_reload_guard_v1';
const CHECK_THROTTLE_MS = 45_000;
const PERIODIC_POLL_MS = 10 * 60 * 1000;
const COLD_LAUNCH_AUTO_WINDOW_MS = 8_000;

export function getCurrentBuildVersion(): string {
  try {
    return typeof __NCH_BUILD_VERSION__ === 'string' && __NCH_BUILD_VERSION__
      ? __NCH_BUILD_VERSION__
      : 'dev-local';
  } catch {
    return 'dev-local';
  }
}

export function getCurrentBuildTime(): string {
  try {
    return typeof __NCH_BUILD_TIME__ === 'string' && __NCH_BUILD_TIME__
      ? __NCH_BUILD_TIME__
      : '';
  } catch {
    return '';
  }
}

class AppUpdaterManager {
  private state: AppUpdateState = {
    currentVersion: getCurrentBuildVersion(),
    latestVersion: null,
    updateAvailable: false,
    isUpdating: false,
    offlineReady: false,
    dismissedForSession: false,
    lastCheckedAt: null,
  };

  private listeners = new Set<StateListener>();
  private safetyContext: UpdateSafetyContext = {
    isCheckoutOpen: false,
    isCartOpen: false,
    isAuthModalOpen: false,
    isAdminPage: false,
  };
  private updateSwFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
  private swRegistration: ServiceWorkerRegistration | null = null;
  private initialized = false;
  private initTimestamp = Date.now();
  private lastCheckTimestamp = 0;
  private reloading = false;

  public getState(): AppUpdateState {
    return this.state;
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public setSafetyContext(ctx: UpdateSafetyContext): void {
    this.safetyContext = ctx;
  }

  public dismissForSession(): void {
    this.patchState({ dismissedForSession: true });
  }

  private patchState(partial: Partial<AppUpdateState>): void {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn(this.state));
  }

  /**
   * Determines if an automatic background refresh can run without interrupting customer checkout,
   * form typing, authentication, or admin editing.
   */
  public isSafeToAutoRefresh(): boolean {
    if (typeof document === 'undefined') return false;
    if (
      this.safetyContext.isCheckoutOpen ||
      this.safetyContext.isCartOpen ||
      this.safetyContext.isAuthModalOpen ||
      this.safetyContext.isAdminPage
    ) {
      return false;
    }

    const active = document.activeElement as HTMLElement | null;
    if (
      active &&
      (active.tagName === 'INPUT' ||
        active.tagName === 'TEXTAREA' ||
        active.tagName === 'SELECT' ||
        active.isContentEditable)
    ) {
      return false;
    }

    // Auto-apply silently on cold launch (returning PWA opening with a newer release already deployed)
    const elapsedSinceLaunch = Date.now() - this.initTimestamp;
    return elapsedSinceLaunch <= COLD_LAUNCH_AUTO_WINDOW_MS;
  }

  /**
   * Removes legacy static asset caches without touching customer sessions, Firebase Auth,
   * Firestore IndexedDB cache, cart IndexedDB, or localStorage preferences.
   */
  public async purgeOutdatedShellCachesOnly(): Promise<void> {
    if (typeof window === 'undefined' || !('caches' in window)) return;
    try {
      const keys = await window.caches.keys();
      await Promise.all(
        keys
          .filter((k) => STALE_MANUAL_CACHES.includes(k))
          .map((k) => window.caches.delete(k))
      );
    } catch {
      // Ignore CacheStorage restrictions
    }
  }

  private safeReloadOnce(targetVersion?: string | null): void {
    if (typeof window === 'undefined' || this.reloading) return;
    const versionStamp = targetVersion || this.state.latestVersion || 'next';
    try {
      const lastGuard = sessionStorage.getItem(RELOAD_GUARD_KEY);
      if (lastGuard) {
        const parsed = JSON.parse(lastGuard) as { version?: string; at?: number };
        if (parsed.version === versionStamp && Date.now() - (parsed.at || 0) < 15_000) {
          return;
        }
      }
      sessionStorage.setItem(
        RELOAD_GUARD_KEY,
        JSON.stringify({ version: versionStamp, at: Date.now() })
      );
    } catch {
      // Ignore sessionStorage restrictions
    }

    this.reloading = true;
    window.location.reload();
  }

  public async applyPendingUpdate(): Promise<void> {
    if (this.state.isUpdating) return;
    this.patchState({ isUpdating: true });

    try {
      await this.purgeOutdatedShellCachesOnly();
      if (this.updateSwFn) {
        await this.updateSwFn(true);
        // Safety fallback in case controllerchange doesn't fire within 1.5s
        window.setTimeout(() => {
          this.safeReloadOnce(this.state.latestVersion);
        }, 1500);
        return;
      }
      this.safeReloadOnce(this.state.latestVersion);
    } catch {
      this.safeReloadOnce(this.state.latestVersion);
    }
  }

  public async checkForUpdates(force = false): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return false;

    const now = Date.now();
    if (!force && now - this.lastCheckTimestamp < CHECK_THROTTLE_MS) {
      return this.state.updateAvailable;
    }
    this.lastCheckTimestamp = now;

    // 1. Ask Service Worker registration to check sw.js byte-for-byte on origin
    if (this.swRegistration) {
      try {
        await this.swRegistration.update();
      } catch {
        // Offline or SW update check throttled
      }
    }

    // 2. Compare running bundle version against server /api/version (no-store)
    try {
      const res = await fetch('/api/version', {
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
      });
      if (!res.ok) return this.state.updateAvailable;

      const data = (await res.json()) as {
        version?: string;
        environment?: string;
      };
      const serverVersion = typeof data.version === 'string' ? data.version.trim() : '';
      const currentVersion = this.state.currentVersion;

      this.patchState({
        lastCheckedAt: new Date().toISOString(),
        ...(serverVersion ? { latestVersion: serverVersion } : {}),
      });

      // Only trigger version mismatch update when running production/built releases
      // (dev-local vs dev-bootVersion shouldn't loop during local Vite middleware dev)
      const isBothBuiltReleases =
        currentVersion.startsWith('nch-') && serverVersion.startsWith('nch-');

      if (isBothBuiltReleases && serverVersion !== currentVersion) {
        await this.purgeOutdatedShellCachesOnly();
        if (this.swRegistration) {
          try {
            await this.swRegistration.update();
          } catch {
            // ignore
          }
        }
        this.patchState({
          updateAvailable: true,
          dismissedForSession: false,
        });

        if (this.isSafeToAutoRefresh()) {
          await this.applyPendingUpdate();
        }
        return true;
      }
    } catch {
      // Network unreachable
    }

    return this.state.updateAvailable;
  }

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    this.initTimestamp = Date.now();

    void this.purgeOutdatedShellCachesOnly();

    // Never register or auto-reload a service worker in Vite dev/preview mode:
    // dev-sw.js triggers controllerchange reloads ~4-5s after boot, aborting in-flight
    // Firestore Listen/channel XHRs with [code=unavailable].
    if (import.meta.env.DEV) {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => {
            regs.forEach((reg) => {
              const scriptUrl =
                reg.active?.scriptURL || reg.waiting?.scriptURL || reg.installing?.scriptURL || '';
              if (scriptUrl.includes('dev-sw.js')) {
                void reg.unregister();
              }
            });
          })
          .catch(() => {});
      }
      return;
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        // Reload cleanly once a newly activated root SW takes control (never triggered by FCM scoped SW)
        if (this.state.isUpdating || this.state.updateAvailable) {
          this.safeReloadOnce(this.state.latestVersion);
        }
      });
    }

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh: () => {
        this.patchState({
          updateAvailable: true,
          dismissedForSession: false,
        });
        if (this.isSafeToAutoRefresh()) {
          void this.applyPendingUpdate();
        }
      },
      onOfflineReady: () => {
        this.patchState({ offlineReady: true });
      },
      onRegisteredSW: (_swUrl, registration) => {
        if (!registration) return;
        this.swRegistration = registration;

        // Check immediately if an installed PWA was launched from home screen
        window.setTimeout(() => {
          void this.checkForUpdates(true);
        }, 1200);
      },
    });

    this.updateSwFn = updateSW;

    // Re-check whenever user brings installed app / browser tab back into focus
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.checkForUpdates(false);
      }
    });

    window.addEventListener('online', () => {
      void this.checkForUpdates(true);
    });

    // Periodic background check for long-running PWA sessions
    window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void this.checkForUpdates(false);
      }
    }, PERIODIC_POLL_MS);
  }
}

export const appUpdater = new AppUpdaterManager();

export function initAppUpdater(): void {
  appUpdater.init();
}
