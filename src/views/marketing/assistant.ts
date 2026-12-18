import { matchQuestion } from './publicKnowledge';
import { submitPublicEnquiry } from '../../services/apiClient';

export const welcome = 'I can help you explore BuffetQR or connect you with our sales and support team.';
export const prompt = 'Do you already use BuffetQR?';
export const paths = {
  new: {
    label: "No, I'm new to BuffetQR",
    response: "Great! Let's find the right solution for your restaurant.",
    choices: ['Book a demo', 'Contact sales'],
  },
  existing: {
    label: 'Yes, I use BuffetQR',
    response: 'Welcome back! How can we help you today?',
    choices: ['Get support', 'Report an issue', 'Submit a complaint'],
  },
} as const;
export type Customer = keyof typeof paths;
export type EnquiryType = typeof paths[Customer]['choices'][number];
export interface Enquiry {
  type: EnquiryType;
  name: string;
  restaurant: string;
  phone: string;
  email: string;
  message: string;
  planCode?: string;
}

export const unavailable = 'Unable to submit your enquiry right now. Your details are saved in this chat. Please try again.';
export interface EnquiryGateway {
  available: boolean;
  submit: (payload: Enquiry) => Promise<{ sent: false } | { sent: true; reference: string }>;
}

// Only a future backend adapter may deliver an enquiry.
export const enquiries = {
  async submit(payload: Enquiry, requestId: string) {
    return submitPublicEnquiry({ ...payload, requestId, website: '' });
  },
};

export const fields = {
  name: { question: 'What’s your full name?', input: 'text', max: 80, hint: 'Full name' },
  restaurant: { question: 'What’s the name of your restaurant?', input: 'text', max: 120, hint: 'Restaurant name' },
  phone: { question: 'What’s the best number to reach you on?', input: 'tel', max: 24, hint: '+91 or international number' },
  email: { question: 'What’s your email address?', input: 'email', max: 160, hint: 'Email address' },
  message: { question: 'What would you like us to know?', input: 'textarea', max: 2000, hint: 'Write your message' },
};
export type Field = keyof typeof fields;
const contact: Field[] = ['name', 'restaurant', 'phone', 'email'];
export function steps(type: EnquiryType): Field[] {
  return type === 'Book a demo' ? contact : [...contact, 'message'];
}
export function questionFor(field: Field, type: EnquiryType) {
  if (field !== 'message') return fields[field].question;
  switch (type) {
    case 'Contact sales': return 'What services are you interested in? (optional)';
    case 'Submit a complaint': return 'What happened, and how would you like us to help?';
    case 'Report an issue': return 'What went wrong? Please describe what you saw.';
    default: return 'What do you need help with?';
  }
}
export function validateEnquiry(draft: Enquiry) {
  const errors: Partial<Record<keyof Enquiry, string>> = {};
  const phone = draft.phone.replace(/[ ()-]/g, '');
  if (!Object.values(paths).some(path => path.choices.some(t => t === draft.type))) errors.type = 'Choose an enquiry type.';
  if (!/^[\p{L}][\p{L}\p{M} .’'-]{1,79}$/u.test(draft.name.trim())) errors.name = 'Enter your full name using letters.';
  if (draft.restaurant.trim().length < 2 || draft.restaurant.length > 120) errors.restaurant = 'Enter your restaurant name.';
  if (!/^(?:(?:0|\+?91)?[6-9]\d{9}|\+(?!91)[1-9]\d{7,14})$/.test(phone)) errors.phone = 'Use a 10-digit Indian mobile or include your country code with +.';
  if (!/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(draft.email.trim()) || draft.email.length > 160) errors.email = 'Enter a valid email address.';
  if (draft.type !== 'Book a demo' && draft.type !== 'Contact sales' && !draft.message.trim()) {
    errors.message = 'Please describe what you need help with.';
  }
  if (draft.message.length > 2000) errors.message = 'Keep your message under 2,000 characters.';
  return errors;
}

export interface Conversation {
  customer?: Customer;
  direct?: boolean;
  exchanges: ({ question: string; flow?: number; step?: number } & ReturnType<typeof matchQuestion>)[];
  draft?: Enquiry;
  flowSequence?: number;
  index: number;
  error?: string;
}
export const initial: Conversation = { exchanges: [], index: 0 };
type Action =
  | { kind: 'reset' }
  | { kind: 'identify'; customer: Customer }
  | { kind: 'ask'; question: string }
  | { kind: 'choose'; type: EnquiryType; planCode?: string }
  | { kind: 'selectPlan'; planCode?: string }
  | { kind: 'open'; type: EnquiryType; details?: Partial<Enquiry> }
  | { kind: 'edit'; field: Field; value: string }
  | { kind: 'advance'; field: Field }
  | { kind: 'back' };

export function conversation(state: Conversation, action: Action): Conversation {
  const { customer, draft, index } = state;
  switch (action.kind) {
    case 'reset': return initial;
    case 'identify': return customer ? state : { ...state, customer: action.customer };
    case 'ask': {
      const question = action.question.trim().slice(0, 400);
      if (!question) return state;
      return { ...state, exchanges: [...state.exchanges, {
        question, ...matchQuestion(question), ...(draft ? { flow: state.flowSequence, step: index } : {}),
      }] };
    }
    case 'selectPlan':
      if (!draft || customer !== 'new') return state;
      return { ...state, draft: { ...draft, planCode: action.planCode } };
    case 'choose':
    case 'open': {
      const { type } = action;
      const branch: Customer = paths.new.choices.some(t => t === type) ? 'new' : 'existing';
      if (action.kind === 'choose' && (customer !== branch || draft)) return state;
      if (action.kind === 'open' && draft?.type === type && !action.details) return state;
      const base = action.kind === 'open' ? { ...initial, direct: true, customer: branch } : state;
      const details = action.kind === 'open' ? action.details : action.planCode ? { planCode: action.planCode } : undefined;
      return {
        ...base,
        flowSequence: (base.flowSequence ?? 0) + 1,
        draft: { name: '', restaurant: '', phone: '', email: '', message: '', ...details, type },
      };
    }
    case 'edit':
      if (!draft || steps(draft.type)[index] !== action.field) return state;
      return { ...state, error: undefined, draft: { ...draft, [action.field]: action.value } };
    case 'advance': {
      if (!draft || steps(draft.type)[index] !== action.field) return state;
      const error = validateEnquiry(draft)[action.field];
      if (error) return { ...state, error };
      return {
        ...state, index: index + 1, error: undefined,
        draft: { ...draft, [action.field]: draft[action.field].trim() },
      };
    }
    case 'back':
      if (!draft) return { ...state, customer: undefined, direct: false, error: undefined };
      if (!index) return { ...state, direct: false, draft: undefined, error: undefined };
      return { ...state, index: index - 1, error: undefined };
  }
}
