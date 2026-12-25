/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 301: a set of entries in a batch that stops, is put right and goes on.
 * Neither entry posts without the other, no approval is used up by a set that
 * stopped, and nothing is left behind in the ledger or the stock. Synthetic
 * (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { setPeriodLock } from 'models/closing/periodLock';
import type { PostingGate } from 'models/posting/gate';
import { stockValueTie } from 'models/inventory/stockReads';
import { yearMoveEntries, yearMoveOf } from 'models/inventory/yearMoveEntries';
import { yearMovesOnOpen } from 'server/yearMovesOnOpen';
import { decideBatch } from '../batches';
import { approvalsPostingGate } from '../postingGate';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { day, Goods, goods, METHODS } from './vatGoods287';

/** Open while the goods come in; `gated` on, only what was approved posts. */
let gated = false;
/** The entry that the gate refuses. */
let refuseAt = '';
const gate: PostingGate = {
  ...approvalsPostingGate,
  check: async (...a) => {
    if (refuseAt && a[0].name === refuseAt)
      throw new ValidationError('refused by the test');
    return await (gated
      ? approvalsPostingGate
      : allowAllPostingGateForTests
    ).check(...a);
  },
};

const OFF = { tax: null, itemDiscountPercent: 10 };
const YEAR_END = '2026-12-31';

const stock = async (g: Goods, on: string) => {
  const x = await stockValueTie(g.fyo, on);
  return [x.stockValue.float, x.ledger.float];
};

/** The set's drafts, as the tool makes them. */
async function draft(g: Goods, of: Doc): Promise<Doc[]> {
  const plan = await yearMoveOf(g.fyo, of.name!);
  const out: Doc[] = [];
  for (const e of plan ? yearMoveEntries(g.fyo, plan) : []) {
    const j = g.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day(e.date),
      yearMoveOf: of.name,
      ...(out.length ? { yearMoveAfter: out[0].name } : {}),
    });
    for (const l of e.lines) await j.append('accounts', { ...l });
    await j.sync();
    out.push(j);
  }
  return out;
}

const refsOf = (docs: Doc[]) =>
  docs.map((d) => ({ schemaName: d.schemaName, name: d.name! }));
for (const m of METHODS) {
  const start = async (sold = 4) => {
    const g = await goods(m, 2, gate);
    await (
      await g.fyo.doc.getDoc('AccountingSettings')
    ).setAndSync({
      fiscalYearStart: day('2026-01-01'),
      fiscalYearEnd: day('2026-12-31'),
    });
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    const sale = await g.ship(a, '2027-01-02', sold);
    const bill = await g.billOf(r, '2026-12-30', { [a]: OFF });
    return { g, a, r, sale, bill };
  };

  const counts = async (g: Goods) => {
    const n = async (x: string, filters: Any = {}) =>
      ((await g.fyo.db.getAllRaw(x, { fields: ['name'], filters })) as Any[])
        .length;
    return [
      await n('AccountingLedgerEntry'),
      await n('StockLedgerEntry'),
      await n('JournalEntry', { submitted: true }),
    ];
  };
  const ask = async (g: Goods, documents: Any[]) => {
    const { batch } = await g.write('request_batch_approval', { documents });
    await decideBatch(
      g.fyo,
      batch.id,
      {
        decision: 'approve',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'ok',
      },
      TOKEN
    );
    return batch.id as string;
  };
  const used = async (g: Goods) =>
    (
      (await g.fyo.db.getAllRaw('AgentApprovalBatchItem', {
        fields: ['consumedAt'],
      })) as Any[]
    ).filter((x) => x.consumedAt).length;
  const lock = (g: Goods, lockDate: string | null) =>
    setPeriodLock(g.fyo, {
      lockDate,
      ...(lockDate ? {} : { reopen: true }),
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'a test of the batch',
    });
  const plain = async (g: Goods, date: string) => {
    const j = g.fyo.doc.getNewDoc('JournalEntry', {
      entryType: 'Journal Entry',
      date: day(date),
    });
    await j.append('accounts', {
      account: g.acc('6422'),
      debit: g.fyo.pesa(1000),
    });
    await j.append('accounts', {
      account: g.acc('1111'),
      credit: g.fyo.pesa(1000),
    });
    await j.sync();
    return j;
  };
  const gatedly = async (fn: () => Promise<void>) => {
    gated = true;
    try {
      await fn();
    } finally {
      gated = false;
    }
  };

  test(`#301 ${m}: closed month, then put right`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    await gatedly(async () => {
      const id = await ask(g, refsOf(set));
      const before = await counts(g);
      await lock(g, '2027-01-31');
      const out = await g.write('submit_batch', { batchId: id });
      t.deepEqual(
        [out.posted, out.stoppedAt?.name, await used(g)],
        [0, set[0].name, 0]
      );
      t.match(
        String(out.stoppedAt?.error),
        /books are closed.*post together: none did/
      );
      t.match(
        String(out.stoppedAt?.error),
        new RegExp(`in this order: ${set[1].name}, ${set[0].name}\\.$`)
      );
      t.deepEqual(await counts(g), before);
      await lock(g, null);
      const again = await g.write('submit_batch', { batchId: id });
      t.deepEqual(
        [again.posted, again.stoppedAt ?? null, await used(g)],
        [2, null, 2]
      );
    });
  });
  test(`383 ${m}: one of the set rejected later: neither posts`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    await gatedly(async () => {
      const id = await ask(g, refsOf(set));
      const before = await counts(g);
      const { batch } = await g.write('request_batch_approval', {
        documents: refsOf([set[0]]),
      });
      await decideBatch(
        g.fyo,
        batch.id,
        {
          decision: 'reject',
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'no',
        },
        TOKEN
      );
      const said = await g.write('submit_batch', { batchId: id }).then(
        () => null,
        (e: Any) => e
      );
      t.equal(said?.details?.reason, 'JOURNAL_ENTRY_TAKEN_BACK');
      t.deepEqual(await counts(g), before);
      t.equal(await used(g), 0);
    });
  });
  test(`#301 ${m}: between others, limits`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    const [x, y] = [await plain(g, '2027-02-01'), await plain(g, '2027-02-02')];
    await gatedly(async () => {
      const id = await ask(g, refsOf([x, set[1], y, set[0]]));
      const go = async (limit?: number) => {
        const o = await g.write('submit_batch', {
          batchId: id,
          ...(limit ? { limit } : {}),
        });
        return [o.posted, o.stoppedAt?.name ?? null, await used(g)];
      };
      t.deepEqual(await go(1), [1, null, 1], 'the first');
      await lock(g, '2027-01-31');
      t.deepEqual(await go(), [0, set[0].name, 1], 'stopped in the set');
      await lock(g, null);
      t.deepEqual(await go(1), [2, null, 3], 'the set whole');
      t.deepEqual(await go(), [1, null, 4], 'the rest');
      t.deepEqual(await stock(g, YEAR_END), [900000, 900000]);
    });
  });
  for (const which of [0, 1])
    test(`#301 ${m}: entry ${
      which + 1
    } changed after the approval`, async (t) => {
      const { g, bill } = await start();
      const set = await draft(g, bill);
      await gatedly(async () => {
        const id = await ask(g, refsOf(set));
        const before = await counts(g);
        const d = await g.fyo.doc.getDoc('JournalEntry', set[which].name, {
          skipDocumentCache: true,
        });
        await d.setAndSync('userRemark', 'changed');
        const out = await g.write('submit_batch', { batchId: id });
        t.deepEqual(
          [out.posted, out.stoppedAt?.name, await used(g)],
          [0, set[which].name, 0]
        );
        t.match(
          String(out.stoppedAt?.error),
          /changed after it was put in approval batch/
        );
        t.deepEqual(await counts(g), before);
      });
    });
  test(`#301 ${m}: the later entry discarded after the approval`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    await gatedly(async () => {
      const id = await ask(g, refsOf(set));
      const before = await counts(g);
      await (
        await g.fyo.doc.getDoc('JournalEntry', set[1].name, {
          skipDocumentCache: true,
        })
      ).delete();
      const out = await g.write('submit_batch', { batchId: id });
      t.deepEqual(
        [out.posted, out.stoppedAt?.name, await used(g)],
        [0, set[0].name, 0]
      );
      t.match(
        String(out.stoppedAt?.error),
        /no longer matches what .* draft them again\.$/
      );
      t.deepEqual(await counts(g), before);
    });
  });

  const refusals = async (g: Goods) =>
    (
      (await g.fyo.db.getAllRaw('AgentApprovalEvent', {
        fields: ['referenceName', 'code', 'message'],
        filters: { kind: 'submitRefused' },
        orderBy: 'referenceName',
        order: 'asc',
      })) as Any[]
    ).map((x) => [x.referenceName, x.code]);
  const discard = async (g: Goods, d: Doc) => {
    try {
      await g.write('discard_draft', {
        schemaName: 'JournalEntry',
        name: d.name,
      });
      return 'gone';
    } catch (e) {
      return String((e as Any).details?.draftCode ?? (e as Error).message);
    }
  };

  // Refused at the first entry (its month closed), or at the later one.
  for (const at of [0, 1])
    test(`#301 ${m}: a set refused at entry ${
      at + 1
    } can be discarded`, async (t) => {
      const { g, bill } = await start();
      const set = await draft(g, bill);
      const [x, y] = [
        await plain(g, '2027-02-01'),
        await plain(g, '2027-02-02'),
      ];
      await gatedly(async () => {
        const id = await ask(g, refsOf([x, ...set, y]));
        t.equal(await discard(g, set[1]), 'DRAFT_IN_APPROVAL', 'before');
        if (at) refuseAt = set[1].name!;
        else await lock(g, '2027-01-31');
        const out = await g.write('submit_batch', { batchId: id });
        refuseAt = '';
        t.deepEqual(
          [out.posted, out.stoppedAt?.name, out.complete],
          [1, set[at].name, false]
        );
        const code = at ? 'POSTING_REFUSED' : 'PERIOD_LOCKED';
        t.deepEqual(
          await refusals(g),
          set.map((d) => [d.name, code]),
          'on both, and on no other'
        );
        t.equal(await discard(g, y), 'DRAFT_IN_APPROVAL', 'not of the set');
        t.notEqual(await discard(g, set[0]), 'gone', 'not the first first');
        t.equal(await discard(g, set[1]), 'gone');
        t.equal(await discard(g, set[0]), 'gone');
      });
    });
  test(`#301 ${m}: a refusal that is not on the list`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    await gatedly(async () => {
      const id = await ask(g, refsOf(set));
      const { db } = g.fyo as Any;
      const insert = db.insert;
      db.insert = async (schemaName: string, row: Any) => {
        if (row.referenceName === set[1].name)
          throw new Error('the disk is full');
        return await insert.call(db, schemaName, row);
      };
      const out = await g.write('submit_batch', { batchId: id });
      db.insert = insert;
      t.deepEqual(
        [out.posted, out.stoppedAt?.code, await refusals(g), await used(g)],
        [0, 'EXECUTION_ERROR', [], 0]
      );
      t.notOk(String(out.stoppedAt?.error).includes('discard'));
      t.equal(await discard(g, set[1]), 'DRAFT_IN_APPROVAL');
      const again = await g.write('submit_batch', { batchId: id });
      t.equal(again.posted, 2, 'and it can post');
    });
  });
  // One posted alone by an older version, which keeps no link to the bill and
  // doesn't touch the goods' value; then opened here again.
  for (const which of [0, 1])
    test(`#301 ${m}: an older version posted entry ${which + 1}`, async (t) => {
      const { g, bill } = await start();
      const tool = 'draft_late_bill_entries';
      const names = (
        await g.write(tool, { document: bill.name })
      ).journalEntries.map((j: Any) => j.name) as string[];
      const load = async (name: string) =>
        await g.fyo.doc.getDoc('JournalEntry', name, {
          skipDocumentCache: true,
        });
      const [old, other] = [names[which], names[1 - which]];
      let id = '';
      await gatedly(async () => {
        id = await ask(g, refsOf([await load(names[0]), await load(names[1])]));
      });
      for (const name of names)
        await g.fyo.db.update('JournalEntry', {
          name,
          yearMoveOf: null,
          yearMoveAfter: null,
        });
      await (await load(old)).submit();
      await yearMovesOnOpen(g.fyo, 'a test file');
      await gatedly(async () => {
        const before = await counts(g);
        const out = await g.write('submit_batch', { batchId: id });
        t.deepEqual(
          [out.posted, out.complete, out.stoppedAt?.name, await used(g)],
          [0, false, other, 0]
        );
        t.match(
          String(out.stoppedAt?.error),
          new RegExp(`older version of Pacioli posted for ${bill.name!}`)
        );
        t.deepEqual(await counts(g), before);
      });
      // The way out it names.
      await (await load(old)).cancel();
      await gatedly(async () => {
        t.equal(await discard(g, await load(other)), 'gone');
      });
      const again = await g.write(tool, { document: bill.name });
      t.equal(again.journalEntries.length, 2);
    });
  test(`#301 ${m}: an older version discarded the first entry`, async (t) => {
    const { g, bill } = await start();
    const names = (
      await g.write('draft_late_bill_entries', { document: bill.name })
    ).journalEntries.map((j: Any) => j.name) as string[];
    for (const name of names)
      await g.fyo.db.update('JournalEntry', {
        name,
        yearMoveOf: null,
        yearMoveAfter: null,
      });
    await g.fyo.db.delete('JournalEntry', names[0]);
    t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), [names[1]]);
    const left = await g.fyo.doc.getDoc('JournalEntry', names[1], {
      skipDocumentCache: true,
    });
    t.deepEqual(
      [left.yearMoveOf, left.yearMoveAfter ?? null],
      [bill.name, null]
    );
    await gatedly(async () => {
      try {
        await ask(g, refsOf([left]));
        t.fail('approved');
      } catch (e) {
        t.match((e as Error).message, /can't be approved.*no longer matches/);
      }
      await decideBatch(
        g.fyo,
        'APB-0001',
        {
          decision: 'reject',
          approverId: 'Chủ',
          approverKind: 'human',
          reason: 'no',
        },
        TOKEN
      );
      t.equal(await discard(g, left), 'gone');
    });
  });
}
test('close', closeAll);
