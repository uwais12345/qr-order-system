# BuffetQR search growth plan

## Search goals

Reach business owners evaluating restaurant QR ordering, digital menus, kitchen displays and cashier billing. Focus on India, Tamil Nadu and Tirunelveli with nearby districts. Hotel dining and cinema food service need different buying guidance, including a clear account of supported workflows. Rankings and indexing remain Google's decisions.

## Pages and intent

| Page | Audience and search intent | Useful next action |
| --- | --- | --- |
| `/qr-ordering-software-india` | Restaurant QR ordering software in India, digital menu ordering, kitchen display workflow | Compare features and plans |
| `/restaurant-software-tamil-nadu` | Restaurant ordering software in Tamil Nadu, QR menu software evaluation | Prepare a sample menu and pilot |
| `/restaurant-software-tirunelveli` | QR ordering and restaurant software in Tirunelveli, Palayamkottai and enquiries from Tenkasi, Thoothukudi and Kanniyakumari | Share location, format and table count |
| `/hotel-restaurant-qr-ordering` | QR ordering for hotel restaurants, resort dining and lobby cafes | Review dining scope and any integration requirements |
| `/cinema-food-ordering` | Cinema cafe QR menus and concession food-ordering evaluation | Confirm counter collection, seat and ticketing requirements |

Do not create near-identical pages for every town. Add a new location page when it offers substantial independent value such as a consented customer case study, a verified implementation or detailed local buying guidance. Hotels and cinema pages do not imply PMS, ticketing, room-folio or seat-delivery integrations.

## Implemented in this change

- Five substantive guides with distinct service questions and visible links to features, pricing and contact.
- Matching public application routes, exact Worker allowlist entries, server-rendered HTML and sitemap entries.
- Unique titles, descriptions, canonical links and social metadata.
- WebPage and BreadcrumbList structured data matching visible content.
- Links from the main site footer and between guides.
- Home metadata focused on restaurant ordering and dining in India.

No fabricated local offices, client logos, reviews, ratings or performance measurements are included. No translated interface or support languages are promised.

## Publication and discovery

1. Review the five guides and confirm product scope. Publish through the approved deployment process. The current production release and backend-origin issue remain separate release work.
2. Finish Search Console ownership verification. Keep the verification TXT record in DNS.
3. After publication, submit `https://buffetqr.in/sitemap.xml` in the verified property. The sitemap will contain 12 canonical public URLs. Inspect the new URLs and use Google's live URL test before requesting indexing where available.
4. Check the Page indexing report for crawl errors, canonical conflicts or excluded pages. Submission is a discovery signal and does not guarantee inclusion or ranking.
5. Review mobile usability with actual devices and measure Core Web Vitals from field data when enough visits exist. Use lab results for diagnosis and retain measurement conditions.

## First 90 days

### Initial baseline

Record Search Console clicks, impressions, click-through rate and average position by query and landing page. Separate branded searches from product searches. Search Console country filtering can assess India, while city and district intent must be assessed through queries and landing pages. Keep backend API traffic and admin routes out of marketing analytics. Establish a working, consent-aware demo submission measurement only after the backend connection is verified.

### Product evidence

Publish one detailed guide at a time based on buyer questions, such as evaluating QR menus versus ordering systems or preparing a kitchen display pilot. Use real product screenshots and label examples. Document verified features and limitations. Invite pilot customers to contribute case studies with permission and measured results. Link each guide to the relevant feature and venue page.

### Regional authority

Develop legitimate relationships with hospitality associations, customers and relevant publications. Seek editorial mentions based on actual product work. Avoid paid link schemes and bulk directory submissions. Add a Google Business Profile only if the business meets Google's current eligibility rules and can accurately represent its real customer-facing operation. Do not invent addresses for city rankings.

### Review and improve

Compare successive 28-day windows with the baseline. Use impressions to find relevant queries, then review whether the landing page answers those questions. Update snippets where they misrepresent the page, improve useful content, and investigate crawl or performance regressions. Track qualified demo enquiries alongside search traffic. Do not report success solely from a single manually checked rank.

## Dependencies and limitations

Search Console account reports and verification have not been inspected. No claim is made about current rankings, search volumes or competitor traffic. Search research here covers Google's guidance and regional names, without a paid keyword dataset. The five pages have English content. A Tamil-language content release needs reviewed Tamil copy and its own language URLs and metadata before hreflang is added.

## Local verification

TypeScript passed. All 138 frontend tests and seven Worker tests passed. Both the full application build and the marketing build passed, with SEO validation covering 12 rendered public pages. Browser checks passed for each new route at desktop width 1280 and mobile width 390, including one main heading, canonical URLs, breadcrumb JSON-LD, FAQ disclosures and absence of horizontal overflow. These checks use a local server. No authenticated production workflow, Search Console indexing result or physical-device result is claimed.

The changes are prepared on `codex/seo-industry-local`. PR #33, containing the UI and real-photo work, has merged. PR #34 now targets main for the SEO guides, branding and public-page updates. Production publication of these changes is pending review and release approval. The original working tree remains separate. Local review is available at port 5174 in marketing mode while the preview server is running.

## References

- [Google SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide)
- [Google guidance on selecting SEO services and ranking guarantees](https://developers.google.com/search/docs/fundamentals/do-i-need-seo)
- [Google spam policies, including doorway abuse](https://developers.google.com/search/docs/essentials/spam-policies)
- [Build and submit a sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap)
- [Tirunelveli district information](https://tirunelveli.nic.in/about/)
