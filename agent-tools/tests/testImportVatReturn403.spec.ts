/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): VAT on imports on the VAT return, which has no line for
 * it, and the tax templates that put it on what the supplier is owed.
 * Synthetic (shared rule 9).
 */
import test from 'tape';
import { parseUnits } from '../decimal';
import { followImportVat, importVatLines } from '../vat/importVat';
import { dateFromISO } from '../money';
import { Any, closeAll as close, make, PI } from './vatCompany287';

const M = 1e6;
const DEDUCTS = {
  vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  taxFilingFrequency: { stretches: [{ from: '2026-07', months: 1 }] },
};
const DIRECT = {
  vatMethod: { method: 'direct', effectiveFrom: '2026-01-01' },
};
const x = (v: number) => parseUnits(String(v))!;

async function shop(settings: Any = DEDUCTS, type = 'tt133') {
  const c = await make(type, settings, false);
  const entry = async (date: string, ...rows: [string, number][]) => {
    const doc = c.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: dateFromISO(date),
      accounts: rows.map(([a, m]) => ({
        account: c.acc(a),
        [m > 0 ? 'debit' : 'credit']: c.fyo.pesa(Math.abs(m) * M),
      })),
    }) as Any;
    await doc.sync();
    await doc.submit();
    return doc.name as string;
  };
  const sale = async (date: string, vat: number) => {
    const doc = c.fyo.doc.getNewDoc('SalesInvoice', {
      party: 'KH',
      account: c.acc('131'),
      date: dateFromISO(date),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: c.fyo.pesa(vat * 10 * M),
          tax: 'VAT-10-OUT',
          account: c.acc('5113'),
        },
      ],
    }) as Any;
    await doc.sync();
    await doc.submit();
  };
  const vatReturn = (period: string) => c.read('get_vat_return', { period });
  /** The codes on imports, and their figures. */
  const said = async (period: string) => {
    const r = await vatReturn(period);
    return r.issues
      .filter((i: Any) => /IMPORT/.test(i.code))
      .map((i: Any) => [
        i.code,
        ...[i.amount, i.unpaid ?? 0, i.in22 ?? 0].map((v) => Number(v) / M),
      ]);
  };
  /**
   * As a company has it that made a template in an earlier version: the
   * account's number is away while it is made or used.
   */
  const asBefore = async <T>(f: () => Promise<T>): Promise<T> => {
    const name = c.acc('33312');
    const number = async (accountNumber: string) => {
      await c.fyo.db.update('Account', { name, accountNumber });
      c.fyo.doc.removeFromCache('Account', name);
    };
    await number('X1');
    try {
      return await f();
    } finally {
      await number('33312');
    }
  };
  const template = async (name: string, ...rows: Any[]) => {
    await c.fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([a, rate, held]) => ({
          account: c.acc(a),
          rate,
          ...(held ? { payment_account: c.acc(held) } : {}),
        })),
      })
      .sync();
    return name;
  };
  const bill = async (tax: string, more: Any = {}, submit = true) => {
    const doc = c.fyo.doc.getNewDoc(PI, {
      party: 'NCC',
      account: c.acc('331'),
      date: dateFromISO('2026-08-10'),
      items: [
        {
          item: 'Dịch vụ',
          quantity: 1,
          rate: c.fyo.pesa(300 * M),
          tax,
          account: c.acc('6422'),
        },
      ],
      ...more,
    }) as Any;
    await doc.sync();
    if (submit) await doc.submit();
    return doc;
  };
  return { ...c, entry, sale, vatReturn, said, asBefore, template, bill };
}
type Shop = Awaited<ReturnType<typeof shop>>;
const refusal = async (f: () => Promise<unknown>): Promise<Any> => {
  try {
    await f();
    return null;
  } catch (e) {
    return e;
  }
};

test('403: an entry’s lines on 133 and 33312', (t) => {
  const line = (where: string, debit: number, credit: number) => ({
    onInput: where === '133',
    onImports: where === '33312',
    debit: x(debit),
    credit: x(credit),
  });
  for (const [label, lines, want] of [
    [
      'booked',
      [line('133', 33, 0), line('33312', 0, 33)],
      { booked: 33, paid: 0, owed: 0 },
    ],
    [
      'paid',
      [line('33312', 33, 0), line('bank', 0, 33)],
      { booked: 0, paid: 33, owed: 0 },
    ],
    [
      'booked and paid at once',
      [
        line('133', 33, 0),
        line('33312', 0, 33),
        line('33312', 33, 0),
        line('bank', 0, 33),
      ],
      { booked: 33, paid: 33, owed: 0 },
    ],
    [
      'a part into the cost, and the duty beside it',
      [
        line('133', 20, 0),
        line('cost', 43, 0),
        line('33312', 0, 33),
        line('3333', 0, 30),
      ],
      { booked: 20, paid: 0, owed: 13 },
    ],
    [
      'taken back',
      [line('33312', 33, 0), line('133', 0, 33)],
      { booked: -33, paid: 0, owed: 0 },
    ],
    [
      'money back from customs',
      [line('bank', 5, 0), line('33312', 0, 5)],
      { booked: 0, paid: 0, owed: 5 },
    ],
    [
      'a supplier’s VAT',
      [line('133', 10, 0), line('331', 0, 10)],
      { booked: 0, paid: 0, owed: 0 },
    ],
  ] as [string, Any[], Any][])
    t.deepEqual(
      importVatLines(lines),
      {
        booked: x(want.booked),
        paid: x(want.paid),
        owed: x(want.owed),
      },
      label
    );
  t.end();
});

test('403: what customs was paid for, the first booked first', (t) => {
  const move = (kind: string, day: string, amount: number, name = day) =>
    ({ kind, date: `2026-${day}`, name, amount: x(amount) } as Any);
  const run = (...moves: Any[]) => {
    const { deductible, open } = followImportVat(moves);
    return [
      deductible.map((d) => [d.entry, d.date.slice(5), d.amount]),
      open.map((o) => [o.entry, o.amount]),
    ];
  };
  for (const [label, moves, want] of [
    [
      'in two parts, over two months',
      [
        move('booked', '08-10', 33),
        move('paid', '08-20', 20),
        move('paid', '09-03', 13),
      ],
      [
        [
          ['08-10', '08-20', x(20)],
          ['08-10', '09-03', x(13)],
        ],
        [],
      ],
    ],
    [
      'paid before it is booked: from the day it is booked',
      [move('paid', '08-01', 33), move('booked', '08-10', 33)],
      [[['08-10', '08-10', x(33)]], []],
    ],
    [
      'taken back unpaid: nothing to deduct',
      [move('booked', '08-10', 33), move('back', '09-02', 33)],
      [[], []],
    ],
    [
      'money back takes the newest first, and that is owed again',
      [
        move('booked', '08-10', 10),
        move('paid', '08-11', 10),
        move('booked', '09-10', 20),
        move('paid', '09-11', 20),
        move('refund', '10-02', 5),
      ],
      [
        [
          ['08-10', '08-11', x(10)],
          ['09-10', '09-11', x(20)],
          ['09-10', '10-02', -x(5)],
        ],
        [['09-10', x(5)]],
      ],
    ],
    [
      'VAT for a cost is paid in its turn, and is no VAT to deduct',
      [
        move('owed', '08-01', 7),
        move('booked', '08-10', 33),
        move('paid', '08-20', 17),
      ],
      [[['08-10', '08-20', x(10)]], [['08-10', x(23)]]],
    ],
  ] as [string, Any[], Any][])
    t.deepEqual(run(...moves), want, label);
  t.deepEqual(run(), [[], []], 'nothing');
  t.end();
});

test('403: the return says what it leaves out', async (t) => {
  const c = await shop();
  await c.sale('2026-08-05', 50);
  const booked = await c.entry('2026-08-10', ['1331', 33], ['33312', -33]);
  t.deepEqual(
    await c.said('2026-08'),
    [['IMPORT_VAT_NOT_ON_RETURN', 0, 33, 0]],
    'booked, and customs not paid: not to be added yet'
  );
  t.ok(
    /By the books, 33000000.00 of this period’s VAT on imports .* hasn’t been paid to customs yet.* the oldest import first/.test(
      (await c.vatReturn('2026-08')).issues.map((i: Any) => i.message).join(' ')
    ),
    'and it says so'
  );
  await c.entry('2026-08-12', ['33312', 33], ['1121', -33]);
  const r = await c.vatReturn('2026-08');
  const issue = r.issues.find(
    (i: Any) => i.code === 'IMPORT_VAT_NOT_ON_RETURN'
  );
  t.deepEqual(
    [Number(issue.amount) / M, issue.entries, issue.unpaid],
    [33, [booked], undefined],
    'paid'
  );
  t.equal(
    issue.message,
    '33000000.00 of VAT paid at customs (33312) is in the books and not on this return: [24] and [25] are too low by it. [40] is too high by up to 33000000.00. Before you file, have your accountant add it to [24] and [24a], what of it can be deducted to [25], and the value on the customs declaration to [23] and [23a]. You need the slip that shows it was paid. This is the difference between the VAT accounts (1331, 1332) and [24]: don’t look for another.'
  );
  for (const s of issue.say)
    for (const lang of ['en', 'vi', 'pl'])
      t.deepEqual(
        [...s.words[lang].matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort(),
        Object.keys({ ...s.amounts, ...s.names }).sort(),
        `${lang}: every amount is in the sentence`
      );
  t.deepEqual(
    r.indicators
      .filter((i: Any) => ['24', '25', '40'].includes(i.id))
      .map((i: Any) => Number(i.value) / M),
    [0, 0, 50],
    'and its lines are as before'
  );
  // [22] is 0, and by the books August's return didn't have the 33.
  const sep = (await c.vatReturn('2026-09')).issues.filter((i: Any) =>
    /IMPORT/.test(i.code)
  );
  t.deepEqual(
    sep.map((i: Any) => [i.code, i.asks43, i.amount]),
    [['IMPORT_VAT_IN_22', true, undefined]],
    'September asks what was filed'
  );
  await close();
  t.end();
});

test('403: [22] of a later return', async (t) => {
  const of = async (...steps: ((c: Shop) => Promise<unknown>)[]) => {
    const c = await shop();
    for (const step of steps) await step(c);
    const r = (await c.said('2026-09')).map((x: Any) => x[0]);
    const words = (await c.vatReturn('2026-09')).issues.find(
      (i: Any) => i.code === 'IMPORT_VAT_IN_22'
    )?.message as string | undefined;
    await close();
    return [r, words] as const;
  };
  const book = (c: Shop) => c.entry('2026-08-10', ['1331', 33], ['33312', -33]);
  const pay = (day: string) => (c: Shop) =>
    c.entry(day, ['33312', 33], ['1121', -33]);
  let [codes, words] = await of(book, pay('2026-08-12'));
  t.deepEqual(codes, ['IMPORT_VAT_IN_22'], 'nothing sold: all');
  t.ok(
    /Give your agent \[43\] of the return you filed for the period before/.test(
      words!
    ),
    words
  );
  [codes, words] = await of(
    (c) => c.sale('2026-08-05', 20),
    book,
    pay('2026-08-12')
  );
  t.deepEqual(codes, ['IMPORT_VAT_IN_22'], 'a part of it');
  t.ok(
    /^\[22\] has VAT paid at customs[^0-9]*\(33312\)/.test(words!) &&
      !/\d{6,}|\[38\]/.test(words!),
    words
  );
  [codes, words] = await of(book);
  t.deepEqual(codes, ['IMPORT_VAT_IN_22'], 'customs never paid');
  t.ok(/can’t be deducted yet/.test(words!), words);
  t.notOk(/\[38\]/.test(words!), 'so not to be added here');
  [codes] = await of(book, pay('2026-09-03'));
  t.deepEqual(
    codes,
    ['IMPORT_VAT_NOT_ON_RETURN', 'IMPORT_VAT_IN_22'],
    'paid in September: [22] can have it already'
  );
  [codes] = await of(book, (c) =>
    c.entry('2026-09-03', ['33312', 33], ['1331', -33])
  );
  t.deepEqual(codes, [], 'taken back: nothing in [22], nothing to say');
  const back = (m: number) => (c: Shop) =>
    c.entry('2026-09-03', ['33312', m], ['1331', -m]);
  [codes, words] = await of(book, back(10));
  t.deepEqual(codes, ['IMPORT_VAT_IN_22'], 'a part of it');
  t.notOk(/\[38\]/.test(words!), 'customs isn’t paid for the rest');
  [codes] = await of(
    (c) => c.sale('2026-07-05', 50),
    (c) => c.entry('2026-07-10', ['1331', 33], ['33312', -33]),
    (c) => c.entry('2026-07-11', ['33312', 33], ['1121', -33]),
    (c) => c.entry('2026-08-15', ['33311', 17], ['1121', -17]),
    (c) => c.entry('2026-08-16', ['1331', 10], ['33312', -10]),
    (c) => c.entry('2026-08-17', ['33312', 10], ['1121', -10])
  );
  t.deepEqual(
    codes,
    ['IMPORT_VAT_IN_22'],
    'only since the books last had no credit'
  );
  t.end();
});

test('403: [22] when import VAT is taken back', async (t) => {
  for (const [label, booked, back, want] of [
    ['10 of 33', 0, 10, 23],
    ['less than the month books', 12, 10, 23],
    ['more than the month books', 12, 20, 13],
  ] as [string, number, number, number][]) {
    const c = await shop();
    await c.entry('2026-08-10', ['1331', 33], ['33312', -33]);
    if (booked)
      await c.entry('2026-09-02', ['1331', booked], ['33312', -booked]);
    await c.entry('2026-09-03', ['33312', back], ['1331', -back]);
    const r = await c.vatReturn('2026-09');
    const i22 = r.indicators.find((i: Any) => i.id === '22');
    t.equal(Number(i22.value) / M, want, label);
  }
  await close();
  t.end();
});

test('403: taken back after months that were paid as shown', async (t) => {
  for (const customsPaid of [true, false])
    for (const [back, more, i22, i40] of [
      [33, 0, 0, 70],
      [10, 0, 3, 67],
      // A new import in the month isn't in [22], and covers nothing there.
      [33, 40, 0, 70],
    ]) {
      const c = await shop();
      for (const [date, vat] of [
        ['2026-08-05', 50],
        ['2026-09-05', 60],
        ['2026-10-05', 20],
        ['2026-11-05', 70],
      ] as [string, number][])
        await c.sale(date, vat);
      await c.entry('2026-08-10', ['1331', 33], ['33312', -33]);
      if (more) await c.entry('2026-11-10', ['1331', more], ['33312', -more]);
      if (customsPaid) {
        await c.entry('2026-08-11', ['33312', 33], ['1121', -33]);
        if (more) await c.entry('2026-11-11', ['33312', more], ['1121', -more]);
      }
      await c.entry('2026-09-18', ['33311', 50], ['1121', -50]);
      await c.entry('2026-10-18', ['33311', 60], ['1121', -60]);
      await c.entry('2026-11-03', ['33312', back], ['1331', -back]);
      const r = await c.vatReturn('2026-11');
      t.deepEqual(
        ['22', '40'].map(
          (id) => Number(r.indicators.find((i: Any) => i.id === id).value) / M
        ),
        [i22, i40],
        `${back} back, ${more} new, customs ${
          customsPaid ? 'paid' : 'not paid'
        }`
      );
      const off = r.issues.find(
        (x: Any) => x.code === 'VAT_OFF_1331_IN_PERIOD'
      );
      t.equal(Number(off.beyond22), 0, 'no refund beyond [22]');
    }
  await close();
  t.end();
});

test('403: taken back, and booked before July or in the opening', async (t) => {
  for (const opening of [false, true]) {
    const c = await shop();
    if (opening) {
      const doc = c.fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Opening Entry',
        date: dateFromISO('2026-06-30'),
        accounts: [
          { account: c.acc('1331'), debit: c.fyo.pesa(33 * M) },
          { account: c.acc('4111'), credit: c.fyo.pesa(33 * M) },
        ],
      }) as Any;
      await doc.sync();
      await doc.submit();
    } else await c.entry('2026-05-10', ['1331', 33], ['33312', -33]);
    await c.entry('2026-10-06', ['1331', 40], ['1121', -40]);
    await c.entry('2026-11-03', ['33312', 33], ['1331', -33]);
    const r = await c.vatReturn('2026-11');
    const i22 = r.indicators.find((i: Any) => i.id === '22');
    t.equal(Number(i22.value) / M, 40, opening ? 'opening' : 'in May');
  }
  await close();
  t.end();
});

test('403: a template that puts import VAT on the supplier', async (t) => {
  for (const type of ['tt133', 'tt99']) {
    const c = await shop(DEDUCTS, type);
    const made = (name: string, details: Any[]) =>
      refusal(() => c.write('create_tax_template', { name, details }));
    for (const [name, details] of [
      ['one row', [{ account: '33312', rate: '10' }]],
      ['8.5', [{ account: '33312', rate: '8.5' }]],
      [
        'two above zero',
        [
          { account: '1331', rate: '10' },
          { account: '33312', rate: '10' },
        ],
      ],
      [
        'held first',
        [{ account: '3388', rate: '10', paymentAccount: '33312' }],
      ],
    ] as [string, Any[]][]) {
      const e = await made(`T ${name}`, details);
      t.deepEqual(
        [
          e?.code,
          e?.details?.reason ?? e?.details?.coreCode,
          e?.details?.field,
        ],
        ['VALIDATION_ERROR', 'IMPORT_VAT_ON_SUPPLIER', 'details'],
        `${type}, ${name}: refused`
      );
      t.ok(/debit 1331 .*credit 33312/.test(e?.message), 'with the way out');
    }
    t.equal(await made('T duty', [{ account: '3333', rate: '10' }]), null);
    t.equal(await made('T zero', [{ account: '33312', rate: '0' }]), null);
    // Rows that cancel are on no supplier's debt: a Frappe Books file's.
    for (const rate of [10, 8.5])
      t.equal(
        await refusal(() =>
          c.template(`T off ${rate}`, ['1331', rate], ['33312', -rate])
        ),
        null,
        `${type}: ${rate} and -${rate} cancel`
      );
    for (const rate of [5, 9.6])
      t.ok(
        await refusal(() =>
          c.template(`T half ${rate}`, ['1331', rate], ['33312', -9.7])
        ),
        `${rate} of 9.7 doesn’t`
      );
    const change = await refusal(() =>
      c.write('update_tax_template', {
        template: 'T duty',
        details: [{ account: '33312', rate: '10' }],
      })
    );
    t.equal(change?.code, 'VALIDATION_ERROR', `${type}: nor by a change`);
    const duty = (await c.fyo.doc.getDoc('Tax', 'T duty')) as Any;
    t.equal(duty.details[0].account, c.acc('3333'), 'which left no trace');
    duty.details[0].account = c.acc('33312');
    t.ok(await refusal(() => duty.sync()), 'nor by a page or an import');
    const again = (await c.fyo.doc.getDoc('Tax', 'T duty')) as Any;
    t.equal(again.details[0].account, c.acc('3333'), 'and no trace either');
  }
  await close();
  t.end();
});

test('403: such a bill pays customs nothing', async (t) => {
  const c = await shop();
  await c.entry('2026-08-08', ['1331', 30], ['33312', -30]);
  await c.asBefore(() => c.template('Old', ['33312', 10]));
  await c.asBefore(() => c.bill('Old'));
  t.deepEqual(
    (await c.said('2026-08')).find(
      (x: Any) => x[0] === 'IMPORT_VAT_NOT_ON_RETURN'
    ),
    ['IMPORT_VAT_NOT_ON_RETURN', 0, 30, 0],
    'its 30 on 33312 is owed to the supplier'
  );
  await close();
  t.end();
});

test('403: a template from before, and its bills', async (t) => {
  const c = await shop();
  await c.asBefore(() => c.template('Old', ['33312', 10]));
  const [posted, other, paid, waiting] = [
    await c.asBefore(() => c.bill('Old')),
    await c.asBefore(() => c.bill('Old')),
    await c.asBefore(() => c.bill('Old')),
    await c.asBefore(() => c.bill('Old', {}, false)),
  ];
  for (const [label, f] of [
    ['a new bill', () => c.bill('Old')],
    ['a bill that waited', () => waiting.submit()],
    [
      'the agent’s draft',
      () => c.bill('Old', {}, false).then((d) => d.submit()),
    ],
  ] as [string, () => Promise<unknown>][]) {
    const e = await refusal(f);
    t.ok(/33312.*paid to customs/.test(e?.message), `${label}: refused`);
  }
  const drafted = await refusal(() =>
    c.write('create_draft_purchase_invoice', {
      party: 'NCC',
      date: '2026-08-14',
      items: [{ item: 'Dịch vụ', quantity: 1, rate: '1000000', tax: 'Old' }],
    })
  );
  t.ok(
    JSON.stringify(drafted?.details).includes('IMPORT_VAT_ON_SUPPLIER'),
    `the tool: ${JSON.stringify(drafted?.details)}`
  );
  const named = (await c.vatReturn('2026-08')).issues.find(
    (i: Any) => i.code === 'IMPORT_VAT_ON_SUPPLIER'
  );
  t.deepEqual(
    [...named.documents].sort(),
    [posted.name, other.name, paid.name].sort(),
    'the return names the posted ones'
  );
  const correct = (named.say as Any[])
    .map((x) => x.words)
    .find((w: Any) => /^Have any goods/.test(w.en));
  for (const [lang, asked] of [
    [
      'en',
      /sold or used since it was posted\? If so, ask your accountant before cancelling it\. .*cancel it and enter it again/,
    ],
    [
      'vi',
      /đã bán hoặc sử dụng.* Nếu có, hãy hỏi kế toán trước khi hủy hóa đơn\. .*hãy hủy và nhập lại/,
    ],
    [
      'pl',
      /sprzedano lub zużyto.* Jeśli tak, przed jej anulowaniem zapytaj księgowego\. .*anuluj ją/,
    ],
  ] as [string, RegExp][])
    t.match(correct?.[lang] ?? '', asked, `${lang}: asked first (issue 483)`);
  // Still to be put right, and paid, as they were posted.
  await other.cancel();
  t.ok(other.cancelled, 'cancelled');
  const note = await posted.getReturnDoc();
  note.date = dateFromISO('2026-08-20');
  await note.set('returnReason', 'sent back');
  await note.sync();
  await note.submit();
  t.equal(note.grandTotal.float, -330 * M, 'a debit note mirrors it');
  await refusal(() =>
    c.write('update_tax_template', {
      template: 'Old',
      details: [{ account: '33312', rate: '8' }],
    })
  );
  const pay = c.fyo.doc.getNewDoc('Payment', {
    party: 'NCC',
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    date: dateFromISO('2026-08-21'),
    account: c.acc('1111'),
    paymentAccount: c.acc('331'),
    amount: c.fyo.pesa(330 * M),
    referenceId: 'R1',
    for: [
      {
        referenceType: PI,
        referenceName: paid.name,
        amount: c.fyo.pesa(330 * M),
      },
    ],
  }) as Any;
  await pay.sync();
  await pay.submit();
  await paid.load();
  t.equal(paid.outstandingAmount.float, 0, 'paid after a refused change');
  t.equal((await c.balances('33312'))['33312'], 30 * M, 'and posted as then');
  await close();
  t.end();
});

test('403: the note on an entry', async (t) => {
  const draft = async (c: Shop, lines: Any[]) =>
    (
      await c.write('create_draft_journal_entry', {
        date: '2026-08-10',
        referenceNumber: 'TK-1',
        userRemark: 'customs declaration',
        lines,
      })
    ).vatNotOnReturn;
  const lines = [
    { account: '1331', debit: '33000000' },
    { account: '33312', credit: '33000000' },
  ];
  const c = await shop();
  const note = await draft(c, lines);
  t.deepEqual([note?.kind, Number(note?.amount)], ['import', 33 * M]);
  t.ok(
    /that is right.*\[24\] and \[24a\], and what of it can be deducted to \[25\]/s.test(
      note?.message
    )
  );
  t.notOk(
    await draft(c, [
      { account: '33312', debit: '33000000' },
      { account: '1121', credit: '33000000' },
    ]),
    'none on the payment to customs'
  );
  const d = await shop(DIRECT);
  t.notOk(await draft(d, lines), 'nor where VAT can’t be deducted');
  await close();
  t.end();
});
