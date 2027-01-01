/**
 * v0.4.100 (the bookkeeper's check of v0.4.98): an approved cancel that
 * Pacioli then refuses is written down on its approval, as a refused submit
 * is (lapse.ts). Before, `submitRefusals` stayed empty and the owner saw
 * "approved" with nothing to say why nothing happened.
 *
 * All names and figures are made up.
 */
import { setPeriodLock } from 'models/closing/periodLock';
import { describeBatch, getBatch } from '../batches';
import { dateToISO } from '../money';
import { Company, refusal, rule, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SALE = 'SalesInvoice';
const CANCEL = { action: 'cancel' };

function steps(c: Company) {
  return {
    posted: async (total: number) => {
      const name = await c.sale(total);
      const id = await c.ask(name);
      await c.decide(id);
      await c.post(name);
      return { name, id };
    },
    /** A payment of the invoice: its cancel is refused while it stands. */
    paid: async (name: string, amount: number) => {
      const pay = await c.payment('Receive', amount, {
        for: [
          {
            referenceType: SALE,
            referenceName: name,
            amount: c.fyo.pesa(amount),
          },
        ],
      });
      await c.decide(await c.ask(pay, 'Payment'));
      await c.post(pay, 'Payment');
      return pay;
    },
    undo: (name: string, schemaName = SALE) =>
      c.tool('cancel_document', { schemaName, name }),
    kept: async (id: string) =>
      (await c.view(id)).submitRefusals.map((r: Any) => [
        r.schemaName,
        r.name,
        r.code,
        r.message,
      ]),
  };
}

withCompany(
  'an approved cancel that is refused says so on its approval, and cancels once the cause is gone',
  async (t, c) => {
    const x = steps(c);
    const { name, id: posting } = await x.posted(300);
    const id = await c.ask(name, SALE, CANCEL);

    const early = await refusal(() => x.undo(name));
    t.equal(early.code, 'APPROVAL_PENDING', 'not approved yet');
    t.deepEqual(await x.kept(id), [], 'its own refusal is not written down');

    await c.decide(id);
    const pay = await x.paid(name, 300);
    const e = await refusal(() => x.undo(name));
    t.ok(e.message.includes(pay), `refused for the payment: ${e.code}`);
    t.deepEqual(
      await x.kept(id),
      [[SALE, name, e.code, e.message]],
      'kept with the words the agent got'
    );
    t.deepEqual(
      await x.kept(posting),
      [],
      'not on the approval that posted it'
    );
    const v = await c.view(id);
    t.deepEqual(
      [v.status, v.effectiveStatus, v.lapsed, v.posted],
      ['approved', 'approved', null, null],
      'the approval stands as it was'
    );

    await refusal(() => x.undo(name));
    t.equal((await x.kept(id)).length, 2, 'each try, as for a submit');

    await c.decide(await c.ask(pay, 'Payment', CANCEL));
    await x.undo(pay, 'Payment');
    await x.undo(name);
    const done = await c.view(id);
    t.equal(done.effectiveStatus, 'posted', 'the same approval cancels it');
    t.equal(done.submitRefusals.length, 2, 'and nothing is added');
  }
);

withCompany(
  'nothing is written for a cancel that no approval covers',
  async (t, c) => {
    const x = steps(c);
    const { name, id: posting } = await x.posted(300);
    await x.paid(name, 300);
    await refusal(() => x.undo(name));
    t.deepEqual(await x.kept(posting), [], 'never asked for');

    const other = await x.posted(200);
    const no = await c.ask(other.name, SALE, CANCEL);
    await c.decide(no, 'owner', 'reject');
    await x.paid(other.name, 200);
    await refusal(() => x.undo(other.name));
    t.deepEqual(await x.kept(no), [], 'rejected');
  }
);

withCompany(
  'a month closed since: kept too, and it cancels once it is open again',
  async (t, c) => {
    const x = steps(c);
    const { name } = await x.posted(100);
    const id = await c.ask(name, SALE, CANCEL);
    await c.decide(id);
    const sale = (await c.fyo.doc.getDoc(SALE, name)) as Any;
    const day = (dateToISO(sale.date as Date) as string).slice(0, 10);
    const lock = (lockDate: string | null) =>
      setPeriodLock(c.fyo, {
        lockDate,
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'made up for this spec',
        reopen: !lockDate,
      });
    await lock(day);
    const e = await refusal(() => x.undo(name));
    t.equal(e.code, 'PERIOD_LOCKED');
    t.deepEqual(await x.kept(id), [[SALE, name, e.code, e.message]]);
    t.equal((await c.view(id)).effectiveStatus, 'approved');
    await lock(null);
    await x.undo(name);
    t.equal((await c.view(id)).effectiveStatus, 'posted');
  }
);

withCompany(
  'a batch that stops half way names what is refused, until a later try posts it',
  async (t, c) => {
    const names = [await c.sale(100), await c.sale(200), await c.sale(300)];
    const { id } = await c.askAll(...names);
    await c.decideAll(id);
    const account = await c.fyo.doc.getDoc(
      'Account',
      String(((await c.fyo.doc.getDoc(SALE, names[1])) as Any).items[0].account)
    );
    const view = async () =>
      (await describeBatch(c.fyo, (await getBatch(c.fyo, id))!, {})) as Any;
    const shown = (v: Any) => [
      v.effectiveStatus,
      v.posted,
      (v.stillRefused ?? []).map((r: Any) => r.name),
    ];
    const send = (more: Any = {}) =>
      c.tool('submit_batch', { batchId: id, ...more });

    await send({ limit: 1 });
    t.deepEqual(shown(await view()), ['partly-posted', 1, []], 'one posted');
    await account.setAndSync('disabled', true);
    const first = await send();
    t.equal(first.stoppedAt?.name, names[1], 'it stops at the second');
    await send();
    const v = await view();
    t.deepEqual(
      shown(v),
      ['partly-posted', 1, [names[1]]],
      'named once, though tried twice'
    );
    t.equal(v.submitRefusals.length, 2);
    t.equal(v.stillRefused[0].at, v.submitRefusals[1].at, 'the last try');
    await account.setAndSync('disabled', false);
    await send({ limit: 1 });
    const later = await view();
    t.deepEqual(
      shown(later),
      ['partly-posted', 2, []],
      'posted by a later try: gone, though one is left'
    );
    t.equal(later.submitRefusals.length, 2, 'the record stays');
  }
);

withCompany(
  'a cancel approved under rules that ask for somebody else now: not on it',
  async (t, c) => {
    const x = steps(c);
    const { name } = await x.posted(700);
    const first = await c.ask(name, SALE, CANCEL);
    await c.decide(first);
    await c.rules(rule([c.lan], '500', { schemaName: SALE, ...CANCEL }));
    const second = await c.ask(name, SALE, CANCEL);
    t.notEqual(second, first);
    const pay = await x.paid(name, 700);
    await refusal(() => x.undo(name));
    t.deepEqual(await x.kept(first), [], 'it would not have cancelled it');
    // It can be approved only while nothing stands in its way.
    await c.decide(await c.ask(pay, 'Payment', CANCEL));
    await x.undo(pay, 'Payment');
    await c.decide(second, c.lan);
    await x.paid(name, 700);
    await refusal(() => x.undo(name));
    t.deepEqual(await x.kept(first), [], 'still not');
    t.equal((await x.kept(second)).length, 1, 'but on the one that would');
  }
);

withCompany(
  'two approved batches with the same draft: the one that was sent says why it stopped',
  async (t, c) => {
    const both = await c.sale(900);
    const older = (await c.askAll(both, await c.sale(100))).id;
    await c.decideAll(older);
    const newer = (await c.askAll(both, await c.sale(200))).id;
    await c.decideAll(newer);
    const alone = await c.ask(both);
    await c.decide(alone);
    const sale = (await c.fyo.doc.getDoc(SALE, both)) as Any;
    const account = await c.fyo.doc.getDoc('Account', sale.items[0].account);
    const still = async (id: string) => {
      const v = (await describeBatch(
        c.fyo,
        (await getBatch(c.fyo, id))!,
        {}
      )) as Any;
      return [
        v.submitRefusals.length,
        (v.stillRefused ?? []).map((r: Any) => r.name),
      ];
    };
    await account.setAndSync('disabled', true);
    await c.tool('submit_batch', { batchId: older });
    t.deepEqual(await still(older), [1, [both]], 'the older, sent');
    t.deepEqual(await still(newer), [0, []], 'nobody tried the newer');
    t.deepEqual((await c.view(alone)).submitRefusals, [], 'nor the single');
    await c.tool('submit_batch', { batchId: newer });
    t.deepEqual(await still(newer), [1, [both]], 'the newer, sent');
    t.deepEqual(await still(older), [1, [both]]);
    await refusal(() => c.post(both));
    t.equal(
      (await c.view(alone)).submitRefusals.length,
      1,
      'posted by itself: the single one'
    );

    await c.tool('update_draft_invoice', {
      schemaName: SALE,
      name: both,
      party: 'Buyer',
      date: '2026-03-02',
      items: [{ item: 'Service', quantity: 1, rate: '901.00', tax: null }],
    });
    t.deepEqual(await still(older), [1, []], 'edited: not as approved');
  }
);

withCompany(
  'refused, then posted by a call that broke off, and cancelled since: not named',
  async (t, c) => {
    const name = await c.sale(900);
    const { id } = await c.askAll(name, await c.sale(100));
    await c.decideAll(id);
    const sale = (await c.fyo.doc.getDoc(SALE, name)) as Any;
    const account = await c.fyo.doc.getDoc('Account', sale.items[0].account);
    const still = async () =>
      (
        ((await describeBatch(c.fyo, (await getBatch(c.fyo, id))!, {})) as Any)
          .stillRefused ?? []
      ).length;
    await account.setAndSync('disabled', true);
    await c.tool('submit_batch', { batchId: id });
    t.equal(await still(), 1);
    await account.setAndSync('disabled', false);
    await c.tool('submit_batch', { batchId: id, limit: 1 });
    await c
      .knex('AgentApprovalBatchItem')
      .where({ referenceName: name })
      .update({ consumedAt: null });
    t.equal(await still(), 0, 'posted, though not marked');
    await c.decide(await c.ask(name, SALE, CANCEL));
    await c.tool('cancel_document', { schemaName: SALE, name });
    t.equal(await still(), 0, 'nor once it is cancelled');
  }
);
