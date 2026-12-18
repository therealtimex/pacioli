/**
 * Issue 224 follow-up (verifier S4, verdict-224-v1): set_company_time_zone
 * writes the zone and records the approver action in one transaction. If
 * the record fails, the transaction rolls back, and the settings the
 * company keeps open (what companyTodaySync reads) must say what the file
 * says. A company with no zone stored kept the new one in memory: a reload
 * sets only the fields the file has, and the file had none.
 *
 * A synthetic India company; the approver and the reasons are made up.
 */
import {
  companyTimeZone,
  companyTimeZoneSync,
  storedTimeZone,
} from 'models/companyTimeZone';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { APPROVER_ACTION, setCompanyTimeZone } from '../selfApproval';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const who = {
  approverId: 'owner-zone-test',
  approverKind: 'human' as const,
  reason: 'testing the rollback',
};

/** Runs `fn` with the approver action's record failing. */
async function recordFails<T>(fn: () => Promise<T>) {
  const getNewDoc = fyo.doc.getNewDoc.bind(fyo.doc);
  (fyo.doc as Any).getNewDoc = (schemaName: string, ...rest: Any[]) => {
    const doc = getNewDoc(schemaName, ...rest);
    if (schemaName === APPROVER_ACTION) {
      doc.sync = () => Promise.reject(new Error('the record failed'));
    }
    return doc;
  };
  try {
    return await fn();
  } finally {
    (fyo.doc as Any).getNewDoc = getNewDoc;
  }
}

/** What the file says, what the open settings say. */
async function zones() {
  return {
    file: (await companyTimeZone(fyo)).timeZone,
    open: companyTimeZoneSync(fyo).timeZone,
  };
}

test('no zone stored, one set, the record fails: the open settings keep the country’s', async (t) => {
  await setCompanyTimeZone(fyo, { value: null, ...who });
  t.equal(await storedTimeZone(fyo), null, 'no zone stored');
  const country = await zones();
  t.equal(country.open, country.file, 'the country’s, both ways');

  const error = await recordFails(() =>
    setCompanyTimeZone(fyo, { value: 'America/New_York', ...who })
  ).catch((e: Error) => e);
  t.equal(String((error as Error)?.message), 'the record failed', 'refused');
  t.equal(await storedTimeZone(fyo), null, 'still none stored');
  t.deepEqual(await zones(), country, 'the open settings say the same');
  t.equal(
    fyo.singles.SystemSettings?.timeZone ?? null,
    null,
    'the open settings hold no zone'
  );
});

test('a zone stored, another set, the record fails: the first stays, both ways', async (t) => {
  await setCompanyTimeZone(fyo, { value: 'Asia/Tokyo', ...who });
  await recordFails(() =>
    setCompanyTimeZone(fyo, { value: 'Europe/Paris', ...who })
  ).catch(() => null);
  t.deepEqual(
    await zones(),
    { file: 'Asia/Tokyo', open: 'Asia/Tokyo' },
    'Tokyo in the file and open'
  );
});

test('a zone stored, cleared, the record fails: it stays, both ways', async (t) => {
  const recorded = async () =>
    (
      await fyo.db.getAllRaw(APPROVER_ACTION, {
        fields: ['name'],
        filters: { action: 'set_company_time_zone' },
      })
    ).length;
  const before = await recorded();
  await recordFails(() =>
    setCompanyTimeZone(fyo, { value: null, ...who })
  ).catch(() => null);
  t.deepEqual(
    await zones(),
    { file: 'Asia/Tokyo', open: 'Asia/Tokyo' },
    'Tokyo in the file and open'
  );
  t.equal(await recorded(), before, 'nothing recorded for it');
});

test('and with the record working, the zone is set both ways', async (t) => {
  await setCompanyTimeZone(fyo, { value: 'Europe/Paris', ...who });
  t.deepEqual(
    await zones(),
    { file: 'Europe/Paris', open: 'Europe/Paris' },
    'Paris'
  );
});

closeTestFyo(fyo, __filename);
