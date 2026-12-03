// C1 · D-171 · OB-947 (SP-3a · ADR-0019 · M33 · P-04 · P-07 · P-08 · hard rule #4) — the Devices page gives a handheld its
// one-time enrolment code.
//
// Before this, the code was issued by a technical step: somebody holding `platform.device.manage` called
// `POST /v1/platform/devices/:deviceId/enrolment` by hand. Now a person who already holds that word presses
// "Give an enrolment code" on the handheld's row, confirms on the shared confirm sheet, and sees the code ONCE with its expiry.
//
// The rules stay head office's, unchanged: who may (the route's own permission and branch scope), which devices (a registered,
// active handheld or phone — never a till, a printer, a blocked or a retired device), how long (the route's default, a day; the
// page never asks for longer), one-time use and "a new code replaces the old" (the store computer's enrolment). Head office
// keeps only the code's fingerprint (SHA-256) and the expiry, seals the issue on the audit trail without the code, and keeps no
// copy of the reply for a replay (the route's `shownOnce`). This file adds nothing to those rules; it only asks and words.
//
// The code is a secret (hard rule #4): it is held in the page's memory only while it is shown — never written to the browser's
// storage, the outbox, a log or the address — and it is gone when the page is left, reloaded, or "Done" is pressed. The ask is
// a direct call, never queued: a code that waited in an outbox would be shown to nobody, or to the wrong person later. With no
// internet the ask fails as a lost link and the page says no code was made (P-08). The sale path is untouched (hard rule #1).
//
// Pure apart from the one injected `fetch`; no DOM.

export const ENROLMENT_PERMISSION = 'platform.device.manage';
/** The device kinds head office issues a code for (services/platform/src/device-registry.ts ENROLLABLE_KINDS). */
export const ENROLLABLE_KINDS: readonly string[] = ['handheld', 'mobile'];
export const enrolmentPath = (deviceId: string): string => `/v1/platform/devices/${encodeURIComponent(deviceId)}/enrolment`;

/** Twenty letters and digits in four groups of five, from the readable alphabet (no I, O, 0, 1). */
const CODE_SHAPE = /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/;

export type EnrolmentIssue =
  | { readonly state: 'issued'; readonly deviceId: string; readonly code: string; readonly expiresAt: string }
  | { readonly state: 'unreachable' }
  | { readonly state: 'sign_in_needed' }
  | { readonly state: 'not_permitted' }
  | { readonly state: 'not_registered' }
  | { readonly state: 'not_active' }
  | { readonly state: 'kind_cannot_enrol' }
  | { readonly state: 'not_known' }
  | { readonly state: 'refused'; readonly status: number; readonly said: string | null };

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string' && v !== '';

/** May this person be offered the button on this row? The route re-checks everything; this only hides what it would refuse. */
export function offersEnrolmentCode(permissions: readonly string[] | undefined, row: { readonly kind: string; readonly status: string } | undefined): boolean {
  return (permissions ?? []).includes(ENROLMENT_PERMISSION) && row !== undefined && ENROLLABLE_KINDS.includes(row.kind) && row.status === 'registered';
}

/**
 * Ask head office for a new code for `deviceId`, as the person. No body: the route's own default validity (a day). A FRESH
 * idempotency key on every press — a press is a new code, never a replay (a replay would carry no code anyway).
 */
export async function issueEnrolmentCode(
  deviceId: string,
  fetchFn: typeof globalThis.fetch | undefined = (globalThis as { fetch?: typeof fetch }).fetch,
  newKey: () => string = () => `enrolment-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
): Promise<EnrolmentIssue> {
  if (fetchFn === undefined || deviceId.trim() === '') return { state: 'unreachable' };
  let res: Response;
  try {
    res = await fetchFn(enrolmentPath(deviceId.trim()), {
      method: 'POST', credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'idempotency-key': newKey() },
      body: '{}',
    });
  } catch {
    return { state: 'unreachable' };
  }
  let body: unknown;
  try { body = await res.json(); } catch { body = undefined; }
  if (res.status === 201 || res.status === 200) {
    if (!isObj(body) || !isStr(body['code']) || !CODE_SHAPE.test(body['code']) || !isStr(body['expiresAt']) || Number.isNaN(Date.parse(body['expiresAt']))) return { state: 'not_known' };
    return { state: 'issued', deviceId: isStr(body['deviceId']) ? body['deviceId'] : deviceId.trim(), code: body['code'], expiresAt: body['expiresAt'] };
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) return { state: 'unreachable' };
  const e = isObj(body) && isObj(body['error']) ? body['error'] : undefined;
  const code = isStr(e?.['code']) ? (e!['code'] as string) : null;
  const said = isStr(e?.['whatHappened']) ? (e!['whatHappened'] as string) : null;
  if (res.status === 401) return { state: 'sign_in_needed' };
  if (res.status === 403 && (code === null || code === 'forbidden' || code === 'permission_denied')) return { state: 'not_permitted' };
  if (res.status === 404 && code === 'device_not_registered') return { state: 'not_registered' };
  if (res.status === 409 && code === 'device_not_active') return { state: 'not_active' };
  if (res.status === 422 && code === 'device_kind_cannot_enrol') return { state: 'kind_cannot_enrol' };
  return { state: 'refused', status: res.status, said };
}

type Lang = 'en' | 'ta';
const WORDS = {
  en: {
    button: 'Give an enrolment code',
    confirmTitle: 'Give {label} a one-time enrolment code?',
    confirmDetail: 'Head office makes a new code for this handheld. It works once, for one day. Any earlier code for this handheld stops working. The code is shown on this page only once — have the handheld in your hand.',
    authority: 'Only a person who manages devices may do this. Head office records that you did it; the code itself is kept nowhere.',
    confirmLabel: 'Make the code',
    making: 'Making the code…',
    heading: 'Enrolment code for {label}',
    lead: 'Type this code on the handheld now: Enrol this handheld → its device id and this code. It is shown only this once: it is not kept anywhere, and leaving or reloading this page loses it. If it is lost, make a new one.',
    deviceId: 'Device id: {id}',
    worksUntil: 'Works once, until {when}.',
    hide: 'Done — hide the code',
    unreachable: 'Head office cannot be reached, so no code was made. Try again when the internet is back. Nothing was changed.',
    signIn: 'This computer has no head-office sign-in for you, so no code was made.',
    notPermitted: 'Head office does not let your role give enrolment codes. No code was made.',
    notRegistered: 'Head office does not know this device yet. Register it, press "Send now", then give its code. No code was made.',
    notActive: 'This device is blocked or retired, so it cannot be given a code. Bring it back first if that is meant. No code was made.',
    kindCannot: 'Only a handheld or a phone is enrolled; a till, a printer or a scale has no code. No code was made.',
    notKnown: 'Head office answered, but the code could not be read. Make a new one.',
    refused: 'Head office refused:',
  },
  ta: {
    button: 'பதிவுக் குறியீடு கொடு',
    confirmTitle: '{label}-க்கு ஒருமுறைப் பதிவுக் குறியீடு கொடுக்கவா?',
    confirmDetail: 'தலைமை அலுவலகம் இந்தக் கைக்கருவிக்குப் புதிய குறியீட்டை உருவாக்கும். அது ஒரு முறை மட்டும், ஒரு நாள் வரை வேலை செய்யும். இந்தக் கைக்கருவிக்கு முன்பு கொடுத்த குறியீடு இனி வேலை செய்யாது. குறியீடு இந்தப் பக்கத்தில் ஒருமுறை மட்டுமே காட்டப்படும் — கைக்கருவியைக் கையில் வைத்திருங்கள்.',
    authority: 'சாதனங்களை நிர்வகிப்பவர் மட்டுமே இதைச் செய்யலாம். நீங்கள் செய்ததைத் தலைமை அலுவலகம் பதிவு செய்யும்; குறியீடு எங்கும் வைக்கப்படாது.',
    confirmLabel: 'குறியீட்டை உருவாக்கு',
    making: 'குறியீடு உருவாக்கப்படுகிறது…',
    heading: '{label}-க்கான பதிவுக் குறியீடு',
    lead: 'இந்தக் குறியீட்டை இப்போதே கைக்கருவியில் தட்டச்சு செய்யுங்கள்: இந்தக் கைக்கருவியைப் பதிவு செய் → அதன் சாதன அடையாளம், இந்தக் குறியீடு. இது இந்த ஒருமுறை மட்டுமே காட்டப்படும்: எங்கும் வைக்கப்படவில்லை; இந்தப் பக்கத்தை விட்டு வெளியேறினால் அல்லது மீண்டும் ஏற்றினால் அது போய்விடும். தொலைந்தால், புதியதை உருவாக்குங்கள்.',
    deviceId: 'சாதன அடையாளம்: {id}',
    worksUntil: 'ஒரு முறை மட்டும், {when} வரை வேலை செய்யும்.',
    hide: 'முடிந்தது — குறியீட்டை மறை',
    unreachable: 'தலைமை அலுவலகத்தை அடைய முடியவில்லை, எனவே குறியீடு எதுவும் உருவாக்கப்படவில்லை. இணையம் திரும்பியதும் மீண்டும் முயலுங்கள். எதுவும் மாற்றப்படவில்லை.',
    signIn: 'இந்தக் கணினியில் உங்களுக்குத் தலைமை அலுவலக உள்நுழைவு இல்லை, எனவே குறியீடு உருவாக்கப்படவில்லை.',
    notPermitted: 'பதிவுக் குறியீடுகளைக் கொடுக்க உங்கள் பங்கிற்குத் தலைமை அலுவலகம் அனுமதிக்கவில்லை. குறியீடு உருவாக்கப்படவில்லை.',
    notRegistered: 'தலைமை அலுவலகத்திற்கு இந்தச் சாதனம் இன்னும் தெரியாது. பதிவு செய்து, "இப்போது அனுப்பு" அழுத்தி, பிறகு குறியீடு கொடுங்கள். குறியீடு உருவாக்கப்படவில்லை.',
    notActive: 'இந்தச் சாதனம் தடுக்கப்பட்டது அல்லது நீக்கப்பட்டது, எனவே குறியீடு கொடுக்க முடியாது. அதுதான் நோக்கமெனில் முதலில் திரும்பக் கொண்டு வாருங்கள். குறியீடு உருவாக்கப்படவில்லை.',
    kindCannot: 'கைக்கருவியும் கைபேசியும் மட்டுமே பதிவு செய்யப்படும்; கல்லா, அச்சுப்பொறி, தராசு ஆகியவற்றுக்குக் குறியீடு இல்லை. குறியீடு உருவாக்கப்படவில்லை.',
    notKnown: 'தலைமை அலுவலகம் பதிலளித்தது, ஆனால் குறியீட்டைப் படிக்க முடியவில்லை. புதியதை உருவாக்குங்கள்.',
    refused: 'தலைமை அலுவலகம் மறுத்தது:',
  },
} as const;
export const ENROLMENT_WORDS = WORDS;
export type EnrolmentWordKey = keyof typeof WORDS.en;

const fill = (s: string, values: Readonly<Record<string, string>>): string => s.replace(/\{(\w+)\}/g, (m, k: string) => values[k] ?? m);

/** One of the page's words, with `{label}`, `{id}` or `{when}` filled in. */
export function enrolmentWord(lang: Lang, key: EnrolmentWordKey, values: Readonly<Record<string, string>> = {}): string {
  return fill(WORDS[lang][key], values);
}

/** The expiry as the shop reads it: its own clock (India), its own language. */
export function enrolmentExpiry(lang: Lang, expiresAt: string): string {
  return new Intl.DateTimeFormat(lang === 'ta' ? 'ta-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(expiresAt));
}

/** The one sentence a refusal is said in (null for an issued code). */
export function enrolmentRefusal(lang: Lang, r: EnrolmentIssue): string | null {
  const w = WORDS[lang];
  switch (r.state) {
    case 'issued': return null;
    case 'unreachable': return w.unreachable;
    case 'sign_in_needed': return w.signIn;
    case 'not_permitted': return w.notPermitted;
    case 'not_registered': return w.notRegistered;
    case 'not_active': return w.notActive;
    case 'kind_cannot_enrol': return w.kindCannot;
    case 'not_known': return w.notKnown;
    case 'refused': return `${w.refused} ${r.said ?? String(r.status)}`;
  }
}

/** What the Devices page is handed on `window.fleetEnrolment` (fleet.js never calls the network itself). */
export interface FleetEnrolmentPort {
  /** Offer the button on this device's row? (holds the word; a registered handheld or phone as head office last answered). */
  offers(deviceId: string): boolean;
  issue(deviceId: string): Promise<EnrolmentIssue>;
  word(lang: Lang, key: EnrolmentWordKey, values?: Readonly<Record<string, string>>): string;
  expiry(lang: Lang, expiresAt: string): string;
  refusal(lang: Lang, r: EnrolmentIssue): string | null;
}

export function fleetEnrolmentPort(input: {
  readonly permissions: readonly string[] | undefined;
  /** The fleet as head office last answered the page (kind and status per device). */
  readonly rows: () => readonly { readonly deviceId: string; readonly kind: string; readonly status: string }[];
  readonly fetch?: typeof globalThis.fetch;
}): FleetEnrolmentPort {
  return {
    offers: (deviceId) => offersEnrolmentCode(input.permissions, input.rows().find((r) => r.deviceId === deviceId)),
    issue: async (deviceId) => {
      if (!offersEnrolmentCode(input.permissions, input.rows().find((r) => r.deviceId === deviceId))) return { state: 'not_permitted' };
      return issueEnrolmentCode(deviceId, input.fetch ?? (globalThis as { fetch?: typeof fetch }).fetch);
    },
    word: (lang, key, values = {}) => enrolmentWord(lang, key, values),
    expiry: enrolmentExpiry,
    refusal: enrolmentRefusal,
  };
}
