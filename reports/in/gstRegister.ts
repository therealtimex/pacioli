/**
 * Pacioli (#24): India's GST register, the base of GSTR-1 and GSTR-3B
 * (preview, needs local review).
 *
 * One row per submitted, uncancelled sales or purchase invoice dated in the
 * period and per GST category on it. A category is the supply type and the
 * GST rate of the items' tax templates:
 *
 * - `taxable` at the template's total GST rate (5, 12, 18, 28, …), with the
 *   tax heads it charges: IGST (inter-state), or CGST + SGST/UTGST
 *   (intra-state);
 * - `nil`: a template of rate 0 on a GST head (GST-0, IGST-0);
 * - `exempt`: a template of rate 0 with no GST head (Exempt-GST-0,
 *   Exempt-IGST-0, which post to the "Exempt" account);
 * - `nonGst`: items without a tax template;
 * - `zeroRated` (#52): every line of a sales invoice marked an export
 *   (`gstExport` WPAY / WOPAY), at its template's rate (0 under LUT, the
 *   IGST rate when IGST is paid). Its place of supply is
 *   `96-Other Countries` (the portal's code for exports) and it is
 *   inter-state; the row carries `exportType` and the shipping bill
 *   (`shippingBill`), if one is recorded. A goods export with no bill is
 *   SHIPPING_BILL_MISSING (a line whose HSN/SAC is not a service code, 99…).
 *
 * Credit and debit notes (returns) count negative.
 *
 * **The figures come from the ledger**, as Vietnam's VAT list does
 * (reports/vn/vatInvoiceList.ts). For each invoice, each tax head's amount
 * is its movement on the accounts of that head (sales: credit − debit;
 * purchases: debit − credit), so the register's tax equals the ledger's tax
 * movement exactly. The taxable value is the value the tax was computed on
 * (the invoice's lines), so a row's tax is its rate × its value
 * (verifier-2 r18); what else the invoice value holds (its movement on the
 * party account, less the values and every tax account's) is
 * `afterTaxAdjustment`: the round-off, and on an invoice posted before #122
 * the loyalty points redeemed or an invoice-level discount, which the core
 * didn't take off the tax base then (it does since, lead L-1: the part of a
 * discount after tax or of the points that isn't tax is off the value, and
 * only what posts beyond it is left here). The India chart has one IGST, one
 * CGST and one SGST account for both output tax and input credit, so the
 * register tells them apart by the invoice: sales invoices are output tax,
 * purchase invoices input tax.
 *
 * The invoice's tax summary has one row per account (rates merged), so an
 * invoice with 5% and 18% items posts one CGST amount. It is split by
 * category from the items (taxable value and tax per category, rounded),
 * and any rounding left goes to the category with the largest amount, so
 * the categories still add up to the ledger.
 *
 * A tax head is found by the account's name or its ancestors': `IGST`,
 * `CGST`, `SGST` or `UTGST`, `Cess` (as words), so a company may split them
 * ("Output CGST", "Input CGST") under its own groups. Other tax accounts on
 * the templates (e.g. "Exempt", a TDS account) are `otherTax`.
 *
 * Read-only: nothing is written.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  readAnewIssue,
  TAXABLE_AMOUNT_NO_TAX,
} from 'models/baseModels/Invoice/taxableAmountRead';
import { totalToMend } from 'models/posting/noteTotal';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import { parseAddressSnapshot } from 'models/baseModels/Invoice/addressSnapshot';
import { partyStateOf } from 'models/regionalModels/in/placeOfSupply';
import {
  exportTypeOf,
  hasIndiaExports,
  isForeignCountry,
} from 'models/regionalModels/in/exports';
import type { GstExportType } from 'models/regionalModels/in/exports';
import type { Money } from 'pesa';
import { codeStateMap } from 'regional/in';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { isCalendarDateString } from 'utils/dates';

export type GstKind = 'sales' | 'purchase';
export type GstSupply = 'taxable' | 'nil' | 'exempt' | 'nonGst' | 'zeroRated';

/** #52: the place of supply GSTR-1 gives an export. */
export const EXPORT_PLACE_OF_SUPPLY = '96-Other Countries';

/** #52: an export's shipping bill, as the register shows it. */
export interface GstShippingBill {
  name: string;
  portCode: string;
  billNumber: string;
  /** `YYYY-MM-DD`. */
  billDate: string;
}
import {
  gstHeadMap,
  gstHeadOf,
  GST_HEADS,
} from 'models/regionalModels/in/gstHeads';
import type { GstHead } from 'models/regionalModels/in/gstHeads';
// #52: the heads live in the core now (the export guards read them too).
export { gstHeadMap, gstHeadOf, GST_HEADS };
export type { GstHead };

export interface GstRegisterInput {
  kind: GstKind;
  fromDate: string;
  toDate: string;
}

export interface GstHsnPart {
  hsnCode: string | null;
  unit: string | null;
  quantity: number;
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess: string;
}

export interface GstRegisterRow {
  invoice: string;
  /** Posting date, `YYYY-MM-DD`. */
  date: string;
  party: string;
  /** The party's GSTIN, when it is registered. */
  gstin: string | null;
  /** Unregistered, Registered Regular or Consumer. */
  gstType: string | null;
  registered: boolean;
  /** The party's state: its address's place of supply, else its GSTIN's. */
  partyState: string | null;
  /**
   * Sales only: the place of supply (the party's state; for an intra-state
   * supply to a party with no state, the company's).
   */
  placeOfSupply: string | null;
  /** By the tax charged (IGST: true; CGST/SGST: false); else by states. */
  interState: boolean | null;
  isReturn: boolean;
  /** For a return, the invoice it is against. */
  returnAgainst: string | null;
  /** The whole invoice's value (the party account's movement). */
  invoiceValue: string;
  supply: GstSupply;
  /** #52, sales: the export type (WPAY / WOPAY), else null. */
  exportType: GstExportType | null;
  /** #52: an export invoice's shipping bill, if recorded (null on notes). */
  shippingBill: GstShippingBill | null;
  /** Total GST rate of the category (0 for nil, exempt and non-GST). */
  rate: number;
  /**
   * The value the category's tax was computed on (the invoice's lines,
   * Invoice.getTaxItems), in the company currency: so its tax is its rate
   * × this value.
   */
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess: string;
  otherTax: string;
  /**
   * verifier-2 r18: what is left of the invoice value beyond the taxable
   * values and the tax: a reduction posted after tax (loyalty points
   * redeemed, an invoice-level discount, which the core does not take off
   * the tax base) or the round-off. On the invoice's largest row, so
   * taxableValue + the tax + afterTaxAdjustment = invoiceValue, over the
   * invoice's rows.
   */
  afterTaxAdjustment: string;
  /** The category's items by HSN code and unit, adding up to the row. */
  hsn: GstHsnPart[];
}

export interface GstIssue {
  invoice: string;
  code:
    | 'PLACE_OF_SUPPLY_UNKNOWN'
    | 'IGST_ON_INTRA_STATE_SUPPLY'
    | 'CGST_ON_INTER_STATE_SUPPLY'
    | 'MIXED_TAX_HEADS'
    | 'COMPANY_STATE_UNKNOWN'
    | 'AFTER_TAX_REDUCTION'
    | 'HSN_MISSING'
    | 'SHIPPING_BILL_MISSING'
    | 'TAXABLE_AMOUNT_READ'
    | 'TAXABLE_AMOUNT_NO_TAX';
  message: string;
  /** TAXABLE_AMOUNT_NO_TAX only: a supplier's bill; its amount was lower. */
  bill?: boolean;
  wasLower?: boolean;
  /** HSN_MISSING only (lead r27): the invoice line, 1-based, and its item,
   * so a page can name them in its own words. */
  line?: number;
  item?: string;
}

export interface GstAmounts {
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess: string;
  otherTax: string;
  afterTaxAdjustment: string;
}

export interface GstRegisterResult {
  kind: GstKind;
  fromDate: string;
  toDate: string;
  currency: string;
  companyGstin: string | null;
  companyState: string | null;
  /** The accounts each tax head was read from. */
  headAccounts: Record<GstHead, string[]>;
  otherTaxAccounts: string[];
  rows: GstRegisterRow[];
  issues: GstIssue[];
  total: GstAmounts & { invoices: number };
}

interface InvoiceRecord {
  name: string;
  date: string;
  party: string;
  account: string;
  returnAgainst?: string | null;
  exchangeRate?: number | null;
  day: string;
  /** #50: the party's address as the invoice was posted with it. */
  partyAddressSnapshot?: unknown;
  /** #52, sales: WPAY / WOPAY, else empty. */
  gstExport?: unknown;
}

type HeadMoney = Record<GstHead, Money>;

interface ItemPart {
  hsnCode: string | null;
  unit: string | null;
  quantity: number;
  base: Money;
  heads: HeadMoney;
}

interface Part {
  supply: GstSupply;
  rate: number;
  /** From the heads the template charges: IGST true, CGST/SGST false. */
  interState: boolean | null;
  base: Money;
  heads: HeadMoney;
  other: Money;
  /** The invoice value beyond values and tax (on the largest part only). */
  adjustment: Money;
  items: ItemPart[];
}

/** The state a GSTIN's first two digits name, if any. */
export function stateOfGstin(gstin: string | null | undefined): string | null {
  const code = (gstin ?? '').trim().slice(0, 2);
  return codeStateMap[code] ?? null;
}

/**
 * The GST place of the company: its GSTIN's state, else its address's place
 * of supply (Print Settings' address).
 */
export async function companyGstState(fyo: Fyo): Promise<{
  gstin: string | null;
  state: string | null;
}> {
  const gstin =
    String(
      ((await fyo.getValue(ModelNameEnum.AccountingSettings, 'gstin')) as
        | string
        | undefined) ?? ''
    )
      .trim()
      .toUpperCase() || null;
  let state = stateOfGstin(gstin);
  if (!state) {
    const address = (await fyo.getValue(
      ModelNameEnum.PrintSettings,
      'address'
    )) as string | undefined;
    if (address) {
      state =
        ((await fyo.getValue(ModelNameEnum.Address, address, 'pos')) as
          | string
          | undefined) || null;
    }
  }
  return { gstin, state };
}

export async function getGstRegister(
  fyo: Fyo,
  input: GstRegisterInput
): Promise<GstRegisterResult> {
  const { fromDate, toDate, kind } = input;
  if (!isCalendarDateString(fromDate) || !isCalendarDateString(toDate)) {
    throw new ValidationError(
      `fromDate and toDate must be YYYY-MM-DD (got ${String(
        fromDate
      )}, ${String(toDate)}).`
    );
  }
  if (fromDate > toDate) {
    throw new ValidationError(`fromDate is after toDate.`);
  }
  if (kind !== 'sales' && kind !== 'purchase') {
    throw new ValidationError(`kind must be sales or purchase.`);
  }

  const sales = kind === 'sales';
  const schemaName = sales
    ? ModelNameEnum.SalesInvoice
    : ModelNameEnum.PurchaseInvoice;
  const currency = (fyo.singles.SystemSettings?.currency as string) || '';
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const out = (m: Money) => m.round(decimals);
  const zero = () => fyo.pesa(0);
  const zeroHeads = (): HeadMoney => ({
    igst: zero(),
    cgst: zero(),
    sgst: zero(),
    cess: zero(),
  });

  // The chart, for the heads; the tax accounts: every template's, and every
  // account a head names.
  const headOf = await gstHeadMap(fyo);
  const templateAccounts = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
        fields: ['account'],
      })) as { account: string }[]
    ).map((d) => d.account)
  );
  const otherTaxAccounts = [...templateAccounts]
    .filter((a) => !headOf.has(a))
    .sort();
  const headAccounts = Object.fromEntries(
    GST_HEADS.map((h) => [
      h,
      [...headOf.entries()]
        .filter(([, x]) => x === h)
        .map(([a]) => a)
        .sort(),
    ])
  ) as Record<GstHead, string[]>;

  const company = await companyGstState(fyo);
  const partyCache = new Map<
    string,
    {
      gstin: string | null;
      gstType: string | null;
      state: string | null;
      country: string | null;
    }
  >();
  const partyInfo = async (party: string) => {
    if (!partyCache.has(party)) {
      const p = (await fyo.db.get(ModelNameEnum.Party, party)) as Record<
        string,
        unknown
      >;
      const gstin =
        String(p.gstin ?? '')
          .trim()
          .toUpperCase() || null;
      let state: string | null = null;
      let country: string | null = null;
      if (p.address) {
        state =
          ((await fyo.getValue(
            ModelNameEnum.Address,
            String(p.address),
            'pos'
          )) as string | undefined) || null;
        country =
          ((await fyo.getValue(
            ModelNameEnum.Address,
            String(p.address),
            'country'
          )) as string | undefined) || null;
      }
      state ??= stateOfGstin(gstin);
      partyCache.set(party, {
        gstin,
        gstType: (p.gstType as string | undefined) || null,
        state,
        country,
      });
    }
    return partyCache.get(party)!;
  };

  const invoices = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'party',
        'account',
        'returnAgainst',
        'exchangeRate',
        'partyAddressSnapshot',
        // #52: an Indian sales invoice's export type (not on purchases).
        ...(sales && hasIndiaExports(fyo) ? ['gstExport'] : []),
      ],
      filters: { submitted: true, cancelled: false },
    })) as unknown as Omit<InvoiceRecord, 'day'>[]
  )
    .map((r) => ({ ...r, day: calendarDateString(r.date) ?? '' }))
    .filter((r) => r.day >= fromDate && r.day <= toDate)
    .sort((a, b) =>
      a.day === b.day ? (a.name < b.name ? -1 : 1) : a.day < b.day ? -1 : 1
    );

  const rows: GstRegisterRow[] = [];
  const issues: GstIssue[] = [];
  const total = {
    base: zero(),
    heads: zeroHeads(),
    other: zero(),
    adjustment: zero(),
  };
  if (!company.state && invoices.length) {
    issues.push({
      invoice: '',
      code: 'COMPANY_STATE_UNKNOWN',
      message:
        "The company's state is not known: set its GSTIN (update_accounting_settings gstin) or its address (set_company_contact). Supplies charged no GST cannot be told inter-state from intra-state.",
    });
  }

  // #52: the shipping bills recorded, by invoice (one per invoice). Only
  // an uncancelled invoice is read above, so a cancelled one's bill, which
  // it keeps, reaches no row (lead r45 2).
  const bills = new Map<string, GstShippingBill>();
  if (sales && hasIndiaExports(fyo)) {
    for (const b of (await fyo.db.getAllRaw(ModelNameEnum.ShippingBill, {
      fields: ['name', 'salesInvoice', 'portCode', 'billNumber', 'billDate'],
    })) as Record<string, unknown>[]) {
      bills.set(String(b.salesInvoice), {
        name: String(b.name),
        portCode: String(b.portCode ?? ''),
        billNumber: String(b.billNumber ?? ''),
        billDate: calendarDateString(b.billDate) ?? '',
      });
    }
  }

  for (const record of invoices) {
    const ledger = (await fyo.db.getAllRaw(
      ModelNameEnum.AccountingLedgerEntry,
      {
        fields: ['account', 'debit', 'credit'],
        filters: {
          referenceType: schemaName,
          referenceName: record.name,
          reverted: false,
        },
      }
    )) as { account: string; debit: string; credit: string }[];
    let gross = zero();
    const heads = zeroHeads();
    let other = zero();
    for (const row of ledger) {
      // Sales: Dr party, Cr tax. Purchases: Cr party, Dr tax.
      const dr = fyo.pesa(row.debit ?? 0).sub(row.credit ?? 0);
      const signed = sales ? dr.neg() : dr;
      if (row.account === record.account) gross = gross.sub(signed);
      const head = headOf.get(row.account);
      if (head) heads[head] = heads[head].add(signed);
      else if (templateAccounts.has(row.account)) other = other.add(signed);
    }
    const invoice = (await fyo.doc.getDoc(schemaName, record.name)) as Invoice;
    // Issue 413: Frappe Books stored a wrong total for some notes, and a file
    // that was opened before Pacioli knew it still holds it.
    const right = await totalToMend(invoice);
    if (right) gross = right.mul(invoice.exchangeRate ?? 1);
    const net = GST_HEADS.reduce((a, h) => a.sub(heads[h]), gross).sub(other);
    const readAnew = await readAnewIssue(invoice);
    if (readAnew)
      issues.push({
        invoice: record.name,
        code: readAnew.code,
        message: `${record.name}: ${readAnew.note}`,
        ...(readAnew.bill ? { bill: true } : {}),
        ...(readAnew.wasLower ? { wasLower: true } : {}),
      });
    const parts = await categoryParts(fyo, invoice, record, headOf);
    const split = allocate(fyo, parts, net, heads, other, round);
    const party = await partyInfo(record.party);
    // #24, lead r12: the state the invoice was posted with (its address
    // snapshot, #50), so a later change of address does not move it; the
    // live address only for an invoice posted before #50, which the models
    // guard (models/regionalModels/in/placeOfSupply.ts).
    const snapshot = parseAddressSnapshot(record.partyAddressSnapshot);
    const partyState = snapshot
      ? partyStateOf(snapshot.state, party.gstin)
      : party.state;
    const isReturn = Boolean(record.returnAgainst);
    // #52: an export (the guards at submit made it IGST-only, to a billing
    // address abroad): zero-rated, place of supply 96, inter-state.
    const exportType = sales ? exportTypeOf(record.gstExport) : null;
    const shippingBill =
      exportType && !isReturn ? bills.get(record.name) ?? null : null;
    const country = snapshot ? snapshot.country : party.country;

    for (const part of split) {
      if (exportType) part.supply = 'zeroRated';
      let interState = exportType ? true : part.interState;
      if (interState === null && partyState && company.state) {
        interState = partyState !== company.state;
      }
      let placeOfSupply: string | null = null;
      if (exportType) {
        placeOfSupply = EXPORT_PLACE_OF_SUPPLY;
      } else if (sales) {
        placeOfSupply =
          partyState ?? (interState === false ? company.state ?? null : null);
        if (!placeOfSupply) {
          issues.push({
            invoice: record.name,
            code: 'PLACE_OF_SUPPLY_UNKNOWN',
            message: `${record.name}: the place of supply is not known; give ${
              record.party
            } an address with its state, or its GSTIN.${
              isForeignCountry(country)
                ? ` Its billing address is in ${String(
                    country
                  )}: if this is an export, set gstExport (WPAY or WOPAY) on the invoice.`
                : ''
            }`,
          });
        }
      }
      if (
        !exportType &&
        part.interState === true &&
        partyState &&
        company.state &&
        partyState === company.state
      ) {
        issues.push({
          invoice: record.name,
          code: 'IGST_ON_INTRA_STATE_SUPPLY',
          message: `${record.name}: IGST charged, but ${record.party} and the company are both in ${company.state}.`,
        });
      }
      if (
        !exportType &&
        part.interState === false &&
        partyState &&
        company.state &&
        partyState !== company.state
      ) {
        issues.push({
          invoice: record.name,
          code: 'CGST_ON_INTER_STATE_SUPPLY',
          message: `${record.name}: CGST/SGST charged, but ${record.party} is in ${partyState} and the company in ${company.state}.`,
        });
      }

      rows.push({
        invoice: record.name,
        date: record.day,
        party: record.party,
        gstin: party.gstin,
        gstType: party.gstType,
        registered: Boolean(party.gstin),
        partyState: partyState,
        placeOfSupply,
        interState,
        isReturn,
        returnAgainst: record.returnAgainst || null,
        invoiceValue: out(gross),
        supply: part.supply,
        exportType,
        shippingBill,
        rate: part.rate,
        taxableValue: out(part.base),
        igst: out(part.heads.igst),
        cgst: out(part.heads.cgst),
        sgst: out(part.heads.sgst),
        cess: out(part.heads.cess),
        otherTax: out(part.other),
        afterTaxAdjustment: out(part.adjustment),
        hsn: hsnParts(fyo, part, round).map((h) => ({
          hsnCode: h.hsnCode,
          unit: h.unit,
          quantity: h.quantity,
          taxableValue: out(h.base),
          igst: out(h.heads.igst),
          cgst: out(h.heads.cgst),
          sgst: out(h.heads.sgst),
          cess: out(h.heads.cess),
        })),
      });
      total.base = total.base.add(part.base);
      for (const h of GST_HEADS)
        total.heads[h] = total.heads[h].add(part.heads[h]);
      total.other = total.other.add(part.other);
      total.adjustment = total.adjustment.add(part.adjustment);
    }

    // More than a round-off (at most half a rupee each way) is a reduction
    // posted after tax: the preparer should know the value differs.
    const adjustment = split.reduce((a, p) => a.add(p.adjustment), zero());
    // Not where no tax was posted at all: that is said above.
    if (adjustment.abs().gte(1) && readAnew?.code !== TAXABLE_AMOUNT_NO_TAX) {
      issues.push({
        invoice: record.name,
        code: 'AFTER_TAX_REDUCTION',
        message: `${record.name}: ${out(
          adjustment.neg()
        )} of the invoice value is neither taxable value nor GST (loyalty points redeemed, an invoice-level discount, which the tax was not reduced by): the taxable value is what the tax was charged on, ${out(
          split.reduce((a, p) => a.add(p.base), zero())
        )}.`,
      });
    }

    const mixed = split.find(
      (p) =>
        !p.heads.igst.isZero() &&
        !(p.heads.cgst.isZero() && p.heads.sgst.isZero())
    );
    if (mixed) {
      issues.push({
        invoice: record.name,
        code: 'MIXED_TAX_HEADS',
        message: `${record.name}: one category carries both IGST and CGST/SGST.`,
      });
    }

    // #24, lead r26: one issue per sales line with no HSN/SAC code, so
    // GSTR-3B's warnings (the register's issues) show it too. A line with no
    // tax template is non-GST and needs none; purchases go in no return's
    // HSN table.
    if (sales) {
      ((invoice.items ?? []) as Doc[]).forEach((line, i) => {
        if (!line.tax || hsnCodeOf(line.hsnCode)) return;
        issues.push({
          invoice: record.name,
          code: 'HSN_MISSING',
          message: `${record.name}: line ${i + 1} (${String(
            line.item ?? ''
          )}) has no HSN/SAC code; GSTR-1 table 12 lists it without one.`,
          line: i + 1,
          item: String(line.item ?? ''),
        });
      });
    }

    // #52: a goods export (a line whose HSN/SAC is not a service code,
    // 99…; a line with none counts as goods) without a shipping bill. It
    // posted (the bill usually comes later); 6A lists it with the bill
    // blank (plan Q3) until one is recorded.
    if (exportType && !isReturn && !shippingBill) {
      const goods = ((invoice.items ?? []) as Doc[]).findIndex(
        (line) => !(hsnCodeOf(line.hsnCode) ?? '').startsWith('99')
      );
      if (goods >= 0) {
        issues.push({
          invoice: record.name,
          code: 'SHIPPING_BILL_MISSING',
          message: `${record.name}: an export of goods (line ${
            goods + 1
          }, ${String(
            ((invoice.items ?? []) as Doc[])[goods].item ?? ''
          )}) with no shipping bill recorded; GSTR-1 table 6A needs its port code, number and date. Record it with set_shipping_bill once the bill is filed.`,
          line: goods + 1,
          item: String(((invoice.items ?? []) as Doc[])[goods].item ?? ''),
        });
      }
    }
  }

  return {
    kind,
    fromDate,
    toDate,
    currency,
    companyGstin: company.gstin,
    companyState: company.state,
    headAccounts,
    otherTaxAccounts,
    rows,
    issues,
    total: {
      invoices: invoices.length,
      taxableValue: out(total.base),
      igst: out(total.heads.igst),
      cgst: out(total.heads.cgst),
      sgst: out(total.heads.sgst),
      cess: out(total.heads.cess),
      otherTax: out(total.other),
      afterTaxAdjustment: out(total.adjustment),
    },
  };
}

/**
 * Taxable value and tax per category from the invoice's items, in the
 * company currency, unrounded. Mirrors Invoice.getTaxItems (a return's
 * amounts are negative; the item discount comes off the value unless it is
 * after tax).
 */
async function categoryParts(
  fyo: Fyo,
  invoice: Invoice,
  record: InvoiceRecord,
  headOf: Map<string, GstHead>
): Promise<Part[]> {
  const rate = record.exchangeRate || 1;
  const parts = new Map<string, Part>();
  const taxItems = await invoice.getTaxItems();
  let next = 0;
  const zeroHeads = (): HeadMoney => ({
    igst: fyo.pesa(0),
    cgst: fyo.pesa(0),
    sgst: fyo.pesa(0),
    cess: fyo.pesa(0),
  });
  const state = invoice.taxBaseState;
  for (const [index, item] of ((invoice.items ?? []) as Doc[]).entries()) {
    const template = item.tax as string | undefined;
    let base = fyo.pesa(0);
    const heads = zeroHeads();
    let other = fyo.pesa(0);
    let supply: GstSupply = 'nonGst';
    let gstRate = 0;
    let interState: boolean | null = null;
    if (template) {
      const details = ((await invoice.getTax(template)).details ?? []) as Doc[];
      let onHead = false;
      for (let i = 0; i < details.length; i++) {
        const taxItem = taxItems[next++];
        if (i === 0) base = taxItem.fullAmount;
        const head = headOf.get(String(details[i].account));
        if (head) {
          onHead = true;
          heads[head] = heads[head].add(taxItem.taxAmount);
          gstRate += head === 'cess' ? 0 : Number(details[i].rate ?? 0);
          if (head === 'igst') interState = true;
          if (head === 'cgst' || head === 'sgst') interState ??= false;
        } else {
          other = other.add(taxItem.taxAmount);
        }
      }
      supply = gstRate > 0 ? 'taxable' : onHead ? 'nil' : 'exempt';
    } else {
      // #122: less its share of the invoice's discounts, as a taxed line's.
      base = invoice.lineTaxBase(
        item as Parameters<Invoice['lineTaxBase']>[0],
        state.lines[index]
      );
    }
    gstRate = Math.round(gstRate * 10000) / 10000;

    const key = `${supply}|${gstRate}|${String(interState)}`;
    const part = parts.get(key) ?? {
      supply,
      rate: gstRate,
      interState,
      base: fyo.pesa(0),
      heads: zeroHeads(),
      other: fyo.pesa(0),
      adjustment: fyo.pesa(0),
      items: [],
    };
    const b = inBooks(base, rate);
    part.base = part.base.add(b);
    const itemHeads = zeroHeads();
    for (const h of GST_HEADS) {
      itemHeads[h] = inBooks(heads[h], rate);
      part.heads[h] = part.heads[h].add(itemHeads[h]);
    }
    part.other = part.other.add(inBooks(other, rate));
    let quantity = Number(item.quantity ?? 0);
    if (invoice.isReturn && quantity > 0) quantity = -quantity;
    part.items.push({
      hsnCode: hsnCodeOf(item.hsnCode),
      unit: (item.unit as string | undefined) || null,
      quantity,
      base: b,
      heads: itemHeads,
    });
    parts.set(key, part);
  }
  return [...parts.values()];
}

/**
 * An invoice line's HSN/SAC code. The line stores it as an integer
 * (InvoiceItem.hsnCode is Int, upstream), so 0401 is kept as 401. HSN and
 * SAC codes have an even number of digits (2, 4, 6 or 8): an odd count
 * lost its leading zero, which is put back.
 */
export function hsnCodeOf(value: unknown): string | null {
  if (value === undefined || value === null || value === '' || value === 0) {
    return null;
  }
  const code = String(value).trim();
  return /^[0-9]+$/.test(code) && code.length % 2 === 1 ? `0${code}` : code;
}

/**
 * Rounds each part and puts what is left of the ledger's figures on the part
 * with the largest amount, so the parts add up to them. The values stay
 * as taxed: what the ledger's net has beyond them is the largest part's
 * `adjustment` (verifier-2 r18).
 */
function allocate(
  fyo: Fyo,
  parts: Part[],
  net: Money,
  heads: HeadMoney,
  other: Money,
  round: (m: Money) => Money
): Part[] {
  if (!parts.length) {
    return [
      {
        supply: 'nonGst',
        rate: 0,
        interState: null,
        base: net,
        heads,
        other,
        adjustment: fyo.pesa(0),
        items: [],
      },
    ];
  }

  const rounded = parts.map((p) => ({
    ...p,
    base: round(p.base),
    heads: Object.fromEntries(
      GST_HEADS.map((h) => [h, round(p.heads[h])])
    ) as HeadMoney,
    other: round(p.other),
  }));
  const largest = (get: (p: Part) => Money) =>
    rounded.reduce((best, p) => (get(p).abs().gt(get(best).abs()) ? p : best));

  // verifier-2 r18: a value stays what the tax was computed on. What the
  // ledger's net (the invoice value less every tax) has beyond the values
  // is an after-tax reduction or the round-off, kept apart.
  const netLeft = rounded.reduce((a, p) => a.sub(p.base), net);
  if (!netLeft.isZero()) {
    const p = largest((x) => x.base);
    p.adjustment = netLeft;
  }
  for (const h of GST_HEADS) {
    const left = rounded.reduce((a, p) => a.sub(p.heads[h]), heads[h]);
    if (!left.isZero()) {
      const p = largest((x) => x.heads[h]);
      p.heads[h] = p.heads[h].add(left);
    }
  }
  const otherLeft = rounded.reduce((a, p) => a.sub(p.other), other);
  if (!otherLeft.isZero()) {
    const p = largest((x) => x.other);
    p.other = p.other.add(otherLeft);
  }
  return rounded;
}

/**
 * A part's items by HSN code and unit, its (ledger) figures spread over them
 * by their own computed share, rounded, the rest on the largest, so they add
 * up to the part.
 */
function hsnParts(
  fyo: Fyo,
  part: Part,
  round: (m: Money) => Money
): ItemPart[] {
  const groups = new Map<string, ItemPart>();
  for (const i of part.items) {
    const key = `${i.hsnCode ?? ''}|${i.unit ?? ''}`;
    const g = groups.get(key) ?? {
      hsnCode: i.hsnCode,
      unit: i.unit,
      quantity: 0,
      base: fyo.pesa(0),
      heads: {
        igst: fyo.pesa(0),
        cgst: fyo.pesa(0),
        sgst: fyo.pesa(0),
        cess: fyo.pesa(0),
      },
    };
    g.quantity += i.quantity;
    g.base = g.base.add(i.base);
    for (const h of GST_HEADS) g.heads[h] = g.heads[h].add(i.heads[h]);
    groups.set(key, g);
  }
  const list = [...groups.values()];
  if (!list.length) {
    return [
      {
        hsnCode: null,
        unit: null,
        quantity: 0,
        base: part.base,
        heads: { ...part.heads },
      },
    ];
  }
  // Shares from the computed figures, before they are replaced.
  const shares = list.map((g) => ({ base: g.base, heads: { ...g.heads } }));
  const spread = (
    target: Money,
    share: (i: number) => Money,
    set: (g: ItemPart, m: Money) => void
  ) => {
    const sum = list.reduce((a, _, i) => a.add(share(i)), fyo.pesa(0));
    const values = list.map((_, i) =>
      sum.isZero() ? fyo.pesa(0) : round(target.mul(share(i)).div(sum))
    );
    const left = values.reduce((a, v) => a.sub(v), target);
    if (!left.isZero()) {
      let big = 0;
      list.forEach((_, i) => {
        if (share(i).abs().gt(share(big).abs())) big = i;
      });
      values[big] = values[big].add(left);
    }
    list.forEach((g, i) => set(g, values[i]));
  };
  spread(
    part.base,
    (i) => shares[i].base,
    (g, m) => {
      g.base = m;
    }
  );
  for (const h of GST_HEADS) {
    const computed = shares.reduce((a, s) => a.add(s.heads[h]), fyo.pesa(0));
    // A head the items computed none of follows the taxable value.
    spread(
      part.heads[h],
      (i) => (computed.isZero() ? shares[i].base : shares[i].heads[h]),
      (g, m) => {
        g.heads[h] = m;
      }
    );
  }
  return list;
}
