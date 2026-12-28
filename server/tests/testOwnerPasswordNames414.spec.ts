/**
 * Issue 414: signed in with the password, only the owner's name can stand on
 * what is done. The gate compares the fields listed in WHO, so a field that
 * isn't listed would let any name through. The first test looks in the program
 * itself for every field of a request that says who acts, and fails for one
 * that is neither in WHO nor below, with a reason. The others do it at the till:
 * whoever closes a session can't approve it alone under another name.
 * Made-up names only (rule 9).
 */
import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import ts from 'typescript';
import { companies } from '../companies';
import { WHO } from '../ownerPasswordMay';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const root = path.resolve(__dirname, '..', '..');

/** Named like a person, and not who acts with the owner's sign-in. */
const NOT_WHO: Record<string, string> = {
  agentId: "the agent's own name for its calls: the server writes it here",
  person: 'whom the agent may ask a question, chosen by the owner',
  groupBy: 'how a statement is split',
  approvedBy: 'read from the decision, not from a request',
  dismissedBy: 'read from the stored list of refused calls',
  by: 'read from a stored record',
  paidBy: 'the journal entry that paid a customs slip',
  settledBy: 'the payments and entries that settled an invoice',
};

const PERSON =
  /By$|^(approver|agent|actor|cashier|user|owner)(Id|Name)?$|^(by|who|person)$|Person$/;
const BODY = /^(body|input|args|raw|given|its|parsed|request|payload)$/;

type Found = Map<string, string[]>;

/** What an expression stands for, without casts, copies and alternatives. */
function within(e: ts.Expression): ts.Expression[] {
  if (
    ts.isAsExpression(e) ||
    ts.isParenthesizedExpression(e) ||
    ts.isNonNullExpression(e) ||
    ts.isTypeAssertionExpression(e)
  )
    return within(e.expression);
  if (ts.isConditionalExpression(e))
    return [...within(e.whenTrue), ...within(e.whenFalse)];
  if (ts.isBinaryExpression(e)) return [...within(e.left), ...within(e.right)];
  if (ts.isObjectLiteralExpression(e))
    return e.properties.flatMap((p) =>
      ts.isSpreadAssignment(p) ? within(p.expression) : []
    );
  return [e];
}

/** The person-like fields that a file reads from a request's body. */
function readFrom(file: string, text: string, found: Found): void {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const isBody = (e: ts.Expression, more: Set<string>): boolean =>
    within(e).some(
      (x) =>
        (ts.isIdentifier(x) && (BODY.test(x.text) || more.has(x.text))) ||
        (ts.isPropertyAccessExpression(x) && x.name.text === 'body')
    );
  const add = (name: string, at: ts.Node) => {
    if (!PERSON.test(name)) return;
    const { line } = source.getLineAndCharacterOfPosition(at.getStart(source));
    found.set(name, [...(found.get(name) ?? []), `${file}:${line + 1}`]);
  };
  const visit = (node: ts.Node, outer: Set<string>) => {
    // Another name for the body holds in its own function only.
    const more = ts.isFunctionLike(node) ? new Set(outer) : outer;
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const { name, initializer } = node;
      if (isBody(initializer, more)) {
        if (ts.isIdentifier(name)) more.add(name.text);
        else if (ts.isObjectBindingPattern(name))
          for (const e of name.elements)
            add((e.propertyName ?? e.name).getText(source), e);
      }
    }
    if (ts.isPropertyAccessExpression(node) && isBody(node.expression, more))
      add(node.name.text, node);
    if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      isBody(node.expression, more)
    )
      add(node.argumentExpression.text, node);
    ts.forEachChild(node, (child) => visit(child, more));
  };
  visit(source, new Set());
}

const productFiles = (...folders: string[]) =>
  execFileSync(
    'git',
    [
      'ls-files',
      '-z',
      '--cached',
      '--others',
      '--exclude-standard',
      ...folders,
    ],
    { cwd: root, encoding: 'utf8' }
  )
    .split('\0')
    .filter(
      (f) =>
        /\.(ts|vue)$/.test(f) &&
        !/(^|\/)tests\/|\.(spec|d)\.ts$/.test(f) &&
        fs.existsSync(path.join(root, f))
    );
const textOf = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');

test('414: every field that says who acts is known', (t) => {
  const planted: Found = new Map();
  readFrom(
    'planted.ts',
    `function a(ctx) {
       const b = ctx.body && typeof ctx.body === 'object' ? { ...(ctx.body as X) } : null;
       const { lentBy, sum } = b;
       return [b.soldBy, (input as Y)['paidOutBy'], body!.cashierName];
     }
     function c(b) { return [b.supersededBy, row.madeBy]; }`,
    planted
  );
  t.deepEqual(
    [...planted.keys()].sort(),
    ['cashierName', 'lentBy', 'paidOutBy', 'soldBy'],
    'it sees each way of reading a field, and no stored row'
  );

  const found: Found = new Map();
  for (const f of productFiles('server', 'agent-tools'))
    readFrom(f, textOf(f), found);
  t.deepEqual(
    [...found]
      .filter(([name]) => !WHO.includes(name) && !(name in NOT_WHO))
      .map(([name, at]) => `${name}: ${at.join(', ')}`),
    [],
    'add it to WHO in server/ownerPasswordMay.ts, or here with a reason'
  );
  t.deepEqual(
    [...WHO, ...Object.keys(NOT_WHO)].filter((name) => !found.has(name)),
    [],
    'and each one listed is read somewhere'
  );

  // The other side: where the pages send the name of whoever is signed in.
  const sent = new Set<string>();
  for (const f of productFiles('ui/src'))
    for (const [, field] of textOf(f).matchAll(
      /\b(\w+):\s*session\.name\b(?!\s*\})/g
    ))
      if (!['name', 'id', 'me'].includes(field)) sent.add(field);
  t.ok(sent.has('closedBy') && sent.has('approverId'), 'the pages do');
  t.deepEqual(
    [...sent].filter((field) => !WHO.includes(field) && field !== 'by'),
    [],
    'every field in which they send it'
  );
  t.end();
});

const KEY = 'owner-names-414-approver-key-0123456789abcdef';
const AGENT = 'owner-names-414-agent-key-0123456789abcdefgh';
const NAME = 'Sample Owner';
const OTHER = 'Somebody Else';
const PASSWORD = 'river under seven bridges';
const VARS = ['PACIOLI_APPROVER_TOKEN', 'PACIOLI_AGENT_TOOL_TOKEN'] as const;
const saved = VARS.map((k) => [k, process.env[k]] as const);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-names414-'));
const act = { approverId: NAME, approverKind: 'human', reason: 'synthetic' };
let running: RunningServer;
let browser = '';
let seq = 0;

async function call(method: string, p: string, token: string, body?: Any) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json()) as Any;
  const code = String(json?.error?.code ?? json?.code ?? '');
  return { status: res.status, json, told: `${res.status} ${code}`.trim() };
}
const till = (token: string, p: string, body: Any) =>
  call('POST', `/api/till/sessions${p}`, token, {
    idempotencyKey: `names-414-${++seq}-abcdefgh`,
    ...body,
  });
const counted = (count: number) => [{ denomination: '1000', count }];

test('414: setup, with a second approver required', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = KEY;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Synthetic Till Co', country: 'Vietnam' },
  });
  const { json } = await call('POST', '/api/owner-account/prepare', KEY, {
    password: PASSWORD,
    fullName: NAME,
  });
  await call('POST', '/api/owner-account', KEY, {
    ...act,
    ticket: json.ticket,
    fullName: NAME,
  });
  browser = (
    await call('POST', '/api/sign-in', '', { name: NAME, password: PASSWORD })
  ).json.token;
  t.ok(browser, 'signed in with the password');
  const fyo = companies()
    .find((c) => c.id === 'main')!
    .fyo()!;
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'rootType', 'isGroup'],
  })) as Any[];
  const account = (number: string) =>
    accounts.find((a) => a.accountNumber === number)?.name;
  const tool = (name: string, input: Any) =>
    call('POST', `/api/agent-tools/${name}`, AGENT, {
      idempotencyKey: `names-414-${++seq}-abcdefgh`,
      agentId: 'names-agent',
      reason: 'setup',
      ...input,
    });
  await tool('create_party', {
    name: 'Walk-in',
    role: 'Customer',
    defaultAccount: account('131'),
  });
  const item = await tool('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: account('5111'),
    expenseAccount: accounts.find((a) => !a.isGroup && a.rootType === 'Expense')
      ?.name,
    tax: null,
  });
  t.equal(item.status, 200, 'something to sell');
  t.equal(
    (
      await call('POST', '/api/approvals/settings', KEY, {
        ...act,
        requireSecondApprover: true,
      })
    ).status,
    200
  );
});

const refusedName = '403 APPROVER_NAME_MISMATCH';
let drawer = 1;
/** A session that `token` opens, with one sale. */
const opened = async (token: string): Promise<string> => {
  const o = await till(token, '', {
    openingCount: counted(drawer),
    openedBy: NAME,
  });
  const session = o.json.session.name as string;
  await till(token, `/${session}/sales`, {
    customer: 'Walk-in',
    lines: [{ item: 'Service', quantity: 1, rate: '1000' }],
    payments: [{ method: 'Cash', amount: '1000' }],
    draftedBy: NAME,
  });
  drawer += 1;
  return session;
};

test('414: at the till, no other name opens, discards or closes', async (t) => {
  const open = await till(browser, '', {
    openingCount: counted(drawer),
    openedBy: OTHER,
  });
  t.equal(open.told, refusedName, 'opens');
  const session = await opened(browser);
  const discard = await till(browser, `/${session}/sales/none/discard`, {
    discardedBy: OTHER,
    reason: 'synthetic',
  });
  t.equal(discard.told, refusedName, 'discards');
  const close = (token: string, closedBy: string) =>
    till(token, `/${session}/close`, {
      closingCount: counted(drawer),
      cashOut: null,
      closedBy,
    });
  t.equal((await close(browser, OTHER)).told, refusedName, 'closes');

  const own = await close(browser, ` ${NAME.toUpperCase()} `);
  t.equal(own.status, 200, 'under their own name it closes');
  const kept = (
    await call('GET', `/api/view/till-sessions/${session}`, browser)
  ).json;
  t.equal(kept.session.closedBy, NAME, 'kept as Settings has it');
  const approve = (token: string, id: string) =>
    call('POST', `/api/approvals/${id}/decide`, token, {
      ...act,
      decision: 'approve',
    });
  for (const [who, token] of [
    ['the password', browser],
    ['the key', KEY],
  ])
    t.match(
      (await approve(token, own.json.batch.id)).told,
      /SECOND_APPROVER_REQUIRED/,
      `then they can't approve it alone, with ${who}`
    );
});

test('414: cleanup', async () => {
  await running.close();
  for (const [k, v] of saved)
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  fs.rmSync(dir, { recursive: true, force: true });
});
