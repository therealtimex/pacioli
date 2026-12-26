/**
 * Issue 361: the owner turns the record of ledger and stock rows on or off,
 * or starts it again after a change that is explained. Nobody else, and no
 * agent tool. Each act is a link in the record, a mark in the settings
 * (another program that ends the record leaves the mark as it was) and an
 * entry in the approver log, in one transaction.
 *
 * What the note beside the file found (ledgerEnd.ts) is accepted with the
 * record, or by itself: also where the record is off or was never on.
 */
import type { OwnerAct } from 'backend/database/ledgerRecord';
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  ActTold,
  booksCheck,
  booksCheckPage,
  booksState,
  compareBooks,
  Found,
  keep,
  LEDGER_RECORD,
} from './booksCheck';
import type { CopyAct } from './companyCopy';
import { AgentToolError, validationError } from './errors';
import { acceptEnd, endOf, noteEnd } from './ledgerEnd';
import { LEDGER_NEED, needVersion } from './needVersion';
import { recordApproverAction } from './selfApproval';
import type { BooksCheckPage, EndFinding } from './viewTypes';

const conflict = (message: string, reason: string) =>
  new AgentToolError('CONFLICT', `${message} Nothing was changed.`, { reason });

async function act(
  fyo: Fyo,
  what: OwnerAct,
  by: CopyAct,
  action: string,
  { inFile: open, ends }: { inFile: Found | null; ends: EndFinding[] }
): Promise<BooksCheckPage> {
  const end = what === 'off' ? null : endOf(fyo)?.last;
  const told: ActTold = {
    reason: by.reason,
    by: by.approverId,
    byKind: by.approverKind,
    open,
    ...(ends.length ? { ends } : {}),
    ...(end ? { end: { link: end.link, hash: end.hash } } : {}),
  };
  await fyo.db.beforeLedgerAct();
  await withDbTransaction(fyo, async () => {
    // An older Pacioli would post without it, and turn a sound file into one
    // with findings.
    await needVersion(fyo, LEDGER_NEED);
    const mark = await fyo.db.ledgerAct(what, JSON.stringify(told));
    await fyo.db.update(ModelNameEnum.SystemSettings, {
      [LEDGER_RECORD]: mark,
    });
    await recordApproverAction(fyo, {
      action,
      ...by,
      detail: {
        documents: open?.count ?? 0,
        other: open?.other ?? [],
        ...(ends.length ? { ends } : {}),
      },
    });
    await fyo.singles.SystemSettings?.set(LEDGER_RECORD, mark);
  });
  // Turned off, what is open of its end stays open.
  if (what === 'off') await noteEnd(fyo, { now: true });
  else await acceptEnd(fyo);
  return booksCheckPage(fyo);
}

/** What is open is accepted only as the owner was shown it. */
function onlyAsSeen(seen: unknown, now: string) {
  if (seen !== now)
    throw conflict(
      'Something else was found since you looked. Read the list again first.',
      'FOUND_MORE'
    );
}

/**
 * In the write queue, as all of them. What was open when it was turned off is
 * accepted by this: then `seen` is asked as for starting again.
 */
export async function turnLedgerRecordOn(
  fyo: Fyo,
  seen: unknown,
  by: CopyAct
): Promise<BooksCheckPage> {
  await noteEnd(fyo, { now: true });
  const { view, open, ...found } = await booksState(fyo);
  if (view.state === 'on')
    throw conflict('The record is on already.', 'ALREADY_ON');
  if (open) onlyAsSeen(seen, view.seen);
  return act(fyo, open ? 'again' : 'start', by, 'ledger_record_on', found);
}

export async function turnLedgerRecordOff(
  fyo: Fyo,
  by: CopyAct
): Promise<BooksCheckPage> {
  if ((await booksCheck(fyo)).state !== 'on')
    throw conflict('The record is off.', 'ALREADY_OFF');
  // The last time that a change made until now can be found.
  await noteEnd(fyo, { now: true });
  await keep(fyo, (await compareBooks(fyo, false)).found);
  return act(fyo, 'off', by, 'ledger_record_off', await booksState(fyo));
}

/** `seen`: what the owner was shown, and accepts as it is. */
export async function startLedgerRecordAgain(
  fyo: Fyo,
  seen: unknown,
  by: CopyAct
): Promise<BooksCheckPage> {
  if (typeof seen !== 'string' || !seen)
    throw validationError([
      { field: 'seen', message: 'what GET /api/books-check gave as seen' },
    ]);
  if ((await booksCheck(fyo)).state !== 'on')
    throw conflict('The record is off.', 'ALREADY_OFF');
  // Compared again: a row changed since the last check isn't accepted unseen.
  await noteEnd(fyo, { now: true });
  await keep(fyo, (await compareBooks(fyo, false)).found);
  const { view, open, ...found } = await booksState(fyo);
  if (!open)
    throw conflict('Nothing was found, so nothing is to be accepted.', 'CLEAN');
  onlyAsSeen(seen, view.seen);
  return act(fyo, 'again', by, 'ledger_record_again', found);
}

/**
 * That this company file isn't the one Pacioli wrote last, accepted as it is.
 * In every state of the record, which it leaves alone. What else was found
 * stays open.
 */
export async function acceptLedgerEnd(
  fyo: Fyo,
  seen: unknown,
  by: CopyAct
): Promise<BooksCheckPage> {
  await noteEnd(fyo, { now: true });
  const { view, ends } = await booksState(fyo);
  if (!ends.length)
    throw conflict('Nothing was found, so nothing is to be accepted.', 'CLEAN');
  onlyAsSeen(seen, view.seen);
  await withDbTransaction(fyo, () =>
    recordApproverAction(fyo, {
      action: 'ledger_end_accepted',
      ...by,
      detail: { ends },
    })
  );
  await acceptEnd(fyo);
  return booksCheckPage(fyo);
}
