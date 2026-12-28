<script setup lang="ts">
/**
 * Issue 414: on the owner's Home, under "Needs you": who signed in for the
 * first time, until the owner says "Seen". They are in already, so nothing
 * here lets them in. "End" signs that browser out and no more; if it wasn't
 * them, a new passphrase ends the password too, and is made on the Users page.
 */
import { computed, onMounted, ref } from 'vue';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { when } from '../lib/format';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { toSee } from '../lib/users';
import type { UserView } from '../lib/users';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const page = useLoad(() => api.users(token()));
onMounted(page.load);
const people = computed(() => toSee(page.data.value?.users ?? []));
const busy = ref(false);
const error = ref('');
const said = ref('');

async function run(user: UserView, act: 'confirm' | 'end') {
  if (busy.value) return;
  busy.value = true;
  error.value = said.value = '';
  try {
    if (act === 'confirm')
      await api.userAct(
        token(),
        user.signIn,
        'confirm',
        ownerAct(session.name, t('users.reason.confirm'))
      );
    else
      await api.endOwnerBrowsers(token(), {
        ...ownerAct(session.name, t('users.reason.end')),
        ids: user.browsers.map((b) => b.id),
      });
    said.value = t(`users.done.${act}`, { name: user.name });
    await page.load({ keep: true });
    void focusAfter('[data-test="first-said"]');
  } catch (err) {
    error.value = handleError(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="people.length || said" class="space-y-2">
    <Alert v-if="said" tone="ok" tabindex="-1" data-test="first-said">{{
      said
    }}</Alert>
    <Notice
      v-if="people.length"
      level="attention"
      :title="tn('users.home.title', people.length)"
      data-test="first-sign-ins"
    >
      <Alert v-if="error" tone="error" data-test="first-error">{{
        error
      }}</Alert>
      <ul class="divide-y divide-border">
        <li
          v-for="u in people"
          :key="u.signIn"
          class="space-y-2 py-3"
          :data-id="u.signIn"
          data-test="first-sign-in"
        >
          <p class="break-words">
            {{
              t(`users.home.who.${u.kind}`, {
                name: u.name,
                at: when(u.firstSignInAt ?? ''),
              })
            }}
          </p>
          <div class="flex flex-wrap gap-2">
            <Button
              size="sm"
              :disabled="busy"
              :aria-label="`${t('users.do.confirm')}: ${u.name}`"
              data-test="first-seen"
              @click="run(u, 'confirm')"
              >{{ t('users.do.confirm') }}</Button
            >
            <Button
              size="sm"
              variant="outline"
              :to="{ name: 'credentials', query: { person: u.signIn } }"
              class="max-w-full whitespace-normal"
              data-test="first-not-them"
              ><span class="min-w-0 break-words">{{
                t('users.home.notThem', { name: u.name })
              }}</span></Button
            >
            <Button
              v-if="u.browsers.length"
              size="sm"
              variant="outline"
              :disabled="busy"
              :aria-label="`${t('ownerAccount.browser.end')}: ${u.name}`"
              data-test="first-end"
              @click="run(u, 'end')"
              >{{ t('ownerAccount.browser.end') }}</Button
            >
          </div>
        </li>
      </ul>
      <p class="text-sm">{{ t('users.home.how') }}</p>
    </Notice>
  </div>
</template>
