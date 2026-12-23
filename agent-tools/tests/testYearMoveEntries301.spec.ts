/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 301: the entries that move a bill's part for goods that left in a
 * later year, through the approval: together or not at all, only as worked
 * out when they post, cancelled the later one first. Synthetic (shared
 * rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { setPeriodLock } from 'models/closing/periodLock';
import type { PostingGate } from 'models/posting/gate';
import {
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import { stockValueTie } from 'models/inventory/stockReads';
import {
  postingYearMove,
  restoreYearMoves,
  yearMoveEntries,
  yearMoveOf,
} from 'models/inventory/yearMoveEntries';
import { decideBatch } from '../batches';
import { approvalsPostingGate } from '../postingGate';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { day, Goods, goods, METHODS } from './vatGoods287';

/** Open while the goods come in; `gated` on, only what was approved posts. */
let gated = false;
const gate: PostingGate = {
  ...approvalsPostingGate,
  check: (...a) =>
    (gated ? approvalsPostingGate : allowAllPostingGateForTests).check(...a),
};

const OFF = { tax: null, itemDiscountPercent: 10 };
const YEAR_END = '2026-12-31';
const LATER = '2027-06-30';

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

/** Asked for, approved and posted as one batch; what stopped it. */
async function approve(
  g: Goods,
  documents: { schemaName: string; name: string }[],
  between: () => Promise<void> = () => Promise.resolve(),
  limit?: number
): Promise<{ error?: string; posted?: number; stoppedAt?: Any; notes?: Any }> {
  // The goods come in without approvals; these entries don't.
  gated = true;
  try {
    const { batch, ...asked } = await g.write('request_batch_approval', {
      documents,
    });
    const notes = asked.postingMayRefuse ?? batch.postingMayRefuse;
    try {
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
    } catch (e) {
      return { error: (e as Error).message, notes };
    }
    await between();
    const out = await g.write('submit_batch', {
      batchId: batch.id,
      ...(limit ? { limit } : {}),
    });
    return { ...out, notes };
  } finally {
    gated = false;
  }
}

const refsOf = (docs: Doc[]) =>
  docs.map((d) => ({ schemaName: d.schemaName, name: d.name! }));
async function rejects(
  t: test.Test,
  p: Promise<unknown>,
  why: RegExp,
  label?: string
) {
  let said = 'not refused';
  try {
    await p;
  } catch (e) {
    said = (e as Error).message;
  }
  t.match(said, why, label);
}
const posted = async (g: Goods, docs: Doc[]) =>
  (
    (await g.fyo.db.getAllRaw('JournalEntry', {
      fields: ['name'],
      filters: { name: ['in', docs.map((d) => d.name!)], submitted: true },
    })) as Any[]
  ).length;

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

  test(`#301 ${m}: the two entries through one approval`, async (t) => {
    const { g, a, bill } = await start();
    t.deepEqual(await stock(g, YEAR_END), [940000, 940000], 'before');
    const [one, two] = await draft(g, bill);
    const out = await approve(g, refsOf([one, two]));
    t.equal(out.error, undefined, out.error);
    t.equal(out.notes, undefined, 'asking has nothing to say');
    t.equal(await posted(g, [one, two]), 2);
    t.deepEqual(await g.gl(one), { 632: 40000, 1561: -40000 });
    t.deepEqual(await g.gl(two), { 632: -40000, 1561: 40000 });
    t.deepEqual(await stock(g, YEAR_END), [900000, 900000], 'the year end');
    t.deepEqual(await stock(g, LATER), [540000, 540000], 'after January');
    const next = await g.ship(a, '2027-01-10', 3);
    t.equal((await g.gl(next))['632'], 270000, 'the next sale');
  });

  test(`#301 ${m}: one alone isn't approved, in either order`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    for (const alone of set) {
      const out = await approve(g, refsOf([alone]));
      t.match(out.error ?? '', /belong together/, alone.name);
      t.equal(await posted(g, set), 0);
    }
    // The later one first in the batch: they post in their own order.
    // A limit doesn't split them.
    const out = await approve(g, refsOf([set[1], set[0]]), undefined, 1);
    t.equal(out.error, undefined, out.error);
    t.equal(await posted(g, set), 2);
    t.deepEqual(await stock(g, YEAR_END), [900000, 900000]);
  });

  test(`#301 ${m}: if the later one can't post, neither does`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    const out = await approve(g, refsOf(set), async () => {
      // Approved, then January is locked before it posts.
      await setPeriodLock(g.fyo, {
        lockDate: '2027-01-31',
        approverId: 'Chủ',
        approverKind: 'human',
        reason: 'test',
      });
    });
    t.ok(out.stoppedAt, 'the batch stops');
    t.match(String(out.stoppedAt?.error), /post together: none did/);
    t.equal(out.posted, 0);
    t.equal(await posted(g, set), 0, 'neither posted');
    t.deepEqual(await stock(g, YEAR_END), [940000, 940000], 'as before');
    t.deepEqual(await stock(g, LATER), [540000, 540000]);
  });

  test(`#301 ${m}: the approval signs the bill and the entry before`, async (t) => {
    const { g, bill } = await start();
    const [one, two] = await draft(g, bill);
    const links = (d: Doc) => {
      const c = postingContent(d) as unknown as Any;
      return [c.yearMoveOf, c.yearMoveAfter];
    };
    t.deepEqual(links(one), [bill.name, undefined]);
    t.deepEqual(links(two), [bill.name, one.name]);
    const signed = postingContentHash(two);
    for (const field of ['yearMoveOf', 'yearMoveAfter'] as const) {
      const was = two[field];
      two[field] = 'another';
      t.notEqual(postingContentHash(two), signed, `${field} changed`);
      two[field] = was;
    }
    t.equal(postingContentHash(two), signed);
  });

  test(`#301 ${m}: none follows itself, or one that follows another`, async (t) => {
    // Two that name each other would load each other without end
    // (testLinkCycles.spec.ts).
    const { g, bill } = await start();
    const [one, two] = await draft(g, bill);
    for (const [doc, after] of [
      [one, two],
      [one, one],
      [two, two],
    ]) {
      const was = doc.yearMoveAfter;
      doc.yearMoveAfter = after.name;
      await rejects(t, doc.sync(), /already|isn't there any more/);
      doc.yearMoveAfter = was;
    }
    const rows = (await g.fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'yearMoveAfter'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[];
    t.deepEqual(
      rows.map((x) => x.yearMoveAfter),
      [null, one.name]
    );
  });

  test(`#301 ${m}: amounts typed over, and a set already there`, async (t) => {
    const { g, bill } = await start();
    const [one, two] = await draft(g, bill);
    await rejects(t, draft(g, bill), /is moved by .* already/, 'one set only');
    for (const [i, key] of (['debit', 'credit'] as const).entries())
      await (one.accounts as Doc[])[i].set(key, g.fyo.pesa(39000));
    await one.sync();
    const out = await approve(g, refsOf([one, two]));
    t.match(out.error ?? '', /no longer matches what/);
    t.equal(await posted(g, [one, two]), 0);
  });

  test(`#301 ${m}: what is left of a set doesn't post`, async (t) => {
    const { g, bill } = await start();
    const [one, two] = await draft(g, bill);
    const submit = async (...docs: Doc[]) => {
      for (const d of docs)
        await (
          await g.fyo.doc.getDoc('JournalEntry', d.name, {
            skipDocumentCache: true,
          })
        ).submit();
    };
    const names = [one.name!, two.name!];
    const before = await stock(g, YEAR_END);
    await rejects(
      t,
      postingYearMove(g.fyo, names, () => submit(two, one)),
      /belong together/,
      'the later one before the first'
    );
    await rejects(
      t,
      postingYearMove(g.fyo, names, () => submit(one)),
      /not all of them did\. None was posted/,
      'only the first'
    );
    t.equal(await posted(g, [one, two]), 0, 'the first went back too');
    t.deepEqual(await stock(g, YEAR_END), before);
    let twice: Any = null;
    try {
      await g.write('set_journal_links', {
        name: two.name,
        links: [{ schemaName: 'PurchaseInvoice', name: bill.name }],
      });
    } catch (e) {
      twice = e;
    }
    t.ok(twice, 'the bill is named once');
    t.match(String(twice?.message), new RegExp(bill.name!));
    // Without the later one, the first is no set.
    await (
      await g.fyo.doc.getDoc('JournalEntry', two.name, {
        skipDocumentCache: true,
      })
    ).delete();
    const out = await approve(g, refsOf([one]));
    t.match(out.error ?? '', /no longer matches what/);
    t.equal(await posted(g, [one]), 0);
  });

  test(`#301 ${m}: cancelled the later one first, then the bill`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    await rejects(t, bill.cancel(), /can't be cancelled while/, 'with drafts');
    await approve(g, refsOf(set));
    const load = async (d: Doc) => await g.fyo.doc.getDoc(d.schemaName, d.name);
    await rejects(
      t,
      (await load(bill)).cancel(),
      new RegExp(`${set[1].name!} \\(posted\\), ${set[0].name!} \\(posted\\)`)
    );
    await rejects(t, (await load(set[0])).cancel(), /Cancel .* first/);
    await (await load(set[1])).cancel();
    await (await load(set[0])).cancel();
    t.deepEqual(await stock(g, YEAR_END), [940000, 940000], 'as before them');
    t.deepEqual(await stock(g, LATER), [540000, 540000]);
    const again = await draft(g, bill);
    t.equal(again.length, 2, 'they can be drafted again');
    await rejects(t, again[0].delete(), /can't be discarded while/);
    await again[1].delete();
    await again[0].delete();
    await (await load(bill)).cancel();
    t.deepEqual(await stock(g, LATER), [600000, 600000], 'without the bill');
  });

  test(`#301 ${m}: links an older version dropped come back`, async (t) => {
    const { g, bill } = await start();
    const set = await draft(g, bill);
    await approve(g, refsOf(set));
    for (const d of set)
      await g.fyo.db.update('JournalEntry', {
        name: d.name!,
        yearMoveOf: null,
        yearMoveAfter: null,
      });
    t.deepEqual(await restoreYearMoves(g.fyo), set.map((d) => d.name!).sort());
    const rows = (await g.fyo.db.getAllRaw('JournalEntry', {
      fields: ['name', 'yearMoveOf', 'yearMoveAfter'],
      filters: { name: ['in', set.map((d) => d.name!)] },
      orderBy: 'name',
      order: 'asc',
    })) as Any[];
    t.deepEqual(
      rows.map((r) => [r.yearMoveOf, r.yearMoveAfter]),
      [
        [bill.name, null],
        [bill.name, set[0].name],
      ]
    );
    t.deepEqual(await restoreYearMoves(g.fyo), [], 'nothing to do twice');
  });
}

test('close', closeAll);
