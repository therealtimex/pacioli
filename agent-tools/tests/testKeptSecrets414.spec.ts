/**
 * Issue 414 U3.2b (the Lead, 29 Dec): a secret made ahead is kept by company.
 * Change names are counted in each company file, so two companies on one
 * server both have CHG-000001: finishing or discarding one company's change
 * must neither forget nor hand out the other's. Made-up values only.
 */
import type { Fyo } from 'fyo';
import test from 'tape';
import {
  forget,
  keep,
  keptFor,
  KeptSecret,
  signedDigest,
} from '../keptSecrets';

const companyA = {} as unknown as Fyo;
const companyB = {} as unknown as Fyo;
const secretA: KeptSecret = { secret: 'alpha-one', stored: 'stored-alpha' };
const secretB: KeptSecret = { secret: 'beta-two', stored: 'stored-beta' };
const NOW = Date.parse('2026-12-29T12:00:00Z');
const UNTIL = NOW + 3_600_000;

test('414 U3.2b: the same change name in two companies, kept apart', (t) => {
  keep(companyA, 'CHG-000001', secretA, UNTIL);
  keep(companyB, 'CHG-000001', secretB, UNTIL);
  t.equal(
    keptFor(companyA, 'CHG-000001', signedDigest(secretA), NOW),
    secretA,
    'A gets its own'
  );
  t.equal(
    keptFor(companyB, 'CHG-000001', signedDigest(secretB), NOW),
    secretB,
    'B gets its own'
  );
  t.equal(
    keptFor(companyA, 'CHG-000001', signedDigest(secretB), NOW),
    null,
    'A never gets B’s, even by its digest'
  );
  forget(companyA, 'CHG-000001');
  t.equal(
    keptFor(companyA, 'CHG-000001', signedDigest(secretA), NOW),
    null,
    'A’s is forgotten once its change is done'
  );
  t.equal(
    keptFor(companyB, 'CHG-000001', signedDigest(secretB), NOW),
    secretB,
    'and B’s waits still'
  );
  keep(companyA, 'CHG-000001', secretA, NOW + 1);
  t.equal(
    keptFor(companyB, 'CHG-000001', signedDigest(secretB), NOW + 10),
    secretB,
    'A’s shorter time ends nothing of B’s'
  );
  forget(companyB, 'CHG-000001');
  t.end();
});
