/**
 * Issue 408: an approval that today's approver key can't check posts nothing,
 * and still holds its draft, whoever gave it: the owner or a named approver,
 * for one document or a batch. The ways out need the owner. Synthetic.
 */
import { resolveSetupWizardOptions } from 'server/core';
import { setPeriodLock } from 'models/closing/periodLock';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { makeCredential, revokeCredential } from '../../server/credentials';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const KEY = 'test-approver-token-held-408-0001';
const NEW = `${KEY}-new`;
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const call = async (tool: string, input: Any) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `held-408-${tool}-${++seq}`,
      agentId: 'held-agent',
      reason: 'issue 408 test',
      ...input,
    })
  ).result as Any;
const tried = async (run: () => Promise<unknown>) => {
  try {
    await run();
    return 'DONE';
  } catch (e: Any) {
    return `${e.details?.draftCode ?? e.code}: ${String(e.message)}`;
  }
};
const SI = 'SalesInvoice';
const who = {
  approverId: 'Owner',
  approverKind: 'human',
  reason: 'made up',
} as Any;
const draft = async () =>
  (
    await call('create_draft_sales_invoice', {
      party: 'Buyer',
      date: '2026-03-01',
      items: [{ item: 'Advice', quantity: 1, rate: '100.00', tax: null }],
    })
  ).name as string;

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Held Co (synthetic)',
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  await call('create_party', { name: 'Buyer', role: 'Customer' });
  await call('create_item', {
    name: 'Advice',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Service',
    expenseAccount: 'Cost of Goods Sold',
    tax: null,
  });
  t.pass('ready');
});

const ask = async (kind: string, names: string[]) =>
  kind === 'approval'
    ? ((await call('request_approval', { schemaName: SI, name: names[0] }))
        .approval.id as string)
    : ((
        await call('request_batch_approval', {
          documents: names.map((name) => ({ schemaName: SI, name })),
        })
      ).batch.id as string);
const decide = (
  kind: string,
  id: string,
  decision: string,
  token: string,
  by?: Any
) => {
  const d = {
    decision,
    approverId: by?.fullName ?? 'Owner',
    approverKind: 'human',
    reason: 'made up',
  } as Any;
  return kind === 'approval'
    ? decideApproval(fyo, id, d, token, by?.id)
    : decideBatch(fyo, id, d, token, by?.id);
};

type Way = (x: {
  kind: string;
  names: string[];
  id: string;
  revoke: () => Promise<unknown>;
}) => Promise<unknown>;
const other = (kind: string) => (kind === 'approval' ? 'batch' : 'approval');
/** Asked for again under the new key, as `kind`, and rejected. */
const rejectAgain = async (kind: string, names: string[], old: string) => {
  const next = await ask(kind, names);
  if (next === old) throw new Error('the old request came back');
  await decide(kind, next, 'reject', NEW);
};
const post: Way = ({ kind, names, id }) =>
  tried(() =>
    kind === 'approval'
      ? call('submit_document', { schemaName: SI, name: names[0] })
      : call('submit_batch', { batchId: id })
  );

/** [what is done after the approval, the key then, by whom, held?] */
const CASES: [string, string, ('owner' | 'named')[], boolean, Way?][] = [
  ['nothing', KEY, ['owner', 'named'], true],
  ['the key replaced', NEW, ['owner', 'named'], true],
  ['the key replaced, a post tried', NEW, ['owner', 'named'], true, post],
  [
    'the key replaced, asked again and rejected',
    NEW,
    ['owner', 'named'],
    false,
    ({ kind, names, id }) => rejectAgain(kind, names, id),
  ],
  [
    'the key replaced, asked again the other way and rejected',
    NEW,
    ['owner', 'named'],
    false,
    ({ kind, names, id }) => rejectAgain(other(kind), names, id),
  ],
  [
    'the key replaced, asked again and waiting',
    NEW,
    ['owner', 'named'],
    true,
    ({ kind, names }) => ask(kind, names),
  ],
  [
    'the key replaced, revoked',
    NEW,
    ['named'],
    false,
    ({ revoke }) => revoke(),
  ],
  [
    'the key replaced, a post tried, then revoked',
    NEW,
    ['named'],
    false,
    async (x) => {
      await post(x);
      await x.revoke();
    },
  ],
  [
    'revoked, the key the same',
    KEY,
    ['named'],
    false,
    ({ revoke }) => revoke(),
  ],
];

for (const [what, key, who_, held, way] of CASES)
  test(`408: ${what}: the draft is ${held ? 'held' : 'free'}`, async (t) => {
    for (const by of who_)
      for (const kind of ['approval', 'batch']) {
        process.env.PACIOLI_APPROVER_TOKEN = KEY;
        const names =
          kind === 'batch' ? [await draft(), await draft()] : [await draft()];
        const person =
          by === 'named'
            ? (
                await makeCredential(
                  fyo,
                  { kind: 'approver', fullName: `Ann ${++seq}` } as Any,
                  who
                )
              ).credential
            : undefined;
        const id = await ask(kind, names);
        await decide(kind, id, 'approve', KEY, person);
        process.env.PACIOLI_APPROVER_TOKEN = key;
        try {
          await way?.({
            kind,
            names,
            id,
            revoke: () => revokeCredential(fyo, person!.id, who),
          });
          const said = await tried(() =>
            call('discard_draft', { schemaName: SI, name: names[0] })
          );
          const label = `${by}, ${kind}`;
          t.equal(await fyo.db.exists(SI, names[0]), held, label);
          if (!held) {
            t.equal(said, 'DONE', `${label}: discarded`);
            continue;
          }
          t.match(said, /^DRAFT_IN_APPROVAL: .*Nothing was deleted/, label);
          if (key === KEY || what.endsWith('waiting')) {
            t.match(said, /would post it as it is/, 'as before');
            continue;
          }
          t.doesNotMatch(said, /would post it|was refused/, 'it posts nothing');
          t.match(said, /can't check AP[RB]-\d+, so nothing posts/, 'why');
          t.match(
            said,
            /Ask for its approval again .* rejected, it can be discarded/,
            'one way out'
          );
          t.equal(
            said.includes(
              `revokes the sign-in of ${person?.fullName as string}`
            ),
            by === 'named',
            'the other, where a named approver gave it'
          );
        } finally {
          process.env.PACIOLI_APPROVER_TOKEN = KEY;
        }
      }
  });

// Nobody can be asked there, so the refused submit lets go, as in v0.4.64.
test('408: in a closed period: refused there, it can be discarded', async (t) => {
  const lock = (lockDate: string | null) =>
    setPeriodLock(fyo, {
      lockDate,
      approverId: 'Owner',
      approverKind: 'human',
      reason: 'made up for issue 408',
      reopen: !lockDate,
    });
  for (const by of ['owner', 'named'])
    for (const kind of ['approval', 'batch']) {
      const label = `${by}, ${kind}`;
      const name = await draft();
      const person =
        by === 'named'
          ? (
              await makeCredential(
                fyo,
                { kind: 'approver', fullName: `Di ${++seq}` } as Any,
                who
              )
            ).credential
          : undefined;
      const id = await ask(kind, [name]);
      await decide(kind, id, 'approve', KEY, person);
      await lock('2026-03-31');
      process.env.PACIOLI_APPROVER_TOKEN = NEW;
      try {
        const discard = () =>
          tried(() => call('discard_draft', { schemaName: SI, name }));
        t.match(
          await discard(),
          /^DRAFT_IN_APPROVAL: .*its period is closed, submit it instead/,
          `${label}: held, and the way out`
        );
        t.match(
          await tried(() => ask(kind, [name])),
          /^PERIOD_LOCKED/,
          'asked'
        );
        t.match(
          await tried(() => call('submit_document', { schemaName: SI, name })),
          /^PERIOD_LOCKED/,
          'submitted: refused'
        );
        t.equal(await discard(), 'DONE', 'and then discarded');
      } finally {
        process.env.PACIOLI_APPROVER_TOKEN = KEY;
        await lock(null);
      }
    }
});

test('408: an approval that names no key, and no approver key at all: held', async (t) => {
  for (const by of ['owner', 'named'])
    for (const kind of ['approval', 'batch']) {
      process.env.PACIOLI_APPROVER_TOKEN = KEY;
      const name = await draft();
      const person =
        by === 'named'
          ? (
              await makeCredential(
                fyo,
                { kind: 'approver', fullName: `Cy ${++seq}` } as Any,
                who
              )
            ).credential
          : undefined;
      const id = await ask(kind, [name]);
      await decide(kind, id, 'approve', KEY, person);
      const table = kind === 'batch' ? 'AgentApprovalBatch' : 'AgentApproval';
      await fyo.db.update(table, { name: id, keyId: null } as Any);
      fyo.doc.removeFromCache(table, id);
      const discard = () =>
        tried(() => call('discard_draft', { schemaName: SI, name }));
      process.env.PACIOLI_APPROVER_TOKEN = NEW;
      // Tried, so that a named approver's lapse is written down.
      await post({ kind, names: [name], id, revoke: () => Promise.resolve() });
      t.match(await discard(), /can't check/, `${by}, ${kind}: no key named`);
      delete process.env.PACIOLI_APPROVER_TOKEN;
      t.match(await discard(), /^DRAFT_IN_APPROVAL/, 'and without any key');
      t.ok(await fyo.db.exists(SI, name), 'it is there');
    }
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
});

test('408: the old key put back: it holds and posts as before', async (t) => {
  const name = await draft();
  const { credential } = await makeCredential(
    fyo,
    { kind: 'approver', fullName: 'Bo Synthetic' } as Any,
    who
  );
  const id = await ask('approval', [name]);
  await decide('approval', id, 'approve', KEY, credential);
  const discard = () =>
    tried(() => call('discard_draft', { schemaName: SI, name }));
  process.env.PACIOLI_APPROVER_TOKEN = NEW;
  t.match(await discard(), /can't check/, 'the new key: held');
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  t.match(await discard(), /would post it as it is/, 'the old one: held');
  await call('submit_document', { schemaName: SI, name });
  const { submitted } = (await fyo.db.get(SI, name, ['submitted'])) as Any;
  t.ok(submitted, 'and it posts');
});

test('408: cleanup', async (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  await fyo.close();
  t.end();
});
