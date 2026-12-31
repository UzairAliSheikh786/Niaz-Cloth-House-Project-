import React, { useState, useEffect } from 'react';
import { Download, Smartphone, CheckCircle, Loader2 } from 'lucide-react';
import {
  isAppRunningStandalone,
  subscribePWAInstallState,
  triggerDirectAppDownload,
  type BeforeInstallPromptEvent,
} from '../utils/pwaInstall';

export const PWAInstallPrompt: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => isAppRunningStandalone());
  const [isDownloading, setIsDownloading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    return subscribePWAInstallState(
      (prompt) => setDeferredPrompt(prompt),
      () => {
        setIsStandalone(true);
        setDeferredPrompt(null);
      }
    );
  }, []);

  if (isStandalone) {
    return null;
  }

  const showToast = (msg: string) => {
    setStatusMessage(msg);
    setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 4000);
  };

  const handleInstallClick = async () => {
    if (isDownloading) return;
    setIsDownloading(true);
    try {
      const outcome = await triggerDirectAppDownload();
      if (outcome === 'installed') {
        setIsStandalone(true);
        showToast('Niaz Cloth House app installed.');
      } else if (outcome === 'cached-offline') {
        showToast('Niaz Cloth House app saved for offline viewing.');
      }
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        disabled={isDownloading}
        className="flex items-center gap-1.5 px-2.5 h-8 text-[10.5px] font-bold tracking-[0.12em] uppercase border border-[#D4AF37]/50 bg-[#121216] text-[#E8D5A7] hover:border-[#D4AF37] hover:bg-[#D4AF37] hover:text-[#060608] disabled:opacity-60 transition-colors shrink-0 max-w-full whitespace-nowrap group"
        title={deferredPrompt ? 'Install Niaz Cloth House App' : 'Download Niaz Cloth House App'}
      >
        {isDownloading ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#D4AF37] group-hover:text-[#060608]" />
        ) : deferredPrompt ? (
          <Download className="w-3.5 h-3.5 shrink-0 text-[#D4AF37] group-hover:text-[#060608]" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 shrink-0 text-[#D4AF37] group-hover:text-[#060608]" />
        )}
        <span>{isDownloading ? 'Saving...' : 'Install App'}</span>
      </button>

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-4 left-4 sm:left-auto z-[100] flex items-center gap-2 px-4 py-3 bg-[#0E0E13] border border-[#D4AF37]/60 text-[#F7F4EE] max-w-sm ml-auto pointer-events-none shadow-2xl"
        >
          <CheckCircle className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <span className="text-xs font-medium leading-snug">{statusMessage}</span>
        </div>
      )}
    </>
  );
};
