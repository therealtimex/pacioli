<script setup lang="ts">
/**
 * Issue 359: Settings → Approval rules, the owner's only. Who has to approve
 * what, by kind of document and amount.
 *
 * - The rules in force, each in words; add, change or remove one. Nothing
 *   is saved until "Check and save", which first asks the server what these
 *   rules would do (POST …/preview): what is approved and couldn't post any
 *   more, what nobody could approve, and how often each rule would have
 *   applied lately. Then a reason, and Save.
 * - Rules that Pacioli can't trust: only the choice which ones apply
 *   (RulesToConfirm). On a computer that hasn't run with them: once, that
 *   these are the ones.
 * - Whose sign-in has to be made again, before a rule is written.
 * - What an older Pacioli approved without the rules, with links.
 * - The versions so far.
 */
import { computed, onMounted, ref } from 'vue';
import type {
  ApprovalRule,
  ApprovedWithoutRules,
  RulesPreview,
  StoppedRequest,
} from '../../../agent-tools/ruleViewTypes';
import {
  bare,
  formHolds,
  OWNER,
  ruleNotes,
  sameRules,
} from '../lib/approvalRules';
import type { RuleToSave } from '../lib/approvalRules';
import { listNames, ownerAct } from '../lib/companies';
import { documentTypeName } from '../lib/docTypes';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { errorWords } from '../lib/pageState';
import { waitingChangeOf } from '../lib/passkeyWords';
import { isRulesChanged } from '../lib/rulesRefused';
import { session, t, tn } from '../lib/session';
import { isVietnam } from '../lib/vatReturn';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import ApprovalRuleForm from '../components/ApprovalRuleForm.vue';
import ApprovalRuleWords from '../components/ApprovalRuleWords.vue';
import OlderCompanyFile from '../components/OlderCompanyFile.vue';
import RulesToConfirm from '../components/RulesToConfirm.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Dialog from '../components/ui/Dialog.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import SettingsGroup from '../components/ui/SettingsGroup.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('rules.title'));
const page = useLoad(async () => (await api.approvalRules(token())).rules);
onMounted(page.load);
const view = computed(() => page.data.value);
/** Issue 360: whether saving starts the asking for passkeys again. */
const passkeys = useLoad(() => api.passkeys(token()));
onMounted(passkeys.load);
const asksAgain = computed(() => {
  const s = passkeys.data.value;
  return !!s?.registered && !s.asking;
});
/** Issue 360: so far no rule asks for one, and these do (PLAN-360 B3). */
const firstWithPasskey = computed(
  () =>
    rules.value.some((r) => r.passkey) && !saved.value.some((r) => r.passkey)
);
const onlyOnePasskey = computed(
  () =>
    passkeys.data.value?.passkeys?.filter(
      (p) => p.counts && p.approverCredential === OWNER
    ).length === 1
);
const notice = ref('');
/** Issue 360: after an older file, whoever was revoked since is looked for. */
const toSignIns = ref(false);
const waits = ref('');
const listState = computed(() =>
  page.error.value && !view.value ? 'error' : !view.value ? 'loading' : 'ready'
);
const from = computed(() => {
  const v = view.value?.inForce;
  return v ? { version: v.version, hash: v.hash } : null;
});

/** By id: the owner, whom a rule may name, and whom the rules know. */
const names = computed(
  () =>
    new Map([
      ...(view.value?.history ?? []).flatMap((h) =>
        h.people.map((p) => [p.id, p.name] as const)
      ),
      ...(view.value?.mayBeNamed ?? []).map((p) => [p.id, p.name] as const),
      ...(view.value?.inForce?.people ?? []).map(
        (p) => [p.id, p.name] as const
      ),
    ])
);
const nameOf = (id: string) =>
  id === OWNER ? t('rules.owner') : names.value.get(id) ?? id;
/** Named by a rule in force, and can't approve with the sign-in they have. */
const without = computed(() => {
  const v = view.value?.inForce;
  if (!v) return [];
  const named = new Set(v.rules.flatMap((r) => r.approvers));
  return v.people.filter((p) => named.has(p.id) && p.signIn !== 'same');
});
/**
 * Issue 375 (lead, after PRODUCTUX-1.md): approved requests that the rules
 * stop now that they count money, as the server lists them.
 */
const newlyWaiting = computed(() => {
  const w = view.value?.newlyCovered?.waiting;
  return w ? w.requests.length + w.more : 0;
});
const newlyWaitingIds = computed(() => {
  const w = view.value?.newlyCovered?.waiting;
  if (!w) return '';
  const ids = w.requests.map((r) => r.id);
  return listNames(
    w.more ? [...ids, t('rules.newlyCovered.more', { count: w.more })] : ids,
    session.lang
  );
});
/** Not named yet, and couldn't be. */
const notYet = computed(() =>
  (view.value?.mayBeNamed ?? []).filter(
    (p) => p.not && !without.value.some((w) => w.id === p.id)
  )
);

// ------------------------------------------------- the rules as edited here
const edited = ref<RuleToSave[] | null>(null);
const saved = computed<ApprovalRule[]>(() => view.value?.inForce?.rules ?? []);
const rules = computed<RuleToSave[]>(() => edited.value ?? saved.value);
const isChanged = computed(
  () => !!edited.value && !sameRules(edited.value, saved.value)
);
/** The rule in the form: its index, `new`, or none. */
const editing = ref<number | 'new' | null>(null);
const change = (list: RuleToSave[]) => {
  edited.value = list;
  editing.value = null;
  notice.value = '';
  toSignIns.value = false;
  waits.value = '';
  checkError.value = '';
};
function edit(at: number | 'new') {
  editing.value = at;
  void focusAfter('#rule-kind-0');
}
function done(rule: RuleToSave) {
  const at = editing.value;
  change(
    at === 'new'
      ? [...rules.value, rule]
      : rules.value.map((r, i) => (i === at ? rule : r))
  );
  void focusAfter('[data-test="rules-check"]');
}
function remove(at: number) {
  change(rules.value.filter((_, i) => i !== at));
  void focusAfter('[data-test="rules-check"]');
}
function discard() {
  edited.value = null;
  editing.value = null;
  checkError.value = '';
}

// ---------------------------------------------------------- check and save
const preview = ref<RulesPreview | null>(null);
const checking = ref(false);
const checkError = ref('');
const reason = ref('');
const tried = ref(false);
const saving = ref(false);
const saveError = ref('');
const body = () => ({ rules: rules.value.map(bare), from: from.value });

/** Refused because the file has other rules now: show those. */
async function readAgain(err: unknown) {
  if (isRulesChanged(err)) await page.load();
}
async function check() {
  checking.value = true;
  checkError.value = '';
  try {
    preview.value = (await api.previewApprovalRules(token(), body())).preview;
    reason.value = '';
    tried.value = false;
    saveError.value = '';
  } catch (err) {
    checkError.value = handleError(err);
    await readAgain(err);
  } finally {
    checking.value = false;
  }
}
async function save() {
  tried.value = true;
  saveError.value = '';
  if (!reason.value.trim()) {
    void focusAfter('#rules-reason');
    return;
  }
  saving.value = true;
  try {
    await api.saveApprovalRules(token(), {
      ...body(),
      ...ownerAct(session.name, reason.value),
    });
    preview.value = null;
    edited.value = null;
    await page.load();
    notice.value = t('rules.saved');
    void focusAfter('[data-test="rules-notice"]');
  } catch (err) {
    const words = handleError(err);
    // Issue 360: it waits for the owner's passkey, so nothing more is done here.
    if (waitingChangeOf(err)) {
      preview.value = null;
      edited.value = null;
      waits.value = words;
      void focusAfter('[data-test="rules-wait"]');
      return;
    }
    saveError.value = words;
    await readAgain(err);
  } finally {
    saving.value = false;
  }
}

/** What every one of the rules should say, once each. */
const notes = computed(() => [
  ...new Set(
    rules.value.flatMap((r) => ruleNotes(r, view.value?.hasTill === true))
  ),
]);
const stopped = computed(() =>
  (['wouldBlock', 'forNobody'] as const).filter(
    (k) => preview.value?.[k].requests.length
  )
);
const requestText = (r: StoppedRequest) =>
  `${r.id}: ${documentTypeName(t, r.schemaName)} ${r.name}`;
const lookBackLines = computed(() => {
  const l = preview.value?.lookBack;
  if (!l) return [];
  return l.byRule.map((r) =>
    t(r.onlyTogether ? 'rules.check.ruleTogether' : 'rules.check.rule', {
      rule: r.rule,
      documents: r.documents,
      together: r.onlyTogether,
    })
  );
});

// ----------------------------------------------- once on another computer
const here = ref(false);
const hereReason = ref('');
const hereTried = ref(false);
const hereSending = ref(false);
const hereError = ref('');
async function confirmHere() {
  hereTried.value = true;
  hereError.value = '';
  if (!hereReason.value.trim() || !from.value) {
    void focusAfter('#rules-here-reason');
    return;
  }
  hereSending.value = true;
  try {
    await api.confirmApprovalRulesHere(token(), {
      ...ownerAct(session.name, hereReason.value),
      shown: from.value,
    });
    here.value = false;
    await page.load();
    notice.value = t('rules.here.done');
    void focusAfter('[data-test="rules-notice"]');
  } catch (err) {
    hereError.value = handleError(err);
    await readAgain(err);
  } finally {
    hereSending.value = false;
  }
}
async function confirmed(said = 'rules.confirm.done') {
  await page.load();
  notice.value = t(said);
  void focusAfter('[data-test="rules-notice"]');
}

const withoutText = (d: ApprovedWithoutRules) =>
  `${d.id}: ${
    d.schemaName
      ? `${documentTypeName(t, d.schemaName)} ${d.name ?? ''}`
      : t('rules.without.batch')
  }`;
const causeWords = (cause: string) =>
  t(
    cause === 'set' || cause === 'revoke'
      ? `rules.history.${cause}`
      : 'rules.history.confirmed'
  );
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="approval-rules">
    <PageHeader :title="t('rules.title')" :intro="t('rules.intro')" />
    <Alert v-if="page.error.value && view" tone="error">{{
      page.error.value
    }}</Alert>
    <Alert v-if="notice" tone="ok" tabindex="-1" data-test="rules-notice"
      ><p>{{ notice }}</p>
      <Button
        v-if="toSignIns"
        class="mt-2"
        size="sm"
        :to="{ name: 'credentials' }"
        data-test="rules-to-sign-ins"
        >{{ t('rules.form.signIns') }}</Button
      ></Alert
    >
    <Alert v-if="waits" tone="info" tabindex="-1" data-test="rules-wait">{{
      waits
    }}</Alert>
    <StateBlock
      :state="listState"
      :error="errorWords(page.error.value ?? '')"
      retry-focus="block"
      @retry="page.load"
    >
      <div v-if="view" class="space-y-4">
        <OlderCompanyFile
          v-if="view.toConfirm?.why === 'before_passkeys'"
          :to-confirm="view.toConfirm"
          :owner-name="view.ownerName"
          :currency="view.currency"
          @confirmed="
            confirmed('rules.olderFile.done');
            toSignIns = true;
          "
          @changed="page.load"
        />
        <RulesToConfirm
          v-else-if="view.toConfirm"
          :to-confirm="view.toConfirm"
          :owner-name="view.ownerName"
          :currency="view.currency"
          @confirmed="confirmed()"
          @changed="page.load"
        />
        <template v-else>
          <Notice
            v-if="view.inForce && !view.inForce.confirmedHere"
            level="attention"
            :title="t('rules.here.title')"
            data-test="rules-here"
          >
            <p>{{ t('rules.here.help') }}</p>
            <template #action>
              <Button
                size="sm"
                data-test="rules-here-open"
                @click="here = true"
                >{{ t('rules.here.open') }}</Button
              >
            </template>
          </Notice>
          <Notice
            v-if="view.newlyCovered"
            level="attention"
            :title="t('rules.newlyCovered.title')"
            data-test="rules-newly-covered"
          >
            <p>{{ t('rules.newlyCovered.help') }}</p>
            <p v-if="newlyWaiting">
              {{
                tn('rules.newlyCovered.waiting', newlyWaiting, {
                  requests: newlyWaitingIds,
                })
              }}
            </p>
            <p v-if="!view.noChange">{{ t('rules.newlyCovered.until') }}</p>
          </Notice>
          <Notice
            v-if="without.length"
            level="attention"
            :title="t('rules.signInsAgain.title')"
            data-test="rules-sign-ins"
          >
            <ul class="list-disc pl-5">
              <li v-for="p in without" :key="p.id" class="break-words">
                {{ t(`rules.signIn.${p.signIn}`, { name: p.name }) }}
              </li>
            </ul>
            <p v-if="!view.noChange">
              {{
                t(
                  without.some((p) => p.signIn === 'changed')
                    ? 'rules.signInsAgain.help'
                    : 'rules.signInsAgain.helpNew'
                )
              }}
            </p>
            <template v-if="!view.noChange" #action>
              <Button size="sm" :to="{ name: 'credentials' }">{{
                t('rules.form.signIns')
              }}</Button>
            </template>
          </Notice>

          <SettingsGroup
            id-base="rules-list"
            :title="t(isChanged ? 'rules.listChanged' : 'rules.list')"
          >
            <div class="space-y-4 p-4 sm:p-6">
              <Notice
                v-if="view.noChange"
                level="attention"
                data-test="rules-no-change"
              >
                <p>{{ t(`rules.noChange.${view.noChange}`) }}</p>
                <template v-if="view.noChange === 'no_passkey'" #action>
                  <Button size="sm" :to="{ name: 'passkeys' }">{{
                    t('passkeys.home.open')
                  }}</Button>
                </template>
              </Notice>
              <p
                v-if="view.inForce && !isChanged"
                class="text-sm text-text-muted"
              >
                {{
                  t('rules.setBy', {
                    version: view.inForce.version,
                    at: when(view.inForce.setAt),
                    by: view.inForce.setBy,
                  })
                }}
              </p>
              <p v-if="!rules.length" data-test="rules-none">
                {{ t('rules.none') }}
              </p>
              <ul v-else class="space-y-4">
                <li
                  v-for="(r, i) in rules"
                  :key="i"
                  class="
                    space-y-3
                    border-b border-border
                    pb-4
                    last:border-0 last:pb-0
                  "
                  data-test="rule"
                >
                  <ApprovalRuleForm
                    v-if="editing === i"
                    :rule="r"
                    :may-be-named="view.mayBeNamed"
                    :name-of="nameOf"
                    :currency="view.currency"
                    :has-till="view.hasTill"
                    @done="done"
                    @cancel="editing = null"
                  />
                  <div
                    v-else
                    class="flex flex-wrap items-start justify-between gap-3"
                  >
                    <ApprovalRuleWords
                      :rule="r"
                      :number="i + 1"
                      :name-of="nameOf"
                      :currency="view.currency"
                    />
                    <p
                      v-if="editing === null && !formHolds(r)"
                      class="basis-full text-sm text-text-muted"
                      data-test="rule-not-in-form"
                    >
                      {{ t('rules.edit.cantHold') }}
                    </p>
                    <div v-if="editing === null" class="flex gap-2">
                      <Button
                        v-if="formHolds(r)"
                        variant="outline"
                        size="sm"
                        :disabled="Boolean(view.noChange)"
                        :aria-label="t('rules.edit.of', { rule: `R${i + 1}` })"
                        data-test="rule-edit"
                        @click="edit(i)"
                        >{{ t('rules.edit') }}</Button
                      >
                      <Button
                        variant="outline"
                        size="sm"
                        :aria-label="
                          t('rules.remove.of', { rule: `R${i + 1}` })
                        "
                        :disabled="Boolean(view.noChange)"
                        data-test="rule-remove"
                        @click="remove(i)"
                        >{{ t('rules.remove') }}</Button
                      >
                    </div>
                  </div>
                </li>
              </ul>
              <template v-if="editing === 'new'">
                <Notice
                  v-if="notYet.length"
                  level="note"
                  data-test="rules-not-yet"
                  >{{
                    t('rules.signInsAgain.before', {
                      names: notYet.map((p) => p.name).join(', '),
                    })
                  }}</Notice
                >
                <ApprovalRuleForm
                  :rule="null"
                  :may-be-named="view.mayBeNamed"
                  :name-of="nameOf"
                  :currency="view.currency"
                  :has-till="view.hasTill"
                  @done="done"
                  @cancel="editing = null"
                />
              </template>
              <Alert
                v-if="checkError"
                tone="error"
                data-test="rules-check-error"
                >{{ checkError }}</Alert
              >
              <div v-if="editing === null" class="flex flex-wrap gap-2">
                <Button
                  :variant="isChanged ? 'outline' : 'primary'"
                  :disabled="Boolean(view.noChange)"
                  data-test="rules-add"
                  @click="edit('new')"
                  >{{ t('rules.add') }}</Button
                >
                <template v-if="isChanged">
                  <Button
                    :loading="checking"
                    data-test="rules-check"
                    @click="check"
                    >{{ t('rules.check') }}</Button
                  >
                  <Button
                    variant="ghost"
                    data-test="rules-discard"
                    @click="discard"
                    >{{ t('rules.discard') }}</Button
                  >
                </template>
              </div>
              <p v-if="isChanged && editing === null" class="text-sm">
                {{ t('rules.notSaved') }}
              </p>
            </div>
          </SettingsGroup>
        </template>

        <SettingsGroup
          v-if="view.withoutRules.decisions.length"
          id-base="rules-without"
          :title="t('rules.without.title')"
        >
          <div class="space-y-3 p-4 sm:p-6" data-test="rules-without">
            <p>{{ t('rules.without.what') }}</p>
            <p>{{ t('rules.without.posted') }}</p>
            <ul class="space-y-1 text-sm">
              <li
                v-for="d in view.withoutRules.decisions"
                :key="d.id"
                class="break-words"
              >
                <router-link
                  :to="{ name: 'detail', params: { id: d.id } }"
                  class="link"
                  >{{ withoutText(d) }}</router-link
                >
                {{
                  t('rules.without.by', {
                    by: d.approverId,
                    at: when(d.decidedAt),
                  })
                }}
                <span v-if="!d.checked">{{
                  t('rules.without.unchecked')
                }}</span>
              </li>
            </ul>
            <p v-if="view.withoutRules.more" class="text-sm">
              {{ t('rules.more', { count: view.withoutRules.more }) }}
            </p>
          </div>
        </SettingsGroup>

        <SettingsGroup id-base="rules-limits" :title="t('rules.limits.title')">
          <ul class="list-disc space-y-1 p-4 pl-9 text-sm sm:p-6 sm:pl-11">
            <li
              v-for="n in ['split', 'agent', 'repairs', 'older', 'folder']"
              :key="n"
            >
              {{ t(`rules.limits.${n}`) }}
            </li>
            <li
              v-if="isVietnam(session.companyView?.country)"
              data-test="rules-limits-customs"
            >
              {{ t('rules.limits.customs') }}
            </li>
          </ul>
        </SettingsGroup>

        <SettingsGroup
          v-if="view.history.length"
          id-base="rules-history"
          :title="t('rules.history.title')"
        >
          <ol class="divide-y divide-border" data-test="rules-history">
            <li
              v-for="h in view.history"
              :key="h.hash"
              class="p-4 text-sm sm:px-6"
            >
              <details>
                <summary class="cursor-pointer break-words">
                  {{
                    t('rules.history.version', {
                      version: h.version ?? '?',
                      at: when(h.setAt),
                      by: h.setBy,
                    })
                  }}
                  {{ causeWords(h.cause) }}
                  <span v-if="h.standing !== 'checked'">{{
                    t(`rules.history.${h.standing}`)
                  }}</span>
                </summary>
                <div class="mt-2 space-y-2">
                  <p v-if="h.reason" class="break-words">
                    {{ t('rules.history.reason', { reason: h.reason }) }}
                  </p>
                  <p v-if="!h.rules">{{ t('rules.history.unreadable') }}</p>
                  <p v-else-if="!h.rules.length">
                    {{ t('rules.confirm.noRules') }}
                  </p>
                  <ApprovalRuleWords
                    v-for="(r, i) in h.rules ?? []"
                    :key="r.id"
                    :rule="r"
                    :number="i + 1"
                    :name-of="nameOf"
                    :currency="view.currency"
                  />
                </div>
              </details>
            </li>
          </ol>
        </SettingsGroup>
      </div>
    </StateBlock>

    <Dialog
      id="rules-review"
      :open="!!preview"
      dismissal="explicit"
      role="alertdialog"
      wide
      data-test="rules-review"
      @close="preview = null"
    >
      <template #title>{{ t('rules.check.title') }}</template>
      <template #description>
        <p>{{ t('rules.check.intro') }}</p>
      </template>
      <div v-if="preview" class="space-y-4">
        <Notice
          v-if="!view?.inForce && rules.length"
          level="attention"
          data-test="rules-first"
        >
          <p>{{ t('rules.check.first') }}</p>
          <p>{{ t('rules.check.oneWay') }}</p>
        </Notice>
        <Notice
          v-if="view?.inForce && !rules.length"
          level="attention"
          data-test="rules-all-gone"
          >{{ t('rules.check.allGone') }}</Notice
        >
        <Notice
          v-if="preview.nobodyInAll.length"
          level="attention"
          :title="t('rules.check.nobodyTitle')"
          data-test="rules-nobody"
        >
          <ul class="list-disc pl-5">
            <li v-for="n in preview.nobodyInAll" :key="n.schemaName + n.action">
              {{
                t(`rules.check.nobody.${n.action}`, {
                  type: documentTypeName(t, n.schemaName),
                  rules: n.rules.join(', '),
                })
              }}
            </li>
          </ul>
          <p>{{ t('rules.check.nobodyDo') }}</p>
          <!-- Issue 378: no rate to compare it with yet. -->
          <p data-test="rules-nobody-foreign">
            {{ t('rules.check.nobodyForeign') }}
          </p>
        </Notice>
        <Notice
          v-if="preview.tillNobodyInAll"
          level="attention"
          data-test="rules-till"
          >{{
            t('rules.check.till', { rules: preview.tillNobodyInAll.join(', ') })
          }}</Notice
        >
        <Notice
          v-for="k in stopped"
          :key="k"
          level="attention"
          :title="t(`rules.check.${k}`)"
          :data-test="`rules-${k}`"
        >
          <ul class="list-disc pl-5">
            <li
              v-for="r in preview[k].requests"
              :key="r.id"
              class="break-words"
            >
              {{ requestText(r) }}
            </li>
          </ul>
          <p v-if="preview[k].more">
            {{ t('rules.more', { count: preview[k].more }) }}
          </p>
        </Notice>
        <section v-if="rules.length" class="space-y-1 text-sm">
          <h3 class="font-medium">
            {{ tn('rules.check.lookBack', preview.lookBack.days) }}
          </h3>
          <p>
            {{
              t(
                !preview.lookBack.looked
                  ? 'rules.check.lookedNone'
                  : preview.lookBack.cut
                  ? 'rules.check.lookedCut'
                  : 'rules.check.looked',
                {
                  looked: preview.lookBack.looked,
                  documents: preview.lookBack.documents,
                }
              )
            }}
          </p>
          <ul
            v-if="preview.lookBack.looked"
            class="list-disc pl-5"
            data-test="rules-look-back"
          >
            <li v-for="line in lookBackLines" :key="line">{{ line }}</li>
          </ul>
        </section>
        <section v-if="notes.length" class="space-y-1" data-test="rules-notes">
          <Notice v-for="n in notes" :key="n" level="note">{{
            t(`rules.note.${n}`)
          }}</Notice>
        </section>
        <Notice
          v-if="firstWithPasskey"
          level="attention"
          :title="t('rules.check.passkeyLost')"
          data-test="rules-passkey-first"
        >
          <p>{{ t('rules.check.passkeyLostWhat') }}</p>
          <p>{{ t('rules.check.passkeyLostDo') }}</p>
          <p v-if="onlyOnePasskey" data-test="rules-passkey-only">
            {{ t('rules.check.passkeyOnly') }}
          </p>
        </Notice>
        <Notice v-if="asksAgain" level="note" data-test="rules-asks-again">{{
          t('rules.check.asksAgain')
        }}</Notice>
        <div class="space-y-1">
          <Label for="rules-reason">{{ t('companies.act.reason') }}</Label>
          <Textarea
            id="rules-reason"
            v-model="reason"
            rows="2"
            :aria-invalid="tried && !reason.trim()"
            data-test="rules-reason"
          />
          <HelpText>{{
            t('companies.act.reasonHelp', { name: session.name })
          }}</HelpText>
          <FieldError v-if="tried && !reason.trim()" field="reason">{{
            t('credentials.reasonRequired')
          }}</FieldError>
        </div>
        <Alert v-if="saveError" tone="error" data-test="rules-save-error">{{
          saveError
        }}</Alert>
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="saving"
          data-test="rules-review-back"
          @click="preview = null"
          >{{ t('rules.check.back') }}</Button
        >
        <Button :loading="saving" data-test="rules-save" @click="save">{{
          t('rules.save')
        }}</Button>
      </template>
    </Dialog>

    <Dialog
      id="rules-here"
      :open="here"
      dismissal="explicit"
      role="alertdialog"
      data-test="rules-here-dialog"
      @close="here = false"
    >
      <template #title>{{ t('rules.here.open') }}</template>
      <template #description>
        <p>{{ t('rules.here.sure') }}</p>
      </template>
      <div class="space-y-1">
        <Label for="rules-here-reason">{{ t('companies.act.reason') }}</Label>
        <Textarea
          id="rules-here-reason"
          v-model="hereReason"
          rows="2"
          :aria-invalid="hereTried && !hereReason.trim()"
          data-test="rules-here-reason"
        />
        <FieldError v-if="hereTried && !hereReason.trim()" field="reason">{{
          t('credentials.reasonRequired')
        }}</FieldError>
        <Alert v-if="hereError" tone="error">{{ hereError }}</Alert>
      </div>
      <template #footer>
        <Button
          variant="outline"
          :disabled="hereSending"
          @click="here = false"
          >{{ t('decide.cancel') }}</Button
        >
        <Button
          :loading="hereSending"
          data-test="rules-here-send"
          @click="confirmHere"
          >{{ t('rules.here.open') }}</Button
        >
      </template>
    </Dialog>
  </main>
</template>
