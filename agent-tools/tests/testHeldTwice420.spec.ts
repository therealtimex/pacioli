/**
 * Issue 420: Frappe Books moved the whole tax that waits for the payment with
 * an invoice's first payment, however small. Pacioli moved its shares on top,
 * and took back what was too much only when exactly nothing was left open,
 * which whole cents never came to with a total of 239.14275.
 *
 * The company is tests/fixtures/open-amounts/v310-held (generate.ts): each
 * invoice has a customer of its own, named after its case, and was part paid
 * by v0.31.0. The tax waits on CGST and SGST, and belongs on IGST.
 */
import {
  HeldTaxWrong,
  heldTaxTotals,
  heldTaxWrong,
} from 'agent-tools/heldTaxWrong';
import { periodCloseCheck } from 'agent-tools/tools/periodClose';
import fs from 'fs-extra';
import type { Fyo } from 'fyo';
import { heldTaxMoved } from 'models/baseModels/Invoice/heldTax';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import {
  cents,
  entry,
  invoiceOf,
  open,
  pay,
  Row,
  tmp,
  unpack,
  work,
} from 'tests/fixtures/open-amounts/use';
import { withReturnReason } from 'tests/helpers';

/** Opened by the server first, which puts the open amounts right (issue 416). */
async function inCompany(as: string, use: (fyo: Fyo) => Promise<void>) {
  const file = unpack('v310-held', as);
  await open(file, () => Promise.resolve());
  await work(file, use);
}

/** What each live payment moved to IGST, oldest first. */
async function moved(fyo: Fyo, party: string): Promise<number[]> {
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name'],
    filters: { party, submitted: true, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as Row[];
  const out: number[] = [];
  for (const { name } of payments) {
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: {
        referenceName: String(name),
        account: 'IGST',
        reverted: false,
      },
    })) as Row[];
    out.push(
      cents(rows.reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0))
    );
  }
  return out;
}
/** Its tax wasn't rounded: 23.331 is shown as 23.33. */
const round = (x: number) => Math.round(x * 100) / 100 || 0;
const total = (all: number[]) => cents(all.reduce((a, b) => a + b, 0));
const openAmount = async (fyo: Fyo, party: string) =>
  String((await invoiceOf(fyo, party)).outstandingAmount);
const wholeCents = async (fyo: Fyo, party: string) =>
  (Math.floor(Number(await openAmount(fyo, party)) * 100) / 100).toFixed(2);
const partial = (fyo: Fyo) =>
  fyo.singles.AccountingSettings!.setAndSync('enablePartialPayment', true);

/** The list's lines on one customer's invoice, its two accounts together. */
async function named(fyo: Fyo, party: string, invoice?: string) {
  const name = invoice ?? (await invoiceOf(fyo, party)).name;
  const all = (await heldTaxWrong(fyo, '2027-12-31')).filter(
    (w) => w.name === name
  );
  const sum = (field: 'moved' | 'right' | 'amount') =>
    round(all.reduce((a, w) => a + Number(w[field] ?? 0), 0));
  return {
    kinds: [...new Set(all.map(({ kind }) => kind))],
    held: all.map(({ held }) => held).sort(),
    figures: [sum('moved'), sum('right'), sum('amount')],
    all,
  };
}

/** As if that payment had moved so much more from each of the two accounts. */
async function movedMore(fyo: Fyo, payment: string, more: number) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['name', 'amount'],
    filters: { parent: payment },
  })) as Row[];
  for (const row of rows)
    await fyo.db.update(ModelNameEnum.TaxSummary, {
      name: String(row.name),
      amount: fyo.pesa(String(row.amount)).add(more),
    });
}

for (const [party, sums, tax, right] of [
  ['typed', ['rest'], 23.331, [23.33, 0]],
  ['no discount', ['all'], 23.331, [23.33, 0]],
  ['line', ['50', 'all'], 20.414625, [20.41, 0, 0]],
  ['two payments', ['rest'], 23.331, [23.33, 23.33, -23.33]],
  ['cancelled payment', ['50', 'rest'], 23.331, [4.88, 18.45]],
] as [string, string[], number, number[]][])
  test(`420: ${party}: the payments move the tax once`, async (t) => {
    await inCompany(party, async (fyo) => {
      await partial(fyo);
      for (const sum of sums)
        await pay(
          fyo,
          party,
          sum === 'rest'
            ? await wholeCents(fyo, party)
            : sum === 'all'
            ? await openAmount(fyo, party)
            : sum
        );
      const all = await moved(fyo, party);
      t.deepEqual(all.map(round), right, all.join(' + '));
      t.equal(total(all), tax, 'exactly the tax of the invoice');
      t.ok(Number(await openAmount(fyo, party)) < 0.005, 'and it is paid');
      t.deepEqual((await named(fyo, party)).kinds, [], 'nothing to name');
    });
  });

test('420: what a cancelled payment moved waits again', async (t) => {
  await inCompany('cancel', async (fyo) => {
    await partial(fyo);
    const party = 'cancelled payment';
    await pay(fyo, party, '60');
    const second = await pay(fyo, party, '70');
    await pay(fyo, party, '40');
    const before = await moved(fyo, party);
    t.ok(before.length === 3 && total(before) < 23.33, before.join(' + '));
    await second.cancel();
    t.equal((await moved(fyo, party)).length, 2);
    await pay(fyo, party, await wholeCents(fyo, party));
    t.equal(total(await moved(fyo, party)), 23.331, 'all of it, and once');
  });
});

test('420: only the last payment gives back what was too much', async (t) => {
  await inCompany('last', async (fyo) => {
    await partial(fyo);
    const twice = 'two payments';
    await pay(fyo, twice, '10');
    await pay(fyo, twice, await wholeCents(fyo, twice));
    t.deepEqual(
      (await moved(fyo, twice)).map(round),
      [23.33, 23.33, 0, -23.33],
      'the last does'
    );
  });
});

test('420: more than the whole tax was moved, and some is still open', async (t) => {
  await inCompany('open', async (fyo) => {
    await partial(fyo);
    const { kinds, held, figures, all } = await named(fyo, 'two payments');
    t.deepEqual(kinds, ['open']);
    t.deepEqual(held, ['CGST', 'SGST']);
    t.deepEqual(figures, [46.66, 23.33, 23.33], 'moved, right, too much');
    t.ok(
      all.every((w) => !w.debit && !w.credit && w.settledBy.length === 2),
      'no entry: the last payment takes it back'
    );
    const check = await periodCloseCheck({ fyo } as never, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    const list = (check as { heldTaxWrong?: { count: number; isVat: boolean } })
      .heldTaxWrong;
    t.equal(list?.count, 1, 'one invoice, with its two lines');
    t.equal(list?.isVat, false);
    t.deepEqual(heldTaxTotals(fyo, all), []);
    t.deepEqual(
      (await named(fyo, 'line')).kinds,
      [],
      'the whole tax, once, isn’t too much'
    );
  });
});

test('420: paid by a version that moved it twice', async (t) => {
  await inCompany('paid', async (fyo) => {
    await partial(fyo);
    const party = 'cancelled payment';
    await pay(fyo, party, '50');
    const last = await pay(fyo, party, await wholeCents(fyo, party));
    t.deepEqual((await named(fyo, party)).kinds, []);
    await movedMore(fyo, last.name!, 0.01);
    t.deepEqual((await named(fyo, party)).kinds, [], 'a cent isn’t named');
    await movedMore(fyo, last.name!, -0.01);
    // As v0.4.74 left SINV-1016: 17.36 too much, in the last payment's rows.
    await movedMore(fyo, last.name!, 8.68);
    const { kinds, figures, all } = await named(fyo, party);
    t.deepEqual(kinds, ['paid'], 'with 0.00275 open, for good');
    t.deepEqual(figures, [40.69, 23.33, 17.36]);
    t.deepEqual(
      all.map(({ debit, credit }) => [debit, credit]).sort(),
      [
        ['IGST', 'CGST'],
        ['IGST', 'SGST'],
      ],
      'the entry that takes it back'
    );
    t.deepEqual(
      heldTaxTotals(fyo, all).map(({ held, tooMuch, amount, count }) => [
        held,
        tooMuch,
        Number(amount),
        count,
      ]),
      [
        ['CGST', true, 8.68, 1],
        ['SGST', true, 8.68, 1],
      ],
      'and what it is together'
    );
    // In dollars at 83.21, 0.21 is a quarter of a cent, and 0.50 more than
    // half; a yen has no smaller unit.
    const { schemaName, name } = await invoiceOf(fyo, party);
    for (const [currency, exchangeRate, open, kind] of [
      ['USD', 83.21, '0.21', 'paid'],
      ['USD', 83.21, '0.50', 'open'],
      ['JPY', 0.55, '0.21', 'paid'],
      ['JPY', 0.55, '0.30', 'open'],
    ] as [string, number, string, string][]) {
      await fyo.db.update(schemaName, {
        name: name!,
        currency,
        exchangeRate,
        outstandingAmount: fyo.pesa(open),
      });
      t.deepEqual(
        (await named(fyo, party)).kinds,
        [kind],
        `${currency}: ${open} in rupees`
      );
    }
  });
});

test('420: less than half a cent, settled in two entries', async (t) => {
  await inCompany('rest', async (fyo) => {
    await partial(fyo);
    const party = 'cancelled payment';
    await pay(fyo, party, '50');
    const last = await pay(fyo, party, await wholeCents(fyo, party));
    await movedMore(fyo, last.name!, 8.68);
    const { schemaName, name } = await invoiceOf(fyo, party);
    const all = async () => {
      const at = await heldTaxMoved(
        fyo,
        { schemaName, name: name! },
        { schemaName: '' },
        []
      );
      return total([...at!.values()].map((sum) => sum.float));
    };
    const settle = async (sum: string) => {
      await entry(fyo, party, sum, { linked: true });
      const [{ name }] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        orderBy: 'name',
        order: 'desc',
        limit: 1,
      })) as Row[];
      return await fyo.doc.getDoc(ModelNameEnum.JournalEntry, String(name));
    };
    t.equal(await all(), 40.691, 'too much was moved');
    const first = await settle('0.001');
    t.equal(await all(), 23.331, 'the first takes it back');
    await settle('0.001');
    t.equal(await all(), 23.331, 'the second moves nothing');
    await first.cancel();
    t.equal(await all(), 40.691);
    await settle('0.00175');
    t.equal(await all(), 23.331, 'the first cancelled: the next one does it');
  });
});

test('420: a payment of Frappe Books cancelled and entered again', async (t) => {
  await inCompany('again', async (fyo) => {
    await partial(fyo);
    const party = 'two payments';
    const names = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['name', 'amount'],
      filters: { party, submitted: true, cancelled: false },
      orderBy: 'name',
      order: 'asc',
    })) as Row[];
    t.equal(names.length, 2);
    const last = await fyo.doc.getDoc(
      ModelNameEnum.Payment,
      String(names[1].name)
    );
    const owed = await openAmount(fyo, party);
    await last.cancel();
    t.equal(total(await moved(fyo, party)), 23.331);
    await pay(fyo, party, String(names[1].amount));
    t.deepEqual(
      (await moved(fyo, party)).map(round),
      [23.33, 0],
      'the tax once'
    );
    t.equal(cents(await openAmount(fyo, party)), cents(owed));
    t.deepEqual((await named(fyo, party)).kinds, []);
  });
});

test('420: with a credit note, no amount is right for it', async (t) => {
  await inCompany('note', async (fyo) => {
    const party = 'two payments';
    const invoice = (await invoiceOf(fyo, party)) as unknown as {
      name: string;
      getReturnDoc: () => Promise<never>;
    };
    const note = withReturnReason(await invoice.getReturnDoc()) as unknown as {
      sync: () => Promise<void>;
      submit: () => Promise<void>;
    };
    await note.sync();
    await note.submit();
    const { kinds, figures } = await named(fyo, party, invoice.name);
    t.deepEqual(kinds, ['unknown'] as HeldTaxWrong['kind'][]);
    t.deepEqual(figures, [0, 0, 0]);
  });
});

test.onFinish(() => fs.removeSync(tmp));
