/**
 * Pacioli (#32): the statutory forms the regional packs define, by id.
 * Add a country's forms here (see docs/statutory-forms.md).
 */
import type { AccountTableDefinition, FormDefinition } from './types';
import { IN_GSTR_3B } from './inGstr3b';
import { IN_SCHEDULE_III_BS, IN_SCHEDULE_III_PL } from './inScheduleIII';
import { US_990_PVIII } from './us990';
import {
  VN_B01A_DNN,
  VN_B01B_DNN,
  VN_B02_DNN,
  VN_B03_DNN,
  VN_B09_DNN,
  VN_B09_DNN_V01,
  VN_B09_DNN_V02,
  VN_B09_DNN_V03,
  VN_B09_DNN_V04,
  VN_B09_DNN_V05,
  VN_B09_DNN_V06,
  VN_B09_DNN_V07,
  VN_B09_DNN_V08,
  VN_B09_DNN_V09,
  VN_B09_DNN_V10,
  VN_B09_DNN_V11,
  VN_B09_DNN_V12,
  VN_B09_DNN_V13,
  VN_B09_DNN_VI,
  VN_F01_DNN,
} from './vnTT133';
import { VN_B01_DN, VN_B02_DN, VN_B03_DN } from './vnTT99';
import { VN_TT99_NOTES } from './vnTT99Notes';
import { VN_TT99_TABLES } from './vnTT99Tables';
import { VN_TT99_INTERIM } from './vnTT99Interim';
import { VN_B01_DNSN, VN_B02_DNSN } from './vnTT58';

/** The notes in the printed form's order: the outline, V.1 to V.29, VII. */
const byNote = (a: FormDefinition, b: FormDefinition) => (a.id < b.id ? -1 : 1);

export const STATUTORY_FORMS: readonly FormDefinition[] = [
  VN_B01A_DNN,
  VN_B01B_DNN,
  VN_B02_DNN,
  VN_B03_DNN,
  VN_B09_DNN,
  VN_B09_DNN_V01,
  VN_B09_DNN_V02,
  VN_B09_DNN_V03,
  VN_B09_DNN_V04,
  VN_B09_DNN_V05,
  VN_B09_DNN_V06,
  VN_B09_DNN_V07,
  VN_B09_DNN_V08,
  VN_B09_DNN_V09,
  VN_B09_DNN_V10,
  VN_B09_DNN_V11,
  VN_B09_DNN_V12,
  VN_B09_DNN_V13,
  VN_B09_DNN_VI,
  // #110 part 2: Circular 99's statements, for a tt99 company.
  VN_B01_DN,
  VN_B02_DN,
  VN_B03_DN,
  // #110 (core2 r125): Circular 99's notes, B09-DN, as previews.
  ...[...VN_TT99_NOTES, ...VN_TT99_TABLES].sort(byNote),
  // #110 (core2 r135): Circular 99's interim statements, the full set.
  ...VN_TT99_INTERIM,
  // #116 (116-4): Circular 58's statements, for a micro company.
  VN_B01_DNSN,
  VN_B02_DNSN,
  IN_SCHEDULE_III_BS,
  IN_SCHEDULE_III_PL,
  IN_GSTR_3B,
  US_990_PVIII,
];

export function findForm(id: string): FormDefinition | undefined {
  return STATUTORY_FORMS.find((f) => f.id === id);
}

/**
 * #108: the forms that are tables of accounts (F01-DNN), not lines; listed
 * and read with the others (list_statutory_forms, get_statutory_form).
 */
export const ACCOUNT_TABLE_FORMS: readonly AccountTableDefinition[] = [
  VN_F01_DNN,
];

export function findAccountTable(
  id: string
): AccountTableDefinition | undefined {
  return ACCOUNT_TABLE_FORMS.find((f) => f.id === id);
}

/**
 * Every form id, in the order list_statutory_forms gives them: by country
 * (as STATUTORY_FORMS first names it), its lines forms then its account
 * tables (F01-DNN after B03-DNN).
 */
export const ALL_FORM_IDS: readonly string[] = [
  ...new Set(STATUTORY_FORMS.map((f) => f.country)),
].flatMap((country) =>
  [...STATUTORY_FORMS, ...ACCOUNT_TABLE_FORMS]
    .filter((f) => f.country === country)
    .map((f) => f.id)
);
