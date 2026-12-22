import { SITE_URL, structuredData } from './seo';
import { useEffect } from 'react';

export function usePageMeta({title, description, path, noindex = false, jsonLd}: {
  title: string; description: string; path: string; noindex?: boolean; jsonLd?: unknown;
}) {
  const json = jsonLd ? JSON.stringify(jsonLd) : '';
  useEffect(() => {
    const set = (selector: string, tag: string, attrs: Record<string, string>) => {
      const node = document.head.querySelector(selector) ?? document.createElement(tag);
      Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
      if (!node.parentNode) document.head.appendChild(node);
    };
    const meta = (key: string, value: string, property = false) => {
      const attr = property ? 'property' : 'name';
      set('meta[' + attr + '="' + key + '"]', 'meta', { [attr]: key, content: value });
    };
    const fullTitle = title.includes('BuffetQR') ? title : title + ' | BuffetQR';
    document.title = fullTitle;
    meta('description', description);
    meta('robots', noindex ? 'noindex, nofollow' : 'index, follow');
    meta('og:title', fullTitle, true);
    meta('og:description', description, true);
    meta('og:url', SITE_URL + path, true);
    meta('og:image', SITE_URL + '/social-preview.png', true);
    meta('twitter:title', fullTitle);
    meta('twitter:description', description);
    meta('twitter:image', SITE_URL + '/social-preview.png');
    set('link[rel="canonical"]', 'link', {rel: 'canonical', href: SITE_URL + path});
    document.getElementById('page-jsonld')?.remove();
    if (json && !noindex) {
      const script = document.createElement('script');
      script.id = 'page-jsonld';
      script.type = 'application/ld+json';
      script.textContent = path === '/' ? JSON.stringify(structuredData()) : json;
      document.head.appendChild(script);
    }
    return () => document.getElementById('page-jsonld')?.remove();
  }, [title, description, path, noindex, json]);
}
