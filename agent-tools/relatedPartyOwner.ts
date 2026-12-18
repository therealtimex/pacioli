/**
 * Pacioli (#111, task vn11, a preview): the owner marks a related party
 * (models/regionalModels/vn/relatedParties.ts) on the Related parties page.
 *
 * `POST /api/approvals/settings` with `relatedParty {party, relationship?,
 * also?, since?, until?}`, the settings' owner gate (a named approver gets
 * OWNER_ONLY, a viewer VIEWER_NOT_ALLOWED, the agent key FORBIDDEN). Only
 * the keys given change, null clears one; clearing the relationship clears
 * the other relationships and both dates (the core refuses either without
 * one). No agent tool writes it.
 *
 * A parent or owner is often no customer or supplier yet: with `addParty`,
 * the save adds the party too (role Both, as create_party makes one), by the
 * same name check, in the same transaction. Only with a relationship.
 *
 * A change is one approver action and one RelatedPartyChanged AuditRecord
 * tied to it, in one transaction with the party; nothing changed records
 * nothing. Nothing is posted and no figure on 03/TNDN moves: the interest
 * cap shows beside the form for a year the party was related in.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { companyTimeZone, companyToday, dateIn } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import { fiscalYearOf } from 'models/fiscalYear';
import {
  letterOf,
  RELATED_PARTY_CHOICES,
  relatedAlsoOf,
  relatedAlsoText,
  RelatedPartyLetter,
  relatedInPeriod,
} from 'models/regionalModels/vn/relatedParties';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { AgentToolError, fieldError } from './errors';
import { NO_REASON_GIVEN } from './fctTermsOwner';
import { ledgerDateToISO } from './money';
import { nameTakenMessage, partyNameTakenBy } from './partyNames';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';
import { CIT_RETURN_FROM_YEAR } from './tools/citReturn';

export const SET_RELATED_PARTY_ACTION = 'set_related_party';
const PREFIX = 'relatedParty.';
type Row = Record<string, unknown>;

export interface RelatedPartyTerms {
  relationship: RelatedPartyLetter | null;
  /** The other points that also apply, in the Decree's order. */
  also: RelatedPartyLetter[];
  since: string | null;
  until: string | null;
}

export interface RelatedPartyChange {
  relationship?: string | null;
  also?: string[] | null;
  since?: string | null;
  until?: string | null;
}

const hasFields = (fyo: Fyo) =>
  !!fyo.schemaMap.Party?.fields.some((f) => f.fieldname === 'relatedParty');

const day = (v: unknown) =>
  storedCalendarDate(v as Date | string | null | undefined) || null;

const termsOf = (r: Row): RelatedPartyTerms => ({
  relationship: (r.relatedParty as RelatedPartyLetter) || null,
  also: relatedAlsoOf(r.relatedAlso),
  since: day(r.relatedSince),
  until: day(r.relatedUntil),
});

export interface RelatedPartyResult {
  party: string;
  before: RelatedPartyTerms;
  after: RelatedPartyTerms;
  /** The party was added by this save. */
  added: boolean;
  changed: boolean;
  actionId: string | null;
  auditRecord: string | null;
}

export async function setRelatedPartyByOwner(
  fyo: Fyo,
  input: { party: string; addParty?: boolean } & RelatedPartyChange,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<RelatedPartyResult> {
  if (!hasFields(fyo))
    throw fieldError(
      'relatedParty',
      'Related parties are for a company in Vietnam. Nothing was saved.',
      'BUSINESS_RULE_VIOLATION'
    );
  const party = String(input.party ?? '').trim();
  const { relationship, also, since, until } = input;
  const known = !!party && (await fyo.db.exists(ModelNameEnum.Party, party));
  const added = !!party && !known && input.addParty === true;
  if (added) {
    if (!relationship)
      throw fieldError(
        `${PREFIX}relationship`,
        `Choose how ${party} is related: only a related party is added here. Nothing was saved.`
      );
    const holder = await partyNameTakenBy(fyo, party);
    if (holder)
      throw new AgentToolError(
        'CONFLICT',
        `${nameTakenMessage(party, holder)}. Nothing was saved.`,
        { field: `${PREFIX}party`, existing: holder }
      );
  } else if (!known)
    throw fieldError(
      `${PREFIX}party`,
      `There's no customer or supplier named ${
        party || '(none)'
      }. Nothing was saved.`,
      'NOT_FOUND'
    );
  if (
    relationship === undefined &&
    also === undefined &&
    since === undefined &&
    until === undefined
  )
    throw fieldError(
      `${PREFIX}relationship`,
      'Give at least one of relationship, also, since, until.'
    );
  const twice = (also ?? []).find((x, i, all) => all.indexOf(x) !== i);
  if (twice)
    throw fieldError(
      `${PREFIX}also`,
      `(${letterOf(
        twice as RelatedPartyLetter
      )}) is given twice. Give it once. Nothing was saved.`
    );
  const doc = added
    ? fyo.doc.getNewDoc(ModelNameEnum.Party, {}, false)
    : await fyo.doc.getDoc(ModelNameEnum.Party, party, {
        skipDocumentCache: true,
      });
  if (added) {
    await doc.set('name', party);
    await doc.set('role', 'Both');
  }
  const read = () =>
    termsOf({
      relatedParty: doc.get('relatedParty'),
      relatedAlso: doc.get('relatedAlso'),
      relatedSince: doc.get('relatedSince'),
      relatedUntil: doc.get('relatedUntil'),
    });
  const before = read();
  // Unmarked: its dates and other relationships go with it, unless this same
  // save gives one (the core then refuses it).
  const cleared = relationship === null;
  const after: RelatedPartyTerms = {
    relationship:
      relationship === undefined
        ? before.relationship
        : (relationship as RelatedPartyLetter | null),
    also:
      also === undefined
        ? cleared
          ? []
          : before.also
        : relatedAlsoOf((also ?? []).join(',')),
    since: since === undefined ? (cleared ? null : before.since) : since,
    until: until === undefined ? (cleared ? null : before.until) : until,
  };
  if (JSON.stringify(after) === JSON.stringify(before))
    return {
      party,
      before,
      after,
      added: false,
      changed: false,
      actionId: null,
      auditRecord: null,
    };
  return await withDbTransaction(fyo, async () => {
    await doc.set('relatedParty', after.relationship);
    await doc.set('relatedAlso', relatedAlsoText(after.also));
    await doc.set('relatedSince', after.since);
    await doc.set('relatedUntil', after.until);
    try {
      await doc.sync();
    } catch (err) {
      // Only the core's refusal is a field error; its words as they are.
      if (!(err instanceof ValidationError)) throw err;
      const field = /^Related until/.test(err.message)
        ? 'until'
        : /^Related since/.test(err.message)
        ? 'since'
        : /^Other relationships/.test(err.message)
        ? 'also'
        : 'relationship';
      throw fieldError(`${PREFIX}${field}`, err.message);
    }
    const actionId = await recordApproverAction(fyo, {
      action: SET_RELATED_PARTY_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { party, before, after, ...(added ? { added } : {}) },
    });
    const auditRecord = `approver-action:${actionId}#${party}`;
    await fyo.doc
      .getNewDoc(ModelNameEnum.AuditRecord, {
        name: auditRecord,
        run: `approver-action:${actionId}`,
        source: SET_RELATED_PARTY_ACTION,
        kind: 'RelatedPartyChanged',
        referenceType: APPROVER_ACTION,
        referenceName: actionId,
        targetType: ModelNameEnum.Party,
        targetName: party,
        before: JSON.stringify(before),
        after: JSON.stringify(after),
        note: `${SET_RELATED_PARTY_ACTION} by ${who.approverId} (owner): ${who.reason}`,
      })
      .sync();
    return {
      party,
      before,
      after,
      added,
      changed: true,
      actionId,
      auditRecord,
    };
  });
}

/* ------------------------------------------------------------------ */
/* The page's read (the owner and an approver; not a viewer)            */
/* ------------------------------------------------------------------ */

export interface RelatedPartiesView {
  parties: (RelatedPartyTerms & {
    party: string;
    lastChange: {
      on: string | null;
      by: string | null;
      reason: string | null;
    } | null;
  })[];
  /** The points to pick from (not the old 'de'). */
  relationships: readonly RelatedPartyLetter[];
  /**
   * The years that have a CIT return to open (03/TNDN's first year to this
   * one, with something posted), and who was related in each: the cap shows
   * for a year with one. The page says before a save which years change.
   */
  citYears: { year: string; from: string; to: string; related: string[] }[];
}

export async function relatedPartiesView(
  fyo: Fyo
): Promise<RelatedPartiesView> {
  if (!hasFields(fyo))
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      'Related parties are for a company in Vietnam.',
      { reason: 'RELATED_PARTIES_NOT_VIETNAM' }
    );
  const marked = (
    (await fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: [
        'name',
        'relatedParty',
        'relatedAlso',
        'relatedSince',
        'relatedUntil',
      ],
      filters: { relatedParty: ['not in', ['']] },
    })) as Row[]
  )
    .filter((r) => r.relatedParty)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));

  const actions = new Map<string, Row>();
  const audits = (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['targetName', 'referenceName', 'created'],
    filters: { kind: 'RelatedPartyChanged' },
    orderBy: 'created',
    order: 'asc',
  })) as Row[];
  for (const r of audits) actions.set(String(r.targetName), r);
  const zone = (await companyTimeZone(fyo)).timeZone;
  const parties: RelatedPartiesView['parties'] = [];
  for (const r of marked) {
    const party = String(r.name);
    const audit = actions.get(party);
    const [a] = audit
      ? ((await fyo.db.getAllRaw(APPROVER_ACTION, {
          fields: ['approverId', 'reason'],
          filters: { name: String(audit.referenceName) },
        })) as Row[])
      : [];
    const created = audit?.created
      ? new Date(audit.created as string | Date)
      : null;
    parties.push({
      party,
      ...termsOf(r),
      lastChange: audit
        ? {
            on:
              created && !Number.isNaN(created.getTime())
                ? dateIn(created, zone)
                : null,
            by: (a?.approverId as string) || null,
            reason:
              a?.reason && a.reason !== NO_REASON_GIVEN
                ? String(a.reason)
                : null,
          }
        : null,
    });
  }

  const posted = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
        fields: ['date'],
        filters: { reverted: false },
      })) as Row[]
    ).map((r) => (ledgerDateToISO(r.date as never) ?? '').slice(0, 4))
  );
  const citYears: RelatedPartiesView['citYears'] = [];
  const last = Number((await companyToday(fyo)).slice(0, 4));
  for (let y = CIT_RETURN_FROM_YEAR; y <= last; y++) {
    if (!posted.has(String(y))) continue;
    // get_cit_return refuses a fiscal year that doesn't start 1 January.
    const fy = await fiscalYearOf(fyo, `${y}-12-31`);
    if (fy.start !== `${y}-01-01`) continue;
    citYears.push({
      year: String(y),
      from: fy.start,
      to: fy.end,
      related: parties
        .filter((p) => relatedInPeriod(p, fy.start, fy.end))
        .map((p) => p.party),
    });
  }
  return { parties, relationships: RELATED_PARTY_CHOICES, citYears };
}
