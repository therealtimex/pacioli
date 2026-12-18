<script setup lang="ts">
/**
 * #11: a person drafts a journal entry in the UI, then may approve and post
 * it themselves, and the decision records that it was self-approved.
 *
 * - Save draft: POST /api/ui/drafts/journal-entry (approver token only; the
 *   same tool and checks as the agent's). The page checks what it can first
 *   (lib/draftForm.ts) and shows the core's own field errors at the fields.
 *   Once saved, the form is locked: what is approved is what was saved.
 * - #90: a pack company's income and net assets lines name a donor
 *   restriction (components/LineRestrictionPicker.vue); the core's refusal
 *   is said in words at the picker.
 * - Then components/OwnDraftActions.vue: Approve and post (request, a
 *   confirmation showing the request's stored content, decide as the Human,
 *   post), or Ask for approval for someone else to approve.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import {
  emptyLine,
  canFocus,
  firstFound,
  focusSelectors,
  journalBody,
  journalIssues,
  journalTotals,
  newJournalForm,
  saveKey,
  sentLines,
  serverIssues,
  type FormIssue,
} from '../lib/draftForm';
import { ApiError } from '../lib/api';
import { pickerOptions, readDimensions } from '../lib/dimensions';
import { session, t } from '../lib/session';
import { amt, today as localToday } from '../lib/format';
import { api, handleError, token } from '../lib/useApi';
import { currencyDecimals } from '../lib/money';
import { useBackLink } from '../lib/backLink';
import PageHeader from '../components/ui/PageHeader.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import Input from '../components/ui/Input.vue';
import DateField from '../components/ui/DateField.vue';
import Label from '../components/ui/Label.vue';
import Textarea from '../components/ui/Textarea.vue';
import OwnDraftActions from '../components/OwnDraftActions.vue';
import LinkPicker from '../components/LinkPicker.vue';
import FilePicks from '../components/FilePicks.vue';
import SourceFiles from '../components/SourceFiles.vue';
import { ownFileRefusal, toBase64 } from '../lib/sources';
import type { FileChip } from '../lib/sources';
import {
  chipRefusal,
  linksBody,
  refusalText,
  type RelatedRecord,
} from '../lib/related';
import LineDimensionPicker from '../components/LineDimensionPicker.vue';
import LineRestrictionPicker from '../components/LineRestrictionPicker.vue';
import {
  keepsRestrictions,
  offersRestriction,
  readRestrictions,
  restrictionOptions,
  restrictionRefusal,
} from '../lib/restrictions';

const today = localToday();
const form = ref(newJournalForm(today));
const issues = ref<FormIssue[]>([]);
const saving = ref(false);
const refused = ref('');
const saved = ref<{ name: string } | null>(null);
/** Issue 231 (Product/UX S2-3, D): the records it links, chosen before Save. */
const links = ref<RelatedRecord[]>([]);
const linkRefusal = ref<{ index: number; text: string } | null>(null);
/**
 * Issue 231 part 2 (Product/UX (c), S2-2): the files chosen before Save,
 * sent once the draft exists, one by one. The approval buttons wait until
 * each has its result (attached or refused); then the saved draft's Source
 * files card is live, to replace a refused one before asking.
 */
const files = ref<FileChip<File>[]>([]);
const filesSettled = ref(true);
/**
 * Product/UX S2 (as built): once a request exists from this page, its card
 * is read-only (a change would make the request stale while this page says
 * it waits); files change on the draft's page, which says so and asks again.
 */
const requested = ref(false);
const filesStatus = ref('');
const filesRefused = ref<{ name: string; text: string }[]>([]);
async function sendFiles(name: string) {
  const list = files.value;
  if (!list.length) return;
  filesSettled.value = false;
  filesRefused.value = [];
  let attached = 0;
  try {
    for (const [i, c] of list.entries()) {
      filesStatus.value = t('ownFiles.sending', {
        n: i + 1,
        count: list.length,
        file: c.fileName,
      });
      try {
        await api.attachOwnSource(token(), {
          draftedBy: session.name,
          idempotencyKey: `${saveKey(Date.now(), Math.random, 'src')}-${i}`,
          schemaName: 'JournalEntry',
          name,
          fileName: c.fileName,
          mediaType: c.mediaType,
          contentBase64: toBase64(new Uint8Array(await c.file.arrayBuffer())),
        });
        attached++;
      } catch (err) {
        const key =
          err instanceof ApiError ? ownFileRefusal(err.details) : null;
        filesRefused.value.push({
          name: c.fileName,
          text: key ? t(key) : handleError(err),
        });
      }
    }
  } finally {
    filesStatus.value = attached
      ? t('ownFiles.attached', { count: attached })
      : '';
    filesSettled.value = true;
  }
  await nextTick();
  document
    .querySelector<HTMLElement>(
      filesRefused.value.length
        ? '[data-test=je-files-refused]'
        : '[data-test=je-files-status]'
    )
    ?.focus();
}

const currency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);
const decimals = computed(
  () => session.companyView?.currencyDecimals ?? currencyDecimals(currency.value)
);
/** Postable accounts (not a parent of another), to suggest as you type. */
const accounts = computed(() => {
  const all = session.companyView?.accounts ?? [];
  const parents = new Set(all.map((a) => a.parentAccount).filter(Boolean));
  return all.filter((a) => !parents.has(a.name)).map((a) => a.name);
});
const totals = computed(() => journalTotals(form.value.lines));

const issueAt = (field: string) => issues.value.find((i) => i.field === field);
const issueText = (i: FormIssue | undefined) =>
  i ? (i.key ? t(i.key, i.params) : i.message ?? '') : '';
const formIssues = computed(() =>
  issues.value.filter((i) => !/^(date|lines\[)/.test(i.field))
);

/**
 * #42 P4 step 3 (lead r81): each line's cost centre and project pickers,
 * offering what a line can take (GET /api/view/dimensions); none when the
 * company has none, or the view can't be read.
 */
const dimOptions = ref<{ costCenters: string[]; projects: string[] }>({
  costCenters: [],
  projects: [],
});
onMounted(async () => {
  try {
    dimOptions.value = pickerOptions(
      readDimensions(
        await api.view<Record<string, unknown>>(token(), 'dimensions')
      )
    );
  } catch {
    /* no pickers: the core's defaults apply */
  }
});
const issueOf = (field: string) => issueText(issueAt(field));

/**
 * #90: a pack company's restrictions (all statuses: a refund may name a
 * released one), offered on a line whose account is income or net assets.
 */
const restrictions = ref<string[]>([]);
const pack = computed(() => keepsRestrictions(session.companyView));
const rootTypeOf = (account: string) =>
  session.companyView?.accounts?.find((a) => a.name === account.trim())
    ?.rootType ?? null;
const offersOn = (account: string) =>
  pack.value && offersRestriction(rootTypeOf(account));
onMounted(async () => {
  if (!pack.value) return;
  try {
    restrictions.value = restrictionOptions(
      readRestrictions(
        await api.view<Record<string, unknown>>(token(), 'donor-restrictions', {
          status: 'all',
        })
      )
    );
  } catch {
    /* none offered: the core still checks the line */
  }
});

function addLine() {
  form.value.lines.push(emptyLine());
}
function removeLine(i: number) {
  if (form.value.lines.length > 2) form.value.lines.splice(i, 1);
}

async function focusFirstIssue() {
  await nextTick();
  const first = issues.value[0];
  if (!first) return;
  // ui r175 (Product/UX r174 S3): the control, then the place, then the
  // line (lib/draftForm focusSelectors).
  // ui r177: a match that can't take focus (a FieldError span) is passed.
  const el = firstFound(
    focusSelectors(first.field),
    (sel) => document.querySelector<HTMLElement>(sel),
    canFocus
  );
  el?.focus();
}

async function save() {
  refused.value = '';
  linkRefusal.value = null;
  issues.value = journalIssues(form.value, decimals.value);
  if (issues.value.length) return focusFirstIssue();
  saving.value = true;
  try {
    const out = await api.createDraft(token(), 'journal-entry', {
      ...journalBody(form.value, session.name, saveKey(Date.now())),
      ...(links.value.length ? { links: linksBody(links.value) } : {}),
    });
    const d = out.draft as { name?: string; journalEntry?: { name?: string } };
    saved.value = { name: String(d.journalEntry?.name ?? d.name ?? '') };
    await sendFiles(saved.value.name);
  } catch (err) {
    // Issue 231 (S3-2): a link the core refuses is said at its chip, which
    // takes focus; everything chosen stays.
    const chip = err instanceof ApiError ? chipRefusal(err.details) : null;
    if (chip && err instanceof ApiError && chip.index < links.value.length) {
      linkRefusal.value = {
        index: chip.index,
        text: refusalText(t, chip.code, err.message),
      };
      return;
    }
    if (
      err instanceof ApiError &&
      // #90: a restriction past its balance is a BUSINESS_RULE_VIOLATION
      // with its line's field, said there too.
      (err.status === 400 ||
        Boolean((err.details as { field?: unknown } | null)?.field))
    ) {
      issues.value = serverIssues(
        err.details,
        sentLines(form.value),
        'lines',
        err.message
      );
      // #90: a restriction refusal, in words, with the line's restriction.
      const at = /^lines\[(\d+)\]\.?(\w*)/.exec(issues.value[0]?.field ?? '');
      const line = at ? form.value.lines[Number(at[1])] : undefined;
      const words = restrictionRefusal(err.details, {
        restriction: line?.donorRestriction,
        // v3 (live run): a line past what is left names its figure and the
        // entry's date; the words are the line's, not a release's.
        amount:
          at?.[2] === 'debit' || at?.[2] === 'credit'
            ? String(line?.[at[2]] ?? '').trim() || undefined
            : undefined,
        date: form.value.date,
      });
      if (words?.key === 'restrictions.refusal.RESTRICTION_EXCEEDED')
        words.key = 'restrictions.refusal.lineExceeded';
      if (words && issues.value.length === 1)
        issues.value = [{ ...issues.value[0], ...words }];
      if (!issues.value.length) refused.value = t('draft.refused', { message: err.message });
      return focusFirstIssue();
    }
    refused.value = handleError(err);
  } finally {
    saving.value = false;
  }
}

const posted = ref(false);

function startAnother() {
  form.value = newJournalForm(today);
  links.value = [];
  linkRefusal.value = null;
  files.value = [];
  requested.value = false;
  filesStatus.value = '';
  filesRefused.value = [];
  filesSettled.value = true;
  issues.value = [];
  saved.value = null;
  posted.value = false;
}
/** ui r184 (issue 104 P6): an association's entry line names its component. */
const associationPack = computed(
  () => session.companyView?.reportingPack === 'us-hoa'
);
/** Task ga1: back where the form was opened from, else Approvals. */
const { back } = useBackLink(() => ({
  to: { name: 'list' },
  label: t('app.back'),
}));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="new-je">
    <!-- Task ga1 (G3 area 1, issue 131): a form's PageHeader. -->
    <PageHeader
      :title="t('draft.title.journalEntry')"
      :intro="t('draft.intro')"
      :back="back"
    />

    <Alert v-if="saved && !posted" tone="info" data-test="draft-saved">
      {{ t('draft.saved', { name: saved.name }) }}
      <router-link
        :to="{
          name: 'document',
          params: { schemaName: 'JournalEntry', name: saved.name },
        }"
        class="link ml-1"
        >{{ t('draft.openDraft') }}</router-link
      >
    </Alert>
    <Alert v-if="refused" tone="error" data-test="draft-refused">{{
      refused
    }}</Alert>
    <Alert
      v-if="formIssues.length"
      tone="error"
      data-test="draft-issues"
      tabindex="-1"
    >
      <!-- ui r176: "Fix the fields marked below" only when one is. -->
      <p v-if="issues.length > formIssues.length" class="font-semibold">
        {{ t('draft.fix') }}
      </p>
      <ul class="list-disc pl-5">
        <li v-for="(i, n) in formIssues" :key="n">{{ issueText(i) }}</li>
      </ul>
    </Alert>

    <Card
      as="form"
      class="p-4 sm:p-6 space-y-4"
      novalidate
      @submit.prevent="save"
    >
      <fieldset :disabled="Boolean(saved) || saving" class="space-y-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2" data-field="date">
            <Label for="je-date">{{ t('draft.date') }}</Label>
            <!-- task w1212 (the bookkeeper's v0.4.16/17 checks): our date field,
                 in the page's words; the browser's own date control read
                 "Month / Day / Year / Show date picker" in its language. -->
            <DateField
              id="je-date"
              v-model="form.date"
              blank-when-invalid
              :error="issueAt('date') ? issueText(issueAt('date')) : null"
              data-test="je-date"
            />
          </div>
          <div class="space-y-2">
            <Label for="je-ref">{{ t('draft.reference') }}</Label>
            <Input
              id="je-ref"
              v-model="form.referenceNumber"
              maxlength="140"
              data-test="je-ref"
            />
          </div>
        </div>
        <div class="space-y-2">
          <Label for="je-remark">{{ t('draft.remark') }}</Label>
          <Textarea
            id="je-remark"
            v-model="form.userRemark"
            rows="2"
            maxlength="2000"
            data-test="je-remark"
          />
        </div>

        <section class="space-y-3" :aria-label="t('draft.lines')">
          <h2 class="font-semibold text-lg">{{ t('draft.lines') }}</h2>
          <datalist id="je-accounts">
            <option v-for="a in accounts" :key="a" :value="a" />
          </datalist>
          <fieldset
            v-for="(l, i) in form.lines"
            :key="i"
            class="draft-line"
            :data-line="i"
            data-test="je-line"
          >
            <legend class="draft-line-legend">
              {{ t('draft.line', { n: i + 1 }) }}
            </legend>
            <div class="space-y-1" :data-field="`lines[${i}].account`">
              <Label :for="`je-account-${i}`">{{
                t('draft.col.account')
              }}</Label>
              <Input
                :id="`je-account-${i}`"
                v-model="l.account"
                list="je-accounts"
                autocomplete="off"
                :aria-invalid="Boolean(issueAt(`lines[${i}].account`))"
                data-test="je-account"
              />
              <FieldError
                v-if="issueAt(`lines[${i}].account`)"
                :field="`lines[${i}].account`"
                >{{ issueText(issueAt(`lines[${i}].account`)) }}</FieldError
              >
            </div>
            <div class="space-y-1" :data-field="`lines[${i}].party`">
              <Label :for="`je-party-${i}`">{{ t('draft.col.party') }}</Label>
              <Input
                :id="`je-party-${i}`"
                v-model="l.party"
                autocomplete="off"
                :aria-invalid="Boolean(issueAt(`lines[${i}].party`))"
                data-test="je-party"
              />
              <FieldError
                v-if="issueAt(`lines[${i}].party`)"
                :field="`lines[${i}].party`"
                >{{ issueText(issueAt(`lines[${i}].party`)) }}</FieldError
              >
            </div>
            <div
              v-for="side in ['debit', 'credit'] as const"
              :key="side"
              class="space-y-1"
              :data-field="`lines[${i}].${side}`"
            >
              <Label :for="`je-${side}-${i}`">{{
                t(`draft.col.${side}`)
              }}</Label>
              <Input
                :id="`je-${side}-${i}`"
                v-model="l[side]"
                inputmode="decimal"
                class="tnum text-right"
                :aria-invalid="Boolean(issueAt(`lines[${i}].${side}`))"
                :data-test="`je-${side}`"
              />
              <FieldError
                v-if="issueAt(`lines[${i}].${side}`)"
                :field="`lines[${i}].${side}`"
                >{{ issueText(issueAt(`lines[${i}].${side}`)) }}</FieldError
              >
            </div>
            <div class="draft-line-remove">
              <Button
                v-if="form.lines.length > 2"
                variant="ghost"
                size="sm"
                :aria-label="t('draft.removeLine', { n: i + 1 })"
                data-test="je-remove"
                @click="removeLine(i)"
                >×</Button
              >
            </div>
            <LineDimensionPicker
              v-model:cost-center="l.costCenter"
              v-model:project="l.project"
              :prefix="`lines[${i}]`"
              :id-base="`je-${i}`"
              :options="dimOptions"
              :issue="issueOf"
              :always-project="associationPack"
            />
            <LineRestrictionPicker
              v-if="offersOn(l.account) || l.donorRestriction"
              v-model="l.donorRestriction"
              :prefix="`lines[${i}]`"
              :id-base="`je-${i}`"
              :options="restrictions"
              :issue="issueOf"
            />
          </fieldset>
          <Button
            variant="outline"
            size="sm"
            data-test="je-add"
            @click="addLine"
          >
            {{ t('draft.addLine') }}
          </Button>
          <p
            class="tnum font-medium"
            :class="
              totals.balanced ? 'text-status-success-fg' : 'text-text-muted'
            "
            role="status"
            data-test="je-totals"
          >
            {{
              t('draft.totals', {
                debit: amt(totals.debit, currency),
                credit: amt(totals.credit, currency),
              })
            }}
            ·
            {{
              totals.balanced
                ? t('draft.balanced')
                : t('draft.difference', {
                    difference: amt(totals.difference, currency),
                  })
            }}
          </p>
        </section>

        <!-- Issue 231 (Product/UX S2-3, D): the records it adjusts, linked
           before Save, where the person can act; optional. -->
        <section
          class="space-y-2"
          :aria-label="t('linkedRecords.title')"
          data-test="je-related"
        >
          <h2 class="font-semibold text-lg">{{ t('linkedRecords.title') }}</h2>
          <p
            v-if="!links.length"
            class="text-sm text-text-muted"
            data-test="je-related-hint"
          >
            {{ t('linkedRecords.hint.form') }}
          </p>
          <LinkPicker
            v-model="links"
            :refusal="linkRefusal"
            :disabled="Boolean(saved) || saving"
            id-prefix="je-links"
          />
        </section>

        <!-- Issue 231 part 2 (Product/UX (c)): its files, chosen before
           Save and sent after it; Save stays the last thing on the form. -->
        <section
          v-if="!saved"
          class="space-y-2"
          :aria-label="t('sources.title')"
          data-test="je-files"
        >
          <h2 class="font-semibold text-lg">{{ t('sources.title') }}</h2>
          <FilePicks v-model="files" :disabled="saving" />
        </section>
      </fieldset>

      <div v-if="!saved" class="flex flex-wrap gap-2">
        <Button type="submit" :loading="saving" data-test="je-save">
          {{ saving ? t('draft.saving') : t('draft.save') }}
        </Button>
      </div>
    </Card>

    <template v-if="saved">
      <p
        v-if="filesStatus"
        class="text-sm"
        role="status"
        tabindex="-1"
        data-test="je-files-status"
      >
        {{ filesStatus }}
      </p>
      <Alert
        v-if="filesRefused.length"
        tone="error"
        tabindex="-1"
        data-test="je-files-refused"
      >
        <p>{{ t('ownFiles.notAttached') }}</p>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="(r, i) in filesRefused" :key="i" class="break-words">
            <span class="font-semibold">{{ r.name }}:</span>{{ ' '
            }}{{ r.text }}
          </li>
        </ul>
      </Alert>
      <SourceFiles
        v-if="filesSettled && !posted"
        schema-name="JournalEntry"
        :name="saved.name"
        :own="!requested"
        boxed
        @changed="filesStatus = ''"
      />
      <p
        v-if="requested && !posted"
        class="text-sm text-text-muted"
        data-test="je-files-on-draft"
      >
        {{ t('ownFiles.onDraftPage') }}{{ ' '
        }}<router-link
          :to="{
            name: 'document',
            params: { schemaName: 'JournalEntry', name: saved.name },
          }"
          class="link"
          >{{ t('ownFiles.openDraft') }}</router-link
        >
      </p>
      <OwnDraftActions
        v-if="filesSettled"
        schema-name="JournalEntry"
        :name="saved.name"
        :summary="form.userRemark"
        @posted="posted = true"
        @asked="requested = true"
      />
      <Button variant="outline" data-test="je-another" @click="startAnother">
        {{ t('new.journalEntry') }}
      </Button>
    </template>
  </main>
</template>

<style>
/* One journal line: stacked labelled fields, as cards, up to 639 px (the
   560 px panel and a phone); a row of columns from 640 px up. */
.draft-line {
  display: grid;
  gap: 0.75rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 0.75rem;
}
.draft-line-legend {
  padding: 0 0.25rem;
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--color-text-muted);
}
@media (min-width: 640px) {
  .draft-line {
    grid-template-columns:
      minmax(0, 2fr) minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1fr)
      auto;
    align-items: start;
  }
  .draft-line-remove {
    padding-top: 1.75rem;
  }
}
</style>
