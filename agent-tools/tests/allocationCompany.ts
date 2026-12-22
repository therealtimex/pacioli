/**
 * Task al1 (#251): the synthetic Vietnamese company the allocation specs
 * share: fa3Company with prepaid costs on 242 and income in advance on 3387.
 * Every name and figure is made up (shared rule 9).
 */
/* A test helper (like the *.spec.ts files, which eslint ignores). */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { Any, fa3Company } from './fa3Company';

export async function allocationCompany(fyo: Fyo, prefix: string) {
  const c = await fa3Company(fyo, prefix);
  /** A posted source and its schedule; prepaid on 242 unless `deferred`. */
  const schedule = async (
    code: string,
    total: string,
    months: number,
    extra: Any = {},
    deferred = false
  ) => {
    const { date = '2026-03-05', lines, ...rest } = extra;
    const sourceName = await c.je(
      date,
      lines ??
        (deferred
          ? [
              { account: '1121-07', debit: total },
              { account: '3387', credit: total },
            ]
          : [
              { account: '242', debit: total },
              { account: '1121-07', credit: total },
            ])
    );
    await c.write('create_allocation_schedule', {
      code,
      kind: deferred ? 'Deferred Revenue' : 'Prepaid Expense',
      sourceType: 'JournalEntry',
      sourceName,
      balanceAccount: deferred ? '3387' : '242',
      targetAccount: deferred ? '5113' : '6422',
      months,
      ...rest,
    });
    return sourceName;
  };
  const allocate = (month: string) =>
    c.write('create_draft_allocations', { month });
  const discard = (name: string) =>
    c.write('discard_draft', { schemaName: 'JournalEntry', name });
  /**
   * An entry by hand naming the schedule. No tool names one on a line, so
   * the link is set on the draft; a negative amount takes back.
   */
  const byHandOn = async (
    code: string,
    date: string,
    amount: number,
    post = false
  ) => {
    const v = String(Math.abs(amount));
    const [debit, credit] = amount > 0 ? ['6422', '242'] : ['242', '6422'];
    const name = await c.draft(date, [
      { account: debit, debit: v },
      { account: credit, credit: v },
    ]);
    const doc = (await fyo.doc.getDoc('JournalEntry', name, {
      skipDocumentCache: true,
    })) as Any;
    for (const l of doc.accounts) await l.set('allocationSchedule', code);
    await doc.sync();
    if (post) await c.post(name);
    return name;
  };
  /** A USD bank account holding 2,000 USD at 25,000. */
  const usdBank = async () => {
    const { name } = await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-07',
      name: `NH thử USD ${prefix}`,
      currency: 'USD',
    });
    await c.je('2026-02-02', [
      { account: name, foreignDebit: '2000', exchangeRate: '25000' },
      { account: '1121-07', credit: '50000000' },
    ]);
    return name;
  };
  return { ...c, usdBank, schedule, allocate, discard, byHandOn };
}

/** The answer as [schedule, amount] per line. */
export const linesOf = (out: Any): [string, number][] =>
  (out.lines as Any[]).map((l) => [l.schedule, Number(l.amount)]);
/** What the answer leaves out as already held by later entries. */
export const coveredOf = (out: Any): [string, string[]][] =>
  ((out.coveredLater ?? []) as Any[]).map((x) => [
    x.schedule,
    [...x.laterDrafts, ...x.laterPosted].map((e: Any) => e.name),
  ]);
