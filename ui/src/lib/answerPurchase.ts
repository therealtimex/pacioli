/**
 * Issue 293, part 2: a page whose return names purchases not paid by bank
 * sends the answers about them, and reads the return again after one.
 */
import { provide } from 'vue';
import { errorWords } from './pageState';
import { ANSWER_PURCHASE } from './purchaseAnswers';
import { session } from './session';
import { api, handleError, token } from './useApi';

export function useAnswerPurchase(reload: () => unknown): void {
  provide(ANSWER_PURCHASE, async (answer) => {
    try {
      await api.purchasePaymentAnswer(token(), {
        ...answer,
        approverId: session.name,
        approverKind: 'human',
      });
    } catch (err) {
      return errorWords(handleError(err));
    }
    void reload();
    return null;
  });
}
