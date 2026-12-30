/**
 * Every answer that can carry an owner key asks server/ownPage.ts first (the
 * Lead, 29 December 2026, after 339177b3's S2 on "this is the books"). An
 * owner key leaves the server only through what makes or reads one for an
 * answer, listed in KEY_MAKERS. A new call of one, anywhere outside the specs,
 * makes this red until it is guarded and listed, as testKeylessRoutes does
 * for routes without a key. The routes themselves come from the server's own
 * table; testKeyRelease.spec.ts refuses each one through a web server.
 */
import fs from 'fs';
import path from 'path';
import { Router } from 'server/http';
import { registerRoutes } from 'server/routes';
import test from 'tape';

const repoRoot = path.resolve(__dirname, '..', '..');

/** What makes an owner key or reads one into an answer: where it is called. */
const KEY_MAKERS: Record<string, Record<string, number>> = {
  // A new company's keys (POST /api/companies).
  createCompanyFolder: { 'server/routes/companies.ts': 1 },
  // A company's key again (POST /api/companies/:id/approver-token).
  revealApproverToken: { 'server/routes/companies.ts': 1 },
  // A copy's new keys, and "this is the books" where a copy knows the keys.
  replaceBothTokens: { 'server/routes/companyCopy.ts': 2 },
  // The first key, at the first run (POST /api/setup/claim).
  'runInCompany(mainCompany(), approverToken)': {
    'server/routes/setup.ts': 1,
  },
};

/** The routes whose answer carries an owner key, and where they are. */
const KEY_ROUTES: Record<string, string> = {
  'POST /api/companies': 'server/routes/companies.ts',
  'POST /api/companies/:id/approver-token': 'server/routes/companies.ts',
  'POST /api/company-copy/new-keys': 'server/routes/companyCopy.ts',
  'POST /api/company-copy/books': 'server/routes/companyCopy.ts',
  'POST /api/setup/claim': 'server/routes/setup.ts',
};

function sources(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(path.join(repoRoot, dir), {
    withFileTypes: true,
  })) {
    const rel = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'tests' && e.name !== 'node_modules')
        out.push(...sources(rel));
    } else if (e.name.endsWith('.ts') && !e.name.endsWith('.spec.ts'))
      out.push(rel.split(path.sep).join('/'));
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('owner keys: every call that makes or reads one for an answer is listed', (t) => {
  const files = [...sources('server'), ...sources('agent-tools')];
  t.ok(files.length > 100, `${files.length} source files read`);
  for (const [maker, listed] of Object.entries(KEY_MAKERS)) {
    const call = maker.includes('(')
      ? new RegExp(escape(maker), 'g')
      : new RegExp(`(?<!function )\\b${maker}\\(`, 'g');
    const found: Record<string, number> = {};
    for (const f of files) {
      const text = fs
        .readFileSync(path.join(repoRoot, f), 'utf8')
        // Comments say the names too.
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      const n = (text.match(call) ?? []).length;
      if (n) found[f] = n;
    }
    t.deepEqual(
      found,
      listed,
      `${maker}: called only where listed (a new place: guard it with assertNotThroughWebServer, then list it)`
    );
  }
  t.end();
});

test('owner keys: each such route is in the table, in a file that asks first', (t) => {
  const router = new Router();
  registerRoutes(router);
  const table = new Set(router.routes.map((r) => `${r.method} ${r.pattern}`));
  for (const [route, file] of Object.entries(KEY_ROUTES)) {
    t.ok(table.has(route), `${route} is served`);
    const text = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    const asks = (text.match(/assertNotThroughWebServer\(/g) ?? []).length;
    const routes = Object.values(KEY_ROUTES).filter((f) => f === file).length;
    t.ok(
      asks >= routes,
      `${file} asks ${asks} times for ${routes} route(s) that show a key`
    );
    const spends = (text.match(/spendRelease\(/g) ?? []).length;
    t.ok(spends >= routes, `${file}: a release used up at each showing`);
  }
  t.end();
});
