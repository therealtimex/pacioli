/**
 * Issue 271 (task py1): a party that is both a customer and a supplier. The
 * invoice decides which way its payment goes, not the party's role; without
 * an invoice, the accounts do; when nothing does, Pacioli asks. Checked on the
 * payment, on the account it posts to, and on the party's statement and
 * ageing. A synthetic US company, posting only with an approval (rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Payment } from 'models/baseModels/Payment/Payment';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo, withReturnReason } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { olderSourceHash } from './olderSourceHash';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-both-roles-271';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const BOTH = 'Two Way Co';
let bank = '';
let fees = '';
let seq = 0;

const read = async (n: string, i: Any) =>
  (await invokeAgentTool(fyo, n, i)).result as Any;
const tool = (n: string, i: Any) =>
  read(n, {
    idempotencyKey: `py271-${n}-${++seq}-abcdefgh`,
    agentId: 'agent-books',
    reason: 'issue 271',
    ...i,
  });
const ask = async (schemaName: string, name: string, action?: string) =>
  (
    await tool('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    })
  ).approval.id as string;
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'owner',
      approverKind: 'human',
      reason: 'ok',
    } as Any,
    TOKEN
  );
const post = async (schemaName: string, name: string, action?: string) => {
  await approve(await ask(schemaName, name, action));
  await tool(action ? 'cancel_document' : 'submit_document', {
    schemaName,
    name,
  });
};
const error = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return null;
  } catch (e) {
    return e as Any;
  }
};

/** A posted invoice of the party, for `amount`. */
async function invoice(kind: 'S' | 'P', date: string, amount: string) {
  const r = await tool(
    kind === 'S'
      ? 'create_draft_sales_invoice'
      : 'create_draft_purchase_invoice',
    {
      party: BOTH,
      date,
      ...(kind === 'S'
        ? { receivableAccount: 'Debtors' }
        : { payableAccount: 'Creditors' }),
      items: [{ item: 'Work', quantity: 1, rate: amount, tax: null }],
    }
  );
  await post(kind === 'S' ? 'SalesInvoice' : 'PurchaseInvoice', r.name);
  return r.name as string;
}
const draft = async (
  kind: 'S' | 'P',
  name: string,
  amount: string,
  off?: string
) =>
  (
    await tool('create_draft_payment', {
      invoiceType: kind === 'S' ? 'SalesInvoice' : 'PurchaseInvoice',
      invoice: name,
      date: '2026-03-10',
      amount,
      ...(off ? { writeoff: off } : {}),
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    })
  ).payment;
const stored = async (name: string) =>
  (
    (await fyo.db.getAllRaw('Payment', {
      fields: ['paymentType', 'account', 'paymentAccount', 'submitted'],
      filters: { name },
    })) as Any[]
  )[0];
/** What it posted, as `account Dr|Cr amount`, sorted. */
const posted = async (name: string) =>
  (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Any[]
  )
    .map((r) => {
      const debit = fyo.pesa(r.debit);
      return debit.isZero()
        ? `${String(r.account)} Cr ${fyo.pesa(r.credit).round(2)}`
        : `${String(r.account)} Dr ${debit.round(2)}`;
    })
    .sort();
const statement = (side: 'receivable' | 'payable') =>
  read('get_party_statement', {
    party: BOTH,
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    side,
  });
/** A return of all of an invoice, posted. */
async function returned(schemaName: string, name: string) {
  const doc = (await fyo.doc.getDoc(schemaName, name)) as Invoice;
  const ret = withReturnReason(await doc.getReturnDoc()) as Invoice;
  await ret.set('date', new Date('2026-04-02T00:00:00'));
  await ret.sync();
  await post(schemaName, ret.name as string);
  return (await fyo.doc.getDoc(schemaName, ret.name as string)) as Invoice;
}
/** The refund of a note, as the core drafts it, in cash. */
async function refund(note: Invoice) {
  const pay = note.getPayment() as Doc;
  await pay.set('date', new Date('2026-04-03T00:00:00'));
  await pay.sync();
  return pay.name as string;
}

test('setup: a company with a party in both roles', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Both Roles Co (synthetic)',
      fiscalYearStart: '2026-01-01',
      bankName: 'Sample Bank',
    } as Any),
    fyo
  );
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountType', 'rootType', 'isGroup'],
  })) as Any[];
  bank = accounts.find((a) => a.accountType === 'Bank' && !a.isGroup).name;
  fees = accounts.find(
    (a) => a.rootType === 'Expense' && !a.isGroup && !a.accountType
  ).name;
  await fyo.singles.AccountingSettings!.setAndSync({
    writeOffAccount: fees,
    enablePartialPayment: true,
    enableInvoiceReturns: true,
  } as Any);
  await tool('create_party', { name: BOTH, role: 'Both' });
  await tool('create_item', {
    name: 'Work',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.ok(bank && fees, `${bank}, ${fees}`);
});

const cases: [
  string,
  'S' | 'P',
  string,
  string | undefined,
  string,
  string[]
][] = [
  [
    'a purchase',
    'P',
    '100.00',
    undefined,
    'Pay',
    ['Cash Cr 100.00', 'Creditors Dr 100.00'],
  ],
  [
    'a purchase, 10.00 written off',
    'P',
    '100.00',
    '10.00',
    'Pay',
    ['Cash Cr 90.00', 'Creditors Dr 100.00', 'FEES Cr 10.00'],
  ],
  [
    'a part of a purchase',
    'P',
    '40.00',
    undefined,
    'Pay',
    ['Cash Cr 40.00', 'Creditors Dr 40.00'],
  ],
  [
    'a sale',
    'S',
    '100.00',
    undefined,
    'Receive',
    ['Cash Dr 100.00', 'Debtors Cr 100.00'],
  ],
  [
    'a sale, 10.00 written off',
    'S',
    '100.00',
    '10.00',
    'Receive',
    ['Cash Dr 90.00', 'Debtors Cr 100.00', 'FEES Dr 10.00'],
  ],
];
for (const [what, kind, amount, off, type, rows] of cases) {
  test(`${what}: the invoice decides`, async (t) => {
    const name = await invoice(kind, '2026-03-01', '100.00');
    const err = await error(async () => {
      const p = await draft(kind, name, amount, off);
      t.equal(p.paymentType, type, `drafted as ${type}`);
      await post('Payment', p.name);
      t.deepEqual(
        await posted(p.name),
        rows.map((r) => r.replace('FEES', fees)).sort(),
        'and posted that way, on the side of the invoice'
      );
      const side = kind === 'P' ? 'payable' : 'receivable';
      const line = (s: Any) => s.lines.find((l: Any) => l.name === p.name);
      const mine = await statement(side);
      t.deepEqual(
        [line(mine)?.kind, line(mine)?.amount],
        [type, `-${amount}`],
        `its ${side} statement takes it off what is owed`
      );
      t.equal(mine.ageing.difference, '0.00', 'and the ageing agrees');
      t.notOk(
        line(await statement(kind === 'P' ? 'receivable' : 'payable')),
        'and the other side does not have it'
      );
    });
    t.equal(err?.message ?? null, null, 'not refused');
  });
}

test('the refund of a debit note comes in, of a credit note goes out', async (t) => {
  for (const [schemaName, kind, type, rows] of [
    [
      'PurchaseInvoice',
      'P',
      'Receive',
      ['Cash Dr 100.00', 'Creditors Cr 100.00'],
    ],
    ['SalesInvoice', 'S', 'Pay', ['Cash Cr 100.00', 'Debtors Dr 100.00']],
  ] as const) {
    const name = await invoice(kind, '2026-04-01', '100.00');
    const p = await draft(kind, name, '100.00').catch(() => null);
    if (p) await post('Payment', p.name);
    const pay = await refund(await returned(schemaName, name));
    t.equal((await stored(pay)).paymentType, type, `${schemaName}: ${type}`);
    await post('Payment', pay);
    t.deepEqual(await posted(pay), [...rows], `${schemaName}: posted so`);
  }
  for (const side of ['payable', 'receivable'] as const)
    t.equal((await statement(side)).ageing.difference, '0.00', `${side} ties`);
});

test('a role changed since: the invoice still decides', async (t) => {
  const name = await invoice('P', '2026-04-05', '100.00');
  await fyo.db.update('Party', { name: BOTH, role: 'Customer' });
  fyo.doc.removeFromCache('Party', BOTH);
  const p = await draft('P', name, '100.00').catch((e: Any) => ({
    paymentType: e.message,
  }));
  t.equal(p.paymentType, 'Pay', 'a purchase is paid out');
  await fyo.db.update('Party', { name: BOTH, role: 'Both' });
  fyo.doc.removeFromCache('Party', BOTH);
});

test('with no accounts yet, the invoices decide; when they differ, the accounts do', async (t) => {
  const bill = await invoice('P', '2026-04-06', '90.00');
  const sale = await invoice('S', '2026-04-06', '80.00');
  /** A new payment of these invoices, its accounts still to be given. */
  const typeOf = async (
    refs: [string, string][],
    accounts: Record<string, string> = {}
  ) => {
    const p = fyo.doc.getNewDoc('Payment', {}, false) as Any;
    await p.set('party', BOTH);
    p.account = accounts.account;
    p.paymentAccount = accounts.paymentAccount;
    p.for = undefined;
    for (const [referenceType, referenceName] of refs)
      await p.append('for', { referenceType, referenceName });
    p.account = accounts.account;
    p.paymentAccount = accounts.paymentAccount;
    return (await p.getDirection()) ?? null;
  };
  const P: [string, string] = ['PurchaseInvoice', bill];
  const S: [string, string] = ['SalesInvoice', sale];
  t.equal(await typeOf([P]), 'Pay', 'a purchase: paid out');
  t.equal(await typeOf([S]), 'Receive', 'a sale: received');
  t.equal(await typeOf([]), null, 'no invoice: not guessed');
  t.equal(await typeOf([S, P]), null, 'one of each: not guessed');
  const out = { account: 'Cash', paymentAccount: 'Creditors' };
  const into = { account: 'Debtors', paymentAccount: 'Cash' };
  t.equal(await typeOf([S, P], out), 'Pay', 'one of each, cash goes out');
  t.equal(await typeOf([P, S], into), 'Receive', 'one of each, cash comes in');
});

/** One line on the bank statement, and a payment drafted from it. */
async function bankLine(amount: string, partyAccount?: string) {
  const n = ++seq;
  const imported = await tool('import_bank_statement', {
    account: bank,
    content: `Date,Description,Reference,Amount\n2026-05-0${
      (n % 9) + 1
    },Transfer ${n},BL-${n},${amount}`,
    mapping: {
      date: 'Date',
      description: 'Description',
      reference: 'Reference',
      amount: 'Amount',
    },
  });
  const [line] = (
    await read('list_unreconciled_bank_lines', {
      statement: imported.statement,
    })
  ).lines;
  return {
    line: line.name as string,
    run: () =>
      tool('create_draft_from_bank_line', {
        line: line.name,
        type: 'Payment',
        party: BOTH,
        paymentMethod: 'Bank',
        ...(partyAccount ? { partyAccount } : {}),
      }),
  };
}

test('a bank line with no invoice: the money and the account given decide', async (t) => {
  for (const [amount, account, type, rows] of [
    ['-30.00', 'Creditors', 'Pay', ['BANK Cr 30.00', 'Creditors Dr 30.00']],
    ['-31.00', 'Debtors', 'Pay', ['BANK Cr 31.00', 'Debtors Dr 31.00']],
    ['32.00', 'Debtors', 'Receive', ['BANK Dr 32.00', 'Debtors Cr 32.00']],
    ['33.00', 'Creditors', 'Receive', ['BANK Dr 33.00', 'Creditors Cr 33.00']],
  ] as const) {
    const { run } = await bankLine(amount, account);
    const p = (await run()).draft.payment;
    t.equal(p.paymentType, type, `${amount} on ${account}: ${type}`);
    await post('Payment', p.name);
    t.deepEqual(
      await posted(p.name),
      rows.map((r) => r.replace('BANK', bank)).sort(),
      'and posted so'
    );
  }
  for (const side of ['payable', 'receivable'] as const)
    t.equal((await statement(side)).ageing.difference, '0.00', `${side} ties`);
});

async function asked(t: Test, amount: string) {
  const { line, run } = await bankLine(amount);
  const err = await error(run);
  t.equal(
    err?.details?.bankCode,
    'BANK_PARTY_SIDE_NEEDED',
    `${amount}: asks as customer or as supplier`
  );
  t.equal(err?.details?.field, 'partyAccount', 'and names what to give');
  t.ok(
    /Debtors/.test(err?.message) && /Creditors/.test(err?.message),
    `with both accounts: ${String(err?.message)}`
  );
  const [customer, supplier] = amount.startsWith('-')
    ? ['you gave them a refund', 'you paid them or left a deposit']
    : ['they paid you or left a deposit', 'they gave you a refund'];
  t.ok(
    String(err?.message).includes(
      `Debtors if ${customer} as a customer, Creditors if ${supplier} as a supplier.`
    ),
    'and what each is for, this way round'
  );
  t.ok(
    /settles an invoice.*create_draft_payment/.test(err?.message),
    'and the way for the money of an invoice'
  );
  const [row] = (await fyo.db.getAllRaw('BankStatementLine', {
    fields: ['status', 'payment'],
    filters: { name: line },
  })) as Any[];
  t.deepEqual([row.status, row.payment], ['Unreconciled', null], 'no draft');
}

test('a bank line, no account given: asked, not guessed', async (t) => {
  await asked(t, '41.00');
  await asked(t, '-42.00');
  await fyo.db.update('Party', { name: BOTH, defaultAccount: 'Debtors' });
  fyo.doc.removeFromCache('Party', BOTH);
  // Set for one side's invoices, it doesn't say which side money is on.
  await asked(t, '-43.00');
  await fyo.db.update('Party', { name: BOTH, defaultAccount: null });
  fyo.doc.removeFromCache('Party', BOTH);

  // A chart with many: the first few it can use, and no disabled one.
  const { parentAccount } = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['parentAccount'],
      filters: { name: 'Debtors' },
    })) as Any[]
  )[0];
  const extra = ['Debtors 0 closed', 'Debtors 2', 'Debtors 3', 'Debtors 4'];
  for (const name of extra)
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount,
        rootType: 'Asset',
        accountType: 'Receivable',
      })
      .sync();
  await fyo.db.update('Account', { name: extra[0], disabled: true });
  const many = await error((await bankLine('44.00')).run);
  t.ok(
    String(many?.message).includes(
      'account: Debtors, Debtors 2, Debtors 3 or another receivable account if they paid'
    ),
    `three, and that there are others: ${String(many?.message)}`
  );
  for (const name of extra)
    await fyo.db.update('Account', { name, disabled: true });
});

test('with no invoice and no accounts, a party with one role decides', async (t) => {
  for (const [role, type] of [
    ['Supplier', 'Pay'],
    ['Customer', 'Receive'],
  ]) {
    const name = `Only a ${role} (synthetic)`;
    await fyo.doc.getNewDoc('Party', { name, role }).sync();
    const p = fyo.doc.getNewDoc('Payment', {}, false) as Any;
    await p.set('party', name);
    p.account = p.paymentAccount = undefined;
    t.equal(await p.getDirection(), type, `${role}: ${type}`);
  }
});

test('an older file: a posted payment keeps its type, a waiting one is asked again', async (t) => {
  // As older versions stored it: money out to the party, typed Receive.
  const older = async (amount: string) => {
    const { run } = await bankLine(amount, 'Creditors');
    const name = (await run()).draft.payment.name as string;
    await fyo.db.update('Payment', { name, paymentType: 'Receive' });
    fyo.doc.removeFromCache('Payment', name);
    return name;
  };
  const done = await older('-51.00');
  await post('Payment', done);
  await fyo.db.update('Payment', { name: done, paymentType: 'Receive' });
  fyo.doc.removeFromCache('Payment', done);
  const doc = await fyo.doc.getDoc('Payment', done);
  await doc.runFormulas();
  t.equal(doc.paymentType, 'Receive', 'a posted one keeps what was signed');
  fyo.doc.removeFromCache('Payment', done);
  await post('Payment', done, 'cancel');
  t.equal((await stored(done)).paymentType, 'Receive', 'also when cancelled');

  const waiting = await older('-52.00');
  const id = await ask('Payment', waiting);
  const shown = await read('get_approval', { id });
  const a = shown.approval ?? shown;
  t.equal(
    (a.snapshot ?? a.content).paymentType,
    'Pay',
    'a draft is shown the way its money goes'
  );
  await approve(id);
  await tool('submit_document', { schemaName: 'Payment', name: waiting });
  t.equal((await stored(waiting)).paymentType, 'Pay', 'and posted so');
});

/** What `run` was refused with: its code, words and details. */
async function refusedFor(t: Test, run: () => Promise<unknown>, what: string) {
  const e = await error(run);
  t.equal(e?.code, 'APPROVAL_STALE', `${what}: refused, ask again`);
  t.match(
    String(e?.message),
    /Pacioli corrected which way its money goes, from Receive to Pay[^.]*\. Nothing else in it changed\./,
    `${what}: says why`
  );
  t.doesNotMatch(
    String(e?.message),
    /was edited|Likely cause|posts differently/,
    `${what}: and guesses at nothing else`
  );
}

test('an approval asked for before the correction: refused, saying why', async (t) => {
  // As an older version left it: the draft and what was signed say Receive.
  const { getDirection } = Payment.prototype;
  const asOlder = async (run: () => Promise<unknown>) => {
    Payment.prototype.getDirection = () => Promise.resolve('Receive');
    try {
      await run();
    } finally {
      Payment.prototype.getDirection = getDirection;
    }
  };
  const draft = async (amount: string) => {
    const { run } = await bankLine(amount, 'Creditors');
    return (await run()).draft.payment.name as string;
  };
  const submit = (name: string) => () =>
    tool('submit_document', { schemaName: 'Payment', name });
  const askBatch = async (names: string[]) =>
    (
      await tool('request_batch_approval', {
        documents: names.map((name) => ({ schemaName: 'Payment', name })),
      })
    ).batch.id as string;
  const approveBatch = (id: string) =>
    decideBatch(
      fyo,
      id,
      {
        decision: 'approve',
        approverId: 'owner',
        approverKind: 'human',
        reason: 'ok',
      } as Any,
      TOKEN
    );

  let one = '';
  let id = '';
  await asOlder(async () => {
    one = await draft('-61.00');
    id = await ask('Payment', one);
  });
  await refusedFor(t, () => approve(id), 'approving it');

  await asOlder(async () => {
    one = await draft('-62.00');
    await approve(await ask('Payment', one));
  });
  await refusedFor(t, submit(one), 'posting it');
  await post('Payment', one);
  t.equal((await stored(one)).paymentType, 'Pay', 'asked again, it posts');

  let batch = '';
  await asOlder(async () => {
    one = await draft('-63.00');
    batch = await askBatch([one, await draft('-64.00')]);
  });
  await refusedFor(t, () => approveBatch(batch), 'approving its batch');

  await asOlder(async () => {
    one = await draft('-65.00');
    batch = await askBatch([one, await draft('-66.00')]);
    await approveBatch(batch);
  });
  await refusedFor(t, submit(one), 'posting it from its batch');

  // Issue 133: asked for by a version whose payments had no roundOff.
  const asked = async (names: string[]) => {
    const made = await askBatch(names);
    for (const name of names) {
      const [item] = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
        fields: ['name'],
        filters: { batch: made, referenceName: name },
      })) as Any[];
      const sourceHash = await olderSourceHash(fyo, 'Payment', name, [
        'roundOff',
      ]);
      await fyo.db.update('AgentApprovalBatchItem', {
        name: item.name,
        sourceHash,
      });
    }
    await approveBatch(made);
  };
  let other = '';
  await asOlder(async () => {
    one = await draft('-68.00');
    other = await draft('69.00');
    await asked([one, other]);
  });
  await refusedFor(t, submit(one), 'posting it from an older batch');
  await tool('discard_draft', { schemaName: 'Payment', name: one });
  t.equal(
    (await error(submit(other)))?.code,
    'APPROVAL_REQUIRED',
    'discarded after that refusal: its batch ends'
  );

  // Edited too: then the direction isn't the whole reason.
  await asOlder(async () => {
    one = await draft('-67.00');
    await approve(await ask('Payment', one));
  });
  await fyo.db.update('Payment', { name: one, referenceId: 'changed-by-hand' });
  fyo.doc.removeFromCache('Payment', one);
  const edited = await error(submit(one));
  t.equal(edited?.code, 'APPROVAL_STALE', 'edited as well: refused');
  t.doesNotMatch(
    String(edited?.message),
    /Nothing else in it changed/,
    'and not put down to the correction'
  );
});

test('the list of batches: a field emptied or filled since is seen', async (t) => {
  const names: string[] = [];
  for (const amount of ['71.00', '72.00']) {
    const { run } = await bankLine(amount, 'Debtors');
    names.push((await run()).draft.payment.name as string);
  }
  const [emptied, filled] = names;
  const set = async (name: string, referenceId: string | null) => {
    await fyo.db.update('Payment', { name, referenceId });
    fyo.doc.removeFromCache('Payment', name);
  };
  await set(emptied, 'TT-1');
  await set(filled, null);
  const { batch } = await tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'Payment', name })),
  });
  // As the approvals page lists it: the quick look.
  const outOfDate = async () =>
    (
      await describeBatch(fyo, (await getBatch(fyo, batch.id as string))!, {
        checkCurrent: 'quick',
      })
    ).notCurrent!.map(({ name }) => name);
  t.deepEqual(await outOfDate(), [], 'as asked for');
  await set(emptied, null);
  t.deepEqual(await outOfDate(), [emptied], 'one field emptied');
  await set(emptied, 'TT-1');
  t.deepEqual(await outOfDate(), [], 'as it was again');
  await set(filled, 'TT-2');
  t.deepEqual(await outOfDate(), [filled], 'an empty field filled');
  await set(filled, null);
});

test('close', async () => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await closeTestFyo(fyo, __filename);
});
