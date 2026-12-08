import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  type AdminSessionUser,
  type AdminStatusResponse,
  fetchAdminStatus,
  loginAdminSession,
  setupInitialAdminAccount,
} from '../../utils/adminApi';

interface AdminLoginGateProps {
  inactivityNotice: string | null;
  onAuthenticated: (user: AdminSessionUser) => void;
}

export const AdminLoginGate: React.FC<AdminLoginGateProps> = ({
  inactivityNotice,
  onAuthenticated,
}) => {
  const [status, setStatus] = useState<AdminStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string>('');
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('Haji Niaz Ahmad');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

  useEffect(() => {
    let active = true;
    fetchAdminStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        if (active) setStatusError('Unable to reach store authentication service.');
      });
    return () => {
      active = false;
    };
  }, []);

  const isSetupMode = Boolean(status?.needsSetup && !status?.envLocked);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (isSetupMode) {
      if (password.length < 10) {
        setAuthError('Administrator setup password must be at least 10 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const result = isSetupMode
        ? await setupInitialAdminAccount(username || 'admin', password, fullName || 'Store Administrator')
        : await loginAdminSession(username, password);
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(result.user);
    } catch (err: unknown) {
      setAuthError(
        err instanceof Error ? err.message : 'Authentication failed. Please check credentials.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full bg-[#0B0B0F] min-h-[82vh] py-12 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="max-w-md w-full bg-[#0E0E13] border border-white/15 shadow-2xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2 border-b border-white/10 pb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 bg-[#060608] border border-[#D4AF37]/50 text-[#D4AF37] rounded-full mx-auto">
            {isSetupMode ? <ShieldCheck className="w-6 h-6" /> : <Lock className="w-6 h-6" />}
          </div>
          <div className="text-[11px] uppercase tracking-[0.22em] text-[#D4AF37] font-semibold">
            Niaz Cloth House · Est. 1970
          </div>
          <h1 className="font-serif text-2xl font-bold text-[#F7F4EE]">
            {isSetupMode ? 'Initial Store Admin Setup' : 'Store Manager Portal'}
          </h1>
          <p className="text-xs text-[#B8B0A2] leading-relaxed">
            {isSetupMode
              ? 'No administrator password is configured yet. Create your primary shop manager credentials stored with scrypt cryptographic hashing.'
              : 'Sign in with your administrator credentials to manage inventory, prices, orders, suppliers, and payments.'}
          </p>
        </div>

        {inactivityNotice && (
          <div
            role="alert"
            className="p-3.5 bg-amber-500/15 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5"
          >
            <Clock className="w-4 h-4 shrink-0 text-amber-300 mt-0.5" />
            <div>
              <span className="font-semibold block">Session Expired</span>
              <span className="leading-normal">{inactivityNotice}</span>
            </div>
          </div>
        )}

        {(authError || statusError) && (
          <div
            role="alert"
            className="p-3.5 bg-red-500/15 border border-red-500/30 text-red-200 text-xs flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
            <div>
              <span className="font-semibold block">Authentication Notice</span>
              <span className="leading-normal">{authError || statusError}</span>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {isSetupMode && (
            <div>
              <label htmlFor="admin-fullname-input" className="block font-semibold text-[#B8B0A2] mb-1">
                Manager Full Name *
              </label>
              <input
                id="admin-fullname-input"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Haji Niaz Ahmad"
                className="w-full px-3.5 py-2.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
              />
            </div>
          )}

          <div>
            <label htmlFor="admin-username-input" className="block font-semibold text-[#B8B0A2] mb-1">
              Admin Username *
            </label>
            <input
              id="admin-username-input"
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (authError) setAuthError('');
              }}
              placeholder="e.g. admin"
              className="w-full px-3.5 py-2.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
            />
          </div>

          <div>
            <label htmlFor="admin-password-input" className="block font-semibold text-[#B8B0A2] mb-1">
              {isSetupMode ? 'Create Strong Password (min 10 chars) *' : 'Password *'}
            </label>
            <div className="relative">
              <input
                id="admin-password-input"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={isSetupMode ? 10 : 1}
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (authError) setAuthError('');
                }}
                placeholder={isSetupMode ? 'Minimum 10 characters' : 'Enter administrator password'}
                className="w-full px-3.5 py-2.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] pr-10 font-mono"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 text-[#8C8478] hover:text-[#F7F4EE]"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {isSetupMode && (
            <div>
              <label htmlFor="admin-confirm-password-input" className="block font-semibold text-[#B8B0A2] mb-1">
                Confirm Password *
              </label>
              <input
                id="admin-confirm-password-input"
                type={showPassword ? 'text' : 'password'}
                required
                minLength={10}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3.5 py-2.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-3 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-xs font-bold uppercase tracking-[0.16em] transition-colors flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <span>Verifying...</span>
            ) : isSetupMode ? (
              <>
                <UserCheck className="w-4 h-4" />
                <span>Create Admin Account & Enter</span>
              </>
            ) : (
              <>
                <KeyRound className="w-4 h-4" />
                <span>Sign In to Store Dashboard</span>
              </>
            )}
          </button>
        </form>

        <div className="pt-3 border-t border-white/10 text-center text-[11px] text-[#8C8478]">
          HttpOnly Signed Cookie · CSRF Protected · Rate-Limited Login
        </div>
      </div>
    </div>
  );
};
