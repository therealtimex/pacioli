/**
 * #77 G2: who is signed in, for the shell's and the till's entries. The
 * shell's components read the app's one session (lib/session) and the
 * waiting count (lib/waiting), as in the app. A state sets them as it is
 * drawn, in memory only: the sign-in functions aren't used, so nothing is
 * stored. One page draws one session, so a state that signs in someone
 * other than its entry's default is `alone` (drawn on its own).
 */
import { defineComponent, h, nextTick, ref } from 'vue';
import { useRouter } from 'vue-router';
import type { VNodeChild } from 'vue';
import { session } from '../src/lib/session';
import type { Role } from '../src/lib/session';
import { waiting } from '../src/lib/waiting';
import type { Lang } from '../src/lib/money';
import type { CompanyCopyView } from '../src/lib/companyCopy';
import type { CompanyView } from '../src/lib/views';
import { COMPANY, PARTIES, VN_COMPANY, VN_PARTIES } from './sample/company';

export interface SampleSession {
  name: string;
  role: Role;
  /** `owner`, or a named approver's or viewer's APC-…. */
  credential: string | null;
  owner: boolean;
  /** Issue 360: at the approval pages' own address, on their device. */
  device?: boolean;
  /** Issue 414: the owner, signed in with their password. */
  byPassword?: boolean;
  /** How many requests wait; null: not known (nothing shown). */
  waiting: number | null;
  lang?: Lang;
  zoneLoading?: boolean;
  signedOut?: boolean;
  /** The page this sign-in is on (a viewer has no Home: Approvals). */
  route?: string;
  /** The company's name, if not the sample's (a long one). */
  companyName?: string;
  /** The company's id, if not 'sample' (per-company device flags). */
  companyId?: string;
  /** The company's time zone, if not the sample's. */
  timeZone?: string;
  /**
   * G3 S10a: the company's view, if not the US sample's (VN_COMPANY): its
   * name, currency and zone, unless set above.
   */
  companyView?: CompanyView;
  /** Issue 376: this company file is a copy. */
  companyCopy?: CompanyCopyView;
}

const OWNER: SampleSession = {
  name: PARTIES.owner,
  role: 'approver',
  credential: 'owner',
  owner: true,
  waiting: 3,
};

/** The sample sign-ins (names made up, as the sample company is). */
export const SIGNED_IN: Record<
  'owner' | 'cashier' | 'viewer' | 'namedApprover' | 'vnOwner',
  SampleSession
> = {
  owner: OWNER,
  /** G3 S10a: the owner of the Vietnamese sample company (VND). */
  vnOwner: {
    name: VN_PARTIES.owner,
    role: 'approver',
    credential: 'owner',
    owner: true,
    waiting: 1,
    companyId: 'sample-vn',
    companyView: VN_COMPANY,
  },
  cashier: {
    name: 'Jo Park (sample cashier)',
    role: 'cashier',
    credential: null,
    owner: false,
    waiting: null,
  },
  viewer: {
    name: 'Ana Silva (sample viewer)',
    role: 'viewer',
    credential: 'APC-0001',
    owner: false,
    waiting: 5,
    route: '/approvals',
  },
  namedApprover: {
    name: 'Lee Chen (sample approver)',
    role: 'approver',
    credential: 'APC-0002',
    owner: false,
    waiting: 2,
  },
};

/** The state drawn with this sign-in (and language) in the app's session. */
export function as(who: SampleSession, render: () => VNodeChild): VNodeChild {
  return h(
    defineComponent({
      setup() {
        const view = who.companyView ?? COMPANY;
        Object.assign(session, {
          token: who.signedOut
            ? null
            : who.byPassword
            ? 'pacioli-owner-sample'
            : 'gallery-sample',
          wrongTries: 0,
          name: who.signedOut ? '' : who.name,
          role: who.role,
          credential: who.credential,
          owner: who.owner,
          device: Boolean(who.device),
          cashier:
            who.role === 'cashier'
              ? { id: 'sample-login', fullName: who.name }
              : null,
          company: who.signedOut
            ? null
            : {
                id: who.companyId ?? 'sample',
                name: who.companyName ?? view.companyName,
                currency: view.currency,
                timeZone: who.timeZone ?? view.timeZone,
                timeZoneSource: 'set',
              },
          companyView: view,
          companyCopy: who.companyCopy ?? null,
          zoneLoading: Boolean(who.zoneLoading),
          lang: who.lang ?? 'en',
        });
        if (typeof document !== 'undefined')
          document.documentElement.lang = session.lang;
        waiting.count = who.waiting;
        // v0.4.7: a viewer lands on Approvals (no Home); the menu marks it.
        const router = useRouter();
        if (who.route) void router.replace(who.route);
        else if (router.currentRoute.value.path !== '/')
          void router.replace('/');
        return render;
      },
    })
  );
}

/** The state with a click on `selector` once drawn (a disclosure opened). */
export function clicked(
  selector: string,
  render: () => VNodeChild
): VNodeChild {
  return h(
    defineComponent({
      mounted() {
        (this.$el as Element | null)?.parentElement
          ?.querySelector<HTMLElement>(selector)
          ?.click();
      },
      render: () => h('div', null, [render()]),
    })
  );
}

/**
 * G3 S10c: the state after each step in turn, the page redrawn between
 * them: a selector is clicked (a quick reason, then Approve, then
 * Confirm); a [selector, text] pair types the text into that field. A
 * selector not found inside the state is looked for in the whole page (a
 * dialog drawn at its end). A select takes its value the same way.
 */
export function steps(
  selectors: (string | [string, string])[],
  render: () => VNodeChild
): VNodeChild {
  return h(
    defineComponent({
      async mounted() {
        const root = (this.$el as Element | null)?.parentElement;
        const find = (s: string) =>
          root?.querySelector<HTMLElement>(s) ??
          document.querySelector<HTMLElement>(s);
        for (const s of selectors) {
          await nextTick();
          await new Promise((r) => setTimeout(r, 0));
          if (typeof s === 'string') {
            find(s)?.click();
            continue;
          }
          const field = find(s[0]) as HTMLInputElement | null;
          if (!field) continue;
          field.value = s[1];
          field.dispatchEvent(new Event('input', { bubbles: true }));
          field.dispatchEvent(new Event('change', { bubbles: true }));
        }
      },
      render: () => h('div', null, [render()]),
    })
  );
}

/**
 * G3 S10c: a settings form that only tells its page it saved (the page
 * reloads): the gallery says so under it, as a status line.
 */
export function savedLine(
  draw: (onSaved: () => void) => VNodeChild
): VNodeChild {
  return h(
    defineComponent({
      setup() {
        const done = ref(false);
        return () =>
          h('div', { class: 'space-y-2' }, [
            draw(() => {
              done.value = true;
            }),
            done.value
              ? h(
                  'p',
                  {
                    class: 'text-sm',
                    role: 'status',
                    'data-test': 'gallery-saved',
                  },
                  'Saved. Here the page reloads its settings.'
                )
              : null,
          ]);
      },
    })
  );
}
