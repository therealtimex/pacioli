/**
 * Pacioli (Spike 08 r3, issue #35): the period lock.
 *
 * The books are closed up to and including a date (`lockDate`). Nothing
 * dated on or before it posts or is cancelled: the core's posting gate
 * (models/posting/gate.ts) refuses it with `PERIOD_LOCKED` before it asks
 * the registered gate, whatever approvals exist.
 *
 * Where the date lives:
 * - `AccountingSettings.lockDate`, the company setting (read-only in forms;
 *   AccountingSettings refuses a change made other than through
 *   `setPeriodLock`);
 * - every change also writes an insert-only `AuditRecord` (source
 *   `periodLock`, kind `SettingChanged`) with who, why and the dates before
 *   and after.
 * The audit log decides: the lock in force is the last audited change (the
 * setting mirrors it), so a date written straight into the setting, without
 * its audit record, does not take effect either way. Only a file with no
 * audited change at all falls back to the setting (fail closed).
 * The last one is the last by name, and the name has a time in it: a new
 * change is always named after the newest, also with the computer's clock
 * behind it, and is read back before it is kept. Older versions named it by
 * the clock alone, so a change of theirs can be stored and not count.
 *
 * Who may change it is the caller's business: the server exposes it on the
 * approver surface only (agent-tools/approverHttp.ts). Moving it forward is
 * an approver action; moving it back (reopening) must say so (`reopen`) and
 * give a reason, and is recorded as its own kind of change. Where the setting
 * says something else than the lock in force (`isUnsure`), the lock in force can
 * be confirmed (`confirm`): the setting then says the same, and nothing else
 * changes.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';

export const PERIOD_LOCK_SOURCE = 'periodLock';

export class PeriodLockError extends ValidationError {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'PeriodLockError';
    this.code = code;
  }
}

export interface PeriodLock {
  /** The lock in force (the last audited change): nothing dated on or before it posts. */
  lockDate: string | null;
  /** The setting as stored. */
  setting: string | null;
  /** The last audited lock date. */
  audited: string | null;
  /** The last change, from the audit log. */
  lastChange: PeriodLockChange | null;
  /**
   * The setting says something else than the change in force: the last change
   * didn't take effect (a clock that went back, in an older version), or the
   * setting was written outside Pacioli. The file can't tell which.
   */
  isUnsure: boolean;
}

export interface PeriodLockChange {
  auditRecord: string;
  /** `confirm`: the date in force was right, and stayed. */
  action: 'lock' | 'reopen' | 'confirm';
  before: string | null;
  after: string | null;
  approverId: string;
  approverKind: string;
  reason: string;
  at: string;
  /** Issue 361: what was changed outside Pacioli and open then. */
  changedOutside?: unknown;
}

const permitted = new WeakSet<Fyo>();

/** True only while setPeriodLock writes the setting (AccountingSettings). */
export function periodLockWritePermitted(fyo: Fyo): boolean {
  return permitted.has(fyo);
}

async function storedSetting(fyo: Fyo): Promise<string | null> {
  const values = await fyo.db.getSingleValues({
    fieldname: 'lockDate',
    parent: ModelNameEnum.AccountingSettings,
  });
  const value = values[0]?.value;
  return value ? calendarDateString(value) : null;
}

function toChange(row: Record<string, unknown>): PeriodLockChange | null {
  try {
    const before = JSON.parse(String(row.before ?? '{}')) as {
      lockDate?: string | null;
    };
    const after = JSON.parse(String(row.after ?? '{}')) as {
      lockDate?: string | null;
    };
    const note = JSON.parse(String(row.note ?? '{}')) as Record<
      string,
      string
    > & {
      changedOutside?: unknown;
    };
    return {
      auditRecord: String(row.name),
      action:
        note.action === 'reopen' || note.action === 'confirm'
          ? note.action
          : 'lock',
      before: before.lockDate ?? null,
      after: after.lockDate ?? null,
      approverId: note.approverId ?? '',
      approverKind: note.approverKind ?? '',
      reason: note.reason ?? '',
      at: note.at ?? String(row.created ?? ''),
      ...(note.changedOutside ? { changedOutside: note.changedOutside } : {}),
    };
  } catch {
    return null;
  }
}

const NAMED = /^periodLock@(\d{4}-\d\d-\d\dT[\d:.]+Z)#/;

/**
 * The time for a new record's name: the computer's, or just after the newest
 * record's if that is later, or the same.
 */
async function timeForName(fyo: Fyo, now: Date): Promise<string> {
  const [newest] = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name'],
    filters: { source: PERIOD_LOCK_SOURCE },
    orderBy: 'name',
    order: 'desc',
    limit: 1,
  })) as { name: string }[];
  const last = Date.parse(NAMED.exec(newest?.name ?? '')?.[1] ?? '');
  const time = last >= now.getTime() ? last + 1 : now.getTime();
  return new Date(time).toISOString();
}

/** Every change of the lock, oldest first. */
export async function periodLockHistory(fyo: Fyo): Promise<PeriodLockChange[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'before', 'after', 'note', 'created'],
    filters: { source: PERIOD_LOCK_SOURCE },
    orderBy: 'name',
    order: 'asc',
  })) as Record<string, unknown>[];
  return rows.map(toChange).filter((c): c is PeriodLockChange => !!c);
}

export async function getPeriodLock(fyo: Fyo): Promise<PeriodLock> {
  const setting = await storedSetting(fyo);
  const history = await periodLockHistory(fyo);
  const lastChange = history.at(-1) ?? null;
  const audited = lastChange?.after ?? null;
  // Spike 08 r3 (verifier R1): the audit log decides. A reopening to no
  // lock is a change like any other; a setting written past the log, earlier
  // or later, counts for nothing once the log has a change.
  const lockDate = lastChange ? audited : setting;
  const isUnsure = !!lastChange && setting !== audited;
  return { lockDate, setting, audited, lastChange, isUnsure };
}

/** Throws PERIOD_LOCKED if `date` (YYYY-MM-DD) is on or before the lock. */
export async function assertPeriodOpen(
  fyo: Fyo,
  date: string | null,
  what: string
): Promise<void> {
  if (!date) {
    return;
  }

  const { lockDate } = await getPeriodLock(fyo);
  if (lockDate && date <= lockDate) {
    throw new PeriodLockError(
      'PERIOD_LOCKED',
      `${what} is dated ${date}, and the books are closed up to ${lockDate}. ` +
        `Nothing dated on or before ${lockDate} can be posted or cancelled; ` +
        `an approver can reopen the period, with a reason.`
    );
  }
}

export interface SetPeriodLockInput {
  /** The new lock date (YYYY-MM-DD), or null for no lock. */
  lockDate: string | null;
  /** Must be true to move the lock back (reopen). */
  reopen?: boolean;
  /**
   * The lock in force is right although the setting says something else:
   * `lockDate` is the one in force, as the approver was shown it.
   */
  confirm?: boolean;
  approverId: string;
  approverKind: string;
  reason: string;
  /** Kept with the change (issue 361). */
  changedOutside?: object | null;
}

export interface SetPeriodLockResult {
  changed: boolean;
  action: 'lock' | 'reopen' | 'confirm' | null;
  before: string | null;
  after: string | null;
  auditRecord: string | null;
}

/**
 * Sets the lock: the setting and an audit record, in one transaction.
 * Moving it back (or removing it) needs `reopen: true` and a reason of at
 * least 10 characters; moving it forward refuses `reopen`. Setting the date
 * it already has changes nothing, unless it is confirmed (`confirm`).
 */
export async function setPeriodLock(
  fyo: Fyo,
  input: SetPeriodLockInput
): Promise<SetPeriodLockResult> {
  const after = input.lockDate ? calendarDateString(input.lockDate) : null;
  if (input.lockDate && !after) {
    throw new PeriodLockError(
      'PERIOD_LOCK_INVALID',
      `lockDate "${input.lockDate}" is not a date (YYYY-MM-DD).`
    );
  }
  if (!input.approverId?.trim() || !input.approverKind?.trim()) {
    throw new PeriodLockError(
      'PERIOD_LOCK_INVALID',
      'Changing the period lock needs the approver (approverId, approverKind).'
    );
  }

  const current = await getPeriodLock(fyo);
  const before = current.lockDate;
  const confirms = input.confirm === true;
  if (confirms && input.reopen)
    throw new PeriodLockError(
      'PERIOD_LOCK_INVALID',
      'confirm keeps the lock as it is, and reopen moves it back: send one of them.'
    );
  if (confirms && (before !== after || !current.isUnsure))
    throw new PeriodLockError(
      'PERIOD_CONFIRM_REFUSED',
      `${
        before === after
          ? 'There is nothing to confirm: the setting says the same as what is in force.'
          : 'What you confirm is not in force.'
      } The books are ${
        before ? `closed up to ${before}` : 'not closed'
      }. Nothing was saved. Read the period lock again.`
    );
  if (before === after && !confirms) {
    return { changed: false, action: null, before, after, auditRecord: null };
  }

  const backward = before !== null && (after === null || after < before);
  const reason = input.reason?.trim() ?? '';
  if (backward) {
    if (!input.reopen) {
      throw new PeriodLockError(
        'PERIOD_REOPEN_NOT_CONFIRMED',
        `The books are closed up to ${before}; ${
          after ? `moving the lock back to ${after}` : 'removing the lock'
        } reopens a closed period. Say so (reopen: true) and give the reason.`
      );
    }
    if (reason.length < 10) {
      throw new PeriodLockError(
        'PERIOD_REOPEN_REASON_REQUIRED',
        'Reopening a closed period needs a reason (at least 10 characters).'
      );
    }
  } else {
    if (input.reopen) {
      throw new PeriodLockError(
        'PERIOD_LOCK_INVALID',
        `reopen applies only to moving the lock back; ${String(
          after
        )} is after ${before ?? 'no lock'}.`
      );
    }
    if (!reason) {
      throw new PeriodLockError(
        'PERIOD_LOCK_INVALID',
        `${
          confirms ? 'Confirming the lock' : 'Closing a period'
        } needs a reason.`
      );
    }
  }

  const action = confirms ? 'confirm' : backward ? 'reopen' : 'lock';
  // The computer's time, as it is: what the page shows.
  const now = new Date();
  let name = '';
  const change = async () => {
    const run = `periodLock@${await timeForName(fyo, now)}`;
    name = `${run}#${action}`;
    permitted.add(fyo);
    try {
      const settings = await fyo.doc.getDoc(
        ModelNameEnum.AccountingSettings,
        ModelNameEnum.AccountingSettings,
        { skipDocumentCache: true }
      );
      await settings.setAndSync('lockDate', after);
      // A single's null is not written by sync: clear the stored value, so
      // the setting mirrors a reopening to no lock (verifier R1).
      if (after === null) {
        const rows = (await fyo.db.getAllRaw('SingleValue', {
          fields: ['name'],
          filters: {
            parent: ModelNameEnum.AccountingSettings,
            fieldname: 'lockDate',
          },
        })) as { name: string }[];
        for (const row of rows) {
          await fyo.db.update('SingleValue', { name: row.name, value: '' });
        }
      }
    } finally {
      permitted.delete(fyo);
    }
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name,
        run,
        source: PERIOD_LOCK_SOURCE,
        kind: 'SettingChanged',
        targetType: ModelNameEnum.AccountingSettings,
        targetName: 'lockDate',
        before: JSON.stringify({ lockDate: before }),
        after: JSON.stringify({ lockDate: after }),
        note: JSON.stringify({
          action,
          approverId: input.approverId.trim(),
          approverKind: input.approverKind.trim(),
          reason,
          at: now.toISOString(),
          // What the setting said, which this puts right.
          ...(confirms ? { setting: current.setting } : {}),
          ...(input.changedOutside
            ? { changedOutside: input.changedOutside }
            : {}),
        }),
      })
      .sync();
    // Never "done" for a change that isn't in force: read it back.
    const kept = await getPeriodLock(fyo);
    if (kept.lockDate !== after || kept.lastChange?.auditRecord !== name)
      throw new PeriodLockError(
        'PERIOD_LOCK_NOT_KEPT',
        `The change didn't take effect, so nothing was saved. The books are ${
          before ? `still closed up to ${before}` : 'still not closed'
        }.`
      );
  };
  await withDbTransaction(fyo, change);
  // The cached singleton (fyo.singles) holds the setting too.
  await fyo.singles.AccountingSettings?.load();
  return { changed: true, action, before, after, auditRecord: name };
}
