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
import { toSee, waitsOf } from '../lib/users';
import type { UserView } from '../lib/users';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import Notice from './ui/Notice.vue';

const page = useLoad(() => api.users(token()));
onMounted(page.load);
const people = computed(() => toSee(page.data.value?.users ?? []));
/**
 * Issue 414 U3 (Product/UX S2): with an approver who waits, each explanation
 * stands beside the person it is about, never after both.
 */
const hasApprover = computed(() =>
  people.value.some((u) => u.kind === 'approver')
);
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
          <!-- 339177b3's S3-2: nobody answered in 24 hours; it has ended. -->
          <template v-if="waitsOf(u)?.isLate">
            <p class="break-words" data-test="first-late">
              {{
                t(
                  u.isAgain
                    ? 'users.state.tapLateAgain'
                    : 'users.state.tapLate',
                  {
                    name: u.name,
                  }
                )
              }}
            </p>
            <Button
              size="sm"
              :to="{ name: 'credentials', query: { person: u.signIn } }"
              class="max-w-full whitespace-normal"
              data-test="first-late-passphrase"
              ><span class="min-w-0 break-words">{{
                t('confirmPerson.newPassphrase', { name: u.name })
              }}</span></Button
            >
          </template>
          <template v-else>
            <p class="break-words">
              {{
                // N2: after a forgotten password it is a new sign-in, not
                // the first; the time is that of the password they have now.
                t(`users.home.${u.isAgain ? 'again' : 'who'}.${u.kind}`, {
                  name: u.name,
                  at: when(u.signedInAt ?? u.firstSignInAt ?? ''),
                })
              }}
            </p>
            <p
              v-if="u.kind === 'approver'"
              class="text-sm"
              data-test="first-how-approver"
            >
              {{ t('users.home.howApprover') }}
            </p>
            <p
              v-else-if="hasApprover"
              class="text-sm"
              data-test="first-how-row"
            >
              {{ t('users.home.how') }}
            </p>
            <div class="flex flex-wrap gap-2">
              <!-- Issue 414 U3: an approver waits for the owner's tap. -->
              <Button
                v-if="u.kind === 'approver'"
                size="sm"
                :to="{ name: 'confirm-approver', params: { id: u.signIn } }"
                class="max-w-full whitespace-normal"
                data-test="first-tap"
                ><span class="min-w-0 break-words">{{
                  t('users.home.tap', { name: u.name })
                }}</span></Button
              >
              <Button
                v-else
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
                :to="{
                  name: 'credentials',
                  query: { person: u.signIn, why: 'notThem' },
                }"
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
          </template>
        </li>
      </ul>
      <p v-if="!hasApprover" class="text-sm">{{ t('users.home.how') }}</p>
    </Notice>
  </div>
</template>
