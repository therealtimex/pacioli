/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 253, step 1: which supplier's bills take no discount on the whole
 * bill, and what is said when one that has it is cancelled. Synthetic (shared
 * rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { documentHash } from '../approvals';
import { C, company, refusal, TEN, typed } from './billDiscount253';
import { Any, closeAll, PI } from './vatCompany287';
import { VAT } from './vatGoods287';

const LINES = [{ item: 'Dịch vụ', quantity: 1, rate: '1000000', tax: VAT }];
const OFF = { discountPercent: '10' };
const bills = (c: { fyo: C['fyo'] }) => c.fyo.db.count(PI);
const goesOf = async (c: C, name: string) =>
  (
    await c.write('request_approval', {
      schemaName: PI,
      name,
      action: 'cancel',
    })
  ).approval.discountGoes;

test('a foreign contractor’s bill: marked, or on the owner’s list', async (t) => {
  const c = await company();
  const words =
    "is a foreign contractor, and a contractor's bill takes no discount through the tools yet: enter each line at its price after the discount";
  const plain = await typed(c, LINES);
  const mark = (foreignContractor: boolean) =>
    c.write('set_party_foreign_contractor', {
      party: 'NCC',
      foreignContractor,
    });
  await mark(true);
  const n = await bills(c);
  for (const discount of [OFF, { discountAmount: '1000' }]) {
    const no = await refusal(() => typed(c, LINES, discount));
    t.equal(no?.code, 'DISCOUNT_CONTRACTOR_BILL');
    t.ok(no?.message.includes(`NCC ${words}`), no?.message);
  }
  const hash = plain.contentHash;
  const changed = await refusal(() => c.changed(plain.name, '2026-12-08', OFF));
  t.equal(changed?.code, 'DISCOUNT_CONTRACTOR_BILL', 'nor when it is changed');
  const now = await c.doc(PI, plain.name);
  t.equal(documentHash(now), hash);
  t.equal(await bills(c), n, 'nothing saved');
  t.ok(await typed(c, LINES), 'without a discount as before');

  await mark(false);
  t.ok((await typed(c, LINES, OFF)).discount, 'not one any more');
  await c.fyo.doc
    .getNewDoc('FctReturnChoice', {
      choice: 'fctContractors',
      year: '2026',
      value: '["NCC"]',
      approverId: 'Chủ',
      reason: 'test',
      actionId: 'x',
    })
    .sync();
  const listed = await refusal(() => typed(c, LINES, OFF));
  t.equal(listed?.code, 'DISCOUNT_CONTRACTOR_BILL', 'on the list');
});

const DOC = (name: string) => ({ schemaName: PI, name });

test('the other refusals are a sale’s own', async (t) => {
  const c = await company();
  const codes: Any[] = [];
  for (const d of [
    { discountAmount: '1000', discountPercent: '5' },
    { discountAmount: '1000.5' },
    { discountAmount: '1000000' },
    { discountPercent: '100' },
    { discountAmount: '1000', discountAfterTax: true },
  ])
    codes.push((await refusal(() => typed(c, LINES, d)))?.code);
  t.deepEqual(codes, [
    'DISCOUNT_BOTH_GIVEN',
    'DISCOUNT_TOO_PRECISE',
    'DISCOUNT_TOO_LARGE',
    'DISCOUNT_TOO_LARGE',
    'DISCOUNT_AFTER_TAX_NOT_HERE',
  ]);
  await (c.fyo.singles.AccountingSettings as Doc).setAndSync({
    enableDiscounting: false,
  });
  t.equal((await refusal(() => typed(c, LINES, OFF)))?.code, 'DISCOUNTING_OFF');
  t.equal(await bills(c), 0, 'nothing saved');
});

test('changed without its discount: gone, and the approval asked is stale', async (t) => {
  const c = await company();
  const plain = await typed(c, LINES);
  const d = await c.changed(plain.name, '2026-12-08', OFF);
  await c.write('request_approval', DOC(d.name));
  const now = await c.changed(plain.name, '2026-12-08', {});
  t.notOk(now.discount);
  t.equal(now.contentHash, plain.contentHash, 'as one never discounted');
  t.equal(now.approvalsInvalidated.length, 1);
});

test('cancelled and entered again with its discount: the same books', async (t) => {
  const c = await company();
  const item = await c.item();
  const receipt = await c.receive(TEN(item), '2026-12-01');
  const never = await c.books();
  const first = await c.billOf(receipt, '2026-12-08', OFF);
  await c.post(PI, first.name);
  const books = await c.books();
  t.notOk(await goesOf(c, first.name), 'no discount is lost');
  await (await c.doc(PI, first.name)).cancel();
  t.deepEqual(await c.books(), never);
  const again = await c.billOf(receipt, '2026-12-08', OFF);
  await c.post(PI, again.name);
  t.deepEqual(await c.books(), books);

  await c.write('set_party_foreign_contractor', {
    party: 'NCC',
    foreignContractor: true,
  });
  t.ok(
    (await goesOf(c, again.name))?.note.includes("can't enter that discount"),
    'a contractor’s can’t be entered again'
  );
});

test('close', closeAll);
