/**
 * Issue 258: under an approval rule (#359) the date printed on the invoice is
 * signed as well: changed while the named approver has it, or after the yes,
 * the request is out of date. Synthetic data (rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import test from 'tape';
import { company, refusal, rule } from './rulesCompany359';

const PI = 'PurchaseInvoice';
const DEC = '2026-12-28';
const JAN = '2027-01-04';

test('under a rule: the date changes while it waits, and after the yes', async (t) => {
  const c = await company('Vietnam');
  await c.rules(rule([c.lan], '100000', { schemaName: PI, action: 'submit' }));
  const bill = async () => {
    const { name } = await c.tool('create_draft_purchase_invoice', {
      party: 'Seller',
      date: '2026-07-03',
      invoiceDate: DEC,
      items: [{ item: 'Service', quantity: 1, rate: '300000', tax: null }],
    });
    return name as string;
  };
  const move = async (name: string) => {
    await new Promise((r) => setTimeout(r, 5));
    const doc = await c.fyo.doc.getDoc(PI, name);
    await doc.setAndSync({ invoiceDate: JAN });
  };
  const waiting = await bill();
  const id = await c.ask(waiting, PI);
  const alone = await refusal(() => c.decide(id));
  t.notEqual(alone.code, 'accepted', 'the owner alone: the rule counts');
  await move(waiting);
  const e = await refusal(() => c.decide(id, c.lan));
  t.equal(e.code, 'APPROVAL_STALE', 'the approver’s yes is refused');
  t.ok(e.message.includes(DEC) && e.message.includes(JAN), e.message);

  const approved = await bill();
  await c.decide(await c.ask(approved, PI), c.lan);
  await move(approved);
  const no = await refusal(() => c.post(approved, PI));
  t.equal(no.code, 'APPROVAL_STALE', 'after the yes: doesn’t post');
  t.ok(no.message.includes(DEC) && no.message.includes(JAN), no.message);
  t.notOk(await c.posted(approved, PI), 'nothing posted');
  await c.decide(await c.ask(approved, PI), c.lan);
  await c.post(approved, PI);
  t.ok(await c.posted(approved, PI), 'asked again: posts');
  await c.fyo.close();
});
