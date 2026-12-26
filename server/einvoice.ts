/**
 * Pacioli (#114): issuing e-invoices in the server, per open company.
 *
 * Every PACIOLI_EINVOICE_SWEEP_MS (default 60 s) each open company with
 * e-invoicing on is swept (posted sales invoices queued) and its worker run.
 * The owner's retry wakes its company at once. Database steps go through
 * the company's request queue (Router.enqueue), so they never interleave
 * with a request; the provider call itself is outside it, so a slow
 * provider holds up no request. A provider call is `unknown` after
 * PACIOLI_EINVOICE_TIMEOUT_MS (default 90 s, Viettel's advice).
 */
import type { CompanyContext } from '../agent-tools/companyContext';
import { runInCompany } from '../agent-tools/companyContext';
import { runWorker, sweep, WorkerDeps } from '../agent-tools/einvoice/issues';
import { inOneTurn } from '../agent-tools/invoke';
import { credentialsFor, providerById } from '../agent-tools/einvoice/registry';
import { companies, companyById } from './companies';
import type { Router } from './http';

const ms = (v: string | undefined, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : d;
};

let router: Router | null = null;
let timer: NodeJS.Timeout | null = null;
const inFlight = new Set<Promise<void>>();

function depsFor(company: CompanyContext): WorkerDeps {
  return {
    enqueue: (fn) =>
      router
        ? router.enqueue(company.id, () =>
            runInCompany(company, () => inOneTurn(fn))
          )
        : runInCompany(company, fn),
    provider: providerById,
    credentials: () => credentialsFor(company.id),
    timeoutMs: ms(process.env.PACIOLI_EINVOICE_TIMEOUT_MS, 90_000),
  };
}

/** Sweeps one company and runs its worker (errors logged, never thrown). */
export function wakeCompany(companyId: string): Promise<void> {
  const company = companyById(companyId);
  const fyo = company?.fyo();
  if (!company || !fyo || !router) return Promise.resolve();
  const deps = depsFor(company);
  const run = (async () => {
    try {
      await deps.enqueue(() => sweep(fyo));
      await runWorker(fyo, deps);
    } catch (e) {
      // The message only: never a request body or a credential.
      // eslint-disable-next-line no-console
      console.error(
        `[pacioli] e-invoices (${companyId}): ${
          String((e as Error)?.message ?? e).split('\n')[0]
        }`
      );
    }
  })();
  inFlight.add(run);
  void run.finally(() => inFlight.delete(run));
  return run;
}

/** Sweeps every open company now (the timer's tick). */
export function wakeAll(): Promise<void[]> {
  return Promise.all(companies().map((c) => wakeCompany(c.id)));
}

export function startEInvoices(r: Router): void {
  router = r;
  if (timer) clearInterval(timer);
  timer = setInterval(
    () => void wakeAll(),
    ms(process.env.PACIOLI_EINVOICE_SWEEP_MS, 60_000)
  );
  timer.unref?.();
}

/**
 * Stops the timer and gives the runs in flight up to 2 s (server close).
 * One still waiting on its provider then can't write: its record stays
 * `sending`, which the next start reads as unknown, looked up with the
 * provider before any retry. So closing never waits out a slow provider and
 * never risks a second invoice.
 */
export async function stopEInvoices(): Promise<void> {
  if (timer) clearInterval(timer);
  timer = null;
  let t: NodeJS.Timeout | undefined;
  await Promise.race([
    Promise.allSettled([...inFlight]),
    new Promise((r) => {
      t = setTimeout(r, 2_000);
      t.unref?.();
    }),
  ]);
  if (t) clearTimeout(t);
  router = null;
}
