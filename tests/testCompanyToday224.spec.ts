/**
 * Issue 224: a date the server sets itself is the company's day, not the
 * server's. A server in another zone than the company's (a UTC host, an
 * owner's computer on a trip) put a new document, one made from another, or
 * a cancel's reversal on the day before or after for part of every day.
 *
 * Each case pins the clock (tests/clock.cjs's shifted Date) at 23:30 or
 * 00:30 in the company's zone and sets the server's zone (TZ), for a
 * Vietnam company (Asia/Ho_Chi_Minh) and one in Los Angeles. The guard at
 * the end keeps new code from reading the machine's day.
 *
 * All names and figures are made up (shared rule 9).
 */
import { invokeAgentTool } from 'agent-tools/invoke';
import type { DocValueMap } from 'fyo/core/types';
import { resolveSetupWizardOptions } from 'server/core';
import { setPeriodLock } from 'models/closing/periodLock';
import fs from 'fs';
import type { Doc } from 'fyo/model/doc';
import { DateTime } from 'luxon';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import * as zones from 'models/companyTimeZone';
import type { StockTransfer } from 'models/inventory/StockTransfer';
import { getItem } from 'models/inventory/tests/helpers';
import { ModelNameEnum } from 'models/types';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import setupInstance from 'setup/setupInstance';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { shiftedDate } = require('./clock.cjs') as {
  shiftedDate: (real: DateConstructor, now: () => number) => DateConstructor;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Clocked = typeof globalThis & {
  __pacioliRealDate?: DateConstructor;
  __pacioliTestClock?: { RealDate: DateConstructor };
};
const g = globalThis as Clocked;
const RealDate: DateConstructor =
  g.__pacioliRealDate ?? g.__pacioliTestClock?.RealDate ?? Date;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const SHELF = 'Shelf T';
const PARTY = 'Tamsin Hardware';
const ITEM = 'Lantern 224';
const day = (iso: string) => parseCalendarDate(iso);

/** Runs `fn` with the clock at `iso` (moving on from there) and TZ = `server`. */
async function at<T>(iso: string, server: string, fn: () => Promise<T>) {
  const before = { date: globalThis.Date, tz: process.env.TZ };
  const target = RealDate.parse(iso);
  const start = RealDate.now();
  globalThis.Date = shiftedDate(
    RealDate,
    () => target + (RealDate.now() - start)
  );
  process.env.TZ = server;
  try {
    return await fn();
  } finally {
    globalThis.Date = before.date;
    if (before.tz === undefined) delete process.env.TZ;
    else process.env.TZ = before.tz;
  }
}

/** The day a value in a Date field is stored as (fyo's toRawDate). */
function storedDay(value: unknown): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return value;
  const d = value instanceof Date ? value : new Date(String(value));
  return DateTime.fromJSDate(d).toISODate() ?? 'invalid';
}

async function setZone(timeZone: string | null) {
  const settings = await fyo.doc.getDoc(ModelNameEnum.SystemSettings);
  if (timeZone === null) {
    await fyo.db.delete(ModelNameEnum.SystemSettings, 'timeZone');
    await settings.load();
  } else await settings.setAndSync('timeZone', timeZone);
}

async function posted(schemaName: string, data: DocValueMap) {
  const doc = fyo.doc.getNewDoc(schemaName, data);
  await doc.sync();
  await doc.submit();
  return doc;
}

const made: Record<string, Doc> = {};

test('setup', async (t) => {
  await fyo.doc.getNewDoc(ModelNameEnum.Location, { name: SHELF }).sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name: PARTY, role: 'Both' })
    .sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Item, getItem(ITEM, 10)).sync();
  const line = { item: ITEM, rate: 10, quantity: 2 };
  await posted(ModelNameEnum.PurchaseReceipt, {
    party: PARTY,
    date: day('2026-12-01'),
    items: [{ ...line, quantity: 100, location: SHELF }],
  });
  made.invoice = await posted(ModelNameEnum.SalesInvoice, {
    party: PARTY,
    date: day('2026-12-02'),
    account: 'Debtors',
    items: [line],
  });
  made.shipment = await posted(ModelNameEnum.Shipment, {
    party: PARTY,
    date: day('2026-12-03'),
    items: [{ ...line, location: SHELF }],
  });
  made.quote = await posted(ModelNameEnum.SalesQuote, {
    party: PARTY,
    date: day('2026-12-04'),
    items: [line],
  });
  t.ok(made.quote.isSubmitted, 'an invoice, a shipment and a quote posted');
});

const COMPANIES: [string, string, string][] = [
  // zone, 23:30 on 14 December, 00:30 on 15 December, in that zone
  [
    'Asia/Ho_Chi_Minh',
    '2026-12-14T23:30:00+07:00',
    '2026-12-15T00:30:00+07:00',
  ],
  [
    'America/Los_Angeles',
    '2026-12-14T23:30:00-08:00',
    '2026-12-15T00:30:00-08:00',
  ],
];
const SERVERS = ['America/Los_Angeles', 'UTC', 'Asia/Ho_Chi_Minh'];
const NEW = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.Payment,
  ModelNameEnum.JournalEntry,
  ModelNameEnum.StockMovement,
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
];

for (const [company, lateIso, earlyIso] of COMPANIES)
  for (const server of SERVERS)
    test(`a ${company} company on a server in ${server}`, async (t) => {
      await setZone(company);
      for (const [iso, want] of [
        [lateIso, '2026-12-14'],
        [earlyIso, '2026-12-15'],
      ]) {
        const when = `${iso.slice(11, 16)} (${want})`;
        const wrong: string[] = [];
        const is = (what: string, got: unknown) => {
          if (got !== want) wrong.push(`${what}: ${String(got)}`);
        };
        await at(iso, server, async () => {
          const sync = (zones as Any).companyTodaySync as
            | ((f: typeof fyo) => string)
            | undefined;
          is('companyTodaySync', sync ? sync(fyo) : 'missing');
          is('companyToday', await zones.companyToday(fyo));
          for (const schemaName of NEW)
            is(
              `a new ${schemaName}`,
              storedDay(fyo.doc.getNewDoc(schemaName).date)
            );
          const invoice = made.invoice as Invoice;
          is('its payment', storedDay(invoice.getPayment()?.date));
          is(
            'its credit note',
            storedDay((await invoice.getReturnDoc())?.date)
          );
          // Issue 225: its shipment moves the goods on the invoice's day
          // (2 December), whatever the clock, not today. Read from the file
          // on this server, as a server holds it: the one in memory was
          // made at midnight in the zone the run started in.
          const stored = (await fyo.doc.getDoc(
            ModelNameEnum.SalesInvoice,
            invoice.name!,
            { skipDocumentCache: true }
          )) as Invoice;
          const shipped = storedDay((await stored.getStockTransfer())?.date);
          if (shipped !== '2026-12-02')
            wrong.push(`its shipment: ${String(shipped)}, not 2026-12-02`);
          const shipment = made.shipment as StockTransfer;
          is(
            "a shipment's invoice",
            storedDay((await shipment.getInvoice())?.date)
          );
          is(
            "a shipment's return",
            storedDay((await shipment.getReturnDoc())?.date)
          );
          is(
            "a quote's invoice",
            storedDay((await (made.quote as Any).getInvoice())?.date)
          );

          // A cancel's reversal rows: the company's day, stored as a day.
          const doc = await posted(ModelNameEnum.JournalEntry, {
            entryType: 'Journal Entry',
            date: day('2026-12-05'),
            accounts: [
              { account: 'Cash', debit: fyo.pesa(5) },
              { account: 'Debtors', credit: fyo.pesa(5) },
            ],
          });
          await doc.cancel();
          const rows = (await fyo.db.getAllRaw(
            ModelNameEnum.AccountingLedgerEntry,
            {
              fields: ['date', 'reverts'],
              filters: { referenceName: doc.name! },
            }
          )) as Any[];
          const reversals = rows.filter((r) => r.reverts);
          if (reversals.length !== 2)
            wrong.push(`reversal rows: ${reversals.length}`);
          for (const r of reversals)
            is('a reversal row', String(r.date).slice(0, 10));
        });
        t.deepEqual(wrong, [], `at ${when}: every date is the company's`);
      }
    });

test('the zone with nothing stored: the country, else UTC, never the server', async (t) => {
  await setZone(null);
  const sync = (zones as Any).companyTimeZoneSync as
    | ((f: typeof fyo) => zones.CompanyTimeZone)
    | undefined;
  if (!sync) {
    t.fail('companyTimeZoneSync is missing');
    return;
  }
  const system = fyo.singles.SystemSettings as Any;
  const accounting = fyo.singles.AccountingSettings as Any;
  const saved = { code: system.countryCode, country: accounting.country };
  try {
    for (const server of SERVERS)
      await at('2026-12-14T20:00:00Z', server, async () => {
        t.deepEqual(
          [sync(fyo), await zones.companyTimeZone(fyo)],
          [
            { timeZone: 'Asia/Kolkata', timeZoneSource: 'country' },
            { timeZone: 'Asia/Kolkata', timeZoneSource: 'country' },
          ],
          `${server}: India's zone, as companyTimeZone says`
        );
        system.countryCode = '';
        accounting.country = '';
        t.deepEqual(
          sync(fyo),
          { timeZone: 'UTC', timeZoneSource: 'fallback' },
          `${server}: no country known: UTC`
        );
        t.equal(
          (zones as Any).companyTodaySync(fyo),
          '2026-12-14',
          `${server}: so the day is UTC's`
        );
        system.countryCode = saved.code;
        accounting.country = saved.country;
      });
  } finally {
    system.countryCode = saved.code;
    accounting.country = saved.country;
  }
});

test('a cancel at 00:30 in a closed period is still refused; after it, on the day', async (t) => {
  await setZone('Asia/Ho_Chi_Minh');
  const before = await posted(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: day('2026-12-05'),
    accounts: [
      { account: 'Cash', debit: fyo.pesa(3) },
      { account: 'Debtors', credit: fyo.pesa(3) },
    ],
  });
  const after = await posted(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: day('2026-12-12'),
    accounts: [
      { account: 'Cash', debit: fyo.pesa(4) },
      { account: 'Debtors', credit: fyo.pesa(4) },
    ],
  });
  await setPeriodLock(fyo, {
    lockDate: '2026-12-10',
    approverId: 'owner-224',
    approverKind: 'human',
    reason: 'closing November and early December (synthetic)',
  });
  try {
    for (const server of SERVERS)
      await at('2026-12-15T00:30:00+07:00', server, async () => {
        let refused = '';
        try {
          await (
            await fyo.doc.getDoc(before.schemaName, before.name!)
          ).cancel();
        } catch (err) {
          refused = String((err as Any).code ?? (err as Error).message);
        }
        t.equal(
          refused,
          'PERIOD_LOCKED',
          `${server}: dated 5 December, refused`
        );
      });
    await at('2026-12-15T00:30:00+07:00', 'America/Los_Angeles', async () => {
      await (await fyo.doc.getDoc(after.schemaName, after.name!)).cancel();
    });
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['date', 'reverts'],
      filters: { referenceName: after.name! },
    })) as Any[];
    t.deepEqual(
      rows.filter((r) => r.reverts).map((r) => String(r.date).slice(0, 10)),
      ['2026-12-15', '2026-12-15'],
      'dated 12 December, cancelled at 00:30 on 15 December in Vietnam (14 December in LA): reversed on the 15th'
    );
  } finally {
    await setPeriodLock(fyo, {
      lockDate: null,
      reopen: true,
      approverId: 'owner-224',
      approverKind: 'human',
      reason: 'reopened after the test (synthetic)',
    });
  }
});

test("an association's read defaults: the company's day (HOA units and schedules)", async (t) => {
  const hoa = getTestFyo();
  try {
    const options = await resolveSetupWizardOptions(hoa, {
      country: 'United States',
      companyName: 'Larchmont Owners Association (synthetic)',
      bankName: 'Operating checking',
      organizationType: 'hoa',
      fiscalYearStart: '2026-01-01',
      timeZone: 'America/Los_Angeles',
    } as Any);
    await setupInstance(':memory:', options, hoa);
    for (const [iso, want] of [
      ['2026-12-14T23:30:00-08:00', '2026-12-14'],
      ['2026-12-15T00:30:00-08:00', '2026-12-15'],
    ])
      for (const server of SERVERS) {
        const got = await at(iso, server, async () => [
          (
            (
              await invokeAgentTool(hoa, 'list_property_units', {})
            ).result as Any
          ).date,
          (
            (
              await invokeAgentTool(hoa, 'list_assessment_schedules', {})
            ).result as Any
          ).asOf,
        ]);
        t.deepEqual(got, [want, want], `${server} at ${iso}: ${want}`);
      }
  } finally {
    await hoa.close();
  }
});

test("the year a new company starts in: its own New Year, not the server's", async (t) => {
  // [country, zone given, the instant, the year its books start in]
  const cases: [string, string | null, string, string][] = [
    ['Vietnam', null, '2026-12-31T23:30:00+07:00', '2026-01-01'],
    ['Vietnam', null, '2027-01-01T00:30:00+07:00', '2027-01-01'],
    // No fiscal year in countryInfo: the calendar year (the server's own
    // fallback), from Albania's one zone.
    ['Albania', null, '2026-12-31T23:30:00+01:00', '2026-01-01'],
    ['Albania', null, '2027-01-01T00:30:00+01:00', '2027-01-01'],
    // Several zones: the one given at setup.
    [
      'United States',
      'America/Los_Angeles',
      '2026-12-31T23:30:00-08:00',
      '2026-01-01',
    ],
    [
      'United States',
      'America/Los_Angeles',
      '2027-01-01T00:30:00-08:00',
      '2027-01-01',
    ],
  ];
  for (const server of ['UTC', 'America/Los_Angeles'])
    for (const [country, timeZone, iso, start] of cases) {
      const blank = getTestFyo();
      const got = await at(iso, server, async () => {
        const options = await resolveSetupWizardOptions(blank, {
          country,
          companyName: `New Year ${country} Co (synthetic)`,
          ...(timeZone ? { timeZone } : {}),
        });
        return storedDay(options.fiscalYearStart);
      });
      t.equal(got, start, `${server}: ${country} at ${iso}: from ${start}`);
    }
});

/**
 * The guard: no code reads the machine's day. Timestamps (`created`, an
 * approval's `decidedAt`) are instants and aren't matched; a place that
 * really wants the machine's day is named below, with why.
 */
const MACHINE_DAY = [
  /toCalendarDate\(\s*new Date\(\s*\)\s*\)/,
  /dateToISO\(\s*new Date\(\s*\)\s*\)/,
  /DateTime\.(now|local)\(\)/,
  /\bdate:\s*(\(\w*\)\s*=>\s*)?new Date\(\)/,
  /new Date\(\)\.(toISOString\(\)\.(slice|substring|split)|getFullYear|getMonth|getDate)\b/,
  // Any function given the machine's instant, unless it takes an instant
  // on purpose (below): isoDay(new Date()) read the HOA tools' default day
  // (verifier, verdict-224-v1).
  /\b(?!(?:companyToday|companyTodaySync|companyTodayDate|setupToday|dateIn|wallClockIn)\()\w+\(\s*new Date\(\s*\)\s*[,)]/,
];
const ALLOWED: Record<string, string> = {
  'utils/misc.ts':
    "getFiscalYear's default, for callers that give no day (dummy data); setup gives the company's (setupToday)",
};
const ROOTS = [
  'models',
  'agent-tools',
  'reports',
  'server',
  'backend',
  'regional',
  'utils',
  'fyo',
  'setup',
];
const repo = path.join(__dirname, '..');

function sources(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['node_modules', 'tests', 'test', 'dist'].includes(entry.name))
        sources(full, out);
    } else if (/\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name))
      out.push(full);
  }
  return out;
}

test("guard: no server code reads the machine's day", async (t) => {
  const found: string[] = [];
  const allowedSeen = new Set<string>();
  for (const root of ROOTS)
    for (const file of sources(path.join(repo, root))) {
      const rel = path.relative(repo, file).split(path.sep).join('/');
      fs.readFileSync(file, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (!MACHINE_DAY.some((p) => p.test(line))) return;
          if (ALLOWED[rel]) allowedSeen.add(rel);
          else found.push(`${rel}:${i + 1}: ${line.trim()}`);
        });
    }
  t.deepEqual(found, [], "the company's day instead (companyTodaySync)");
  t.deepEqual(
    [...allowedSeen].sort(),
    Object.keys(ALLOWED).sort(),
    'every allowed place still reads it (else take it off the list)'
  );
});

closeTestFyo(fyo, __filename);
