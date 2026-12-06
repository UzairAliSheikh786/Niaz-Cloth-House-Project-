import React from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  ExternalLink,
  MailCheck,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import { useAuth } from '../context/AuthContext';
import {
  FABRIC_ALERT_OPTIONS,
  formatFirestoreDateLabel,
} from '../services/fcmPersonalization';

export const PushNotificationPanel: React.FC = () => {
  const {
    isSupported,
    permissionState,
    fcmToken,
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
    enablePushNotifications,
    disablePushNotifications,
    updatePreferences,
    markAllAsRead,
    navigateToNotificationTarget,
    sendPreviewPersonalizedAlert,
  } = useNotifications();

  const { user, openAuthModal, resendVerificationEmail } = useAuth();
  const [verificationSent, setVerificationSent] = React.useState(false);

  const toggleGender = (gender: 'Men' | 'Women') => {
    const current = subscription.preferredGenders;
    const exists = current.includes(gender);
    const next = exists ? current.filter((g) => g !== gender) : [...current, gender];
    void updatePreferences({ preferredGenders: next });
  };

  const toggleSeason = (season: 'Summer' | 'Winter' | 'All Season') => {
    const current = subscription.preferredSeasons;
    const exists = current.includes(season);
    const next = exists ? current.filter((s) => s !== season) : [...current, season];
    void updatePreferences({ preferredSeasons: next });
  };

  const toggleFabric = (fabricId: string) => {
    const current = subscription.preferredFabrics;
    const exists = current.includes(fabricId);
    const next = exists ? current.filter((f) => f !== fabricId) : [...current, fabricId];
    void updatePreferences({ preferredFabrics: next });
  };

  const handleResendVerification = async () => {
    try {
      await resendVerificationEmail();
      setVerificationSent(true);
    } catch {
      // handled gracefully
    }
  };

  return (
    <>
      {/* Live Foreground Push Notification Toast Banner */}
      {activeForegroundAlert && !isPushPanelOpen && (
        <div
          role="region"
          aria-label="Live personalized fabric notification"
          className="fixed top-20 right-3 sm:right-6 z-50 w-[calc(100vw-1.5rem)] max-w-sm bg-[#0B0B0F] border border-[#D4AF37]/60 shadow-[0_20px_50px_rgba(0,0,0,0.75)] text-[#F7F4EE] p-4 animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div className="flex items-start gap-3">
            {activeForegroundAlert.imageUrl ? (
              <img
                src={activeForegroundAlert.imageUrl}
                alt=""
                className="w-12 h-14 object-cover border border-[#C5A059]/30 shrink-0 bg-[#14141A]"
              />
            ) : (
              <div className="w-10 h-10 bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4 text-[#D4AF37]" />
              </div>
            )}

            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
                  {activeForegroundAlert.type === 'seasonal_sale'
                    ? 'Seasonal Sale Alert'
                    : 'New Fabric Arrival'}
                </span>
                <button
                  type="button"
                  onClick={dismissForegroundAlert}
                  className="p-0.5 text-[#F7F4EE]/50 hover:text-[#F7F4EE]"
                  aria-label="Dismiss notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="font-serif text-sm text-[#F7F4EE] font-medium leading-snug line-clamp-2">
                {activeForegroundAlert.title}
              </p>
              <p className="text-xs text-[#F7F4EE]/70 mt-1 line-clamp-2 leading-relaxed">
                {activeForegroundAlert.body}
              </p>

              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    navigateToNotificationTarget(
                      activeForegroundAlert.targetUrl,
                      activeForegroundAlert.id
                    )
                  }
                  className="px-3 py-1.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[10px] font-bold uppercase tracking-[0.15em] inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Explore Now</span>
                  <ExternalLink className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    dismissForegroundAlert();
                    setPushPanelTab('preferences');
                    setIsPushPanelOpen(true);
                  }}
                  className="text-[10px] text-[#E8D5A7]/70 hover:text-[#D4AF37] uppercase tracking-wider"
                >
                  Preferences
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Personalized Push & Alerts Drawer */}
      {isPushPanelOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setIsPushPanelOpen(false)}
          />

          <aside
            aria-label="Personalized Fabric & Seasonal Sale Notifications"
            className="relative z-10 w-full max-w-md bg-[#0B0B0E] border-l border-[#C5A059]/30 text-[#F7F4EE] flex flex-col h-full shadow-2xl"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-[#C5A059]/25 bg-[#060608] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 border border-[#D4AF37]/40 bg-[#D4AF37]/10 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4 text-[#D4AF37]" />
                </div>
                <div className="min-w-0">
                  <h2 className="font-serif text-base tracking-[0.12em] uppercase text-[#D4AF37] truncate">
                    Fabric Alerts &amp; Push
                  </h2>
                  <p className="text-[11px] text-[#F7F4EE]/60 truncate">
                    Firebase Cloud Messaging · Personalized Drops
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsPushPanelOpen(false)}
                className="p-2 text-[#E8D5A7]/80 hover:text-[#F7F4EE] transition-colors"
                aria-label="Close notifications panel"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Sub-Navigation Tabs */}
            <div className="grid grid-cols-2 border-b border-white/10 bg-[#08080B] text-xs font-semibold uppercase tracking-[0.14em]">
              <button
                type="button"
                onClick={() => setPushPanelTab('alerts')}
                className={`py-3 px-3 flex items-center justify-center gap-2 border-b-2 transition-colors ${
                  pushPanelTab === 'alerts'
                    ? 'border-[#D4AF37] text-[#D4AF37] bg-white/[0.03]'
                    : 'border-transparent text-[#F7F4EE]/60 hover:text-[#F7F4EE]'
                }`}
              >
                <span>My Alerts</span>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 bg-[#D4AF37] text-[#060608] text-[10px] font-bold tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setPushPanelTab('preferences')}
                className={`py-3 px-3 flex items-center justify-center gap-2 border-b-2 transition-colors ${
                  pushPanelTab === 'preferences'
                    ? 'border-[#D4AF37] text-[#D4AF37] bg-white/[0.03]'
                    : 'border-transparent text-[#F7F4EE]/60 hover:text-[#F7F4EE]'
                }`}
              >
                <span>Personalize</span>
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {pushPanelTab === 'alerts' ? (
                <>
                  {/* Quick Push Opt-In Callout if not granted yet */}
                  {permissionState !== 'granted' && (
                    <div className="p-4 border border-[#D4AF37]/40 bg-[#D4AF37]/[0.06] space-y-3">
                      <div className="flex items-start gap-2.5">
                        <BellRing className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                        <div className="space-y-1 text-xs">
                          <p className="font-semibold text-[#F7F4EE]">
                            Never miss a Pure Boski restock or Eid Lawn release
                          </p>
                          <p className="text-[#F7F4EE]/70 leading-relaxed">
                            Enable Firebase push alerts tailored to your preferred fabrics and seasonal sales.
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void enablePushNotifications()}
                          className="px-3.5 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold uppercase tracking-[0.14em] transition-colors"
                        >
                          Enable Push Alerts
                        </button>
                        <button
                          type="button"
                          onClick={() => setPushPanelTab('preferences')}
                          className="px-3 py-2 border border-[#C5A059]/40 text-[#E8D5A7] hover:border-[#D4AF37] text-[11px] uppercase tracking-wider transition-colors"
                        >
                          Select Fabrics
                        </button>
                      </div>
                    </div>
                  )}

                  {notifications.length > 0 && unreadCount > 0 && (
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#F7F4EE]/60">{unreadCount} unread alert(s)</span>
                      <button
                        type="button"
                        onClick={() => void markAllAsRead()}
                        className="text-[#D4AF37] hover:text-[#E8D5A7] inline-flex items-center gap-1 text-[11px] uppercase tracking-wider font-semibold"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                        <span>Mark all read</span>
                      </button>
                    </div>
                  )}

                  {notifications.length === 0 ? (
                    <div className="py-12 px-4 text-center border border-white/10 bg-[#08080B] space-y-3">
                      <div className="w-12 h-12 mx-auto border border-[#C5A059]/30 bg-[#D4AF37]/10 flex items-center justify-center">
                        <Sparkles className="w-5 h-5 text-[#D4AF37]" />
                      </div>
                      <h3 className="font-serif text-lg text-[#F7F4EE]">No Personalized Alerts Yet</h3>
                      <p className="text-xs text-[#F7F4EE]/65 max-w-xs mx-auto leading-relaxed">
                        Customize your favorite Pakistani weaves (Boski, Khaddar, Luxury Lawn) and enable push notifications for new drops and seasonal sales.
                      </p>
                      <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPushPanelTab('preferences')}
                          className="px-4 py-2 bg-[#D4AF37] text-[#060608] text-[11px] font-bold uppercase tracking-[0.14em]"
                        >
                          Choose Fabric Interests
                        </button>
                        <button
                          type="button"
                          onClick={() => void sendPreviewPersonalizedAlert()}
                          className="px-4 py-2 border border-[#C5A059]/40 text-[#E8D5A7] hover:border-[#D4AF37] text-[11px] uppercase tracking-wider"
                        >
                          Preview Sample Alert
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {notifications.map((item) => (
                        <div
                          key={item.id}
                          className={`p-3.5 border transition-colors ${
                            item.read
                              ? 'border-white/10 bg-[#08080B]'
                              : 'border-[#D4AF37]/45 bg-[#D4AF37]/[0.05]'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            {item.imageUrl && (
                              <img
                                src={item.imageUrl}
                                alt=""
                                className="w-14 h-16 object-cover border border-[#C5A059]/25 shrink-0 bg-[#14141A]"
                              />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4AF37]">
                                  {item.type === 'seasonal_sale' ? (
                                    <Tag className="w-3 h-3" />
                                  ) : (
                                    <Sparkles className="w-3 h-3" />
                                  )}
                                  {item.type === 'seasonal_sale'
                                    ? `Seasonal Sale${item.discountPercent > 0 ? ` · ${item.discountPercent}% Off` : ''}`
                                    : 'New Fabric Arrival'}
                                </span>
                                <span className="text-[10px] text-[#F7F4EE]/45">
                                  {formatFirestoreDateLabel(item.createdAt)}
                                </span>
                              </div>

                              <h4 className="font-serif text-sm text-[#F7F4EE] font-medium leading-snug">
                                {item.title}
                              </h4>
                              <p className="text-xs text-[#F7F4EE]/70 mt-1 leading-relaxed">
                                {item.body}
                              </p>

                              {item.matchedReasons?.length > 0 && (
                                <div className="mt-2 flex flex-wrap gap-1.5">
                                  {item.matchedReasons.slice(0, 3).map((reason) => (
                                    <span
                                      key={reason}
                                      className="px-1.5 py-0.5 border border-[#C5A059]/30 bg-white/[0.03] text-[10px] text-[#E8D5A7]"
                                    >
                                      {reason}
                                    </span>
                                  ))}
                                </div>
                              )}

                              <div className="mt-3 flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    navigateToNotificationTarget(item.targetUrl, item.id)
                                  }
                                  className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D4AF37] hover:text-[#E8D5A7] inline-flex items-center gap-1"
                                >
                                  <span>Shop Collection</span>
                                  <ExternalLink className="w-3 h-3" />
                                </button>
                                {!item.read && (
                                  <span className="text-[10px] text-[#D4AF37] font-medium">
                                    Unread
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-6">
                  {/* FCM Device Status Card */}
                  <div className="p-4 border border-[#C5A059]/30 bg-[#08080B] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#D4AF37]">
                        Push Delivery Status
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 border ${
                          permissionState === 'granted'
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                            : permissionState === 'denied'
                            ? 'border-red-500/40 bg-red-500/10 text-red-300'
                            : 'border-[#C5A059]/40 bg-[#D4AF37]/10 text-[#E8D5A7]'
                        }`}
                      >
                        {permissionState === 'granted'
                          ? fcmToken
                            ? 'FCM Connected'
                            : 'Browser Push Active'
                          : permissionState === 'denied'
                          ? 'Blocked in Browser'
                          : isSupported
                          ? 'Ready to Enable'
                          : 'In-App Only'}
                      </span>
                    </div>

                    <p className="text-xs text-[#F7F4EE]/70 leading-relaxed">
                      {permissionState === 'granted'
                        ? fcmTokenStatus === 'active'
                          ? 'This device holds an active Firebase Cloud Messaging token and receives background & foreground alerts.'
                          : 'Browser notifications are granted. Live personalized arrivals and seasonal sales will appear automatically.'
                        : permissionState === 'denied'
                        ? 'Notifications are blocked in your browser site settings. Allow notifications for this site to receive instant fabric alerts.'
                        : 'Turn on Firebase Cloud Messaging to receive real-time alerts when your preferred fabrics restock or go on seasonal sale.'}
                    </p>

                    <div className="flex flex-wrap gap-2">
                      {permissionState !== 'granted' ? (
                        <button
                          type="button"
                          onClick={() => void enablePushNotifications()}
                          disabled={fcmTokenStatus === 'registering'}
                          className="px-4 py-2 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold uppercase tracking-[0.14em] disabled:opacity-60"
                        >
                          {fcmTokenStatus === 'registering'
                            ? 'Connecting FCM...'
                            : 'Enable Push Notifications'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void disablePushNotifications()}
                          className="px-3.5 py-2 border border-white/15 hover:border-red-400/50 text-xs text-[#F7F4EE]/75 hover:text-red-300 inline-flex items-center gap-1.5"
                        >
                          <BellOff className="w-3.5 h-3.5" />
                          <span>Pause Push</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void sendPreviewPersonalizedAlert()}
                        className="px-3.5 py-2 border border-[#C5A059]/40 hover:border-[#D4AF37] text-[#E8D5A7] text-[11px] uppercase tracking-wider"
                      >
                        Test Personalized Alert
                      </button>
                    </div>
                  </div>

                  {/* Cloud Account Sync Prompt */}
                  {!user ? (
                    <div className="p-3.5 border border-white/10 bg-[#08080B] flex items-center justify-between gap-3">
                      <div className="text-xs text-[#F7F4EE]/75 min-w-0">
                        <p className="font-semibold text-[#F7F4EE]">Sync Across Devices</p>
                        <p className="text-[11px] text-[#F7F4EE]/60">
                          Sign in to save your fabric watchlist &amp; FCM token to your patron account.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openAuthModal('login')}
                        className="px-3 py-1.5 border border-[#D4AF37] text-[#D4AF37] hover:bg-[#D4AF37] hover:text-[#060608] text-[10px] font-bold uppercase tracking-wider shrink-0 transition-colors"
                      >
                        Sign In
                      </button>
                    </div>
                  ) : !user.emailVerified ? (
                    <div className="p-3.5 border border-amber-500/35 bg-amber-500/10 space-y-2 text-xs">
                      <div className="flex items-center gap-2 text-amber-200 font-semibold">
                        <MailCheck className="w-4 h-4 shrink-0" />
                        <span>Verify your email to enable Firestore push sync</span>
                      </div>
                      <p className="text-[11px] text-amber-100/80">
                        Check {user.email} for your verification link so your FCM subscription syncs securely.
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleResendVerification()}
                        className="px-3 py-1.5 bg-amber-400 text-[#060608] text-[10px] font-bold uppercase tracking-wider"
                      >
                        {verificationSent ? 'Verification Email Sent' : 'Resend Verification Email'}
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-[11px] text-emerald-300/90 px-1">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Synced securely to patron account ({user.email})</span>
                    </div>
                  )}

                  {/* Alert Types */}
                  <div className="space-y-2.5">
                    <h3 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#D4AF37]">
                      Alert Subscriptions
                    </h3>
                    <label className="flex items-start justify-between gap-3 p-3 border border-white/10 bg-[#08080B] cursor-pointer hover:border-[#C5A059]/40">
                      <div>
                        <span className="block text-xs font-semibold text-[#F7F4EE]">
                          New Fabric Arrivals
                        </span>
                        <span className="block text-[11px] text-[#F7F4EE]/60 mt-0.5">
                          Fresh mill bolts, Pure Boski restocks &amp; Shahi releases
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={subscription.notifyNewArrivals}
                        onChange={(e) =>
                          void updatePreferences({ notifyNewArrivals: e.target.checked })
                        }
                        className="mt-1 accent-[#D4AF37] w-4 h-4 shrink-0"
                      />
                    </label>

                    <label className="flex items-start justify-between gap-3 p-3 border border-white/10 bg-[#08080B] cursor-pointer hover:border-[#C5A059]/40">
                      <div>
                        <span className="block text-xs font-semibold text-[#F7F4EE]">
                          Seasonal Sales &amp; Eid Edits
                        </span>
                        <span className="block text-[11px] text-[#F7F4EE]/60 mt-0.5">
                          Summer Lawn archive markdowns &amp; Winter Khaddar offers
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={subscription.notifySeasonalSales}
                        onChange={(e) =>
                          void updatePreferences({ notifySeasonalSales: e.target.checked })
                        }
                        className="mt-1 accent-[#D4AF37] w-4 h-4 shrink-0"
                      />
                    </label>
                  </div>

                  {/* Department & Season Selection */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E8D5A7]">
                        Departments
                      </h4>
                      <div className="flex flex-col gap-1.5">
                        {(['Women', 'Men'] as const).map((dept) => {
                          const selected = subscription.preferredGenders.includes(dept);
                          return (
                            <button
                              key={dept}
                              type="button"
                              onClick={() => toggleGender(dept)}
                              className={`px-3 py-2 text-xs text-left border flex items-center justify-between transition-colors ${
                                selected
                                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F7F4EE]'
                                  : 'border-white/10 bg-[#08080B] text-[#F7F4EE]/60 hover:border-white/25'
                              }`}
                            >
                              <span>{dept}&apos;s Fabrics</span>
                              {selected && <Check className="w-3.5 h-3.5 text-[#D4AF37]" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#E8D5A7]">
                        Seasons
                      </h4>
                      <div className="flex flex-col gap-1.5">
                        {(['Summer', 'Winter', 'All Season'] as const).map((season) => {
                          const selected = subscription.preferredSeasons.includes(season);
                          return (
                            <button
                              key={season}
                              type="button"
                              onClick={() => toggleSeason(season)}
                              className={`px-3 py-2 text-xs text-left border flex items-center justify-between transition-colors ${
                                selected
                                  ? 'border-[#D4AF37] bg-[#D4AF37]/15 text-[#F7F4EE]'
                                  : 'border-white/10 bg-[#08080B] text-[#F7F4EE]/60 hover:border-white/25'
                              }`}
                            >
                              <span>{season}</span>
                              {selected && <Check className="w-3.5 h-3.5 text-[#D4AF37]" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Favorite Fabrics */}
                  <div className="space-y-2.5">
                    <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D4AF37]">
                      Preferred Fabrics &amp; Weaves
                    </h4>
                    <div className="grid grid-cols-1 gap-1.5">
                      {FABRIC_ALERT_OPTIONS.map((opt) => {
                        const selected = subscription.preferredFabrics.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => toggleFabric(opt.id)}
                            className={`px-3 py-2.5 text-left border flex items-center justify-between gap-2 transition-colors ${
                              selected
                                ? 'border-[#D4AF37] bg-[#D4AF37]/12 text-[#F7F4EE]'
                                : 'border-white/10 bg-[#08080B] text-[#F7F4EE]/65 hover:border-white/25'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="block text-xs font-medium truncate">
                                {opt.label}
                              </span>
                              <span className="block text-[10px] text-[#F7F4EE]/45">
                                {opt.department} · {opt.season}
                              </span>
                            </div>
                            {selected && <Check className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
};
