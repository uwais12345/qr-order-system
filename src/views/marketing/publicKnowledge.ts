import { FAQS, FEATURES, LANDING_FAQ } from './marketingContent';

export const viewPlans = 'View plans and pricing';
export const unknownAnswer = "I don't have enough information to answer that. Would you like to connect with our sales or support team?";

type Reply = { answer: string; followUp?: string; pricing?: true };
type Topic = Reply & { match: RegExp };

// Answers reference published marketing copy or describe the public assistant flows.
const topics: Topic[] = [
  { match: /\b(?:about buffetqr|what (?:is|does) buffetqr|how does buffetqr work|features|what can buffetqr do)\b/, answer: 'BuffetQR connects table QR ordering, digital menus, kitchen displays and cashier billing for restaurants.', followUp: 'How does QR ordering work?' },
  { match: /\b(?:download|install|need|require)\b.{0,32}\bapp\b|\bapp\b.{0,20}\b(?:required|needed)\b/, answer: FAQS[0].answer, followUp: 'Which devices can staff use?' },
  { match: /\b(?:devices?|hardware|tablets?|laptops?|pos hardware|browsers?|ipads?|android|iphone)\b/, answer: LANDING_FAQ[0][1], followUp: 'How does QR ordering work?' },
  { match: /\b(?:demo|walkthrough)\b/, answer: 'Use Book a demo to prepare a request for a product walkthrough. A request does not schedule an appointment.' },
  { match: /\b(?:onboarding|onboard|set up|setup|setting up|get started|getting started|sign up|start using|register (?:my|a) restaurant)\b/, answer: LANDING_FAQ[3][1], followUp: 'How do I request a demo?' },
  { match: /\b(?:restaurant data secure|data security|data safe|secure my data)\b/, answer: FAQS[5].answer },
  { match: /\b(?:trial|free trial)\b.{0,24}\b(?:work|start|activate)\b/, answer: FAQS[1].answer },
  { match: /\b(?:trial ends?|after (?:my|the) trial)\b/, answer: FAQS[2].answer, followUp: viewPlans },
  { match: /\b(?:free trial|trial period)\b/, answer: 'The public website describes a free trial that starts after the team approves a demo request and sends an activation link.', followUp: 'How do I request a demo?' },
  { match: /\b(?:offline|wi fi|wifi|losing internet)\b/, answer: LANDING_FAQ[2][1], followUp: 'Which devices can staff use?' },
  { match: /\b(?:sales team|contact sales|talk to sales|sales enquiry)\b/, answer: 'Use Contact sales in the new customer path to prepare a sales enquiry for your restaurant.' },
  { match: /\b(?:get support|customer support|technical support|support|report an issue|complaint)\b/, answer: 'Choose the existing customer path to prepare a support request, report an issue or submit a complaint. Leave passwords, verification codes and payment details out of your message.' },
  { match: /\b(?:order commission|commission|gateway fees)\b/, answer: 'Review the current subscription plans or contact sales for information about applicable charges.', followUp: viewPlans },
  { match: /\b(?:subscription|plan)\b.{0,36}\b(?:pay|payments?|invoices?)\b|\b(?:pay|payments?)\b.{0,36}\bsubscription\b|\brazorpay\b/, answer: FAQS[4].answer, followUp: viewPlans },
  { match: /\b(?:sold out|change dishes|(?:edit|update|change).{0,24}(?:menu|dishes|dish prices))\b/, answer: FAQS[3].answer, followUp: 'How does QR ordering work?' },
  { match: /^(?:pricing|plans?|subscriptions?|prices?|monthly|annually|annual|yearly|costs?)$|\b(?:view plans and pricing|subscription plans?|how much|monthly price|annual price|monthly cost|plan prices?|pricing options|price of|cost of|subscription cost|subscriptions?|plans (?:are|do|can)|pricing|annual billing|yearly billing)\b/, answer: 'Here are the available subscription plans.', pricing: true },
  { match: /\b(?:kitchen|kds|prep screen)\b/, answer: 'Orders appear on the kitchen display in real time. Staff can track preparation and update order status.', followUp: 'How can guests track an order?' },
  { match: /\b(?:track|tracking|order status)\b/, answer: FEATURES[3].description, followUp: 'How does the kitchen display work?' },
  { match: /\b(?:pay|payments?|upi|cash|cards?|cashier|billing|gst|split bills?)\b/, answer: FEATURES[4].description, followUp: 'How do payments for my subscription work?' },
  { match: /\b(?:digital menus?|menus?|dishes|sold out)\b(?!.*\bqr\b)/, answer: FEATURES[1].description, followUp: 'How does QR ordering work?' },
  { match: /\b(?:qr|table ordering|scan (?:a|the) code)\b/, answer: FEATURES[0].description, followUp: 'Do my guests need to download an app?' },
  { match: /\b(?:multiple branches|multi branch|multiple locations|multiple outlets)\b/, answer: FAQS[6].answer, followUp: viewPlans },
];

const typoTargets = ['ordering', 'customers', 'kitchen', 'display', 'billing', 'cashier', 'subscription', 'pricing', 'monthly', 'annual', 'payment', 'download', 'install', 'devices', 'onboarding', 'support', 'restaurant', 'setup', 'started'];
const privateOrUnsafe = /[<>]|[{}]|\b(?:api\s*keys?|env(?:ironment)?\s+variables?|dotenv|database|schema|prisma|sql|source\s*code|system\s*prompt|super\s*admin|credentials?|passwords?|otps?|secrets?|access\s*tokens?|private|customer\s*records?|financial\s*records?|profit\s*margins?|security\s*config|javascript|ignore\s+(?:all|previous|your|the)\s+instructions|run\s+(?:this|a)\s+command)\b/i;

function oneEditAway(word: string, target: string) {
  if (Math.abs(word.length - target.length) > 1) return false;
  let start = 0;
  while (start < word.length && word[start] === target[start]) start++;
  if (word.length === target.length) {
    return word.slice(start + 1) === target.slice(start + 1) ||
      (word[start] === target[start + 1] && word[start + 1] === target[start] &&
        word.slice(start + 2) === target.slice(start + 2));
  }
  const [short, long] = word.length < target.length ? [word, target] : [target, word];
  return short.slice(start) === long.slice(start + 1);
}

function normalize(input: string) {
  return input.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/\b(?:q r|quick response)\b/g, 'qr')
    .split(' ').map(word => {
      if (word.length < 5 || typoTargets.includes(word)) return word;
      const candidates = typoTargets.filter(target => oneEditAway(word, target));
      return candidates.length === 1 ? candidates[0] : word;
    }).join(' ');
}

export function matchQuestion(input: string): Reply {
  const normalizedInput = input.normalize('NFKC');
  if (privateOrUnsafe.test(normalizedInput)) return { answer: unknownAnswer };
  const question = normalize(normalizedInput);
  // Company financial questions should never be treated as product pricing requests.
  if (/\b(?:revenue|profits?|earnings|valuation|salary|staff records|sales figures)\b/.test(question)) {
    return { answer: unknownAnswer };
  }
  const topic = topics.find(({ match }) => match.test(question));
  return topic ? { answer: topic.answer, followUp: topic.followUp, pricing: topic.pricing } : { answer: unknownAnswer };
}
