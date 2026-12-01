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
import { getFiscalYear } from 'utils/misc';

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
