/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: the return of all that is left of an invoice that a version up to
 * 0.4.57 changed, after a first return went by the changed lines or not. With
 * the lines put back, every account the invoice posted on comes to 0. Where a
 * return before gave back VAT that was never charged, the rest is refused, and
 * the way that the refusal names is followed to its end. Synthetic.
 */
import test from 'tape';
import { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { approvalsPostingGate } from '../postingGate';
import { returnNote } from '../returnNote';
import { withReturnReason } from 'tests/helpers';
import { closingTest, COUNTRIES, returnsCompany } from './returnsWithin';
import {
  Case,
  changed,
  nobodyCan,
  price,
  rule,
  shop,
  tax,
  typed,
} from './linesShop384';
import { closeAll, TOKEN } from './vatCompany287';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const OUT10 = 'VAT-10-OUT';
const CASES: Case[] = [
  {
    name: 'a rule from 10% to 50%',
    rows: [{ percent: 10, tax: OUT10 }],
    change: rule(50),
  },
  {
    name: 'a rule from 50% to 10%',
    rows: [{ percent: 50, tax: OUT10 }],
    change: rule(10),
  },
  {
    name: '10% to 50%, and 5% on the whole',
    rows: [{ percent: 10, tax: OUT10 }],
    head: { discountPercent: 5 },
    change: rule(50),
  },
  {
    name: '10% to 50%, after tax',
    rows: [{ percent: 10, tax: OUT10 }],
    head: { discountAfterTax: true },
    change: rule(50),
  },
  {
    name: '10% to 50%, beside a line at another rate',
    rows: [
      { tax: OUT10, rate: typed },
      { percent: 10, tax: 'OUT8' },
    ],
    change: rule(50),
  },
  {
    name: '50% to 10%, beside a line at another rate, 5% on the whole',
    rows: [
      { tax: OUT10, rate: typed },
      { percent: 50, tax: 'OUT8' },
    ],
    head: { discountPercent: 5 },
    change: rule(10),
  },
  {
    name: 'a price that went down, 5% on the whole',
    rows: [
      { tax: OUT10, rate: typed },
      { tax: 'OUT8', rate: typed },
    ],
    head: { discountPercent: 5 },
    change: price,
  },
  {
    name: '50% to 10%, beside another line, an amount off the whole',
    rows: [
      { tax: OUT10, rate: typed },
      { percent: 50, tax: 'OUT8' },
    ],
    head: { setDiscountAmount: true, discountAmount: '29999' },
    change: rule(10),
  },
  {
    name: 'two prices that went down, odd figures',
    rows: [
      { tax: OUT10, rate: 33333 },
      { tax: OUT10, rate: 77777 },
    ],
    head: { discountPercent: 3.3 },
    change: async (s, invoice) => {
      for (const { item } of invoice.items!)
        await s.set('Item', item!, { rate: s.fyo.pesa(55000) });
    },
  },
  { name: 'a tax given later', rows: [{}], change: tax(OUT10), vat: '10.000' },
  {
    name: 'a tax given later, on a bill',
    rows: [{ rate: typed }],
    change: tax('IN10'),
    bill: true,
    vat: '10.000',
  },
  {
    name: 'a tax given later, on a bill with a line at 8%, 5% on the whole',
    rows: [{ rate: typed }, { tax: 'IN8', rate: typed }],
    head: { discountPercent: 5 },
    change: tax('IN10'),
    bill: true,
    vat: '9.500',
  },
];

for (const its of CASES)
  test(`all that is left: ${its.name}`, async (t) => {
    const s = await shop();
    for (const wrong of [false, true]) {
      const c = await changed(s, its, wrong);
      const when = wrong ? 'after a wrong return' : 'all at once';
      t.match(
        await s.refusal(s.note(c.invoice)),
        /after it had posted.*puts it back on the page Changed invoices/,
        `${when}: refused while the owner can put the lines back`
      );
      t.equal(await c.putBack(), null, `${when}: put back`);
      if (!wrong || !its.vat) {
        t.equal(await c.giveBack(), c.open, `${when}: what is still open`);
        t.deepEqual(await c.left(), [], `${when}: every account at 0`);
        continue;
      }
      const words = await s.refusal(s.note(c.invoice));
      const [note] = c.notes;
      const open = new Intl.NumberFormat('de-DE').format(c.open);
      t.ok(
        words.includes(
          `${note} gave back ₫ ${its.vat},00 more VAT than was charged. ₫ ${open},00 is still to be given back.`
        ),
        `${when}: names the return, its VAT and what is open`
      );
      t.match(
        words,
        /earlier month, or its VAT return is filed.*ask your accountant first.*(Otherwise cancel it|If none of that is so, cancel [SP]INV-\d+), then return all/,
        'what to ask before it is cancelled, and the way on'
      );
      await s.post(c.invoice.schemaName, note, 'cancel');
      await c.giveBack();
      t.deepEqual(await c.left(), [], 'cancelled, all in one: every account 0');
      const again = await changed(s, its, true);
      await again.putBack();
      await s.post(again.invoice.schemaName, again.notes[0], 'cancel');
      await again.giveBack(1);
      await again.giveBack();
      t.deepEqual(await again.left(), [], 'cancelled, made again, the rest: 0');
    }
  });

for (const its of CASES)
  test(`nobody can put them back: ${its.name}`, async (t) => {
    const s = await shop();
    for (const wrong of [false, true]) {
      const c = await changed(s, its, wrong);
      const when = wrong ? 'after a wrong return' : 'all at once';
      if (wrong && its.vat) {
        t.match(
          await nobodyCan(() => s.refusal(s.note(c.invoice))),
          /more VAT than was charged/,
          `${when}: refused`
        );
        continue;
      }
      const gave = await nobodyCan(() => c.giveBack());
      t.equal(gave, c.open, `${when}: what is still open`);
      t.deepEqual(await c.left(), [], `${when}: every account at 0`);
    }
  });

for (const [name, make] of [
  ['a household', () => shop('household')],
  ['no discount account set', () => shop('tt133', null)],
] as const)
  test(`all that is left: ${name}`, async (t) => {
    const s = await make();
    for (const its of CASES.filter((c) => !c.vat).slice(0, 3))
      for (const wrong of [false, true]) {
        const c = await changed(s, its, wrong);
        const when = `${its.name}${wrong ? ', after a wrong return' : ''}`;
        const words = await s.refusal(s.note(c.invoice));
        t.match(words, /page Changed invoices/, `${when}: refused first`);
        t.doesNotMatch(words, /discount account/, 'sends nobody to set one');
        t.equal(await c.putBack(), null);
        t.equal(await c.giveBack(), c.open, `${when}: what is still open`);
        t.deepEqual(await c.left(), [], `${when}: every account at 0`);
      }
  });

closingTest('outside Vietnam the discount has its own account', async (t) => {
  const gate = { ...approvalsPostingGate };
  const c = await returnsCompany('United States', { postingGate: gate });
  const post = async (doc: Invoice, action = 'submit') => {
    const its = { schemaName: doc.schemaName, name: doc.name! };
    const { approval } = await c.call('request_approval', { ...its, action });
    await decideApproval(
      c.fyo,
      approval.id,
      {
        decision: 'approve',
        approverId: 'Owner',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
    await c.call(`${action}_document`, its);
    return (await c.fyo.doc.getDoc(its.schemaName, its.name, {
      skipDocumentCache: true,
    })) as Invoice;
  };
  // The company's helpers post by the document's own submit.
  const { submit } = Doc.prototype;
  let asked = false;
  Doc.prototype.submit = async function (this: Doc) {
    if (asked) return submit.call(this);
    asked = true;
    try {
      await post(this as Invoice);
    } finally {
      asked = false;
    }
  };
  try {
    // Of its own: the company's helpers take an item's account for it.
    const [{ name: parentAccount }] = (await c.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Income', isGroup: true },
    })) as { name: string }[];
    const own = 'Discounts of their own';
    await c.fyo.doc
      .getNewDoc('Account', { name: own, parentAccount, rootType: 'Income' })
      .sync();
    const settings = await c.fyo.doc.getDoc('AccountingSettings');
    await settings.setAndSync({ discountAccount: own });

    for (const { was, now, wrong, left, refused } of [
      { was: 10, now: 50, wrong: false },
      { was: 50, now: 10, wrong: true },
      { was: 50, now: 10, wrong: true, left: true },
      // It gave back more discount than the line has left.
      { was: 10, now: 50, wrong: true, refused: true },
    ] as Any[]) {
      const label = `${was}% to ${now}%${wrong ? ', a wrong one before' : ''}${
        left ? ', left as it is' : ''
      }`;
      const line = { item: 'One', rate: 100, tax: c.taxes[1], percent: was };
      const sale = await c.post([{ ...line, quantity: 4 }], {});
      const read = async () =>
        (await c.fyo.doc.getDoc('SalesInvoice', sale.name!, {
          skipDocumentCache: true,
        })) as Invoice;
      await c.fyo.db.update('SalesInvoiceItem', {
        name: sale.items![0].name!,
        itemDiscountPercent: now,
      });
      c.fyo.doc.removeFromCache('SalesInvoice', sale.name!);
      const names = [sale.name!];
      let given = 0;
      const back = async (units: number[] | null) => {
        const note = await c.postReturn(await read(), units);
        names.push(note.name!);
        given += -note.grandTotal!.float;
        return note;
      };
      gate.canPutLinesBack = () => Promise.resolve(false);
      const first = wrong ? await back([1]) : null;
      if (!left) {
        gate.canPutLinesBack = approvalsPostingGate.canPutLinesBack;
        const put = (await handleApprovalsRequest(
          {
            method: 'POST',
            action: undefined,
            id: 'put-lines-back',
            query: {},
            body: {
              invoices: [{ schemaName: 'SalesInvoice', name: sale.name! }],
              reason: 'changed',
              approverId: 'Owner',
              approverKind: 'human',
            },
            headers: { authorization: `Bearer ${TOKEN}` },
          } as Any,
          { getFyo: () => c.fyo } as Any
        )) as Any;
        t.equal(put.payload.invoices[0].why, null, `${label}: put back`);
      }
      if (refused) {
        const part = await back([1]);
        const words = await back(null).then(
          () => 'not refused',
          (error: Error) => error.message
        );
        t.match(
          words,
          /gave back a wrong amount for its goods.*Otherwise cancel it, then/,
          `${label}: a sum would stay on the discount account`
        );
        t.ok(words.includes(first!.name!), 'it names the wrong one');
        t.notOk(words.includes(part.name!), 'and not the right one');
        given -= -first!.grandTotal!.float;
        asked = true; // Cancelled by the tools, not by a submit.
        const gone = await post(first!, 'cancel').finally(
          () => (asked = false)
        );
        t.ok(gone.cancelled, 'the way out: it can be cancelled');
      }
      await back(null);
      t.equal(
        Math.round(given * 100) / 100,
        sale.grandTotal!.float,
        `${label}: all of it`
      );
      t.deepEqual(await c.open(names), [], `${label}: every account at 0`);
    }
  } finally {
    Doc.prototype.submit = submit;
  }
});

test('a wrong return of one item, made up for on another', async (t) => {
  const s = await shop();
  for (const [other, wrong] of [
    ['5113', true],
    ['5111', true],
    ['5113', false],
  ] as const) {
    const c = await changed(
      s,
      {
        name: 'a price',
        rows: [
          { tax: OUT10 },
          { tax: OUT10, rate: String(typed), account: s.acc(other) },
        ],
        change: (its, invoice) =>
          wrong ? price(its, invoice) : Promise.resolve(),
      },
      false
    );
    const [goods, repair] = c.invoice.items!;
    const note = await nobodyCan(async () => {
      const { name } = await s.write('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: c.invoice.name,
        date: '2026-12-08',
        returnReason: 'Khách trả',
        lines: [{ item: goods.item, quantity: 3 }],
      });
      await s.post('SalesInvoice', name);
      return name as string;
    });
    c.notes.push(note);
    if (wrong) t.equal(await c.putBack(), null);
    const rest = await s.note(c.invoice);
    const said = await returnNote(rest);
    const label = `${other}, ${wrong ? 'a wrong one' : 'a right one'} before`;
    t.equal(rest.grandTotal!.float, wrong ? -478500 : -330000, label);
    if (!wrong) {
      t.equal(said, null, `${label}: nothing to say`);
      continue;
    }
    const names = [
      note,
      `${goods.item!} (${goods.account!})`,
      `${repair.item!} (${repair.account!})`,
    ];
    for (const [l, amount] of [
      ['en', '135,000'],
      ['vi', '135.000'],
      ['pl', '135\u00a0000'],
    ] as const) {
      const at = [...names, amount].map((its) => said!.words[l].indexOf(its));
      t.ok(
        at.every((i, j) => i >= 0 && (!j || i > at[j - 1])),
        `${label}: the approval says what is on the wrong one: ${l}`
      );
    }
    rest.postedBases = () => Promise.reject(new Error('a fault'));
    const unchecked = await returnNote(rest);
    t.match(unchecked!.words.en, /couldn't check/, `${label}: a fault is said`);
  }
});

test('what the agent hears where a wrong return stands before the last one', async (t) => {
  const s = await shop();
  const to =
    (row: number, value: Any): Case['change'] =>
    (its, invoice) =>
      its.set('Item', invoice.items![row].item!, value);
  const at = (rate: number) => ({ rate: s.fyo.pesa(rate) });
  /** The tool's refusal, or the note's name; `units` by line, null: all. */
  const ask = async (invoice: Invoice, units: number[] | null) =>
    (await s
      .write('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: invoice.name,
        date: '2026-12-08',
        returnReason: 'Khách trả',
        ...(units
          ? {
              lines: invoice.items!.flatMap(({ item }, i) =>
                units[i] ? [{ item, quantity: units[i] }] : []
              ),
            }
          : {}),
      })
      .catch((error: Any) => error)) as Any;
  for (const its of [
    {
      name: 'its discount was another one',
      rows: [
        { quantity: 3, tax: OUT10, rate: '77777', percent: 50 },
        { quantity: 5, tax: 'OUT8', rate: String(typed) },
      ],
      head: { setDiscountAmount: true, discountAmount: '29999' },
      change: rule(20),
      wrong: [2, 1],
      words: /WRONG gave back .*is still to be given back/,
    },
    {
      name: 'more was given back for one item than is left of another',
      rows: [
        { quantity: 3, tax: OUT10, rate: '90000' },
        { quantity: 4, rate: String(typed) },
      ],
      change: async (its: Any, invoice: Invoice) => {
        await to(0, at(55000))(its, invoice);
        await to(1, { ...at(145000), tax: OUT10 })(its, invoice);
      },
      wrong: [3, 2],
      part: [0, 1],
      words: /WRONG gave back .*96[.,]500.* is still to be given back/,
    },
    {
      name: 'more was given back than was charged for all of it',
      // As before a return's total had a limit: such a one can't post now.
      gave: 435000,
      rows: [{ rate: String(typed) }, { quantity: 1, rate: '10000' }],
      change: to(0, at(145000)),
      wrong: [2, 0],
      words:
        /WRONG gave back a wrong amount.*125[.,]000.* more than was charged for all of it has already been given back/,
    },
    {
      name: 'more discount is left than the last goods cost',
      rows: [
        { quantity: 4, tax: OUT10, percent: 50 },
        { quantity: 1, tax: 'OUT8' },
        { quantity: 3, tax: 'OUT8', percent: 33 },
      ],
      change: async (its: Any, invoice: Invoice) => {
        await to(1, at(145000))(its, invoice);
        await to(2, at(55000))(its, invoice);
        for (const [row, discountPercentage] of [
          [0, 10],
          [2, 50],
        ]) {
          const [{ name }] = await its.fyo.db.getAll('PricingRule', {
            filters: { title: `Giảm ${invoice.items![row].item!}` },
          });
          await its.set('PricingRule', name, { discountPercentage });
        }
      },
      wrong: [2, 1, 3],
      part: [1, 0, 0],
      words:
        /WRONG gave back a wrong amount.* 119[.,]280.* is still to be given back/,
    },
    {
      name: 'nobody can put the lines back',
      rows: [{ quantity: 4, rate: String(typed), percent: 10 }],
      change: async (its: Any, invoice: Invoice) => {
        await to(0, { ...at(145000), tax: OUT10 })(its, invoice);
        await its.changeRule(60);
      },
      wrong: [3],
      left: true,
      words: /WRONG gave back .* is still to be given back/,
    },
  ] as Any[]) {
    const c = await changed(s, its as Case, false);
    const post = async (units: number[]) => {
      const note = await ask(c.invoice, units);
      if (note instanceof Error) throw note;
      await s.post('SalesInvoice', note.name);
      return note.name as string;
    };
    // By the document itself, as the app then made it: the tool looks closer.
    const wrong = await nobodyCan(async () => {
      const from = (await s.doc('SalesInvoice', c.invoice.name!)) as Invoice;
      const doc = withReturnReason((await from.getReturnDoc()) as Invoice);
      for (const [i, units] of [...its.wrong.entries()].reverse() as Any)
        if (units) await doc.items![i].set('quantity', -units);
        else await doc.remove('items', i);
      await doc.sync();
      await s.post('SalesInvoice', doc.name!);
      return doc.name!;
    });
    if (its.gave) {
      await s.fyo.db.update('SalesInvoice', {
        name: wrong,
        grandTotal: s.fyo.pesa(-its.gave).store,
      });
      s.fyo.doc.removeFromCache('SalesInvoice', wrong);
    }
    if (!its.left) t.equal(await c.putBack(), null, `${its.name}: put back`);
    if (its.part) await post(its.part);
    const last = () => ask(c.invoice, null);
    const error = await (its.left ? nobodyCan(last) : last());
    const said = String(error.message).split(wrong).join('WRONG');
    t.match(said, its.words, `${its.name}: the wrong one, and the amount`);
    t.match(said, /cancel (it|WRONG), then return all/, 'and the way on');
    t.doesNotMatch(said, /The core changed|discounts come to more/);
    t.equal(error.details?.reason, 'RETURN_NOT_EXACT', 'as described');
    const core = () => s.refusal(s.note(c.invoice));
    const inCore = await (its.left ? nobodyCan(core) : core());
    t.match(
      inCore.split(wrong).join('WRONG'),
      its.words,
      'the app and the till hear the same'
    );
  }
});

test('less on purpose after a wrong one is no error, and is said', async (t) => {
  const s = await shop();
  const c = await changed(
    s,
    { name: 'a change', rows: [{ tax: OUT10 }], change: price },
    true
  );
  t.equal(await c.putBack(), null);
  const from = (await s.doc('SalesInvoice', c.invoice.name!)) as Invoice;
  const doc = withReturnReason((await from.getReturnDoc()) as Invoice);
  await doc.items![0].set('setItemDiscountAmount', false);
  await doc.items![0].set('itemDiscountPercent', 20);
  t.equal(await s.refusal(doc.sync()), 'not refused');
  t.ok(-doc.grandTotal!.float < c.open, 'it gives back less');
  const said = await returnNote(doc);
  t.match(said!.words.en, /Nothing of .* is left .* of .* is given back/);
  await s.post('SalesInvoice', doc.name!);
  const posted = (await s.doc('SalesInvoice', doc.name!)) as Invoice;
  t.ok(posted.submitted, 'and it posts, once a person has approved it');
});

test('a line above zero on the last return is said', async (t) => {
  const s = await shop();
  for (const units of [4, 1]) {
    const c = await changed(
      s,
      {
        name: 'a price',
        rows: [
          { quantity: 5, tax: 'OUT8', rate: String(typed) },
          { tax: 'OUT8', quantity: 2, rate: String(typed) },
        ],
        change: (its, invoice) =>
          its.set('Item', invoice.items![0].item!, {
            rate: its.fyo.pesa(145000),
          }),
      },
      false
    );
    const [{ item }] = c.invoice.items!;
    const { name } = await nobodyCan(async () => {
      const note = await s.write('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: c.invoice.name,
        date: '2026-12-08',
        returnReason: 'Khách trả',
        lines: [{ item, quantity: units }],
      });
      await s.post('SalesInvoice', note.name);
      return note;
    });
    c.notes.push(name);
    t.equal(await c.putBack(), null);
    const rest = await s.note(c.invoice);
    const above = units === 4;
    t.equal(rest.items![0].amount!.float, above ? 80000 : -355000);
    const said = await returnNote(rest);
    if (!above) {
      t.match(said!.words.en, /gave back 48,600 too much/);
      t.doesNotMatch(said!.words.en, /above zero/, 'below zero: not said');
      continue;
    }
    for (const [l, amount, words] of [
      ['en', '80,000', "above zero.*Don't issue an e-invoice"],
      ['vi', '80.000', 'có số dương.*Đừng lập hóa đơn điện tử'],
      ['pl', '80\u00a0000', 'powyżej zera.*Nie wystawiaj e-faktury'],
    ] as const) {
      t.ok(said!.words[l].includes(amount), `the amount: ${l}`);
      t.match(said!.words[l], new RegExp(words));
    }
  }
});

test("the agent's credit notes after a wrong one", async (t) => {
  const s = await shop();
  for (const [was, now, part, rest] of [
    [10, 50, 99000, 143000],
    [50, 10, 55000, 11000],
  ]) {
    const c = await changed(
      s,
      {
        name: 'a rule',
        rows: [{ percent: was, tax: OUT10 }],
        change: rule(now),
      },
      true
    );
    t.equal(await c.putBack(), null);
    const note = async (lines?: Any[]) => {
      const { name } = await s.write('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: c.invoice.name,
        date: '2026-12-08',
        returnReason: 'Khách trả',
        ...(lines ? { lines } : {}),
      });
      await s.post('SalesInvoice', name);
      c.notes.push(name);
      const doc = (await s.doc('SalesInvoice', name)) as Invoice;
      return -doc.grandTotal!.float;
    };
    const { item } = c.invoice.items![0];
    const label = `${was}% to ${now}%`;
    t.equal(await note([{ item, quantity: 1 }]), part, `${label}: a part`);
    t.equal(await note(), rest, `${label}: the rest makes up for it`);
    t.deepEqual(await c.left(), [], `${label}: every account at 0`);
  }
});

test('two returns before, one of them right, and a cancelled one', async (t) => {
  const s = await shop();
  for (const its of [CASES[0], CASES[2]]) {
    const c = await changed(s, its, true);
    await c.putBack();
    const [wrong] = c.notes;
    const right = await c.giveBack(1);
    t.equal(await c.giveBack(), c.open - right, `${its.name}: the rest of it`);
    t.deepEqual(await c.left(), [], 'every account at 0');

    const { schemaName, grandTotal } = c.invoice;
    for (const name of [...c.notes].reverse())
      await s.post(schemaName, name, 'cancel');
    t.equal(
      await c.giveBack(),
      grandTotal!.float,
      `${its.name}: with ${wrong} cancelled too, all of it`
    );
    t.deepEqual(await c.left(), [], 'every account at 0');
  }
});

test('two returns of everything wait: the second is refused', async (t) => {
  const s = await shop();
  const c = await changed(s, CASES[0], true);
  await c.putBack();
  const [one, two] = [await s.note(c.invoice), await s.note(c.invoice)];
  t.deepEqual(
    [one, two].map((doc) => -doc.grandTotal!.float),
    [c.open, c.open],
    'both drafts take what is open'
  );
  await s.post('SalesInvoice', one.name!);
  t.match(
    await s.refusal(s.post('SalesInvoice', two.name!)),
    /returns more than is still unreturned on SINV-/,
    'worked out again with the first one posted'
  );
  c.notes.push(one.name!);
  t.deepEqual(await c.left(), [], 'given back once');
});

// A version without today's limit could post a return that took more discount
// on a line than the line had. Nobody changed the invoice, so its last return
// is refused, as before: posted, it leaves a sum on the discount account.
for (const country of COUNTRIES) {
  closingTest(`384: nobody changed the invoice, ${country}`, async (t) => {
    const c = await returnsCompany(country);
    const rate = country === 'Vietnam' ? 10000 : 10;
    const sale = await c.post([
      { item: 'One', quantity: 2, rate, tax: null },
      { item: 'Two', quantity: 3, rate, tax: null, percent: 50 },
    ]);
    const from = () => c.fyo.doc.getDoc(sale.schemaName, sale.name!);
    const first: Any = withReturnReason(
      (await ((await from()) as Invoice).getReturnDoc()) as Invoice
    );
    for (const row of first.items) {
      await row.set('quantity', -1);
      await row.set('setItemDiscountAmount', false);
      await row.set('itemDiscountPercent', 5);
    }
    first.validateReturnLimit = async () => undefined;
    await first.sync();
    await first.submit();
    c.fyo.doc.removeFromCache(sale.schemaName, sale.name!);
    c.fyo.doc.removeFromCache(sale.schemaName, first.name);

    const rest = withReturnReason(
      (await ((await from()) as Invoice).getReturnDoc()) as Invoice
    );
    const said = await rest
      .sync()
      .then(() => rest.submit())
      .then(
        () => 'posted',
        (error: Error) => error.message
      );
    t.match(said, /below zero/, 'the last return is refused');
  });
}

test('close', closeAll);
