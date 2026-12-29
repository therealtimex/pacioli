/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 451: Month end names customers' returns that an earlier version posted
 * the wrong way round, with the amount, for as long as the stock account is
 * above the goods by exactly that. Two ways put it right; after either it is
 * silent. Synthetic (shared rule 9), in thousands.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import test from 'tape';
import { setPeriodLock } from 'models/closing/periodLock';
import { StockTransfer } from 'models/inventory/StockTransfer';
import { customerReturnsWrongWay } from 'models/inventory/customerReturnsWrongWay';
import { LedgerPosting } from 'models/Transactional/LedgerPosting';
import { invokeAgentTool } from '../invoke';
import { exemptBooksRule } from 'tests/booksSound';
import { closeAll } from './vatCompany287';
import { day, goods } from './vatGoods287';

type Any = any;
const on = (n: number) => `2026-08-${String(n).padStart(2, '0')}`;

/** As v0.4.85 and earlier posted it: both rows above zero, on their sides. */
async function asBefore<T>(run: () => Promise<T>): Promise<T> {
  const now = LedgerPosting.prototype.moveNegativesToOtherSide;
  LedgerPosting.prototype.moveNegativesToOtherSide = async function () {
    if (!(this.refDoc instanceof StockTransfer) || !this.refDoc.isSales)
      return now.call(this);
    for (const e of this.entries) {
      if (e.debit!.isNegative()) await e.set('debit', e.debit!.neg());
      if (e.credit!.isNegative()) await e.set('credit', e.credit!.neg());
    }
  };
  try {
    return await run();
  } finally {
    LedgerPosting.prototype.moveNegativesToOtherSide = now;
  }
}

/** `staysWrong`: the case ends with stock and account apart, on purpose. */
async function shop(staysWrong = false) {
  const g = await goods('MovingAverage', 'tt133');
  if (staysWrong)
    exemptBooksRule(g.fyo, 'R5', 'issue 451: left as an older version did');
  /** One item: 6 sold, the dear ones sent back, the sale below zero. */
  const trade = async () => {
    const item = await g.item();
    const line = (quantity: number, rate: number) => ({
      item,
      quantity,
      rate: rate * 1000,
    });
    const dear = await g.receive([line(2, 500), line(9, 0)], on(1));
    await g.receive([line(2, 30), line(1, 125)], on(2));
    const sale = await g.ship(item, on(3), 6);
    await g.sendBack(dear, item, on(4), 2, 500000);
    const back = async (quantity: number, date = on(5)) =>
      (await g.post(
        'Shipment',
        { party: 'KH', date: day(date), returnAgainst: sale.name },
        [{ item, location: g.location, quantity: -quantity, rate: 150000 }]
      )) as Any;
    return { item, back, sale: sale.name as string };
  };
  const entry = async (
    debit: string,
    credit: string,
    amount: number,
    date = on(20)
  ) => {
    const doc = g.fyo.doc.getNewDoc('JournalEntry', {
      date: day(date),
      entryType: 'Journal Entry',
    }) as Any;
    await doc.append('accounts', { account: g.acc(debit), debit: amount });
    await doc.append('accounts', { account: g.acc(credit), credit: amount });
    await doc.sync();
    await doc.submit();
  };
  const said = async (toDate = on(31)) => {
    const check = (
      await invokeAgentTool(g.fyo, 'get_period_close_check', {
        fromDate: on(1),
        toDate,
      })
    ).result as Any;
    return check.returnsWrongWay as
      | { lines: { en: string }[]; words: { en: string } }
      | undefined;
  };
  return { g, trade, entry, said };
}

test('named with its amount; the accountant’s entry ends it', async (t) => {
  const s = await shop();
  const a = await s.trade();
  const back = await asBefore(() => a.back(6));
  const seen = await s.said();
  t.equal(seen?.lines.length, 1);
  t.ok(seen?.lines[0].en.startsWith(`${back.name}: ${a.item}, `));
  t.match(seen!.lines[0].en, /75[.,]196/, 'twice the amount on the return');
  t.match(seen!.words.en, /not both/);
  t.notOk(/There are several|\{/.test(seen!.words.en), 'there is one');
  t.equal(await s.said(on(4)), undefined, 'not in a period before it');
  await s.g.ship(a.item, on(6), 12);
  t.match((await s.said())!.lines[0].en, /75[.,]196/, 'all sold: it stays');
  await s.entry('632', '1561', 75196);
  t.equal(await s.said(), undefined, 'silent after the entry');
  t.end();
});

test('cancelled and entered again: silent', async (t) => {
  const s = await shop();
  const a = await s.trade();
  const back = await asBefore(() => a.back(1));
  t.match((await s.said())!.lines[0].en, /12[.,]53/, '1 of 6 came back');
  await back.cancel();
  t.equal(await s.said(), undefined, 'cancelled');
  await a.back(1);
  t.equal(await s.said(), undefined, 'entered again: posted the right way');
  t.end();
});

test('two of them: both, until one is corrected', async (t) => {
  const s = await shop(true);
  const [a, b] = [await s.trade(), await s.trade()];
  await asBefore(() => a.back(6));
  await asBefore(() => b.back(1));
  const two = (await s.said())!;
  t.equal(two.lines.length, 2);
  t.match(two.lines[0].en, /75[.,]196/);
  t.match(two.lines[1].en, /12[.,]53/);
  t.match(two.words.en, /There are several/);
  await s.entry('632', '1561', 75196);
  const rest = (await s.said())!;
  t.equal(rest.lines.length, 2, 'it can’t tell which one is corrected');
  t.notOk(/\d{2}[.,]\d{3}/.test(rest.lines[0].en), 'so there is no amount');
  t.match(rest.words.en, /Cancel nothing/);
  t.end();
});

test('corrected in a later month: the earlier month is silent too', async (t) => {
  const s = await shop();
  const [a, b] = [await s.trade(), await s.trade()];
  await asBefore(() => a.back(6));
  t.match((await s.said())!.lines[0].en, /75[.,]196/);
  await asBefore(() => b.back(1, '2026-09-03'));
  t.match((await s.said())!.lines[0].en, /75[.,]196/, 'a later one: August’s');
  t.equal((await s.said())!.lines.length, 1);
  t.equal((await s.said('2026-09-30'))!.lines.length, 2, 'September: both');
  await s.entry('632', '1561', 75196, '2026-09-10');
  t.notOk(/75[.,]196/.test((await s.said())!.lines[0].en), 'not asked again');
  await s.entry('632', '1561', 12532, '2026-09-11');
  t.equal(await s.said(), undefined, 'August');
  t.equal(await s.said('2026-09-30'), undefined, 'September');
  t.end();
});

test('its month is closed: only the entry is left', async (t) => {
  const s = await shop();
  const a = await s.trade();
  const back = await asBefore(() => a.back(6));
  await setPeriodLock(s.g.fyo, {
    lockDate: on(31),
    approverId: 'owner',
    approverKind: 'human',
    reason: 'a test',
  });
  const refused = await back.cancel().then(
    () => '',
    (e: Error) => e.message
  );
  t.ok(refused, `refused: ${refused}`);
  t.match((await s.said())!.lines[0].en, /75[.,]196/, 'nothing has changed');
  await s.entry('632', '1561', 75196, '2026-09-02');
  t.equal(await s.said(), undefined, 'the entry in the next month ends it');
  t.end();
});

test('a return for a credit note: entered again for the same one', async (t) => {
  const s = await shop();
  const { fyo, write } = s.g;
  const a = await s.trade();
  const submit = async (schemaName: string, name: string) => {
    const doc = (await fyo.doc.getDoc(schemaName, name)) as Any;
    await doc.submit();
    return doc;
  };
  const bill = await write('draft_invoice_from_shipment', {
    shipment: a.sale,
    date: on(3),
  });
  const invoice = (bill.draft ?? bill).name as string;
  await submit('SalesInvoice', invoice);
  const note = await write('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice,
    date: on(5),
    returnReason: 'made up',
  });
  await submit('SalesInvoice', note.name);
  const back = async () => {
    const { drafts } = await write('draft_stock_return_for_note', {
      invoiceType: 'SalesInvoice',
      note: note.name,
      date: on(5),
    });
    return submit('Shipment', drafts[0].name);
  };
  const first = await asBefore(back);
  t.match((await s.said())!.lines[0].en, /75[.,]196/);
  await first.cancel();
  const again = await back();
  t.notEqual(again.name, first.name);
  t.equal(await s.said(), undefined, 'right, and for the same credit note');
  t.end();
});

test('apart for another reason too: named without an amount', async (t) => {
  const s = await shop(true);
  const a = await s.trade();
  await asBefore(() => a.back(6));
  await s.entry('1561', '711', 10000);
  const seen = (await s.said())!;
  t.equal(seen.lines.length, 1);
  t.notOk(/75[.,]196/.test(seen.lines[0].en));
  t.match(seen.words.en, /can't give an amount/);
  t.end();
});

test('silent: posted the right way, also beside another difference', async (t) => {
  const s = await shop(true);
  const a = await s.trade();
  await a.back(6);
  t.equal(await s.said(), undefined);
  await s.entry('1561', '711', 10000);
  t.equal(await s.said(), undefined, 'another difference isn’t this');
  t.end();
});

test('very many returns: more than one question to SQLite takes', async (t) => {
  const s = await shop(true);
  const a = await s.trade();
  const back = await asBefore(() => a.back(6));
  const { db } = s.g.fyo;
  const read = db.getAllRaw.bind(db);
  db.getAllRaw = (async (schemaName: string, options: Any) => {
    const rows = (await read(schemaName, options)) as Any[];
    if (schemaName !== 'Shipment' || !options?.filters?.returnAgainst)
      return rows;
    const more = Array.from({ length: 33000 }, (_, i) => ({
      ...rows[0],
      name: `NONE-${i}`,
    }));
    return [...more, ...rows];
  }) as typeof db.getAllRaw;
  try {
    const its = await customerReturnsWrongWay(s.g.fyo, on(31));
    t.deepEqual(
      its?.returns.map((r) => r.document),
      [back.name]
    );
  } finally {
    db.getAllRaw = read as typeof db.getAllRaw;
  }
  t.end();
});

/** At the year's end the stock account is compared too: one amount, one advice. */
test('the year’s end: the general notice points at the returns', async (t) => {
  const s = await shop(true);
  const [a, b] = [await s.trade(), await s.trade()];
  await asBefore(() => a.back(6));
  const general = async () => {
    const check = (
      await invokeAgentTool(s.g.fyo, 'get_period_close_check', {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      })
    ).result as Any;
    return check.stockOffValue?.notInAccounts;
  };
  const titleIn = (lang: string) =>
    /'returnsWrongWay\.title':\s*(["'])(.+?)\1,/.exec(
      readFileSync(join(__dirname, `../../ui/src/locales/${lang}.ts`), 'utf8')
    )![2];
  const one = await general();
  t.match(one.words.en, /75[.,]196/);
  t.notOk(/no movement that explains/.test(one.words.en), 'they explain it');
  for (const lang of ['en', 'vi', 'pl'])
    t.ok(
      one.steps[lang].includes(titleIn(lang)),
      `${lang}: the notice by its title`
    );
  t.match(one.steps.en, /one of the two ways given there, not both/);
  // Something else is in it too: the general words again.
  await asBefore(() => b.back(1));
  await s.entry('1561', '632', 1000, '2026-12-05');
  const more = await general();
  t.match(more.words.en, /no movement that explains it/);
  t.notOk(/two ways/.test(more.steps.en), 'and no way that isn’t given there');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
