// OPENING STOCK COST — the page model behind the office screen "Opening stock cost" (OB-960, owner 8 Dec 2026, in writing:
// "1 B" · D-184 · OB-958 · OB-509 · hard rules #2, #10 · P-08).
//
// Lists every item of opening stock loaded with its cost NOT KNOWN (the old system held no cost for it), with its quantity
// and "Cost: not known". "Type the cost" sends ONE `POST /v1/inventory/opening-stock-cost/:proposalId` — it only PROPOSES the
// cost; the row then says "Waiting for approval by a second person". A DIFFERENT person presses Approve or Refuse (a refusal
// needs a reason) — `POST …/:proposalId/decision`; head office refuses the person who typed it, in its own words, shown as
// said. On approval the item leaves the list and its units are in the stock value. Like a receipt correction, the page
// talks to head office in the person's own session: with no link it says nothing was changed (nothing is queued).
// Holds no rule of its own; DOM-free and tested.

import type { HeadOfficeHttp, HttpAnswer } from './head-office-http';
import { rupees } from './head-office-http';

type Lang = 'en' | 'ta';

export const OPENING_COST_WORDS = Object.freeze({
  en: {
    heading: 'Opening stock cost',
    lede: 'Opening stock the old system held no cost for was loaded with its cost not known — it is not in the stock value. One person types what one unit cost; a different person approves it. Only then is it valued.',
    loading: 'Reading the list from head office…', empty: 'No opening stock is waiting for its cost.',
    item: 'Item', receipt: 'Opening receipt', quantity: 'Quantity', cost: 'Cost', state: 'Where it stands', action: 'What to do',
    costNotKnown: 'Cost: not known', stateNotTyped: 'Cost: not known', stateWaiting: 'Waiting for approval by a second person',
    stateRefused: 'Refused — type the cost again', typedBy: 'typed by', refusedBy: 'refused by', each: 'each',
    type: 'Type the cost', approve: 'Approve', refuse: 'Refuse', yourOwn: 'You typed it — another person approves it',
    costLabel: 'Cost of one unit (₹, rupees and paise)', costHelp: 'For an item sold by weight, the cost of one kg.',
    reasonLabel: 'Why it is refused (required)', confirmType: 'Send for approval', confirmApprove: 'Approve this cost', confirmRefuse: 'Refuse this cost', cancel: 'Cancel',
    sheetType: 'Check before you send', sheetApprove: 'Approve this cost?', sheetRefuse: 'Refuse this cost?',
    adds: 'adds', toValue: 'to the stock value once another person approves it', valueNow: 'to the stock value when you approve it',
    proposed: 'Sent. It waits for a second person to approve it.', approved: 'Approved. The item is now in the stock value.',
    approvedBooked: 'Approved. The item is now in the stock value, and its opening stock journal is in the books.',
    approvedBooksWait: 'Approved. The item is now in the stock value. Its opening stock journal waits for the accountant\'s posting rule — it is not in the books yet.',
    refused: 'Refused. The cost can be typed again.', zero: 'A cost of ₹0.00 or below is never typed. Type the cost of one unit.',
    invalid: 'Type the cost of one unit in rupees and paise, for example 32.50.', reasonNeeded: 'Write why it is refused.',
    notPermitted: 'Your role does not type or approve costs.', refusedBy_: 'Head office did not save it:',
    lost: 'Head office could not be reached, so nothing was changed.', download: 'Download to Excel',
    doneHeading: 'Costs typed and approved', doneEmpty: 'No cost has been typed and approved yet.', approvedBy: 'approved by',
    value: 'Value', listHeading: 'Waiting for their cost', nobody: 'Nobody is named on this page — sign in on the store computer to see the list.',
    confirmUnavailable: 'The confirm sheet did not open, so nothing was sent. Reload the page.', yourCost: 'Your cost', approverWhy: 'Why (optional)',
  },
  ta: {
    heading: 'தொடக்க இருப்பின் விலை',
    lede: 'பழைய அமைப்பில் விலை இல்லாத தொடக்க இருப்பு "விலை தெரியவில்லை" என ஏற்றப்பட்டது — அது இருப்பு மதிப்பில் இல்லை. ஒருவர் ஒரு அலகின் விலையைத் தட்டச்சு செய்வார்; வேறொருவர் ஒப்புக்கொள்வார். அதன் பிறகே மதிப்பிடப்படும்.',
    loading: 'தலைமை அலுவலகத்திலிருந்து பட்டியல் படிக்கப்படுகிறது…', empty: 'விலைக்காகக் காத்திருக்கும் தொடக்க இருப்பு இல்லை.',
    item: 'பொருள்', receipt: 'தொடக்க வரவு', quantity: 'அளவு', cost: 'விலை', state: 'நிலை', action: 'செய்ய வேண்டியது',
    costNotKnown: 'விலை: தெரியவில்லை', stateNotTyped: 'விலை: தெரியவில்லை', stateWaiting: 'இரண்டாவது நபரின் ஒப்புதலுக்காகக் காத்திருக்கிறது',
    stateRefused: 'மறுக்கப்பட்டது — விலையை மீண்டும் தட்டச்சு செய்யவும்', typedBy: 'தட்டச்சு செய்தவர்', refusedBy: 'மறுத்தவர்', each: 'ஒன்றுக்கு',
    type: 'விலையைத் தட்டச்சு செய்', approve: 'ஒப்புக்கொள்', refuse: 'மறு', yourOwn: 'நீங்கள் தட்டச்சு செய்தீர்கள் — வேறொருவர் ஒப்புக்கொள்வார்',
    costLabel: 'ஒரு அலகின் விலை (₹, ரூபாய் மற்றும் பைசா)', costHelp: 'எடையில் விற்கும் பொருளுக்கு, ஒரு கிலோவின் விலை.',
    reasonLabel: 'மறுக்கும் காரணம் (கட்டாயம்)', confirmType: 'ஒப்புதலுக்கு அனுப்பு', confirmApprove: 'இந்த விலையை ஒப்புக்கொள்', confirmRefuse: 'இந்த விலையை மறு', cancel: 'ரத்து',
    sheetType: 'அனுப்பும் முன் சரிபார்க்கவும்', sheetApprove: 'இந்த விலையை ஒப்புக்கொள்ளவா?', sheetRefuse: 'இந்த விலையை மறுக்கவா?',
    adds: 'சேர்க்கும்', toValue: 'வேறொருவர் ஒப்புக்கொண்டதும் இருப்பு மதிப்பில்', valueNow: 'நீங்கள் ஒப்புக்கொண்டதும் இருப்பு மதிப்பில்',
    proposed: 'அனுப்பப்பட்டது. இரண்டாவது நபர் ஒப்புக்கொள்ளக் காத்திருக்கிறது.', approved: 'ஒப்புக்கொள்ளப்பட்டது. பொருள் இப்போது இருப்பு மதிப்பில் உள்ளது.',
    approvedBooked: 'ஒப்புக்கொள்ளப்பட்டது. பொருள் இப்போது இருப்பு மதிப்பில் உள்ளது, அதன் தொடக்க இருப்புப் பதிவு கணக்குப் புத்தகத்தில் உள்ளது.',
    approvedBooksWait: 'ஒப்புக்கொள்ளப்பட்டது. பொருள் இப்போது இருப்பு மதிப்பில் உள்ளது. அதன் தொடக்க இருப்புப் பதிவு கணக்காளரின் பதிவு விதிக்காகக் காத்திருக்கிறது — இன்னும் புத்தகத்தில் இல்லை.',
    refused: 'மறுக்கப்பட்டது. விலையை மீண்டும் தட்டச்சு செய்யலாம்.', zero: '₹0.00 அல்லது அதற்குக் குறைவான விலை ஒருபோதும் தட்டச்சு செய்யப்படாது. ஒரு அலகின் விலையைத் தட்டச்சு செய்யவும்.',
    invalid: 'ஒரு அலகின் விலையை ரூபாய் மற்றும் பைசாவில் தட்டச்சு செய்யவும், எ.கா. 32.50.', reasonNeeded: 'மறுக்கும் காரணத்தை எழுதவும்.',
    notPermitted: 'உங்கள் பங்கு விலைகளைத் தட்டச்சு செய்வதோ ஒப்புக்கொள்வதோ இல்லை.', refusedBy_: 'தலைமை அலுவலகம் சேமிக்கவில்லை:',
    lost: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை, எதுவும் மாறவில்லை.', download: 'Excel-க்குப் பதிவிறக்கு',
    doneHeading: 'தட்டச்சு செய்து ஒப்புக்கொள்ளப்பட்ட விலைகள்', doneEmpty: 'இதுவரை எந்த விலையும் தட்டச்சு செய்து ஒப்புக்கொள்ளப்படவில்லை.', approvedBy: 'ஒப்புக்கொண்டவர்',
    value: 'மதிப்பு', listHeading: 'விலைக்காகக் காத்திருப்பவை', nobody: 'இந்தப் பக்கத்தில் யாரும் பெயரிடப்படவில்லை — பட்டியலைப் பார்க்கக் கடைக் கணினியில் உள்நுழையவும்.',
    confirmUnavailable: 'உறுதிப்படுத்தும் தாள் திறக்கவில்லை, எனவே எதுவும் அனுப்பப்படவில்லை. பக்கத்தை மீண்டும் ஏற்றவும்.', yourCost: 'உங்கள் விலை', approverWhy: 'காரணம் (விருப்பம்)',
  },
} as const);

export type OpeningCostWord = keyof typeof OPENING_COST_WORDS.en;

export interface OpeningCostRowView {
  readonly key: string;
  readonly grnId: string; readonly receiptNumber: string; readonly lineId: string; readonly productId: string; readonly name: string;
  readonly quantityMinor: number; readonly uom: string;
  readonly state: 'not_typed' | 'waiting' | 'refused';
  readonly proposalId: string; readonly costMinor: number; readonly valueMinor: number; readonly proposedBy: string; readonly byYou: boolean;
  readonly refusedBy: string; readonly reason: string;
}
export interface OpeningCostDoneView {
  readonly key: string; readonly receiptNumber: string; readonly productId: string; readonly name: string; readonly quantityMinor: number; readonly uom: string;
  readonly costMinor: number; readonly valueMinor: number; readonly proposedBy: string; readonly approvedBy: string; readonly at: string;
}

export type OpeningCostOutcome =
  | { readonly kind: 'proposed' } | { readonly kind: 'approved'; readonly books?: 'posted' | 'waiting' } | { readonly kind: 'refused_done' }
  | { readonly kind: 'zero' } | { readonly kind: 'invalid' } | { readonly kind: 'reason_needed' } | { readonly kind: 'not_permitted' }
  | { readonly kind: 'refused'; readonly whatHappened: string } | { readonly kind: 'lost_link' };

const isRec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** "32.50", "₹ 1,250" → paise; 0 stays 0 (refused by the caller in words); anything else is not a cost (null). */
export function costPaiseOf(typed: string): number | null {
  const t = typed.replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [r, p = ''] = t.split('.');
  const paise = Number(r) * 100 + Number((p + '00').slice(0, 2));
  return Number.isSafeInteger(paise) ? paise : null;
}

/** A quantity as a person reads it: grams as kg for a weighed item, a whole count otherwise. */
export function quantityWords(quantityMinor: number, uom: string): string {
  if (uom === 'kg') return `${(quantityMinor / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;
  if (uom === 'l' || uom === 'ltr') return `${(quantityMinor / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })} l`;
  return String(quantityMinor);
}

/** The value a typed cost puts on a line (OB-31: weighed lines are grams at a per-kg cost, rounded once). */
const valueOf = (quantityMinor: number, uom: string, costMinor: number): number =>
  (uom === 'kg' || uom === 'l' || uom === 'ltr') ? Math.round((quantityMinor * costMinor) / 1000) : quantityMinor * costMinor;

const newId = (): string => {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return `oc-${c?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`}`;
};

export function createOpeningCostSession(viewer: { readonly userId?: string; readonly permissions: readonly string[] } | undefined, http: HeadOfficeHttp, makeId: () => string = newId) {
  const may = viewer !== undefined && viewer.permissions.includes('inventory.movement.append');
  const words = (lang: Lang, k: OpeningCostWord): string => (OPENING_COST_WORDS[lang] ?? OPENING_COST_WORDS.en)[k];
  const refusal = (a: HttpAnswer): OpeningCostOutcome => (a.result === 'lost_link' ? { kind: 'lost_link' } : { kind: 'refused', whatHappened: a.result === 'refused' ? (a.whatHappened || a.code) : '' });
  // A "Type the cost" for one line keeps its id until it is sent and answered, so a second press is the same proposal.
  let pending: { readonly key: string; readonly id: string } | null = null;
  return {
    may, words, nobody: viewer === undefined,
    /** The list: each line still waiting for its cost, and the ones already typed and approved. */
    async load(): Promise<{ readonly rows: readonly OpeningCostRowView[]; readonly done: readonly OpeningCostDoneView[] } | 'lost_link' | 'refused'> {
      const got = await http.get('/v1/inventory/opening-stock-cost');
      if (got.result === 'lost_link') return 'lost_link';
      if (got.result !== 'ok' || !isRec(got.body)) return 'refused';
      const rows = (Array.isArray(got.body['rows']) ? got.body['rows'] as unknown[] : []).filter(isRec).map((r): OpeningCostRowView => {
        const w = isRec(r['waiting']) ? r['waiting'] : {};
        const x = isRec(r['refused']) ? r['refused'] : {};
        const cost = isRec(w['unitCost']) ? w['unitCost'] : isRec(x['unitCost']) ? x['unitCost'] : {};
        const state = r['state'] === 'waiting' || r['state'] === 'refused' ? r['state'] : 'not_typed';
        return {
          key: `${str(r['grnId'])}:${str(r['lineId'])}`, grnId: str(r['grnId']), receiptNumber: str(r['receiptNumber']), lineId: str(r['lineId']),
          productId: str(r['productId']), name: str(r['name']) || str(r['productId']), quantityMinor: num(r['quantityMinor']), uom: str(r['uom']) || 'ea', state,
          proposalId: str(w['proposalId']) || str(x['proposalId']), costMinor: num(cost['minor']), valueMinor: num(w['valueMinor']),
          proposedBy: str(w['proposedBy']) || str(x['proposedBy']), byYou: w['byYou'] === true, refusedBy: str(x['by']), reason: str(x['reason']),
        };
      });
      const done = (Array.isArray(got.body['done']) ? got.body['done'] as unknown[] : []).filter(isRec).map((d): OpeningCostDoneView => ({
        key: `${str(d['grnId'])}:${str(d['lineId'])}`, receiptNumber: str(d['receiptNumber']), productId: str(d['productId']), name: str(d['name']) || str(d['productId']),
        quantityMinor: num(d['quantityMinor']), uom: str(d['uom']) || 'ea', costMinor: isRec(d['unitCost']) ? num(d['unitCost']['minor']) : 0,
        valueMinor: num(d['valueMinor']), proposedBy: str(d['proposedBy']), approvedBy: str(d['approvedBy']), at: str(d['at']),
      }));
      return { rows, done };
    },
    /** The confirm sheet's line: item, quantity, cost each and the value it adds. */
    confirmWords(lang: Lang, row: { readonly quantityMinor: number; readonly uom: string }, name: string, costMinor: number, approving = false): string {
      return `${name} · ${quantityWords(row.quantityMinor, row.uom)} · ${rupees(costMinor)} ${words(lang, 'each')} · ${words(lang, 'adds')} ${rupees(valueOf(row.quantityMinor, row.uom, costMinor))} ${words(lang, approving ? 'valueNow' : 'toValue')}`;
    },
    stateWords(lang: Lang, state: OpeningCostRowView['state']): string {
      return words(lang, state === 'waiting' ? 'stateWaiting' : state === 'refused' ? 'stateRefused' : 'stateNotTyped');
    },
    /** The cheap check before the confirm sheet: a blank, a word or ₹0.00 is said and nothing is sent (null = fine). */
    check(typed: string): OpeningCostOutcome | null {
      if (!may) return { kind: 'not_permitted' };
      const paise = costPaiseOf(typed);
      return paise === null ? { kind: 'invalid' } : paise <= 0 ? { kind: 'zero' } : null;
    },
    paiseOf: (typed: string): number => costPaiseOf(typed) ?? 0,
    /** "Type the cost": proposes it (nothing is valued until another person approves it). */
    async propose(row: { readonly grnId: string; readonly lineId: string; readonly quantityMinor: number; readonly uom: string }, typed: string): Promise<OpeningCostOutcome> {
      if (!may) return { kind: 'not_permitted' };
      const paise = costPaiseOf(typed);
      if (paise === null) return { kind: 'invalid' };
      if (paise <= 0) return { kind: 'zero' };
      const key = JSON.stringify([row.grnId, row.lineId, paise]);
      if (pending === null || pending.key !== key) pending = { key, id: makeId() };
      const got = await http.post(`/v1/inventory/opening-stock-cost/${encodeURIComponent(pending.id)}`, { grnId: row.grnId, lineId: row.lineId, unitCostMinor: paise });
      if (got.result !== 'ok') return refusal(got);
      pending = null;
      return { kind: 'proposed' };
    },
    /** The second person's Approve / Refuse (a refusal needs a reason). */
    async decide(proposalId: string, decision: 'approve' | 'refuse', reason: string): Promise<OpeningCostOutcome> {
      if (!may) return { kind: 'not_permitted' };
      if (decision === 'refuse' && reason.trim() === '') return { kind: 'reason_needed' };
      const got = await http.post(`/v1/inventory/opening-stock-cost/${encodeURIComponent(proposalId)}/decision`, { decision, ...(reason.trim() === '' ? {} : { reason: reason.trim() }) });
      if (got.result !== 'ok') return refusal(got);
      if (decision !== 'approve') return { kind: 'refused_done' };
      // OB-963: where the approval's own opening-stock journal stands — in the books, or waiting for the accountant's rule.
      const books = isRec(got.body) && isRec(got.body['books']) ? got.body['books']['state'] : undefined;
      return books === 'posted' || books === 'waiting' ? { kind: 'approved', books } : { kind: 'approved' };
    },
    outcomeWords(lang: Lang, o: OpeningCostOutcome): string {
      const w = (k: OpeningCostWord): string => words(lang, k);
      switch (o.kind) {
        case 'proposed': return w('proposed');
        case 'approved': return w(o.books === 'posted' ? 'approvedBooked' : o.books === 'waiting' ? 'approvedBooksWait' : 'approved');
        case 'refused_done': return w('refused');
        case 'zero': return w('zero');
        case 'invalid': return w('invalid');
        case 'reason_needed': return w('reasonNeeded');
        case 'not_permitted': return w('notPermitted');
        case 'refused': return `${w('refusedBy_')} ${o.whatHappened}`;
        case 'lost_link': return w('lost');
      }
    },
  };
}

export type OpeningCostSession = ReturnType<typeof createOpeningCostSession>;
