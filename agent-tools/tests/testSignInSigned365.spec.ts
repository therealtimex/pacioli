/**
 * Issue 365: a named approver's or viewer's sign-in counts only if the
 * company's own approver key signed its row as it is in the company file.
 * Here: deciding, posting, batches, what is shown, and the second line. The
 * ways in over HTTP are in server/tests/testSignInSigned365.spec.ts.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
import { createHash } from 'crypto';
import test from 'tape';
import { makeCredential, revokeCredential } from '../../server/credentials';
import { authorizeCredential } from '../approverHttp';
import { postUiBatch } from '../approverPost';
import { describeBatch, getBatch } from '../batches';
import { runInCompany } from '../companyContext';
import { refusalFor } from '../postingGate';
import { stillSignsIn } from '../passkeyCeremonies';
import { loadPersonCredentials, signInOf } from '../personCredential';
import { runAsApprover, setAgentDraftsFor } from '../selfApproval';
import { lapseNow, signInEndOf } from '../signInEnd';
import { signInRows, signInVerifies, signatureOf } from '../signInRow';
import { closeSession, openSession, recordSale } from '../till/tillWrites';
import {
  Company,
  OWNER,
  TOKEN,
  refusal,
  told,
  withCompany,
} from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const UNVERIFIED = 'APPROVER_SIGN_IN_UNVERIFIED';
const OTHER_KEY = 'another-approver-key-for-sign-ins-365';
const digest = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const row = ({ knex }: Company, id: string) =>
  knex('ApproverCredential').where({ name: id });
/** As a version before 0.4.55 left it. */
const unsign = (c: Company, id: string) =>
  row(c, id).update({ keyId: null, signature: null });

withCompany('365: what a changed row is worth', async (t, c) => {
  const { fyo, knex, lan, minh } = c;
  const [good] = await knex('ApproverCredential').where({ name: lan });
  const [others] = await knex('ApproverCredential').where({ name: minh });
  t.equal(await signInEndOf(fyo, lan), null, 'as the owner made it: it counts');
  t.equal(await signInEndOf(fyo, 'owner'), null, 'so does the owner');
  t.equal(await signInEndOf(fyo, null), null);
  const changes: [string, Any][] = [
    ['no signature', { keyId: null, signature: null }],
    ['an empty one', { signature: '' }],
    ['one that is none', { signature: 'x' }],
    ['one that is a number', { signature: 12 }],
    ["another row's", { signature: others.signature }],
    ['another fingerprint', { tokenDigest: digest('pacioli-approver-x') }],
    ['another name', { fullName: 'Minh' }],
    ['another kind', { credentialKind: 'viewer' }],
    ['another maker', { madeBy: 'somebody' }],
    ['another day', { madeAt: '2020-01-01T00:00:00.000Z' }],
    ['a damaged column', { tokenDigest: '' }],
    ['another key named', { keyId: 'another' }],
    ['somebody who revoked it', { revokedBy: 'somebody' }],
  ];
  for (const [what, change] of changes) {
    await row(c, lan).update(change);
    t.equal((await signInEndOf(fyo, lan))?.code, UNVERIFIED, what);
    await row(c, lan).update(good);
  }
  t.equal(await signInEndOf(fyo, lan), null, 'put right again: it counts');
  await row(c, lan).delete();
  t.equal((await signInEndOf(fyo, lan))?.code, UNVERIFIED, 'no row at all');
  await knex('ApproverCredential').insert(good);
  await knex('ApproverCredential').insert({ ...good, name: 'APC-0900' });
  t.equal(
    (await signInEndOf(fyo, 'APC-0900'))?.code,
    UNVERIFIED,
    'the same row under another number'
  );

  process.env.PACIOLI_APPROVER_TOKEN = OTHER_KEY;
  t.equal(
    (await signInEndOf(fyo, lan))?.code,
    UNVERIFIED,
    "after the owner's key was replaced"
  );
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.equal(
    await told(() => c.decide('AP-none', lan)),
    'APPROVER_SURFACE_DISABLED',
    "without a key: refused, and it's the key that is missing"
  );
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
});

withCompany('365: a revoke stands, whatever the row says', async (t, c) => {
  const { fyo, knex, lan } = c;
  const [before] = await knex('ApproverCredential').where({ name: lan });
  await revokeCredential(fyo, lan, c.who);
  await row(c, lan).update(before);
  t.ok(signInVerifies(TOKEN, (await signInRows(fyo, lan))[0]), 'a good row');
  const end = await signInEndOf(fyo, lan);
  t.equal(end?.code, 'APPROVER_REVOKED', 'the row from before the revoke');
  t.ok(end?.revokedAt, 'and when');
  const id = await c.ask(await c.sale(100));
  t.equal(await told(() => c.decide(id, lan)), 'APPROVER_TOKEN_INVALID');

  // A signed row that came into the file while it is open, so that no list in
  // memory has it: the record of its revoke is read all the same.
  const late = { ...before, name: 'APC-0901' };
  await knex('ApproverCredential').insert({
    ...late,
    signature: signatureOf(TOKEN, late),
  });
  t.equal(await signInEndOf(fyo, late.name), null, 'no record: it counts');
  const [act] = await knex('ApproverAction').where({
    action: 'credential_revoke',
  });
  await knex('ApproverAction').insert({
    ...act,
    name: 'late-revoke-365',
    detail: JSON.stringify({ credential: late.name }),
  });
  t.equal((await signInEndOf(fyo, late.name))?.code, 'APPROVER_REVOKED');

  // The other way round: the row says so, and the record is gone.
  await revokeCredential(fyo, c.minh, c.who);
  await knex('ApproverAction').where({ action: 'credential_revoke' }).delete();
  t.equal((await signInEndOf(fyo, c.minh))?.code, 'APPROVER_REVOKED');
});

withCompany(
  '398: a changed sign-in, then revoked, as advised',
  async (t, c) => {
    // The revoke signs the row again, also a changed one: what it approved has
    // to stay stopped, with a reason that is true.
    const { fyo, lan } = c;
    const name = await c.sale(100);
    const id = await c.ask(name);
    await c.decide(id, lan);
    await row(c, lan).update({ madeBy: 'somebody' });
    const lapsed = async () =>
      (
        await lapseNow(fyo, {
          id,
          status: 'approved',
          approverCredential: lan,
          approverDevice: null,
        })
      )?.code;
    t.equal(await lapsed(), UNVERIFIED, 'before');
    const { lapsed: ended } = await revokeCredential(fyo, lan, c.who);
    t.deepEqual(
      ended.map((l) => l.id),
      [id],
      'the owner is told which approval ended'
    );
    t.equal(await lapsed(), 'APPROVER_REVOKED', 'and it stays ended');
    t.equal(await told(() => c.post(name)), 'APPROVAL_REQUIRED');
    t.notOk(await c.posted(name));
    t.match(
      await told(() => revokeCredential(fyo, lan, c.who)),
      /^CONFLICT/,
      'the revoke holds'
    );
  }
);

withCompany('365: who gets in, by each company key', async (t, c) => {
  const { fyo } = c;
  await loadPersonCredentials(fyo);
  const made = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Ann' },
    c.who
  );
  const { token } = made;
  const signedBy = (key: string | null) => signInOf(fyo, token, key)?.isSigned;
  t.equal(signInOf(fyo, token, TOKEN)?.person.fullName, 'Ann');
  t.equal(signedBy(TOKEN), true, 'made just now');
  t.equal(signedBy(OTHER_KEY), false, "not by another company's key");
  t.equal(signedBy(null), false, 'nor without one');

  // Another sign-in made or revoked signs nothing but itself.
  await unsign(c, made.credential.id);
  const more = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Tom' },
    c.who
  );
  await revokeCredential(fyo, more.credential.id, c.who);
  const [ann] = await signInRows(fyo, made.credential.id);
  t.equal(ann.signature, null, 'an unsigned row stays unsigned');
});

withCompany('365: the listener asks for itself', async (t, c) => {
  const { fyo } = c;
  const { token, credential } = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Ann' },
    c.who
  );
  const enter = (key: string) =>
    runInCompany(
      {
        id: 'main',
        fyo: () => fyo,
        approverToken: () => key,
        agentToken: () => undefined,
      },
      () =>
        told(async () =>
          Promise.resolve(
            authorizeCredential({ authorization: `Bearer ${token}` })
          )
        )
    );
  t.equal(await enter(TOKEN), 'accepted');
  t.equal(await enter(OTHER_KEY), 'SIGN_IN_UNVERIFIED');
  await revokeCredential(fyo, credential.id, c.who);
  t.equal(await enter(TOKEN), 'APPROVER_TOKEN_INVALID');
});

withCompany('365: deciding and posting', async (t, c) => {
  const { fyo, lan, minh } = c;
  // Approved while it counted; then the row changes.
  const first = await c.sale(100);
  const a = await c.ask(first);
  await c.decide(a, lan);
  const waiting = await c.ask(await c.sale(200));
  const no = await c.ask(await c.sale(250));
  await c.decide(no, lan, 'reject');
  await unsign(c, lan);

  t.equal(
    await told(() => c.decide(waiting, lan)),
    'SIGN_IN_UNVERIFIED',
    'nothing is decided with it'
  );
  t.equal((await c.view(waiting)).status, 'pending');
  t.equal(
    await told(() => c.decide(waiting, lan, 'reject')),
    'SIGN_IN_UNVERIFIED',
    'not rejected either'
  );

  t.equal((await c.view(no)).effectiveStatus, 'rejected', 'a rejection stays');
  t.equal((await c.view(no)).lapsed, null);

  const seen = await c.view(a);
  t.equal(seen.effectiveStatus, 'lapsed', 'the approval reads as lapsed');
  t.equal(seen.lapsed.code, UNVERIFIED);
  t.deepEqual(seen.lapsed.discarded, {
    schemaName: 'SalesInvoice',
    name: first,
  });
  const e = await refusal(() => c.post(first));
  t.equal(e.code, 'APPROVAL_REQUIRED', 'and posts nothing');
  t.equal(e.details.lapseCode, UNVERIFIED);
  t.match(e.message, /Lan's sign-in/, 'the words name the person');
  t.doesNotMatch(e.message, /batch/, 'a single one is no batch');
  t.match(e.message, /asked for again/, 'and what to do');
  t.doesNotMatch(e.message, /revoked before/, 'nobody was revoked');
  t.doesNotMatch(e.message, /request_batch_approval/, 'asking comes later');
  t.notOk(await c.posted(first));
  t.ok((await c.view(a)).lapsed.at, 'the lapse now has its time');

  const events = await fyo.db.getAllRaw('AgentApprovalEvent', {
    fields: ['kind', 'code'],
    filters: { approval: a },
  });
  t.deepEqual(events, [{ kind: 'lapsed', code: UNVERIFIED }], 'written down');

  // Asked again, and somebody whose sign-in counts approves it.
  const again = await c.ask(first);
  t.notEqual(again, a, 'asking again makes a new request');
  await c.decide(again, minh);
  await c.post(first);
  t.ok(await c.posted(first), 'which posts');

  // What was posted stays posted.
  await unsign(c, minh);
  t.equal((await c.view(again)).effectiveStatus, 'posted');
  t.equal((await c.view(again)).lapsed, null);
});

withCompany('365: the lapse holds when the row is put right', async (t, c) => {
  const { knex, lan } = c;
  const [good] = await knex('ApproverCredential').where({ name: lan });
  const name = await c.sale(100);
  const a = await c.ask(name);
  await c.decide(a, lan);
  await unsign(c, lan);
  await refusal(() => c.post(name));
  await row(c, lan).update(good);
  t.equal((await c.view(a)).effectiveStatus, 'lapsed');
  t.equal(await told(() => c.post(name)), 'APPROVAL_REQUIRED');
  t.notOk(await c.posted(name));
});

withCompany('365: a batch', async (t, c) => {
  const { fyo, lan } = c;
  const names = [await c.sale(100), await c.sale(200)];
  const batch = await c.askAll(...names);
  await c.decideAll(batch.id, lan);
  const next = await c.askAll(await c.sale(300));
  const other = [await c.sale(400), await c.sale(500)];
  const second = await c.askAll(...other);
  await c.decideAll(second.id, lan);
  const third = await c.askAll(await c.sale(600));
  await c.decideAll(third.id, lan);
  await c.tool('submit_batch', { batchId: third.id });
  await unsign(c, lan);
  const seen = async (id: string) =>
    (await describeBatch(fyo, (await getBatch(fyo, id))!)) as Any;
  t.equal((await seen(batch.id)).effectiveStatus, 'lapsed');
  t.equal((await seen(batch.id)).lapsed.code, UNVERIFIED);
  t.equal((await seen(batch.id)).lapsed.discarded.name, names[0]);
  t.equal((await seen(third.id)).effectiveStatus, 'posted');
  t.equal((await seen(third.id)).lapsed, null, 'posted before: it stays so');
  t.equal(
    await told(() => c.decideAll(next.id, lan)),
    'SIGN_IN_UNVERIFIED',
    'nothing is decided with it'
  );
  const one = await refusal(() => c.post(names[0]));
  t.equal(one.code, 'APPROVAL_REQUIRED', 'one document of it');
  t.equal(one.details.lapseCode, UNVERIFIED);
  t.match(one.message, /Lan's sign-in/);
  const all = await refusal(() =>
    c.tool('submit_batch', { batchId: batch.id })
  );
  t.equal(all.code, 'APPROVAL_REQUIRED', 'the whole batch');
  t.equal(all.details.lapseCode, UNVERIFIED);
  t.ok(all.message.includes(`Approval batch ${batch.id} lapsed`), 'its name');
  for (const name of names) t.notOk(await c.posted(name), `${name} not posted`);
  await refusal(() => c.tool('submit_batch', { batchId: second.id }));
  const kept = await fyo.db.getAllRaw('AgentApprovalEvent', {
    fields: ['code', 'referenceName'],
    filters: { approval: second.id, kind: 'lapsed' },
  });
  t.deepEqual(
    kept,
    [{ code: UNVERIFIED, referenceName: other[0] }],
    'posting the whole batch writes it down too'
  );
  const lapse = await lapseNow(fyo, {
    id: batch.id,
    status: 'approved',
    approverCredential: null,
    approverDevice: null,
  });
  t.equal(lapse?.code, UNVERIFIED, 'written down once');
  const events = await fyo.db.getAllRaw('AgentApprovalEvent', {
    fields: ['name'],
    filters: { approval: batch.id, kind: 'lapsed' },
  });
  t.equal(events.length, 1);
  t.notEqual((await c.askAll(...names)).id, batch.id, 'asked for again');
});

withCompany('365: a till session', async (t, c) => {
  const { fyo, lan, minh } = c;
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
  const key = () => ({ idempotencyKey: `till-signed-365-${++seq}-abcdefgh` });
  /** A session with one sale of 200; `cash`: the hundreds before it. */
  const open = async (cash: number) => {
    const { session } = (await openSession(fyo, {
      ...key(),
      till: 'Main till',
      openedBy: 'Dee',
      openingCount: [{ denomination: '100', count: cash }],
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
        closingCount: [{ denomination: '100', count: cash + 2 }],
        cashOut: null,
        closedBy: 'Dee',
        expectedDifference: '0',
      })) as Any;
      return closed.batch.id as string;
    };
    return { sale, close };
  };
  const { sale, close } = await open(1);
  const first = await close();
  await c.decideAll(first, lan);
  t.equal(await told(close), 'CONFLICT TILL_BATCH_APPROVED', 'it can post');
  const [good] = await row(c, lan);
  await unsign(c, lan);
  // submit_document takes no till document; the gate refuses it as well.
  const doc = await fyo.doc.getDoc('SalesInvoice', sale.invoice);
  const one = await refusal(async () => {
    try {
      await runAsApprover(() => doc.submit());
    } catch (error) {
      throw refusalFor(doc, error);
    }
  });
  t.equal(one.code, 'APPROVAL_REQUIRED', 'one sale of it');
  t.equal(one.details.lapseCode, UNVERIFIED);
  t.deepEqual(one.details.batchIds, [first]);
  t.match(one.message, /Lan's sign-in.*make them a new sign-in/);
  t.match(one.message, /then requests its batch again/);
  t.doesNotMatch(one.message, /discarded/, 'nothing was');
  const whole = await refusal(() => postUiBatch(fyo, first, 'Dee'));
  t.equal(whole.code, 'APPROVAL_REQUIRED', 'the whole session');
  t.doesNotMatch(whole.message, /discarded/);
  t.notOk(await c.posted(sale.invoice));
  // It has a way out: asked for again, and approved by somebody else.
  const second = await close();
  t.notEqual(second, first, 'a new batch');
  await c.decideAll(second);
  const { result } = (await postUiBatch(fyo, second, 'Dee')) as Any;
  t.ok(result.complete, 'and it posts');
  // core-dev: the old key put back doesn't bring the first batch back.
  await row(c, lan).update(good);
  t.equal(await signInEndOf(fyo, lan), null, 'the sign-in counts again');
  t.match(
    await told(() => postUiBatch(fyo, first, 'Dee')),
    /^APPROVAL_/,
    'never the old one'
  );

  // The same for an approver who was revoked: v0.4.62 left it stuck.
  const next = await open(3);
  const third = await next.close();
  await c.decideAll(third, minh);
  await revokeCredential(fyo, minh, { ...OWNER, reason: 'synthetic' });
  const gone = await refusal(() => postUiBatch(fyo, third, 'Dee'));
  t.match(gone.message, /APPROVER_REVOKED/);
  const fourth = await next.close();
  t.notEqual(fourth, third, 'asked for again');
  await c.decideAll(fourth);
  const again = (await postUiBatch(fyo, fourth, 'Dee')) as Any;
  t.ok(again.result.complete, 'and it posts too');
});

// Issue 408: as v0.4.64 did; from v0.4.65 to v0.4.68 it let go of them.
withCompany(
  '365: it holds its draft until that person is revoked',
  async (t, c) => {
    const { fyo, lan } = c;
    const [one, two] = [await c.sale(100), await c.sale(200)];
    await c.decide(await c.ask(one), lan);
    const batch = await c.askAll(two);
    await c.decideAll(batch.id, lan);
    const discard = (name: string) =>
      c.tool('discard_draft', { schemaName: 'SalesInvoice', name });
    for (const name of [one, two])
      t.equal(
        await told(() => discard(name)),
        'CONFLICT',
        'approved: it holds'
      );
    await unsign(c, lan);
    for (const name of [one, two])
      t.equal(await told(() => discard(name)), 'CONFLICT', 'it still does');
    await revokeCredential(fyo, lan, { ...OWNER, reason: 'synthetic' });
    for (const name of [one, two]) {
      await discard(name);
      t.notOk(await fyo.db.exists('SalesInvoice', name), 'discarded');
    }
  }
);

withCompany('365: a discard ends such an approval for good', async (t, c) => {
  const { fyo, lan } = c;
  const [good] = await row(c, lan);
  const [two, three] = [await c.sale(200), await c.sale(300)];
  const batch = await c.askAll(two, three);
  await c.decideAll(batch.id, lan);
  await unsign(c, lan);
  // Changed since: it isn't what was approved, so nothing holds it.
  const doc = await fyo.doc.getDoc('SalesInvoice', two);
  await (doc.items as Any[])[0].set('quantity', 2);
  await doc.sync();
  await c.tool('discard_draft', { schemaName: 'SalesInvoice', name: two });
  // As when the owner's old key is put back.
  await row(c, lan).update(good);
  t.equal(await signInEndOf(fyo, lan), null, 'the sign-in counts again');
  t.match(await told(() => c.post(three)), /^APPROVAL_REQUIRED/);
  const whole = () => c.tool('submit_batch', { batchId: batch.id });
  t.match(await told(whole), /^APPROVAL_REQUIRED/);
  t.notOk(await c.posted(three), 'the approval does not');
});

withCompany('365: no passkey and no drafts for it', async (t, c) => {
  const { fyo, lan, minh } = c;
  const set = (value: string) =>
    setAgentDraftsFor(fyo, { value, ...OWNER, reason: 'synthetic' });
  await stillSignsIn(fyo, lan);
  await unsign(c, lan);
  t.equal(
    await told(() => stillSignsIn(fyo, lan)),
    'CONFLICT SIGN_IN_UNVERIFIED',
    'the owner who lets their passkey in stays signed in'
  );
  t.equal(
    await told(() => stillSignsIn(fyo, 'APC-9999')),
    'CONFLICT SIGN_IN_ENDED'
  );
  t.equal(await told(() => set(lan)), `VALIDATION_ERROR ${UNVERIFIED}`);
  t.equal((await set(minh)).value, minh, 'one that counts: as before');
});

withCompany('365: without an approver key nothing posts', async (t, c) => {
  const { fyo, lan } = c;
  const [one, two] = [await c.sale(100), await c.sale(200)];
  await c.decide(await c.ask(one), lan);
  const batch = await c.askAll(two);
  await c.decideAll(batch.id, lan);
  await unsign(c, lan);
  delete process.env.PACIOLI_APPROVER_TOKEN;
  try {
    t.equal(await signInEndOf(fyo, lan), null, 'nothing can be told');
    for (const post of [() => c.post(one), () => c.post(two)])
      t.equal(await told(post), 'APPROVER_SURFACE_DISABLED');
    const whole = () => c.tool('submit_batch', { batchId: batch.id });
    t.match(await told(whole), /^APPROVAL_INVALID/, 'its signature is asked');
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  }
  for (const name of [one, two]) t.notOk(await c.posted(name), name);
});

test('365: the approver key is put back', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.end();
});
