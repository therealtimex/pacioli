/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return */
/**
 * Issue 325, through the server: two tills that sell at the same moment each
 * get their sale and its record of the prices, and an agent can write neither.
 * Synthetic.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';
import { companies } from '../companies';

type Any = any;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-till-prices-'));
const OWNER = 'owner-token-for-till-prices-routes-0123456789';
const AGENT = 'agent-token-for-till-prices-routes-0123456789';
const saved = {
  PACIOLI_APPROVER_TOKEN: process.env.PACIOLI_APPROVER_TOKEN,
  PACIOLI_AGENT_TOOL_TOKEN: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
let seq = 0;
const key = () => `till-routes-325-${++seq}-abcdefgh`;
const fyo = () =>
  companies()
    .find((c) => c.id === 'main')!
    .fyo()!;

async function call(p: string, token: string, body: Any) {
  const res = await fetch(`${running.url}${p}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ idempotencyKey: key(), ...body }),
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const tool = (name: string, input: Any) =>
  call(`/api/agent-tools/${name}`, AGENT, {
    agentId: 'shop-agent',
    reason: 'a test of prices',
    ...input,
  });
const sale = {
  customer: 'Khách',
  draftedBy: 'Mai',
  lines: [{ item: 'Trà', quantity: 1 }],
  payments: [{ method: 'Cash', amount: '45000' }],
  expectedGrandTotal: '45000',
};
const sessions: string[] = [];
const count = (schemaName: string, filters: Any = {}) =>
  fyo().db.count(schemaName, { filters });

test('325 routes: a shop with two tills', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = OWNER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  running = await startServer({
    port: 0,
    dbPath: path.join(dir, 'pacioli.books.db'),
    newCompany: { companyName: 'Quán Trà', country: 'Vietnam' },
  });
  const acc = async (accountNumber: string) =>
    (
      (await fyo().db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber },
      })) as Any[]
    )[0].name as string;
  for (const [name, input] of [
    ['create_party', { name: 'Khách', role: 'Customer' }],
    [
      'create_item',
      {
        name: 'Trà',
        for: 'Sales',
        itemType: 'Service',
        rate: '50000',
        incomeAccount: await acc('5111'),
        expenseAccount: await acc('632'),
        tax: null,
      },
    ],
    [
      'update_accounting_settings',
      {
        enablePricingRule: true,
        enableDiscounting: true,
        discountAccount: await acc('5111'),
      },
    ],
    [
      'create_pricing_rule',
      {
        title: 'Giảm trà',
        items: [{ item: 'Trà' }],
        discount: { kind: 'percentage', value: '10' },
      },
    ],
  ] as [string, Any][]) {
    const out = await tool(name, input);
    t.equal(out.status, 200, `${name} ${JSON.stringify(out.json.error ?? '')}`);
  }
  await fyo().doc.getNewDoc('Location', { name: 'Kho' }).sync();
  for (const name of ['Quầy 1', 'Quầy 2']) {
    await fyo().doc.getNewDoc('POSProfile', { name, inventory: 'Kho' }).sync();
    const { json } = await call('/api/till/sessions', OWNER, {
      till: name,
      openedBy: 'Mai',
      openingCount: [],
    });
    sessions.push(json.session?.name as string);
  }
  t.ok(sessions.every(Boolean), sessions.join());
});

test('325 routes: both sell at the same moment', async (t) => {
  const out = await Promise.all(
    [0, 1, 0, 1, 0, 1].map((i) =>
      call(`/api/till/sessions/${sessions[i]}/sales`, OWNER, sale)
    )
  );
  t.deepEqual(
    out.map((o) => [o.status, o.json.code]),
    out.map(() => [200, undefined])
  );
  const rows = (await fyo().db.getAllRaw('AuditRecord', {
    fields: ['targetName', 'referenceName'],
    filters: { kind: 'TillSalePriced' },
  })) as Any[];
  t.deepEqual(
    rows.map((r) => `${r.targetName} ${r.referenceName}`).sort(),
    out.map((o, i) => `${sessions[i % 2]} ${o.json.sale.invoice}`).sort(),
    'one record for each, of its own session'
  );
});

test('325 routes: an agent can record neither', async (t) => {
  const before = await count('SalesInvoice');
  const till = await call(
    `/api/till/sessions/${sessions[0]}/sales`,
    AGENT,
    sale
  );
  t.equal(till.status, 403, "an agent's key at the till");
  const draft = {
    party: 'Khách',
    date: new Date().toISOString().slice(0, 10),
    items: [{ item: 'Trà', quantity: 1, rate: '50000', tax: null }],
  };
  const its = await tool('create_draft_sales_invoice', {
    ...draft,
    tillSession: sessions[0],
  });
  t.equal(its.status, 400);
  t.match(JSON.stringify(its.json), /tillSession.*unknown field/);
  t.equal(await count('SalesInvoice'), before, 'nothing was drafted');
  t.equal((await tool('create_draft_sales_invoice', draft)).status, 200);
  t.equal(await count('AuditRecord', { kind: 'TillSalePriced' }), 6);
});

test('325 routes: cleanup', async () => {
  await running.close();
  for (const [name, value] of Object.entries(saved))
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  fs.rmSync(dir, { recursive: true, force: true });
});
