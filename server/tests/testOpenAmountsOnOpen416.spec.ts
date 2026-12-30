/**
 * Issue 416: invoices from Frappe Books that show another amount still open
 * than is owed. Opened by the server, each shows what its entries and payments
 * say; no entry changes. The files are made by v0.12, v0.21.2, v0.31 and v0.37
 * (tests/fixtures/open-amounts/generate.ts): goods for 233.31 and 10% tax,
 * mostly less 7.5%, and 61.27 paid. Synthetic (rule 9).
 */
import { decideApproval } from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import {
  amountsInMemory,
  OpenAmount,
  readOpenAmounts,
} from 'agent-tools/openAmounts';
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import type { Fyo } from 'fyo';
import { Party } from 'models/baseModels/Party/Party';
import { ModelNameEnum } from 'models/types';
import path from 'path';
import test from 'tape';
import { booksProblems } from 'tests/booksSound';
import {
  cents,
  draft,
  entry,
  invoices,
  open,
  openedOnly,
  pay,
  rows,
  unpack,
  work,
} from 'tests/fixtures/open-amounts/use';

const entries = (file: string) =>
  rows(
    file,
    `select name, account, party, debit, credit, referenceName
       from AccountingLedgerEntry order by name`
  );
const records = (file: string) =>
  rows(
    file,
    `select kind, targetType, targetName, before, after, backupPath
       from AuditRecord where source = 'repair-open-amounts' order by name`
  );
const backups = (file: string) => {
  const folder = path.join(path.dirname(file), 'backups');
  return fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()
    ? fs.readdirSync(folder).filter((f) => f.includes('before-open-amounts'))
    : [];
};

/** Whose documents don't add up to the ledger (tests/booksSound.ts). */
const offInBooks = async (fyo: Fyo) =>
  (await booksProblems(fyo)).map(({ detail }) =>
    detail.replace(/^.* party (.*?): .*$/, '$1')
  );
const named = (found: OpenAmount[]) =>
  found.map(({ party, state }) => `${party}: ${state}`).sort();

for (const [version, high, low, tooMuch] of [
  ['v120', 5, 14, []],
  ['v212', 13, 0, ['paid as proposed: paidTooMuch']],
  ['v310', 15, 0, ['paid as proposed: paidTooMuch']],
  ['v370', 14, 0, ['paid as proposed: paidTooMuch']],
] as [string, number, number, string[]][])
  test(`a file from ${version}: each invoice shows what is owed`, async (t) => {
    const file = unpack(version);
    const before = invoices(file);
    const posted = entries(file);
    t.deepEqual(
      [
        before.filter(({ shown, owed }) => shown > owed && owed >= 0).length,
        before.filter(({ shown, owed }) => shown < owed).length,
      ],
      [high, low],
      'as Frappe Books left it'
    );

    const { left, off } = await open(file, async (fyo) => ({
      left: await readOpenAmounts(fyo),
      off: await offInBooks(fyo),
    }));
    const after = invoices(file);
    t.deepEqual(
      after.map(({ shown }) => shown),
      before.map(({ owed }) => Math.max(owed, 0)),
      'every invoice shows its total less its payments, never below 0'
    );
    t.deepEqual(entries(file), posted, 'and no entry changed');
    t.deepEqual(named(left), tooMuch, 'only what was paid too much is left');
    t.equal(off.length, tooMuch.length, 'and all others tie to the ledger');

    const sums = new Map<string, number>();
    for (const { party, shown } of after)
      sums.set(party, (sums.get(party) ?? 0) + shown);
    t.deepEqual(
      rows(file, 'select name, outstandingAmount as open from Party').filter(
        ({ name, open }) =>
          sums.has(String(name)) &&
          Math.abs(Number(open) - sums.get(String(name))!) > 1e-6
      ),
      [],
      "each party's balance is the sum of its invoices"
    );

    const written = records(file);
    t.equal(
      written.filter(({ targetType }) => targetType !== 'Party').length,
      high + low,
      'a record for each invoice'
    );
    const [backup] = backups(file);
    t.ok(
      written.every(
        ({ kind, backupPath }) =>
          kind === 'OutstandingChanged' &&
          path.basename(String(backupPath)) === backup
      ),
      'that names the backup'
    );
    t.deepEqual(
      invoices(path.join(path.dirname(file), 'backups', backup)),
      before,
      'which has the amounts of before'
    );

    await open(file, () => Promise.resolve());
    t.equal(records(file).length, written.length, 'nothing the second time');
    t.equal(backups(file).length, 1, 'and no other backup');
  });

const showing = (file: string, party: string) =>
  invoices(file).find((one) => one.party === party)?.shown;

test('what was entered in Pacioli meanwhile counts', async (t) => {
  const file = await openedOnly('v370', 'meanwhile', 15);
  let second = '';
  await work(file, async (fyo) => {
    // 195.371 shown, 177.87275 owed.
    await pay(fyo, 'part 1', '177.87');
    await pay(fyo, 'part 2', '195.3710');
    second = (await pay(fyo, 'part 3', '186')).name!;
    await entry(fyo, 'part 4', '10', { linked: true });
    await entry(fyo, 'part 5', '20');
  });
  t.equal(
    showing(file, 'part 1'),
    17.501,
    'paid in whole cents, and shows more'
  );

  t.deepEqual(
    named(await open(file, readOpenAmounts)),
    [
      'paid as proposed: paidTooMuch',
      'part 2: paidTooMuch',
      'part 3: paidTooMuch',
      'part 4: unclear',
    ],
    'the next opening puts right what it can'
  );
  t.equal(showing(file, 'part 1'), 0.00275, 'what was owed: under a cent');
  t.equal(showing(file, 'part 2'), 0, 'what it showed was paid: 0');
  t.equal(showing(file, 'part 3'), 0, 'something between: 0, not below');
  t.equal(showing(file, 'part 4'), 185.371, 'with an entry linked: as it was');
  t.equal(showing(file, 'part 5'), 177.87275, 'money on account stays there');
  t.equal(showing(file, 'part 6'), 177.87275, 'nothing meanwhile');

  await work(file, async (fyo) => {
    await (await fyo.doc.getDoc(ModelNameEnum.Payment, second)).cancel();
  });
  t.equal(showing(file, 'part 3'), 186, 'the payment of 186 is cancelled');
  await open(file, () => Promise.resolve());
  t.equal(showing(file, 'part 3'), 177.87275, 'and is what is owed again');
});

test('too little shown, and the rest is on account', async (t) => {
  const file = await openedOnly('v120', 'rest on account', 19);
  await work(file, async (fyo) => {
    // 172.04 shown, 177.87275 owed: Pacioli takes no more than is shown.
    await pay(fyo, 'part 1', '172.04');
    await entry(fyo, 'part 1', '5.83275');
  });
  t.equal(showing(file, 'part 1'), 0);
  await open(file, () => Promise.resolve());
  t.equal(showing(file, 'part 1'), 5.83275, 'the rest is open');
  t.equal(
    cents(
      rows(
        file,
        `select outstandingAmount as open from Party where name = 'part 1'`
      )[0].open
    ),
    0,
    'and the customer owes nothing'
  );
});

test('what no reading explains stays as it is', async (t) => {
  const file = unpack('v120', 'unexplained');
  const db = new BetterSQLite3(file);
  const change = (party: string, set: string) =>
    db.prepare(`update SalesInvoice set ${set} where party = ?`).run(party);
  change('part 1', `outstandingAmount = '172.05'`);
  change('part 2', `created = '2999-01-01T00:00:00.000Z'`);
  db.close();
  t.deepEqual(named(await open(file, readOpenAmounts)), [
    'part 1: unclear',
    'part 2: unclear',
  ]);
  t.equal(showing(file, 'part 1'), 172.05, 'a cent beside every formula');
  t.equal(showing(file, 'part 2'), 172.04, 'made here, not in Frappe Books');
});

test('a cancelled payment pays nothing', async (t) => {
  const file = await openedOnly('v370', 'cancelled', 15);
  await work(file, async (fyo) => {
    const [{ name }] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      filters: { party: 'part 1' },
    })) as { name: string }[];
    await (await fyo.doc.getDoc(ModelNameEnum.Payment, name)).cancel();
  });
  // As if the invoice still counted it.
  const db = new BetterSQLite3(file);
  db.prepare(
    `update SalesInvoice set outstandingAmount = '177.87275' where party = 'part 1'`
  ).run();
  db.close();
  const one = (await open(file, readOpenAmounts)).find(
    ({ party }) => party === 'part 1'
  );
  t.equal(one?.owed.float, 239.14275, 'all of it is owed, and it is named');
});

test('a company that began in Pacioli is not looked at', async (t) => {
  const file = unpack('v120', 'begun here');
  const db = new BetterSQLite3(file);
  for (const table of ['SalesInvoice', 'PurchaseInvoice'])
    db.prepare(
      `update ${table} set created = '2999-01-01T00:00:00.000Z'`
    ).run();
  db.close();
  t.deepEqual(await open(file, readOpenAmounts), []);
});

test('only the version that makes this total explains the amount', async (t) => {
  await open(unpack('v370', 'formulas'), async (fyo) => {
    const of = (total: number) =>
      amountsInMemory(fyo, {
        lines: [
          {
            amount: fyo.pesa(100),
            rate: 0.1,
            quantity: 1,
            percent: 0,
            own: null,
          },
        ],
        afterTax: true,
        percent: 10,
        own: null,
        total: fyo.pesa(total),
      }).map(({ float }) => float);
    t.deepEqual([...new Set(of(99))], [110, 99], 'up to v0.31');
    t.deepEqual(of(89), [100], 'from v0.32 on, without its tax');
    t.deepEqual(of(98), [], 'none');
    await Promise.resolve();
  });
});

test('where an entry says something else, the invoice stays as it is', async (t) => {
  const file = unpack('v370', 'another entry');
  const db = new BetterSQLite3(file);
  const changed = db
    .prepare(
      `update AccountingLedgerEntry set party = 'typed'
        where party = 'part 1' and referenceType = 'Payment' and cast(credit as real) > 0`
    )
    .run().changes;
  db.close();
  t.equal(changed, 1, "the payment's row is another customer's");
  t.deepEqual(named(await open(file, readOpenAmounts)), [
    'paid as proposed: paidTooMuch',
    'part 1: unclear',
  ]);
  t.equal(showing(file, 'part 1'), 195.371, 'as Frappe Books left it');
});

test("a customer's balance that was off already is left", async (t) => {
  const file = unpack('v370', 'balance off');
  const db = new BetterSQLite3(file);
  db.prepare(
    `update Party set outstandingAmount = '1' where name = 'part 1'`
  ).run();
  db.close();
  await open(file, () => Promise.resolve());
  t.equal(showing(file, 'part 1'), 177.87275, 'the invoice is put right');
  t.deepEqual(
    rows(
      file,
      `select outstandingAmount as open from Party where name in ('part 1', 'part 2') order by name`
    ).map(({ open }) => cents(open)),
    [1, 177.87275],
    'and only the other customer changes'
  );
});

test('a write that fails halfway leaves nothing, and is tried again', async (t) => {
  const file = await openedOnly('v370', 'halfway', 15);
  const before = invoices(file);
  // The parties come last, and each is asked again then: every invoice is
  // written by that time.
  const { outstandingAmountNow } = Party.prototype;
  const asked = new Set<string>();
  Party.prototype.outstandingAmountNow = function (this: Party) {
    if (asked.has(this.name!)) throw new Error('planted');
    asked.add(this.name!);
    return outstandingAmountNow.call(this);
  };
  t.equal((await open(file, readOpenAmounts)).length, 15, 'all are named');
  t.deepEqual(invoices(file), before, 'no invoice changed');
  t.equal(records(file).length, 0, 'and no record stands');
  Party.prototype.outstandingAmountNow = outstandingAmountNow;
  t.equal((await open(file, readOpenAmounts)).length, 1, 'put right after it');
});

test('payments approved before: checked against the right amount at once', async (t) => {
  const token = 'test-approver-token-open-amounts-416';
  const before = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = token;
  let seq = 0;
  const tool = async (fyo: Fyo, name: string, input: object) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `open-amounts-416-${++seq}`,
        agentId: 'agent-books',
        reason: 'issue 416',
        schemaName: 'Payment',
        ...input,
      })
    ).result as { approval: { id: string } };
  const file = unpack('v370', 'approved before');
  const names: string[] = [];
  // As proposed then: 195.37 shown, 177.87 owed.
  await work(file, async (fyo) => {
    for (const sum of ['10', '185.37']) {
      const name = (await draft(fyo, 'part 1', sum)).name!;
      const { approval } = await tool(fyo, 'request_approval', { name });
      await decideApproval(
        fyo,
        approval.id,
        {
          decision: 'approve',
          approverId: 'owner',
          approverKind: 'human',
          reason: 'as proposed',
        },
        token
      );
      names.push(name);
    }
  });
  await open(file, async (fyo) => {
    for (const schema of ['SalesInvoice', 'PurchaseInvoice', 'Party'])
      for (const row of (await fyo.db.getAllRaw(schema, {
        fields: ['name', 'outstandingAmount'],
      })) as { name: string; outstandingAmount: string }[]) {
        const doc = await fyo.doc.getDoc(schema, row.name);
        const kept = Number(String(doc.outstandingAmount ?? 0));
        if (kept !== Number(row.outstandingAmount ?? 0))
          t.fail(`${row.name}: ${kept} in memory, not in the file`);
      }
    await tool(fyo, 'submit_document', { name: names[0] });
    try {
      await tool(fyo, 'submit_document', { name: names[1] });
      t.fail('more than is owed was posted');
    } catch (error) {
      t.match(String(error), /more than its outstanding/, 'refused');
    }
  });
  const [{ open: left }] = rows(
    file,
    `select outstandingAmount as open from Party where name = 'part 1'`
  );
  t.equal(cents(left), 167.87275, 'the rest stays open');
  if (before === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = before;
});

test('a return is not looked at', async (t) => {
  await open(unpack('v370', 'a return'), async (fyo) => {
    const [one] = await readOpenAmounts(fyo);
    const name = one.name;
    await fyo.db.update(one.schemaName, { name, returnAgainst: 'SINV-1001' });
    t.deepEqual(await readOpenAmounts(fyo), []);
    await fyo.db.update(one.schemaName, { name, returnAgainst: null });
  });
});

test('of one customer only', async (t) => {
  const file = await openedOnly('v120', 'one customer', 19);
  await work(file, async (fyo) => {
    t.deepEqual(named(await readOpenAmounts(fyo, 'two invoices')), [
      'two invoices: provable',
      'two invoices: provable',
    ]);
    t.deepEqual(await readOpenAmounts(fyo, 'typed'), []);
  });
});
