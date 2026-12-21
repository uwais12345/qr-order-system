import React from 'react';
import { Compass } from 'lucide-react';
import { MarketingLink, PrimaryCta, type NavigateFn } from './MarketingLayout';
import { PublicPageLayout } from './PublicPageLayout';
import { usePageMeta } from './usePageMeta';

export const NotFoundPage: React.FC<{ pathname: string; onNavigate: NavigateFn }> = ({ pathname, onNavigate }) => {
  usePageMeta({
    title: 'Page Not Found',
    description: 'The page you are looking for does not exist.',
    path: pathname,
    noindex: true,
  });
  const looksLikeQrLink = pathname.startsWith('/menu');

  return (
    <PublicPageLayout page={pathname} onNavigate={onNavigate}>
      <main id="main-content">
      <section className="px-4 py-24 text-center sm:py-32">
        <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50">
          <Compass className="h-8 w-8 text-[#087F5B]" aria-hidden="true" />
        </span>
        <p className="mt-6 font-mono text-sm font-semibold text-[#087F5B]">404</p>
        <h1 className="mt-2 font-display text-3xl font-extrabold tracking-tight text-[#121614] sm:text-4xl">
          {looksLikeQrLink ? 'This table QR link is incomplete' : 'We could not find that page'}
        </h1>
        <p className="mx-auto mt-4 max-w-md text-slate-600">
          {looksLikeQrLink
            ? 'Please scan the QR code on your table again, or ask the restaurant staff for help.'
            : 'The link may be broken or the page may have moved.'}
        </p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <MarketingLink
            to="/"
            onNavigate={onNavigate}
            className="inline-flex items-center justify-center rounded-xl border border-slate-300 px-6 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Go to homepage
          </MarketingLink>
          <PrimaryCta onNavigate={onNavigate} />
        </div>
      </section>
      </main>
    </PublicPageLayout>
  );
};
