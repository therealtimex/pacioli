/**
 * The refusal of a cancel while other documents stand, with those as data:
 * who has to cancel them first (cancelOrder.ts) must not read them out of a
 * sentence. The words are as before.
 */
import { ValidationError } from 'fyo/utils/errors';

export interface DocumentRef {
  schemaName: string;
  name: string;
}

export class StandsFirstError extends ValidationError {
  /** Each is to be cancelled before; the latest first where that matters. */
  first: DocumentRef[];
  constructor(message: string, first: DocumentRef[]) {
    super(message);
    this.first = first;
  }
}

/**
 * It ends without steps: `first` is what stands in the way, for who works out
 * a list (cancelOrder.ts), and is not to be named as what to cancel.
 */
export class NoStepsError extends StandsFirstError {}

/** Issue 485: it says itself what to do; with no steps, `first` is empty. */
export class SwapsSinceError extends StandsFirstError {
  constructor(
    /** The debit note, and why it can't go. */
    readonly note: string,
    readonly why: string,
    message: string,
    first: DocumentRef[]
  ) {
    super(message, first);
  }
}

export const refsOf = (schemaName: string, names: string[]): DocumentRef[] =>
  names.map((name) => ({ schemaName, name }));
