import { loginImage } from '../services/diningImage';
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { validateLoginForm } from '../domain/serveqrLogic';
import { useServeQR } from '../store/ServeQRStore';
import { serveqrApi } from '../services/apiClient';
import { AUTH_FEEDBACK_DURATION_MS } from './authFeedback';

interface AuthLoginViewProps {
  role: 'super-admin' | 'restaurant-owner';
  onSuccess: () => void;
  onBack: () => void;
  onLoginPendingChange?: (pending: boolean) => void;
}

export function getInitialLoginCredentials(
  _role: 'super-admin' | 'restaurant-owner',
  _backendMode: boolean
): { email: string; password: string } {
  return { email: '', password: '' };
}

export const AuthLoginView: React.FC<AuthLoginViewProps> = ({
  role,
  onSuccess,
  onBack,
  onLoginPendingChange,
}) => {
  const {
    state,
    backendMode,
    authenticateWithBackend,
    completeOwnerInviteLogin,
    loginSuperAdmin,
    loginRestaurantOwner,
  } = useServeQR();
  const isSuperAdmin = role === 'super-admin';
  const inkColorClass = isSuperAdmin ? 'text-[#172B4D]' : 'text-[#161412]';
  const hoverInkColorClass = isSuperAdmin
    ? 'hover:text-[#172B4D]'
    : 'hover:text-[#161412]';
  const brandBackgroundClass = isSuperAdmin
    ? 'bg-[#172B4D] hover:bg-[#10203A]'
    : 'bg-[#161412] hover:bg-[#0E0D0C]';

  const [inviteToken, setInviteToken] = useState<string>(() => {
    if (typeof window === 'undefined' || role === 'super-admin') return '';
    return new URLSearchParams(window.location.search).get('invite')?.trim() || '';
  });
  const [inviteInfo, setInviteInfo] = useState<{
    restaurantId: string;
    restaurantName: string;
    ownerName: string;
    ownerEmail: string;
  } | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteConfirmPassword, setInviteConfirmPassword] = useState('');
  const [inviteSubmitting, setInviteSubmitting] = useState(false);

  useEffect(() => {
    if (isSuperAdmin || !backendMode || !inviteToken) return;
    let active = true;
    setInviteLoading(true);
    setInviteError(null);
    serveqrApi.auth
      .getInvite(inviteToken)
      .then((info) => {
        if (!active) return;
        setInviteInfo(info);
      })
      .catch((err) => {
        if (!active) return;
        setInviteError(
          err instanceof Error
            ? err.message
            : 'This onboarding invitation link is invalid or already completed.'
        );
      })
      .finally(() => {
        if (active) setInviteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [backendMode, inviteToken, isSuperAdmin]);

  const handleAcceptInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteToken) return;
    if (invitePassword.trim().length < 8) {
      setInviteError('Password must be at least 8 characters long.');
      return;
    }
    if (invitePassword !== inviteConfirmPassword) {
      setInviteError('Passwords do not match.');
      return;
    }
    setInviteSubmitting(true);
    setInviteError(null);
    const res = await completeOwnerInviteLogin(inviteToken, invitePassword);
    setInviteSubmitting(false);
    if (!res.ok) {
      setInviteError(res.error || 'Unable to activate workspace.');
      return;
    }
    onSuccess();
  };

  const initialCreds = getInitialLoginCredentials(role, backendMode);
  const [email, setEmail] = useState(initialCreds.email);
  const [password, setPassword] = useState(initialCreds.password);
  const [rememberMe, setRememberMe] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loginSuccess, setLoginSuccess] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetOtpRequested, setResetOtpRequested] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [resetResendCooldown, setResetResendCooldown] = useState(0);
  const [resetNotice, setResetNotice] = useState('');

  useEffect(() => {
    if (!showForgotModal || resetResendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResetResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [showForgotModal, resetResendCooldown]);

  const onSuccessRef = useRef(onSuccess);
  const onLoginPendingChangeRef = useRef(onLoginPendingChange);
  onSuccessRef.current = onSuccess;
  onLoginPendingChangeRef.current = onLoginPendingChange;

  useEffect(() => {
    if (!loginSuccess) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const delayMs = prefersReducedMotion ? 300 : 2000;
    const timer = window.setTimeout(() => {
      onLoginPendingChangeRef.current?.(false);
      onSuccessRef.current();
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [loginSuccess]);

  const finishSuccessfulLogin = () => {
    setSubmitting(false);
    setErrors({});
    setLoginSuccess(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateLoginForm(email, password);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setErrors({
        form: 'No internet connection. Please check your Wi-Fi or mobile data and try again.',
      });
      return;
    }

    onLoginPendingChange?.(true);

    if (backendMode) {
      setSubmitting(true);
      const res = await authenticateWithBackend(email, password, role);
      setSubmitting(false);
      if (!res.ok) {
        onLoginPendingChange?.(false);
        const isOfflineError =
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          /failed to fetch|networkerror|load failed|network request failed|err_internet_disconnected|econnrefused|timeout|unable to reach/i.test(
            res.error || ''
          );
        setErrors({
          form: isOfflineError
            ? 'No internet connection. Please check your Wi-Fi or mobile data and try again.'
            : res.error,
        });
        return;
      }
      finishSuccessfulLogin();
      return;
    }

    if (isSuperAdmin) {
      loginSuperAdmin(email);
      finishSuccessfulLogin();
      return;
    }

    const res = loginRestaurantOwner(email);
    if (!res.ok) {
      onLoginPendingChange?.(false);
      setErrors({ form: res.error });
      return;
    }
    finishSuccessfulLogin();
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetLoading) return;
    if (!resetEmail.trim() || !resetEmail.includes('@')) return;
    setResetError('');
    setResetNotice('');

    if (!backendMode) {
      setResetSent(true);
      return;
    }

    setResetLoading(true);
    try {
      if (!resetOtpRequested) {
        await serveqrApi.auth.requestPasswordReset(resetEmail.trim());
        setResetOtpRequested(true);
        setResetResendCooldown(30);
      } else {
        if (!/^\d{6}$/.test(resetOtp.trim())) {
          setResetError('Enter the 6-digit OTP sent to your email.');
          return;
        }
        if (resetNewPassword.length < 8) {
          setResetError('New password must be at least 8 characters long.');
          return;
        }
        await serveqrApi.auth.confirmPasswordReset({
          email: resetEmail.trim(),
          code: resetOtp.trim(),
          newPassword: resetNewPassword,
        });
        setResetSent(true);
      }
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to process password reset.');
    } finally {
      setResetLoading(false);
    }
  };

  const handleResendResetOtp = async () => {
    if (resetLoading || resetResendCooldown > 0) return;
    if (!backendMode || !resetEmail.trim() || !resetEmail.includes('@')) return;
    setResetError('');
    setResetNotice('');
    setResetLoading(true);
    try {
      await serveqrApi.auth.requestPasswordReset(resetEmail.trim());
      setResetResendCooldown(30);
      setResetNotice('A new 6-digit OTP has been dispatched if this account is active.');
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to resend reset OTP.');
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="select-none-ui flex h-[100dvh] items-center justify-center overflow-hidden overscroll-none touch-none md:touch-auto bg-[#111216] p-0 font-sans antialiased md:p-6 lg:p-8">
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="relative mx-auto flex h-full max-h-[100dvh] w-full max-w-[800px] flex-col overflow-hidden bg-[#F5F6F9] md:h-auto md:min-h-[460px] md:max-h-[calc(100dvh-3rem)] md:grid md:grid-cols-2 md:rounded-[36px] md:border md:border-stone-800 md:shadow-2xl"
      >
        <aside
          className={`relative z-10 flex min-h-[180px] w-full flex-1 flex-col justify-center bg-[#111216] px-5 py-4 text-center text-white sm:px-8 sm:py-5 md:z-10 md:h-auto md:max-h-none md:min-h-0 md:flex-auto md:overflow-visible md:rounded-b-none md:px-8 md:py-8 ${
            loginSuccess && !isDesktop ? 'overflow-visible rounded-none' : 'overflow-hidden rounded-b-[28px]'
          }`}
        >
          <motion.div
            key={isDesktop ? 'desktop-hero' : 'mobile-hero'}
            animate={
              loginSuccess
                ? isDesktop
                  ? { width: '200%' }
                  : {
                      width: '100%',
                      height: '100dvh',
                      borderBottomLeftRadius: [28, 28, 0],
                      borderBottomRightRadius: [28, 28, 0],
                    }
                : isDesktop
                  ? { width: '100%' }
                  : {
                      width: '100%',
                      height: '100%',
                      borderBottomLeftRadius: 28,
                      borderBottomRightRadius: 28,
                    }
            }
            transition={{
              duration: 1.6,
              delay: isDesktop || !loginSuccess ? 0 : 0.1,
              ease: [0.4, 0, 0.2, 1],
              borderBottomLeftRadius: {
                duration: 1.6,
                delay: isDesktop || !loginSuccess ? 0 : 0.1,
                times: loginSuccess && !isDesktop ? [0, 0.85, 1] : undefined,
                ease: [0.4, 0, 0.2, 1],
              },
              borderBottomRightRadius: {
                duration: 1.6,
                delay: isDesktop || !loginSuccess ? 0 : 0.1,
                times: loginSuccess && !isDesktop ? [0, 0.85, 1] : undefined,
                ease: [0.4, 0, 0.2, 1],
              },
            }}
            style={{ willChange: isDesktop ? 'width' : 'height' }}
            className="absolute inset-x-0 top-0 z-0 h-full w-full overflow-hidden md:overflow-visible md:bottom-0"
          >
            <img
              {...loginImage}
              alt="A table filled with freshly prepared dishes"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
              className="h-[100dvh] w-full min-w-full object-cover object-center brightness-[0.48] contrast-[1.08] md:h-full"
              loading="eager"
              decoding="async"
              fetchPriority="high"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#111216] via-[#111216]/55 to-black/60" />
            <div className="absolute inset-0 bg-black/10" />
            <div className="absolute -bottom-28 -left-20 h-72 w-72 rounded-full bg-amber-500/10 blur-3xl" />
          </motion.div>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={onBack}
              className="absolute left-5 top-5 z-10 inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-medium text-slate-300 transition-colors hover:text-white md:left-6 md:top-6"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Buffet QR</span>
            </button>
          )}

          <div
            className={`relative z-10 mx-auto transition-all duration-300 ease-out ${
              loginSuccess ? 'w-full max-w-none' : 'max-w-md'
            }`}
          >
            <AnimatePresence mode="wait">
              {!loginSuccess && (
                <motion.div
                  key="login-hero-copy"
                  initial={{ opacity: 1 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2 }}
                >
                  <h2 className="font-display text-xl font-extrabold leading-tight tracking-tight text-white sm:text-3xl md:text-4xl">
                    {isSuperAdmin ? 'Your platform, in control.' : 'Everything your restaurant needs.'}
                  </h2>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </aside>

        {loginSuccess && (
          <motion.div
            key="mobile-login-welcome"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.45, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-none fixed inset-0 z-40 flex flex-col items-center justify-center space-y-2 px-6 text-center md:hidden"
          >
            <CheckCircle2 className="mb-1 h-11 w-11 text-emerald-400" />
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-white">
              Welcome Back!
            </h2>
            <p className="text-sm font-medium text-slate-200">
              Your restaurant workspace is ready.
            </p>
          </motion.div>
        )}

        {loginSuccess && (
          <motion.div
            key="desktop-login-welcome"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.5, delay: 0.4, ease: 'easeOut' }}
            className="pointer-events-none hidden md:absolute md:inset-0 md:z-30 md:flex md:flex-col md:items-center md:justify-center md:text-center md:space-y-2"
          >
            <CheckCircle2 className="h-11 w-11 text-emerald-400 mb-1" />
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-white">
              Welcome Back!
            </h2>
            <p className="text-sm font-medium text-slate-200">
              Your restaurant workspace is ready.
            </p>
          </motion.div>
        )}

        <main
          className={`relative z-20 flex min-h-0 w-full flex-none flex-col items-center justify-center overflow-hidden rounded-t-[28px] px-5 pt-6 pb-24 transition-all duration-300 ease-out sm:px-8 md:min-h-0 md:flex-1 md:rounded-none md:rounded-r-[36px] md:p-6 ${
            loginSuccess
              ? 'pointer-events-none -translate-y-3 opacity-0 bg-[#F5F6F9] md:translate-y-0 md:opacity-100 md:bg-transparent'
              : 'bg-[#F5F6F9] opacity-100'
          }`}
        >
          <div
            className={`mx-auto w-full max-w-md ${loginSuccess ? 'md:hidden' : ''}`}
          >
            {!isSuperAdmin && backendMode && inviteToken ? (
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-[#087F5B]">Onboarding Activation</p>
                  <h1 className={`mt-1 font-display text-xl font-bold ${inkColorClass} sm:text-2xl`}>
                    Set Your Permanent Password
                  </h1>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-600 sm:text-xs">
                    {inviteLoading
                      ? 'Verifying onboarding invitation...'
                      : inviteInfo
                        ? `Activate your owner workspace for ${inviteInfo.restaurantName} (${inviteInfo.ownerEmail}).`
                        : 'Activate your newly provisioned restaurant owner workspace.'}
                  </p>
                </div>

                {inviteError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 shadow-sm"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                      !
                    </span>
                    <span className="min-w-0 flex-1 leading-snug">{inviteError}</span>
                  </div>
                )}

                {inviteInfo && (
                  <form onSubmit={handleAcceptInviteSubmit} className="space-y-3">
                    <div>
                      <label
                        htmlFor="invite-pw"
                        className="mb-1.5 block text-xs font-semibold text-slate-600"
                      >
                        New Password
                      </label>
                      <input
                        id="invite-pw"
                        type="password"
                        minLength={8}
                        required
                        value={invitePassword}
                        onChange={(e) => setInvitePassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="min-h-10 w-full rounded-xl border border-transparent bg-[#EEF2F6] px-3.5 py-2 text-sm focus:border-black/25 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black/10"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="invite-pw-confirm"
                        className="mb-1.5 block text-xs font-semibold text-slate-600"
                      >
                        Confirm Password
                      </label>
                      <input
                        id="invite-pw-confirm"
                        type="password"
                        minLength={8}
                        required
                        value={inviteConfirmPassword}
                        onChange={(e) => setInviteConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="min-h-10 w-full rounded-xl border border-transparent bg-[#EEF2F6] px-3.5 py-2 text-sm focus:border-black/25 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black/10"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={inviteSubmitting}
                      className={`min-h-10 w-full rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors disabled:control-inverse-muted ${brandBackgroundClass}`}
                    >
                      {inviteSubmitting ? 'Activating Workspace...' : 'Set Password & Sign In'}
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => setInviteToken('')}
                  className={`w-full py-2 text-xs font-medium text-slate-600 ${hoverInkColorClass} cursor-pointer`}
                >
                  Use standard email &amp; password login instead
                </button>
              </div>
            ) : (
              <>
                <div className="mb-1 sm:mb-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#087F5B]">
                    {isSuperAdmin ? 'Platform Governance' : 'Restaurant Workspace'}
                  </p>
                  <h1 className={`mt-0.5 font-display text-lg font-bold ${inkColorClass} sm:mt-1 sm:text-2xl`}>
                    {isSuperAdmin ? 'Super Admin Login' : 'Restaurant Owner Login'}
                  </h1>
                  {isSuperAdmin && (
                    <p className="mt-1 hidden text-[11px] leading-snug text-slate-600 sm:block sm:text-xs">
                      Sign in to manage registered restaurants, subscriptions, and platform analytics.
                    </p>
                  )}
                </div>

                <form onSubmit={handleSubmit} noValidate className="space-y-1 sm:space-y-3">
                  <div>
                    <label
                      htmlFor="login-email"
                      className="mb-0.5 block text-[11px] font-semibold text-slate-600 sm:mb-1"
                    >
                      Email
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-email"
                        type="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (errors.email || errors.form) setErrors({});
                        }}
                        placeholder={errors.email || 'Email address'}
                        autoComplete="email"
                        className={`min-h-[48px] w-full rounded-2xl border bg-[#EEF2F6] py-3 pl-10 pr-3.5 text-sm focus:border-black/25 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black/10 sm:min-h-11 sm:py-2.5 ${errors.email ? 'border-amber-400 placeholder:text-amber-700' : 'border-transparent'
                          }`}
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="login-password"
                      className="mb-0.5 block text-[11px] font-semibold text-slate-600 sm:mb-1"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (errors.password || errors.form) setErrors({});
                        }}
                        placeholder={errors.password || 'Password'}
                        autoComplete="current-password"
                        className={`min-h-[48px] w-full rounded-2xl border bg-[#EEF2F6] py-3 pl-10 pr-10 text-sm focus:border-black/25 focus:bg-white focus:outline-none focus:ring-1 focus:ring-black/10 sm:min-h-11 sm:py-2.5 ${errors.password ? 'border-amber-400 placeholder:text-amber-700' : 'border-transparent'
                          }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2 min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between">
                    <label className="inline-flex cursor-pointer select-none items-center gap-2 text-xs text-slate-600">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-[#087F5B] focus:ring-[#087F5B]"
                      />
                      Remember me
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetEmail(email);
                        setResetOtp('');
                        setResetNewPassword('');
                        setResetError('');
                        setResetOtpRequested(false);
                        setResetSent(false);
                        setResetResendCooldown(0);
                        setResetNotice('');
                        setShowForgotModal(true);
                      }}
                      className="cursor-pointer text-xs font-medium text-[#087F5B] hover:text-[#06674A]"
                    >
                      Forgot password?
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || loginSuccess}
                    className={`inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 sm:min-h-11 ${brandBackgroundClass
                      } ${submitting ? 'disabled:control-inverse-muted' : ''} ${loginSuccess ? 'pointer-events-none' : ''
                      } focus-visible:ring-[#161412]`}
                  >
                    {submitting ? (
                      'Authenticating...'
                    ) : (
                      <span className={loginSuccess ? 'button-success-enter' : undefined} aria-live="polite">
                        {loginSuccess ? 'Success!' : 'Sign In'}
                      </span>
                    )}
                    {!submitting &&
                      (loginSuccess ? (
                        <CheckCircle2 className="h-4 w-4 text-amber-400 button-success-enter" />
                      ) : (
                        <ArrowRight className="h-4 w-4 text-amber-400" />
                      ))}
                  </button>
                </form>

                {!isSuperAdmin && !backendMode && (
                  <div className="mt-3 border-t border-slate-100 pt-2.5">
                    <p className="mb-1.5 text-[10px] font-medium text-slate-500">
                      Quick-fill demo restaurant owner workspace:
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {state.restaurants.slice(0, 5).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setEmail(r.ownerEmail);
                            setPassword(r.ownerEmail === 'testing@mydeen.com' ? 'test123' : 'serveqr2026');
                            setErrors({});
                          }}
                          className="flex min-h-9 w-full cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-left text-[10px] transition-colors hover:border-[#087F5B]/50 hover:bg-slate-50"
                        >
                          <span className="min-w-0 flex-1">
                            <span className={`block truncate font-semibold ${inkColorClass}`}>
                              {r.name} ({r.ownerName})
                              {r.subscriptionStatus !== 'ACTIVE' && (
                                <span className="ml-1 font-mono text-amber-700">
                                  [{r.subscriptionStatus}]
                                </span>
                              )}
                            </span>
                            <span className="block truncate font-mono text-[9px] text-slate-500">
                              {r.ownerEmail}
                            </span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </motion.div>

      {errors.form && (
        <div className="pointer-events-none fixed inset-x-4 top-4 z-40 flex justify-center">
          <div
            role="alert"
            className="pointer-events-auto flex w-full max-w-sm items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-800 shadow-lg"
          >
            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-50 text-xs font-bold text-amber-600">
              !
            </span>
            <span className="min-w-0 flex-1 leading-snug">{errors.form}</span>
          </div>
        </div>
      )}

      {showForgotModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="forgot-pw-title"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl p-4 sm:p-6 shadow-2xl max-h-[90dvh] flex flex-col">
            <h2 id="forgot-pw-title" className={`font-display text-lg font-bold ${inkColorClass}`}>
              Reset Password
            </h2>
            {resetSent ? (
              <div className="mt-4">
                <div className="flex items-start gap-2.5 text-sm text-[#087F5B]">
                  <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                  <p>
                    {backendMode ? (
                      <>
                        Password updated for <span className="font-mono font-medium">{resetEmail}</span>.
                        You can now sign in with your new password.
                      </>
                    ) : (
                      <>
                        A secure password setup link has been queued for{' '}
                        <span className="font-mono font-medium">{resetEmail}</span>.
                      </>
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className={`mt-5 w-full py-2.5 px-4 min-h-[44px] text-sm font-semibold text-white ${brandBackgroundClass} rounded-lg cursor-pointer`}
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleForgotSubmit} className="mt-3 space-y-4">
                <p className="text-xs sm:text-sm text-slate-600">
                  {backendMode
                    ? resetOtpRequested
                      ? 'Enter the 6-digit verification OTP sent to your email along with your new password.'
                      : 'Enter your registered email address to receive a 6-digit password reset OTP.'
                    : 'Enter your account email and we will generate a secure password reset invitation.'}
                </p>
                <div>
                  <label htmlFor="reset-email" className="block text-xs sm:text-sm font-medium text-[#202938] mb-1">
                    Email address
                  </label>
                  <input
                    id="reset-email"
                    type="email"
                    required
                    disabled={backendMode && resetOtpRequested}
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className="w-full px-3.5 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
                  />
                </div>
                {backendMode && resetOtpRequested && (
                  <>
                    <div className={`px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs ${inkColorClass}`}>
                      {resetNotice ? (
                        resetNotice
                      ) : (
                        <>
                          If an active account exists for{' '}
                          <span className="font-mono font-semibold">{resetEmail}</span>, a 6-digit OTP has
                          been dispatched.
                        </>
                      )}
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="reset-otp" className="block text-xs sm:text-sm font-medium text-[#202938]">
                          6-digit Verification OTP
                        </label>
                        <button
                          type="button"
                          disabled={resetLoading || resetResendCooldown > 0}
                          onClick={handleResendResetOtp}
                          className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] disabled:control-muted cursor-pointer"
                        >
                          {resetResendCooldown > 0 ? `Resend OTP (${resetResendCooldown}s)` : 'Resend OTP'}
                        </button>
                      </div>
                      <input
                        id="reset-otp"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={resetOtp}
                        onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit OTP"
                        className="w-full px-3.5 py-2 min-h-[42px] text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reset-new-password" className="block text-xs sm:text-sm font-medium text-[#202938] mb-1">
                        New Password (min 8 chars)
                      </label>
                      <input
                        id="reset-new-password"
                        type="password"
                        minLength={8}
                        required
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="Enter new password"
                        className="w-full px-3.5 py-2 min-h-[42px] text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
                      />
                    </div>
                  </>
                )}
                {resetError && (
                  <p role="alert" className="text-xs text-red-600">
                    {resetError}
                  </p>
                )}
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowForgotModal(false)}
                    className="px-3.5 py-2 min-h-[44px] text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={resetLoading}
                    className={`min-h-[44px] cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:control-inverse-muted ${brandBackgroundClass}`}
                  >
                    {resetLoading
                      ? 'Please wait...'
                      : backendMode
                        ? resetOtpRequested
                          ? 'Verify & Reset Password'
                          : 'Send Reset OTP'
                        : 'Send Reset Link'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
