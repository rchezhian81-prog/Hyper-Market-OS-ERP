// SUPPLIER BILLS — the capture-and-confirm screen over head office's bill-document register (D03-FR-02 · WF-05
// "Capture/OCR/import → validate → PO-GRN-invoice match → discrepancy" · M07 · P-05 · P-08). Round 12.
//
// The routes were built in round 8 (`services/purchase/src/invoice-ingestion.ts`) and had no screen. This is the screen's
// tested, DOM-free model; `web/supplier-bills.js` only draws what it hands over. It holds NO business rule of its own —
// whether a bill is a duplicate, which lines need a person, whether the lines add up, what the match pays — every one is
// head office's, and a refusal is shown in head office's own words (`error.whatHappened`). What this model does:
//
//   • HAND IN a bill: the file a buyer picked becomes the route's body — a GST e-invoice JSON (`kind: 'e_invoice'`) or a
//     scan / photo / PDF (`kind: 'scan'`). The document id is the file's own fingerprint, so handing the same file in twice
//     is ONE document (the route answers `alreadyReceived`), never two bills.
//   • CONFIRM a read draft: every line mapped to a product by a person; a line head office marked `needsFigures` carries
//     the quantity, price and amount the person typed from the paper (rupees → paise exactly, from the decimal text).
//   • TYPE a scan head office could not read (no OCR engine is connected — an outside party, said): the typed capture
//     route (`/v1/purchase/invoices/:id/capture`), the manual-entry path head office already has. The capture names the
//     scan (`documentId`), so head office itself records "typed as invoice X" on it and lists the scan as `captured` —
//     nothing about it is remembered only on this screen (round 12 follow-up).
//     The freight, duty and other charges the paper prints beside its lines ride as `charges` (M07-FR-04, re-audit 30 Oct
//     2026); an e-invoice's other charges (`OthChrg`) are read by head office itself. Head office adds them to the total,
//     keeps them on the bill and spreads them into the goods' cost at the match — none of that is decided here.
//   • CHECK it against the order: the three-way match head office runs over what IT holds (`/match`), its exceptions
//     shown line by line.
//
//   • MATCH A BILL TO A DELIVERY whose cost is not known (OB-509 · G3): goods received with no order, or not on the order,
//     are booked with their cost NOT KNOWN until the supplier's bill is matched to the receipt. Head office lists those
//     receipts with the bills on its register that could be matched (`GET /v1/inventory/receipts-cost-not-known`); a person
//     picks one and head office matches it (`POST /v1/inventory/goods-receipt/:grnId/bill-match`, `{ invoiceId }` only —
//     never a typed cost). Every refusal (the receiver matching their own delivery, a bill for another order …) is said in
//     plain English and Tamil (`billMatchWords`), with head office's own words beside it.
//
// Nothing here posts money or stock; the match is head office's record. A machine reads; a person commits (P-05).

/** One call to head office under the signed-in person's own session. `'unreachable'` when the link is down (P-08). */
export type HeadOfficeCall = (req: {
  readonly method: 'GET' | 'POST';
  readonly path: string;
  readonly body?: unknown;
  readonly idempotencyKey?: string;
}) => Promise<{ readonly status: number; readonly body: unknown } | 'unreachable'>;

/** Head office's answer: what it kept, or why not — in its own words. */
export type Answer<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly unreachable: true }
  | { readonly ok: false; readonly unreachable: false; readonly status: number; readonly code: string; readonly whatHappened: string; readonly nextSafeAction: string };

export type BillState = 'draft' | 'awaiting_manual_capture' | 'unreadable' | 'confirmed' | 'captured';

export interface BillLine {
  readonly lineNo: number;
  readonly supplierItemCode: string | null;
  readonly description: string;
  readonly hsn: string | null;
  readonly quantity: number | null;
  readonly uom: string | null;
  readonly unitPriceMinor: number | null;
  readonly lineTotalMinor: number | null;
  readonly cgstMinor: number;
  readonly sgstMinor: number;
  readonly igstMinor: number;
  readonly confidence: number;
  readonly suggestedProductId: string | null;
  readonly needsFigures: boolean;
}

export interface BillDocument {
  readonly documentId: string;
  readonly channel: 'e_invoice' | 'ocr';
  readonly state: BillState;
  readonly receivedBy: string;
  readonly receivedAt: string;
  readonly scan?: { readonly sha256: string; readonly mediaType: string; readonly bytes: number };
  readonly supplierId: string | null;
  readonly poId: string | null;
  readonly extracted: {
    readonly supplierGstin: string | null; readonly supplierInvoiceNo: string | null; readonly invoiceDate: string | null;
    readonly irn: string | null; readonly statedTotalMinor: number | null; readonly engine: string;
    /** M07-FR-04: the e-invoice's other charges (`OthChrg`) head office read beside the lines — part of the printed total. */
    readonly otherChargesMinor?: number;
    /** OB-866 B (pending item 6): the e-invoice's own round off (`RndOffAmt`), signed paise — part of the printed total. */
    readonly roundOffMinor?: number;
  } | null;
  readonly lines: readonly BillLine[];
  readonly problems: readonly string[];
  readonly confirmedBy?: string;
  readonly confirmedAt?: string;
  readonly invoiceId?: string;
  /** A scan typed on the capture screen (state `captured`): who typed it and when — head office's record. */
  readonly typedBy?: string;
  readonly typedAt?: string;
}

export interface BillRegister {
  readonly documents: readonly BillDocument[];
  readonly waiting: number;
  /** The OCR engine head office has connected, or null — none is connected yet (an outside party). */
  readonly ocrEngine: string | null;
  readonly asAt: string;
}

export interface MatchLineView { readonly productId: string; readonly status: 'matched' | 'within_tolerance' | 'blocked'; readonly payableMinor: number; readonly detail: string }
export interface MatchView {
  readonly invoiceId: string;
  readonly poId: string | null;
  readonly blocked: boolean;
  readonly payableMinor: number;
  readonly invoicedMinor: number;
  readonly withheldMinor: number;
  /** M07-FR-04: the bill's freight / duty / other charges inside `invoicedMinor` (0 when it has none) — head office's figure. */
  readonly chargesMinor: number;
  /** OB-866 B: the bill's round off inside `invoicedMinor`, signed paise (0 when it has none) — head office's figure. */
  readonly roundOffMinor: number;
  /** OB-556: how the bill's other charges stand — null when it has none. Head office's own standing, never worked out here. */
  readonly otherCharges: OtherChargesView | null;
  readonly ownerAction: string;
  readonly lines: readonly MatchLineView[];
  /** Head office's flags on the match (`invoice_unknown`, `order_over_invoiced`, …) — shown, never hidden. */
  readonly flags: readonly string[];
  /** OB-966: what the bill was checked against — its order, or (no purchase order) the delivery it was matched to. */
  readonly checkedAgainst: 'order' | 'delivery' | 'nothing';
  readonly matchedBy: string;
  readonly matchedAt: string;
}

/**
 * OB-556 (owner, 30 Oct 2026): a bill's other charges of unknown kind are in its total but NOT in stock cost until a person
 * who may match bills marks them freight/cost (then in stock cost) or a tax the supplier charged (never). Head office's standing.
 */
export interface OtherChargesView {
  readonly otherMinor: number;
  readonly kind: 'not_marked' | 'cost' | 'tax';
  readonly inStockCost: boolean;
  readonly markedBy: string | null;
  readonly reason: string | null;
}

/** A file the buyer picked, as the page read it: its name, media type, bytes (base64) and, for a JSON file, its text. */
export interface PickedFile {
  readonly name: string;
  readonly mediaType: string;
  readonly contentBase64: string;
  readonly text?: string;
  /** sha-256 of the bytes, hex — the document's id is built from it. */
  readonly sha256: string;
}

export type FileRead =
  | { readonly ok: true; readonly documentId: string; readonly body: Record<string, unknown> }
  | { readonly ok: false; readonly problem: 'not_a_bill_file' | 'not_json' };

const SCAN_TYPES = /^(image\/(png|jpeg|webp)|application\/pdf)$/;

/** The document id for a file: its own fingerprint, so one file is one document however often it is handed in. */
export const documentIdFor = (sha256: string): string => `bill-${sha256.slice(0, 20)}`;

/**
 * The route's body for a picked file. A `.json` file is a GST e-invoice (`eInvoice` is the parsed JSON — head office reads
 * it and refuses by name what is not one); an image or a PDF is a scan. Anything else is not a bill this screen can hand
 * in (said, nothing sent). `supplierId` and `poId` ride along when the person named them.
 */
export function readPickedFile(file: PickedFile, named: { readonly supplierId?: string; readonly poId?: string } = {}): FileRead {
  const extra = {
    ...(named.supplierId !== undefined && named.supplierId.trim() !== '' ? { supplierId: named.supplierId.trim() } : {}),
    ...(named.poId !== undefined && named.poId.trim() !== '' ? { poId: named.poId.trim() } : {}),
  };
  const documentId = documentIdFor(file.sha256);
  if (file.mediaType === 'application/json' || /\.json$/i.test(file.name)) {
    let eInvoice: unknown;
    try { eInvoice = JSON.parse(file.text ?? ''); } catch { return { ok: false, problem: 'not_json' }; }
    return { ok: true, documentId, body: { kind: 'e_invoice', eInvoice, ...extra } };
  }
  if (SCAN_TYPES.test(file.mediaType)) return { ok: true, documentId, body: { kind: 'scan', mediaType: file.mediaType, contentBase64: file.contentBase64, ...extra } };
  return { ok: false, problem: 'not_a_bill_file' };
}

/** Rupees as a person typed them ("50", "12.5", "1,234.50") → paise, exactly from the text; undefined when not money. */
export function rupeesToPaise(text: string): number | undefined {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.replace(/[,\s₹]/g, ''));
  return m === null ? undefined : Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
}

/**
 * OB-866 B: a bill's round off as typed — signed rupees ("-0.40", "−0.40", "+0.40", "0.40") → signed paise; a blank is 0;
 * undefined when not money. Whether it is within ±₹1.00 is head office's judgement, refused in its words.
 */
export function signedRupeesToPaise(text: string | undefined): number | undefined {
  if (text === undefined || text.trim() === '') return 0;
  const t = text.replace(/[,\s₹]/g, '').replace(/^[−–]/, '-');
  const sign = t.startsWith('-') ? -1 : 1;
  const paise = rupeesToPaise(t.replace(/^[-+]/, ''));
  return paise === undefined ? undefined : sign * paise || 0;
}

/** A quantity as typed, in the line's unit → its smallest steps (OB-31: kg and L in thousandths); undefined when it does not fit. */
export function quantityToSteps(text: string, uom: string | null): number | undefined {
  const m = /^(\d+)(?:\.(\d{1,3}))?$/.exec(text.trim());
  if (m === null) return undefined;
  const steps = uom === 'kg' || uom === 'L' ? 1000 : 1;
  const frac = m[2] ?? '';
  if (steps === 1) return frac.replace(/0/g, '') === '' ? Number(m[1]) : undefined;
  return Number(m[1]) * steps + Number(frac.padEnd(3, '0'));
}

/** What the person entered for one line of a draft: the product, and — for a line head office marked — the figures. */
export interface LineEntry { readonly lineNo: number; readonly productId: string; readonly quantity?: string; readonly unitPrice?: string; readonly amount?: string }

/**
 * The confirmation body. Every line the person mapped goes with its product; a line whose figures they typed goes with them
 * (exact paise). A line left unmapped or a figure that is not money is NOT filled in here — it is left out, so head office
 * refuses the confirmation by name (`lines_need_a_person`) and nothing is recorded. This model never decides it is fine.
 */
export function confirmBody(doc: BillDocument, input: { readonly invoiceId: string; readonly supplierId?: string; readonly poId?: string; readonly entries: readonly LineEntry[]; readonly acceptTotalDifference?: boolean }): Record<string, unknown> {
  const byLine = new Map(input.entries.map((e) => [e.lineNo, e]));
  const lines = doc.lines.flatMap((d) => {
    const e = byLine.get(d.lineNo);
    if (e === undefined || e.productId.trim() === '') return [];
    const quantity = e.quantity === undefined || e.quantity.trim() === '' ? undefined : quantityToSteps(e.quantity, d.uom);
    const unitPriceMinor = e.unitPrice === undefined || e.unitPrice.trim() === '' ? undefined : rupeesToPaise(e.unitPrice);
    const lineTotalMinor = e.amount === undefined || e.amount.trim() === '' ? undefined : rupeesToPaise(e.amount);
    const typed = quantity !== undefined && unitPriceMinor !== undefined && lineTotalMinor !== undefined;
    return [{ lineNo: d.lineNo, productId: e.productId.trim(), ...(typed ? { quantity, unitPriceMinor, lineTotalMinor } : {}) }];
  });
  return {
    invoiceId: input.invoiceId.trim(), lines,
    ...(input.supplierId !== undefined && input.supplierId.trim() !== '' ? { supplierId: input.supplierId.trim() } : {}),
    ...(input.poId !== undefined && input.poId.trim() !== '' ? { poId: input.poId.trim() } : {}),
    ...(input.acceptTotalDifference === true ? { acceptTotalDifference: true } : {}),
  };
}

/** One typed line of a bill head office could not read (the scan path with no OCR engine). */
export interface TypedLine { readonly productId: string; readonly quantity: string; readonly unitPrice: string; readonly amount: string; readonly cgst?: string; readonly sgst?: string }

/**
 * M07-FR-04 (re-audit 30 Oct 2026): the freight, duty and other charges the paper prints beside its lines, as typed (rupees).
 * Each is optional; a blank is none. They are part of the bill's total — head office keeps them on the bill and, when the
 * bill is matched against an issued order, spreads them into the cost of the goods (its rule, not this screen's).
 */
export interface TypedCharges { readonly freight?: string; readonly duty?: string; readonly other?: string }

export type TypedCapture =
  | { readonly ok: true; readonly invoiceId: string; readonly body: Record<string, unknown> }
  | { readonly ok: false; readonly problem: 'needs_invoice_supplier_total' | 'not_money' | 'charges_not_money' | 'round_off_not_money'; readonly line?: number };

/**
 * The typed-capture body (`POST /v1/purchase/invoices/:invoiceId/capture`): the bill as the paper says it. Only the shape is
 * checked here (an invoice number, a supplier, a total, figures that are money) — whether the lines multiply and add up to
 * the total is head office's judgement, refused in its words.
 */
export function typedCaptureBody(input: { readonly invoiceId: string; readonly supplierId: string; readonly poId?: string; readonly total: string; readonly lines: readonly TypedLine[]; readonly documentId?: string; readonly charges?: TypedCharges; /** OB-866 B: the paper's "Round off" line, signed rupees; blank is none. */ readonly roundOff?: string }): TypedCapture {
  const declaredTotalMinor = rupeesToPaise(input.total);
  if (input.invoiceId.trim() === '' || input.supplierId.trim() === '' || input.total.trim() === '' || input.lines.length === 0) return { ok: false, problem: 'needs_invoice_supplier_total' };
  if (declaredTotalMinor === undefined) return { ok: false, problem: 'not_money' };
  const lines: Record<string, unknown>[] = [];
  for (const [i, l] of input.lines.entries()) {
    const quantity = quantityToSteps(l.quantity, null);
    const unitPriceMinor = rupeesToPaise(l.unitPrice);
    const lineTotalMinor = rupeesToPaise(l.amount);
    const cgstMinor = l.cgst === undefined || l.cgst.trim() === '' ? 0 : rupeesToPaise(l.cgst);
    const sgstMinor = l.sgst === undefined || l.sgst.trim() === '' ? 0 : rupeesToPaise(l.sgst);
    if (l.productId.trim() === '' || quantity === undefined || unitPriceMinor === undefined || lineTotalMinor === undefined || cgstMinor === undefined || sgstMinor === undefined) return { ok: false, problem: 'not_money', line: i + 1 };
    lines.push({ productId: l.productId.trim(), quantity, unitPriceMinor, lineTotalMinor, ...(cgstMinor > 0 ? { cgstMinor } : {}), ...(sgstMinor > 0 ? { sgstMinor } : {}) });
  }
  // M07-FR-04: the charges beside the lines, exact paise; a blank is none, and none at all sends no `charges` (as before).
  const charge = (text: string | undefined): number | undefined => (text === undefined || text.trim() === '' ? 0 : rupeesToPaise(text));
  const freightMinor = charge(input.charges?.freight); const dutyMinor = charge(input.charges?.duty); const otherMinor = charge(input.charges?.other);
  if (freightMinor === undefined || dutyMinor === undefined || otherMinor === undefined) return { ok: false, problem: 'charges_not_money' };
  const charges = freightMinor + dutyMinor + otherMinor === 0 ? undefined : { freightMinor, dutyMinor, otherMinor };
  // OB-866 B: the round off, signed paise; a blank (or nought) sends none, so a bill without one reads exactly as before.
  const roundOffMinor = signedRupeesToPaise(input.roundOff);
  if (roundOffMinor === undefined) return { ok: false, problem: 'round_off_not_money' };
  return {
    ok: true, invoiceId: input.invoiceId.trim(),
    body: {
      supplierId: input.supplierId.trim(), ...(input.poId !== undefined && input.poId.trim() !== '' ? { poId: input.poId.trim() } : {}), declaredTotalMinor, lines,
      ...(charges === undefined ? {} : { charges }),
      ...(roundOffMinor === 0 ? {} : { roundOffMinor }),
      // The scan this bill was typed from: head office links it (and refuses by name a scan that is not waiting to be typed).
      ...(input.documentId !== undefined && input.documentId.trim() !== '' ? { documentId: input.documentId.trim() } : {}),
    },
  };
}

/** Head office's match record → what the screen shows: the verdict, the money, and each line's exception in its words. */
export function presentMatch(raw: unknown): MatchView | null {
  if (raw === null || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (typeof m['invoiceId'] !== 'string' || typeof m['blocked'] !== 'boolean' || !Array.isArray(m['lines'])) return null;
  const lines = (m['lines'] as Record<string, unknown>[]).map((l) => ({
    productId: String(l['productId']), status: l['status'] as MatchLineView['status'], payableMinor: Number(l['payableMinor'] ?? 0), detail: String(l['detail'] ?? ''),
  }));
  return {
    invoiceId: m['invoiceId'], poId: typeof m['poId'] === 'string' ? m['poId'] : null, blocked: m['blocked'],
    payableMinor: Number(m['payableMinor'] ?? 0), invoicedMinor: Number(m['invoicedMinor'] ?? 0), withheldMinor: Number(m['withheldMinor'] ?? 0),
    chargesMinor: Number((m['landedCharges'] as { totalMinor?: unknown } | undefined)?.totalMinor ?? 0),
    roundOffMinor: Number(m['roundOffMinor'] ?? 0),
    otherCharges: presentOtherCharges(m['otherCharges']),
    ownerAction: String(m['ownerAction'] ?? ''),
    // Exceptions first (P-03): a blocked line before one within tolerance before a matched one.
    lines: [...lines].sort((a, b) => rank(a.status) - rank(b.status)),
    flags: Array.isArray(m['flags']) ? (m['flags'] as unknown[]).map(String) : [],
    checkedAgainst: checkedAgainstOf(m['sources']),
    matchedBy: String(m['matchedBy'] ?? ''), matchedAt: String(m['matchedAt'] ?? ''),
  };
}
/** OB-966: head office's `sources.received` → what the bill was checked against (head office's own record, never guessed). */
const checkedAgainstOf = (sources: unknown): MatchView['checkedAgainst'] => {
  const r = (sources as { received?: unknown } | null | undefined)?.received;
  return r === 'the_delivery_matched_to_the_bill' ? 'delivery' : r === 'goods_receipts_folded_into_the_order' ? 'order' : 'nothing';
};

/** Head office's other-charges standing → the screen's; null when the bill has none (or the answer is not one). */
export function presentOtherCharges(raw: unknown): OtherChargesView | null {
  if (raw === null || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const kind = o['kind'];
  if (typeof o['otherMinor'] !== 'number' || (kind !== 'not_marked' && kind !== 'cost' && kind !== 'tax')) return null;
  const marking = (o['marking'] ?? null) as { markedBy?: unknown; reason?: unknown } | null;
  return {
    otherMinor: o['otherMinor'], kind, inStockCost: o['inStockCost'] === true,
    markedBy: typeof marking?.markedBy === 'string' ? marking.markedBy : null, reason: typeof marking?.reason === 'string' ? marking.reason : null,
  };
}

const rupees = (minor: number): string => `₹${(minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Every word of the other-charges marking (OB-556), English and Tamil. */
export const OTHER_CHARGES_WORDS: Readonly<Record<BillMatchLang, Readonly<Record<string, string>>>> = Object.freeze({
  en: {
    not_marked: 'of other charges on this bill are NOT yet in stock cost — nobody has said what they are. Mark them below.',
    cost: 'of other charges were marked freight / part of the goods\' cost by', costTail: '— they are in stock cost.',
    tax: 'of other charges were marked a tax by', taxTail: '— they are never in stock cost.',
    markedCost: 'Marked as freight / cost — they are now in the stock\'s cost.', markedTax: 'Marked as tax — they stay out of the stock\'s cost.',
    alreadyMarked: 'They were already marked that way — nothing was changed.',
    reason_needed: 'Write why you say so first — nothing was sent.',
    other_charges_already_marked: 'Not changed — somebody already marked these charges the other way. A marking is never overwritten; raise it with the accountant.',
    segregation_of_duties: 'Not marked — you raised, received or paid this order, so another person must say what its charges are.',
    forbidden: 'Not marked — your role cannot match supplier bills.',
    no_other_charges: 'Not marked — this bill has no other charges.',
    invoice_unknown: 'Not marked — that bill is not on head office\'s register.',
    unreachable: 'Head office cannot be reached — nothing was changed. Try again when connected.',
    other: 'Not marked — head office refused it.', headOfficeSaid: 'Head office said:',
  },
  ta: {
    not_marked: 'இந்த பில்லில் உள்ள பிற கட்டணங்கள் இன்னும் சரக்கு விலையில் சேர்க்கப்படவில்லை — அவை என்ன என்று யாரும் சொல்லவில்லை. கீழே குறிக்கவும்.',
    cost: 'பிற கட்டணங்களைச் சரக்குக் கட்டணம் / பொருட்களின் விலையின் பகுதி எனக் குறித்தவர்', costTail: '— அவை சரக்கு விலையில் உள்ளன.',
    tax: 'பிற கட்டணங்களை வரி எனக் குறித்தவர்', taxTail: '— அவை ஒருபோதும் சரக்கு விலையில் சேராது.',
    markedCost: 'சரக்குக் கட்டணம் / விலை எனக் குறிக்கப்பட்டது — அவை இப்போது சரக்கின் விலையில் உள்ளன.', markedTax: 'வரி எனக் குறிக்கப்பட்டது — அவை சரக்கின் விலையில் சேராது.',
    alreadyMarked: 'ஏற்கனவே அப்படியே குறிக்கப்பட்டுள்ளது — எதுவும் மாற்றப்படவில்லை.',
    reason_needed: 'முதலில் ஏன் என்று எழுதுங்கள் — எதுவும் அனுப்பப்படவில்லை.',
    other_charges_already_marked: 'மாற்றப்படவில்லை — இந்தக் கட்டணங்களை ஏற்கனவே ஒருவர் வேறு விதமாகக் குறித்துள்ளார். குறிப்பு ஒருபோதும் மேலெழுதப்படாது; கணக்காளரிடம் தெரிவிக்கவும்.',
    segregation_of_duties: 'குறிக்கப்படவில்லை — இந்த ஆர்டரை நீங்கள் போட்டீர்கள், பெற்றீர்கள் அல்லது செலுத்தினீர்கள்; எனவே அதன் கட்டணங்கள் என்ன என்று வேறு ஒருவர் சொல்ல வேண்டும்.',
    forbidden: 'குறிக்கப்படவில்லை — உங்கள் பங்கால் சப்ளையர் பில்களைப் பொருத்த முடியாது.',
    no_other_charges: 'குறிக்கப்படவில்லை — இந்த பில்லில் பிற கட்டணங்கள் இல்லை.',
    invoice_unknown: 'குறிக்கப்படவில்லை — அந்த பில் தலைமை அலுவலகப் பதிவேட்டில் இல்லை.',
    unreachable: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை — எதுவும் மாற்றப்படவில்லை. இணைப்பு கிடைத்ததும் மீண்டும் முயலவும்.',
    other: 'குறிக்கப்படவில்லை — தலைமை அலுவலகம் மறுத்தது.', headOfficeSaid: 'தலைமை அலுவலகம் சொன்னது:',
  },
});

/** How a bill's other charges stand, in the reader's language — ₹X not yet in stock cost is said plainly (P-08). */
export function otherChargesSaid(lang: BillMatchLang, o: OtherChargesView): string {
  const w = OTHER_CHARGES_WORDS[lang];
  if (o.kind === 'not_marked') return `${rupees(o.otherMinor)} ${w['not_marked']!}`;
  const reason = o.reason === null ? '' : ` (${o.reason})`;
  return o.kind === 'cost' ? `${rupees(o.otherMinor)} ${w['cost']!} ${o.markedBy ?? ''}${reason} ${w['costTail']!}` : `${rupees(o.otherMinor)} ${w['tax']!} ${o.markedBy ?? ''}${reason} ${w['taxTail']!}`;
}

export type OtherChargesAnswer = Answer<{ readonly otherCharges: OtherChargesView | null; readonly alreadyMarked: boolean; readonly kind: 'cost' | 'tax' }> | { readonly ok: false; readonly unreachable: false; readonly status: 0; readonly code: 'reason_needed'; readonly whatHappened: ''; readonly nextSafeAction: '' };

/** The marking's answer in plain words: what happened; for a refusal, head office's own words beside it. */
export function otherChargesWords(lang: BillMatchLang, answer: OtherChargesAnswer): { readonly good: boolean; readonly text: string } {
  const w = OTHER_CHARGES_WORDS[lang];
  if (answer.ok) return { good: true, text: answer.value.alreadyMarked ? w['alreadyMarked']! : answer.value.kind === 'cost' ? w['markedCost']! : w['markedTax']! };
  if (answer.unreachable) return { good: false, text: w['unreachable']! };
  const plain = w[answer.code] ?? w['other']!;
  return { good: false, text: answer.whatHappened === '' ? plain : `${plain} ${w['headOfficeSaid']!} ${answer.whatHappened}` };
}

/**
 * OB-937 A (owner, 27 Nov 2026, in writing): head office refuses a supplier's credit note or debit note handed in as a bill
 * (an e-invoice `Typ` CRN / DBN, or a scan read as one). The page says why in plain words, English and Tamil — nothing was
 * recorded, and where it belongs instead.
 */
export const HAND_IN_WORDS: Readonly<Record<BillMatchLang, Readonly<Record<string, string>>>> = Object.freeze({
  en: {
    einvoice_is_credit_note: 'This file is a supplier\'s credit note, not a bill. Nothing was recorded. Record it under Debit notes → Supplier accepted.',
    einvoice_is_debit_note: 'This file is a supplier\'s debit note, not a bill. Nothing was recorded. Ask the accountant how to record it.',
  },
  ta: {
    einvoice_is_credit_note: 'இந்தக் கோப்பு சப்ளையரின் வரவுக் குறிப்பு, பில் அல்ல. எதுவும் பதிவு செய்யப்படவில்லை. அதைப் பற்றுக் குறிப்புகள் → சப்ளையர் ஏற்றார் என்பதில் பதிவு செய்யுங்கள்.',
    einvoice_is_debit_note: 'இந்தக் கோப்பு சப்ளையரின் பற்றுக் குறிப்பு, பில் அல்ல. எதுவும் பதிவு செய்யப்படவில்லை. அதை எப்படிப் பதிவு செய்வது என்று கணக்காளரிடம் கேளுங்கள்.',
  },
});

/** A hand-in refusal that has its own plain words (`HAND_IN_WORDS`), in the reader's language; null for any other answer. */
export function handInWords(lang: BillMatchLang, answer: { readonly ok: boolean; readonly unreachable?: boolean; readonly code?: string }): string | null {
  if (answer.ok || answer.unreachable === true || answer.code === undefined) return null;
  return HAND_IN_WORDS[lang][answer.code] ?? null;
}

const rank = (s: MatchLineView['status']): number => (s === 'blocked' ? 0 : s === 'within_tolerance' ? 1 : 2);

/** What still needs a person on a document, so the register can say it (control by exception, P-03). */
export function whatItNeeds(doc: BillDocument): 'map_and_confirm' | 'type_it' | 'nothing' {
  if (doc.state === 'confirmed' || doc.state === 'captured') return 'nothing';
  return doc.state === 'draft' ? 'map_and_confirm' : 'type_it';
}

const answerOf = <T>(r: { status: number; body: unknown } | 'unreachable', take: (body: unknown) => T): Answer<T> => {
  if (r === 'unreachable') return { ok: false, unreachable: true };
  if (r.status >= 200 && r.status < 300) return { ok: true, value: take(r.body) };
  const e = ((r.body ?? {}) as { error?: { code?: string; whatHappened?: string; nextSafeAction?: string } }).error ?? {};
  return { ok: false, unreachable: false, status: r.status, code: e.code ?? String(r.status), whatHappened: e.whatHappened ?? `head office answered ${r.status}`, nextSafeAction: e.nextSafeAction ?? '' };
};

/** A short, stable digest of a body — the idempotency key of a write, so a re-click collapses and a changed body is new. */
export function bodyKey(prefix: string, body: unknown): string {
  const text = JSON.stringify(body);
  let h1 = 0x811c9dc5; let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) { const c = text.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 ^ c, 2246822519) >>> 0; }
  return `${prefix}-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

const nonce = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// ── OB-509 (G3): receipts whose cost is not known, and matching a registered bill to one ─────────────────────────────

/** A bill on head office's register that could be matched to a waiting receipt — its price for each waiting product. */
export interface CandidateBillView {
  readonly invoiceId: string;
  readonly supplierId: string;
  readonly poId: string | null;
  readonly currency: string;
  readonly prices: readonly { readonly productId: string; readonly unitPriceMinor: number; readonly unitPricePer?: number }[];
  readonly checkedBy: string | null;
}

/** One receipt still waiting for its supplier's bill, as head office listed it. */
export interface WaitingReceiptView {
  readonly grnId: string;
  readonly number: string;
  readonly poId: string | null;
  readonly warehouseId: string;
  readonly receivedBy: string;
  readonly receivedAt: string;
  readonly waiting: readonly { readonly lineId: string; readonly productId: string; readonly uom: string; readonly because: 'no_issued_order' | 'not_on_order'; readonly inStockMinor: number }[];
  readonly bills: readonly CandidateBillView[];
  /** The reader booked this delivery in — head office refuses them the match (§28); the screen says so and offers nothing. */
  readonly receivedByYou: boolean;
}

export interface WaitingForBillList {
  readonly receipts: readonly WaitingReceiptView[];
  readonly count: number;
  readonly asAt: string;
}

/** What head office answered a match: the lines whose cost the bill made known, and any still waiting. */
export interface ReceiptBillMatchView {
  readonly matched: readonly { readonly lineId: string; readonly productId: string; readonly unitCost: { readonly minor: number; readonly currency: string; readonly per?: number }; readonly quantityMinor: number; readonly valueMinor: number }[];
  readonly stillNotKnown: readonly { readonly lineId: string; readonly productId: string }[];
  readonly alreadyMatched: boolean;
  /** OB-966: the delivery came with NO purchase order — the bill is now checked against it and goes to the books. */
  readonly checkedAgainstTheDelivery: boolean;
}

export type BillMatchLang = 'en' | 'ta';

/** Every refusal of the bill match head office can give, said in plain words for the office — English and Tamil. */
export const BILL_MATCH_WORDS: Readonly<Record<BillMatchLang, Readonly<Record<string, string>>>> = Object.freeze({
  en: {
    matched: 'Matched — the cost of these goods is now the bill\'s, and their stock is valued at it.',
    checkedAgainstTheDelivery: 'The bill is checked against the delivery (no purchase order) and goes to the books with the next “Post the payables to the books”.',
    alreadyMatched: 'This bill was already matched to this delivery — nothing was changed.',
    stillWaiting: 'Still waiting for a bill:',
    unreachable: 'Head office cannot be reached — nothing was changed. Try again when connected.',
    pickBill: 'Pick the supplier bill first.', pick_a_bill: 'Pick the supplier bill first — nothing was sent.',
    receivedByYou: 'You booked this delivery in, so another person must match its bill.',
    self_match: 'Not matched — you booked this delivery in, so another person (the buyer or the accountant) must match its bill.',
    bill_for_another_order: 'Not matched — that bill is for a different purchase order (or for none) than this delivery.',
    bill_unknown: 'Not matched — that bill is not on head office\'s register. Hand it in or type it above first.',
    receipt_unknown: 'Not matched — head office has no such delivery. The store may not have synchronised yet.',
    nothing_waiting_for_a_bill: 'Not matched — nothing on this delivery is waiting for that bill.',
    bill_names_none_of_these_goods: 'Not matched — that bill does not name any of the goods whose cost is not known.',
    bill_match_not_available: 'Not matched — head office cannot match bills to deliveries just now.',
    not_readable_as_a_bill_match: 'Not matched — only a bill on the register can be matched; a typed cost is never taken.',
    forbidden: 'Not matched — your role cannot match supplier bills.',
    outside_your_branch_scope: 'Not matched — that delivery belongs to a store outside yours.',
    other: 'Not matched — head office refused it.',
    headOfficeSaid: 'Head office said:',
  },
  ta: {
    matched: 'பொருத்தப்பட்டது — இந்தப் பொருட்களின் விலை இப்போது பில்லின் விலை; அவற்றின் இருப்பு அந்த விலையில் மதிப்பிடப்படுகிறது.',
    checkedAgainstTheDelivery: 'பில் டெலிவரியுடன் சரிபார்க்கப்பட்டது (கொள்முதல் ஆர்டர் இல்லை); அடுத்த “கொடுக்க வேண்டியவற்றைக் கணக்குகளில் பதிவு செய்” உடன் கணக்குகளுக்குச் செல்லும்.',
    alreadyMatched: 'இந்த பில் ஏற்கனவே இந்த டெலிவரியுடன் பொருத்தப்பட்டது — எதுவும் மாற்றப்படவில்லை.',
    stillWaiting: 'இன்னும் பில்லுக்காகக் காத்திருப்பவை:',
    unreachable: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை — எதுவும் மாற்றப்படவில்லை. இணைப்பு கிடைத்ததும் மீண்டும் முயலவும்.',
    pickBill: 'முதலில் சப்ளையர் பில்லைத் தேர்ந்தெடுக்கவும்.', pick_a_bill: 'முதலில் சப்ளையர் பில்லைத் தேர்ந்தெடுக்கவும் — எதுவும் அனுப்பப்படவில்லை.',
    receivedByYou: 'இந்த டெலிவரியை நீங்கள் பெற்றீர்கள்; எனவே அதன் பில்லை வேறு ஒருவர் பொருத்த வேண்டும்.',
    self_match: 'பொருத்தப்படவில்லை — இந்த டெலிவரியை நீங்கள் பெற்றீர்கள்; எனவே வேறு ஒருவர் (வாங்குநர் அல்லது கணக்காளர்) அதன் பில்லைப் பொருத்த வேண்டும்.',
    bill_for_another_order: 'பொருத்தப்படவில்லை — அந்த பில் இந்த டெலிவரியின் கொள்முதல் ஆர்டருக்கானது அல்ல.',
    bill_unknown: 'பொருத்தப்படவில்லை — அந்த பில் தலைமை அலுவலகப் பதிவேட்டில் இல்லை. முதலில் மேலே அதைக் கொடுக்கவும் அல்லது தட்டச்சு செய்யவும்.',
    receipt_unknown: 'பொருத்தப்படவில்லை — அப்படி ஒரு டெலிவரி தலைமை அலுவலகத்தில் இல்லை. கடை இன்னும் ஒத்திசைக்காமல் இருக்கலாம்.',
    nothing_waiting_for_a_bill: 'பொருத்தப்படவில்லை — இந்த டெலிவரியில் எதுவும் அந்த பில்லுக்காகக் காத்திருக்கவில்லை.',
    bill_names_none_of_these_goods: 'பொருத்தப்படவில்லை — விலை தெரியாத பொருட்கள் எதுவும் அந்த பில்லில் இல்லை.',
    bill_match_not_available: 'பொருத்தப்படவில்லை — தலைமை அலுவலகத்தால் இப்போது பில்களை டெலிவரிகளுடன் பொருத்த முடியாது.',
    not_readable_as_a_bill_match: 'பொருத்தப்படவில்லை — பதிவேட்டில் உள்ள பில்லை மட்டுமே பொருத்த முடியும்; தட்டச்சு செய்த விலை ஒருபோதும் ஏற்கப்படாது.',
    forbidden: 'பொருத்தப்படவில்லை — உங்கள் பங்கால் சப்ளையர் பில்களைப் பொருத்த முடியாது.',
    outside_your_branch_scope: 'பொருத்தப்படவில்லை — அந்த டெலிவரி உங்கள் கடைக்கு வெளியே உள்ள கடையைச் சேர்ந்தது.',
    other: 'பொருத்தப்படவில்லை — தலைமை அலுவலகம் மறுத்தது.',
    headOfficeSaid: 'தலைமை அலுவலகம் சொன்னது:',
  },
});

/**
 * The match's answer in the reader's language: what happened in plain words; for a refusal, head office's own words beside it
 * (they name the bill and the delivery). `good` tells the page which tone to draw.
 */
export function billMatchWords(lang: BillMatchLang, answer: Answer<ReceiptBillMatchView>): { readonly good: boolean; readonly text: string } {
  const w = BILL_MATCH_WORDS[lang];
  if (answer.ok) {
    const still = answer.value.stillNotKnown.map((l) => l.productId);
    const head0 = answer.value.alreadyMatched ? w['alreadyMatched']! : w['matched']!;
    // OB-966: with no purchase order, the bill is checked against this delivery — said, so nobody looks for an order check.
    const head = answer.value.checkedAgainstTheDelivery && !answer.value.alreadyMatched ? `${head0} ${w['checkedAgainstTheDelivery']!}` : head0;
    return { good: true, text: still.length === 0 ? head : `${head} ${w['stillWaiting']!} ${still.join(', ')}` };
  }
  if (answer.unreachable) return { good: false, text: w['unreachable']! };
  const plain = w[answer.code] ?? w['other']!;
  return { good: false, text: answer.whatHappened === '' ? plain : `${plain} ${w['headOfficeSaid']!} ${answer.whatHappened}` };
}

const asWaitingList = (b: unknown): WaitingForBillList => {
  const body = (b ?? {}) as { receipts?: unknown; count?: unknown; asAt?: unknown };
  const receipts = Array.isArray(body.receipts) ? body.receipts as WaitingReceiptView[] : [];
  return { receipts, count: typeof body.count === 'number' ? body.count : receipts.length, asAt: typeof body.asAt === 'string' ? body.asAt : '' };
};

/**
 * D-045 (fix batch 3): a bill on head office's supplier-invoice register still waiting to be checked against its order —
 * never checked, or checked and held back (`GET /v1/purchase/invoices`, read with `purchase.commitment.read`, a word the
 * accountant already holds). The page lists these for a person who may match bills but not hand them in.
 */
export interface BillToCheck {
  readonly invoiceId: string;
  readonly supplierId: string;
  readonly poId: string | null;
  readonly totalMinor: number;
  readonly state: 'not_checked' | 'held_back';
}

/** Head office's invoice register → the bills still waiting for a check, in head office's order (exceptions first). Pure. */
export function billsToCheckOf(body: unknown): readonly BillToCheck[] {
  const rows = Array.isArray((body as { invoices?: unknown } | null)?.invoices) ? (body as { invoices: { invoice?: Record<string, unknown>; match?: { blocked?: unknown } | null }[] }).invoices : [];
  return rows.flatMap((r) => {
    const i = r.invoice;
    if (i === undefined || typeof i['invoiceId'] !== 'string') return [];
    const state = r.match === null || r.match === undefined ? 'not_checked' : r.match.blocked === true ? 'held_back' : null;
    if (state === null) return [];
    return [{ invoiceId: i['invoiceId'], supplierId: String(i['supplierId'] ?? ''), poId: typeof i['poId'] === 'string' ? i['poId'] : null, totalMinor: Number(i['totalMinor'] ?? 0), state }];
  });
}

/**
 * D-043 (fix batch 3): a paper bill's lines filled from its purchase order — each product's quantity RECEIVED so far and the
 * agreed price, so only what the paper shows differently (and its GST) is typed. Lines this cannot fill exactly — a weighed
 * product, a price per case, nothing received yet — are left for the person (named in `left`), never guessed. Pure.
 */
export function typedLinesFromOrder(order: unknown): { readonly lines: readonly TypedLine[]; readonly left: readonly string[] } {
  const o = (order ?? {}) as { lines?: unknown; receivedByProduct?: unknown };
  const received = (o.receivedByProduct ?? {}) as Record<string, unknown>;
  const lines: TypedLine[] = []; const left: string[] = []; const seen = new Set<string>();
  for (const l of Array.isArray(o.lines) ? o.lines as Record<string, unknown>[] : []) {
    const productId = String(l['productId'] ?? '');
    if (productId === '' || seen.has(productId)) continue;
    seen.add(productId);
    const cost = (l['unitCost'] ?? {}) as { minor?: unknown; per?: unknown };
    const uom = typeof l['uom'] === 'string' ? l['uom'].toLowerCase() : 'ea';
    const qty = received[productId];
    if (typeof cost.minor !== 'number' || (cost.per !== undefined && cost.per !== 1) || !['ea', 'pcs', 'nos', 'each'].includes(uom) || typeof qty !== 'number' || !Number.isInteger(qty) || qty <= 0) { left.push(productId); continue; }
    const rupeesText = (minor: number): string => (minor / 100).toFixed(2);
    lines.push({ productId, quantity: String(qty), unitPrice: rupeesText(cost.minor), amount: rupeesText(cost.minor * qty) });
  }
  return { lines, left };
}

// ── Batch 20b · A2 (M07-FR-04 · D-043): the GST RATE of each typed line, filled from the item as a STARTING value ──────────
// The typing form's "GST rate (%)" box is filled from the item master's rate (the published catalogue's, through head
// office) and marked "from the item — check against the bill". The person keeps it or types what the bill says. A typed
// rate that differs from the item's is FLAGGED for a second look — never changed back, never changed silently. The rate is a
// check only: it is NOT sent with the bill, and nothing about how GST is worked out, checked or posted changes (the CGST and
// SGST amounts are still typed from the paper). Pure.

/** A rate typed as a person writes it ("5", "18%", "2.5") → basis points; undefined when it is not a GST rate. */
export function percentToBps(text: string): number | undefined {
  const t = text.trim().replace(/%$/, '').trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(t)) return undefined;
  const bps = Math.round(Number(t) * 100);
  return bps >= 0 && bps <= 4_000 ? bps : undefined;
}
/** Basis points as the rate a bill prints: 500 → "5", 250 → "2.5", 1800 → "18". */
export const bpsToPercent = (bps: number): string => (bps / 100).toFixed(2).replace(/\.?0+$/, '');

export type GstRateMark =
  | { readonly kind: 'not_looked_up' }
  /** The box holds the item's own rate — "from the item — check against the bill". */
  | { readonly kind: 'from_item'; readonly itemPercent: string }
  /** The typed rate differs from the item's — flagged for a second look. */
  | { readonly kind: 'differs'; readonly itemPercent: string; readonly typedPercent: string }
  /** The item has no rate held — the person types it from the bill. */
  | { readonly kind: 'no_item_rate' }
  /** What was typed is not a rate. */
  | { readonly kind: 'not_a_rate' };

/** The mark beside a line's rate box. `itemBps`: undefined = not looked up yet; null = the item has no rate held. */
export function gstRateMark(typed: string, itemBps: number | null | undefined): GstRateMark {
  if (itemBps === undefined) return { kind: 'not_looked_up' };
  const text = typed.trim();
  if (text !== '' && percentToBps(text) === undefined) return { kind: 'not_a_rate' };
  if (itemBps === null) return { kind: 'no_item_rate' };
  const item = bpsToPercent(itemBps);
  if (text === '') return { kind: 'from_item', itemPercent: item };
  const bps = percentToBps(text)!;
  return bps === itemBps ? { kind: 'from_item', itemPercent: item } : { kind: 'differs', itemPercent: item, typedPercent: bpsToPercent(bps) };
}

/** The lines whose typed rate differs from the item's, as the second person's check names them ("line 2: typed 12%, the item says 5%"). */
export function gstRateSecondLook(lines: readonly { readonly productId: string; readonly rate: string; readonly itemBps: number | null | undefined }[]): readonly string[] {
  const out: string[] = [];
  lines.forEach((l, i) => {
    const m = gstRateMark(l.rate, l.itemBps);
    if (m.kind === 'differs') out.push(`line ${i + 1} (${l.productId}): GST typed ${m.typedPercent}%, the item says ${m.itemPercent}%`);
  });
  return out;
}

export interface SupplierBillsSession {
  /** Whether the signed-in person may hand in, confirm and type bills (`purchase.invoice.capture`). */
  readonly mayCapture: boolean;
  /** D-045: whether they may read head office's supplier-invoice register (`purchase.commitment.read`). */
  readonly mayReadBills: boolean;
  /** D-045: the bills on head office's register still waiting to be checked against their order. */
  billsToCheck(): Promise<Answer<readonly BillToCheck[]>>;
  /** D-043: a paper bill's lines filled from its purchase order (`typedLinesFromOrder`). */
  linesFromOrder(poId: string): Promise<Answer<ReturnType<typeof typedLinesFromOrder>>>;
  /** Whether they may run the three-way match (`purchase.invoice.match`). */
  readonly mayMatch: boolean;
  /**
   * OB-827 A: whether they may SEE supplier bills, view only (`purchase.invoice.read`) — the bills on head office's register
   * and each one's match result. Nothing is handed in, typed, checked, held or paid with it: those keep their own words.
   */
  readonly mayView: boolean;
  register(): Promise<Answer<BillRegister>>;
  handIn(file: PickedFile, named?: { readonly supplierId?: string; readonly poId?: string }): Promise<Answer<{ readonly document: BillDocument; readonly alreadyReceived: boolean }> | { readonly ok: false; readonly unreachable: false; readonly status: 0; readonly code: 'not_a_bill_file' | 'not_json'; readonly whatHappened: ''; readonly nextSafeAction: '' }>;
  /** OB-937 A: the plain words for a credit or debit note refused as a bill (`handInWords`); null for any other answer. */
  handInWords(lang: BillMatchLang, answer: { readonly ok: boolean; readonly unreachable?: boolean; readonly code?: string }): string | null;
  confirm(doc: BillDocument, input: Parameters<typeof confirmBody>[1]): Promise<Answer<{ readonly document: BillDocument; readonly invoiceId: string }>>;
  type(input: Parameters<typeof typedCaptureBody>[0]): Promise<Answer<{ readonly invoiceId: string }> | Extract<TypedCapture, { ok: false }>>;
  match(invoiceId: string): Promise<Answer<MatchView>>;
  /** The latest match head office holds for an invoice (null when nobody has matched it). */
  latestMatch(invoiceId: string): Promise<Answer<MatchView | null>>;
  /** OB-509 (G3): the receipts still waiting for their supplier's bill, with the registered bills that could be matched. */
  waitingForBill(): Promise<Answer<WaitingForBillList>>;
  /** OB-509 (G3): match a registered bill to a receipt — head office decides; only `{ invoiceId }` is sent, never a cost. */
  matchToReceipt(grnId: string, invoiceId: string): Promise<Answer<ReceiptBillMatchView> | { readonly ok: false; readonly unreachable: false; readonly status: 0; readonly code: 'pick_a_bill'; readonly whatHappened: ''; readonly nextSafeAction: '' }>;
  /** OB-509 (G3): the match's answer in plain English or Tamil (`billMatchWords`), for the page to show as it is. */
  matchWords(lang: BillMatchLang, answer: Answer<ReceiptBillMatchView>): { readonly good: boolean; readonly text: string };
  /** OB-556: mark a bill's other charges as freight/cost or tax, with a reason — head office decides and records it. */
  markOtherCharges(invoiceId: string, kind: 'cost' | 'tax', reason: string): Promise<OtherChargesAnswer>;
  otherChargesWords(lang: BillMatchLang, answer: OtherChargesAnswer): { readonly good: boolean; readonly text: string };
  otherChargesSaid(lang: BillMatchLang, o: OtherChargesView): string;
  /** Batch 20b · A2: each item's GST rate as the item master holds it (null = none held) — a starting value to check. */
  itemGstRates(productIds: readonly string[]): Promise<Answer<Readonly<Record<string, number | null>>>>;
  /** Batch 20b · A2: the mark beside a typed line's rate box (`gstRateMark`). */
  rateMark(typed: string, itemBps: number | null | undefined): GstRateMark;
  readonly bpsToPercent: (bps: number) => string;
}

export function createSupplierBillsSession(call: HeadOfficeCall, viewer: { readonly permissions: readonly string[] }): SupplierBillsSession {
  const may = new Set(viewer.permissions);
  return {
    mayCapture: may.has('purchase.invoice.capture'),
    mayMatch: may.has('purchase.invoice.match'),
    mayView: may.has('purchase.invoice.read'),
    mayReadBills: may.has('purchase.commitment.read'),
    billsToCheck: async () => answerOf(await call({ method: 'GET', path: '/v1/purchase/invoices' }), billsToCheckOf),
    itemGstRates: async (productIds) => {
      const ids = [...new Set(productIds.map((p) => p.trim()).filter((p) => p !== ''))];
      if (ids.length === 0) return { ok: true, value: {} };
      return answerOf(await call({ method: 'GET', path: `/v1/catalogue/item-gst-rates?productIds=${ids.map(encodeURIComponent).join(',')}` }),
        (b) => { const r = (b as { rates?: unknown } | null)?.rates; const out: Record<string, number | null> = {}; if (r !== null && typeof r === 'object') for (const [k, v] of Object.entries(r as Record<string, unknown>)) out[k] = typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null; return out; });
    },
    rateMark: gstRateMark,
    bpsToPercent,
    linesFromOrder: async (poId) => answerOf(await call({ method: 'GET', path: `/v1/purchase/orders/${encodeURIComponent(poId.trim())}` }), (b) => typedLinesFromOrder((b as { order?: unknown } | null)?.order)),
    register: async () => answerOf(await call({ method: 'GET', path: '/v1/purchase/invoice-documents' }), (b) => b as BillRegister),
    handIn: async (file, named) => {
      const read = readPickedFile(file, named);
      if (!read.ok) return { ok: false, unreachable: false, status: 0, code: read.problem, whatHappened: '', nextSafeAction: '' };
      // The id is the file's fingerprint: the same file again is the same document, and head office ANSWERS it as already
      // received (the route is idempotent on the id). The key is each click's own, so that answer is head office's, not a replay.
      return answerOf(await call({ method: 'POST', path: `/v1/purchase/invoice-documents/${encodeURIComponent(read.documentId)}`, body: read.body, idempotencyKey: `${read.documentId}-${nonce()}` }),
        (b) => b as { document: BillDocument; alreadyReceived: boolean });
    },
    handInWords,
    confirm: async (doc, input) => {
      const body = confirmBody(doc, input);
      return answerOf(await call({ method: 'POST', path: `/v1/purchase/invoice-documents/${encodeURIComponent(doc.documentId)}/confirm`, body, idempotencyKey: bodyKey(`confirm-${doc.documentId}`, body) }),
        (b) => { const r = b as { document: BillDocument; invoiceId?: string }; return { document: r.document, invoiceId: r.document.invoiceId ?? r.invoiceId ?? '' }; });
    },
    type: async (input) => {
      const typed = typedCaptureBody(input);
      if (!typed.ok) return typed;
      return answerOf(await call({ method: 'POST', path: `/v1/purchase/invoices/${encodeURIComponent(typed.invoiceId)}/capture`, body: typed.body, idempotencyKey: bodyKey(`typed-${typed.invoiceId}`, typed.body) }),
        () => ({ invoiceId: typed.invoiceId }));
    },
    match: async (invoiceId) => {
      // A fresh check each click (head office records each one with its sources); the key is the click's own.
      const key = `match-${invoiceId}-${nonce()}`;
      const r = answerOf(await call({ method: 'POST', path: `/v1/purchase/invoices/${encodeURIComponent(invoiceId)}/match`, body: {}, idempotencyKey: key }), presentMatch);
      return r.ok && r.value === null ? { ok: false, unreachable: false, status: 200, code: 'unreadable_match', whatHappened: 'head office answered with something that is not a match', nextSafeAction: '' } : r as Answer<MatchView>;
    },
    latestMatch: async (invoiceId) => answerOf(await call({ method: 'GET', path: `/v1/purchase/invoices/${encodeURIComponent(invoiceId)}` }), (b) => {
      const r = (b ?? {}) as { match?: unknown; otherCharges?: unknown };
      // OB-556: the bill's other-charges standing rides beside its latest match (head office reads it fresh each time).
      return r.match === null || r.match === undefined || typeof r.match !== 'object' ? null : presentMatch({ ...(r.match as object), otherCharges: r.otherCharges ?? null });
    }),
    waitingForBill: async () => answerOf(await call({ method: 'GET', path: '/v1/inventory/receipts-cost-not-known' }), asWaitingList),
    matchToReceipt: async (grnId, invoiceId) => {
      if (invoiceId.trim() === '' || grnId.trim() === '') return { ok: false, unreachable: false, status: 0, code: 'pick_a_bill', whatHappened: '', nextSafeAction: '' };
      // Each click its own key: head office is idempotent on the receipt and bill itself (a second match is "already matched").
      return answerOf(await call({ method: 'POST', path: `/v1/inventory/goods-receipt/${encodeURIComponent(grnId.trim())}/bill-match`, body: { invoiceId: invoiceId.trim() }, idempotencyKey: `bill-match-${grnId.trim()}-${nonce()}` }),
        (b) => {
          const r = (b ?? {}) as Partial<ReceiptBillMatchView>;
          return { matched: Array.isArray(r.matched) ? r.matched : [], stillNotKnown: Array.isArray(r.stillNotKnown) ? r.stillNotKnown : [], alreadyMatched: r.alreadyMatched === true, checkedAgainstTheDelivery: r.checkedAgainstTheDelivery === true };
        });
    },
    matchWords: billMatchWords,
    markOtherCharges: async (invoiceId, kind, reason) => {
      if (reason.trim() === '') return { ok: false, unreachable: false, status: 0, code: 'reason_needed', whatHappened: '', nextSafeAction: '' };
      const body = { kind, reason: reason.trim() };
      return answerOf(await call({ method: 'POST', path: `/v1/purchase/invoices/${encodeURIComponent(invoiceId)}/other-charges`, body, idempotencyKey: bodyKey(`other-charges-${invoiceId}`, body) }),
        (b) => { const r = (b ?? {}) as { otherCharges?: unknown; alreadyMarked?: unknown }; return { otherCharges: presentOtherCharges(r.otherCharges), alreadyMarked: r.alreadyMarked === true, kind }; });
    },
    otherChargesWords,
    otherChargesSaid,
  };
}

/** The browser's call: same-origin, under the signed-in person's own session — never a service token. */
export function browserHeadOfficeCall(fetchFn: typeof fetch): HeadOfficeCall {
  return async ({ method, path, body, idempotencyKey }) => {
    try {
      const res = await fetchFn(path, {
        method, credentials: 'same-origin',
        headers: { accept: 'application/json', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(idempotencyKey === undefined ? {} : { 'idempotency-key': idempotencyKey }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, body: await res.json().catch(() => ({})) };
    } catch {
      return 'unreachable';
    }
  };
}
