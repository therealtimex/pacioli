/**
 * Issue 263 (task wo1): a payment with a write-off posts the money that
 * moved. Here: the Vietnamese books and F01-DNN (new payments, old ones and
 * a cancelled old one), the household's cost kinds and yearly settlement,
 * and approvals given while the write-off went in and out of cash.
 * Synthetic companies and figures (rule 9).
 */
import { Payment } from 'models/baseModels/Payment/Payment';
import { planWriteOffRepair } from 'models/posting/writeOffRepair';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { postingWriteOffsTheOldWay } from 'tests/oldWriteOff';
import { VN_CHART } from 'tests/vietnam';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { postingDifference } from '../postingPreview';
import type { PostingLine } from '../postingPreview';
import { accountingBookPrintModel } from '../tools/books';
import { statutoryFormPdf } from '../tools/forms';
import { findBook } from 'regional/books';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-write-off-moved-263';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const read = async (n: string, i: Any) =>
  (await invokeAgentTool(fyo, n, i)).result as Any;
const tool = (n: string, i: Any) =>
  read(n, {
    idempotencyKey: `wo263-${n}-${++seq}-abcdefgh`,
    agentId: 'agent-books',
    reason: 'issue 263',
    ...i,
  });
const human = {
  decision: 'approve',
  approverId: 'owner',
  approverKind: 'human',
  reason: 'ok',
} as Any;
const ask = async (schemaName: string, name: string, action?: string) =>
  (
    await tool('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    })
  ).approval.id as string;
const post = async (schemaName: string, name: string, action?: string) => {
  await decideApproval(fyo, await ask(schemaName, name, action), human, TOKEN);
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
let rows: Any[] = [];
const no = (n: string) => rows.find((r) => r.accountNumber === n)?.name;
let cash = '';
let bank = '';

const invoice = async (
  kind: 'S' | 'P',
  date: string,
  rate: string,
  tax: string | null = null
) => {
  const r = await tool(
    kind === 'S'
      ? 'create_draft_sales_invoice'
      : 'create_draft_purchase_invoice',
    {
      party: kind === 'S' ? 'Cust' : 'Supp',
      date,
      items: [{ item: 'Thing', quantity: 1, rate, tax }],
    }
  );
  await post(kind === 'S' ? 'SalesInvoice' : 'PurchaseInvoice', r.name);
  return r.name as string;
};
/** A payment draft for all of a new invoice, `off` of it written off. */
const draft = async (
  kind: 'S' | 'P',
  date: string,
  amount: string,
  off: string,
  account = cash,
  tax: string | null = null
) => {
  const total = tax ? String((Number(amount) * 11) / 10) : amount;
  const r = await tool('create_draft_payment', {
    invoiceType: kind === 'S' ? 'SalesInvoice' : 'PurchaseInvoice',
    invoice: await invoice(kind, date, amount, tax),
    date,
    amount: total,
    ...(off === '0' ? {} : { writeoff: off }),
    cashAccount: account,
    paymentMethod: account === cash ? 'Cash' : 'Bank',
    ...(account === cash
      ? {}
      : { referenceId: `R${++seq}`, clearanceDate: date }),
  });
  return r.payment.name as string;
};
const pay = async (...a: Parameters<typeof draft>) => {
  const name = await draft(...a);
  await post('Payment', name);
  return name;
};
const old = (...a: Parameters<typeof draft>) =>
  postingWriteOffsTheOldWay(() => pay(...a));

test('setup: a Vietnamese household on the income method', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Sample Co (synthetic)',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      bankName: 'Sample Bank',
      chartOfAccounts: VN_CHART,
    } as Any),
    fyo
  );
  rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup'],
  })) as Any[];
  cash = no('1111');
  bank = no('1121');
  const cost = rows.find(
    (r) => !r.isGroup && String(r.accountNumber).startsWith('642')
  )!.name;
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ writeOffAccount: cost } as Any);
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Held 10',
      details: [
        { account: no('33312'), payment_account: no('33311'), rate: 10 },
      ],
    } as Any)
    .sync();
  await tool('create_party', { name: 'Cust', role: 'Customer' });
  await tool('create_party', { name: 'Supp', role: 'Supplier' });
  await tool('create_item', {
    name: 'Thing',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: no('5113') ?? no('5113-05'),
    expenseAccount: cost,
    tax: null,
  });
  t.ok(cash && bank && cost, `${cash}, ${bank}, ${cost}`);
});

test('an approval names the payment by the money its cash row posts', async (t) => {
  for (const [kind, off, way] of [
    ['S', '10000', 'debit'],
    ['P', '10000', 'credit'],
  ] as ['S' | 'P', string, 'debit' | 'credit'][]) {
    const name = await draft(kind, '2026-02-03', '110000', off);
    const { approval } = await tool('request_approval', {
      schemaName: 'Payment',
      name,
    });
    const shown = await read('get_approval', { id: approval.id });
    const a = shown.approval ?? shown;
    const lines = a.posting.lines ?? a.posting;
    const of = (account: string) =>
      lines.filter((l: Any) => l.account === account);
    const { moved, writtenOff, settled } = a.overview.payment;
    t.deepEqual(
      of(cash).map((l: Any) => l[way]),
      [moved],
      `${kind}: cash, once, by what it is named by (${moved})`
    );
    t.deepEqual(
      [moved, writtenOff, settled],
      ['100000.00', '10000.00', '110000.00']
    );
    t.deepEqual(
      of(no(kind === 'S' ? '131' : '331')).map((l: Any) =>
        kind === 'S' ? l.credit : l.debit
      ),
      [settled],
      `${kind}: the party's account, by the debt settled`
    );
  }
});

const book = (id: string, fromDate: string, toDate: string, more: Any = {}) =>
  read('get_accounting_book', { book: id, fromDate, toDate, ...more });
const section = (b: Any, code: string) =>
  b.sections.find((s: Any) => s.account?.code === code);

test('new payments: one row in the cash books, 131 and 331 split', async (t) => {
  const a = await pay('S', '2026-03-03', '110000', '10000');
  const b = await pay('P', '2026-03-04', '110000', '10000', bank);
  const s04 = section(
    await book('VN-S04b-DNN', '2026-03-01', '2026-03-31'),
    '1111'
  );
  t.deepEqual(
    [
      s04.debit,
      s04.credit,
      s04.rows
        .filter((r: Any) => r.reference?.referenceName === a)
        .map((r: Any) => [r.cells.contraAccount, r.cells.inflow]),
      s04.oldWriteOffs,
    ],
    ['100000.00', '0.00', [['131', '100000.00']], undefined],
    'S04b: 100,000 in, against 131, and no line under it'
  );
  const parties = await book('VN-S12-DNN', '2026-03-01', '2026-03-31');
  const split = (code: string, name: string, side: string) =>
    section(parties, code)
      .rows.filter((r: Any) => r.reference?.referenceName === name)
      .map((r: Any) => [r.cells.contraAccount.slice(0, 3), r.cells[side]])
      .sort();
  t.deepEqual(
    split('131', a, 'credit'),
    [
      ['111', '100000.00'],
      ['642', '10000.00'],
    ],
    '131: 100,000 against cash, 10,000 against the write-off'
  );
  t.deepEqual(
    split('331', b, 'debit'),
    [
      ['112', '100000.00'],
      ['642', '10000.00'],
    ],
    '331: the mirror'
  );
  t.deepEqual(
    (
      await read('get_statutory_form', {
        form: 'VN-F01-DNN',
        fromDate: '2026-03-01',
        toDate: '2026-03-31',
      })
    ).oldWriteOffs,
    undefined,
    'F01-DNN: no line'
  );
});

test('a month with an old, a new and a cancelled old payment: the line has the old one only', async (t) => {
  const from = '2026-04-01';
  const to = '2026-04-30';
  await old('S', '2026-04-02', '110000', '10000');
  await pay('S', '2026-04-03', '55000', '5000');
  const gone = await old('S', '2026-04-04', '33000', '3000');
  await post('Payment', gone, 'cancel');
  await old('P', '2026-04-05', '22000', '2000', bank);
  const line = (n: string) => ({
    amount: `${n}.00`,
    words: {
      local: `Số phát sinh thu và chi đều gồm ${n}.00 không thực thu, thực chi: chênh lệch được ghi giảm khi thanh toán. Số dư là đúng.`,
      en: `Money in and money out each include ${n}.00 that didn't move: differences closed on payments. The balance is right.`,
    },
  });
  for (const [id, code, n, extra] of [
    ['VN-S04a-DNN', '1111', '10000', {}],
    ['VN-S04b-DNN', '1111', '10000', {}],
    ['VN-S05-DNN', '1121', '2000', {}],
    ['VN-S03b-DNN', '111', '10000', { account: '111' }],
  ] as [string, string, string, Any][]) {
    const b = await book(id, from, to, extra);
    const s = section(b, code);
    t.deepEqual(s?.oldWriteOffs, line(n), `${id}, ${code}: ${n}`);
    t.ok(
      b.checks.every((c: Any) => c.ties),
      `${id} still ties to the trial balance`
    );
  }
  const s04 = section(await book('VN-S04b-DNN', from, to), '1111');
  t.deepEqual(
    [s04.debit, s04.credit],
    ['160000.00', '10000.00'],
    'the old payment prints as posted: 110,000 in and 10,000 out; the new one 50,000'
  );
  const s12 = await book('VN-S12-DNN', from, to);
  t.notOk(
    s12.sections.some((s: Any) => s.oldWriteOffs),
    'a book that is not of cash has no line'
  );

  const form = await read('get_statutory_form', {
    form: 'VN-F01-DNN',
    fromDate: from,
    toDate: to,
  });
  t.deepEqual(
    form.oldWriteOffs.map((o: Any) => [o.account, o.amount]),
    [
      ['111', '10000.00'],
      ['112', '2000.00'],
    ],
    'F01-DNN: a line for each account, named'
  );
  t.deepEqual(
    form.lines
      .filter((l: Any) => l.code === '111')
      .map((l: Any) => l.amounts.periodDebit),
    ['160000.00'],
    'and its cells as posted'
  );
  const csv = await book('VN-S04b-DNN', from, to, { format: 'csv' });
  t.match(csv.csv, /10000\.00 không thực thu/, 'the book CSV has it');
  const formCsv = await read('get_statutory_form', {
    form: 'VN-F01-DNN',
    fromDate: from,
    toDate: to,
    format: 'csv',
  });
  t.match(formCsv.csv, /Tài khoản 112: .*2000\.00/, 'the form CSV has it');
  const model = await accountingBookPrintModel(
    fyo,
    findBook('VN-S04b-DNN')!,
    await book('VN-S04b-DNN', from, to)
  );
  t.ok(
    model.rows.some(
      (r) => r.span === 0 && /gồm 10\.000 không thực thu/.test(r.cells[0])
    ),
    'the book PDF has it, in the reader’s number format'
  );
  const pdf = await statutoryFormPdf({ fyo } as Any, {
    form: 'VN-F01-DNN',
    fromDate: from,
    toDate: to,
  });
  t.match(
    pdf.model.checks[0],
    /^Tài khoản 111: .*10\.000 .*Account 111: /,
    'the form PDF has it, under the table'
  );
});

test('the search: a transfer, and a write-off on the cash account itself', async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  const usual = settings.writeOffAccount as string;
  const core = async (v: Any) => {
    const d = fyo.doc.getNewDoc('Payment', {
      party: 'Cust',
      paymentMethod: 'Cash',
      ...v,
    }) as Payment;
    await d.sync();
    await post('Payment', d.name!);
  };
  const s04 = async (month: string) =>
    section(await book('VN-S04b-DNN', `${month}-01`, `${month}-28`), '1111');
  const transfer = (day: string, off: number) => ({
    paymentType: 'Receive',
    date: new Date(day),
    account: bank,
    paymentAccount: cash,
    amount: fyo.pesa(9000),
    writeoff: fyo.pesa(off),
  });
  await postingWriteOffsTheOldWay(() => core(transfer('2026-05-02', 0)));
  t.equal((await s04('2026-05')).oldWriteOffs, undefined, 'a transfer: none');
  await postingWriteOffsTheOldWay(() => core(transfer('2026-06-02', 500)));
  t.equal(
    (await s04('2026-06')).oldWriteOffs?.amount,
    '500.00',
    'an old transfer with 500 kept back: 500, on the account it came out of'
  );
  await settings.setAndSync({ writeOffAccount: cash } as Any);
  await old('S', '2026-07-02', '11000', '1000');
  await settings.setAndSync({ writeOffAccount: usual } as Any);
  t.equal(
    (await s04('2026-07')).oldWriteOffs,
    undefined,
    'written off to the cash account itself: not taken'
  );
});

test('the household: a customer’s write-off is wholly kind (e), and no total moves', async (t) => {
  const kinds = async (from: string, to: string) => {
    const b = await book('VN-S2c-HKD', from, to);
    const out: Any = {};
    for (const s of b.sections)
      for (const r of s.rows)
        if (r.reference?.referenceType === 'Payment')
          out[`${s.key}`] = (out[s.key] ?? 0) + Number(r.cells.amount);
    const costs = b.sections
      .flatMap((s: Any) => s.rows)
      .filter((r: Any) => /^(Cộng \(a|3\.|4\.)/.test(r.cells.description ?? ''))
      .map((r: Any) => r.cells.amount);
    return { kinds: Object.values(out), costs };
  };
  // The same documents, the old way in August and the new in September.
  await old('S', '2026-08-03', '110000', '10000');
  await pay('S', '2026-09-03', '110000', '10000');
  const was = await kinds('2026-08-01', '2026-08-31');
  const is = await kinds('2026-09-01', '2026-09-30');
  t.deepEqual(
    was.kinds,
    [833, 9167],
    'old: 833 in (d), 9,167 in (e), as posted'
  );
  t.deepEqual(is.kinds, [10000], 'new: 10,000 in (e)');
  t.deepEqual(is.costs, was.costs, 'the total, the difference and the tax');
  t.ok(is.costs.length >= 2, `read: ${is.costs.join(', ')}`);
  const both = await kinds('2026-08-01', '2026-09-30');
  t.deepEqual(
    both.kinds,
    [833, 19167],
    'a period with one of each: each keeps its own split'
  );
});

test('approved before, posted after: refused, with a reason that is true in each case', async (t) => {
  const day = '2026-10-05';
  const made = <T>(run: () => Promise<T>) => postingWriteOffsTheOldWay(run);
  const approved = async (name: string) => {
    const id = await ask('Payment', name);
    await decideApproval(fyo, id, human, TOKEN);
    return id;
  };
  const submit = (name: string) =>
    error(() => tool('submit_document', { schemaName: 'Payment', name }));

  const inn = await draft('S', day, '110000', '10000');
  await made(() => approved(inn));
  const e1 = await submit(inn);
  t.equal(e1?.code, 'APPROVAL_STALE');
  t.match(
    e1.message,
    /It was approved as .*110.*into .* and .*10.* back out; it now posts .*100.* in, once\. .* Nothing was posted; request approval again/,
    e1.message
  );
  t.doesNotMatch(
    e1.message,
    /stock entry|master data/,
    'not the general reason'
  );

  const out = await draft('P', day, '110000', '10000');
  const pending = await made(() => ask('Payment', out));
  const e2 = await error(() => decideApproval(fyo, pending, human, TOKEN));
  t.match(
    e2?.message,
    /It was requested as .* out of .* back in; it now posts .* out, once\. .* Nothing was approved/,
    e2?.message
  );
  t.doesNotMatch(e2.message, /approved as|Nothing was posted/, 'nothing false');
  const shown = (await read('get_approval', { id: pending })).postsDifferently;
  t.deepEqual(
    [shown.moved?.way, shown.moved?.account, Boolean(shown.moved?.now)],
    ['out', cash, true],
    'get_approval gives the same, as data for the page'
  );

  const whole = fyo.doc.getNewDoc('Payment', {
    party: 'Cust',
    paymentType: 'Receive',
    paymentMethod: 'Cash',
    date: new Date(day),
    account: no('131'),
    paymentAccount: cash,
    amount: fyo.pesa(2000),
    writeoff: fyo.pesa(2000),
  }) as Payment;
  await whole.sync();
  await made(() => approved(whole.name!));
  const e3 = await submit(whole.name!);
  t.match(
    e3?.message,
    /no money moved, so it now posts nothing on /,
    e3?.message
  );
  t.doesNotMatch(e3.message, /once/, 'it does not say an amount posts');

  // A batch: what is before it posts; it and the rest wait.
  const first = await draft('S', day, '7000', '0');
  const second = await draft('S', day, '11000', '1000');
  const batch = await made(async () => {
    const b = (
      await tool('request_batch_approval', {
        documents: [first, second].map((name) => ({
          schemaName: 'Payment',
          name,
        })),
      })
    ).batch;
    await decideBatch(fyo, b.id, human, TOKEN);
    return b.id;
  });
  const ran = await tool('submit_batch', { batchId: batch });
  t.equal(ran.posted, 1, 'the one before it posts');
  t.equal(ran.stoppedAt?.name, second);
  t.match(
    ran.stoppedAt.error,
    /This payment wasn't posted; what the batch posted before it stays posted; request a new batch of the documents not posted yet/,
    ran.stoppedAt.error
  );
  t.doesNotMatch(ran.stoppedAt.error, /Nothing was posted/);
  // Its refused payment discarded, the old batch has nothing left to post.
  await tool('discard_draft', { schemaName: 'Payment', name: second });
  const over = await read('get_batch_approval', { id: batch });
  t.equal(
    (over.batch ?? over).effectiveStatus,
    'lapsed',
    'the refused payment discarded, the old batch lapses'
  );
  const third = await draft('S', day, '11000', '1000');
  const waiting = await made(
    async () =>
      (
        await tool('request_batch_approval', {
          documents: [{ schemaName: 'Payment', name: third }],
        })
      ).batch.id
  );
  const e4 = await error(() => decideBatch(fyo, waiting, human, TOKEN));
  t.match(e4?.message, /posts only the money that moved/, e4?.message);

  await post('Payment', inn);
  t.pass('asked again, it posts');
});

test('the reason is given only when nothing else changed', (t) => {
  const l = (account: string, debit: string, credit: string): PostingLine =>
    ({ account, party: 'Cust', debit, credit } as PostingLine);
  const was = [
    l('Cash', '110.00', '10.00'),
    l('Debtors', '0.00', '110.00'),
    l('Write Off', '10.00', '0.00'),
    l('Tax', '5.00', '0.00'),
    l('Held', '0.00', '5.00'),
  ];
  const now = [l('Cash', '100.00', '0.00'), ...was.slice(1)];
  const moved = (a: PostingLine[], b: PostingLine[]) =>
    postingDifference(a, b)?.moved;
  t.ok(moved(was, now), 'only the cash row');
  t.notOk(
    moved(was, [
      ...now.slice(0, 2),
      l('Other', '10.00', '0.00'),
      ...now.slice(3),
    ]),
    'the write-off account changed too'
  );
  t.notOk(
    moved(was, [
      ...now.slice(0, 3),
      l('Tax', '6.00', '0.00'),
      l('Held', '0.00', '6.00'),
    ]),
    'a tax row changed too'
  );
  t.notOk(moved(was, [...now, l('Extra', '1.00', '0.00')]), 'a row more');
  t.notOk(
    moved(was, [l('Cash', '99.00', '0.00'), ...now.slice(1)]),
    'another amount'
  );
  t.notOk(
    moved([l('Cash', '7.00', '0.00')], [l('Cash', '8.00', '0.00')]),
    'nothing written off'
  );
  t.end();
});

test('held tax: the four shapes are right for the repair, and nothing is logged', async (t) => {
  await pay('S', '2026-11-03', '100000', '10000', cash, 'Held 10');
  const plan = await planWriteOffRepair(fyo);
  t.deepEqual([plan.changes, plan.repaired], [[], []], 'nothing changed');
  t.deepEqual(
    plan.notRepaired.map((r) => r.reason),
    [
      'its ledger rows (3 rows) are neither the upstream write-off posting nor the fixed one; check it by hand',
    ],
    'only the payment written off to the cash account itself is named, as before'
  );
});

closeTestFyo(fyo, __filename);
