/**
 * Pacioli (#258, task vt1): Vietnam's temporary VAT cut from 10 % to 8 %, the
 * one place its shipped dates and legal basis are written. Resolution
 * 204/2025/QH15 Art. 2 and Decree 174/2025 Art. 1 and 2(1): from 01/07/2025
 * to the end of 31/12/2026.
 *
 * An owner can record a later last day when the State extends the cut
 * (models/regionalModels/vn/vatCut.ts, vatCutOn): ask that, not this, whether
 * a document's day is in the cut.
 */
import { HOUSEHOLD_GAZETTE } from './vnHousehold';

export const VN_VAT_CUT = {
  from: '2025-07-01',
  through: '2026-12-31',
  text: 'Decree 174/2025/NĐ-CP, Art. 1 and 2(1), under Resolution 204/2025/QH15 (Công báo No. 895+896, 15/07/2025)',
  /** The same, short enough for a sentence. */
  basis: '174/2025/NĐ-CP',
  url: HOUSEHOLD_GAZETTE.nd174,
};

/** The VAT category of the cut's own templates, VAT-8-OUT and VAT-8-IN. */
export const VN_VAT_CUT_CATEGORY = '8';
/** The category the goods go back to, in the usual case. */
export const VN_VAT_USUAL_CATEGORY = '10';
/** The cut's own templates, both sides. */
export const VN_VAT_CUT_TEMPLATES = ['VAT-8-OUT', 'VAT-8-IN'] as const;
