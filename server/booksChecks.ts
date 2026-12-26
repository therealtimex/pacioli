/**
 * Issue 361: when each open company's ledger and stock rows are compared with
 * Pacioli's record of them: soon after the file was opened, and a day after
 * the last check. Never in the way of a request (agent-tools/booksCheck.ts),
 * nor of the start.
 */
import type { Fyo } from 'fyo';
import { runBooksCheck, stopBooksCheck } from '../agent-tools/booksCheck';
import { runInCompany } from '../agent-tools/companyContext';
import { companies } from './companies';
import { recordKept } from './lastRead';

const LOOK_MS = 60_000;
const DAY_MS = 24 * 3_600_000;
let timer: NodeJS.Timeout | null = null;
/** Compared since it was opened, or tried to. */
let tried = new WeakMap<Fyo, number>();
let looking: Promise<void> | null = null;

/** One company after the other: each reads its whole ledger. */
export function lookForDueChecks(): Promise<void> {
  looking ??= look().finally(() => {
    looking = null;
  });
  return looking;
}

async function look(): Promise<void> {
  for (const company of companies()) {
    const fyo = company.fyo();
    if (!fyo || Date.now() - (tried.get(fyo) ?? 0) < DAY_MS) continue;
    try {
      await runInCompany(company, async () => {
        // Without a record its file isn't read, nor does anybody wait for it.
        if (!(await recordKept(fyo))) return;
        tried.set(fyo, Date.now());
        await runBooksCheck(fyo);
      });
    } catch (error) {
      // Closed meanwhile, or its file can't be read: other pages say so.
      console.error(
        `[pacioli] company ${company.id}: the ledger was not compared: ${
          (error as Error).message
        }`
      );
    }
  }
}

/** Before the companies open; the first look is `lookForDueChecks`. */
export function startBooksChecks(): void {
  stopBooksChecks();
  tried = new WeakMap();
  timer = setInterval(() => void lookForDueChecks(), LOOK_MS);
  timer.unref?.();
}
/** A check that runs ends too: the stop waits for whoever is in the queue. */
export function stopBooksChecks(): void {
  stopBooksCheck();
  if (timer) clearInterval(timer);
  timer = null;
}
