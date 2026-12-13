import { DatabaseManager } from 'backend/database/manager';
import { config } from 'dotenv';
import { Fyo } from 'fyo';
import { DummyAuthDemux } from 'fyo/tests/helpers';
import { DateTime } from 'luxon';
import { PostingGate, registerPostingGate } from 'models/posting/gate';
import path from 'path';
import setupInstance from 'setup/setupInstance';
import { SetupWizardOptions } from 'setup/types';
import test from 'tape';
import { toCalendarDate } from 'utils/dates';
import { getFiscalYear } from 'utils/misc';
import { assertBooksSound, noteSpec } from './booksSound';

/**
 * Pacioli (task rsn): a new credit or debit note needs a reason (the core
 * refuses one without). Specs that build returns through the core give
 * this one; a stock return (no such field) is left as it is.
 */
export const TEST_RETURN_REASON = 'Goods returned (test)';
export function withReturnReason<T>(doc: T, reason = TEST_RETURN_REASON): T {
  const d = doc as unknown as { schemaName?: string; returnReason?: unknown };
  if (
    d &&
    (d.schemaName === 'SalesInvoice' || d.schemaName === 'PurchaseInvoice') &&
    !d.returnReason
  ) {
    d.returnReason = reason;
  }
  return doc;
}

export function getTestSetupWizardOptions(): SetupWizardOptions {
  return {
    logo: null,
    companyName: 'Test Company',
    country: 'India',
    fullname: 'Test Person',
    email: 'test@testmyfantasy.com',
    bankName: 'Test Bank of Scriptia',
    currency: 'INR',
    fiscalYearStart: DateTime.fromJSDate(
      getFiscalYear('04-01', true)!
    ).toISODate(),
    // Pacioli (#57): the year ends on 31 March. getFiscalYear('04-01',
    // false) gave start = end on 1 April.
    fiscalYearEnd: DateTime.fromJSDate(
      getFiscalYear('03-31', false)!
    ).toISODate(),
    chartOfAccounts: 'India - Chart of Accounts',
  };
}

/**
 * Pacioli (#57): the pinned clock's variables (tests/clock.cjs), for a child
 * process started with a fresh environment instead of process.env, so the
 * child and the spec agree on "today". With no pin, only TZ.
 */
export function clockEnv(): Record<string, string> {
  // TZ too: "today" is the clock and the zone together.
  const keys = process.env.PACIOLI_TEST_NOW
    ? ['TZ', 'PACIOLI_TEST_NOW', 'PACIOLI_TEST_CLOCK_OFFSET', 'NODE_OPTIONS']
    : ['TZ'];
  return Object.fromEntries(
    keys
      .filter((k) => process.env[k] !== undefined)
      .map((k) => [k, process.env[k] as string])
  );
}

/**
 * Pacioli (#57): today's local calendar date (YYYY-MM-DD), as the core
 * reads "today" (a till sale's date, a program's or coupon's expiry). Not
 * `toISOString().slice(0, 10)`, the UTC date.
 */
export function testToday(): string {
  return toCalendarDate(new Date()) as string;
}

/**
 * Pacioli (#57): a year from today: the end of a fixture (a loyalty
 * program, a coupon) that must still be running today, whatever today is.
 * A fixed end ("2026-12-31") makes the spec fail from that day on.
 */
export function aYearFromToday(): string {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1);
  return toCalendarDate(d) as string;
}

export function getTestDbPath(dbPath?: string) {
  config();
  return dbPath ?? process.env.TEST_DB_PATH ?? ':memory:';
}

/**
 * Test Boilerplate
 *
 * The bottom three functions are test boilerplate for when
 * an initialized fyo object is to be used.
 *
 * They are required because top level await is not supported.
 *
 * Therefore setup and cleanup of the fyo object is wrapped
 * in tests which are executed serially (and awaited in order)
 * by tape.
 *
 * If `closeTestFyo` is not called the test process won't exit.
 */

/**
 * Pacioli (Spike 03 / WP1.4): posting is fail-closed, so a Fyo without a
 * posting gate cannot submit or cancel anything that posts. Unit tests that
 * exercise the models post through this explicit allow-all gate. Tests of
 * the gate itself use `getTestFyo({ postingGate: null })` or their own gate.
 */
export const allowAllPostingGateForTests: PostingGate = {
  id: 'tests-allow-all',
  check: () => Promise.resolve({ allow: true, ref: 'tests-allow-all' }),
};

export function getTestFyo(
  options: { postingGate?: PostingGate | null } = {}
): Fyo {
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: DummyAuthDemux,
    isTest: true,
    isElectron: false,
  });

  const gate =
    options.postingGate === undefined
      ? allowAllPostingGateForTests
      : options.postingGate;
  if (gate) {
    registerPostingGate(fyo, gate);
  }

  // Pacioli (#54): the books are checked as the company closes.
  noteSpec(fyo);
  const close = fyo.close.bind(fyo);
  fyo.close = async () => {
    try {
      await assertBooksSound(fyo);
    } finally {
      await close();
    }
  };

  return fyo;
}

const ext = '.spec.ts';

/* eslint-disable @typescript-eslint/no-misused-promises */

export function setupTestFyo(fyo: Fyo, filename: string) {
  const testName = path.basename(filename, ext);

  return test(`setup: ${testName}`, async () => {
    const options = getTestSetupWizardOptions();
    const dbPath = getTestDbPath();
    await setupInstance(dbPath, options, fyo);
  });
}

export function closeTestFyo(fyo: Fyo, filename: string) {
  const testName = path.basename(filename, ext);

  return test(`cleanup: ${testName}`, async () => {
    await fyo.close();
  });
}
