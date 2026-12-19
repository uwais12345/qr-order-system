import { useEffect } from 'react';

const SITE_NAME = 'Buffet QR';

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function upsertJsonLd(id: string, data: unknown | null) {
  const existing = document.getElementById(id);
  if (!data) {
    existing?.remove();
    return;
  }
  const el = existing ?? document.createElement('script');
  el.id = id;
  el.setAttribute('type', 'application/ld+json');
  el.textContent = JSON.stringify(data);
  if (!existing) document.head.appendChild(el);
}

/**
 * Per-route SEO metadata for the SPA: title, description, Open Graph, canonical URL,
 * robots directive and optional JSON-LD structured data.
 */
export function usePageMeta(options: {
  title: string;
  description: string;
  path: string;
  noindex?: boolean;
  jsonLd?: unknown;
}) {
  const { title, description, path, noindex = false, jsonLd } = options;
  const jsonLdKey = jsonLd ? JSON.stringify(jsonLd) : '';

  useEffect(() => {
    const fullTitle = (title.includes(SITE_NAME) || title.endsWith(" | BuffetQR")) ? title : `${title} | ${SITE_NAME}`;
    document.title = fullTitle;
    upsertMeta('name', 'description', description);
    upsertMeta('property', 'og:title', fullTitle);
    upsertMeta('property', 'og:description', description);
    upsertMeta('property', 'og:url', `${window.location.origin}${path}`);
    upsertMeta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow');
    upsertCanonical(`${window.location.origin}${path}`);
    upsertJsonLd('page-jsonld', jsonLdKey ? JSON.parse(jsonLdKey) : null);
    return () => {
      upsertJsonLd('page-jsonld', null);
    };
  }, [title, description, path, noindex, jsonLdKey]);
}
