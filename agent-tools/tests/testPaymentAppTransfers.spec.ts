/**
 * #92: a payout from a payment app (PayPal, Venmo) to the bank is one
 * transfer journal entry, reconciled once on each account, from either side,
 * never doubled. Also: lines reconciled the way they were before #92 still
 * clear their document on their account, and a bank line's identity (its
 * hash, so its name) is unchanged. Synthetic data only (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

const fyo = getTestFyo();
const read = (name: string) =>
  fs.readFileSync(
    path.join(__dirname, 'fixtures', 'payment-apps', name),
    'utf8'
  );
const who = { agentId: 'bank-agent', reason: 'transfer test' };
let seq = 0;
const k = (label: string) => `apps-transfer-${label}-${++seq}`;
const WRITES = [
  'import_bank_statement',
  'create_draft_from_bank_line',
  'reconcile_bank_line',
  'unreconcile_bank_line',
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
async function tool(
  name: string,
  input: Record<string, unknown>
): Promise<Any> {
  return (
    await invokeAgentTool(fyo, name, {
      ...(WRITES.includes(name) ? { idempotencyKey: k(name), ...who } : {}),
      ...input,
    })
  ).result;
}
async function refusal(
  name: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await tool(name, input);
  } catch (e) {
    if (e instanceof AgentToolError) return e;
    throw e;
  }
  throw new Error('expected a refusal');
}
async function lineOf(
  account: string,
  kind: string | null,
  amount: string
): Promise<Any> {
  const lines = (await tool('list_unreconciled_bank_lines', { account }))
    .lines as Any[];
  const line = lines.find(
    (l) => (l.kind ?? null) === kind && l.amount === amount
  );
  if (!line)
    throw new Error(`no ${kind ?? 'bank'} line ${amount} on ${account}`);
  return line;
}
async function bankCsv(account: string, rows: string[]) {
  return await tool('import_bank_statement', {
    account,
    content: ['date,amount,description', ...rows].join('\n'),
    mapping: { date: 'date', amount: 'amount', description: 'description' },
  });
}
async function submit(schemaName: string, name: string) {
  const doc = await fyo.doc.getDoc(schemaName, name);
  await doc.submit();
}
async function status(line: string) {
  return (await fyo.db.get('BankStatementLine', line, ['status'])).status;
}
async function account(
  name: string,
  parentAccount: string,
  accountType: string
) {
  const rootType = await fyo.getValue('Account', parentAccount, 'rootType');
  await fyo.doc
    .getNewDoc('Account', {
      name,
      parentAccount,
      rootType,
      isGroup: false,
      accountType,
    })
    .sync();
}

test('setup: United States company', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Example Transfers Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  await account('PayPal', 'Bank Accounts', 'Bank');
  await account('Venmo', 'Bank Accounts', 'Bank');
  await account('Checking', 'Bank Accounts', 'Bank');
  await account('Payment App Fees', 'Indirect Expenses', '');
  await fyo.doc
    .getNewDoc('Party', { name: 'Example Customer D', role: 'Customer' })
    .sync();
  t.pass();
});

test('a bank line keeps its identity (hash and name) after #92', async (t) => {
  const r = await bankCsv('Checking', [
    '2026-01-02,120.00,Deposit example',
    '2026-01-03,-15.50,Service charge example',
  ]);
  t.deepEqual(
    [...r.createdLines].sort(),
    ['BSL-8003a933a70fa6b62966', 'BSL-947d8df474507b3be865'].sort(),
    'the same line names as before #92'
  );
});

test('PayPal first: the payout drafts the transfer; the bank line matches it', async (t) => {
  await tool('import_bank_statement', {
    account: 'PayPal',
    layout: 'paypal',
    content: read('paypal-synthetic.csv'),
    feeAccount: 'Payment App Fees',
    transferAccount: 'Checking',
  });
  const payout = await lineOf('PayPal', 'Transfer', '-500.00');
  const draft = await tool('create_draft_from_bank_line', {
    line: payout.name,
    type: 'JournalEntry',
  });
  const je = draft.draft.name;
  t.ok(je, 'drafted from the line, to the transfer account, with no `account`');
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'debit', 'credit'],
    filters: { parent: je },
  })) as Any[];
  t.deepEqual(
    rows
      .map((r) => [r.account, fyo.pesa(r.debit).sub(r.credit).round(2)])
      .sort(),
    [
      ['Checking', '500.00'],
      ['PayPal', '-500.00'],
    ],
    'Dr Checking 500, Cr PayPal 500: a transfer, not income'
  );

  await bankCsv('Checking', ['2026-01-10,500.00,PAYPAL TRANSFER EXAMPLE']);
  const bank = await lineOf('Checking', null, '500.00');
  const twice = await refusal('create_draft_from_bank_line', {
    line: bank.name,
    type: 'JournalEntry',
    account: 'PayPal',
  });
  t.deepEqual(
    [
      twice.code,
      twice.details?.bankCode,
      twice.details?.name,
      twice.details?.posted,
    ],
    ['CONFLICT', 'BANK_TRANSFER_ALREADY_DRAFTED', je, false],
    'the bank side cannot draft it again while it is a draft'
  );

  await submit('JournalEntry', je);
  t.deepEqual(
    (await tool('suggest_matches', { line: payout.name })).candidates.map(
      (c: Any) => c.name
    ),
    [je]
  );
  await tool('reconcile_bank_line', { line: payout.name, journalEntry: je });
  t.deepEqual(
    (await tool('suggest_matches', { line: bank.name })).candidates.map(
      (c: Any) => c.name
    ),
    [je],
    'still suggested for the bank line: cleared on PayPal only'
  );
  await tool('reconcile_bank_line', { line: bank.name, journalEntry: je });
  t.deepEqual(
    [await status(payout.name), await status(bank.name)],
    ['Reconciled', 'Reconciled'],
    'one journal entry, reconciled once on each account'
  );
  const third = await bankCsv('Checking', [
    '2026-01-10,500.00,ANOTHER 500 EXAMPLE',
  ]);
  const other = third.createdLines[0];
  const again = await refusal('reconcile_bank_line', {
    line: other,
    journalEntry: je,
  });
  t.deepEqual(
    [again.code, again.details?.bankCode],
    ['CONFLICT', 'BANK_DOCUMENT_ALREADY_RECONCILED'],
    'a third line on Checking cannot clear it again'
  );

  // v3 (core-dev observation 1, agent-dev N4): cleared on both sides, the
  // journal entry can't be cancelled until both lines are unreconciled.
  const cancel = async () => {
    try {
      await (await fyo.doc.getDoc('JournalEntry', je)).cancel();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  };
  const named = (message: string | null) =>
    [payout.name, bank.name].filter((n) => message?.includes(n));
  const both = await cancel();
  t.equal(named(both).length, 1, `refused, naming one line: ${both}`);
  await tool('unreconcile_bank_line', { line: named(both)[0] });
  const one = await cancel();
  t.deepEqual(
    named(one),
    [payout.name, bank.name].filter((n) => n !== named(both)[0]),
    `one side unreconciled: still refused, naming the other: ${one}`
  );
  await tool('unreconcile_bank_line', { line: named(one)[0] });
  t.equal(await cancel(), null, 'both unreconciled: cancelled');
  t.ok(
    (await fyo.db.get('JournalEntry', je, ['cancelled'])).cancelled,
    'the journal entry is cancelled'
  );
});

test('bank first: the bank line drafts the transfer; the Venmo side finds it', async (t) => {
  await tool('import_bank_statement', {
    account: 'Venmo',
    layout: 'venmo',
    content: read('venmo-synthetic.csv'),
    feeAccount: 'Payment App Fees',
    transferAccount: 'Checking',
  });
  const cashout = await lineOf('Venmo', 'Transfer', '-98.25');
  await bankCsv('Checking', ['2026-02-08,98.25,VENMO CASHOUT EXAMPLE']);
  const bank = await lineOf('Checking', null, '98.25');
  const je = (
    await tool('create_draft_from_bank_line', {
      line: bank.name,
      type: 'JournalEntry',
      account: 'Venmo',
    })
  ).draft.name;

  const drafted = await refusal('create_draft_from_bank_line', {
    line: cashout.name,
    type: 'JournalEntry',
  });
  t.deepEqual(
    [
      drafted.code,
      drafted.details?.bankCode,
      drafted.details?.name,
      drafted.details?.line,
      drafted.details?.posted,
    ],
    ['CONFLICT', 'BANK_TRANSFER_ALREADY_DRAFTED', je, bank.name, false],
    'drafted from the bank side: the Venmo side is refused, not doubled'
  );
  await submit('JournalEntry', je);
  const posted = await refusal('create_draft_from_bank_line', {
    line: cashout.name,
    type: 'JournalEntry',
  });
  t.deepEqual(
    [posted.details?.bankCode, posted.details?.name, posted.details?.posted],
    ['BANK_TRANSFER_ALREADY_DRAFTED', je, true],
    'posted: reconcile to it instead'
  );
  t.deepEqual(
    (await tool('suggest_matches', { line: cashout.name })).candidates.map(
      (c: Any) => c.name
    ),
    [je]
  );
  await tool('reconcile_bank_line', { line: bank.name, journalEntry: je });
  await tool('reconcile_bank_line', { line: cashout.name, journalEntry: je });
  t.deepEqual(
    [await status(bank.name), await status(cashout.name)],
    ['Reconciled', 'Reconciled'],
    'both sides reconciled once'
  );
});

for (const [kind, amount] of [
  ['Payment', '61.25'],
  ['JournalEntry', '62.75'],
] as const)
  test(`a line whose ${kind} was cancelled can't draft a transfer again (issue 276)`, async (t) => {
    await bankCsv('Checking', [`2026-03-05,${amount},DEPOSIT EXAMPLE ${kind}`]);
    const line = (await lineOf('Checking', null, amount)).name;
    const { draft } = await tool('create_draft_from_bank_line', {
      line,
      type: kind,
      ...(kind === 'Payment'
        ? { party: 'Example Customer D' }
        : { account: 'Payment App Fees' }),
    });
    const name = kind === 'Payment' ? draft.payment.name : draft.name;
    await submit(kind, name);
    await (await fyo.doc.getDoc(kind, name)).cancel();

    // The other side drafts it as a transfer.
    await bankCsv('PayPal', [
      `2026-03-05,-${amount},WITHDRAWAL EXAMPLE ${kind}`,
    ]);
    const other = (await lineOf('PayPal', null, `-${amount}`)).name;
    const je = (
      await tool('create_draft_from_bank_line', {
        line: other,
        type: 'JournalEntry',
        account: 'Checking',
      })
    ).draft.name;
    const again = async () => {
      const e = await refusal('create_draft_from_bank_line', {
        line,
        type: 'JournalEntry',
        account: 'PayPal',
      });
      return [e.details?.bankCode, e.details?.name, e.details?.posted];
    };
    t.deepEqual(
      await again(),
      ['BANK_TRANSFER_ALREADY_DRAFTED', je, false],
      'refused while the other side has it as a draft'
    );
    await submit('JournalEntry', je);
    t.deepEqual(
      await again(),
      ['BANK_TRANSFER_ALREADY_DRAFTED', je, true],
      'and once it is posted'
    );
    await tool('reconcile_bank_line', { line, journalEntry: je });
    t.equal(await status(line), 'Reconciled', 'it is matched to that one');
  });

test('lines reconciled as before #92 still clear their document on their account', async (t) => {
  await bankCsv('Checking', [
    '2026-01-12,75.00,Zelle payment from Example Customer D Conf# ab12cd34',
  ]);
  const first = await lineOf('Checking', null, '75.00');
  const pay = (
    await tool('create_draft_from_bank_line', {
      line: first.name,
      type: 'Payment',
      party: 'Example Customer D',
    })
  ).draft.payment.name;
  await submit('Payment', pay);
  await tool('reconcile_bank_line', { line: first.name, payment: pay });

  // A line with no #92 fields, as every line stored before #92, re-synced.
  const raw = (await fyo.db.get('BankStatementLine', first.name, [
    'kind',
    'externalId',
    'counterAccount',
  ])) as Any;
  t.deepEqual(
    [raw.kind ?? null, raw.externalId ?? null, raw.counterAccount ?? null],
    [null, null, null]
  );
  const doc = await fyo.doc.getDoc('BankStatementLine', first.name, {
    skipDocumentCache: true,
  });
  await doc.sync();
  t.equal(
    await status(first.name),
    'Reconciled',
    're-synced: still Reconciled'
  );

  await bankCsv('Checking', ['2026-01-12,75.00,Second deposit example']);
  const second = await lineOf('Checking', null, '75.00');
  t.deepEqual(
    (await tool('suggest_matches', { line: second.name })).candidates.map(
      (c: Any) => c.name
    ),
    [],
    'the payment is cleared on Checking: not suggested to another line'
  );
  const refused = await refusal('reconcile_bank_line', {
    line: second.name,
    payment: pay,
  });
  t.deepEqual(
    [refused.code, refused.details?.bankCode],
    ['CONFLICT', 'BANK_DOCUMENT_ALREADY_RECONCILED'],
    'and cannot be cleared twice'
  );
});

test('cleanup: United States', async () => {
  await fyo.close();
});
