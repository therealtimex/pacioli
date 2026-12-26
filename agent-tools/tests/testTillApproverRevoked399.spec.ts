/**
 * Issue 399: a till session that a named approver approved, and whose sign-in
 * was revoked before it was posted. It posts nothing any more, so it can be
 * asked for again; before, it was stuck, and the till with it.
 *
 * All names and figures are made up (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { revokeCredential } from '../../server/credentials';
import { postUiBatch } from '../approverPost';
import { describeBatch, getBatch } from '../batches';
import { closeSession, openSession, recordSale } from '../till/tillWrites';
import { OWNER, refusal, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

withCompany('399: a revoked approver’s till session', async (t, c) => {
  const { fyo, lan } = c;
  const item = await fyo.doc.getDoc('Item', 'Service');
  await item.setAndSync('rate', fyo.pesa(100));
  const [{ name: location }] = (await fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  await c.tool('set_till_settings', {
    till: 'Main till',
    customer: 'Buyer',
    location,
  });
  let seq = 0;
  const key = () => ({ idempotencyKey: `till-revoked-399-${++seq}-abcdefgh` });
  const { session } = (await openSession(fyo, {
    ...key(),
    till: 'Main till',
    openedBy: 'Dee',
    openingCount: [{ denomination: '100', count: 1 }],
  })) as Any;
  const id = String(session.name ?? session.id ?? session);
  const { sale } = (await recordSale(fyo, id, {
    ...key(),
    draftedBy: 'Dee',
    customer: 'Buyer',
    lines: [{ item: 'Service', quantity: 2 }],
    payments: [{ method: 'Cash', amount: '200' }],
  })) as Any;
  const close = async () => {
    const closed = (await closeSession(fyo, id, {
      ...key(),
      closingCount: [{ denomination: '100', count: 3 }],
      cashOut: null,
      closedBy: 'Dee',
      expectedDifference: '0',
    })) as Any;
    return closed.batch.id as string;
  };
  const reads = async (batch: string) =>
    (
      (await describeBatch(fyo, (await getBatch(fyo, batch))!, {
        checkCurrent: true,
      })) as Any
    ).effectiveStatus;

  const first = await close();
  await c.decideAll(first, lan);
  t.equal(
    await told(close),
    'CONFLICT TILL_BATCH_APPROVED',
    'while the approval stands, it is posted, not asked for again'
  );
  await revokeCredential(fyo, lan, { ...OWNER, reason: 'synthetic' });
  t.equal(await reads(first), 'lapsed');
  const no = await refusal(() => postUiBatch(fyo, first, 'Dee'));
  t.match(no.message, /APPROVER_REVOKED/, 'it posts nothing');

  const second = await close();
  t.notEqual(second, first, 'asked for again: a new batch');
  t.equal(await reads(second), 'pending', 'which waits for somebody');
  const post = (batch: string) => told(() => postUiBatch(fyo, batch, 'Dee'));
  t.match(await post(second), /^APPROVAL_/, 'not before');
  t.notOk(await c.posted(sale.invoice));
  await c.decideAll(second);
  const { result } = (await postUiBatch(fyo, second, 'Dee')) as Any;
  t.ok(result.complete, 'approved by somebody else, it posts');
  t.ok(await c.posted(sale.invoice));
  t.match(await post(first), /^APPROVAL_/, 'the old: never');
});
