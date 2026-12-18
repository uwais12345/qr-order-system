import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AlertTriangle, CheckCircle2, Eye, EyeOff, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { ServeQRLogo } from '../../components/ServeQRLogo';
import { ApiError, isBackendApiEnabled, serveqrApi } from '../../services/apiClient';
import { useServeQR } from '../../store/ServeQRStore';
import { MarketingLink, type NavigateFn } from '../marketing/MarketingLayout';
import { usePageMeta } from '../marketing/usePageMeta';

interface InviteInfo {
  restaurantName: string;
  restaurantPublicId?: string | null;
  ownerName: string;
  ownerEmail: string;
  expiresAt?: string | null;
}

export function evaluatePassword(pw: string) {
  const checks = [
    { ok: pw.length >= 8, label: 'At least 8 characters' },
    { ok: /[A-Za-z]/.test(pw) && /\d/.test(pw), label: 'Letters and numbers' },
    { ok: /[A-Z]/.test(pw) && /[a-z]/.test(pw), label: 'Upper and lower case' },
    { ok: /[^A-Za-z0-9]/.test(pw), label: 'A symbol (e.g. ! @ #)' },
  ];
  const score = checks.filter((c) => c.ok).length;
  return { checks, score, acceptable: checks[0].ok && checks[1].ok && pw.length <= 128 };
}

function readTokenFromUrl(): string {
  if (typeof window === 'undefined') return '';
  return new URLSearchParams(window.location.search).get('token')?.trim() ?? '';
}

export const ActivateAccountPage: React.FC<{ onNavigate: NavigateFn }> = ({ onNavigate }) => {
  usePageMeta({
    title: 'Activate Your Account',
    description: 'Set your password to activate your Buffet QR restaurant workspace.',
    path: '/activate-account',
    noindex: true,
  });

  const { completeOwnerInviteLogin } = useServeQR();
  // Capture the single-use token once, then strip it from the address bar/history.
  const [token] = useState(readTokenFromUrl);
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'invalid' | 'expired' | 'done'>(token ? 'loading' : 'invalid');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (token) {
      try {
        window.history.replaceState(window.history.state, '', '/activate-account');
      } catch {
        // ignore
      }
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    if (!isBackendApiEnabled()) {
      setStatus('invalid');
      setLoadError('Account activation requires the Buffet QR backend.');
      return;
    }
    let active = true;
    serveqrApi.auth
      .getInvite(token)
      .then((data) => {
        if (!active) return;
        setInfo(data);
        setStatus('ready');
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiError && err.statusCode === 410) {
          setStatus('expired');
        } else {
          setStatus('invalid');
          setLoadError(err instanceof Error ? err.message : null);
        }
      });
    return () => {
      active = false;
    };
  }, [token]);

  const strength = evaluatePassword(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    if (!strength.acceptable) {
      setFormError('Choose a password with at least 8 characters, including letters and numbers.');
      return;
    }
    if (password !== confirm) {
      setFormError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    const result = await completeOwnerInviteLogin(token, password);
    setSubmitting(false);
    if (!result.ok) {
      if (/expired/i.test(result.error ?? '')) {
        setStatus('expired');
        return;
      }
      setFormError(result.error ?? 'Unable to activate your account. Please try again.');
      return;
    }
    setStatus('done');
    window.setTimeout(() => onNavigate('/restaurant/dashboard', { replace: true }), 1200);
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,rgba(8,127,91,0.10),transparent_60%)] bg-[#F7FAF9] px-4 py-12">
      <MarketingLink to="/" onNavigate={onNavigate} className="mb-8 rounded-lg" aria-label="Buffet QR home">
        <ServeQRLogo size="md" darkColor="#161412" />
      </MarketingLink>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-7 shadow-[0_30px_80px_-40px_rgba(15,23,42,0.35)] sm:p-8"
      >
        {status === 'loading' && (
          <div className="flex items-center justify-center gap-3 py-10 text-sm text-slate-600" role="status">
            <Loader2 className="h-5 w-5 animate-spin text-[#087F5B]" aria-hidden="true" /> Verifying your activation link…
          </div>
        )}

        {(status === 'invalid' || status === 'expired') && (
          <div className="text-center" role="alert">
            <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50">
              <AlertTriangle className="h-7 w-7 text-amber-600" aria-hidden="true" />
            </span>
            <h1 className="mt-5 font-display text-xl font-bold text-[#121614]">
              {status === 'expired' ? 'This activation link has expired' : 'This activation link is not valid'}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              {status === 'expired'
                ? 'For your security, activation links expire. Please contact the Buffet QR team and we will send you a new link.'
                : loadError && !/could not be found/i.test(loadError)
                ? loadError
                : 'The link may have already been used or copied incorrectly. If you already set your password, simply log in.'}
            </p>
            <div className="mt-6 grid gap-2 sm:grid-cols-2">
              <MarketingLink
                to="/login"
                onNavigate={onNavigate}
                className="rounded-xl bg-[#121614] px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-black"
              >
                Go to login
              </MarketingLink>
              <MarketingLink
                to="/contact"
                onNavigate={onNavigate}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-center text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Contact support
              </MarketingLink>
            </div>
          </div>
        )}

        {status === 'done' && (
          <div className="py-6 text-center" role="status">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#087F5B]" aria-hidden="true" />
            <h1 className="mt-4 font-display text-xl font-bold text-[#121614]">Account activated!</h1>
            <p className="mt-2 text-sm text-slate-600">Taking you to your restaurant dashboard…</p>
          </div>
        )}

        {status === 'ready' && info && (
          <>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#087F5B]">Activate account</p>
            <h1 className="mt-2 font-display text-2xl font-extrabold text-[#121614]">Welcome, {info.ownerName}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Set a password for <strong>{info.ownerEmail}</strong> to activate <strong>{info.restaurantName}</strong>
              {info.restaurantPublicId ? (
                <>
                  {' '}
                  (ID <span className="font-mono">{info.restaurantPublicId}</span>)
                </>
              ) : null}
              .
            </p>

            {formError && (
              <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate>
              {/* Lets password managers associate the new password with the account. */}
              <input type="email" name="username" autoComplete="username" value={info.ownerEmail} readOnly hidden />
              <div>
                <label htmlFor="activate-password" className="block text-sm font-semibold text-slate-800">
                  New password
                </label>
                <div className="relative mt-1.5">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    id="activate-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    maxLength={128}
                    aria-describedby="password-rules"
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-10 text-sm outline-none focus:border-[#087F5B] focus:ring-4 focus:ring-emerald-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-2 flex gap-1" aria-hidden="true">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={`h-1.5 flex-1 rounded-full ${
                        i < strength.score ? (strength.score >= 3 ? 'bg-emerald-500' : 'bg-amber-400') : 'bg-slate-200'
                      }`}
                    />
                  ))}
                </div>
                <ul id="password-rules" className="mt-2 grid grid-cols-2 gap-1 text-xs">
                  {strength.checks.map((c) => (
                    <li key={c.label} className={c.ok ? 'text-emerald-700' : 'text-slate-500'}>
                      {c.ok ? '✓' : '•'} {c.label}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <label htmlFor="activate-confirm" className="block text-sm font-semibold text-slate-800">
                  Confirm password
                </label>
                <div className="relative mt-1.5">
                  <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                  <input
                    id="activate-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirm}
                    onChange={(e) => setConfirm(e.target.value)}
                    maxLength={128}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-[#087F5B] focus:ring-4 focus:ring-emerald-100"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-5 py-3 text-sm font-semibold text-white hover:bg-[#06674A] disabled:control-inverse-muted"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                Activate account & open dashboard
              </button>
              {info.expiresAt && (
                <p className="text-center text-xs text-slate-500">
                  This link expires on {new Date(info.expiresAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}.
                </p>
              )}
            </form>
          </>
        )}
      </motion.div>
    </div>
  );
};

export default ActivateAccountPage;
