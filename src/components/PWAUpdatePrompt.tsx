import React, { useEffect, useState } from 'react';
import { RefreshCw, X, Sparkles } from 'lucide-react';
import { appUpdater, type AppUpdateState } from '../utils/appUpdater';
import { useShop } from '../context/ShopContext';
import { useAuth } from '../context/AuthContext';
import { useNavigation } from '../context/NavigationContext';

export const PWAUpdatePrompt: React.FC = () => {
  const { isCheckoutOpen, isCartOpen } = useShop();
  const { isAuthModalOpen } = useAuth();
  const { currentPage } = useNavigation();

  const [updateState, setUpdateState] = useState<AppUpdateState>(() => appUpdater.getState());

  useEffect(() => {
    return appUpdater.subscribe(setUpdateState);
  }, []);

  useEffect(() => {
    appUpdater.setSafetyContext({
      isCheckoutOpen,
      isCartOpen,
      isAuthModalOpen,
      isAdminPage: currentPage === 'admin',
    });
  }, [isCheckoutOpen, isCartOpen, isAuthModalOpen, currentPage]);

  if (!updateState.updateAvailable || updateState.dismissedForSession) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-sm z-50 bg-[#0E0E13]/95 backdrop-blur-md border border-[#D4AF37]/50 text-[#F7F4EE] shadow-2xl p-3.5 sm:p-4 animate-in fade-in slide-in-from-bottom-3"
    >
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-full bg-[#D4AF37]/15 border border-[#D4AF37]/40 flex items-center justify-center shrink-0 mt-0.5">
          <Sparkles className="w-4 h-4 text-[#D4AF37]" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-serif font-bold tracking-wide text-[#D4AF37] uppercase">
              New Collection Update Ready
            </p>
            <button
              type="button"
              onClick={() => appUpdater.dismissForSession()}
              className="text-[#8C8478] hover:text-[#F7F4EE] p-0.5 transition-colors shrink-0"
              aria-label="Dismiss update notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-[11px] text-[#B8B0A2] mt-1 leading-relaxed">
            A newer version of Niaz Cloth House is ready. Refresh to apply updates—your bag,
            wishlist, and login stay saved.
          </p>

          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              disabled={updateState.isUpdating}
              onClick={() => void appUpdater.applyPendingUpdate()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-[11px] font-bold uppercase tracking-wider transition-colors disabled:opacity-60"
            >
              <RefreshCw className={`w-3 h-3 ${updateState.isUpdating ? 'animate-spin' : ''}`} />
              <span>{updateState.isUpdating ? 'Updating...' : 'Update Now'}</span>
            </button>

            <button
              type="button"
              disabled={updateState.isUpdating}
              onClick={() => appUpdater.dismissForSession()}
              className="px-3 py-1.5 bg-[#14141A] hover:bg-[#1C1C24] border border-white/15 text-[#B8B0A2] text-[11px] font-medium transition-colors"
            >
              Later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
