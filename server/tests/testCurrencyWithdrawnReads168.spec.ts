/**
 * Issue 168 (task cur2, piece 2): a company kept in a currency no longer in
 * use says so on every read the owner's pages and the agent use:
 * `currencyWithdrawn` { code, country, replacedBy, since, euro } on the
 * company view (Home), the approvals settings' company profile (Settings),
 * get_company_context and get_setup_status; null for a current currency.
 *
 * Synthetic names, made-up tokens (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ModelNameEnum } from 'models/types';
import { RunningServer, startServer } from 'server/app';
import { closeCore, openCompanyFyo } from 'server/core';
import test from 'tape';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cur2-p2-'));
const APPROVER = 'approver-token-cur2-p2-0123456789';
const AGENT = 'agent-token-cur2-p2-0123456789abcd';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};

/** A company made in `now`, then switched to `old` as an older Pacioli kept it. */
async function companyIn(
  dbPath: string,
  country: string,
  now: string,
  old?: {
    name: string;
    fraction: string;
    fractionUnits: number;
    symbol: string;
  }
) {
  const fyo = await openCompanyFyo(dbPath, {
    companyName: `Sample ${old?.name ?? now} Co`,
    country,
    currency: now,
  });
  try {
    if (old) {
      await fyo.doc
        .getNewDoc(ModelNameEnum.Currency, { ...old, smallestValue: 0.01 })
        .sync();
      await fyo.db.update(ModelNameEnum.SystemSettings, { currency: old.name });
    }
  } finally {
    // A failure here must not leave the file open (the run would hang).
    await fyo.close();
  }
}

async function call(
  running: RunningServer,
  method: string,
  p: string,
  token: string,
  body?: unknown
): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return {
    status: res.status,
    json: (await res.json()) as Record<string, unknown>,
  };
}

/** `currencyWithdrawn` from each read, by where it was read. */
async function reads(running: RunningServer) {
  const view = await call(running, 'GET', '/api/view/company', APPROVER);
  const settings = await call(
    running,
    'GET',
    '/api/approvals/settings',
    APPROVER
  );
  const context = await call(
    running,
    'POST',
    '/api/agent-tools/get_company_context',
    AGENT,
    {}
  );
  const status = await call(
    running,
    'POST',
    '/api/agent-tools/get_setup_status',
    AGENT,
    {}
  );
  /**
   * The field at the first of `paths` whose holder has it: present (null or
   * the code) or not, so a read looked for in the wrong place fails.
   */
  const at = (x: unknown, ...paths: string[][]) => {
    for (const keys of paths) {
      let v = x as Record<string, unknown> | undefined;
      for (const k of keys) v = v?.[k] as Record<string, unknown> | undefined;
      if (v && typeof v === 'object' && 'currencyWithdrawn' in v)
        return { present: true, value: v.currencyWithdrawn };
    }
    return { present: false, value: undefined };
  };
  const got = [
    at(view.json, ['company']),
    at(settings.json, ['settings', 'company']),
    at(context.json, ['result'], []),
    at(status.json, ['result', 'company'], ['company']),
  ];
  return {
    statuses: [view.status, settings.status, context.status, status.status],
    present: got.map((g) => g.present),
    view: got[0].value,
    settings: got[1].value,
    context: got[2].value,
    status: got[3].value,
  };
}

test('cur2 piece 2: tokens', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
  t.end();
});

const CASES = [
  {
    label: 'BGN (euro, 2026)',
    country: 'Bulgaria',
    now: 'EUR',
    old: {
      name: 'BGN',
      fraction: 'Stotinka',
      fractionUnits: 100,
      symbol: 'лв',
    },
    want: {
      code: 'BGN',
      country: 'Bulgaria',
      countryCode: 'bg',
      replacedBy: 'EUR',
      since: '2026-01',
      euro: true,
    },
  },
  {
    label: 'MRO (redenominated, 2017)',
    country: 'Mauritania',
    now: 'MRU',
    old: { name: 'MRO', fraction: 'Khoums', fractionUnits: 5, symbol: 'UM' },
    want: {
      code: 'MRO',
      country: 'Mauritania',
      countryCode: 'mr',
      replacedBy: 'MRU',
      since: '2017-12',
      euro: false,
    },
  },
  {
    label: 'EUR (current)',
    country: 'Bulgaria',
    now: 'EUR',
    old: undefined,
    want: null,
  },
] as const;

for (const c of CASES) {
  test(`${c.label}: every read says currencyWithdrawn`, async (t) => {
    const dbPath = path.join(tmpDir, `${c.old?.name ?? c.now}.books.db`);
    await companyIn(dbPath, c.country, c.now, c.old);
    let running: RunningServer | undefined;
    try {
      running = await startServer({ port: 0, dbPath, newCompany: {} });
      const r = await reads(running);
      t.deepEqual(r.statuses, [200, 200, 200, 200], 'every read answers');
      t.deepEqual(
        r.present,
        [true, true, true, true],
        'every read has the field (null or the code), so a wrong path fails'
      );
      t.deepEqual(r.view ?? null, c.want, 'the company view (Home)');
      t.deepEqual(r.settings ?? null, c.want, 'the company profile (Settings)');
      t.deepEqual(r.context ?? null, c.want, 'get_company_context');
      t.deepEqual(r.status ?? null, c.want, 'get_setup_status');
    } finally {
      await running?.close();
      await closeCore().catch(() => undefined);
    }
    t.end();
  });
}

test('cur2 piece 2: restore the environment', (t) => {
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  t.end();
});
