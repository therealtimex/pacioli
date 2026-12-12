/**
 * Pacioli (#120 SG1): Singapore's regional records.
 *
 * - The date format, dd/MM/yyyy, set whatever the chart. Upstream never
 *   applies countryInfo's `date_format`, so it is set here, as Vietnam's is
 *   (regional/vn.ts).
 * - #120 SG4: one GST template per IRAS tax code, on Singapore's chart only
 *   (fixtures/verified/sg.json's `GST-Output` and `GST-Input`). A Singapore
 *   company on the standard chart gets none, as Vietnam's pack does.
 *
 * The financial year is countryInfo's: 1 January to 31 December by default,
 * which setup keeps when the owner states another. ACRA: "You can choose any
 * date as your company's FYE. Common FYE dates include: 31 March, 30 June,
 * 30 September, and 31 December." (Choosing a company's financial year end,
 * acra.gov.sg, updated 29 Jan 2026.)
 *
 * The GST codes (#120 SG4, plan-120):
 * - IRAS's codes "with effect from 1 Jan 2024" (Guide on Recommended Digital
 *   Products/Features for ASR+, 4th ed., 30 Jan 2026, Appendices 1 and 2),
 *   the ones a one-account template can post correctly: SR, ZR, ES33, ESN33
 *   and OS for supplies, on GST-Output; TX, ZP, EP, OP and NR for purchases,
 *   on GST-Input. The others (BL, IM, reverse charge, customer accounting and
 *   the rest) need postings a template can't make; they wait for an
 *   accountant.
 * - The rate: "Since 1 Jan 2024, the GST rate is 9%" (GST: General Guide for
 *   Businesses, 17th ed., 30 Jan 2026). SR and TX charge it; the rest are 0.
 * - The template's name is the code itself: a document's side, and later
 *   the F5 return's boxes, are read from it. So in a Singapore company these
 *   templates are kept as made here (agent-tools/tools/taxTemplates.ts), and
 *   each document takes its own side's codes
 *   (models/baseModels/Invoice/singaporeInvoice.ts). A company made before
 *   SG4, or on another chart, has none, and may make the codes itself.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export const SG_DATE_FORMAT = 'dd/MM/yyyy';

/** #120 SG4: Singapore's GST rate since 1 January 2024, in percent. */
export const SG_GST_RATE = 9;

/** Singapore's chart: output GST (supplies) and input GST (purchases). */
export const SG_GST_OUTPUT_ACCOUNT = 'GST-Output';
export const SG_GST_INPUT_ACCOUNT = 'GST-Input';

/** The supply codes, in IRAS's order: a sales document takes these. */
export const SG_SUPPLY_CODES = ['SR', 'ZR', 'ES33', 'ESN33', 'OS'] as const;
/** The purchase codes, in IRAS's order: a purchase document takes these. */
export const SG_PURCHASE_CODES = ['TX', 'ZP', 'EP', 'OP', 'NR'] as const;

export type SgSupplyCode = typeof SG_SUPPLY_CODES[number];
export type SgPurchaseCode = typeof SG_PURCHASE_CODES[number];
export type SgGstCode = SgSupplyCode | SgPurchaseCode;
export type SgGstSide = 'sales' | 'purchase';

/** The codes that charge GST: only a GST-registered company uses them. */
export const SG_CHARGING_CODES: readonly SgGstCode[] = ['SR', 'TX'];

/** A Singapore company (SG1's country code). */
export function isSingaporeCompany(fyo: Fyo): boolean {
  return fyo.singles.SystemSettings?.countryCode === 'sg';
}

/** The side a name belongs to, if it is one of the ten codes; else null. */
export function sgGstCodeSide(name: string): SgGstSide | null {
  if ((SG_SUPPLY_CODES as readonly string[]).includes(name)) return 'sales';
  if ((SG_PURCHASE_CODES as readonly string[]).includes(name)) {
    return 'purchase';
  }
  return null;
}

/** The codes a side's documents take, in IRAS's order. */
export function sgGstCodesFor(side: SgGstSide): readonly SgGstCode[] {
  return side === 'sales' ? SG_SUPPLY_CODES : SG_PURCHASE_CODES;
}

export function sgGstCodeRate(code: SgGstCode): number {
  return SG_CHARGING_CODES.includes(code) ? SG_GST_RATE : 0;
}

export async function createSingaporeRecords(fyo: Fyo) {
  await fyo.doc
    .getDoc(ModelNameEnum.SystemSettings)
    .then((s) => s.setAndSync({ dateFormat: SG_DATE_FORMAT }));

  const onChart = await Promise.all(
    [SG_GST_OUTPUT_ACCOUNT, SG_GST_INPUT_ACCOUNT].map((a) =>
      fyo.db.exists(ModelNameEnum.Account, a)
    )
  );
  if (onChart.includes(false)) {
    // Singapore on another chart (e.g. the standard one): no GST templates.
    return;
  }

  await createGstTemplates(fyo);
}

async function createGstTemplates(fyo: Fyo) {
  const sides = [
    [SG_SUPPLY_CODES, SG_GST_OUTPUT_ACCOUNT],
    [SG_PURCHASE_CODES, SG_GST_INPUT_ACCOUNT],
  ] as const;
  for (const [codes, account] of sides) {
    for (const code of codes) {
      if (await fyo.db.exists(ModelNameEnum.Tax, code)) {
        continue;
      }

      await fyo.doc
        .getNewDoc(ModelNameEnum.Tax, {
          name: code,
          details: [{ account, rate: sgGstCodeRate(code) }],
        })
        .sync();
    }
  }
}
