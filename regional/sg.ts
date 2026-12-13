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
 *   Businesses, 17th ed., 30 Jan 2026). SR and TX charge it (and SG9a's
 *   SRLVG); the rest are 0.
 * - The template's name is the code itself: a document's side, and later
 *   the F5 return's boxes, are read from it. So in a Singapore company these
 *   templates are kept as made here (agent-tools/tools/taxTemplates.ts), and
 *   each document takes its own side's codes
 *   (models/baseModels/Invoice/singaporeInvoice.ts). A company made before
 *   SG4, or on another chart, has none, and may make the codes itself.
 *
 * #120 SG9a adds three codes a one-account template also posts correctly
 * (pacioli-sg sg9-design.md; IRAS's words quoted in sources/note-gst-codes):
 * - SRLVG, "Own supply of LVG", 9% on GST-Output: a GST-registered
 *   supplier's own sales of imported low-value goods to customers not
 *   registered for GST (GST: Taxing imported low-value goods by way of the
 *   overseas vendor registration regime, 5th ed., 30 Jan 2026, 5.5.3). It
 *   charges GST, so it needs a GST registration number, as SR does.
 * - SRCA-S, "Customer Accounting supply made by supplier", rate "NA" (0
 *   here) on GST-Output: the supplier's side of customer accounting; the
 *   customer accounts for the GST (GST: Customer Accounting for Prescribed
 *   Goods, 10th ed., 30 Jan 2026, 4.3 and 6.6).
 * - ME, "Imports of goods under a Special Scheme", 0% on GST-Input: imports
 *   with GST suspended under the Major Exporter Scheme or another approved
 *   scheme (GST: Major Exporter Scheme, 18th ed., 3 Aug 2026, 2.2).
 * The F5 boxes are S3 Appendix 2's (agent-tools/tools/sgGstF5.ts). SG6's
 * papers still mark only SG4's five supply codes (`SG_SUPPLY_CODES`); a
 * document takes its side's full list (`SG_GST_SALES_CODES`,
 * `SG_GST_PURCHASE_CODES`).
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

export const SG_DATE_FORMAT = 'dd/MM/yyyy';

/** #120 SG4: Singapore's GST rate since 1 January 2024, in percent. */
export const SG_GST_RATE = 9;

/** Singapore's chart: output GST (supplies) and input GST (purchases). */
export const SG_GST_OUTPUT_ACCOUNT = 'GST-Output';
export const SG_GST_INPUT_ACCOUNT = 'GST-Input';

/**
 * SG4's supply codes, in IRAS's order. SG6's papers (agent-tools/print:
 * sgTaxInvoice.ts, sgReceipt.ts) mark these only, until SG9a's part 2 adds
 * SRLVG's and SRCA-S's marks. A sales document takes `SG_GST_SALES_CODES`.
 */
export const SG_SUPPLY_CODES = ['SR', 'ZR', 'ES33', 'ESN33', 'OS'] as const;
/** SG4's purchase codes, in IRAS's order. */
export const SG_PURCHASE_CODES = ['TX', 'ZP', 'EP', 'OP', 'NR'] as const;

/**
 * Every code a sales document takes, in the picker's order: SG4's five in
 * IRAS's order, then SG9a's, SRLVG and SRCA-S (Product/UX S4-1 on SG9a:
 * nothing an owner already picks moves, and SRCA-S is never the row under
 * SR).
 */
export const SG_GST_SALES_CODES = [
  ...SG_SUPPLY_CODES,
  'SRLVG',
  'SRCA-S',
] as const;
/** Every code a purchase document takes: SG4's five, then SG9a's ME. */
export const SG_GST_PURCHASE_CODES = [...SG_PURCHASE_CODES, 'ME'] as const;

/** SG4's five supply codes, the ones SG6's papers mark. */
export type SgSupplyCode = typeof SG_SUPPLY_CODES[number];
export type SgPurchaseCode = typeof SG_PURCHASE_CODES[number];
export type SgGstCode =
  | typeof SG_GST_SALES_CODES[number]
  | typeof SG_GST_PURCHASE_CODES[number];
export type SgGstSide = 'sales' | 'purchase';

/** #120 SG9a's three codes. */
export const SG9A_CODES: readonly SgGstCode[] = ['SRLVG', 'SRCA-S', 'ME'];

/** The codes that charge GST: only a GST-registered company uses them. */
export const SG_CHARGING_CODES: readonly SgGstCode[] = ['SR', 'SRLVG', 'TX'];

/** A Singapore company (SG1's country code). */
export function isSingaporeCompany(fyo: Fyo): boolean {
  return fyo.singles.SystemSettings?.countryCode === 'sg';
}

/** The side a name belongs to, if it is one of the 13 codes; else null. */
export function sgGstCodeSide(name: string): SgGstSide | null {
  if ((SG_GST_SALES_CODES as readonly string[]).includes(name)) return 'sales';
  if ((SG_GST_PURCHASE_CODES as readonly string[]).includes(name)) {
    return 'purchase';
  }
  return null;
}

/** The codes a side's documents take, in IRAS's order. */
export function sgGstCodesFor(side: SgGstSide): readonly SgGstCode[] {
  return side === 'sales' ? SG_GST_SALES_CODES : SG_GST_PURCHASE_CODES;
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
    [SG_GST_SALES_CODES, SG_GST_OUTPUT_ACCOUNT],
    [SG_GST_PURCHASE_CODES, SG_GST_INPUT_ACCOUNT],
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
