/* eslint-disable no-console */
/**
 * Pacioli headless core: owns the single in-process `fyo` instance.
 *
 * The accounting framework (fyo), models, backend, schemas and reports run in
 * this Node process against one SQLite `.books.db` file. Database access goes
 * through the existing `DatabaseDemux` seam: instead of the Electron IPC demux
 * (fyo/demux/db.ts) we hand fyo `backend/database/manager.ts` directly, the same
 * way the test suite does. No business rules live here; creation and opening
 * follow the Electron app's sequence (src/App.vue -> setupInstance /
 * initializeInstance).
 *
 * The src/ and main/ paths named in this file are Frappe Books v0.37.0's
 * desktop app (upstream). Pacioli removed it in Spike 07; setupInstance and
 * initializeInstance now live in setup/.
 *
 * Stable API for other server modules:
 *   - initCore(options)  start once at boot
 *   - getFyo()           the initialised Fyo instance (throws if not ready)
 *   - getCoreInfo()      dbPath, company, country, currency, versions
 *   - closeCore()        close the database
 */
import { judgeBeforeOpening } from 'agent-tools/ledgerEnd';
import { countMoneyOnce } from 'agent-tools/ruleMoneyOnce';
import { countRatesOnce } from 'agent-tools/ruleRatesOnce';
import { ensureTillOverShortAccounts } from 'models/inventory/Point of Sale/tillSessionCore';
import { takeBackCutTables } from 'backend/database/cutUpdate';
import { DatabaseManager } from 'backend/database/manager';
import { refuseNewerFile } from 'backend/database/neededVersion';
import {
  ensureChartInventoryDefaults,
  ensureStockAdjustmentDefaults,
} from 'models/inventory/stockAccounts';
import fs from 'fs';
import { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import {
  setupToday,
  timeZoneName,
  timeZoneRefusal,
} from 'models/companyTimeZone';
import {
  ensureOrganizationType,
  OrganizationTypeRefusal,
  setupOrganizationType,
  typeOfChart,
} from 'models/organizationType';
import { registerPostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import {
  findCOA,
  SetupWizard,
} from 'models/baseModels/SetupWizard/SetupWizard';
import { getCountryInfo } from 'utils/misc';
import { cloneDeep } from 'lodash';
import path from 'path';
import SetupWizardSchema from 'schemas/app/SetupWizard.json';
import { Schema } from 'schemas/types';
import setupInstance from 'setup/setupInstance';
import { SetupWizardOptions } from 'setup/types';
import { initializeInstance } from 'setup/initialization';
import { AuthDemuxBase } from 'utils/auth/types';
import { CUSTOM_EVENTS } from 'utils/messages';
import { Creds } from 'utils/types';
import packageJson from '../package.json';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { SYSTEM_APPROVER } from 'agent-tools/approverKeyLog';
import { recordApproverAction } from 'agent-tools/selfApproval';
import { refuseWhatIfFile } from 'agent-tools/whatif/check';
import { repairWriteOffsOnOpen } from './writeOffRepairOnOpen';
import { postedDiscountingOnOpen } from './postedDiscountingOnOpen';
import {
  postedLoyaltyValueOnOpen,
  postedProgramsOnOpen,
  waitingTillValuesOnOpen,
} from './postedLoyaltyValueOnOpen';
import { sourcesOnOpen } from './sourcesOnOpen';
import { discountOnOpen } from './discountOnOpen';
import { vatInCostOnOpen } from './vatInCostOnOpen';
import { foreignRestOnOpen } from './foreignRestOnOpen';
import { yearMovesOnOpen } from './yearMovesOnOpen';
import { openAmountsOnOpen } from './openAmountsOnOpen';
import { setupCurrencyRefusal } from './setupCurrency';

/** Options for a company created on first start. All optional. */
export type NewCompanyOptions = Partial<Omit<SetupWizardOptions, 'logo'>>;

export interface CoreOptions {
  /** Absolute path to a `.books.db` file, or `:memory:`. */
  dbPath: string;
  /** Used only when the database file does not exist yet. */
  newCompany?: NewCompanyOptions;
}

export interface CoreInfo {
  dbPath: string;
  created: boolean;
  companyName: string;
  countryCode: string;
  currency: string;
  /**
   * Pacioli's release version (`package.json` `pacioliVersion`). This is the
   * version users see: `/api/health`, the README and the changelog.
   */
  pacioliVersion: string;
  /**
   * The internal version (`package.json` `version`, Frappe Books' 0.37.0).
   * It decides which patches a company file runs (docs/versioning.md), so
   * it stays at 0.37.0 while `pacioliVersion` moves.
   */
  appVersion: string;
  /** The version stored in the open file's SystemSettings. */
  dbVersion: string;
}

export const NEW_COMPANY_DEFAULTS = {
  companyName: 'My Company',
  country: 'United States',
  fullname: 'Pacioli',
  email: 'books@example.com',
  bankName: 'Bank',
} as const;

/**
 * Credentials demux for the headless server. Returns empty creds, which
 * keeps telemetry and error reporting off (TelemetryManager only sends when
 * it has a URL and token).
 */
export class ServerAuthDemux extends AuthDemuxBase {
  // eslint-disable-next-line @typescript-eslint/require-await
  async getCreds(): Promise<Creds> {
    return { errorLogUrl: '', tokenString: '', telemetryUrl: '' };
  }
}

let fyoInstance: Fyo | undefined;
let coreInfo: CoreInfo | undefined;
let initPromise: Promise<CoreInfo> | undefined;
let mainProcessErrorListener = false;

/**
 * The backend reports non-fatal errors (e.g. a failed patch) with
 * process.emit(CUSTOM_EVENTS.MAIN_PROCESS_ERROR); Electron forwards them to
 * the UI (main/registerProcessListeners.ts). Headless, we log them.
 */
function listenForMainProcessErrors() {
  if (mainProcessErrorListener) {
    return;
  }

  mainProcessErrorListener = true;
  (process.on as (e: string, l: (...a: unknown[]) => void) => void)(
    CUSTOM_EVENTS.MAIN_PROCESS_ERROR,
    (error, more) => {
      console.error('[pacioli] backend error', error, more ?? '');
    }
  );
}

export function createServerFyo(): Fyo {
  const fyo = new Fyo({
    DatabaseDemux: DatabaseManager,
    AuthDemux: ServerAuthDemux,
    isElectron: false,
    isTest: false,
  });

  fyo.store.appVersion = packageJson.version;
  fyo.store.platform = process.platform;
  fyo.store.language = 'English';
  // Spike 03 / WP1.4 + WP2.2: posting is fail-closed without a gate. The
  // server's one gate is the approval store (agent-tools/postingGate.ts).
  registerPostingGate(fyo, approvalsPostingGate);
  // Pacioli (#54, lead r40): only inside the test runner, whose harness
  // (tests/harness/isolate.ts, loaded by scripts/test.sh alone) registers
  // this hook to check a test company's books at close. Anywhere else (the
  // Local App, rta:check, a real file) there is no hook and nothing runs.
  const testHook = (globalThis as Record<symbol, unknown>)[
    Symbol.for('pacioli.test.serverCompany')
  ];
  if (typeof testHook === 'function') {
    (testHook as (company: Fyo) => void)(fyo);
  }
  return fyo;
}

export function initCore(options: CoreOptions): Promise<CoreInfo> {
  if (initPromise) {
    return initPromise;
  }

  initPromise = initCoreInner(options).catch((error) => {
    initPromise = undefined;
    fyoInstance = undefined;
    coreInfo = undefined;
    throw error;
  });

  return initPromise;
}

async function initCoreInner(options: CoreOptions): Promise<CoreInfo> {
  listenForMainProcessErrors();
  const { dbPath } = options;
  const fyo = createServerFyo();
  const isNew = dbPath === ':memory:' || !fs.existsSync(dbPath);

  let info: CoreInfo;
  try {
    if (isNew) {
      await createCompany(fyo, dbPath, options.newCompany ?? {});
    } else {
      await openCompany(fyo, dbPath);
    }
    info = await readCoreInfo(fyo, dbPath, isNew);
  } catch (e) {
    // Task w1216 (cur2 follow-up 1): a file that doesn't open leaves no
    // connection behind, as openCompanyFyo (#64). It was left open,
    // holding the file and the process.
    await fyo.close().catch(() => undefined);
    throw e;
  }

  fyoInstance = fyo;
  coreInfo = info;
  return coreInfo;
}

/** The initialised in-process Fyo. Throws if `initCore` has not finished. */
export function getFyo(): Fyo {
  if (!fyoInstance) {
    throw new Error('Pacioli core is not initialised; call initCore() first');
  }

  return fyoInstance;
}

export function getCoreInfo(): CoreInfo {
  if (!coreInfo) {
    throw new Error('Pacioli core is not initialised; call initCore() first');
  }

  return coreInfo;
}

/** #64: main renamed by the owner: the name /health and /api/health give. */
export function setCoreCompanyName(name: string): void {
  if (coreInfo) coreInfo = { ...coreInfo, companyName: name };
}

export function isCoreReady(): boolean {
  return !!fyoInstance;
}

export async function closeCore(): Promise<void> {
  const fyo = fyoInstance;
  fyoInstance = undefined;
  coreInfo = undefined;
  initPromise = undefined;
  if (fyo?.db.isConnected) {
    await fyo.close();
  }
}

/**
 * #46 P2: a further company's own Fyo on its own file, created from
 * `newCompany` or opened as it is, through the same steps as `main`'s.
 * The core's one Fyo (`getFyo`) stays `main`'s.
 */
export async function openCompanyFyo(
  dbPath: string,
  newCompany?: NewCompanyOptions
): Promise<Fyo> {
  listenForMainProcessErrors();
  const fyo = createServerFyo();
  try {
    if (newCompany) await createCompany(fyo, dbPath, newCompany);
    else await openCompany(fyo, dbPath);
  } catch (e) {
    // #64: a file that doesn't open leaves no connection behind (it was
    // left open, holding the file and the process).
    await fyo.close().catch(() => undefined);
    throw e;
  }
  return fyo;
}

/**
 * New company: same as the Electron setup wizard's "complete" step
 * (src/App.vue setupComplete -> setupInstance). Defaults for currency,
 * chart of accounts and fiscal year come from the SetupWizard model's own
 * formulas, as in the UI.
 */
async function createCompany(
  fyo: Fyo,
  dbPath: string,
  newCompany: NewCompanyOptions
) {
  const options = await resolveSetupWizardOptions(fyo, newCompany);
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  try {
    await setupInstance(dbPath, options, fyo);
  } catch (error) {
    await moveAsideFailedDb(fyo, dbPath);
    throw error;
  }
}

/**
 * Existing company: same as the Electron app opening a file
 * (src/App.vue showSetupWizardOrDesk). Connecting runs pending patches and
 * schema migration (backend/database/manager.ts), then the instance is
 * initialised.
 */
async function openCompany(fyo: Fyo, dbPath: string) {
  // Issue 234: a what-if copy never opens as books, under any name or in any
  // folder (PACIOLI_DB, the folder scan, unarchive). Read before connecting:
  // connecting migrates the file and may back it up.
  refuseWhatIfFile(dbPath);
  // Issue 361: before Pacioli writes anything into it, whether it is the file
  // that it wrote last. One for a later Pacioli isn't judged by this one.
  refuseNewerFile(dbPath);
  judgeBeforeOpening(fyo, dbPath);
  const takenBack = takeBackCutTables(dbPath, (words) =>
    console.warn(`[pacioli] an update of ${dbPath} was cut off: ${words}`)
  );
  for (const { table, rows } of takenBack)
    console.warn(
      `[pacioli] an update of ${dbPath} was cut off: its table ${table} is taken back, with ${rows} rows`
    );
  const countryCode = await fyo.db.connectToDatabase(dbPath);
  const setupComplete = await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'setupComplete'
  );

  if (!setupComplete) {
    // core r112 (the lead's Q1): setup writes the company's records in one
    // transaction, so a crash mid-setup leaves the tables and no company.
    // Named in words; the file is never moved or deleted here.
    const accounts = (
      await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        limit: 1,
      })
    ).length;
    await fyo.close();
    if (!accounts) {
      throw new Error(
        `${dbPath} was left by a company setup that didn't finish: it holds no company (no accounts). ` +
          "Pacioli doesn't move or delete it. Move it aside or delete it yourself, then start again to create the company at this path, " +
          'or point PACIOLI_DB at a new path.'
      );
    }
    throw new Error(
      `${dbPath} exists but its company setup is not complete. ` +
        'Point PACIOLI_DB at a new path to create a company, or open this file in the desktop app.'
    );
  }

  await initializeInstance(dbPath, false, countryCode, fyo);
  if (takenBack.length)
    await recordApproverAction(fyo, {
      action: 'tables_taken_back',
      approverId: SYSTEM_APPROVER,
      approverKind: 'system',
      reason:
        'An update of Pacioli was cut off, and these tables were taken back as the update had made them. A backup made after this has them too',
      detail: { tables: takenBack },
    });
  // Pacioli (#18, r7 item 3): an existing company gets the receipt and
  // issue adjustment accounts where they are empty and the account exists.
  await ensureChartInventoryDefaults(fyo);
  await ensureStockAdjustmentDefaults(fyo);
  // Pacioli (#21): the till's over/short accounts where empty and present.
  await ensureTillOverShortAccounts(fyo);
  // #107/#98 (core r95): a company from before reads as its chart says.
  await ensureOrganizationType(fyo);

  // Spike 05 / WP1.2: payments with a write-off posted the upstream way.
  try {
    await repairWriteOffsOnOpen(fyo, dbPath);
  } catch (error) {
    await fyo.close();
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Pacioli did not open ${dbPath}: the repair of write-off postings ` +
        `failed (${detail}).`
    );
  }

  // Task pd1 (Refs #167): invoices posted before the discounting they posted
  // with was kept get it from their ledger. Never stops the open.
  await postedDiscountingOnOpen(fyo, dbPath);

  // Issue 201: posted sales whose loyalty program was overwritten get their
  // own back, before their points are read with it. Never stops the open.
  await postedProgramsOnOpen(fyo, dbPath);

  // Task ly1 (Refs #176): then what the points of a past redemption were
  // worth, read with that discounting. Never stops the open.
  await postedLoyaltyValueOnOpen(fyo, dbPath);
  // Task lp1 (Refs #178): and those of a till sale waiting for its session.
  await waitingTillValuesOnOpen(fyo, dbPath);
  // Issue 287: bills whose VAT is in the cost, after an older build dropped
  // their mark. Never stops the open.
  await vatInCostOnOpen(fyo, dbPath);
  // Issue 295: and what a return in another currency took of the rounding,
  // read with the marks above. Never stops the open.
  await foreignRestOnOpen(fyo, dbPath);
  await discountOnOpen(fyo, dbPath);
  // Issue 301: the entries that move a late bill's part, the same.
  await yearMovesOnOpen(fyo, dbPath);
  // Issue 416: invoices from Frappe Books that show a wrong amount still open,
  // after the repairs above. Never stops the open.
  await openAmountsOnOpen(fyo, dbPath);
  // Issue 231 part 2: attached source files missing from sources/ come
  // back from the backups. Never stops the open.
  await sourcesOnOpen(fyo, dbPath);
  // Issue 375: the rules on payments count money from now on; an older
  // Pacioli may not open the file again. Never stops the open: until it is
  // done, the rules refuse (agent-tools/ruleMoneyOnce.ts).
  await rulesCountMoneyOnOpen(fyo, dbPath);
}

async function rulesCountMoneyOnOpen(fyo: Fyo, dbPath: string) {
  try {
    await countMoneyOnce(fyo);
    // Issue 378: and foreign documents at the books' rate.
    await countRatesOnce(fyo);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] approval rules: ${dbPath} was not made ready to count ` +
        `as this version does (${detail}); the rules refuse ` +
        'until the next open does it'
    );
  }
}

/**
 * #89: the chart setup stores for a chart given by name or by a pack's id
 * ("us-nonprofit"). A pack's chart belongs to its country: given for
 * another, it is refused. Any other value is passed on as before (the
 * wizard's list refuses an unknown one).
 */
export function setupChartName(country: string, chart: string): string {
  const coa = findCOA(chart);
  if (!coa?.pack) return chart;
  const code = getCountryInfo()[country]?.code;
  if (code !== coa.countryCode) {
    throw new SetupInputError(
      `chartOfAccounts: "${chart}" is a chart for ${coa.countryCode.toUpperCase()} companies, not for ${country}`
    );
  }
  return coa.name;
}

export async function resolveSetupWizardOptions(
  fyo: Fyo,
  input: NewCompanyOptions
): Promise<SetupWizardOptions> {
  // Same as src/pages/SetupWizard/SetupWizard.vue: load the schema map (no
  // database yet) so the model's formulas can resolve fields, then build the
  // doc as src/utils/misc.ts getSetupWizardDoc does, against our fyo.
  await fyo.db.init();
  const doc = fyo.doc.getNewDoc(
    ModelNameEnum.SetupWizard,
    {},
    false,
    cloneDeep(SetupWizardSchema) as Schema,
    SetupWizard
  ) as SetupWizard;

  const country = input.country ?? NEW_COMPANY_DEFAULTS.country;
  // Issue 224: the zone given (checked below) decides "today" for the
  // default fiscal year, with the country; never the server's day.
  doc.setupTimeZone = timeZoneName(input.timeZone ?? undefined) ?? null;
  // #168 (task cur2): before the wizard's currency formula, which gives a
  // country with no currency the first one countryInfo lists (AFN).
  assertSetupCurrency(country, input.currency);
  await doc.set('country', country);

  const values: DocValueMap = {
    companyName: input.companyName ?? NEW_COMPANY_DEFAULTS.companyName,
    fullname: input.fullname ?? NEW_COMPANY_DEFAULTS.fullname,
    email: input.email ?? NEW_COMPANY_DEFAULTS.email,
    bankName: input.bankName ?? NEW_COMPANY_DEFAULTS.bankName,
  };

  if (input.currency) values.currency = input.currency;
  if (input.chartOfAccounts) {
    values.chartOfAccounts = setupChartName(country, input.chartOfAccounts);
  }
  // #107/#98 (core r95): a type decides the chart; a chart given with it
  // must be the type's.
  const typed = typedChart(
    country,
    input.organizationType,
    values.chartOfAccounts as string | undefined
  );
  if (typed) values.chartOfAccounts = typed.chartOfAccounts;
  await doc.set(values);

  // Pacioli (core-task r8, ui-verify r17 note 1): a stated fiscal year is
  // kept as given, set directly rather than through the wizard's formulas
  // (which replaced a stated start with the country's default: a 15-month
  // year for Vietnam). One date gives the other; both must make one year.
  const stated = statedFiscalYear(input.fiscalYearStart, input.fiscalYearEnd);
  if (stated) {
    doc.fiscalYearStart = stated.start;
    doc.fiscalYearEnd = stated.end;
  }

  // Some countries have no fiscal year in fixtures/countryInfo.json; the UI
  // then asks the user. Headless we fall back to the calendar year.
  if (!doc.fiscalYearStart && !doc.fiscalYearEnd) {
    const year = setupToday(country, doc.setupTimeZone).slice(0, 4);
    await doc.set('fiscalYearStart', parseIsoDate(`${year}-01-01`));
  }

  if (!doc.fiscalYearEnd && doc.fiscalYearStart) {
    // Triggers the model's formula: start + 1 year - 1 day.
    await doc.set('fiscalYearEnd', null);
  }

  const dict = doc.getValidDict() as Record<string, unknown>;
  const missing = [
    'companyName',
    'country',
    'fullname',
    'email',
    'bankName',
    'currency',
    'fiscalYearStart',
    'fiscalYearEnd',
    'chartOfAccounts',
  ].filter((key) => dict[key] === undefined || dict[key] === null);

  if (missing.length) {
    throw new SetupInputError(
      `Cannot create company: missing ${missing.join(', ')} ` +
        `(country "${country}"). Set the matching PACIOLI_* variables.`
    );
  }

  // #84 (lead r90 answer 5): an optional time zone, kept as the IANA name
  // given, in IANA's spelling, never resolved to an alias; unset, setup
  // takes the country's.
  let timeZone: string | undefined;
  if (input.timeZone !== undefined && input.timeZone !== null) {
    const zone = timeZoneName(input.timeZone);
    if (!zone)
      throw new SetupInputError(
        `timeZone: "${String(input.timeZone)}" ${
          timeZoneRefusal(input.timeZone) ?? 'is not an IANA time zone'
        }`
      );
    timeZone = zone;
  }

  return {
    logo: null,
    ...dict,
    ...(timeZone ? { timeZone } : {}),
    // #107/#98: the type given, else the chart's (null: none).
    organizationType:
      typed?.organizationType ??
      typeOfChart(
        getCountryInfo()[country]?.code ?? '',
        String(dict.chartOfAccounts)
      ),
  } as unknown as SetupWizardOptions;
}

/**
 * #107/#98 (core r95): the type given at setup, checked for the country,
 * with the chart it decides; a chart given too must be that one. Nothing
 * given: undefined (the chart decides the type).
 */
export function typedChart(
  country: string,
  organizationType: unknown,
  chart: string | undefined
): { organizationType: string; chartOfAccounts: string } | undefined {
  if (organizationType === undefined || organizationType === null) return;
  const code = getCountryInfo()[country]?.code ?? '';
  let out: { organizationType: string | null; chartOfAccounts: string };
  try {
    out = setupOrganizationType(
      { name: country, code },
      organizationType,
      chart ?? ''
    );
  } catch (e) {
    if (e instanceof OrganizationTypeRefusal)
      throw new SetupInputError(e.message);
    throw e;
  }
  if (chart && chart !== out.chartOfAccounts)
    throw new SetupInputError(
      `chartOfAccounts: "${chart}" is not the chart of organization type "${String(
        out.organizationType
      )}" (${
        out.chartOfAccounts
      }); give the type alone, or its own chart. Nothing was set up.`
    );
  return out as { organizationType: string; chartOfAccounts: string };
}

function parseIsoDate(value: string, label = 'a date'): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    throw new SetupInputError(
      `Expected ${label} as YYYY-MM-DD, got "${value}"`
    );
  }

  // Local midnight, as the date picker in the setup wizard produces.
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(y, m - 1, d);
  // Pacioli (core-task r8): 2026-02-30 is not a date (JS rolls it over).
  if (
    date.getFullYear() !== y ||
    date.getMonth() !== m - 1 ||
    date.getDate() !== d
  ) {
    throw new SetupInputError(`${label} "${value}" is not a calendar date`);
  }
  return date;
}

/** A setup input the server refuses, with the reason (no company made). */
export class SetupInputError extends Error {
  /** #168 (task cur2): the setup field it refuses, when it is one. */
  field?: string;
  /** #168: what the setup page needs to say it in its own words. */
  details?: Record<string, unknown>;
  constructor(
    message: string,
    field?: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'SetupInputError';
    if (field) this.field = field;
    if (details) this.details = details;
  }
}

/**
 * #168 (task cur2): the one check on a new company's currency, on the
 * effective one (the page's, else the variable's). Throws the refusal.
 */
export function assertSetupCurrency(
  country: string | undefined,
  currency: string | undefined | null
): void {
  const refusal = setupCurrencyRefusal(country, currency);
  if (!refusal) return;
  throw new SetupInputError(
    `currency: ${refusal.message}`,
    'currency',
    refusal.withdrawn
      ? { withdrawn: refusal.withdrawn }
      : refusal.unknown
      ? { unknown: refusal.unknown }
      : refusal.required
      ? { required: refusal.required }
      : undefined
  );
}

const isoOf = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;

/**
 * The fiscal year from a stated start and/or end, or null when neither is
 * given (the country's default then applies). A year is start … start + 1
 * year − 1 day: one date gives the other, and both must agree.
 */
export function statedFiscalYear(
  startIso?: string | null,
  endIso?: string | null
): { start: Date; end: Date } | null {
  if (!startIso && !endIso) {
    return null;
  }
  const start = startIso
    ? parseIsoDate(startIso, 'the fiscal year start')
    : null;
  const end = endIso ? parseIsoDate(endIso, 'the fiscal year end') : null;
  const endOf = (s: Date) =>
    new Date(s.getFullYear() + 1, s.getMonth(), s.getDate() - 1);
  // The day after the end, a year earlier (2028-02-29 → 2027-03-01).
  const startOf = (e: Date) => {
    const next = new Date(e.getFullYear(), e.getMonth(), e.getDate() + 1);
    return new Date(next.getFullYear() - 1, next.getMonth(), next.getDate());
  };
  if (start && end) {
    const expected = endOf(start);
    if (isoOf(expected) !== isoOf(end)) {
      throw new SetupInputError(
        `The fiscal year ${isoOf(start)} … ${isoOf(end)} is not one year: ` +
          `a fiscal year starting ${isoOf(start)} ends ${isoOf(expected)}.`
      );
    }
    return { start, end };
  }
  if (start) {
    return { start, end: endOf(start) };
  }
  // verifier-2 r13 item 3: an end alone must be the end of a one-year
  // fiscal year. 2028-02-28 is not: the year from 2027-03-01 ends
  // 2028-02-29, so 2028-02-29 would fall in no year.
  const derived = startOf(end!);
  if (isoOf(endOf(derived)) !== isoOf(end!)) {
    throw new SetupInputError(
      `No one-year fiscal year ends ${isoOf(end!)}: the year starting ` +
        `${isoOf(derived)} ends ${isoOf(endOf(derived))}. Give that end, ` +
        `or the start.`
    );
  }
  return { start: derived, end: end! };
}

async function moveAsideFailedDb(fyo: Fyo, dbPath: string) {
  try {
    if (fyo.db.isConnected) {
      await fyo.close();
    }
  } catch {
    // ignore: we are already handling a failure
  }

  if (dbPath === ':memory:' || !fs.existsSync(dbPath)) {
    return;
  }

  const failedPath = `${dbPath}.failed-${Date.now()}`;
  fs.renameSync(dbPath, failedPath);
}

async function readCoreInfo(
  fyo: Fyo,
  dbPath: string,
  created: boolean
): Promise<CoreInfo> {
  const companyName = (await fyo.getValue(
    ModelNameEnum.AccountingSettings,
    'companyName'
  )) as string;
  const countryCode = (await fyo.getValue(
    ModelNameEnum.SystemSettings,
    'countryCode'
  )) as string;
  const currency = (await fyo.getValue(
    ModelNameEnum.SystemSettings,
    'currency'
  )) as string;
  const dbVersion = (await fyo.getValue(
    ModelNameEnum.SystemSettings,
    'version'
  )) as string;

  return {
    dbPath,
    created,
    companyName,
    countryCode,
    currency,
    pacioliVersion: packageJson.pacioliVersion,
    appVersion: fyo.store.appVersion,
    dbVersion,
  };
}
