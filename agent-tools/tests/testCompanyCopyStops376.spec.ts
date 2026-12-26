/**
 * Issue 376: what never leaves a copy, and what isn't added to it.
 *
 * - E-invoices: none is queued, sent or asked about in a copy, `try` too, and
 *   the owner's retry is refused. Made the books: what was on its way when
 *   the copy was made and what was posted in it are held, e-invoicing is off,
 *   and only the owner's release sends one.
 * - Passkeys: none is added and no recovery code is made or used; one is
 *   revoked, and the words say where it still works.
 *
 * The fake provider, in memory, synthetic names only (rule 9).
 */
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import {
  changeCompanyCopy,
  companyCopy,
  copyView,
  keysOfCopy,
  makeTheBooks,
  markCompanyCopy,
  REVOKED_HERE_ONLY,
  wasCopy,
} from '../companyCopy';
import { releaseCopy, whatCopyLeaves } from '../einvoice/copyRelease';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import {
  issueOf,
  listIssues,
  retryIssue,
  runWorker,
  sweep,
  WorkerDeps,
} from '../einvoice/issues';
import { einvoiceSettings } from '../einvoice/request';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { Device } from './passkeyDevice360';
import { is, Person } from './passkeyPerson360';
import { refusal, told, withCompany } from './rulesCompany359';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const OLD_KEY = 'test-approver-token-copy-stops-0000000001';
const NEW_KEY = 'test-approver-token-copy-stops-0000000002';
const NEW_AGENT_KEY = 'test-agent-token-copy-stops-00000000002';
const BOOKS_KEY = 'test-approver-token-copy-stops-0000000003';
const BOOKS_AGENT_KEY = 'test-agent-token-copy-stops-00000000003';
const saved = process.env.PACIOLI_APPROVER_TOKEN;
const savedAgent = process.env.PACIOLI_AGENT_TOOL_TOKEN;
const by = {
  approverId: 'Sample Owner',
  approverKind: 'human' as const,
  reason: 'synthetic test',
};

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const CREDS = { username: '0109999999-ex', password: 'fake-pass-copy-stops' };
const fake = new FakeEInvoiceProvider(CREDS);
// One reference sent twice is two invoices.
fake.dedupe = false;
/** How often the provider was reached at all. */
let reached = 0;
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: () => (reached++, fake),
  credentials: () => CREDS,
  timeoutMs: 150,
};
const who = { agentId: 'einvoice-agent', reason: 'synthetic sale' };
let seq = 0;
const run = async (tool: string, input: Any): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `stops-${++seq}-abcdefgh`,
      ...who,
      ...input,
    })
  ).result;
const PARTY = 'Công ty Cổ phần Khách Mẫu';
const ITEM = 'Dịch vụ tư vấn mẫu';

async function posted(date: string): Promise<string> {
  const { name } = await run('create_draft_sales_invoice', {
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 2, rate: '1500000', tax: 'VAT-10-OUT' }],
  });
  const doc = { schemaName: 'SalesInvoice', name };
  const { approval } = await run('request_approval', doc);
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: approval.id,
      action: 'decide',
      body: { decision: 'approve', ...by },
      headers: {
        authorization: `Bearer ${process.env.PACIOLI_APPROVER_TOKEN!}`,
      },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  await run('submit_document', doc);
  return name as string;
}
const states = async () =>
  Object.fromEntries((await listIssues(fyo)).map((r) => [r.invoice, r.status]));

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OLD_KEY;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await run('create_party', { name: PARTY, role: 'Customer' });
  await (
    await fyo.doc.getDoc('Party', PARTY)
  ).setAndSync({
    defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
    taxId: '0312345678',
  });
  await run('set_party_contact', {
    party: PARTY,
    address: {
      addressLine1: 'Số 9 Đường Mẫu',
      city: 'Phường Mẫu',
      state: 'Hồ Chí Minh',
      postalCode: '700000',
      country: 'Vietnam',
    },
  });
  await run('create_item', {
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1500000',
  });
  await fyo.singles.AccountingSettings!.setAndSync({
    taxId: '0109999999',
    einvoiceProvider: 'fake',
    einvoiceTemplate: '1',
    einvoiceSeries: '1C26TAA',
    einvoiceFrom: '2026-04-01',
  } as never);
  t.ok(await einvoiceSettings(fyo), 'e-invoicing is on');
});

let onItsWay: string;
let inCopy: string;
test('376: nothing goes out of a copy', async (t) => {
  onItsWay = await posted('2026-04-02');
  t.deepEqual(await sweep(fyo), [onItsWay], 'queued in the books');

  const s = await markCompanyCopy(fyo, { name: 'Trial', documents: 'try' }, by);
  t.deepEqual([s.waitsFor, s.readOnly, s.sendsNothing], ['keys', true, true]);
  const { id } = (await companyCopy(fyo)).mark!;
  process.env.PACIOLI_APPROVER_TOKEN = NEW_KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = NEW_AGENT_KEY;
  t.equal(
    copyView(await companyCopy(fyo))?.waitsFor,
    'keys',
    'other keys aren’t its own'
  );
  await keysOfCopy(
    fyo,
    id,
    { approverToken: NEW_KEY, agentToken: NEW_AGENT_KEY },
    by
  );
  t.equal(copyView(await companyCopy(fyo))?.documents, 'try', 'its own key');

  inCopy = await posted('2026-04-03');
  t.deepEqual(await sweep(fyo), [], 'nothing is queued');
  await runWorker(fyo, deps);
  t.deepEqual([reached, fake.sends.length], [0, 0], 'nobody is asked');
  t.deepEqual(await states(), { [onItsWay]: 'queued' }, 'as it was');
  for (const name of [onItsWay, inCopy]) {
    const no = await refusal(() => retryIssue(fyo, name, by));
    t.equal(no.code, 'COMPANY_COPY_SENDS_NOTHING', 'nor by the owner');
  }

  // Taken up, and marked before it was sent.
  const mark = (await companyCopy(fyo)).mark!;
  const text = JSON.stringify(mark);
  const set = (companyCopy: string) =>
    fyo.db.update(ModelNameEnum.SystemSettings, { companyCopy });
  await set('');
  await runWorker(fyo, {
    ...deps,
    // The provider is chosen once the record is taken up.
    enqueue: async (fn) => {
      if (reached) await set(text);
      return fn();
    },
  });
  t.equal(fake.sends.length, 0, 'marked in between: not sent');
  t.equal(reached, 1, 'it was taken up');
  await set(text);
  await set('{"id":');
  t.equal(
    copyView(await companyCopy(fyo))?.undecided,
    'markUnreadable',
    'a mark that can’t be read'
  );
  await runWorker(fyo, deps);
  t.equal(fake.sends.length, 0, 'sends nothing either');
  await set(text);
});

test('376: made the books: held until the owner releases each', async (t) => {
  await fyo.db.update(ModelNameEnum.EInvoiceIssue, {
    name: (await issueOf(fyo, onItsWay))!.name,
    status: 'unknown',
  });
  const mark = (await companyCopy(fyo)).mark!;
  const leaves = await whatCopyLeaves(fyo, mark);
  t.deepEqual(leaves, {
    posted: 1,
    lastDate: '2026-04-03',
    onTheirWay: 1,
    einvoicing: true,
  });
  t.equal(await wasCopy(fyo), null, 'not yet');
  // Keys that can't be replaced: it stays a copy, and nothing is held yet.
  t.equal(
    await told(() =>
      makeTheBooks(
        fyo,
        by,
        (m) => releaseCopy(fyo, m),
        () => {
          throw new AgentToolError('CONFLICT', 'by hand', {
            reason: 'keys_in_env',
          });
        }
      )
    ),
    'CONFLICT keys_in_env'
  );
  t.ok((await companyCopy(fyo)).mark, 'still a copy');
  t.ok(await einvoiceSettings(fyo), 'e-invoicing as it was');
  let made = 0;
  const s = await makeTheBooks(
    fyo,
    by,
    (m) => releaseCopy(fyo, m),
    () => {
      made++;
      process.env.PACIOLI_APPROVER_TOKEN = BOOKS_KEY;
      process.env.PACIOLI_AGENT_TOOL_TOKEN = BOOKS_AGENT_KEY;
    }
  );
  t.equal(made, 1, 'both keys are made anew, once');
  t.equal(copyView(s), null);
  const once = await wasCopy(fyo);
  t.deepEqual([once?.posted, once?.lastDate], [1, '2026-04-03'], 'said later');
  t.ok(once!.until.startsWith(new Date().toISOString().slice(0, 4)));
  t.equal(await einvoiceSettings(fyo), null, 'e-invoicing is off');
  t.equal(fyo.singles.AccountingSettings!.einvoiceProvider, null);
  t.deepEqual(await states(), { [onItsWay]: 'held' });

  await fyo.singles.AccountingSettings!.setAndSync({
    einvoiceProvider: 'fake',
  } as never);
  const later = await posted('2026-04-04');
  t.deepEqual(await sweep(fyo), [later], 'on again: only what came after');
  t.deepEqual(await states(), {
    [onItsWay]: 'held',
    [inCopy]: 'held',
    [later]: 'queued',
  });
  await runWorker(fyo, deps);
  t.deepEqual(await states(), {
    [onItsWay]: 'held',
    [inCopy]: 'held',
    [later]: 'issued',
  });
  t.equal(fake.sends.length, 1);
  await retryIssue(fyo, inCopy, by);
  await runWorker(fyo, deps);
  t.equal((await states())[inCopy], 'issued', 'released by the owner');
  t.equal((await states())[onItsWay], 'held', 'and only that one');
  const [first] = (await issueOf(fyo, inCopy))!.events as Any[];
  t.equal(first.event, 'held', 'its record says so');

  // The books sent the other one meanwhile, under the same reference.
  const rec = (await issueOf(fyo, onItsWay))!;
  t.equal(rec.attempts, 0, 'never sent from here');
  const { request } = (await fyo.db.get(
    ModelNameEnum.EInvoiceIssue,
    rec.name
  )) as { request: string };
  await fake.issue(JSON.parse(request), {
    credentials: CREDS,
    environment: 'sandbox',
  });
  await retryIssue(fyo, onItsWay, by);
  await runWorker(fyo, deps);
  t.equal((await states())[onItsWay], 'issued');
  t.equal(
    fake.issued.filter((i) => i.clientRef === rec.clientRef).length,
    1,
    'asked for first, not sent twice'
  );
});

withCompany('376: passkeys in a copy', async (t, c) => {
  const owner = new Person(c.fyo);
  const { device: phone, code } = await owner.first();
  const laptop = await owner.another(phone);
  const begun = await owner.start({ kind: 'add', deviceName: 'Tablet' });

  const t1 = await refusal(() =>
    markCompanyCopy(c.fyo, { name: 'Trial', documents: 'try' }, by)
  );
  t.equal(t1.details?.reason, 'PASSKEYS', 'only to be read');
  await markCompanyCopy(c.fyo, { name: 'Trial', documents: 'read' }, by);
  t.equal(
    await told(() => changeCompanyCopy(c.fyo, { documents: 'try' }, by)),
    'CONFLICT PASSKEYS'
  );
  t.notEqual(
    await told(() => owner.make(begun, new Device())),
    'accepted',
    'one that was begun ends'
  );
  const signer = await owner.name(phone);
  for (const start of [
    { kind: 'first', deviceName: 'X' },
    { kind: 'add', deviceName: 'X' },
    { kind: 'recover', deviceName: 'X', typed: code },
    { kind: 'chain', deviceName: 'X', by: signer },
    { kind: 'code', by: signer },
    { kind: 'settle', by: signer, kept: 'x' },
  ] as Any[])
    t.equal(
      await told(() => owner.start(start)),
      'COMPANY_COPY_PASSKEYS_IN_BOOKS COPY',
      start.kind
    );
  const ask = await owner.start({
    kind: 'revoke',
    by: signer,
    revoked: await owner.name(laptop),
  });
  t.equal(ask.hereOnly, REVOKED_HERE_ONLY, 'said before it is signed');
  const done = await owner.sign(ask, phone);
  is(done, 'done');
  t.equal(done.hereOnly, REVOKED_HERE_ONLY, 'and after');
  await makeTheBooks(
    c.fyo,
    by,
    (m) => releaseCopy(c.fyo, m),
    () => t.fail('no copy knows the keys')
  );
  const again = await owner.start({ kind: 'code', by: signer });
  t.notOk(again.hereOnly, 'the books: as before');
});

test('cleanup', (t) => {
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved],
    ['PACIOLI_AGENT_TOOL_TOKEN', savedAgent],
  ] as const)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  t.end();
});
closeTestFyo(fyo, __filename);
