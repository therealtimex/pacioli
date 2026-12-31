/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * A draft's line without tax, whose item has a tax now: the draft, the request,
 * the approval (approved ones too), the batch and the answer that posts it name
 * the line and ask. And where nothing is said. Synthetic (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { serializeInvoice } from '../helpers';
import { itemTaxNow } from '../itemTaxNow';
import { asBefore } from './linesShop384';
import { shop } from './tillPrices325';
import { closeAll, group, make, TOKEN } from './vatCompany287';
import type { Any, Company } from './vatCompany287';

const DATE = '2026-08-05';
const [SI, PI] = ['SalesInvoice', 'PurchaseInvoice'];
const TEN = 'VAT-10-OUT';
const YES = {
  ...{ decision: 'approve', approverId: 'Chủ', approverKind: 'human' },
  reason: 'ok',
} as Any;
let n = 0;

async function item(c: Company, tax: string | null = null) {
  const name = `Việc ${++n}`;
  await c.write('create_item', {
    ...{ name, for: 'Both', itemType: 'Service', tax },
    ...{ incomeAccount: c.acc('5113'), expenseAccount: c.acc('6422') },
  });
  return name;
}
const draft = async (c: Company, schemaName: string, items: string[]) =>
  (
    await c.write(
      schemaName === SI
        ? 'create_draft_sales_invoice'
        : 'create_draft_purchase_invoice',
      {
        ...{ party: schemaName === SI ? 'KH' : 'NCC', date: DATE },
        items: items.map((name) => ({
          ...{ item: name, quantity: 1, rate: '20000', tax: null },
        })),
      }
    )
  ).name as string;
const tax = (c: Company, name: string, to: string) =>
  c.write('update_item', { name, tax: to });
const said = async (c: Company, schemaName: string, name: string) =>
  itemTaxNow(await c.doc(schemaName, name));

test('from the draft to the posting, a sale and a bill', async (t) => {
  const c = await make(null);
  const rows = [
    [
      ...[SI, TEN, 'no tax, but the item has VAT-10-OUT now. '],
      ...['Was the tax forgotten here?', 'ask how to correct it'],
    ],
    // On a bill, a sales tax is only what the item is set to (Product/UX).
    ...[TEN, 'VAT-10-IN'].map((to) => [
      ...[PI, to, `no tax on this bill; the item’s tax setting is ${to} now. `],
      'That setting doesn’t tell whether the supplier charged tax. Look at the supplier’s invoice.',
      'ask how to correct the bill',
    ]),
  ];
  for (const [schemaName, to, fact, asks, corrected] of rows) {
    const name = await item(c);
    const its = { schemaName, name: await draft(c, schemaName, [name]) };
    t.equal(await said(c, schemaName, its.name), null, 'no tax on the item');
    const changed = await tax(c, name, to);
    t.deepEqual(
      changed.draftsWithoutTax?.documents,
      [{ ...its, lines: [1] }],
      'who gives the item its tax hears of it'
    );
    const read: Any = await serializeInvoice(
      c.fyo,
      await c.doc(schemaName, its.name)
    );
    const words = read.itemTaxNow;
    t.deepEqual(words?.lines, [{ line: 1, item: name, tax: to }], schemaName);
    t.ok(
      words.message.startsWith(`Line 1, ${name}: ${fact}${asks}`),
      words.message
    );
    t.ok(words.question.en.includes('don’t approve this'), 'not decided yet');

    const { approval } = await c.write('request_approval', its);
    t.deepEqual(approval.itemTaxNow, words, 'the request says the same');
    await decideApproval(c.fyo, approval.id, YES, TOKEN);
    const after = await c.read('get_approval', { id: approval.id });
    const now = (after.approval ?? after).itemTaxNow;
    for (const [lang, stop] of [
      ['en', 'tell your agent not to post it, but to'],
      ['vi', 'hãy bảo agent của bạn đừng ghi sổ, mà'],
      ['pl', 'powiedz agentowi, żeby tego nie księgował, tylko'],
    ])
      t.ok(now.question[lang].includes(stop), `approved, ${lang}: ${stop}`);
    // The price agreed can have the tax in it: a sale says so, a bill doesn't.
    for (const [lang, dearer] of [
      ['en', 'Adding tax here increases the total. Check the agreed price'],
      ['vi', 'Hãy kiểm tra giá đã thỏa thuận trước khi duyệt.'],
      ['pl', 'Przed zatwierdzeniem sprawdź uzgodnioną cenę.'],
    ])
      for (const { question } of [words, now])
        t.equal(question[lang].includes(dearer), schemaName === SI, dearer);

    const posted = await c.write('submit_document', its);
    t.deepEqual(posted.postedWithoutTax?.lines, words.lines, 'and the posting');
    t.ok(posted.postedWithoutTax.message.includes(corrected), corrected);
    t.ok(
      posted.postedWithoutTax.message.includes(
        'Change nothing before they answer.'
      ),
      'no order to correct it'
    );
    t.equal(posted.itemTaxNow, undefined, 'as a fact, no question');
    t.equal(await said(c, schemaName, its.name), null, 'then nothing more');
  }
  t.end();
});

test('which lines are named', async (t) => {
  const c = await make(null);
  const [plain, zero, kct] = [await item(c), await item(c), await item(c)];
  const all = await draft(c, SI, [plain, zero, kct]);
  await tax(c, zero, 'VAT-0-OUT');
  await tax(c, kct, 'VAT-KCT-OUT');
  t.equal(await said(c, SI, all), null, 'no tax, 0% and not subject');

  const doc = c.fyo.doc.getNewDoc('ItemGroup', { name: 'Nhóm', tax: TEN });
  await doc.sync();
  const grouped = await item(c);
  const ofGroup = await draft(c, SI, [plain, grouped]);
  await (await c.doc('Item', grouped)).setAndSync('itemGroup', 'Nhóm');
  t.deepEqual(
    (await said(c, SI, ofGroup))?.lines,
    [{ line: 2, item: grouped, tax: TEN }],
    'the tax of its group, on its own line'
  );

  const seven: string[] = [];
  while (seven.length < 7) seven.push(await item(c));
  const long = await draft(c, SI, seven);
  for (const name of seven) await tax(c, name, TEN);
  const many = await said(c, SI, long);
  t.equal(many?.lines.length, 7, 'every line for the agent');
  t.ok(many?.fact.en.endsWith('And 2 more.'), 'five for the page');

  const issued: Any = await c.doc(SI, ofGroup);
  issued.invoiceNumber = '00000012';
  const words = await itemTaxNow(issued);
  t.ok(
    words?.question.en.includes('ask your accountant before you decide'),
    'an invoice already issued to the customer'
  );
  t.ok(
    (await itemTaxNow(issued, true))?.question.en.includes(
      'tell your agent not to post it yet, and ask your accountant'
    ),
    'approved already'
  );
  t.end();
});

test('a credit note, and a sale with nothing added on top', async (t) => {
  const c = await make(null);
  const name = await item(c);
  const sale = await draft(c, SI, [name]);
  await c.post(SI, sale);
  await tax(c, name, TEN);
  const back = await c.write('create_draft_credit_note', {
    ...{ invoiceType: SI, invoice: sale, date: DATE },
    ...{ returnReason: 'trả lại', lines: [{ item: name, quantity: 1 }] },
  });
  t.equal(await said(c, SI, back.name), null, 'has its invoice’s tax');

  const m = await make('micro', group(1));
  const its = await item(m);
  const [sold, bought] = [await draft(m, SI, [its]), await draft(m, PI, [its])];
  await tax(m, its, TEN);
  t.equal(await said(m, SI, sold), null, 'VAT as a share of revenue: a sale');
  t.equal((await said(m, PI, bought))?.lines.length, 1, 'its bill is asked');
  t.end();
});

test('update_item names what is still without the tax', async (t) => {
  const c = await make(null);
  const [name, other] = [await item(c), await item(c)];
  const posted = await draft(c, SI, [name]);
  await c.post(SI, posted);
  await draft(c, SI, [other]);
  const sale = await draft(c, SI, [other, name]);
  const bill = await draft(c, PI, [name]);
  const its = { schemaName: SI, name: sale };
  const { approval } = await c.write('request_approval', its);
  await decideApproval(c.fyo, approval.id, YES, TOKEN);

  const no = async (to: string | null, why: string) =>
    t.equal(
      (await c.write('update_item', { name, tax: to })).draftsWithoutTax,
      undefined,
      why
    );
  await no('VAT-0-OUT', '0%');
  await no(null, 'no tax');
  const rate = await c.write('update_item', { name, rate: '30000' });
  t.equal(rate.draftsWithoutTax, undefined, 'another field');

  const { draftsWithoutTax: left } = await tax(c, name, TEN);
  t.deepEqual(
    left?.documents,
    [
      { ...its, lines: [2] },
      { schemaName: PI, name: bill, lines: [1] },
    ],
    'an approved one too; not the posted one, nor another item’s'
  );
  t.ok(left.message.includes(`${sale}, ${bill}. `), left.message);
  t.ok(
    left.message.endsWith(
      "For a sale: was the tax forgotten? For a bill: does the supplier's invoice show tax?"
    ),
    'a question for each kind'
  );
  t.equal(left.notRead, undefined, 'all were read');
  t.equal(
    (await tax(c, name, TEN)).draftsWithoutTax,
    undefined,
    'nothing changed: said already'
  );
  t.end();
});

test('approved by a version that knew no such rule, then taxed', async (t) => {
  const c = await make(null);
  const name = await item(c);
  const its = { schemaName: SI, name: '' };
  await asBefore(async () => {
    its.name = await draft(c, SI, [name]);
    const { approval } = await c.write('request_approval', its);
    await decideApproval(c.fyo, approval.id, YES, TOKEN);
  });
  await tax(c, name, TEN);
  const posted = await c.write('submit_document', its);
  t.equal(posted.grandTotal, '20000.00', 'posts as it was approved');
  t.equal(posted.postedWithoutTax?.lines.length, 1, 'and says so');
  t.end();
});

test('a batch', async (t) => {
  const c = await make(null);
  const name = await item(c);
  const names = [await draft(c, SI, [name]), await draft(c, PI, [name])];
  await tax(c, name, TEN);
  const documents = [
    { schemaName: SI, name: names[0] },
    { schemaName: PI, name: names[1] },
  ];
  const asked = await c.write('request_batch_approval', { documents });
  const id = (asked.batch ?? asked).id as string;
  const seen = async () => {
    const r = await c.read('get_batch_approval', { id, checkCurrent: true });
    return ((r.batch ?? r).itemTaxesNow ?? []) as Any[];
  };
  const before = await seen();
  t.deepEqual(
    before.map((x) => [x.schemaName, x.name, x.lines.length]),
    [
      [SI, names[0], 1],
      [PI, names[1], 1],
    ],
    'each document'
  );
  await decideBatch(c.fyo, id, YES, TOKEN);
  t.ok(
    (await seen()).every((x) => x.question.en.includes('not to post it')),
    'approved, not posted yet'
  );
  const posted = await c.write('submit_batch', { batchId: id });
  t.deepEqual(
    posted.postedWithoutTax?.map((x: Any) => x.name).sort(),
    [...names].sort(),
    'and the posting'
  );
  t.end();
});

const atTill = shop(__filename);
test('a sale paid at the till, whose item gets a tax before the close', async (t) => {
  await atTill.setup();
  const name = await atTill.item();
  const session = await atTill.open();
  const paid = await atTill.sell(session, [[name, 1]]);
  const changed = await atTill.write('update_item', { name, tax: TEN });
  t.equal(changed.draftsWithoutTax, undefined, 'nobody can change it');
  const next = await atTill.sell(session, [[name, 1]]);

  const batch = await atTill.close(session);
  for (const isDecided of [false, true]) {
    if (isDecided) await atTill.decide(batch);
    const [note, ...more] = (await atTill.batchOf(batch)).itemTaxesNow;
    t.deepEqual([note.name, more.length], [paid, 0], 'the first one only');
    for (const [lang, says, never] of [
      ['en', 'cannot add tax to this paid', /approve this|your agent|the total/],
      ['vi', 'không thể thêm thuế vào đơn', /đừng duyệt|agent|làm tăng/],
      ['pl', 'nie może doliczyć podatku', /nie zatwierdzaj|agent|zwiększy/],
    ] as [string, string, RegExp][]) {
      t.ok(note.question[lang].includes(says), `${lang}: ${says}`);
      t.notOk(never.test(note.question[lang]), 'no advice nobody can follow');
    }
  }
  const posted = await atTill.post(batch);
  const said = posted.postedWithoutTax.map((x: Any) => [x.name, x.message]);
  t.equal(said.length, 1, 'the posting names it');
  t.equal(said[0][0], paid);
  t.ok(said[0][1].includes('It was sold and paid at the till.'), said[0][1]);
  const booked = [await atTill.booked(paid), await atTill.booked(next)];
  t.deepEqual(
    booked.map((x) => [x.total, x.posted]),
    [
      [100000, true],
      [110000, true],
    ],
    'as it was paid; the next sale has the tax'
  );
  await atTill.cleanup();
  t.end();
});

test('fuel: one question for one line', async (t) => {
  pinClock('2026-12-28T10:00:00+07:00');
  const c = await make(null, {
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const fuel = await item(c);
  const line = { item: fuel, quantity: 1, rate: '20000', tax: null };
  const so = await c.write('create_draft_sales_order', {
    ...{ party: 'KH', date: '2026-12-28', items: [line] },
  });
  await c.write('confirm_order', { order: so.name });
  pinClock('2027-01-05T10:00:00+07:00');
  const date = '2027-01-05';
  const made = await c.write('draft_invoice_from_order', {
    ...{ order: so.name, date },
  });
  const typed = await c.write('create_draft_sales_invoice', {
    ...{ party: 'KH', date, items: [line] },
  });
  await tax(c, fuel, TEN);
  for (const [name, isFuel] of [
    [made.draft.name, true],
    [typed.name, false],
  ]) {
    const { approval } = await c.write('request_approval', {
      ...{ schemaName: SI, name },
    });
    t.deepEqual(
      [!!approval.vatNotDeclared, !!approval.itemTaxNow],
      [isFuel, !isFuel],
      isFuel ? 'from an old order: the fuel question' : 'typed: this one'
    );
  }
  await closeAll();
  t.end();
});
