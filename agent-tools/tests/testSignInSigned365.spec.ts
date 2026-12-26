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
import { stillSignsIn } from '../passkeyCeremonies';
import { livePersonOf, loadPersonCredentials } from '../personCredential';
import { setAgentDraftsFor } from '../selfApproval';
import { lapseNow, signInEndOf } from '../signInEnd';
import { signInRows, signInVerifies } from '../signInRow';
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
});

withCompany('365: who gets in, by each company key', async (t, c) => {
  const { fyo } = c;
  await loadPersonCredentials(fyo);
  const made = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Ann' },
    c.who
  );
  const { token } = made;
  t.equal(livePersonOf(fyo, token, TOKEN)?.fullName, 'Ann', 'made just now');
  t.equal(livePersonOf(fyo, token, OTHER_KEY), null, "not by another's key");
  t.equal(livePersonOf(fyo, token, null), null, 'nor without one');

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

withCompany('365: deciding and posting', async (t, c) => {
  const { fyo, lan, minh } = c;
  // Approved while it counted; then the row changes.
  const first = await c.sale(100);
  const a = await c.ask(first);
  await c.decide(a, lan);
  const waiting = await c.ask(await c.sale(200));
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
  t.match(e.message, /asked for again/, 'and what to do');
  t.doesNotMatch(e.message, /revoked before/, 'nobody was revoked');
  t.notOk(await c.posted(first));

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
  await unsign(c, lan);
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
  for (const name of names) t.notOk(await c.posted(name), `${name} not posted`);
  const lapse = await lapseNow(fyo, {
    id: batch.id,
    status: 'approved',
    approverCredential: null,
  });
  t.equal(lapse?.code, UNVERIFIED, 'written down once');
  const events = await fyo.db.getAllRaw('AgentApprovalEvent', {
    fields: ['name'],
    filters: { approval: batch.id, kind: 'lapsed' },
  });
  t.equal(events.length, 1);
});

withCompany('365: no passkey and no drafts for it', async (t, c) => {
  const { fyo, lan, minh } = c;
  const set = (value: string) =>
    setAgentDraftsFor(fyo, { value, ...OWNER, reason: 'synthetic' });
  await stillSignsIn(fyo, lan);
  await unsign(c, lan);
  t.equal(
    await told(() => stillSignsIn(fyo, lan)),
    'FORBIDDEN SIGN_IN_UNVERIFIED'
  );
  t.equal(
    await told(() => stillSignsIn(fyo, 'APC-9999')),
    'FORBIDDEN SIGN_IN_ENDED'
  );
  t.equal(await told(() => set(lan)), `VALIDATION_ERROR ${UNVERIFIED}`);
  t.equal((await set(minh)).value, minh, 'one that counts: as before');
});

test('365: the approver key is put back', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.end();
});
