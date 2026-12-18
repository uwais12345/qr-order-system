# Marketing motion

The previous reveal observer targeted only headings. Its CSS began at 65%
opacity and 8px, while previews, descriptions and other sections depended on
separate Motion viewport lifecycles. The page presence wrapper also disabled
initial animations on its first mount. Chrome frame sampling with reduced
motion disabled confirmed static computed values at the sampled targets.
The global near-zero duration rules are limited to the reduced-motion media
query and remain in place for accessibility.

MarketingMotionScope now observes marked sections and public page sections.
They transition from opacity 0 and a 20px offset to their natural position
over 520ms, once per mount. Reduced-motion users see content immediately.
If IntersectionObserver is unavailable, content remains visible.

Mobile navigation retains its persistent toggle and panel exit lifecycle.
CSS handles link staggering so it does not depend on mount-time Motion
initial states. Page transitions continue to use Motion presence.

For production verification, build and serve the current output. The service
worker uses a network-first navigation strategy and caches public assets.
An offline browser can still show an older shell until it reconnects and
updates. Check the PWA update prompt and reload when an update is available.
