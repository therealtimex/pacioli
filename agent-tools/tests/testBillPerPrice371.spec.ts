/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 371: a further bill of a receipt that has the same goods for free, or
 * at another price. It is for no more units at a price than no bill was for
 * yet, also beside a debit note; those that a note took off aren't billed
 * again. The same for a new draft, a changed one, its approval and its
 * posting. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { closeAll } from './vatCompany287';
import { goods, METHODS, VAT } from './vatGoods287';

type Any = any;
const K = 1000;
const PI = 'PurchaseInvoice';
const TOKEN = 'test-approver-token-vat-not-deducted-0123456789';
let calls = 0;

/** 10 at 100,000 and `rest` at `other` thousand on one receipt. */
async function company(
  method: typeof METHODS[number],
  other: number,
  rest = 2,
  kind: 'household' | 'tt133' = 'household'
) {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const g = (await goods(method, kind, approvalsPostingGate)) as Any;
  const write = async (tool: string, input: Any) =>
    (
      await invokeAgentTool(g.fyo, tool, {
        idempotencyKey: `per-price-${++calls}`,
        agentId: 'agent',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  let n = 0;
  const date = () => `2026-12-${String(++n).padStart(2, '0')}`;
  const approve = async (schemaName: string, name: string, action?: string) => {
    const { approval } = await write('request_approval', {
      schemaName,
      name,
      ...(action ? { action } : {}),
    });
    const decision = {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'ok',
    };
    await decideApproval(g.fyo, approval.id, decision as Any, TOKEN);
  };
  const submit = (schemaName: string, name: string) =>
    write('submit_document', { schemaName, name });
  const post = async (schemaName: string, name: string) => {
    await approve(schemaName, name);
    await submit(schemaName, name);
    return name;
  };
  const item = await g.item();
  const line = (quantity: number, rate: number) => ({
    item,
    quantity,
    rate: String(rate * K),
    location: g.location,
  });
  const { name: receipt } = await write('create_draft_purchase_receipt', {
    party: 'NCC',
    date: date(),
    items: [line(rest, other), line(10, 100)],
  });
  await post('PurchaseReceipt', receipt);
  /** A draft from the receipt, as Pacioli makes it. */
  const draft = async (tax: string | null = VAT) =>
    write('draft_invoice_from_receipt', {
      receipt,
      date: date(),
      lineTaxes: [1, 2].map((l) => ({ line: l, tax })),
    });
  /** The draft changed to `quantity` of the goods at 100,000. */
  const change = (name: string, quantity: number, tax: string | null = VAT) =>
    write('update_draft_invoice', {
      schemaName: PI,
      name,
      party: 'NCC',
      date: date(),
      items: [{ item, quantity, rate: String(100 * K), tax }],
    });
  const bill = async (quantity: number) => {
    const { name } = await draft();
    await change(name, quantity);
    return post(PI, name);
  };
  const credit = async (invoice: string, quantity: number, at?: number) => {
    const its = await write('create_draft_credit_note', {
      invoiceType: PI,
      invoice,
      date: date(),
      returnReason: 'trả lại',
      lines: [{ item, quantity, ...(at ? { line: at } : {}) }],
    });
    return post(PI, its.name ?? its.draft?.name);
  };
  const back = async (note: string) => {
    const { drafts } = await write('draft_stock_return_for_note', {
      invoiceType: PI,
      note,
      date: date(),
    });
    return post('PurchaseReceipt', drafts[0].name);
  };
  const cancel = async (name: string, schemaName = PI) => {
    await approve(schemaName, name, 'cancel');
    await write('cancel_document', { schemaName, name });
  };
  const sell = async (quantity: number) => {
    const { name } = await write('create_draft_shipment', {
      party: 'KH',
      date: date(),
      items: [{ item, quantity, location: g.location, rate: String(200 * K) }],
    });
    await post('Shipment', name);
  };
  /** Of 3389, in thousands; less than nothing: goods wait for their bill. */
  const open = async () =>
    Math.round((await g.balances('3389'))['3389'] ?? 0) / K;
  const quantity = async (name: string) =>
    (
      (await g.fyo.doc.getDoc(PI, name, { skipDocumentCache: true })) as Any
    ).items
      .map((l: Doc) => l.quantity as number)
      .join();
  return {
    ...{ g, write, draft, change, bill, credit, back, cancel, open, quantity },
    ...{ approve, submit, post, receipt, sell, date, item },
  };
}

type Lines = [number, number][];

/** One of the two at 80,000 goes back before the first bill. */
async function backFirst(method: typeof METHODS[number]) {
  const c = await company(method, 80);
  const { fyo, location } = c.g;
  const { item } = (await fyo.doc.getDoc('PurchaseReceipt', c.receipt))
    .items[0];
  // No tool drafts it before the bill: made as a file from Frappe Books has it.
  const back = fyo.doc.getNewDoc('PurchaseReceipt', {
    ...{ party: 'NCC', date: new Date(`${c.date()}T00:00:00.000Z`) },
    ...{ returnAgainst: c.receipt },
  });
  const line = { item, location, quantity: -1 };
  await back.append('items', { ...line, rate: fyo.pesa(80 * K) });
  await back.sync();
  await c.post('PurchaseReceipt', back.name as string);
  const change = async (name: string, lines: Lines) =>
    c.write('update_draft_invoice', {
      ...{ schemaName: PI, name, party: 'NCC', date: c.date() },
      items: lines.map(([quantity, rate]) => ({
        ...{ item, quantity, tax: VAT },
        rate: String(rate * K),
      })),
    });
  const bill = async (lines: Lines) => {
    const { name } = await c.draft();
    await change(name, lines);
    return c.post(PI, name);
  };
  /** A draft against the receipt that no tool made. */
  const typed = async (lines: Lines) => {
    const { acc } = c.g;
    const doc = fyo.doc.getNewDoc(PI, {
      ...{ party: 'NCC', date: new Date(`${c.date()}T00:00:00.000Z`) },
      ...{ account: acc('331'), backReference: c.receipt },
    });
    for (const [quantity, rate] of lines)
      await doc.append('items', {
        ...{ item, quantity, account: acc('3389'), tax: VAT },
        rate: fyo.pesa(rate * K),
      });
    await doc.sync();
    return doc.name as string;
  };
  return { ...c, change, bill, typed };
}

const refused = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (err) {
    return (err as Error).message;
  }
  return '';
};

const BESIDE =
  /PINV-\d+ took some of it off a bill, and PREC-\d+ has it at more than one/;

for (const method of METHODS)
  for (const other of [0, 80]) {
    const what = other ? 'another price' : 'some for free';
    /** What the other goods leave open: they wait for their own bill. */
    const rest = 0 - 2 * other;

    test(`${method}, ${what}: no more than still wait at the price`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(6);
      const { name } = await c.draft();
      const was = await c.quantity(name);
      const many = await refused(() => c.change(name, 6));
      t.match(many, /it bills 6 of .* at .*100\.000/, many);
      t.match(many, /has 4 left to bill at that price: 10 came in, and 6 are/);
      t.match(many, /The draft is unchanged/);
      t.doesNotMatch(many, /enter that note first/, 'it would stop the bill');
      t.ok(many.includes(first), 'it names the bill that has them');
      t.equal(await c.quantity(name), was, 'nothing is changed');
      await c.change(name, 4);
      await c.post(PI, name);
      t.equal(await c.open(), rest, 'for as many as wait: it posts');
    });

    test(`${method}, ${what}: beside a debit note, those never billed`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(6);
      // Drafted, and approved, before the note.
      const { name } = await c.draft(null);
      await c.change(name, 4);
      await c.approve(PI, name);
      const note = await c.credit(first, 2);
      await c.submit(PI, name);
      t.equal(await c.open(), rest - 220, 'the credited ones are still here');
      await c.back(note);
      t.equal(await c.open(), rest);
      const { stockValue, ledger } = await c.g.tie();
      t.equal(stockValue.float, ledger.float, 'the stock ties');
      t.equal(stockValue.float, (8 * 110 + 2 * other) * K, 'each its cost');
    });

    for (const gone of [false, true])
      test(`${method}, ${what}: the draft beside a debit note, goods ${
        gone ? 'gone' : 'here'
      }`, async (t) => {
        const c = await company(method, other);
        const first = await c.bill(6);
        const note = await c.credit(first, 2);
        if (gone) await c.back(note);
        const its = await c.draft();
        const { items } = await c.g.fyo.doc.getDoc(PI, its.name);
        const paid = items.filter((l: Any) => l.rate.float === 100 * K);
        t.equal(paid[0].quantity, 4, 'those that no bill was for');
        if (gone) t.notOk(its.notBilled, 'nothing is left out');
        else t.match(its.notBilled[0], BESIDE, 'and why not the others');
        const many = await refused(() => c.change(its.name, 5));
        t.match(many, BESIDE, many);
        t.match(many, /The draft is unchanged/);
      });

    test(`${method}, ${what}: credited goods aren't billed again`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(10);
      const note = await c.credit(first, 10);
      const was = await c.open();
      // The other goods still wait for their bill: a draft has those alone.
      const { name, notBilled } = await c.draft();
      t.equal(await c.quantity(name), '2');
      t.match(notBilled[0], BESIDE);
      const way = `cancel ${note} and the earlier bill, and enter this one`;
      t.ok(notBilled[0].includes(way), notBilled[0]);
      t.match(await refused(() => c.change(name, 10)), BESIDE);
      t.equal(await c.open(), was, 'nothing posted');
      // The way out: the new bill instead of the earlier one.
      await c.write('discard_draft', { schemaName: PI, name });
      await c.cancel(note);
      await c.cancel(first);
      const again = await c.draft();
      await c.change(again.name, 10);
      await c.post(PI, again.name);
      t.equal(await c.open(), rest);
    });

    for (const since of ['went back', 'were sold'])
      test(`${method}, ${what}: replaced after goods ${since}`, async (t) => {
        const c = await company(method, other);
        const first = await c.bill(10);
        const note = await c.credit(first, 2);
        await c.back(note);
        if (since === 'were sold') await c.sell(4);
        const { item } = (await c.g.fyo.doc.getDoc(PI, first)).items[0];
        t.match(await refused(() => c.bill(8)), BESIDE);
        // The refusal's way out: a note for what is left, no goods back.
        await c.credit(first, 8);
        const { name } = await c.write('create_draft_purchase_invoice', {
          party: 'NCC',
          date: '2026-12-28',
          items: [{ item, quantity: 8, rate: String(100 * K), tax: VAT }],
        });
        await c.post(PI, name);
        // Of what is sold the note took the VAT off the cost: two of them, as
        // the notes first take units in stock. The accountant's, it says.
        const left = since === 'were sold' ? 20 : 0;
        t.equal(await c.open(), rest + left, 'the supplier is owed once');
      });

    test(`${method}, ${what}: cancelled and entered again`, async (t) => {
      const c = await company(method, other);
      const first = await c.bill(10);
      await c.cancel(await c.credit(first, 10));
      await c.cancel(first);
      const { name } = await c.draft();
      await c.change(name, 10);
      await c.post(PI, name);
      t.equal(await c.open(), rest);
    });
  }

/*
 * Bills with VAT or a discount on the goods and bills without: goods that a
 * debit note took off a bill are those that go back, not those never billed.
 */
for (const method of METHODS)
  for (const [kind, first, then, value] of [
    ['tt133', 0, 10, 760],
    ['tt133', 10, 0, 760],
    ['household', 0, 10, 836],
    ['household', 10, 0, 836],
  ] as const)
    test(`${method}, ${kind}: discounts of ${first} and ${then} percent beside a debit note`, async (t) => {
      const g = (await goods(method, kind)) as Any;
      const { fyo } = g;
      await fyo.singles.AccountingSettings.set('enableDiscounting', true);
      const item = await g.item();
      const receipt = await g.receive(
        [
          { item, quantity: 5, rate: 0 },
          { item, quantity: 10, rate: 100 * K },
        ],
        '2026-12-01'
      );
      const bill = async (quantity: number, percent: number, day: string) =>
        g.post(
          PI,
          {
            party: 'NCC',
            date: new Date(`${day}T00:00:00`),
            account: g.acc('331'),
            backReference: receipt.name,
            discountAfterTax: false,
          },
          [
            {
              item,
              account: g.acc('3389'),
              quantity,
              rate: 100 * K,
              tax: VAT,
              ...(percent ? { itemDiscountPercent: percent } : {}),
            },
          ]
        );
      const one = await bill(6, first, '2026-12-02');
      const note = await g.noteOf(one, '2026-12-03', { [item]: 2 });
      const { drafts } = await g.write('draft_stock_return_for_note', {
        invoiceType: PI,
        note: note.name,
        date: '2026-12-03',
      });
      await (await fyo.doc.getDoc('PurchaseReceipt', drafts[0].name)).submit();
      await bill(4, then, '2026-12-04');
      t.equal((await g.balances('3389'))['3389'] ?? 0, 0);
      t.equal((await g.tie()).stockValue.float, value * K);
    });

/** All that stays: the goods kept, each at its price with VAT. */
async function isRight(
  t: test.Test,
  c: Awaited<ReturnType<typeof backFirst>>,
  value: number
) {
  t.equal(await c.open(), 0, 'nothing stays on goods received');
  const { stockValue } = await c.g.tie();
  t.equal(stockValue.float, value * K, 'each its cost');
}

for (const method of METHODS)
  test(`${method}: the first bill was for others than were kept`, async (t) => {
    const c = await backFirst(method);
    const all: Lines = [
      [2, 80],
      [9, 100],
    ];
    const first = await c.bill(all);
    const note = await c.credit(first, 1, 1);
    const was = await c.open();
    const said = /for just as many as were kept.*it was for others/;
    const why = await refused(() => c.draft());
    t.match(why, said, why);
    t.ok(why.includes(`cancel ${note}, then ${first}. Enter this bill`), why);
    // One that is there already isn't approved.
    const name = await c.typed([[1, 100]]);
    t.match(await refused(() => c.approve(PI, name)), said);
    t.equal(await c.open(), was, 'nothing posted');
    // The way out.
    await c.cancel(note);
    await c.cancel(first);
    await c.post(PI, name);
    await c.credit(await c.bill(all), 1, 1);
    await isRight(t, c, 1.1 * (80 + 1000));
  });

for (const method of METHODS)
  for (const isSent of [false, true])
    test(`${method}: a note for others than went back${
      isSent ? ', whose goods went back too' : ''
    }`, async (t) => {
      const c = await backFirst(method);
      const first = await c.bill([[4, 100]]);
      const note = await c.credit(first, 1);
      const sent = isSent ? await c.back(note) : '';
      const was = await c.open();
      const said = /without a debit note, and PINV-\d+ is for some that hadn't/;
      const why = await refused(() => c.draft());
      t.match(why, said, why);
      t.ok(why.includes(`cancel ${note}, enter this bill, then`), why);
      const rest: Lines = [
        [1, 80],
        [6, 100],
      ];
      const name = await c.typed(rest);
      t.match(await refused(() => c.approve(PI, name)), said);
      t.equal(await c.open(), was, 'nothing posted');
      // The way out.
      if (sent) await c.cancel(sent, 'PurchaseReceipt');
      await c.cancel(note);
      await c.post(PI, name);
      await c.back(await c.credit(first, 1));
      await isRight(t, c, 1.1 * (80 + 900));
    });

test('FIFO: goods sold before a debit note, and the supplier replaces the bill', async (t) => {
  const c = await company('FIFO', 80);
  const first = await c.bill(10);
  const note = await c.credit(first, 2);
  await c.sell(4);
  await c.back(note);
  const why = await refused(() => c.bill(8));
  t.match(why, /sold, used or moved before.*Does it replace an earlier/, why);
  t.ok(/for what is left of the earlier bill, without sending/.test(why));
  await c.credit(first, 8);
  const { name } = await c.write('create_draft_purchase_invoice', {
    party: 'NCC',
    date: '2026-12-28',
    items: [{ item: c.item, quantity: 8, rate: String(100 * K), tax: VAT }],
  });
  await c.post(PI, name);
  const { 331: owed } = await c.g.balances('331');
  t.equal(Math.round(owed), -880 * K, 'the supplier is owed once');
});

for (const method of METHODS)
  test(`${method}: goods sold before those of the note went back`, async (t) => {
    const c = await company(method, 80);
    const { name } = await c.draft();
    await c.write('update_draft_invoice', {
      ...{ schemaName: PI, name, party: 'NCC', date: c.date() },
      items: [{ item: c.item, quantity: 2, rate: String(80 * K), tax: VAT }],
    });
    const first = await c.post(PI, name);
    let note = await c.credit(first, 1);
    await c.sell(4);
    let sent = await c.back(note);
    const isFifo = method === 'FIFO';
    const why = await refused(async () => {
      const further = await c.draft();
      await c.post(PI, further.name);
    });
    if (isFifo) {
      const said = /sold, used or moved before the goods of PINV-\d+ went back/;
      t.match(why, said, why);
      t.ok(why.includes(`cancel ${note}, enter this bill, then`), why);
      // The way out.
      await c.cancel(sent, 'PurchaseReceipt');
      await c.cancel(note);
      await c.post(PI, (await c.draft()).name);
      note = await c.credit(first, 1);
      sent = await c.back(note);
    } else t.equal(why, '', 'at average cost all cost the same');
    t.equal(await c.open(), 0, 'nothing stays on goods received');
    const { 156: stock, 632: sold } = await c.g.balances('156', '632');
    t.equal(Math.round(stock + sold), 1.1 * (80 + 1000) * K, 'what was kept');
  });

test("another item's debit note doesn't count", async (t) => {
  const c = await company('FIFO', 0);
  const { g } = c;
  const [a, b] = [await g.item(), await g.item()];
  const { name: receipt } = await c.write('create_draft_purchase_receipt', {
    party: 'NCC',
    date: '2026-12-11',
    items: [
      [a, 2, 0],
      [a, 10, 100],
      [b, 6, 50],
    ].map(([item, quantity, rate]) => ({
      ...{ item, quantity, location: g.location },
      rate: String((rate as number) * K),
    })),
  });
  await c.post('PurchaseReceipt', receipt);
  const bill = async (lines: [string, number, number][]) => {
    const { name } = await c.write('draft_invoice_from_receipt', {
      receipt,
      date: '2026-12-12',
      lineTaxes: [1, 2, 3].map((line) => ({ line, tax: VAT })),
    });
    await c.write('update_draft_invoice', {
      ...{ schemaName: PI, name, party: 'NCC', date: '2026-12-12' },
      items: lines.map(([item, quantity, rate]) => ({
        ...{ item, quantity, tax: VAT },
        rate: String(rate * K),
      })),
    });
    return c.post(PI, name);
  };
  const first = await bill([
    [a, 8, 100],
    [b, 4, 50],
  ]);
  const its = await c.write('create_draft_credit_note', {
    ...{ invoiceType: PI, invoice: first, date: '2026-12-13' },
    returnReason: 'trả lại',
    lines: [{ item: b, quantity: 2 }],
  });
  await c.post(PI, its.name ?? its.draft?.name);
  const many = await refused(() => bill([[a, 3, 100]]));
  t.match(many, /has 2 left to bill at that price/, many);
  t.doesNotMatch(many, BESIDE, 'the note is for another item');
});

test('a changed draft keeps a line for each price', async (t) => {
  const c = await company('FIFO', 0);
  const { name } = await c.draft();
  const { items } = await c.g.fyo.doc.getDoc(PI, name);
  const { item } = items[0];
  const change = (lines: [number, number][]) =>
    c.write('update_draft_invoice', {
      ...{ schemaName: PI, name, party: 'NCC', date: '2026-12-11' },
      items: lines.map(([quantity, rate]) => ({
        ...{ item, quantity, tax: VAT },
        rate: String(rate * K),
      })),
    });
  await change([
    [1, 0],
    [7, 100],
  ]);
  t.equal(await c.quantity(name), '1,7');
  const same = await refused(() =>
    change([
      [3, 100],
      [4, 100],
    ])
  );
  t.match(same, /line 1 already at the same price.*combine the lines/, same);
  await c.post(PI, name);
  t.equal(await c.open(), -300, 'three of the paid ones wait');
});

for (const method of METHODS)
  test(`${method}: with VAT deducted nothing is refused that wasn't`, async (t) => {
    const c = await company(method, 80, 2, 'tt133');
    await c.credit(await c.bill(10), 10);
    const { name } = await c.draft();
    await c.change(name, 10);
    await c.post(PI, name);
    t.equal(await c.open(), -160, 'the others wait for their bill');
  });

for (const method of METHODS)
  test(`${method}: goods at one price are billed again as before`, async (t) => {
    const c = await company(method, 100);
    await c.credit(await c.bill(12), 12);
    const { name } = await c.draft();
    await c.change(name, 12);
    await c.post(PI, name);
    t.equal(await c.open(), 0);
  });

test('close', closeAll);
