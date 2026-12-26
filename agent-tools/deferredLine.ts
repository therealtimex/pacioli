/**
 * Issue 319: a sales invoice's line on an account for income in advance (3387
 * in Vietnam, "Deferred revenue" elsewhere), as prepaidLine.ts for a bill:
 * the invoice posts there on its own approval, a schedule spreads it.
 *
 * - What is refused goes for a line that names the account. An item whose own
 *   income account it is worked before, and still does.
 * - In Vietnam, whoever pays VAT or income tax as a percentage of revenue that
 *   day is refused: those taxes are worked out from 511 (taxOnRevenue.ts).
 *   Where the owner hasn't said how the company is taxed, it is refused too.
 * - Checked here for the tools and the request. The core posts as it did.
 * - A journal entry can put income there too (finding BW). Nothing refuses it:
 *   where tax goes by revenue its approval says so, as the invoice's does, and
 *   also where nobody has said how the company is taxed.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  deferredLineWords,
  spreadsRevenueWords,
  spreadsUnknownTaxWords,
  unpaidWords,
} from 'models/allocations/deferredWords';
import { unpaidByInvoice, unpaidPart } from 'models/allocations/unpaidDeferred';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { amountIn } from 'models/fixedAssets/reconciliation';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { AgentToolError } from './errors';
import { companyCurrency } from './helpers';
import { dateToISO, moneyToString } from './money';
import { inAdvanceAccounts } from './prepaidLine';
import { taxOnRevenueOn } from './taxOnRevenue';
import type { DeferredLinesView } from './viewTypes';

export const deferredAccounts = (fyo: Fyo) =>
  inAdvanceAccounts(fyo, 'Deferred Revenue');

export interface DeferredRow {
  row: Doc;
  line: number;
  /** The line's item posts there by itself. */
  byItem: boolean;
}

/** An invoice's lines on such accounts; none for a credit note or a bill. */
export async function deferredRows(doc: Doc): Promise<DeferredRow[]> {
  if (doc.schemaName !== ModelNameEnum.SalesInvoice || doc.returnAgainst)
    return [];
  const accounts = await deferredAccounts(doc.fyo);
  const out: DeferredRow[] = [];
  for (const [i, row] of ((doc.items ?? []) as Doc[]).entries()) {
    if (!accounts.has(String(row.account))) continue;
    const usual = await doc.fyo.getValue(
      ModelNameEnum.Item,
      String(row.item),
      'incomeAccount'
    );
    out.push({ row, line: i + 1, byItem: usual === row.account });
  }
  return out;
}

const said = (rows: DeferredRow[]) =>
  rows
    .map(({ row, line }) => `line ${line} is on "${String(row.account)}"`)
    .join(' and ');

/** Why an invoice can't have the line it names there, or null. */
export async function deferredLineProblem(
  doc: Doc
): Promise<{ code: string; message: string } | null> {
  const rows = (await deferredRows(doc)).filter((r) => !r.byItem);
  if (!rows.length) return null;
  const where = `${said(rows)}, for income in advance`;
  if (doc.isPOS)
    return {
      code: 'LINE_ACCOUNT_TILL_SALE',
      message: `${where}, but this is a sale at the till. Leave account out: it posts to the item's income account`,
    };
  if (doc.redeemLoyaltyPoints)
    return {
      code: 'LINE_ACCOUNT_LOYALTY_POINTS',
      message: `${where}, but part of this invoice is paid with loyalty points, which would count at once while the income is spread over its months. Ask the Human: the points on another invoice, or this line on its income account`,
    };
  const tax = await deferredTaxProblem(
    doc.fyo,
    dateToISO(doc.date) ?? '',
    where
  );
  if (tax) return tax;
  const invoice = doc as Invoice;
  await invoice.loadTaxBase();
  if (!invoice.getPostedLineAmounts().discount.isZero())
    return {
      code: 'DEFERRED_LINE_DISCOUNT',
      message: `${where}, but this invoice's discount posts to an account of its own: it would count at once, while the income is spread over its months. ${
        invoice.discountAfterTax
          ? 'The discount is after tax, so a net price would change the tax. Ask the Human, who asks the accountant how to book it'
          : 'Give each line its price after the discount, and no discount: the total stays the same. Tell the Human first'
      }`,
    };
  return null;
}

/** Vietnam: tax by revenue on that day, or not known (also for an import). */
export async function deferredTaxProblem(
  fyo: Fyo,
  day: string,
  where: string
): Promise<{ code: string; message: string } | null> {
  const tax = await taxOnRevenueOn(fyo, day);
  if (tax.vat || tax.income)
    return {
      code: 'LINE_ACCOUNT_TAX_ON_REVENUE',
      message: `${where}. This company pays tax as a percentage of revenue, so this invoice stays on its income account: leave account out. Tell the Human, who asks the accountant about it. Don't suggest changing how the company is taxed`,
    };
  if (tax.unknown.length)
    return {
      code: 'LINE_ACCOUNT_TAX_NOT_KNOWN',
      message: `${where}. Pacioli doesn't know yet how this company pays its taxes on ${day}, so this line can't go there. Ask the owner to say it in Settings, with their accountant, then draft the invoice again. Never answer it yourself`,
    };
  return null;
}

/** Refuses it when a draft is made or changed. */
export async function assertDeferredLines(doc: Doc): Promise<void> {
  const problem = await deferredLineProblem(doc);
  if (problem)
    throw new AgentToolError('VALIDATION_ERROR', problem.message, {
      field: 'items',
      reason: problem.code,
    });
}

/**
 * Vietnam: an entry that puts income on such accounts while tax goes by
 * revenue, or may. An opening's income isn't of its day, and one that only moves it
 * between such accounts puts none there.
 */
async function deferredEntryNote(
  doc: Doc
): Promise<DeferredLinesView[] | null> {
  const { fyo } = doc;
  if (!isVietnamCompany(fyo) || doc.entryType === 'Opening Entry') return null;
  const accounts = await deferredAccounts(fyo);
  const rows = ((doc.accounts ?? []) as Doc[])
    .map((row, i) => ({
      account: String(row.account),
      line: i + 1,
      put: ((row.credit as Money) ?? fyo.pesa(0)).sub(
        (row.debit as Money) ?? fyo.pesa(0)
      ),
    }))
    .filter((r) => accounts.has(r.account));
  const sum = (of: typeof rows) =>
    of.reduce((a, r) => a.add(r.put), fyo.pesa(0));
  if (!sum(rows).isPositive()) return null;
  const tax = await taxOnRevenueOn(fyo, dateToISO(doc.date) ?? '');
  const known = tax.vat || tax.income;
  if (!known && !tax.unknown.length) return null;
  return [...new Set(rows.map((r) => r.account))].flatMap((account) => {
    const mine = rows.filter((r) => r.account === account);
    const put = sum(mine);
    if (!put.isPositive()) return [];
    return [
      {
        account,
        lines: mine.map((r) => r.line),
        amount: moneyToString(put),
        currency: companyCurrency(fyo),
        words: deferredLineWords(account),
        taxOnRevenue: known ? spreadsRevenueWords : spreadsUnknownTaxWords,
      },
    ];
  });
}

/** The approval's sentences: one for each such account, read live. */
export async function deferredLinesNote(
  doc: Doc
): Promise<DeferredLinesView[] | null> {
  if (doc.schemaName === ModelNameEnum.JournalEntry && !doc.cancelled)
    return deferredEntryNote(doc);
  const rows = doc.cancelled ? [] : await deferredRows(doc);
  if (!rows.length) return null;
  const { fyo } = doc;
  const invoice = doc as Invoice;
  await invoice.loadTaxBase();
  const posted = invoice.getPostedLineAmounts();
  const company = companyCurrency(fyo);
  const currency = String(doc.currency || company);
  const vietnam = isVietnamCompany(fyo);
  const day = dateToISO(doc.date) ?? '';
  const tax = vietnam ? await taxOnRevenueOn(fyo, day) : null;
  const total = invoice.grandTotal as Money;
  const unpaid =
    vietnam && doc.name && doc.party
      ? (
          await unpaidByInvoice(
            fyo,
            { party: String(doc.party), currency },
            null,
            {
              name: doc.name,
              party: String(doc.party),
              date: day,
              currency,
              total,
            }
          )
        ).get(doc.name)
      : undefined;
  return [...new Set(rows.map(({ row }) => String(row.account)))].map(
    (account) => {
      const mine = rows.filter(({ row }) => row.account === account);
      const put = mine.reduce(
        (a, { line }) => a.add(posted.lines[line - 1]),
        fyo.pesa(0)
      );
      const left =
        unpaid && unpaidPart(fyo, { put, still: put, unpaid, total, currency });
      return {
        account,
        lines: mine.map(({ line }) => line),
        amount: moneyToString(put),
        currency,
        words: deferredLineWords(account),
        ...(left?.isPositive()
          ? {
              unpaid: {
                amount: moneyToString(left),
                words: unpaidWords(
                  (l) =>
                    amountIn(
                      fyo,
                      left,
                      l,
                      currency === company ? undefined : currency
                    ),
                  account,
                  null
                ),
              },
            }
          : {}),
        ...(tax?.vat || tax?.income
          ? { taxOnRevenue: spreadsRevenueWords }
          : {}),
      };
    }
  );
}

/** What the agent does next with a draft invoice that has such a line. */
export async function deferredLinesField(doc: Doc): Promise<{
  deferredLines?: {
    lines: { line: number; account: string; byItem: boolean }[];
    message: string;
  };
}> {
  const rows = await deferredRows(doc);
  if (!rows.length) return {};
  const owed = ((await deferredLinesNote(doc)) ?? []).filter((x) => x.unpaid);
  const lines = rows.map(({ row, line, byItem }) => ({
    line,
    account: String(row.account),
    byItem,
  }));
  return {
    deferredLines: {
      lines,
      message: [
        `Tell the Human before request_approval: ${lines
          .map(
            (l) =>
              `line ${l.line} posts to "${l.account}"${
                l.byItem ? ', because its item does' : ''
              }`
          )
          .join(
            '; '
          )}. That isn't income until its months are posted, and each month needs its own approval.`,
        ...(owed.length
          ? [
              `The customer hasn't paid ${owed
                .map(
                  (x) =>
                    `${x.unpaid!.amount} ${
                      x.currency
                    } of what this invoice puts on "${x.account}"`
                )
                .join(
                  ' and '
                )}. In Vietnam such an account is only for money received: tell the Human, who asks the accountant first. Never record a payment or move the line only to make this go away.`,
            ]
          : []),
        "Ask the Human for the months, the first month and the income account, from the contract; never choose them. Put them in request_approval's reason as given.",
        "Once the invoice has posted: create_allocation_schedule with exactly those, kind Deferred Revenue, this invoice as the source and startMonth, whose default is the invoice's own month. Then create_draft_allocations for each month.",
      ].join(' '),
    },
  };
}
