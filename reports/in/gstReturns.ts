/**
 * Pacioli (#24): GSTR-1 and the figures of GSTR-3B, from the GST register
 * (reports/in/gstRegister.ts), so both equal the ledger's tax movement.
 * Preview, needs local review. Read-only.
 *
 * GSTR-1 (outward supplies), by the tables of the return:
 * - 4A `b2b`: to registered persons (the party has a GSTIN), per invoice
 *   and rate;
 * - 5 `b2cl`: to unregistered persons, inter-state, invoice value above
 *   ₹1,00,000 (₹2,50,000 for invoices before 2024-08-01), per invoice and
 *   rate;
 * - 7 `b2cs`: the other supplies to unregistered persons (and their credit
 *   and debit notes), per place of supply, rate and inter/intra-state;
 * - 6A `exp` (#52): exports (zero-rated, `gstExport` WPAY / WOPAY), per
 *   invoice and rate, with the shipping bill when recorded (blank until
 *   then: SHIPPING_BILL_MISSING), in INR at the invoice's own rate (Q2);
 * - 9B `cdnr`: credit and debit notes to registered persons;
 *   `cdnur`: to unregistered persons, against a B2CL invoice (`urType`
 *   B2CL) or an export (#52: EXPWP / EXPWOP, the note's export type);
 * - 8 `nil`: nil rated, exempted and non-GST supplies, inter/intra-state ×
 *   registered/unregistered;
 * - 12 `hsn`: per HSN code, unit and rate.
 * Credit notes count negative, so every table adds up to the register.
 * Supplies to SEZ and deemed exports (6B, 6C), advances (11), amendments
 * (9A, 9C, 10) and the documents issued (13) are not filled: Pacioli
 * records none of them. Exports are in 6A and 12 (HSN) only, never in
 * B2B, B2CL, B2CS or 8.
 *
 * GSTR-3B (the summary return) reads `getGstr3bFigures`: 3.1(a), (b)
 * (#52: exports, WPAY and WOPAY, net of their notes), (c), (e) from sales;
 * 4(A)(5) and 5 from purchases. The form is IN-GSTR-3B
 * (regional/forms/inGstr3b.ts).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { calendarDateString } from 'models/posting/postingContent';
import { getCurrencyMinorUnit } from 'utils/currency';
import type { GstExportType } from 'models/regionalModels/in/exports';
import {
  GST_HEADS,
  GstIssue,
  GstRegisterRow,
  getGstRegister,
} from './gstRegister';

/** Rule 59 / Notification 12/2024-CT: B2CL from 2024-08-01. */
export const B2CL_THRESHOLD_FROM = '2024-08-01';
export function b2clThreshold(date: string): number {
  return date >= B2CL_THRESHOLD_FROM ? 100000 : 250000;
}

interface Tax {
  taxableValue: string;
  igst: string;
  cgst: string;
  sgst: string;
  cess: string;
}

export interface Gstr1Invoice extends Tax {
  gstin: string | null;
  party: string;
  invoice: string;
  date: string;
  invoiceValue: string;
  placeOfSupply: string | null;
  reverseCharge: 'N';
  rate: number;
}

export interface Gstr1Note extends Gstr1Invoice {
  /** C: credit note (a sales return). */
  noteType: 'C';
  against: string | null;
  /**
   * `cdnur` only: the unregistered type of the invoice it is against, B2CL,
   * or (#52) EXPWP / EXPWOP for an export's note.
   */
  urType?: 'B2CL' | 'EXPWP' | 'EXPWOP';
}

/** #52: GSTR-1 table 6A, an export invoice at one rate. */
export interface Gstr1Export extends Tax {
  exportType: GstExportType;
  invoice: string;
  date: string;
  invoiceValue: string;
  /** Always 96-Other Countries. */
  placeOfSupply: string | null;
  portCode: string | null;
  shippingBillNo: string | null;
  shippingBillDate: string | null;
  rate: number;
}

export interface Gstr1B2cs extends Tax {
  placeOfSupply: string | null;
  interState: boolean | null;
  rate: number;
}

export interface Gstr1Nil {
  interState: boolean;
  registered: boolean;
  description: string;
  nil: string;
  exempt: string;
  nonGst: string;
}

export interface Gstr1Hsn extends Tax {
  hsnCode: string | null;
  unit: string | null;
  quantity: number;
  rate: number;
  totalValue: string;
}

export interface SectionTotal extends Tax {
  rows: number;
}

export interface Gstr1Result {
  fromDate: string;
  toDate: string;
  currency: string;
  companyGstin: string | null;
  companyState: string | null;
  b2b: Gstr1Invoice[];
  b2cl: Gstr1Invoice[];
  b2cs: Gstr1B2cs[];
  exp: Gstr1Export[];
  cdnr: Gstr1Note[];
  cdnur: Gstr1Note[];
  nil: Gstr1Nil[];
  hsn: Gstr1Hsn[];
  totals: Record<
    'b2b' | 'b2cl' | 'b2cs' | 'exp' | 'cdnr' | 'cdnur' | 'hsn',
    SectionTotal
  > & {
    nil: { nil: string; exempt: string; nonGst: string };
  };
  /** Every table together = the register's sales total. */
  total: Tax & { otherTax: string };
  notFilled: { table: string; reason: string }[];
  issues: GstIssue[];
}

const NOT_FILLED = [
  {
    table: '6B/6C',
    reason:
      'supplies to SEZ units and developers, and deemed exports: not recorded as such (exports are in 6A)',
  },
  {
    table: '11',
    reason: 'advances received and adjusted: GST on advances is not recorded',
  },
  {
    table: '9A/9C/10',
    reason:
      'amendments: a posted invoice is changed only by a credit or debit note, and a note only by another note',
  },
  { table: '13', reason: 'documents issued: not yet counted' },
  {
    table: '14/15',
    reason: 'supplies through e-commerce operators: not recorded',
  },
];

export async function getGstr1(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<Gstr1Result> {
  const reg = await getGstRegister(fyo, { kind: 'sales', fromDate, toDate });
  const p = (v: string | number) => fyo.pesa(v);
  const decimals = getCurrencyMinorUnit(reg.currency)?.decimals ?? 2;
  const out = (m: Money) => m.round(decimals);
  const tax = (r: Tax): Tax => ({
    taxableValue: r.taxableValue,
    igst: r.igst,
    cgst: r.cgst,
    sgst: r.sgst,
    cess: r.cess,
  });

  // The original invoice of each credit note: date and value (it may lie
  // before the period).
  const originals = new Map<string, { date: string; value: Money }>();
  const original = async (name: string) => {
    if (!originals.has(name)) {
      const raw = (await fyo.db.get(ModelNameEnum.SalesInvoice, name, [
        'date',
        'baseGrandTotal',
      ])) as { date: unknown; baseGrandTotal: unknown };
      originals.set(name, {
        date: calendarDateString(raw.date) ?? '',
        value: p(String(raw.baseGrandTotal ?? 0)).abs(),
      });
    }
    return originals.get(name)!;
  };
  const isB2cl = (date: string, value: Money, interState: boolean | null) =>
    interState === true && value.abs().gt(b2clThreshold(date));

  const b2b: Gstr1Invoice[] = [];
  const b2cl: Gstr1Invoice[] = [];
  const exp: Gstr1Export[] = [];
  const cdnr: Gstr1Note[] = [];
  const cdnur: Gstr1Note[] = [];
  const b2csMap = new Map<string, Gstr1B2cs & { m: Record<string, Money> }>();
  const nilMap = new Map<string, Gstr1Nil & { m: Record<string, Money> }>();
  const hsnMap = new Map<string, { row: Gstr1Hsn; m: Record<string, Money> }>();
  const zeroTax = () => ({
    taxableValue: p(0),
    igst: p(0),
    cgst: p(0),
    sgst: p(0),
    cess: p(0),
  });
  const addTax = (m: Record<string, Money>, r: Tax) => {
    for (const k of ['taxableValue', ...GST_HEADS] as (keyof Tax)[])
      m[k] = m[k].add(r[k]);
  };

  const invoiceRow = (r: GstRegisterRow): Gstr1Invoice => ({
    gstin: r.gstin,
    party: r.party,
    invoice: r.invoice,
    date: r.date,
    invoiceValue: r.invoiceValue,
    placeOfSupply: r.placeOfSupply,
    reverseCharge: 'N',
    rate: r.rate,
    ...tax(r),
  });

  for (const r of reg.rows) {
    if (r.supply === 'zeroRated') {
      // #52: exports: 6A, their notes 9B cdnur (EXPWP / EXPWOP); never
      // B2B, B2CL, B2CS or 8. In 12 (HSN) below like any supply.
      const type = r.exportType ?? 'WPAY';
      if (r.isReturn) {
        cdnur.push({
          ...invoiceRow(r),
          noteType: 'C',
          against: r.returnAgainst,
          urType: type === 'WOPAY' ? 'EXPWOP' : 'EXPWP',
        });
      } else {
        exp.push({
          exportType: type,
          invoice: r.invoice,
          date: r.date,
          invoiceValue: r.invoiceValue,
          placeOfSupply: r.placeOfSupply,
          portCode: r.shippingBill?.portCode ?? null,
          shippingBillNo: r.shippingBill?.billNumber ?? null,
          shippingBillDate: r.shippingBill?.billDate ?? null,
          rate: r.rate,
          ...tax(r),
        });
      }
    } else if (r.supply !== 'taxable') {
      const interState = r.interState === true;
      const key = `${String(interState)}|${String(r.registered)}`;
      const e = nilMap.get(key) ?? {
        interState,
        registered: r.registered,
        description: `${interState ? 'Inter' : 'Intra'}-state supplies to ${
          r.registered ? 'registered' : 'unregistered'
        } persons`,
        nil: '',
        exempt: '',
        nonGst: '',
        m: { nil: p(0), exempt: p(0), nonGst: p(0) },
      };
      e.m[r.supply] = e.m[r.supply].add(r.taxableValue);
      nilMap.set(key, e);
    } else if (r.isReturn) {
      const note: Gstr1Note = {
        ...invoiceRow(r),
        noteType: 'C',
        against: r.returnAgainst,
      };
      if (r.registered) cdnr.push(note);
      else {
        const o = r.returnAgainst ? await original(r.returnAgainst) : null;
        if (o && isB2cl(o.date, o.value, r.interState))
          cdnur.push({ ...note, urType: 'B2CL' });
        else b2cs(r);
      }
    } else if (r.registered) b2b.push(invoiceRow(r));
    else if (isB2cl(r.date, p(r.invoiceValue), r.interState))
      b2cl.push(invoiceRow(r));
    else b2cs(r);

    if (r.supply !== 'nonGst') {
      for (const h of r.hsn) {
        const key = `${h.hsnCode ?? ''}|${h.unit ?? ''}|${r.rate}`;
        const e = hsnMap.get(key) ?? {
          row: {
            hsnCode: h.hsnCode,
            unit: h.unit,
            quantity: 0,
            rate: r.rate,
            totalValue: '',
            taxableValue: '',
            igst: '',
            cgst: '',
            sgst: '',
            cess: '',
          },
          m: zeroTax(),
        };
        e.row.quantity += h.quantity;
        addTax(e.m, h);
        hsnMap.set(key, e);
      }
    }
  }

  function b2cs(r: GstRegisterRow) {
    const key = `${r.placeOfSupply ?? ''}|${r.rate}|${String(r.interState)}`;
    const e = b2csMap.get(key) ?? {
      placeOfSupply: r.placeOfSupply,
      interState: r.interState,
      rate: r.rate,
      taxableValue: '',
      igst: '',
      cgst: '',
      sgst: '',
      cess: '',
      m: zeroTax(),
    };
    addTax(e.m, r);
    b2csMap.set(key, e);
  }

  const fin = (m: Record<string, Money>): Tax => ({
    taxableValue: out(m.taxableValue),
    igst: out(m.igst),
    cgst: out(m.cgst),
    sgst: out(m.sgst),
    cess: out(m.cess),
  });
  const b2csRows = [...b2csMap.values()]
    .sort(
      (a, b) =>
        (a.placeOfSupply ?? '').localeCompare(b.placeOfSupply ?? '') ||
        a.rate - b.rate ||
        String(a.interState).localeCompare(String(b.interState))
    )
    .map(({ m, ...rest }) => ({ ...rest, ...fin(m) }));
  const nilRows = [...nilMap.values()]
    .sort(
      (a, b) =>
        Number(b.interState) - Number(a.interState) ||
        Number(b.registered) - Number(a.registered)
    )
    .map(({ m, ...rest }) => ({
      ...rest,
      nil: out(m.nil),
      exempt: out(m.exempt),
      nonGst: out(m.nonGst),
    }));
  const hsnRows = [...hsnMap.values()]
    .sort(
      (a, b) =>
        (a.row.hsnCode ?? '').localeCompare(b.row.hsnCode ?? '') ||
        a.row.rate - b.row.rate ||
        (a.row.unit ?? '').localeCompare(b.row.unit ?? '')
    )
    .map(({ row, m }) => {
      const t = fin(m);
      const totalValue = GST_HEADS.reduce(
        (a, h) => a.add(m[h]),
        m.taxableValue
      );
      return {
        ...row,
        quantity: Math.round(row.quantity * 1e6) / 1e6,
        ...t,
        totalValue: out(totalValue),
      };
    });

  const sectionTotal = (rows: Tax[]): SectionTotal => {
    const m = zeroTax();
    for (const r of rows) addTax(m, r);
    return { rows: rows.length, ...fin(m) };
  };
  const nilTotal = { nil: p(0), exempt: p(0), nonGst: p(0) };
  for (const r of nilRows) {
    nilTotal.nil = nilTotal.nil.add(r.nil);
    nilTotal.exempt = nilTotal.exempt.add(r.exempt);
    nilTotal.nonGst = nilTotal.nonGst.add(r.nonGst);
  }

  // #24, lead r26: HSN_MISSING is the register's now (one per sales line),
  // so it is in reg.issues and not added again here.
  const issues = [...reg.issues];

  return {
    fromDate,
    toDate,
    currency: reg.currency,
    companyGstin: reg.companyGstin,
    companyState: reg.companyState,
    b2b,
    b2cl,
    b2cs: b2csRows,
    exp,
    cdnr,
    cdnur,
    nil: nilRows,
    hsn: hsnRows,
    totals: {
      b2b: sectionTotal(b2b),
      b2cl: sectionTotal(b2cl),
      b2cs: sectionTotal(b2csRows),
      exp: sectionTotal(exp),
      cdnr: sectionTotal(cdnr),
      cdnur: sectionTotal(cdnur),
      hsn: sectionTotal(hsnRows),
      nil: {
        nil: out(nilTotal.nil),
        exempt: out(nilTotal.exempt),
        nonGst: out(nilTotal.nonGst),
      },
    },
    total: {
      taxableValue: reg.total.taxableValue,
      igst: reg.total.igst,
      cgst: reg.total.cgst,
      sgst: reg.total.sgst,
      cess: reg.total.cess,
      otherTax: reg.total.otherTax,
    },
    notFilled: NOT_FILLED,
    issues,
  };
}

export interface Gstr3bFigures {
  outward: {
    taxable: Tax;
    /** #52, 3.1(b): exports (WPAY and WOPAY), net of their notes. */
    zeroRated: Tax;
    nilExempt: { taxableValue: string };
    nonGst: { taxableValue: string };
  };
  itc: { all: Omit<Tax, 'taxableValue'> };
  inward: {
    nilExempt: { interState: string; intraState: string };
    nonGst: { interState: string; intraState: string };
  };
  issues: GstIssue[];
  /**
   * For the preparer, beside the figures (the form engine shows them as the
   * form's `warnings`): journal entries on the GST accounts in the period,
   * which the return leaves out, and the register's issues.
   */
  warnings: Gstr3bWarning[];
}

export interface Gstr3bWarning {
  code: 'GST_JOURNAL_ENTRIES' | GstIssue['code'];
  message: string;
  invoice?: string;
  /** HSN_MISSING: the line (1-based) and its item, as the register's issue. */
  line?: number;
  item?: string;
  /** TAXABLE_AMOUNT_NO_TAX: as the register's issue. */
  bill?: boolean;
  wasLower?: boolean;
  /** GST_JOURNAL_ENTRIES: the entries, their count and their rows' totals. */
  journalEntries?: string[];
  count?: number;
  debit?: string;
  credit?: string;
}

/**
 * Posted journal entries dated in the period with a live row on a GST head
 * account (lead r11): a payment of tax, a reversal of credit, a correction.
 * GSTR-3B reads posted invoices only, so they are not in it; the preparer
 * is told how many and for how much.
 */
async function gstJournalEntries(
  fyo: Fyo,
  accounts: string[],
  fromDate: string,
  toDate: string,
  decimals: number
): Promise<Gstr3bWarning | null> {
  if (!accounts.length) return null;
  const inPeriod = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name', 'date'],
        filters: { submitted: true, cancelled: false },
      })) as { name: string; date: unknown }[]
    )
      .filter((r) => {
        const day = calendarDateString(r.date as string) ?? '';
        return day >= fromDate && day <= toDate;
      })
      .map((r) => r.name)
  );
  if (!inPeriod.size) return null;
  const heads = new Set(accounts);
  const rows = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['referenceName', 'account', 'debit', 'credit'],
      filters: { referenceType: ModelNameEnum.JournalEntry, reverted: false },
    })) as {
      referenceName: string;
      account: string;
      debit: string;
      credit: string;
    }[]
  ).filter((r) => inPeriod.has(r.referenceName) && heads.has(r.account));
  if (!rows.length) return null;
  const names = [...new Set(rows.map((r) => r.referenceName))].sort();
  const debit = rows
    .reduce((a, r) => a.add(r.debit ?? 0), fyo.pesa(0))
    .round(decimals);
  const credit = rows
    .reduce((a, r) => a.add(r.credit ?? 0), fyo.pesa(0))
    .round(decimals);
  const shown = names.slice(0, 5).join(', ');
  const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
  return {
    code: 'GST_JOURNAL_ENTRIES',
    message: `${names.length} journal entr${
      names.length === 1 ? 'y' : 'ies'
    } in the period post${
      names.length === 1 ? 's' : ''
    } to the GST accounts (debit ${debit}, credit ${credit}): ${shown}${more}. GSTR-3B is read from posted invoices only, so they are not in it: check whether any belongs in the return (a reversal of credit, a correction) before filing.`,
    journalEntries: names,
    count: names.length,
    debit,
    credit,
  };
}

/** The figures GSTR-3B's lines read (statement `gstr3b` of the form engine). */
export async function getGstr3bFigures(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<Gstr3bFigures> {
  const sales = await getGstRegister(fyo, { kind: 'sales', fromDate, toDate });
  const purchases = await getGstRegister(fyo, {
    kind: 'purchase',
    fromDate,
    toDate,
  });
  const decimals = getCurrencyMinorUnit(sales.currency)?.decimals ?? 2;
  const je = await gstJournalEntries(
    fyo,
    [
      ...new Set([
        ...Object.values(sales.headAccounts).flat(),
        ...Object.values(purchases.headAccounts).flat(),
      ]),
    ],
    fromDate,
    toDate,
    decimals
  );
  const out = (m: Money) => m.round(decimals);
  const p = (v: string | number) => fyo.pesa(v);
  const sum = (rows: GstRegisterRow[], k: keyof Tax) =>
    out(rows.reduce((a, r) => a.add(r[k]), p(0)));

  const taxable = sales.rows.filter((r) => r.supply === 'taxable');
  const zeroRated = sales.rows.filter((r) => r.supply === 'zeroRated');
  const nilExempt = sales.rows.filter(
    (r) => r.supply === 'nil' || r.supply === 'exempt'
  );
  const nonGst = sales.rows.filter((r) => r.supply === 'nonGst');
  const inNil = purchases.rows.filter(
    (r) => r.supply === 'nil' || r.supply === 'exempt'
  );
  const inNon = purchases.rows.filter((r) => r.supply === 'nonGst');
  const inter = (rows: GstRegisterRow[]) =>
    rows.filter((r) => r.interState === true);
  const intra = (rows: GstRegisterRow[]) =>
    rows.filter((r) => r.interState !== true);

  return {
    outward: {
      taxable: {
        taxableValue: sum(taxable, 'taxableValue'),
        igst: sum(taxable, 'igst'),
        cgst: sum(taxable, 'cgst'),
        sgst: sum(taxable, 'sgst'),
        cess: sum(taxable, 'cess'),
      },
      zeroRated: {
        taxableValue: sum(zeroRated, 'taxableValue'),
        igst: sum(zeroRated, 'igst'),
        cgst: sum(zeroRated, 'cgst'),
        sgst: sum(zeroRated, 'sgst'),
        cess: sum(zeroRated, 'cess'),
      },
      nilExempt: { taxableValue: sum(nilExempt, 'taxableValue') },
      nonGst: { taxableValue: sum(nonGst, 'taxableValue') },
    },
    itc: {
      all: {
        igst: purchases.total.igst,
        cgst: purchases.total.cgst,
        sgst: purchases.total.sgst,
        cess: purchases.total.cess,
      },
    },
    inward: {
      nilExempt: {
        interState: sum(inter(inNil), 'taxableValue'),
        intraState: sum(intra(inNil), 'taxableValue'),
      },
      nonGst: {
        interState: sum(inter(inNon), 'taxableValue'),
        intraState: sum(intra(inNon), 'taxableValue'),
      },
    },
    issues: [...sales.issues, ...purchases.issues],
    warnings: [
      ...(je ? [je] : []),
      ...[...sales.issues, ...purchases.issues].map((i) => ({
        code: i.code,
        message: i.message,
        ...(i.invoice ? { invoice: i.invoice } : {}),
        ...(i.line !== undefined ? { line: i.line, item: i.item } : {}),
        ...(i.bill ? { bill: true } : {}),
        ...(i.wasLower ? { wasLower: true } : {}),
      })),
    ],
  };
}
