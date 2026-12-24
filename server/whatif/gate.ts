/**
 * Issue 234, round 2 (RFC research/advisory/10 §4 I1, I2, I4; plan
 * team/task/tz1/234/PLAN-234-r2.md B): the posting gate of a what-if copy.
 *
 * Registered only by `openWhatIfFyo` (./open.ts) on a Fyo of its own, never
 * on a books Fyo: a books Fyo has the approvals gate from the moment it is
 * made, and a gate can't be replaced. It allows a journal entry's posting or
 * cancel in a copy, with no approval (nothing in a copy is the company's),
 * and refuses, in this order:
 * 1. outside a transaction (WHATIF_NO_TRANSACTION): the trace is written
 *    here, before the posting, so the two commit together or not at all;
 * 2. outside a copy call (WHATIF_NO_CALL): only post_whatif_entry and
 *    cancel_whatif_entry post in a copy;
 * 3. no marker, or not exactly one row (WHATIF_MARKER_MISSING);
 * 4. a books file's name (WHATIF_NOT_A_COPY);
 * 5. the file isn't where its marker says (WHATIF_PATH_MOVED), or isn't at
 *    `<company>/whatif/<copyId>(.new)?/whatif.db`;
 * 6. anything but a journal entry (WHATIF_SCHEMA_REFUSED);
 * 7. a posting derived from another (WHATIF_DERIVED_REFUSED).
 * Issue 359: approval rules aren't judged in a copy, as nothing in it is
 * approved.
 * The core's own checks run first and still refuse in a copy: a closed
 * period, a partnership's closed year, a disabled account.
 *
 * Then it writes the trace, an AuditRecord of kind WhatIfPosted, under the
 * trace permit (models/whatif/trace.ts), and allows `whatif:<copyId>:<seq>`.
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import { inDbTransaction } from 'models/dbTransaction';
import type {
  PostingDecision,
  PostingGate,
  PostingRequest,
} from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import {
  currentWhatIfCall,
  openTracePermit,
  WHATIF_GATE_ID,
  WHATIF_TRACE_KIND,
} from 'models/whatif/trace';
import path from 'path';

const COPY_FILE = 'whatif.db';
const WHATIF_FOLDER = 'whatif';
const BOOKS_FILE = 'pacioli.books.db';

/** A trace's name: its copy and its place in the copy's postings. */
export function traceName(copyId: string, seq: number): string {
  return `whatif:${copyId}:${String(seq).padStart(6, '0')}`;
}

const no = (code: string, message: string): PostingDecision => ({
  allow: false,
  code,
  message: `${message} Nothing was posted.`,
});

async function check(
  request: PostingRequest,
  fyo: Fyo
): Promise<PostingDecision> {
  const label = `${request.schemaName} ${request.name}`;
  if (!inDbTransaction(fyo))
    return no(
      'WHATIF_NO_TRANSACTION',
      `${label}: a posting in a what-if copy is made inside a transaction, with its trace.`
    );
  const call = currentWhatIfCall(fyo);
  if (!call)
    return no(
      'WHATIF_NO_CALL',
      `${label}: a what-if copy posts only through post_whatif_entry and cancel_whatif_entry.`
    );
  const rows = await fyo.db.readWhatIfMarker();
  if (rows.length !== 1)
    return no(
      'WHATIF_MARKER_MISSING',
      `${label}: this file holds no what-if copy marker, so it is not a copy.`
    );
  const marker = rows[0] as { copyId: string; path: string };
  const dbPath = fyo.db.dbPath;
  const real = dbPath && fs.existsSync(dbPath) ? fs.realpathSync(dbPath) : '';
  const folder = path.basename(path.dirname(real));
  if (
    path.basename(real) === BOOKS_FILE ||
    path.basename(dbPath ?? '') === BOOKS_FILE
  )
    return no('WHATIF_NOT_A_COPY', `${label}: this is a books file.`);
  if (
    !real ||
    real !== marker.path ||
    path.basename(real) !== COPY_FILE ||
    (folder !== marker.copyId && folder !== `${marker.copyId}.new`) ||
    path.basename(path.dirname(path.dirname(real))) !== WHATIF_FOLDER
  )
    return no(
      'WHATIF_PATH_MOVED',
      `${label}: this copy file is not where its marker says (${marker.path}), so it posts nothing; refresh_whatif makes it again.`
    );
  if (request.schemaName !== ModelNameEnum.JournalEntry)
    return no(
      'WHATIF_SCHEMA_REFUSED',
      `${label}: a what-if copy posts journal entries only.`
    );
  if (request.derivedFrom)
    return no(
      'WHATIF_DERIVED_REFUSED',
      `${label}: a what-if copy posts nothing on another document's behalf.`
    );

  const seq =
    (await fyo.db.count(ModelNameEnum.AuditRecord, {
      filters: { kind: WHATIF_TRACE_KIND },
    })) + 1;
  const name = traceName(marker.copyId, seq);
  await openTracePermit(fyo, { copyId: marker.copyId, path: real }, () =>
    fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name,
        run: `whatif:${marker.copyId}`,
        source: 'whatif',
        kind: WHATIF_TRACE_KIND,
        referenceType: request.schemaName,
        referenceName: request.name,
        targetType: 'WhatIfCopy',
        targetName: marker.copyId,
        before: JSON.stringify(null),
        after: JSON.stringify({
          action: request.action === 'cancel' ? 'cancel' : call.action,
          input: call.input,
          callKey: call.callKey,
          seq,
        }),
        note: `simulated, by ${call.agentId}: ${call.reason}`,
      })
      .sync()
  );
  return { allow: true, ref: `whatif:${marker.copyId}:${seq}` };
}

export const whatIfGate: PostingGate = {
  id: WHATIF_GATE_ID,
  check,
  // Issue 359: nothing in a copy is approved, so no approval rule asks for it.
  signOffAsked: () => Promise.resolve(false),
};
