// D-189 (outside usability audit, 11 Dec 2026 · OB-967): the Tamil titles of the owner's guide parts that the owner's role
// curriculum lists (docs/runbooks/store-computer-owner-guide-windows.md, Parts 12 to 32 — `OWNER_GUIDE_PARTS` in
// sop-library.generated.ts). The guide itself is an English document; only its part titles are named in Tamil here, so the
// Training and adoption screen says each item in Tamil. Each entry carries the English title it translates: when the guide's
// title changes, tests/unit/d189-the-owner-guide-titles-are-in-tamil.test.ts fails until the Tamil is written again (a
// stale translation is never shown silently). To be checked by a Tamil reader (D-189).

export const OWNER_GUIDE_TITLES_TA: Readonly<Record<number, { readonly en: string; readonly ta: string }>> = Object.freeze({
  12: { en: 'Give the store system a fixed share of memory (OB-247)', ta: 'கடை அமைப்புக்குக் கணினி நினைவகத்தில் நிலையான பங்கு கொடுங்கள் (OB-247)' },
  13: { en: 'Install the till on this same PC (one lane)', ta: 'இதே கணினியில் கல்லாவை நிறுவுங்கள் (ஒரு வரிசை)' },
  14: { en: 'Start the till by itself, and open it', ta: 'கல்லா தானாகவே தொடங்கட்டும், பிறகு அதைத் திறங்கள்' },
  15: { en: 'The first people: you, the accountant and the store manager (tenant:bootstrap)', ta: 'முதல் ஆட்கள்: நீங்கள், கணக்காளர், கடை மேலாளர்' },
  16: { en: 'Till PINs for you, the accountant and the manager', ta: 'உங்களுக்கும் கணக்காளருக்கும் மேலாளருக்கும் கல்லா PIN' },
  17: { en: 'The shop\'s legal name, GSTIN and the store', ta: 'கடையின் சட்டப் பெயர், GSTIN, கடை' },
  18: { en: 'The store\'s settings', ta: 'கடையின் அமைப்புகள்' },
  19: { en: 'The till\'s bill prefix', ta: 'கல்லாவின் பில் எண் முன்னொட்டு' },
  20: { en: 'Connect the till to this copy\'s books', ta: 'கல்லாவை இந்தப் பிரதியின் கணக்குகளுடன் இணையுங்கள்' },
  21: { en: 'Staff and their till PINs', ta: 'பணியாளர்களும் அவர்களின் கல்லா PIN-களும்' },
  22: { en: 'The pilot department: only after your written GO', ta: 'பைலட் துறை: நீங்கள் எழுத்தில் ஒப்புதல் தந்த பிறகு மட்டும்' },
  23: { en: 'The parallel-run terms (for the evening check)', ta: 'இரண்டு அமைப்புகளும் சேர்ந்து ஓடும் காலத்தின் விதிமுறைகள் (மாலைச் சரிபார்ப்புக்கு)' },
  24: { en: 'The products reach the till (the catalogue pack)', ta: 'பொருட்கள் கல்லாவை அடைகின்றன (பொருள் பட்டியல்)' },
  25: { en: 'Practise before the first real day', ta: 'முதல் உண்மையான நாளுக்கு முன் பயிற்சி செய்யுங்கள்' },
  26: { en: 'Lock the PC (OB-251)', ta: 'கணினியைப் பூட்டுங்கள் (OB-251)' },
  27: { en: 'The UPS and the power-cut test (OB-250 · OB-260)', ta: 'தடையில்லா மின்சாரக் கருவியும் மின்தடைச் சோதனையும் (OB-250 · OB-260)' },
  28: { en: 'Automatic backups, and your own daily copy (OB-249 · OB-262)', ta: 'தானியங்கிக் காப்புப் பிரதிகளும் உங்கள் சொந்தத் தினசரிப் பிரதியும் (OB-249 · OB-262)' },
  29: { en: 'Installing a new version (update)', ta: 'புதிய பதிப்பை நிறுவுதல் (புதுப்பிப்பு)' },
  30: { en: 'The daily routine (mirror pilot)', ta: 'தினசரி வழக்கம் (மிரர் பைலட்)' },
  31: { en: 'The evening check from the old ERP\'s two files (OB-263)', ta: 'பழைய ERP-யின் இரண்டு கோப்புகளிலிருந்து மாலைச் சரிபார்ப்பு (OB-263)' },
  32: { en: 'Real trading: after the pilot passes and your written GO only (OB-271)', ta: 'உண்மையான வணிகம்: பைலட் தேர்ச்சி பெற்று, நீங்கள் எழுத்தில் ஒப்புதல் தந்த பிறகு மட்டும் (OB-271)' },
});

/** A part's Tamil title when it is written for the guide's CURRENT English title; otherwise the English title (never stale). */
export function ownerGuideTitleTa(part: number, englishTitle: string): string {
  const t = OWNER_GUIDE_TITLES_TA[part];
  return t !== undefined && t.en === englishTitle ? t.ta : englishTitle;
}
