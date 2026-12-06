import type { Order, OrderStatus } from './types';

export type KdsVoiceTargetStatus = 'Accepted' | 'Preparing' | 'Ready' | 'Served';
export type KdsVoiceLanguage = 'en-IN' | 'ta-IN';

export type KdsVoiceParseResult =
  | {
      matched: true;
      order: Order;
      nextStatus: KdsVoiceTargetStatus;
      displayId: string;
    }
  | {
      matched: false;
      reason:
        | 'empty'
        | 'blocked_destructive'
        | 'no_action'
        | 'no_target'
        | 'order_not_found'
        | 'invalid_transition';
      message: string;
    };

const NEXT_STATUS_BY_CURRENT: Partial<Record<OrderStatus, KdsVoiceTargetStatus>> = {
  Pending: 'Accepted',
  Accepted: 'Preparing',
  Preparing: 'Ready',
  Ready: 'Served',
};

const ACTIVE_KDS_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'Pending',
  'Accepted',
  'Preparing',
  'Ready',
]);

function normalizeTableToken(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/^T[-_\s]*/i, '');
  if (!cleaned) return '';
  if (/^\d+$/.test(cleaned)) {
    return String(Number(cleaned));
  }
  return cleaned;
}

export function normalizeVoiceTranscript(transcript: string): string {
  return transcript
    .toLowerCase()
    .trim()
    .replace(/\bs\s+q\b/g, 'sq')
    .replace(/எஸ்\s*க்யூ/g, 'sq')
    .replace(/டேபிள்|மேசை/g, 'table')
    .replace(/ஆர்டர்/g, 'order')
    .replace(/\btea\s+(\d)/g, 't$1')
    .replace(/\b(order|table)\s+(one|two|to|three|four|for|five|six|seven|eight|nine|ten)\b/g, (_, prefix, word: string) => {
      const map: Record<string, string> = {
        one: '1',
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
      };
      return `${prefix} ${map[word] ?? word}`;
    })
    .replace(/(\d)[:.-](?=\d)/g, '$1')
    .replace(/(\d)\s+(?=\d)/g, '$1');
}

export function detectKdsVoiceAction(normalized: string): KdsVoiceTargetStatus | 'NEXT' | null {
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
    /(ரெடி|ஆயிடுச்சு|ஆயிடுச்சி|ஆச்சு|முடிஞ்சுடுச்சு|முடிஞ்சது|தயார்|முடிஞ்சு|முடிந்தது)/.test(
      normalized
    )
  ) {
    return 'Ready';
  }
  if (
    /\b(prepare|preparing|prep|cook|cooking|start|samai|samayal|samaiyal|thayari|thayar|arambi|aarambi|pottachu)\b/.test(
      normalized
    ) ||
    /(சமை|சமையல்|தயாரி|ஆரம்பி|ப்ரிப்பேர்|பிரிப்பேர்)/.test(normalized)
  ) {
    return 'Preparing';
  }
  if (
    /\b(accept|accepted|except|confirm|approve|ok|okay|eduthuko|eduthukko|yeduthuko|edunga|seri|sari)\b/.test(
      normalized
    ) ||
    /(அக்செப்ட்|ஏற்று|ஏற்கவும்|எடுத்துக்கோ|கன்ஃபார்ம்|ஓகே|சரி)/.test(normalized)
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

/**
 * Parses a spoken kitchen voice transcript (English, Tamil, or Tanglish) and resolves
 * a safe KDS status transition. Destructive actions (reject/cancel) are blocked.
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
    /\b(reject|cancel|cancelled|delete|remove|vendaam|vendam|venam|rathu|radhu)\b/.test(
      normalized
    ) ||
    /(ரத்து|கேன்சல்|ரிஜெக்ட்|வேண்டாம்)/.test(normalized)
  ) {
    return {
      matched: false,
      reason: 'blocked_destructive',
      message: 'Reject/Cancel is manual-only for kitchen safety.',
    };
  }

  const activeOrders = orders
    .filter((o) => ACTIVE_KDS_STATUSES.has(o.status))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  // Extract explicit table reference: e.g. "table 1", "table t01", "t01", "டேபிள் 1"
  const tableMatch =
    normalized.match(/\btable\s*(?:number\s*)?(t?\s*-?\s*\d{1,2}[a-z]?)\b/i) ??
    normalized.match(/\b(t\s*-?\s*\d{1,2}[a-z]?)\b/i);

  // Always check for explicit order number (even if "in table" or "table 1" is also mentioned)
  const strippedTable = tableMatch ? normalized.replace(tableMatch[0], ' ') : normalized;
  const orderMatch =
    strippedTable.match(/\b(?:order|sq)\s*(?:number|#|-)?\s*(\d{1,6})\b/i) ??
    strippedTable.match(/\b(\d{1,6})\b/);

  let detectedAction = detectKdsVoiceAction(normalized);

  // If user clearly spoke an explicit order ID like "SQ 1020" / "Order 1020" / "ஆர்டர் 1020"
  // without an action word, advance that order to its next KDS stage automatically.
  if (
    !detectedAction &&
    /\b(?:order|sq)\s*(?:number|#|-)?\s*\d{2,6}\b/i.test(normalized)
  ) {
    detectedAction = 'NEXT';
  }

  if (!detectedAction) {
    return {
      matched: false,
      reason: 'no_action',
      message: 'Say Accept, Prepare, Ready, or Served with an order or table number.',
    };
  }

  if (!orderMatch && !tableMatch) {
    return {
      matched: false,
      reason: 'no_target',
      message: 'Specify an order number or table number.',
    };
  }

  let candidateOrders: Order[] = [];

  if (orderMatch) {
    const targetDigits = orderMatch[1].replace(/\D/g, '');
    const exactMatches = activeOrders.filter(
      (o) => getDisplayId(o).toLowerCase().replace(/\D/g, '') === targetDigits
    );
    candidateOrders =
      exactMatches.length > 0
        ? exactMatches
        : activeOrders.filter((o) => {
            const dispDigits = getDisplayId(o).toLowerCase().replace(/\D/g, '');
            return dispDigits.endsWith(targetDigits) || o.id.toLowerCase().includes(targetDigits);
          });
  } else if (tableMatch) {
    const spokenTable = normalizeTableToken(tableMatch[1]);
    candidateOrders = activeOrders.filter(
      (o) => normalizeTableToken(o.tableNumber) === spokenTable
    );
  }

  if (candidateOrders.length === 0) {
    return {
      matched: false,
      reason: 'order_not_found',
      message: 'No active kitchen order matched that number.',
    };
  }

  if (detectedAction === 'NEXT') {
    const first = candidateOrders[0];
    const next = NEXT_STATUS_BY_CURRENT[first.status];
    if (!next) {
      return {
        matched: false,
        reason: 'invalid_transition',
        message: `Order ${getDisplayId(first)} cannot advance further.`,
      };
    }
    return {
      matched: true,
      order: first,
      nextStatus: next,
      displayId: getDisplayId(first),
    };
  }

  const validOrder = candidateOrders.find(
    (o) => NEXT_STATUS_BY_CURRENT[o.status] === detectedAction
  );

  if (!validOrder) {
    const first = candidateOrders[0];
    return {
      matched: false,
      reason: 'invalid_transition',
      message: `Order ${getDisplayId(first)} is ${first.status}.`,
    };
  }

  return {
    matched: true,
    order: validOrder,
    nextStatus: detectedAction,
    displayId: getDisplayId(validOrder),
  };
}
