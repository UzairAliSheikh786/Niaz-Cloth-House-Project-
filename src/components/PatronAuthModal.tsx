import React, { useState, useEffect } from 'react';
import {
  X,
  Lock,
  Mail,
  User as UserIcon,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ShieldCheck,
  RefreshCw,
  LogOut,
  Eye,
  EyeOff,
  ShoppingBag,
  KeyRound,
  Check,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useShop } from '../context/ShopContext';
import { useNavigation } from '../context/NavigationContext';
import { AdminMfaRequiredError, loginAdminSession } from '../utils/adminApi';

export const PatronAuthModal: React.FC = () => {
  const {
    user,
    userProfile,
    isAuthModalOpen,
    authModalView,
    openAuthModal,
    closeAuthModal,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    sendPasswordReset,
    resendVerificationEmail,
    logout,
    updateUserProfile,
    deleteAccount,
    mapAuthError,
  } = useAuth();

  const { showToast } = useShop();
  const { navigateTo } = useNavigation();

  const [customerAuthMode, setCustomerAuthMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Rawalpindi');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [isDeletingConfirm, setIsDeletingConfirm] = useState(false);

  const [adminUsername, setAdminUsername] = useState('admin');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminShowPassword, setAdminShowPassword] = useState(false);
  const [adminIsLoading, setAdminIsLoading] = useState(false);
  const [adminError, setAdminError] = useState('');
  const [adminMfaRequired, setAdminMfaRequired] = useState(false);
  const [adminUseRecoveryCode, setAdminUseRecoveryCode] = useState(false);
  const [adminMfaCode, setAdminMfaCode] = useState('');
  const [adminRecoveryCode, setAdminRecoveryCode] = useState('');

  const [editPhone, setEditPhone] = useState(userProfile?.phone || '');
  const [editCity, setEditCity] = useState(userProfile?.city || 'Rawalpindi');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  useEffect(() => {
    if (authModalView === 'signup') {
      setCustomerAuthMode('signup');
    } else if (authModalView === 'login') {
      setCustomerAuthMode('signin');
    }
    setErrorMessage('');
    setSuccessMessage('');
    setAdminError('');
    setAdminMfaRequired(false);
    setAdminUseRecoveryCode(false);
    setAdminMfaCode('');
    setAdminRecoveryCode('');
  }, [authModalView, isAuthModalOpen]);

  if (!isAuthModalOpen) return null;

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!email.trim() || !password) {
      setErrorMessage('Please fill in both your email address and password.');
      return;
    }

    setIsLoading(true);
    try {
      await signInWithEmail(email, password);
      showToast('Logged in successfully as Customer!');
    } catch (err: any) {
      setErrorMessage(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleEmailSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!name.trim()) {
      setErrorMessage('Please provide your full name.');
      return;
    }

    if (!email.trim() || !email.includes('@')) {
      setErrorMessage('Please provide a valid email address.');
      return;
    }

    if (password.length < 6) {
      setErrorMessage('Password must be at least 6 characters long.');
      return;
    }

    if (phone.trim() && !/^((\+92)|0)?3[0-9]{9}$/.test(phone.replace(/[\s-]/g, ''))) {
      setErrorMessage('Please enter a valid Pakistani mobile number (e.g. 0334-6565636).');
      return;
    }

    setIsLoading(true);
    try {
      await signUpWithEmail(email, password, name, phone, city);
      setSuccessMessage('Customer account created successfully! Welcome to Niaz Cloth House.');
      showToast('Account registered successfully!');
    } catch (err: any) {
      setErrorMessage(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError('');

    if (adminMfaRequired) {
      if (adminUseRecoveryCode) {
        if (adminRecoveryCode.replace(/[^a-zA-Z0-9]/g, '').length < 8) {
          setAdminError('Please enter a valid single-use recovery code.');
          return;
        }
      } else if (!/^\d{6}$/.test(adminMfaCode.replace(/\s+/g, ''))) {
        setAdminError('Please enter the 6-digit code from your authenticator app.');
        return;
      }
    }

    setAdminIsLoading(true);

    try {
      const data = adminMfaRequired
        ? await loginAdminSession(
            adminUsername.trim(),
            adminPassword,
            adminUseRecoveryCode
              ? { recoveryCode: adminRecoveryCode.trim() }
              : { mfaCode: adminMfaCode.replace(/\s+/g, '') }
          )
        : await loginAdminSession(adminUsername.trim(), adminPassword);
      setAdminPassword('');
      setAdminMfaCode('');
      setAdminRecoveryCode('');
      setAdminMfaRequired(false);
      setAdminUseRecoveryCode(false);
      closeAuthModal();
      showToast(`Welcome back, ${data.user?.fullName || 'Admin'}! Staff portal unlocked.`);
      navigateTo('admin');
    } catch (err: unknown) {
      if (err instanceof AdminMfaRequiredError) {
        const wasAlreadyOnMfaStep = adminMfaRequired;
        setAdminMfaRequired(true);
        setAdminMfaCode('');
        setAdminRecoveryCode('');
        setAdminError(wasAlreadyOnMfaStep ? err.message : '');
      } else {
        setAdminError(
          err instanceof Error ? err.message : 'Authentication failed. Please verify credentials.'
        );
      }
    } finally {
      setAdminIsLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setSuccessMessage('');

    if (!email.trim() || !email.includes('@')) {
      setErrorMessage('Please provide the email address associated with your account.');
      return;
    }

    setIsLoading(true);
    try {
      await sendPasswordReset(email);
      setSuccessMessage('We sent a password reset link to your email. Please check your inbox and spam folder.');
    } catch (err: any) {
      setErrorMessage(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      await resendVerificationEmail();
      setSuccessMessage('Verification email has been re-sent. Please verify your address.');
    } catch (err: any) {
      setErrorMessage(mapAuthError(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    setErrorMessage('');
    try {
      await updateUserProfile({ phone: editPhone, city: editCity });
      setSuccessMessage('Customer details updated successfully.');
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch {
      setErrorMessage('Failed to save profile updates. Please try again.');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleDeleteAccountConfirm = async () => {
    setIsLoading(true);
    setErrorMessage('');
    try {
      await deleteAccount();
    } catch (err: any) {
      setErrorMessage(mapAuthError(err));
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className={`bg-[#0E0E13] text-[#F7F4EE] w-full border border-[#D4AF37]/40 shadow-2xl overflow-hidden relative my-6 ${
          authModalView === 'profile' || authModalView === 'forgot'
            ? 'max-w-lg'
            : 'max-w-4xl'
        }`}
      >
        {/* Top Header Strip */}
        <div className="bg-[#0B0B0F] text-[#F7F4EE] p-4 sm:p-5 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 bg-[#121216] border border-[#D4AF37]/50 flex items-center justify-center shrink-0">
              <Lock className="w-4 h-4 text-[#D4AF37]" />
            </div>
            <div>
              <h3 id="auth-modal-title" className="font-serif text-base sm:text-lg font-semibold text-[#F7F4EE] tracking-wide">
                {authModalView === 'profile'
                  ? 'My Profile'
                  : authModalView === 'forgot'
                  ? 'Reset Password'
                  : 'My Account & Staff Login'}
              </h3>
              <p className="text-[11px] text-[#B8B0A2]">
                {authModalView === 'profile' || authModalView === 'forgot'
                  ? 'Niaz Cloth House · Paris Bazaar, Rawalpindi'
                  : 'Sign in as a customer or open the Admin Panel'}
              </p>
            </div>
          </div>

          <button
            onClick={closeAuthModal}
            className="p-1.5 text-[#B8B0A2] hover:text-[#D4AF37] transition-colors"
            aria-label="Close authentication modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMessage && (
          <div className="bg-red-500/15 border-b border-red-500/30 p-3 text-xs text-red-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{errorMessage}</p>
          </div>
        )}

        {successMessage && (
          <div className="bg-emerald-500/15 border-b border-emerald-500/30 p-3 text-xs text-emerald-300 flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
            <p className="leading-relaxed">{successMessage}</p>
          </div>
        )}

        {/* VIEW A: FORGOT PASSWORD */}
        {authModalView === 'forgot' && (
          <div className="p-6 bg-[#0E0E13]">
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <p className="text-xs text-[#B8B0A2] leading-relaxed">
                Enter your email address and we will send you a link to reset your password.
              </p>

              <div>
                <label className="block text-xs font-semibold text-[#C8C0B2] mb-1">
                  Registered Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 absolute left-3 top-2.5 text-[#8C8478]" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full text-xs py-2.5 pl-9 pr-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {isLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <span>Send Reset Link</span>}
              </button>

              <div className="pt-3 border-t border-white/10 text-center text-xs">
                <button
                  type="button"
                  onClick={() => openAuthModal('login')}
                  className="text-[#D4AF37] font-semibold hover:underline"
                >
                  ← Back to Login
                </button>
              </div>
            </form>
          </div>
        )}

        {/* VIEW B: CUSTOMER PROFILE */}
        {authModalView === 'profile' && user && (
          <div className="p-6 space-y-5 bg-[#0E0E13]">
            <div className="flex items-center gap-3.5 pb-4 border-b border-white/10">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Customer'}
                  width={48}
                  height={48}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-full object-cover border border-[#D4AF37]/50"
                />
              ) : (
                <div className="w-12 h-12 rounded-full bg-[#D4AF37] text-[#060608] flex items-center justify-center text-lg font-serif font-bold">
                  {(user.displayName || 'C')[0]}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <h4 className="font-serif font-semibold text-sm text-[#F7F4EE] truncate">
                  {user.displayName || 'Customer'}
                </h4>
                <p className="text-xs text-[#B8B0A2] truncate font-mono">{user.email}</p>
              </div>
            </div>

            <div className="p-3 bg-[#121216] border border-white/10 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                {user.emailVerified ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                    <span className="font-medium text-emerald-300">Email Verified</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="w-4 h-4 text-[#D4AF37]" />
                    <span className="font-medium text-[#D4AF37]">Email Unverified</span>
                  </>
                )}
              </div>

              {!user.emailVerified && (
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={isLoading}
                  className="text-[11px] font-semibold text-[#F7F4EE] underline hover:text-[#D4AF37]"
                >
                  Resend Email
                </button>
              )}
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3 pt-1 text-xs">
              <span className="font-semibold text-[#D4AF37] block uppercase tracking-[0.14em] text-[10px]">
                Saved Address &amp; Contact (Used at Checkout)
              </span>

              <div>
                <label className="block text-[#C8C0B2] font-medium mb-1">WhatsApp / Mobile Number</label>
                <input
                  type="tel"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="0334-6565636"
                  className="w-full py-2.5 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div>
                <label className="block text-[#C8C0B2] font-medium mb-1">City in Pakistan</label>
                <input
                  type="text"
                  value={editCity}
                  onChange={(e) => setEditCity(e.target.value)}
                  placeholder="Rawalpindi"
                  className="w-full py-2.5 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingProfile}
                className="w-full py-2.5 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] font-bold uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-1.5"
              >
                {isSavingProfile ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Save Details</span>}
              </button>
            </form>

            <div className="p-3 bg-[#121216] border border-white/10 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#D4AF37]" />
                <span className="text-[#B8B0A2]">Store Administrator or Staff?</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  closeAuthModal();
                  navigateTo('admin');
                }}
                className="text-[#D4AF37] font-semibold hover:text-[#E5C158] hover:underline"
              >
                Open Admin Panel →
              </button>
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <button
                type="button"
                onClick={logout}
                className="w-full py-2.5 px-3 bg-[#121216] border border-white/15 hover:border-[#D4AF37] text-xs font-semibold text-[#F7F4EE] flex items-center justify-center gap-2 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Log Out</span>
              </button>

              {!isDeletingConfirm ? (
                <button
                  type="button"
                  onClick={() => setIsDeletingConfirm(true)}
                  className="w-full py-1.5 text-[11px] text-red-300 hover:underline transition-colors flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete My Account</span>
                </button>
              ) : (
                <div className="p-3 bg-red-500/15 border border-red-500/30 text-xs text-red-300 space-y-2">
                  <p className="font-semibold">
                    Are you sure you want to permanently delete your account? This cannot be undone.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDeleteAccountConfirm}
                      disabled={isLoading}
                      className="flex-1 py-1.5 bg-red-600 hover:bg-red-700 text-white font-semibold text-xs transition-colors"
                    >
                      {isLoading ? 'Erasing...' : 'Yes, Delete Permanently'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsDeletingConfirm(false)}
                      className="px-3 py-1.5 bg-[#121216] border border-white/15 text-[#F7F4EE] hover:border-[#D4AF37] text-xs font-semibold"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* VIEW C: SIDE-BY-SIDE DUAL PORTAL */}
        {(authModalView === 'login' || authModalView === 'signup') && (
          <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/10">
            {/* SIDE 1: CUSTOMER PORTAL */}
            <div className="p-5 sm:p-6 bg-[#0E0E13] flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between pb-3 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37]">
                      <ShoppingBag className="w-4 h-4" />
                    </div>
                    <h4 className="font-serif text-sm sm:text-base font-semibold text-[#F7F4EE]">
                      Customer Account
                    </h4>
                  </div>
                  <span className="text-[10px] uppercase font-semibold tracking-[0.12em] px-2 py-0.5 bg-[#121216] border border-[#D4AF37]/30 text-[#D4AF37]">
                    Shoppers
                  </span>
                </div>

                <p className="text-xs text-[#B8B0A2] mt-2 leading-relaxed font-sans">
                  Save your delivery details, view your wishlist, and track your orders.
                </p>

                <div className="flex border border-white/15 bg-[#0B0B0F] mt-4 p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerAuthMode('signin');
                      setErrorMessage('');
                    }}
                    className={`flex-1 py-2 text-xs font-semibold transition-colors ${
                      customerAuthMode === 'signin'
                        ? 'bg-[#D4AF37] text-[#060608] font-bold'
                        : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                    }`}
                  >
                    Customer Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerAuthMode('signup');
                      setErrorMessage('');
                    }}
                    className={`flex-1 py-2 text-xs font-semibold transition-colors ${
                      customerAuthMode === 'signup'
                        ? 'bg-[#D4AF37] text-[#060608] font-bold'
                        : 'text-[#B8B0A2] hover:text-[#F7F4EE]'
                    }`}
                  >
                    Create Account
                  </button>
                </div>

                <div className="mt-4">
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    disabled={isLoading}
                    className="w-full py-2.5 px-3 bg-[#121216] hover:bg-[#1C1C24] border border-white/15 hover:border-[#D4AF37] text-xs font-semibold text-[#F7F4EE] flex items-center justify-center gap-2 transition-colors"
                  >
                    <svg className="w-4 h-4" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    <span>{customerAuthMode === 'signin' ? 'Sign in with Google' : 'Sign up with Google'}</span>
                  </button>
                </div>

                <div className="relative flex items-center justify-center my-4">
                  <div className="border-t border-white/10 w-full" />
                  <span className="bg-[#0E0E13] px-2 text-[10px] uppercase tracking-[0.14em] text-[#8C8478] font-semibold absolute">
                    Or with Email
                  </span>
                </div>

                {customerAuthMode === 'signin' ? (
                  <form onSubmit={handleEmailLogin} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#C8C0B2] mb-1">Email Address</label>
                      <div className="relative">
                        <Mail className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8C8478]" />
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="customer@example.com"
                          className="w-full text-xs py-2 pl-9 pr-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="text-xs font-semibold text-[#C8C0B2]">Password</label>
                        <button
                          type="button"
                          onClick={() => openAuthModal('forgot')}
                          className="text-[11px] text-[#D4AF37] hover:underline"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <div className="relative">
                        <Lock className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8C8478]" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full text-xs py-2 pl-9 pr-9 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-2.5 text-[#8C8478] hover:text-[#F7F4EE]"
                        >
                          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full py-2.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Sign In as Customer</span>}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleEmailSignUp} className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#C8C0B2] mb-1">Full Name *</label>
                      <div className="relative">
                        <UserIcon className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8C8478]" />
                        <input
                          type="text"
                          required
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="e.g. Tariq Mehmood"
                          className="w-full text-xs py-2 pl-9 pr-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#C8C0B2] mb-1">Email Address *</label>
                      <div className="relative">
                        <Mail className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8C8478]" />
                        <input
                          type="email"
                          required
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="tariq@example.com"
                          className="w-full text-xs py-2 pl-9 pr-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#C8C0B2] mb-1">Password (min 6 characters) *</label>
                      <div className="relative">
                        <Lock className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8C8478]" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create password"
                          className="w-full text-xs py-2 pl-9 pr-9 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3 top-2.5 text-[#8C8478] hover:text-[#F7F4EE]"
                        >
                          {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-[#C8C0B2] mb-1">Phone (WhatsApp)</label>
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0334-6565636"
                          className="w-full text-xs py-2 px-2.5 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#C8C0B2] mb-1">City in Pakistan</label>
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Rawalpindi"
                          className="w-full text-xs py-2 px-2.5 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={isLoading}
                      className="w-full py-2.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.14em] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      {isLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span>Create Customer Account</span>}
                    </button>
                  </form>
                )}
              </div>

              <div className="pt-2 text-[11px] text-[#B8B0A2] flex items-center gap-1.5 border-t border-white/10">
                <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>Nationwide Cash on Delivery (COD) across all cities of Pakistan</span>
              </div>
            </div>

            {/* SIDE 2: STORE ADMIN PORTAL */}
            <div className="p-5 sm:p-6 bg-[#0B0B0F] flex flex-col justify-between space-y-4">
              <div>
                <div className="flex items-center justify-between pb-3 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 bg-[#121216] border border-[#D4AF37]/40 text-[#D4AF37]">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                    <h4 className="font-serif text-sm sm:text-base font-semibold text-[#F7F4EE]">
                      As Store Admin / Staff
                    </h4>
                  </div>
                  <span className="text-[10px] uppercase font-bold tracking-[0.12em] px-2 py-0.5 bg-[#D4AF37] text-[#060608]">
                    Staff Only
                  </span>
                </div>

                {adminError && (
                  <div className="mt-3 bg-red-500/15 border border-red-500/30 p-2.5 text-xs text-red-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-300 shrink-0 mt-0.5" />
                    <p className="leading-tight">{adminError}</p>
                  </div>
                )}

                <form onSubmit={handleAdminLogin} className="space-y-3.5 mt-4">
                  {adminMfaRequired ? (
                    <>
                      <div className="p-2.5 bg-[#121216] border border-[#D4AF37]/40 text-xs text-[#F7F4EE] flex items-start gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#D4AF37] shrink-0 mt-0.5" />
                        <p className="leading-snug text-[#C8C0B2]">
                          {adminUseRecoveryCode
                            ? 'Enter one of your single-use recovery codes.'
                            : 'Enter the 6-digit verification code from your authenticator app.'}
                        </p>
                      </div>

                      {adminUseRecoveryCode ? (
                        <div>
                          <label htmlFor="modal-admin-recovery-code" className="block text-xs font-semibold text-[#C8C0B2] mb-1">
                            Single-Use Recovery Code *
                          </label>
                          <input
                            id="modal-admin-recovery-code"
                            type="text"
                            required
                            autoFocus
                            autoComplete="off"
                            value={adminRecoveryCode}
                            onChange={(e) => setAdminRecoveryCode(e.target.value.toUpperCase())}
                            placeholder="XXXX-XXXX-XXXX"
                            className="w-full text-xs py-2 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono tracking-widest uppercase"
                          />
                        </div>
                      ) : (
                        <div>
                          <label htmlFor="modal-admin-mfa-code" className="block text-xs font-semibold text-[#C8C0B2] mb-1">
                            6-Digit Authenticator Code *
                          </label>
                          <input
                            id="modal-admin-mfa-code"
                            type="text"
                            inputMode="numeric"
                            required
                            autoFocus
                            maxLength={8}
                            autoComplete="one-time-code"
                            value={adminMfaCode}
                            onChange={(e) => setAdminMfaCode(e.target.value.replace(/[^\d\s]/g, ''))}
                            placeholder="000000"
                            className="w-full text-sm py-2 px-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono tracking-[0.35em] text-center"
                          />
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={adminIsLoading}
                        className="w-full py-2.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.12em] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {adminIsLoading ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>Verify &amp; Open Admin Panel →</span>
                          </>
                        )}
                      </button>

                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setAdminUseRecoveryCode((prev) => !prev);
                            setAdminMfaCode('');
                            setAdminRecoveryCode('');
                            setAdminError('');
                          }}
                          className="font-semibold text-[#D4AF37] hover:text-[#E5C158] hover:underline"
                        >
                          {adminUseRecoveryCode ? 'Use authenticator code' : 'Use recovery code'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAdminMfaRequired(false);
                            setAdminUseRecoveryCode(false);
                            setAdminMfaCode('');
                            setAdminRecoveryCode('');
                            setAdminError('');
                          }}
                          className="text-[#B8B0A2] hover:text-[#F7F4EE]"
                        >
                          Back
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="modal-admin-username" className="block text-xs font-semibold text-[#C8C0B2] mb-1">
                          Admin Username / Staff Email *
                        </label>
                        <div className="relative">
                          <UserIcon className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8C8478]" />
                          <input
                            id="modal-admin-username"
                            type="text"
                            required
                            value={adminUsername}
                            onChange={(e) => setAdminUsername(e.target.value)}
                            placeholder="admin"
                            className="w-full text-xs py-2 pl-9 pr-3 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="modal-admin-password" className="block text-xs font-semibold text-[#C8C0B2] mb-1">
                          Admin Password *
                        </label>
                        <div className="relative">
                          <KeyRound className="w-3.5 h-3.5 absolute left-3 top-2.5 text-[#8C8478]" />
                          <input
                            id="modal-admin-password"
                            type={adminShowPassword ? 'text' : 'password'}
                            required
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            placeholder="••••••••"
                            className="w-full text-xs py-2 pl-9 pr-9 bg-[#121216] border border-white/15 text-[#F7F4EE] placeholder:text-[#8C8478] focus:outline-none focus:border-[#D4AF37] font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setAdminShowPassword(!adminShowPassword)}
                            aria-label={adminShowPassword ? 'Hide password' : 'Show password'}
                            className="absolute right-3 top-2.5 text-[#8C8478] hover:text-[#F7F4EE]"
                          >
                            {adminShowPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={adminIsLoading}
                        className="w-full py-2.5 px-4 bg-[#D4AF37] hover:bg-[#E5C158] text-[#060608] text-xs font-bold uppercase tracking-[0.12em] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        {adminIsLoading ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <>
                            <ShieldCheck className="w-4 h-4" />
                            <span>Sign In as Admin &amp; Open Panel →</span>
                          </>
                        )}
                      </button>
                    </>
                  )}
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
