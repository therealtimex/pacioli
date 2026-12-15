/**
 * #168 (task cur2, S1 found on cur1's master 61004391): a company set up in
 * a code countryInfo gave before it was withdrawn (BGN, MRO, …) must still
 * open after an upgrade, and its settings must still save.
 *
 * SystemSettings checks its currency against a list on every save, and the
 * first open after a version change saves the version (setup/
 * initialization.ts setVersion). The list came from countryInfo alone, so
 * once cur1 took the withdrawn codes out of it such a company failed to
 * start: "Invalid value BGN for Currency". The list keeps them now.
 *
 * Synthetic names, made-up tokens (shared rule 9).
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ModelNameEnum } from 'models/types';
import { RunningServer, startServer } from 'server/app';
import { closeCore, getFyo, openCompanyFyo } from 'server/core';
import test from 'tape';
import withdrawnFixture from '../../fixtures/withdrawnCurrencies.json';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-cur2-s1-'));
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
const OLD_VERSION = '0.36.0';

/**
 * A company as an older Pacioli made it: in `old`, with old's Currency
 * record, and an older version stored, so the next open saves the version.
 */
async function olderCompany(
  dbPath: string,
  country: string,
  now: string,
  old: { name: string; fraction: string; fractionUnits: number; symbol: string }
) {
  const fyo = await openCompanyFyo(dbPath, {
    companyName: `Sample ${old.name} Co`,
    country,
    currency: now,
  });
  try {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Currency, { ...old, smallestValue: 0.01 })
      .sync();
    await fyo.db.update(ModelNameEnum.SystemSettings, {
      currency: old.name,
      version: OLD_VERSION,
    });
  } finally {
    // A failure here must not leave the file open (the run would hang).
    await fyo.close();
  }
}

test('cur2 S1: tokens', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = 'approver-token-cur2-s1-0123456789';
  process.env.PACIOLI_AGENT_TOOL_TOKEN = 'agent-token-cur2-s1-0123456789ab';
  t.end();
});

for (const [country, now, old] of [
  [
    'Bulgaria',
    'EUR',
    { name: 'BGN', fraction: 'Stotinka', fractionUnits: 100, symbol: 'лв' },
  ],
  [
    'Mauritania',
    'MRU',
    { name: 'MRO', fraction: 'Khoums', fractionUnits: 5, symbol: 'UM' },
  ],
] as const) {
  test(`a ${old.name} company from an older version starts, and its settings save`, async (t) => {
    const dbPath = path.join(tmpDir, `${old.name}.books.db`);
    await olderCompany(dbPath, country, now, old);
    let running: RunningServer | undefined;
    try {
      let said = 'started';
      try {
        running = await startServer({
          port: 0,
          dbPath,
          // Variables as the owner's install may still have them.
          newCompany: { country, currency: old.name },
        });
      } catch (e) {
        said = (e as Error).message;
      }
      t.equal(said, 'started', `${old.name}: the server starts`);
      if (!running) return;
      const fyo = getFyo();
      t.equal(
        fyo.singles.SystemSettings?.currency,
        old.name,
        `${old.name}: still the company's currency`
      );
      t.notEqual(
        await fyo.getValue(ModelNameEnum.SystemSettings, 'version'),
        OLD_VERSION,
        `${old.name}: the open saved the new version`
      );
      const settings = await fyo.doc.getDoc(ModelNameEnum.SystemSettings);
      let saving = 'saved';
      try {
        await settings.setAndSync('displayPrecision', 3);
      } catch (e) {
        saving = (e as Error).message;
      }
      t.equal(saving, 'saved', `${old.name}: a setting saves`);
      t.equal(
        await fyo.getValue(ModelNameEnum.SystemSettings, 'currency'),
        old.name,
        `${old.name}: stored currency unchanged after the save`
      );
    } finally {
      await running?.close();
      await closeCore().catch(() => undefined);
    }
    t.end();
  });
}

test('every withdrawn code is a currency SystemSettings accepts', async (t) => {
  const fyo = await openCompanyFyo(':memory:', {
    companyName: 'Sample List Co',
    country: 'Bulgaria',
  });
  try {
    const list = (
      fyo.models[ModelNameEnum.SystemSettings] as unknown as {
        lists: Record<string, (doc: unknown) => string[]>;
      }
    ).lists.currency(null);
    const codes = Object.keys(withdrawnFixture.withdrawnCurrencies);
    t.ok(codes.length >= 12, `${codes.length} withdrawn codes`);
    t.deepEqual(
      codes.filter((c) => !list.includes(c)),
      [],
      'none missing from the list'
    );
    t.ok(list.includes('EUR') && list.includes('VND'), 'current codes too');
  } finally {
    await fyo.close();
  }
  t.end();
});

test('cur2 S1: restore the environment', (t) => {
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
  ] as const) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  t.end();
});
