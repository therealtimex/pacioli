/**
 * #111 P4 (task p111): a Vietnamese party's foreign contractor tax defaults
 * (models/regionalModels/vn/fctParty.ts).
 * - An old Vietnamese company file (the approval-content fixtures, made
 *   before the fields existed) opens with the new columns: its parties read
 *   as not foreign contractors, relief 0, and can be marked as one.
 * - The core checks on every save: the relief's range, the borne-tax
 *   account's kind.
 * Synthetic data only (rule 9).
 */
import Database from 'better-sqlite3';
import { DatabaseManager } from 'backend/database/manager';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { ModelNameEnum } from 'models/types';
import os from 'os';
import path from 'path';
import { initializeInstance } from 'setup/initialization';
import test from 'tape';
import { fctDefaultsFor, FCT_PARTY_FIELDS } from '../fctParty';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const FIXTURES = [
  'approval-content-v1/approval-content-v1.books.db',
  'approval-content-v2/approval-content-v2.books.db',
];

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return '(saved)';
  } catch (e) {
    return (e as Error).message;
  }
}

for (const fixture of FIXTURES) {
  const short = path.basename(fixture);
  test(`an old Vietnamese file (${short}) opens with the FCT fields; its parties aren't foreign contractors until marked`, async (t) => {
    const src = path.join(__dirname, '../../../../tests/fixtures', fixture);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-fct111-'));
    const dbPath = path.join(dir, short);
    fs.copyFileSync(src, dbPath);
    const raw = new Database(dbPath, { readonly: true });
    const columns = (
      raw.prepare('pragma table_info(Party)').all() as Any[]
    ).map((c) => c.name as string);
    const parties = (
      raw.prepare('select name from Party order by name').all() as Any[]
    ).map((r) => r.name as string);
    raw.close();
    t.deepEqual(
      FCT_PARTY_FIELDS.filter((f) => columns.includes(f)),
      [],
      `${short}: no FCT column before`
    );
    t.ok(parties.length > 0, `${short}: ${parties.length} parties`);

    const old = new Fyo({
      DatabaseDemux: DatabaseManager,
      AuthDemux: DummyAuthDemux,
      isTest: true,
      isElectron: false,
    });
    old.store.appVersion = '0.37.0';
    try {
      await initializeInstance(dbPath, false, '', old);
      for (const p of parties)
        t.deepEqual(
          await fctDefaultsFor(old, p),
          {
            foreignContractor: false,
            vatGroup: null,
            citLine: null,
            securitiesKind: null,
            priceIncludesTax: null,
            treatyCitReliefPercent: 0,
            borneTaxAccount: null,
          },
          `${short}: ${p} reads as not a foreign contractor`
        );
      const supplier = parties[parties.length - 1];
      const doc = await old.doc.getDoc(ModelNameEnum.Party, supplier);
      await doc.setAndSync({
        foreignContractor: true,
        fctVatGroup: 'services',
        fctCitLine: 'royalties',
        fctPriceIncludesTax: 'excludes',
        fctTreatyCitReliefPercent: 50,
        fctBorneTaxAccount: '6422 - Chi phí quản lý doanh nghiệp',
      } as Any);
      t.deepEqual(
        await fctDefaultsFor(old, supplier),
        {
          foreignContractor: true,
          vatGroup: 'services',
          citLine: 'royalties',
          securitiesKind: null,
          priceIncludesTax: false,
          treatyCitReliefPercent: 50,
          borneTaxAccount: '6422 - Chi phí quản lý doanh nghiệp',
        },
        `${short}: marked and saved`
      );

      // The core's checks, on the same old file.
      const words = async (values: Record<string, unknown>) => {
        const d = await old.doc.getDoc(ModelNameEnum.Party, supplier, {
          skipDocumentCache: true,
        });
        return refusal(d.setAndSync(values as Any));
      };
      t.equal(
        await words({ fctTreatyCitReliefPercent: 120 }),
        'Treaty relief on CIT must be a whole percent from 0 to 100%, not 120%. Nothing was saved.',
        'relief over 100: refused in words'
      );
      t.equal(
        await words({ fctTreatyCitReliefPercent: -5 }),
        'Treaty relief on CIT must be a whole percent from 0 to 100%, not -5%. Nothing was saved.',
        'relief below 0: refused'
      );
      t.equal(
        await words({ fctBorneTaxAccount: '331 - Phải trả cho người bán' }),
        "The tax this company bears can't be recorded on 331 - Phải trả cho người bán: it's a payable account. Choose the account your accountant names, usually an expense account. Nothing was saved.",
        'a payable account: refused in words'
      );
      t.equal(
        await words({ fctBorneTaxAccount: '642 - Chi phí quản lý kinh doanh' }),
        '642 - Chi phí quản lý kinh doanh is a group of accounts: choose one of the accounts under it. Nothing was saved.',
        'a group account: refused'
      );
      t.equal(
        await words({ fctTreatyCitReliefPercent: 100 }),
        '(saved)',
        'relief 100 (a full exemption): saved'
      );
    } finally {
      await old.close();
    }
  });
}
