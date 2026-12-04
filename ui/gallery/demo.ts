/**
 * Words the gallery's states share. "Long" is the longest text a real page
 * can put there: a sentence that wraps, and one unbroken word (a long
 * party name, a reference, a German compound) that must not push the page
 * sideways at 390 px.
 */
import { COMPANY, PARTIES } from './sample/company';

export const LONG_SENTENCE = `${COMPANY.companyName}: three lines of the October bank statement still have no match, and the agent left a note on each one for the owner to read before deciding`;
export const LONG_WORD = 'Rückerstattungsbescheinigungsverfahrensdokumentation';
export const LONG = `${LONG_SENTENCE} ${LONG_WORD}`;
/** A long button or tab label, as long as a translated one gets. */
export const LONG_LABEL = 'Zatwierdź i zaksięguj wszystkie';
export { COMPANY, PARTIES };
