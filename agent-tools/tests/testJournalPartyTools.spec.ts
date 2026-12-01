/**
 * #44, lead r54 (the tools' side; core-dev-2's core pins are in
 * testJournalPartyUntyped): a journal line may name a party on an untyped asset or
 * liability leaf (VN 141, 3388), any role, through create_draft_journal_entry
 * and create_draft_from_bank_line. Such a line is read per party in the
 * ledger and counts in no statement or outstanding; income, expense and
 * other typed accounts still refuse a party (JOURNAL_PARTY_NOT_ALLOWED).
 *
 * Synthetic VND company (TT133). All names and figures are made up (shared
 * rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-je-party-tools-0123456789';
let seq = 0;

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `je-party-tools-${tool}-${++seq}`,
    agentId: 'je-party-tools-agent',
    reason: 'journal party test',
    ...input,
  });
const refused = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return e as Any;
  }
  throw new Error('not refused');
};
const post = async (name: string) => {
  const b = await write('request_batch_approval', {
    documents: [{ schemaName: 'JournalEntry', name }],
  });
  await decideBatch(
    fyo,
    b.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  return (await write('submit_batch', { batchId: b.batch.id })).posted;
};
const EMPLOYEE = 'NV Tạm Ứng Thử';

test('an employee advance on 141 and a claim on 3388 name the employee; posted; read per party; in no statement', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await write('create_party', { name: EMPLOYEE, role: 'Supplier' });
  const adv = await write('create_draft_journal_entry', {
    date: '2026-03-02',
    entryType: 'Cash Entry',
    referenceNumber: 'TU-01',
    userRemark: 'advance',
    lines: [
      { account: '141', debit: '2000000', party: EMPLOYEE },
      { account: '1111', credit: '2000000' },
    ],
  });
  const claim = await write('create_draft_journal_entry', {
    date: '2026-03-10',
    entryType: 'Journal Entry',
    referenceNumber: 'CP-01',
    userRemark: 'claim',
    lines: [
      { account: '64227', debit: '2500000' },
      { account: '141', credit: '2000000', party: EMPLOYEE },
      { account: '3388-05', credit: '500000', party: EMPLOYEE },
    ],
  });
  t.equal(await post(adv.name), 1, 'the advance posted');
  t.equal(await post(claim.name), 1, 'the claim posted');
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: { party: EMPLOYEE, reverted: false },
  })) as Any[];
  const by = (prefix: string) =>
    rows
      .filter((r) => String(r.account).startsWith(prefix))
      .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0);
  t.deepEqual(
    [by('141'), by('3388')],
    [0, -500000],
    'per party: 141 settled to 0, 3388 owes the employee 500,000'
  );
  const st = await read('get_party_statement', {
    party: EMPLOYEE,
    fromDate: '2026-03-01',
    toDate: '2026-03-31',
  });
  t.deepEqual(
    [st.lines.length, st.closingBalance ?? st.closing],
    [0, '0.00'],
    "not in the employee's (payable) statement"
  );
});

test('a party on an expense line is still refused', async (t) => {
  const err = await refused(() =>
    write('create_draft_journal_entry', {
      date: '2026-03-11',
      entryType: 'Journal Entry',
      referenceNumber: 'CP-02',
      userRemark: 'bad',
      lines: [
        { account: '64227', debit: '100000', party: EMPLOYEE },
        { account: '1111', credit: '100000' },
      ],
    })
  );
  t.deepEqual(
    [err.code, err.details?.coreCode],
    ['VALIDATION_ERROR', 'JOURNAL_PARTY_NOT_ALLOWED'],
    err.message
  );
});

test('a bank line paid as an advance: a journal entry on 141 for the employee', async (t) => {
  await write('import_bank_statement', {
    account: '1121-02',
    content: 'date,amount,description\n2026-03-12,-3000000,Tam ung NV\n',
    mapping: { date: 'date', amount: 'amount', description: 'description' },
  });
  const lines = await read('list_unreconciled_bank_lines', {
    account: '1121-02',
  });
  const out = await write('create_draft_from_bank_line', {
    line: lines.lines[0].name,
    type: 'JournalEntry',
    account: '141',
    party: EMPLOYEE,
  });
  const jeName = out.draft.name as string;
  const jl = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'party', 'debit'],
    filters: { parent: jeName },
  })) as Any[];
  const advLine = jl.find((l) => String(l.account).startsWith('141'));
  t.deepEqual(
    [advLine?.party, Number(advLine?.debit)],
    [EMPLOYEE, 3000000],
    'the 141 line names the employee'
  );
  t.equal(await post(jeName), 1, 'posted');
});

closeTestFyo(fyo, __filename);
