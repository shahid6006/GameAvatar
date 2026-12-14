import React, { useEffect, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'ea_install_popup_dismissed_v1';

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handlePrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', handlePrompt);
    window.addEventListener('appinstalled', handleInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', handlePrompt);
      window.removeEventListener('appinstalled', handleInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const triggerInstall = async () => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    canPromptNative: !!deferredPrompt,
    isInstalled,
    isIOS,
    isOnline,
    triggerInstall,
  };
}

interface InstallHeaderButtonProps {
  isInstalled: boolean;
  canPromptNative: boolean;
  isIOS: boolean;
  onTriggerNative: () => void;
  onOpenGuide: () => void;
}

export const InstallHeaderButton: React.FC<InstallHeaderButtonProps> = ({
  isInstalled,
  canPromptNative,
  onTriggerNative,
  onOpenGuide,
}) => {
  if (isInstalled) return null;

  return (
    <button
      type="button"
      onClick={() => {
        if (canPromptNative) {
          void onTriggerNative();
        } else {
          onOpenGuide();
        }
      }}
      className="flex items-center gap-2 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
    >
      <Download className="w-4 h-4" />
      Install App
    </button>
  );
};

interface InstallGameModalProps {
  forceOpen: boolean;
  onCloseForce: () => void;
  isInstalled: boolean;
  canPromptNative: boolean;
  isIOS: boolean;
  onTriggerNative: () => Promise<boolean>;
}

export const InstallGameModal: React.FC<InstallGameModalProps> = ({
  forceOpen,
  onCloseForce,
  isInstalled,
  canPromptNative,
  isIOS,
  onTriggerNative,
}) => {
  const [firstVisitOpen, setFirstVisitOpen] = useState(false);

  useEffect(() => {
    if (isInstalled) return;
    try {
      const dismissed = localStorage.getItem(DISMISS_KEY);
      if (!dismissed) {
        const timer = window.setTimeout(() => setFirstVisitOpen(true), 600);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore storage failure
    }
  }, [isInstalled]);

  const isOpen = !isInstalled && (forceOpen || firstVisitOpen);
  if (!isOpen) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
    setFirstVisitOpen(false);
    onCloseForce();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="relative w-full max-w-md rounded-2xl border border-slate-700/80 bg-[#111827] p-6 shadow-2xl">
        <button
          type="button"
          onClick={dismiss}
          aria-label="Close install prompt"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-amber-400/30 bg-amber-500/10 text-amber-300">
            <Smartphone className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-display text-lg font-bold tracking-wide text-white">
              Install Elemental Arena
            </h3>
            <p className="text-xs text-slate-400">Home-screen app · Full-screen · Offline AI mode</p>
          </div>
        </div>

        {isIOS ? (
          <div className="mt-4 rounded-xl border border-slate-700/70 bg-slate-900/90 p-4 text-sm text-slate-200 leading-relaxed">
            <p className="flex items-center gap-2 font-medium text-amber-200">
              <Share className="w-4 h-4 shrink-0" />
              Install on iPhone or iPad
            </p>
            <p className="mt-1.5 text-xs text-slate-300">
              Tap the <strong className="text-white">Share</strong> icon in Safari, then select{' '}
              <strong className="text-white">Add to Home Screen</strong> to install this game.
            </p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-slate-300 leading-relaxed">
            Install Elemental Arena on your device for full-screen gameplay, home-screen access, and offline AI practice mode.
          </p>
        )}

        {!isIOS && !canPromptNative && (
          <p className="mt-2.5 text-xs text-slate-400">
            In Chrome or Edge, you can also click the install icon in the browser address bar or choose{' '}
            <span className="text-slate-200">Install App</span> from the browser menu.
          </p>
        )}

        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={dismiss}
            className="rounded-lg border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-700 hover:text-white transition-colors whitespace-nowrap cursor-pointer"
          >
            Maybe Later
          </button>
          {canPromptNative ? (
            <button
              type="button"
              onClick={async () => {
                const ok = await onTriggerNative();
                if (ok) dismiss();
              }}
              className="flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Install Now
            </button>
          ) : (
            <button
              type="button"
              onClick={dismiss}
              className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap cursor-pointer"
            >
              Got It
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const OfflineBadge: React.FC<{ isOnline: boolean }> = ({ isOnline }) => {
  if (isOnline) return null;
  return (
    <div className="fixed bottom-3 left-3 z-40 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-[#1a140c] px-3 py-1.5 text-xs font-medium text-amber-200 shadow-lg">
      <WifiOff className="w-3.5 h-3.5 text-amber-400" />
      <span>Offline Mode · AI Practice Ready</span>
    </div>
  );
};
