/**
 * Every write handleApprovalsRequest takes has its route on the server.
 *
 * Issue 138 (task vn9): the Household page's answer was handled in
 * agent-tools/approverHttp.ts and its spec called the handler directly, but
 * server/routes/approvals.ts had no route for it, so on a running server
 * every answer was a 405 (Product/UX found it live). The views have the
 * same check in testViewRoutesServed.
 *
 * The ids and the actions are read from the handler's own source, so a new
 * one is checked without anyone adding it here.
 */
import fs from 'fs';
import path from 'path';
import * as approver from 'agent-tools/approverHttp';
import { Router } from 'server/http';
import { register } from 'server/routes/approvals';
import test from 'tape';

const source = fs.readFileSync(
  path.join(__dirname, '../../agent-tools/approverHttp.ts'),
  'utf8'
);
const all = (re: RegExp) => [
  ...new Set([...source.matchAll(re)].map((m) => m[1])),
];

/** An action's routes; one that isn't here yet fails below. */
const ACTION_ROUTES: Record<string, string[]> = {
  decide: ['POST /api/approvals/:id/decide'],
  post: ['POST /api/approvals/:id/post'],
  request: ['POST /api/approvals/request'],
  settings: ['GET /api/approvals/settings', 'POST /api/approvals/settings'],
  actions: ['GET /api/approvals/actions'],
  // Issue 268: whoever approved it, or the owner; the act checks who.
  withdraw: ['POST /api/approvals/:id/withdraw'],
  money: ['POST /api/approvals/:id/money'],
};

test('every id and action handleApprovalsRequest takes has its route', (t) => {
  const router = new Router();
  register(router);
  const served = router.routes.map((r) => `${r.method} ${r.pattern}`);

  // The ids it compares with, and every exported *_ID beside them.
  const names = [
    ...new Set([
      ...all(/request\.id === (\w+)/g),
      ...all(/^export const (\w+_ID)\b/gm),
    ]),
  ];
  const ids = names.map(
    (n) => (approver as unknown as Record<string, unknown>)[n]
  );
  t.deepEqual(
    names.filter((_n, i) => typeof ids[i] !== 'string'),
    [],
    'each id is an exported constant'
  );
  t.deepEqual(
    all(/request\.id === ['"`]([^'"`]+)/g),
    [],
    'and none is written out where it is compared'
  );
  t.ok(
    ids.includes('period-lock') && ids.includes('household-owner-answer'),
    `${ids.length} ids read: ${ids.join(', ')}`
  );
  t.deepEqual(
    ids
      .map((id) => `POST /api/approvals/${String(id)}`)
      .filter((r) => !served.includes(r)),
    [],
    'no id without its POST route in server/routes/approvals.ts'
  );

  const actions = all(/request\.action === '(\w+)'/g);
  t.deepEqual(
    actions.sort(),
    Object.keys(ACTION_ROUTES).sort(),
    'every action is listed here with its routes'
  );
  t.deepEqual(
    actions
      .flatMap((a) => ACTION_ROUTES[a] ?? [])
      .filter((r) => !served.includes(r)),
    [],
    'and each of them is served'
  );
  t.end();
});
