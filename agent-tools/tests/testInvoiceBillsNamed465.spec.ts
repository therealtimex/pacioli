/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 465: one VAT invoice on several bills, one of them cancelled after its
 * return was filed. Which bill is for which part isn't in the books, so the
 * notice has one amount for the invoice, as before, and names the bills it
 * comes from. Synthetic companies, amounts in million đồng.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { vatFiledPage } from '../vat/setVatFiled';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { fileSaid as file } from './vatFiled403';

const M = 1e6;
const n = (x: unknown) => Number(x ?? 0) / M;
const NUMBER = { invoiceSeries: '1C26TAA', invoiceNumber: '123' };

/**
 * `+part receipt vat`: enters it, from that goods receipt (made when it isn't
 * there) or typed (`0`); `-part`: cancels it; `file`: files August; `sep less
 * more`: files September with these; `oct`: records October, with a [22] from
 * the books where September has no record. A last `9`: a bill of September.
 */
type Step = [string, (string | number)?, number?, string?];

async function start() {
  const c = (await company(MONTHLY)) as Any;
  for (const month of ['08', '09', '10']) await c.sell(500, `2026-${month}-05`);
  const now = new Map<string, Any>();
  const post = async (type: string, name: string) => {
    const doc = await c.doc(type, name);
    await doc.submit();
    return doc;
  };
  const record = async (period: string, less = 0, more = 0) => {
    const page = (await vatFiledPage(c.fyo, period)) as Any;
    const net = n(page.now.net) - less + more;
    const res = await file(
      c,
      period,
      {
        ...{ '40': net, '43': 0 },
        ...(less || more ? { '38': less, '37': more } : {}),
      },
      page.now.asks22 ? { carriedForwardIn: '0' } : {}
    );
    if (res.status !== 200) throw new Error(JSON.stringify(res.payload));
  };
  const play = async (steps: Step[]) => {
    for (const [step, of = '0', vat = 0, month = '8'] of steps) {
      if (step === 'file') await record('2026-08');
      else if (step === 'sep') await record('2026-09', Number(of), vat);
      else if (step === 'oct') await record('2026-10');
      else if (step.startsWith('-')) await now.get(step.slice(1)).cancel();
      else now.set(step.slice(1), await enter(String(of), vat, month));
    }
  };
  const enter = async (of: string, vat: number, month: string) => {
    const its = {
      ...NUMBER,
      date: `2026-0${month}-10`,
      invoiceDate: '2026-08-10',
      partOfInvoice: true,
      partOfInvoiceTotal: String(900 * M),
    };
    const goods = { item: 'Hàng', quantity: 1, rate: String(vat * 10 * M) };
    if (of !== '0' && !now.has(of)) {
      const receipt = await c.write('create_draft_purchase_receipt', {
        party: 'NCC',
        date: '2026-08-08',
        items: [{ ...goods, location: c.location }],
      });
      now.set(of, await post('PurchaseReceipt', receipt.name));
    }
    const draft =
      of === '0'
        ? await c.write('create_draft_purchase_invoice', {
            party: 'NCC',
            items: [{ ...goods, item: 'Dịch vụ', tax: 'VAT-10-IN' }],
            ...its,
          })
        : await c.write('draft_invoice_from_receipt', {
            receipt: now.get(of).name,
            lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
            ...its,
          });
    const doc = await c.doc('PurchaseInvoice', draft.name);
    await doc.items[0].set('rate', c.fyo.pesa(vat * 10 * M));
    await doc.sync();
    return post('PurchaseInvoice', draft.name);
  };
  const read = async (period: string) => {
    const ret = (await invokeAgentTool(c.fyo, 'get_vat_return', { period }))
      .result as Any;
    const later = ret.issues.find((i: Any) => i.code === 'FILED_LATER');
    const [one] = (later?.periods ?? []) as Any[];
    const say = ((later?.say ?? []) as Any[]).filter((s) => s.names?.invoice);
    return {
      amounts: [n(one?.favour), n(one?.against)],
      say,
      message: String(later?.message ?? ''),
    };
  };
  return { c, now, play, read };
}

/** What a sentence says of its bills: VAT cancelled, and entered. */
const billsIn = (s: Any): [number[], number[]] => {
  const of = (key: string) =>
    Object.entries(s.amounts)
      .filter(([k]) => k.startsWith(`${key}Vat`))
      .map(([, v]) => n(v))
      .sort((a, b) => b - a);
  return [of('gone'), of('now')];
};

type Pair = [number, number];
const [A, FILE, B]: Step[] = [['+a', 'R1', 10], ['file'], ['+b', '0', 6]];
/** Less and more to pay as before, and the bills named; null: none. */
const cases: [string, Step[], Pair, [number[], number[]] | null][] = [
  [
    'the rest late, the goods again for less',
    [A, FILE, B, ['-a'], ['+a', 'R1', 9]],
    [5, 0],
    [[10], [9, 6]],
  ],
  [
    'the same for much less',
    [A, FILE, B, ['-a'], ['+a', 'R1', 2]],
    [0, 2],
    [[10], [6, 2]],
  ],
  [
    'the two make up for each other: nothing',
    [A, FILE, B, ['-a'], ['+a', 'R1', 4]],
    [0, 0],
    null,
  ],
  [
    'both filed, both entered again',
    [A, B, FILE, ['-a'], ['-b'], ['+a', 'R1', 9], ['+b', '0', 8]],
    [1, 0],
    [
      [10, 6],
      [9, 8],
    ],
  ],
  [
    'entered twice since: only the one that stands',
    [A, FILE, B, ['-a'], ['+a', 'R1', 9], ['-a'], ['+a', 'R1', 8]],
    [4, 0],
    [[10], [8, 6]],
  ],
  [
    'both filed, one entered again and one not',
    [A, B, FILE, ['-a'], ['-b'], ['+a', 'R1', 9]],
    [0, 7],
    [[10, 6], [9]],
  ],
  [
    'one bill on two: it isn’t said which it is',
    [A, FILE, ['-a'], ['+a', 'R2', 5], ['+b', 'R3', 4]],
    [0, 1],
    [[10], [5, 4]],
  ],
  // One bill entered again, as always.
  ['only the rest is late', [A, FILE, B], [6, 0], null],
  ['one bill again for less', [A, FILE, ['-a'], ['+a', 'R2', 9]], [0, 1], null],
  [
    'two filed, one of them again: the other was in the return',
    [A, B, FILE, ['-a'], ['+a', 'R1', 9]],
    [0, 1],
    null,
  ],
  ['the rest late, the goods cancelled', [A, FILE, B, ['-a']], [0, 4], null],
];
for (const [what, steps, amounts, bills] of cases)
  test(what, async (t) => {
    const { now, play, read } = await start();
    await play(steps);
    const its = await read('2026-09');
    t.deepEqual(its.amounts, amounts, 'the amounts are as before');
    t.equal(its.say.length, bills ? 1 : 0, 'one sentence, or none');
    const [one] = its.say;
    if (one && bills) {
      t.deepEqual(billsIn(one), bills, 'the VAT of each bill');
      const net = Math.max(...amounts);
      t.equal(n(one.amounts.net), net, 'which come to the amount');
      t.equal(one.names.invoice, '1C26TAA 123', 'of the invoice');
      for (const lang of ['en', 'vi', 'pl']) {
        const keys = [...one.words[lang].matchAll(/\{(\w+)\}/g)];
        t.ok(
          keys.length >= 9 &&
            keys.every(([, k]) => k in one.names || k in one.amounts),
          `${lang}: every bill with its VAT`
        );
      }
      for (const part of ['a', 'b'])
        if (!now.get(part).cancelled || part === 'a')
          t.ok(its.message.includes(now.get(part).name), `it names ${part}`);
      t.notOk(/\{\w+\}/.test(its.message), 'nothing left to fill in');
    }
    await closeAll();
    t.end();
  });

test('beside another paper it says no sum', async (t) => {
  const { c, play, read } = await start();
  await play([A, FILE, B, ['-a'], ['+a', 'R1', 9]]);
  await c.buy([[30, 1, '6422']], '2026-08-12', {
    ...{ invoiceSeries: '1C26TBB', invoiceNumber: '77' },
  });
  const { amounts, say } = await read('2026-09');
  t.deepEqual(amounts, [8, 0], 'both papers are in the amount');
  t.equal(say.length, 1, 'the invoice on two bills is named');
  t.deepEqual(billsIn(say[0]), [[10], [9, 6]], 'with its bills');
  t.notOk(say[0].amounts.net, 'and without a sum');
  await closeAll();
  t.end();
});

test('the bills make up for each other, and another paper is late', async (t) => {
  const { c, play, read } = await start();
  await play([A, FILE, B, ['-a'], ['+a', 'R1', 4]]);
  await c.buy([[30, 1, '6422']], '2026-08-12', {
    ...{ invoiceSeries: '1C26TBB', invoiceNumber: '77' },
  });
  const { amounts, say } = await read('2026-09');
  t.deepEqual(amounts, [3, 0], 'only the other paper is in the amount');
  t.equal(say.length, 0, 'and the bills aren’t named beside it');
  await closeAll();
  t.end();
});

test('without a number nobody knows that it is one invoice', async (t) => {
  const { c, play, read } = await start();
  const buy = (vat: number) => c.buy([[vat * 10, 1, '6422']], '2026-08-12');
  const first = await buy(10);
  await play([FILE]);
  await (await c.doc('PurchaseInvoice', first.name)).cancel();
  await buy(9);
  await buy(6);
  const { amounts, message } = await read('2026-09');
  t.deepEqual(amounts, [5, 0], 'one amount, as before');
  t.notOk(message.includes('you cancelled'), 'and no bills are named');
  await closeAll();
  t.end();
});

test('a part is filed, and another paper makes up the same amount', async (t) => {
  const { c, play, read } = await start();
  await play([A, FILE, B, ['-a'], ['+a', 'R1', 9], ['sep', 3, 0]]);
  await c.buy([[30, 1, '6422']], '2026-08-12', {
    ...{ invoiceSeries: '1C26TBB', invoiceNumber: '77' },
  });
  const { amounts, say } = await read('2026-10');
  t.deepEqual(amounts, [5, 0], '2 of the invoice, and 3 of the other');
  t.equal(say.length, 1, 'the bills are named');
  t.notOk(say[0]?.amounts.net, 'and aren’t said to be the 5');
  await closeAll();
  t.end();
});

test('a later return took its [22] from the books: counted from there, so no bills', async (t) => {
  const again: Step[] = [['+b', 'R2', 6], ['-a'], ['+a', 'R1', 8]];
  const before: [string, Step[], Pair][] = [
    ['the goods again for less', [['-a'], ['+a', 'R1', 9]], [5, 0]],
    ['one more bill', [['+d', 'R3', 5]], [0, 1]],
  ];
  for (const [name, steps, amounts] of before) {
    const { play, read } = await start();
    const gone: Step[] = name === 'one more bill' ? [['-d']] : [];
    await play([A, FILE, ...steps, ['oct'], ...gone, ...again]);
    const its = await read('2026-08');
    t.deepEqual(its.amounts, amounts, `${name}: since October was recorded`);
    t.equal(its.say.length, 0, 'not said to be since August was filed');
    t.notOk(its.message.includes('you cancelled'), 'in no other words');
    await closeAll();
  }
  t.end();
});

test('once a filed return has it, or a part of it', async (t) => {
  const steps: Step[] = [A, FILE, B, ['-a'], ['+a', 'R1', 9]];
  let x = await start();
  await x.play([...steps, ['sep', 5, 0]]);
  let its = await x.read('2026-10');
  t.deepEqual(its.amounts, [0, 0], 'filed with the difference: nothing');
  t.equal(its.say.length, 0, 'and nothing is said');
  await x.play([['-a'], ['+a', 'R1', 8]]);
  its = await x.read('2026-10');
  t.deepEqual(its.amounts, [0, 1], 'then 1 less again');
  t.notOk(
    its.say.some((s) => s.amounts.net),
    'the bills don’t come to that: no sum'
  );
  await closeAll();

  x = await start();
  await x.play([...steps, ['sep', 3, 0]]);
  its = await x.read('2026-10');
  t.deepEqual(its.amounts, [2, 0], 'filed with a part of it: the rest');
  t.equal(its.say.length, 1, 'the bills are named');
  t.notOk(its.say[0]?.amounts.net, 'without a sum');
  await closeAll();
  t.end();
});
