/**
 * Issue 378 (Product/UX): what stands above the decision about the exchange
 * rates of documents in another currency. The comparison itself is beside
 * each document (RateCheckNote.vue), which may be out of sight from there.
 */
import type { RateCheckView } from '../../../agent-tools/viewTypes';
import type { Words } from './rejectedBefore';

export interface RateChecked {
  name: string;
  /** In a batch. */
  position?: number;
  rateCheck?: RateCheckView[];
  rateCheckUnavailable?: true;
}

const NAMED = 5;

/** The `data-test` of the comparison's title: of one document of a batch. */
export const rateHeading = (position?: number) =>
  `rate-check-heading${position === undefined ? '' : `-${position}`}`;

/**
 * Which documents to look at before deciding, and why; null when there is
 * none: rates within 5 percent need no word. `target`: the first of them.
 */
export function rateAbove(
  documents: readonly RateChecked[],
  t: Words['t']
): { text: string; target: string } | null {
  const named = (key: string, has: (d: RateChecked) => boolean) => {
    const of = documents.filter(has);
    if (!of.length) return [];
    const names = of.slice(0, NAMED).map((d) => d.name);
    const more = of.length - names.length;
    return [
      {
        first: of[0],
        text: t(`rateCheck.${key}`, {
          names: `${names.join(', ')}${
            more > 0 ? ` ${t('rejectedBefore.more', { count: more })}` : ''
          }`,
        }),
      },
    ];
  };
  const said = [
    ...named('aboveOne', (d) => !!d.rateCheck?.some((r) => r.isOne)),
    ...named('aboveFar', (d) => !!d.rateCheck?.some((r) => r.warning)),
    ...named('aboveNone', (d) => !!d.rateCheck?.some((r) => !r.books)),
    ...named('aboveUnknown', (d) => !!d.rateCheckUnavailable),
  ];
  if (!said.length) return null;
  return {
    text: [...said.map((s) => s.text), t('rateCheck.aboveDo')].join(' '),
    target: rateHeading(said[0].first.position),
  };
}
