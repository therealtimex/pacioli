/**
 * Pacioli (#54 item 2, lead core2-task r30/r31): find, in an existing
 * company file, the invoices whose stored `outstandingAmount` isn't what
 * their documents say, and (Human-run only) correct them.
 *
 *   expected = baseGrandTotal
 *            − live payment rows on it (PaymentFor; write-offs included)
 *            − what its live credit / debit notes applied
 *              (|note.baseGrandTotal| − |note.outstandingAmount| − what was
 *              refunded on the note, verifier-2 r51)
 *            − live journal lines settling it (journalReference: credit −
 *              debit on a sales invoice, debit − credit on a purchase one)
 *
 * Live non-return invoices in the company currency only: a foreign
 * invoice's settlements go through its FX entries, so it is listed as not
 * checked rather than judged.
 *
 * An invoice with a credit note that charges the customer (issue 210: a total
 * above zero against its goods, which Pacioli refuses now) is named with that
 * note, and never corrected: its outstanding went down by what the note charged, and cancelling
 * the note puts that back, so a figure set here would then be wrong.
 *
 * `outstandingProblems` only reads (SQLite read-only, not fyo).
 * `correctOutstanding` writes: a SQLite backup first, then per invoice the
 * outstanding set to the expected figure with one `OutstandingCorrected`
 * AuditRecord, and its party's outstanding recomputed, all in one
 * transaction. It touches no ledger row and no posting content (the
 * outstanding isn't in it). Running it on a real company file is the
 * Human's decision.
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { uniqueRunStamp } from 'models/auditRun';
import { Party } from 'models/baseModels/Party/Party';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { createServerFyo } from 'server/core';
import { initializeInstance } from 'setup/initialization';

export type OutstandingProblem = {
  schemaName: string;
  name: string;
  party: string;
  stored: number;
  expected: number;
  parts: string[];
};

export type OutstandingReport = {
  problems: OutstandingProblem[];
  notChecked: { schemaName: string; name: string; reason: string }[];
  /** Issue 210: to cancel, not to correct. */
  charging: { schemaName: string; name: string; note: string; by: number }[];
};

const SCHEMAS = ['SalesInvoice', 'PurchaseInvoice'] as const;
/** Cents, so sums compare exactly (amounts are stored as decimal text). */
const c = (v: unknown) => Math.round(Number(v ?? 0) * 100);

export function outstandingProblems(dbPath: string): OutstandingReport {
  const db = new BetterSQLite3(dbPath, { readonly: true, fileMustExist: true });
  try {
    const company = (
      db
        .prepare(
          `select value from SingleValue where parent = 'SystemSettings' and fieldname = 'currency'`
        )
        .get() as { value?: string } | undefined
    )?.value;
    const report: OutstandingReport = {
      problems: [],
      notChecked: [],
      charging: [],
    };
    for (const schemaName of SCHEMAS) {
      const live = `submitted = 1 and coalesce(cancelled, 0) = 0`;
      const invoices = db
        .prepare(
          `select name, party, currency, baseGrandTotal, outstandingAmount
             from "${schemaName}"
            where ${live} and coalesce(returnAgainst, '') = ''
            order by name`
        )
        .all() as Record<string, unknown>[];
      const paid = db.prepare(
        `select p.name as name, f.amount as amount from PaymentFor f
           join Payment p on p.name = f.parent
          where f.referenceType = ? and f.referenceName = ?
            and p.submitted = 1 and coalesce(p.cancelled, 0) = 0`
      );
      const notes = db.prepare(
        `select name, netTotal, baseGrandTotal, outstandingAmount from "${schemaName}"
          where returnAgainst = ? and ${live}`
      );
      const journal = db.prepare(
        `select a.parent as name, a.debit as debit, a.credit as credit
           from JournalEntryAccount a join JournalEntry j on j.name = a.parent
          where a.referenceType = ? and a.referenceName = ?
            and j.submitted = 1 and coalesce(j.cancelled, 0) = 0`
      );
      for (const inv of invoices) {
        const name = String(inv.name);
        if (company && inv.currency && inv.currency !== company) {
          report.notChecked.push({
            schemaName,
            name,
            reason: `foreign (${String(
              inv.currency
            )}): settled through its FX entries`,
          });
          continue;
        }
        const charges = (notes.all(name) as Record<string, unknown>[]).filter(
          (r) => c(r.baseGrandTotal) > 0 && c(r.netTotal) <= 0
        );
        if (charges.length) {
          for (const r of charges)
            report.charging.push({
              schemaName,
              name,
              note: String(r.name),
              by: c(r.baseGrandTotal) / 100,
            });
          continue;
        }
        let expected = c(inv.baseGrandTotal);
        const parts = [`grand ${c(inv.baseGrandTotal) / 100}`];
        for (const r of paid.all(schemaName, name) as Record<
          string,
          unknown
        >[]) {
          expected -= c(r.amount);
          parts.push(`${String(r.name)} -${c(r.amount) / 100}`);
        }
        for (const r of notes.all(name) as Record<string, unknown>[]) {
          // verifier-2 r51: a note's outstanding also falls when the note is
          // refunded (a payment naming the note); that part was not applied
          // to the invoice.
          const refunded = (
            paid.all(schemaName, String(r.name)) as Record<string, unknown>[]
          ).reduce((a, p) => a + Math.abs(c(p.amount)), 0);
          const applied =
            Math.abs(c(r.baseGrandTotal)) -
            Math.abs(c(r.outstandingAmount)) -
            refunded;
          expected -= applied;
          parts.push(`${String(r.name)} -${applied / 100}`);
        }
        for (const r of journal.all(schemaName, name) as Record<
          string,
          unknown
        >[]) {
          const settled =
            schemaName === 'SalesInvoice'
              ? c(r.credit) - c(r.debit)
              : c(r.debit) - c(r.credit);
          expected -= settled;
          parts.push(`${String(r.name)} -${settled / 100}`);
        }
        const stored = c(inv.outstandingAmount);
        if (stored !== expected) {
          report.problems.push({
            schemaName,
            name,
            party: String(inv.party ?? ''),
            stored: stored / 100,
            expected: expected / 100,
            parts,
          });
        }
      }
    }
    return report;
  } finally {
    db.close();
  }
}

export type Correction = {
  backup: string;
  corrected: OutstandingProblem[];
  auditRecords: string[];
};

/** Human-run: backs the file up, then corrects every listed invoice. */
export async function correctOutstanding(
  dbPath: string,
  by: string
): Promise<Correction> {
  const { problems } = outstandingProblems(dbPath);
  if (!problems.length) {
    return { backup: '', corrected: [], auditRecords: [] };
  }
  const dir = path.join(path.dirname(dbPath), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backup = path.join(
    dir,
    `${path.basename(
      dbPath,
      '.books.db'
    )}_before-outstanding-fix_${stamp}.books.db`
  );
  const source = new BetterSQLite3(dbPath, {
    readonly: true,
    fileMustExist: true,
  });
  try {
    await source.backup(backup);
  } finally {
    source.close();
  }

  const fyo = createServerFyo();
  const country = await fyo.db.connectToDatabase(dbPath);
  await initializeInstance(dbPath, false, country, fyo);
  const source2 = 'script:books-outstanding';
  const run = `${source2}@${uniqueRunStamp()}`;
  const auditRecords: string[] = [];
  try {
    await withDbTransaction(fyo, async () => {
      const parties = new Set<string>();
      for (const p of problems) {
        await fyo.db.update(p.schemaName, {
          name: p.name,
          outstandingAmount: fyo.pesa(p.expected),
        });
        const name = `${run}#${p.name}`;
        await fyo.doc
          .getNewDoc(ModelNameEnum.AuditRecord, {
            name,
            run,
            source: source2,
            kind: 'OutstandingCorrected',
            targetType: p.schemaName,
            targetName: p.name,
            before: JSON.stringify({ outstandingAmount: p.stored }),
            after: JSON.stringify({ outstandingAmount: p.expected }),
            note: JSON.stringify({ by, backup, parts: p.parts }),
          })
          .sync();
        auditRecords.push(name);
        if (p.party) parties.add(p.party);
      }
      for (const party of parties) {
        const doc = (await fyo.doc.getDoc(ModelNameEnum.Party, party, {
          skipDocumentCache: true,
        })) as Party;
        await doc.updateOutstandingAmount();
      }
    });
  } finally {
    await fyo.close();
  }
  return { backup, corrected: problems, auditRecords };
}
