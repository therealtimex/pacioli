/**
 * Issue 485: steps before a cancel that name a goods return of billed goods
 * carry a check of the supplier's credit (models/inventory/creditFirst.ts):
 * as data on the steps, for who reads only those, and before the words.
 */
import type { Fyo } from 'fyo';
import { creditFirst } from 'models/inventory/creditFirst';
import type { CreditFirst } from 'models/inventory/creditFirst';
import { cancelOrder } from 'models/inventory/cancelOrder';
import {
  keepWords,
  restoreWords,
  RETURN_AGAIN,
  returnCheck,
  askedOfBills,
  keepLinks,
  toEnterAgain,
  YEAR_FILED,
} from 'models/inventory/costsTaken';
import { LaterGoodsError } from 'models/inventory/noteSwaps';
import { inOneRead } from 'models/inventory/readOnce';
import { undoWords } from 'models/inventory/returnsSince';
import {
  BilledAgainError,
  BillStaysError,
  LaterAverageError,
  NoStepsError,
  StandsFirstError,
  SwapsSinceError,
} from 'models/inventory/standsFirst';
import type { DocumentRef } from 'models/inventory/standsFirst';
import { LaterDocumentsError } from 'models/inventory/stockWorth';
import { ModelNameEnum } from 'models/types';

export interface CreditCheck {
  /** This goods return: only with the supplier's credit for its units. */
  checkCredit?: true;
  /** On the first step: what to check before any of them. */
  checkFirst?: string;
}

export const withCheck = <T extends { name: string }>(
  steps: T[],
  credit: CreditFirst
): (T & CreditCheck)[] =>
  credit
    ? steps.map((s, i) => ({
        ...s,
        ...(credit.names.includes(s.name)
          ? { checkCredit: true as const }
          : {}),
        ...(i ? {} : { checkFirst: credit.words }),
      }))
    : steps;

/** What to check for `item` itself, before its steps; none but for a return. */
const ownCheck = async (fyo: Fyo, { schemaName, name }: DocumentRef) =>
  schemaName === ModelNameEnum.PurchaseReceipt
    ? returnCheck(await fyo.doc.getDoc(schemaName, name))
    : [];

/** Issue 491: with what to check for `item`, a goods return, itself. */
export async function withOwnCheck<T extends CreditCheck>(
  fyo: Fyo,
  item: DocumentRef,
  steps: T[]
): Promise<T[]> {
  const own = steps.length ? await ownCheck(fyo, item) : [];
  if (!own.length) return steps;
  const [{ checkFirst, ...first }, ...others] = steps;
  const words = [...(checkFirst ? [checkFirst] : []), ...own].join(' ');
  return [{ ...first, checkFirst: words } as T, ...others];
}

/**
 * The refusal of the cancel of `item`, with what to ask before the documents it
 * names: for the bills and the goods returns among them, and, where those came
 * later, for `item` itself.
 */
export async function sayCreditFirst(
  fyo: Fyo,
  error: unknown,
  item: DocumentRef
): Promise<void> {
  // That one says it itself.
  if (error instanceof SwapsSinceError) return;
  const first =
    error instanceof StandsFirstError
      ? error.first
      : error instanceof LaterGoodsError
      ? error.cancelFirst
      : [];
  if (!first.length) return;
  const isLater =
    error instanceof LaterGoodsError || error instanceof LaterAverageError;
  // Any other names only what was made from `item`, as it always did: but for a
  // bill of the units that a debit note took off, whatever its discount.
  const { asked, lost } = await askedOfBills(fyo, first, false);
  const credit = await creditFirst(fyo, first);
  const { message } = error as Error;
  // One about a production says it itself, before its steps.
  const words = [
    ...(isLater ||
    error instanceof BilledAgainError ||
    (lost.length && !(error instanceof NoStepsError))
      ? asked
      : []),
    ...(isLater ? await ownCheck(fyo, item) : []),
    ...(credit ? [credit.words] : []),
  ].filter((w) => !message.includes(w));
  if (words.length) (error as Error).message = [...words, message].join(' ');
}

/** The documents that a refusal names to go first, in their order. */
export interface NamedSteps {
  first: DocumentRef[];
  /** It says all of it, or to cancel nothing: no words are added. */
  isAll: boolean;
}
export const namedSteps = (error: unknown): NamedSteps | null =>
  error instanceof NoStepsError
    ? { first: [], isAll: true }
    : error instanceof StandsFirstError
    ? { first: error.first, isAll: error instanceof SwapsSinceError }
    : null;

/** The documents that a refusal of a cancel names, whichever it is. */
const namedIn = (error: unknown): DocumentRef[] =>
  error instanceof LaterGoodsError
    ? error.cancelFirst
    : error instanceof LaterDocumentsError
    ? error.cancelFirst.map((d) => ({
        schemaName: d.referenceType,
        name: d.referenceName,
      }))
    : namedSteps(error)?.first ?? [];

/**
 * The debit notes among `again`, which no other words name: one that isn't
 * entered again leaves too much owed to the supplier. A goods return has its
 * own check above, so this doesn't say that the notes are all.
 */
function notesAgain(again: DocumentRef[]): string[] {
  const notes = again
    .filter((d) => d.schemaName === ModelNameEnum.PurchaseInvoice)
    .map((d) => d.name);
  if (!notes.length) return [];
  return [
    notes.length === 1
      ? `Debit note ${notes[0]} is still needed: re-enter it afterwards, with its original date, details and links.`
      : `Debit notes ${notes.join(
          ', '
        )} are still needed: re-enter them afterwards, in that order, each with its original date, details and links.`,
  ];
}

/** All that is entered again, in the order posted. */
function againWords(again: DocumentRef[], lost: string[]): string {
  const names = again.map((d) => d.name).join(', ');
  const isOne = again.length === 1;
  const list = `Then re-enter only ${names}${isOne ? '' : ', in that order'}`;
  if (lost.length) return `${list}. ${keepLinks(again, lost)}`;
  return `${list}, ${
    isOne ? '' : 'each '
  }with its original date, details and links.`;
}

/**
 * Issue 485: a debit note's cancel is refused by the first check that finds a
 * document in the way, and that one doesn't know what the others find, or what
 * its own documents need first. All of it is worked out here, around the
 * refusal: the lists of others ask the same checks of each of their steps. A
 * refusal with the whole list; or with the accountant, where they can't all
 * go. Where the refusal names the whole list already, and for any other
 * document or error, it stays as it is.
 *
 * Issue 491: the same for a goods return. The later return that it names can
 * need others first, for goods that were made from what went back.
 */
export async function wholeOrder(
  fyo: Fyo,
  item: DocumentRef,
  error: unknown
): Promise<unknown> {
  const named = namedIn(error);
  const { PurchaseInvoice, PurchaseReceipt } = ModelNameEnum;
  const isNote = item.schemaName === PurchaseInvoice;
  if (!named.length || !(isNote || item.schemaName === PurchaseReceipt))
    return error;
  // Of a goods return: that list was asked step by step before it was named,
  // and a bill that stays is named with why, and what to do first.
  if (
    !isNote &&
    (error instanceof LaterDocumentsError || error instanceof BillStaysError)
  )
    return error;
  const own = error instanceof SwapsSinceError ? error : null;
  if (own && own.note !== item.name) return error;
  const doc = await fyo.doc.getDoc(item.schemaName, item.name, {
    skipDocumentCache: true,
  });
  if (!doc.get('returnAgainst')) return error;
  const order = await inOneRead(fyo, () => cancelOrder(doc));
  // A draft in the way: that is asked once the first of them is.
  if ('draft' in order) return error;
  const why =
    own?.why ??
    (isNote
      ? `Pacioli can't cancel debit note ${item.name} on its own. It used that note to calculate amounts on later documents.`
      : `Pacioli can't cancel goods return ${item.name} on its own. It used that return to calculate amounts on later documents.`);
  // Too many for one list: those it names can go first, and then name theirs.
  if (!isNote && 'stop' in order && order.stop.by === 'many') return error;
  if ('stop' in order)
    return new SwapsSinceError(
      item.name,
      why,
      `${why} Cancel nothing. Ask your accountant to check these documents first.`,
      []
    );
  const first = order.steps.map(({ schemaName, name }) => ({
    schemaName,
    name,
  }));
  const namesOf = (docs: DocumentRef[]) => docs.map((d) => d.name).join(' ');
  if (!first.length || namesOf(first) === namesOf(named)) return error;
  // Entered again as they were posted, whatever their dates.
  const again = await toEnterAgain(fyo, first);
  // Before any step, as where one check names them all (costsTaken.ts).
  const { asked, bills, lost } = await askedOfBills(
    fyo,
    first,
    // Its own refusal asks that only with others.
    isNote && !own
  );
  const ask = (words: string[]) => [why, ...words].join(' ');
  if (own) {
    const undo = await undoWords(fyo, ask(asked), item.name, first);
    const words = [
      undo,
      ...(bills.length ? [againWords(again, lost)] : notesAgain(again)),
    ].join(' ');
    return new SwapsSinceError(item.name, why, words, first);
  }
  const words = [
    await undoWords(
      fyo,
      ask([YEAR_FILED, ...asked, ...(await returnCheck(doc))]),
      item.name,
      first
    ),
    !isNote
      ? `${RETURN_AGAIN} ${restoreWords(again, '', lost)}`
      : againWords(again, lost),
    ...(order.keeps.length ? [keepWords(order.keeps)] : []),
  ].join(' ');
  return new SwapsSinceError(item.name, why, words, first);
}
