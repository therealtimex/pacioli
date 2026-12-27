/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 379: a goods return without a bill and a debit note at another price,
 * both still drafts. Whoever approves the second one has the question in
 * front of them, in every order and in a batch, and the way out works. Drafts
 * from before the update don't post while it stands. With the posting gate.
 * Synthetic (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { makeCredential } from '../../server/credentials';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { OTHER_GOODS_ASKED } from '../draftedBefore';
import { approvalsPostingGate } from '../postingGate';
import { P, refused } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll, TOKEN } from './vatCompany287';
import { day, goods, METHODS, VAT } from './vatGoods287';

const PI = 'PurchaseInvoice';
const KINDS = ['household', 'tt133'];
const human = {
  approverId: 'Chủ',
  approverKind: 'human' as const,
  reason: 'thử',
};
interface Asked {
  schemaName: string;
  name: string;
  warnings: Any[];
  id?: string;
}

/** 4 at 100,000 and 4 at 120,000; the bill is for 4 and 2. */
async function start(method: Any, kind: Any) {
  let isOn = false;
  const g = (await goods(method, kind, {
    ...approvalsPostingGate,
    check: (r: Any, f: Any) =>
      isOn
        ? approvalsPostingGate.check(r, f)
        : Promise.resolve({ allow: true, ref: 'setup' }),
  } as Any)) as Any;
  const item = await g.item();
  const { name: receipt } = await g.receive(
    [
      { item, quantity: 4, rate: 100000 },
      { item, quantity: 4, rate: 120000 },
    ],
    '2026-12-01'
  );
  const doc = await g.fyo.doc.getDoc(P, receipt);
  const [, dear] = doc.items.map((l: Any) => l.name);
  const bill = await g.post(
    PI,
    {
      party: 'NCC',
      date: day('2026-12-02'),
      account: g.acc('331'),
      backReference: receipt,
    },
    [
      [4, 100000],
      [2, 120000],
    ].map(([quantity, rate]) => ({
      item,
      account: g.acc('3389'),
      quantity,
      rate,
      tax: VAT,
    }))
  );
  isOn = true;
  const made = (schemaName: string, d: Any): Asked => ({
    schemaName,
    name: d.name,
    warnings: (d.warnings ?? []).filter((w: Any) =>
      ['OTHER_GOODS_BACK', 'NOTE_WAITS'].includes(w.code)
    ),
  });
  /** At 120,000, which no bill was for. */
  const back = async (quantity = 1) =>
    made(
      P,
      await g.write('draft_stock_return', {
        against: { schemaName: P, name: receipt },
        lines: [{ line: dear, quantity }],
        date: '2026-12-10',
      })
    );
  /** 1 at 100,000. */
  const note = async () =>
    made(
      PI,
      await g.write('create_draft_credit_note', {
        invoiceType: PI,
        invoice: bill.name,
        date: '2026-12-10',
        returnReason: 'trả lại',
        lines: [{ item, line: 1, quantity: 1 }],
      })
    );
  const of = ({ schemaName, name }: Asked) => ({ schemaName, name });
  const ask = async (d: Asked) => {
    const { approval } = await g.write('request_approval', of(d));
    d.id = approval.id;
  };
  const page = async (d: Asked) =>
    (await g.read('get_approval', { id: d.id })).goodsBack;
  const decide = (d: Asked, decision: 'approve' | 'reject') =>
    decideApproval(g.fyo, d.id!, { ...human, decision }, TOKEN);
  const post = (d: Asked) => g.write('submit_document', of(d));
  const discard = (d: Asked) => g.write('discard_draft', of(d));
  const forNote = async (n: Asked) => {
    const { drafts } = await g.write('draft_stock_return_for_note', {
      invoiceType: PI,
      note: n.name,
      date: '2026-12-10',
    });
    return { schemaName: P, name: drafts[0].name, warnings: [] } as Asked;
  };
  const books = async () => {
    const b = await g.balances('1561', '3389');
    return ['1561', '3389'].map((a) => Math.round(Number(b[a] ?? 0) / 1000));
  };
  /** As if the file had been updated just now. */
  const update = async () => {
    const name = OTHER_GOODS_ASKED;
    if (await g.fyo.db.exists(ModelNameEnum.PatchRun, name))
      await g.fyo.db.delete(ModelNameEnum.PatchRun, name);
    const at = new Date(Date.now() + 1000).toISOString();
    await g.fyo.db.insert(ModelNameEnum.PatchRun, {
      name,
      created: at,
      modified: at,
      createdBy: 'test',
      modifiedBy: 'test',
    });
    await new Promise((r) => setTimeout(r, 1100));
  };
  return {
    g,
    of,
    back,
    note,
    ask,
    page,
    decide,
    post,
    discard,
    forNote,
    books,
    update,
  };
}
type Books = Awaited<ReturnType<typeof start>>;

/** What the page says of the other one, in three languages. */
const asks = (t: Any, said: Any, other: Asked, what: string) => {
  const words = said?.waiting?.words ?? said?.words;
  for (const lang of ['en', 'vi', 'pl'])
    for (const its of [words?.[lang] ?? '', said?.above?.[lang] ?? ''])
      t.ok(
        its.includes(other.name) && !/[{}]|undefined|NaN/.test(its),
        `${what}, ${lang}: ${its}`
      );
  t.match(words?.en ?? '', /Are they the same goods\?/);
  t.notOk(/If more went back/.test(words?.en ?? ''), 'no rest: 1 against 1');
};
const both = async (c: Books, first: 'back' | 'note') => {
  const x = await c[first]();
  const y = await c[first === 'back' ? 'note' : 'back']();
  return [x, y];
};

for (const kind of KINDS)
  for (const method of METHODS)
    for (const first of ['back', 'note'] as const) {
      const what = `${kind}, ${method}, the ${first} first`;

      test(`${what}: both asked, then both approved`, async (t) => {
        const c = await start(method, kind);
        const [x, y] = await both(c, first);
        t.deepEqual(x.warnings, [], 'the first has nothing to ask');
        t.deepEqual(y.warnings[0]?.drafts, [x.name], 'the second one does');
        t.match(y.warnings[0].message, /^Ask the Human: /);
        await c.ask(x);
        await c.ask(y);
        asks(t, await c.page(x), y, 'on the first page');
        asks(t, await c.page(y), x, 'on the second page');
        // Other goods: both are approved, and both post.
        for (const d of [x, y]) await c.decide(d, 'approve');
        for (const d of [x, y]) await c.post(d);
        const through = async (its: Books, d: Asked) => {
          await its.ask(d);
          await its.decide(d, 'approve');
          await its.post(d);
        };
        await through(c, await c.forNote(first === 'note' ? x : y));
        // Entered one after the other, the debit note and its return first.
        const right = await start(method, kind);
        const note = await right.note();
        await through(right, note);
        await through(right, await right.forNote(note));
        await through(right, await right.back());
        t.deepEqual(await c.books(), await right.books(), 'as one by one');
        t.equal((await c.books())[1], -120, 'one has no bill yet');
      });

      test(`${what}: approved before the other is drafted`, async (t) => {
        const c = await start(method, kind);
        const x = await c[first]();
        await c.ask(x);
        const alone = await c.page(x);
        t.notOk(alone?.waiting ?? alone?.above, 'nothing to ask yet');
        await c.decide(x, 'approve');
        const y = await c[first === 'back' ? 'note' : 'back']();
        t.deepEqual(y.warnings[0]?.drafts, [x.name]);
        await c.ask(y);
        asks(t, await c.page(y), x, 'the one approved second');
      });

      test(`${what}: one batch`, async (t) => {
        const c = await start(method, kind);
        const [x, y] = await both(c, first);
        const { batch } = await c.g.write('request_batch_approval', {
          documents: [x, y].map(c.of),
        });
        const its = (d: Asked) =>
          batch.goodsBacks?.find((b: Any) => b.name === d.name);
        asks(t, its(x), y, 'the first');
        asks(t, its(y), x, 'the second');
        const yes = { ...human, decision: 'approve' as const };
        await decideBatch(c.g.fyo, batch.id, yes, TOKEN);
        const { posted } = await c.g.write('submit_batch', {
          batchId: batch.id,
        });
        t.equal(posted, 2, 'other goods: both post');
      });

      test(`${what}: drafts from before the update`, async (t) => {
        const c = await start(method, kind);
        const [x, y] = await both(c, first);
        for (const d of [x, y]) await c.ask(d);
        for (const d of [x, y]) await c.decide(d, 'approve');
        const was = await c.books();
        await c.update();
        for (const d of [x, y]) {
          const { message } = await refused(() => c.post(d));
          t.match(
            message,
            /when Pacioli began to ask whether they are the same goods/
          );
          t.match(
            message,
            /discard it .* and draft it again with the same lines/
          );
        }
        t.deepEqual(await c.books(), was, 'nothing was posted');
        // As it says.
        for (const d of [x, y]) await c.discard(d);
        const again = await both(c, first);
        for (const d of again) await c.ask(d);
        asks(t, await c.page(again[1]), again[0], 'then it asks');
        for (const d of again) await c.decide(d, 'approve');
        for (const d of again) await c.post(d);
        t.pass('and both post');
      });
    }

for (const kind of KINDS)
  for (const method of METHODS)
    for (const isApproved of [false, true])
      test(`${kind}, ${method}: the same goods, the return was ${
        isApproved ? 'approved' : 'asked'
      }`, async (t) => {
        const c = await start(method, kind);
        const wrong = await c.back();
        await c.ask(wrong);
        if (isApproved) await c.decide(wrong, 'approve');
        const note = await c.note();
        await c.ask(note);
        asks(t, await c.page(note), wrong, 'it asks');
        // As it says: the return is rejected and discarded, the note approved.
        const held = await refused(() => c.discard(wrong));
        if (isApproved) {
          t.match(held.message, /alone in a batch/, 'how to reject that one');
          const { batch } = await c.g.write('request_batch_approval', {
            documents: [c.of(wrong)],
          });
          const no = { ...human, decision: 'reject' as const };
          await decideBatch(c.g.fyo, batch.id, no, TOKEN);
        } else await c.decide(wrong, 'reject');
        await c.discard(wrong);
        t.notOk((await c.page(note))?.words, 'nothing to ask any more');
        await c.decide(note, 'approve');
        await c.post(note);
        const own = await c.forNote(note);
        await c.ask(own);
        await c.decide(own, 'approve');
        await c.post(own);
        t.equal(
          (await c.books())[1],
          -240,
          'only goods without a bill are open'
        );
      });

// The way Month end names once both are posted, for the same goods.
for (const kind of KINDS)
  for (const method of METHODS)
    test(`${kind}, ${method}: both posted, then put right`, async (t) => {
      const c = await start(method, kind);
      const through = async (d: Asked) => {
        await c.ask(d);
        await c.decide(d, 'approve');
        await c.post(d);
      };
      const cancel = async (d: Asked) => {
        const { approval } = await c.g.write('request_approval', {
          ...c.of(d),
          action: 'cancel',
        });
        d.id = approval.id;
        await c.decide(d, 'approve');
        await c.g.write('cancel_document', c.of(d));
      };
      const [wrong, note] = await both(c, 'back');
      await through(wrong);
      await through(note);
      let last = note;
      try {
        await cancel(wrong);
      } catch (error) {
        t.match(String((error as Error).message), new RegExp(note.name));
        await cancel(note);
        await cancel(wrong);
        last = await c.note();
        await through(last);
      }
      t.comment(last === note ? 'the note stood' : 'the note went first');
      await through(await c.forNote(last));
      t.equal((await c.books())[1], -240, 'only goods without a bill are open');
    });

for (const kind of KINDS)
  for (const method of METHODS)
    for (const first of ['back', 'note'] as const)
      test(`${kind}, ${method}, the ${first} first: more went back`, async (t) => {
        const c = await start(method, kind);
        const REST =
          /If more went back than the debit note is for, have the rest/;
        const x = first === 'back' ? await c.back(2) : await c.note();
        const y = first === 'back' ? await c.note() : await c.back(2);
        const [wrong, note] = first === 'back' ? [x, y] : [y, x];
        t.match(y.warnings[0].message, REST);
        t.match(
          y.warnings[0].message,
          /and the rest, if more went back, again/
        );
        for (const d of [wrong, note]) {
          await c.ask(d);
          const said = await c.page(d);
          t.match((said.waiting?.words ?? said.words).en, REST, d.name);
        }
        // As it says.
        await c.decide(wrong, 'reject');
        await c.discard(wrong);
        await c.decide(note, 'approve');
        await c.post(note);
        for (const make of [() => c.forNote(note), () => c.back(1)]) {
          const d = await make();
          t.deepEqual(d.warnings, [], 'nothing to ask any more');
          await c.ask(d);
          await c.decide(d, 'approve');
          await c.post(d);
        }
        t.equal((await c.books())[1], -120, 'both went back, 1 has no bill');
      });

// Whoever approved it: the refused draft goes, and the next one posts.
for (const by of ['owner', 'named', 'delegate', 'batch, named'])
  for (const schemaName of [P, PI])
    for (const isTried of [true, false])
      test(`an old ${schemaName}, ${by}, ${
        isTried ? 'posting tried' : 'never tried'
      }`, async (t) => {
        const c = await start('FIFO', 'household');
        const { fyo } = c.g;
        const lan = by.includes('named')
          ? (
              await makeCredential(fyo, { kind: 'approver', fullName: 'Lan' }, {
                ...human,
                credential: 'owner',
              } as Any)
            ).credential
          : null;
        const who = {
          ...human,
          approverId: lan ? 'Lan' : human.approverId,
          approverKind: (by === 'delegate' ? 'delegate' : 'human') as Any,
        };
        const decided = async (d: Asked, decision: Any, inBatch: boolean) => {
          if (!inBatch) {
            if (!d.id || decision === 'approve') await c.ask(d);
            return decideApproval(
              fyo,
              d.id!,
              { ...who, decision },
              TOKEN,
              lan?.id ?? undefined
            );
          }
          const { batch } = await c.g.write('request_batch_approval', {
            documents: [c.of(d)],
          });
          d.id = batch.id;
          return decideBatch(
            fyo,
            batch.id,
            { ...who, decision },
            TOKEN,
            lan?.id ?? undefined
          );
        };
        const inBatch = by.startsWith('batch');
        const [back, note] = await both(c, 'back');
        const [old, other] = schemaName === P ? [back, note] : [note, back];
        await decided(old, 'approve', inBatch);
        await c.update();
        const post = (d: Asked) =>
          inBatch ? c.g.write('submit_batch', { batchId: d.id }) : c.post(d);
        if (isTried) {
          const why = inBatch
            ? JSON.stringify(await post(old).catch((e: Error) => e.message))
            : (await refused(() => post(old))).message;
          t.match(why, /when Pacioli began to ask/, 'not posted');
        } else {
          // Its approval holds it. To ask for it again, as that refusal says,
          // is refused too, and that one names the way that ends.
          const { message } = await refused(() => c.discard(old));
          t.match(message, /ask for this draft alone/);
          const asked = c.g.write('request_batch_approval', {
            documents: [c.of(old)],
          });
          t.match(
            await asked.then(
              () => 'asked',
              (e: Error) => e.message
            ),
            /an approval holds it, call submit_document or submit_batch first/
          );
          await post(old).catch(() => null);
        }
        await c.discard(old);
        const again = schemaName === P ? await c.back() : await c.note();
        t.deepEqual(again.warnings[0]?.drafts, [other.name], 'it asks');
        await decided(again, 'approve', inBatch);
        await post(again);
        const doc = await fyo.doc.getDoc(schemaName, again.name);
        t.ok(doc.submitted, 'and posts');
      });

test('a new company has the time of the update before its drafts', async (t) => {
  const c = await start('FIFO', 'household');
  const at = async (schemaName: string, name: string) =>
    Date.parse(
      (
        (await c.g.fyo.db.getAllRaw(schemaName, {
          fields: ['created'],
          filters: { name },
        })) as { created: string }[]
      )[0]?.created
    );
  const update = await at(ModelNameEnum.PatchRun, OTHER_GOODS_ASKED);
  const { name } = await c.back();
  t.ok(update <= (await at(P, name)), 'so none of them is an old one');
});

for (const method of METHODS)
  test(`${method}: no question between drafts`, async (t) => {
    const c = await start(method, 'tt133');
    await c.update();
    const x = await c.back();
    t.deepEqual(x.warnings, [], 'alone');
    await c.ask(x);
    await c.decide(x, 'approve');
    await c.post(x);
    t.pass('and it posts');
  });

test('close', closeAll);
