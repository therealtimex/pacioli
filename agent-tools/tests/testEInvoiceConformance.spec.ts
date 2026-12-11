/**
 * Pacioli #114 (tools r155, lead-agreed): the e-invoice adapter conformance
 * kit and the recorded-reply transport. No network beyond 127.0.0.1.
 *
 * - The kit (plan-114 §2's table) passes against:
 *   - the fake in-process (deduplicating, and not, as Viettel says it
 *     behaves);
 *   - the reference HTTP adapter over the fake in-process, recorded;
 *   - the same, replayed from the committed recordings (how CI runs a real
 *     adapter);
 *   - the same over real HTTP on 127.0.0.1 (`fetchTransport`).
 * - The committed recordings are exactly what the adapter and the fake
 *   produce now. Set PACIOLI_EINVOICE_RECORD=1 to write them again. They
 *   hold no account.
 * - The kit fails a broken adapter, each for its own reason:
 *   - one that sends again on its own after a lost reply (live, and on
 *     replay, where the extra request isn't in the recording);
 *   - one that calls a failed connection refused;
 *   - one that puts the account in a refusal;
 *   - one that drops the original from an adjusting invoice.
 *
 * Synthetic names only (rule 9).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import {
  ConformanceHarness,
  ConformanceService,
  conformanceRequest,
  Fault,
  FaultTransport,
  runConformance,
  Scenario,
  ScenarioId,
  ScenarioResult,
  SCENARIOS,
} from '../einvoice/conformance';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import { fakeHttpTransport, listenFakeHttp } from '../einvoice/fakeHttp';
import { JsonHttpProvider } from '../einvoice/jsonHttpProvider';
import type {
  EInvoiceProvider,
  IssueOutcome,
  IssueRequest,
  LookupOutcome,
  ProviderContext,
} from '../einvoice/provider';
import {
  Cassette,
  fetchTransport,
  RecordingTransport,
  redactRequest,
  ReplayTransport,
  Transport,
} from '../einvoice/transport';

const CREDS = {
  username: '0100000001-conformance',
  password: 'fake-conformance-pass-ABCDEFGH-0123',
};
const ctx: ProviderContext = { credentials: CREDS, environment: 'sandbox' };
const wrongCtx: ProviderContext = {
  credentials: { ...CREDS, password: `${CREDS.password}-wrong` },
  environment: 'sandbox',
};
const CLOCK = new Date('2026-07-15T03:00:00.000Z');
const ALL = new Set<ScenarioId>(SCENARIOS.map((s) => s.id));
const DIR = path.join(__dirname, '..', 'einvoice', 'recordings', 'fake-http');
const RECORD = process.env.PACIOLI_EINVOICE_RECORD === '1';

function newFake(s: Scenario, dedupe = true): FakeEInvoiceProvider {
  const fake = new FakeEInvoiceProvider(CREDS);
  fake.dedupe = dedupe;
  fake.now = () => CLOCK;
  if (s.arrange === 'code-later') fake.script('ok-code-later');
  if (s.arrange === 'refuse-content')
    fake.script(
      'refused:BUYER_TAX_ID:Mã số thuế người mua không hợp lệ (synthetic)'
    );
  return fake;
}

const never = () => new Promise<never>(() => undefined);

/** The fake in-process: a fault goes to whichever call comes next. */
function fakeHarness(
  opts: {
    dedupe?: boolean;
    wrap?: (p: EInvoiceProvider) => EInvoiceProvider;
  } = {}
): ConformanceHarness {
  const dedupe = opts.dedupe ?? true;
  return {
    name: dedupe ? 'fake' : 'fake (no dedupe)',
    supports: dedupe ? ALL : new Set([...ALL].filter((i) => i !== 'duplicate')),
    async start(s) {
      const fake = newFake(s, dedupe);
      const faults: Fault[] = [];
      const faulted: EInvoiceProvider = {
        id: 'fake',
        async issue(req, c) {
          const f = faults.shift();
          if (f === 'refuse-connection') fake.script('down');
          if (f === 'drop-before') fake.script('timeout-before');
          if (f === 'drop-after') fake.script('timeout-after');
          const o = await fake.issue(req, c);
          return f === 'error-after'
            ? { status: 'unknown', why: 'the provider answered 502' }
            : o;
        },
        async lookup(ref, c) {
          const f = faults.shift();
          if (f === 'refuse-connection') fake.scriptLookup('down');
          if (f === 'drop-before') return never();
          const o = await fake.lookup(ref, c);
          if (f === 'drop-after') return never();
          return o;
        },
        authorityCode: (ref, c) => fake.authorityCode(ref, c),
      };
      return {
        provider: opts.wrap ? opts.wrap(faulted) : faulted,
        ctx,
        wrongCtx,
        fault: (f) => faults.push(f),
        issued: () => fake.issued.length,
      };
    },
  };
}

/** The reference HTTP adapter over the fake in-process, every exchange recorded. */
function httpHarness(
  recorded: Map<ScenarioId, Cassette>,
  wrap?: (p: EInvoiceProvider) => EInvoiceProvider
): ConformanceHarness {
  return {
    name: 'fake-http (recorded)',
    supports: ALL,
    async start(s) {
      const fake = newFake(s);
      const faults = new FaultTransport(fakeHttpTransport(fake));
      const rec = new RecordingTransport(faults, CREDS);
      const provider = new JsonHttpProvider(rec);
      return {
        provider: wrap ? wrap(provider) : provider,
        ctx,
        wrongCtx,
        fault: (f) => faults.fault(f),
        issued: () => fake.issued.length,
        finish() {
          recorded.set(
            s.id,
            rec.cassette('fake-http', s.id, { issued: fake.issued.length })
          );
          return [];
        },
      };
    },
  };
}

const cassetteFile = (id: ScenarioId) => path.join(DIR, `${id}.json`);
const readCassette = (id: ScenarioId) =>
  JSON.parse(fs.readFileSync(cassetteFile(id), 'utf8')) as Cassette;

/** The reference HTTP adapter replayed from the committed recordings. */
function replayHarness(
  wrap?: (p: EInvoiceProvider) => EInvoiceProvider,
  wire?: (t: Transport) => Transport
): ConformanceHarness {
  return {
    name: 'fake-http (replayed)',
    supports: ALL,
    async start(s) {
      const cassette = readCassette(s.id);
      const replay = new ReplayTransport(cassette, CREDS);
      const provider = new JsonHttpProvider(wire ? wire(replay) : replay);
      return {
        provider: wrap ? wrap(provider) : provider,
        ctx,
        wrongCtx,
        fault: () => undefined, // the fault is in the recording
        issued: () => cassette.service.issued,
        finish() {
          const p: string[] = [];
          if (replay.unexpected.length)
            p.push(
              `the adapter sent ${replay.unexpected.length} request(s) the recording doesn't hold`
            );
          if (replay.remaining)
            p.push(
              `the adapter left ${replay.remaining} recorded request(s) unsent`
            );
          return p;
        },
      };
    },
  };
}

/**
 * The reference HTTP adapter over real HTTP to the fake on 127.0.0.1: one
 * server, a fresh fake behind it for each scenario.
 */
function loopbackHarness(
  server: { url: string },
  current: {
    fake: FakeEInvoiceProvider | null;
  }
): ConformanceHarness {
  return {
    name: 'fake-http (127.0.0.1)',
    supports: ALL,
    timeoutMs: 1000,
    async start(s): Promise<ConformanceService> {
      const fake = newFake(s);
      current.fake = fake;
      const faults = new FaultTransport(
        fetchTransport(server.url, { timeoutMs: 3000 })
      );
      return {
        provider: new JsonHttpProvider(faults),
        ctx,
        wrongCtx,
        fault: (f) => faults.fault(f),
        issued: () => fake.issued.length,
      };
    },
  };
}

const failed = (r: ScenarioResult[]) =>
  r
    .filter((x) => x.problems.length)
    .map((x) => `${x.id}: ${x.problems.join('; ')}`);

const problemsOf = (r: ScenarioResult[], id: ScenarioId) =>
  r.find((x) => x.id === id)?.problems ?? [];

/* ---- The broken adapters (each wraps a good one) ---- */

/** After no answer in 50 ms, sends the same request again on its own. */
const blindResend = (p: EInvoiceProvider): EInvoiceProvider => ({
  id: p.id,
  authorityCode: p.authorityCode?.bind(p),
  issue: async (req, c) => {
    const first = await Promise.race([
      p.issue(req, c).catch(() => null),
      new Promise<null>((r) => setTimeout(() => r(null), 50)),
    ]);
    return first ?? p.issue(req, c);
  },
  lookup: (ref, c) => p.lookup(ref, c),
});

/** Calls a failed connection refused. */
const refusesOnFailure = (p: EInvoiceProvider): EInvoiceProvider => ({
  id: p.id,
  issue: (req, c) =>
    p.issue(req, c).catch(
      (): IssueOutcome => ({
        status: 'refused',
        code: 'NETWORK',
        message: 'The provider could not be reached.',
      })
    ),
  lookup: (ref, c) =>
    p.lookup(ref, c).catch(
      (): LookupOutcome => ({
        status: 'refused',
        code: 'NETWORK',
        message: 'The provider could not be reached.',
      })
    ),
  authorityCode: p.authorityCode?.bind(p),
});

/** Puts the account it used in a refusal's words. */
const leaksAccount = (p: EInvoiceProvider): EInvoiceProvider => ({
  id: p.id,
  issue: async (req, c) => {
    const o = await p.issue(req, c);
    return o.status === 'refused'
      ? {
          ...o,
          message: `${o.message} (as ${c.credentials.username}/${c.credentials.password})`,
        }
      : o;
  },
  lookup: (ref, c) => p.lookup(ref, c),
  authorityCode: p.authorityCode?.bind(p),
});

/** Sends an adjusting invoice without the original it adjusts. */
const forgetsOriginal = (p: EInvoiceProvider): EInvoiceProvider => ({
  id: p.id,
  issue: (req, c) => {
    const { original: _o, ...rest } = req;
    return p.issue(rest as IssueRequest, c);
  },
  lookup: (ref, c) => p.lookup(ref, c),
  authorityCode: p.authorityCode?.bind(p),
});

/* ---- The good adapters pass ---- */

test('the kit: every scenario of plan-114 §2, the fake in-process (deduplicating)', async (t) => {
  const r = await runConformance(fakeHarness());
  t.deepEqual(failed(r), [], 'all pass');
  t.deepEqual(
    r.map((x) => [x.id, x.skipped]),
    SCENARIOS.map((s) => [s.id, null]),
    'all eleven ran, none skipped'
  );
  t.end();
});

test('the kit: the fake that issues a clientRef twice (as Viettel says it behaves): the required scenarios pass, duplicate is skipped', async (t) => {
  const r = await runConformance(fakeHarness({ dedupe: false }));
  t.deepEqual(failed(r), [], 'all that ran pass');
  t.deepEqual(
    r.filter((x) => x.skipped).map((x) => x.id),
    ['duplicate'],
    'only the optional duplicate is skipped, with why'
  );
  t.end();
});

const recorded = new Map<ScenarioId, Cassette>();

test('the kit: the reference HTTP adapter over the fake, every exchange recorded', async (t) => {
  const r = await runConformance(httpHarness(recorded));
  t.deepEqual(failed(r), [], 'all pass');
  t.equal(recorded.size, SCENARIOS.length, 'a recording for each scenario');
  t.end();
});

test('the recordings: committed, exactly what the adapter and the fake produce now, and no account in them', async (t) => {
  if (RECORD) {
    fs.mkdirSync(DIR, { recursive: true });
    for (const [id, c] of recorded)
      fs.writeFileSync(cassetteFile(id), `${JSON.stringify(c, null, 2)}\n`);
    t.comment(`PACIOLI_EINVOICE_RECORD=1: wrote ${recorded.size} recordings`);
  }
  for (const s of SCENARIOS)
    t.deepEqual(
      readCassette(s.id),
      JSON.parse(JSON.stringify(recorded.get(s.id))),
      `${s.id}: the committed recording is current`
    );
  const all = fs
    .readdirSync(DIR)
    .map((f) => fs.readFileSync(path.join(DIR, f), 'utf8'))
    .join('\n');
  const basic = Buffer.from(`${CREDS.username}:${CREDS.password}`).toString(
    'base64'
  );
  t.deepEqual(
    [
      CREDS.username,
      CREDS.password,
      basic,
      wrongCtx.credentials.password,
    ].filter((v) => all.includes(v)),
    [],
    'neither account, nor its Basic form, is in any recording'
  );
  t.match(
    all,
    /"authorization": "<redacted>"/,
    'the Authorization header is written as <redacted>'
  );
  const timeoutAfter = readCassette('timeout-after');
  t.deepEqual(
    [
      timeoutAfter.exchanges.map(
        (x) => `${x.request.method} ${x.request.path.split('/')[1]}`
      ),
      timeoutAfter.exchanges.map((x) =>
        x.reply ? x.reply.status : x.error ?? 'no reply'
      ),
      timeoutAfter.service.issued,
    ],
    [['POST invoices', 'GET invoices'], ['no reply', 200], 1],
    'timeout-after, as recorded: the send went and its reply was lost; the lookup found the one invoice'
  );
  t.deepEqual(
    readCassette('down').exchanges.map((x) => x.error ?? null),
    ['ECONNREFUSED', 'ECONNREFUSED'],
    'down, as recorded: two failed connections'
  );
  t.end();
});

test('the kit: the reference HTTP adapter replayed from the recordings (how CI runs a real adapter)', async (t) => {
  const r = await runConformance(replayHarness());
  t.deepEqual(
    failed(r),
    [],
    'all pass, every recorded exchange played, none extra'
  );
  t.end();
});

test('the kit: the reference HTTP adapter over real HTTP on 127.0.0.1 (fetchTransport)', async (t) => {
  const current: { fake: FakeEInvoiceProvider | null } = { fake: null };
  const server = await listenFakeHttp(() => current.fake!);
  try {
    const r = await runConformance(loopbackHarness(server, current));
    t.deepEqual(failed(r), [], 'all pass');
  } finally {
    await server.close();
  }
  t.end();
});

/* ---- The broken adapters fail, each for its own reason ---- */

test('the kit fails an adapter that sends again on its own after a lost reply: two invoices', async (t) => {
  const r = await runConformance(
    fakeHarness({ dedupe: false, wrap: blindResend })
  );
  t.match(
    problemsOf(r, 'timeout-after').join('; '),
    /should hold 1 invoice: the adapter sent again on its own/,
    'timeout-after fails: the provider holds two'
  );
  t.end();
});

test('on replay, the same adapter fails without any provider: the extra send isn’t in the recording', async (t) => {
  const r = await runConformance(replayHarness(blindResend));
  t.match(
    problemsOf(r, 'timeout-after').join('; '),
    /sent 1 request\(s\) the recording doesn't hold/,
    'timeout-after fails on replay'
  );
  t.end();
});

test('the kit fails an adapter that calls a failed connection refused', async (t) => {
  const r = await runConformance(httpHarness(new Map(), refusesOnFailure));
  t.match(
    problemsOf(r, 'down').join('; '),
    /issue: expected unknown \(never refused: it isn't known it wasn't issued\), got refused; lookup: expected unknown, got refused/,
    'down fails'
  );
  t.end();
});

test('the kit fails an adapter that puts the account in a refusal', async (t) => {
  const r = await runConformance(httpHarness(new Map(), leaksAccount));
  for (const id of ['refused', 'auth', 'adjusting-unknown-original'] as const)
    t.match(
      problemsOf(r, id).join('; '),
      /an answer holds the account's username or password/,
      `${id} fails`
    );
  t.end();
});

test('the kit fails an adapter that drops the original from an adjusting invoice', async (t) => {
  const r = await runConformance(httpHarness(new Map(), forgetsOriginal));
  t.match(
    problemsOf(r, 'adjusting').join('; '),
    /the adjusting invoice: expected issued, got refused/,
    'adjusting fails'
  );
  t.end();
});

test('on replay, a request that differs from the recording only in its body fails: the adjusting invoice without its original', async (t) => {
  const r = await runConformance(replayHarness(forgetsOriginal));
  t.match(
    problemsOf(r, 'adjusting').join('; '),
    /the adjusting invoice: expected issued, got unknown; .*sent 1 request\(s\) the recording doesn't hold; .*left 1 recorded request\(s\) unsent/,
    'adjusting fails on replay: same method and path, another body'
  );
  t.deepEqual(
    failed(r).map((x) => x.split(':')[0]),
    ['adjusting', 'adjusting-unknown-original'],
    'only the two adjusting scenarios differ'
  );
  t.end();
});

/** An adapter that stopped sending one header (verifier-2 r155 S3-2). */
const dropsHeader =
  (header: string) =>
  (inner: Transport): Transport => ({
    send: (req) => {
      const headers = { ...req.headers };
      delete headers[header];
      return inner.send({ ...req, headers });
    },
  });

test('verifier-2 r155 S3-2: on replay, an adapter that stops sending a header fails, the Authorization header among them', async (t) => {
  for (const header of ['authorization', 'accept']) {
    const r = await runConformance(
      replayHarness(undefined, dropsHeader(header))
    );
    t.deepEqual(
      r.filter((x) => !x.skipped && !x.problems.length).map((x) => x.id),
      [],
      `without ${header}: every scenario fails on replay`
    );
    t.match(
      problemsOf(r, 'ok').join('; '),
      /^issue: expected issued, got unknown; .*sent 2 request\(s\) the recording doesn't hold/,
      `without ${header}: neither of ok's two requests is the recorded one`
    );
  }
  t.end();
});

test('verifier-2 r155 S4-2: a username or password in a request, alone or in base64, is written as its placeholder', (t) => {
  const b64 = (v: string) =>
    Buffer.from(v).toString('base64').replace(/=+$/, '');
  const out = redactRequest(
    {
      method: 'POST',
      path: `/login?user=${CREDS.username}`,
      headers: { 'X-Token': b64(CREDS.password), Authorization: 'Bearer x' },
      body: JSON.stringify({
        user: b64(CREDS.username),
        pass: CREDS.password,
      }),
    },
    CREDS
  );
  t.deepEqual(
    out,
    {
      method: 'POST',
      path: '/login?user=<username>',
      headers: { authorization: '<redacted>', 'x-token': '<password>' },
      body: JSON.stringify({ user: '<username>', pass: '<password>' }),
    },
    'each value, plain or base64, becomes its placeholder; Authorization is <redacted>'
  );
  t.end();
});

test('the fixed requests: the same bytes every run; the adjusting one a decrease naming its original', (t) => {
  t.equal(
    JSON.stringify(conformanceRequest('original')),
    JSON.stringify(conformanceRequest('original')),
    'deterministic'
  );
  const adj = conformanceRequest('adjusting', {
    series: 'C26TMK',
    number: '0000001',
    authorityCode: 'M1-26-X',
  });
  t.deepEqual(
    [adj.kind, adj.adjustment, adj.totals.total, adj.original?.number],
    ['adjusting', 'decrease', '-330000.00', '0000001']
  );
  t.notEqual(
    conformanceRequest('bad-buyer').clientRef,
    conformanceRequest('original').clientRef,
    'the refused request has its own clientRef'
  );
  t.end();
});
