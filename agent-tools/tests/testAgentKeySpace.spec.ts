/**
 * #11 (verifier-2's note, via ui-dev): the approval UI keeps its drafts
 * under idempotency keys `ui:<key>` in the tools' key space
 * (server/routes/uiDrafts.ts). The agent surface refuses a key starting
 * with `ui:`, naming the field, so an agent can never replay or collide
 * with a UI draft.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { assertAgentKey, handleAgentToolsRequest } from '../http';
import { approvalsPostingGate } from '../postingGate';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const call = (subpath: string, body: unknown) =>
  handleAgentToolsRequest(
    { method: 'POST', subpath, body, headers: { host: '127.0.0.1:7430' } },
    { getFyo: () => fyo, token: undefined }
  ) as Promise<{ status: number; payload: Any }>;

const party = (key: string, name: string) => ({
  idempotencyKey: key,
  agentId: 'key-agent',
  reason: 'key space test',
  name,
  role: 'Customer',
});

test('an agent key starting with "ui:" is refused, naming the field', async (t) => {
  const out = await call('create_party', party('ui:abc12345', 'UI Key Party'));
  t.equal(out.status, 400, '400');
  t.equal(out.payload.code, 'VALIDATION_ERROR', 'VALIDATION_ERROR');
  t.deepEqual(
    out.payload.details.issues.map((i: Any) => i.field),
    ['idempotencyKey'],
    'on idempotencyKey'
  );
  t.notOk(await fyo.db.exists('Party', 'UI Key Party'), 'nothing was made');

  const viaInvoke = await call('invoke', {
    tool: 'create_party',
    input: party('ui:abc12345', 'UI Key Party'),
  });
  t.equal(viaInvoke.payload.code, 'VALIDATION_ERROR', 'also through /invoke');

  // The spec trims a key before storing it: a leading space or tab must
  // not get a "ui:" key past the check (verifier-2 r24).
  for (const key of [' ui:abc12345', '\tui:abc12345', '\nui:abc12345 ']) {
    const out = await call('create_party', party(key, 'Spaced Key Party'));
    t.equal(out.status, 400, `${JSON.stringify(key)}: refused`);
  }
  t.notOk(await fyo.db.exists('Party', 'Spaced Key Party'), 'nothing was made');
});

test('other keys are as before', async (t) => {
  const ok = await call(
    'create_party',
    party('agent-ui:abc12345', 'Agent Party')
  );
  t.equal(ok.status, 200, '"ui:" elsewhere in the key is fine');
  const upper = await call('create_party', party('UI:abc12345', 'Upper Party'));
  t.equal(upper.status, 200, '"UI:" is another key (keys are exact)');
  t.doesNotThrow(() => assertAgentKey({}), 'no key: the spec reports it');
  t.doesNotThrow(() => assertAgentKey(null), 'no body');
});

closeTestFyo(fyo, __filename);
