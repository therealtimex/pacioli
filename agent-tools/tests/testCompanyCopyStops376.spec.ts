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
  postedAsCopy,
  wasCopy,
  withInCopy,
  Place,
  setPlaceMemory,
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

/** A copy once more, and then the books again. */
const again = async (what: () => Promise<unknown>) => {
  const newKeys = () => {
    const n = ++seq;
    const approverToken = `${NEW_KEY}-again-${n}`;
    const agentToken = `${NEW_AGENT_KEY}-again-${n}`;
    process.env.PACIOLI_APPROVER_TOKEN = approverToken;
    process.env.PACIOLI_AGENT_TOOL_TOKEN = agentToken;
    return { approverToken, agentToken };
  };
  await markCompanyCopy(fyo, { name: 'Again', documents: 'try' }, by);
  const { id } = (await companyCopy(fyo)).mark!;
  await keysOfCopy(fyo, id, newKeys(), by);
  await what();
  await makeTheBooks(
    fyo,
    by,
    (m) => releaseCopy(fyo, m),
    () => void newKeys()
  );
};

/** Asked for, approved by the owner, and done. */
async function approved(doc: Any, action: 'submit' | 'cancel') {
  const { approval } = await run('request_approval', { ...doc, action });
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
  await run(`${action}_document`, doc);
}
async function posted(date: string): Promise<string> {
  const { name } = await run('create_draft_sales_invoice', {
    party: PARTY,
    date,
    items: [{ item: ITEM, quantity: 2, rate: '1500000', tax: 'VAT-10-OUT' }],
  });
  await approved({ schemaName: 'SalesInvoice', name }, 'submit');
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
  t.ok(reached, 'it was taken up');
  t.equal(fake.presented.length, 0, 'nor is the provider asked');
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

test('376: what was posted while it was a copy, for the owner’s pages', async (t) => {
  const here = async (name: string) => {
    const { inCopy: at } = await withInCopy(fyo, {
      schemaName: 'SalesInvoice',
      name,
    });
    return at ? [at.posted, at.cancelled] : null;
  };
  const first = (await wasCopy(fyo))!;
  const after = (await listIssues(fyo)).find(
    (r) => ![onItsWay, inCopy].includes(r.invoice)
  )!.invoice;
  t.deepEqual(
    [await here(inCopy), await here(onItsWay), await here(after)],
    [[true, false], null, null],
    'its own page says it, no other'
  );
  const one = (await postedAsCopy(fyo))!;
  t.deepEqual(
    one,
    {
      until: first.until,
      count: 1,
      documents: [
        {
          schemaName: 'SalesInvoice',
          name: inCopy,
          date: '2026-04-03',
          posted: true,
          cancelled: false,
        },
      ],
      onHome: true,
    },
    'and Settings lists it'
  );
  const day = 86_400_000;
  const in_ = async (days: number) =>
    (await postedAsCopy(fyo, new Date(Date.parse(first.until) + days * day)))!
      .onHome;
  t.deepEqual([await in_(29.9), await in_(30.1)], [true, false], '30 days');

  // A copy once more: nothing posted this time, then one cancelled.
  await again(() => Promise.resolve());
  t.equal((await wasCopy(fyo))!.until, first.until, 'the first is still said');
  t.deepEqual(await postedAsCopy(fyo), one, 'as before');
  // Posted in the books, and not issued yet.
  const late = await posted('2026-04-05');
  await again(async () => {
    await approved({ schemaName: 'SalesInvoice', name: late }, 'cancel');
  });
  t.deepEqual(await here(late), [false, true], 'cancelled in it');
  const both = (await postedAsCopy(fyo))!;
  t.deepEqual(
    [both.count, both.documents.map((d) => [d.name, d.posted, d.cancelled])],
    [
      2,
      [
        [late, false, true],
        [inCopy, true, false],
      ],
    ],
    'both times, the latest dated first'
  );
  t.ok(both.until > first.until);
});

test('376: older books, without a mark, where a copy was', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync({
    einvoiceProvider: 'fake',
  } as never);
  await sweep(fyo);
  await runWorker(fyo, deps);
  const name = await posted('2026-04-20');
  t.deepEqual(await sweep(fyo), [name], 'on its way in the file');
  const sends = fake.sends.length;
  let place: Place = { was: 'copy', id: 'aa', name: 'Trial', ownKeys: [] };
  setPlaceMemory({ read: () => place, write: (_, p) => void (place = p) });
  try {
    t.equal((await companyCopy(fyo)).undecided, 'booksInCopyPlace');
    const leaves = {
      posted: 0,
      lastDate: null,
      onTheirWay: 1,
      einvoicing: true,
    };
    t.deepEqual(await whatCopyLeaves(fyo, null), leaves, 'said before');
    const before = await wasCopy(fyo);
    await makeTheBooks(
      fyo,
      by,
      (m) => releaseCopy(fyo, m),
      () => t.fail('no copy knows the keys')
    );
    t.deepEqual(place, { was: 'books' });
    t.equal(await einvoiceSettings(fyo), null, 'e-invoicing is off');
    t.equal((await states())[name], 'held');
    t.deepEqual(await wasCopy(fyo), before, 'it never was a copy');
    const [act] = (await fyo.db.getAllRaw('ApproverAction', {
      fields: ['detail'],
      filters: { action: 'unmark_company_copy' },
      orderBy: 'created',
      order: 'desc',
      limit: 1,
    })) as { detail: string }[];
    const { markedAt, held } = JSON.parse(act.detail) as Any;
    t.deepEqual([markedAt, held], [undefined, []], 'nothing posted as a copy');
  } finally {
    setPlaceMemory(null);
  }
  await fyo.singles.AccountingSettings!.setAndSync({
    einvoiceProvider: 'fake',
  } as never);
  await sweep(fyo);
  await runWorker(fyo, deps);
  t.equal(fake.sends.length, sends, 'turned on again: it is still held');
  await retryIssue(fyo, name, by);
  await runWorker(fyo, deps);
  t.equal((await states())[name], 'issued', 'released by the owner');
});

test('376: a stock transfer in a copy has no accounting rows', async (t) => {
  await fyo.singles.AccountingSettings!.setAndSync('enableInventory', true);
  for (const name of ['Kho 1', 'Kho 2']) await run('create_location', { name });
  await run('update_inventory_settings', {
    stockInHand: '1561',
    stockReceiptAdjustment: '711',
    stockIssueAdjustment: '632',
  });
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Hàng',
      rate: 40000,
      for: 'Both',
      itemType: 'Product',
      trackItem: true,
      incomeAccount: (await getAccountByCode(fyo, '5111'))!.name,
      expenseAccount: (await getAccountByCode(fyo, '1561'))!.name,
    })
    .sync();
  const schemaName = 'StockMovement';
  const move = async (movementType: string, line: object) => {
    const { name } = await run('create_draft_stock_movement', {
      movementType,
      date: '2026-04-06',
      items: [{ item: 'Hàng', ...line }],
    });
    await approved({ schemaName, name }, 'submit');
    return name as string;
  };
  const transfer = (quantity: number) =>
    move('MaterialTransfer', {
      fromLocation: 'Kho 1',
      toLocation: 'Kho 2',
      quantity,
    });
  const cancel = (name: string) => approved({ schemaName, name }, 'cancel');
  await move('MaterialReceipt', {
    toLocation: 'Kho 1',
    quantity: 9,
    rate: '1000',
  });
  const [older, untouched] = [await transfer(1), await transfer(1)];
  const before = (await postedAsCopy(fyo))!.count;
  let [moved, back] = ['', ''];
  await again(async () => {
    moved = await transfer(2);
    back = await transfer(3);
    await cancel(back);
    await cancel(older);
    const { posted, lastDate } = await whatCopyLeaves(
      fyo,
      (
        await companyCopy(fyo)
      ).mark!
    );
    t.deepEqual([posted, lastDate], [3, '2026-04-06'], 'said before');
  });
  const page = async (name: string) => {
    const at = (await withInCopy(fyo, { schemaName, name })).inCopy;
    return at ? [at.posted, at.cancelled] : null;
  };
  const how = new Map([
    [moved, [true, false]],
    [back, [true, true]],
    [older, [false, true]],
  ]);
  for (const [name, x] of how) t.deepEqual(await page(name), x, name);
  t.equal(await page(untouched), null, 'and no other');
  const { count, documents } = (await postedAsCopy(fyo))!;
  t.equal(count, before + 3);
  t.deepEqual(
    new Map(
      documents
        .filter((d) => d.schemaName === schemaName)
        .map((d) => [d.name, [d.posted, d.cancelled]])
    ),
    how,
    'Settings lists them'
  );
  t.equal((await wasCopy(fyo))!.posted, 3, 'the agent is told the same');
  // Posted in one copy, cancelled in the next.
  let received = '';
  await again(async () => {
    received = await move('MaterialReceipt', {
      toLocation: 'Kho 2',
      quantity: 1,
      rate: '1000',
    });
  });
  await again(() => cancel(received));
  const twice = (await postedAsCopy(fyo))!.documents.find(
    (d) => d.name === received
  );
  t.deepEqual([twice?.posted, twice?.cancelled], [true, true]);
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
