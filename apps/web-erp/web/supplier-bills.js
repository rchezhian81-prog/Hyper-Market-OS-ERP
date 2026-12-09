// Supplier bills — the view over the tested session model (`apps/web-erp/src/supplier-bills-session.ts`, attached by the
// bundle as `window.supplierBillsSession`). It holds no rule: what head office read, which lines need a person, whether a
// bill is a duplicate, whether the lines add up and what the match pays are all head office's, and every refusal is shown
// in head office's own words. Nothing is written on open: the register is a GET; every write is a person's click.
// Every word has a Tamil twin and follows the one language toggle.

// OB-607: a moment is shown at the SHOP's clock (its zone, as the store computer told the page) — never this device's.
const shopWhen = (value) => window.sreShopDay?.dateTimeOf(value) ?? '';
const $ = (id) => document.getElementById(id);

// ── U2b (UI/UX gap audit G14 · NFR-08): a date is written as the shop writes it — dd/mm/yyyy on the chrome's shared ──────
// field, the shop's calendar (31/02 refused beside the field), ISO to head office. A value already on the plain field is
// carried over; the plain field stays until the chrome is there, so the page is never dead.
const shopDates = new Map();
function repaintShopDates() { const l = document.documentElement.lang === 'ta' ? 'ta' : 'en'; for (const [id, words] of shopDates) { const lab = document.getElementById(id)?.closest('.sre-field')?.querySelector('.sre-field-label'); if (lab && lab.firstChild) lab.firstChild.textContent = words[l] ?? words.en; } }
function shopDate(id, words, opts = {}) {
  const office = window.sreOffice; const input = document.getElementById(id);
  if (!office || typeof office.dateField !== 'function') { document.addEventListener('sre:chrome', () => shopDate(id, words, opts), { once: true }); return; }
  if (input === null || shopDates.has(id)) return;
  const typed = input.value.trim();
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(typed) ? typed : (typeof office.parseShopDate === 'function' ? office.parseShopDate(typed) : null);
  const field = office.dateField({ id, label: words, required: opts.required === true, ...(iso ? { value: iso } : {}) });
  if (!field) return;
  (input.closest('label') ?? input).replaceWith(field);
  shopDates.set(id, words);
  repaintShopDates();
}
const dateOf = (id) => (shopDates.has(id) ? (window.sreOffice.dateValue(id) ?? '') : (document.getElementById(id)?.value ?? ''));
const who = window.supplierBillsData && typeof window.supplierBillsData === 'object' ? window.supplierBillsData : null;
const session = window.supplierBillsSession ?? null;

const WORDS = {
  en: {
    title: 'Supplier bills',
    purpose: 'Hand in a supplier\'s bill, check what head office read off it, confirm it line by line, then check it against the order.',
    handH: 'Hand in a bill', handLede: 'The supplier\'s GST e-invoice file (.json), or a photo or PDF of the paper bill. Nothing goes on the register until a person confirms it.',
    billFile: 'The bill file', handSupplier: 'Supplier code (if the bill has no GSTIN)', handPo: 'Purchase order number (if you have it)', handIn: 'Hand in this bill',
    registerH: 'Bills handed in', waiting: 'Waiting for a person', engine: 'Reading scans', noEngine: 'No reading engine connected — scans are typed by a person',
    drawerH: 'Bill', open: 'Open',
    confirmH: 'Map each line to a product, then confirm',
    confirmLede: 'Head office suggests a product only where a person mapped this supplier\'s item code before. A line head office was unsure of needs its quantity, price and amount typed from the paper.',
    confirmInvoice: 'Invoice number on our register', supplierCode: 'Supplier code', poNumber: 'Purchase order number',
    confirmAccept: 'The lines differ from the bill\'s printed total and I will say why on the match', confirm: 'Confirm this bill',
    typeH: 'Type this bill from the paper',
    typeLede: 'No reading engine is connected, so head office could not read this scan. Type the bill as the paper says it; head office checks every line multiplies and the lines, with any freight, duty or other charges, add up to the total.',
    typeTotal: 'Total printed on the bill (₹)', addLine: 'Add a line', typeSave: 'Save this bill',
    typeFreight: 'Freight on the bill (₹)', typeDuty: 'Duty on the bill (₹)', typeOther: 'Other charges on the bill (₹)',
    typeRoundOff: 'Round off on the bill (₹, for example −0.40)', roundOff: 'Round off',
    roundOffNotMoney: 'The round off is not an amount of money — type it as the bill prints it, for example −0.40 or 0.40, or leave it blank.',
    // Batch 20b · A2: each line's GST rate, filled from the item as a starting value — a check only, not sent with the bill.
    rate: 'GST rate (%)', rateFromItem: 'from the item ({rate}%) — check against the bill', rateDiffers: 'differs from the item\'s {rate}% — ask a second person to look again',
    rateNoItem: 'no GST rate is held for this item — type the rate the bill shows', rateNotARate: 'not a GST rate — type it as the bill prints it, for example 5 or 18',
    rateLookupFailed: 'The items\' GST rates could not be read from head office, so none was filled in — type each rate from the bill.',
    rateSecondLook: 'A line\'s GST rate differs from the item\'s — ask a second person to check this bill.',
    chargesNotMoney: 'Freight, duty or other charges is not an amount of money — leave it blank if the bill has none.',
    otherCharges: 'other charges', charges: 'Freight and other charges',
    otherReason: 'Why do you say so (for example, what the supplier\'s bill calls them)', otherCost: 'They are freight / part of the goods\' cost', otherTax: 'They are a tax, not part of the goods\' cost',
    matchH: 'Check against the order', matchLede: 'Head office compares what was ordered, what arrived and what this bill claims. Where they disagree it holds the difference back.',
    runMatch: 'Check this bill against the order',
    line: 'Line', itemCode: 'Their item code', description: 'What the bill says', qty: 'Quantity', price: 'Price each (₹)', amount: 'Amount (₹)', tax: 'GST (₹)',
    product: 'Our product code', cgst: 'CGST (₹)', sgst: 'SGST (₹)', typeFigures: 'type from the paper', remove: 'Remove',
    eInvoice: 'GST e-invoice', scan: 'Scan', st_draft: 'Read — waiting for a person to confirm', st_awaiting_manual_capture: 'Scan — waiting for a person to type it',
    st_unreadable: 'Nothing could be read — waiting for a person to type it', st_confirmed: 'Confirmed onto the register', st_captured: 'Typed onto the register',
    supplier: 'supplier', noSupplier: 'supplier not found', invoiceNo: 'bill no.', dated: 'dated', total: 'printed total', handedBy: 'handed in by',
    linesWord: 'lines', onRegisterAs: 'on the register as', irn: 'IRN', unverifiedIrp: 'The e-invoice\'s IRP signature is not verified here (that needs the government portal).',
    handed: 'Handed in — head office read it. Open it below to confirm.', handedScan: 'Handed in — no reading engine is connected, so it waits for a person to type it.',
    alreadyHanded: 'This file was already handed in — it is the same bill.',
    pickFile: 'Pick the bill file first.', notBill: 'That is not a bill file — hand in the e-invoice (.json), a photo (PNG, JPEG, WebP) or a PDF.',
    notJson: 'That .json file could not be read as JSON — ask the supplier for the e-invoice file again.',
    confirmed: 'Confirmed — the bill is on head office\'s register as', typed: 'Saved — the bill is on head office\'s register as',
    needTyped: 'Give the invoice number, the supplier, the printed total and at least one line.', notMoney: 'A figure is not an amount of money or a whole quantity — line',
    agreed: 'These agree — the bill may be paid', blocked: 'Do not pay this yet', payable: 'May be paid', invoiced: 'Billed', withheld: 'Held back',
    m_matched: 'Agrees', m_within_tolerance: 'Within the allowed difference', m_blocked: 'Does not agree', whatIsWrong: 'What head office found', item: 'Item',
    flags: 'Head office also says', checkedBy: 'checked by', againstDelivery: 'Checked against the delivery (no purchase order)',
    refused: 'Head office refused:', unreachable: 'Head office cannot be reached — nothing was changed.',
    reading: 'Reading the bills from head office…', empty: 'No bills handed in yet.',
    mayNotCapture: 'Your role matches supplier bills to deliveries — below, under "Deliveries waiting for their bill". Handing in and confirming bills is done by a person with that right.', mayNotMatch: 'Checking a bill against the order needs the bill-checking right — another person does it.',
    nobody: 'Nobody is signed in on this screen — you can read nothing and change nothing.',
    typedAs: 'Typed onto the register as', typedBy: 'typed by',
    // D-045 (fix batch 3): the bills on head office's register waiting to be checked against their order — for the person
    // who checks bills but does not hand them in (the accountant).
    toCheckH: 'Bills waiting to be checked against the order', toCheckCount: 'Waiting to be checked', checkThis: 'Check against the order',
    notChecked: 'not checked yet', heldBack: 'checked — held back, do not pay yet', toCheckNone: 'No bill is waiting to be checked against its order.',
    mayViewOnly: 'View only: you can see the supplier bills and how each one matched its order and delivery. Handing in, typing, checking, holding and paying bills are done by people with those rights.',
    mayCheckOnly: 'Handing in and typing bills is done by a person with that right. Here you check the bills on head office\'s register against their order, and below you match deliveries to their bill.',
    // D-043 (fix batch 3): a paper bill typed with no file; its lines filled from the order.
    typePaper: 'Type a paper bill (no file needed)', paperH: 'Paper bill — typed, no file',
    typeLedePaper: 'Type the bill as the paper says it — no scan or photo is needed. Fill the lines from the order, then change only what the paper shows differently and add its GST; head office checks every line multiplies and the lines, with any freight, duty or other charges, add up to the total.',
    fromOrder: 'Fill the lines from the order', needPo: 'Type the purchase order number first.',
    filledFromOrder: 'Filled {n} line(s) from order {po}: the quantities received and the agreed prices. Type the GST and anything the paper shows differently.',
    leftFromOrder: 'Left for you to type: {ids}.', nothingFromOrder: 'Nothing on order {po} could be filled — nothing has been received against it yet, or its lines are weighed or priced per case. Type the lines from the paper.',
    // OB-509 (G3): deliveries waiting for their bill.
    cnkH: 'Deliveries waiting for their bill',
    cnkLede: 'Goods that came with no order, or that were not on the order, are booked with their cost not known. Pick the supplier\'s bill for the delivery and match it: their cost becomes the bill\'s. A typed figure never sets the stock\'s value.',
    cnkReading: 'Reading the deliveries waiting for a bill…', cnkNone: 'No delivery is waiting for its bill — every cost is known.',
    cnkMayNot: 'Matching a bill to a delivery needs the bill-checking right — another person does it.',
    cnkPill: 'Cost not known', noOrder: 'no purchase order', order: 'order', store: 'store', receivedBy: 'received by',
    inStock: 'in stock', because_no_issued_order: 'no purchase order', because_not_on_order: 'not on the order',
    noBillYet: 'No bill on head office\'s register names these goods yet — hand in or type the supplier\'s bill above first.',
    pickBillLabel: 'The supplier bill for this delivery', matchBill: 'Match this bill to the delivery', each: 'each', per: 'per',
  },
  ta: {
    title: 'சப்ளையர் பில்கள்',
    purpose: 'சப்ளையரின் பில்லைக் கொடுங்கள், தலைமை அலுவலகம் அதிலிருந்து படித்ததைச் சரிபாருங்கள், வரி வரியாக உறுதிசெய்யுங்கள், பின் ஆர்டருடன் சரிபாருங்கள்.',
    handH: 'ஒரு பில்லைக் கொடு', handLede: 'சப்ளையரின் ஜிஎஸ்டி இ-இன்வாய்ஸ் கோப்பு (.json), அல்லது காகித பில்லின் புகைப்படம் அல்லது PDF. ஒருவர் உறுதிசெய்யும் வரை எதுவும் பதிவேட்டில் சேராது.',
    billFile: 'பில் கோப்பு', handSupplier: 'சப்ளையர் குறியீடு (பில்லில் GSTIN இல்லையென்றால்)', handPo: 'கொள்முதல் ஆர்டர் எண் (இருந்தால்)', handIn: 'இந்த பில்லைக் கொடு',
    registerH: 'கொடுக்கப்பட்ட பில்கள்', waiting: 'ஒருவருக்காகக் காத்திருப்பவை', engine: 'ஸ்கேன்களைப் படித்தல்', noEngine: 'படிக்கும் இயந்திரம் இணைக்கப்படவில்லை — ஸ்கேன்களை ஒருவர் தட்டச்சு செய்வார்',
    drawerH: 'பில்', open: 'திற',
    confirmH: 'ஒவ்வொரு வரியையும் ஒரு பொருளுடன் இணைத்து, உறுதிசெய்',
    confirmLede: 'இந்த சப்ளையரின் பொருள் குறியீட்டை முன்பு ஒருவர் இணைத்திருந்தால் மட்டுமே தலைமை அலுவலகம் ஒரு பொருளைப் பரிந்துரைக்கும். உறுதியில்லாத வரிக்கு அளவு, விலை, தொகையைத் தாளிலிருந்து தட்டச்சு செய்ய வேண்டும்.',
    confirmInvoice: 'நமது பதிவேட்டில் இன்வாய்ஸ் எண்', supplierCode: 'சப்ளையர் குறியீடு', poNumber: 'கொள்முதல் ஆர்டர் எண்',
    confirmAccept: 'வரிகள் பில்லில் அச்சிட்ட மொத்தத்திலிருந்து வேறுபடுகின்றன; ஏன் என்று சரிபார்ப்பில் சொல்வேன்', confirm: 'இந்த பில்லை உறுதிசெய்',
    typeH: 'இந்த பில்லைத் தாளிலிருந்து தட்டச்சு செய்',
    typeLede: 'படிக்கும் இயந்திரம் இணைக்கப்படாததால் தலைமை அலுவலகம் இந்த ஸ்கேனைப் படிக்க முடியவில்லை. தாளில் உள்ளபடி தட்டச்சு செய்யுங்கள்; ஒவ்வொரு வரியும் பெருக்கலில் சரியா, வரிகளும் சரக்குக் கட்டணம், தீர்வை, பிற கட்டணங்களும் சேர்ந்து மொத்தத்துடன் பொருந்துகிறதா என்று தலைமை அலுவலகம் சரிபார்க்கும்.',
    typeTotal: 'பில்லில் அச்சிட்ட மொத்தம் (₹)', addLine: 'ஒரு வரியைச் சேர்', typeSave: 'இந்த பில்லைச் சேமி',
    typeFreight: 'பில்லில் சரக்குக் கட்டணம் (₹)', typeDuty: 'பில்லில் தீர்வை (₹)', typeOther: 'பில்லில் பிற கட்டணங்கள் (₹)',
    typeRoundOff: 'பில்லில் முழுமையாக்கல் (₹, உதாரணமாக −0.40)', roundOff: 'முழுமையாக்கல்',
    roundOffNotMoney: 'முழுமையாக்கல் பணத் தொகை அல்ல — பில்லில் உள்ளபடி, உதாரணமாக −0.40 அல்லது 0.40 எனத் தட்டச்சு செய்யுங்கள், அல்லது காலியாக விடுங்கள்.',
    rate: 'GST விகிதம் (%)', rateFromItem: 'பொருளிலிருந்து ({rate}%) — பில்லுடன் சரிபார்க்கவும்', rateDiffers: 'பொருளின் {rate}% இலிருந்து வேறுபடுகிறது — இரண்டாவது நபரை மீண்டும் பார்க்கச் சொல்லவும்',
    rateNoItem: 'இந்தப் பொருளுக்கு GST விகிதம் இல்லை — பில்லில் உள்ள விகிதத்தைத் தட்டச்சு செய்யவும்', rateNotARate: 'இது GST விகிதம் அல்ல — பில்லில் உள்ளபடி, உதாரணமாக 5 அல்லது 18 எனத் தட்டச்சு செய்யவும்',
    rateLookupFailed: 'பொருட்களின் GST விகிதங்களைத் தலைமை அலுவலகத்திலிருந்து படிக்க முடியவில்லை, எதுவும் நிரப்பப்படவில்லை — ஒவ்வொரு விகிதத்தையும் பில்லிலிருந்து தட்டச்சு செய்யவும்.',
    rateSecondLook: 'ஒரு வரியின் GST விகிதம் பொருளின் விகிதத்திலிருந்து வேறுபடுகிறது — இந்த பில்லைச் சரிபார்க்க இரண்டாவது நபரைக் கேளுங்கள்.',
    chargesNotMoney: 'சரக்குக் கட்டணம், தீர்வை அல்லது பிற கட்டணம் பணத் தொகை அல்ல — பில்லில் இல்லையென்றால் காலியாக விடுங்கள்.',
    otherCharges: 'பிற கட்டணங்கள்', charges: 'சரக்கு மற்றும் பிற கட்டணங்கள்',
    otherReason: 'ஏன் என்று சொல்லுங்கள் (எ.கா. சப்ளையரின் பில் அவற்றை என்ன என்று அழைக்கிறது)', otherCost: 'அவை சரக்குக் கட்டணம் / பொருட்களின் விலையின் பகுதி', otherTax: 'அவை வரி, பொருட்களின் விலையின் பகுதி அல்ல',
    matchH: 'ஆர்டருடன் சரிபார்', matchLede: 'ஆர்டர் செய்தது, வந்தது, இந்த பில் கேட்பது — மூன்றையும் தலைமை அலுவலகம் ஒப்பிடும். பொருந்தாத இடத்தில் வித்தியாசத்தை நிறுத்தி வைக்கும்.',
    runMatch: 'இந்த பில்லை ஆர்டருடன் சரிபார்',
    line: 'வரி', itemCode: 'அவர்களின் பொருள் குறியீடு', description: 'பில்லில் உள்ளது', qty: 'அளவு', price: 'ஒன்றின் விலை (₹)', amount: 'தொகை (₹)', tax: 'ஜிஎஸ்டி (₹)',
    product: 'நமது பொருள் குறியீடு', cgst: 'CGST (₹)', sgst: 'SGST (₹)', typeFigures: 'தாளிலிருந்து தட்டச்சு செய்', remove: 'நீக்கு',
    eInvoice: 'ஜிஎஸ்டி இ-இன்வாய்ஸ்', scan: 'ஸ்கேன்', st_draft: 'படிக்கப்பட்டது — ஒருவர் உறுதிசெய்யக் காத்திருக்கிறது', st_awaiting_manual_capture: 'ஸ்கேன் — ஒருவர் தட்டச்சு செய்யக் காத்திருக்கிறது',
    st_unreadable: 'எதையும் படிக்க முடியவில்லை — ஒருவர் தட்டச்சு செய்யக் காத்திருக்கிறது', st_confirmed: 'பதிவேட்டில் உறுதிசெய்யப்பட்டது', st_captured: 'தட்டச்சு செய்து பதிவேட்டில் சேர்க்கப்பட்டது',
    supplier: 'சப்ளையர்', noSupplier: 'சப்ளையர் கிடைக்கவில்லை', invoiceNo: 'பில் எண்', dated: 'தேதி', total: 'அச்சிட்ட மொத்தம்', handedBy: 'கொடுத்தவர்',
    linesWord: 'வரிகள்', onRegisterAs: 'பதிவேட்டில்', irn: 'IRN', unverifiedIrp: 'இ-இன்வாய்ஸின் IRP கையொப்பம் இங்கே சரிபார்க்கப்படவில்லை (அதற்கு அரசு போர்ட்டல் தேவை).',
    handed: 'கொடுக்கப்பட்டது — தலைமை அலுவலகம் படித்தது. உறுதிசெய்ய கீழே திறக்கவும்.', handedScan: 'கொடுக்கப்பட்டது — படிக்கும் இயந்திரம் இல்லாததால் ஒருவர் தட்டச்சு செய்யக் காத்திருக்கிறது.',
    alreadyHanded: 'இந்தக் கோப்பு ஏற்கனவே கொடுக்கப்பட்டது — இது அதே பில்.',
    pickFile: 'முதலில் பில் கோப்பைத் தேர்ந்தெடுக்கவும்.', notBill: 'இது பில் கோப்பு அல்ல — இ-இன்வாய்ஸ் (.json), புகைப்படம் (PNG, JPEG, WebP) அல்லது PDF கொடுக்கவும்.',
    notJson: 'அந்த .json கோப்பை JSON ஆகப் படிக்க முடியவில்லை — சப்ளையரிடம் இ-இன்வாய்ஸ் கோப்பை மீண்டும் கேளுங்கள்.',
    confirmed: 'உறுதிசெய்யப்பட்டது — தலைமை அலுவலகப் பதிவேட்டில் பில்லின் எண்', typed: 'சேமிக்கப்பட்டது — தலைமை அலுவலகப் பதிவேட்டில் பில்லின் எண்',
    needTyped: 'இன்வாய்ஸ் எண், சப்ளையர், அச்சிட்ட மொத்தம், குறைந்தது ஒரு வரி — இவற்றைக் கொடுக்கவும்.', notMoney: 'ஒரு எண் பணத் தொகையோ முழு அளவோ அல்ல — வரி',
    agreed: 'இவை பொருந்துகின்றன — பில்லைச் செலுத்தலாம்', blocked: 'இதை இன்னும் செலுத்த வேண்டாம்', payable: 'செலுத்தலாம்', invoiced: 'பில் தொகை', withheld: 'நிறுத்தி வைக்கப்பட்டது',
    m_matched: 'பொருந்துகிறது', m_within_tolerance: 'அனுமதித்த வித்தியாசத்திற்குள்', m_blocked: 'பொருந்தவில்லை', whatIsWrong: 'தலைமை அலுவலகம் கண்டது', item: 'பொருள்',
    flags: 'தலைமை அலுவலகம் மேலும் சொல்வது', checkedBy: 'சரிபார்த்தவர்', againstDelivery: 'டெலிவரியுடன் சரிபார்க்கப்பட்டது (கொள்முதல் ஆர்டர் இல்லை)',
    refused: 'தலைமை அலுவலகம் மறுத்தது:', unreachable: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை — எதுவும் மாற்றப்படவில்லை.',
    reading: 'தலைமை அலுவலகத்திலிருந்து பில்களைப் படிக்கிறது…', empty: 'இன்னும் பில்கள் கொடுக்கப்படவில்லை.',
    mayNotCapture: 'உங்கள் பங்கு சப்ளையர் பில்களை டெலிவரிகளுடன் பொருத்துகிறது — கீழே, "பில்லுக்காகக் காத்திருக்கும் டெலிவரிகள்" என்பதில். பில்களைக் கொடுப்பதும் உறுதிசெய்வதும் அந்த உரிமை உள்ள ஒருவரின் வேலை.', mayNotMatch: 'பில்லை ஆர்டருடன் சரிபார்க்க பில் சரிபார்ப்பு உரிமை தேவை — வேறு ஒருவர் செய்வார்.',
    nobody: 'இந்தத் திரையில் யாரும் உள்நுழையவில்லை — எதையும் படிக்கவோ மாற்றவோ முடியாது.',
    typedAs: 'தட்டச்சு செய்து பதிவேட்டில் சேர்த்த எண்', typedBy: 'தட்டச்சு செய்தவர்',
    toCheckH: 'ஆர்டருடன் சரிபார்க்கக் காத்திருக்கும் பில்கள்', toCheckCount: 'சரிபார்க்கக் காத்திருப்பவை', checkThis: 'ஆர்டருடன் சரிபார்',
    notChecked: 'இன்னும் சரிபார்க்கப்படவில்லை', heldBack: 'சரிபார்க்கப்பட்டது — நிறுத்தி வைக்கப்பட்டது, இன்னும் செலுத்த வேண்டாம்', toCheckNone: 'ஆர்டருடன் சரிபார்க்கக் காத்திருக்கும் பில் எதுவும் இல்லை.',
    mayViewOnly: 'பார்வைக்கு மட்டும்: சப்ளையர் பில்களையும் ஒவ்வொன்றும் அதன் ஆர்டர், டெலிவரியுடன் எப்படிப் பொருந்தியது என்பதையும் பார்க்கலாம். பில்களைக் கொடுப்பது, தட்டச்சு செய்வது, சரிபார்ப்பது, நிறுத்திவைப்பது, பணம் செலுத்துவது அந்த உரிமை உள்ளவர்களின் வேலை.',
    mayCheckOnly: 'பில்களைக் கொடுப்பதும் தட்டச்சு செய்வதும் அந்த உரிமை உள்ள ஒருவரின் வேலை. இங்கே தலைமை அலுவலகப் பதிவேட்டில் உள்ள பில்களை அவற்றின் ஆர்டருடன் சரிபார்க்கிறீர்கள்; கீழே டெலிவரிகளை அவற்றின் பில்லுடன் பொருத்துகிறீர்கள்.',
    typePaper: 'காகித பில்லைத் தட்டச்சு செய் (கோப்பு தேவையில்லை)', paperH: 'காகித பில் — தட்டச்சு, கோப்பு இல்லை',
    typeLedePaper: 'தாளில் உள்ளபடி பில்லைத் தட்டச்சு செய்யுங்கள் — ஸ்கேனோ புகைப்படமோ தேவையில்லை. ஆர்டரிலிருந்து வரிகளை நிரப்பி, தாளில் வேறுபடுவதை மட்டும் மாற்றி அதன் GST ஐச் சேர்க்கவும்; ஒவ்வொரு வரியும் பெருக்கலில் சரியா, வரிகளும் கட்டணங்களும் சேர்ந்து மொத்தத்துடன் பொருந்துகிறதா என்று தலைமை அலுவலகம் சரிபார்க்கும்.',
    fromOrder: 'ஆர்டரிலிருந்து வரிகளை நிரப்பு', needPo: 'முதலில் கொள்முதல் ஆர்டர் எண்ணைத் தட்டச்சு செய்யவும்.',
    filledFromOrder: '{po} ஆர்டரிலிருந்து {n} வரி(கள்) நிரப்பப்பட்டன: பெற்ற அளவுகளும் ஒப்புக்கொண்ட விலைகளும். GST ஐயும் தாளில் வேறுபடுவதையும் தட்டச்சு செய்யவும்.',
    leftFromOrder: 'நீங்கள் தட்டச்சு செய்ய வேண்டியவை: {ids}.', nothingFromOrder: '{po} ஆர்டரிலிருந்து எதையும் நிரப்ப முடியவில்லை — அதற்கு எதுவும் இன்னும் பெறப்படவில்லை, அல்லது அதன் வரிகள் எடையிலோ பெட்டி விலையிலோ உள்ளன. தாளிலிருந்து வரிகளைத் தட்டச்சு செய்யவும்.',
    cnkH: 'பில்லுக்காகக் காத்திருக்கும் டெலிவரிகள்',
    cnkLede: 'ஆர்டர் இல்லாமல் வந்த அல்லது ஆர்டரில் இல்லாத பொருட்கள் விலை தெரியாமல் பதிவு செய்யப்படுகின்றன. அந்த டெலிவரிக்கான சப்ளையர் பில்லைத் தேர்ந்தெடுத்துப் பொருத்துங்கள்: அவற்றின் விலை பில்லின் விலையாகும். தட்டச்சு செய்த எண் ஒருபோதும் இருப்பின் மதிப்பை அமைக்காது.',
    cnkReading: 'பில்லுக்காகக் காத்திருக்கும் டெலிவரிகளைப் படிக்கிறது…', cnkNone: 'எந்த டெலிவரியும் பில்லுக்காகக் காத்திருக்கவில்லை — எல்லா விலைகளும் தெரியும்.',
    cnkMayNot: 'பில்லை டெலிவரியுடன் பொருத்த பில் சரிபார்ப்பு உரிமை தேவை — வேறு ஒருவர் செய்வார்.',
    cnkPill: 'விலை தெரியவில்லை', noOrder: 'கொள்முதல் ஆர்டர் இல்லை', order: 'ஆர்டர்', store: 'கடை', receivedBy: 'பெற்றவர்',
    inStock: 'இருப்பில்', because_no_issued_order: 'கொள்முதல் ஆர்டர் இல்லை', because_not_on_order: 'ஆர்டரில் இல்லை',
    noBillYet: 'இந்தப் பொருட்களைக் குறிப்பிடும் பில் தலைமை அலுவலகப் பதிவேட்டில் இன்னும் இல்லை — முதலில் மேலே சப்ளையர் பில்லைக் கொடுக்கவும் அல்லது தட்டச்சு செய்யவும்.',
    pickBillLabel: 'இந்த டெலிவரிக்கான சப்ளையர் பில்', matchBill: 'இந்த பில்லை டெலிவரியுடன் பொருத்து', each: 'ஒன்றுக்கு', per: 'க்கு',
  },
};
let lang = 'en';
const t = (k) => WORDS[lang][k] ?? WORDS.en[k] ?? k;
// U5 (G17 · G13): the three line grids stand on the chrome's register part — built once per host, fed by setRows; the
// column words are pairs so the chrome repaints them on the toggle. The confirm and typing grids carry boxes a person
// fills, so those registers neither sort nor search (a repaint would lose what was typed) and show every line on one
// page. A line's match state, a bill's state and an advance's state are the one record chip.
const pair = (k) => ({ en: WORDS.en[k] ?? k, ta: WORDS.ta[k] ?? WORDS.en[k] ?? k });
const tables = {};
function grid(host, spec) { if (!window.sreOffice) return null; const have = tables[spec.id]; if (have && have.connected()) return have; tables[spec.id] = window.sreOffice.table(host, spec); return tables[spec.id]; }
const chipFor = (state, words) => window.sreOffice.recordChip(state, words);
const inr = (minor) => (minor === null || minor === undefined ? '—' : '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

let register = null;
let openDoc = null;
let typeRows = [];
let toCheck = null; // D-045: the bills waiting to be checked, for a person who checks but does not hand in
let openCheck = null; // D-045: the bill opened from that list
let paperSeq = 0; // D-043: each paper bill typed with no file is its own typing form
const fill = (text, vals) => text.replace(/\{(\w+)\}/g, (_, k) => String(vals[k] ?? `{${k}}`));

function say(el, answer, good) {
  if (answer.ok) { el.className = 'status good'; el.textContent = good; return; }
  el.className = 'status err';
  el.textContent = answer.unreachable ? t('unreachable') : `${t('refused')} ${answer.whatHappened}`;
}
function sayLocal(el, text) { el.className = 'status err'; el.textContent = text; }

// ── The register ───────────────────────────────────────────────────────────

async function refresh() {
  if (session === null) return;
  $('register-status').className = 'status';
  // Round 1 (screen audit B · OB-543/OB-547/OB-548): a role with the bill-matching right but not the capture right (the
  // accountant) is offered this page for "Deliveries waiting for their bill". The register of bills handed in is a capture
  // read head office refuses that role, so it is not asked for — the page says plainly what this role does here instead of
  // opening on a refusal for work the role was never given.
  if (!session.mayCapture) {
    // D-045 (fix batch 3): a person who checks bills (the accountant) sees the bills on head office's register still waiting
    // to be checked against their order — the invoice register (`purchase.commitment.read`), not the capture register.
    // OB-827 A: a person who may only SEE bills (`purchase.invoice.read`) gets the same list, view only.
    if (!((session.mayMatch || session.mayView) && session.mayReadBills)) { $('register-status').textContent = t('mayNotCapture'); return; }
    $('register-status').textContent = t('reading');
    const answer = await session.billsToCheck();
    if (!answer.ok) { say($('register-status'), answer, ''); return; }
    toCheck = answer.value;
    $('register-status').className = 'status';
    $('register-status').textContent = toCheck.length === 0 ? t('toCheckNone') : '';
    renderToCheck();
    return;
  }
  $('register-status').textContent = t('reading');
  const answer = await session.register();
  if (!answer.ok) {
    say($('register-status'), answer, '');
    return;
  }
  register = answer.value;
  $('register-status').textContent = register.documents.length === 0 ? t('empty') : '';
  renderRegister();
  if (openDoc !== null) {
    const again = register.documents.find((d) => d.documentId === openDoc.documentId);
    if (again) { openDoc = again; renderDrawer(); }
  }
}

function factsOf(d) {
  const x = d.extracted;
  const parts = [d.channel === 'e_invoice' ? t('eInvoice') : t('scan')];
  parts.push(d.supplierId ? `${t('supplier')} ${d.supplierId}` : (x ? t('noSupplier') : ''));
  if (x?.supplierInvoiceNo) parts.push(`${t('invoiceNo')} ${x.supplierInvoiceNo}`);
  if (x?.invoiceDate) parts.push(`${t('dated')} ${x.invoiceDate}`);
  if (x?.statedTotalMinor !== null && x?.statedTotalMinor !== undefined) parts.push(`${t('total')} ${inr(x.statedTotalMinor)}`);
  // M07-FR-04: the e-invoice's other charges head office read — part of the printed total, said so the sum is checkable.
  if (x?.otherChargesMinor) parts.push(`${t('otherCharges')} ${inr(x.otherChargesMinor)}`);
  // OB-866 B (pending item 6): the e-invoice's own round off head office read — part of the printed total, said with its sign.
  if (x?.roundOffMinor) parts.push(`${t('roundOff')} ${x.roundOffMinor < 0 ? '−' : '+'}${inr(Math.abs(x.roundOffMinor))}`);
  if (d.lines.length > 0) parts.push(`${d.lines.length} ${t('linesWord')}`);
  if (d.invoiceId) parts.push(`${d.state === 'captured' ? t('typedAs') : t('onRegisterAs')} ${d.invoiceId}`);
  if (d.typedBy) parts.push(`${t('typedBy')} ${d.typedBy}`);
  parts.push(`${t('handedBy')} ${d.receivedBy}`);
  return parts.filter((p) => p !== '').join(' · ');
}

function renderRegister() {
  if (register === null) return;
  $('waiting').textContent = String(register.waiting);
  $('engine').textContent = register.ocrEngine ?? t('noEngine');
  $('register').replaceChildren(...register.documents.map((d) => {
    const li = document.createElement('li');
    li.className = 'bill';
    li.dataset.doc = d.documentId;
    li.dataset.state = d.state;
    const head = document.createElement('div');
    head.className = 'head';
    const what = document.createElement('span');
    what.className = 'what';
    what.textContent = d.extracted?.supplierInvoiceNo ?? d.documentId;
    const pill = chipFor(d.state === 'confirmed' || d.state === 'captured' ? 'done' : 'pending', pair(`st_${d.state}`));
    const open = document.createElement('button'); open.classList.add('sre-btn');
    open.type = 'button';
    open.dataset.act = 'open';
    open.textContent = t('open');
    open.addEventListener('click', () => { openDoc = d; renderDrawer(); $('drawer').scrollIntoView({ block: 'start' }); });
    head.append(what, pill, open);
    const facts = document.createElement('div');
    facts.className = 'facts';
    facts.textContent = factsOf(d);
    li.append(head, facts);
    return li;
  }));
}

// ── D-045: the bills waiting to be checked against their order (the accountant's list) ──────────────────────
function renderToCheck() {
  if (toCheck === null) return;
  $('waiting').textContent = String(toCheck.length);
  $('register').replaceChildren(...toCheck.map((b) => {
    const li = document.createElement('li');
    li.className = 'bill';
    li.dataset.invoice = b.invoiceId;
    li.dataset.state = b.state;
    const head = document.createElement('div');
    head.className = 'head';
    const what = cell('span', b.invoiceId, 'what');
    const pill = chipFor(b.state === 'held_back' ? 'error' : 'pending', pair(b.state === 'held_back' ? 'heldBack' : 'notChecked'));
    const go = document.createElement('button'); go.classList.add('sre-btn');
    go.type = 'button';
    go.dataset.act = 'check';
    go.textContent = t('checkThis');
    go.addEventListener('click', () => { openCheck = b; renderCheckDrawer(); $('drawer').scrollIntoView({ block: 'start' }); });
    head.append(what, pill, go);
    li.append(head, cell('div', checkFacts(b), 'facts'));
    return li;
  }));
}
function checkFacts(b) {
  const supplier = window.sreOffice ? (window.sreOffice.nameOf('supplier', b.supplierId) ?? b.supplierId) : b.supplierId;
  return [`${t('supplier')} ${supplier}`, b.poId ? `${t('order')} ${b.poId}` : t('noOrder'), `${t('invoiced')} ${inr(b.totalMinor)}`].join(' · ');
}
/** The drawer for a bill opened from the to-check list: only "Check against the order" — nothing to hand in or type. */
function renderCheckDrawer() {
  const b = openCheck;
  if (b === null) return;
  openDoc = null;
  $('drawer').hidden = false;
  $('drawer').dataset.doc = b.invoiceId;
  $('drawer-h').textContent = `${t('drawerH')} ${b.invoiceId} — ${t(b.state === 'held_back' ? 'heldBack' : 'notChecked')}`;
  $('drawer-facts').textContent = checkFacts(b);
  $('drawer-problems').replaceChildren();
  $('confirm-part').hidden = true;
  $('type-part').hidden = true;
  $('match-part').hidden = false;
  void renderMatchPart({ state: 'confirmed' }, b.invoiceId);
}

// ── Hand in ────────────────────────────────────────────────────────────────

const toBase64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

$('hand-in').addEventListener('click', async () => {
  const file = $('bill-file').files?.[0];
  if (!file) { sayLocal($('hand-status'), t('pickFile')); return; }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const picked = {
    name: file.name, mediaType: file.type || (/\.json$/i.test(file.name) ? 'application/json' : ''),
    contentBase64: toBase64(bytes), sha256: hex(await crypto.subtle.digest('SHA-256', bytes)),
    ...(/\.json$/i.test(file.name) || file.type === 'application/json' ? { text: new TextDecoder().decode(bytes) } : {}),
  };
  const answer = await session.handIn(picked, { supplierId: $('hand-supplier').value, poId: $('hand-po').value });
  if (!answer.ok && !answer.unreachable && answer.status === 0) { sayLocal($('hand-status'), answer.code === 'not_json' ? t('notJson') : t('notBill')); return; }
  // OB-937 A: a supplier's credit or debit note is refused by head office — said in plain words, never made a bill.
  const plain = typeof session.handInWords === 'function' ? session.handInWords(lang, answer) : null;
  if (plain !== null) { sayLocal($('hand-status'), plain); return; }
  const doc = answer.ok ? answer.value.document : null;
  say($('hand-status'), answer, answer.ok ? (answer.value.alreadyReceived ? t('alreadyHanded') : doc.state === 'draft' ? t('handed') : t('handedScan')) : '');
  if (answer.ok) { openDoc = doc; await refresh(); renderDrawer(); }
});

// ── The drawer: one bill ───────────────────────────────────────────────────

const safeId = (text) => String(text ?? '').trim().replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');

function cell(tag, text, cls) { const c = document.createElement(tag); if (text !== undefined) c.textContent = text; if (cls) c.className = cls; return c; }
function input(cls, value, label) { const i = document.createElement('input'); i.className = cls; i.value = value ?? ''; i.autocomplete = 'off'; i.setAttribute('aria-label', label); return i; }

function renderDrawer() {
  const d = openDoc;
  $('drawer').hidden = d === null;
  if (d === null) return;
  $('drawer').dataset.doc = d.documentId;
  $('drawer-h').textContent = d.paper ? `${t('paperH')}${d.invoiceId ? ` — ${d.invoiceId}` : ''}` : `${t('drawerH')} ${d.extracted?.supplierInvoiceNo ?? d.documentId} — ${t(`st_${d.state}`)}`;
  $('drawer-facts').textContent = d.paper ? '' : factsOf(d) + (d.extracted?.irn ? ` · ${t('irn')} ${d.extracted.irn.slice(0, 16)}…` : '');
  $('type-lede').textContent = d.paper ? t('typeLedePaper') : t('typeLede');
  $('drawer-problems').replaceChildren(...d.problems.map((p) => cell('li', p === 'irp_signature_not_verified' ? t('unverifiedIrp') : p)));

  const canCapture = session !== null && session.mayCapture;
  $('confirm-part').hidden = !(d.state === 'draft' && canCapture);
  $('type-part').hidden = !((d.state === 'awaiting_manual_capture' || d.state === 'unreadable') && canCapture);
  const invoiceId = d.invoiceId ?? null;
  $('match-part').hidden = invoiceId === null;

  if (!$('confirm-part').hidden) renderDraft(d);
  if (!$('type-part').hidden) renderTyping(d);
  if (invoiceId !== null) void renderMatchPart(d, invoiceId);
}

function renderDraft(d) {
  const typed = (l, cls, k) => { const box = input(cls, '', `${t('line')} ${l.lineNo} ${t(k)} — ${t('typeFigures')}`); return box; };
  // D-150: a line head office read for sure shows its figures — before, the cell's render answered null and the shared list
  // printed "Not known" for every read quantity, price and amount.
  const readQty = (l) => `${l.quantity ?? '—'}${l.uom && l.uom !== 'ea' ? ` ${l.uom}` : ''}`;
  const reg = grid($('draft-lines'), {
    id: 'draft-lines', label: pair('confirmH'), pageSize: 1000, search: false, count: false,
    columns: [
      { key: 'line', label: pair('line'), value: (l) => String(l.lineNo) },
      { key: 'itemCode', label: pair('itemCode'), value: (l) => l.supplierItemCode ?? null },
      { key: 'description', label: pair('description'), value: (l) => l.description || null },
      // The figures head office was unsure of: typed from the paper, never the machine's guess.
      { key: 'qty', label: pair('qty'), align: 'end', value: (l) => (l.needsFigures ? '' : `${l.quantity ?? '—'}${l.uom && l.uom !== 'ea' ? ` ${l.uom}` : ''}`), render: (l) => (l.needsFigures ? typed(l, 'f-qty', 'qty') : readQty(l)) },
      { key: 'price', label: pair('price'), align: 'end', value: (l) => (l.needsFigures ? '' : inr(l.unitPriceMinor)), render: (l) => (l.needsFigures ? typed(l, 'f-price', 'price') : inr(l.unitPriceMinor)) },
      { key: 'amount', label: pair('amount'), align: 'end', value: (l) => (l.needsFigures ? '' : inr(l.lineTotalMinor)), render: (l) => (l.needsFigures ? typed(l, 'f-amount', 'amount') : inr(l.lineTotalMinor)) },
      { key: 'tax', label: pair('tax'), align: 'end', value: (l) => inr(l.cgstMinor + l.sgstMinor + l.igstMinor) },
      { key: 'product', label: pair('product'), value: (l) => l.suggestedProductId ?? '', render: (l) => input('f-product', l.suggestedProductId ?? '', `${t('line')} ${l.lineNo} ${t('product')}`) },
    ],
    rowKey: (l) => String(l.lineNo), rowData: (l) => (l.needsFigures ? { line: String(l.lineNo), needsFigures: 'true' } : { line: String(l.lineNo) }),
  });
  if (reg === null) return;
  reg.setRows(d.lines);
  if ($('confirm-invoice').dataset.doc !== d.documentId) {
    $('confirm-invoice').dataset.doc = d.documentId;
    $('confirm-invoice').value = safeId(`${d.supplierId ?? ''}-${d.extracted?.supplierInvoiceNo ?? ''}`);
    $('confirm-supplier').value = d.supplierId ?? '';
    $('confirm-po').value = d.poId ?? '';
    $('confirm-accept').checked = false;
    $('confirm-status').textContent = '';
  }
}

$('confirm').addEventListener('click', async () => {
  const d = openDoc;
  if (d === null) return;
  const entries = [...$('draft-lines').querySelectorAll('tr[data-line]')].map((tr) => ({
    lineNo: Number(tr.dataset.line),
    productId: tr.querySelector('.f-product')?.value ?? '',
    ...(tr.dataset.needsFigures ? { quantity: tr.querySelector('.f-qty').value, unitPrice: tr.querySelector('.f-price').value, amount: tr.querySelector('.f-amount').value } : {}),
  }));
  const answer = await session.confirm(d, { invoiceId: $('confirm-invoice').value, supplierId: $('confirm-supplier').value, poId: $('confirm-po').value, entries, acceptTotalDifference: $('confirm-accept').checked });
  say($('confirm-status'), answer, answer.ok ? `${t('confirmed')} ${answer.value.invoiceId}.` : '');
  if (answer.ok) { openDoc = answer.value.document; await refresh(); renderDrawer(); }
});

function renderTyping(d) {
  const form = d.paper ? d.paperKey : d.documentId;
  if ($('type-invoice').dataset.form !== form) {
    $('type-invoice').dataset.form = form;
    $('type-invoice').dataset.doc = d.documentId;
    $('type-invoice').value = '';
    $('type-supplier').value = d.supplierId ?? '';
    $('type-po').value = d.poId ?? '';
    $('type-total').value = '';
    $('type-freight').value = ''; $('type-duty').value = ''; $('type-other').value = ''; $('type-round-off').value = '';
    $('type-status').textContent = '';
    typeRows = [{}];
  }
  drawTypeRows();
}
// Batch 20b · A2: the mark beside a line's GST rate box — "from the item — check against the bill", or a flag when it differs.
function rateMarkWords(row) {
  if (session === null) return { kind: 'not_looked_up', text: '' };
  const m = session.rateMark(row.rate ?? '', row.itemBps);
  const text = m.kind === 'from_item' ? fill(t('rateFromItem'), { rate: m.itemPercent }) : m.kind === 'differs' ? fill(t('rateDiffers'), { rate: m.itemPercent })
    : m.kind === 'no_item_rate' ? t('rateNoItem') : m.kind === 'not_a_rate' ? t('rateNotARate') : '';
  return { kind: m.kind, text };
}
function paintRateMark(span, row) { const m = rateMarkWords(row); span.textContent = m.text; span.dataset.mark = m.kind; span.className = `rate-mark ${m.kind === 'differs' || m.kind === 'not_a_rate' ? 'err' : 'muted'}`; }
/** Look up the item master's GST rate for lines not looked up yet; an EMPTY rate box takes it as a starting value. A rate
 *  already typed is never changed — if it differs, the line is flagged. Nothing is sent with the bill. */
async function fillRatesFromItems() {
  if (session === null || typeof session.itemGstRates !== 'function') return;
  const wanted = typeRows.filter((r) => (r.productId ?? '').trim() !== '' && r.itemBpsFor !== (r.productId ?? '').trim()).map((r) => r.productId.trim());
  if (wanted.length === 0) return;
  const got = await session.itemGstRates(wanted);
  if (!got.ok) { sayLocal($('type-status'), t('rateLookupFailed')); return; }
  typeRows = typeRows.map((r) => {
    const id = (r.productId ?? '').trim();
    if (id === '' || !(id in got.value)) return r;
    const bps = got.value[id];
    const empty = (r.rate ?? '').trim() === '';
    return { ...r, itemBps: bps, itemBpsFor: id, ...(empty && bps !== null ? { rate: session.bpsToPercent(bps) } : {}) };
  });
  // Only the rate boxes change, in place: redrawing every line would throw away what is being typed in another box right now
  // (and move the cursor). A line not on the page yet is drawn with its rate when it is next drawn.
  typeRows.forEach((r, i) => {
    const box = document.querySelector(`#type-lines tr[data-row="${i + 1}"] .t-rate`);
    if (box === null) return;
    if (box.value.trim() === '' && (r.rate ?? '') !== '') box.value = r.rate;
    if (r.itemBps !== undefined && r.itemBps !== null) box.dataset.itemBps = String(r.itemBps); else delete box.dataset.itemBps;
    const mark = box.nextElementSibling;
    if (mark !== null) paintRateMark(mark, r);
  });
}
function drawTypeRows() {
  const box = (r, i, k, field) => { const b = input(`t-${field}`, r[field], `${t('line')} ${i + 1} ${t(k)}`); b.addEventListener('input', () => { typeRows[i] = { ...typeRows[i], [field]: b.value }; }); return b; };
  const productBox = (r, i) => {
    const b = box(r, i, 'product', 'productId');
    // A new item code: its rate is looked up again when the person leaves the box (the typed rate stays; a difference is flagged).
    b.addEventListener('change', () => { void fillRatesFromItems(); });
    return b;
  };
  const rateBox = (r, i) => {
    const wrap = document.createElement('span'); wrap.className = 'rate-cell';
    const b = input('t-rate', r.rate, `${t('line')} ${i + 1} ${t('rate')}`); b.inputMode = 'decimal';
    if (r.itemBps !== undefined && r.itemBps !== null) b.dataset.itemBps = String(r.itemBps);
    const mark = document.createElement('span');
    b.addEventListener('input', () => { typeRows[i] = { ...typeRows[i], rate: b.value }; paintRateMark(mark, typeRows[i]); });
    paintRateMark(mark, r);
    wrap.append(b, mark);
    return wrap;
  };
  const reg = grid($('type-lines'), {
    id: 'type-lines', label: pair('typeH'), pageSize: 1000, search: false, count: false,
    columns: [
      { key: 'productId', label: pair('product'), value: (r) => r.productId ?? '', render: (r) => productBox(r, r.i) },
      ...[['qty', 'quantity'], ['price', 'unitPrice'], ['amount', 'amount']].map(([k, field]) => ({ key: field, label: pair(k), value: (r) => r[field] ?? '', render: (r) => box(r, r.i, k, field) })),
      { key: 'rate', label: pair('rate'), value: (r) => r.rate ?? '', render: (r) => rateBox(r, r.i) },
      ...[['cgst', 'cgst'], ['sgst', 'sgst']].map(([k, field]) => ({ key: field, label: pair(k), value: (r) => r[field] ?? '', render: (r) => box(r, r.i, k, field) })),
      { key: 'remove', label: pair('remove'), value: () => t('remove'), render: (r) => { const b = document.createElement('button'); b.classList.add('sre-btn'); b.type = 'button'; b.textContent = t('remove'); b.addEventListener('click', () => { typeRows.splice(r.i, 1); if (typeRows.length === 0) typeRows.push({}); drawTypeRows(); }); return b; } },
    ],
    rowKey: (r) => String(r.i + 1), rowData: (r) => ({ row: String(r.i + 1) }),
  });
  reg.setRows(typeRows.map((r, i) => ({ ...r, i })));
}
$('type-add-line').addEventListener('click', () => { typeRows.push({}); drawTypeRows(); });

$('type-save').addEventListener('click', async () => {
  const d = openDoc;
  if (d === null) return;
  const lines = typeRows.filter((r) => ['productId', 'quantity', 'unitPrice', 'amount', 'cgst', 'sgst'].some((f) => String(r[f] ?? '').trim() !== '')).map((r) => ({
    productId: r.productId ?? '', quantity: r.quantity ?? '', unitPrice: r.unitPrice ?? '', amount: r.amount ?? '', cgst: r.cgst ?? '', sgst: r.sgst ?? '',
  }));
  // The capture names this scan, so head office records it as typed — the list then reads it as captured (no tab memory).
  const charges = { freight: $('type-freight').value, duty: $('type-duty').value, other: $('type-other').value };
  const answer = await session.type({ invoiceId: $('type-invoice').value, supplierId: $('type-supplier').value, poId: $('type-po').value, total: $('type-total').value, lines, documentId: d.documentId, charges, roundOff: $('type-round-off').value });
  if (answer.ok === false && 'problem' in answer) { sayLocal($('type-status'), answer.problem === 'not_money' ? `${t('notMoney')} ${answer.line ?? ''}` : answer.problem === 'charges_not_money' ? t('chargesNotMoney') : answer.problem === 'round_off_not_money' ? t('roundOffNotMoney') : t('needTyped')); return; }
  // Batch 20b · A2: a line whose rate differs from the item's is said again once the bill is saved — a second person should look.
  const differs = typeRows.some((r) => session.rateMark(r.rate ?? '', r.itemBps).kind === 'differs');
  say($('type-status'), answer, answer.ok ? `${t('typed')} ${answer.value.invoiceId}.${differs ? ` ${t('rateSecondLook')}` : ''}` : '');
  // D-043: a paper bill typed with no file is on the register now — its drawer offers the check against the order.
  if (answer.ok && d.paper) { openDoc = { ...d, state: 'captured', invoiceId: answer.value.invoiceId }; renderDrawer(); }
  if (answer.ok) await refresh();
});

// ── D-043 (fix batch 3): a paper bill with no file, and its lines filled from the order ──────────────────────
$('type-paper').addEventListener('click', () => {
  paperSeq += 1;
  openDoc = {
    paper: true, paperKey: `paper-${paperSeq}`, documentId: '', channel: 'ocr', state: 'awaiting_manual_capture', receivedBy: '', receivedAt: '',
    supplierId: $('hand-supplier').value.trim() || null, poId: $('hand-po').value.trim() || null, extracted: null, lines: [], problems: [],
  };
  renderDrawer();
  $('drawer').scrollIntoView({ block: 'start' });
});
$('type-from-order').addEventListener('click', async () => {
  const poId = $('type-po').value.trim();
  if (poId === '') { sayLocal($('type-status'), t('needPo')); return; }
  const answer = await session.linesFromOrder(poId);
  if (!answer.ok) { say($('type-status'), answer, ''); return; }
  const { lines, left } = answer.value;
  if (lines.length === 0) { sayLocal($('type-status'), fill(t('nothingFromOrder'), { po: poId })); return; }
  typeRows = lines.map((l) => ({ ...l }));
  drawTypeRows();
  // Batch 20b · A2: each line's GST rate from the item, as a starting value to check against the bill.
  void fillRatesFromItems();
  $('type-status').className = 'status good';
  $('type-status').textContent = fill(t('filledFromOrder'), { n: lines.length, po: poId }) + (left.length === 0 ? '' : ` ${fill(t('leftFromOrder'), { ids: left.join(', ') })}`);
});

// ── The three-way match ────────────────────────────────────────────────────

async function renderMatchPart(d, invoiceId) {
  if ($('match-part').dataset.invoice !== invoiceId) {
    // Another bill: nothing of the last one's check stays on the screen.
    $('match-status').textContent = '';
    $('match-verdict').hidden = true;
    $('other-part').hidden = true; $('other-status').textContent = ''; $('other-reason').value = '';
    $('match-lines').replaceChildren();
  }
  $('match-part').dataset.invoice = invoiceId;
  $('match-invoice').textContent = `${d.state === 'captured' ? t('typedAs') : t('onRegisterAs')} ${invoiceId}`;
  $('run-match').hidden = !(session !== null && session.mayMatch);
  if (!session.mayMatch) { $('match-status').className = 'status'; $('match-status').textContent = t('mayNotMatch'); }
  const latest = await session.latestMatch(invoiceId);
  if (latest.ok && latest.value !== null) drawMatch(latest.value);
  else { $('match-verdict').hidden = true; $('match-lines').replaceChildren(); $('other-part').hidden = true; }
}

function drawMatch(m) {
  const v = $('match-verdict');
  v.hidden = false;
  v.className = `verdict ${m.blocked ? 'problem' : 'ready'}`;
  v.dataset.blocked = String(m.blocked);
  v.dataset.invoice = m.invoiceId;
  const parts = [
    cell('strong', m.blocked ? t('blocked') : t('agreed')),
    // OB-966: a bill for a delivery with no purchase order is checked against that delivery — said, in the page's language.
    ...(m.checkedAgainst === 'delivery' ? [Object.assign(cell('span', t('againstDelivery'), 'against-delivery'), { id: 'match-against' })] : []),
    cell('span', `${t('payable')}: ${inr(m.payableMinor)} · ${t('invoiced')}: ${inr(m.invoicedMinor)}${m.withheldMinor > 0 ? ` · ${t('withheld')}: ${inr(m.withheldMinor)}` : ''}${m.chargesMinor > 0 ? ` · ${t('charges')}: ${inr(m.chargesMinor)}` : ''}${m.roundOffMinor ? ` · ${t('roundOff')}: ${m.roundOffMinor < 0 ? '−' : '+'}${inr(Math.abs(m.roundOffMinor))}` : ''}`),
    // Head office's own sentence on what to do — never reworded here.
    cell('span', m.ownerAction, 'muted'),
    cell('span', `${t('checkedBy')} ${m.matchedBy}`, 'muted'),
  ];
  if (m.flags.length > 0) parts.push(cell('span', `${t('flags')}: ${m.flags.join(', ')}`, 'muted'));
  v.replaceChildren(...parts);
  drawOtherCharges(m);
  const reg = grid($('match-lines'), {
    id: 'match-lines', label: pair('matchH'), pageSize: 1000, search: false, count: false,
    columns: [
      { key: 'item', label: pair('item'), value: (l) => window.sreOffice.nameOf('product', l.productId) ?? l.productId },
      { key: 'status', label: pair('m_matched'), value: (l) => t(`m_${l.status}`), render: (l) => chipFor(l.status === 'blocked' ? 'error' : l.status === 'matched' ? 'matched' : 'pending', pair(`m_${l.status}`)) },
      { key: 'payable', label: pair('payable'), align: 'end', value: (l) => inr(l.payableMinor) },
      { key: 'detail', label: pair('whatIsWrong'), value: (l) => l.detail || null },
    ],
    rowKey: (l) => l.productId, rowData: (l) => ({ product: l.productId, status: l.status }),
  });
  if (reg === null) return;
  reg.setRows(m.lines);
}

// ── OB-556: other charges of unknown kind — not in stock cost until a person marks them ─────────────────────

let shownMatch = null;
function drawOtherCharges(m) {
  shownMatch = m;
  const o = m.otherCharges;
  $('other-part').hidden = o === null;
  if (o === null) return;
  $('other-part').dataset.kind = o.kind;
  $('other-said').className = `status ${o.kind === 'not_marked' ? 'err' : 'good'}`;
  $('other-said').textContent = session.otherChargesSaid(lang, o);
  // Only a person who may match bills is offered the marking; head office still refuses the receiver by name (§28).
  $('other-mark').hidden = !(o.kind === 'not_marked' && session.mayMatch);
}
async function markOther(kind) {
  const invoiceId = $('match-part').dataset.invoice;
  if (!invoiceId) return;
  const answer = await session.markOtherCharges(invoiceId, kind, $('other-reason').value);
  const said = session.otherChargesWords(lang, answer);
  $('other-status').className = `status ${said.good ? 'good' : 'err'}`;
  $('other-status').textContent = said.text;
  if (!answer.ok) return;
  $('other-reason').value = '';
  const latest = await session.latestMatch(invoiceId);
  if (latest.ok && latest.value !== null) drawMatch(latest.value);
}
$('other-cost').addEventListener('click', () => { void markOther('cost'); });
$('other-tax').addEventListener('click', () => { void markOther('tax'); });

$('run-match').addEventListener('click', async () => {
  const invoiceId = $('match-part').dataset.invoice;
  if (!invoiceId) return;
  const answer = await session.match(invoiceId);
  say($('match-status'), answer, answer.ok ? (answer.value.blocked ? t('blocked') : t('agreed')) : '');
  if (answer.ok) drawMatch(answer.value);
  if (answer.ok && toCheck !== null) void refresh(); // D-045: a bill that now agrees leaves the to-check list
});

// ── Deliveries waiting for their bill (OB-509 · G3) ─────────────────────────

let waitingList = null;
const steps = (minor, uom) => (uom === 'kg' || uom === 'L' ? (minor / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 }) : String(minor));
const priceWords = (p) => `${p.productId} ${inr(p.unitPriceMinor)} ${p.unitPricePer > 1 ? `${t('per')} ${p.unitPricePer}` : t('each')}`;

async function refreshWaiting() {
  if (session === null) return;
  const status = $('cnk-status');
  if (!session.mayMatch) { status.className = 'status'; status.textContent = t('cnkMayNot'); $('cnk-list').replaceChildren(); return; }
  status.className = 'status';
  status.textContent = t('cnkReading');
  const answer = await session.waitingForBill();
  if (!answer.ok) { say(status, answer, ''); return; }
  waitingList = answer.value;
  status.textContent = waitingList.receipts.length === 0 ? t('cnkNone') : '';
  renderWaiting();
}

function renderWaiting() {
  if (waitingList === null) return;
  $('cnk-list').replaceChildren(...waitingList.receipts.map((r) => {
    const li = document.createElement('li');
    li.className = 'bill';
    li.dataset.grn = r.grnId;
    const head = document.createElement('div');
    head.className = 'head';
    head.append(cell('span', r.number || r.grnId, 'what'), chipFor('unknown', pair('cnkPill')));
    const when = r.receivedAt ? shopWhen(r.receivedAt) : '';
    const facts = cell('div', [r.poId === null ? t('noOrder') : `${t('order')} ${r.poId}`, `${t('store')} ${r.warehouseId}`, `${t('receivedBy')} ${r.receivedBy}`, when].filter((x) => x !== '').join(' · '), 'facts');
    const lines = cell('div', r.waiting.map((w) => `${w.productId} × ${steps(w.inStockMinor, w.uom)} ${t('inStock')} — ${t(`because_${w.because}`)}`).join(' · '), 'facts');
    li.append(head, facts, lines);
    const rowStatus = cell('p', '', 'status');
    rowStatus.setAttribute('role', 'status');
    rowStatus.setAttribute('aria-live', 'polite');
    if (r.receivedByYou) {
      li.append(cell('p', session.matchWords(lang, { ok: false, unreachable: false, status: 403, code: 'receivedByYou', whatHappened: '', nextSafeAction: '' }).text, 'muted'));
    } else if (r.bills.length === 0) {
      li.append(cell('p', t('noBillYet'), 'muted'));
    } else {
      const id = `cnk-bill-${safeId(r.grnId)}`;
      const label = document.createElement('label');
      label.htmlFor = id;
      label.append(cell('span', t('pickBillLabel')));
      const select = document.createElement('select');
      select.id = id;
      select.className = 'cnk-bill';
      select.replaceChildren(...r.bills.map((b) => {
        const opt = document.createElement('option');
        opt.value = b.invoiceId;
        opt.textContent = `${b.invoiceId} · ${t('supplier')} ${b.supplierId} · ${b.prices.map(priceWords).join(', ')}`;
        return opt;
      }));
      label.append(select);
      const button = cell('button', t('matchBill'), 'primary');
      button.type = 'button';
      button.dataset.act = 'match-bill';
      button.dataset.grn = r.grnId;
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const answer = await session.matchToReceipt(r.grnId, select.value);
          const said = session.matchWords(lang, answer);
          rowStatus.className = `status ${said.good ? 'good' : 'err'}`;
          rowStatus.textContent = said.text;
          // A match head office recorded: the list is read again (this delivery leaves it) and what happened stays said above it.
          if (answer.ok) { await refreshWaiting(); $('cnk-status').className = 'status good'; $('cnk-status').textContent = said.text; }
        } finally { button.disabled = false; }
      });
      li.append(label, button);
    }
    li.append(rowStatus);
    return li;
  }));
}

// ── Supplier advances (D10-FR-01, Round 4b) ──────────────────────────────────
//
// Its own tested session (window.supplierAdvances, apps/web-erp/src/supplier-advances-session.ts). Reading is a click; paying
// is asked for, approved by a different person on the Approvals page, then recorded exactly as approved; a use against a bill
// and its undo are one journal each. After every write the register is read again, so what is shown is what head office kept.

const adv = window.supplierAdvances ?? null;
const at = (k) => (adv === null ? k : adv.words(lang, k));
// U1 · OB-698 (design system §1.3, §27.1): a money/stock click asks the shared consequence-and-confirm sheet first.
// `null` = the person went back (nothing is sent); 'unavailable' = the sheet could not open (said, never silent).
async function confirmFirst(spec) {
  const office = window.sreOffice;
  if (!office || typeof office.confirm !== 'function') return 'unavailable';
  const answer = await office.confirm(spec);
  return answer && answer.ok === true ? answer : null;
}

let advRegister = null;
let advAsks = null;
const advNode = (tag, cls, words) => { const n = document.createElement(tag); if (cls) n.className = cls; if (words !== undefined) n.textContent = words; return n; };
const advInput = (cls, label, type) => { const i = document.createElement('input'); i.className = cls; i.autocomplete = 'off'; i.placeholder = label; i.setAttribute('aria-label', label); if (type) i.type = type; return i; };
function advSay(node, out, good) { node.className = `status ${out.result === 'ok' ? 'good' : 'err'}`; node.textContent = adv.outcomeWords(lang, out, good); }

function renderAdvances() {
  $('adv-summary').replaceChildren(); $('adv-list').replaceChildren(); $('adv-ledger').textContent = '';
  if (advRegister === null) return;
  const r = advRegister;
  const box = (label, value) => { const d = advNode('div'); d.append(advNode('span', 'label', label), advNode('span', 'value', value)); return d; };
  $('adv-summary').append(box(at('register'), adv.rupees(r.registerLeftMinor)), box(at('ledger'), r.ledgerMinor === null ? '—' : adv.rupees(r.ledgerMinor)));
  $('adv-ledger').textContent = r.advancesAccount === null ? at('ledgerNotKnown') : r.agrees ? at('ledgerAgrees') : at('ledgerDisagrees');
  $('adv-ledger').className = r.agrees ? 'muted' : 'status err';
  if (r.advances.length === 0) { $('adv-list').append(advNode('li', 'bill', at('none'))); return; }
  for (const a of r.advances) {
    const li = advNode('li', 'bill'); li.dataset.advance = a.advanceId;
    li.append(advNode('span', 'what', `${at('advance')} ${a.documentNumber || a.advanceId} · ${at('supplier')} ${a.supplierId}${a.poId === null ? '' : ` · ${at('order')} ${a.poId}`}`));
    li.append(advNode('span', 'facts', `${at('paid')} ${adv.rupees(a.paidMinor)} · ${at('used')} ${adv.rupees(a.appliedMinor)} · ${at('left')} ${adv.rupees(a.leftMinor)} · ${at('paidOn')} ${a.paidOn}${a.approvedBy === null ? '' : ` · ${at('approvedBy')} ${a.approvedBy}`}`));
    const undone = new Set(a.applications.filter((x) => x.reverses !== null).map((x) => x.reverses));
    if (a.applications.length === 0) li.append(advNode('span', 'facts', at('noUses')));
    for (const u of a.applications) {
      const row = advNode('div', 'facts'); row.dataset.application = u.applicationId;
      row.append(advNode('span', '', u.reverses === null ? `${at('bill')} ${u.invoiceId ?? '—'} · ${adv.rupees(u.amountMinor)} · ${u.on}` : `${at('undoOf')} ${u.reverses} · ${adv.rupees(u.amountMinor)} · ${u.on}`));
      if (adv.session.may.use && u.reverses === null && !undone.has(u.applicationId)) {
        const on = advInput('undo-on', at('usedOn'), 'date');
        const go = advNode('button', '', at('undo')); go.type = 'button'; go.dataset.act = 'undo';
        const st = advNode('p', 'status');
        go.addEventListener('click', async () => {
          const out = await adv.session.undo(a.advanceId, u, on.value);
          if (out.result === 'ok') { await showAdvances(); advSay($('adv-status'), out, 'undoneNow'); return; }
          advSay(st, out);
        });
        row.append(on, go, st);
      }
      li.append(row);
    }
    if (adv.session.may.use && a.leftMinor > 0) {
      const form = advNode('div', 'row use');
      const bill = advInput('use-bill', at('invoiceId')); const amount = advInput('use-amount', at('amountRs')); amount.inputMode = 'decimal'; const on = advInput('use-on', at('usedOn'), 'date');
      const go = advNode('button', '', at('use')); go.type = 'button'; go.dataset.act = 'use';
      const st = advNode('p', 'status');
      go.addEventListener('click', async () => {
        const out = await adv.session.use(a.advanceId, { invoiceId: bill.value, amountRupees: amount.value, on: on.value });
        if (out.result === 'ok') { await showAdvances(); advSay($('adv-status'), out, 'usedNow'); return; }
        advSay(st, out);
      });
      form.append(bill, amount, on, go);
      li.append(advNode('span', 'facts', at('useH')), form, st);
    }
    $('adv-list').append(li);
  }
}

function renderAsks() {
  $('adv-asks').replaceChildren();
  if (advAsks === null) return;
  for (const q of advAsks) {
    const li = advNode('li', 'bill'); li.dataset.request = q.requestId; li.dataset.status = q.status;
    const d = q.details;
    const paidWords = d.paidOn === undefined ? '' : ` · ${d.paidOn} · ${d.reference ?? ''}`; // an approval asked the older way
    li.append(advNode('span', 'what', `${q.subjectRef.slice('advance:'.length)} · ${at('supplier')} ${d.supplierId} · ${adv.rupees(Number(d.amountMinor))} · ${at(`m_${d.method}`)}${paidWords}`));
    li.append(chipFor(q.status === 'approved' ? 'approved' : q.status === 'waiting' ? 'pending' : q.status, { en: adv === null ? q.status : adv.words('en', `st_${q.status}`), ta: adv === null ? q.status : adv.words('ta', `st_${q.status}`) }));
    if (q.status === 'approved') {
      const go = advNode('button', 'primary', at('record')); go.type = 'button'; go.dataset.act = 'record';
      const st = advNode('p', 'status');
      go.addEventListener('click', async () => {
        // OB-807 A: the day it was paid and its reference, typed now that the money has gone (an older approval carries them).
        const paid = { paidOn: dateOf('adv-on'), reference: $('adv-ref').value };
        if (d.paidOn === undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(paid.paidOn) || paid.reference.trim() === '')) { st.className = 'status err'; st.textContent = at('needPaid'); return; }
        if (d.paidOn === undefined && window.sreShopDay !== undefined && paid.paidOn > window.sreShopDay.today()) { st.className = 'status err'; st.textContent = at('paidInFuture'); return; }
        const ref = d.reference ?? paid.reference.trim();
        // U1 · OB-698: the consequence-and-confirm sheet before money is recorded as paid — Go back sends nothing.
        const sub = (l, key) => String(adv.words(l, key)).replace('{amount}', adv.rupees(Number(d.amountMinor))).replace('{supplier}', d.supplierId).replace('{method}', adv.words(l, `m_${d.method}`)).replace('{reference}', ref);
        const answer = await confirmFirst({ title: { en: sub('en', 'confirmTitle'), ta: sub('ta', 'confirmTitle') }, detail: { en: sub('en', 'confirmDetail'), ta: sub('ta', 'confirmDetail') }, authority: { en: sub('en', 'confirmAuthority'), ta: sub('ta', 'confirmAuthority') }, confirmLabel: { en: sub('en', 'confirmLabel'), ta: sub('ta', 'confirmLabel') }, tone: 'primary' });
        if (answer === 'unavailable') { st.className = 'status err'; st.textContent = at('confirmUnavailable'); return; }
        if (answer === null) return;
        const out = await adv.session.record(q, paid);
        if (out.result === 'ok') { await showAdvances(); advSay($('adv-status'), out, 'recordedNow'); return; }
        advSay(st, out);
      });
      li.append(go, st);
    }
    $('adv-asks').append(li);
  }
}

async function showAdvances() {
  const out = await adv.session.register();
  if (out.result === 'ok') { advRegister = out.value; $('adv-status').className = 'status'; $('adv-status').textContent = ''; }
  else { advRegister = null; advSay($('adv-status'), out); }
  if (adv.session.may.pay) { const asks = await adv.session.myAsks(); advAsks = asks.result === 'ok' ? asks.value : null; }
  renderAdvances(); renderAsks();
}

function paintAdvances() {
  for (const [id, k] of [['adv-h', 'h'], ['adv-lede', 'lead'], ['adv-show', 'show'], ['adv-ask-h', 'askH'], ['l-adv-supplier', 'supplier'], ['l-adv-amount', 'amountRs'], ['l-adv-on', 'paidOnL'],
    ['l-adv-method', 'method'], ['adv-m-bank', 'm_bank_transfer'], ['adv-m-cheque', 'm_cheque'], ['adv-m-upi', 'm_upi'], ['adv-m-cash', 'm_cash'], ['l-adv-ref', 'reference'], ['l-adv-po', 'poId'],
    ['adv-ask', 'ask'], ['adv-asks-h', 'approvedH'], ['adv-record-h', 'recordH'], ['adv-record-lede', 'recordLede']]) { const n = $(id); if (n) n.textContent = at(k); }
  // D-024: an advance is usually paid today — the box starts on today; the calendar or typing changes it.
  { const box = $('adv-on'); if (box !== null && box.value === '' && window.sreShopDay !== undefined) box.value = window.sreShopDay.today(); }
  shopDate('adv-on', { en: adv === null ? 'Paid on' : adv.words('en', 'paidOnL'), ta: adv === null ? 'செலுத்திய நாள்' : adv.words('ta', 'paidOnL') });
  renderAdvances(); renderAsks();
}

if (adv !== null && adv.session.may.read) {
  $('adv-section').hidden = false;
  $('adv-show').addEventListener('click', () => { void showAdvances(); });
  if (adv.session.may.pay) {
    $('adv-pay').hidden = false;
    $('adv-ask').addEventListener('click', async () => {
      // OB-807 A: asked with the amount and how; the day and the reference are typed when it is recorded.
      const out = await adv.session.askToPay({ supplierId: $('adv-supplier').value, amountRupees: $('adv-amount').value, method: $('adv-method').value, poId: $('adv-po').value });
      advSay($('adv-ask-status'), out, 'askedNow');
      if (out.result === 'ok') await showAdvances();
    });
  }
}

// ── Language and boot ──────────────────────────────────────────────────────

function paint() {
  document.title = `SRE ${t('title')}`;
  $('title').textContent = t('title');
  $('purpose').textContent = t('purpose');
  $('hand-h').textContent = t('handH'); $('hand-lede').textContent = t('handLede');
  $('l-bill-file').textContent = t('billFile'); $('l-hand-supplier').textContent = t('handSupplier'); $('l-hand-po').textContent = t('handPo');
  $('hand-in').textContent = t('handIn');
  $('register-h').textContent = t('registerH'); $('l-waiting').textContent = t('waiting'); $('l-engine').textContent = t('engine');
  $('confirm-h').textContent = t('confirmH'); $('confirm-lede').textContent = t('confirmLede');
  $('l-confirm-invoice').textContent = t('confirmInvoice'); $('l-confirm-supplier').textContent = t('supplierCode'); $('l-confirm-po').textContent = t('poNumber');
  $('l-confirm-accept').textContent = t('confirmAccept'); $('confirm').textContent = t('confirm');
  $('type-h').textContent = t('typeH'); $('type-lede').textContent = t('typeLede');
  $('l-type-invoice').textContent = t('confirmInvoice'); $('l-type-supplier').textContent = t('supplierCode'); $('l-type-po').textContent = t('poNumber'); $('l-type-total').textContent = t('typeTotal');
  $('l-type-freight').textContent = t('typeFreight'); $('l-type-duty').textContent = t('typeDuty'); $('l-type-other').textContent = t('typeOther');
  $('l-type-round-off').textContent = t('typeRoundOff');
  $('type-add-line').textContent = t('addLine'); $('type-save').textContent = t('typeSave');
  $('type-paper').textContent = t('typePaper'); $('type-from-order').textContent = t('fromOrder');
  $('l-other-reason').textContent = t('otherReason'); $('other-cost').textContent = t('otherCost'); $('other-tax').textContent = t('otherTax');
  if (shownMatch !== null && !$('other-part').hidden) drawOtherCharges(shownMatch);
  $('match-h').textContent = t('matchH'); $('match-lede').textContent = t('matchLede'); $('run-match').textContent = t('runMatch');
  $('cnk-h').textContent = t('cnkH'); $('cnk-lede').textContent = t('cnkLede');
  const checkOnly = session !== null && !session.mayCapture && (session.mayMatch || session.mayView) && session.mayReadBills;
  if (session !== null && !session.mayCapture && !checkOnly) $('register-status').textContent = t('mayNotCapture');
  if (checkOnly) {
    $('register-h').textContent = t('toCheckH'); $('l-waiting').textContent = t('toCheckCount');
    $('check-only').textContent = t(session.mayMatch ? 'mayCheckOnly' : 'mayViewOnly');
    if (toCheck !== null && toCheck.length === 0) $('register-status').textContent = t('toCheckNone');
  }
  if (session !== null && !session.mayMatch) $('cnk-status').textContent = t('cnkMayNot');
  else if (waitingList !== null && waitingList.receipts.length === 0) $('cnk-status').textContent = t('cnkNone');
  if (who === null || session === null) { $('nobody').hidden = false; $('nobody').textContent = t('nobody'); }
  if (checkOnly) renderToCheck(); else renderRegister();
  renderWaiting();
  paintAdvances();
  if (openDoc !== null) renderDrawer();
  else if (openCheck !== null) renderCheckDrawer();
}

$('lang').addEventListener('click', () => {
  lang = lang === 'en' ? 'ta' : 'en';
  document.documentElement.lang = lang;
  paint();
  repaintShopDates();
});

if (who === null || session === null) {
  $('hand-section').hidden = true;
} else if (!session.mayCapture) {
  // Nothing to hand in or confirm is offered, and the register (a capture read) is not asked for — see refresh().
  $('hand-section').hidden = true;
  // OB-702 · G15 (UI/UX gap audit, lane 1): the page opens on this role's own work — "Deliveries waiting for their bill"
  // comes first and the register of bills handed in (a capture read the role was never given) is not drawn at all, so
  // the dominant card is the accountant's job and not somebody else's.
  const registerSection = $('register-h').closest('section');
  if (registerSection !== null) {
    // D-045 (fix batch 3): a person who checks bills sees this section as the bills waiting to be checked against their
    // order (head office's invoice register); the scan-reading summary is not theirs. Anyone else: not drawn at all.
    if ((session.mayMatch || session.mayView) && session.mayReadBills) {
      $('check-only').hidden = false;
      $('engine').closest('div').hidden = true;
      registerSection.parentNode.insertBefore(registerSection, $('cnk-section'));
    } else {
      registerSection.hidden = true;
      registerSection.parentNode.insertBefore($('cnk-section'), registerSection);
    }
  }
}
paint();
if (session !== null) { void refresh(); void refreshWaiting(); }
// W4 · WF-05: a checked bill saved by the second-check section (supplier-bills-check.js) — the register reads it back.
window.addEventListener('sre-bills-changed', () => { if (session !== null) void refresh(); });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => { /* the page still opens; it just will not be cached */ });
}
// U5: the chrome's parts arrive after this script (sre-chrome.js is the page's last script) — paint again once they are here.
document.addEventListener('sre:chrome', () => { paint(); }, { once: true });
