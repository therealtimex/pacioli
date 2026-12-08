/**
 * #84 P1 (lead core r89/r90): the company's time zone, server side.
 *
 * - The name: kept as the IANA name given, in IANA's spelling, never
 *   resolved to ICU's alias (Asia/Ho_Chi_Minh stays itself); offsets and
 *   unknown names are refused.
 * - core2 r102 (core-verify r51 notes 1-2): `Etc/GMT±n` is refused (IANA's
 *   inverted sign); a name in neither list takes IANA's case from the
 *   runtime when that is the same name, else it is refused naming the one
 *   it stands for; the old US rule names are refused (Node 24's ICU keeps
 *   them as names of their own); IANA's current names ICU spells the old way (Europe/Kyiv) are kept;
 *   `UTC` and `Etc/UTC` are taken. Every refusal says why, on all four
 *   ways in. A name stored before these checks reads as stored.
 * - The country's: Pacioli's table (Vietnam), countryInfo's single zone
 *   (Kenya), else UTC said so (`fallback`: the United States, Canada).
 * - Setup stores it (given, else the country's when it has one); setup
 *   with a bad one is refused naming the field (env, setup page, a further
 *   company).
 * - The owner sets it on POST /api/approvals/settings (recorded), null goes
 *   back to the country's (the stored value deleted); agents read it on
 *   get_company_context and the company view.
 * - A file made before #84: read from the country, nothing written on open
 *   (the version stamp's sync included), nor after the owner's reset.
 *
 * Synthetic companies; tokens made up for the test.
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  countryTimeZone,
  countryZoneFor,
  setupTimeZone,
  timeZoneName,
  timeZoneRefusal,
} from 'models/companyTimeZone';
import { RunningServer, startServer } from 'server/app';
import test from 'tape';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-tz-'));
const dbPath = path.join(dir, 'pacioli.books.db');
const MAIN_TOKEN = 'main-approver-token-for-time-zone-0123456789';
const MAIN_AGENT = 'main-agent-token-for-time-zone-0123456789abcd';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
  claim: process.env.PACIOLI_SETUP_CLAIM_FILE,
};
let running: RunningServer | undefined;
/** Each further company's two tokens, as made below (core2 r105). */
const further: Record<string, { approver: string; agent: string }> = {};

async function restart(
  config: Parameters<typeof startServer>[0]
): Promise<RunningServer> {
  if (running) {
    await running.close();
    running = undefined;
  }
  running = await startServer(config);
  return running;
}

async function call(
  method: string,
  p: string,
  token?: string | null,
  body?: unknown
): Promise<{ status: number; json: Any }> {
  const res = await fetch(`${running!.url}${p}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const code = (r: { json: Any }) => r.json?.error?.code ?? r.json?.code;
const who = { approverId: 'owner-1', approverKind: 'human', reason: 'the company is in that zone' };

/** The `timeZone` SingleValue rows in a company file, as stored. */
function zoneRows(file: string): { value: string | null }[] {
  const db = new BetterSQLite3(file, { readonly: true });
  try {
    return db
      .prepare(
        "SELECT value FROM SingleValue WHERE parent = 'SystemSettings' AND fieldname = 'timeZone'"
      )
      .all() as { value: string | null }[];
  } finally {
    db.close();
  }
}

/** What the company view and get_company_context say. */
async function zoneSeen(agent: string, approver: string) {
  const view = await call('GET', '/api/view/company', approver);
  const ctx = await call('POST', '/api/agent-tools/get_company_context', agent, {});
  const pick = (x: Any) => (x ? [x.timeZone, x.timeZoneSource] : [view.status, ctx.status]);
  const data = ctx.json?.data ?? ctx.json?.result ?? ctx.json;
  return { view: pick(view.json?.company), tool: pick(data) };
}

test('time zone: the name is an IANA name, kept as given in IANA case', (t) => {
  t.deepEqual(
    [
      'Asia/Ho_Chi_Minh',
      'asia/ho_chi_minh',
      ' UTC ',
      'Asia/Saigon',
      'America/Argentina/Buenos_Aires',
      'America/New_York',
    ].map(timeZoneName),
    [
      'Asia/Ho_Chi_Minh',
      'Asia/Ho_Chi_Minh',
      'UTC',
      'Asia/Saigon',
      'America/Argentina/Buenos_Aires',
      'America/New_York',
    ],
    "kept as given (never ICU's Asia/Saigon for Asia/Ho_Chi_Minh), in IANA case, trimmed"
  );
  t.deepEqual(
    ['+07:00', 'GMT+7 ', 'Mars/Base', 'Asia', '', '   ', 42, null, undefined, 'a/'.repeat(40)].map(
      timeZoneName
    ),
    [null, null, null, null, null, null, null, null, null, null],
    'an offset, an unknown name, an empty or non-string value: not a zone'
  );
  t.end();
});

test('time zone (r102): offsets, aliases and rule names refused, saying why; current names kept', (t) => {
  t.deepEqual(
    ['Etc/GMT+7', 'Etc/GMT-7', 'etc/gmt+7', 'ETC/GMT-14', 'Etc/GMT+0'].map(timeZoneName),
    [null, null, null, null, null],
    "Etc/GMT±n: refused (IANA's sign is inverted)"
  );
  t.match(
    timeZoneRefusal('Etc/GMT+7') ?? '',
    /is an offset, not a place .*Etc\/GMT\+7 is UTC−7.*: use a place name \(Asia\/Ho_Chi_Minh\)$/,
    'the refusal says why, and what to use'
  );
  t.deepEqual(
    ['UTC', 'utc', 'Etc/UTC', 'etc/utc'].map(timeZoneName),
    ['UTC', 'UTC', 'Etc/UTC', 'Etc/UTC'],
    'UTC and Etc/UTC taken'
  );
  t.deepEqual(
    ['us/pacific', 'US/Pacific', 'GMT', 'Etc/GMT0', 'Etc/Zulu', 'europe/kiev'].map(timeZoneName),
    [null, null, null, null, null, 'Europe/Kiev'],
    'an alias in neither list naming another zone: refused; one in a list: its spelling'
  );
  t.deepEqual(
    ['US/Pacific', 'GMT'].map(timeZoneRefusal),
    [
      'is an alias: use the name it stands for (America/Los_Angeles)',
      'is an alias: use the name it stands for (UTC)',
    ],
    'the alias refusal names the zone to use'
  );
  t.deepEqual(
    ['EST5EDT', 'pst8pdt', 'CST6CDT', 'MST7MDT'].map(timeZoneName),
    [null, null, null, null],
    'the old US rule names: refused on every Node'
  );
  t.equal(
    timeZoneRefusal('est5edt'),
    'is a rule name, not a place: use a place name (America/New_York)',
    'naming the place'
  );
  t.deepEqual(
    ['europe/kyiv', 'Asia/Yangon', 'america/nuuk', 'Pacific/Kanton', 'Pacific/Pohnpei', 'pacific/chuuk'].map(timeZoneName),
    ['Europe/Kyiv', 'Asia/Yangon', 'America/Nuuk', 'Pacific/Kanton', 'Pacific/Pohnpei', 'Pacific/Chuuk'],
    "IANA's current names ICU spells the old way: kept, in IANA's spelling"
  );
  t.deepEqual(
    ['Mars/Base', '+07:00', 42].map(timeZoneRefusal),
    [
      'is not an IANA time zone (e.g. Asia/Ho_Chi_Minh, America/New_York)',
      'is not an IANA time zone (e.g. Asia/Ho_Chi_Minh, America/New_York)',
      'is not an IANA time zone (e.g. Asia/Ho_Chi_Minh, America/New_York)',
    ],
    'an unknown name or an offset: as before'
  );
  t.deepEqual(
    ['Asia/Ho_Chi_Minh', 'Asia/Saigon', 'asia/bangkok'].map(timeZoneRefusal),
    [null, null, null],
    'no refusal for a name taken'
  );
  t.end();
});

test('time zone (r103): Etc/GMT±0 points to UTC; EST, MST, HST name the place too', (t) => {
  t.deepEqual(
    ['Etc/GMT+0', 'Etc/GMT-0', 'etc/gmt+0', 'ETC/GMT-00'].map(timeZoneName),
    [null, null, null, null],
    'Etc/GMT±0: refused, as before'
  );
  t.deepEqual(
    ['Etc/GMT+0', 'etc/gmt-0'].map(timeZoneRefusal),
    ['is an offset of zero, not a place: use UTC', 'is an offset of zero, not a place: use UTC'],
    'its refusal points to UTC, not to a place name (verifier-2 r102 note 1)'
  );
  t.match(timeZoneRefusal('Etc/GMT+1') ?? '', /use a place name \(Asia\/Ho_Chi_Minh\)$/, 'a non-zero offset: as before');
  t.deepEqual(
    ['EST', 'est', 'MST', 'HST'].map(timeZoneName),
    [null, null, null, null],
    'EST, MST, HST: refused, any case'
  );
  t.deepEqual(
    ['EST', 'mst', 'HST'].map(timeZoneRefusal),
    [
      'is an alias of America/Panama; for US Eastern time use America/New_York',
      'is an alias of America/Phoenix; for US Mountain time use America/Denver',
      'is an alias of Pacific/Honolulu; for Hawaii use Pacific/Honolulu, for the Aleutian Islands America/Adak',
    ],
    "IANA's link, and the place an owner typing it most likely means (verifier-2 r102 note 2)"
  );
  t.deepEqual(
    ['America/Panama', 'America/New_York', 'America/Phoenix', 'America/Denver', 'Pacific/Honolulu', 'America/Adak'].map(
      timeZoneName
    ),
    ['America/Panama', 'America/New_York', 'America/Phoenix', 'America/Denver', 'Pacific/Honolulu', 'America/Adak'],
    'every name the words offer is taken'
  );
  t.deepEqual(
    ['EST5EDT', 'CET', 'US/Eastern'].map(timeZoneRefusal),
    [
      'is a rule name, not a place: use a place name (America/New_York)',
      'is an alias: use the name it stands for (Europe/Brussels)',
      'is an alias: use the name it stands for (America/New_York)',
    ],
    'rule names and other aliases: as before'
  );
  t.end();
});

test("time zone: the country's, else UTC said so (lead r90: no US guess)", (t) => {
  t.deepEqual(
    ['vn', 'VN', 'ke', 'us', 'ca', 'zz', '', null].map((c) => countryTimeZone(c)),
    [
      { timeZone: 'Asia/Ho_Chi_Minh', timeZoneSource: 'country' },
      { timeZone: 'Asia/Ho_Chi_Minh', timeZoneSource: 'country' },
      { timeZone: 'Africa/Nairobi', timeZoneSource: 'country' },
      { timeZone: 'UTC', timeZoneSource: 'fallback' },
      { timeZone: 'UTC', timeZoneSource: 'fallback' },
      { timeZone: 'UTC', timeZoneSource: 'fallback' },
      { timeZone: 'UTC', timeZoneSource: 'fallback' },
      { timeZone: 'UTC', timeZoneSource: 'fallback' },
    ],
    "Vietnam: the table; Kenya: countryInfo's single zone; the United States, Canada, an unknown code: UTC, fallback"
  );
  t.deepEqual(
    [
      setupTimeZone(),
      setupTimeZone(null),
      setupTimeZone(''),
      setupTimeZone('America/Chicago'),
    ],
    [null, null, null, 'America/Chicago'],
    'lead core2 r106: setup stores only a zone given; none from the country'
  );
  t.deepEqual(
    ['Vietnam', 'Kenya', 'United States', 'Canada'].map(countryZoneFor),
    ['Asia/Ho_Chi_Minh', 'Africa/Nairobi', null, null],
    "the zone a new company reads from its country (shown at setup, not stored); nothing for a country with several"
  );
  t.end();
});

test('time zone: a Vietnam company set up without a zone stores none and reads its country’s (lead core2 r106); the view and the agent read it', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = MAIN_TOKEN;
  process.env.PACIOLI_AGENT_TOOL_TOKEN = MAIN_AGENT;
  delete process.env.PACIOLI_SETUP_CLAIM_FILE;
  await restart({
    port: 0,
    dbPath,
    newCompany: { companyName: 'Time Zone Sample Co', country: 'Vietnam' },
  });
  t.deepEqual(zoneRows(dbPath), [], 'no timeZone row: none was given (r106)');
  t.deepEqual(
    await zoneSeen(MAIN_AGENT, MAIN_TOKEN),
    {
      view: ['Asia/Ho_Chi_Minh', 'country'],
      tool: ['Asia/Ho_Chi_Minh', 'country'],
    },
    "the company view and get_company_context: Asia/Ho_Chi_Minh, the country's"
  );
  const settings = await call('GET', '/api/approvals/settings', MAIN_TOKEN);
  t.deepEqual(
    [settings.status, settings.json.settings.timeZone, settings.json.settings.timeZoneSource],
    [200, 'Asia/Ho_Chi_Minh', 'country'],
    'the approval settings show it'
  );
});

test('time zone: the owner sets it (recorded), the same again changes nothing, a bad one or an agent is refused, null goes back to the country', async (t) => {
  const set = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    timeZone: 'asia/bangkok',
    ...who,
  });
  t.deepEqual(
    [set.status, set.json.changed, set.json.settings.timeZone, set.json.settings.timeZoneSource, typeof set.json.actionId],
    [200, true, 'Asia/Bangkok', 'set', 'string'],
    'set: Asia/Bangkok (IANA case), recorded'
  );
  t.deepEqual(zoneRows(dbPath), [{ value: 'Asia/Bangkok' }], 'stored');
  const actions = await call('GET', '/api/approvals/actions', MAIN_TOKEN);
  const recorded = actions.json.actions.find((a: Any) => a.id === set.json.actionId);
  t.deepEqual(
    [recorded.action, recorded.approverId, recorded.detail],
    [
      'set_company_time_zone',
      'owner-1',
      { from: 'Asia/Ho_Chi_Minh', fromSource: 'country', to: 'Asia/Bangkok', toSource: 'set' },
    ],
    'the approver action: who, and the zone before and after'
  );

  const again = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    timeZone: 'Asia/Bangkok',
    ...who,
  });
  t.deepEqual([again.status, again.json.changed, again.json.actionId], [200, false, null], 'the same again: nothing changed, nothing recorded');

  const bad = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    timeZone: '+07:00',
    ...who,
  });
  t.deepEqual([bad.status, code(bad)], [400, 'VALIDATION_ERROR'], 'an offset: refused');
  const etc = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    timeZone: 'Etc/GMT+7',
    ...who,
  });
  t.deepEqual(
    [etc.status, code(etc), JSON.stringify(etc.json).includes('Etc/GMT+7\\" is an offset, not a place')],
    [400, 'VALIDATION_ERROR', true],
    `Etc/GMT+7: refused, saying why (${JSON.stringify(etc.json)})`
  );
  const alias = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    timeZone: 'US/Pacific',
    ...who,
  });
  t.deepEqual(
    [alias.status, JSON.stringify(alias.json).includes('use the name it stands for (America/Los_Angeles)')],
    [400, true],
    'US/Pacific: refused, naming the zone to use'
  );
  const agent = await call('POST', '/api/approvals/settings', MAIN_AGENT, {
    timeZone: 'Asia/Tokyo',
    ...who,
  });
  t.equal(agent.status, 403, 'the agent key: refused');
  t.deepEqual(zoneRows(dbPath), [{ value: 'Asia/Bangkok' }], 'neither changed it');

  const reset = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    timeZone: null,
    ...who,
  });
  t.deepEqual(
    [reset.status, reset.json.changed, reset.json.settings.timeZone, reset.json.settings.timeZoneSource],
    [200, true, 'Asia/Ho_Chi_Minh', 'country'],
    "null: back to the country's"
  );
  t.deepEqual(zoneRows(dbPath), [], 'the stored value is deleted');
  t.deepEqual(
    await zoneSeen(MAIN_AGENT, MAIN_TOKEN),
    {
      view: ['Asia/Ho_Chi_Minh', 'country'],
      tool: ['Asia/Ho_Chi_Minh', 'country'],
    },
    "read from the country now"
  );
});

test('time zone: a file made before #84 reads its country’s, and nothing is written on open or after a settings sync', async (t) => {
  await running!.close();
  running = undefined;
  // As an old file: no timeZone row, and an older version, so opening it
  // stamps the version (a SystemSettings sync on open).
  const db = new BetterSQLite3(dbPath);
  db.prepare("DELETE FROM SingleValue WHERE parent = 'SystemSettings' AND fieldname = 'timeZone'").run();
  db.prepare("UPDATE SingleValue SET value = '0.0.1' WHERE parent = 'SystemSettings' AND fieldname = 'version'").run();
  db.close();
  t.deepEqual(zoneRows(dbPath), [], 'before: no timeZone row');

  await restart({ port: 0, dbPath, newCompany: {} });
  const version = new BetterSQLite3(dbPath, { readonly: true });
  const stamped = (
    version
      .prepare("SELECT value FROM SingleValue WHERE parent = 'SystemSettings' AND fieldname = 'version'")
      .get() as { value: string }
  ).value;
  version.close();
  t.notEqual(stamped, '0.0.1', 'opening it stamped the version (SystemSettings synced on open)');
  t.deepEqual(zoneRows(dbPath), [], 'no zone written on open: no row at all');
  t.deepEqual(
    await zoneSeen(MAIN_AGENT, MAIN_TOKEN),
    {
      view: ['Asia/Ho_Chi_Minh', 'country'],
      tool: ['Asia/Ho_Chi_Minh', 'country'],
    },
    "read from the country: Asia/Ho_Chi_Minh, source country"
  );
  // Another approval setting saved: still no zone stored.
  const other = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    requireSecondApprover: true,
    ...who,
  });
  t.equal(other.status, 200, 'another approval setting saved');
  t.deepEqual(zoneRows(dbPath), [], 'still no row');
});

test('time zone (r102): a name stored before these checks reads as stored, not silently as the country', async (t) => {
  await running!.close();
  running = undefined;
  const db = new BetterSQLite3(dbPath);
  const version = db
    .prepare("SELECT * FROM SingleValue WHERE parent = 'SystemSettings' AND fieldname = 'version'")
    .get() as Record<string, unknown>;
  const row = { ...version, name: 'tz-stored-before-r102', fieldname: 'timeZone', value: 'Etc/GMT+7' };
  const cols = Object.keys(row);
  db.prepare(
    `INSERT INTO SingleValue (${cols.join(', ')}) VALUES (${cols.map((c) => '@' + c).join(', ')})`
  ).run(row);
  db.close();
  await restart({ port: 0, dbPath, newCompany: {} });
  t.deepEqual(
    await zoneSeen(MAIN_AGENT, MAIN_TOKEN),
    { view: ['Etc/GMT+7', 'set'], tool: ['Etc/GMT+7', 'set'] },
    'Etc/GMT+7 stored earlier: read as set'
  );
  const reset = await call('POST', '/api/approvals/settings', MAIN_TOKEN, {
    timeZone: null,
    ...who,
  });
  t.deepEqual(
    [reset.status, reset.json.changed, reset.json.settings.timeZoneSource],
    [200, true, 'country'],
    "the owner's null takes it back to the country's"
  );
  t.deepEqual(zoneRows(dbPath), [], 'the stored value is deleted');
});

test('time zone: further companies: a US one gets no guess, one names its zone, a bad name is refused before anything is made', async (t) => {
  const us = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'tz-us',
    companyName: 'Sample US Co',
    country: 'United States',
  });
  t.equal(us.status, 200, `made (${code(us) ?? 'ok'})`);
  further['tz-us'] = { approver: us.json.approverToken, agent: us.json.agentToken };
  const usFile = path.join(dir, 'companies', 'tz-us', 'pacioli.books.db');
  t.deepEqual(zoneRows(usFile), [], 'nothing stored: the United States has several zones');
  t.deepEqual(
    await zoneSeen(us.json.agentToken, us.json.approverToken),
    { view: ['UTC', 'fallback'], tool: ['UTC', 'fallback'] },
    'UTC, said so (fallback)'
  );

  const chicago = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'tz-chi',
    companyName: 'Sample Chicago Co',
    country: 'United States',
    timeZone: 'america/chicago',
  });
  t.equal(chicago.status, 200, 'made with a zone');
  further['tz-chi'] = { approver: chicago.json.approverToken, agent: chicago.json.agentToken };
  t.deepEqual(
    zoneRows(path.join(dir, 'companies', 'tz-chi', 'pacioli.books.db')),
    [{ value: 'America/Chicago' }],
    'stored as America/Chicago'
  );
  t.deepEqual(
    await zoneSeen(chicago.json.agentToken, chicago.json.approverToken),
    { view: ['America/Chicago', 'set'], tool: ['America/Chicago', 'set'] },
    'read back'
  );

  const ke = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'tz-ke',
    companyName: 'Sample Kenya Co',
    country: 'Kenya',
  });
  t.equal(ke.status, 200, 'Kenya made');
  further['tz-ke'] = { approver: ke.json.approverToken, agent: ke.json.agentToken };
  t.deepEqual(
    zoneRows(path.join(dir, 'companies', 'tz-ke', 'pacioli.books.db')),
    [],
    "Kenya: no row (r106); it reads countryInfo's single zone"
  );

  const bad = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'tz-bad',
    companyName: 'Sample Bad Zone Co',
    country: 'Vietnam',
    timeZone: 'Mars/Base',
  });
  t.deepEqual(
    [bad.status, code(bad), /timeZone/.test(JSON.stringify(bad.json))],
    [400, 'company_fields', true],
    'a bad zone: 400 naming timeZone'
  );
  t.notOk(fs.existsSync(path.join(dir, 'companies', 'tz-bad')), 'no folder made');
  const etc = await call('POST', '/api/companies', MAIN_TOKEN, {
    id: 'tz-etc',
    companyName: 'Sample Etc Zone Co',
    country: 'Vietnam',
    timeZone: 'etc/gmt-7',
  });
  t.deepEqual(
    [etc.status, code(etc), JSON.stringify(etc.json).includes('is an offset, not a place')],
    [400, 'company_fields', true],
    'etc/gmt-7: 400, saying why'
  );
  t.notOk(fs.existsSync(path.join(dir, 'companies', 'tz-etc')), 'no folder made');
});

test("time zone (core2 r105 item 1, r106 item 2): /api/session's company and the companies list carry each company's zone, from get_company_context's source, for the approver and a cashier; never another company's", async (t) => {
  const list = await call('GET', '/api/companies', MAIN_TOKEN);
  const ids = (list.json.companies as Any[]).map((c) => c.id);
  t.deepEqual(ids, ['main', 'tz-us', 'tz-chi', 'tz-ke'], 'main and three further companies open');
  const tokens: Record<string, { approver: string; agent: string }> = {
    main: { approver: MAIN_TOKEN, agent: MAIN_AGENT },
    ...further,
  };
  const seen: Record<string, unknown> = {};
  for (const id of ids) {
    const s = await call('GET', '/api/session', tokens[id].approver);
    const z = await zoneSeen(tokens[id].agent, tokens[id].approver);
    seen[id] = [s.json.company.timeZone, s.json.company.timeZoneSource];
    t.deepEqual(
      [s.status, s.json.role, s.json.company.id, Object.keys(s.json.company).sort(), seen[id]],
      [200, 'approver', id, ['country', 'currency', 'id', 'name', 'timeZone', 'timeZoneSource'], z.tool],
      `${id}: the session's company, with the zone get_company_context gives (${JSON.stringify(seen[id])})`
    );
  }
  t.deepEqual(
    [seen['tz-us'], seen['tz-chi'], seen['tz-ke']],
    [['UTC', 'fallback'], ['America/Chicago', 'set'], ['Africa/Nairobi', 'country']],
    "each company's own zone: no other company's leaks into a session"
  );
  // r106 item 2: the owner's list, each row its own company's zone; a
  // further company's list (its one row) the same.
  t.deepEqual(
    (list.json.companies as Any[]).map((c) => [c.id, c.timeZone, c.timeZoneSource]),
    ids.map((id) => [id, ...(seen[id] as unknown[])]),
    "the owner's list: each row carries its company's zone, as its session"
  );
  const chiList = await call('GET', '/api/companies', further['tz-chi'].approver);
  t.deepEqual(
    [chiList.json.owner, (chiList.json.companies as Any[]).map((c) => [c.id, c.timeZone, c.timeZoneSource])],
    [false, [['tz-chi', 'America/Chicago', 'set']]],
    "tz-chi's own list: its one row, its zone"
  );

  // A cashier of the Chicago company: the zone too, though the company
  // view is closed to a cashier.
  const chi = tokens['tz-chi'];
  const made = await call('POST', '/api/till/cashiers', chi.approver, { fullName: 'Sample Cashier Ada', ...who });
  t.equal(made.status, 200, `a cashier made for tz-chi (${code(made) ?? 'ok'})`);
  const cashier = made.json.token as string;
  const asCashier = await call('GET', '/api/session', cashier);
  const asApprover = await call('GET', '/api/session', chi.approver);
  const view = await call('GET', '/api/view/company', cashier);
  t.deepEqual(
    [asCashier.status, asCashier.json.role, asCashier.json.company, view.status],
    [200, 'cashier', asApprover.json.company, 403],
    `the cashier's session: tz-chi's company and zone (${asCashier.json.company?.timeZone}), as the approver's; the company view still 403`
  );
  const agentAsSession = await call('GET', '/api/session', chi.agent);
  t.equal(agentAsSession.status, 403, "the agent key gets no session (as before)");
});

test("time zone (core2 r105 item 2): the company view and get_company_context list the country's own zones", async (t) => {
  const own = async (agent: string, approver: string) => {
    const view = await call('GET', '/api/view/company', approver);
    const ctx = await call('POST', '/api/agent-tools/get_company_context', agent, {});
    const data = ctx.json?.data ?? ctx.json?.result ?? ctx.json;
    return [view.json?.company?.countryTimeZones, data?.countryTimeZones];
  };
  const [vnView, vnTool] = await own(MAIN_AGENT, MAIN_TOKEN);
  const [usView, usTool] = await own(further['tz-chi'].agent, further['tz-chi'].approver);
  t.deepEqual([vnView, vnTool], [['Asia/Ho_Chi_Minh'], ['Asia/Ho_Chi_Minh']], 'Vietnam: its one zone, in the view and the tool');
  t.deepEqual(usView, usTool, 'the view and the tool agree');
  t.deepEqual(
    [
      Array.isArray(usView) && usView.length,
      new Set(usView).size === usView.length,
      ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'].every((z) => usView.includes(z)),
      usView.includes('Asia/Ho_Chi_Minh'),
    ],
    [29, true, true, false],
    `the United States: its own zones, each once (countryInfo lists America/Denver twice): ${usView.slice(0, 4).join(', ')}, …`
  );
  const [keView] = await own(further['tz-ke'].agent, further['tz-ke'].approver);
  t.deepEqual(keView, ['Africa/Nairobi'], 'Kenya: its one zone');
});

test('time zone: the setup page offers each country’s zone and takes one, refusing a bad one naming the field', async (t) => {
  const pageDb = path.join(dir, 'page', 'pacioli.books.db');
  await restart({ port: 0, dbPath: pageDb, newCompany: {}, companySetup: 'page' });
  const offer = await call('GET', '/api/setup/company');
  const zoneOf = (name: string) =>
    offer.json.countries.find((c: Any) => c.name === name)?.timeZone;
  t.deepEqual(
    ['Vietnam', 'Kenya', 'United States', 'Canada'].map(zoneOf),
    ['Asia/Ho_Chi_Minh', 'Africa/Nairobi', null, null],
    "offered: the zone setup gives each country, null where it has several"
  );
  // core2 r105 item 2: each country's own zones (its setup zone first).
  const zonesOf = (name: string) =>
    offer.json.countries.find((c: Any) => c.name === name)?.timeZones as string[];
  const us = zonesOf('United States');
  t.deepEqual(
    [
      zonesOf('Vietnam'),
      zonesOf('Kenya'),
      zonesOf('Japan'),
      us.length,
      us.filter((z) => z === 'America/Denver').length,
      zonesOf('Canada').includes('America/Toronto'),
      (offer.json.countries as Any[]).every((c) => Array.isArray(c.timeZones)),
    ],
    [['Asia/Ho_Chi_Minh'], ['Africa/Nairobi'], ['Asia/Tokyo'], 29, 1, true, true],
    "offered: each country's own zones (timeZones), once each; a list for every country"
  );
  const bad = await call('POST', '/api/setup/company', MAIN_TOKEN, { companyName: 'Sample Page Co', country: 'United States', timeZone: 'Pacific/Nowhere' });
  t.deepEqual(
    [bad.status, JSON.stringify(bad.json).includes('timeZone')],
    [400, true],
    'a bad zone: refused, naming timeZone'
  );
  t.notOk(fs.existsSync(pageDb), 'no company file made');
  const rule = await call('POST', '/api/setup/company', MAIN_TOKEN, { companyName: 'Sample Page Co', country: 'United States', timeZone: 'PST8PDT' });
  t.deepEqual(
    [rule.status, JSON.stringify(rule.json).includes('is a rule name, not a place: use a place name (America/Los_Angeles)')],
    [400, true],
    `PST8PDT: refused, naming the place (${JSON.stringify(rule.json)})`
  );
  t.notOk(fs.existsSync(pageDb), 'still no company file');
  const made = await call('POST', '/api/setup/company', MAIN_TOKEN, { companyName: 'Sample Page Co', country: 'United States', timeZone: 'America/Los_Angeles' });
  t.equal(made.status, 200, `made (${code(made) ?? 'ok'})`);
  t.deepEqual(zoneRows(pageDb), [{ value: 'America/Los_Angeles' }], 'the zone the page gave, stored');

  // lead core2 r106: the PACIOLI_* start stores a zone it is given (`set`),
  // and none without one (`country`).
  for (const [name, given, rows, source] of [
    ['given', 'Asia/Ho_Chi_Minh', [{ value: 'Asia/Ho_Chi_Minh' }], 'set'],
    ['none', undefined, [], 'country'],
  ] as const) {
    const startDb = path.join(dir, `start-${name}`, 'pacioli.books.db');
    await restart({
      port: 0,
      dbPath: startDb,
      newCompany: {
        companyName: `Sample Start ${name} Co`,
        country: 'Vietnam',
        ...(given ? { timeZone: given } : {}),
      },
    });
    t.deepEqual(
      [zoneRows(startDb), (await zoneSeen(MAIN_AGENT, MAIN_TOKEN)).tool],
      [rows, ['Asia/Ho_Chi_Minh', source]],
      `the start, Vietnam, zone ${given ?? 'not given'}: ${rows.length ? 'stored' : 'nothing stored'}, ${source}`
    );
  }
});

test('close', async (t) => {
  if (running) await running.close();
  running = undefined;
  for (const [k, v] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
    ['PACIOLI_SETUP_CLAIM_FILE', saved.claim],
  ] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  t.end();
});
