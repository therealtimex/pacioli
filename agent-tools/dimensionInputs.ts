/**
 * A line's cost centre and project (#42), in a file that imports nothing of the
 * tools: their inputs are read while their files load (testLoadOrder.spec.ts).
 * The rules are in lineDimensions.ts.
 */
import { s } from './spec';

/** The two inputs every dimension-bearing line takes. */
export const dimensionInputs = {
  costCenter: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          "#42: the line's cost centre (list_dimensions): an enabled centre that isn't a group. Omitted or null: the item's default centre, else the account's, if any (null can't clear a default). Only on an income or expense line; it reaches that ledger row.",
      })
    )
  ),
  project: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          "#42: the line's project (list_dimensions): an open, enabled project. Only on an income or expense line.",
      })
    )
  ),
};
