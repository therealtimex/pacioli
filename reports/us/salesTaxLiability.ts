/**
 * Pacioli (#30): US sales tax liability by jurisdiction (preview, needs
 * local review).
 *
 * For a period, the submitted, uncancelled sales invoices and credit notes
 * dated in it, read three ways:
 *
 * - **By jurisdiction:** each tax template row names who its tax is owed to
 *   (regional/us/jurisdiction.ts). One row of the report per jurisdiction,
 *   liability account and rate, with the taxable sales (the lines that row
 *   taxed, so the tax is the rate × the value) and the tax, sales and credit
 *   notes apart and net. A combined template (state + county + city) counts
 *   a line once in each of its jurisdictions.
 * - **By account:** each sales tax liability account's opening balance, the
 *   tax the period's invoices and notes put on it, its other movement
 *   (payments to the state, journal entries, purchases), and its closing
 *   balance, the tax owed. The tax by jurisdiction is checked against the
 *   invoices' tax on each account (`ties`).
 * - **Untaxed sales:** lines with no tax template, by the customer's state
 *   as the invoice was posted with it (its address snapshot, #50), in two
 *   lists (lead r15): **exempt**, on an invoice made for a customer holding
 *   an exemption (the invoice's own copy, `customerTaxExempt`, so a later
 *   change of the customer's flag moves no past period), with the
 *   certificates; and **not taxed** (out of state, no nexus, a non-taxable
 *   item). An exempt customer's line taxed anyway is reported by its
 *   jurisdiction as posted, and named: EXEMPT_CUSTOMER_TAXED.
 *
 * **The tax comes from the ledger.** The core posts an invoice's tax as one
 * amount per account, rounded once; when lines on one invoice post to the
 * same account under different jurisdictions (two templates sharing it),
 * that amount is split over them by the tax each template row computed,
 * the rounding remainder going to the largest share. So the tax by
 * jurisdiction always adds up to the ledger. A split that differs from the
 * template's own tax by more than the rounding means the template's rows
 * are not what the invoice was posted with: TAX_NOT_FROM_TEMPLATE.
 *
 * Read-only. US companies only (their template rows carry jurisdictions).
 * Pacioli does not look up rates or file returns.
 */
import { inBooks } from 'models/baseModels/Invoice/bookRate';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { parseAddressSnapshot } from 'models/baseModels/Invoice/addressSnapshot';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  readAnewIssue,
  TAXABLE_AMOUNT_NO_TAX,
  TAXABLE_AMOUNT_READ,
} from 'models/baseModels/Invoice/taxableAmountRead';
import type { InvoiceItem } from 'models/baseModels/InvoiceItem/InvoiceItem';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  cleanJurisdiction,
  hasJurisdictions,
  jurisdictionKey,
  jurisdictionSpellings,
  JurisdictionType,
} from 'regional/us/jurisdiction';
import { getCurrencyMinorUnit, roundHalfAwayFromZero } from 'utils/currency';
import { isCalendarDateString } from 'utils/dates';

export interface SalesTaxLiabilityInput {
  fromDate: string;
  toDate: string;
}

export interface SalesTaxJurisdictionRow {
  /** Who the tax is owed to; null when the template row names none. */
  jurisdiction: string | null;
  jurisdictionType: JurisdictionType | null;
  /** The liability account the tax posts to. */
  account: string;
  /** The template row's rate, in percent. */
  rate: number;
  /** Sales invoices: the value taxed and the tax. */
  taxableSales: string;
  salesTax: string;
  /** Credit notes: negative. */
  taxableReturns: string;
  returnsTax: string;
  /** Sales and credit notes together. */
  taxable: string;
  tax: string;
  invoices: number;
  creditNotes: number;
}

export interface SalesTaxOtherEntry {
  referenceType: string;
  referenceName: string;
  date: string;
  /** Credit − debit on the account: a payment to the state is negative. */
  amount: string;
}

export interface SalesTaxAccountRow {
  account: string;
  /** Credit balance before the period. */
  opening: string;
  /** What the period's sales invoices and credit notes put on it. */
  invoiceTax: string;
  /** Everything else in the period: payments, journal entries, purchases. */
  otherMovement: string;
  /** Credit balance at the end of the period: the tax owed. */
  closing: string;
  /** The tax by jurisdiction on this account, added up. */
  byJurisdiction: string;
  /** byJurisdiction = invoiceTax. */
  ties: boolean;
  /** The entries in otherMovement, by date (at most 200). */
  other: SalesTaxOtherEntry[];
}

export interface SalesTaxUntaxedRow {
  /** Exempt sales only: the invoices' exemption certificates. */
  certificates?: string[];
  /** Issue 407: of them, those without a certificate; only when any. */
  withoutCertificate?: { amount: string; invoices: number };
  /** The customer's state as the invoice was posted with it, or null. */
  state: string | null;
  amount: string;
  invoices: number;
}

export interface SalesTaxIssue {
  invoice: string;
  code:
    | 'JURISDICTION_MISSING'
    | 'TAX_NOT_FROM_TEMPLATE'
    | 'STATE_UNKNOWN'
    | 'EXEMPT_CUSTOMER_TAXED'
    | typeof TAXABLE_AMOUNT_READ
    | typeof TAXABLE_AMOUNT_NO_TAX;
  message: string;
}

export interface SalesTaxLiabilityResult {
  fromDate: string;
  toDate: string;
  currency: string;
  jurisdictions: SalesTaxJurisdictionRow[];
  accounts: SalesTaxAccountRow[];
  /** Untaxed lines on invoices made for an exempt customer, by state. */
  exempt: SalesTaxUntaxedRow[];
  /** Other untaxed lines, by state. */
  notTaxed: SalesTaxUntaxedRow[];
  /**
   * Issue 407: of `notTaxed`, the sales to customers who are marked as exempt
   * now, made before the mark; only when any. At most 50 are named.
   */
  notTaxedExemptNow?: {
    amount: string;
    invoices: number;
    names: string[];
    message: string;
  };
  /**
   * Issue 407: lines at 0% on sales that count as exempt. They stand under
   * their jurisdiction, as taxable, and not under `exempt`; only when any. At
   * most 50 are named.
   */
  exemptAtZero?: {
    amount: string;
    invoices: number;
    creditNotes: number;
    names: string[];
    message: string;
  };
  /** Issue 407: what `exempt` doesn't say; only when it has a sale. */
  exemptNote?: string;
  issues: SalesTaxIssue[];
  /** Every account ties. */
  ties: boolean;
}

const OTHER_CAP = 200;
/** finance-architect's words (issue 407). */
const EXEMPT_NOTE =
  "Every untaxed sale to a customer marked as exempt is listed here, also one that wasn't taxed for another reason, such as a sale to a state where you don't collect tax. Pacioli doesn't check whether a certificate was valid in that state on that day. Sales are listed by the state of the customer's address on the invoice, so goods sent to another state stand under the wrong one.";
const EXEMPT_NOW =
  'Not taxed, to customers who are marked as exempt now. They were made before the mark, so they stay under notTaxed. Sort them yourself before you file, with the certificates: an exemption may not have held yet on the day of the sale.';

const counted = (n: number, one: string) =>
  n ? [`${n} ${one}${n === 1 ? '' : 's'}`] : [];
const exemptAtZeroWords = (amount: string, sales: number, notes: number) =>
  `${amount} of sales at 0% went to customers who were marked as exempt when the sale was made (${[
    ...counted(sales, 'invoice'),
    ...counted(notes, 'credit note'),
  ].join(
    ', '
  )}). They stand under taxable sales, not under exempt. Where the customer's certificate covers them, count them as exempt sales instead when you file: the tax stays the same. If you have already filed, ask your accountant.`;

interface InvoiceRecord {
  name: string;
  date: unknown;
  party: string;
  returnAgainst: unknown;
  exchangeRate: number | null;
  partyAddressSnapshot: unknown;
  customerTaxExempt: unknown;
  exemptionCertificate: unknown;
  day: string;
}

interface Share {
  key: string;
  jurisdiction: string | null;
  jurisdictionType: JurisdictionType | null;
  account: string;
  rate: number;
  /** In the company currency, unrounded. */
  base: Money;
  tax: Money;
}

interface Acc {
  jurisdiction: string | null;
  jurisdictionType: JurisdictionType | null;
  account: string;
  rate: number;
  taxableSales: Money;
  salesTax: Money;
  taxableReturns: Money;
  returnsTax: Money;
  invoices: Set<string>;
  creditNotes: Set<string>;
}

export async function getSalesTaxLiability(
  fyo: Fyo,
  input: SalesTaxLiabilityInput
): Promise<SalesTaxLiabilityResult> {
  const { fromDate, toDate } = input;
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
  if (!hasJurisdictions(fyo)) {
    throw new ValidationError(
      'Sales tax by jurisdiction is for US companies: their tax template rows name a jurisdiction.'
    );
  }

  const currency = (fyo.singles.SystemSettings?.currency as string) || '';
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const round = (m: Money) => roundHalfAwayFromZero(m, decimals);
  const out = (m: Money) => m.round(decimals);
  const zero = () => fyo.pesa(0);
  const unit = fyo.pesa(1).div(10 ** decimals);

  const schemaName = ModelNameEnum.SalesInvoice;
  const invoices = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: [
        'name',
        'date',
        'party',
        'returnAgainst',
        'exchangeRate',
        'partyAddressSnapshot',
        'customerTaxExempt',
        'exemptionCertificate',
      ],
      filters: { submitted: true, cancelled: false },
    })) as unknown as Omit<InvoiceRecord, 'day'>[]
  )
    .map((r) => ({ ...r, day: calendarDateString(r.date) ?? '' }))
    .filter((r) => r.day >= fromDate && r.day <= toDate)
    .sort((a, b) =>
      a.day === b.day ? (a.name < b.name ? -1 : 1) : a.day < b.day ? -1 : 1
    );

  const partyStates = new Map<string, string | null>();
  const liveState = async (party: string) => {
    if (!partyStates.has(party)) {
      const address = (await fyo.getValue(
        ModelNameEnum.Party,
        party,
        'address'
      )) as string | undefined;
      const state = address
        ? ((await fyo.getValue(ModelNameEnum.Address, address, 'state')) as
            | string
            | undefined)
        : undefined;
      partyStates.set(party, state || null);
    }
    return partyStates.get(party)!;
  };

  // Issue 407: marked as exempt now, whatever its invoices say.
  const partyExempt = new Map<string, boolean>();
  const isExemptNow = async (party: string) => {
    if (!partyExempt.has(party))
      partyExempt.set(
        party,
        !!(await fyo.getValue(ModelNameEnum.Party, party, 'salesTaxExempt'))
      );
    return partyExempt.get(party)!;
  };
  const exemptNow = { amount: zero(), names: [] as string[] };
  const atZero = { amount: zero(), names: new Set<string>(), notes: 0 };

  const byKey = new Map<string, Acc>();
  const invoiceTaxOf = new Map<string, Money>();
  type Untaxed = {
    amount: Money;
    invoices: Set<string>;
    certificates: Set<string>;
    /** Exempt without a certificate (issue 407). */
    bareAmount: Money;
    bare: Set<string>;
  };
  const exempt = new Map<string, Untaxed>();
  const notTaxed = new Map<string, Untaxed>();
  const issues: SalesTaxIssue[] = [];
  const accounts = new Set<string>();

  const spellings = await jurisdictionSpellings(fyo);
  // Every account a jurisdiction row names is reported, used or not.
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['account', 'jurisdiction'],
  })) as { account: string; jurisdiction?: string | null }[]) {
    if (r.jurisdiction) accounts.add(r.account);
  }

  /**
   * An untaxed line at the measure a taxed line's base has
   * (Invoice.getTaxItems' fullAmount): the amount, negative on a credit
   * note, less a discount taken before tax (verifier-2 core-verify2 r20:
   * a discounted exempt sale was listed before its discount). #122: less
   * its share of the invoice's discounts too, as the core takes it off a
   * taxed line's (Invoice.lineTaxBase; getTaxItems loads the shares).
   */
  const lineBase = (invoice: Invoice, item: Doc): Money => {
    const index = (invoice.items ?? []).indexOf(item as InvoiceItem);
    return invoice.lineTaxBase(
      item as InvoiceItem,
      invoice.taxBaseState.lines[index]
    );
  };

  for (const record of invoices) {
    const isReturn = !!record.returnAgainst;
    const exchangeRate = record.exchangeRate || 1;
    // Read fresh: a cached invoice keeps the templates it read before.
    const invoice = (await fyo.doc.getDoc(schemaName, record.name, {
      skipDocumentCache: true,
    })) as Invoice;
    const taxItems = await invoice.getTaxItems();
    const readAnew = await readAnewIssue(invoice);
    if (readAnew)
      issues.push({
        invoice: record.name,
        code: readAnew.code,
        message: `${record.name}: ${readAnew.note}`,
      });

    // The template rows' shares, by account.
    const shares = new Map<string, Share[]>();
    let next = 0;
    let untaxedAmount = zero();
    const unassigned = new Set<string>();
    for (const item of (invoice.items ?? []) as Doc[]) {
      const template = item.tax as string | undefined;
      if (!template) {
        untaxedAmount = untaxedAmount.add(
          inBooks(lineBase(invoice, item), exchangeRate)
        );
        continue;
      }
      const details = ((await invoice.getTax(template)).details ?? []) as Doc[];
      if (record.customerTaxExempt && details.every((d) => !Number(d.rate))) {
        atZero.amount = atZero.amount.add(
          inBooks(lineBase(invoice, item), exchangeRate)
        );
        if (record.returnAgainst && !atZero.names.has(record.name))
          atZero.notes++;
        atZero.names.add(record.name);
      }
      for (const detail of details) {
        const taxItem = taxItems[next++];
        const account = String(detail.account);
        // Grouped by the folded key and shown as first stored (tools-dev's
        // #30 review), so "california " written around the tool still
        // lands in California's row.
        const cleaned = cleanJurisdiction(detail.jurisdiction);
        const jurisdiction = cleaned
          ? spellings.get(jurisdictionKey(cleaned)) ?? cleaned
          : null;
        const jurisdictionType =
          (detail.jurisdictionType as JurisdictionType | undefined) || null;
        const rate = Number(detail.rate ?? 0);
        const key = `${jurisdictionKey(jurisdiction)}|${
          jurisdictionType ?? ''
        }|${account}|${rate}`;
        const list = shares.get(account) ?? [];
        let share = list.find((s) => s.key === key);
        if (!share) {
          share = {
            key,
            jurisdiction,
            jurisdictionType,
            account,
            rate,
            base: zero(),
            tax: zero(),
          };
          list.push(share);
        }
        share.base = share.base.add(inBooks(taxItem.fullAmount, exchangeRate));
        share.tax = share.tax.add(inBooks(taxItem.taxAmount, exchangeRate));
        shares.set(account, list);
        accounts.add(account);
        if (!jurisdiction && !unassigned.has(`${template}|${account}`)) {
          unassigned.add(`${template}|${account}`);
          issues.push({
            invoice: record.name,
            code: 'JURISDICTION_MISSING',
            message: `${record.name}: tax template "${template}" charges ${rate}% to ${account} with no jurisdiction; it is reported unassigned. Name the jurisdiction on a new template (a used one cannot change).`,
          });
        }
      }
    }

    const customerExempt = !!record.customerTaxExempt;
    const taxed = [...shares.values()].some((list) =>
      list.some((sh) => !sh.tax.isZero())
    );
    if (customerExempt && taxed) {
      issues.push({
        invoice: record.name,
        code: 'EXEMPT_CUSTOMER_TAXED',
        message: `${record.name}: ${record.party} was exempt when it was made${
          record.exemptionCertificate
            ? ` (${String(record.exemptionCertificate)})`
            : ' (no certificate recorded)'
        }, but tax was charged on it; the tax is reported by its jurisdiction as posted. Credit it if the sale was exempt.`,
      });
    }

    if (!untaxedAmount.isZero()) {
      const snapshot = parseAddressSnapshot(record.partyAddressSnapshot);
      const state = snapshot
        ? (snapshot.state as string | undefined) || null
        : await liveState(record.party);
      if (!state) {
        issues.push({
          invoice: record.name,
          code: 'STATE_UNKNOWN',
          message: `${record.name}: ${record.party} has no address state; its untaxed sales are listed without one.`,
        });
      }
      const list = customerExempt ? exempt : notTaxed;
      const u = list.get(state ?? '') ?? {
        amount: zero(),
        invoices: new Set<string>(),
        certificates: new Set<string>(),
        bareAmount: zero(),
        bare: new Set<string>(),
      };
      u.amount = u.amount.add(untaxedAmount);
      u.invoices.add(record.name);
      if (customerExempt && record.exemptionCertificate) {
        u.certificates.add(String(record.exemptionCertificate));
      } else if (customerExempt) {
        u.bareAmount = u.bareAmount.add(untaxedAmount);
        u.bare.add(record.name);
      } else if (await isExemptNow(record.party)) {
        exemptNow.amount = exemptNow.amount.add(untaxedAmount);
        exemptNow.names.push(record.name);
      }
      list.set(state ?? '', u);
    }

    // The ledger's tax on each account, split over the shares.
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
    const posted = new Map<string, Money>();
    for (const row of ledger) {
      if (!shares.has(row.account) && !accounts.has(row.account)) continue;
      const amount = fyo.pesa(row.credit ?? 0).sub(row.debit ?? 0);
      posted.set(row.account, (posted.get(row.account) ?? zero()).add(amount));
    }
    for (const [account, amount] of posted) {
      invoiceTaxOf.set(
        account,
        (invoiceTaxOf.get(account) ?? zero()).add(amount)
      );
    }

    for (const [account, list] of shares) {
      const target = posted.get(account) ?? zero();
      const rounded = list.map((s) => round(s.tax));
      const left = rounded.reduce((a, r) => a.sub(r), target);
      if (!left.isZero()) {
        let largest = 0;
        for (let i = 1; i < list.length; i++) {
          if (list[i].tax.abs().gt(list[largest].tax.abs())) largest = i;
        }
        rounded[largest] = rounded[largest].add(left);
      }
      // More than a minor unit per share apart from the template's own tax:
      // the template is not what the invoice posted.
      if (left.abs().gt(unit.mul(list.length))) {
        issues.push({
          invoice: record.name,
          code: 'TAX_NOT_FROM_TEMPLATE',
          message: `${record.name}: ${account} holds ${out(
            target
          )} of its tax, but its tax templates now compute ${out(
            list.reduce((a, s) => a.add(s.tax), zero())
          )}: a template was changed after it was posted. The difference is put on its largest jurisdiction.`,
        });
      }
      list.forEach((share, i) => {
        const acc = byKey.get(share.key) ?? {
          jurisdiction: share.jurisdiction,
          jurisdictionType: share.jurisdictionType,
          account: share.account,
          rate: share.rate,
          taxableSales: zero(),
          salesTax: zero(),
          taxableReturns: zero(),
          returnsTax: zero(),
          invoices: new Set<string>(),
          creditNotes: new Set<string>(),
        };
        const base = round(share.base);
        if (isReturn) {
          acc.taxableReturns = acc.taxableReturns.add(base);
          acc.returnsTax = acc.returnsTax.add(rounded[i]);
          acc.creditNotes.add(record.name);
        } else {
          acc.taxableSales = acc.taxableSales.add(base);
          acc.salesTax = acc.salesTax.add(rounded[i]);
          acc.invoices.add(record.name);
        }
        byKey.set(share.key, acc);
      });
    }
  }

  const jurisdictions: SalesTaxJurisdictionRow[] = [...byKey.values()]
    .sort((a, b) => {
      const ja = a.jurisdiction ?? '￿';
      const jb = b.jurisdiction ?? '￿';
      if (ja !== jb) return ja < jb ? -1 : 1;
      if (a.account !== b.account) return a.account < b.account ? -1 : 1;
      return a.rate - b.rate;
    })
    .map((a) => ({
      jurisdiction: a.jurisdiction,
      jurisdictionType: a.jurisdictionType,
      account: a.account,
      rate: a.rate,
      taxableSales: out(a.taxableSales),
      salesTax: out(a.salesTax),
      taxableReturns: out(a.taxableReturns),
      returnsTax: out(a.returnsTax),
      taxable: out(a.taxableSales.add(a.taxableReturns)),
      tax: out(a.salesTax.add(a.returnsTax)),
      invoices: a.invoices.size,
      creditNotes: a.creditNotes.size,
    }));

  const accountRows: SalesTaxAccountRow[] = [];
  for (const account of [...accounts].sort()) {
    const entries = (
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['date', 'debit', 'credit', 'referenceType', 'referenceName'],
        filters: { account, reverted: false },
      })) as {
        date: unknown;
        debit: string;
        credit: string;
        referenceType: string;
        referenceName: string;
      }[]
    ).map((e) => ({
      ...e,
      day: calendarDateString(e.date) ?? '',
      amount: fyo.pesa(e.credit ?? 0).sub(e.debit ?? 0),
    }));
    let opening = zero();
    let movement = zero();
    for (const e of entries) {
      if (e.day < fromDate) opening = opening.add(e.amount);
      else if (e.day <= toDate) movement = movement.add(e.amount);
    }
    const invoiceTax = invoiceTaxOf.get(account) ?? zero();
    const counted = new Set(invoices.map((i) => i.name));
    const other = entries
      .filter(
        (e) =>
          e.day >= fromDate &&
          e.day <= toDate &&
          !(e.referenceType === schemaName && counted.has(e.referenceName))
      )
      .sort((a, b) =>
        a.day === b.day
          ? a.referenceName < b.referenceName
            ? -1
            : 1
          : a.day < b.day
          ? -1
          : 1
      )
      .slice(0, OTHER_CAP)
      .map((e) => ({
        referenceType: e.referenceType,
        referenceName: e.referenceName,
        date: e.day,
        amount: out(e.amount),
      }));
    const byJurisdiction = [...byKey.values()]
      .filter((a) => a.account === account)
      .reduce((s, a) => s.add(a.salesTax).add(a.returnsTax), zero());
    accountRows.push({
      account,
      opening: out(opening),
      invoiceTax: out(invoiceTax),
      otherMovement: out(movement.sub(invoiceTax)),
      closing: out(opening.add(movement)),
      byJurisdiction: out(byJurisdiction),
      ties: byJurisdiction.sub(invoiceTax).isZero(),
      other,
    });
  }

  const byState = (map: Map<string, Untaxed>, withCertificates: boolean) =>
    [...map.entries()]
      .sort(([a], [b]) =>
        a === b ? 0 : a === '' ? 1 : b === '' ? -1 : a < b ? -1 : 1
      )
      .map(([state, u]) => ({
        state: state || null,
        amount: out(u.amount),
        invoices: u.invoices.size,
        ...(withCertificates
          ? {
              certificates: [...u.certificates].sort(),
              ...(u.bare.size
                ? {
                    withoutCertificate: {
                      amount: out(u.bareAmount),
                      invoices: u.bare.size,
                    },
                  }
                : {}),
            }
          : {}),
      }));

  return {
    fromDate,
    toDate,
    currency,
    jurisdictions,
    accounts: accountRows,
    exempt: byState(exempt, true),
    notTaxed: byState(notTaxed, false),
    ...(exemptNow.names.length
      ? {
          notTaxedExemptNow: {
            amount: out(exemptNow.amount),
            invoices: exemptNow.names.length,
            names: exemptNow.names.slice(0, 50),
            message: EXEMPT_NOW,
          },
        }
      : {}),
    ...(atZero.names.size
      ? {
          exemptAtZero: {
            amount: out(atZero.amount),
            invoices: atZero.names.size - atZero.notes,
            creditNotes: atZero.notes,
            names: [...atZero.names].slice(0, 50),
            message: exemptAtZeroWords(
              out(atZero.amount),
              atZero.names.size - atZero.notes,
              atZero.notes
            ),
          },
        }
      : {}),
    ...(exempt.size ? { exemptNote: EXEMPT_NOTE } : {}),
    issues,
    ties: accountRows.every((a) => a.ties),
  };
}
