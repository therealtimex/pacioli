/**
 * Task w1216 item 5 (cur2 follow-up 1): a company file that fails to open
 * after its connection is made (here `initializeAndRegister`, forced to
 * throw once) leaves no connection behind. `initCore` closed nothing, so
 * the file stayed open and a spec that expected the open to work hung
 * after its ✖ lines; `openCompanyFyo` (further companies) already closed.
 * Fail-before at 6e34c4d6: the failed Fyo still answers queries.
 *
 * Synthetic company (rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Fyo } from 'fyo';
import { Fyo as FyoClass } from 'fyo';
import { closeCore, initCore, openCompanyFyo } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-w1216-open-'));
const dbPath = path.join(tmpDir, 'open.books.db');

/** The server's Fyos, through the test hook (chained, then put back). */
const HOOK = Symbol.for('pacioli.test.serverCompany');
const made: Fyo[] = [];
function capture() {
  const g = globalThis as Record<symbol, unknown>;
  const before = g[HOOK];
  g[HOOK] = (fyo: Fyo) => {
    made.push(fyo);
    if (typeof before === 'function') (before as (f: Fyo) => void)(fyo);
  };
  return () => {
    g[HOOK] = before;
  };
}

/**
 * Whether the Fyo's file is still open: a query through it reads the
 * company's accounts. Once closed, the backend drops its connection and
 * answers nothing (DatabaseManager.call); `db.isConnected` only says a
 * path was set, and close doesn't clear it.
 */
async function stillOpen(fyo: Fyo | undefined) {
  if (!fyo) return false;
  try {
    const rows = await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      limit: 1,
    });
    return Array.isArray(rows) && rows.length === 1;
  } catch {
    return false;
  }
}

/** `initializeAndRegister` throws once, after the file is connected. */
function failOnce() {
  const real = FyoClass.prototype.initializeAndRegister;
  FyoClass.prototype.initializeAndRegister = async function () {
    FyoClass.prototype.initializeAndRegister = real;
    throw new Error('forced failure after connecting (w1216)');
  };
  return () => {
    FyoClass.prototype.initializeAndRegister = real;
  };
}

test('setup: a company file', async (t) => {
  const fyo = getTestFyo();
  await setupInstance(
    dbPath,
    {
      ...getTestSetupWizardOptions(),
      companyName: 'Sample Open Co (synthetic)',
    },
    fyo
  );
  await fyo.close();
  t.ok(fs.existsSync(dbPath), 'file written');
  t.end();
});

test('the core open fails after connecting: its file is closed (fail-before: left open)', async (t) => {
  const release = capture();
  const restore = failOnce();
  let message = '';
  try {
    await initCore({ dbPath });
  } catch (e) {
    message = (e as Error).message;
  } finally {
    restore();
    release();
  }
  t.equal(message, 'forced failure after connecting (w1216)', 'it throws');
  const failed = made.at(-1);
  t.ok(failed, 'the server made a Fyo for it');
  t.equal(
    await stillOpen(failed),
    false,
    'its file is closed: a query reads nothing'
  );
  t.end();
});

test('the open succeeds but reading what it opened throws (readCoreInfo): its file is closed too', async (t) => {
  // Verifier v1 m12: the company's facts are read inside the same try.
  const release = capture();
  const real = FyoClass.prototype.getValue;
  let thrown = false;
  FyoClass.prototype.getValue = async function (
    this: Fyo,
    ...args: Parameters<Fyo['getValue']>
  ) {
    if (!thrown && /readCoreInfo/.test(new Error().stack ?? '')) {
      thrown = true;
      throw new Error('forced failure reading the company (w1216)');
    }
    return real.apply(this, args);
  };
  let message = '';
  try {
    await initCore({ dbPath });
  } catch (e) {
    message = (e as Error).message;
  } finally {
    FyoClass.prototype.getValue = real;
    release();
  }
  t.equal(
    message,
    'forced failure reading the company (w1216)',
    'it throws, from readCoreInfo'
  );
  t.equal(
    await stillOpen(made.at(-1)),
    false,
    'its file is closed: a query reads nothing'
  );
  t.end();
});

test('a further company that fails the same way: closed too, as before', async (t) => {
  const release = capture();
  const restore = failOnce();
  let message = '';
  try {
    await openCompanyFyo(dbPath);
  } catch (e) {
    message = (e as Error).message;
  } finally {
    restore();
    release();
  }
  t.equal(message, 'forced failure after connecting (w1216)', 'it throws');
  t.equal(await stillOpen(made.at(-1)), false, 'its file is closed');
  t.end();
});

test('with the failure lifted, the same file opens', async (t) => {
  const release = capture();
  const info = await initCore({ dbPath });
  release();
  t.equal(info.companyName, 'Sample Open Co (synthetic)', 'opened');
  t.ok(await stillOpen(made.at(-1)), 'the probe reads an open file');
  await closeCore();
  t.end();
});

test('cleanup', async (t) => {
  for (const fyo of made)
    if (await stillOpen(fyo)) await fyo.close().catch(() => undefined);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  t.end();
});
