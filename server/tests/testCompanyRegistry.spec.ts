/**
 * #46 P1 (lead tools-task r43/r44): the company a request is for, its own
 * write queue, and the cap on open companies.
 *
 * P1 serves one company, `main`, exactly as before; further companies come
 * in P2. Here they are registered as bare contexts (no company file) to pin
 * what P2 builds on: the token picks the company, a request can't name
 * another, each company has its own queue, and the cap refuses a further
 * company rather than closing one that is in use.
 */
import crypto from 'crypto';
import http from 'http';
import { AddressInfo } from 'net';
import test from 'tape';
import {
  CompanyContext,
  currentCompanyId,
  runInCompany,
} from '../../agent-tools/companyContext';
import { authorizeApprover } from '../../agent-tools/approverHttp';
import { serialized } from '../../agent-tools/invoke';
import {
  companies,
  mainCompany,
  registerCompany,
  resetCompanies,
  resetRefusedTokens,
  resolveCompany,
  setRefusedTokens,
  unregisterCompany,
} from '../companies';
import type { Fyo } from 'fyo';
import {
  cashierDigestHex,
  loadCashiers,
} from '../../agent-tools/cashierCredential';
import { Router } from '../http';

const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  max: process.env.PACIOLI_MAX_OPEN_COMPANIES,
};
const restore = (k: string, v: string | undefined) =>
  v === undefined ? delete process.env[k] : (process.env[k] = v);

let server: http.Server;
let base = '';
const gates = new Map<string, () => void>();

/** A request; resolves with status and JSON. */
function call(
  path: string,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    http
      .get(`${base}${path}`, { headers }, (res) => {
        let text = '';
        res.on('data', (c: Buffer) => (text += c.toString()));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            body: JSON.parse(text || 'null') as Record<string, unknown>,
          })
        );
      })
      .on('error', reject);
  });
}

const fake = (id: string): CompanyContext => ({
  id,
  fyo: () => null,
  approverToken: () => `approver-token-of-${id}-0123456789abcdef`,
  agentToken: () => `agent-token-of-${id}-0123456789abcdef`,
});
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

test('companies: a router serving one company', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = 'approver-token-of-main-0123456789';
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  delete process.env.PACIOLI_MAX_OPEN_COMPANIES;
  resetCompanies();
  const router = new Router();
  router.get('/who', async () => ({ company: currentCompanyId() }));
  // Holds the request (in its company's queue) until the test opens it.
  router.get('/hold/:name', async (ctx) => {
    await new Promise<void>((r) => gates.set(ctx.params.name, r));
    return { company: currentCompanyId(), name: ctx.params.name };
  });
  server = http.createServer((req, res) => void router.handle(req, res));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.deepEqual(
    companies().map((c) => c.id),
    ['main'],
    'only main'
  );
});

test('one company: every request is main, as before', async (t) => {
  for (const headers of [
    {},
    bearer('approver-token-of-main-0123456789'),
    bearer('a-token-nobody-has-0123456789'),
  ]) {
    const r = await call('/who', headers);
    t.deepEqual([r.status, r.body.company], [200, 'main']);
  }
  const named = await call('/who', { 'x-pacioli-company': 'main' });
  t.deepEqual([named.status, named.body.company], [200, 'main'], 'naming main');
  const other = await call('/who', { 'x-pacioli-company': 'acme' });
  t.deepEqual(
    [other.status, (other.body.error as { code: string }).code],
    [403, 'company_mismatch'],
    'naming another company: 403'
  );
});

test('several companies: the token picks the company; none, or a mismatch, is refused', async (t) => {
  registerCompany(fake('acme'));
  registerCompany(fake('beta'));
  const asAcme = await call(
    '/who',
    bearer('approver-token-of-acme-0123456789abcdef')
  );
  const asBetaAgent = await call(
    '/who',
    bearer('agent-token-of-beta-0123456789abcdef')
  );
  const asMain = await call(
    '/who',
    bearer('approver-token-of-main-0123456789')
  );
  t.deepEqual(
    [asAcme.body.company, asBetaAgent.body.company, asMain.body.company],
    ['acme', 'beta', 'main'],
    "each token's own company"
  );
  const none = await call('/who');
  t.deepEqual(
    [none.status, (none.body.error as { code: string }).code],
    [401, 'company_token_required'],
    'no token: refused, never taken as main'
  );
  const unknown = await call('/who', bearer('a-token-nobody-has-0123456789'));
  t.equal(unknown.status, 401, 'a token of no company: refused');
  const mismatch = await call('/who', {
    ...bearer('approver-token-of-acme-0123456789abcdef'),
    'x-pacioli-company': 'beta',
  });
  t.deepEqual(
    [mismatch.status, (mismatch.body.error as { code: string }).code],
    [403, 'company_mismatch'],
    "acme's token naming beta: 403"
  );
});

test("several companies: each has its own queue; a held request in one doesn't hold another", async (t) => {
  const held = call(
    '/hold/a1',
    bearer('approver-token-of-acme-0123456789abcdef')
  );
  await new Promise((r) => setTimeout(r, 50));
  const other = await call(
    '/who',
    bearer('agent-token-of-beta-0123456789abcdef')
  );
  t.equal(
    other.body.company,
    'beta',
    "beta's request answered while acme's is held"
  );
  let queued = false;
  const behind = call(
    '/who',
    bearer('approver-token-of-acme-0123456789abcdef')
  ).then((r) => {
    queued = true;
    return r;
  });
  await new Promise((r) => setTimeout(r, 50));
  t.notOk(queued, "acme's next request waits behind acme's held one");
  gates.get('a1')!();
  const [first, second] = await Promise.all([held, behind]);
  t.deepEqual(
    [first.body.company, second.body.company],
    ['acme', 'acme'],
    'both answered, in order'
  );

  // serialized() (the agent tools' write queue) is per company too.
  const order: string[] = [];
  let open!: () => void;
  const slowA = runInCompany(fake('acme'), () =>
    serialized(async () => {
      await new Promise<void>((r) => (open = r));
      order.push('acme');
    })
  );
  const fastB = runInCompany(fake('beta'), () =>
    serialized(async () => {
      order.push('beta');
    })
  );
  await fastB;
  t.deepEqual(order, ['beta'], "beta's write ran while acme's waited");
  open();
  await slowA;
  t.deepEqual(order, ['beta', 'acme']);
});

test('the cap: a further company is refused; none is closed; a queued write is kept', async (t) => {
  resetCompanies();
  process.env.PACIOLI_MAX_OPEN_COMPANIES = '2';
  registerCompany(fake('acme'));
  // A write waiting in acme's queue while the cap is hit.
  let open!: () => void;
  const write = runInCompany(fake('acme'), () =>
    serialized(async () => {
      await new Promise<void>((r) => (open = r));
      return 'written';
    })
  );
  let refused: { code?: string; status?: number } | null = null;
  try {
    registerCompany(fake('gamma'));
  } catch (e) {
    refused = e as { code?: string; status?: number };
  }
  t.deepEqual(
    [refused?.status, refused?.code],
    [503, 'company_limit'],
    'the third company: 503 company_limit'
  );
  t.deepEqual(
    companies().map((c) => c.id),
    ['main', 'acme'],
    'main and acme stay open'
  );
  await new Promise((r) => setTimeout(r, 20)); // the write has started
  open();
  t.equal(await write, 'written', "acme's queued write completed");
});

test("#46 P2 (verifier-2 r44): a token that is already a company's is refused", async (t) => {
  resetCompanies();
  delete process.env.PACIOLI_MAX_OPEN_COMPANIES;
  registerCompany(fake('acme'));
  const refusal = (company: CompanyContext) => {
    try {
      registerCompany(company);
      return null;
    } catch (e) {
      const { status, code } = e as { status?: number; code?: string };
      return [status, code];
    }
  };
  t.deepEqual(
    refusal({ ...fake('beta'), approverToken: fake('acme').approverToken }),
    [409, 'company_token_taken'],
    "beta with acme's approver token"
  );
  t.deepEqual(
    refusal({ ...fake('beta'), agentToken: fake('acme').approverToken }),
    [409, 'company_token_taken'],
    "beta's agent token = acme's approver token"
  );
  t.deepEqual(
    refusal({
      ...fake('beta'),
      approverToken: () => 'approver-token-of-main-0123456789',
    }),
    [409, 'company_token_taken'],
    "beta with main's approver token"
  );
  t.deepEqual(
    refusal({ ...fake('beta'), agentToken: fake('beta').approverToken }),
    [409, 'company_token_taken'],
    "beta's approver token = its own agent token"
  );
  t.deepEqual(
    companies().map((c) => c.id),
    ['main', 'acme'],
    'none of them registered'
  );
  t.equal(refusal(fake('beta')), null, 'beta with its own tokens: registered');
});

test('#46 (agent-dev r85 note 1): every token costs the same compares, whichever kind and company it is', (t) => {
  // main, acme and beta are open (above), main with both tokens here.
  process.env.PACIOLI_AGENT_TOOL_TOKEN = 'agent-token-of-main-0123456789';
  const real = crypto.timingSafeEqual;
  let compares = 0;
  crypto.timingSafeEqual = ((
    a: NodeJS.ArrayBufferView,
    b: NodeJS.ArrayBufferView
  ) => {
    compares += 1;
    return real(a, b);
  }) as typeof crypto.timingSafeEqual;
  const tokens = {
    'main approver': 'approver-token-of-main-0123456789',
    'main agent': 'agent-token-of-main-0123456789',
    'acme approver': 'approver-token-of-acme-0123456789abcdef',
    'acme agent': 'agent-token-of-acme-0123456789abcdef',
    'beta approver': 'approver-token-of-beta-0123456789abcdef',
    'beta agent': 'agent-token-of-beta-0123456789abcdef',
  };
  const seen: Record<string, [string, number]> = {};
  try {
    for (const [who, token] of Object.entries(tokens)) {
      compares = 0;
      const company = resolveCompany({
        headers: { authorization: `Bearer ${token}` },
      } as http.IncomingMessage);
      seen[who] = [company.id, compares];
    }
  } finally {
    crypto.timingSafeEqual = real;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  }
  const n = companies().length * 2;
  t.deepEqual(
    seen,
    {
      'main approver': ['main', n],
      'main agent': ['main', n],
      'acme approver': ['acme', n],
      'acme agent': ['acme', n],
      'beta approver': ['beta', n],
      'beta agent': ['beta', n],
    },
    `each token picks its company after all ${n} compares (both of each company's)`
  );
  t.end();
});

test("#64 (lead r68 item 3): a refused company's token, an open company's and an unknown one cost the same compares", (t) => {
  // main, acme and beta are open; 'gone' is refused (archived, or read at
  // boot and not opened), with its two tokens.
  process.env.PACIOLI_AGENT_TOOL_TOKEN = 'agent-token-of-main-0123456789';
  setRefusedTokens('gone', [
    'approver-token-of-gone-0123456789abcdef',
    'agent-token-of-gone-0123456789abcdef',
  ]);
  const real = crypto.timingSafeEqual;
  let compares = 0;
  crypto.timingSafeEqual = ((
    a: NodeJS.ArrayBufferView,
    b: NodeJS.ArrayBufferView
  ) => {
    compares += 1;
    return real(a, b);
  }) as typeof crypto.timingSafeEqual;
  const tokens = {
    'main approver': 'approver-token-of-main-0123456789',
    'acme agent': 'agent-token-of-acme-0123456789abcdef',
    'gone approver': 'approver-token-of-gone-0123456789abcdef',
    'gone agent': 'agent-token-of-gone-0123456789abcdef',
    unknown: 'a-token-nobody-has-0123456789abcdef',
  };
  const seen: Record<string, [string, number]> = {};
  try {
    for (const [who, token] of Object.entries(tokens)) {
      compares = 0;
      let answer: string;
      try {
        answer = resolveCompany({
          headers: { authorization: `Bearer ${token}` },
        } as http.IncomingMessage).id;
      } catch (e) {
        answer = (e as { code?: string }).code ?? 'error';
      }
      seen[who] = [answer, compares];
    }
  } finally {
    crypto.timingSafeEqual = real;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    resetRefusedTokens();
  }
  const n = companies().length * 2 + 2;
  t.deepEqual(
    seen,
    {
      'main approver': ['main', n],
      'acme agent': ['acme', n],
      'gone approver': ['company_token_required', n],
      'gone agent': ['company_token_required', n],
      unknown: ['company_token_required', n],
    },
    `each answer after all ${n} compares: the open companies' (2 each) and the refused set's (2)`
  );
  t.end();
});

test('#65: a cashier sign-in costs the same compares, live in either company, revoked or unknown; it is never main by default', async (t) => {
  // Two further companies whose files hold cashiers (stub files: only the
  // read of TillCashier is asked). main, acme and beta are open too.
  process.env.PACIOLI_AGENT_TOOL_TOKEN = 'agent-token-of-main-0123456789';
  const tok = (c: string) => `pacioli-cashier-${c.repeat(64)}`;
  const fileOf = (rows: [string, string, boolean][]) =>
    ({
      db: {
        getAllRaw: async () =>
          rows.map(([name, token, revoked]) => ({
            name,
            fullName: name,
            tokenDigest: cashierDigestHex(token),
            revokedAt: revoked ? '2026-12-02T10:00:00Z' : null,
          })),
      },
    } as unknown as Fyo);
  const cashA = fileOf([
    ['CSH-0000000a', tok('a'), false],
    ['CSH-0000000b', tok('b'), true],
  ]);
  const cashB = fileOf([['CSH-0000000c', tok('c'), false]]);
  await loadCashiers(cashA);
  await loadCashiers(cashB);
  registerCompany({ ...fake('cash-a'), fyo: () => cashA });
  registerCompany({ ...fake('cash-b'), fyo: () => cashB });
  const real = crypto.timingSafeEqual;
  let compares = 0;
  crypto.timingSafeEqual = ((
    a: NodeJS.ArrayBufferView,
    b: NodeJS.ArrayBufferView
  ) => {
    compares += 1;
    return real(a, b);
  }) as typeof crypto.timingSafeEqual;
  const tokens = {
    'cash-a live': tok('a'),
    'cash-b live': tok('c'),
    'cash-a revoked': tok('b'),
    unknown: tok('d'),
    'malformed (the prefix only)': 'pacioli-cashier-',
  };
  const seen: Record<string, [string, number]> = {};
  try {
    for (const [who, token] of Object.entries(tokens)) {
      compares = 0;
      let answer: string;
      try {
        answer = resolveCompany({
          headers: { authorization: `Bearer ${token}` },
        } as http.IncomingMessage).id;
      } catch (e) {
        answer = (e as { code?: string }).code ?? 'error';
      }
      seen[who] = [answer, compares];
    }
  } finally {
    crypto.timingSafeEqual = real;
    delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    unregisterCompany('cash-a');
    unregisterCompany('cash-b');
  }
  const n = (companies().length + 2) * 2 + 3;
  t.deepEqual(
    seen,
    {
      'cash-a live': ['cash-a', n],
      'cash-b live': ['cash-b', n],
      'cash-a revoked': ['cashier_token_invalid', n],
      unknown: ['cashier_token_invalid', n],
      'malformed (the prefix only)': ['cashier_token_invalid', n],
    },
    `each answer after all ${n} compares: the open companies' tokens (2 each) and every cashier (3)`
  );
  t.end();
});

test('#46 (lead r50 item 2): one token rule: a missing, short or agent-equal approver token is refused the same way for main and acme', (t) => {
  const savedApprover = process.env.PACIOLI_APPROVER_TOKEN;
  const savedAgent = process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const headers = { authorization: 'Bearer anything-at-all-0123456789abcdef' };
  const refusal = (run: () => unknown) => {
    try {
      run();
      return null;
    } catch (e) {
      const err = e as { code?: string; message: string };
      return { code: err.code, message: err.message };
    }
  };
  const asMain = (approver: string | undefined, agent: string | undefined) => {
    if (approver === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = approver;
    if (agent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    else process.env.PACIOLI_AGENT_TOOL_TOKEN = agent;
    // In main's request: outside one, with several open, there's no token
    // to use at all (core-dev-2's assertMainOutsideRequest; below).
    return refusal(() =>
      runInCompany(mainCompany(), () => authorizeApprover(headers))
    );
  };
  const asAcme = (approver: string | undefined, agent: string | undefined) =>
    refusal(() =>
      runInCompany(
        {
          id: 'acme',
          fyo: () => null,
          approverToken: () => approver,
          agentToken: () => agent,
        },
        () => authorizeApprover(headers)
      )
    );
  const equal = 'the-same-token-for-both-0123456789';
  const cases: [string, string | undefined, string | undefined, RegExp][] = [
    [
      'missing',
      undefined,
      'some-agent-token-0123456789abcdef',
      /is not set on the server/,
    ],
    [
      'short',
      'short-token',
      'some-agent-token-0123456789abcdef',
      /must be at least 24 characters/,
    ],
    [
      'agent-equal',
      equal,
      equal,
      /the approver and agent credentials must differ/,
    ],
  ];
  try {
    process.env.PACIOLI_APPROVER_TOKEN = 'main-approver-token-0123456789abcdef';
    const outside = refusal(() => authorizeApprover(headers));
    t.deepEqual(
      [
        outside?.code,
        /outside a company's request while \d+ companies are open/.test(
          String(outside?.message)
        ),
      ],
      ['APPROVER_SURFACE_DISABLED', true],
      `outside any request, with several open: refused, no fallback to main's token (${outside?.message})`
    );
    for (const [what, approver, agent, words] of cases) {
      const main = asMain(approver, agent);
      const acme = asAcme(approver, agent);
      t.deepEqual(
        [
          main?.code,
          words.test(String(main?.message)),
          acme?.code,
          words.test(String(acme?.message)),
        ],
        ['APPROVER_SURFACE_DISABLED', true, 'APPROVER_SURFACE_DISABLED', true],
        `${what}: refused for main and for acme alike (${main?.message} / ${acme?.message})`
      );
    }
  } finally {
    if (savedApprover === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = savedApprover;
    if (savedAgent === undefined) delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
    else process.env.PACIOLI_AGENT_TOOL_TOKEN = savedAgent;
  }
  t.end();
});

test('companies: close', async (t) => {
  resetCompanies();
  await new Promise<void>((r) => server.close(() => r()));
  restore('PACIOLI_APPROVER_TOKEN', saved.approver);
  restore('PACIOLI_AGENT_TOOL_TOKEN', saved.agent);
  restore('PACIOLI_MAX_OPEN_COMPANIES', saved.max);
  t.deepEqual(
    companies().map((c) => c.id),
    ['main'],
    'back to main only'
  );
});
