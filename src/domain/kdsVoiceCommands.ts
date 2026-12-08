import type { Order, OrderStatus } from './types';

export type KdsVoiceTargetStatus = 'Accepted' | 'Preparing' | 'Ready' | 'Served' | 'Cancelled';
export type KdsVoiceLanguage = 'en-IN' | 'ta-IN';
type KdsVoiceAction = Exclude<KdsVoiceTargetStatus, 'Cancelled'> | 'NEXT' | 'REJECT';

export interface KdsVoiceTarget {
  order: Order;
  nextStatus: KdsVoiceTargetStatus;
  displayId: string;
}

export type KdsVoiceParseResult =
  | {
      matched: true;
      order: Order;
      nextStatus: KdsVoiceTargetStatus;
      displayId: string;
      targets: KdsVoiceTarget[];
    }
  | {
      matched: false;
      reason:
        | 'empty'
        | 'blocked_destructive'
        | 'no_action'
        | 'no_target'
        | 'unclear_target'
        | 'order_not_found'
        | 'ambiguous_target'
        | 'invalid_transition';
      message: string;
    };

const NEXT_STATUS_BY_CURRENT: Partial<Record<OrderStatus, KdsVoiceTargetStatus>> = {
  Pending: 'Accepted',
  Accepted: 'Preparing',
  Preparing: 'Ready',
  Ready: 'Served',
};

const SPOKEN_NUMBER_WORDS: Record<string, string> = {
  zero: '0',
  oh: '0',
  nil: '0',
  one: '1',
  won: '1',
  two: '2',
  to: '2',
  three: '3',
  four: '4',
  for: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
  ten: '10',
  onnu: '1',
  onru: '1',
  ondru: '1',
  oru: '1',
  rendu: '2',
  irandu: '2',
  moonu: '3',
  moondru: '3',
  munru: '3',
  naalu: '4',
  naangu: '4',
  anju: '5',
  ainthu: '5',
  aindhu: '5',
  aaru: '6',
  ezhu: '7',
  ettu: '8',
  onpathu: '9',
  ombathu: '9',
  pathu: '10',
  பூஜ்ஜியம்: '0',
  பூஜ்யம்: '0',
  சுழியம்: '0',
  ஸீரோ: '0',
  ஜீரோ: '0',
  ஒன்று: '1',
  ஒரு: '1',
  ஒன்னு: '1',
  ஒன்: '1',
  வன்: '1',
  இரண்டு: '2',
  ரெண்டு: '2',
  டூ: '2',
  டு: '2',
  மூன்று: '3',
  மூணு: '3',
  த்ரீ: '3',
  திரி: '3',
  நான்கு: '4',
  நாலு: '4',
  ஃபோர்: '4',
  போர்: '4',
  ஐந்து: '5',
  அஞ்சு: '5',
  ஃபைவ்: '5',
  பைவ்: '5',
  ஆறு: '6',
  சிக்ஸ்: '6',
  ஏழு: '7',
  செவன்: '7',
  எட்டு: '8',
  எய்ட்: '8',
  ஒன்பது: '9',
  ஒம்பது: '9',
  நைன்: '9',
  பத்து: '10',
  டென்: '10',
};

const SPOKEN_NUMBER_PATTERN = Object.keys(SPOKEN_NUMBER_WORDS)
  .sort((a, b) => b.length - a.length)
  .join('|');

const TAMIL_DIGITS: Record<string, string> = {
  '௦': '0',
  '௧': '1',
  '௨': '2',
  '௩': '3',
  '௪': '4',
  '௫': '5',
  '௬': '6',
  '௭': '7',
  '௮': '8',
  '௯': '9',
};

function normalizeTableToken(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/^T[-_\s]*/i, '');
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return String(Number(cleaned));
  }
  return cleaned;
}

export function normalizeVoiceTranscript(transcript: string): string {
  const normalized = transcript
    .replace(/[௦-௯]/g, (digit) => TAMIL_DIGITS[digit] ?? digit)
    .toLowerCase()
    .trim()
    .replace(/[.,!?'"“”]/g, ' ')
    .replace(/\bs\s+q\b/g, 'sq')
    .replace(/எஸ்\s*க்யூ/g, 'sq')
    .replace(/டேபிள்|மேசை/g, 'table')
    .replace(/ஆர்டர்|ஆடர்/g, 'order')
    .replace(/\btea\s+(\d)/g, 't$1')
    .replace(/\b(order|sq|table)\s+(?:number|no|#|நம்பர்|எண்)\s+/g, '$1 ')
    .replace(
      new RegExp(`\\b(order|sq|table)\\s+((?:${SPOKEN_NUMBER_PATTERN})(?:\\s+(?:${SPOKEN_NUMBER_PATTERN}))*)(?=$|\\s)`, 'gi'),
      (_match, prefix: string, numberWords: string) =>
        `${prefix} ${numberWords
          .split(/\s+/)
          .map((word) => SPOKEN_NUMBER_WORDS[word.toLowerCase()] ?? word)
          .join('')}`
    )
    .replace(/(\d)[:.-](?=\d)/g, '$1')
    .replace(/(\d)\s+(?=\d)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return normalized;
}

export function appendKdsVoiceTranscript(previous: string, next: string): string {
  const left = previous.trim();
  const right = next.trim();
  if (!left) return right;
  if (!right || left.toLowerCase() === right.toLowerCase()) return left;
  return `${left} ${right}`;
}

export function detectKdsVoiceAction(normalized: string): KdsVoiceAction | null {
  if (
    /\b(reject|rejected|rejecting|decline|declined|refuse)\b/.test(normalized) ||
    /(ரிஜெக்ட்|நிராகரி)/.test(normalized)
  ) {
    return 'REJECT';
  }
  if (
    /\b(served|serve|complete|completed|delivered|bump|parimaru|parimarunga|koduthachu|koduthudunga|mudichachu)\b/.test(
      normalized
    ) ||
    /(சர்வ்|பரிமாறு|பரிமாறவும்|பரிமாறியாச்சு|கொடுத்தாச்சு|கொடுத்துடு|முடிச்சாச்சு|கம்ப்ளீட்)/.test(
      normalized
    )
  ) {
    return 'Served';
  }
  if (
    /\b(ready|redi|reddy|done|finished|finish|aayiduchu|aayiduchi|aaythu|ayiduchu|aiduchu|aachu|achchu|mudinjiduchu|mudinjiduchi|mudinchu|mudinjudhu)\b/.test(
      normalized
    ) ||
    /(ரெடி|ரேடி|ரெட்டி|ஆயிடுச்சு|ஆயிடுச்சி|ஆச்சு|முடிஞ்சுடுச்சு|முடிஞ்சது|தயார்|முடிஞ்சு|முடிந்தது|ஃபினிஷ்|பினிஷ்)/.test(
      normalized
    )
  ) {
    return 'Ready';
  }
  if (
    /\b(prepare|preparing|prep|cook|cooking|start|samai|samayal|samaiyal|thayari|thayar|arambi|aarambi|pottachu)\b/.test(
      normalized
    ) ||
    /(சமை|சமையல்|தயாரி|ஆரம்பி|ஸ்டார்ட்|ப்ரிப்பேர்|பிரிப்பேர்|ப்ரிப்பரிங்|பிரிப்பரிங்|ப்ரிபரிங்|பிரிபரிங்|பிரிப்பேரிங்|ப்ரிப்பேரிங்|பிரிபேரிங்|ப்ரிபேரிங்|பிரிப்பர்|ப்ரிப்பர்|குக்|குக்கிங்)/.test(
      normalized
    )
  ) {
    return 'Preparing';
  }
  if (
    /\b(accept|accepted|accepting|except|confirm|approve|ok|okay|eduthuko|eduthukko|yeduthuko|edunga|eduthukonga|eduthukollunga|seri|sari)\b/.test(
      normalized
    ) ||
    /(அக்செப்ட்|அக்சப்ட்|ஆக்செப்ட்|அக்ஸெப்ட்|எக்ஸப்ட்|அக்செப்டட்|அக்செப்டிங்|அப்ரூவ்|ஏற்று|ஏற்கவும்|ஏற்றுக்கொள்|எடுத்துக்கோ|எடுங்க|கன்ஃபார்ம்|ஓகே|சரி)/.test(
      normalized
    )
  ) {
    return 'Accepted';
  }
  if (
    /\b(next|advance|move|aduthu|aduthathu|athuthu)\b/.test(normalized) ||
    /(நெக்ஸ்ட்|அடுத்தது|அடுத்து)/.test(normalized)
  ) {
    return 'NEXT';
  }
  return null;
}

function matchedTargets(targets: KdsVoiceTarget[]): Extract<KdsVoiceParseResult, { matched: true }> {
  const [first] = targets;
  if (!first) throw new Error('A matched voice command must contain at least one target.');
  return { matched: true, ...first, targets };
}

/**
 * Parses a spoken kitchen voice transcript (English, Tamil, or Tanglish) and resolves
 * a safe KDS status transition. Cancellation remains manual-only; explicit rejection is supported.
 */
export function parseKdsVoiceCommand(
  transcript: string,
  orders: ReadonlyArray<Order>,
  getDisplayId: (order: Order) => string
): KdsVoiceParseResult {
  const normalized = normalizeVoiceTranscript(transcript);
  if (!normalized) {
    return { matched: false, reason: 'empty', message: 'No speech detected.' };
  }

  if (
    /\b(do not|don't|dont|never)\b.*\b(accept|accepted|prepare|preparing|ready|serve|served|reject)\b/.test(
      normalized
    ) ||
    /(பண்ணாதே|பண்ணாதீர்கள்)/.test(normalized)
  ) {
    return {
      matched: false,
      reason: 'blocked_destructive',
      message: 'Voice commands with negation are not executed.',
    };
  }

  if (
    /\b(cancel|cancelled|delete|remove|vendaam|vendam|venam|rathu|radhu)\b/.test(
      normalized
    ) ||
    /(ரத்து|கேன்சல்|வேண்டாம்)/.test(normalized)
  ) {
    return {
      matched: false,
      reason: 'blocked_destructive',
      message: 'Cancellation is manual-only for kitchen safety.',
    };
  }

  if (
    /\b(?:hundred|thousand|million|lakh|lakhs|crore|crores)\b|(?:நூறு|ஆயிரம்|லட்சம்|கோடி|nooru|aayiram|latcham|kodi)/.test(
      normalized
    ) &&
    /\b(?:order|sq|table)\b/.test(normalized)
  ) {
    return {
      matched: false,
      reason: 'unclear_target',
      message: 'I could not identify that number. Please repeat the displayed order or table number digit by digit.',
    };
  }

  // Extract explicit table reference: e.g. "table 1", "table t01", "t01", "டேபிள் 1"
  const tableMatch =
    normalized.match(/\btable\s*(?:number\s*)?(t?\s*-?\s*\d{1,2}[a-z]?)\b/i) ??
    normalized.match(/\b(t\s*-?\s*\d{1,2}[a-z]?)\b/i);

  // Always check for explicit order number (even if "in table" or "table 1" is also mentioned)
  const strippedTable = tableMatch ? normalized.replace(tableMatch[0], ' ') : normalized;
  const orderMatch =
    strippedTable.match(/\b(?:order|sq)\s*(?:number|#|-)?\s*(\d{1,6})\b/i) ??
    strippedTable.match(/\b(\d{1,6})\b/);

  const detectedAction = detectKdsVoiceAction(normalized);

  if (!detectedAction) {
    return {
      matched: false,
      reason: 'no_action',
      message: 'Command unclear — please repeat.',
    };
  }

  if (!orderMatch && !tableMatch) {
    return {
      matched: false,
      reason: 'no_target',
      message: 'Command unclear — please repeat.',
    };
  }

  const explicitOrderNumbers = (normalized.match(
    /\b(?:order|sq)\s*(?:number|#|-)?\s*\d{1,6}\b/gi
  ) ?? []).map((reference) => reference.match(/\d{1,6}/)?.[0] ?? '');
  if (new Set(explicitOrderNumbers).size > 1) {
    return {
      matched: false,
      reason: 'ambiguous_target',
      message: 'More than one order number was spoken. Please say one displayed order number.',
    };
  }

  let candidateOrders: Order[];
  if (orderMatch) {
    const targetDigits = orderMatch[1].replace(/\D/g, '');
    candidateOrders = orders.filter((order) => {
      const displayedDigits = getDisplayId(order).replace(/\D/g, '');
      const orderNumberDigits = (order.orderNumber ?? '').replace(/\D/g, '');
      return displayedDigits === targetDigits || orderNumberDigits === targetDigits;
    });
  } else if (tableMatch) {
    const spokenTable = normalizeTableToken(tableMatch[1]);
    candidateOrders = orders.filter(
      (order) => normalizeTableToken(order.tableNumber) === spokenTable
    );
  } else {
    candidateOrders = [];
  }

  if (candidateOrders.length === 0) {
    return {
      matched: false,
      reason: 'order_not_found',
      message: orderMatch
        ? `Order ${orderMatch[1]} not found.`
        : `No orders found at table ${tableMatch?.[1] ?? ''}.`,
    };
  }

  if (orderMatch && candidateOrders.length > 1) {
    return {
      matched: false,
      reason: 'ambiguous_target',
      message: 'More than one order matches. Please say the full displayed order number.',
    };
  }

  const requiredStatus =
    detectedAction === 'REJECT' || detectedAction === 'Accepted'
      ? 'Pending'
      : detectedAction === 'Preparing'
        ? 'Accepted'
        : detectedAction === 'Ready'
          ? 'Preparing'
          : detectedAction === 'Served'
            ? 'Ready'
            : null;

  const targets = candidateOrders.flatMap((order) => {
    const nextStatus =
      detectedAction === 'NEXT'
          ? NEXT_STATUS_BY_CURRENT[order.status]
          : order.status === requiredStatus
            ? detectedAction === 'REJECT'
              ? 'Cancelled'
              : detectedAction
            : undefined;
    return nextStatus
      ? [{ order, nextStatus, displayId: getDisplayId(order) }]
      : [];
  });

  if (targets.length === 0) {
    const order = candidateOrders[0];
    if (detectedAction === 'NEXT' && orderMatch) {
      return {
        matched: false,
        reason: 'invalid_transition',
          message: `Order ${getDisplayId(order)} cannot advance further from ${order.status}.`,
      };
    }
    if (detectedAction === 'Accepted' && order.status === 'Accepted') {
      return {
          matched: false,
          reason: 'invalid_transition',
          message: `${getDisplayId(order)} is already accepted.`,
      };
    }

    if (!orderMatch) {
      const expectedStatus =
          detectedAction === 'NEXT'
            ? 'an active'
            : requiredStatus === 'Pending'
              ? 'New'
              : requiredStatus;
      return {
          matched: false,
          reason: 'invalid_transition',
          message: `No ${expectedStatus} orders at table ${tableMatch?.[1] ?? ''} are eligible for this action.`,
      };
    }

    return {
      matched: false,
      reason: 'invalid_transition',
      message:
        detectedAction === 'REJECT'
            ? `${getDisplayId(order)} can only be rejected while it is in New Orders.`
            : `${getDisplayId(order)} is ${order.status}; it cannot move directly to ${detectedAction}.`,
    };
  }

  return matchedTargets(targets);
}
