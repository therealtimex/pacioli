#!/usr/bin/env node
/**
 * A stand-in for the WP4 read-only view routes (/api/view/…) until they
 * merge: serves the SYNTHETIC fixtures in ui/tests/fixtures/view/ with the
 * same auth rules (approver Bearer only; the agent token 403; anything else
 * 401), and proxies every other path (/, /assets, /api/approvals,
 * /api/health) to a real Pacioli server. Development only; not shipped.
 *
 *   node ui/scripts/view-stub.mjs --port 7466 --upstream http://127.0.0.1:7460 \
 *        --token-file <data dir>/approver.token [--agent-token <t>]
 *
 * Shapes: team/ui-dev/wp5-view-contract.md. Delete this file when the real
 * routes are on master.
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

/** The fixture for a ledger: matched by account name or leading code; empty otherwise. */
function ledger(q) {
  const account = q.get('account') ?? '';
  const code = account.split(' - ')[0];
  const f = fixture(`ledger-${code}`);
  const from = q.get('from');
  const to = q.get('to');
  if (f) return { ...f, fromDate: from ?? f.fromDate, toDate: to ?? f.toDate };
  return {
    account,
    currency: 'VND',
    accountCurrency: null,
    fromDate: from,
    toDate: to,
    opening: { balance: '0.00' },
    lines: [],
    totals: { debit: '0.00', credit: '0.00' },
    closing: { balance: '0.00' },
  };
}

function view(sub, q) {
  const parts = sub.split('/').filter(Boolean).map(decodeURIComponent);
  const period = (x) => ({
    ...x,
    fromDate: q.get('from') ?? x.fromDate,
    toDate: q.get('to') ?? x.toDate,
  });
  switch (parts[0]) {
    case 'company':
      return fixture('company');
    case 'trial-balance':
      return period(
        fixture(
          q.get('format') === 'tt133'
            ? 'trial-balance-tt133'
            : 'trial-balance-plain'
        )
      );
    case 'ledger':
      return ledger(q);
    case 'document':
      return (
        fixture(`document-${parts[1]}-${parts[2]}`) ?? {
          notFound: `${parts[1]} ${parts[2]}`,
        }
      );
    case 'vat-invoices':
      return period(
        fixture(q.get('kind') === 'purchase' ? 'vat-purchase' : 'vat-sales')
      );
    case 'bank':
      if (parts[1] === 'lines') {
        const code = (q.get('account') ?? '').split(' - ')[0];
        const f = fixture(`bank-lines-${code}`) ?? {
          account: q.get('account'),
          currency: 'VND',
          lines: [],
        };
        const status = q.get('status') ?? 'all';
        const lines = f.lines.filter(
          (l) => status === 'all' || l.status.toLowerCase() === status
        );
        return { ...f, status, count: lines.length, truncated: false, lines };
      }
      return fixture('bank');
    case 'agent-actions': {
      const all = fixture('agent-actions').actions;
      const before = q.get('before');
      const limit = Number(q.get('limit') ?? 50);
      const rest = before ? all.filter((a) => a.created < before) : all;
      const page = rest.slice(0, limit);
      return {
        count: page.length,
        actions: page,
        nextBefore: rest.length > limit ? page[page.length - 1].created : null,
      };
    }
    default:
      return undefined;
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
      const result = view(
        url.pathname.slice('/api/view/'.length),
        url.searchParams
      );
      if (result === undefined)
        return fail(res, 404, 'NOT_FOUND', `No view ${url.pathname}`);
      if (result?.notFound)
        return fail(res, 404, 'NOT_FOUND', `${result.notFound} does not exist`);
      return send(res, 200, { success: true, result });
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
