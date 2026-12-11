// Per-tenant settings (ADR-0003) — the choose-able configuration each tenant sets
// at onboarding: trading-day cut-off, base currency, languages, default tax,
// delivery radius, and so on. Every setting has a stable key, a human label and a
// sensible DEFAULT; a tenant overrides only what it wants. Backed by the versioned
// config engine (packages/config), keyed per tenant — so every change is audited
// and reversible, and one tenant's settings never touch another's.

import type { ConfigStore } from '../../config/src/config';

/** A single choose-able setting: its key, a human label, and a default value. */
export interface TenantSetting<T> {
  readonly key: string;
  readonly label: string;
  /** U3 (OB-699, 7 Nov 2026): the same label in Tamil — a setting's label is the product's own word, carried in both languages. */
  readonly labelTa: string;
  readonly defaultValue: T;
}

/** The catalogue of tenant settings (grows as modules land). */
export const SETTINGS = {
  TRADING_DAY_CUTOFF: {
    key: 'trading_day.cutoff',
    label: 'Trading-day cut-off (HH:MM)',
    labelTa: 'வியாபார நாள் முடிவு நேரம் (HH:MM)',
    defaultValue: '00:00',
  } as TenantSetting<string>,
  /**
   * The IANA time zone the shop's clocks keep (M01-FR-02). The till and the store box stand in the shop and read the
   * machine clock; head office does not, so it must be told — or its "today" is the server's, and the owner's dashboard
   * read the wrong day between the shop's midnight and 05:30 IST (audit finding F14). The default is this shop's; a
   * tenant elsewhere changes it, not our code.
   */
  STORE_TIME_ZONE: {
    key: 'locale.time_zone',
    label: 'Store time zone (IANA name, e.g. Asia/Kolkata)',
    labelTa: 'கடையின் நேர மண்டலம் (IANA பெயர், எ.கா. Asia/Kolkata)',
    defaultValue: 'Asia/Kolkata',
  } as TenantSetting<string>,
  BASE_CURRENCY: {
    key: 'locale.currency',
    label: 'Base currency (ISO 4217)',
    labelTa: 'அடிப்படை நாணயம் (ISO 4217)',
    defaultValue: 'INR',
  } as TenantSetting<string>,
  LANGUAGES: {
    key: 'locale.languages',
    label: 'Languages offered',
    labelTa: 'வழங்கப்படும் மொழிகள்',
    defaultValue: ['en', 'ta'] as readonly string[],
  } as TenantSetting<readonly string[]>,
  DEFAULT_TAX_BPS: {
    key: 'tax.default_bps',
    label: 'Default GST rate (basis points)',
    labelTa: 'இயல்புநிலை ஜிஎஸ்டி விகிதம் (அடிப்படைப் புள்ளிகள்)',
    defaultValue: 0,
  } as TenantSetting<number>,
  DELIVERY_RADIUS_KM: {
    key: 'delivery.radius_km',
    label: 'Delivery serviceability radius (km)',
    labelTa: 'டெலிவரி சேவை எல்லை (கி.மீ.)',
    defaultValue: 0,
  } as TenantSetting<number>,
  /**
   * How many products one catalogue publish may add, change or remove before it counts as a BULK publish
   * and needs a fresh, second-factor sign-in (ADR-0013 point 4; Stage E slice 1). A setting, not a number in
   * the code: a shop that re-prices 40 lines every morning and one that changes 400 have different ideas of
   * "bulk", and the owner — not this codebase — draws that line. The default is deliberately low so the
   * first big load and every mass re-price ask for the extra step; the owner may raise it in store setup.
   */
  CATALOGUE_BULK_PUBLISH_THRESHOLD: {
    key: 'catalogue.bulk_publish_threshold',
    label: 'Products changed in one publish before it counts as bulk (needs a fresh second-factor sign-in)',
    labelTa: 'ஒரு வெளியீடு மொத்த வெளியீடாகக் கருதப்படும் முன் மாற்றப்படும் பொருட்கள் (புதிய இரண்டாம் நிலை உள்நுழைவு தேவை)',
    defaultValue: 50,
  } as TenantSetting<number>,
  /**
   * The age the till asks about on a flagged item (OB-03: SRE is 18). It is a
   * setting because the number differs by state and by country — a tenant
   * elsewhere changes this, not our code.
   */
  AGE_RESTRICTED_MINIMUM_AGE: {
    key: 'pos.age_restricted.minimum_age',
    label: 'Minimum age for age-restricted items (years)',
    labelTa: 'வயது வரம்புள்ள பொருட்களுக்கான குறைந்தபட்ச வயது (ஆண்டுகள்)',
    defaultValue: 18,
  } as TenantSetting<number>,
  /**
   * Whether a licence restricts the HOURS certain items may be sold in. Off for
   * SRE (OB-03); a tenant under a licence-hours rule turns it on and sets the
   * window on the product's restriction (M12-FR-04).
   */
  LICENCE_HOURS_ENABLED: {
    key: 'pos.licence_hours.enabled',
    label: 'Restrict certain items to licensed selling hours',
    labelTa: 'சில பொருட்களை உரிமம் பெற்ற விற்பனை நேரங்களில் மட்டும் விற்க',
    defaultValue: false,
  } as TenantSetting<boolean>,
  /**
   * The loyalty earn rule — points per ₹100 spent (PF-09-a · owner decision OB-28 "C" · AVR-14). ZERO by default, and
   * zero means OFF: no sale earns points until the owner sets the rate, and the screens say the rule is not set. A
   * setting, not a number in the code — the owner decides what the shop gives back and can change it without a release.
   */
  LOYALTY_POINTS_PER_100_INR: {
    key: 'loyalty.points_per_100_inr',
    label: 'Loyalty points earned per ₹100 spent (0 = loyalty off)',
    labelTa: '₹100 செலவுக்கு ஈட்டும் விசுவாசப் புள்ளிகள் (0 = விசுவாசத் திட்டம் இல்லை)',
    defaultValue: 0,
  } as TenantSetting<number>,
  /**
   * What one loyalty point is worth when spent, in paise (PF-09 · OB-28 "C"). Zero by default — the owner sets it. It
   * values the points customers hold (the loyalty liability, M17-FR-01 / M23) and, once spending is built (PF-09-c),
   * what a point takes off a bill.
   */
  LOYALTY_POINT_VALUE_PAISE: {
    key: 'loyalty.point_value_paise',
    label: 'Value of one loyalty point when spent (paise)',
    labelTa: 'செலவிடும்போது ஒரு விசுவாசப் புள்ளியின் மதிப்பு (பைசா)',
    defaultValue: 0,
  } as TenantSetting<number>,
  /**
   * The most one loyalty member may spend at the till — points at their value plus store credit — on one store computer
   * in one trading day, in paise (PF-09 step 3 · M17-FR-01 / M17-FR-03 "offline burn within caps to prevent
   * double-spend"). The store computer decides a spend against its copy of head office's balances, which another store
   * computer or the app may be spending at the same moment; this limit bounds what such a race can cost. The default is
   * the OWNER'S answer (OB-33 "A", 10 Oct 2026): ₹500 per member per store computer per day. The owner may change it in
   * store setup; zero switches spending at the till off.
   */
  LOYALTY_TILL_SPEND_CAP_PAISE: {
    key: 'loyalty.till_spend_cap_paise',
    label: 'Most a loyalty member may spend at the till per day, points plus store credit (paise; 0 = off)',
    labelTa: 'ஒரு விசுவாச உறுப்பினர் ஒரு நாளில் கல்லாவில் செலவிடக்கூடிய அதிகபட்சம், புள்ளிகள் மற்றும் கடை கடன் சேர்த்து (பைசா; 0 = இல்லை)',
    defaultValue: 50_000,
  } as TenantSetting<number>,
  /**
   * D07-FR-04 · OB-677 (owner, 2 Nov 2026, in writing — "A: ₹500 offline limit"): the most ONE till may take from ONE gift
   * card while its store computer cannot reach head office, in paise. Above it the till asks for another payment until the
   * link is back; a card overspent across tills meanwhile is a visible exception for the manager (hard rule #10). It rides
   * the signed store pack to the store computer, which judges it with no network. The default is the owner's answer.
   */
  GIFT_CARD_OFFLINE_CAP_PAISE: {
    key: 'loyalty.gift_card_offline_cap_paise',
    label: 'Most one till may take from one gift card while head office cannot be reached (paise; 0 = none offline)',
    labelTa: 'தலைமை அலுவலகத்தை அடைய முடியாதபோது ஒரு கல்லா ஒரு பரிசு அட்டையிலிருந்து எடுக்கக்கூடிய அதிகபட்சம் (பைசா; 0 = ஆஃப்லைனில் இல்லை)',
    defaultValue: 50_000,
  } as TenantSetting<number>,
  /**
   * The in-store production departments this tenant actually operates
   * (OB-04 / AVR-12). Empty by default: the roadmap's rule is that a module is
   * never built or enabled for a department the store does not have (§2.2).
   */
  PRODUCTION_DEPARTMENTS: {
    key: 'production.departments',
    label: 'In-store production departments operated',
    labelTa: 'கடையில் இயங்கும் உற்பத்தித் துறைகள்',
    defaultValue: [] as readonly string[],
  } as TenantSetting<readonly string[]>,
  /**
   * The order a picker collects the shop's zones in (M04-FR-02 / D05).
   *
   * **Empty by default, and deliberately so.** Which zones a shop has, how far apart they are and
   * how long chilled goods may stand out of temperature are questions about a particular licensed
   * premises. A default here would be this codebase deciding a food-safety matter on behalf of
   * every tenant, and the wrong guess is silent: the pick route looks perfectly sensible and the
   * milk is simply warm by the time it reaches the crate.
   *
   * Unset, the picker's list is sequenced by shelf position alone and every screen **says so**.
   * SRE's own answer is `['ambient', 'secure', 'chilled', 'frozen']` (OB-07, 6 Aug 2026).
   */
  PICK_ZONE_ORDER: {
    key: 'picking.zone_order',
    label: 'Order a picker collects the shop’s zones in',
    labelTa: 'பொருள் எடுப்பவர் கடையின் பகுதிகளைச் சேகரிக்கும் வரிசை',
    defaultValue: [] as readonly string[],
  } as TenantSetting<readonly string[]>,
  /**
   * How long a shelf count stays worth acting on (M04-FR-03 / OB-08: SRE is 120 minutes).
   *
   * A shelf quantity is an observation, not a fact — it was true when somebody looked, and the shop
   * keeps selling. Past this window a facing raises **no** refill task rather than sending somebody
   * on an old reading, because enough wasted walks and the whole list stops being believed.
   *
   * **The conservative direction here is SHORT**, which is why a default is safe where the pick
   * zone order's was not: a window that is too short judges more counts stale and therefore raises
   * *fewer* tasks. A tenant lengthening it is the one making a choice, and they make it knowingly.
   */
  SHELF_COUNT_STALE_AFTER_MINUTES: {
    key: 'merchandising.shelf_count_stale_after_minutes',
    label: 'How long a shelf count stays worth acting on (minutes)',
    labelTa: 'ஒரு அடுக்கு எண்ணிக்கை எவ்வளவு நேரம் செயல்படத் தகுந்ததாக இருக்கும் (நிமிடங்கள்)',
    defaultValue: 120,
  } as TenantSetting<number>,
  /**
   * How empty a facing must be before it is worth a trip (M04-FR-03 / OB-08: SRE is half).
   *
   * In basis points of the facing's capacity. Refilling at 90% wastes the staff's day; refilling at
   * 0% means the customer already found the gap. A facing at **exactly** this level is treated as
   * properly filled — the task starts below it.
   */
  SHELF_REFILL_AT_BP: {
    key: 'merchandising.shelf_refill_at_bp',
    label: 'How empty a facing must be before it is worth refilling (basis points)',
    labelTa: 'ஒரு அடுக்கு எவ்வளவு காலியாக இருந்தால் நிரப்பத் தகும் (அடிப்படைப் புள்ளிகள்)',
    defaultValue: 5_000,
  } as TenantSetting<number>,
  /**
   * The thermal paper the store's receipts print on (OC-15). One of the built-in
   * formats in `packages/receipt` — 'thermal-58' (2"), 'thermal-80' (3", the common
   * retail default) or 'thermal-112' (4"). A tenant picks the size it bought; the
   * header/footer is its own branding, not a code change (M36-FR-02).
   */
  /**
   * OB-78 "A" (owner, 12 Oct 2026, in writing): warn when a store computer's disk would fill within this many hours of
   * TRADING (M35-FR-03). Head office estimates the hours from the box's own reports (`estimateTradingHoursLeft`); below
   * this line the store computer's disk is shown `degraded` and the owner's alert rule raises it to its named owner. The
   * owner adjusts it in store setup (versioned, with who changed it and when).
   */
  BOX_DISK_WARN_HOURS: {
    key: 'platform.box_disk_warn_hours',
    label: 'Warn when a store computer would run out of disk within (hours of trading)',
    labelTa: 'கடைக் கணினியின் வட்டு எத்தனை வியாபார மணி நேரத்துக்குள் நிரம்பினால் எச்சரிக்க (மணி)',
    defaultValue: 48,
  } as TenantSetting<number>,
  /**
   * Verifier r21 UNSENT-CEILING (P-08): warn when bills have waited on a store computer, unsent, for longer than this many
   * hours. A store computer that keeps saying "still sending" can otherwise hide bills head office never received for ever.
   * Default 2; the owner adjusts it in store setup (versioned, with who changed it and when).
   */
  BOX_UNSENT_WARN_HOURS: {
    key: 'platform.box_unsent_warn_hours',
    label: 'Warn when bills have waited on a store computer, unsent, for more than (hours)',
    labelTa: 'பில்கள் கடைக் கணினியில் அனுப்பப்படாமல் எவ்வளவு நேரம் காத்திருந்தால் எச்சரிக்க (மணி)',
    defaultValue: 2,
  } as TenantSetting<number>,
  /**
   * OB-90 "C" (owner, 13 Oct 2026, in writing) · verifier r22 D5: a store computer's claim "I still hold N bills between X
   * and Y" may span at most N + max(this many, BOX_CLAIM_SLACK_PERCENT % of N) numbers before head office stops believing it
   * covers the whole range (room for voided numbers among queued bills). Default 5; the owner may tighten it (0–100).
   */
  BOX_CLAIM_SLACK_NUMBERS: {
    key: 'platform.box_claim_slack_numbers',
    label: 'A store computer\'s "I still hold N bills between X and Y" may span at most this many extra numbers (at least)',
    labelTa: 'கடைக் கணினியின் "X-க்கும் Y-க்கும் இடையே N பில்கள் உள்ளன" என்ற கூற்று அதிகபட்சம் இத்தனை கூடுதல் எண்களை உள்ளடக்கலாம் (குறைந்தபட்சம்)',
    defaultValue: 5,
  } as TenantSetting<number>,
  /** OB-90: …or this percentage of N, rounded up, when that is more. Default 5; 0–50. */
  BOX_CLAIM_SLACK_PERCENT: {
    key: 'platform.box_claim_slack_percent',
    label: 'A store computer\'s "I still hold N bills between X and Y" may span this percentage of N in extra numbers, when that is more',
    labelTa: 'கடைக் கணினியின் "X-க்கும் Y-க்கும் இடையே N பில்கள் உள்ளன" என்ற கூற்று N-இன் இத்தனை சதவீதம் கூடுதல் எண்களை உள்ளடக்கலாம்',
    defaultValue: 5,
  } as TenantSetting<number>,
  RECEIPT_PAPER_FORMAT: {
    key: 'receipt.paper_format',
    label: 'Receipt paper size',
    labelTa: 'ரசீது காகித அளவு',
    defaultValue: 'thermal-80',
  } as TenantSetting<string>,
  /**
   * A22 (roadmap v2.1 · CGST Notification 14/2020-CT · owner OB-326 "build, switched OFF"): the dynamic QR code on every
   * B2C invoice, required only above ₹500 crore aggregate turnover. OFF by default — SRE is far below it. With it on, the
   * QR prints only once the UPI ID, bank account number and IFSC below are all given; until then the till prints none and
   * says which is "not set" (never a made-up detail).
   */
  INVOICE_B2C_DYNAMIC_QR_ON: {
    key: 'invoice.b2c_dynamic_qr.on',
    label: 'Print the B2C dynamic QR on every bill (only required above ₹500 crore turnover)',
    labelTa: 'ஒவ்வொரு பில்லிலும் B2C டைனமிக் QR அச்சிடு (₹500 கோடி வருவாய்க்கு மேல் மட்டுமே தேவை)',
    defaultValue: false,
  } as TenantSetting<boolean>,
  INVOICE_B2C_DYNAMIC_QR_UPI_ID: {
    key: 'invoice.b2c_dynamic_qr.upi_id',
    label: 'The shop\'s UPI ID for the B2C dynamic QR (empty = not set)',
    labelTa: 'B2C டைனமிக் QR-க்கான கடையின் UPI ஐடி (காலி = அமைக்கப்படவில்லை)',
    defaultValue: '',
  } as TenantSetting<string>,
  INVOICE_B2C_DYNAMIC_QR_BANK_ACCOUNT: {
    key: 'invoice.b2c_dynamic_qr.bank_account',
    label: 'The bank account number that UPI ID pays into (empty = not set)',
    labelTa: 'அந்த UPI ஐடி செலுத்தும் வங்கிக் கணக்கு எண் (காலி = அமைக்கப்படவில்லை)',
    defaultValue: '',
  } as TenantSetting<string>,
  INVOICE_B2C_DYNAMIC_QR_IFSC: {
    key: 'invoice.b2c_dynamic_qr.ifsc',
    label: 'That bank account\'s IFSC (empty = not set)',
    labelTa: 'அந்த வங்கிக் கணக்கின் IFSC (காலி = அமைக்கப்படவில்லை)',
    defaultValue: '',
  } as TenantSetting<string>,
  // OB-354 (owner, 24 Oct 2026, in writing): there is NO business-wide "state" setting — each store's state is read from its
  // own GSTIN (the first two digits), so the liquor rule (OB-348 · OB-353) follows the store. See restricted-sales/liquor.ts.
  /**
   * OB-299 (owner, 23 Oct 2026, in writing — M12-FR-02): the catalogue product whose signed price is the till's
   * DELIVERY-FEE line when a bill is marked for delivery (its price may be ₹0; its HSN/SAC and GST are the catalogue's).
   * Empty = not set: the till then refuses to mark a bill for delivery and says the owner has not set the fee.
   */
  /**
   * Batch 15 (owner's gap audit, 18 Nov 2026): the town or city the store is in, shown under the store's name at the foot of
   * every screen's menu. Empty = not set: nothing is shown (never a guessed place).
   */
  STORE_TOWN: {
    key: 'store.town',
    label: 'Town / city the store is in (empty = not set)',
    labelTa: 'கடை அமைந்துள்ள ஊர் / நகரம் (காலி = அமைக்கப்படவில்லை)',
    defaultValue: '',
  } as TenantSetting<string>,
  /**
   * OB-972 (owner, 11 Dec 2026, in writing: "menu A"): the "Simple shop" switch. On, every menu leaves out the fixed list of
   * screens a single shop does not use (`SIMPLE_SHOP_HIDDEN`, apps/web-erp/src/navigation.ts). Only the menu: permissions,
   * data and approvals are untouched and a hidden screen still opens by its link. Off by default (decided under OB-801).
   */
  SIMPLE_SHOP: {
    key: 'menu.simple_shop',
    label: 'Simple shop: hide the screens a single shop does not use from every menu',
    labelTa: 'எளிய கடை: ஒற்றைக் கடை பயன்படுத்தாத திரைகளை எல்லா பட்டியல்களிலிருந்தும் மறை',
    defaultValue: false,
  } as TenantSetting<boolean>,
  TILL_DELIVERY_FEE_PRODUCT: {
    key: 'delivery.till_fee_product',
    label: 'The product whose price is the till\'s delivery-fee line (empty = not set)',
    labelTa: 'கல்லாவின் டெலிவரி கட்டண வரியாகும் பொருள் (காலி = அமைக்கப்படவில்லை)',
    defaultValue: '',
  } as TenantSetting<string>,
};

/**
 * Typed, defaulted, per-tenant settings backed by the versioned config engine.
 * `get` returns the tenant's chosen value, or the setting's default if unset;
 * `set` records a new version (audited, reversible). Keyed per tenant, so tenants
 * are isolated.
 */
export class TenantSettings {
  constructor(private readonly store: ConfigStore<unknown>) {}

  private scopedKey(tenantId: string, setting: TenantSetting<unknown>): string {
    return `tenant:${tenantId}:${setting.key}`;
  }

  set<T>(
    tenantId: string,
    setting: TenantSetting<T>,
    value: T,
    author: string,
    reason: string,
    effectiveAt: string,
  ): void {
    this.store.set(this.scopedKey(tenantId, setting), value, author, reason, effectiveAt);
  }

  get<T>(tenantId: string, setting: TenantSetting<T>): T {
    const current = this.store.current(this.scopedKey(tenantId, setting));
    // A stored value is returned even if falsy (0, "", []); only an unset key defaults.
    return current === undefined ? setting.defaultValue : (current.value as T);
  }

  /**
   * Whether this tenant has explicitly chosen a value for the setting, as opposed
   * to running on its default. This is what the setup screen needs to tell an
   * *answered* setting from an *accepted default* — `get` alone cannot, because it
   * returns the default transparently.
   */
  isSet(tenantId: string, setting: TenantSetting<unknown>): boolean {
    return this.store.current(this.scopedKey(tenantId, setting)) !== undefined;
  }

  /**
   * The current config version for this tenant's setting (0 when unset). This is the token the
   * setup screen sends back on a save so a change made against a stale reading is refused rather
   * than silently overwriting a newer one (optimistic concurrency).
   */
  versionOf(tenantId: string, setting: TenantSetting<unknown>): number {
    return this.store.current(this.scopedKey(tenantId, setting))?.version ?? 0;
  }

  /** Who last set this value and when (undefined when unset) — the audit facts the screen shows. */
  metaOf(
    tenantId: string,
    setting: TenantSetting<unknown>,
  ): { readonly version: number; readonly author: string; readonly at: string } | undefined {
    const current = this.store.current(this.scopedKey(tenantId, setting));
    return current === undefined
      ? undefined
      : { version: current.version, author: current.author, at: current.effectiveAt };
  }
}
