/** The known limits of the version that runs (../knownLimits.ts). Read-only. */
import { limitTexts, limitTitles } from '../knownLimits';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';

const input = s.object({
  group: s.optional(
    s.string({
      min: 1,
      max: 200,
      description:
        'A group\'s name, for the full text of all its limits. A part of the name is enough if only one group has it ("till"). A group that is left out of the list can be read like any other.',
    })
  ),
  numbers: s.optional(
    s.array(s.int({ min: 1, max: 9999 }), {
      min: 1,
      max: 30,
      description:
        "The `number` of each limit to read in full, as this version's list gives it.",
    })
  ),
});

export const getKnownLimitsTool: ReadTool = {
  name: 'get_known_limits',
  kind: 'read',
  description:
    "What this version of Pacioli doesn't do yet or does wrong, with what to do: its own page of known limits, in English. Call it (1) when something looks wrong, before you explain or correct it; (2) before this company's first till session, fixed asset, prepaid expense or deferred income, document in another currency or foreign contractor, before its first goods from abroad in Vietnam (group \"Vietnam: VAT and the VAT return\"), and before you work on a company file from Frappe Books or an older version: read that `group`, and tell the Human what applies before you start; (3) when the Human asks what this version can't do, or whether it is ready for something. Without input: `groups`, each with the `number` and `title` of its limits, and `leftOut`, the groups not listed, each with `why`: the company is in another country, or Pacioli can see nothing of the kind in its books so far. With `group` or `numbers`: the full text, also of a group that is left out: `leftOut` then names it with the reason. The titles stay the same while this version runs, so keep them instead of calling again; a group in `leftOut` can come in once the books have something of its kind. Titles are short: read the text before you act on a limit or tell the Human about it. Then say it in the Human's language, with what the page says to do, add nothing to it, and give its group, the first words of its English text and the page's address (`page`), so that an accountant can find it. Never tell the Human that a limit, or a group left out, doesn't concern them, and don't give the count as if it were the number of their problems: most limits depend on what they do next, and the page lists only the limits we know of. If another tool's answer says otherwise, that tool is right. It reads only.",
  input,
  run({ fyo }, args: InferShape<typeof input.shape>) {
    return args.group === undefined && args.numbers === undefined
      ? limitTitles(fyo)
      : limitTexts(fyo, args);
  },
};
