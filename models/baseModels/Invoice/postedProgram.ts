/**
 * Issue 201: the loyalty program a posted sale was made with.
 *
 * Until v0.4.28 any later save of a posted sale (a payment, a return) wrote
 * the customer's program of that day over the sale's own: another one, or
 * none. Cancelling such a sale then failed, or took a use off the wrong
 * program, and its return would follow it. Since then a posted invoice keeps
 * its own (Invoice, the `loyaltyProgram` formula).
 *
 * The point entries a sale made when it posted were never changed, and name
 * its program: where the two differ, the sale gets it back. Not a ledger row,
 * and nothing else on the sale is touched.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { clearPostedReadingCaches } from './Invoice';

export interface RestoredProgram {
  name: string;
  was: string | null;
  program: string;
}

/** `backUp` runs before anything is written, and only then; its failure stops it. */
export async function restorePostedPrograms(
  fyo: Fyo,
  backUp: () => void
): Promise<RestoredProgram[]> {
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.LoyaltyPointEntry, {
    fields: ['invoice', 'loyaltyProgram'],
  })) as { invoice: string | null; loyaltyProgram: string | null }[];
  if (!entries.length) return [];
  const made = new Map<string, Set<string>>();
  for (const { invoice, loyaltyProgram } of entries) {
    if (!invoice || !loyaltyProgram) continue;
    made.set(
      invoice,
      (made.get(invoice) ?? new Set<string>()).add(loyaltyProgram)
    );
  }

  const sales = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'loyaltyProgram', 'returnAgainst'],
    filters: { submitted: true, cancelled: false },
    orderBy: 'name',
    order: 'asc',
  })) as {
    name: string;
    loyaltyProgram: string | null;
    returnAgainst: string | null;
  }[];
  const restored: RestoredProgram[] = [];
  for (const { name, loyaltyProgram, returnAgainst } of sales) {
    if (returnAgainst) continue;
    const programs = made.get(name);
    // One sale's entries name one program; anything else isn't proof.
    if (programs?.size !== 1) continue;
    const [program] = programs;
    if (program !== loyaltyProgram)
      restored.push({ name, was: loyaltyProgram || null, program });
  }
  if (!restored.length) return [];

  backUp();

  await withDbTransaction(fyo, async () => {
    for (const { name, program } of restored)
      await fyo.db.update(ModelNameEnum.SalesInvoice, {
        name,
        loyaltyProgram: program,
      });
  });
  for (const { name } of restored)
    fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, name);
  clearPostedReadingCaches();
  return restored;
}
