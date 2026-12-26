/**
 * Issue 303: rows equal to the ones last found whole aren't hashed again. Here
 * that answer and the full check are asked side by side in a random sequence:
 * writes by Pacioli and by another program, savepoints and rollbacks at any
 * depth, a table made anew, the file closed, copied back and opened. They must
 * never differ. In both journal modes. Synthetic company.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { DatabaseManager } from 'backend/database/manager';
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import type { Fyo } from 'fyo';
import os from 'os';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  batchIntegrityProblem,
  getBatch,
  getBatchItems,
  storedBatchProblem,
} from '../batches';
import { invokeAgentTool } from '../invoke';

type Any = any;
type Row = Record<string, unknown>;
const ITEMS = 'AgentApprovalBatchItem';
const BATCHES = 'AgentApprovalBatch';
const STEPS = 500;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-random-303-'));

/** The same numbers in every run, so that a failure can be repeated. */
function randomFrom(seed: number) {
  let a = seed;
  return (below: number) => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** What is under fyo.db: its connection takes any SQL (as in fa3Company). */
async function managerOf(fyo: Fyo): Promise<Any> {
  const proto = DatabaseManager.prototype as Any;
  const { call } = proto;
  let manager: Any;
  proto.call = function (this: Any, ...args: Any[]) {
    manager = this;
    return call.apply(this, args);
  };
  try {
    await fyo.db.exists('Party', 'none');
  } finally {
    proto.call = call;
  }
  return manager;
}

async function company(file: string, mode: string) {
  const fyo = getTestFyo();
  await setupInstance(
    file,
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Random Co',
      bankName: 'Bank',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  let seq = 0;
  const tool = async (name: string, input: Row) =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `random303-${mode}-${++seq}`,
        agentId: 'agent-1',
        reason: 'test',
        ...input,
      })
    ).result as Any;
  const leaf = async (rootType: string) =>
    (
      await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
      })
    )[0].name as string;
  const [debit, credit] = [await leaf('Expense'), await leaf('Income')];
  const ids: string[] = [];
  for (let b = 0; b < 3; b++) {
    const documents: Row[] = [];
    for (let i = 0; i < 3; i++) {
      const { name } = await tool('create_draft_journal_entry', {
        date: '2026-03-02',
        userRemark: `entry ${b} ${i}`,
        lines: [
          { account: debit, debit: '5.00' },
          { account: credit, credit: '5.00' },
        ],
      });
      documents.push({ schemaName: 'JournalEntry', name });
    }
    const { batch } = await tool('request_batch_approval', { documents });
    ids.push(String(batch.id));
  }
  return { fyo, ids };
}

/** Runs `STEPS` random steps, and counts how often the kept answer was used. */
async function sequence(t: Test, mode: string, seed: number) {
  const file = path.join(dir, `${mode}-${seed}.db`);
  const { fyo, ids } = await company(file, mode);
  let there = new BetterSQLite3(file, { timeout: 0 });
  there.pragma(`journal_mode = ${mode}`);
  const pick = randomFrom(seed);
  const one = <T>(list: T[]) => list[pick(list.length)];
  const manager = await managerOf(fyo);
  const raw = (sql: string, values: unknown[] = []) =>
    manager.db.knex.raw(sql, values);
  const rows = there.prepare(`SELECT * FROM ${ITEMS}`).all() as Row[];
  const batches = there.prepare(`SELECT * FROM ${BATCHES}`).all() as Row[];
  const columns = Object.keys(rows[0]);
  const marks = columns.map(() => '?').join(', ');
  const insert = `INSERT OR REPLACE INTO ${ITEMS} (${columns
    .map((c) => `"${c}"`)
    .join(', ')}) VALUES (${marks})`;
  const FIELDS = ['contentHash', 'snapshot', 'position', 'name', 'batch'];
  const valuesOf = (row: Row) => columns.map((c) => row[c]);
  const depth: string[] = [];
  let begun = false;
  let level = 0;
  const snapshot = `${file}.copy`;
  const definition = (
    there
      .prepare('SELECT sql FROM sqlite_master WHERE name = ?')
      .get(ITEMS) as { sql: string }
  ).sql;

  /** One statement that spoils a row, or puts one or all of them back. */
  const statements = (): [string, unknown[]][] => {
    const row = one(rows);
    const field = one(FIELDS);
    const spoilt = {
      contentHash: 'x',
      snapshot: '{}',
      position: 7,
      name: `gone-${String(row.name)}`,
      batch: one(ids),
    }[field];
    const batch = one(batches);
    return one([
      [
        [
          `UPDATE ${ITEMS} SET "${field}" = ? WHERE name = ?`,
          [spoilt, row.name],
        ],
      ],
      [[`DELETE FROM ${ITEMS} WHERE name = ?`, [row.name]]],
      [[insert, valuesOf(row)]],
      [
        [
          `UPDATE ${ITEMS} SET consumedAt = ? WHERE name = ?`,
          ['now', row.name],
        ],
      ],
      [[`UPDATE ${BATCHES} SET batchHash = 'x' WHERE name = ?`, [batch.name]]],
      [[`UPDATE ${BATCHES} SET itemCount = 2 WHERE name = ?`, [batch.name]]],
      ...Array.from({ length: 5 }, () => [
        [`DELETE FROM ${ITEMS}`, []],
        ...rows.map((r) => [insert, valuesOf(r)]),
        ...batches.map((b) => [
          `UPDATE ${BATCHES} SET batchHash = ?, itemCount = ? WHERE name = ?`,
          [b.batchHash, b.itemCount, b.name],
        ]),
      ]),
    ] as [string, unknown[]][][]);
  };
  const open = () => begun || depth.length > 0;
  const STEP: Record<string, () => Promise<unknown> | unknown> = {
    'our write': async () => {
      for (const [sql, values] of statements()) await raw(sql, values);
    },
    'our update of a whole row': () => {
      const { name, contentHash, position } = one(rows);
      return fyo.db.update(ITEMS, {
        name,
        contentHash: pick(2) ? contentHash : 'y',
        position,
      } as Any);
    },
    'another program writes': () => {
      const list = statements();
      there.transaction(() => {
        for (const [sql, values] of list) there.prepare(sql).run(...values);
      })();
    },
    'another program rolls back': () => {
      there.exec('BEGIN IMMEDIATE');
      there.exec(`DELETE FROM ${ITEMS}`);
      there.exec('ROLLBACK');
    },
    begin: async () => {
      if (open()) return;
      await raw('BEGIN');
      begun = true;
    },
    'end it': async () => {
      if (!begun) return;
      await raw(pick(2) ? 'COMMIT' : 'ROLLBACK');
      begun = false;
      depth.length = 0;
    },
    savepoint: async () => {
      // Not inside a BEGIN: backend/database/transactionEnd.ts undoes that.
      if (begun) return;
      const name = `random_${++level}`;
      await fyo.db.savepoint(name);
      depth.push(name);
    },
    'back to a savepoint': async () => {
      if (!depth.length) return;
      const at = pick(depth.length);
      await fyo.db.rollbackToSavepoint(depth[at]);
      depth.length = at;
    },
    'release a savepoint': async () => {
      if (!depth.length) return;
      const at = pick(depth.length);
      await fyo.db.releaseSavepoint(depth[at]);
      depth.length = at;
    },
    'the table made anew': async () => {
      if (open()) return;
      const now = (await raw(`SELECT * FROM ${ITEMS}`)) as Row[];
      await raw('PRAGMA foreign_keys = OFF');
      await raw(`DROP TABLE ${ITEMS}`);
      await raw(definition);
      for (const row of now) await raw(insert, valuesOf(row));
      await raw('PRAGMA foreign_keys = ON');
    },
    'the file is copied': () => {
      if (open()) return;
      there.pragma('wal_checkpoint(TRUNCATE)');
      fs.copySync(file, snapshot);
    },
    'the copy is put back': async () => {
      if (open() || !fs.existsSync(snapshot)) return;
      await fyo.db.close();
      there.close();
      for (const end of ['-wal', '-shm', '-journal'])
        fs.removeSync(`${file}${end}`);
      fs.copySync(snapshot, file);
      there = new BetterSQLite3(file, { timeout: 0 });
      there.pragma(`journal_mode = ${mode}`);
      await fyo.db.connectToDatabase(file);
    },
  };
  const names = Object.keys(STEP);
  const weighted = [
    ...names,
    ...Array.from({ length: 4 }, () => 'our write'),
    ...Array.from({ length: 3 }, () => 'another program writes'),
    ...Array.from({ length: 2 }, () => 'savepoint'),
    ...Array.from({ length: 2 }, () => 'back to a savepoint'),
  ];

  const { parse } = JSON;
  let parsed = 0;
  JSON.parse = (...args: Parameters<typeof parse>) => {
    parsed++;
    return parse(...args);
  };
  const count = { kept: 0, whole: 0, broken: 0, busy: 0 };
  const done: string[] = [];
  const differs: string[] = [];
  for (let step = 0; step < STEPS && !differs.length; step++) {
    const name = one(weighted);
    done.push(name);
    try {
      await STEP[name]();
    } catch (error) {
      // The other one holds the file: nothing was written.
      if (!/BUSY|locked|UNIQUE/.test(String(error))) throw error;
      count.busy++;
    }
    // Not after every step: what happens between two questions counts too.
    if (!pick(3)) continue;
    // Asked twice, so that the answer found after one step is also used.
    for (const id of [...ids, one(ids)]) {
      const batch = (await getBatch(fyo, id))!;
      parsed = 0;
      const kept = await storedBatchProblem(fyo, batch);
      if (kept === null && !parsed) count.kept++;
      const full = batchIntegrityProblem(batch, await getBatchItems(fyo, id));
      count[full ? 'broken' : 'whole']++;
      if (kept !== full)
        differs.push(
          `${id}: kept ${String(kept)}, full ${String(full)}, after ${done
            .slice(-12)
            .join(' > ')}`
        );
    }
  }
  JSON.parse = parse;
  t.deepEqual(differs, [], `seed ${seed}: ${JSON.stringify(count)}`);
  t.ok(
    count.kept > STEPS / 4 && count.broken > STEPS / 4,
    'the kept answer was used often, and rows were broken often'
  );
  there.close();
  await fyo.close();
}

for (const mode of ['delete', 'wal'])
  for (const seed of [1, 2, 3])
    test(`303 random, ${mode}, seed ${seed}`, (t) => sequence(t, mode, seed));

test('303 random: cleanup', (t) => {
  fs.removeSync(dir);
  t.end();
});
