import { useLayoutEffect, useRef, type ReactNode } from 'react';
import './marketingMotion.css';

export function MarketingMotionScope({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !('IntersectionObserver' in window)) return;
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let observer: IntersectionObserver | undefined;
    const targets = [...el.querySelectorAll<HTMLElement>(
      '[data-marketing-reveal], main > section, main > .about-purpose > section, main > .about-wrap:not(section)',
    )].filter(target => !target.matches('.restaurant-formats, #contact, #faqs') && !target.querySelector('[data-marketing-reveal]'));
    const clear = () => {
      observer?.disconnect();
      targets.forEach(target => { delete target.dataset.motionState; });
    };
    const start = () => {
      clear();
      if (preference.matches) return;
      observer = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.motionState = 'entered';
          observer?.unobserve(entry.target);
        }
      }, { threshold: 0, rootMargin: '0px 0px -24px 0px' });
      targets.forEach(target => { target.dataset.motionState = 'pending'; observer!.observe(target); });
    };
    start();
    preference.addEventListener('change', start);
    return () => { clear(); preference.removeEventListener('change', start); };
  }, []);
  return <div ref={root} className="marketing-motion-scope">{children}</div>;
}
