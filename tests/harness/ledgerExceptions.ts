/**
 * Issue 361: spec files that change ledger rows as another program would, on
 * purpose. Each is a hole in the net of `ledgerRecords.ts`, so each names what
 * it may do and why, and testLedgerRecord361.spec.ts pins how many there are.
 * One file each, never a folder.
 */
import type { LedgerFinding } from 'backend/database/ledgerCheck';

export const ledgerExceptions: Record<
  string,
  { what: LedgerFinding['what'][]; why: string }
> = {
  'server/tests/testBooksCheck361.spec.ts': {
    what: ['changed', 'missing', 'added', 'link', 'emptied', 'triggers'],
    why: 'its matter is what the owner and the agent are told after another program changed the file',
  },
  'server/tests/testWhatIfParity234.spec.ts': {
    what: ['added'],
    why: 'opens one what-if copy twice at the same time, and each connection has a record of its own here; in the file they share one (testLedgerRecord361, two Paciolis)',
  },
};
