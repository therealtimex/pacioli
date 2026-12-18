/**
 * Issue 227: the return that takes a line's last units, before the sale's
 * last return, takes what the returns before it left of that line's own
 * discount. Before, each return took the line's percentage again: two that
 * rounded up took a unit more than the line had, and a last return with no
 * discounted line had nowhere to take it back, so 0.01 stayed on the
 * customer's (or supplier's) account and on the discount account.
 *
 * Sales and purchases; the United States (the issue's sale), Vietnam (VND,
 * VAT 8% and 10%) and Singapore (GST). Synthetic companies (rule 9).
 */
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  Any,
  Country,
  closingTest as test,
  returnsCompany,
  ReturnsCompany,
  SaleLine,
} from './returnsWithin';

/** Runs `work` as returns were worked out before issue 227. */
async function asBefore<T>(work: () => Promise<T>): Promise<T> {
  const model = Invoice.prototype as Any;
  const now = model.takeLineDiscountsLeft;
  model.takeLineDiscountsLeft = async () => undefined;
  try {
    return await work();
  } finally {
    model.takeLineDiscountsLeft = now;
  }
}

/**
 * The approvals gate, once `strict`: the sale and what came before post
 * without it, as in a company set up before approvals were asked for.
 */
let strict = false;
const gate = {
  ...approvalsPostingGate,
  check: (...args: Parameters<typeof approvalsPostingGate.check>) =>
    strict
      ? approvalsPostingGate.check(...args)
      : Promise.resolve({ allow: true as const, ref: 'tests-227-setup' }),
};

const given = (doc: Invoice) => Math.abs(doc.grandTotal!.float);
const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * The issue's sale, per country: line 2 (4 units at 33% off) rounds its
 * half up, so two halves take a unit more than the line had.
 */
const places: {
  country: Country;
  rates: [number, number, number];
  /** Sales taxes of lines 1, 2 and 3; purchases' where they differ. */
  tax: [string | null, string | null, string | null];
  purchaseTax?: [string | null, string | null, string | null];
}[] = [
  // The issue: line 2 has no tax.
  {
    country: 'United States',
    rates: [149.98, 35.1, 194.73],
    tax: ['Test 9', null, 'Test 9'],
  },
  // Line 2 at 8%, the others at 10%: its tax base moves by a unit too.
  {
    country: 'Vietnam',
    rates: [149980, 35101, 194730],
    tax: ['VAT-10-OUT', 'VAT-8-OUT', 'VAT-10-OUT'],
  },
  {
    country: 'Singapore',
    rates: [149.98, 35.1, 194.73],
    tax: ['SR', 'SR', null],
    purchaseTax: ['TX', 'TX', null],
  },
];

const lines = (p: typeof places[number], purchase: boolean): SaleLine[] => {
  const tax = (purchase && p.purchaseTax) || p.tax;
  return [
    { item: 'One', quantity: 2, rate: p.rates[0], tax: tax[0] },
    { item: 'Two', quantity: 4, rate: p.rates[1], tax: tax[1], percent: 33 },
    { item: 'Three', quantity: 2, rate: p.rates[2], tax: tax[2] },
  ];
};

/** `item`'s own discount on `doc`, as a magnitude. */
const lineTwoOffOf = (doc: Invoice, item: string) =>
  (doc.items ?? [])
    .filter((i) => i.item === item)
    .reduce((s, i) => s + doc.getDiscountAmount(i).abs().float, 0);

/** Line 2's own discount on `doc`, as a magnitude. */
const lineTwoOff = (doc: Invoice) =>
  (doc.items ?? [])
    .filter((i) => i.item === 'Two')
    .reduce((s, i) => s + doc.getDiscountAmount(i).abs().float, 0);

/** A company; Singapore's registered for GST, so its lines may carry it. */
async function company(country: Country) {
  const c = await returnsCompany(country);
  if (country === 'Singapore') {
    const s = await c.fyo.doc.getDoc('AccountingSettings');
    await s.setAndSync({ gstRegistrationNumber: 'M91234567X' } as Any);
  }
  return c;
}

async function audited(c: ReturnsCompany, sale: Invoice) {
  const audit = (await invokeAgentTool(c.fyo, 'get_return_tax_audit', {}))
    .result as Any;
  return ((audit.candidates ?? []) as Any[])
    .filter((x) => x.returnAgainst === sale.name)
    .map((x) => [x.name, x.categories]);
}

for (const p of places) {
  for (const purchase of [false, true]) {
    const side = purchase ? 'purchase' : 'sale';
    test(`${p.country}, a ${side}: line 2 all back before the last return, which has no discounted line: nothing left open`, async (t) => {
      const c = await company(p.country);
      const sale = await c.post(lines(p, purchase), { purchase });
      const first = await c.postReturn(sale, [0, 2, 1]);
      const second = await c.postReturn(sale, [0, 2, 1]);
      const last = await c.postReturn(sale, [2, 0, 0]);
      const notes = [first, second, last];

      t.equal(
        cents(lineTwoOff(first) + lineTwoOff(second)),
        cents(lineTwoOff(sale)),
        `line 2's discount comes back whole (${lineTwoOff(
          first
        )} + ${lineTwoOff(second)} = ${lineTwoOff(sale)})`
      );
      t.equal(
        cents(notes.reduce((s, n) => s + given(n), 0)),
        cents(given(sale)),
        `the returns add up to the ${side} (${notes.map(given).join(' + ')})`
      );
      t.deepEqual(
        await c.open([sale.name!, ...notes.map((n) => n.name!)]),
        [],
        'no account is left open: the party, the discount, each tax, each line'
      );
      t.deepEqual(
        await audited(c, sale),
        [],
        'get_return_tax_audit lists none of the returns'
      );
      await c.fyo.close();
    });

    test(`${p.country}, a ${side}: the same goods back in another order: nothing left open`, async (t) => {
      const c = await company(p.country);
      const sale = await c.post(lines(p, purchase), { purchase });
      const notes = [
        await c.postReturn(sale, [2, 0, 0]),
        await c.postReturn(sale, [0, 2, 1]),
        await c.postReturn(sale, [0, 2, 1]),
      ];
      t.deepEqual(
        await c.open([sale.name!, ...notes.map((n) => n.name!)]),
        [],
        'no account is left open'
      );
      t.deepEqual(await audited(c, sale), [], 'the tax audit lists none');
      await c.fyo.close();
    });
  }
}

for (const [country, tax] of [
  ['United States', null],
  ['Singapore', 'SR'],
] as const) {
  for (const purchase of [false, true]) {
    test(`${country}, a ${
      purchase ? 'purchase' : 'sale'
    }: a line percentage and an amount off the whole: the return that finishes the line, not the sale, is within the limit and takes what is left`, async (t) => {
      // The verifier's v1 finding: the limit kept the line's percentage.
      const c = await company(country);
      const lineTax = purchase && tax ? 'TX' : tax;
      const sale = await c.post(
        [
          { item: 'One', quantity: 4, rate: 271.64, tax: lineTax, percent: 15 },
          { item: 'Two', quantity: 4, rate: 49.4, tax: lineTax },
        ],
        { purchase, amount: 6.19 }
      );
      const notes: Invoice[] = [];
      for (const q of [
        [1, 1],
        [1, 0],
        [1, 1],
        [1, 0],
      ])
        notes.push(await c.postReturn(sale, q));
      t.equal(
        cents(notes.reduce((s, n) => s + lineTwoOffOf(n, 'One'), 0)),
        cents(lineTwoOffOf(sale, 'One')),
        "line 1's discount comes back whole: the fourth takes what is left"
      );
      notes.push(await c.postReturn(sale, null));
      t.deepEqual(
        await c.open([sale.name!, ...notes.map((n) => n.name!)]),
        [],
        'all posted, nothing left open'
      );
      await c.fyo.close();
    });
  }
}

test('United States: a return that finishes line 2 but not the sale takes what is left of its discount, and nothing else moves', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post(lines(places[0], false));
  const first = await c.postReturn(sale, [0, 2, 0]);
  const second = await c.draftReturn(sale, [0, 2, 0]);
  t.equal(lineTwoOff(first), 23.17, 'the first half rounds its 23.166 up');
  t.equal(
    lineTwoOff(second),
    23.16,
    'the second takes the 23.16 left of 46.33'
  );
  t.equal(given(second), 47.04, 'and gives back 70.20 less 23.16');
  const part = await c.draftReturn(sale, [1, 1, 1]);
  t.equal(
    lineTwoOff(part),
    11.58,
    'a return that does not finish the line keeps its percentage (11.583)'
  );
  await c.fyo.close();
});

test('United States: a part return keeps its percentage even where a share of the line would round the other way; the rest takes what is left', async (t) => {
  const c = await company('United States');
  // 4 × 1.07 at 10% off: 0.43 on the line. Two units: 0.214 → 0.21 by
  // their percentage, though half the line's 0.43 is 0.215 → 0.22.
  const sale = await c.post([
    { item: 'Two', quantity: 4, rate: 1.07, tax: null, percent: 10 },
    { item: 'One', quantity: 1, rate: 10, tax: null },
  ]);
  const half = await c.postReturn(sale, [2, 0]);
  t.equal(lineTwoOff(half), 0.21, 'the first two: their own 10%, 0.21');
  const rest = await c.postReturn(sale, [2, 0]);
  t.equal(lineTwoOff(rest), 0.22, 'the other two: the 0.22 left of 0.43');
  const last = await c.postReturn(sale, [0, 1]);
  t.deepEqual(
    await c.open([sale.name!, half.name!, rest.name!, last.name!]),
    [],
    'nothing left open'
  );
  await c.fyo.close();
});

test('United States: an earlier return of the line at other terms: the line is no one’s to finish, and keeps its percentage', async (t) => {
  const c = await company('United States');
  const sale = await c.post(lines(places[0], false));
  const other = await c.postReturn(sale, [0, 2, 0], async (doc) => {
    await (doc.items![0] as Any).set('itemDiscountPercent', 50);
  });
  t.equal(lineTwoOff(other), 35.1, 'returned at 50% off, not 33%');
  const second = await c.draftReturn(sale, [0, 2, 0]);
  t.equal(
    lineTwoOff(second),
    23.17,
    'the last units of line 2 take their 33%, not the 11.23 left'
  );
  await c.fyo.close();
});

test('United States: the finishing return at terms the owner gave it keeps them', async (t) => {
  const c = await company('United States');
  const sale = await c.post(lines(places[0], false));
  await c.postReturn(sale, [0, 2, 0]);
  // As the app does: the line shows what is left as an amount off each
  // unit; the owner switches it to a percentage and types 50.
  const second = await c.draftReturn(sale, [0, 2, 0], async (doc) => {
    const row = doc.items![0] as Any;
    await row.set('setItemDiscountAmount', false);
    await row.set('itemDiscountPercent', 50);
  });
  t.equal(
    lineTwoOff(second),
    35.1,
    'returned at 50% off: 35.10, not the 23.16 left'
  );
  await c.fyo.close();
});

test('United States: read again, saved and posted, the finishing return keeps what it was approved at', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post(lines(places[0], false));
  await c.postReturn(sale, [0, 2, 0]);
  const draft = await c.draftReturn(sale, [0, 2, 0]);
  const again = (await c.fyo.doc.getDoc('SalesInvoice', draft.name!, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  await again.runFormulas();
  t.equal(lineTwoOff(again), 23.16, 'opened again, it still takes 23.16');
  await again.runFormulas();
  t.equal(given(again), 47.04, 'worked out twice, the same');
  await again.submit();
  const posted = (await c.fyo.doc.getDoc('SalesInvoice', draft.name!, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  await posted.runFormulas();
  t.equal(given(posted), 47.04, 'posted, it never changes');
  await c.fyo.close();
});

test('United States: a return posted before the update stays as it posted; the next one finishes what is left', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post(lines(places[0], false));
  const first = await c.postReturn(sale, [0, 2, 1]);
  // Posted before the update: it took the percentage again, a unit too many.
  const second = await asBefore(() => c.postReturn(sale, [0, 2, 1]));
  t.equal(lineTwoOff(second), 23.17, 'posted the old way');
  const read = (await c.fyo.doc.getDoc('SalesInvoice', second.name!, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  await read.runFormulas();
  t.equal(given(read), given(second), 'read after the update, it is unchanged');
  const last = await c.postReturn(sale, [2, 0, 0]);
  t.equal(given(last), 326.95, 'the last return is as it was');
  const left = await c.open([
    sale.name!,
    first.name!,
    second.name!,
    last.name!,
  ]);
  t.equal(
    left.length,
    2,
    `the cent it left stays where it was, on the customer and the discount: posted returns never change (${left.join(
      '; '
    )})`
  );
  await c.fyo.close();
});

test('United States: a return approved before the update, not posted: its approval is not used, and it is approved again', async (t) => {
  const TOKEN = 'test-approver-token-returns-227-0001';
  const had = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const c = await returnsCompany('United States', { postingGate: gate });
  strict = false;
  try {
    const sale = await c.post(lines(places[0], false));
    await c.postReturn(sale, [0, 2, 1]);
    const ask = async (name: string) =>
      (
        await c.call('request_approval', {
          schemaName: 'SalesInvoice',
          name,
          action: 'submit',
        })
      ).approval.id as string;
    const approve = (id: string) =>
      decideApproval(
        c.fyo,
        id,
        {
          decision: 'approve',
          approverId: 'human-1',
          approverKind: 'human',
          reason: 'checked',
        },
        TOKEN
      ).then(
        () => 'approved',
        (err: Any) => `${err.code as string}: ${err.message as string}`
      );
    const post = (name: string) =>
      c
        .call('submit_document', {
          schemaName: 'SalesInvoice',
          name,
        })
        .then(
          () => 'posted',
          (err: Any) => `${err.code as string}: ${err.message as string}`
        );
    strict = true;
    const { note, old } = await asBefore(async () => {
      const draft = await c.draftReturn(sale, [0, 2, 1]);
      const id = await ask(draft.name!);
      return { note: draft.name!, old: await approve(id) };
    });
    t.equal(old, 'approved', 'approved before the update, at 259.29');

    const said = await post(note);
    t.match(
      said,
      /^APPROVAL_STALE: .*(changed|no longer)/,
      `refused at posting as changed (${said.slice(0, 160)})`
    );
    t.equal(
      (
        await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
          fields: ['name'],
          filters: { referenceName: note },
        })
      ).length,
      0,
      'nothing posted'
    );

    const draft = (await c.fyo.doc.getDoc('SalesInvoice', note)) as Invoice;
    await draft.runFormulas();
    await draft.sync();
    t.equal(given(draft), 259.3, 'saved again, it gives back the 259.30 left');
    t.equal(await approve(await ask(note)), 'approved', 'approved again');
    t.equal(await post(note), 'posted', 'and it posts');
    strict = false;
    const last = await c.postReturn(sale, [2, 0, 0]);
    t.equal(given(last), 326.95, 'the last return');
    const all = (
      (await c.fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name'],
        filters: { returnAgainst: sale.name! },
      })) as Any[]
    ).map((r) => r.name as string);
    t.deepEqual(await c.open([sale.name!, ...all]), [], 'nothing left open');
  } finally {
    strict = false;
    if (had === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = had;
    await c.fyo.close();
  }
});

/**
 * The known limit that stays: a line whose units each round up, returned one
 * at a time, has taken more than it had before its last unit. That unit
 * keeps its percentage (a discount can't go below nothing on its line), and
 * the cent stays, as before.
 */
test('United States, the known limit: five single units each rounded up leave less than nothing for the sixth; it keeps today’s figure', async (t) => {
  const c = await returnsCompany('United States');
  const sale = await c.post([
    { item: 'One', quantity: 1, rate: 10, tax: null },
    // 0.05 at 31% off: 0.0155 a unit, 0.02 rounded; 0.09 on the line.
    { item: 'Two', quantity: 6, rate: 0.05, tax: null, percent: 31 },
  ]);
  t.equal(lineTwoOff(sale), 0.09, "the line's discount");
  const notes: Invoice[] = [];
  for (let k = 0; k < 5; k++) notes.push(await c.postReturn(sale, [0, 1]));
  t.equal(
    cents(notes.reduce((s, n) => s + lineTwoOff(n), 0)),
    0.1,
    'five single units took 0.10 of its 0.09'
  );
  const sixth = await c.postReturn(sale, [0, 1]);
  t.equal(lineTwoOff(sixth), 0.02, 'the sixth keeps its percentage, as before');
  const now = given(sixth);
  const before = await asBefore(async () => {
    const again = (await c.fyo.doc.getDoc('SalesInvoice', sixth.name!, {
      skipDocumentCache: true,
    } as Any)) as Invoice;
    return given(again);
  });
  t.equal(now, before, 'the same figure as before the update');
  notes.push(sixth, await c.postReturn(sale, [1, 0]));
  t.comment(
    `left open (the known limit): ${(
      await c.open([sale.name!, ...notes.map((n) => n.name!)])
    ).join('; ')}`
  );
  await c.fyo.close();
});
