/**
 * Issue 303: posting an approved batch reads all its rows at each document, as
 * before, and hashes them again only when a value isn't the one last found
 * whole. As strict as before: when a row of the batch changes between two
 * documents, by Pacioli, by another program or in the file's own bytes, the
 * next document doesn't post, though its own row is untouched. Synthetic company.
 */
/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
import { DatabaseManager } from 'backend/database/manager';
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs-extra';
import os from 'os';
import type { Fyo } from 'fyo';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import {
  batchIntegrityProblem,
  decideBatch,
  getBatch,
  getBatchItems,
  storedBatchProblem,
} from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-whole-303-0001';
const ITEMS = 'AgentApprovalBatchItem';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-whole-303-'));
const file = path.join(dir, 'company.db');
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
let other: BetterSQLite3.Database;
let seq = 0;
let accounts: string[] = [];

const tool = async (name: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `whole303-${++seq}-abcdefgh`,
      agentId: 'agent-1',
      reason: 'test',
      ...input,
    })
  ).result as Any;

/** An approved batch of n journal entries. */
async function approved(n: number) {
  const documents: { schemaName: string; name: string }[] = [];
  for (let i = 0; i < n; i++) {
    const { name } = await tool('create_draft_journal_entry', {
      date: '2026-03-02',
      userRemark: `entry ${++seq}`,
      lines: [
        { account: accounts[0], debit: '5.00' },
        { account: accounts[1], credit: '5.00' },
      ],
    });
    documents.push({ schemaName: 'JournalEntry', name });
  }
  const { batch } = await tool('request_batch_approval', { documents });
  const id = String(batch.id ?? batch);
  await decideBatch(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
  return { id, names: documents.map((d) => d.name) };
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

const posted = (names: string[]) =>
  names.filter(
    (name) =>
      (
        other
          .prepare('SELECT submitted FROM JournalEntry WHERE name = ?')
          .get(name) as { submitted: number }
      ).submitted
  ).length;

/** Posts it; `act` runs once two of its documents are posted and committed. */
async function post(id: string, names: string[], act?: () => unknown) {
  const release = fyo.db.releaseSavepoint.bind(fyo.db);
  let done = false;
  fyo.db.releaseSavepoint = async (name) => {
    await release(name);
    if (act && !done && posted(names) === 2) {
      done = true;
      await act();
    }
  };
  try {
    return await tool('submit_batch', { batchId: id });
  } catch (error) {
    return error as Any;
  } finally {
    fyo.db.releaseSavepoint = release;
  }
}

test('303: setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await setupInstance(
    file,
    await resolveSetupWizardOptions(fyo, {
      companyName: 'Whole Co',
      bankName: 'Bank',
      country: 'United States',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  for (const rootType of ['Expense', 'Income'])
    accounts.push(
      (
        await fyo.db.getAllRaw('Account', {
          fields: ['name'],
          filters: { rootType, isGroup: false } as Any,
          orderBy: 'name',
          order: 'asc',
        })
      )[0].name as string
    );
  other = new BetterSQLite3(file);
  t.equal(accounts.length, 2);
});

const rowOf = (id: string, position: number) =>
  (
    other
      .prepare(`SELECT name FROM ${ITEMS} WHERE batch = ? ORDER BY position`)
      .all(id) as { name: string }[]
  )[position - 1].name;

/** How often `work` reads the batch's rows, and how many texts it parses. */
async function counted(id: string, work: () => Promise<unknown>) {
  const read = fyo.db.getAllRaw.bind(fyo.db);
  const { parse } = JSON;
  const count = { reads: 0, parsed: 0 };
  fyo.db.getAllRaw = async (schemaName: string, options: Any) => {
    if (schemaName === ITEMS && options?.filters?.batch === id) count.reads++;
    return read(schemaName, options);
  };
  JSON.parse = (...args: Parameters<typeof parse>) => {
    count.parsed++;
    return parse(...args);
  };
  try {
    await work();
  } finally {
    fyo.db.getAllRaw = read;
    JSON.parse = parse;
  }
  return count;
}

test('303: read at each document, and hashed once', async (t) => {
  const { id, names } = await approved(12);
  const { reads } = await counted(id, () => post(id, names));
  t.equal(posted(names), 12, 'all are posted');
  t.ok(reads >= 12, `its rows are read at each document: ${reads} times`);

  const other = await approved(5);
  const batch = (await getBatch(fyo, other.id))!;
  const ask = () => counted(other.id, () => storedBatchProblem(fyo, batch));
  await storedBatchProblem(fyo, (await getBatch(fyo, id))!);
  const [first, second] = [await ask(), await ask()];
  t.equal(first.reads, 1);
  t.ok(first.parsed >= 5, 'its texts are parsed for the hashes');
  t.deepEqual(second, { reads: 1, parsed: 0 }, 'then read and compared only');
  await fyo.db.update(ITEMS, {
    name: rowOf(other.id, 1),
    consumedAt: new Date(),
    consumedBy: 'someone',
  } as Any);
  t.deepEqual(
    await ask(),
    { reads: 1, parsed: 0 },
    'also once a row is posted'
  );
});

test('303: what a posting writes in a row isn’t compared', async (t) => {
  const { id } = await approved(4);
  const batch = (await getBatch(fyo, id))!;
  const set = other.prepare(
    `UPDATE ${ITEMS} SET consumedAt = ?, consumedBy = ?, consumedByKey = ? WHERE batch = ? AND position <= ?`
  );
  const odd = [
    null,
    '2026-03-02T01:02:03.000Z',
    'not a date',
    '',
    12,
    -1.5,
    Buffer.from('x'),
  ];
  const hash = other.prepare(
    `UPDATE ${ITEMS} SET contentHash = ? WHERE batch = ? AND position = 4`
  );
  const { contentHash } = other
    .prepare(
      `SELECT contentHash FROM ${ITEMS} WHERE batch = ? AND position = 4`
    )
    .get(id) as { contentHash: string };
  for (const rows of [2, 4])
    for (const value of odd) {
      const what = `${String(value)} in ${rows} of 4`;
      set.run(value, value, value, id, rows);
      t.equal(await storedBatchProblem(fyo, batch), null, `whole: ${what}`);
      hash.run('x', id);
      const full = batchIntegrityProblem(batch, await getBatchItems(fyo, id));
      t.match(String(full), /do not hash/);
      t.equal(await storedBatchProblem(fyo, batch), full, `broken: ${what}`);
      hash.run(contentHash, id);
    }
});

test('303: each field of a row, changed since it was found whole', async (t) => {
  const { id } = await approved(3);
  const batch = (await getBatch(fyo, id))!;
  const name = rowOf(id, 3);
  const row = other
    .prepare(`SELECT * FROM ${ITEMS} WHERE name = ?`)
    .get(name) as Record<string, string | number | null>;
  const broken: string[] = [];
  for (const [field, value] of [
    ['name', `${name}-x`],
    ['batch', 'APB-0001'],
    ['position', 0],
    ['referenceType', 'Payment'],
    ['referenceName', 'JV-0'],
    ['contentHash', 'x'],
    ['snapshot', '{}'],
    ['sourceHash', 'x'],
    ['posting', '[]'],
  ] as const) {
    const set = (to: unknown, at: string) =>
      other
        .prepare(`UPDATE ${ITEMS} SET "${field}" = ? WHERE name = ?`)
        .run(to, at);
    t.equal(await storedBatchProblem(fyo, batch), null, 'whole');
    set(value, name);
    const full = batchIntegrityProblem(batch, await getBatchItems(fyo, id));
    t.equal(await storedBatchProblem(fyo, batch), full, `${field}: as in full`);
    if (full) broken.push(field);
    set(row[field], field === 'name' ? String(value) : name);
  }
  t.deepEqual(
    broken,
    [
      'batch',
      'position',
      'referenceType',
      'referenceName',
      'contentHash',
      'snapshot',
      'posting',
    ],
    'all but the row’s own name and its source'
  );
});

test('303: kept inside a save that is undone, then changed', async (t) => {
  const { id } = await approved(3);
  const batch = (await getBatch(fyo, id))!;
  await fyo.db.savepoint('undone_303');
  await fyo.db.update(ITEMS, { name: rowOf(id, 3), sourceHash: 'y' } as Any);
  const inside = await storedBatchProblem(fyo, batch);
  await fyo.db.rollbackToSavepoint('undone_303');
  t.equal(
    inside,
    null,
    'whole: the source is no part of the batch’s hash, before or now'
  );
  t.equal(await storedBatchProblem(fyo, batch), null, 'whole once undone');
  await fyo.db.update(ITEMS, { name: rowOf(id, 3), contentHash: 'x' } as Any);
  t.match(String(await storedBatchProblem(fyo, batch)), /do not hash/);
});

const TAMPER: [string, (id: string) => unknown][] = [
  [
    'another program changes row 4',
    (id) =>
      other
        .prepare(`UPDATE ${ITEMS} SET contentHash = 'x' WHERE name = ?`)
        .run(rowOf(id, 4)),
  ],
  [
    'another program takes row 4 away',
    (id) =>
      other.prepare(`DELETE FROM ${ITEMS} WHERE name = ?`).run(rowOf(id, 4)),
  ],
  [
    'another program changes the batch’s hash',
    (id) =>
      other
        .prepare("UPDATE AgentApprovalBatch SET batchHash = 'x' WHERE name = ?")
        .run(id),
  ],
  [
    'its own connection changes the batch’s hash',
    (id) =>
      fyo.db.update('AgentApprovalBatch', { name: id, batchHash: 'x' } as Any),
  ],
  [
    'Pacioli’s own connection changes row 4',
    (id) =>
      fyo.db.update(ITEMS, { name: rowOf(id, 4), contentHash: 'x' } as Any),
  ],
  [
    'its own connection swaps rows 4 and 5',
    async (id) => {
      const [four, five] = [rowOf(id, 4), rowOf(id, 5)];
      const at = async (name: string) =>
        (
          await fyo.db.getAllRaw(ITEMS, {
            fields: ['position'],
            filters: { name },
          })
        )[0].position;
      const [p4, p5] = [await at(four), await at(five)];
      await fyo.db.update(ITEMS, { name: four, position: p5 } as Any);
      await fyo.db.update(ITEMS, { name: five, position: p4 } as Any);
    },
  ],
  [
    'the file’s bytes change without SQLite, and its pages are read anew',
    async (id) => {
      const { contentHash } = other
        .prepare(`SELECT contentHash FROM ${ITEMS} WHERE name = ?`)
        .get(rowOf(id, 4)) as { contentHash: string };
      const [was, now] = [contentHash, contentHash.replace(/./g, 'f')].map(
        (text) => Buffer.from(text)
      );
      const bytes = fs.readFileSync(file);
      const fd = fs.openSync(file, 'r+');
      for (
        let at = bytes.indexOf(was);
        at >= 0;
        at = bytes.indexOf(was, at + 1)
      )
        fs.writeSync(fd, now, 0, now.length, at);
      fs.closeSync(fd);
      const { knex } = (await managerOf(fyo)).db;
      await knex.raw('PRAGMA shrink_memory');
    },
  ],
  [
    'its own connection takes row 4 away',
    (id) => fyo.db.delete(ITEMS, rowOf(id, 4)),
  ],
];
for (const [what, act] of TAMPER)
  test(`303: after two of five, ${what}`, async (t) => {
    const { id, names } = await approved(5);
    let acted = false;
    const out = await post(id, names, async () => {
      acted = true;
      await act(id);
    });
    t.ok(acted, 'between two documents');
    t.comment(String(out.message ?? JSON.stringify(out)).slice(0, 300));
    t.equal(posted(names), 2, 'the third doesn’t post');
    // By itself, so only the gate looks at the batch.
    for (let tries = 0; tries < 2; tries++)
      await tool('submit_document', {
        schemaName: 'JournalEntry',
        name: names[2],
      }).catch(() => null);
    t.equal(posted(names), 2, 'nor when it is tried again, twice');
  });

test('303: untouched, all five post', async (t) => {
  const { id, names } = await approved(5);
  await post(id, names, () => null);
  t.equal(posted(names), 5);
});

test('303: the kept answer is for the batch’s own hash and count too', async (t) => {
  const { id } = await approved(2);
  const batch = (await getBatch(fyo, id))!;
  t.equal(await storedBatchProblem(fyo, batch), null, 'whole');
  t.match(
    String(await storedBatchProblem(fyo, { ...batch, batchHash: 'x' })),
    /do not hash/,
    'not with another hash'
  );
  t.equal(await storedBatchProblem(fyo, batch), null, 'whole again');
  t.match(
    String(await storedBatchProblem(fyo, { ...batch, itemCount: 3 })),
    /2 of its 3/,
    'nor with another count'
  );
});

test('303: cleanup', async (t) => {
  other.close();
  await fyo.close();
  fs.removeSync(dir);
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});
