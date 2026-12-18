# Public website storage audit

Public marketing pages offer optional GA4 analytics after consent. The choice
is stored locally with a version and can be changed using Cookie Preferences
in the footer. Declining blocks the Google tag. Withdrawing removes the
BuffetQR GA cookies and reloads the page. Authenticated portals and customer
ordering are excluded.

Functional storage includes guest session IDs and carts, staff authentication
tokens when signed in, app settings and demo-mode state. Demo confirmation uses
session storage for the request reference and contact details. The service worker
can cache public assets and the offline page. Google Fonts supplies web fonts.
Razorpay is loaded by payment flows when needed.

In the GA4 web stream, disable enhanced measurement if only the explicit
page-view and successful enquiry events should be collected. Keep advertising
personalization and Google signals disabled. No advertising pixel is installed.
The app sends public paths without query strings and does not send form fields.
