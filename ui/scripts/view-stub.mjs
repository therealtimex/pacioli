#!/usr/bin/env node
/**
 * A stand-in for the WP4 read-only view routes (/api/view/…) until they
 * merge to master: serves the SYNTHETIC fixtures in ui/tests/fixtures/view/
 * (response bodies captured from the real routes, agent-tools/VIEW.md) with
 * the same auth rules (approver Bearer only; the agent token 403; anything
 * else 401) and the same query checks (unknown or missing params 400), and
 * proxies every other path (/, /assets, /api/approvals, /api/health) to a
 * real Pacioli server. Development only; never part of the build. A fixture
 * is served as captured, whatever the period asked for.
 *
 *   node ui/scripts/view-stub.mjs --port 7466 --upstream http://127.0.0.1:7460 \
 *        --token-file <data dir>/approver.token [--agent-token <t>]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const port = Number(arg('port', '7466'));
const upstream = new URL(arg('upstream', 'http://127.0.0.1:7460'));
const token = fs.readFileSync(arg('token-file', ''), 'utf8').trim();
const agentToken = arg(
  'agent-token',
  process.env.PACIOLI_AGENT_TOOL_TOKEN ?? ''
);
const dir = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'view'
);
const fixture = (name) => {
  const f = path.join(dir, `${name}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
};

function send(res, status, body) {
  const s = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(s);
}
const fail = (res, status, code, error) =>
  send(res, status, { success: false, error, code, details: null });

const PERIOD = ['from', 'to'];
/** Allowed and required query params per route, as VIEW.md has them. */
const QUERY = {
  company: [[], []],
  'trial-balance': [[...PERIOD, 'format'], PERIOD],
  ledger: [
    ['account', ...PERIOD],
    ['account', ...PERIOD],
  ],
  document: [[], []],
  'vat-invoices': [
    ['kind', ...PERIOD],
    ['kind', ...PERIOD],
  ],
  bank: [[], []],
  'bank/lines': [['account', 'status', ...PERIOD, 'limit'], []],
  'agent-actions': [['limit', 'before'], []],
};
const DOCUMENTS = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
];
const code = (account) => (account ?? '').split(/\s/)[0];

/** [status, body] for a view route, from the fixtures. */
function view(sub, q) {
  const parts = sub.split('/').filter(Boolean).map(decodeURIComponent);
  const route =
    parts[0] === 'bank' && parts[1] === 'lines' ? 'bank/lines' : parts[0];
  const rule = QUERY[route];
  if (!rule) return [404, { code: 'NOT_FOUND', error: `No view ${sub}` }];
  const issues = [];
  for (const k of q.keys()) {
    if (!rule[0].includes(k))
      issues.push({
        field: k,
        message: `unknown field; allowed fields are ${rule[0].join(', ')}`,
      });
  }
  for (const k of rule[1])
    if (!q.get(k)) issues.push({ field: k, message: 'is required' });
  if (issues.length) {
    return [
      400,
      {
        code: 'VALIDATION_ERROR',
        error: issues.map((i) => `${i.field}: ${i.message}`).join('; '),
        details: { field: issues[0].field, issues },
      },
    ];
  }
  const found = (name) => {
    const f = fixture(name);
    return f
      ? [200, f]
      : [
          404,
          { code: 'NOT_FOUND', error: `${name} is not among the fixtures` },
        ];
  };
  switch (route) {
    case 'trial-balance':
      return found(
        q.get('format') === 'tt133'
          ? 'trial-balance-tt133'
          : 'trial-balance-plain'
      );
    case 'ledger':
      return found(`ledger-${code(q.get('account'))}`);
    case 'document':
      if (!DOCUMENTS.includes(parts[1])) {
        return [
          400,
          {
            code: 'VALIDATION_ERROR',
            error: `schemaName: must be one of ${DOCUMENTS.join(', ')}`,
            details: { field: 'schemaName' },
          },
        ];
      }
      return found(`document-${parts[1]}-${parts[2]}`);
    case 'vat-invoices':
      return found(q.get('kind') === 'purchase' ? 'vat-purchase' : 'vat-sales');
    case 'bank/lines': {
      const [status, f] = found(
        q.get('account')
          ? `bank-lines-${code(q.get('account'))}`
          : 'bank-lines-1121-01'
      );
      if (status !== 200) return [status, f];
      const want = q.get('status') ?? 'all';
      const lines = f.lines.filter(
        (l) =>
          want === 'all' ||
          (want === 'reconciled'
            ? l.status === 'Reconciled'
            : l.status !== 'Reconciled')
      );
      return [
        200,
        {
          ...f,
          count: lines.length,
          total: lines.length,
          truncated: false,
          lines,
        },
      ];
    }
    case 'agent-actions': {
      // The stub pages by position; the real route's cursor is opaque too.
      const all = fixture('agent-actions').actions;
      const start = Number(q.get('before') ?? 0);
      const limit = Number(q.get('limit') ?? 50);
      const page = all.slice(start, start + limit);
      const next = start + limit < all.length ? String(start + limit) : null;
      return [
        200,
        { success: true, count: page.length, actions: page, nextBefore: next },
      ];
    }
    default:
      return found(route);
  }
}

http
  .createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stub');
    if (url.pathname.startsWith('/api/view/')) {
      if (req.method !== 'GET')
        return fail(res, 405, 'METHOD_NOT_ALLOWED', 'GET only');
      const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '');
      const bearer = m?.[1].trim();
      if (!bearer)
        return fail(
          res,
          401,
          'UNAUTHORIZED',
          'The view routes need Authorization: Bearer <PACIOLI_APPROVER_TOKEN>.'
        );
      if (agentToken && bearer === agentToken)
        return fail(
          res,
          403,
          'FORBIDDEN',
          'Agent credentials are refused here.'
        );
      if (bearer !== token)
        return fail(res, 401, 'UNAUTHORIZED', 'Invalid approver token.');
      const [status, body] = view(
        url.pathname.slice('/api/view/'.length),
        url.searchParams
      );
      if (status !== 200)
        return send(res, status, { success: false, details: null, ...body });
      return send(res, 200, body);
    }
    const up = http.request(
      {
        host: upstream.hostname,
        port: upstream.port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: upstream.host },
      },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      }
    );
    up.on('error', (e) => fail(res, 502, 'UPSTREAM', e.message));
    req.pipe(up);
  })
  .listen(port, '127.0.0.1', () =>
    console.log(
      `[view-stub] http://127.0.0.1:${port} → ${upstream.origin} (view routes from fixtures)`
    )
  );
