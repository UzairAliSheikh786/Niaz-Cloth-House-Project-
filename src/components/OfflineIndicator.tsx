import React, { useEffect, useRef, useState } from 'react';
import { WifiOff, Wifi } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [justReconnected, setJustReconnected] = useState(false);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      setJustReconnected(false);
    } else if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      setJustReconnected(true);
      const timer = setTimeout(() => setJustReconnected(false), 3500);
      return () => clearTimeout(timer);
    }
  }, [isOnline]);

  if (isOnline && !justReconnected) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-4 left-4 z-50 flex items-center gap-2.5 px-3.5 py-2 border shadow-lg text-xs font-medium tracking-wide ${
        !isOnline
          ? 'bg-[#0B0B0F] border-[#D4AF37]/60 text-[#F7F4EE]'
          : 'bg-[#0B0B0F] border-emerald-500/40 text-emerald-300'
      }`}
    >
      {!isOnline ? (
        <>
          <WifiOff className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <span>No Internet · Saved products &amp; orders are still available</span>
        </>
      ) : (
        <>
          <Wifi className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
          <span>Back Online · Updating your latest changes</span>
        </>
      )}
    </div>
  );
};
