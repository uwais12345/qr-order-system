import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { CalendarCheck2, CheckCircle2, Loader2, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { ApiError, isBackendApiEnabled, serveqrApi } from '../../services/apiClient';
import { reportMarketingLead } from '../../services/marketingAnalytics';
import { MarketingLink, type NavigateFn } from './MarketingLayout';
import { PublicPageLayout } from './PublicPageLayout';
import { RESTAURANT_TYPES } from './marketingContent';
import { usePageMeta } from './usePageMeta';

const SUBMISSION_KEY = 'buffetqr_demo_submission';

interface FormState {
  businessName: string;
  ownerName: string;
  email: string;
  phone: string;
  branchCount: string;
  restaurantType: string;
  requirements: string;
  website: string; // honeypot
}

type FieldErrors = Partial<Record<keyof FormState, string>>;

const EMPTY_FORM: FormState = {
  businessName: '',
  ownerName: '',
  email: '',
  phone: '',
  branchCount: '1',
  restaurantType: '',
  requirements: '',
  website: '',
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PERSON_NAME_REGEX = /^[\p{L}][\p{L}\p{M} .'-]*$/u;

/** Mirrors backend validation (demo.schema.ts) so users get instant feedback. */
export function validateDemoForm(form: FormState): FieldErrors {
  const errors: FieldErrors = {};
  const name = form.businessName.trim();
  if (name.length < 2) errors.businessName = 'Enter your restaurant or business name.';
  else if (name.length > 120) errors.businessName = 'Business name must be 120 characters or fewer.';

  const owner = form.ownerName.trim();
  if (owner.length < 2) errors.ownerName = "Enter the owner's full name.";
  else if (owner.length > 80 || !PERSON_NAME_REGEX.test(owner)) errors.ownerName = 'Use letters, spaces, dots, apostrophes or hyphens only.';

  const email = form.email.trim();
  if (!EMAIL_REGEX.test(email) || email.length > 160) errors.email = 'Enter a valid email address.';

  const digits = form.phone.replace(/\D/g, '');
  const compact = form.phone.replace(/[\s()-]/g, '');
  const indian = digits.length === 10 ? digits : digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : '';
  if (!(/^[6-9]\d{9}$/.test(indian) || /^\+[1-9]\d{7,14}$/.test(compact))) {
    errors.phone = 'Enter a valid 10-digit mobile number, or an international number starting with +.';
  }

  const branches = Number(form.branchCount);
  if (!Number.isInteger(branches) || branches < 1) errors.branchCount = 'Enter at least 1 branch.';
  else if (branches > 500) errors.branchCount = 'For more than 500 branches please contact us directly.';

  if (!RESTAURANT_TYPES.includes(form.restaurantType)) errors.restaurantType = 'Select your restaurant type.';
  if (form.requirements.length > 2000) errors.requirements = 'Please keep this under 2000 characters.';
  return errors;
}

const inputClass = (hasError: boolean) =>
  `mt-1.5 w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#121614] shadow-sm outline-none transition placeholder:text-slate-400 focus:ring-4 ${
    hasError
      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100'
      : 'border-slate-300 focus:border-[#087F5B] focus:ring-emerald-100'
  }`;

const Field: React.FC<{
  id: keyof FormState;
  label: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}> = ({ id, label, error, hint, required = true, children, className }) => (
  <div className={className}>
    <label htmlFor={`demo-${id}`} className="block text-sm font-semibold text-slate-800">
      {label} {required ? <span className="text-rose-600" aria-hidden="true">*</span> : <span className="font-normal text-slate-400">(optional)</span>}
    </label>
    {children}
    {error ? (
      <p id={`demo-${id}-error`} role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
        {error}
      </p>
    ) : hint ? (
      <p id={`demo-${id}-hint`} className="mt-1.5 text-xs text-slate-500">
        {hint}
      </p>
    ) : null}
  </div>
);

export const BookDemoPage: React.FC<{ pathname: string; onNavigate: NavigateFn }> = ({ pathname, onNavigate }) => {
  usePageMeta({
    title: 'Book a Free Demo',
    description: 'Request a BuffetQR demo for your restaurant and discuss onboarding with our team.',
    path: '/book-demo',
  });

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const backendMode = isBackendApiEnabled();

  const update = (key: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const value = e.target.value;
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setServerError(null);
    const nextErrors = validateDemoForm(form);
    setErrors(nextErrors);
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      formRef.current?.querySelector<HTMLElement>(`#demo-${firstInvalid}`)?.focus();
      return;
    }
    if (!backendMode) {
      setServerError('Demo requests require the Buffet QR backend. Set VITE_USE_BACKEND_API=true and start the API server.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await serveqrApi.saas.submitDemoRequest({
        businessName: form.businessName.trim(),
        ownerName: form.ownerName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        branchCount: Number(form.branchCount),
        restaurantType: form.restaurantType,
        requirements: form.requirements.trim() || undefined,
        website: form.website || undefined,
      });
      reportMarketingLead();
      try {
        window.sessionStorage.setItem(
          SUBMISSION_KEY,
          JSON.stringify({
            referenceCode: result.referenceCode,
            email: form.email.trim().toLowerCase(),
            businessName: form.businessName.trim(),
          })
        );
      } catch {
        // storage unavailable: confirmation page shows a generic message
      }
      onNavigate('/book-demo/success', { replace: true });
    } catch (err) {
      if (err instanceof ApiError && Array.isArray(err.details)) {
        const fieldErrors: FieldErrors = {};
        for (const issue of err.details as { path: string; message: string }[]) {
          const key = issue.path as keyof FormState;
          if (key in EMPTY_FORM && !fieldErrors[key]) fieldErrors[key] = issue.message;
        }
        if (Object.keys(fieldErrors).length) {
          setErrors(fieldErrors);
          setSubmitting(false);
          return;
        }
      }
      setServerError(err instanceof Error ? err.message : 'We could not submit your request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const describedBy = (key: keyof FormState, hasHint = false) =>
    errors[key] ? `demo-${key}-error` : hasHint ? `demo-${key}-hint` : undefined;

  return (
    <PublicPageLayout page={pathname} onNavigate={onNavigate}>
      <main id="main-content" className="demo-request-page">
      <section className="relative overflow-hidden bg-[#F7FAF9]">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(8,127,91,0.10),transparent_55%)]" />
        <div className="relative mx-auto grid max-w-7xl gap-12 px-4 py-14 sm:px-6 lg:grid-cols-5 lg:px-8 lg:py-20">
          <div className="lg:col-span-2">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#087F5B]">Free demo</p>
            <h1 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-[#121614] sm:text-4xl">
              See Buffet QR in action for your restaurant
            </h1>
            <p className="mt-4 text-lg leading-relaxed text-slate-600">
              Tell us a little about your business. Our team will review your request and explain the next steps.
            </p>
            <ol className="mt-8 space-y-5">
              {[
                { icon: CalendarCheck2, title: 'Submit your request', body: 'Share your restaurant details with our team.' },
                { icon: Mail, title: 'We review & approve', body: 'Our team reviews your request.' },
                { icon: ShieldCheck, title: 'Activate securely', body: 'You get a one-time link to set your own password.' },
                { icon: Sparkles, title: 'Get started', body: 'Explore your workspace after activation.' },
              ].map((s, i) => (
                <li key={s.title} className="flex gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#087F5B] ring-1 ring-slate-200">
                    <s.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-semibold text-[#121614]">
                      {i + 1}. {s.title}
                    </p>
                    <p className="text-sm text-slate-600">{s.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-3"
          >
            <form
              ref={formRef}
              noValidate
              onSubmit={handleSubmit}
              aria-labelledby="demo-form-title"
              className="rounded-3xl border border-slate-200 bg-white p-6 shadow-[0_30px_80px_-40px_rgba(15,23,42,0.35)] sm:p-8"
            >
              <h2 id="demo-form-title" className="font-display text-xl font-bold text-[#121614]">
                Request your free demo
              </h2>
              <p className="mt-1 text-sm text-slate-500">Fields marked * are required.</p>

              {serverError && (
                <div role="alert" className="mt-5 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {serverError}
                </div>
              )}

              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <Field id="businessName" label="Restaurant / Business Name" error={errors.businessName} className="sm:col-span-2">
                  <input
                    id="demo-businessName"
                    name="businessName"
                    autoComplete="organization"
                    value={form.businessName}
                    onChange={update('businessName')}
                    aria-invalid={Boolean(errors.businessName)}
                    aria-describedby={describedBy('businessName')}
                    maxLength={120}
                    className={inputClass(Boolean(errors.businessName))}
                    placeholder="e.g. Spice Garden Buffet"
                  />
                </Field>
                <Field id="ownerName" label="Owner Name" error={errors.ownerName}>
                  <input
                    id="demo-ownerName"
                    name="ownerName"
                    autoComplete="name"
                    value={form.ownerName}
                    onChange={update('ownerName')}
                    aria-invalid={Boolean(errors.ownerName)}
                    aria-describedby={describedBy('ownerName')}
                    maxLength={80}
                    className={inputClass(Boolean(errors.ownerName))}
                  />
                </Field>
                <Field id="email" label="Email Address" error={errors.email}>
                  <input
                    id="demo-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={form.email}
                    onChange={update('email')}
                    aria-invalid={Boolean(errors.email)}
                    aria-describedby={describedBy('email')}
                    maxLength={160}
                    className={inputClass(Boolean(errors.email))}
                    placeholder="you@restaurant.com"
                  />
                </Field>
                <Field id="phone" label="Phone Number" error={errors.phone} hint="10-digit mobile or +country code">
                  <input
                    id="demo-phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={form.phone}
                    onChange={update('phone')}
                    aria-invalid={Boolean(errors.phone)}
                    aria-describedby={describedBy('phone', true)}
                    maxLength={20}
                    className={inputClass(Boolean(errors.phone))}
                    placeholder="98765 43210"
                  />
                </Field>
                <Field id="branchCount" label="Number of Branches" error={errors.branchCount}>
                  <input
                    id="demo-branchCount"
                    name="branchCount"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={500}
                    value={form.branchCount}
                    onChange={update('branchCount')}
                    aria-invalid={Boolean(errors.branchCount)}
                    aria-describedby={describedBy('branchCount')}
                    className={inputClass(Boolean(errors.branchCount))}
                  />
                </Field>
                <Field id="restaurantType" label="Restaurant Type" error={errors.restaurantType} className="sm:col-span-2">
                  <select
                    id="demo-restaurantType"
                    name="restaurantType"
                    value={form.restaurantType}
                    onChange={update('restaurantType')}
                    aria-invalid={Boolean(errors.restaurantType)}
                    aria-describedby={describedBy('restaurantType')}
                    className={inputClass(Boolean(errors.restaurantType))}
                  >
                    <option value="">Select a type…</option>
                    {RESTAURANT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field id="requirements" label="Additional Requirements" required={false} error={errors.requirements} className="sm:col-span-2">
                  <textarea
                    id="demo-requirements"
                    name="requirements"
                    rows={4}
                    value={form.requirements}
                    onChange={update('requirements')}
                    aria-invalid={Boolean(errors.requirements)}
                    aria-describedby={describedBy('requirements')}
                    maxLength={2000}
                    className={inputClass(Boolean(errors.requirements))}
                    placeholder="Number of tables, live counters, integrations you need…"
                  />
                  <p className="mt-1 text-right text-[11px] text-slate-400">{form.requirements.length}/2000</p>
                </Field>

                {/* Honeypot: invisible to people, tempting to bots. */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="demo-website">Website</label>
                  <input id="demo-website" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={update('website')} />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-7 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#087F5B] px-5 py-3.5 text-base font-semibold text-white transition-colors hover:bg-[#06674A] disabled:control-inverse-muted"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Submitting…
                  </>
                ) : (
                  'Book My Free Demo'
                )}
              </button>
              <p className="mt-4 text-center text-xs leading-relaxed text-slate-500">
                We will only use your details to contact you about Buffet QR. No login credentials are issued until your
                request is approved.
              </p>
            </form>
          </motion.div>
        </div>
      </section>
      </main>
    </PublicPageLayout>
  );
};

export const BookDemoSuccessPage: React.FC<{ pathname: string; onNavigate: NavigateFn }> = ({ pathname, onNavigate }) => {
  usePageMeta({
    title: 'Demo Request Received',
    description: 'Thank you for requesting a Buffet QR demo.',
    path: '/book-demo/success',
    noindex: true,
  });

  const [submission] = useState<{ referenceCode: string; email: string; businessName: string } | null>(() => {
    try {
      const raw = window.sessionStorage.getItem(SUBMISSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!submission) onNavigate('/book-demo', { replace: true });
  }, [submission, onNavigate]);

  if (!submission) return null;

  return (
    <PublicPageLayout page={pathname} onNavigate={onNavigate}>
      <main id="main-content" className="demo-request-page">
      <section className="bg-[#F7FAF9] px-4 py-16 sm:py-24">
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.4 }}
          className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-[0_30px_80px_-40px_rgba(15,23,42,0.35)] sm:p-10"
        >
          <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
            <CheckCircle2 className="h-9 w-9 text-[#087F5B]" aria-hidden="true" />
          </span>
          <h1 className="mt-6 font-display text-2xl font-extrabold text-[#121614] sm:text-3xl">Thank you! Your request is in.</h1>
          <p className="mt-3 text-slate-600">
            We have received the demo request for <strong>{submission.businessName}</strong>. A confirmation has been sent to{' '}
            <strong>{submission.email}</strong>.
          </p>
          <dl className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-3 text-left">
            <div className="rounded-xl border border-slate-200 p-3">
              <dt className="text-xs text-slate-500">Request ID</dt>
              <dd className="font-mono text-base font-bold text-[#121614]">{submission.referenceCode}</dd>
            </div>
            <div className="rounded-xl border border-slate-200 p-3">
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="text-base font-bold text-amber-600">Pending review</dd>
            </div>
          </dl>
          <div className="mt-6 rounded-xl bg-slate-50 p-4 text-left text-sm text-slate-600">
            <p className="font-semibold text-slate-800">What happens next?</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Our team reviews your request.</li>
              <li>Once approved, you receive an email with a secure activation link.</li>
              <li>Set your password and activate your workspace.</li>
            </ol>
          </div>
          <MarketingLink
            to="/"
            onNavigate={onNavigate}
            className="mt-8 inline-flex items-center justify-center rounded-xl bg-[#121614] px-6 py-3 text-sm font-semibold text-white hover:bg-black"
          >
            Back to home
          </MarketingLink>
        </motion.div>
      </section>
      </main>
    </PublicPageLayout>
  );
};
