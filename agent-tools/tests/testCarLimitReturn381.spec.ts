/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 381: what the owner's answer about a car over the limit does to [25].
 * Synthetic companies.
 */
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { getVatInvoiceList } from 'reports/vn/vatInvoiceList';
import { AnsweredCar, basisOf, CarLimitValue } from '../carLimitAnswers';
import { overOf } from '../carLimitReturn';
import { formatUnits } from '../decimal';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { assetBills } from '../vatCarBills';
import { Any, closeAll, make } from './vatCompany287';

const M = 1_000_000;
const DATES = { fromDate: '2026-08-01', toDate: '2026-08-31' };
type Where = 'bill' | 'later' | 'both' | 'open';

const company = async () => {
  const c = await make(
    'tt133',
    { vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' } },
    false
  );
  const { fyo } = c;
  const buy = async (
    lines: [price: number, quantity?: number][],
    set: Any = {}
  ) => {
    const doc = fyo.doc.getNewDoc('PurchaseInvoice', {
      party: 'NCC',
      account: c.acc('331'),
      date: dateFromISO('2026-08-05'),
      items: lines.map(([price, quantity = 1]) => ({
        item: 'Dịch vụ',
        quantity,
        rate: fyo.pesa(price * M),
        tax: 'VAT-10-IN',
        account: c.acc('2111'),
      })),
      ...set,
    } as Any) as Any;
    await doc.sync();
    await doc.submit();
    return doc;
  };
  /** A debit note for a part of the first line. */
  const giveBack = async (bill: Any, part: number, date = '2026-08-20') => {
    const note = withReturnReason(await bill.getReturnDoc()) as Any;
    note.date = dateFromISO(date);
    await note.items[0].set('quantity', -part);
    await note.sync();
    await note.submit();
    return note;
  };
  /** As the owner's answer is stored: one car for each price. */
  const answer = async (
    bill: Any,
    cars: (Partial<AnsweredCar> & { price: string })[] | null,
    where: Where = 'bill',
    basisRate: { rate?: string } = {}
  ) => {
    const list = await getVatInvoiceList(fyo, {
      kind: 'purchase',
      ...DATES,
    } as Any);
    const documents = await assetBills(fyo, list, []);
    const full = (cars ?? []).map((car) => ({
      line: bill.items[0].name,
      left: null,
      answer: 'limited' as const,
      ...car,
    }));
    const rate = list.vndFrom?.documents.find(
      (d: Any) => d.referenceName === bill.name
    );
    const over = overOf(
      full,
      documents.find((d) => d.document === bill.name)
    )!;
    const value: CarLimitValue = {
      bill: bill.name,
      period: '2026-08',
      cars: cars && full,
      basis: basisOf(
        bill.name,
        documents,
        rate
          ? { rate: rate.rate, source: rate.source ?? rate.basis, ...basisRate }
          : null
      ),
      amount: formatUnits(over),
      ...placed(over, where),
      filed: false,
      after: [],
    };
    await fyo.doc
      .getNewDoc('FctReturnChoice', {
        choice: 'carLimit',
        year: '2026',
        value: JSON.stringify(value),
        approverId: 'Chủ',
        reason: 'test',
      } as Any)
      .sync();
    return Number(value.amount) / M;
  };
  const read = async (period = '2026-08', input: Any = {}) => {
    const ret = (
      await invokeAgentTool(fyo, 'get_vat_return', { period, ...input })
    ).result as Any;
    const line = (id: string) =>
      Number(ret.indicators.find((x: Any) => x.id === id).value) / M;
    return {
      ret,
      lines: ['23', '24', '25', '36', '40', '41', '43'].map(line),
      codes: ret.issues
        .map((i: Any) => i.code)
        .filter((x: string) => /CAR/.test(x)) as string[],
      issue: (code: string) => ret.issues.find((i: Any) => i.code === code),
    };
  };
  return { ...c, buy, giveBack, answer, read };
};
const placed = (
  over: bigint,
  where: Where
): Pick<CarLimitValue, 'counts' | 'open'> => {
  const part = (line: '25' | '37', period: string, amount: bigint) => ({
    period,
    line,
    amount: formatUnits(amount),
    enteredIn: null,
  });
  const here = (x: bigint) => part('25', '2026-08', x);
  const later = (x: bigint) => part('37', '2026-10', x);
  return {
    counts: {
      bill: [here(over)],
      later: [later(over)],
      both: [here(over / 4n), later(over - over / 4n)],
      open: [],
    }[where],
    open: where === 'open' ? formatUnits(over) : null,
  };
};
const price = (millions: number) => String(millions * M);
const ALL = [2000, 200, 200, -200, 0, 200, 200];

test('issue 381: the amount comes off [25] in the bill’s period', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  const before = await c.read();
  t.deepEqual(before.lines, ALL);
  t.deepEqual(before.codes, ['BILLS_CAR_LIMIT'], 'asked');
  t.notOk('carLimit' in before.ret, 'nothing new without an answer');

  t.equal(await c.answer(bill, [{ price: price(2000) }]), 40);
  const now = await c.read();
  t.deepEqual(now.lines, [2000, 200, 160, -160, 0, 160, 160]);
  t.deepEqual(now.codes, ['CAR_LIMIT_APPLIED'], 'not asked again');
  t.match(now.issue('CAR_LIMIT_APPLIED').message, /Don't enter it in \[37\]/);
  t.deepEqual(now.issue('CAR_LIMIT_APPLIED').documents, [bill.name]);
  const [said] = now.ret.carLimit;
  t.equal(said.bill, bill.name);
  t.equal(Number(said.off25) / M, 40);
  t.notOk(said.askAgain);
  t.equal(said.answeredBy, 'Chủ');
  t.deepEqual(
    now.ret.ledger.inputVat,
    before.ret.ledger.inputVat,
    '[24] ties with the books as before'
  );
  t.deepEqual((await c.read('2026-Q3')).lines, now.lines, 'in the quarter too');
  const later = await c.read('2026-09');
  t.deepEqual(later.codes, ['CAR_LIMIT_IN_22'], 'in a later month, only [22]');
  t.equal(Number(later.ret.carLimit[0].off25), 0);
  t.notOk('carLimit' in (await c.read('2026-07')).ret, 'not in an earlier one');

  await c.answer(bill, null);
  t.deepEqual((await c.read()).ret, before.ret, 'taken back: as before');
});

test('issue 381: which cars the limit takes something from', async (t) => {
  const c = await company();
  const two = await c.buy([[2000, 2]]);
  const one = await c.buy([[1600]]);
  t.equal(
    await c.answer(two, [{ price: price(1500) }, { price: price(2500) }]),
    90,
    'each alone: nothing for the one under the limit'
  );
  t.equal(await c.answer(one, [{ price: price(1600) }]), 0);
  const both = await c.read();
  t.equal(both.lines[1], 560);
  t.equal(both.lines[2], 470);
  t.deepEqual(both.issue('CAR_LIMIT_APPLIED').documents, [two.name]);
  t.equal(both.ret.carLimit.length, 2);

  await c.answer(two, [
    { price: price(2000), answer: 'notSuchCar' },
    { price: price(2000), answer: 'transportTourismHotel' },
  ]);
  const none = await c.read();
  t.equal(none.lines[2], 560, 'all of it can be deducted');
  t.deepEqual(none.codes, [], 'and nothing is asked or said');
});

test('issue 381: a return that is filed stays as it was', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [{ price: price(2000) }], 'later');
  const found = await c.read();
  t.deepEqual(found.lines, ALL);
  t.deepEqual(found.codes, ['CAR_LIMIT_ELSEWHERE']);
  t.match(
    found.issue('CAR_LIMIT_ELSEWHERE').message,
    /return for 2026-10, normally in \[37\]/
  );
  await c.answer(bill, [{ price: price(2000) }], 'open');
  const open = await c.read();
  t.deepEqual(open.lines, ALL);
  t.deepEqual(open.codes, ['CAR_LIMIT_UNDECIDED']);
  t.match(open.issue('CAR_LIMIT_UNDECIDED').message, /ask the accountant/);

  const next = await c.read('2026-09');
  t.deepEqual(next.codes, ['CAR_LIMIT_UNDECIDED'], 'later returns say it too');
  t.equal(next.ret.carLimit[0].here, false);

  await c.answer(bill, [{ price: price(2000) }], 'both');
  const both = await c.read();
  t.deepEqual(both.lines, [2000, 200, 190, -190, 0, 190, 190], 'a part of it');
  t.deepEqual(both.codes, ['CAR_LIMIT_APPLIED', 'CAR_LIMIT_ELSEWHERE']);
  t.equal(Number(both.issue('CAR_LIMIT_ELSEWHERE').amount) / M, 30);
});

test('issue 381: the return whose [37] it belongs in', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  const quiet = (await c.read('2026-10')).ret;
  await c.answer(bill, [{ price: price(2000) }], 'later');
  t.notOk((await c.read('2026-09')).codes.length, 'not in one between');
  const october = await c.read('2026-10');
  t.deepEqual(october.codes, ['CAR_LIMIT_IN_37']);
  const issue = october.issue('CAR_LIMIT_IN_37');
  t.equal(Number(issue.amount) / M, 40);
  t.equal(issue.stated37, null);
  t.match(
    issue.message,
    /isn't stated, so \[40\], \[41\] and \[43\] are without/
  );
  t.deepEqual(october.ret.indicators, quiet.indicators, 'no figure moves');
  const stated = await c.read('2026-10', { adjustmentDown: String(40 * M) });
  t.equal(Number(stated.issue('CAR_LIMIT_IN_37').stated37) / M, 40);
  t.match(stated.issue('CAR_LIMIT_IN_37').message, /Don't add it yourself/);
  t.deepEqual((await c.read('2026-Q4')).codes, ['CAR_LIMIT_IN_37']);

  await bill.cancel();
  t.deepEqual((await c.read('2026-10')).codes, [], 'it ends with its bill');
});

test('issue 381: a debit note in the bill’s own period', async (t) => {
  const c = await company();
  const bill = await c.buy([[2000]]);
  await c.answer(bill, [{ price: price(2000) }]);
  await c.giveBack(bill, 0.15);
  const asked = await c.read();
  t.equal(asked.lines[2], 170, 'the answer no longer counts');
  t.deepEqual(asked.codes, ['BILLS_CAR_LIMIT', 'CAR_LIMIT_ASK_AGAIN']);
  const { lines, message } = asked.issue('CAR_LIMIT_ASK_AGAIN');
  t.deepEqual(
    lines.map((l: Any) => [l.id, Number(l.before) / M, Number(l.now) / M]),
    [['25', 130, 170]],
    'and it says so'
  );
  t.match(message, /answer again before this return is filed/);

  t.equal(
    await c.answer(bill, [{ price: price(2000), left: price(1700) }]),
    10,
    'on what is left of the price'
  );
  const again = await c.read();
  t.equal(again.lines[1], 170);
  t.equal(again.lines[2], 160);
  t.deepEqual(again.codes, ['CAR_LIMIT_APPLIED']);
});

test('issue 381: a bill in another currency', async (t) => {
  const c = await company();
  await c.fyo.doc
    .getNewDoc('Party', {
      name: 'Abroad',
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      currency: 'USD',
    } as Any)
    .sync();
  const bill = await c.buy([[0.08]], {
    party: 'Abroad',
    currency: 'USD',
    exchangeRate: 25_000,
  });
  t.equal(await c.answer(bill, [{ price: price(2000) }]), 40);
  const now = await c.read();
  t.equal(now.lines[2], 160);
  t.deepEqual(now.codes, ['CAR_LIMIT_APPLIED']);
});

test('issue 381: closes', async (t) => {
  await closeAll();
  t.pass('closed');
});
