/**
 * Pacioli (#65, lead tools-task r75): the schema for cashiers' draft-only
 * sign-ins, before anything uses it.
 *
 * - `TillCashier` keeps the SHA-256 digest of a sign-in (64 hex), never
 *   the sign-in; the digest never changes once saved, and a revocation is
 *   never undone.
 * - `TillSession.cashierLogin` / `closedByLogin` link to it, one way (it
 *   links nowhere, so no load cycle).
 * - Old files open: the approval-content fixtures (made before the till),
 *   and a file of today's shape (a till session, no TillCashier table and
 *   no login columns) keep their rows and gain the table and the columns.
 */
import Database from 'better-sqlite3';
import { DatabaseManager } from 'backend/database/manager';
import { createHash, randomBytes } from 'crypto';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import { initializeInstance } from 'setup/initialization';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const digestOf = (token: string) =>
  createHash('sha256').update(token).digest('hex');
const aToken = () => `pacioli-cashier-${randomBytes(32).toString('hex')}`;
const columnsOf = (db: Database.Database, table: string) =>
  (db.prepare(`pragma table_info(${table})`).all() as Any[]).map(
    (c) => c.name as string
  );
const hasTable = (db: Database.Database, table: string) =>
  !!db
    .prepare("select name from sqlite_master where type='table' and name=?")
    .get(table);

/** fyo's own meta fields, added to every schema. */
const META = ['createdBy', 'modifiedBy', 'created', 'modified'];

/**
 * A table's CREATE statement without some columns (their definitions and
 * their foreign keys), split at the top-level commas.
 */
function withoutColumns(sql: string, drop: string[]): string {
  const open = sql.indexOf('(');
  const close = sql.lastIndexOf(')');
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of sql.slice(open + 1, close)) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return `${sql.slice(0, open + 1)}${parts
    .filter((p) => !drop.some((d) => p.includes(`\`${d}\``)))
    .join(',')})`;
}

async function refusal(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'accepted';
  } catch (e) {
    return String((e as Error).message);
  }
}

{
  const fyo: Fyo = getTestFyo();

  test('setup: a company opens with TillCashier (no meta-field clash)', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Cửa Hàng Thử',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    t.ok(fyo.schemaMap.TillCashier, 'TillCashier is a schema');
  });

  test('the schema: the fields, and nothing in TillCashier links anywhere', (t) => {
    const cashier = fyo.schemaMap.TillCashier!;
    const field = (schema: string, name: string) =>
      fyo.schemaMap[schema]!.fields.find((f) => f.fieldname === name) as Any;
    t.deepEqual(
      cashier.fields.map((f) => f.fieldname).filter((n) => !META.includes(n)),
      [
        'name',
        'fullName',
        'tokenDigest',
        'madeAt',
        'madeBy',
        'revokedAt',
        'revokedBy',
        'revokeReason',
        // Issue 398: the owner's signature on the row.
        'keyId',
        'signature',
      ],
      'TillCashier: id, full name, the digest, made, revoked, signed'
    );
    t.deepEqual(
      cashier.fields
        .filter((f) => ['Link', 'DynamicLink', 'Table'].includes(f.fieldtype))
        .map((f) => f.fieldname),
      [],
      'TillCashier links nowhere (no back-link, no load cycle)'
    );
    t.deepEqual(
      [
        field('TillCashier', 'tokenDigest').hidden,
        field('TillCashier', 'tokenDigest').readOnly,
      ],
      [true, true],
      'the digest is hidden and read-only'
    );
    t.deepEqual(
      ['cashierLogin', 'closedByLogin'].map((n) => {
        const f = field('TillSession', n);
        return [f.fieldtype, f.target, !!f.readOnly, !!f.required];
      }),
      [
        ['Link', 'TillCashier', true, false],
        ['Link', 'TillCashier', true, false],
      ],
      'TillSession.cashierLogin / closedByLogin: read-only Links to TillCashier, empty for owner-run'
    );
    t.end();
  });

  test('a cashier: the digest only; it never changes; a revocation is never undone', async (t) => {
    const token = aToken();
    const make = (name: string, tokenDigest: string) =>
      fyo.doc
        .getNewDoc(ModelNameEnum.TillCashier, {
          name,
          fullName: 'Nguyễn Thị Lan',
          tokenDigest,
          madeAt: new Date('2026-12-02T09:00:00Z'),
          madeBy: 'owner-1',
        })
        .sync();

    t.match(
      await refusal(() => make('CSH-0000000a', token)),
      /SHA-256 of the sign-in \(64 hex characters\), never the sign-in itself/,
      'the token itself as the digest: refused'
    );
    t.match(
      await refusal(() => make('CSH-0000000b', 'abc123')),
      /64 hex characters/,
      'a digest that is not 64 hex characters: refused'
    );
    t.match(
      await refusal(() => make('CSH-0000000c', digestOf(token).toUpperCase())),
      /64 hex characters/,
      'upper-case hex: refused (one spelling, so lookups compare equal)'
    );

    await make('CSH-0000a001', digestOf(token));
    const row = (await fyo.db.getAllRaw(ModelNameEnum.TillCashier, {
      fields: ['name', 'fullName', 'tokenDigest', 'madeBy', 'revokedAt'],
    })) as Any[];
    t.deepEqual(
      row.map((r) => [
        r.name,
        r.fullName,
        r.tokenDigest,
        r.madeBy,
        r.revokedAt,
      ]),
      [['CSH-0000a001', 'Nguyễn Thị Lan', digestOf(token), 'owner-1', null]],
      'saved: the digest, not the token'
    );

    for (const id of ['CSH-0001', 'CSH-0000A00F', 'Lan', 'CSH-0000a001x']) {
      t.match(
        await refusal(() => make(id, digestOf(aToken()))),
        /an id is CSH- and 8 lower-case hex characters, made by the server/,
        `the id ${id}: refused (core-dev r64)`
      );
    }

    const doc = await fyo.doc.getDoc(
      ModelNameEnum.TillCashier,
      'CSH-0000a001',
      {
        skipDocumentCache: true,
      }
    );
    await doc.set('tokenDigest', digestOf(aToken()));
    t.match(
      await refusal(() => doc.sync()),
      /the sign-in can't be changed; revoke it and make a new one/,
      'the digest changed: refused'
    );

    const revoke = await fyo.doc.getDoc(
      ModelNameEnum.TillCashier,
      'CSH-0000a001',
      {
        skipDocumentCache: true,
      }
    );
    await revoke.setMultiple({
      revokedAt: new Date('2026-12-02T10:00:00Z'),
      revokedBy: 'owner-1',
      revokeReason: 'left the shop',
    });
    await revoke.sync();
    const back = await fyo.doc.getDoc(
      ModelNameEnum.TillCashier,
      'CSH-0000a001',
      {
        skipDocumentCache: true,
      }
    );
    t.ok(back.revokedAt, 'revoked');
    await back.set('revokedAt', null);
    t.match(
      await refusal(() => back.sync()),
      /a revocation is never undone or changed/,
      'the revocation cleared: refused'
    );
    // core-dev r64 (A): once written, none of the three moves.
    for (const [field, value] of [
      ['revokedAt', new Date('2026-12-03T10:00:00Z')],
      ['revokedBy', 'someone-else'],
      ['revokeReason', 'another reason'],
    ] as [string, Date | string][]) {
      const again = await fyo.doc.getDoc(
        ModelNameEnum.TillCashier,
        'CSH-0000a001',
        { skipDocumentCache: true }
      );
      await again.set(field, value);
      t.match(
        await refusal(() => again.sync()),
        /a revocation is never undone or changed/,
        `the revocation's ${field} changed: refused`
      );
    }
    const typo = await fyo.doc.getDoc(
      ModelNameEnum.TillCashier,
      'CSH-0000a001',
      { skipDocumentCache: true }
    );
    await typo.set('fullName', 'Nguyễn Thị Lan (Q1)');
    t.equal(
      await refusal(() => typo.sync()),
      'accepted',
      'fullName stays editable, revoked or not (a typo)'
    );
    const [kept] = (await fyo.db.getAllRaw(ModelNameEnum.TillCashier, {
      fields: ['revokedBy', 'revokeReason'],
      filters: { name: 'CSH-0000a001' },
    })) as Any[];
    t.deepEqual(
      [kept.revokedBy, kept.revokeReason],
      ['owner-1', 'left the shop'],
      'the revocation as first written'
    );
    t.end();
  });

  test('a session links its cashier (opened and closed by)', async (t) => {
    const opened = await openTillSession(fyo, {
      cashier: 'Nguyễn Thị Lan',
      openingCount: [],
    });
    const session = await fyo.doc.getDoc(
      ModelNameEnum.TillSession,
      opened.session,
      { skipDocumentCache: true }
    );
    await session.setMultiple({
      cashierLogin: 'CSH-0000a001',
      closedByLogin: 'CSH-0000a001',
    });
    await session.sync();
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
      fields: ['cashier', 'cashierLogin', 'closedByLogin'],
      filters: { name: opened.session },
    })) as Any[];
    t.deepEqual(
      [row.cashier, row.cashierLogin, row.closedByLogin],
      ['Nguyễn Thị Lan', 'CSH-0000a001', 'CSH-0000a001'],
      'saved on the session'
    );
    const loaded = await fyo.doc.getDoc(
      ModelNameEnum.TillSession,
      opened.session,
      { skipDocumentCache: true }
    );
    t.equal(
      loaded.cashierLogin,
      'CSH-0000a001',
      'the session loads from an empty cache with its link'
    );
    t.end();
  });

  test('a cashier is never deleted, linked from a session or not (core-dev r64 B)', async (t) => {
    await fyo.doc
      .getNewDoc(ModelNameEnum.TillCashier, {
        name: 'CSH-0000a002',
        fullName: 'Lê Văn Minh',
        tokenDigest: digestOf(aToken()),
        madeAt: new Date('2026-12-02T09:30:00Z'),
        madeBy: 'owner-1',
      })
      .sync();
    for (const id of ['CSH-0000a001', 'CSH-0000a002']) {
      const doc = await fyo.doc.getDoc(ModelNameEnum.TillCashier, id, {
        skipDocumentCache: true,
      });
      t.match(
        await refusal(() => doc.delete()),
        /is never deleted: revoke it instead/,
        `${id} (${
          id === 'CSH-0000a001' ? 'linked from a session' : 'no session'
        }): delete refused`
      );
    }
    t.equal(
      (
        await fyo.db.getAllRaw(ModelNameEnum.TillCashier, {
          fields: ['name'],
        })
      ).length,
      2,
      'both still there'
    );
    t.end();
  });

  closeTestFyo(fyo, __filename);
}

const FIXTURES = [
  'approval-content-v1/approval-content-v1.books.db',
  'approval-content-v2/approval-content-v2.books.db',
  'approval-content-v3/approval-content-v3.books.db',
];

async function openOld(dbPath: string): Promise<Fyo> {
  const old = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });
  old.store.appVersion = '0.37.0';
  await initializeInstance(dbPath, false, '', old);
  return old;
}

async function addCashier(fyo: Fyo): Promise<number> {
  await fyo.doc
    .getNewDoc(ModelNameEnum.TillCashier, {
      name: 'CSH-000000d1',
      fullName: 'Trần Văn Bình',
      tokenDigest: digestOf(aToken()),
      madeAt: new Date('2026-12-02T09:00:00Z'),
      madeBy: 'owner-1',
    })
    .sync();
  return (
    await fyo.db.getAllRaw(ModelNameEnum.TillCashier, { fields: ['name'] })
  ).length;
}

for (const fixture of FIXTURES) {
  const short = path.basename(fixture);
  test(`an old file (${short}, before the till): opens with TillCashier and the login columns; a cashier can be added`, async (t) => {
    const src = path.join(__dirname, '../../../../tests/fixtures', fixture);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cashier-'));
    const dbPath = path.join(dir, short);
    fs.copyFileSync(src, dbPath);
    const raw = new Database(dbPath, { readonly: true });
    const before = [hasTable(raw, 'TillCashier'), hasTable(raw, 'TillSession')];
    raw.close();
    t.deepEqual(before, [false, false], `${short}: neither table before`);
    const old = await openOld(dbPath);
    try {
      const after = new Database(dbPath, { readonly: true });
      t.deepEqual(
        [
          hasTable(after, 'TillCashier'),
          ['cashierLogin', 'closedByLogin'].every((c) =>
            columnsOf(after, 'TillSession').includes(c)
          ),
        ],
        [true, true],
        `${short}: TillCashier made, TillSession has the login columns`
      );
      after.close();
      t.equal(await addCashier(old), 1, `${short}: a cashier added`);
    } finally {
      await old.close();
    }
  });
}

test("a file of today's shape (a till session; no TillCashier, no login columns): opens, the session intact, the columns empty", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cashier-'));
  const dbPath = path.join(dir, 'today.books.db');
  const made = getTestFyo();
  const options = await resolveSetupWizardOptions(made, {
    country: 'United States',
    companyName: 'Shape Test Shop',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(dbPath, options, made);
  const opened = await openTillSession(made, {
    cashier: 'Kim',
    openingCount: [],
  });
  await made.close();

  // Back to the shape master writes today, by hand: TillCashier dropped,
  // and TillSession made again from its own CREATE statement without the
  // two columns (SQLite can't drop a column a foreign key names).
  const strip = new Database(dbPath);
  const LOGINS = ['cashierLogin', 'closedByLogin'];
  const created = (
    strip
      .prepare("select sql from sqlite_master where type='table' and name=?")
      .get('TillSession') as { sql: string }
  ).sql;
  const kept = columnsOf(strip, 'TillSession')
    .filter((c) => !LOGINS.includes(c))
    .map((c) => `\`${c}\``)
    .join(', ');
  strip.pragma('foreign_keys = OFF');
  strip.exec('drop table TillCashier');
  strip.exec(
    withoutColumns(created, LOGINS).replace(
      /^CREATE TABLE [`"]?TillSession[`"]?/i,
      'CREATE TABLE `TillSession__shape`'
    )
  );
  strip.exec(
    `insert into TillSession__shape (${kept}) select ${kept} from TillSession`
  );
  strip.exec('drop table TillSession');
  strip.exec('alter table TillSession__shape rename to TillSession');
  const sessionBefore = strip
    .prepare('select name, cashier, status, cashAccount from TillSession')
    .all();
  t.deepEqual(
    [
      hasTable(strip, 'TillCashier'),
      columnsOf(strip, 'TillSession').includes('cashierLogin'),
    ],
    [false, false],
    "today's shape: no TillCashier, no login columns"
  );
  strip.close();

  const old = await openOld(dbPath);
  try {
    const after = new Database(dbPath, { readonly: true });
    t.deepEqual(
      [
        hasTable(after, 'TillCashier'),
        after
          .prepare('select name, cashier, status, cashAccount from TillSession')
          .all(),
        after
          .prepare('select cashierLogin, closedByLogin from TillSession')
          .all(),
      ],
      [true, sessionBefore, [{ cashierLogin: null, closedByLogin: null }]],
      `opened: TillCashier made; session ${opened.session} as it was, its login columns empty`
    );
    after.close();
    t.equal(await addCashier(old), 1, 'a cashier added');
  } finally {
    await old.close();
  }
});
