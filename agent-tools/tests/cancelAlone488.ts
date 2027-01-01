import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { NotesSince } from 'models/inventory/notesSince';

/**
 * Cancels a debit note that a later one counts on, as Pacioli did before issue
 * 488, and gives back what it says now instead. Books from earlier versions
 * have such a cancel, and what is said of them has to stay right.
 */
export async function cancelAlone(fyo: Fyo, name: string): Promise<string> {
  const note = () =>
    fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name, {
      skipDocumentCache: true,
    });
  const said = await (await note()).cancel().then(
    () => '',
    (error: unknown) => (error as Error).message
  );
  // It went through: then nothing is left to do as before.
  if (!said) return '';
  const { assertNone } = NotesSince;
  NotesSince.assertNone = () => Promise.resolve();
  try {
    await (await note()).cancel();
  } finally {
    NotesSince.assertNone = assertNone;
  }
  return said;
}
