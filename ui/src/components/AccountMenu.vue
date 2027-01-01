<script setup lang="ts">
/**
 * #71 S2-6 (ui r91 U1, r94): the account menu: who is signed in, the
 * language, the theme, and Sign out. At the foot of the sidebar and the
 * Menu's panel (`up`: it opens upward, the button shows the name and the
 * role); in the bar for a cashier, and signed out (the sign-in page, the
 * language and the theme only). A disclosure: it closes on Escape
 * (focus back to its button), on a click outside, and on navigation. Its
 * panel stays in the page while closed (v-show), so the pickers keep their
 * state; nothing here reads or stores the token.
 */
import { nextTick, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { LANGUAGES } from '../lib/i18n';
import type { Lang } from '../lib/money';
import { session, setLang, t } from '../lib/session';
import StopQuestions from './StopQuestions.vue';
import ThemeSwitch from './ThemeSwitch.vue';
import Button from './ui/Button.vue';
import Select from './ui/Select.vue';

withDefaults(
  defineProps<{
    up?: boolean;
    role?: string;
    /**
     * Product/UX U1 review S4 9: the sidebar's and the panel's menus are
     * both in the page below 1024 px, so each has its own id.
     */
    menuId?: string;
  }>(),
  { up: false, role: '', menuId: 'account-menu' }
);
const emit = defineEmits<{ (e: 'sign-out'): void }>();
const route = useRoute();
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const button = ref<HTMLButtonElement | null>(null);

function outside(e: Event) {
  const el = root.value;
  if (el && e.target instanceof Node && !el.contains(e.target)) close(false);
}
function close(focus: boolean) {
  open.value = false;
  if (focus) void nextTick(() => button.value?.focus());
}
function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || !open.value) return;
  e.stopPropagation();
  close(true);
}
function signOut() {
  open.value = false;
  emit('sign-out');
}

watch(
  () => route.fullPath,
  () => {
    open.value = false;
  }
);
watch(open, (o) => {
  if (typeof document === 'undefined') return;
  if (o) document.addEventListener('pointerdown', outside);
  else document.removeEventListener('pointerdown', outside);
});
onUnmounted(() => {
  if (typeof document !== 'undefined')
    document.removeEventListener('pointerdown', outside);
});
</script>

<template>
  <div
    ref="root"
    class="account"
    :class="{ 'account-up': up }"
    data-test="account"
    @keydown="onKey"
  >
    <button
      ref="button"
      type="button"
      class="menu-button account-button inline-flex flex-col"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-controls="menuId"
      :aria-label="
        session.token
          ? t('app.accountOf', { name: session.name })
          : t('app.preferences')
      "
      data-test="account-button"
      @click="open = !open"
    >
      <span class="truncate">{{
        session.token ? session.name : t('app.preferences')
      }}</span>
      <span
        v-if="session.token && role"
        class="text-xs text-text-muted truncate"
        data-test="account-role"
        >{{ role }}</span
      >
    </button>
    <div
      v-show="open"
      :id="menuId"
      class="account-panel"
      data-test="account-panel"
    >
      <p
        v-if="session.token"
        class="text-sm text-text-muted break-words"
        data-test="signed-in-as"
      >
        {{
          t(
            session.role === 'cashier'
              ? 'app.signedInAsCashier'
              : 'app.signedInAs',
            { name: session.name }
          )
        }}
      </p>
      <label class="account-field">
        <span class="text-sm">{{ t('app.language') }}</span>
        <Select
          :model-value="session.lang"
          data-test="lang"
          @update:model-value="(v) => setLang(v as Lang)"
        >
          <!-- Each language in its own name (locales/<code>.ts). -->
          <option
            v-for="l in LANGUAGES"
            :key="l.code"
            :value="l.code"
            :lang="l.code"
          >
            {{ l.name }}
          </option>
        </Select>
      </label>
      <div class="account-field">
        <span class="text-sm" aria-hidden="true">{{ t('app.theme') }}</span>
        <ThemeSwitch />
      </div>
      <!-- Issue 247: a cashier has no sidebar; Settings (This device) is
           here for them. -->
      <RouterLink
        v-if="session.token && session.role === 'cashier'"
        :to="{ name: 'settings' }"
        class="text-sm underline"
        data-test="account-settings"
        >{{ t('nav.settings') }}</RouterLink
      >
      <!-- Issue 310: the owner's, while their agent may ask people. -->
      <StopQuestions :open="open" />
      <Button
        v-if="session.token"
        variant="outline"
        size="sm"
        data-test="signout"
        @click="signOut"
      >
        {{ t('app.signOut') }}
      </Button>
    </div>
  </div>
</template>

<style>
.account {
  position: relative;
  min-width: 0;
}
.account-button {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-start;
  /* S3 7 (Product/UX U1 review): in a narrow bar (a cashier at 390 px) it
     shrinks with its box and the name truncates, never past the window. */
  max-width: min(11rem, 100%);
  min-width: 0;
  font-weight: 500;
}
.account-button > span {
  max-width: 100%;
}
.account-up .account-button {
  max-width: none;
  width: 100%;
  text-align: left;
}
/* As wide as the button: the sidebar and the Menu panel scroll, so their
   edge would cut off a wider box. A long name wraps. */
.account-up .account-panel {
  top: auto;
  bottom: calc(100% + 0.375rem);
  left: 0;
  right: 0;
  width: auto;
  min-width: 0;
  max-width: none;
}
.account-panel {
  position: absolute;
  right: 0;
  top: calc(100% + 0.375rem);
  z-index: 30;
  width: max-content;
  min-width: 14rem;
  max-width: calc(100vw - 1.5rem);
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 0.75rem;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-lg);
}
.account-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
}
</style>
