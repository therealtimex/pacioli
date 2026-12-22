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
 *   accountant. (SG9b, below: a two-row template posts TXCA and TXRC-TS.)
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
 * The F5 boxes are S3 Appendix 2's (agent-tools/tools/sgGstF5.ts). A
 * document takes its side's full list (`SG_GST_SALES_CODES`,
 * `SG_GST_PURCHASE_CODES`), and since SG9a's part 2 so do SG6's papers
 * (agent-tools/print: sgTaxInvoice.ts, sgReceipt.ts).
 *
 * #120 SG9b adds two purchase codes that post both output and input tax
 * (pacioli-sg sg9-design.md, SG9b; the spike showed today's posting and
 * approvals take them unchanged). Each is one template with two rows,
 * GST-Input at +9% and GST-Output at -9%: the supplier is owed the net, and
 * the GST nets to zero in the books. The output row is IRAS's supply code,
 * which Pacioli doesn't make on its own:
 * - TXCA, "Standard-rated purchases of prescribed goods subject to customer
 *   accounting" (S3 App 1, p.17), its output row SRCA-C: a GST-registered
 *   customer buying prescribed goods over S$10,000 from a GST-registered
 *   supplier accounts for the GST on the supplier's behalf and claims it
 *   (GST: Customer Accounting for Prescribed Goods, 10th ed., 30 Jan 2026,
 *   7.3 and 7.4). Made at setup, as the other codes.
 * - TXRC-TS, imported services and low-value goods under reverse charge
 *   (S3 App 1, p.22-23), its output row SRRC: only for a business not
 *   entitled to full input tax credit, or one that elects it (GST: Reverse
 *   charge, S22 4.1.2 and 4.5). Not made at setup (`SG_ON_REQUEST_CODES`):
 *   the agent adds it with create_tax_template when the owner says the
 *   company is under reverse charge.
 * Both are only for a GST-registered company, so they are in
 * `SG_CHARGING_CODES`.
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
 * Every code a sales document takes, in the picker's order: SG4's five in
 * IRAS's order (SR, ZR, ES33, ESN33, OS), then SG9a's, SRLVG and SRCA-S
 * (Product/UX S4-1 on SG9a: nothing an owner already picks moves, and
 * SRCA-S is never the row under SR). SG6's papers mark every one (SG9a's
 * part 2).
 */
export const SG_GST_SALES_CODES = [
  'SR',
  'ZR',
  'ES33',
  'ESN33',
  'OS',
  'SRLVG',
  'SRCA-S',
] as const;
/**
 * Every code a purchase document takes: SG4's five in IRAS's order (TX,
 * ZP, EP, OP, NR), then SG9a's ME, then SG9b's TXCA and TXRC-TS.
 */
export const SG_GST_PURCHASE_CODES = [
  'TX',
  'ZP',
  'EP',
  'OP',
  'NR',
  'ME',
  'TXCA',
  'TXRC-TS',
] as const;

/** A sales document's code, the ones SG6's papers mark. */
export type SgSalesCode = typeof SG_GST_SALES_CODES[number];
export type SgPurchaseCode = typeof SG_GST_PURCHASE_CODES[number];
export type SgGstCode = SgSalesCode | SgPurchaseCode;
export type SgGstSide = 'sales' | 'purchase';

/** #120 SG9a's three codes. */
export const SG9A_CODES: readonly SgGstCode[] = ['SRLVG', 'SRCA-S', 'ME'];

/**
 * #120 SG9b: the purchase codes with two rows, GST-Input at +9% and
 * GST-Output at -9% (`sgGstCodeRows`): customer accounting's buyer's side
 * and reverse charge.
 */
export const SG_TWO_SIDED_CODES: readonly SgGstCode[] = ['TXCA', 'TXRC-TS'];

/**
 * #120 SG9b: the codes setup doesn't make; the agent adds one with
 * create_tax_template when the owner says it applies.
 */
export const SG_ON_REQUEST_CODES: readonly SgGstCode[] = ['TXRC-TS'];

/** The codes that charge GST: only a GST-registered company uses them. */
export const SG_CHARGING_CODES: readonly SgGstCode[] = [
  'SR',
  'SRLVG',
  'TX',
  'TXCA',
  'TXRC-TS',
];

/** A Singapore company (SG1's country code). */
export function isSingaporeCompany(fyo: Fyo): boolean {
  return fyo.singles.SystemSettings?.countryCode === 'sg';
}

/** The side a name belongs to, if it is one of the 15 codes; else null. */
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

/** A one-row code's rate; a two-sided code's GST-Input row's. */
export function sgGstCodeRate(code: SgGstCode): number {
  return SG_CHARGING_CODES.includes(code) ? SG_GST_RATE : 0;
}

/**
 * Issue 256: the kinds of supply both sides have a code for, by side. Every
 * other code depends on the deal, so it has no counterpart
 * (models/baseModels/Tax/counterpartTax.ts).
 */
export const SG_GST_KINDS: Record<
  'standard' | 'exempt',
  Record<SgGstSide, readonly SgGstCode[]>
> = {
  standard: { sales: ['SR'], purchase: ['TX'] },
  exempt: { sales: ['ES33', 'ESN33'], purchase: ['EP'] },
};

/**
 * The template's rows as the pack makes them, in order: one row on the
 * side's GST account at the code's rate; for a two-sided code (SG9b),
 * GST-Input at +9% then GST-Output at -9%.
 */
export function sgGstCodeRows(
  code: SgGstCode
): { account: string; rate: number }[] {
  if (SG_TWO_SIDED_CODES.includes(code))
    return [
      { account: SG_GST_INPUT_ACCOUNT, rate: SG_GST_RATE },
      { account: SG_GST_OUTPUT_ACCOUNT, rate: -SG_GST_RATE },
    ];
  const account =
    sgGstCodeSide(code) === 'sales'
      ? SG_GST_OUTPUT_ACCOUNT
      : SG_GST_INPUT_ACCOUNT;
  return [{ account, rate: sgGstCodeRate(code) }];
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
  for (const code of [...SG_GST_SALES_CODES, ...SG_GST_PURCHASE_CODES]) {
    // SG9b: TXRC-TS only when the owner says reverse charge applies.
    if (SG_ON_REQUEST_CODES.includes(code)) {
      continue;
    }

    if (await fyo.db.exists(ModelNameEnum.Tax, code)) {
      continue;
    }

    await fyo.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name: code,
        details: sgGstCodeRows(code),
      })
      .sync();
  }
}
