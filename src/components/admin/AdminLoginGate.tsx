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
  AdminMfaRequiredError,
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
  const [mfaRequired, setMfaRequired] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');

  useEffect(() => {
    let active = true;
    fetchAdminStatus()
      .then((res) => {
        if (active) setStatus(res);
      })
      .catch(() => {
        if (active) setStatusError('Could not connect to the login service. Please try again.');
      });
    return () => {
      active = false;
    };
  }, []);

  const isSetupMode = Boolean(status?.needsSetup && !status?.envLocked);

  const resetMfaStep = () => {
    setMfaRequired(false);
    setUseRecoveryCode(false);
    setMfaCode('');
    setRecoveryCode('');
    setAuthError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');

    if (isSetupMode) {
      if (password.length < 10) {
        setAuthError('Password must be at least 10 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match.');
        return;
      }
    }

    if (mfaRequired) {
      if (useRecoveryCode) {
        const normalizedRecovery = recoveryCode.replace(/[^a-zA-Z0-9]/g, '');
        if (normalizedRecovery.length < 8) {
          setAuthError('Please enter a valid single-use recovery code.');
          return;
        }
      } else {
        const cleanDigits = mfaCode.replace(/\s+/g, '');
        if (!/^\d{6}$/.test(cleanDigits)) {
          setAuthError('Please enter the 6-digit code from your authenticator app.');
          return;
        }
      }
    }

    setIsSubmitting(true);
    try {
      const result = isSetupMode
        ? await setupInitialAdminAccount(username || 'admin', password, fullName || 'Store Administrator')
        : mfaRequired
          ? await loginAdminSession(
              username,
              password,
              useRecoveryCode
                ? { recoveryCode: recoveryCode.trim() }
                : { mfaCode: mfaCode.replace(/\s+/g, '') }
            )
          : await loginAdminSession(username, password);
      setPassword('');
      setConfirmPassword('');
      setMfaCode('');
      setRecoveryCode('');
      setMfaRequired(false);
      setUseRecoveryCode(false);
      onAuthenticated(result.user);
    } catch (err: unknown) {
      if (err instanceof AdminMfaRequiredError) {
        const wasAlreadyOnMfaStep = mfaRequired;
        setMfaRequired(true);
        setMfaCode('');
        setRecoveryCode('');
        setAuthError(wasAlreadyOnMfaStep ? err.message : '');
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Login failed. Please check your username and password.'
        );
      }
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
            {isSetupMode ? 'Create First Admin Account' : 'Admin Login'}
          </h1>
          <p className="text-xs text-[#B8B0A2] leading-relaxed">
            {isSetupMode
              ? 'No admin account has been set up yet. Create your main login below to start managing the shop.'
              : 'Log in to manage products, stock, prices, orders, suppliers, and payments.'}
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
              <span className="font-semibold block">Login Problem</span>
              <span className="leading-normal">{authError || statusError}</span>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {mfaRequired && !isSetupMode ? (
            <div className="space-y-4">
              <div className="p-3 bg-[#14141A] border border-[#D4AF37]/40 text-[#F7F4EE] text-xs flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 shrink-0 text-[#D4AF37] mt-0.5" />
                <div>
                  <span className="font-semibold block text-[#D4AF37]">
                    Two-Factor Verification Required
                  </span>
                  <span className="text-[#B8B0A2] leading-normal">
                    {useRecoveryCode
                      ? 'Enter one of your single-use recovery codes. Each code can only be used once.'
                      : 'Enter the 6-digit verification code from your authenticator app.'}
                  </span>
                </div>
              </div>

              {useRecoveryCode ? (
                <div>
                  <label htmlFor="admin-recovery-code-input" className="block font-semibold text-[#B8B0A2] mb-1">
                    Single-Use Recovery Code *
                  </label>
                  <input
                    id="admin-recovery-code-input"
                    type="text"
                    required
                    autoFocus
                    autoComplete="off"
                    value={recoveryCode}
                    onChange={(e) => {
                      setRecoveryCode(e.target.value.toUpperCase());
                      if (authError) setAuthError('');
                    }}
                    placeholder="XXXX-XXXX-XXXX"
                    className="w-full px-3.5 py-2.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono tracking-widest uppercase"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="admin-mfa-code-input" className="block font-semibold text-[#B8B0A2] mb-1">
                    6-Digit Authenticator Code *
                  </label>
                  <input
                    id="admin-mfa-code-input"
                    type="text"
                    inputMode="numeric"
                    required
                    autoFocus
                    maxLength={8}
                    autoComplete="one-time-code"
                    value={mfaCode}
                    onChange={(e) => {
                      setMfaCode(e.target.value.replace(/[^\d\s]/g, ''));
                      if (authError) setAuthError('');
                    }}
                    placeholder="000000"
                    className="w-full px-3.5 py-2.5 bg-[#14141A] border border-white/15 text-[#F7F4EE] placeholder-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono tracking-[0.35em] text-center text-base"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 bg-[#D4AF37] hover:bg-[#E5C158] disabled:opacity-50 text-[#060608] text-xs font-bold uppercase tracking-[0.16em] transition-colors flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{isSubmitting ? 'Verifying Code...' : 'Verify & Enter Admin Panel'}</span>
              </button>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setUseRecoveryCode((prev) => !prev);
                    setMfaCode('');
                    setRecoveryCode('');
                    setAuthError('');
                  }}
                  className="text-[11px] font-semibold text-[#D4AF37] hover:text-[#E5C158] underline-offset-2 hover:underline"
                >
                  {useRecoveryCode ? 'Use authenticator code instead' : 'Use a recovery code instead'}
                </button>
                <button
                  type="button"
                  onClick={resetMfaStep}
                  className="text-[11px] text-[#B8B0A2] hover:text-[#F7F4EE]"
                >
                  Back to login
                </button>
              </div>
            </div>
          ) : (
            <>
              {!isSetupMode && status?.mfaEnabled && (
                <div className="p-2.5 bg-[#14141A] border border-[#D4AF37]/30 text-[#D4AF37] text-[11px] flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Two-factor authentication is enabled on this account.</span>
                </div>
              )}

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
                    <span>Log In to Admin Panel</span>
                  </>
                )}
              </button>
            </>
          )}
        </form>

        <div className="pt-3 border-t border-white/10 text-center text-[11px] text-[#8C8478]">
          Protected login for authorized Niaz Cloth House staff only
        </div>
      </div>
    </div>
  );
};
