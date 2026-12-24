/**
 * Issue 293, part 2: what a person, or a Delegate, answered about a posted
 * purchase bill in a Vietnamese company: when it was due by contract, or how
 * a payment was made that its account doesn't tell. It changes no figure and
 * posts nothing. Insert-only, as ControlFindingAnswer: taking an answer back
 * is a new row, and the latest of its key counts.
 */
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { guardControlRecordWrite } from '../../baseModels/ControlFindingAnswer/ControlFindingAnswer';

export const PURCHASE_PAYMENT_ANSWER = 'PurchasePaymentAnswer';
/** Without cash by Decree 181/2025 Art. 26(2), with papers: a person says so. */
export const PERSON_ANSWERS = [
  'setOffGoods',
  'setOffDebt',
  'thirdParty',
  'employee',
] as const;
export const PAYMENT_ANSWERS = [...PERSON_ANSWERS, 'bank', 'cash'] as const;
export const DUE_DATE_ANSWERS = ['agreed', 'noneAgreed'] as const;

export type PurchaseAnswer =
  | typeof PAYMENT_ANSWERS[number]
  | typeof DUE_DATE_ANSWERS[number];

export const needsPerson = (answer: string) =>
  (PERSON_ANSWERS as readonly string[]).includes(answer);

export class PurchasePaymentAnswer extends Doc {
  static guardWrite = guardControlRecordWrite(
    PURCHASE_PAYMENT_ANSWER,
    'answers (and taking them back) are'
  );

  async validate() {
    await super.validate();
    const { about } = this;
    const answer = String(this.answer);
    const payment = about === 'payment';
    const answers: readonly string[] = payment
      ? PAYMENT_ANSWERS
      : DUE_DATE_ANSWERS;
    const has = (field: string) => !!this[field];
    const wrong =
      answer !== 'undone' && !answers.includes(answer)
        ? `${answer} is no answer about ${String(about)}`
        : [
            ['dueDate', answer === 'agreed'] as const,
            ['day', needsPerson(answer)] as const,
            ['referenceType', payment] as const,
            ['referenceName', payment] as const,
            ['referencePosted', payment] as const,
          ]
            .filter(([field, needed]) => has(field) !== needed)
            .map(
              ([field, needed]) =>
                `${field} ${needed ? 'is missing' : 'is set'}`
            )[0];
    if (wrong)
      throw new ValidationError(
        `${PURCHASE_PAYMENT_ANSWER}: ${wrong}. Nothing was written.`
      );
  }
}
