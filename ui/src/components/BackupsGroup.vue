<script setup lang="ts">
/**
 * Issue 362 (Product/UX, point 5): Settings' Backups group: how many
 * backups this company file has and how much room they take (GET
 * /api/view/backups). Two figures: the copies Pacioli made, and the other
 * files in that folder, which it never removes. To read only: nothing to
 * restore or remove here, but where the folder is and how to name a copy that
 * stays (issue 373). When the folder can't be checked the row says so,
 * with Try again, and shows no figure: "0" would say there are none.
 */
import { onMounted, ref } from 'vue';
import type { BackupsView } from '../../../agent-tools/viewTypes';
import { focusAfter } from '../lib/focusHeading';
import { num, when } from '../lib/format';
import { t } from '../lib/session';
import { sizeParts } from '../lib/sources';
import { api, token } from '../lib/useApi';
import Button from './ui/Button.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import SettingsRow from './ui/SettingsRow.vue';

const view = ref<BackupsView | null>(null);
const checking = ref(false);
const failed = ref(false);
/** Said too when the folder couldn't be read. */
const folder = ref<string | null>(null);

async function read() {
  checking.value = true;
  try {
    const out = await api.view<{ backups?: BackupsView }>(token(), 'backups');
    folder.value = out.backups?.folder ?? null;
    view.value = out.backups?.room ? out.backups : null;
  } catch {
    view.value = null;
  } finally {
    failed.value = !view.value;
    checking.value = false;
  }
}
/** The button goes when it worked: focus the row's name instead. */
async function again() {
  await read();
  await focusAfter(failed.value ? '#set-backups-again' : '#backups-label');
}
onMounted(read);

const line = (key: string, x: { files: number; bytes: number }) => {
  const size = sizeParts(x.bytes);
  return t(key, {
    count: num(x.files),
    size: `${num(size.value)} ${t(size.unit)}`,
  });
};
</script>

<template>
  <SettingsGroup
    id-base="set-backups"
    :title="t('settings.group.backups')"
    data-group="backups"
  >
    <SettingsRow
      kind="open"
      id-base="backups"
      :label="t('settings.backups.label')"
      :help="view ? t('settings.backups.help') : ''"
      data-row="backups"
    >
      <template #value>
        <span role="status">
          <template v-if="view && view.room">
            <span class="block" data-test="backups-automatic">{{
              line('settings.backups.automatic', view.room.automatic)
            }}</span>
            <span
              v-if="view.room.ofCopies?.files"
              class="block"
              data-test="backups-of-copies"
              >{{
                line('settings.backups.ofCopies', view.room.ofCopies)
              }}</span
            >
            <span class="block" data-test="backups-other">{{
              line('settings.backups.otherFiles', view.room.other)
            }}</span>
            <span
              class="block text-sm text-text-muted"
              data-test="backups-checked"
              >{{
                t('settings.backups.checked', { when: when(view.checkedAt) })
              }}</span
            >
          </template>
          <span v-else-if="failed" data-test="backups-failed">{{
            t('settings.backups.failed')
          }}</span>
          <template v-else>{{ t('signin.checking') }}</template>
          <span
            v-if="folder"
            class="block text-sm break-all"
            data-test="backups-folder"
            >{{ t('settings.backups.folder', { path: folder }) }}</span
          >
        </span>
      </template>
      <template v-if="failed" #body>
        <Button
          id="set-backups-again"
          variant="outline"
          size="sm"
          :loading="checking"
          :disabled="checking"
          data-test="backups-again"
          @click="again"
          >{{ t('app.retry') }}</Button
        >
      </template>
    </SettingsRow>
  </SettingsGroup>
</template>
