/**
 * Issue 234 (round 1): the typed door to local-app/whatifCheck.js, the one
 * check that a file is a what-if copy (or carries a copy's traces). The
 * launcher's backup runs the same file before any TypeScript is loaded, so
 * there is one copy of the rule.
 *
 * `refuseWhatIfFile` runs before a company file is connected (server/core.ts
 * openCompany): connecting migrates the file and may back it up, so a later
 * check would already have written to the copy and put it in backups/.
 */

import type BetterSqlite3 from 'better-sqlite3';

export type WhatIfReason = 'whatif_copy' | 'whatif_traces';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const shared = require('../../local-app/whatifCheck') as {
  WHATIF_MARKER_TABLE: string;
  WHATIF_TRACE_KIND: string;
  whatIfReason: (Database: unknown, file: string) => WhatIfReason | null;
  whatIfEvidence: (Database: unknown, file: string) => WhatIfEvidence | null;
};

/** What the check found (local-app/whatifCheck.js whatIfEvidence). */
export type WhatIfEvidence =
  | {
      reason: 'whatif_copy';
      copyId: string | null;
      companyId: string | null;
      copyName: string | null;
      createdAt: string | null;
    }
  | {
      reason: 'whatif_traces';
      record: string;
      copyId: string | null;
      createdAt: string | null;
    };

export const WHATIF_MARKER_TABLE = shared.WHATIF_MARKER_TABLE;
export const WHATIF_TRACE_KIND = shared.WHATIF_TRACE_KIND;

/** better-sqlite3, loaded when first needed (never in the browser build). */
export function sqlite(): typeof BetterSqlite3 {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('better-sqlite3') as typeof BetterSqlite3;
}

/** Why `file` must never open as books, or null. */
export function whatIfReasonOf(file: string): WhatIfReason | null {
  return shared.whatIfReason(sqlite(), file);
}

/** What was found, or null (reads only). */
export function whatIfEvidenceOf(file: string): WhatIfEvidence | null {
  return shared.whatIfEvidence(sqlite(), file);
}

const quoted = (v: string | null) => (v ? `"${v}"` : 'unnamed');

/** The way out, in words (RFC 10 §4 I3, §8 C7). */
export function whatIfWayOut(evidence: WhatIfEvidence): string {
  const of = evidence.reason === 'whatif_copy' && evidence.companyId;
  return of
    ? `This is a what-if copy of company ${quoted(
        evidence.companyId
      )}, not books: open that company's own file (PACIOLI_DB, or its folder's pacioli.books.db). To get books back at this path, restore one from backups/.`
    : `This is a what-if copy, not books: put the company's own file back at this path, or restore one from backups/.`;
}

/** The evidence, in words. */
function found(evidence: WhatIfEvidence): string {
  return evidence.reason === 'whatif_copy'
    ? `it holds the what-if marker (copy ${quoted(
        evidence.copyId
      )} of company ${quoted(evidence.companyId)}${
        evidence.createdAt ? `, made ${evidence.createdAt}` : ''
      })`
    : `it holds AuditRecord ${quoted(evidence.record)} of kind WhatIfPosted${
        evidence.copyId ? ` (copy ${quoted(evidence.copyId)})` : ''
      }${
        evidence.createdAt ? `, ${evidence.createdAt}` : ''
      }, which only a what-if copy's postings write: a copy whose marker was removed`;
}

/**
 * Lead (LEAD-234-r1-S2.md, RFC 10 §8 C7): a refusal never just stops. It
 * names the file, the reason, the evidence and the way out.
 */
export class WhatIfFileError extends Error {
  readonly code = 'WHATIF_FILE_NOT_BOOKS';
  /** For the company list and the routes. */
  readonly shownAs = 'whatif_copy' as const;
  readonly reason: WhatIfReason;
  readonly wayOut: string;
  constructor(readonly file: string, readonly evidence: WhatIfEvidence) {
    const wayOut = whatIfWayOut(evidence);
    super(
      `${file} is not a company's books (WHATIF_FILE_NOT_BOOKS, reason ${
        evidence.reason
      }): ${found(evidence)}. ${wayOut}`
    );
    this.name = 'WhatIfFileError';
    this.reason = evidence.reason;
    this.wayOut = wayOut;
  }

  /** For an answer: file, reason, evidence, way out. */
  get details() {
    return {
      file: this.file,
      reason: this.reason,
      evidence: this.evidence,
      wayOut: this.wayOut,
    };
  }
}

/** Throws WhatIfFileError when `file` is a what-if copy; reads only. */
export function refuseWhatIfFile(file: string): void {
  const evidence = whatIfEvidenceOf(file);
  if (evidence) throw new WhatIfFileError(file, evidence);
}
