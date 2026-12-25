/**
 * Issue 192: companies and helpers for the specs on what returns give back.
 * Synthetic, in four countries; all names and figures are made up (rule 9).
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import tape from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
export type Any = any;
export type Country = 'Vietnam' | 'Singapore' | 'United States' | 'India';
export const COUNTRIES: Country[] = [
  'Vietnam',
  'Singapore',
  'United States',
  'India',
];

export interface SaleLine {
  item?: string;
  quantity: number;
  rate: number;
  tax?: string | null;
  /** A percentage off the line, or an amount off each unit. */
  percent?: number;
  amount?: number;
}
export interface SaleTerms {
  purchase?: boolean;
  afterTax?: boolean;
  /** In the party's own currency, at this rate. */
  party?: string;
  exchangeRate?: number;
  /** A discount on the whole document. */
  percent?: number;
  amount?: number;
}

/** A small seeded generator (mulberry32): the same cases every run. */
export function seeded(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (low: number, high: number) =>
      low + Math.floor(next() * (high - low + 1)),
    of: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)],
  };
}

/** The companies the running closingTest has opened; each test has its own. */
let opened = new Set<Fyo>();

/** Closed by closingTest when its test stops before closing it. */
export function closedAtEnd<T extends Fyo>(fyo: T): T {
  const close = fyo.close.bind(fyo);
  const mine = opened;
  mine.add(fyo);
  fyo.close = async () => {
    mine.delete(fyo);
    await close();
  };
  return fyo;
}

/**
 * tape's test, closing the companies that its body leaves open: a step that
 * fails otherwise keeps the process waiting for ever, and the failure unseen.
 *
 * Each test closes its own only. A body that calls t.end() without waiting
 * for anything starts the next test before the `finally` here runs; with one
 * list for all, that closed the next test's company before it was set up, and
 * nothing closed it afterwards (v0.4.43: the macOS jobs never ended).
 */
export const closingTest = (
  name: string,
  body: (t: tape.Test) => void | Promise<void>
) =>
  tape(name, async (t) => {
    const mine = (opened = new Set<Fyo>());
    try {
      await body(t);
    } finally {
      for (const fyo of [...mine]) await fyo.close();
    }
  });

/**
 * Runs `work` with an amount off a whole document shared as returns shared it
 * before issues 195 and 196: by prices before the lines' own discounts.
 */
export async function sharedAsBefore<T>(work: () => Promise<T>): Promise<T> {
  const model = Invoice.prototype as Any;
  const now = model.resetReturnDiscount;
  model.resetReturnDiscount = async function (this: Invoice) {
    const was = this._oldDiscountSplit;
    this._oldDiscountSplit = true;
    try {
      await now.call(this);
    } finally {
      this._oldDiscountSplit = was;
    }
  };
  try {
    return await work();
  } finally {
    model.resetReturnDiscount = now;
  }
}

export async function returnsCompany(
  country: Country,
  options?: Parameters<typeof getTestFyo>[0]
) {
  const fyo: Fyo = closedAtEnd(getTestFyo(options));
  let seq = 0;
  let day = 0;
  const nextDate = () =>
    new Date(Date.UTC(2026, 3, 1 + (++day % 200))).toISOString().slice(0, 10);
  const call = async (tool: string, input: Record<string, unknown>) =>
    (
      await invokeAgentTool(fyo, tool, {
        idempotencyKey: `within-${country.replace(' ', '-')}-${++seq}-key`,
        agentId: 'within-test',
        reason: 'returns test (synthetic)',
        ...input,
      })
    ).result as Any;

  const setup = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `Within ${country} Co (synthetic)`,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', setup, fyo);
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'isGroup'],
    orderBy: 'name',
    order: 'asc',
  })) as Any[];
  const leaf = (rootType: string, nth = 0) =>
    accounts.filter((a) => a.rootType === rootType && !a.isGroup)[nth]
      .name as string;
  await call('create_party', { name: 'Buyer', role: 'Customer' });
  await call('create_party', { name: 'Maker', role: 'Supplier' });
  // Each item posts to accounts of its own: a discount on the wrong line shows.
  for (const [i, name] of ['One', 'Two', 'Three'].entries())
    await call('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: leaf('Income', i),
      expenseAccount: leaf('Expense', i),
      tax: null,
    });
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({
    enableDiscounting: true,
    ...(settings.discountAccount ? {} : { discountAccount: leaf('Income') }),
  } as DocValueMap);

  // One rate, and two that are rounded apart. Vietnam's own templates, as
  // its rows are kept by rate.
  const taxes: (string | null)[] = [null];
  if (country === 'Vietnam') {
    taxes.push('VAT-10-OUT', 'VAT-8-OUT');
  } else {
    for (const [name, rates] of [
      ['Test 9', [9]],
      ['Test 8.875', [4, 4.5, 0.375]],
    ] as [string, number[]][]) {
      await fyo.doc
        .getNewDoc('Tax', {
          name,
          details: rates.map((rate) => ({
            account: leaf('Liability'),
            rate,
          })),
        })
        .sync();
      taxes.push(name);
    }
  }
  const purchaseTax = (tax: string | null | undefined) =>
    country === 'Vietnam' && tax ? tax.replace('-OUT', '-IN') : tax ?? null;

  async function post(lines: SaleLine[], terms: SaleTerms = {}) {
    const doc = fyo.doc.getNewDoc(
      terms.purchase ? 'PurchaseInvoice' : 'SalesInvoice',
      {
        party: terms.party ?? (terms.purchase ? 'Maker' : 'Buyer'),
        ...(terms.exchangeRate ? { exchangeRate: terms.exchangeRate } : {}),
        date: parseCalendarDate(nextDate()),
        items: lines.map((l) => ({
          item: l.item ?? 'One',
          quantity: l.quantity,
          rate: fyo.pesa(l.rate),
          tax: terms.purchase ? purchaseTax(l.tax) : l.tax ?? null,
          ...(l.percent ? { itemDiscountPercent: l.percent } : {}),
          ...(l.amount
            ? {
                setItemDiscountAmount: true,
                itemDiscountAmount: fyo.pesa(l.amount),
              }
            : {}),
        })),
      } as DocValueMap
    ) as Invoice;
    if (terms.afterTax) await doc.set('discountAfterTax', true);
    if (terms.percent) await doc.set('discountPercent', terms.percent);
    if (terms.amount) {
      await doc.set('setDiscountAmount', true);
      await doc.set('discountAmount', fyo.pesa(terms.amount));
    }
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    return doc;
  }

  /**
   * The core's return document, as the till and the app make it, cut to
   * `quantities` (by line; null for all that is left), not posted.
   */
  async function draftReturn(
    sale: Invoice,
    quantities: number[] | null,
    edit?: (doc: Invoice) => Promise<void>
  ) {
    const doc = (await sale.getReturnDoc()) as Invoice;
    if (quantities) {
      const lines = (await sale.getReturnableByLine())
        .map((q, i) => (q > 1e-9 ? i : -1))
        .filter((i) => i >= 0);
      const rows = doc.items as Doc[];
      for (let k = rows.length - 1; k >= 0; k--) {
        const q = quantities[lines[k]];
        if (!q) await doc.remove('items', k);
        else await rows[k].set('quantity', -q);
      }
    }
    await doc.set('date', parseCalendarDate(nextDate()));
    await edit?.(doc);
    withReturnReason(doc);
    await doc.runFormulas();
    await doc.sync();
    return doc;
  }

  async function postReturn(...args: Parameters<typeof draftReturn>) {
    const doc = await draftReturn(...args);
    // As it is stored, opened again: what an approver saw.
    const again = (await fyo.doc.getDoc(doc.schemaName, doc.name, {
      skipDocumentCache: true,
    } as Any)) as Invoice;
    await again.submit();
    return again;
  }

  /** The accounts `names` leave open, with what is left on each. */
  async function open(names: string[]) {
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: ['in', names], reverted: false },
    })) as Any[];
    const sums = new Map<string, Any>();
    for (const r of rows)
      sums.set(
        r.account,
        (sums.get(r.account) ?? fyo.pesa(0)).add(r.debit).sub(r.credit)
      );
    return [...sums]
      .filter(([, v]) => !v.isZero())
      .map(([account, v]) => `${account} ${v.float as number}`);
  }

  return { fyo, country, taxes, call, post, draftReturn, postReturn, open };
}
export type ReturnsCompany = Awaited<ReturnType<typeof returnsCompany>>;
