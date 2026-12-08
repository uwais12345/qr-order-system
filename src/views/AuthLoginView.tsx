import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { ServeQRLogo } from '../components/ServeQRLogo';
import { validateLoginForm } from '../domain/serveqrLogic';
import { useServeQR } from '../store/ServeQRStore';
import { serveqrApi } from '../services/apiClient';

interface AuthLoginViewProps {
  role: 'super-admin' | 'restaurant-owner';
  onSuccess: () => void;
  onBack: () => void;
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
  const brandBackgroundClass = isSuperAdmin ? 'bg-[#172B4D]' : 'bg-[#161412]';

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
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetOtpRequested, setResetOtpRequested] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateLoginForm(email, password);
    if (Object.keys(validation).length > 0) {
      setErrors(validation);
      return;
    }

    if (backendMode) {
      setSubmitting(true);
      const res = await authenticateWithBackend(email, password, role);
      setSubmitting(false);
      if (!res.ok) {
        setErrors({ form: res.error });
        return;
      }
      setErrors({});
      onSuccess();
      return;
    }

    if (isSuperAdmin) {
      loginSuperAdmin(email);
      setErrors({});
      onSuccess();
      return;
    }

    const res = loginRestaurantOwner(email);
    if (!res.ok) {
      setErrors({ form: res.error });
      return;
    }
    setErrors({});
    onSuccess();
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim() || !resetEmail.includes('@')) return;
    setResetError('');

    if (!backendMode) {
      setResetSent(true);
      return;
    }

    setResetLoading(true);
    try {
      if (!resetOtpRequested) {
        await serveqrApi.auth.requestPasswordReset(resetEmail.trim());
        setResetOtpRequested(true);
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
    if (!backendMode || !resetEmail.trim() || !resetEmail.includes('@')) return;
    setResetError('');
    setResetLoading(true);
    try {
      await serveqrApi.auth.requestPasswordReset(resetEmail.trim());
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to resend reset OTP.');
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F9FC] flex flex-col">
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className={`inline-flex items-center gap-2 text-sm font-medium text-slate-600 ${hoverInkColorClass} cursor-pointer min-h-[44px]`}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to ServeQR</span>
        </button>
        <ServeQRLogo size="sm" darkColor={isSuperAdmin ? '#172B4D' : '#161412'} />
      </header>

      <main className="flex-1 flex items-center justify-center p-3 sm:p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-5 sm:p-8 shadow-xs">
          {!isSuperAdmin && backendMode && inviteToken ? (
            <div className="space-y-5">
              <div>
                <p className="text-xs font-semibold text-[#087F5B]">Onboarding Activation</p>
                <h1 className={`font-display text-xl sm:text-2xl font-bold ${inkColorClass} mt-1`}>
                  Set Your Permanent Password
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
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
                  className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-800 shadow-2xs"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-600">
                    !
                  </span>
                  <span className="min-w-0 flex-1 leading-snug">{inviteError}</span>
                </div>
              )}

              {inviteInfo && (
                <form onSubmit={handleAcceptInviteSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="invite-pw"
                      className="block text-sm font-medium text-[#202938] mb-1.5"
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
                      className="w-full px-3.5 py-2.5 min-h-[42px] text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="invite-pw-confirm"
                      className="block text-sm font-medium text-[#202938] mb-1.5"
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
                      className="w-full px-3.5 py-2.5 min-h-[42px] text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={inviteSubmitting}
                    className="w-full py-2.5 px-4 min-h-[44px] text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:opacity-60 rounded-lg cursor-pointer"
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
              <div className="mb-6">
                <p className="text-xs font-semibold text-[#087F5B]">
                  {isSuperAdmin ? 'Platform Governance' : 'Restaurant Workspace'}
                </p>
                <h1 className={`font-display text-xl sm:text-2xl font-bold ${inkColorClass} mt-1`}>
                  {isSuperAdmin ? 'Super Admin Login' : 'Restaurant Owner Login'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
                  {isSuperAdmin
                    ? 'Sign in to manage registered restaurants, subscriptions, and platform analytics.'
                    : 'Sign in with your onboarding email to manage your menu, tables, QR codes, KDS, and billing.'}
                </p>
              </div>

          {errors.form && (
            <div
              role="alert"
              className="mb-5 flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-800 shadow-2xs"
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-50 text-xs font-bold text-amber-600">
                !
              </span>
              <span className="min-w-0 flex-1 leading-snug">{errors.form}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-sm font-medium text-[#202938] mb-1.5"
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
                  placeholder={isSuperAdmin ? 'admin@serveqr.io' : 'owner@restaurant.in'}
                  autoComplete="email"
                  className={`w-full pl-10 pr-3.5 py-2.5 min-h-[42px] text-sm rounded-lg border bg-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B] ${
                    errors.email ? 'border-red-400' : 'border-slate-300'
                  }`}
                />
              </div>
              {errors.email && <p className="mt-1 text-xs text-red-600">{errors.email}</p>}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-[#202938] mb-1.5"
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
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className={`w-full pl-10 pr-10 py-2.5 min-h-[42px] text-sm rounded-lg border bg-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]/25 focus:border-[#087F5B] ${
                    errors.password ? 'border-red-400' : 'border-slate-300'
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
              {errors.password && <p className="mt-1 text-xs text-red-600">{errors.password}</p>}
            </div>

            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex items-center gap-2 text-sm text-slate-600 cursor-pointer select-none">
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
                  setShowForgotModal(true);
                }}
                className="text-sm font-medium text-[#087F5B] hover:text-[#06674A] cursor-pointer"
              >
                Forgot password?
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 min-h-[44px] text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:opacity-60 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B] focus-visible:ring-offset-2"
            >
              {submitting
                ? 'Authenticating...'
                : isSuperAdmin
                ? 'Login to Super Admin'
                : 'Login to Restaurant Dashboard'}
            </button>
          </form>

          {!isSuperAdmin && !backendMode && (
            <div className="mt-6 pt-5 border-t border-slate-100">
              <p className="text-xs font-medium text-slate-500 mb-2.5">
                Quick-fill demo restaurant owner workspace:
              </p>
              <div className="space-y-2">
                {state.restaurants.slice(0, 5).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setEmail(r.ownerEmail);
                      setPassword(r.ownerEmail === 'testing@mydeen.com' ? 'test123' : 'serveqr2026');
                      setErrors({});
                    }}
                    className="w-full text-left px-3 py-2 min-h-[44px] rounded-lg border border-slate-200 hover:border-[#087F5B]/50 hover:bg-slate-50 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className={`text-xs font-semibold ${inkColorClass} truncate`}>
                      {r.name} ({r.ownerName})
                      {r.subscriptionStatus !== 'ACTIVE' && (
                        <span className="ml-1.5 text-[10px] font-mono text-amber-700">
                          [{r.subscriptionStatus}]
                        </span>
                      )}
                    </span>
                    <span className="text-xs font-mono text-slate-500 truncate">
                      {r.ownerEmail}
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
                      If an active account exists for{' '}
                      <span className="font-mono font-semibold">{resetEmail}</span>, a 6-digit OTP has
                      been dispatched.
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="reset-otp" className="block text-xs sm:text-sm font-medium text-[#202938]">
                          6-digit Verification OTP
                        </label>
                        <button
                          type="button"
                          disabled={resetLoading}
                          onClick={handleResendResetOtp}
                          className="text-xs font-semibold text-[#087F5B] hover:text-[#06674A] disabled:opacity-60 cursor-pointer"
                        >
                          Resend OTP
                        </button>
                      </div>
                      <input
                        id="reset-otp"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={resetOtp}
                        onChange={(e) => setResetOtp(e.target.value)}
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
                    className="px-4 py-2 min-h-[44px] text-sm font-semibold text-white bg-[#087F5B] hover:bg-[#06674A] disabled:opacity-60 rounded-lg cursor-pointer"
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
