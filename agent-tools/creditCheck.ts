/**
 * Issue 485: steps before a cancel that name a goods return of billed goods
 * carry a check of the supplier's credit (models/inventory/creditFirst.ts):
 * as data on the steps, for who reads only those, and before the words.
 */
import type { Fyo } from 'fyo';
import { creditFirst } from 'models/inventory/creditFirst';
import type { CreditFirst } from 'models/inventory/creditFirst';
import { LaterGoodsError } from 'models/inventory/noteSwaps';
import {
  StandsFirstError,
  SwapsSinceError,
} from 'models/inventory/standsFirst';
import type { DocumentRef } from 'models/inventory/standsFirst';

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

/** The refusal of a cancel, with the check before the documents it names. */
export async function sayCreditFirst(fyo: Fyo, error: unknown): Promise<void> {
  // That one says it itself.
  if (error instanceof SwapsSinceError) return;
  const credit =
    error instanceof StandsFirstError
      ? await creditFirst(fyo, error.first)
      : error instanceof LaterGoodsError
      ? await creditFirst(fyo, error.cancelFirst)
      : null;
  const { message } = error as Error;
  // One about a production says it itself, before its steps.
  if (credit && !message.includes(credit.words))
    (error as Error).message = `${credit.words} ${message}`;
}

/** The documents that a refusal names to go first, in their order. */
export interface NamedSteps {
  first: DocumentRef[];
  /** It says all of it, or to cancel nothing: no words are added. */
  isAll: boolean;
}
export const namedSteps = (error: unknown): NamedSteps | null =>
  error instanceof StandsFirstError
    ? { first: error.first, isAll: error instanceof SwapsSinceError }
    : null;
