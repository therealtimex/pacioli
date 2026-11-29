/**
 * Pacioli (#32): the statutory forms the regional packs define, by id.
 * Add a country's forms here (see docs/statutory-forms.md).
 */
import type { FormDefinition } from './types';
import { VN_B01A_DNN, VN_B02_DNN } from './vnTT133';

export const STATUTORY_FORMS: readonly FormDefinition[] = [
  VN_B01A_DNN,
  VN_B02_DNN,
];

export function findForm(id: string): FormDefinition | undefined {
  return STATUTORY_FORMS.find((f) => f.id === id);
}
