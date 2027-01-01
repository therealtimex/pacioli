/**
 * Issue 385: an approval page built `rules.request.counted.moneyOut` from
 * what the server counted, and showed that key instead of a sentence. Here
 * every value that a rules or approval page builds a key from has words in
 * en, vi and pl.
 *
 * - Each set is a Record keyed by the type the server (or the page's own
 *   library) gives the value: a value added to that type without an entry
 *   here fails the type check; an entry without words fails here.
 * - The lists the pages hold themselves are read from their source.
 * - Every key a page builds from a value is one of these sets, so a new one
 *   fails here until it is added.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import type {
  MayBeNamed,
  RulesPageView,
  OfferedVersion,
  RulesHistoryEntry,
  RulesToConfirmView,
  SignInState,
} from '../../agent-tools/ruleViewTypes';
import type {
  ApprovalAction,
  ClosedOrderView,
  Counted,
  Together,
} from '../../agent-tools/viewTypes';
import type { waitsWordsKey } from '../src/lib/view';
import type { RefusedFile } from '../../server/companies';
import type { RuleNote } from '../src/lib/approvalRules';
import type { personShapeOf } from '../src/lib/credentials';
import type { changeKind } from '../src/lib/fixedAssetWarnings';
import type { Lang } from '../src/lib/i18n';
import { pack } from '../src/locales';

/** Every value of `T`, once: the type check holds it to the type. */
const every = <T extends string>(all: Record<T, true>) =>
  Object.keys(all) as T[];

const ACTIONS = every<ApprovalAction>({
  submit: true,
  cancel: true,
  confirm: true,
});

const page = (file: string) =>
  fs.readFileSync(path.join(__dirname, '../src', file), 'utf8');
const PAGES = [
  'components/RulesOnRequest.vue',
  'components/ApprovalRuleForm.vue',
  'components/RulesToConfirm.vue',
  'pages/ApprovalRules.vue',
  'pages/ApprovalDetail.vue',
  'pages/ApprovalList.vue',
  'pages/SignIn.vue',
].map((f) => ({ f, source: page(f) }));

/** A list a page holds in its source: `['a', 'b']` after `before`. */
function listIn(file: string, before: string): string[] {
  const source = PAGES.find((p) => p.f === file)!.source;
  const at = source.indexOf(before);
  const list = at < 0 ? null : /\[([^\]]*)\]/.exec(source.slice(at));
  return list ? [...list[1].matchAll(/'([A-Za-z_]+)'/g)].map((m) => m[1]) : [];
}

/** Key prefix → every value it is built with. */
const SETS: Record<string, string[]> = {
  // Issue 458: what a return or a cancel leaves on a closed order.
  'closedOrder.': every<ClosedOrderView['kind']>({ back: true, cancel: true }),
  // Issue 414 U3.1: whom an approval waits for, and why.
  'approval.waitsForOwner.': every<ReturnType<typeof waitsWordsKey>>({
    tap: true,
    peopleConfirmed: true,
    noPassword: true,
    newPassphrase: true,
  }),
  'rules.request.counted.': every<Counted['what']>({
    total: true,
    payment: true,
    orderTotal: true,
    debits: true,
    moneyOut: true,
    moneyIn: true,
  }),
  'rules.request.state.': every<Together['documents'][number]['state']>({
    posted: true,
    approved: true,
    pending: true,
    cancelled: true,
    withdrawn: true,
  }),
  'rules.signIn.': every<SignInState>({
    same: true,
    changed: true,
    revoked: true,
    gone: true,
    ends: true,
  }),
  'rules.person.': every<NonNullable<MayBeNamed['not']> | 'gone'>({
    changed: true,
    unchecked: true,
    gone: true,
  }),
  // The page says nothing for `checked`.
  'rules.history.': every<Exclude<RulesHistoryEntry['standing'], 'checked'>>({
    unchecked: true,
    setAside: true,
  }),
  // `older` has two sentences of its own (olderCopy, olderNamed), and
  // `before_passkeys` a page part of its own (issue 360: OlderCompanyFile).
  'rules.confirm.why.': every<
    Exclude<RulesToConfirmView['why'], 'older' | 'before_passkeys'>
  >({
    changed: true,
    cannot_check: true,
    copy_unreadable: true,
    unknown_rule: true,
    passkeys_damaged: true,
  }),
  // Issue 360: why the owner can't change the rules here at all.
  'rules.noChange.': every<NonNullable<RulesPageView['noChange']>>({
    older_file: true,
    no_passkey: true,
  }),
  'rules.confirm.file.': every<NonNullable<RulesToConfirmView['file']>>({
    none: true,
    unsigned: true,
  }),
  'rules.confirm.from.': every<OfferedVersion['from']>({
    file: true,
    copy: true,
  }),
  'rules.note.': every<RuleNote>({
    any: true,
    paysBankCashIn: true,
    paysBankCash: true,
    billTwice: true,
    saleTwice: true,
    orderTwice: true,
    walkIn: true,
    passkey: true,
  }),
  // Issue 387: why main's file was refused, on the sign-in page.
  'signin.mainRefused.': every<RefusedFile['shownAs'] | 'unknown'>({
    whatif_copy: true,
    newer_file: true,
    update_cut_off: true,
    unknown: true,
  }),
  // The sign-in page: a named approver's or a viewer's own key.
  'signin.person.': every<NonNullable<ReturnType<typeof personShapeOf>>>({
    approver: true,
    viewer: true,
  }),
  'rules.check.nobody.': ACTIONS,
  'list.action.': ACTIONS,
  'fixedAssetWarning.changed.': every<
    NonNullable<ReturnType<typeof changeKind>>
  >({ appeared: true, changed: true, gone: true, unavailable: true }),
  'rules.form.': listIn(
    'components/ApprovalRuleForm.vue',
    'v-for="(action, a) in'
  ),
  'rules.limits.': listIn('pages/ApprovalRules.vue', 'v-for="n in ['),
  'rules.check.': listIn('pages/ApprovalRules.vue', 'const stopped'),
};

const LANGS: Lang[] = ['en', 'vi', 'pl'];

test('385: every value a rules or approval page builds a key from has words', (t) => {
  for (const [prefix, values] of Object.entries(SETS)) {
    t.ok(values.length > 0, `${prefix}: its values are read`);
    for (const lang of LANGS) {
      const messages = pack(lang).messages as Record<string, unknown>;
      const missing = values.filter(
        (v) => typeof messages[`${prefix}${v}`] !== 'string'
      );
      t.deepEqual(missing, [], `${lang} ${prefix}*: every one has words`);
    }
  }
  t.end();
});

test('385: every key a page builds from a value is one of the sets', (t) => {
  const built = PAGES.flatMap(({ f, source }) =>
    [...source.matchAll(/t\(\s*`([a-zA-Z.]+\.)\$\{/g)].map((m) => ({
      f,
      prefix: m[1],
    }))
  );
  t.ok(built.length >= 15, `keys built from values read (${built.length})`);
  t.deepEqual(
    built.filter((b) => !(b.prefix in SETS)),
    [],
    'none outside the sets'
  );
  t.end();
});

test('385: the two sentences say the amount', (t) => {
  for (const lang of LANGS)
    for (const what of ['moneyOut', 'moneyIn']) {
      const words = String(
        (pack(lang).messages as Record<string, unknown>)[
          `rules.request.counted.${what}`
        ]
      );
      t.ok(words.includes('{amount}'), `${lang} ${what}: "${words}"`);
    }
  t.end();
});
