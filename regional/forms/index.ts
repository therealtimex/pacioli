/**
 * Pacioli (#32): the statutory forms the regional packs define, by id.
 * Add a country's forms here (see docs/statutory-forms.md).
 */
import type { FormDefinition } from './types';
import { IN_GSTR_3B } from './inGstr3b';
import { IN_SCHEDULE_III_BS, IN_SCHEDULE_III_PL } from './inScheduleIII';
import { US_990_PVIII } from './us990';
import { VN_B01A_DNN, VN_B02_DNN } from './vnTT133';

export const STATUTORY_FORMS: readonly FormDefinition[] = [
  VN_B01A_DNN,
  VN_B02_DNN,
  IN_SCHEDULE_III_BS,
  IN_SCHEDULE_III_PL,
  IN_GSTR_3B,
  US_990_PVIII,
];

export function findForm(id: string): FormDefinition | undefined {
  return STATUTORY_FORMS.find((f) => f.id === id);
}
