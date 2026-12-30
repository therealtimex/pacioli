/**
 * Issue 221 (the lead's condition 3): what the approval page says beside a
 * Vietnamese purchase invoice that posts to stock and to the cost of goods
 * sold. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { session } from '../src/lib/session';
import type { ReceiptDiscount } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(
  __dirname,
  '../src/components/ReceiptDiscountNote.vue'
);
const row = {
  item: 'Synthetic tea',
  location: 'Shop',
  units: 10,
  left: 6,
  discount: '100000.00',
  inStock: '60000.00',
  sold: '40000.00',
};
const said = async (
  discount: ReceiptDiscount,
  lang: typeof session.lang = 'en'
) => {
  const was = session.lang;
  session.lang = lang;
  try {
    return (await renderSfc(file, { discount, currency: 'VND' }))
      .replace(/<[^>]+>/g, ' ')
      .replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim();
  } finally {
    session.lang = was;
  }
};
const base = { receipt: 'PREC-SYN-1', posted: false, rows: [row] };

test('issue 221: why the invoice posts to stock and to the cost of goods sold', async (t) => {
  const both = await said(base);
  t.ok(
    both.startsWith(
      "This invoice's discount is on goods received with PREC-SYN-1. It clears them at the receipt's price"
    ) &&
      /60,000.* off the goods still in stock and .*40,000.* off the cost of those already sold\./.test(
        both
      ) &&
      both.endsWith(
        'Vietnamese accounting takes a discount on goods bought off what the goods cost. A preview: how Vietnamese rules apply here is still being confirmed (VN-Q12).'
      ),
    both
  );
  const stock = await said({
    ...base,
    rows: [{ ...row, left: 10, inStock: '100000.00', sold: '0.00' }],
  });
  t.ok(
    /100,000.* off the goods still in stock\./.test(stock) &&
      !stock.includes('already sold'),
    `all in stock: ${stock}`
  );
  const sold = await said({
    ...base,
    rows: [{ ...row, left: 0, inStock: '0.00', sold: '100000.00' }],
  });
  t.ok(
    /100,000.* off the cost of the goods already sold\./.test(sold) &&
      !sold.includes('still in stock'),
    `all gone: ${sold}`
  );
  const posted = await said({ ...base, posted: true });
  t.ok(
    posted.startsWith("This invoice's discount was on goods") &&
      posted.includes('It cleared them'),
    `posted, in the past: ${posted}`
  );
  const two = await said({
    ...base,
    rows: [row, { ...row, location: 'Store', left: 2, units: 5 }],
  });
  t.ok(
    two.includes('Synthetic tea at Shop: 6 of 10 still in stock') &&
      two.includes('Synthetic tea at Store: 2 of 5 still in stock') &&
      /120,000.* off the goods still in stock and .*80,000/.test(two),
    `two places, summed, each listed: ${two}`
  );
  t.notOk(both.includes('of 10 still'), 'one place: no list');
  const corr = await said({ ...base, corrects: 'PINV-SYN-1' });
  t.ok(
    corr.startsWith(
      'This entry corrects PINV-SYN-1. That invoice was posted before Pacioli took a discount before tax off what goods cost, so its discount on goods received with PREC-SYN-1'
    ) &&
      /Synthetic tea at Shop: .*60,000.* off the 6 of 10 units still in stock, .*40,000.* off the cost of goods sold/.test(
        corr
      ) &&
      corr.endsWith('(VN-Q12).'),
    `a correction: what it corrects, and the stock change even for one place: ${corr}`
  );
  const corrPosted = await said({
    ...base,
    corrects: 'PINV-SYN-1',
    posted: true,
  });
  t.ok(corrPosted.startsWith('This entry corrected PINV-SYN-1.'), corrPosted);
  for (const lang of ['vi', 'pl'] as const) {
    const other = await said({ ...base, corrects: 'PINV-SYN-1' }, lang);
    t.ok(
      other.includes('PINV-SYN-1') &&
        other.includes('VN-Q12') &&
        !other.includes('receiptDiscount.'),
      other
    );
  }
  for (const lang of ['vi', 'pl'] as const) {
    const other = await said(base, lang);
    t.ok(
      other.includes('PREC-SYN-1') && !other.includes('receiptDiscount.'),
      other
    );
  }
});

test("issue 221 S3: a receipt return's units, as not yet invoiced and invoiced, at which rates; a debit note's split; an invoice's discount on units already sent back", async (t) => {
  const ret = await said({
    receipt: 'PREC-SYN-1',
    posted: false,
    kind: 'return',
    rows: [
      {
        ...row,
        units: 2,
        left: 0,
        discount: '0',
        inStock: '0',
        sold: '0',
        unbilled: 1,
        billed: 1,
        rate: '100000.00',
        net: '90000.00',
      },
    ],
  });
  t.ok(
    ret.startsWith(
      'This return sends back goods received with PREC-SYN-1, whose invoice took a discount off what they cost.'
    ) &&
      /Synthetic tea: 1 not yet invoiced at .*100,000.*, 1 invoiced at .*90,000/.test(
        ret
      ) &&
      !ret.includes('still in stock'),
    `the return: ${ret}`
  );
  const retPosted = await said({
    receipt: 'PREC-SYN-1',
    posted: true,
    kind: 'return',
    rows: [],
  });
  t.ok(retPosted.startsWith('This return sent back goods'), retPosted);
  const noteRow = {
    ...row,
    units: 2,
    left: 7,
    discount: '10000.00',
    inStock: '10000.00',
    sold: '0.00',
    atNet: 1,
    rated: 1,
  };
  const note = await said({
    receipt: 'PREC-SYN-1',
    posted: false,
    kind: 'note',
    rows: [noteRow],
  });
  t.ok(
    note.startsWith(
      "This debit note takes back 1 of the units received with PREC-SYN-1 at the receipt's price"
    ) &&
      /10,000.* onto the goods still in stock\./.test(note) &&
      note.includes(
        '1 of its units went back to the supplier at the price less the discount already'
      ),
    `the note: ${note}`
  );
  const noteBoth = await said({
    receipt: 'PREC-SYN-1',
    posted: true,
    kind: 'note',
    rows: [
      { ...noteRow, atNet: 0, rated: 3 },
      {
        ...noteRow,
        location: 'Store',
        inStock: '0.00',
        sold: '20000.00',
        atNet: 0,
        rated: 3,
      },
    ],
  });
  t.ok(
    noteBoth.startsWith('This debit note took back 3 of the units') &&
      /10,000.* onto the goods still in stock and .*20,000.* onto the cost of those already sold/.test(
        noteBoth
      ) &&
      !noteBoth.includes('at the price less the discount already'),
    `posted, both places, an item's units counted once: ${noteBoth}`
  );
  // Issue 323: units still in stock keep their value.
  const stays = { ...noteRow, atNet: 0, rated: 0, inStock: '0.00' };
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const posted of [false, true]) {
      const all = await said(
        {
          receipt: 'PREC-SYN-1',
          posted,
          kind: 'note',
          rows: [
            { ...stays, noted: 2 },
            { ...stays, location: 'Store', noted: 3 },
          ],
        },
        lang
      );
      t.ok(
        all.includes('PREC-SYN-1') && all.includes('5') && !/[{}]/.test(all),
        `${lang}: 5 units still in stock: ${all}`
      );
      t.notOk(
        /(^|\D)0(\D|$)/.test(all.replace(/VN-Q12|PREC-SYN-1/g, '')),
        'no 0 of them'
      );
    }
  const someStay = await said({
    receipt: 'PREC-SYN-1',
    posted: false,
    kind: 'note',
    rows: [{ ...noteRow, atNet: 0, rated: 1, noted: 2 }],
  });
  t.ok(
    someStay.startsWith('This debit note takes back 1 of the units') &&
      someStay.includes('2 of its units are still in stock.'),
    `one sold, two in stock: ${someStay}`
  );
  const withBack = await said({
    ...base,
    rows: [{ ...row, back: '20000.00', sold: '20000.00' }],
  });
  t.ok(
    /20,000.* of the discount is on units already sent back to the supplier/.test(
      withBack
    ),
    `an invoice with units already sent back: ${withBack}`
  );
  t.notOk(
    (await said(base)).includes('already sent back'),
    'none sent back: not said'
  );
  for (const lang of ['vi', 'pl'] as const)
    for (const kind of ['return', 'note'] as const) {
      const other = await said(
        {
          receipt: 'PREC-SYN-1',
          posted: false,
          kind,
          rows: [{ ...noteRow, unbilled: 1, billed: 1, rate: '1', net: '1' }],
        },
        lang
      );
      t.ok(
        other.includes('PREC-SYN-1') && !other.includes('receiptDiscount.'),
        `${lang} ${kind}: ${other}`
      );
    }
});

test('issue 287: the VAT of a bill, added to what its goods cost', async (t) => {
  // 100,000 VAT less a discount of 20,000 on 10 units: 4 in stock, 3 issued,
  // 2 sold, 1 made into something else, in stock.
  const vat = {
    ...base,
    vat: true as const,
    rows: [
      {
        ...row,
        left: 4,
        discount: '-80000.00',
        inStock: '-32000.00',
        sold: '-48000.00',
        issued: [{ account: '6422 - Synthetic', amount: '-24000.00' }],
        made: [
          {
            item: 'Synthetic 2',
            location: 'Synthetic store',
            left: 1,
            amount: '-8000.00',
          },
        ],
      },
    ],
  };
  const bill = await said(vat);
  t.ok(
    /changes their cost by: \D*32,000\D* on the goods still in stock; \D*16,000\D* in the cost of goods sold; \D*8,000\D* in goods in stock made of them; \D*24,000\D* on 6422 - Synthetic\./.test(
      bill
    ),
    bill
  );
  t.notOk(bill.includes('−'), 'added: no minus');
  t.notOk(bill.includes('VN-Q12') || bill.includes('takes a discount'), bill);
  t.ok(
    (await said({ ...vat, posted: true })).includes('changed their cost by')
  );
  const less = await said({
    ...vat,
    rows: [{ ...row, inStock: '5000.00', sold: '0.00' }],
  });
  t.ok(/−5,000/.test(less), `the discount is more than the VAT: ${less}`);
  const note = await said({
    ...vat,
    kind: 'note',
    rows: [{ ...row, inStock: '-20000.00', sold: '0.00', rated: 2, atNet: 1 }],
  });
  t.ok(
    note.startsWith('This debit note takes back 2 of the units') &&
      /−20,000/.test(note) &&
      note.includes('with that VAT already'),
    note
  );
  const back = await said({
    ...vat,
    rows: [{ ...vat.rows[0], back: '-20000.00' }],
  });
  t.ok(/[^−]20,000.* is on units already sent back/.test(back), back);
  const sent = await said({ ...vat, kind: 'return' });
  t.ok(sent.includes('whose bill added its VAT'), sent);
  for (const lang of ['vi', 'pl'] as const) {
    const other = await said(vat, lang);
    t.notOk(other.includes('receiptDiscount.') || /[{}]/.test(other), other);
  }
});

test('issue 346: what a return puts on goods sold or used', async (t) => {
  const back = {
    receipt: 'PREC-SYN-1',
    posted: false,
    kind: 'return' as const,
    carried: '20000.00',
    rows: [
      {
        ...row,
        units: 4,
        left: 0,
        discount: '0',
        inStock: '0',
        sold: '0',
        unbilled: 4,
        billed: 0,
        rate: '100000.00',
        net: '110000.00',
      },
    ],
  };
  // One reason that is always right: VAT, a discount, or another price.
  for (const vat of [{}, { vat: true as const }]) {
    const on = await said({ ...back, ...vat });
    t.ok(/This adds .*20,000.* to the cost .* at a higher cost/.test(on), on);
    // Issue 379: it can go the other way.
    const its = { ...back, ...vat, carriedOff: true as const };
    const off = await said({ ...its, posted: true });
    t.ok(/This took .*20,000.* off the cost .* at a lower cost/.test(off), off);
    t.notOk(/debit note had/.test(on + off), 'it names no debit note');
  }
  const without = await said({ ...back, carried: undefined });
  t.notOk(without.includes('sold or used'), without);
  for (const lang of ['vi', 'pl'] as const)
    for (const posted of [false, true])
      for (const more of [
        {},
        { vat: true as const },
        { carriedOff: true as const },
      ]) {
        const other = await said({ ...back, ...more, posted }, lang);
        t.ok(
          other.includes('20') &&
            !other.includes('receiptDiscount.') &&
            !/[{}]/.test(other),
          other
        );
      }
});

test('issue 302: a discount on goods used, made into others, and sold', async (t) => {
  // 100,000 on 10 units: 3 in stock, 4 used, 2 made into others, 1 sold.
  const discount = {
    ...base,
    rows: [
      {
        ...row,
        units: 10,
        left: 3,
        discount: '100000.00',
        inStock: '30000.00',
        sold: '70000.00',
        issued: [
          {
            account: '242 - Synthetic',
            amount: '40000.00',
            notExpense: true as const,
          },
        ],
        made: [
          {
            item: 'Synthetic 2',
            location: 'Synthetic store',
            left: 1,
            amount: '20000.00',
          },
        ],
      },
    ],
  };
  const bill = await said(discount);
  for (const amount of ['30,000', '10,000', '20,000', '40,000'])
    t.ok(bill.includes(amount), `${amount} is said: ${bill}`);
  t.notOk(bill.includes('70,000'), 'not as if all of it were sold');
  t.ok(bill.includes("242 - Synthetic isn't an expense account"), bill);
  const vat = await said({ ...discount, vat: true });
  t.ok(vat.includes("242 - Synthetic isn't an expense account"), vat);
  t.ok(
    (await said({ ...discount, posted: true })).includes('wherever they were')
  );
  const note = await said({
    ...discount,
    kind: 'note',
    rows: [{ ...discount.rows[0], rated: 10, atNet: 0 }],
  });
  t.ok(note.startsWith('This debit note takes back 10'), note);
  t.ok(note.includes('40,000'), note);
  const entry = await said({ ...discount, corrects: 'PINV-SYN-1' });
  t.ok(/10,000\D* off the cost of goods sold/.test(entry), entry);
  t.ok(entry.includes('Where the discount goes'), entry);
  for (const lang of ['vi', 'pl'] as const)
    for (const kind of [{}, { posted: true }, { corrects: 'PINV-SYN-1' }]) {
      const other = await said({ ...discount, ...kind }, lang);
      t.notOk(other.includes('receiptDiscount.') || /[{}]/.test(other), other);
    }
});

test('a debit note in dollars: its rounding is on the cost of goods sold', async (t) => {
  const note = { ...base, vat: true as const, kind: 'note' as const, rows: [] };
  for (const lang of ['en', 'vi', 'pl'] as const)
    for (const currency of ['USD', 'JPY']) {
      const rounding = { amount: '-21.00', currency };
      const words = await said({ ...note, rounding }, lang);
      t.ok(/−21\sVND/.test(words), words);
      t.equal(words.includes('JPY'), currency === 'JPY', 'no cent in yen');
      t.notOk(/receiptDiscount\.|[{}]/.test(words), 'all its words');
    }
  t.notOk((await said(note)).includes('is rounding'), 'only then');
});

test('issue 337: a debit note for another line than the goods sent back', async (t) => {
  const note = { ...base, vat: true as const, kind: 'note' as const, rows: [] };
  const less = await said({ ...note, otherLine: '-20000.00' });
  t.ok(/cost \D*20,000\D* less/.test(less), less);
  t.ok(less.startsWith('This debit note is for goods received'), less);
  const more = await said({ ...note, otherLine: '20000.00' });
  t.ok(/cost \D*20,000\D* more/.test(more), more);
  t.notOk((await said(note)).includes('another line'), 'only then');
  const back = { ...note, kind: 'return' as const };
  const sent = await said({ ...back, otherLine: '-20000.00' });
  t.ok(/not enough of those.*cost \D*20,000\D* less/.test(sent), sent);
  t.notOk(sent.includes('Pacioli took them'), 'not the words of a note');
  const dearer = await said({ ...back, otherLine: '20000.00' });
  t.ok(/not enough of those.*cost \D*20,000\D* more/.test(dearer), dearer);
  for (const lang of ['vi', 'pl'] as const)
    for (const [kind, otherLine] of [
      ['note', '-20000.00'],
      ['note', '20000.00'],
      ['return', '-20000.00'],
      ['return', '20000.00'],
    ] as const) {
      const other = await said({ ...note, kind, otherLine }, lang);
      t.notOk(other.includes('receiptDiscount.') || /[{}]/.test(other), other);
    }
});

test('issue 358: with only a difference in price, nothing of Vietnamese rules', async (t) => {
  const start = {
    return: 'This return',
    note: 'This debit note',
    bill: 'This bill',
  };
  for (const kind of ['return', 'note', 'bill'] as const)
    for (const posted of [false, true])
      for (const otherLine of ['40000.00', '-40000.00']) {
        const its = {
          receipt: 'PREC-SYN-1',
          posted,
          rows: [],
          otherLine,
          ...(kind === 'bill' ? {} : { kind }),
        } as ReceiptDiscount;
        const en = await said(its);
        t.ok(
          en.startsWith(start[kind]) &&
            en.includes('PREC-SYN-1') &&
            /40,000/.test(en) &&
            !en.includes('-40,000') &&
            en.includes(otherLine.startsWith('-') ? 'less' : 'more'),
          en
        );
        for (const lang of ['en', 'vi', 'pl'] as const) {
          const text = await said(its, lang);
          t.notOk(
            /receiptDiscount\.|VN-Q12|Vietnam|[{}]/.test(text),
            `${lang}: ${text}`
          );
        }
      }
});

test('issue 379: only the units there are, at a price one can read', async (t) => {
  const back = (r: object) =>
    ({
      ...{ receipt: 'PREC-SYN-1', posted: true, kind: 'return', vat: true },
      rows: [
        {
          ...{ ...row, units: 1, left: 0, discount: '0', inStock: '0' },
          ...{ sold: '0', unbilled: 0, billed: 1, ...r },
        },
      ],
    } as ReceiptDiscount);
  const long = { rate: '105714.28571428571', net: '132000.00' };
  for (const lang of ['en', 'vi', 'pl'] as const) {
    const billed = await said(back(long), lang);
    t.notOk(/105.?714/.test(billed), `${lang}: none that no bill was for`);
    t.ok(/132.?000/.test(billed), 'the one that was invoiced');
    const never = await said(back({ ...long, unbilled: 1, billed: 0 }), lang);
    t.ok(/105.?714[.,]29(?!\d)/.test(never), 'two decimals more than đồng');
    t.notOk(/132.?000/.test(never), 'and nothing of an invoiced one');
    const both = await said(back({ ...long, unbilled: 1 }), lang);
    t.ok(/105.?714[.,]29(?!\d)/.test(both) && /132.?000/.test(both), 'both');
    t.notOk(/\{\w+\}|receiptDiscount\./.test(billed + never + both), lang);
  }
  t.match(
    await said(back({ ...long, net: '0.012345' })),
    /0\.012345/,
    'a price that somebody typed stays exact'
  );
});

test('issue 379: the page has no stock entry of no units and no value', async (t) => {
  const page = path.resolve(__dirname, '../src/components/DocumentContent.vue');
  const entries = async (rows: [number, string][]) =>
    (
      await renderSfc(page, {
        snapshot: {
          ...{ schemaName: 'PurchaseReceipt', name: 'PREC-SYN-2' },
          stockLedgerEntries: rows.map(([quantity, value]) => ({
            ...{ item: 'Synthetic tea', location: 'Shop', quantity, value },
          })),
        },
        lines: false,
      })
    ).split('Synthetic tea').length - 1;
  const its: [number, string][] = [
    [-2, '-250000.00'],
    [0, '-50000.00'],
  ];
  t.equal(await entries([[0, '0.00'], ...its]), 2, 'only those that say it');
  t.equal(await entries([[0, '0.00']]), 0, 'no list of nothing');
});

test('issue 379: goods that went back at their own price', async (t) => {
  const back = (extra: object, rows: object[]) =>
    ({
      receipt: 'PREC-SYN-1',
      posted: false,
      kind: 'return',
      vat: true,
      ...extra,
      rows: rows.map((r) => ({
        ...{ ...row, units: 2, left: 0, unbilled: 1, billed: 1 },
        ...{ discount: '0', inStock: '0', sold: '0', ...r },
      })),
    } as ReceiptDiscount);
  const each = { rate: '108000.00', net: '108000.00' };
  const average = { ...each, leftAt: 'average' };
  const own = { otherLine: '-36000.00', ownCost: '252000.00' };
  for (const posted of [false, true]) {
    const text = await said(back({ ...own, posted }, [average]));
    t.match(text, posted ? /^This return sent back/ : /^This return sends/);
    t.match(text, /At average cost, each unit (left|leaves) the stock at the/);
    t.match(text, /1 not yet invoiced at .*108,000.*, 1 invoiced at .*108,000/);
    t.match(text, /posts what these goods .* cost, .*252,000.*36,000.* less/);
    t.notOk(/debit note|receipt’s price/.test(text), 'no other reason');
  }
  const plus = { otherLine: '8000.00', ownCost: '80000.00' };
  t.match(await said(back(plus, [average])), /80,000.*8,000.* more\.$/);
  const bare = { otherLine: '20000.00', ownCost: '80000.00' };
  for (const [extra, words] of [
    [{ atAverage: true }, /At average cost, these goods leave the stock at /],
    [{ atAverage: true, posted: true }, /At average cost, these goods left /],
    [{}, /\. These goods leave the stock at /],
    [{ posted: true }, /\. These goods left the stock at /],
  ] as [object, RegExp][]) {
    const its = back({ ...bare, ...extra, ownOut: '100000.00' }, []);
    const text = await said(its);
    t.match(text, words);
    t.match(text, /100,000.*posts what they .* cost, .*80,000.*20,000.* more/);
    t.notOk(/debit note/.test(text), 'no debit note is blamed');
    for (const lang of ['vi', 'pl'] as const)
      t.notOk(/\{\w+\}|receiptDiscount\./.test(await said(its, lang)), lang);
  }
  const mixed = [
    [average, { rate: '100000.00', net: '110000.00' }],
    [{ ...each, leftAt: 'stock' }],
  ];
  for (const rows of mixed)
    t.match(
      await said(back({}, rows)),
      /^This return sends back goods received with PREC-SYN-1\. Synthetic tea/,
      'neither the receipt’s price nor the average for all'
    );
  for (const lang of ['vi', 'pl'] as const) {
    const text = await said(back(own, [average]), lang);
    t.notOk(/\{\w+\}|receiptDiscount\./.test(text), `${lang} is whole`);
  }
  t.end();
});
