<script setup lang="ts">
/**
 * Issue 231 (Product/UX (c), S2-2; part 3 for New invoice): the files a
 * form chose before Save, once the draft exists. Shared by the New journal
 * entry and New invoice forms.
 *
 * - Mounted with the saved draft, it sends the chips one by one under one
 *   status line, and says the ones refused in one alert, which takes focus
 *   (otherwise the status line does).
 * - It emits `settled` false while files go and true when each has its
 *   result, so the page holds its approval buttons and its "another" button
 *   until then (Product/UX part 3 S3).
 * - Then the saved draft's Source files card is live, to replace a refused
 *   one before asking; read-only once a request exists (`requested`), with a
 *   line to the draft's page, where the waiting line and Ask again work.
 * - The form reset, its side switched, or the page left unmounts it: the
 *   saved draft's files are still all sent, to the end (Product/UX part 3
 *   S2 as built: a draft never keeps only some of the files chosen); only
 *   the words are dropped: no "settled" and no focus for a form that's
 *   gone, and nothing written into the next form, whose state is its own
 *   (Product/UX part 3 S3).
 */
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { ApiError } from '../lib/api';
import { saveKey } from '../lib/draftForm';
import { ownFileRefusal, toBase64 } from '../lib/sources';
import type { FileChip } from '../lib/sources';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import SourceFiles from './SourceFiles.vue';

const props = defineProps<{
  schemaName: 'JournalEntry' | 'SalesInvoice' | 'PurchaseInvoice';
  name: string;
  files: FileChip<File>[];
  /** A request exists from this page: the card lists, without changes. */
  requested: boolean;
  posted: boolean;
  /** `je` or `inv`: the page's data-test names. */
  prefix: string;
}>();
const emit = defineEmits<{ (e: 'settled', settled: boolean): void }>();

const settled = ref(true);
const status = ref('');
const refused = ref<{ name: string; text: string }[]>([]);
let gone = false;
onBeforeUnmount(() => {
  gone = true;
});

onMounted(async () => {
  // What was saved, fixed now: the send goes on after an unmount.
  const list = [...props.files];
  const { schemaName, name } = props;
  if (!list.length) return;
  settled.value = false;
  emit('settled', false);
  let attached = 0;
  for (const [i, c] of list.entries()) {
    status.value = t('ownFiles.sending', {
      n: i + 1,
      count: list.length,
      file: c.fileName,
    });
    // Sweep 12-19 item 28 (Product/UX 231 p2 S4-2): Save is gone while
    // the files go, so the status line takes focus, not the page's start.
    if (i === 0) await focusOn(`[data-test=${props.prefix}-files-status]`);
    try {
      const contentBase64 = toBase64(
        new Uint8Array(await c.file.arrayBuffer())
      );
      await api.attachOwnSource(token(), {
        draftedBy: session.name,
        idempotencyKey: `${saveKey(Date.now(), Math.random, 'src')}-${i}`,
        schemaName,
        name,
        fileName: c.fileName,
        mediaType: c.mediaType,
        contentBase64,
      });
      attached++;
    } catch (err) {
      const key = err instanceof ApiError ? ownFileRefusal(err.details) : null;
      refused.value.push({
        name: c.fileName,
        text: key ? t(key) : handleError(err),
      });
    }
  }
  if (gone) return;
  status.value = attached ? t('ownFiles.attached', { count: attached }) : '';
  settled.value = true;
  emit('settled', true);
  await focusOn(
    refused.value.length
      ? `[data-test=${props.prefix}-files-refused]`
      : `[data-test=${props.prefix}-files-status]`
  );
});

/** Focus there after the render, unless the form has gone. */
async function focusOn(selector: string) {
  await nextTick();
  if (gone || typeof document === 'undefined') return;
  document.querySelector<HTMLElement>(selector)?.focus();
}
</script>

<template>
  <p
    v-if="status"
    class="text-sm"
    role="status"
    tabindex="-1"
    :data-test="`${prefix}-files-status`"
  >
    {{ status }}
  </p>
  <Alert
    v-if="refused.length"
    tone="error"
    tabindex="-1"
    :data-test="`${prefix}-files-refused`"
  >
    <p>{{ t('ownFiles.notAttached') }}</p>
    <ul class="mt-1 list-disc pl-5">
      <li v-for="(r, i) in refused" :key="i" class="break-words">
        <span class="font-semibold">{{ r.name }}:</span>{{ ' ' }}{{ r.text }}
      </li>
    </ul>
  </Alert>
  <SourceFiles
    v-if="settled && !posted"
    :schema-name="schemaName"
    :name="name"
    :own="!requested"
    boxed
    @changed="status = ''"
  />
  <p
    v-if="requested && !posted"
    class="text-sm text-text-muted"
    :data-test="`${prefix}-files-on-draft`"
  >
    {{ t('ownFiles.onDraftPage') }}{{ ' '
    }}<router-link
      :to="{ name: 'document', params: { schemaName, name } }"
      class="link"
      >{{ t('ownFiles.openDraft') }}</router-link
    >
  </p>
</template>
