/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 384: the last return makes up for an earlier one that went by changed
 * lines, and its approval says so: which return, by how much, and what this
 * one gives back instead of. At the till: testTillReturnWaits384. Synthetic.
 */
import test from 'tape';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { returnNote } from '../returnNote';
import { Case, changed, nobodyCan, price, shop } from './linesShop384';
import { closeAll } from './vatCompany287';

const OUT10 = 'VAT-10-OUT';
/** A price by hand, which the old version set back to the item's 100,000. */
const BY_HAND: Case = {
  name: 'a price by hand',
  rows: [{ rate: 90000, tax: OUT10 }],
  change: () => Promise.resolve(),
};

test('which return was wrong, by how much, and what this one makes up', async (t) => {
  const s = await shop();
  const c = await changed(s, BY_HAND, true);
  t.equal(await c.putBack(), null);
  const [wrong] = c.notes;
  const { name } = c.invoice;
  const rest = await s.note(c.invoice);
  t.equal(rest.grandTotal!.float, -187000, '297,000 less 110,000');
  const said = await returnNote(rest);
  t.equal(said!.kind, 'sums', 'a plain note: the amount is right');
  t.deepEqual(said!.returns, [wrong], 'to open it');
  t.deepEqual(said!.words, {
    en: `An earlier version of Pacioli had changed the lines of ${name!}, so ${wrong} gave back 11,000 too much (110,000 instead of 99,000). This return makes up for it: it gives back 187,000 instead of 198,000. All returns together come to the 297,000 that was charged.`,
    vi: `Một phiên bản Pacioli trước đây đã thay đổi các dòng của ${name!}, nên ${wrong} đã hoàn thừa 11.000 (110.000 thay vì 99.000). Phiếu này bù lại phần đó: hoàn 187.000 thay vì 198.000. Tính chung tất cả các phiếu trả, số tiền hoàn đúng bằng 297.000 đã tính.`,
    pl: `Wcześniejsza wersja Pacioli zmieniła pozycje ${name!}, więc w ${wrong} oddano o 11\u00a0000 za dużo (110\u00a0000 zamiast 99\u00a0000). Ten zwrot to wyrównuje: oddaje 187\u00a0000 zamiast 198\u00a0000. Wszystkie zwroty razem dają 297\u00a0000, czyli tyle, ile naliczono.`,
  });
  const { approval } = await s.write('request_approval', {
    schemaName: 'SalesInvoice',
    name: rest.name,
  });
  const read = await s.read('get_approval', { id: approval.id });
  t.deepEqual(read.returnNote?.words, said!.words, 'on its approval');
});

test('too little, two of them, and a right one between', async (t) => {
  const s = await shop();
  const c = await changed(
    s,
    { name: 'a price', rows: [{}, { rate: 100000 }], change: price },
    true
  );
  t.equal(await c.putBack(), null);
  await c.giveBack(1);
  const [wrong, right] = c.notes;
  const { en } = (await returnNote(await s.note(c.invoice)))!.words;
  t.ok(
    en.includes(`${wrong} gave back 45,000 too little (155,000 instead of`),
    en
  );
  t.notOk(en.includes(right), 'the right one isn’t named');

  const two = await changed(
    s,
    { name: 'a price', rows: [{}], change: price },
    true
  );
  await nobodyCan(async () => {
    const note = await s.note(two.invoice, 1);
    await s.post('SalesInvoice', note.name!);
    two.notes.push(note.name!);
  });
  t.equal(await two.putBack(), null);
  const both = (await returnNote(await s.note(two.invoice)))!.words.en;
  for (const note of two.notes)
    t.ok(both.includes(`${note} gave back 45,000 too little`), both);
  t.match(both, /gives back 190,000 instead of 100,000/);
});

test('one made then that was right: of the line nobody changed', async (t) => {
  const s = await shop();
  for (const wrong of [false, true]) {
    const c = await changed(
      s,
      { name: 'a price', rows: [{}, { rate: 100000 }], change: price },
      false
    );
    const [first, second] = c.invoice.items!;
    const back = (item: string) =>
      nobodyCan(async () => {
        const { name } = await s.write('create_draft_credit_note', {
          invoiceType: 'SalesInvoice',
          invoice: c.invoice.name,
          date: '2026-12-08',
          returnReason: 'Khách trả',
          lines: [{ item, quantity: 1 }],
        });
        await s.post('SalesInvoice', name);
        return name as string;
      });
    const right = await back(second.item!);
    const other = wrong ? await back(first.item!) : null;
    t.equal(await c.putBack(), null);
    const said = await returnNote(await s.note(c.invoice));
    if (other) {
      t.deepEqual(said!.returns, [other], 'only the wrong one');
      t.notOk(said!.words.en.includes(right), said!.words.en);
    } else t.equal(said, null, 'nothing to make up for');
  }
});

test('where nobody can put the lines back', async (t) => {
  const s = await shop();
  const kept = await changed(s, BY_HAND, true);
  const rest = await nobodyCan(() => s.note(kept.invoice));
  const said = await nobodyCan(() => returnNote(rest));
  t.match(said!.words.en, /gave back 11,000 too much.*187,000 instead of/);
});

test('an amount off the whole: what each was due isn’t known', async (t) => {
  const s = await shop();
  const c = await changed(
    s,
    {
      name: 'an amount',
      rows: [{ tax: OUT10, rate: 100000 }],
      head: { setDiscountAmount: true, discountAmount: '30000' },
      change: price,
    },
    true
  );
  t.equal(await c.putBack(), null);
  const { en } = (await returnNote(await s.note(c.invoice)))!.words;
  t.ok(
    en.includes(`so ${c.notes[0]} can have given back a wrong amount.`) &&
      !/instead of|too (much|little)/.test(en),
    en
  );
});

test('beside one that gave back less on purpose, the last one is refused', async (t) => {
  // So the note never names figures that don't add up.
  const s = await shop();
  const c = await changed(s, BY_HAND, true);
  t.equal(await c.putBack(), null);
  const less = await s.note(c.invoice, 1);
  const [item] = less.items!;
  await item.set('setItemDiscountAmount', true);
  await item.set('itemDiscountAmount', s.fyo.pesa(20000));
  await less.sync();
  await s.post('SalesInvoice', less.name!);
  t.equal(less.grandTotal!.float, -77000, '99,000 less 22,000');
  try {
    await s.note(c.invoice);
    t.fail('not refused');
  } catch (e) {
    t.match((e as Error).message, /this return can't make up for it/);
  }
});

test('nothing to say without a wrong one', async (t) => {
  const s = await shop();
  const c = await changed(s, BY_HAND, false);
  t.equal(await c.putBack(), null);
  t.equal(await returnNote(await s.note(c.invoice)), null, 'all at once');
  await c.giveBack(1);
  t.equal(await returnNote(await s.note(c.invoice)), null, 'after a right one');

  const wrong = await changed(s, BY_HAND, true);
  t.equal(await wrong.putBack(), null);
  const part: Invoice = await s.note(wrong.invoice, 1);
  t.equal(await returnNote(part), null, 'a part doesn’t make up for it');
});

test('close', closeAll);
