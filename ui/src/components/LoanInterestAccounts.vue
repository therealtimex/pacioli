<script setup lang="ts">
/**
 * Task vn10 (issue 205): which accounts hold loan interest, on the Vietnamese
 * forms that have a line for it. The same list as the CIT page's, saved by
 * the same call, the owner only: it also feeds the interest cap, and the
 * control says so before anything is saved.
 */
import { computed, nextTick, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { CIT_RETURN_FIRST_YEAR } from '../lib/citReturn';
import { today } from '../lib/format';
import { isOwnerSignIn, session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Notice from './ui/Notice.vue';

const props = defineProps<{
  /** As the form counted them; empty when none are ticked. */
  accounts: { code: string; account: string }[];
  /** The company has a related party: the interest cap is on its CIT return. */
  cap: boolean;
}>();
const emit = defineEmits<{ (e: 'saved'): void }>();

interface ChartAccount {
  name: string;
  accountNumber: string | null;
  level: number;
}
const chart = useLoad<ChartAccount[]>(async () => {
  const out = await api.view<{ chart: { accounts: ChartAccount[] } }>(
    token(),
    'accounts',
    { rootType: 'Expense', includeDisabled: 'false' }
  );
  return out.chart.accounts.filter((a) => a.accountNumber?.startsWith('635'));
});
/**
 * The chart's 635 accounts, and any counted one it no longer offers (turned
 * off since), so it can still be unticked. None until the chart is read.
 */
const rows = computed<ChartAccount[]>(() => {
  const read = chart.data.value;
  if (!read) return [];
  const level = Math.min(1, ...read.map((a) => a.level));
  return [
    ...read,
    ...props.accounts
      .filter((c) => !read.some((a) => a.accountNumber === c.code))
      .map((c) => ({ name: c.account, accountNumber: c.code, level })),
  ];
});
const top = computed(() => Math.min(...rows.value.map((a) => a.level)));
/**
 * Product/UX S4 (205): the chart was read and has no 635 account, so there
 * is nothing to tick: the note says so, with no button.
 */
const noAccount = computed(
  () => !!chart.data.value && !chart.error.value && !rows.value.length
);
const words = (code: string, name: string) =>
  name.startsWith(code) ? name : `${code} ${name}`;

const owner = computed(() => isOwnerSignIn());
// The owner's chart is read with the page, so the note can say beforehand
// when there is nothing to choose.
onMounted(() => {
  if (owner.value) void chart.load();
});
const open = ref(false);
const picked = ref<string[]>([]);
const saving = ref(false);
const problem = ref('');
const focusOn = (selector: string) =>
  document.querySelector<HTMLElement>(selector)?.focus();

async function start() {
  picked.value = props.accounts.map((a) => a.code);
  problem.value = '';
  open.value = true;
  if (!chart.data.value) await chart.load();
  await nextTick();
  focusOn('[data-test=form-interest-edit] input');
}
/** Product/UX S4 (205): no Cancel while the save is on its way. */
function cancel() {
  if (!saving.value) void close();
}
async function close() {
  open.value = false;
  await nextTick();
  focusOn('[data-test=form-interest-open]');
}
/**
 * Product/UX S4 (205): an account a ticked one takes (6351 under 635), by
 * number: 6351 and 6352 sit beside 635 in the chart, not under it.
 */
const takenBy = (code: string) =>
  picked.value.find((p) => p !== code && !!code && code.startsWith(p));
function toggle(code: string, on: boolean) {
  picked.value = on
    ? [...picked.value, code]
    : picked.value.filter((c) => c !== code);
}
async function save() {
  if (saving.value) return;
  saving.value = true;
  problem.value = '';
  try {
    await api.setApprovalSettings(token(), {
      citReturnChoices: {
        // The lists are the company's; the call asks for a year all the same.
        year: String(
          Math.max(Number(today().slice(0, 4)), CIT_RETURN_FIRST_YEAR)
        ),
        interestAccounts: picked.value,
      },
      ...ownerAct(session.name, t('forms.interest.reason')),
    });
    await close();
    emit('saved');
  } catch (err) {
    problem.value = handleError(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <Notice level="note" data-test="form-interest">
    <p class="wrap-anywhere">
      {{
        accounts.length
          ? t('forms.interest.counted', {
              list: accounts.map((a) => words(a.code, a.account)).join('; '),
            })
          : owner && noAccount
          ? t('forms.interest.noAccount')
          : t('forms.interest.none')
      }}
      <template v-if="!owner">{{ t('forms.interest.ownerOnly') }}</template>
    </p>
    <p v-if="owner && !open && !(noAccount && !accounts.length)" class="mt-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-test="form-interest-open"
        @click="void start()"
        >{{
          t(accounts.length ? 'forms.interest.change' : 'forms.interest.choose')
        }}</Button
      >
    </p>
    <form
      v-if="owner && open"
      class="mt-2 space-y-2"
      data-test="form-interest-edit"
      @submit.prevent="void save()"
    >
      <fieldset
        class="space-y-1"
        aria-describedby="form-interest-help form-interest-cap"
      >
        <legend class="text-sm font-medium">
          {{ t('citReturn.interest.interestAccounts') }}
        </legend>
        <HelpText id="form-interest-help">{{
          t('forms.interest.help')
        }}</HelpText>
        <p id="form-interest-cap" class="text-sm" data-test="form-interest-cap">
          {{ t(cap ? 'forms.interest.capMoves' : 'forms.interest.capToo') }}
        </p>
        <p v-if="chart.loading.value" class="text-sm text-text-muted">
          {{ t('app.loading') }}
        </p>
        <div
          v-else-if="chart.error.value || !chart.data.value"
          class="flex flex-wrap items-center gap-2"
        >
          <p class="text-sm text-text-muted" data-test="form-interest-unread">
            {{ t('citReturn.accountsUnread') }}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            data-test="form-interest-retry"
            @click="void chart.load()"
            >{{ t('app.retry') }}</Button
          >
        </div>
        <p v-else-if="!rows.length" class="text-sm text-text-muted">
          {{ t('forms.interest.noAccount') }}
        </p>
        <div
          v-else
          class="
            max-h-48
            overflow-y-auto
            scroll-reveal
            rounded
            border border-border
            p-2
          "
        >
          <label
            v-for="a in rows"
            :key="a.name"
            class="flex items-start gap-2 py-0.5 text-sm"
            :style="{ paddingInlineStart: `${a.level - top}rem` }"
            :data-code="a.accountNumber"
            data-test="form-interest-account"
          >
            <input
              type="checkbox"
              class="mt-1"
              :checked="
                picked.includes(a.accountNumber ?? '') ||
                !!takenBy(a.accountNumber ?? '')
              "
              :disabled="!!takenBy(a.accountNumber ?? '')"
              :data-taken-by="takenBy(a.accountNumber ?? '') || undefined"
              @change="
                toggle(
                  a.accountNumber ?? '',
                  ($event.target as HTMLInputElement).checked
                )
              "
            />
            <span class="wrap-anywhere">{{
              words(a.accountNumber ?? '', a.name)
            }}</span>
          </label>
        </div>
        <p
          v-if="rows.length === 1 && rows[0].accountNumber === '635'"
          class="text-xs text-text-muted"
          data-test="form-interest-single"
        >
          {{ t('forms.interest.single') }}
        </p>
      </fieldset>
      <FieldError
        v-if="problem"
        field="form-interest"
        data-test="form-interest-problem"
        >{{ problem }}</FieldError
      >
      <p class="flex flex-wrap gap-2">
        <Button
          v-if="rows.length"
          type="submit"
          size="sm"
          :aria-disabled="saving"
          data-test="form-interest-save"
          >{{
            t(saving ? 'forms.interest.saving' : 'forms.interest.save')
          }}</Button
        >
        <Button
          type="button"
          variant="outline"
          size="sm"
          :aria-disabled="saving"
          data-test="form-interest-cancel"
          @click="cancel()"
          >{{ t('forms.interest.cancel') }}</Button
        >
      </p>
    </form>
  </Notice>
</template>
