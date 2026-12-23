export interface MarketPageContent {
  path: string;
  title: string;
  description: string;
  label: string;
  heading: string;
  intro: string;
  sections: { heading: string; text: string }[];
  questions: { question: string; answer: string }[];
}

export const MARKET_PAGES = {
  india: {
    path: '/qr-ordering-software-india',
    title: 'QR Food Ordering System for Restaurants in India | BuffetQR',
    description: 'BuffetQR is a complete QR food ordering system with digital menus, table ordering, kitchen displays (KDS) and GST-ready billing for restaurants, cafes and hotel dining across India.',
    label: 'Restaurants across India',
    heading: 'QR food ordering system for restaurants in India',
    intro: 'Bring your digital menu, table orders, kitchen preparation and cashier billing into one restaurant workflow. BuffetQR helps teams evaluate QR ordering around the way their dining room already operates.',
    sections: [
      { heading: 'A digital menu that leads to an order', text: 'A QR menu can do more than display a PDF. Organize dishes into categories, show photos and prices, and offer available modifiers. Guests open the menu in their browser and submit table orders from their phone. When evaluating software, test a complete order with an add-on and an unavailable dish so the team can see what guests actually experience.' },
      { heading: 'Connect the dining room, kitchen and cashier', text: 'Table orders appear in the kitchen display for preparation and status updates. Cashiers review the bill and record settlement at the counter. BuffetQR currently uses offline settlement and manual subscription billing. Compare this workflow with your current process, including how staff handle additional items, combined table bills and end-of-service reconciliation.' },
      { heading: 'Choose around your restaurant format', text: 'Fine dining, casual dining, vegetarian restaurants, biryani outlets, cafes and buffet venues have different menus and service rhythms. Bring your categories, sample dishes and table layout to a demo. BuffetQR is a food-ordering platform. Hotels and cinema operators should review their dining or concession workflow separately from accommodation and ticketing systems.' },
      { heading: 'Prepare for a practical pilot', text: 'Start with one section of the dining room, a small menu and named kitchen and cashier users. Check the venue internet connection, the phones guests use and the kitchen screen. Run an order from scan to counter settlement before expanding to more tables or branches. Review the current plans and discuss the scope of onboarding before committing.' },
    ],
    questions: [
      { question: 'Is BuffetQR a QR menu or an ordering system?', answer: 'It combines a digital menu with table ordering, kitchen displays and cashier billing. Use a demo to check the full workflow for your venue.' },
      { question: 'Can customers pay online through BuffetQR?', answer: 'Current workflows use offline settlement at the counter. Online payment gateways are outside the current offering.' },
    ],
  },
  tamilNadu: {
    path: '/restaurant-software-tamil-nadu',
    title: 'QR Food Ordering System in Tamil Nadu | BuffetQR',
    description: 'Complete QR food ordering system for restaurants in Tamil Nadu — Chennai, Coimbatore, Madurai, Trichy, Salem, Tirunelveli, Erode, Vellore & more. Digital menus, KDS & GST billing.',
    label: 'Tamil Nadu',
    heading: 'QR food ordering system for restaurants in Tamil Nadu',
    intro: 'BuffetQR connects digital menus, signed table QR ordering, real-time kitchen displays and GST-ready counter billing for restaurants, cafes, biryani outlets, bakeries and hotel dining across Tamil Nadu.',
    sections: [
      { heading: 'Built for Tamil Nadu restaurant formats', text: 'Whether you run a veg meals dining hall, biryani restaurant, cafe, bakery, buffet venue, food court or multi-branch chain in Tamil Nadu, configure categories, portion sizes, add-ons and live stock availability in minutes. Guests scan the table QR code and order straight from their browser with no app download.' },
      { heading: 'Kitchen display with English, Tamil & Tanglish voice commands', text: 'Orders hit the Kitchen Display System (KDS) live with prep timers and one-tap status updates from Pending to Accepted, Preparing, Ready and Served. Kitchen staff can also update orders hands-free using supported voice commands in English, Tamil and Tanglish — built for busy lunch and dinner rushes.' },
      { heading: 'Serving restaurants across Tamil Nadu', text: 'Evaluate BuffetQR for dining venues in Chennai, Coimbatore, Madurai, Tiruchirappalli (Trichy), Salem, Tirunelveli, Erode, Vellore, Thanjavur, Thoothukudi, Nagercoil and Kanniyakumari. Start with a single pilot outlet, verify your table QR flow, kitchen screen and cashier bills, and expand to additional branches when ready.' },
      { heading: 'GST-ready counter billing and multi-branch control', text: 'Review itemised bills, configured taxes, combined table bills and daily sales reports from one tenant-isolated workspace. Owners manage staff roles, table layouts and printable QR standees across branches. Current billing workflows use offline settlement at the counter with transparent subscription plans.' },
    ],
    questions: [
      { question: 'Which cities in Tamil Nadu can use BuffetQR?', answer: 'BuffetQR is a cloud web platform available to restaurants, cafes and hotel dining venues across all of Tamil Nadu, including Chennai, Coimbatore, Madurai, Trichy, Salem, Tirunelveli, Erode, Vellore, Thoothukudi and Nagercoil.' },
      { question: 'Does the kitchen display support Tamil voice commands?', answer: 'Yes. The BuffetQR Kitchen Display System supports hands-free voice commands in English, Tamil and Tanglish for updating active orders safely during service.' },
      { question: 'Do guests need to download an app to order?', answer: 'No. Guests scan the signed QR code on their table and browse the live menu and place orders directly in their mobile browser.' },
      { question: 'Can a hotel restaurant or multi-branch chain use BuffetQR?', answer: 'Yes, hotel dining teams and multi-branch chains can manage separate branches, tables and kitchen displays in one workspace. Hotel room-booking and property management integrations are outside the current scope.' },
    ],
  },
  tirunelveli: {
    path: '/restaurant-software-tirunelveli',
    title: 'Restaurant QR Ordering in Tirunelveli | BuffetQR',
    description: 'Explore restaurant QR menus, kitchen displays and billing in Tirunelveli. Discuss a demo for Tenkasi, Thoothukudi and Kanniyakumari venues.',
    label: 'Tirunelveli and nearby districts',
    heading: 'Restaurant QR ordering in Tirunelveli',
    intro: 'Planning digital ordering for a dining outlet in Tirunelveli or Palayamkottai? Use a complete table-to-kitchen demonstration to assess BuffetQR before changing your daily service.',
    sections: [
      { heading: 'Bring your actual dining workflow to the demo', text: 'Prepare a sample menu, table count and the roles of the staff who accept, prepare and bill orders. Try a guest scanning a table QR code, choosing a dish with an option and placing a second order. Ask the kitchen and cashier to review the result together. This makes the discussion specific to your restaurant rather than a generic software presentation.' },
      { heading: 'Check the practical details on site', text: 'Place a sample QR code where a seated guest can scan it comfortably. Test with the phones your customers use and the internet connection available in the dining room and kitchen. Confirm how the kitchen screen will be positioned and who records counter settlement. These checks apply to small cafes as well as larger dining rooms and hotel restaurants.' },
      { heading: 'Include nearby venues in the rollout discussion', text: 'For enquiries from Tenkasi, Thoothukudi (Tuticorin) and Kanniyakumari (Kanyakumari), share the venue location and format when requesting a demo. If you operate multiple outlets, identify the first pilot location and the reports each outlet needs. Discuss implementation and support arrangements directly with the team. Listing a location here does not imply a local office or on-site support commitment.' },
      { heading: 'Evaluate billing before making the switch', text: 'Walk through an itemised bill, any configured taxes and a combined table bill with the person responsible for your accounts. BuffetQR records offline settlement, while subscription billing is handled manually. Confirm the bill format and operational requirements during the demonstration. Keep your current process available while you evaluate the pilot and train staff.' },
    ],
    questions: [
      { question: 'How do I request a demo for my Tirunelveli restaurant?', answer: 'Use Contact sales or Book a demo and include your venue location, restaurant format and approximate table count. The team will confirm the next steps.' },
      { question: 'Does BuffetQR have an office in every listed district?', answer: 'No office or local installation team is claimed for these locations. Confirm the available onboarding and support arrangements when you contact the team.' },
    ],
  },
  hotels: {
    path: '/hotel-restaurant-qr-ordering',
    title: 'QR Ordering for Hotel Restaurants | BuffetQR',
    description: 'Evaluate digital menus, table QR ordering, kitchen displays and counter billing for hotel restaurants, cafes and resort dining outlets.',
    label: 'Hotel and resort dining',
    heading: 'QR ordering for hotel restaurants and dining outlets',
    intro: 'Give hotel dining teams a way to evaluate browser-based menus and table orders, with kitchen preparation and cashier settlement in the same food-service workflow.',
    sections: [
      { heading: 'Start with a defined dining outlet', text: 'A hotel restaurant, lobby cafe and resort dining room may have different menus and service teams. Choose one outlet for the first demonstration. List its tables, dishes and order-handling responsibilities. Use the demo to confirm how guests reach the menu and how orders move to the kitchen. Discuss multiple-outlet requirements before extending the setup.' },
      { heading: 'Make menu changes visible to diners', text: 'Build categories for the service you are testing and include portions or add-ons where appropriate. Review how staff update availability when a dish sells out. A sample breakfast, lunch or dinner order can help the team judge whether the guest experience fits the outlet. Do not assume support for scheduled menus or packages without checking those requirements.' },
      { heading: 'Keep dining billing requirements explicit', text: 'BuffetQR provides restaurant cashier workflows with offline settlement. Review the bill format and who settles the dining bill. Hotel property management systems, room folios, room booking, minibar accounting and charge-to-room integrations are separate requirements and are not claimed here. In-room delivery should be treated as a workflow to assess with the team before purchase.' },
      { heading: 'Prepare a hotel dining pilot', text: 'Invite a dining manager, kitchen representative and cashier to test one complete service. Check QR placement, guest devices and venue internet connectivity. Include a repeat order and an unavailable item. For hotels in Tamil Nadu or elsewhere in India, share the location and outlet count so the team can discuss the appropriate onboarding scope.' },
    ],
    questions: [
      { question: 'Is BuffetQR a hotel booking or property management system?', answer: 'The scope described here is food ordering for dining outlets. Hotel bookings, room inventory and property management integrations are not included in this claim.' },
      { question: 'Does it automatically charge meals to a room?', answer: 'Charge-to-room and room-folio integration have not been confirmed. Discuss these requirements separately. Current restaurant workflows use offline settlement.' },
    ],
  },
  cinemas: {
    path: '/cinema-food-ordering',
    title: 'Cinema Food Counter QR Ordering Evaluation | BuffetQR',
    description: 'Assess QR menus and food ordering for cinema cafes and concession counters. Review kitchen preparation, collection and billing needs in a BuffetQR demo.',
    label: 'Cinema cafes and food counters',
    heading: 'Evaluate QR food ordering for cinema venues',
    intro: 'Cinema food service has a short ordering window and a collection process that needs to be clear. Start by reviewing whether BuffetQR’s existing dining workflow fits your cafe or concession counter.',
    sections: [
      { heading: 'Define counter collection before choosing software', text: 'Map where customers scan a QR code, where an order is prepared and how staff hand it over. A seated cinema cafe can resemble a restaurant, while a high-volume concession counter has different needs. Use a demo to assess the fit of the current table-oriented workflow. A dedicated cinema collection flow should be confirmed before making a rollout decision.' },
      { heading: 'Test a representative concession menu', text: 'Bring sample snacks, beverages and the options customers choose at your counter. Ask how the existing categories, item modifiers and availability controls would represent that menu. Discuss combos, stock changes and bill handling explicitly. Automated combo pricing, show-based menus and stock synchronisation with another cinema system should not be assumed.' },
      { heading: 'Separate food service from cinema ticketing', text: 'BuffetQR’s current scope includes digital menus, restaurant ordering, kitchen displays and offline cashier settlement. Cinema ticket booking, auditorium seat maps, ticket validation and delivery to a booked seat have not been established as supported integrations. Tell the team which of these are essential so product fit can be assessed before implementation.' },
      { heading: 'Pilot with staff before a show-time rollout', text: 'Review the proposed workflow with the counter team, kitchen and cashier. Check how they identify orders and resolve collection questions. If the venue needs a dedicated counter queue, timed pickup or seat delivery, make those acceptance criteria for a demonstration. Operators in Tamil Nadu and across India can share their venue location and food-service format through Contact sales.' },
    ],
    questions: [
      { question: 'Does BuffetQR include cinema ticket booking?', answer: 'Cinema ticket booking and ticketing integrations are not part of the supported capabilities described here.' },
      { question: 'Can I promise customers delivery to their cinema seat?', answer: 'Confirm auditorium mapping, seat identification and delivery operations with the team first. This page offers a product-fit evaluation and does not claim an established seat-delivery feature.' },
    ],
  },
} satisfies Record<string, MarketPageContent>;

export type MarketPage = keyof typeof MARKET_PAGES;
