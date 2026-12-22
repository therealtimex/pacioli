/**
 * #21, lead r46 (ui-dev r33 finding 3): what a real shop sets without
 * touching the database.
 * - update_party_account: a party's receivable or payable account (the one
 *   its invoices post to; a till sale needs its customer's).
 * - set_till_settings: the till's default customer and location (a "Main
 *   till" POS profile, the one there is or a new one), the weight barcode,
 *   the till's cash and over/short accounts, and each payment method's
 *   account.
 * Both are agent write tools, audited (AuditRecord SettingChanged) as the
 * other settings tools are; nothing posts.
 */
import { Fyo } from 'fyo';
import { DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  CARD_METHOD,
  CardClearingError,
  CardClearingResult,
  ensureCardClearingAccounts,
} from 'models/cardClearing/accounts';
import {
  tillCashAccount,
  unpostedSessionsOf,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { recordConfigAudit } from '../auditLog';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import { resolveAccountRef } from '../imports/accounts';
import { InferShape, s, writeFields } from '../spec';
import { tillsView } from '../till/tillViews';
import { readsAsWeightBarcode } from '../till/weightBarcode';
import { WriteTool } from '../types';

export const MAIN_TILL = 'Main till';

/** The payment methods setup makes (backend/patches/createPaymentMethods). */
const SETUP_METHODS = ['cash', 'bank', 'transfer'];

/**
 * agent r218 (r202 S4-3; the lead; Product/UX words-r218): a payment
 * method's stored name, matched whatever its case ("cash" is "Cash"). An
 * exact match wins; one match under another case is used; several (a
 * company that has both "Till Float" and "till float") are never picked
 * from: `ambiguous`, with each one's kind. null when there is none.
 */
async function methodMatch(
  fyo: Fyo,
  name: string
): Promise<{ name: string } | { ambiguous: { name: string; kind: string }[] } | null> {
  const want = name.trim();
  if (await fyo.db.exists(ModelNameEnum.PaymentMethod, want)) return { name: want };
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, { fields: ['name', 'type'] })) as { name: string; type: string }[];
  const hits = rows
    .filter((r) => r.name.trim().toLowerCase() === want.toLowerCase())
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!hits.length) return null;
  if (hits.length === 1) return { name: hits[0].name };
  return {
    ambiguous: hits.map((h) => ({
      name: h.name,
      kind: h.type === 'Cash' ? 'cash' : SETUP_METHODS.includes(h.name.toLowerCase()) ? 'bank' : 'card',
    })),
  };
}

/** Product/UX words-r218 S3: several methods match whatever the case. */
function ambiguousMethod(field: string, asked: string, hits: { name: string; kind: string }[]): AgentToolError {
  const listed = hits.map((h) => `"${h.name}" (${h.kind})`);
  const names = listed.length === 2 ? `${listed[0]} and ${listed[1]}` : `${listed.slice(0, -1).join(', ')} and ${listed[listed.length - 1]}`;
  return new AgentToolError(
    'VALIDATION_ERROR',
    `${field}: "${asked.trim()}" matches ${hits.length === 2 ? 'two' : hits.length} methods, ${names}. Name the one you mean exactly as it's written. Nothing was changed.`,
    { field, reason: 'METHOD_AMBIGUOUS', method: asked.trim(), matches: hits.map((h) => h.name) }
  );
}

const fieldError = (
  field: string,
  message: string,
  code = 'VALIDATION_ERROR'
) =>
  new AgentToolError(code as 'VALIDATION_ERROR', `${field}: ${message}`, {
    field,
  });

/** A leaf, enabled account; else a field error with the resolver's words. */
async function leafAccount(fyo: Fyo, value: string, field: string) {
  const res = await resolveAccountRef(fyo, value);
  if (!res.ok) throw fieldError(field, res.message);
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'rootType', 'currency'],
    filters: { name: res.name },
  })) as {
    name: string;
    accountType?: string;
    rootType?: string;
    currency?: string;
  }[];
  return row;
}

/**
 * The company's receivable (or payable) account for a new party: the one
 * enabled leaf of that type, or null when there are none or several.
 */
export async function companyPartyAccount(
  fyo: Fyo,
  type: 'Receivable' | 'Payable'
): Promise<string | null> {
  const own = await companyPartyAccounts(fyo, type);
  return own.length === 1 ? own[0] : null;
}

/** The company's enabled leaf accounts of `type`, in its currency, by name. */
export async function companyPartyAccounts(
  fyo: Fyo,
  type: 'Receivable' | 'Payable'
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'currency'],
    filters: { accountType: type, isGroup: false, disabled: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; currency?: string }[];
  const company = companyCurrency(fyo);
  return rows
    .filter((r) => !r.currency || r.currency === company)
    .map((r) => r.name);
}

/**
 * A party's receivable or payable account, checked: a leaf, enabled account
 * of the role's type (Receivable for a customer, Payable for a supplier,
 * either for Both), in the party's currency or, issue 276, the company's:
 * a party in another currency has its invoices on the company's own account
 * (only journal entries post to one in another currency). Returns the
 * account's name.
 */
export async function checkPartyAccount(
  fyo: Fyo,
  party: { role: string; currency?: string | null; name: string },
  value: string,
  field: string
): Promise<string> {
  const acc = await leafAccount(fyo, value, field);
  const role = party.role;
  const want =
    role === 'Customer'
      ? ['Receivable']
      : role === 'Supplier'
      ? ['Payable']
      : ['Receivable', 'Payable'];
  if (!want.includes(String(acc.accountType ?? '')))
    throw fieldError(
      field,
      `"${acc.name}" is ${
        acc.accountType ? `a ${acc.accountType}` : 'an untyped'
      } account; a ${role.toLowerCase()}'s account is ${want.join(' or ')}`
    );
  const company = companyCurrency(fyo);
  const partyCurrency = party.currency || company;
  const accountCurrency = acc.currency || company;
  if (partyCurrency !== accountCurrency && accountCurrency !== company)
    throw fieldError(
      field,
      `"${acc.name}" is in ${accountCurrency}; ${party.name} is in ${partyCurrency}`
    );
  return acc.name;
}

/* ------------------------------------------------------------------ */
/* update_party_account                                                 */
/* ------------------------------------------------------------------ */

const partyAccountInput = s.object({
  ...writeFields,
  party: s.string({
    max: 200,
    description: 'The party (customer or supplier).',
  }),
  account: s.string({
    max: 200,
    description:
      "Its receivable account (a customer), payable account (a supplier), either for Both: a leaf, enabled account of that type, in the company's currency (its invoices post to it, whatever currency they are in) or the party's. Its new invoices post to it; posted ones keep theirs.",
  }),
});

export const updatePartyAccountTool: WriteTool = {
  name: 'update_party_account',
  kind: 'write',
  description:
    "#21: set a party's receivable or payable account (Party.defaultAccount), the one its new invoices post to (a till sale needs its customer's). Refused: a group or disabled account, an account of another type (Receivable for a customer, Payable for a supplier), a currency that is neither the company's nor the party's. Posted invoices keep theirs. Audited (SettingChanged).",
  input: partyAccountInput,
  async run(ctx, input: InferShape<typeof partyAccountInput.shape>, call) {
    const { fyo } = ctx;
    if (!(await fyo.db.exists('Party', input.party)))
      throw new AgentToolError(
        'NOT_FOUND',
        `Party "${input.party}" does not exist`,
        {
          field: 'party',
        }
      );
    const party = (await fyo.db.get('Party', input.party)) as Record<
      string,
      unknown
    >;
    const account = await checkPartyAccount(
      fyo,
      {
        role: String(party.role),
        currency: (party.currency as string) || null,
        name: input.party,
      },
      input.account,
      'account'
    );
    const before = { defaultAccount: (party.defaultAccount as string) || null };
    const after = { defaultAccount: account };
    if (before.defaultAccount === after.defaultAccount)
      return {
        result: {
          party: input.party,
          defaultAccount: account,
          changed: false,
        },
        reference: { schemaName: 'Party', name: input.party },
      };
    const auditRecord = await withDbTransaction(fyo, async () => {
      const doc = await fyo.doc.getDoc('Party', input.party, {
        skipDocumentCache: true,
      });
      await doc.setAndSync({ defaultAccount: account });
      return recordConfigAudit(fyo, {
        tool: 'update_party_account',
        kind: 'SettingChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'Party',
        targetName: input.party,
        before,
        after,
      });
    });
    return {
      result: {
        party: input.party,
        defaultAccount: account,
        before: before.defaultAccount,
        changed: true,
        auditRecord,
      },
      reference: { schemaName: 'Party', name: input.party },
    };
  },
};

/* ------------------------------------------------------------------ */
/* set_till_settings                                                    */
/* ------------------------------------------------------------------ */

const tillInput = s.object({
  ...writeFields,
  till: s.optional(
    s.string({
      max: 140,
      description: `The till (a POS profile). Default: the one there is, or a new "${MAIN_TILL}".`,
    })
  ),
  customer: s.optional(
    s.nullable(
      s.string({ max: 200 }),
      "The till's default (walk-in) customer: a Customer or Both party with a receivable account. null clears it."
    )
  ),
  location: s.optional(
    s.string({
      max: 200,
      description: 'Where its stock is sold from (a Location).',
    })
  ),
  weightBarcode: s.optional(
    s.nullable(
      s.object({
        prefix: s.string({
          min: 1,
          max: 4,
          description: 'The digits a weight barcode starts with, e.g. "21".',
        }),
        itemCodeDigits: s.int({
          min: 1,
          max: 10,
          description: 'Digits of the item code after the prefix.',
        }),
        weightDigits: s.int({
          min: 1,
          max: 10,
          description: 'Digits of the weight (grams) after the item code.',
        }),
      }),
      'The weight-barcode format (prefix, item code digits, weight digits); null turns weight barcodes off.'
    )
  ),
  cashAccount: s.optional(
    s.string({
      max: 200,
      description: "The till's cash account (a leaf Cash account).",
    })
  ),
  cashSurplusAccount: s.optional(
    s.string({ max: 200, description: 'Where a count over expected goes.' })
  ),
  cashShortageAccount: s.optional(
    s.string({ max: 200, description: 'Where a count short of expected goes.' })
  ),
  paymentMethods: s.optional(
    s.array(
      s.object({
        method: s.string({
          max: 140,
          description: 'A payment method, e.g. "Bank" or "Card".',
        }),
        account: s.string({
          max: 200,
          description: 'Its account: a leaf, enabled Bank or Cash account.',
        }),
      }),
      { min: 1, max: 20 }
    )
  ),
  cardClearing: s.optional(
    s.object({
      method: s.optional(
        s.string({
          min: 1,
          max: 60,
          description: `The card method's name (default "${CARD_METHOD}"); a second processor is a second method, e.g. "${CARD_METHOD} (Processor B)", with its own clearing account. A card method only: Cash, Bank, Transfer and cash methods are refused (NOT_A_CARD_METHOD).`,
        })
      ),
      on: s.boolean(
        'true: card takings wait on a clearing account until the payout reaches the bank. Makes the clearing account, the fee account and the method the company lacks; reuses what is there.'
      ),
    })
  ),
});

type TillInput = InferShape<typeof tillInput.shape>;

/**
 * #74 (agent r201b): what turning card clearing on did, in the owner's
 * words: the accounts and the method, made or found, and what to know.
 */
function cardClearingAnswer(r: CardClearingResult) {
  const notes: string[] = [];
  if (r.chart === 'vn-tt99' && r.clearing.accountNumber === '113')
    notes.push(
      `${r.clearing.name} already has the type Bank, so it is the card clearing account itself: card takings wait on it, and no sub-account was made under it.`
    );
  if (r.clearing.parentMadeGroup)
    notes.push(
      `${r.clearing.parentMadeGroup} had no postings of its own, so it is now a heading, with ${r.clearing.name} under it.`
    );
  if (!r.method.onClearing && r.method.created)
    notes.push(
      `The method "${r.method.name}" was made and, as paymentMethods asked, posts to ${
        r.method.account ?? 'no account'
      }, not to ${r.clearing.name}: card sales with it won't wait on the clearing account.`
    );
  else if (!r.method.onClearing)
    notes.push(
      `The method "${r.method.name}" was already there and posts to ${
        r.method.account ?? 'no account'
      }; it was left as it is. To take card sales on ${
        r.clearing.name
      }, set paymentMethods [{ method: "${r.method.name}", account: "${
        r.clearing.name
      }" }] (refused while a till session holds its draft payments).`
    );
  if (r.chart === 'us-nonprofit')
    notes.push(
      `Card fees post to ${r.fees.name}. Fees on donations may be fundraising costs: your preparer can reclassify them when preparing the Form 990.`
    );
  notes.push(
    'Card takings from before stay on the account they posted to; moving them is a journal entry, if you want one.'
  );
  return {
    on: true,
    method: r.method,
    clearingAccount: r.clearing,
    feeAccount: r.fees,
    notes,
  };
}

export const setTillSettingsTool: WriteTool = {
  name: 'set_till_settings',
  kind: 'write',
  description: `#21: the till's settings a shop needs, without touching the database: its default customer and location (on the till's POS profile: the one there is, or a new "${MAIN_TILL}"), the weight-barcode format, its cash and over/short accounts, each payment method's account, and card clearing (#74, agent r201b: \`cardClearing: { on: true, method? }\` makes the card clearing account, the fee account and the "${CARD_METHOD}" method the company lacks, per its chart, and reuses what is there; an existing method is never moved, and the answer says where it posts). Each is checked (a Customer with a receivable account; a Location; leaf, enabled accounts of the right type) and nothing is saved if one fails. A first profile is refused while the company's unnamed till has a session not posted (close and post it first). Audited (SettingChanged). Returns the till as the tills view shows it.`,
  input: tillInput,
  async run(ctx, input: TillInput, call) {
    const { fyo } = ctx;
    const issues: FieldIssue[] = [];
    const profiles = (
      (await fyo.db.getAllRaw(ModelNameEnum.POSProfile, {
        fields: ['name'],
      })) as { name: string }[]
    ).map((r) => r.name);
    const till =
      input.till ??
      (profiles.length === 1
        ? profiles[0]
        : profiles.length
        ? null
        : MAIN_TILL);
    if (!till) {
      throw fieldError(
        'till',
        `there are ${profiles.length} tills (${profiles.join(', ')}); name one`
      );
    }
    const creating = !profiles.includes(till);
    // #74 (agent r201b): card clearing alone, in a company with no till
    // profile yet, makes none (a profile needs a location): the company's
    // unnamed till offers the method as it offers every other.
    // agent r218: the card method as stored, whatever case it was asked in.
    const cardAsked = input.cardClearing?.method ?? CARD_METHOD;
    const cardMatch = await methodMatch(fyo, cardAsked);
    if (input.cardClearing?.on && cardMatch && 'ambiguous' in cardMatch)
      throw ambiguousMethod('cardClearing.method', cardAsked, cardMatch.ambiguous);
    const cardMethod = cardMatch && 'name' in cardMatch ? cardMatch.name : cardAsked;
    const noProfile =
      creating &&
      !!input.cardClearing &&
      ([
        'till',
        'customer',
        'location',
        'weightBarcode',
        'cashAccount',
        'cashSurplusAccount',
        'cashShortageAccount',
        'paymentMethods',
      ] as (keyof TillInput)[]).every((k) => input[k] === undefined);

    // Check everything first.
    // agent r203 (agent-verify r147 S4-1): a new profile needs its
    // location; without one the core said only "Value missing for
    // Inventory".
    if (creating && !noProfile && !input.location)
      issues.push({
        field: 'location',
        message: `a new till ("${till}", a POS profile) needs a location for the stock it sells, and there is no till yet: name one in \`location\` (list_locations shows them; create_location makes one), in this call or a first one with the till's other settings`,
      });
    if (input.customer) {
      const p = (await fyo.db.exists('Party', input.customer))
        ? ((await fyo.db.get('Party', input.customer)) as Record<
            string,
            unknown
          >)
        : null;
      if (!p)
        issues.push({
          field: 'customer',
          message: `party "${input.customer}" does not exist`,
        });
      else if (!['Customer', 'Both'].includes(String(p.role)))
        issues.push({
          field: 'customer',
          message: `"${input.customer}" is a ${String(p.role)}, not a customer`,
        });
      else if (!p.defaultAccount)
        issues.push({
          field: 'customer',
          message: `"${input.customer}" has no receivable account: set one with update_party_account`,
        });
    }
    if (
      input.location &&
      !(await fyo.db.exists(ModelNameEnum.Location, input.location))
    )
      issues.push({
        field: 'location',
        message: `location "${input.location}" does not exist`,
      });
    if (input.weightBarcode && !/^\d+$/.test(input.weightBarcode.prefix))
      issues.push({ field: 'weightBarcode.prefix', message: 'digits only' });
    // lead r69 (verifier-2 r72 note 2): items whose barcode the till would
    // read as a weight barcode under the new settings could never be found
    // by it. Refused, naming them; nothing saved.
    if (input.weightBarcode) {
      const rule = input.weightBarcode;
      const swallowed = (
        (await fyo.db.getAllRaw(ModelNameEnum.Item, {
          fields: ['name', 'barcode'],
          orderBy: 'name',
          order: 'asc',
        })) as { name: string; barcode: string | null }[]
      ).filter((r) => r.barcode && readsAsWeightBarcode(r.barcode, rule));
      if (swallowed.length)
        issues.push({
          field: 'weightBarcode',
          message: `${swallowed.length} item(s) have a barcode the till would read as a weight barcode (prefix ${rule.prefix}, ${rule.prefix.length + rule.itemCodeDigits + rule.weightDigits} digits): ${swallowed
            .slice(0, 20)
            .map((r) => `${r.name} (${String(r.barcode)})`)
            .join(', ')}${
            swallowed.length > 20 ? `, and ${swallowed.length - 20} more` : ''
          }. Give them other barcodes with update_item first.`,
        });
    }
    // lead r63 (verifier-2 r67 note 3): weight barcodes on, or a new
    // itemCodeDigits, while items carry an item code of another length:
    // no weight scan could find them. Refused, naming them; fix them with
    // update_item first.
    if (input.weightBarcode) {
      const digits = input.weightBarcode.itemCodeDigits;
      const misfits = (
        (await fyo.db.getAllRaw(ModelNameEnum.Item, {
          fields: ['name', 'itemCode'],
          orderBy: 'name',
          order: 'asc',
        })) as { name: string; itemCode: string | null }[]
      ).filter((r) => r.itemCode && r.itemCode.length !== digits);
      if (misfits.length)
        issues.push({
          field: 'weightBarcode.itemCodeDigits',
          message: `${
            misfits.length
          } item(s) have an item code that isn't ${digits} digits: ${misfits
            .slice(0, 20)
            .map((r) => `${r.name} (${String(r.itemCode)})`)
            .join(', ')}${
            misfits.length > 20 ? `, and ${misfits.length - 20} more` : ''
          }. Change or clear them with update_item first.`,
        });
    }
    const accounts: Record<string, string> = {};
    for (const [field, types] of [
      ['cashAccount', ['Cash']],
      ['cashSurplusAccount', null],
      ['cashShortageAccount', null],
    ] as [keyof TillInput, string[] | null][]) {
      const v = input[field] as string | undefined;
      if (!v) continue;
      const res = await resolveAccountRef(fyo, v);
      if (!res.ok) {
        issues.push({ field, message: res.message });
        continue;
      }
      const type = (await fyo.getValue(
        ModelNameEnum.Account,
        res.name,
        'accountType'
      )) as string;
      if (types && !types.includes(type))
        issues.push({
          field,
          message: `"${res.name}" is not a ${types.join(' or ')} account`,
        });
      else accounts[field] = res.name;
    }
    const methods: { method: string; account: string }[] = [];
    const later: { i: number; method: string; account: string }[] = [];
    // agent r202 (verifier r146 S4-1): the card method this call's
    // cardClearing makes may be given its account in the same call; it is
    // made (type Bank) before paymentMethods are saved.
    const madeHere = (name: string) =>
      !!input.cardClearing?.on && name.trim().toLowerCase() === cardMethod.trim().toLowerCase();
    // agent r218: each method as stored, whatever case it was given in.
    const askedMethods = [];
    for (const [i, m] of (input.paymentMethods ?? []).entries()) {
      if (madeHere(m.method)) {
        askedMethods.push({ ...m, method: cardMethod });
        continue;
      }
      const match = await methodMatch(fyo, m.method);
      if (match && 'ambiguous' in match) throw ambiguousMethod(`paymentMethods[${i}].method`, m.method, match.ambiguous);
      askedMethods.push({ ...m, method: match ? match.name : m.method });
    }
    for (const [i, m] of askedMethods.entries()) {
      if (madeHere(m.method) && !(await fyo.db.exists(ModelNameEnum.PaymentMethod, m.method))) {
        const res = await resolveAccountRef(fyo, m.account);
        if (!res.ok) {
          // Perhaps the clearing account this call makes: resolved once
          // card clearing has made it.
          later.push({ i, method: m.method.trim(), account: m.account });
          continue;
        }
        const at = (await fyo.getValue(ModelNameEnum.Account, res.name, 'accountType')) as string;
        if (!['Bank', 'Cash'].includes(at))
          issues.push({
            field: `paymentMethods[${i}].account`,
            message: `"${res.name}" is not a Bank or Cash account`,
          });
        else methods.push({ method: m.method.trim(), account: res.name });
        continue;
      }
      if (!(await fyo.db.exists(ModelNameEnum.PaymentMethod, m.method))) {
        issues.push({
          field: `paymentMethods[${i}].method`,
          message: `payment method "${m.method}" does not exist`,
        });
        continue;
      }
      const type = (await fyo.getValue(
        ModelNameEnum.PaymentMethod,
        m.method,
        'type'
      )) as string;
      if (type === 'Cash') {
        issues.push({
          field: `paymentMethods[${i}].method`,
          message: `"${m.method}" is a cash method: it takes the till's cash account (cashAccount)`,
        });
        continue;
      }
      const res = await resolveAccountRef(fyo, m.account);
      if (!res.ok) {
        issues.push({
          field: `paymentMethods[${i}].account`,
          message: res.message,
        });
        continue;
      }
      const at = (await fyo.getValue(
        ModelNameEnum.Account,
        res.name,
        'accountType'
      )) as string;
      if (!['Bank', 'Cash'].includes(at))
        issues.push({
          field: `paymentMethods[${i}].account`,
          message: `"${res.name}" is not a Bank or Cash account`,
        });
      else methods.push({ method: m.method, account: res.name });
    }
    // #74 (agent r201b): card clearing is turned on, not off. Its account
    // keeps the takings until they are paid out, so there is no switch
    // back: the card method is moved with paymentMethods.
    if (input.cardClearing && !input.cardClearing.on)
      issues.push({
        field: 'cardClearing.on',
        message: `card clearing isn't turned off here: its account keeps the card takings until they are paid out (draft_card_payout). To take card sales somewhere else, move the card method with paymentMethods [{ method: "${
          input.cardClearing.method ?? CARD_METHOD
        }", account }] (refused while a till session holds its draft payments).`,
      });
    if (issues.length) throw validationError(issues);
    // agent r202 (lead's decision on verifier r146 S3-1): card clearing takes
    // a card method only: "Card", or a new one for a second processor. The
    // methods every company starts with and any cash method are refused
    // before anything is made: a bank transfer or cash isn't card money,
    // and "Bank" on a clearing account would break its reconciliation.
    if (input.cardClearing?.on) {
      const name = cardMethod.trim();
      // agent r218: asked under another case than the method's own.
      const askedAs = cardAsked.trim() !== name ? cardAsked.trim() : null;
      const isDefault = SETUP_METHODS.includes(name.toLowerCase());
      const type = (await fyo.db.exists(ModelNameEnum.PaymentMethod, name))
        ? ((await fyo.getValue(ModelNameEnum.PaymentMethod, name, 'type')) as string)
        : null;
      if (isDefault || type === 'Cash')
        throw new AgentToolError(
          'VALIDATION_ERROR',
          `cardClearing.method: ${
            askedAs && !isDefault
              ? `"${askedAs}" is the existing method "${name}" (names match whatever their case), which takes cash, so it isn't a card method`
              : `"${askedAs ?? name}" isn't a card method: ${
                  isDefault
                    ? 'it is one of the methods every company starts with (Cash, Bank, Transfer)'
                    : 'it takes cash'
                }`
          }. Card clearing is for card takings only: a bank transfer or cash isn't card money, and moving such a method onto a clearing account would break its bank reconciliation. Leave method out to use "${CARD_METHOD}", or name a new method for a second card processor, e.g. "${CARD_METHOD} (Processor B)". Nothing was changed.`,
          {
            field: 'cardClearing.method',
            reason: 'NOT_A_CARD_METHOD',
            method: name,
            ...(askedAs ? { asked: askedAs } : {}),
          }
        );
    }
    // #74 (agent r200, plan §5): a method's account re-pointed while a till
    // session holds draft payments with it would leave that session's
    // payments on two accounts. Refused until those sessions are posted.
    for (const m of methods) {
      // Made by this call's cardClearing: no payments with it yet.
      if (!(await fyo.db.exists(ModelNameEnum.PaymentMethod, m.method)))
        continue;
      const current = (await fyo.getValue(
        ModelNameEnum.PaymentMethod,
        m.method,
        'account'
      )) as string | null;
      if ((current || null) === m.account) continue;
      const drafts = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
        fields: ['name', 'tillSession'],
        filters: {
          paymentMethod: m.method,
          submitted: false,
          cancelled: false,
        },
      })) as { name: string; tillSession: string | null }[];
      const sessions = [
        ...new Set(drafts.map((d) => d.tillSession).filter(Boolean)),
      ].sort() as string[];
      if (sessions.length)
        throw new AgentToolError(
          'CONFLICT',
          `Payment method "${m.method}" has draft payments in till session${
            sessions.length > 1 ? 's' : ''
          } ${sessions.join(', ')}, not posted: moving it to ${
            m.account
          } now would put that session's payments on two accounts. Close and post ${
            sessions.length > 1 ? 'those sessions' : 'that session'
          } first. Nothing was changed.`,
          {
            field: 'paymentMethods',
            reason: 'METHOD_IN_OPEN_SESSION',
            method: m.method,
            sessions,
          }
        );
    }
    if (creating && !input.till && !noProfile) {
      const open = await unpostedSessionsOf(fyo, null);
      if (open.length)
        throw new AgentToolError(
          'CONFLICT',
          `The company's till has session ${open[0].name} not posted (${open[0].status}); a "${MAIN_TILL}" profile would be a second till. Close and post it first.`,
          { field: 'till', reason: 'TILL_SESSION_OPEN', session: open[0].name }
        );
    }

    let card: CardClearingResult | null = null;
    const auditRecord = await withDbTransaction(fyo, async () => {
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      // #74 (agent r201b): card clearing, in this transaction, so a refusal
      // later saves nothing. An existing method is left as it is.
      if (input.cardClearing?.on) {
        const method = cardMethod;
        const was = (await fyo.db.exists(ModelNameEnum.PaymentMethod, method))
          ? ((await fyo.getValue(
              ModelNameEnum.PaymentMethod,
              method,
              'account'
            )) as string | null) || null
          : null;
        try {
          card = await ensureCardClearingAccounts(fyo, method);
        } catch (e) {
          if (!(e instanceof CardClearingError)) throw e;
          if (e.code === 'BAD_METHOD')
            throw fieldError('cardClearing.method', e.message);
          throw new AgentToolError('BUSINESS_RULE_VIOLATION', e.message, {
            field: 'cardClearing',
            reason: e.code,
            ...(e.account ? { account: e.account } : {}),
          });
        }
        before.cardClearing = { method, account: was };
        for (const l of later) {
          const res = await resolveAccountRef(fyo, l.account);
          const at = res.ok
            ? ((await fyo.getValue(ModelNameEnum.Account, res.name, 'accountType')) as string)
            : null;
          if (!res.ok || !['Bank', 'Cash'].includes(at ?? ''))
            throw fieldError(
              `paymentMethods[${l.i}].account`,
              `${
                res.ok ? `"${res.name}" is not a Bank or Cash account` : res.message
              }. To put "${l.method}" on an account card clearing makes, turn card clearing on first, then set its account. Nothing was changed.`
            );
          methods.push({ method: l.method, account: res.name });
        }
        after.cardClearing = {
          method: card.method.name,
          account: card.method.account,
          clearingAccount: card.clearing.name,
          feeAccount: card.fees.name,
          made: [
            ...(card.clearing.created ? [card.clearing.name] : []),
            ...(card.fees.created ? [card.fees.name] : []),
            ...(card.method.created ? [`method ${card.method.name}`] : []),
          ],
        };
      }
      // The profile: customer and location.
      if (
        !noProfile &&
        (creating || input.customer !== undefined || input.location)
      ) {
        const profile: Doc = creating
          ? fyo.doc.getNewDoc(ModelNameEnum.POSProfile, { name: till })
          : await fyo.doc.getDoc(ModelNameEnum.POSProfile, till, {
              skipDocumentCache: true,
            });
        before.customer = creating
          ? null
          : (profile.posCustomer as string) || null;
        before.location = creating
          ? null
          : (profile.inventory as string) || null;
        if (input.customer !== undefined)
          await profile.set('posCustomer', input.customer);
        if (input.location) await profile.set('inventory', input.location);
        await profile.sync();
        after.customer = (profile.posCustomer as string) || null;
        after.location = (profile.inventory as string) || null;
      }
      // POSSettings: weight barcode and accounts.
      const pos = fyo.singles.POSSettings!;
      await pos.load();
      const posChange: Record<string, unknown> = {};
      if (input.weightBarcode !== undefined) {
        before.weightBarcode = pos.weightEnabledBarcode
          ? {
              prefix: String(pos.weightBarcodePrefix ?? ''),
              itemCodeDigits: Number(pos.itemCodeDigits ?? 0),
              weightDigits: Number(pos.itemWeightDigits ?? 0),
            }
          : null;
        if (input.weightBarcode === null)
          posChange.weightEnabledBarcode = false;
        else
          Object.assign(posChange, {
            weightEnabledBarcode: true,
            weightBarcodePrefix: input.weightBarcode.prefix,
            itemCodeDigits: input.weightBarcode.itemCodeDigits,
            itemWeightDigits: input.weightBarcode.weightDigits,
          });
        after.weightBarcode = input.weightBarcode;
      }
      for (const [field, name] of Object.entries(accounts)) {
        before[field] = (pos[field] as string) || null;
        posChange[field] = name;
        after[field] = name;
      }
      if (Object.keys(posChange).length) {
        // POSSettings requires its cash and receivable accounts before any
        // save: an unset one takes the till's cash account (as a session
        // finds it) and the company's one Receivable account.
        if (!pos.cashAccount && !posChange.cashAccount)
          posChange.cashAccount = await tillCashAccount(fyo);
        if (!pos.defaultAccount) {
          const receivable = await companyPartyAccount(fyo, 'Receivable');
          if (!receivable)
            throw new AgentToolError(
              'VALIDATION_ERROR',
              "POSSettings needs a receivable account and the company has none, or several: set one customer's with update_party_account and try again",
              { field: 'customer' }
            );
          posChange.defaultAccount = receivable;
        }
        await pos.setAndSync(posChange as DocValueMap);
      }
      for (const m of methods) {
        const doc = await fyo.doc.getDoc(
          ModelNameEnum.PaymentMethod,
          m.method,
          { skipDocumentCache: true }
        );
        before[`paymentMethods.${m.method}`] = (doc.account as string) || null;
        await doc.setAndSync('account', m.account);
        after[`paymentMethods.${m.method}`] = m.account;
      }
      return recordConfigAudit(fyo, {
        tool: 'set_till_settings',
        kind: 'SettingChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: noProfile
          ? ModelNameEnum.PaymentMethod
          : ModelNameEnum.POSProfile,
        targetName: noProfile ? cardMethod : till,
        before,
        after,
      });
    });
    // agent r202 (S4-1): paymentMethods in the same call may have given the
    // card method another account: the answer says where it posts now.
    const cardNow = card as CardClearingResult | null;
    if (cardNow) {
      const account =
        ((await fyo.getValue(
          ModelNameEnum.PaymentMethod,
          cardNow.method.name,
          'account'
        )) as string | null) || null;
      cardNow.method.account = account;
      cardNow.method.onClearing = account === cardNow.clearing.name;
    }
    const { tills } = await tillsView(fyo);
    return {
      result: {
        till:
          tills.find((x) => x.name === (noProfile ? null : till)) ?? null,
        created: creating && !noProfile,
        ...(card ? { cardClearing: cardClearingAnswer(card) } : {}),
        auditRecord,
      },
      reference: noProfile
        ? { schemaName: ModelNameEnum.PaymentMethod, name: cardMethod }
        : { schemaName: ModelNameEnum.POSProfile, name: till },
    };
  },
};
