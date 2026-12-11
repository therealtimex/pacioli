/**
 * Pacioli core r124 (milestone-verify v0.4.14 S4, fork A; words-r124): a
 * year-end close drafted before more income or expense was posted is
 * refused at posting (CLOSING_ENTRY_STALE), before its approval is used:
 * each income and expense line must still equal its account's movement
 * for the year, per donor restriction for a nonprofit. Every close but
 * Vietnam's TT133/TT99 ones: a C corporation, a nonprofit, and a
 * partnership beside its own split check (which compares only the year's
 * total). A close untouched since drafting posts as before.
 *
 * Synthetic names and figures only (rule 9).
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions, NewCompanyOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import { parseCalendarDate } from 'utils/dates';
import {
  draftClosingEntries,
  planYearEndClosing,
} from 'models/closing/yearEnd';
import { setPartnerShares } from '../partners';
import { GUARANTEED_SERVICES } from 'models/partnership/accounts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const A = 'Partner A (synthetic)';
const B = 'Partner B (synthetic)';
const STAGE = 'Stage program (synthetic)';
const owner = {
  approverId: 'Owner (synthetic)',
  approverKind: 'human' as const,
  reason: 'the partnership agreement (synthetic)',
};
const opened: Fyo[] = [];
let seq = 0;

async function company(more: Record<string, unknown>): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Close Stale Sample ${++seq} (synthetic)`,
    bankName: 'Synthetic Bank',
    country: 'United States',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
    ...more,
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

async function accountOf(
  fyo: Fyo,
  filters: Record<string, unknown>
): Promise<string> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, ...filters } as never,
    orderBy: 'name',
  })) as { name: string }[];
  return row.name;
}

type Row = [string, number, number, string?, string?];

/** A posted journal entry; [account, debit, credit, restriction?, party?]. */
async function je(fyo: Fyo, day: string, rows: Row[]) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts: rows.map(([account, debit, credit, donorRestriction, party]) => ({
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
      ...(donorRestriction ? { donorRestriction } : {}),
      ...(party ? { party } : {}),
    })),
  } as DocValueMap);
  await doc.sync();
  await doc.submit();
  return doc;
}

/** The year's close, drafted (not posted). */
async function drafted(fyo: Fyo): Promise<Doc> {
  const plan = await planYearEndClosing(fyo, { toDate: '2026-12-31' });
  const [name] = await draftClosingEntries(fyo, plan);
  return fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
}

async function caught(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
}

const posted = async (fyo: Fyo, doc: Doc) =>
  Boolean(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['submitted'],
        filters: { name: String(doc.name) },
      })) as Any[]
    )[0]?.submitted
  );

/** The account's movement for 2026 after everything posted: 0 once closed. */
async function left(fyo: Fyo, account: string): Promise<number> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false } as never,
  })) as Any[];
  return rows.reduce(
    (s, r) =>
      s +
      Math.round(Number(r.debit) * 100) -
      Math.round(Number(r.credit) * 100),
    0
  );
}

test('a C corporation: a sale posted after the close was drafted; the close is refused (CLOSING_ENTRY_STALE), stays a draft; drafted again, it posts and leaves nothing open', async (t) => {
  const f = await company({ organizationType: 'c-corp' });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  const expense = await accountOf(f, { rootType: 'Expense' });
  await je(f, '2026-03-01', [
    [bank, 10000, 0],
    [sales, 0, 10000],
  ]);
  await je(f, '2026-04-01', [
    [expense, 1200, 0],
    [bank, 0, 1200],
  ]);
  const close = await drafted(f);
  await je(f, '2026-12-20', [
    [bank, 350, 0],
    [sales, 0, 350],
  ]);
  const e = await caught(close.submit());
  t.deepEqual(
    [e?.code, e?.more?.account ?? null],
    ['CLOSING_ENTRY_STALE', sales],
    'refused, naming the account'
  );
  t.equal(await posted(f, close), false, 'nothing posted: it stays a draft');
  t.equal(await left(f, sales), -1035000, 'Sales keeps its year');
  await close.delete();
  const again = await drafted(f);
  await again.submit();
  t.deepEqual(
    [await left(f, sales), await left(f, expense)],
    [0, 0],
    'drafted again: it posts, and nothing is left open'
  );
  t.end();
});

test('a C corporation: income on an account the close has no line for (no movement when drafted): refused too', async (t) => {
  const f = await company({ organizationType: 'c-corp' });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  const other = await accountOf(f, {
    rootType: 'Income',
    name: ['!=', 'Sales'],
  });
  await je(f, '2026-03-01', [
    [bank, 500, 0],
    [sales, 0, 500],
  ]);
  const close = await drafted(f);
  await je(f, '2026-11-02', [
    [bank, 25, 0],
    [other, 0, 25],
  ]);
  const e = await caught(close.submit());
  t.deepEqual(
    [e?.code, e?.more?.account ?? null],
    ['CLOSING_ENTRY_STALE', other],
    'refused, naming the account the close lacks'
  );
  t.equal(await posted(f, close), false, 'nothing posted');
  t.end();
});

test('a close untouched since drafting posts as before (a C corporation)', async (t) => {
  const f = await company({ organizationType: 'c-corp' });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  await je(f, '2026-03-01', [
    [bank, 800, 0],
    [sales, 0, 800],
  ]);
  // A balance-sheet-only entry after drafting changes nothing it closes.
  const equity = await accountOf(f, { rootType: 'Equity' });
  const close = await drafted(f);
  await je(f, '2026-12-01', [
    [bank, 100, 0],
    [equity, 0, 100],
  ]);
  await close.submit();
  t.equal(await posted(f, close), true, 'it posts');
  t.equal(await left(f, sales), 0, 'Sales closed');
  t.end();
});

test('a nonprofit: income naming a donor restriction posted after drafting: refused (per restriction)', async (t) => {
  const f = await company({ chartOfAccounts: 'us-nonprofit' });
  await f.doc
    .getNewDoc('DonorRestriction', {
      name: STAGE,
      purpose: 'For the stage program (synthetic)',
      kind: 'Purpose',
    } as DocValueMap)
    .sync();
  const byNumber = async (n: string) => accountOf(f, { accountNumber: n });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const gifts = await byNumber('4110');
  await je(f, '2026-02-01', [
    [bank, 300, 0],
    [gifts, 0, 300],
  ]);
  await je(f, '2026-02-02', [
    [bank, 200, 0],
    [gifts, 0, 200, STAGE],
  ]);
  const close = await drafted(f);
  // The same account, unrestricted total unchanged: only the restricted
  // part grows.
  await je(f, '2026-06-01', [
    [bank, 40, 0],
    [gifts, 0, 40, STAGE],
  ]);
  const e = await caught(close.submit());
  t.deepEqual(
    [e?.code, e?.more?.account ?? null, e?.more?.donorRestriction ?? null],
    ['CLOSING_ENTRY_STALE', gifts, STAGE],
    'refused, naming the account and its restriction'
  );
  t.equal(
    e?.message,
    `This year-end close can't be posted: since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ${gifts} (${STAGE}) for the year now comes to 240.00, but the close moves 200.00 from it. Discard this draft and draft the close again: it then closes the accounts as they are now, and goes for approval. Nothing was posted.`,
    'the words name the restriction beside the account'
  );
  t.equal(await posted(f, close), false, 'nothing posted');
  t.end();
});

test('a partnership: a sale and an equal expense posted after drafting (the year’s total unchanged): refused by account', async (t) => {
  const f = await company({ organizationType: 'partnership' });
  for (const name of [A, B])
    await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await setPartnerShares(f, {
    date: '2026-01-01',
    partners: [
      { party: A, profitPercent: '60', partnerType: 'general' },
      { party: B, profitPercent: '40', partnerType: 'general' },
    ],
    ...owner,
  } as Any);
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  const expense = await accountOf(f, { rootType: 'Expense' });
  await je(f, '2026-03-01', [
    [bank, 1000, 0],
    [sales, 0, 1000],
  ]);
  const close = await drafted(f);
  await je(f, '2026-10-01', [
    [bank, 70, 0],
    [sales, 0, 70],
  ]);
  await je(f, '2026-10-02', [
    [expense, 70, 0],
    [bank, 0, 70],
  ]);
  const e = await caught(close.submit());
  t.equal(
    e?.code,
    'CLOSING_ENTRY_STALE',
    `refused (${e?.code}: ${e?.message})`
  );
  t.equal(await posted(f, close), false, 'nothing posted');
  t.end();
});

// Product/UX words-r124 (Q1 (a), S4 "posted or cancelled").
const HEAD =
  "This year-end close can't be posted: since it was drafted, entries in the year 2026-01-01 – 2026-12-31 were posted or cancelled, and ";
const TAIL =
  '. Discard this draft and draft the close again: it then closes the accounts as they are now, and goes for approval. Nothing was posted.';

test('an untouched partnership close with guaranteed payments to both partners (two lines on one account) posts (each account’s lines are summed)', async (t) => {
  const f = await company({ organizationType: 'partnership' });
  for (const name of [A, B])
    await f.doc.getNewDoc(ModelNameEnum.Party, { name, role: 'Both' }).sync();
  await setPartnerShares(f, {
    date: '2026-01-01',
    partners: [
      { party: A, profitPercent: '60', partnerType: 'general' },
      { party: B, profitPercent: '40', partnerType: 'general' },
    ],
    ...owner,
  } as Any);
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  await je(f, '2026-03-01', [
    [bank, 5000, 0],
    [sales, 0, 5000],
  ]);
  for (const [party, amount] of [
    [A, 300],
    [B, 200],
  ] as [string, number][])
    await je(f, '2026-04-01', [
      [GUARANTEED_SERVICES, amount, 0, undefined, party],
      [bank, 0, amount],
    ]);
  const close = await drafted(f);
  t.equal(
    (
      (close.accounts as Doc[]).filter(
        (r) => r.account === GUARANTEED_SERVICES
      ) ?? []
    ).length,
    2,
    'the close has two lines on the guaranteed-payments account'
  );
  await close.submit();
  t.equal(await posted(f, close), true, 'it posts');
  t.end();
});

test('the words (Product/UX words-r124): more income; a cancelled sale (the year went down); an account now at 0.00; an expense account the close lacks; several, "1 more account"', async (t) => {
  const f = await company({ organizationType: 'c-corp' });
  const bank = await accountOf(f, { accountType: 'Bank' });
  const sales = await accountOf(f, { name: 'Sales' });
  const income = (await f.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Income' } as never,
    orderBy: 'name',
  })) as { name: string }[];
  const other = income.map((r) => r.name).find((n) => n !== sales)!;
  const expenses = (
    (await f.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Expense' } as never,
      orderBy: 'name',
    })) as { name: string }[]
  ).map((r) => r.name);
  const [e1, e2] = expenses;
  await je(f, '2026-03-01', [
    [bank, 10000, 0],
    [sales, 0, 10000],
  ]);
  const extra = await je(f, '2026-03-02', [
    [bank, 350, 0],
    [sales, 0, 350],
  ]);
  const small = await je(f, '2026-03-03', [
    [bank, 25, 0],
    [other, 0, 25],
  ]);
  await je(f, '2026-03-04', [
    [e1, 1200, 0],
    [bank, 0, 1200],
  ]);
  const said = async (close: Doc) => (await caught(close.submit()))?.message;

  let close = await drafted(f);
  const more = await je(f, '2026-12-20', [
    [bank, 100, 0],
    [sales, 0, 100],
  ]);
  t.equal(
    await said(close),
    `${HEAD}${sales} for the year now comes to 10,450.00, but the close moves 10,350.00 from it${TAIL}`,
    '(a) more income'
  );
  await more.cancel();
  await extra.cancel();
  t.equal(
    await said(close),
    `${HEAD}${sales} for the year now comes to 10,000.00, but the close moves 10,350.00 from it${TAIL}`,
    '(a) a cancelled sale: the year went down'
  );
  await close.delete();

  close = await drafted(f);
  await small.cancel();
  t.equal(
    await said(close),
    `${HEAD}${other} for the year now comes to 0.00, but the close moves 25.00 from it${TAIL}`,
    '(a) an account now at 0.00'
  );
  await close.delete();

  close = await drafted(f);
  const exp = await je(f, '2026-09-01', [
    [e2, 40, 0],
    [bank, 0, 40],
  ]);
  t.equal(
    await said(close),
    `${HEAD}${e2} now has 40.00 for the year, which the close doesn't move${TAIL}`,
    '(b) on an expense account'
  );
  await je(f, '2026-09-02', [
    [bank, 5, 0],
    [sales, 0, 5],
  ]);
  await je(f, '2026-09-03', [
    [e1, 6, 0],
    [bank, 0, 6],
  ]);
  const three = [sales, e1, e2].sort((a, b) => a.localeCompare(b));
  t.equal(
    await said(close),
    `${HEAD}the year's figures for ${three[0]}, ${three[1]} and 1 more account aren't what the close moves${TAIL}`,
    '(c) several: "1 more account"'
  );
  await exp.cancel();
  t.end();
});

test('cleanup: testCloseStale124', async () => {
  for (const fyo of opened) await fyo.close();
});
