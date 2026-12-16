/**
 * Issue 170 (US-1; team/task/us1/plan.md): set_up_owner_accounts, a sole
 * proprietor's Owner's Capital and Owner's Draws, for a company that is
 * already one (setup and a change to the type make them by themselves).
 * The journal recipes (JOURNAL_RECIPES.md §10) start with it. A recorded
 * configuration change, as create_account: it posts nothing, so no
 * approval; each account made leaves an AuditRecord (AccountAdded).
 */
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  organizationTypeDef,
  organizationTypeOn,
} from 'models/organizationType';
import {
  ensureOwnerAccounts,
  OwnerAccountError,
  OwnerAccountResult,
  ownerAccounts,
  OWNER_WORDS,
  SOLE_PROPRIETOR,
} from 'models/soleProprietor/accounts';
import { loadClassification } from 'models/statements/classification';
import { ModelNameEnum } from 'models/types';
import { recordConfigAudit } from '../auditLog';
import { AgentToolError } from '../errors';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const ACCOUNT = ModelNameEnum.Account;
const input = s.object({ ...writeFields });

/** What the answer says: each account, made, kept or adopted. */
function words(r: { capital: OwnerAccountResult; draws: OwnerAccountResult }) {
  const one = (a: OwnerAccountResult, what: string) =>
    a.created
      ? `${a.name} was made for ${what}`
      : a.adopted
      ? `${a.name}, the company's own account for ${what}, is used`
      : `${a.name} is used for ${what}`;
  return `${one(r.capital, "the owner's capital")}; ${one(
    r.draws,
    "the owner's draws"
  )}. ${OWNER_WORDS} At the year end the draws close into the capital.`;
}

export const setUpOwnerAccountsTool: WriteTool = {
  name: 'set_up_owner_accounts',
  kind: 'write',
  description:
    "Issue 170: a United States sole proprietor's own equity accounts: Owner's Capital (what the owner puts in; the year's result closes into it) and Owner's Draws (what the owner takes out, never an expense; closed into the capital at the year end). Made at setup as sole-proprietor and on a change to it; this makes them for a company that is one already, and is the first step of the contribution and draw recipes (JOURNAL_RECIPES.md §10). Idempotent: an account already set up is used; with none, the one open equity account the company itself classified as capital contributions (or as distributions, for draws) is adopted; otherwise a new one is made beside Capital Stock. Each gets its classification (equity capital / contributions, capital / distributions) unless the company set one, and from then on can't be renamed or deleted. Existing entries never move. Returns `capital` and `draws` ({name, created, adopted}), `words`, and `warnings` (one for an account the company classified otherwise than capital / contributions or capital / distributions: kept, never reclassified, so the close and Schedule C don't treat it as the owner's). Refused for any other organization type (BUSINESS_RULE_VIOLATION, reason NOT_A_SOLE_PROPRIETOR), and when an account of that name is closed or not an equity account, or the chart has no equity group (BUSINESS_RULE_VIOLATION, reason OWNER_ACCOUNT_CLOSED, OWNER_OWNER_ACCOUNT_CONFLICT, OWNER_CHART_UNKNOWN). Posts nothing; a recorded configuration change (AuditRecord AccountAdded for each account made).",
  input,
  async run(ctx, args: InferShape<typeof input.shape>, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === ACCOUNT &&
      (await fyo.db.exists(ACCOUNT, call.reference.name))
    ) {
      const now = await ownerAccounts(fyo);
      return {
        result: { resumed: true, capital: now.capital, draws: now.draws },
        reference: call.reference,
      };
    }
    const today = await companyToday(fyo);
    const type = await organizationTypeOn(fyo, today);
    if (type !== SOLE_PROPRIETOR) {
      const label = type ? organizationTypeDef(type)?.label ?? type : null;
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `Owner's Capital and Owner's Draws are a sole proprietor's accounts; this company is ${
          label ? `recorded as “${label}”` : 'of no organization type'
        }. ${
          type === 'household'
            ? "For a household business's owner, use create_draft_household_owner_money: it makes their account by itself. "
            : ''
        }A partnership's accounts are made with its partners, an S corporation's with its first distribution. Nothing was made.`,
        { reason: 'NOT_A_SOLE_PROPRIETOR', organizationType: type }
      );
    }
    const r = await withDbTransaction(fyo, async () => {
      let made: Awaited<ReturnType<typeof ensureOwnerAccounts>>;
      try {
        made = await ensureOwnerAccounts(fyo);
      } catch (e) {
        if (!(e instanceof OwnerAccountError)) throw e;
        throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
          reason: `OWNER_${e.code}`,
          ...(e.account ? { account: e.account } : {}),
        });
      }
      for (const a of [made.capital, made.draws].filter((x) => x.created))
        await recordConfigAudit(fyo, {
          tool: 'set_up_owner_accounts',
          kind: 'AccountAdded',
          key: call.key,
          agentId: args.agentId,
          reason: args.reason,
          targetType: ACCOUNT,
          targetName: a.name,
          before: null,
          after: { name: a.name, rootType: 'Equity', accountType: 'Equity' },
        });
      if (made.capital.created || made.draws.created)
        await call.attach(ACCOUNT, made.capital.name);
      return made;
    });
    // us1 verify S4: an account kept with the owner's own classification
    // of another kind is linked, but the close and Schedule C read the
    // classification: say so.
    const classes = (await loadClassification(fyo)).accounts;
    const warnings: string[] = [];
    for (const [a, movement, what] of [
      [r.capital, 'contributions', "the owner's capital"],
      [r.draws, 'distributions', "the owner's draws"],
    ] as const) {
      const e = classes.get(a.name)?.equity;
      if (e?.component === 'capital' && e.movement === movement) continue;
      warnings.push(
        `${a.name} is classified as ${
          e ? `${e.component} / ${e.movement}` : 'nothing'
        }, so the year-end close and Schedule C don't treat it as ${what}: classify it as capital / ${movement} (set_statement_classification) if it is.`
      );
    }
    return {
      result: {
        capital: r.capital,
        draws: r.draws,
        words: [words(r), ...warnings].join(' '),
        warnings,
      },
      reference: { schemaName: ACCOUNT, name: r.capital.name },
    };
  },
};
