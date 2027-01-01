/**
 * v0.4.100 (the bookkeeper's check of v0.4.98): an approved cancel that
 * Pacioli then refuses is written down on its approval, as a refused submit
 * is (lapse.ts). Before, `submitRefusals` stayed empty and the owner saw
 * "approved" with nothing to say why nothing happened.
 *
 * All names and figures are made up.
 */
import { setPeriodLock } from 'models/closing/periodLock';
import { dateToISO } from '../money';
import { Company, refusal, withCompany } from './rulesCompany359';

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
