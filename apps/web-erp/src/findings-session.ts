// Bill findings and attendance flags (OB-609 · P-03 · P-08 · M29-FR-03 · M25-FR-01 · M05-FR-02). A tested, DOM-free session
// over two head-office routes that already existed but that no screen reached, so what head office found was kept and nobody
// saw it:
//   • BILL FINDINGS — `GET /v1/sales/exceptions` (`pos.exception.read`): every critical and material finding head office
//     raised when a till bill reached it (a price below its floor, a price cut beyond the approving manager's limit, a recalled
//     product sold, a sale above the MRP …), each with head office's own sentence for what happened and what to do. The
//     informational ones (a price a quotation head office backs, OB-551) come back only as a count, and are shown as one.
//     Every bill stands: a finding is work to settle, never a sale to undo (hard rule #2).
//   • ATTENDANCE FLAGS — `GET /v1/hr/workforce/attendance-marks?date=` (`workforce.roster.read`): the marks of one shop day
//     that do not pair up, judged by head office when asked (a night shift pairs across midnight, OB-549): an "out" with no
//     "in", a second mark of the same kind, or an "in" never followed by an "out" once its day or night shift is over. Head
//     office keeps the reader to the stores they may see. Names come from the roster (`GET /v1/hr/workforce/roster`).
// A read only: nothing is written, nothing is decided here. Head office re-checks every permission; `may` only shapes what is
// offered. Head office's own sentences stay in English (OB-553); every word this page adds has a Tamil twin.

import { makeCaller, outcomeIn, type Outcome } from './r4-insight-call';
import { shopDateIn } from '../../../packages/calendar/src/shop-clock';
import { servedShopZone } from '../../../packages/calendar/src/shop-day';

export type Lang = 'en' | 'ta';

/**
 * A moment as the shop reads it — its own date and 24-hour time, in the shop's zone as the store computer told this page
 * (OB-606 · OB-607), never the device's.
 */
export function shopMomentOf(iso: string, timeZone: string = servedShopZone()): string {
  if (Number.isNaN(Date.parse(iso))) return iso;
  const time = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));
  return `${shopDateIn(iso, timeZone)} ${time}`;
}

export const FINDINGS_COPY = {
  en: {
    title: 'Bill findings and attendance flags',
    lead: 'What head office found when checking bills and attendance marks. Every bill stands: a finding is something to look into and settle, never a sale to undo. Head office\'s own sentences are in English.',
    salesH: 'Bill findings', salesLead: 'Critical findings first: act on them today. Material findings are for the day-end review.',
    attendanceH: 'Attendance flags', attendanceLead: 'Marks of the chosen shop day that do not pair up. A night shift pairs an "in" before midnight with an "out" after it.',
    reload: 'Read again from head office', day: 'Shop day', show: 'Show',
    critical: 'Critical', material: 'Material', bill: 'Bill', product: 'Product', difference: 'Difference', todo: 'What to do:',
    salesNone: 'No critical or material findings. Every bill came in clean.',
    informational: 'informational notes (nothing to do)',
    counts: 'critical · material · informational',
    attNone: 'No attendance flags for this day.', marksRead: 'marks read for this day; with a flag:',
    person: 'Person', mark: 'Mark', at: 'At', flags: 'Flag',
    in: 'in', out: 'out',
    in_without_out: 'In, but no out — a forgotten clock-out',
    out_without_in: 'Out, but no in to pair with',
    repeats_the_last_mark: 'The same mark twice in a row',
    flaggedOnArrival: 'Flagged when it arrived:',
    nobody: 'Nobody is signed in on this screen.', cannotRead: 'Your role cannot see bill findings or attendance flags.',
    cannotSales: 'Your role cannot see bill findings.', cannotAttendance: 'Your role cannot see attendance flags.',
    needDay: 'Choose a shop day.',
    refused: 'Head office refused:', unreachable: 'Head office cannot be reached — nothing was read.', reading: 'Reading from head office…',
    // U5 (UI/UX gap audit, lane 3): the findings grouped and counted by kind, each group a register.
    byKind: 'By kind', kindH: 'What kind of finding', findingsN: 'findings', findingOne: 'finding', severity: 'Severity',
    whatHappened: 'What head office found', whatToDo: 'What to do', openProduct: 'Open the product', jumpTo: 'Go to',
    kindUnknown: 'A kind this page does not name yet — head office\'s code is shown below as a reference.',
    headOfficeEnglish: 'Head office\'s own sentences are in English.',
    // D-189: the plain-words name of a kind this page does not know yet, and head office's code as a small reference
    kindNotNamed: 'A finding this page does not name yet', codeRef: 'Head office\'s code:', headOfficeSentence: 'Head office\'s own sentence (in English)',
    salesEmptyDetail: 'Head office checked every bill of this store and raised no critical or material finding. The informational notes are counted above.',
    attEmptyDetail: 'Every mark of this day pairs up. If a shift is still on, its "in" is not flagged until the shift is over.',
    notReadYet: 'Not read yet', notReadDetail: 'Head office has not answered, so nothing here is known.',
    groupCritical: 'with a critical finding', groupMaterial: 'material only',
  },
  ta: {
    title: 'பில் கண்டறிதல்களும் வருகை எச்சரிக்கைகளும்',
    lead: 'பில்களையும் வருகைப் பதிவுகளையும் சரிபார்க்கும்போது தலைமை அலுவலகம் கண்டறிந்தவை. ஒவ்வொரு பில்லும் நிலைக்கும்: கண்டறிதல் என்பது பார்த்துத் தீர்க்க வேண்டியது, விற்பனையை ரத்து செய்வதல்ல. ஒவ்வொரு பில் பற்றிய தலைமை அலுவலகத்தின் சொந்த வாக்கியம் ஆங்கிலத்தில் உள்ளது; அதை அந்த வரியில் திறந்து பார்க்கலாம்.',
    salesH: 'பில் கண்டறிதல்கள்', salesLead: 'முக்கியமானவை முதலில்: இன்றே செயல்படுங்கள். கவனிக்க வேண்டியவை நாள் முடிவு மறுஆய்வுக்கு.',
    attendanceH: 'வருகை எச்சரிக்கைகள்', attendanceLead: 'தேர்ந்தெடுத்த கடை நாளில் இணையாத பதிவுகள். இரவுப் பணியில் நள்ளிரவுக்கு முந்தைய "உள்ளே" பதிவு, நள்ளிரவுக்குப் பிந்தைய "வெளியே" பதிவுடன் இணையும்.',
    reload: 'தலைமை அலுவலகத்திலிருந்து மீண்டும் படி', day: 'கடை நாள்', show: 'காட்டு',
    critical: 'முக்கியமானது', material: 'கவனிக்க வேண்டியது', bill: 'பில்', product: 'பொருள்', difference: 'வேறுபாடு', todo: 'செய்ய வேண்டியது:',
    salesNone: 'முக்கியமான அல்லது கவனிக்க வேண்டிய கண்டறிதல் இல்லை. எல்லா பில்களும் சரியாக வந்தன.',
    informational: 'தகவல் குறிப்புகள் (செய்ய வேண்டியது இல்லை)',
    counts: 'முக்கியமானவை · கவனிக்க வேண்டியவை · தகவல்',
    attNone: 'இந்த நாளுக்கு வருகை எச்சரிக்கை இல்லை.', marksRead: 'இந்த நாளின் பதிவுகள் படிக்கப்பட்டன, எச்சரிக்கை உள்ளவை:',
    person: 'நபர்', mark: 'பதிவு', at: 'நேரம்', flags: 'எச்சரிக்கை',
    in: 'உள்ளே', out: 'வெளியே',
    in_without_out: 'உள்ளே பதிவு உண்டு, வெளியே இல்லை — வெளியேறும் பதிவு மறந்துபோனது',
    out_without_in: 'வெளியே பதிவு உண்டு, இணைக்க உள்ளே பதிவு இல்லை',
    repeats_the_last_mark: 'ஒரே பதிவு தொடர்ந்து இருமுறை',
    flaggedOnArrival: 'வந்தபோது எச்சரிக்கப்பட்டது:',
    nobody: 'இந்தத் திரையில் யாரும் உள்நுழையவில்லை.', cannotRead: 'உங்கள் பணி பில் கண்டறிதல்களையோ வருகை எச்சரிக்கைகளையோ பார்க்க முடியாது.',
    cannotSales: 'உங்கள் பணி பில் கண்டறிதல்களைப் பார்க்க முடியாது.', cannotAttendance: 'உங்கள் பணி வருகை எச்சரிக்கைகளைப் பார்க்க முடியாது.',
    needDay: 'கடை நாளைத் தேர்ந்தெடுங்கள்.',
    refused: 'தலைமை அலுவலகம் மறுத்தது:', unreachable: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை — எதுவும் படிக்கப்படவில்லை.', reading: 'தலைமை அலுவலகத்திலிருந்து படிக்கிறது…',
    byKind: 'வகை வாரியாக', kindH: 'எந்த வகைக் கண்டறிதல்', findingsN: 'கண்டறிதல்கள்', findingOne: 'கண்டறிதல்', severity: 'தீவிரம்',
    whatHappened: 'தலைமை அலுவலகம் கண்டறிந்தது', whatToDo: 'செய்ய வேண்டியது', openProduct: 'பொருளைத் திற', jumpTo: 'செல்',
    kindUnknown: 'இந்தப் பக்கம் இன்னும் பெயரிடாத வகை — தலைமை அலுவலகக் குறியீடு கீழே குறிப்புக்காகக் காட்டப்படுகிறது.',
    headOfficeEnglish: 'ஒவ்வொரு வரியிலும் தலைமை அலுவலகத்தின் சொந்த வாக்கியம் ஆங்கிலத்தில் உள்ளது — தேவைப்பட்டால் திறந்து பாருங்கள்.',
    kindNotNamed: 'இந்தப் பக்கம் இன்னும் பெயரிடாத கண்டறிதல்', codeRef: 'தலைமை அலுவலகக் குறியீடு:', headOfficeSentence: 'தலைமை அலுவலகத்தின் சொந்த வாக்கியம் (ஆங்கிலத்தில்)',
    salesEmptyDetail: 'இந்தக் கடையின் ஒவ்வொரு பில்லையும் தலைமை அலுவலகம் சரிபார்த்தது; முக்கியமான அல்லது கவனிக்க வேண்டிய கண்டறிதல் எதுவும் இல்லை. தகவல் குறிப்புகள் மேலே எண்ணப்பட்டுள்ளன.',
    attEmptyDetail: 'இந்த நாளின் ஒவ்வொரு பதிவும் இணைகிறது. ஒரு பணி இன்னும் நடந்தால், அது முடியும் வரை அதன் "உள்ளே" பதிவு எச்சரிக்கப்படாது.',
    notReadYet: 'இன்னும் படிக்கப்படவில்லை', notReadDetail: 'தலைமை அலுவலகம் பதிலளிக்கவில்லை, எனவே இங்கே எதுவும் தெரியவில்லை.',
    groupCritical: 'முக்கியமான கண்டறிதலுடன்', groupMaterial: 'கவனிக்க வேண்டியவை மட்டும்',
  },
} as const;

export const findingsWords = (lang: Lang, key: string): string =>
  (FINDINGS_COPY[lang] as Record<string, string>)[key] ?? (FINDINGS_COPY.en as Record<string, string>)[key] ?? key;

/** The three ways head office says a mark does not pair up (services/finance/src/attendance-pairing.ts). */
export const ATTENDANCE_FLAGS = ['in_without_out', 'out_without_in', 'repeats_the_last_mark'] as const;
export type AttendanceFlag = (typeof ATTENDANCE_FLAGS)[number];

/** A flag in the reader's language; a flag this page does not know is shown as head office named it. */
export const flagWords = (lang: Lang, flag: string): string =>
  (ATTENDANCE_FLAGS as readonly string[]).includes(flag) ? findingsWords(lang, flag) : flag;

/**
 * U5 (UI/UX gap audit, lane 3 HARD) · D-189 (outside audit, 11 Dec 2026): EVERY kind of finding head office raises on a bill
 * (the `SaleExceptionKind` union in services/pos/src/sale-intake.ts — the sale intake's checks, the till vouchers and the
 * resend check — plus the quotation approvals' kinds), each named in plain words in both languages (`en`, `ta`) and with
 * what to do in both (`todoEn`, `todoTa`). A kind's NAME and its "what to do" are the product's words (OB-699); head office's
 * own sentence about the bill stays as it wrote it (English), one press away on the Tamil screen. A kind this list does not
 * know yet is named "a finding this page does not name yet", with head office's code beside it as a small reference —
 * never as the headline, never hidden. tests/unit/d189-every-finding-kind-has-plain-words.test.ts holds the list to the union.
 */
export const FINDING_KIND_WORDS = {
  product_not_in_catalogue: {
    en: 'Sold an item head office does not have', ta: 'தலைமை அலுவலகப் பட்டியலில் இல்லாத பொருள் விற்கப்பட்டது',
    todoEn: 'Find out whether the item was added at the till or lost from head office\'s list, before the stock figure is trusted.',
    todoTa: 'அந்தப் பொருள் கல்லாவில் சேர்க்கப்பட்டதா, அல்லது தலைமை அலுவலகப் பட்டியலிலிருந்து விடுபட்டதா என்று கண்டறியுங்கள்; அதுவரை சரக்கு எண்ணிக்கையை நம்ப வேண்டாம்.',
  },
  price_differs_from_catalogue: {
    en: 'Price differs from the catalogue', ta: 'பட்டியல் விலையிலிருந்து வேறுபட்ட விலை',
    todoEn: 'Check the bill\'s price against the price list and the till that rang it.',
    todoTa: 'பில்லின் விலையை விலைப் பட்டியலுடனும், அதை அடித்த கல்லாவுடனும் சரிபாருங்கள்.',
  },
  sold_a_recalled_product: {
    en: 'A recalled product was sold', ta: 'திரும்பப் பெறப்பட்ட பொருள் விற்கப்பட்டது',
    todoEn: 'Act today: find the customer from the bill if you can, follow the recall steps, and check every till has the latest product list.',
    todoTa: 'இன்றே செயல்படுங்கள்: முடிந்தால் பில்லிலிருந்து வாடிக்கையாளரைக் கண்டறிந்து, திரும்பப் பெறும் வழிமுறையைப் பின்பற்றுங்கள்; ஒவ்வொரு கல்லாவிலும் புதிய பொருள் பட்டியல் உள்ளதா என்று சரிபாருங்கள்.',
  },
  sold_above_mrp: {
    en: 'Sold above the MRP', ta: 'MRP-க்கு மேல் விற்பனை',
    todoEn: 'Act today: charging above MRP is against the law. Refund the difference, keep the receipt, and find how the price reached the till.',
    todoTa: 'இன்றே செயல்படுங்கள்: MRP-க்கு மேல் வசூலிப்பது சட்டப்படி தவறு. வேறுபாட்டைத் திருப்பிக் கொடுத்து, ரசீதை வைத்து, அந்த விலை கல்லாவுக்கு எப்படி வந்தது என்று கண்டறியுங்கள்.',
  },
  batch_tracked_sold_without_batch: {
    en: 'Sold with no batch noted', ta: 'தொகுதி குறிக்கப்படாமல் விற்பனை',
    todoEn: 'This unit cannot be traced in a recall. Check that the till asks for the batch of this item.',
    todoTa: 'திரும்பப் பெறும்போது இந்தப் பொருளைக் கண்டறிய முடியாது. இந்தப் பொருளுக்குக் கல்லா தொகுதியைக் கேட்கிறதா என்று சரிபாருங்கள்.',
  },
  sold_expired_batch: {
    en: 'Expired stock was sold', ta: 'காலாவதியான சரக்கு விற்கப்பட்டது',
    todoEn: 'Act today: find the customer from the bill if you can, take the batch off the shelf, and find why the till did not stop it.',
    todoTa: 'இன்றே செயல்படுங்கள்: முடிந்தால் பில்லிலிருந்து வாடிக்கையாளரைக் கண்டறிந்து, அந்தத் தொகுதியை அலமாரியிலிருந்து எடுத்து, கல்லா ஏன் தடுக்கவில்லை என்று கண்டறியுங்கள்.',
  },
  perishable_sold_without_date_check: {
    en: 'A short-life item sold with no date check', ta: 'தேதி பார்க்காமல் விரைவில் கெடும் பொருள் விற்பனை',
    todoEn: 'Check the shelf for out-of-date packs of this item, and find why the till did not ask for the date.',
    todoTa: 'இந்தப் பொருளின் காலாவதியான பொதிகள் அலமாரியில் உள்ளனவா என்று பாருங்கள்; கல்லா ஏன் தேதியைக் கேட்கவில்லை என்று கண்டறியுங்கள்.',
  },
  cess_not_on_the_line: {
    en: 'Cess missing on the bill line', ta: 'பில் வரியில் செஸ் இல்லை',
    todoEn: 'The GST return would show too little cess. Check that the till has the latest price list; the accountant corrects the return.',
    todoTa: 'GST கணக்கில் செஸ் குறைவாகக் காட்டப்படும். கல்லாவில் புதிய விலைப் பட்டியல் உள்ளதா என்று சரிபாருங்கள்; கணக்காளர் கணக்கைத் திருத்துவார்.',
  },
  age_restricted_sold_without_check: {
    en: 'Age-limited item sold with no age check', ta: 'வயது சரிபார்க்காமல் வயது வரம்புள்ள பொருள் விற்பனை',
    todoEn: 'Act today: ask the cashier on that bill, and find why the till did not ask for the age check.',
    todoTa: 'இன்றே செயல்படுங்கள்: அந்தப் பில்லின் காசாளரிடம் கேளுங்கள்; கல்லா ஏன் வயதுச் சரிபார்ப்பைக் கேட்கவில்லை என்று கண்டறியுங்கள்.',
  },
  unlawful_plastic_sold: {
    en: 'A banned plastic item was sold', ta: 'தடை செய்யப்பட்ட பிளாஸ்டிக் பொருள் விற்கப்பட்டது',
    todoEn: 'Act today: take the item off sale, keep the receipt, and find why the till did not stop it.',
    todoTa: 'இன்றே செயல்படுங்கள்: அந்தப் பொருளை விற்பனையிலிருந்து எடுத்து, ரசீதை வைத்து, கல்லா ஏன் தடுக்கவில்லை என்று கண்டறியுங்கள்.',
  },
  tobacco_sold_below_pack: {
    en: 'Loose cigarettes were sold', ta: 'உதிரி சிகரெட்டுகள் விற்கப்பட்டன',
    todoEn: 'Act today: the law forbids it. Ask the cashier on that bill, and find why the till did not stop it.',
    todoTa: 'இன்றே செயல்படுங்கள்: இது சட்டப்படி தடை. அந்தப் பில்லின் காசாளரிடம் கேட்டு, கல்லா ஏன் தடுக்கவில்லை என்று கண்டறியுங்கள்.',
  },
  liquor_sold: {
    en: 'Liquor was sold', ta: 'மதுபானம் விற்கப்பட்டது',
    todoEn: 'Act today: only TASMAC may sell liquor in Tamil Nadu. Take it off sale, keep the receipt, and find why the till did not stop it.',
    todoTa: 'இன்றே செயல்படுங்கள்: தமிழ்நாட்டில் TASMAC மட்டுமே மதுபானம் விற்கலாம். அதை விற்பனையிலிருந்து எடுத்து, ரசீதை வைத்து, கல்லா ஏன் தடுக்கவில்லை என்று கண்டறியுங்கள்.',
  },
  medicine_sold: {
    en: 'A medicine was sold', ta: 'மருந்து விற்கப்பட்டது',
    todoEn: 'Act today: the shop holds no drug licence. Take it off sale, keep the receipt, and find why the till did not stop it.',
    todoTa: 'இன்றே செயல்படுங்கள்: கடைக்கு மருந்து உரிமம் இல்லை. அதை விற்பனையிலிருந்து எடுத்து, ரசீதை வைத்து, கல்லா ஏன் தடுக்கவில்லை என்று கண்டறியுங்கள்.',
  },
  gold_sold_without_huid: {
    en: 'Gold sold with no hallmark number', ta: 'ஹால்மார்க் எண் இல்லாமல் தங்கம் விற்பனை',
    todoEn: 'Act today: record the hallmark number (HUID) on the product, give the customer a bill that shows it, and find why the till did not stop the sale.',
    todoTa: 'இன்றே செயல்படுங்கள்: பொருளில் ஹால்மார்க் எண்ணை (HUID) பதிந்து, அதைக் காட்டும் பில்லை வாடிக்கையாளருக்குக் கொடுத்து, கல்லா ஏன் தடுக்கவில்லை என்று கண்டறியுங்கள்.',
  },
  gold_huid_sold_twice: {
    en: 'One hallmarked piece sold twice', ta: 'ஒரே ஹால்மார்க் நகை இருமுறை விற்பனை',
    todoEn: 'Act today: check both bills and the piece itself. Do not sell that hallmark number again until it is settled.',
    todoTa: 'இன்றே செயல்படுங்கள்: இரண்டு பில்களையும் நகையையும் சரிபாருங்கள். தீரும் வரை அந்த ஹால்மார்க் எண்ணை மீண்டும் விற்காதீர்கள்.',
  },
  weighed_on_unverified_scale: {
    en: 'Weighed on a scale with no valid stamp', ta: 'செல்லுபடியான முத்திரை இல்லாத தராசில் எடை',
    todoEn: 'Stop weighing on that scale, book its re-verification, and find why the till did not stop the sale.',
    todoTa: 'அந்தத் தராசில் எடை போடுவதை நிறுத்தி, மறுசரிபார்ப்புக்குப் பதிவு செய்து, கல்லா ஏன் தடுக்கவில்லை என்று கண்டறியுங்கள்.',
  },
  unit_differs_from_catalogue: {
    en: 'Sold in a different unit from the catalogue', ta: 'பட்டியலில் உள்ள அலகிலிருந்து வேறு அலகில் விற்பனை',
    todoEn: 'Check which till sent it and that it has the latest product list: the quantity and the price may be on the wrong unit.',
    todoTa: 'எந்தக் கல்லா அனுப்பியது, அதில் புதிய பொருள் பட்டியல் உள்ளதா என்று சரிபாருங்கள்: அளவும் விலையும் தவறான அலகில் இருக்கலாம்.',
  },
  card_data_in_tender: {
    en: 'Card details were sent with a bill', ta: 'பில்லுடன் அட்டை விவரங்கள் அனுப்பப்பட்டன',
    todoEn: 'Act today: nothing card-like was kept. Find which till or card machine link sent it and stop it — card details must never leave the card machine.',
    todoTa: 'இன்றே செயல்படுங்கள்: அட்டை விவரம் எதுவும் வைக்கப்படவில்லை. எந்தக் கல்லா அல்லது அட்டை இயந்திர இணைப்பு அனுப்பியது என்று கண்டறிந்து நிறுத்துங்கள் — அட்டை விவரங்கள் அட்டை இயந்திரத்தை விட்டு ஒருபோதும் வெளியேறக் கூடாது.',
  },
  weighed_line_charged_above_weight_times_price: {
    en: 'Charged more than weight times price', ta: 'எடை × விலையை விட அதிகம் வசூல்',
    todoEn: 'Refund the difference if the customer asks, and find which till rounds against the customer.',
    todoTa: 'வாடிக்கையாளர் கேட்டால் வேறுபாட்டைத் திருப்பிக் கொடுங்கள்; எந்தக் கல்லா வாடிக்கையாளருக்கு எதிராக முழுமையாக்குகிறது என்று கண்டறியுங்கள்.',
  },
  tender_does_not_sum_to_total: {
    en: 'Payments do not add up to the bill total', ta: 'செலுத்தியவை பில் மொத்தத்துக்குச் சமமாக இல்லை',
    todoEn: 'This till\'s day will not balance by that amount. Check the shift close before the cash is banked.',
    todoTa: 'இந்தக் கல்லாவின் நாள் அந்தத் தொகையால் சரியாகாது. பணத்தை வங்கியில் செலுத்தும் முன் ஷிப்ட் முடிவைச் சரிபாருங்கள்.',
  },
  sold_on_a_stale_pack: {
    en: 'Till priced from an old product list', ta: 'பழைய பொருள் பட்டியலிலிருந்து கல்லா விலையிட்டது',
    todoEn: 'The till keeps selling at old prices. Check why its updates are not arriving.',
    todoTa: 'கல்லா பழைய விலைகளில் விற்றுக்கொண்டிருக்கிறது. அதன் புதுப்பிப்புகள் ஏன் வரவில்லை என்று சரிபாருங்கள்.',
  },
  barcode_changed_since_the_tills_pack: {
    en: 'Barcode moved since the till\'s product list', ta: 'கல்லாவின் பட்டியலுக்குப் பின் பார்கோடு மாறியது',
    todoEn: 'The bill stands as charged. Check which item really left the shelf, and that the till takes the latest product list.',
    todoTa: 'வசூலித்தபடியே பில் நிலைக்கும். உண்மையில் எந்தப் பொருள் அலமாரியிலிருந்து சென்றது என்றும், கல்லா புதிய பொருள் பட்டியலைப் பெறுகிறதா என்றும் சரிபாருங்கள்.',
  },
  receipt_number_reused: {
    en: 'A receipt number used twice', ta: 'ஒரே ரசீது எண் இருமுறை',
    todoEn: 'Both bills stand. Check the till\'s bill numbers; a return may be matched to the wrong bill until it is settled.',
    todoTa: 'இரண்டு பில்களும் நிலைக்கும். கல்லாவின் பில் எண்களைச் சரிபாருங்கள்; தீரும் வரை ஒரு திருப்பம் தவறான பில்லுடன் பொருந்தலாம்.',
  },
  receipt_numbered_without_issued_prefix: {
    en: 'Bill numbered without the till\'s own prefix', ta: 'கல்லாவின் சொந்த முன்னொட்டு இல்லாமல் பில் எண்',
    todoEn: 'Give this till its bill-number prefix in Store setup. Its bills stay unique meanwhile.',
    todoTa: 'கடை அமைப்பில் இந்தக் கல்லாவுக்கு அதன் பில் எண் முன்னொட்டைக் கொடுங்கள். அதுவரை அதன் பில்கள் தனித்தே இருக்கும்.',
  },
  committed_in_the_future: {
    en: 'Bill time is ahead of the clock', ta: 'பில் நேரம் கடிகாரத்தை விட முன்னால் உள்ளது',
    todoEn: 'That till\'s clock is wrong. Its bills land on the wrong day until it is fixed.',
    todoTa: 'அந்தக் கல்லாவின் கடிகாரம் தவறு. சரிசெய்யும் வரை அதன் பில்கள் தவறான நாளில் சேரும்.',
  },
  lines_do_not_sum_to_total: {
    en: 'Bill lines do not add up to the total', ta: 'பில் வரிகள் மொத்தத்துக்குச் சமமாக இல்லை',
    todoEn: 'The customer\'s receipt does not add up. Keep it for the day-end review.',
    todoTa: 'வாடிக்கையாளரின் ரசீது சரியாகக் கூடவில்லை. நாள் முடிவு மறுஆய்வுக்கு வைத்திருங்கள்.',
  },
  line_charged_below_zero: {
    en: 'A bill line below zero', ta: 'பூஜ்ஜியத்துக்குக் கீழே ஒரு பில் வரி',
    todoEn: 'This bill cannot be filed for GST as it stands. Find which till sent it; the accountant corrects its GST record.',
    todoTa: 'இந்தப் பில்லை இப்படியே GST-க்குத் தாக்கல் செய்ய முடியாது. எந்தக் கல்லா அனுப்பியது என்று கண்டறியுங்கள்; கணக்காளர் அதன் GST பதிவைத் திருத்துவார்.',
  },
  sale_names_no_cashier: {
    en: 'Bill names no cashier', ta: 'பில்லில் காசாளர் பெயர் இல்லை',
    todoEn: 'Find which till sent it and who was on it. A till must be signed in before it takes payment.',
    todoTa: 'எந்தக் கல்லா அனுப்பியது, அதில் யார் இருந்தார் என்று கண்டறியுங்கள். பணம் பெறும் முன் கல்லாவில் உள்நுழைந்திருக்க வேண்டும்.',
  },
  cashier_unknown: {
    en: 'Cashier not known to head office', ta: 'தலைமை அலுவலகத்துக்குத் தெரியாத காசாளர்',
    todoEn: 'Check who was on the till. A bill under an unknown name cannot be put on anyone.',
    todoTa: 'கல்லாவில் யார் இருந்தார் என்று சரிபாருங்கள். தெரியாத பெயரில் உள்ள பில்லை யாருக்கும் பொறுப்பாக்க முடியாது.',
  },
  cashier_lacks_authority: {
    en: 'Cashier not allowed to ring bills', ta: 'பில் போட அனுமதி இல்லாத காசாளர்',
    todoEn: 'Check who was on the till and why they were signed in.',
    todoTa: 'கல்லாவில் யார் இருந்தார், ஏன் உள்நுழைந்தார் என்று சரிபாருங்கள்.',
  },
  cashier_not_verified_at_store: {
    en: 'Not confirmed as signed in at a till', ta: 'கல்லாவில் உள்நுழைந்தவர் என உறுதிசெய்யப்படவில்லை',
    todoEn: 'Check which store computer sent the bill — an old one needs updating — or whether it was sent from somewhere other than a till.',
    todoTa: 'எந்தக் கடைக் கணினி பில்லை அனுப்பியது என்று சரிபாருங்கள் — பழையதென்றால் புதுப்பிக்க வேண்டும் — அல்லது கல்லா அல்லாத வேறு இடத்திலிருந்து அனுப்பப்பட்டதா என்று பாருங்கள்.',
  },
  cashier_seal_does_not_match: {
    en: 'Bill may have been changed after it was rung', ta: 'அடித்த பிறகு பில் மாற்றப்பட்டிருக்கலாம்',
    todoEn: 'Act today: compare it with the store computer\'s own record and the receipt before anything is paid out or corrected.',
    todoTa: 'இன்றே செயல்படுங்கள்: எதையும் திருப்பிக் கொடுக்கும் அல்லது திருத்தும் முன், கடைக் கணினியின் சொந்தப் பதிவுடனும் ரசீதுடனும் ஒப்பிடுங்கள்.',
  },
  sale_names_no_lane: {
    en: 'Bill names no till', ta: 'பில்லில் கல்லா பெயர் இல்லை',
    todoEn: 'The till was never told which lane it is. Set its lane on that store computer.',
    todoTa: 'அது எந்த வரிசை என்று கல்லாவுக்குச் சொல்லப்படவில்லை. அந்தக் கடைக் கணினியில் அதன் வரிசையை அமையுங்கள்.',
  },
  sale_names_no_trading_day: {
    en: 'Bill has no shop day', ta: 'பில்லுக்குக் கடை நாள் இல்லை',
    todoEn: 'It cannot go into a day\'s books. Check that store computer\'s day cut-off and clock.',
    todoTa: 'அதை எந்த நாளின் கணக்கிலும் சேர்க்க முடியாது. அந்தக் கடைக் கணினியின் நாள் முடிவு நேரத்தையும் கடிகாரத்தையும் சரிபாருங்கள்.',
  },
  loyalty_value_spent_twice: {
    en: 'Loyalty value spent twice', ta: 'விசுவாச மதிப்பு இருமுறை செலவிடப்பட்டது',
    todoEn: 'The customer has the goods. Decide whether to recover it from the member or write it off.',
    todoTa: 'வாடிக்கையாளரிடம் பொருட்கள் உள்ளன. உறுப்பினரிடமிருந்து திரும்பப் பெறுவதா, தள்ளுபடி செய்வதா என்று முடிவு செய்யுங்கள்.',
  },
  loyalty_on_a_bill_not_banked: {
    en: 'Loyalty on a bill head office has not banked', ta: 'தலைமை அலுவலகத்தில் பதிவாகாத பில்லில் விசுவாசப் புள்ளிகள்',
    todoEn: 'When this bill is banked by hand, settle its loyalty with it for the member named.',
    todoTa: 'இந்தப் பில் கையால் பதியப்படும்போது, பெயரிடப்பட்ட உறுப்பினருக்கு அதன் விசுவாசப் புள்ளிகளையும் சேர்த்துத் தீர்த்து வையுங்கள்.',
  },
  coupon_used_beyond_its_limit: {
    en: 'Coupon used more times than allowed', ta: 'அனுமதித்ததை விட அதிக முறை கூப்பன் பயன்பாடு',
    todoEn: 'The customer has the goods and the discount. Decide whether to absorb it, and check why the coupon was used again.',
    todoTa: 'வாடிக்கையாளரிடம் பொருட்களும் தள்ளுபடியும் உள்ளன. அதை ஏற்பதா என்று முடிவு செய்து, கூப்பன் ஏன் மீண்டும் பயன்பட்டது என்று சரிபாருங்கள்.',
  },
  coupon_not_valid_when_used: {
    en: 'Coupon not valid when used', ta: 'பயன்படுத்தியபோது செல்லாத கூப்பன்',
    todoEn: 'The customer has the goods and the discount. Check the till that rang it.',
    todoTa: 'வாடிக்கையாளரிடம் பொருட்களும் தள்ளுபடியும் உள்ளன. அதை அடித்த கல்லாவைச் சரிபாருங்கள்.',
  },
  gift_card_overspent: {
    en: 'Gift card spent beyond its balance', ta: 'இருப்பை மீறிப் பரிசு அட்டை செலவு',
    todoEn: 'Both payments are kept. Decide whether to recover the difference from the card holder or write it off.',
    todoTa: 'இரண்டு செலுத்தல்களும் வைக்கப்பட்டுள்ளன. வேறுபாட்டை அட்டைதாரரிடமிருந்து திரும்பப் பெறுவதா, தள்ளுபடி செய்வதா என்று முடிவு செய்யுங்கள்.',
  },
  gift_card_not_valid_when_spent: {
    en: 'Gift card not valid when spent', ta: 'செலவிட்டபோது செல்லாத பரிசு அட்டை',
    todoEn: 'The payment is kept. Find the card, and check why the till took it.',
    todoTa: 'செலுத்தல் வைக்கப்பட்டுள்ளது. அட்டையைக் கண்டறிந்து, கல்லா ஏன் அதை ஏற்றது என்று சரிபாருங்கள்.',
  },
  gift_card_sold_twice: {
    en: 'One gift card code sold twice', ta: 'ஒரே பரிசு அட்டை எண் இருமுறை விற்பனை',
    todoEn: 'Check both bills and both cards before either card is spent.',
    todoTa: 'எந்த அட்டையும் செலவிடப்படும் முன் இரண்டு பில்களையும் இரண்டு அட்டைகளையும் சரிபாருங்கள்.',
  },
  price_cut_below_floor: {
    en: 'Price cut below the floor price', ta: 'அடிப்படை விலைக்குக் கீழே விலைக் குறைப்பு',
    todoEn: 'The sale stands. Ask the manager who approved it, and why the till allowed it.',
    todoTa: 'விற்பனை நிலைக்கும். அனுமதித்த மேலாளரிடம் கேளுங்கள்; கல்லா ஏன் அனுமதித்தது என்று சரிபாருங்கள்.',
  },
  price_cut_above_approver_limit: {
    en: 'Price cut above the approver\'s limit', ta: 'அனுமதிப்பவரின் வரம்பைத் தாண்டிய விலைக் குறைப்பு',
    todoEn: 'The sale stands. Ask the manager who approved it.',
    todoTa: 'விற்பனை நிலைக்கும். அனுமதித்த மேலாளரிடம் கேளுங்கள்.',
  },
  price_cut_without_floor_not_by_owner: {
    en: 'Price cut with no floor price set, not by the owner', ta: 'அடிப்படை விலை இல்லாமல், உரிமையாளர் அல்லாதவரின் விலைக் குறைப்பு',
    todoEn: 'Only the owner may approve a cut on such an item. Ask who approved it.',
    todoTa: 'இத்தகைய பொருளுக்கு விலைக் குறைப்பை உரிமையாளர் மட்டுமே அனுமதிக்கலாம். யார் அனுமதித்தார் என்று கேளுங்கள்.',
  },
  sold_on_an_unsupported_app_version: {
    en: 'Sold on a till version no longer supported', ta: 'ஆதரவில்லாத கல்லா பதிப்பில் விற்பனை',
    todoEn: 'Update that till to a supported version.',
    todoTa: 'அந்தக் கல்லாவை ஆதரவுள்ள பதிப்புக்குப் புதுப்பியுங்கள்.',
  },
  quotation_below_floor: {
    en: 'A quotation below the floor price', ta: 'அடிப்படை விலைக்குக் கீழே ஒரு விலைப்புள்ளி',
    todoEn: 'Check who approved the quotation.', todoTa: 'விலைப்புள்ளியை யார் அனுமதித்தார் என்று சரிபாருங்கள்.',
  },
  quotation_below_floor_owner_quoted: {
    en: 'A quotation below the floor price, quoted by the owner', ta: 'உரிமையாளர் கொடுத்த, அடிப்படை விலைக்குக் கீழான விலைப்புள்ளி',
    todoEn: 'Check the accountant\'s approval of the quotation.', todoTa: 'விலைப்புள்ளிக்குக் கணக்காளரின் அனுமதியைச் சரிபாருங்கள்.',
  },
  quotation_floor_not_known: {
    en: 'A quotation with the floor price not known', ta: 'அடிப்படை விலை தெரியாத விலைப்புள்ளி',
    todoEn: 'Check the owner\'s approval of the quotation.', todoTa: 'விலைப்புள்ளிக்கு உரிமையாளரின் அனுமதியைச் சரிபாருங்கள்.',
  },
  quotation_floor_not_known_owner_quoted: {
    en: 'A quotation with the floor price not known, quoted by the owner', ta: 'உரிமையாளர் கொடுத்த, அடிப்படை விலை தெரியாத விலைப்புள்ளி',
    todoEn: 'Check the accountant\'s approval of the quotation.', todoTa: 'விலைப்புள்ளிக்குக் கணக்காளரின் அனுமதியைச் சரிபாருங்கள்.',
  },
  quotation_carries_floor_or_cost: {
    en: 'A quotation that carries a floor price or a cost', ta: 'அடிப்படை விலையையோ செலவையோ கொண்ட விலைப்புள்ளி',
    todoEn: 'Check that no buying cost reached the customer.', todoTa: 'வாங்கிய விலை எதுவும் வாடிக்கையாளருக்குச் செல்லவில்லை என்று சரிபாருங்கள்.',
  },
} as const;
export const FINDING_KINDS = Object.keys(FINDING_KIND_WORDS) as readonly (keyof typeof FINDING_KIND_WORDS)[];
export const knowsKind = (kind: string): kind is keyof typeof FINDING_KIND_WORDS => Object.prototype.hasOwnProperty.call(FINDING_KIND_WORDS, kind);
/** A kind's name in the reader's language; a kind this page does not know yet is "a finding this page does not name yet". */
export const kindWords = (lang: Lang, kind: string): string => (knowsKind(kind) ? FINDING_KIND_WORDS[kind][lang] : findingsWords(lang, 'kindNotNamed'));
/** What to do about a kind, in the reader's language (the product's words); null for a kind this page does not know yet. */
export const kindTodo = (lang: Lang, kind: string): string | null => (knowsKind(kind) ? FINDING_KIND_WORDS[kind][lang === 'ta' ? 'todoTa' : 'todoEn'] : null);

/** One group of findings of the same kind, counted; `worst` is the worst severity in it. */
export interface FindingGroup {
  readonly kind: string; readonly count: number; readonly critical: number; readonly material: number;
  readonly worst: 'critical' | 'material'; readonly findings: readonly BillFinding[];
}
/**
 * The findings grouped by kind: the kind with the most critical findings first, then the larger group, then by the
 * kind's name; inside a group the critical findings first, then by bill. Counts come with each group (P-03: the page says
 * how many of what, never a wall of identical cards).
 */
export function groupFindings(findings: readonly BillFinding[]): readonly FindingGroup[] {
  const by = new Map<string, BillFinding[]>();
  for (const f of findings) { const list = by.get(f.kind) ?? []; list.push(f); by.set(f.kind, list); }
  const rank = (s: 'critical' | 'material'): number => (s === 'critical' ? 0 : 1);
  return [...by.entries()].map(([kind, list]) => {
    const sorted = [...list].sort((a, b) => rank(a.severity) - rank(b.severity) || a.saleId.localeCompare(b.saleId));
    const critical = sorted.filter((f) => f.severity === 'critical').length;
    return { kind, count: sorted.length, critical, material: sorted.length - critical, worst: critical > 0 ? 'critical' as const : 'material' as const, findings: sorted };
  }).sort((a, b) => b.critical - a.critical || b.count - a.count || a.kind.localeCompare(b.kind));
}

/** One finding, as head office raised it. `detail` and `ownerAction` are head office's own sentences. */
export interface BillFinding {
  readonly severity: 'critical' | 'material';
  readonly kind: string;
  readonly saleId: string;
  readonly productId?: string;
  readonly differenceMinor?: number;
  readonly detail: string;
  readonly ownerAction: string;
}
export interface BillFindings { readonly critical: number; readonly material: number; readonly informational: number; readonly findings: readonly BillFinding[] }

export interface FlaggedMark {
  readonly markId: string; readonly employeeId: string; readonly name: string;
  readonly kind: 'in' | 'out'; readonly at: string; readonly flags: readonly string[]; readonly flaggedOnArrival: readonly string[];
}
export interface AttendanceFlags { readonly date: string; readonly marksRead: number; readonly flagged: readonly FlaggedMark[] }

type Why = 'nobody' | 'cannotRead' | 'cannotSales' | 'cannotAttendance' | 'needDay';
type Done<T> = Promise<Outcome<T, Why>>;

export interface FindingsSession {
  readonly may: { readonly named: boolean; readonly sales: boolean; readonly attendance: boolean };
  /** The shop's own today (never the device's UTC date). */
  today(): string;
  /** Every open critical and material bill finding, critical first; informational ones as a count. */
  bills(): Done<BillFindings>;
  /** The marks of one shop day that do not pair up, with the person's name from the roster. */
  attendance(date: string): Done<AttendanceFlags>;
}

export const findingsOutcomeWords = (lang: Lang, out: Outcome<unknown>): string => outcomeIn((k) => findingsWords(lang, k), out);

const isDay = (v: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(v);
const isStr = (v: unknown): v is string => typeof v === 'string';

/** One raw finding as head office sends it, kept only when it is readable. */
function readFinding(raw: unknown, severity: 'critical' | 'material'): BillFinding | undefined {
  if (raw === null || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!isStr(r['saleId']) || !isStr(r['detail'])) return undefined;
  return {
    severity, kind: isStr(r['kind']) ? r['kind'] : 'finding', saleId: r['saleId'], detail: r['detail'],
    ownerAction: isStr(r['ownerAction']) ? r['ownerAction'] : '',
    ...(isStr(r['productId']) ? { productId: r['productId'] } : {}),
    ...(typeof r['differenceMinor'] === 'number' && Number.isFinite(r['differenceMinor']) ? { differenceMinor: r['differenceMinor'] } : {}),
  };
}

export function createFindingsSession(input: {
  readonly viewer: { readonly userId?: string; readonly permissions: readonly string[] } | undefined;
  readonly fetch?: typeof globalThis.fetch; readonly now?: () => string;
  /**
   * OB-612: the store this page asks for — on the store PC, the box's own store (from its signed pack). Head office narrows
   * to what the person may see and refuses a store they may not, by name. Absent: head office answers with their scope.
   */
  readonly storeId?: string;
}): FindingsSession {
  const named = input.viewer?.userId !== undefined;
  const held = new Set(input.viewer?.permissions ?? []);
  const may = { named, sales: named && held.has('pos.exception.read'), attendance: named && held.has('workforce.roster.read') };
  const call = makeCaller({ keyPrefix: 'findings', ...(input.fetch === undefined ? {} : { fetch: input.fetch }) });
  const now = input.now ?? (() => new Date().toISOString());
  const gate = (need: 'sales' | 'attendance'): { result: 'invalid'; why: Why } | undefined =>
    !named ? { result: 'invalid', why: 'nobody' } : !may[need] ? { result: 'invalid', why: need === 'sales' ? 'cannotSales' : 'cannotAttendance' } : undefined;
  return {
    may,
    today: () => shopDateIn(now(), servedShopZone()),
    bills: async () => {
      const no = gate('sales'); if (no !== undefined) return no;
      const store = input.storeId?.trim() ?? '';
      const out = await call<{ critical?: unknown[]; material?: unknown[]; informational?: unknown }>('GET', store === '' ? '/v1/sales/exceptions' : `/v1/sales/exceptions?branchId=${encodeURIComponent(store)}`);
      if (out.result !== 'ok') return out;
      const read = (list: unknown, severity: 'critical' | 'material'): BillFinding[] =>
        (Array.isArray(list) ? list : []).map((r) => readFinding(r, severity)).filter((f): f is BillFinding => f !== undefined);
      const critical = read(out.value.critical, 'critical');
      const material = read(out.value.material, 'material');
      const informational = typeof out.value.informational === 'number' ? out.value.informational : 0;
      return { result: 'ok', value: { critical: critical.length, material: material.length, informational, findings: [...critical, ...material] } };
    },
    attendance: async (date) => {
      const no = gate('attendance'); if (no !== undefined) return no;
      if (!isDay(date)) return { result: 'invalid', why: 'needDay' };
      const [marks, roster] = await Promise.all([
        call<{ marks?: unknown[] }>('GET', `/v1/hr/workforce/attendance-marks?date=${encodeURIComponent(date)}`),
        call<{ employees?: { employeeId?: unknown; name?: unknown }[] }>('GET', '/v1/hr/workforce/roster'),
      ]);
      if (marks.result !== 'ok') return marks;
      // The roster only puts a name to an id; without it the id is shown, never a guess.
      const names = new Map<string, string>();
      if (roster.result === 'ok' && Array.isArray(roster.value.employees)) {
        for (const e of roster.value.employees) if (isStr(e.employeeId) && isStr(e.name)) names.set(e.employeeId, e.name);
      }
      const all = Array.isArray(marks.value.marks) ? marks.value.marks : [];
      const flagged: FlaggedMark[] = [];
      for (const raw of all) {
        if (raw === null || typeof raw !== 'object') continue;
        const m = raw as Record<string, unknown>;
        const flags = Array.isArray(m['exceptions']) ? (m['exceptions'] as unknown[]).filter(isStr) : [];
        if (flags.length === 0 || !isStr(m['markId']) || !isStr(m['employeeId']) || !isStr(m['at']) || (m['kind'] !== 'in' && m['kind'] !== 'out')) continue;
        flagged.push({
          markId: m['markId'], employeeId: m['employeeId'], name: names.get(m['employeeId']) ?? m['employeeId'], kind: m['kind'], at: m['at'], flags,
          flaggedOnArrival: Array.isArray(m['flaggedOnArrival']) ? (m['flaggedOnArrival'] as unknown[]).filter(isStr) : [],
        });
      }
      flagged.sort((a, b) => a.name.localeCompare(b.name) || a.at.localeCompare(b.at) || a.markId.localeCompare(b.markId));
      return { result: 'ok', value: { date, marksRead: all.length, flagged } };
    },
  };
}
