/**
 * Pacioli (#44, lead core2-task r22): a journal-entry line on an untyped
 * balance-sheet leaf (root Asset or Liability, no accountType: TT133's 141
 * advances, 3388 other payables) may name a party, of any role. The ledger
 * row keeps it and the general ledger reads it per party; it counts in no
 * party outstanding, statement or ageing, and changes no cash flow line.
 * Untyped Income, Expense and Equity leaves, and typed accounts other than
 * Receivable and Payable, still refuse a party.
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { approvalContent, contentHashOf } from '../approvals';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;

const EMPLOYEE = 'Nhân viên E';
const journal = (day: string, accounts: Record<string, unknown>[]) =>
  fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${day}T00:00:00`),
    accounts,
  } as DocValueMap);
async function post(day: string, accounts: Record<string, unknown>[]) {
  const je = journal(day, accounts);
  await je.sync();
  await je.submit();
  return je;
}
async function refusal(accounts: Record<string, unknown>[]) {
  try {
    await journal('2026-03-02', accounts).sync();
    return 'saved';
  } catch (e) {
    return String((e as Any).code ?? (e as Error).message);
  }
}
const outstanding = async (party: string) =>
  Number(
    (
      (
        await fyo.doc.getDoc(ModelNameEnum.Party, party, {
          skipDocumentCache: true,
        })
      ).outstandingAmount as Any
    ).float
  );

let untypedIncome = '';
let untypedExpense = '';
let before: Doc;

test('masters: an employee (Supplier), a customer, untyped income and expense leaves', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: EMPLOYEE, role: 'Supplier' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: 'Khách K', role: 'Customer' })
    .sync();
  const root = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name', 'accountType'],
        filters: { rootType, isGroup: true },
      })) as { name: string; accountType: string | null }[]
    ).find((a) => !a.accountType)!.name;
  for (const [name, rootType] of [
    ['Thu nhập không loại', 'Income'],
    ['Chi phí không loại', 'Expense'],
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        rootType,
        parentAccount: await root(rootType),
        isGroup: false,
      })
      .sync();
  }
  untypedIncome = 'Thu nhập không loại';
  untypedExpense = 'Chi phí không loại';
  const types = await Promise.all(
    [
      accountName('141'),
      accountName('3388-05'),
      untypedIncome,
      untypedExpense,
    ].map((a) => fyo.getValue(ModelNameEnum.Account, a, 'accountType'))
  );
  t.deepEqual(
    types.map((x) => x || null),
    [null, null, null, null],
    '141, 3388-05 (under 3388) and the two test leaves are untyped'
  );
  // An entry posted before (no party anywhere): its content, for later.
  before = await post('2026-03-01', [
    { account: accountName('64227'), debit: fyo.pesa(30000) },
    { account: accountName('1111'), credit: fyo.pesa(30000) },
  ]);
});

test('an advance on 141 and a reimbursement on 3388 post with the employee, of any role, and read back per party', async (t) => {
  const advance = await post('2026-03-03', [
    { account: accountName('141'), party: EMPLOYEE, debit: fyo.pesa(2000000) },
    { account: accountName('1121-02'), credit: fyo.pesa(2000000) },
  ]);
  const claim = await post('2026-03-10', [
    { account: accountName('64227'), debit: fyo.pesa(2600000) },
    { account: accountName('141'), party: EMPLOYEE, credit: fyo.pesa(2000000) },
    {
      account: accountName('3388-05'),
      party: EMPLOYEE,
      credit: fyo.pesa(600000),
    },
  ]);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party'],
    filters: { referenceName: ['in', [advance.name!, claim.name!]] },
  })) as Any[];
  t.deepEqual(
    rows
      .filter((r) => r.party)
      .map((r) => `${String(r.account).split(' - ')[0]} ${r.party}`)
      .sort(),
    [`141 ${EMPLOYEE}`, `141 ${EMPLOYEE}`, `3388-05 ${EMPLOYEE}`],
    'the ledger rows keep the employee (a Supplier) on 141 and 3388'
  );
  const gl = await read('get_general_ledger', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
    party: EMPLOYEE,
  });
  const by = (code: string) =>
    gl.lines
      .filter((l: Any) => l.account === accountName(code))
      .reduce((s: number, l: Any) => s + Number(l.debit) - Number(l.credit), 0);
  t.deepEqual(
    [by('141'), by('3388-05')],
    [0, -600000],
    'the general ledger by party: 141 settled (2,000,000 − 2,000,000), 3388 owed 600,000'
  );
  const customer = await post('2026-03-11', [
    { account: accountName('141'), party: 'Khách K', debit: fyo.pesa(1000) },
    { account: accountName('1111'), credit: fyo.pesa(1000) },
  ]);
  t.ok(customer.name, 'a Customer-role party on 141 too: no role check there');
});

test("none of it counts in the party's outstanding, statement or ageing, or moves a cash flow line", async (t) => {
  t.deepEqual(
    [await outstanding(EMPLOYEE), await outstanding('Khách K')],
    [0, 0],
    'outstanding: 0 for both (typed Receivable and Payable only)'
  );
  const st = await read('get_party_statement', {
    party: EMPLOYEE,
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    [st.lines?.length ?? 0, st.closing, st.ageing?.total ?? '0.00'],
    [0, '0.00', st.ageing?.total ?? '0.00'],
    'the party statement (control accounts): no line, closing 0'
  );
  t.ok(
    Number(st.ageing?.total ?? 0) === 0,
    `ageing total 0 (${String(st.ageing?.total ?? 'none')})`
  );
  const cf = await read('get_cash_flow_statement', {
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  const a141 = (cf.basis?.accounts ?? []).find(
    (a: Any) => a.account === accountName('141')
  );
  t.notEqual(
    a141?.line,
    'receivables',
    `141 stays off the trade receivables line (${String(a141?.line)})`
  );
});

test('still refused: untyped Income, Expense and Equity leaves, and typed accounts other than Receivable and Payable; an unknown party', async (t) => {
  const pair = (account: string) => [
    { account, party: EMPLOYEE, debit: fyo.pesa(500) },
    { account: accountName('1111'), credit: fyo.pesa(500) },
  ];
  const cases: [string, string][] = [
    ['untyped Income', untypedIncome],
    ['untyped Expense', untypedExpense],
    ['untyped Equity (911)', accountName('911')],
    ['Equity (4111)', accountName('4111')],
    ['Income Account (5113-05)', accountName('5113-05')],
    ['Expense Account (64227)', accountName('64227')],
    ['Cash (1111)', accountName('1111')],
    ['Bank (1121-02)', accountName('1121-02')],
    ['Tax (1331)', accountName('1331')],
    ['Stock (1561)', accountName('1561')],
    ['Fixed Asset (2111)', accountName('2111')],
  ];
  for (const [label, account] of cases) {
    t.equal(
      await refusal(pair(account)),
      'JOURNAL_PARTY_NOT_ALLOWED',
      `${label}: refused`
    );
  }
  t.equal(
    await refusal([
      {
        account: accountName('141'),
        party: 'Không có ai',
        debit: fyo.pesa(500),
      },
      { account: accountName('1111'), credit: fyo.pesa(500) },
    ]),
    'PARTY_NOT_FOUND',
    'an unknown party on 141: refused'
  );
  t.equal(
    await refusal([
      { account: accountName('131'), party: EMPLOYEE, debit: fyo.pesa(500) },
      { account: accountName('1111'), credit: fyo.pesa(500) },
    ]),
    'PARTY_ROLE_MISMATCH',
    '131 keeps its role check (a Supplier there): refused'
  );
});

test('content: the party is signed where set; an entry without one hashes as before', async (t) => {
  const reloaded = await fyo.doc.getDoc(
    ModelNameEnum.JournalEntry,
    before.name!,
    {
      skipDocumentCache: true,
    }
  );
  const content = approvalContent(reloaded, 'submit') as Any;
  t.ok(
    (content.accounts as Any[]).every(
      (l) => !('party' in l) || l.party === null
    ),
    'the entry posted before carries no party in its content'
  );
  t.equal(
    contentHashOf(content),
    contentHashOf(approvalContent(before, 'submit')),
    'and its hash is what it was before the other entries posted'
  );
  const draft = journal('2026-03-12', [
    { account: accountName('141'), party: EMPLOYEE, debit: fyo.pesa(700) },
    { account: accountName('1111'), credit: fyo.pesa(700) },
  ]);
  await draft.sync();
  const signed = approvalContent(draft, 'submit') as Any;
  t.ok(
    (signed.accounts as Any[]).some((l) => l.party === EMPLOYEE),
    'a party on 141 is in the content, so changing the employee makes an approval stale'
  );
  await draft.delete();
});

test('cleanup', async () => {
  await fyo.close();
});
