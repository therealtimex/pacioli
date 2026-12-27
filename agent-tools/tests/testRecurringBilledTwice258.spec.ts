/**
 * Issue 258: January's period of a recurring sale, billed by hand at 8 % for
 * what was delivered in December, stays due; once the template's tax is
 * changed it is drafted as well, and approving both bills the customer twice.
 * The second draft, its approval, a batch and the agent's answer say so.
 * Synthetic company; every name and figure is made up (shared rule 9).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { serializeInvoice } from '../helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { knexOf } from './dbFailures';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-billed-twice-258';
const CUSTOMER = 'Khách Mẫu';
const OTHER = 'Khách Khác';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

let seq = 0;
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `billed-twice-${tool}-${++seq}`,
    agentId: 'tro-ly',
    reason: 'thử kỳ định kỳ tính hai lần',
    ...input,
  });
const line = (
  item: string,
  tax: string,
  more: Record<string, unknown> = {}
) => ({
  item,
  quantity: 1,
  rate: '1000000',
  tax,
  ...more,
});
/** A sale entered by hand; its name. */
const byHand = async (
  date: string,
  items: unknown[],
  more: Record<string, unknown> = {}
): Promise<string> => {
  const r = await write('create_draft_sales_invoice', {
    party: CUSTOMER,
    date,
    items,
    ...more,
  });
  return (r.document ?? r.invoice ?? r).name as string;
};
const recurring = (
  name: string,
  item: string,
  tax: string,
  more: Record<string, unknown> = {}
) =>
  write('create_recurring_template', {
    name,
    documentType: 'SalesInvoice',
    body: { party: CUSTOMER, items: [line(item, tax)] },
    frequency: 'monthly',
    dayOfMonth: 1,
    startDate: '2026-12-01',
    ...more,
  });
const due = (template: string, asOf: string) =>
  write('draft_due_recurring', { asOf, templates: [template] });
/** A sale as its page reads it. */
const page = async (name: string) =>
  (await serializeInvoice(
    fyo,
    await fyo.doc.getDoc('SalesInvoice', name, { skipDocumentCache: true })
  )) as Any;
const note = async (name: string) => (await page(name)).billedTwice as Any;
const decide = (id: string, decision: 'approve' | 'reject') =>
  decideApproval(
    fyo,
    id,
    {
      decision,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'đã kiểm tra',
    },
    TOKEN
  );
async function post(name: string) {
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name,
  });
  await decide(req.approval.id, 'approve');
  await write('submit_document', { schemaName: 'SalesInvoice', name });
  return req.approval;
}

test('setup: two customers, services', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const name of [CUSTOMER, OTHER])
    await write('create_party', { name, role: 'Customer' });
  for (const name of ['Thuê bàn', 'Bảo trì', 'Vệ sinh'])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: accountName('5113-05'),
      expenseAccount: accountName('64227'),
      rate: '1000000',
      tax: 'VAT-8-OUT',
    });
  t.end();
});

test('January billed by hand at 8 %, then drafted again at 10 %', async (t) => {
  await recurring('Thuê tháng', 'Thuê bàn', 'VAT-8-OUT');
  const first = await due('Thuê tháng', '2027-01-01');
  t.deepEqual(
    [first.drafted.length, first.skipped.map((x: Any) => x.code)],
    [1, ['VAT_CUT_ENDED']],
    'December drafted, January refused at 8 %'
  );
  t.equal(await note(first.drafted[0].name), undefined, 'nothing on December');

  // Delivered in December: by hand at 8 %, approved and posted.
  const hand = await byHand('2027-01-05', [line('Thuê bàn', 'VAT-8-OUT')], {
    deliveredOn: '2026-12-31',
  });
  t.equal(await note(hand), undefined, 'the first of the two: nothing yet');
  await post(hand);

  // The template's tax changes, and January is drafted again.
  await write('update_recurring_template', {
    name: 'Thuê tháng',
    body: { party: CUSTOMER, items: [line('Thuê bàn', 'VAT-10-OUT')] },
  });
  const again = await due('Thuê tháng', '2027-02-01');
  t.deepEqual(
    again.drafted.map((x: Any) => x.period),
    ['2027-01-01', '2027-02-01'],
    'a second bill for January, and February'
  );
  const [jan, feb] = again.drafted as Any[];
  t.match(
    String(jan.warning),
    new RegExp(`may bill ${CUSTOMER} twice.*2027-01-01.*${hand}`),
    'the agent is told as it drafts it'
  );
  t.notOk(/twice/.test(String(feb.warning ?? '')), 'nothing on February');

  const said = await note(jan.name);
  t.deepEqual(
    { ...said, words: undefined, todo: undefined },
    {
      recurring: true,
      others: [
        {
          name: hand,
          date: '2027-01-05',
          posted: true,
          period: '2027-01-01',
          items: ['Thuê bàn'],
        },
      ],
      words: undefined,
      todo: undefined,
    },
    'the draft names the sale made by hand'
  );
  t.equal(
    `${String(said.words.en)} ${String(said.todo.en)}`,
    `This may bill ${CUSTOMER} twice. It is the recurring sale for 2027-01-01, and ${hand} of 2027-01-05 (already posted) has Thuê bàn too. If both are for the same delivery or service, ask your agent to discard this draft. Home then lists 2027-01-01 as not billed: choose “Entered another way” there.`
  );
  for (const lang of ['en', 'vi', 'pl']) {
    t.ok(said.words[lang].includes(hand), `${lang}: names it`);
    t.notOk(/[{}]/.test(said.words[lang] + said.todo[lang]), `${lang}: filled`);
  }
  t.equal(await note(feb.name), undefined, 'and nothing on February’s');

  const before = (await page(jan.name)).contentHash;
  const req = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: jan.name,
  });
  t.deepEqual(
    { ...req.approval.billedTwice, todo: undefined },
    { ...said, todo: undefined },
    'so does its approval'
  );
  t.match(
    req.approval.billedTwice.todo.en,
    /, reject this one and have your agent discard the draft\. Home then lists 2027-01-01 as not billed: choose “Entered another way” there\.$/,
    'where it can be rejected'
  );
  const waiting = await note(jan.name);
  t.deepEqual(
    waiting.requests,
    [req.approval.id],
    'the draft names its request'
  );
  t.match(
    waiting.todo.en,
    new RegExp(
      `, reject ${String(
        req.approval.id
      )} first, then ask your agent to discard this draft\\. `
    ),
    'to be rejected first'
  );
  t.equal(req.approval.contentHash, before, 'the hash is the draft’s');
  t.notOk(
    JSON.stringify(req.approval.snapshot).includes('billedTwice'),
    'not in what is signed'
  );
  const batch = await write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: feb.name }],
  });
  t.notOk(batch.batch.billedTwices, 'a batch without it says nothing');

  // Rejected and discarded, as the words say, the period is done.
  await decide(req.approval.id, 'reject');
  await write('discard_draft', { schemaName: 'SalesInvoice', name: jan.name });
  const last = await due('Thuê tháng', '2027-02-01');
  t.deepEqual(
    [last.drafted, last.skipped],
    [[], []],
    'discarding the second draft closes January, as the words say'
  );
  t.end();
});

test('two drafts: each names the other, and so does a batch', async (t) => {
  await recurring('Bảo trì tháng', 'Bảo trì', 'VAT-10-OUT', {
    startDate: '2027-01-01',
  });
  const run = (await due('Bảo trì tháng', '2027-01-01')).drafted[0].name;
  t.equal(await note(run), undefined, 'alone: nothing');
  // Only part of the period, with something else beside it.
  const hand = await byHand('2027-01-31', [
    line('Vệ sinh', 'VAT-10-OUT'),
    line('Bảo trì', 'VAT-10-OUT'),
  ]);
  const [ofRun, ofHand] = [await note(run), await note(hand)];
  t.deepEqual(
    [ofRun.recurring, ofRun.others[0].name, ofRun.others[0].posted],
    [true, hand, false],
    'the recurring draft names the one made by hand'
  );
  t.deepEqual(
    [ofHand.recurring, ofHand.others[0].name, ofHand.others[0].items],
    [false, run, ['Bảo trì']],
    'and the other way round, with only the item they share'
  );
  t.equal(
    `${String(ofHand.words.en)} ${String(ofHand.todo.en)}`,
    `This may bill ${CUSTOMER} twice. ${run} (still a draft), the recurring sale for 2027-01-01, has Bảo trì too. If both are for the same delivery or service, only one may stay: ask your agent to discard the draft that is too much.`
  );
  const batch = await write('request_batch_approval', {
    documents: [run, hand].map((name) => ({
      schemaName: 'SalesInvoice',
      name,
    })),
  });
  t.deepEqual(
    batch.batch.billedTwices.map((x: Any) => [x.name, x.others[0].name]).sort(),
    [
      [hand, run],
      [run, hand],
    ].sort(),
    'a batch names both'
  );
  t.ok(
    batch.batch.billedTwices.every((x: Any) =>
      /reject this batch\. Then .* only the right one\.$/.test(x.todo.en)
    ),
    'and says to reject the batch, never to approve one of it'
  );
  t.end();
});

test('what isn’t the same period says nothing', async (t) => {
  await recurring('Vệ sinh tháng', 'Vệ sinh', 'VAT-10-OUT', {
    startDate: '2027-04-01',
  });
  const run = (await due('Vệ sinh tháng', '2027-04-01')).drafted[0].name;
  await byHand('2027-03-31', [line('Vệ sinh', 'VAT-10-OUT')]);
  const may = await byHand('2027-05-01', [line('Vệ sinh', 'VAT-10-OUT')]);
  await byHand('2027-04-10', [line('Thuê bàn', 'VAT-10-OUT')]);
  await byHand('2027-04-10', [line('Vệ sinh', 'VAT-10-OUT')], { party: OTHER });
  t.equal(
    await note(run),
    undefined,
    'the day before, the next period’s day, another item, another customer'
  );
  await write('discard_draft', { schemaName: 'SalesInvoice', name: may });
  await recurring('Vệ sinh thêm', 'Vệ sinh', 'VAT-10-OUT', {
    startDate: '2027-04-15',
    dayOfMonth: 15,
  });
  const second = (await due('Vệ sinh thêm', '2027-04-15')).drafted[0].name;
  t.deepEqual(
    [await note(run), await note(second)],
    [undefined, undefined],
    'two recurring sales are two sales'
  );
  const gone = await byHand('2027-04-20', [line('Vệ sinh', 'VAT-10-OUT')]);
  t.ok(await note(run), 'one in the period is named');
  await write('discard_draft', { schemaName: 'SalesInvoice', name: gone });
  t.equal(await note(run), undefined, 'and no longer once it is discarded');
  t.end();
});

test('the last period at 8 %: a sale dated by its last day is named', async (t) => {
  await write('create_party', { name: 'Khách Cuối Năm', role: 'Customer' });
  const of = { party: 'Khách Cuối Năm' };
  const template = (tax: string) => ({ ...of, items: [line('Thuê bàn', tax)] });
  await recurring('Thuê cuối năm', 'Thuê bàn', 'VAT-8-OUT', {
    body: template('VAT-8-OUT'),
  });
  const [dec] = (await due('Thuê cuối năm', '2027-01-01')).drafted as Any[];
  await post(dec.name);
  const hand = await byHand('2026-12-31', [line('Thuê bàn', 'VAT-8-OUT')], of);
  const usual = await byHand(
    '2026-12-31',
    [line('Thuê bàn', 'VAT-10-OUT')],
    of
  );
  await write('update_recurring_template', {
    name: 'Thuê cuối năm',
    body: template('VAT-10-OUT'),
  });
  const [jan, feb] = (await due('Thuê cuối năm', '2027-02-01'))
    .drafted as Any[];
  const said = await note(jan.name);
  t.deepEqual(
    said.others.map((o: Any) => o.name),
    [hand],
    'January names the one at 8 %, not one at 10 %'
  );
  t.match(
    said.todo.en,
    /too much\. The right one has the VAT rate/,
    'which is right'
  );
  t.equal(await note(feb.name), undefined, 'February: nothing');
  t.deepEqual(
    (await note(hand)).others.map((o: Any) => o.period),
    ['2026-12-01', '2027-01-01'],
    'the one by hand can be December’s or January’s'
  );
  const older = await byHand('2026-11-20', [line('Thuê bàn', 'VAT-8-OUT')], of);
  t.equal(await note(older), undefined, 'one from November: nothing');
  t.deepEqual(
    (await note(usual)).others.map((o: Any) => o.period),
    ['2026-12-01'],
    'at 10 %: only its own month'
  );
  const batch = await write('request_batch_approval', {
    documents: [{ schemaName: 'SalesInvoice', name: jan.name }],
  });
  const [inBatch] = batch.batch.billedTwices;
  t.ok(
    /The right one has the VAT rate/.test(inBatch.words.en) &&
      !/The right one has/.test(inBatch.todo.en),
    'in a batch the rate stands with the sale'
  );
  t.end();
});

test('a period in the middle of January', async (t) => {
  await write('create_party', { name: 'Khách Giữa Tháng', role: 'Customer' });
  const of = { party: 'Khách Giữa Tháng' };
  await recurring('Thuê giữa tháng', 'Thuê bàn', 'VAT-10-OUT', {
    body: { ...of, items: [line('Thuê bàn', 'VAT-10-OUT')] },
    startDate: '2026-12-15',
    dayOfMonth: 15,
  });
  const runs = (await due('Thuê giữa tháng', '2027-02-15')).drafted as Any[];
  const hand = await byHand('2027-01-05', [line('Thuê bàn', 'VAT-8-OUT')], {
    ...of,
    deliveredOn: '2026-12-31',
  });
  t.deepEqual(
    (await note(hand)).others.map((o: Any) => [o.name, o.period]),
    runs.slice(0, 2).map((r) => [r.name, r.period]),
    'at 8 % between the two days: named for both, not for February'
  );
  t.equal((await note(runs[1].name)).others[0].name, hand, 'and on January’s');
  t.equal(await note(runs[2].name), undefined, 'nothing on February’s');
  t.end();
});

test('on the period’s own day, and once the other is cancelled', async (t) => {
  await recurring('Bảo trì năm', 'Bảo trì', 'VAT-10-OUT', {
    startDate: '2027-06-01',
    count: 2,
  });
  const [june, july] = (await due('Bảo trì năm', '2027-07-01'))
    .drafted as Any[];
  const early = await byHand('2027-05-31', [line('Bảo trì', 'VAT-10-OUT')]);
  t.equal(await note(early), undefined, 'the day before it: nothing');
  const same = await byHand('2027-06-01', [line('Bảo trì', 'VAT-10-OUT')]);
  t.deepEqual(
    [(await note(same)).others[0].name, (await note(june.name)).others[0].name],
    [june.name, same],
    'dated on the day itself: both ways'
  );
  const last = await byHand('2027-07-20', [line('Bảo trì', 'VAT-10-OUT')]);
  t.equal((await note(july.name)).others[0].name, last, 'the last period too');
  await post(same);
  t.ok((await note(june.name)).others[0].posted, 'posted');
  const ofJuly = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: july.name,
  });
  t.match(
    ofJuly.approval.billedTwice.todo.en,
    /approve only the right one\. Reject the other/,
    'an approval beside another draft'
  );
  t.match(
    (await note(july.name)).todo.en,
    new RegExp(
      `To discard this draft, reject ${String(ofJuly.approval.id)} first`
    ),
    'and its draft'
  );
  await decide(ofJuly.approval.id, 'approve');
  t.match(
    (await note(july.name)).todo.en,
    new RegExp(
      `already approved \\(${String(
        ofJuly.approval.id
      )}\\) and can post\\..*not to post it`
    ),
    'approved and not posted yet'
  );
  const { approval } = await write('request_approval', {
    schemaName: 'SalesInvoice',
    name: same,
    action: 'cancel',
  });
  await decide(approval.id, 'approve');
  await write('cancel_document', { schemaName: 'SalesInvoice', name: same });
  t.equal(await note(june.name), undefined, 'cancelled: nothing any more');
  t.end();
});

test('more recurring sales, and more sales of one customer, than a query takes', async (t) => {
  await write('create_party', { name: 'Khách Nhiều', role: 'Customer' });
  const of = { party: 'Khách Nhiều' };
  await recurring('Thuê nhiều', 'Thuê bàn', 'VAT-8-OUT', {
    body: { ...of, items: [line('Thuê bàn', 'VAT-8-OUT')] },
  });
  const [{ name: run }] = (await due('Thuê nhiều', '2026-12-01'))
    .drafted as Any[];
  const hand = await byHand('2026-12-15', [line('Thuê bàn', 'VAT-8-OUT')], of);
  // Written straight into the tables: more than SQLite's 32,766 values.
  const many = 33000;
  const knex = await knexOf(fyo);
  const [sale] = await knex('SalesInvoice').where({ name: hand });
  const [row] = await knex('SalesInvoiceItem').where({ parent: hand });
  const [had] = await knex('RecurringRun').where({ document: run });
  const add = async (table: string, one: (i: number) => Any) => {
    await knex.transaction(async (trx: Any) => {
      for (let i = 0; i < many; i += 200)
        await trx.batchInsert(
          table,
          Array.from({ length: 200 }, (_, k) => one(i + k)),
          10
        );
    });
  };
  await add('RecurringRun', (i) => ({
    ...had,
    name: `many-run-${i}`,
    document: `NONE-${i}`,
  }));
  await add('SalesInvoice', (i) => ({ ...sale, name: `MANY-${i}` }));
  await add('SalesInvoiceItem', (i) => ({
    ...row,
    name: `many-line-${i}`,
    parent: `MANY-${i}`,
  }));
  t.deepEqual(
    (await note(hand)).others.map((o: Any) => o.name),
    [run],
    'the sale by hand'
  );
  t.equal((await note(run)).others.length, many + 1, 'the recurring one');
  t.ok(
    await byHand('2026-12-16', [line('Thuê bàn', 'VAT-8-OUT')], of),
    'another can be drafted'
  );
});

test('delivered in December, billed only in February', async (t) => {
  await recurring('Thuê quý', 'Thuê bàn', 'VAT-10-OUT', {
    startDate: '2026-12-10',
    dayOfMonth: 10,
    body: { party: OTHER, items: [line('Thuê bàn', 'VAT-10-OUT')] },
  });
  const runs = (await due('Thuê quý', '2027-02-10')).drafted as Any[];
  const hand = await byHand('2027-02-20', [line('Thuê bàn', 'VAT-8-OUT')], {
    party: OTHER,
    deliveredOn: '2026-12-31',
  });
  const by = Object.fromEntries(
    await Promise.all(
      runs.map(async (r) => [r.period, (await note(r.name))?.others[0].name])
    )
  );
  t.deepEqual(
    by,
    { '2026-12-10': undefined, '2027-01-10': hand, '2027-02-10': hand },
    'January by its delivery, February by its date'
  );
  t.deepEqual(
    (await note(hand)).others.map((o: Any) => o.period),
    ['2027-01-10', '2027-02-10'],
    'and the one made by hand names both'
  );
  const older = await byHand('2027-03-20', [line('Thuê bàn', 'VAT-8-OUT')], {
    party: OTHER,
    deliveredOn: '2026-12-05',
  });
  t.deepEqual(
    (await note(older)).others.map((o: Any) => o.period),
    ['2026-12-10'],
    'delivered before December’s day: of December only'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
