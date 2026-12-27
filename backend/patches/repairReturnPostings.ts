/**
 * Pacioli (Spike 03 / WP1.2, approved by the Human): repair return postings
 * made with the old sign convention, when a company file is opened.
 *
 * What is repaired, and how, is decided in models/posting/returnRepair.ts
 * from the fixed models' own `getPosting()`. This patch:
 *
 * 1. returns at once for a file that is not a set-up company, or that has no
 *    return with a negative ledger amount and no approval setting to record;
 * 2. plans the repair with the planner that models/posting/returnRepair.ts
 *    registers when the models load (a private, read-only `Fyo` on this
 *    connection). The backend does not import the models: the Electron main
 *    process bundles the backend without them. Where no planner is
 *    registered (Electron main) and the file has returns to repair, the file
 *    is refused with a message saying to open it once with the Pacioli
 *    server;
 * 3. refuses to run, and refuses to open the file, if the plan changes data
 *    and `DatabaseManager` did not take its backup before the patches ran.
 *    That backup is named by day and a later open the same day overwrites
 *    it, so the repair copies it to
 *    `backups/<file>_before-return-repair_<open time>.books.db` (never
 *    overwritten; refused if the name exists) and its audit records name
 *    the copy;
 * 4. writes the plan, the approval setting and an `AuditRecord` for every
 *    changed row (before and after) in one SQLite transaction;
 * 5. checks, inside that transaction, that every repaired document balances,
 *    holds no negative amount, and that the company's total debits equal its
 *    total credits. If a check fails, the transaction is rolled back and the
 *    file is not opened, with a message that says why.
 *
 * It is registered with `refuseOpenOnFailure`, so a failure propagates out of
 * `connectToDatabase` and nothing is recorded in PatchRun: the next open tries
 * again. A second open does not run it (PatchRun), and running it again finds
 * nothing to repair.
 *
 * Posting approval: the repair is not a submit and does not pass the posting
 * gate (models/posting/gate.ts). It is the Human-approved migration with its
 * own backup, audit record and checks (lead decision 5,
 * team/lead/handoffs/s03-gate-decisions.md).
 *
 * The same patch turns posting approval on for existing files: migrate stores
 * the schema default (on) when the file has no value; a stored "off" is set
 * on here. Either way an AuditRecord notes it.
 */
import fs from 'fs-extra';
import path from 'path';
import type { Knex } from 'knex';
import {
  isEmptyPlan,
  LedgerChange,
  LedgerRow,
  RETURN_REPAIR_SCHEMAS,
  ReturnRepairPlan,
} from '../../models/posting/returnRepairTypes';
import { ModelNameEnum } from '../../models/types';
import { getMoneyMaker, Money, MoneyMaker } from 'pesa';
import type { DatabaseManager } from '../database/manager';
import { getDefaultMetaFieldValueMap } from '../helpers';

export const PATCH_NAME = 'repairReturnPostings';
const SETTING = 'requirePostingApproval';
const ALE = ModelNameEnum.AccountingLedgerEntry;

type SettingNote = {
  before: string | null;
  after: string;
  write: 'insert' | 'update' | null;
  note: string;
};

/** Plans the repair on an open connection (models/posting/returnRepair.ts). */
export type ReturnRepairPlanner = (
  dm: DatabaseManager
) => Promise<ReturnRepairPlan>;

let planner: ReturnRepairPlanner | null = null;

/** Registers the planner; `null` (tests) stands for a process without one. */
export function registerReturnRepairPlanner(fn: ReturnRepairPlanner | null) {
  planner = fn;
}

export class ReturnRepairError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReturnRepairError';
  }
}

async function execute(dm: DatabaseManager) {
  const knex = dm.db!.knex!;
  const dbPath = dm.db!.dbPath;

  if (!(await isSetUpCompany(knex))) {
    return;
  }

  const setting = await getSettingNote(knex, dm.openedAt);
  const hasLegacyRows = await hasNegativeReturnRows(knex);
  if (!hasLegacyRows && !setting) {
    return;
  }

  if (hasLegacyRows && !planner) {
    throw new ReturnRepairError(
      `Pacioli did not open ${dbPath}: it holds credit or debit notes posted ` +
        `with the old sign convention, which this process cannot repair. ` +
        `Open the file once with the Pacioli server (yarn server) to repair ` +
        `it. The file was not changed.`
    );
  }

  const plan = hasLegacyRows ? await planner!(dm) : emptyPlan();
  const money = await getMoney(knex);
  const changesData =
    !!plan.ledger.length || !!plan.outstanding.length || !!setting?.write;

  if (changesData && !hasBackup(dm)) {
    throw new ReturnRepairError(
      `Pacioli did not open ${dbPath}: it holds credit or debit notes posted ` +
        `with the old sign convention, and the backup that must be taken ` +
        `before they are repaired was not made. The file was not changed.`
    );
  }

  if (isEmptyPlan(plan) && !setting) {
    return;
  }

  const openedAt = dm.openedAt ?? new Date().toISOString();
  const run = `${PATCH_NAME}@${openedAt}`;
  const backupPath = changesData
    ? keepBackup(dm.backupPath!, dbPath, openedAt)
    : null;
  try {
    await dm.db!.asOne(async (trx) => {
      const before = await companyTotals(trx, money);
      await writePlan(trx, plan);
      await writeSetting(trx, setting);
      await writeAudit(trx, money, run, backupPath, plan, setting);
      await check(trx, money, plan, before);
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ReturnRepairError(
      `Pacioli did not open ${dbPath}: the repair of credit and debit note ` +
        `postings failed (${detail}). Every change was rolled back; the file ` +
        `is as it was.` +
        (backupPath ? ` A backup is at ${backupPath}.` : '')
    );
  }
}

/**
 * The open's own backup is named by file, version and day
 * (`DatabaseManager.#getBackupFilePath`), so the next open on the same day
 * overwrites it with the repaired file. The repair keeps a copy under a name
 * no later open reuses, and its audit records name that copy.
 */
function keepBackup(source: string, dbPath: string, openedAt: string) {
  let fileName = path.basename(dbPath);
  for (const ext of ['.db', '.books']) {
    if (fileName.endsWith(ext)) {
      fileName = fileName.slice(0, -ext.length);
    }
  }

  const stamp = openedAt.replace(/[:.]/g, '-');
  const target = path.join(
    path.dirname(source),
    `${fileName || 'books'}_before-return-repair_${stamp}.books.db`
  );

  try {
    fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(target, 0o600); // owner only, like the company file
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ReturnRepairError(
      `Pacioli did not open ${dbPath}: it holds credit or debit notes posted ` +
        `with the old sign convention, and the backup kept for their repair ` +
        `could not be written to ${target} (${detail}). The file was not ` +
        `changed.`
    );
  }

  return target;
}

async function isSetUpCompany(knex: Knex) {
  const row = (await knex('SingleValue')
    .where({
      parent: ModelNameEnum.AccountingSettings,
      fieldname: 'setupComplete',
    })
    .first()) as { value?: unknown } | undefined;
  return isTruthy(row?.value);
}

function isTruthy(value: unknown) {
  return !!value && value !== '0' && value !== '0.0' && Number(value) !== 0;
}

async function hasNegativeReturnRows(knex: Knex) {
  const row = (await knex(ALE)
    .whereIn('referenceType', RETURN_REPAIR_SCHEMAS as string[])
    .andWhere((q) =>
      q
        .whereRaw('CAST(debit AS REAL) < 0')
        .orWhereRaw('CAST(credit AS REAL) < 0')
    )
    .count({ n: '*' })
    .first()) as { n: number } | undefined;
  return Number(row?.n ?? 0) > 0;
}

/**
 * The approval setting of an existing file. Migrate stores the schema default
 * (on) when the file has none; that is recognised by a row created during
 * this open.
 */
async function getSettingNote(
  knex: Knex,
  openedAt: string | undefined
): Promise<SettingNote | null> {
  const row = (await knex('SingleValue')
    .where({ parent: ModelNameEnum.AccountingSettings, fieldname: SETTING })
    .first()) as { value?: unknown; created?: string } | undefined;

  if (!row) {
    return {
      before: null,
      after: '1',
      write: 'insert',
      note: 'The file had no posting-approval setting; Pacioli turned it on.',
    };
  }

  if (!isTruthy(row.value)) {
    return {
      before: String(row.value),
      after: '1',
      write: 'update',
      note: 'Posting approval was off in the file; Pacioli turned it on.',
    };
  }

  if (await hasNotedSetting(knex)) {
    return null;
  }

  if (openedAt && row.created && row.created >= openedAt) {
    return {
      before: null,
      after: String(row.value),
      write: null,
      note:
        'The file had no posting-approval setting; opening it in Pacioli ' +
        'stored the default, on.',
    };
  }

  return null;
}

async function hasNotedSetting(knex: Knex) {
  if (!(await knex.schema.hasTable(ModelNameEnum.AuditRecord))) {
    return false;
  }

  const row = (await knex(ModelNameEnum.AuditRecord)
    .where({ source: PATCH_NAME, kind: 'SettingChanged' })
    .first()) as unknown;
  return !!row;
}

function hasBackup(dm: DatabaseManager) {
  if (!dm.backupPath) {
    return false;
  }

  try {
    return fs.statSync(dm.backupPath).size > 0;
  } catch {
    return false;
  }
}

function emptyPlan(): ReturnRepairPlan {
  return {
    repaired: [],
    totals: [],
    ledger: [],
    outstanding: [],
    notRepaired: [],
  };
}

/** Money at the file's internal precision, as fyo.pesa. */
async function getMoney(knex: Knex): Promise<MoneyMaker> {
  const row = (await knex('SingleValue')
    .where({
      parent: ModelNameEnum.SystemSettings,
      fieldname: 'internalPrecision',
    })
    .first()) as { value?: unknown } | undefined;
  const precision = Number(row?.value ?? 11) || 11;
  return getMoneyMaker({ currency: 'XXX', precision, display: 2 });
}

async function writePlan(trx: Knex, plan: ReturnRepairPlan) {
  const removed: LedgerRow[] = [];
  for (const change of plan.ledger) {
    if (change.kind === 'LedgerEntryRemoved') {
      removed.push(change.before);
    }
  }

  // Reversal rows first: they link to the row they revert.
  removed.sort((a, b) => Number(!!b.reverts) - Number(!!a.reverts));
  for (const row of removed) {
    await trx(ALE).where({ name: row.name }).delete();
  }

  for (const change of plan.ledger) {
    if (change.kind === 'LedgerEntryChanged') {
      await trx(ALE)
        .where({ name: change.before.name })
        .update({ debit: change.after.debit, credit: change.after.credit });
    }

    if (change.kind === 'LedgerEntryAdded') {
      await trx(ALE).insert({
        ...getDefaultMetaFieldValueMap(),
        ...change.after,
      });
    }
  }

  for (const change of plan.totals) {
    await trx(change.schemaName)
      .where({ name: change.name })
      .update(change.after);
  }

  for (const change of plan.outstanding) {
    await trx(change.schemaName)
      .where({ name: change.name })
      .update({ outstandingAmount: change.after });
  }
}

async function writeSetting(trx: Knex, setting: SettingNote | null) {
  const key = { parent: ModelNameEnum.AccountingSettings, fieldname: SETTING };
  if (setting?.write === 'update') {
    await trx('SingleValue').where(key).update({ value: setting.after });
  }

  if (setting?.write === 'insert') {
    await trx('SingleValue').insert({
      ...getDefaultMetaFieldValueMap(),
      ...key,
      name: `${PATCH_NAME}-${SETTING}`,
      value: setting.after,
    });
  }
}

async function writeAudit(
  trx: Knex,
  money: MoneyMaker,
  run: string,
  backupPath: string | null,
  plan: ReturnRepairPlan,
  setting: SettingNote | null
) {
  let seq = 0;
  const insert = async (record: Record<string, unknown>) => {
    await trx(ModelNameEnum.AuditRecord).insert({
      ...getDefaultMetaFieldValueMap(),
      name: `${run}#${String(++seq).padStart(5, '0')}`,
      run,
      source: PATCH_NAME,
      backupPath,
      ...record,
    });
  };
  const json = (value: unknown) =>
    value === undefined ? null : JSON.stringify(value);

  for (const change of plan.ledger) {
    const row = ledgerRowOf(change);
    await insert({
      kind: change.kind,
      referenceType: change.referenceType,
      referenceName: change.referenceName,
      targetType: ALE,
      targetName: row.name,
      before: json('before' in change ? change.before : undefined),
      after: json('after' in change ? change.after : undefined),
    });
  }

  for (const change of plan.totals) {
    await insert({
      kind: 'NoteTotal',
      referenceType: change.schemaName,
      referenceName: change.name,
      targetType: change.schemaName,
      targetName: change.name,
      before: json(change.before),
      after: json(change.after),
      note:
        'Frappe Books had worked out its total wrongly. It is now its goods ' +
        'and taxes less its discount.',
    });
  }

  for (const change of plan.outstanding) {
    await insert({
      kind: 'OutstandingChanged',
      referenceType: change.schemaName,
      referenceName: change.name,
      targetType: change.schemaName,
      targetName: change.name,
      before: json({ outstandingAmount: change.before }),
      after: json({ outstandingAmount: change.after }),
    });
  }

  // A repaired document that still posts to Round Off carries a residue
  // (e.g. a legacy note whose stored discounts the fixed formulas would not
  // give, finding 6): a person should look at that party.
  const withResidue: string[] = [];
  const roundOff = await getRoundOffAccount(trx);
  for (const doc of roundOff ? plan.repaired : []) {
    const rows = (await trx(ALE)
      .where({
        referenceType: doc.schemaName,
        referenceName: doc.name,
        account: roundOff,
        reverted: false,
      })
      .select('debit', 'credit')) as { debit: string; credit: string }[];
    const net = rows.reduce(
      (a, r) => a.add(money(r.debit ?? 0)).sub(money(r.credit ?? 0)),
      money(0)
    );
    if (net.isZero()) {
      continue;
    }

    withResidue.push(`${doc.schemaName} ${doc.name}`);
    await insert({
      kind: 'RepairedWithResidue',
      referenceType: doc.schemaName,
      referenceName: doc.name,
      targetType: ALE,
      after: json({ account: roundOff, net: net.round() }),
      note:
        `Repaired, but its posting still puts ${net.abs().round()} on ` +
        `${String(roundOff)}: its stored totals differ from what the current ` +
        `formulas give. Check the party's balance.`,
    });
  }

  for (const doc of plan.notRepaired) {
    await insert({
      kind: 'DocumentNotRepaired',
      referenceType: doc.schemaName,
      referenceName: doc.name,
      note: doc.reason,
    });
  }

  if (setting) {
    await insert({
      kind: 'SettingChanged',
      referenceType: ModelNameEnum.AccountingSettings,
      targetType: 'SingleValue',
      targetName: `${ModelNameEnum.AccountingSettings}.${SETTING}`,
      before: json({ [SETTING]: setting.before }),
      after: json({ [SETTING]: setting.after }),
      note: setting.note,
    });
  }

  const totals = await companyTotals(trx, money);
  await insert({
    kind: 'RunCompleted',
    note: json({
      repaired: plan.repaired.map((d) => `${d.schemaName} ${d.name}`),
      totalChanges: plan.totals.length,
      ledgerChanges: plan.ledger.length,
      outstandingChanges: plan.outstanding.length,
      notRepaired: plan.notRepaired.length,
      repairedWithResidue: withResidue,
      companyDebit: totals.debit,
      companyCredit: totals.credit,
    }),
  });
}

async function getRoundOffAccount(trx: Knex) {
  const row = (await trx('SingleValue')
    .where({
      parent: ModelNameEnum.AccountingSettings,
      fieldname: 'roundOffAccount',
    })
    .first()) as { value?: string } | undefined;
  return row?.value || null;
}

function ledgerRowOf(change: LedgerChange) {
  return change.kind === 'LedgerEntryRemoved' ? change.before : change.after;
}

type Totals = { debit: string; credit: string };

async function sumRows(
  money: MoneyMaker,
  query: Knex.QueryBuilder
): Promise<{ debit: Money; credit: Money; negative: boolean }> {
  const rows = (await query.select('debit', 'credit')) as {
    debit: string;
    credit: string;
  }[];
  let debit = money(0);
  let credit = money(0);
  let negative = false;
  for (const row of rows) {
    const d = money(row.debit ?? 0);
    const c = money(row.credit ?? 0);
    negative ||= d.isNegative() || c.isNegative();
    debit = debit.add(d);
    credit = credit.add(c);
  }

  return { debit, credit, negative };
}

async function companyTotals(trx: Knex, money: MoneyMaker): Promise<Totals> {
  const { debit, credit } = await sumRows(money, trx(ALE));
  return { debit: debit.round(), credit: credit.round() };
}

async function check(
  trx: Knex,
  money: MoneyMaker,
  plan: ReturnRepairPlan,
  before: Totals
) {
  for (const doc of plan.repaired) {
    const where = { referenceType: doc.schemaName, referenceName: doc.name };
    const all = await sumRows(money, trx(ALE).where(where));
    const live = await sumRows(
      money,
      trx(ALE).where({ ...where, reverted: false })
    );
    const label = `${doc.schemaName} ${doc.name}`;

    if (!all.debit.eq(all.credit) || !live.debit.eq(live.credit)) {
      throw new ReturnRepairError(
        `${label} does not balance after the repair: debits ` +
          `${live.debit.round()}, credits ${live.credit.round()}`
      );
    }

    if (all.negative) {
      throw new ReturnRepairError(
        `${label} still holds a negative amount after the repair`
      );
    }
  }

  // Issue 413: a note's new total is what its rows give the party.
  for (const { schemaName, name, account, after } of plan.totals) {
    const rows = await sumRows(
      money,
      trx(ALE).where({
        referenceType: schemaName,
        referenceName: name,
        account,
        reverted: false,
      })
    );
    const given = rows.debit.sub(rows.credit).abs();
    if (given.sub(money(after.baseGrandTotal).abs()).abs().gte(0.01)) {
      throw new ReturnRepairError(
        `${schemaName} ${name} has a total of ${money(after.baseGrandTotal)
          .abs()
          .round()} after the repair, but its rows give ${given.round()}`
      );
    }
  }

  const after = await sumRows(money, trx(ALE));
  if (!after.debit.eq(after.credit)) {
    const wasUnbalanced = before.debit !== before.credit;
    throw new ReturnRepairError(
      `the company's total debits (${after.debit.round()}) do not equal its ` +
        `total credits (${after.credit.round()})` +
        (wasUnbalanced ? '; they did not before the repair either' : '')
    );
  }
}

export default { execute, refuseOpenOnFailure: true };
