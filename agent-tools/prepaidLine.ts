/**
 * Issue 319: a bill's line on an account for costs paid in advance (242 in
 * Vietnam, "Prepaid expenses" elsewhere). The bill posts there on its own
 * approval; its months are spread by an allocation schedule, made after it
 * has posted, and each month is a draft with an approval of its own.
 *
 * - Which accounts: models/allocations/advanceAccounts.ts, and an asset
 *   account that a schedule already uses.
 * - A discount that the core posts on an account of its own would be in this
 *   year's result while the line is spread, so such a bill is refused here,
 *   for the tools and the page. The core posts what it always did.
 * - The approval says it in Pacioli's words, read live: not in contentHash,
 *   the snapshot or the signature.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { AccountRootTypeEnum } from 'models/baseModels/Account/types';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { accountsInAdvance } from 'models/allocations/accountsWithoutSchedule';
import type { AdvanceKind } from 'models/allocations/advanceAccounts';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';
import { companyCurrency } from './helpers';
import { dateToISO, moneyToString } from './money';
import { savedScheduleCChoices } from './scheduleCChoices';
import type { PrepaidLinesView } from './viewTypes';

type Raw = Record<string, unknown>;

/** The accounts of one kind that a line may name. */
export async function inAdvanceAccounts(
  fyo: Fyo,
  kind: AdvanceKind
): Promise<Set<string>> {
  const out = new Set(
    [...(await accountsInAdvance(fyo))]
      .filter(([, k]) => k === kind)
      .map(([name]) => name)
  );
  const used = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.AllocationSchedule, {
        fields: ['balanceAccount'],
        filters: { kind },
      })) as Raw[]
    ).map((r) => String(r.balanceAccount))
  );
  if (!used.size) return out;
  const own = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: {
      name: ['in', [...used]],
      rootType:
        kind === 'Prepaid Expense'
          ? AccountRootTypeEnum.Asset
          : AccountRootTypeEnum.Liability,
      isGroup: false,
    },
  })) as Raw[];
  for (const a of own) out.add(String(a.name));
  return out;
}

/** The accounts for costs paid in advance that a purchase line may name. */
export const prepaidAccounts = (fyo: Fyo) =>
  inAdvanceAccounts(fyo, 'Prepaid Expense');

/** A bill's lines on such accounts; none for a debit note or a sale. */
async function prepaidRows(doc: Doc): Promise<{ row: Doc; line: number }[]> {
  if (doc.schemaName !== ModelNameEnum.PurchaseInvoice || doc.returnAgainst)
    return [];
  const rows = ((doc.items ?? []) as Doc[]).map((row, i) => ({
    row,
    line: i + 1,
  }));
  if (!rows.length) return [];
  const accounts = await prepaidAccounts(doc.fyo);
  return rows.filter(({ row }) => accounts.has(String(row.account)));
}

/** Why a bill with such a line can't have the discount it has, or null. */
export async function prepaidDiscountProblem(doc: Doc): Promise<{
  code: 'PREPAID_LINE_DISCOUNT';
  message: string;
} | null> {
  const rows = await prepaidRows(doc);
  if (!rows.length) return null;
  const bill = doc as Invoice;
  // The core's own answer: what it posts apart, after what it takes off the
  // lines themselves.
  await bill.loadTaxBase();
  if (bill.getPostedLineAmounts().discount.isZero()) return null;
  const where = rows
    .map(({ row, line }) => `line ${line} is on "${String(row.account)}"`)
    .join(' and ');
  return {
    code: 'PREPAID_LINE_DISCOUNT',
    message: `${where}, for costs paid in advance, but this bill's discount posts to an account of its own: it would be in this year's result at once, while the cost is spread over its months. ${
      bill.discountAfterTax
        ? 'The discount is after tax, so the VAT on the bill is on the price before it, and a net price would change the VAT. Ask the Human, who asks the accountant how to book it'
        : "Give each line its price after the discount, and no discount: the total and the VAT stay as the supplier printed them. Tell the Human first, as the lines then differ from the supplier's"
    }`,
  };
}

/** Refuses it when a draft is made or changed. */
export async function assertNoPrepaidDiscount(doc: Doc): Promise<void> {
  const problem = await prepaidDiscountProblem(doc);
  if (problem)
    throw new AgentToolError('VALIDATION_ERROR', problem.message, {
      field: 'items',
      reason: problem.code,
    });
}

/** The owner has said that the company uses the cash method that year. */
async function usesCashMethod(doc: Doc): Promise<boolean> {
  const year = (dateToISO(doc.date) ?? '').slice(0, 4);
  if (!year) return false;
  const saved = await savedScheduleCChoices(doc.fyo, year);
  return saved.accountingMethod?.value === 'cash';
}

/** What the agent does next with a draft bill that has such a line. */
export async function prepaidLinesField(doc: Doc): Promise<{
  prepaidLines?: {
    lines: { line: number; account: string }[];
    message: string;
  };
}> {
  const rows = await prepaidRows(doc);
  if (!rows.length) return {};
  const { fyo } = doc;
  const lines = rows.map(({ row, line }) => ({
    line,
    account: String(row.account),
  }));
  const country = fyo.singles.AccountingSettings?.country;
  return {
    prepaidLines: {
      lines,
      message: [
        `Tell the Human before request_approval: ${lines
          .map((l) => `line ${l.line} posts to "${l.account}"`)
          .join(
            '; '
          )}. That isn't a cost until its months are posted, and each month needs its own approval.`,
        "Ask the Human for the months, the first month and the cost account, from the contract; never choose them. Put them in request_approval's reason as given.",
        "Once the bill has posted: create_allocation_schedule with exactly those, this bill as the source and startMonth, whose default is the bill's own month. Then create_draft_allocations for each month.",
        ...(country === 'United States'
          ? [
              `${
                (await usesCashMethod(doc))
                  ? 'This company uses the cash method. '
                  : ''
              }Ask the Human how their tax preparer treats costs paid ahead. On the cash method, a cost for 12 months or less is often deducted whole in the year it is paid. If the Human says that it is, leave this line on its cost account.`,
            ]
          : []),
        ...(isVietnamCompany(fyo)
          ? [
              'For some costs, tax allows at most 3 years: ask the accountant if it is for more than 36 months.',
            ]
          : []),
      ].join(' '),
    },
  };
}

/** finance-architect's words (26 December 2026). */
const wordsOf = (account: string) => ({
  en: `This goes to ${account}. It isn't a cost until its months are posted, and each month needs its own approval.`,
  vi: `Khoản này được ghi vào ${account}. Khoản này chỉ thành chi phí khi từng tháng được ghi sổ, và mỗi tháng cần một phê duyệt riêng.`,
  pl: `Ta kwota trafia na konto ${account}. Kosztem staje się dopiero po zaksięgowaniu kolejnych miesięcy, a każdy miesiąc wymaga osobnego zatwierdzenia.`,
});

/** The approval's sentence: one for each such account of the bill. */
export async function prepaidLinesNote(
  doc: Doc
): Promise<PrepaidLinesView[] | null> {
  const rows = await prepaidRows(doc);
  if (!rows.length || doc.cancelled) return null;
  const bill = doc as Invoice;
  await bill.loadTaxBase();
  const posted = bill.getPostedLineAmounts();
  const currency = String(doc.currency || companyCurrency(doc.fyo));
  return [...new Set(rows.map(({ row }) => String(row.account)))].map(
    (account) => {
      const mine = rows.filter(({ row }) => row.account === account);
      return {
        account,
        lines: mine.map(({ line }) => line),
        // Before VAT: what can't be deducted goes to the line as well.
        amount: moneyToString(
          mine.reduce(
            (a, { line }) => a.add(posted.lines[line - 1]),
            doc.fyo.pesa(0)
          )
        ),
        currency,
        words: wordsOf(account),
      };
    }
  );
}
