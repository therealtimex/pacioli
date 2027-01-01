/**
 * Pacioli approval UI: the only HTTP client. It calls the approver surface
 * (`/api/approvals`, Bearer approver token), `/api/health` and
 * `/api/sign-in-help` (no token), and (#11) `/api/ui/drafts/…` for drafts a
 * person starts in the UI. It never calls `/api/agent-tools`. It sends a
 * decision (as `human`, the default, or `delegate`), a draft a person typed
 * (#11), and, through the approval core's own route, the posting of a
 * person's own approved draft: the core's posting gate decides, never this
 * client.
 *
 * Paths are relative ("api/…") so the page also works when the Local App
 * host serves it under a sub-path.
 */
import type { PurchaseAnswerBody } from './purchaseAnswers';
import type { NotesShown } from './notesShown';
import type { LaterSaid, WithdrawnView, WithdrawSaid } from './withdraw';
import type { Approval, ApproverKind, Batch } from './view';
import { ADDRESS_GATE, ApiError } from './apiError';
import type {
  ChangeToSign,
  DeviceState,
  PasskeysPageView,
  PasskeyStart,
  PasskeyStep,
} from './device';
import type { DeviceSignature, SignOptions } from './webauthn';
import { inboxSearch } from './inbox';
import type {
  AnswerAct,
  AskingView,
  AskLimitValues,
  EnteredPerson,
} from './asking';
import type { PersonToEnter } from './asking';
import { WAITS_FOR_PASSKEY } from './passkeyWords';
import type { InboxAnswer, InboxQuery } from './inbox';
import type { SignInHelp } from './signin';
import type { MadeUser, MyWait, ToConfirm, UsersAnswer } from './users';
import type {
  ChoosePassword,
  OwnerAccountView,
  PasswordSignIn,
  WhichCompany,
} from './ownerAccount';
import type { PeriodLock } from './periodClose';
import type { FctTerms, FctTermsBody } from './fctTerms';
import type { RelatedBody, RelatedTerms } from './relatedParties';
import type { VndRatesBody } from './vndRates';
import type { VndStatementRatesBody } from './vndStatements';
import type { CardClearingOn, PayoutAnswer } from './cardClearing';
import type {
  EInvoicePreview,
  EInvoiceSettings,
  EInvoiceSettingsRequest,
} from './einvoiceSettings';
import type { SgIdentifiers, SgIdentifiersRequest } from './sgIdentifiers';
import type { CovenantSet, CovenantSetRequest } from './covenants';
import type {
  CompanyAddressInput,
  CompanyChangeRequest,
  CompanyProfile,
} from './companyProfile';
import type { DonorLetterOut } from './donors';
import type { LateFeeRuleView, PropertyUnitView } from './association';
import type { CarLimitBody } from './carLimit';
import type {
  VatAnsweredBody,
  VatFiledBody,
  VatFiledPage,
} from './vatFiled';
import type { VatLinesBody } from './vatStated';
import type {
  VatNumbersBody,
  VatNumbersPage,
  VatNumbersPreview,
} from './vatNumbers';
import { dispositionName, sourceState } from './sources';
import type { TellChoice, TellLanguage, TellOwner } from './tellOwner';
import type {
  ClaimedToken,
  CreatedCompany,
  OrganizationTypeOption,
  SetupStatus,
} from './setup';
import type {
  ClosePreview,
  CloseResult,
  PricedCart,
  ReturnPreview,
  SaleResult,
  TillSale,
} from './till';
import { askPatiently } from './slowAnswer';

export { ApiError, isTokenRefusal, ownRefusal } from './apiError';

/** The most requests or batches one read of them gives (listApprovals). */
export const LIST_LIMIT = 500;

/** Issue 231 part 2: the calls on your own draft's source files. */
export interface OwnSourceBody {
  draftedBy: string;
  idempotencyKey: string;
  schemaName: string;
  name: string;
}
export interface OwnSourceResult {
  changed?: boolean;
  file?: {
    fileName: string;
    mediaType: string;
    bytes: number;
    sha256: string;
  } | null;
  removed?: string;
  renamedFrom?: string;
  alreadyAttached?: boolean;
  /** Issue 231 part 3: a posted record's file was there already. */
  alreadyThere?: boolean;
  putBack?: boolean;
}

export interface Health {
  status: string;
  company?: { name: string; country: string; currency: string };
  approvals?: { approverConfigured: boolean };
  /**
   * Issue 234: main's file was refused as a what-if copy (reason only);
   * issue 387 (v0.4.59): for a file that needs a later Pacioli, the version.
   */
  mainRefused?: { code: string; reason: string; needs?: string };
  /** How many companies are open, given only when there are more than one. */
  companies?: number;
  /** Issue 303: a large batch is being approved or posted. */
  busy?: boolean;
  /** Issue 376: the one company open is a copy. */
  companyCopy?: import('./companyCopy').CompanyCopyView;
}

type Fetch = typeof fetch;

/**
 * Every call of the pages sends cookies to Pacioli's own origin, and never to
 * another (never to any origin). Pacioli takes none as a sign-in, only the
 * Authorization header; but a web address in front of it may want its own
 * password's cookie on every request, or it answers in Pacioli's place.
 */
export const PAGE_CREDENTIALS: RequestCredentials = 'same-origin';

/** RealTimeX Cloud's gate marks its own refusals so; the computer can't. */
export const GATE_REFUSAL_HEADER = 'x-realtimex-gate-refusal';

/** Pacioli's own refusals name a code: `{ error: { code } }` or `code`. */
function hasPacioliCode(json: Record<string, unknown> | null): boolean {
  if (!json) return false;
  const nested = json.error as { code?: unknown } | string | undefined;
  return (
    (typeof json.code === 'string' && json.code !== '') ||
    (typeof nested === 'object' &&
      nested !== null &&
      typeof nested.code === 'string' &&
      nested.code !== '')
  );
}

/**
 * Pacioli's refusals to show a key through a web server: their details (the
 * tunnel and the page, for the technical help) come inside `error`. Only
 * these: the pages read `err.details` in many places, and get what they
 * always got.
 */
const DETAILS_INSIDE = ['setup_through_web_server', 'keys_through_web_server'];

/**
 * Whether the web address in front of Pacioli answered, not Pacioli: its
 * gate's mark; an answer that came by a redirect (Pacioli's API never
 * redirects: that is a sign-in page); a 401 or 407 that isn't Pacioli's own
 * refusal (no body, another body, a page); or a page where JSON was asked.
 * `json` is null when the body wasn't JSON. A 5xx without the mark is a web
 * server in front while Pacioli doesn't answer (restarting): no answer from
 * Pacioli, asked again as before, whatever its body. So is a 429 without the
 * mark: a web server in front asks to wait (339177b3, v0.4.94).
 */
export function fromAddressInFront(
  res: Response,
  json: Record<string, unknown> | null
): boolean {
  if (res.headers?.get?.(GATE_REFUSAL_HEADER)) return true;
  if (res.status >= 500 || res.status === 429) return false;
  if (res.redirected === true || res.type === 'opaqueredirect') return true;
  if ((res.status === 401 || res.status === 407) && !hasPacioliCode(json))
    return true;
  const type = res.headers?.get?.('content-type') ?? '';
  return json === null && /text\/html/i.test(type);
}

const addressInFront = (res: Response) =>
  new ApiError(
    res.status,
    ADDRESS_GATE,
    'The web address in front of Pacioli asks for its own password.'
  );

/** The body as JSON, or null. */
async function jsonOrNull(
  res: Response
): Promise<Record<string, unknown> | null> {
  try {
    const json = (await res.json()) as unknown;
    return json && typeof json === 'object'
      ? (json as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Issue 303: `fetch`; a long wait asks whether Pacioli is busy. */
export const patientFetch: Fetch = (...asked) =>
  askPatiently(
    () => fetch(...asked),
    async () => {
      const res = await fetch('/api/health', { cache: 'no-store' });
      return ((await res.json()) as Health).busy === true;
    }
  );

/**
 * `written`: told of each change that Pacioli took; `marking`: asked as
 * a request starts, and told of the mark that its answer brings
 * (lib/booksMark.ts).
 */
export function createApi(
  base = '',
  fetchImpl: Fetch = (...a) => fetch(...a),
  written: () => void = () => undefined,
  marking: () => (mark: string | null | undefined) => void = () => () =>
    undefined
) {
  async function call<T>(
    token: string | null,
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    body?: unknown,
    // Issue 414: a sign-out goes on when the tab is closed right after.
    { keepalive = false }: { keepalive?: boolean } = {}
  ): Promise<T> {
    const marked = marking();
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store',
        credentials: PAGE_CREDENTIALS,
        ...(keepalive ? { keepalive: true } : {}),
      });
    } catch (err) {
      throw new ApiError(
        0,
        'NETWORK',
        err instanceof Error ? err.message : String(err)
      );
    }

    const read = await jsonOrNull(res);
    if (fromAddressInFront(res, read)) throw addressInFront(res);
    const json: Record<string, unknown> = read ?? {};

    if (!res.ok || json.success === false) {
      const nested = json.error as
        | { code?: string; message?: string; details?: unknown }
        | string
        | undefined;
      const code =
        (json.code as string | undefined) ??
        (typeof nested === 'object' ? nested?.code : undefined) ??
        String(res.status);
      const message =
        (typeof nested === 'string' ? nested : nested?.message) ??
        res.statusText ??
        'error';
      const inside =
        typeof nested === 'object' && DETAILS_INSIDE.includes(code)
          ? nested?.details
          : undefined;
      throw new ApiError(res.status, code, message, json.details ?? inside);
    }

    // Issue 360: stored, not saved. A page that goes on would say it's done.
    if (json.waitsFor === 'passkey') {
      throw new ApiError(
        res.status,
        WAITS_FOR_PASSKEY,
        String(json.message ?? ''),
        json
      );
    }

    marked(res.headers?.get?.('x-pacioli-books'));
    // A view that has a lot to say is asked for by POST: that is no change.
    if (method !== 'GET' && !path.startsWith('api/view/')) written();
    return json as T;
  }

  /**
   * #36: a source file's bytes (`GET /api/view/source-file/:sha256`), the
   * token in the Authorization header, never in the URL. Errors come in the
   * view API's JSON envelope (409 FILE_CHANGED, 404). `state` is the
   * route's X-Source-State (master 373aa914): `attached` (on the document
   * now) or `approved` (only in what a live request signed: the version
   * approved before the draft's file was replaced); null if not given.
   */
  async function sourceFile(
    token: string,
    sha256: string
  ): Promise<{
    bytes: Uint8Array;
    mediaType: string;
    fileName: string | null;
    state: 'attached' | 'approved' | null;
  }> {
    let res: Response;
    try {
      res = await fetchImpl(
        `${base}api/view/source-file/${encodeURIComponent(sha256)}`,
        {
          method: 'GET',
          headers: { authorization: `Bearer ${token}` },
          cache: 'no-store',
          credentials: PAGE_CREDENTIALS,
        }
      );
    } catch (err) {
      throw new ApiError(
        0,
        'NETWORK',
        err instanceof Error ? err.message : String(err)
      );
    }
    // Bytes, perhaps a page of the owner's own: only the mark, a redirect or
    // a 401 tell the address in front from Pacioli here.
    if (res.ok && fromAddressInFront(res, {})) throw addressInFront(res);
    if (!res.ok) {
      const read = await jsonOrNull(res);
      if (fromAddressInFront(res, read)) throw addressInFront(res);
      const json: Record<string, unknown> = read ?? {};
      throw new ApiError(
        res.status,
        (json.code as string | undefined) ?? String(res.status),
        (json.error as string | undefined) ?? res.statusText ?? 'error',
        json.details
      );
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      mediaType: (res.headers.get('content-type') ?? '').split(';')[0].trim(),
      fileName: dispositionName(res.headers.get('content-disposition')),
      state: sourceState(res.headers.get('x-source-state')),
    };
  }

  /**
   * #45 (tools-dev, master 71635f0f): a party's statement as a PDF (`GET
   * /api/view/party-statement.pdf?party&from&to[&side&language]`), the
   * bytes, the token in the Authorization header. Errors come in the view
   * API's JSON envelope (an unknown party 404, `to` before `from` 400).
   */
  async function statementPdf(
    token: string,
    params: Record<string, string | null | undefined>
  ) {
    return viewPdf(token, 'party-statement.pdf', params);
  }

  /**
   * ui r142 (core2 r120, issue 108): a statutory form as a PDF (`GET
   * /api/view/statutory-form.pdf?form&asOf|from&to`), for an approver
   * only (the owner or a named approver; a viewer is refused).
   */
  async function formPdf(
    token: string,
    params: Record<string, string | null | undefined>
  ) {
    return viewPdf(token, 'statutory-form.pdf', params);
  }

  /**
   * Task 108b (issue 108, core2 r122): an accounting book as a PDF (`GET
   * /api/view/accounting-book.pdf?book&from&to&account&party`), for an
   * approver only (the owner or a named approver; a viewer is refused).
   * Issue 112's household page prints its book with it too.
   */
  async function bookPdf(
    token: string,
    params: Record<string, string | null | undefined>
  ) {
    return viewPdf(token, 'accounting-book.pdf', params);
  }

  /**
   * pdf.js's two files, which PdfFrame hands to its sandboxed frame (the
   * frame's own requests would go out as another site's). No token: the
   * published files, the same for everyone.
   */
  async function pdfjsFile(
    file: 'pdf.min.mjs' | 'pdf.worker.min.mjs'
  ): Promise<ArrayBuffer> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}pdf-frame/pdfjs/${file}`, {
        method: 'GET',
        cache: 'no-cache',
        credentials: PAGE_CREDENTIALS,
      });
    } catch (err) {
      throw new ApiError(
        0,
        'NETWORK',
        err instanceof Error ? err.message : String(err)
      );
    }
    if (fromAddressInFront(res, {})) throw addressInFront(res);
    if (!res.ok)
      throw new ApiError(res.status, String(res.status), res.statusText);
    return res.arrayBuffer();
  }

  /** A view's PDF: the bytes, the token in the Authorization header. */
  async function viewPdf(
    token: string,
    route: string,
    params: Record<string, string | null | undefined>
  ): Promise<{
    bytes: Uint8Array;
    mediaType: string;
    fileName: string | null;
  }> {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params))
      if (v !== null && v !== undefined && v !== '') qs.set(k, v);
    let res: Response;
    try {
      res = await fetchImpl(`${base}api/view/${route}?${qs.toString()}`, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
        cache: 'no-store',
        credentials: PAGE_CREDENTIALS,
      });
    } catch (err) {
      throw new ApiError(
        0,
        'NETWORK',
        err instanceof Error ? err.message : String(err)
      );
    }
    // Bytes, perhaps a page of the owner's own: only the mark, a redirect or
    // a 401 tell the address in front from Pacioli here.
    if (res.ok && fromAddressInFront(res, {})) throw addressInFront(res);
    if (!res.ok) {
      const read = await jsonOrNull(res);
      if (fromAddressInFront(res, read)) throw addressInFront(res);
      const json: Record<string, unknown> = read ?? {};
      throw new ApiError(
        res.status,
        (json.code as string | undefined) ?? String(res.status),
        (json.error as string | undefined) ?? res.statusText ?? 'error',
        json.details
      );
    }
    return {
      bytes: new Uint8Array(await res.arrayBuffer()),
      mediaType: (res.headers.get('content-type') ?? '').split(';')[0].trim(),
      fileName: dispositionName(res.headers.get('content-disposition')),
    };
  }

  /**
   * #25: create the company (`POST /api/setup/company`) with the approver
   * token. The server's errors come as `{ error: { code, message, field } }`:
   * the field goes in the ApiError's details.
   */
  async function createCompany(
    token: string,
    body: Record<string, unknown>
  ): Promise<{ created: boolean; company: CreatedCompany }> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}api/setup/company`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: PAGE_CREDENTIALS,
      });
    } catch (err) {
      throw new ApiError(
        0,
        'NETWORK',
        err instanceof Error ? err.message : String(err)
      );
    }
    const read = await jsonOrNull(res);
    if (fromAddressInFront(res, read)) throw addressInFront(res);
    const json: Record<string, unknown> = read ?? {};
    if (!res.ok) {
      const e = (json.error ?? {}) as {
        code?: string;
        message?: string;
        field?: string;
        withdrawn?: unknown;
      };
      throw new ApiError(
        res.status,
        e.code ?? String(res.status),
        e.message ?? res.statusText ?? 'error',
        e.field
          ? {
              field: e.field,
              // issue 168: what replaced a withdrawn currency.
              ...(e.withdrawn ? { withdrawn: e.withdrawn } : {}),
            }
          : undefined
      );
    }
    return json as { created: boolean; company: CreatedCompany };
  }

  /**
   * #21, the till's writes (`POST /api/till/...`, agent-tools/till/
   * tillHttp.ts), approver token (owner-run tills, v1; an agent token is
   * 403). Each write carries its idempotency key; the caller resends the
   * same body under the same key after no answer. Refusals come in the
   * approval routes' envelope, `{ success: false, error, code, details }`.
   */
  /**
   * #71 v2 (task 71, S4 1): who wants to know when the approvals changed
   * (the shell, to read the waiting count again): told after a decision, a
   * request (asked or asked again), a post and a till's closing went
   * through; never after a refusal, a read or a draft.
   */
  const changeListeners = new Set<() => void>();
  const changing = async <T>(p: Promise<T>): Promise<T> => {
    const out = await p;
    for (const fn of [...changeListeners]) {
      try {
        fn();
      } catch {
        /* a listener's failure isn't the caller's */
      }
    }
    return out;
  };

  const tillPost = <T>(token: string, path: string, body: object) =>
    call<T>(token, 'POST', `api/till/${path}`, body);
  const at = (session: string, rest = '') =>
    `sessions/${encodeURIComponent(session)}${rest}`;
  const till = {
    open: (token: string, body: Record<string, unknown>) =>
      tillPost<{
        replayed: boolean;
        session: {
          name: string;
          cashAccount: string;
          openingTotal: string;
          ledgerAtOpen: string;
          /** #73: against the till's last close; null for its first session. */
          openingDifference: string | null;
          expectedAtOpen: string | null;
          expectedFrom: string | null;
          lastClose: import('./till').TillLastCloseView | null;
          message: string;
        };
      }>(token, 'sessions', body),
    price: (token: string, session: string, body: Record<string, unknown>) =>
      tillPost<{ priced: PricedCart }>(token, at(session, '/price'), body),
    sale: (token: string, session: string, body: Record<string, unknown>) =>
      tillPost<{ replayed: boolean; sale: SaleResult }>(
        token,
        at(session, '/sales'),
        body
      ),
    discard: (
      token: string,
      session: string,
      invoice: string,
      body: Record<string, unknown>
    ) =>
      tillPost<{
        replayed: boolean;
        sale: { invoice: string; discarded: TillSale['discarded'] };
      }>(
        token,
        at(session, `/sales/${encodeURIComponent(invoice)}/discard`),
        body
      ),
    /** Issue 201: a return's figures, nothing recorded. */
    returnPreview: (
      token: string,
      session: string,
      body: Record<string, unknown>
    ) =>
      tillPost<{ preview: ReturnPreview }>(
        token,
        at(session, '/return-preview'),
        body
      ),
    returnSale: (
      token: string,
      session: string,
      body: Record<string, unknown>
    ) =>
      tillPost<{ replayed: boolean; sale: SaleResult }>(
        token,
        at(session, '/returns'),
        body
      ),
    closePreview: (
      token: string,
      session: string,
      body: Record<string, unknown>
    ) =>
      tillPost<{ preview: ClosePreview }>(
        token,
        at(session, '/close-preview'),
        body
      ),
    /**
     * Count, closing entry and the batch requested, in one; again with the
     * recorded count (a stale, rejected or stuck batch), the batch is
     * requested again. An empty session closes with nothing to post
     * (`batch: null`, `closed`).
     */
    close: (token: string, session: string, body: Record<string, unknown>) =>
      changing(tillPost<CloseResult>(token, at(session, '/close'), body)),
  };

  return {
    sourceFile,
    statementPdf,
    pdfjsFile,
    formPdf,
    bookPdf,
    createCompany,
    till,
    /**
     * #25, plugin mode: the approver token, shown once (`POST
     * /api/setup/claim`, server/routes/setup.ts). No credentials: the server
     * takes it only from this page in a browser (same origin). A second call
     * answers 410 already_shown. The caller keeps the token in memory only.
     */
    claimToken: (release?: string) =>
      call<ClaimedToken>(null, 'POST', 'api/setup/claim', {
        confirm: 'show-once',
        ...(release === undefined ? {} : { release }),
      }),
    /**
     * #25: whether the company still has to be created, and the countries
     * offered (no credentials). A server without the route answers 404:
     * nothing to set up.
     */
    setupStatus: async (): Promise<SetupStatus> => {
      try {
        return await call<SetupStatus>(null, 'GET', 'api/setup/company');
      } catch (err) {
        if (err instanceof ApiError && err.status === 404)
          return { setupNeeded: false };
        throw err;
      }
    },
    health: () => call<Health>(null, 'GET', 'api/health'),

    /** Issue 284: the mark of the books as they are now. */
    booksMark: (token: string) =>
      call<{ mark: string }>(token, 'GET', 'api/books-mark'),

    /** Where the approver token is (its file path, never the token). */
    signInHelp: () => call<SignInHelp>(null, 'GET', 'api/sign-in-help'),

    /** Issue 414: a name and a password for a key of this browser alone. */
    passwordSignIn: (body: {
      name: string;
      password: string;
      company?: string;
      newPassword?: string;
    }) =>
      call<PasswordSignIn | WhichCompany | ChoosePassword>(
        null,
        'POST',
        'api/sign-in',
        body
      ),
    /** Issue 414: viewers, cashiers and approvers, for the owner. */
    users: (token: string) => call<UsersAnswer>(token, 'GET', 'api/users'),
    newUser: (
      token: string,
      body: OwnerActBody & {
        kind: 'viewer' | 'cashier' | 'approver';
        fullName: string;
        replaces?: string;
      }
    ) => call<MadeUser>(token, 'POST', 'api/users', body),
    /** One person: `passphrase` answers the new one, once. */
    userPassphrase: (
      token: string,
      id: string,
      body: OwnerActBody & { isNotThem?: boolean; lapses?: string[] }
    ) =>
      call<MadeUser>(token, 'POST', `api/users/${encodeURIComponent(id)}/passphrase`, body),
    userAct: (
      token: string,
      id: string,
      act: 'confirm' | 'passkey-confirm' | 'end-old-key' | 'remove',
      body: OwnerActBody
    ) =>
      call<Record<string, unknown>>(
        token,
        'POST',
        `api/users/${encodeURIComponent(id)}/${act}`,
        body
      ),
    /** Issue 414 U3: the owner's tap page: whom, and which number. */
    userTap: (token: string, id: string) =>
      call<ToConfirm>(
        token,
        'GET',
        `api/users/${encodeURIComponent(id)}/tap`
      ),
    /** Yes or No, for the number the page showed. */
    userTapAnswer: (
      token: string,
      id: string,
      answer: 'tap-yes' | 'tap-no',
      body: OwnerActBody & { number: string }
    ) =>
      call<Record<string, unknown>>(
        token,
        'POST',
        `api/users/${encodeURIComponent(id)}/${answer}`,
        body
      ),
    /** Issue 414 U3: an approver's own browser: do I still wait? */
    myWait: (token: string) =>
      call<MyWait>(token, 'GET', 'api/my-sign-in/waiting'),
    changeMyPassword: (
      token: string,
      body: { present: string; password: string }
    ) =>
      call<{ endedBrowsers: number }>(
        token,
        'POST',
        'api/my-sign-in/change-password',
        body
      ),
    /** Issue 414: a browser that waits for the owner signs out by itself. */
    signOutWaiting: (token: string) =>
      call<{ ended: string[] }>(
        token,
        'POST',
        'api/my-sign-in/waiting/sign-out',
        {}
      ),
    signOutMine: (token: string, opts?: { keepalive?: boolean }) =>
      call<{ ended: string[] }>(
        token,
        'POST',
        'api/my-sign-in/sign-out',
        {},
        opts
      ),
    ownerAccount: (token: string) =>
      call<OwnerAccountView>(token, 'GET', 'api/owner-account'),
    prepareOwnerAccount: (
      token: string,
      body: { password: string; fullName?: string }
    ) =>
      call<{ ticket: string }>(
        token,
        'POST',
        'api/owner-account/prepare',
        body
      ),
    makeOwnerAccount: (
      token: string,
      body: OwnerActBody & { ticket: string; fullName?: string }
    ) =>
      call<{ name: string; lapsed: string[] }>(
        token,
        'POST',
        'api/owner-account',
        body
      ),
    confirmOwnerPassword: (token: string, password: string) =>
      call<{ confirmed: true }>(token, 'POST', 'api/owner-account/confirm', {
        password,
      }),
    changeOwnerPassword: (
      token: string,
      body: { present: string; password: string }
    ) =>
      call<{ endedBrowsers: number }>(
        token,
        'POST',
        'api/owner-account/change-password',
        body
      ),
    endOwnerBrowsers: (token: string, body: OwnerActBody & { ids: string[] }) =>
      call<{ ended: string[]; lapsed: string[] }>(
        token,
        'POST',
        'api/owner-account/browsers/end',
        body
      ),
    signOutOwner: (token: string, opts?: { keepalive?: boolean }) =>
      call<{ ended: string[] }>(
        token,
        'POST',
        'api/owner-account/sign-out',
        {},
        opts
      ),

    /**
     * A read-only view (`/api/view/<route>`, approver token; agent-tools/VIEW.md).
     * Empty params are not sent: the routes refuse unknown or empty ones.
     */
    view: async <T>(
      token: string,
      route: string,
      params: Record<string, string | null | undefined> = {}
    ): Promise<T> => {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== null && v !== undefined && v !== '') qs.set(k, v);
      }
      const q = qs.toString();
      const json = await call<Record<string, unknown>>(
        token,
        'GET',
        `api/view/${route}${q ? `?${q}` : ''}`
      );
      return unwrapView<T>(json);
    },

    /**
     * issue 109 (ui r143): a read-only view that takes a JSON body (`POST
     * /api/view/<route>`): `pit-return`, whose runs hit 414 in a URL (agent
     * r183). It reads only, through the same door as the GET views; the
     * read record keeps its kind, never the body.
     */
    viewPost: async <T>(
      token: string,
      route: string,
      body: Record<string, unknown>
    ): Promise<T> =>
      unwrapView<T>(
        await call<Record<string, unknown>>(
          token,
          'POST',
          `api/view/${route}`,
          body
        )
      ),

    /** #46: the company this approver token is for. */
    session: (token: string) =>
      call<{
        company: import('./companies').SessionCompany;
        /**
         * #65: who the token is; a cashier's carries their id and name.
         * #95: `viewer` for a viewer's sign-in; `approver` for the owner and
         * a named approver, told apart by `person`.
         */
        role?: 'approver' | 'cashier' | 'viewer';
        cashier?: { id: string; fullName: string };
        /**
         * #95: who signed in (not for a cashier): the owner's is `{ kind:
         * "owner", name: null, credential: "owner" }`; a named approver's or
         * viewer's has their name and `APC-…`. Absent from an older server.
         */
        person?: import('./credentials').Whoami;
        /** Issue 360: this is the approval listener's address. */
        device?: boolean;
      }>(token, 'GET', 'api/session'),
    /** #65: the company's cashiers (its approver only), never a digest. */
    cashiers: (token: string) =>
      call<import('./cashiers').OldCashiers>(
        token,
        'GET',
        'api/till/cashiers'
      ),
    /**
     * #65: a new cashier; the answer's token is shown once and kept nowhere.
     * The company's first live cashier adds agentTokenNowRequired and its
     * note (a sentence from the server).
     */
    newCashier: (token: string, body: OwnerActBody & { fullName: string; replaces?: string }) =>
      call<{
        cashier: import('./cashiers').Cashier;
        token: string;
        agentTokenNowRequired?: boolean;
        agentTokenNote?: string;
      }>(token, 'POST', 'api/till/cashiers', body),
    revokeCashier: (token: string, id: string, body: OwnerActBody) =>
      call<{ cashier: import('./cashiers').Cashier }>(
        token,
        'POST',
        `api/till/cashiers/${encodeURIComponent(id)}/revoke`,
        body
      ),
    /**
     * issue 114 (task 114p): the owner's retry of a refused or unknown
     * e-invoice (queued again; the next send looks it up first).
     */
    retryEInvoice: (token: string, invoice: string, body: OwnerActBody) =>
      call<{ issue: import('./einvoices').EInvoiceIssue }>(
        token,
        'POST',
        `api/einvoices/${encodeURIComponent(invoice)}/retry`,
        body
      ),
    /** #95: the company's named approvers and viewers, oldest first. */
    credentials: (token: string) =>
      call<{
        credentials: import('./credentials').Credential[];
        /** Issue 365: it has passkeys, and none of the owner's counts. */
        cannotMake?: boolean;
      }>(token, 'GET', 'api/approvals/credentials'),
    /**
     * #95: a new sign-in; the answer's token is shown once and kept
     * nowhere. The first person sign-in adds agentTokenNowRequired and its
     * note (as a cashier's, #65).
     */
    newCredential: (
      token: string,
      body: OwnerActBody & {
        kind: 'approver' | 'viewer';
        fullName: string;
        /** Issue 365: this person's old one, revoked with it. */
        replaces?: string;
      }
    ) =>
      call<{
        credential: import('./credentials').Credential;
        token: string;
        lapsed?: import('./credentials').LapsedRequest[];
        agentTokenNowRequired?: boolean;
        agentTokenNote?: string;
      }>(token, 'POST', 'api/approvals/credentials', body),
    /** #95: revoke one; a named approver's approved, unposted requests lapse. */
    revokeCredential: (token: string, id: string, body: OwnerActBody) =>
      call<{
        credential: import('./credentials').Credential;
        lapsed: import('./credentials').LapsedRequest[];
      }>(
        token,
        'POST',
        `api/approvals/credentials/${encodeURIComponent(id)}/revoke`,
        body
      ),
    /**
     * #95: what a sign-in read, newest first, a page at a time. r139: with
     * the app's own reads hidden or shown (r94's server; an older one
     * ignores it and sends them all, with no `hidden`).
     */
    credentialReads: (
      token: string,
      id: string,
      offset = 0,
      limit = 100,
      background: 'hide' | 'show' = 'show'
    ) =>
      call<{
        credential: import('./credentials').Credential;
        total: number;
        /** r94: the app's own reads left out (0 with `show`). */
        hidden?: number;
        reads: import('./credentials').CredentialRead[];
      }>(
        token,
        'GET',
        `api/approvals/credentials/${encodeURIComponent(
          id
        )}/reads?limit=${limit}&offset=${offset}&background=${background}`
      ),
    /** Issue 359: the approval rules, the owner's alone. */
    approvalRules: (token: string) =>
      call<{ rules: import('./approvalRules').RulesPageView }>(
        token,
        'GET',
        'api/approvals/rules'
      ),
    /** What saving would do; nothing is kept. */
    previewApprovalRules: (
      token: string,
      body: { rules: unknown[]; from: RulesVersion | null }
    ) =>
      call<{ preview: import('./approvalRules').RulesPreview }>(
        token,
        'POST',
        'api/approvals/rules/preview',
        body
      ),
    saveApprovalRules: (
      token: string,
      body: OwnerActBody & {
        rules: unknown[];
        from: RulesVersion | null;
        /** Issue 360: none of them asks for a passkey, to end asking. */
        stopAsking?: true;
      }
    ) => call<{ changed: boolean }>(token, 'POST', 'api/approvals/rules', body),
    confirmApprovalRules: (
      token: string,
      body: OwnerActBody & {
        choice: RulesVersion | { rules: unknown[] };
        seen: string;
      }
    ) => call<object>(token, 'POST', 'api/approvals/rules/confirm', body),
    /** Issue 360: an older company file without rules, as it is. */
    goOnWithOlderFile: (token: string, body: OwnerActBody & { seen: string }) =>
      call<object>(token, 'POST', 'api/approvals/rules/older-file', body),
    confirmApprovalRulesHere: (
      token: string,
      body: OwnerActBody & { shown: RulesVersion }
    ) => call<object>(token, 'POST', 'api/approvals/rules/confirm-here', body),
    /** #46: the owner's every company (and broken folders); else its own. */
    companies: (token: string) =>
      call<import('./companies').CompaniesView>(token, 'GET', 'api/companies'),
    /**
     * #46: a further company (main's approver token only). Its two tokens
     * come back once: the caller keeps them in memory only.
     */
    newCompany: (token: string, body: Record<string, unknown>) =>
      call<import('./companies').MadeCompany>(
        token,
        'POST',
        'api/companies',
        body
      ),
    /**
     * #64, the owner only; each body carries the owner's name and reason
     * (lib/companies ownerAct), logged in main's action log.
     */
    archiveCompany: (token: string, id: string, body: OwnerActBody) =>
      call<{
        company: { id: string; name: string | null; archivedAt: string };
        /** tools r124 (lead r122 S3): the one left in its tie, linked now. */
        settled?: {
          id: string;
          workspace: import('./companies').CompanyWorkspace;
        };
      }>(
        token,
        'POST',
        `api/companies/${encodeURIComponent(id)}/archive`,
        body
      ),
    /** Backed up first: the answer names the backup it made. */
    unarchiveCompany: (token: string, id: string, body: OwnerActBody) =>
      call<{
        company: { id: string; name: string | null };
        /** null when none was needed; `reason` says why. */
        backup: { backup: string | null; reason: string };
        /** #68: back to two open companies: every agent needs its key. */
        agentKeysNowRequired?: boolean;
      }>(
        token,
        'POST',
        `api/companies/${encodeURIComponent(id)}/unarchive`,
        body
      ),
    renameCompany: (
      token: string,
      id: string,
      body: OwnerActBody & { companyName: string }
    ) =>
      call<{ id: string; before: string | null; after: string }>(
        token,
        'PATCH',
        `api/companies/${encodeURIComponent(id)}`,
        body
      ),
    /** A company's approver token (never main's): the caller shows it once. */
    companyApproverToken: (token: string, id: string, body: OwnerActBody) =>
      call<{ id: string; approverToken: string }>(
        token,
        'POST',
        `api/companies/${encodeURIComponent(id)}/approver-token`,
        { ...body, confirm: 'show' }
      ),

    /**
     * #68: a company's agent token, for the owner (main too); the caller
     * shows it on purpose and keeps it in memory only. Recorded in main's
     * action log, never with the token.
     */
    companyAgentToken: (token: string, id: string, body: OwnerActBody) =>
      call<{ id: string; agentToken: string }>(
        token,
        'POST',
        `api/companies/${encodeURIComponent(id)}/agent-token`,
        { ...body, confirm: 'show' }
      ),
    /**
     * #83 P3, the owner only (each recorded in main's log, never with a
     * key): a new agent key, shown once by the caller; the old one is
     * refused from the next call, and the workspace link stays.
     */
    replaceAgentKey: (token: string, id: string, body: OwnerActBody) =>
      call<{ id: string; agentToken: string }>(
        token,
        'POST',
        `api/companies/${encodeURIComponent(id)}/agent-token/replace`,
        { ...body, confirm: 'replace' }
      ),
    /** #83 P3: link a company to a workspace ahead of its agent's call. */
    linkWorkspace: (
      token: string,
      id: string,
      body: OwnerActBody & { workspaceSlug: string }
    ) =>
      call<{
        id: string;
        workspace: import('./companies').CompanyWorkspace;
        /** lead r113 (S4-3): the one left in its tie, linked too. */
        settled?: {
          id: string;
          workspace: import('./companies').CompanyWorkspace;
        };
      }>(
        token,
        'POST',
        `api/companies/${encodeURIComponent(id)}/workspace`,
        body
      ),
    /**
     * #83 P3: unlink; the agent key is replaced (shown once), so the old
     * workspace stops working. main with its key set where Pacioli starts
     * keeps it (`agentKeyReplaced: false`, `why`). If the link can't be
     * removed after the key was replaced, `unbound` is null and
     * `stillBound` names it, with `why`.
     */
    unlinkWorkspace: (token: string, id: string, body: OwnerActBody) =>
      call<{
        id: string;
        unbound: import('./companies').CompanyWorkspace | null;
        stillBound?: import('./companies').CompanyWorkspace;
        agentToken: string | null;
        agentKeyReplaced: boolean;
        why?: string;
      }>(
        token,
        'POST',
        `api/companies/${encodeURIComponent(id)}/workspace/unbind`,
        { ...body, confirm: 'unbind' }
      ),
    /**
     * #68: the agent's refused calls, the company's (its approver); the
     * owner also gets the installation's.
     */
    agentAccess: (token: string) =>
      call<import('./agentAccess').AgentAccessView>(
        token,
        'GET',
        'api/agent-access'
      ),
    /** Issue 361: what the last check found, for every sign-in's notice. */
    booksChanged: (token: string) =>
      call<{ booksCheck: import('./booksCheck').BooksCheckView }>(
        token,
        'GET',
        'api/view/books-check'
      ),
    /** The owner's page of it, and the record of the ledger rows. */
    booksCheck: (token: string) =>
      call<{ booksCheck: import('./booksCheck').BooksCheckPage }>(
        token,
        'GET',
        'api/books-check'
      ),
    runBooksCheck: (token: string) =>
      call<{ booksCheck: import('./booksCheck').BooksCheckPage }>(
        token,
        'POST',
        'api/books-check/run',
        {}
      ),
    booksCheckAct: (
      token: string,
      act: import('./booksCheck').RecordAct,
      body: OwnerActBody & { seen?: string }
    ) =>
      call<{ booksCheck: import('./booksCheck').BooksCheckPage }>(
        token,
        'POST',
        `api/books-check/${act}`,
        body
      ),
    /** Issue 413: notes from Frappe Books with a wrong total; the owner's. */
    noteTotals: (token: string) =>
      call<{ notes: import('./noteTotals').NoteOnList[] }>(
        token,
        'GET',
        'api/note-totals'
      ),
    answerNoteTotals: (
      token: string,
      body: OwnerActBody & {
        notes: { schemaName: string; note: string; state: string }[];
        answer: string;
      }
    ) =>
      call<{ notes: import('./noteTotals').NoteOnList[] }>(
        token,
        'POST',
        'api/note-totals/answer',
        body
      ),
    /** Issue 416: open amounts from Frappe Books; the owner's. */
    openAmounts: (token: string) =>
      call<{ invoices: import('./openAmounts').OpenAmountOnList[] }>(
        token,
        'GET',
        'api/open-amounts'
      ),
    answerOpenAmounts: (
      token: string,
      body: OwnerActBody & {
        invoices: { schemaName: string; name: string; state: string }[];
        answer: string;
      }
    ) =>
      call<{ invoices: import('./openAmounts').OpenAmountOnList[] }>(
        token,
        'POST',
        'api/open-amounts/answer',
        body
      ),
    /** Issue 376: this company file is a copy, or the books. */
    companyFile: (token: string) =>
      call<import('./companyCopy').CompanyFileView>(
        token,
        'GET',
        'api/company-copy'
      ),
    companyFileAct: (
      token: string,
      act: 'mark' | 'change' | 'keep' | 'books',
      body: OwnerActBody & { name?: string; documents?: 'read' | 'try' }
    ) =>
      call<
        import('./companyCopy').CompanyFileView &
          Partial<import('./companyCopy').NewKeys>
      >(
        token,
        'POST',
        `api/company-copy/${act}`,
        body
      ),
    /** Both keys of a copy anew, shown this once. */
    newCopyKeys: (token: string, body: OwnerActBody) =>
      call<
        import('./companyCopy').CompanyFileView &
          import('./companyCopy').NewKeys
      >(token, 'POST', 'api/company-copy/new-keys', body),
    /** Issue 363: agents always need their key, on or off (recorded). */
    setAgentKeyAlways: (token: string, always: boolean, body: OwnerActBody) =>
      call<{
        company: string;
        changed: boolean;
        actionId: string | null;
        key: import('./agentAccess').AgentKeyView;
      }>(token, 'POST', 'api/agent-access/always', { ...body, always }),
    /** #68: the alert dismissed, with who and why (the approver log). */
    dismissAgentAccess: (
      token: string,
      scope: import('./agentAccess').AccessScope,
      body: OwnerActBody
    ) =>
      call<{ scope: string; dismissedAt: string }>(
        token,
        'POST',
        'api/agent-access/dismiss',
        { ...body, scope }
      ),
    /**
     * #68: this company's agent token, shown on purpose to its approver and
     * recorded (never with the token); kept in memory only by the caller.
     */
    agentToken: (token: string, body: OwnerActBody) =>
      call<{ company: string; agentToken: string }>(
        token,
        'POST',
        'api/agent-token',
        { ...body, confirm: 'show' }
      ),

    /** A harmless read that proves the token. */
    /**
     * #71 v2: `fn` is called after each change to the approvals made
     * through this client; the result stops it.
     */
    /**
     * ui r153 (issue 70): the approvals changed elsewhere (a decision refused
     * as already decided on another screen): the same listeners, told.
     */
    approvalsChangedElsewhere: () => {
      for (const fn of [...changeListeners]) {
        try {
          fn();
        } catch {
          /* a listener's failure isn't the caller's */
        }
      }
    },
    onApprovalsChanged: (fn: () => void) => {
      changeListeners.add(fn);
      return () => {
        changeListeners.delete(fn);
      };
    },

    check: (token: string) =>
      call<{ count: number }>(
        token,
        'GET',
        'api/approvals?status=pending&limit=1'
      ),

    /**
     * #71 (task 71): how many requests wait for a decision, for the
     * navigation. Task 70: `waiting=1&limit=0` is the inbox route's count
     * only, from two reads of names, no request loaded.
     */
    waitingCount: async (token: string) =>
      (
        await call<{ waitingCount: number }>(
          token,
          'GET',
          'api/approvals?kind=all&waiting=1&limit=0'
        )
      ).waitingCount,

    /**
     * `selfApproved: true` lists self-approvals only (#11). At most
     * LIST_LIMIT, as listApprovals.
     */
    listBatches: (token: string, status?: string, selfApproved?: boolean) =>
      call<{ batches: Batch[] }>(
        token,
        'GET',
        `api/approvals?kind=batch&limit=${LIST_LIMIT}${listQuery(
          status,
          selfApproved
        )}`
      ),

    listApprovals: (token: string, status?: string, selfApproved?: boolean) =>
      call<{ approvals: Approval[] }>(
        token,
        'GET',
        `api/approvals?limit=${LIST_LIMIT}${listQuery(status, selfApproved)}`
      ),

    /**
     * Task 70 (#70): the inbox, singles and batches in one list, a tab and
     * filter at a time (lib/inbox.ts inboxQuery), paged.
     */
    listInbox: (token: string, q: InboxQuery) =>
      call<InboxAnswer>(
        token,
        'GET',
        `api/approvals?kind=all&${inboxSearch(q)}`
      ),

    /** A batch with its items and their stored snapshots. */
    getBatch: (token: string, id: string) =>
      call<{ batch: Batch }>(
        token,
        'GET',
        `api/approvals/${encodeURIComponent(id)}?snapshots=1`
      ),

    /** A batch's state and its items' posted marks, without the snapshots. */
    getBatchItems: (token: string, id: string) =>
      call<{ batch: Batch }>(
        token,
        'GET',
        `api/approvals/${encodeURIComponent(id)}?items=1`
      ),

    getApproval: (token: string, id: string) =>
      call<{ approval: Approval }>(
        token,
        'GET',
        `api/approvals/${encodeURIComponent(id)}`
      ),

    /** Issue 310: whom the agent may ask. The owner's only. */
    asking: (token: string) => call<AskingView>(token, 'GET', 'api/asking'),
    /** Only whether questions are stopped, for the owner's menu. */
    askingSwitch: (token: string) =>
      call<
        Pick<AskingView, 'stopped'> & { unsettled: number; answers: number }
      >(
        token,
        'GET',
        'api/asking/switch'
      ),
    enteredPerson: (token: string, id: string) =>
      call<EnteredPerson>(
        token,
        'GET',
        `api/asking/entered/${encodeURIComponent(id)}`
      ),
    enterPerson: (token: string, body: OwnerActBody & PersonToEnter) =>
      call<EnteredPerson>(token, 'POST', 'api/asking/enter', body),
    approvePerson: (
      token: string,
      body: OwnerActBody & { contact: string; mark: string }
    ) => call<{ id: string }>(token, 'POST', 'api/asking/approve', body),
    removePerson: (token: string, body: OwnerActBody & { contact: string }) =>
      call<{ id: string }>(token, 'POST', 'api/asking/remove', body),
    /** `start`: questions on, under these. */
    setAskLimits: (
      token: string,
      body: OwnerActBody & { limits: AskLimitValues },
      start = false
    ) =>
      call<{ changed: boolean }>(
        token,
        'POST',
        start ? 'api/asking/start' : 'api/asking/limits',
        body
      ),
    stopAsking: (token: string, body: OwnerActBody) =>
      call<{ changed: boolean }>(token, 'POST', 'api/asking/stop', body),
    settleAskMessage: (
      token: string,
      body: OwnerActBody & { number: number; outcome: 'sent' | 'failed' }
    ) => call<{ number: number }>(token, 'POST', 'api/asking/settle', body),
    /** What the owner does about an answer; its words are never changed. */
    answerAct: (
      token: string,
      body: OwnerActBody & { number: number; act: AnswerAct; message?: number }
    ) => call<{ changed: boolean }>(token, 'POST', 'api/asking/answer', body),
    removeAnswer: (token: string, body: OwnerActBody & { number: number }) =>
      call<{ changed: boolean }>(
        token,
        'POST',
        'api/asking/remove-answer',
        body
      ),
    noReminder: (token: string, body: OwnerActBody & { number: number }) =>
      call<{ changed: boolean }>(token, 'POST', 'api/asking/no-reminder', body),
    goOnAsking: (token: string, body: OwnerActBody & { people: string[] }) =>
      call<{ changed: boolean }>(token, 'POST', 'api/asking/go-on', body),

    /** Issue 360: on the main port, where a person only looks. */
    passkeys: (token: string) =>
      call<PasskeysPageView>(token, 'GET', 'api/approvals/passkeys'),
    /* Issue 360: a person's own device. Only its own address has these. */
    device: (token: string) =>
      call<DeviceState>(token, 'GET', 'api/device'),
    startPasskeyStep: (token: string, start: PasskeyStart) =>
      call<PasskeyStep>(token, 'POST', 'api/device/ceremonies', start),
    passkeyStep: (
      token: string,
      ceremony: string,
      step: 'typed' | 'created' | 'signed' | 'let-in',
      body: object
    ) =>
      call<PasskeyStep>(
        token,
        'POST',
        `api/device/ceremonies/${encodeURIComponent(ceremony)}/${step}`,
        body
      ),
    /** What it would do now; or, if it changes nothing any more, just that. */
    startChange: (
      token: string,
      change: string,
      body: { by: string; typed?: string }
    ) =>
      call<ChangeToSign | { success: true }>(
        token,
        'POST',
        `api/device/changes/${encodeURIComponent(change)}/start`,
        body
      ),
    /** The answer is the change's own: a new sign-in's has its token. */
    confirmChange: (
      token: string,
      ceremony: string,
      signature: DeviceSignature
    ) =>
      call<{ token?: string; passphrase?: string }>(
        token,
        'POST',
        `api/device/changes/signed/${encodeURIComponent(ceremony)}`,
        signature
      ),
    /** What only the copy beside the file has goes back; it opens nothing. */
    putPasskeysBack: (token: string, reason: string) =>
      call<{ names: string[] }>(token, 'POST', 'api/device/put-back', {
        reason,
      }),
    discardChanges: (
      token: string,
      body: OwnerActBody & { changes: string[] | 'all' }
    ) =>
      call<{ discarded: string[] }>(
        token,
        'POST',
        'api/approvals/changes/discard',
        body
      ),
    /** Issue 268: until it has posted; of a batch, the documents named. */
    withdraw: (
      token: string,
      id: string,
      input: WithdrawSaid & { approverId: string }
    ) =>
      changing(
        call<{ replayed: boolean; withdrawn: WithdrawnView }>(
          token,
          'POST',
          `api/approvals/${encodeURIComponent(id)}/withdraw`,
          { approverKind: 'human', ...input }
        )
      ),
    startWithdrawalOnDevice: (
      token: string,
      id: string,
      input: WithdrawSaid & { by: string }
    ) =>
      call<{ ceremony: string; options: SignOptions }>(
        token,
        'POST',
        `api/device/withdrawals/${encodeURIComponent(id)}/start`,
        input
      ),
    withdrawOnDevice: (
      token: string,
      ceremony: string,
      signature: DeviceSignature
    ) =>
      changing(
        call<{ withdrawn: WithdrawnView }>(
          token,
          'POST',
          `api/device/withdrawals/signed/${encodeURIComponent(ceremony)}`,
          signature
        )
      ),
    /** Issue 268: whether the money of a withdrawn payment was sent. */
    sayMoneyLater: (
      token: string,
      id: string,
      input: LaterSaid & { approverId: string }
    ) =>
      changing(
        call<{ replayed: boolean }>(
          token,
          'POST',
          `api/approvals/${encodeURIComponent(id)}/money`,
          { approverKind: 'human', ...input }
        )
      ),
    startMoneyLaterOnDevice: (
      token: string,
      id: string,
      input: LaterSaid & { by: string }
    ) =>
      call<{ ceremony: string; options: SignOptions }>(
        token,
        'POST',
        `api/device/withdrawn-money/${encodeURIComponent(id)}/start`,
        input
      ),
    sayMoneyLaterOnDevice: (
      token: string,
      ceremony: string,
      signature: DeviceSignature
    ) =>
      changing(
        call<{ later: unknown }>(
          token,
          'POST',
          `api/device/withdrawn-money/signed/${encodeURIComponent(ceremony)}`,
          signature
        )
      ),
    startOnDevice: (
      token: string,
      id: string,
      input: { by: string; reason: string; notesShown?: NotesShown }
    ) =>
      call<{ ceremony: string; options: SignOptions }>(
        token,
        'POST',
        `api/device/approvals/${encodeURIComponent(id)}/start`,
        input
      ),
    approveOnDevice: (
      token: string,
      ceremony: string,
      signature: DeviceSignature & {
        answersShown?: number[];
        notesShown?: NotesShown;
      }
    ) =>
      changing(
        call<{ id: string; status: string }>(
          token,
          'POST',
          `api/device/approvals/signed/${encodeURIComponent(ceremony)}`,
          signature
        )
      ),
    decide: (
      token: string,
      id: string,
      input: {
        decision: 'approve' | 'reject';
        approverId: string;
        /** Default human. A Delegate decides with the same approver token. */
        approverKind?: ApproverKind;
        reason: string;
        /** Issue 310: the answers the page showed beside it. */
        answersShown?: number[];
        /** Task small75: the mark of the notes that it showed. */
        notesShown?: NotesShown;
      }
    ) =>
      changing(
        call<{ replayed: boolean; batch?: Batch; approval?: Approval }>(
          token,
          'POST',
          `api/approvals/${encodeURIComponent(id)}/decide`,
          {
            decision: input.decision,
            approverId: input.approverId,
            approverKind:
              input.approverKind === 'delegate' ? 'delegate' : 'human',
            reason: input.reason,
            ...(input.answersShown ? { answersShown: input.answersShown } : {}),
            ...(input.notesShown ? { notesShown: input.notesShown } : {}),
          }
        )
      ),

    /**
     * ui r157 (issue 74, agent r203c): the owner turns card clearing on
     * (POST /api/approvals/card-clearing, the owner act; audited). Answers
     * what was made or reused and where the method posts.
     */
    setCardClearing: (
      token: string,
      body: {
        cardClearing: { on: true; method?: string };
        approverId: string;
        approverKind: 'human';
        reason: string;
      }
    ) =>
      call<{
        cardClearing: CardClearingOn | null;
        till: unknown;
        auditRecord: unknown;
      }>(token, 'POST', 'api/approvals/card-clearing', body),

    /**
     * ui r157 (issue 74, agent r203c): "Draft the payout" from a bank line
     * (POST /api/card-clearing/payout). Drafts through draft_card_payout
     * and asks for approval as a UI draft; it never posts.
     */
    draftCardPayout: (token: string, body: Record<string, unknown>) =>
      changing(
        call<PayoutAnswer>(token, 'POST', 'api/card-clearing/payout', body)
      ),

    /**
     * #11: a person drafts in the UI (POST /api/ui/drafts/<kind>, approver
     * token only). Creates a DRAFT; never approves or posts.
     */
    createDraft: (
      token: string,
      kind: DraftKind,
      body: Record<string, unknown>
    ) =>
      call<{
        kind: DraftKind;
        draftedBy: string;
        draft: Record<string, unknown>;
        replayed: boolean;
      }>(token, 'POST', `api/ui/drafts/${kind}`, body),

    /**
     * Issue 231 (Product/UX S2-3): change the linked records of a journal
     * entry you drafted in the UI (POST /api/ui/drafts/journal-entry-links).
     * Someone else's draft, or an agent's, is FORBIDDEN (NOT_YOUR_DRAFT).
     */
    setDraftLinks: (
      token: string,
      body: {
        draftedBy: string;
        idempotencyKey: string;
        name: string;
        links: { schemaName: string; name: string }[];
      }
    ) =>
      changing(
        call<{ draftedBy: string; result: { changed?: boolean } }>(
          token,
          'POST',
          'api/ui/drafts/journal-entry-links',
          body
        )
      ),

    /**
     * Issue 231 part 2: a person attaches a file to their own UI draft
     * (attach_source). The route never replaces by name: `renamedFrom` when
     * the name was taken, `alreadyAttached` for the same bytes (nothing
     * stored), `putBack` when those bytes were a missing file's.
     */
    attachOwnSource: (
      token: string,
      body: OwnSourceBody & {
        fileName: string;
        mediaType: string;
        contentBase64: string;
      }
    ) =>
      changing(
        call<{ draftedBy: string; result: OwnSourceResult }>(
          token,
          'POST',
          'api/ui/drafts/source-attach',
          body
        )
      ),
    /** Issue 231 part 2: removes a file from your own UI draft (detach_source). */
    detachOwnSource: (
      token: string,
      body: OwnSourceBody & { fileName: string }
    ) =>
      changing(
        call<{ draftedBy: string; result: OwnSourceResult }>(
          token,
          'POST',
          'api/ui/drafts/source-detach',
          body
        )
      ),
    /**
     * Issue 231 part 2 (Product/UX (d)): puts a missing file back on your
     * own UI draft: only bytes with the hash the draft names for it (else
     * 400, details.reason NOT_THE_SAME_FILE).
     */
    putBackOwnSource: (
      token: string,
      body: OwnSourceBody & { fileName: string; contentBase64: string }
    ) =>
      changing(
        call<{ draftedBy: string; result: OwnSourceResult }>(
          token,
          'POST',
          'api/ui/drafts/source-put-back',
          body
        )
      ),
    /**
     * Issue 231 part 3: "Put the file back" on a posted record, the owner or
     * an approver (same SHA-256 only; recorded as SourcePutBack).
     */
    putBackPostedSource: (
      token: string,
      body: {
        putBackBy: string;
        schemaName: string;
        name: string;
        fileName: string;
        contentBase64: string;
      }
    ) =>
      changing(
        call<{ putBackBy: string; result: OwnSourceResult }>(
          token,
          'POST',
          'api/ui/records/source-put-back',
          body
        )
      ),

    /**
     * #11, the approval core (agent-tools/approverHttp.ts): ask for approval
     * of your own UI draft. `draftedBy` is the signed-in name; the core
     * stores it and signs it (v3). The same person asking again for the same
     * content gets the same APR back (200 instead of 201).
     */
    requestApproval: (
      token: string,
      body: {
        draftedBy: string;
        /** #87 (Product/UX r168): who pressed, when not the drafter. */
        askedBy?: string;
        reason: string;
        schemaName: string;
        name: string;
      }
    ) =>
      changing(
        call<{ kind: 'approval'; created: boolean; approval: Approval }>(
          token,
          'POST',
          'api/approvals/request',
          body
        )
      ),

    /**
     * #11: post an approved request that was drafted in the UI. The core's
     * posting gate decides (an agent's request is refused here: FORBIDDEN).
     */
    postApproval: (token: string, id: string, postedBy: string) =>
      changing(
        call<{ replayed: boolean; usedApproval?: string; approval: Approval }>(
          token,
          'POST',
          `api/approvals/${encodeURIComponent(id)}/post`,
          { postedBy }
        )
      ),

    /** #11: post an approved batch that was requested from the UI. */
    postBatch: (token: string, id: string, postedBy: string) =>
      changing(
        call<{
          result: {
            /** How many posted in this call. */
            posted: number;
            complete: boolean;
            remaining: number;
            /** #35: e.g. PERIOD_LOCKED; nothing after it posted. */
            stoppedAt: BatchStop | null;
            /** Issue 383: held back by a later rejection. */
            notPosted?: { schemaName: string; name: string }[];
          };
          batch: Batch;
        }>(token, 'POST', `api/approvals/${encodeURIComponent(id)}/post`, {
          postedBy,
        })
      ),

    /** #11: the company's approval settings ("Require a second approver"). */
    approvalSettings: (token: string) =>
      call<{ settings: ApprovalSettings }>(
        token,
        'GET',
        'api/approvals/settings'
      ),

    /**
     * ui r160 (core r116): the e-invoice pair as a save would store and
     * print it (`settings.einvoicePreview`); nothing is saved. An empty
     * field is sent empty: cleared.
     */
    einvoicePreview: (
      token: string,
      pair: { template: string; series: string }
    ) =>
      call<{ settings: ApprovalSettings }>(
        token,
        'GET',
        `api/approvals/settings?einvoiceTemplate=${encodeURIComponent(
          pair.template
        )}&einvoiceSeries=${encodeURIComponent(pair.series)}`
      ),

    /** issue 287: what saving a VAT method would change; saves nothing. */
    vatMethodPreview: (
      token: string,
      v: { method: string; effectiveFrom: string }
    ) =>
      call<{ settings: ApprovalSettings }>(
        token,
        'GET',
        `api/approvals/settings?vatMethod=${encodeURIComponent(
          v.method
        )}&vatMethodFrom=${encodeURIComponent(v.effectiveFrom)}`
      ),

    /** Issue 419: what the page starts from, or what a choice would do. */
    vatNumbers: (
      token: string,
      choice?: VatNumbersBody & { lastPeriod?: string }
    ) =>
      call<{ settings: ApprovalSettings }>(
        token,
        'GET',
        `api/approvals/settings?vatNumbers=${
          choice ? encodeURIComponent(JSON.stringify(choice)) : ''
        }`
      ),

    /**
     * ui r180 (agent r208; Product/UX r156 S3-3): the company's party names
     * matching `text` (anywhere, any case; empty: the first ones), for the
     * shareholder and partner fields' suggestions. Names only, at most 50.
     */
    partyNames: (token: string, text: string) =>
      call<{
        settings: ApprovalSettings;
        parties?: { names: string[]; truncated: boolean };
      }>(
        token,
        'GET',
        `api/approvals/settings?parties=${encodeURIComponent(text)}`
      ),

    /** #11: change a setting; the core records it as an approver action. */
    setApprovalSettings: (
      token: string,
      body: {
        /** Issue 360: where people approve on their own device. */
        approvalAddress?: {
          origin?: string;
          certificate?: string;
          endOldCertificate?: true;
        };
        /** Issue 243 piece 3: add an Equity group (the owner, adds only). */
        addEquityGroup?: boolean;
        requireSecondApprover?: boolean;
        /** #53: the sign-off threshold; null clears it. */
        purchaseOrderApprovalAbove?: string | null;
        /** #84: the company's IANA time zone; null: the country's again. */
        timeZone?: string | null;
        /** #95: the owner key's name as Human; null clears it. */
        ownerApproverName?: string | null;
        /**
         * #95 P2: whom the agent drafts for: `owner` or a live named
         * approver's `APC-…`; null: unknown (as before #95).
         */
        agentDraftsFor?: string | null;
        /** issue 107/98: the organization's type; the owner's approval. */
        organizationType?: string;
        /**
         * issue 101 (tools r152b): into S corporation only, and needed
         * there: the fiscal year's start the election takes effect from.
         */
        organizationTypeFrom?: SElectionFrom;
        /** issue 112: a household business's tax status, from a day. */
        householdTaxStatus?: {
          status: string;
          effectiveFrom: string;
          /** task hh6: corrects the latest row, entered by mistake today. */
          correction?: boolean;
        };
        /** issue 116 (task vn12): a micro-enterprise's kinds of business. */
        microBusinessKinds?: {
          year: number;
          lines: { businessLine: string; kind: string }[];
        };
        /** Issue 216: owner-attested cooperative CIT on revenue. */
        cooperativeRevenueChoice?: {
          year: number;
          eligible: boolean | null;
          lines: {
            businessLine: string;
            kind: string;
            exempt: boolean;
            exemptReason: string | null;
            exemptBasis: string | null;
          }[];
          interest: {
            date: string;
            referenceType: string;
            referenceName: string;
          }[];
        };
        /** issue 134: the year's sector groups and allowance spread. */
        householdTaxSetup?: {
          year: number;
          lines: { businessLine: string; sectorGroup: string }[];
          allowanceMode?: 'lowestTax' | 'own' | null;
          allowances?: { sectorGroup: string; amount: string }[] | null;
        };
        /** issue 188: revenue invoiced with the temporary VAT cut. */
        householdVatCut?: {
          period: string;
          /** The row the page showed, or null for none. */
          seen: string | null;
          lines: { sectorGroup: string; revenue: string }[];
        };
        /** issue 139 (task hh5): a landlord's filing and allowance spread. */
        landlordYear?: {
          year: number;
          filing: 'twice' | 'once';
          allowanceMode?: 'byStartDate' | 'own' | null;
          allowances?: { lease: string; amount: string }[] | null;
        };
        /** issue 105 (105-3a): one investment account's month-end value. */
        investmentValuation?: {
          account: string;
          asOf: string;
          fairValue: string;
          source: string;
        };
        /**
         * issue 105 (105-7): a Form 990-PF figure from the preparer: the
         * opening (with extra distributions by year), line 1c or line 2.
         */
        form990pfFigure?: {
          fiscalYear: string;
          kind: 'opening' | 'otherAssets' | 'acquisitionDebt';
          amount: string;
          excess?: { fromYear: string; amount: string }[];
          source: string;
        };
        /** tools r144b (issue 116): a micro-enterprise's tax group, from a day. */
        microTaxGroup?: { vat: string; cit: string; effectiveFrom: string };
        /**
         * issue 101 (ui r156): an S corporation's shareholders, the owner's
         * only: an issue or a transfer, dated.
         */
        shareholding?: ShareholdingWrite;
        /** issue 101 (ui r156): withdraw the latest change, by its id. */
        withdrawShareholding?: { change: string };
        /**
         * issue 100 P1 (core r115; ui r162): a partnership's partners, the
         * owner's only: every partner from `date`, one change.
         */
        partnerShares?: PartnerSharesWrite;
        /** issue 100 (ui r162): withdraw the latest partners' change. */
        withdrawPartnerShares?: { change: string };
        /**
         * task u126 (issue 123, p123 follow-up 1): how Form 1065 splits a
         * year whose shares change (agent-tools/partnershipAllocation.ts).
         */
        partnershipAllocation?: PartnershipAllocationWrite;
        /** task k113 (issue 113 C7): a cooperative's charter and members. */
        cooperativeCharter?: CoopCharterWrite;
        withdrawCooperativeCharter?: { change: string };
        cooperativeMember?: CoopMemberWrite;
        withdrawCooperativeMember?: { change: string };
        /** issue 265: the accountant's entry that was the year's distribution. */
        distributionEntry?: { fiscalYear: string; entry: string };
        withdrawDistributionEntry?: { change: string };
        /** issue 265: what the owner says so a year's income can be split. */
        cooperativePurposes?: CoopPurposeWrite[];
        withdrawCooperativePurpose?: Omit<
          CoopPurposeWrite,
          'purpose' | 'household' | 'member'
        >;
        memberAgreement?: {
          party: string;
          began: string;
          ended?: string | null;
        };
        /** issue 265: nothing is in writing with that member that year. */
        noMemberAgreement?: { party: string; fiscalYear: string };
        withdrawMemberAgreement?: { change: string };
        cooperativeYear?: CoopYearWrite;
        withdrawCooperativeYear?: Pick<CoopYearWrite, 'fiscalYear' | 'kind'>;
        /** issue 101 (ui r156): the opening AAA of a fiscal year, stated. */
        sCorpOpeningAAA?: { fiscalYear: string; amount: string | null };
        /** issue 101 (ui r156): a shareholder's payroll code, stated. */
        shareholderPayrollCode?: { party: string; payrollCode: string | null };
        /**
         * issue 114 (agent r205; ui r158): a Vietnamese company's e-invoice
         * template and series, the owner's any time; null clears one.
         */
        einvoice?: { template?: string | null; series?: string | null };
        /**
         * ui r186 (core r138, issue 104 P6): a homeowners' or condo
         * association's kind (Form 1120-H Item A), the owner's.
         */
        associationKind?: AssociationKind;
        /** task u104 (issue 104 P4): the late-fee rule; null clears it. */
        lateFeeRule?: LateFeeRuleInput | null;
        /**
         * issue 120 SG5: a Singapore company's UEN and GST registration number,
         * the owner's; null clears one.
         */
        sgIdentifiers?: {
          uen?: string | null;
          gstRegistrationNumber?: string | null;
        };
        /** task set1 (issue 129): the company's tax code; null clears it. */
        companyTaxCode?: { value: string | null };
        /** task set1 (issue 129): address, email, phone; null clears one. */
        companyContact?: {
          email?: string | null;
          phone?: string | null;
          address?: CompanyAddressInput | null;
        };
        /**
         * issue 130 (task set2): the CIT return's choices, saved on the CIT
         * page; only the keys given change (null or [] clears one).
         */
        citReturnChoices?: Record<string, unknown>;
        /**
         * issue 128 (task fc1): Vietnam's foreign contractor choices, saved
         * on the VAT return and CIT quarters pages; only the keys given
         * change ([] or null: none).
         */
        fctChoices?: {
          year: string;
          fctContractors?: string[] | null;
          fctPayments?: string[] | null;
        };
        /**
         * issue 143 (task set4): a US corporation's tax depreciation for a
         * tax year, saved on the Form 1120 / 1120-S page; an empty or null
         * amount clears it.
         */
        taxDepreciation?: {
          taxYear: string;
          amount: string | null;
          source?: string | null;
        };
        /**
         * issue 172 (task us2): a US sole proprietor's Schedule C header
         * answers, from the Schedule C page; only the keys given change
         * (null clears one).
         */
        scheduleCChoices?: {
          year: string;
          accountingMethod?: 'cash' | 'accrual' | 'other' | null;
          accountingMethodOther?: string | null;
          inventory471c?: 'inventory' | 'supplies' | 'books' | null;
          filed1099?: 'yes' | 'no' | null;
        };
        /**
         * issue 111 (task vn11): the owner sets a foreign contractor's
         * terms. Only the keys given change; null: not decided yet.
         */
        foreignContractorTerms?: FctTermsBody;
        /** issue 235 round 4: how often VAT/GST is filed, every stretch. */
        taxFilingFrequency?: {
          stretches: { from: string; months: 1 | 3 | 6 }[];
        };
        /** issue 308: the new findings the owner's agent tells them of. */
        tellOwner?: { what: TellChoice; language?: TellLanguage };
        /** issue 258: the 8 % VAT rate extended, every extension; [] none. */
        vatCutExtensions?: {
          cuts: { from?: string; through: string; basis: string }[];
        };
        /** issue 287: the VAT method, from a day. */
        vatMethod?: { method: string; effectiveFrom: string };
        /** issue 381: the owner answers about a car over the limit. */
        vatCarLimit?: CarLimitBody;
        /** issue 403: a VAT return as the owner filed it. */
        vatFiled?: VatFiledBody;
        /** issue 403: what a filed [37] or [38] was for, said later. */
        vatAnswered?: VatAnsweredBody;
        /** issue 455: [37] and [38] of a return that isn't filed yet. */
        vatLines?: VatLinesBody;
        /** issue 419: accounts get their number for VAT, or lose it again. */
        vatNumbers?: VatNumbersBody;
        /** issue 109 (task vn11): the months declared by month, all of them. */
        fctDeclareByMonth?: {
          periods: { from: string; stop: string | null }[];
        };
        /** issue 109 (task vn11): which payment a tax entry is for; null takes it away. */
        fctTaxForPayment?: {
          party: string;
          withholding: { schemaName: string; name: string };
          payment: { schemaName: string; name: string } | null;
        };
        /** issue 382: a contractor's goods and services priced separately. */
        goodsPricedApart?: {
          party: string;
          bill?: string;
          apart: boolean | null;
          goods?: string[];
          ratesAreForServices?: boolean;
        };
        /** issue 111 (task vn11): the owner marks a related party. */
        relatedParty?: RelatedBody;
        /** issue 111 (task vn11): the owner records documents' VND rates. */
        vndRates?: VndRatesBody;
        /** issue 111 C2 (task vn11): a fiscal year's rates for its statements in VND. */
        vndStatementRates?: VndStatementRatesBody;
        /**
         * Task n99: the owner marks a supplier as needing a 1099, or not.
         * The TIN is write-only: absent keeps it, null removes it.
         */
        payee1099?: {
          party: string;
          is1099Payee: boolean;
          form?: 'NEC' | 'MISC';
          box?: string;
          tin?: string | null;
        };
        /**
         * issue 174 (task us6): the 1099 forms a US sole proprietor
         * received, from the Schedule C page: add, change (only the keys
         * given; a null note clears it) and remove, by entry id.
         */
        received1099?: {
          year: string;
          add?: {
            form: string;
            payer: string;
            amount: string;
            note?: string;
          }[];
          change?: {
            entry: string;
            form?: string;
            payer?: string;
            amount?: string;
            note?: string | null;
          }[];
          remove?: string[];
        };
        /**
         * issue 120 (task cs1): Singapore's three Form C-S account lists,
         * from Settings' Tax group; only the keys given change ([] clears).
         */
        sgCitChoices?: {
          nonDeductibleAccounts?: string[] | null;
          nonTaxableAccounts?: string[] | null;
          separateSourceAccounts?: string[] | null;
        };
        /** Issue 241: one lender's covenant set, whole (the owner only). */
        covenants?: CovenantSetRequest;
        /**
         * issue 120 (task inf0, lic): the owner confirms the UEN (or an
         * individual) on a party's older invoices, up to 200 at once.
         */
        /**
         * Issue 120 (task gn1): the owner corrects, or removes (to null), a
         * Singapore party's GST registration number; `from` is the number
         * read, refused if it has moved.
         */
        partyGstRegistrationCorrection?: {
          party: string;
          from: string;
          to: string | null;
        };
        invoiceNowLegacyIdentity?: {
          party: string;
          legalRegistrationNumber: string | null;
          isIndividual: boolean;
          /** Task gstn piece 2: the customer's, stored on the sales only. */
          gstRegistrationNumber?: string | null;
          documents: {
            schemaName: 'SalesInvoice' | 'PurchaseInvoice';
            name: string;
          }[];
        };
        approverId: string;
        approverKind: ApproverKind;
        reason: string;
      }
    ) =>
      call<{
        settings: ApprovalSettings;
        changed: boolean;
        actionId: string | null;
        /** ui r186 (core r138): what an association-kind write did. */
        associationKindRequest?: AssociationSettings & {
          changed: boolean;
          actionId: string | null;
        };
        /** task u104: what a late-fee rule write did. */
        lateFeeRuleRequest?: { changed: boolean; actionId: string | null };
        /** issue 120 (task inf0, lic): what the UEN confirmation stored. */
        invoiceNowLegacyIdentityRequest?: {
          changed: boolean;
          actionId: string;
          /** Task gstn: one per snapshot text (two when a GST number spans both sides). */
          actionIds?: string[];
          confirmed: { schemaName: string; name: string }[];
          identity: {
            legalRegistrationNumber: string | null;
            isIndividual: boolean;
          };
          /** Task gstn: the GST number stored on the sales, when one was sent. */
          gstRegistrationNumber?: string;
        };
        /** Issue 120 (task gn1): what the owner's GST number correction did. */
        partyGstRegistrationCorrectionRequest?: {
          party: string;
          before: { taxId: string | null };
          after: { taxId: string | null };
          changed: true;
          actionId: string;
          auditRecord: string;
          /** The posted sales issued with the old number; they keep it. */
          signedSales: string[];
          warning: { code: string; text: string } | null;
        };
        /** tools r144: what a type request did (only when one was sent). */
        organizationTypeRequest?: OrganizationTypeRequest;
        /** issue 101 (ui r156): what an S corporation write did. */
        shareholdingRequest?: { changed: boolean; actionId: string | null };
        withdrawShareholdingRequest?: {
          changed: boolean;
          actionId: string | null;
        };
        /** issue 100 (ui r162): what a partners' write did. */
        partnerSharesRequest?: {
          date: string;
          changed: boolean;
          actionId: string | null;
          left: { party: string; lastDay: string }[];
        };
        /** task u126: what the allocation method write did. */
        partnershipAllocationRequest?: {
          taxYear: string;
          method: AllocationMethod;
          selectedOn: string | null;
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        withdrawPartnerSharesRequest?: {
          change: string;
          changed: boolean;
          actionId: string | null;
        };
        /** task k113 (issue 113 C7): what a cooperative's write did. */
        cooperativeCharterRequest?: CoopWriteResult & { date: string };
        cooperativeMemberRequest?: CoopWriteResult & { party: string };
        withdrawCooperativeCharterRequest?: CoopWriteResult;
        withdrawCooperativeMemberRequest?: CoopWriteResult & { party: string };
        sCorpOpeningAAARequest?: {
          changed: boolean;
          actionId: string | null;
          fiscalYearStart?: string;
        };
        shareholderPayrollCodeRequest?: {
          changed: boolean;
          actionId: string | null;
        };
        /** issue 114 (ui r158): what the e-invoice write did. */
        einvoiceRequest?: EInvoiceSettingsRequest;
        /** issue 120 SG5: what the UEN and GST number write did. */
        sgIdentifiersRequest?: SgIdentifiersRequest;
        /** task set1 (issue 129): what the Company group's writes did. */
        companyTaxCodeRequest?: CompanyChangeRequest;
        companyContactRequest?: CompanyChangeRequest & {
          changedFields: string[];
        };
        /** issue 130 (task set2): what saving the CIT return's choices did. */
        citReturnChoicesRequest?: {
          year: string;
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** issue 128 (task fc1): what saving the contractor choices did. */
        fctChoicesRequest?: {
          year: string;
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** issue 116 (task vn12): what saving the kinds of business did. */
        microBusinessKindsRequest?: {
          year: number;
          changed: boolean;
          actionId: string | null;
        };
        cooperativeRevenueChoiceRequest?: {
          year: number;
          changed: boolean;
          actionId: string | null;
        };
        /** issue 134: what saving the sector groups did. */
        householdTaxSetupRequest?: {
          year: number;
          allowanceMode: string;
          changed: boolean;
          actionId: string | null;
        };
        /** issue 188: what saving the revenue invoiced with the cut did. */
        householdVatCutRequest?: {
          period: string;
          changed: boolean;
          actionId: string | null;
        };
        /** issue 139 (task hh5): what saving the landlord's year did. */
        landlordYearRequest?: {
          year: number;
          filing: string;
          allowanceMode: string;
          changed: boolean;
          actionId: string | null;
        };
        /** issue 120 (task cs1): what saving the Form C-S lists did. */
        sgCitChoicesRequest?: {
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** Issue 241: what saving a lender's covenants did. */
        covenantsRequest?: {
          changed: boolean;
          actionId: string | null;
          lender: string;
          words: string;
        };
        /** issue 172 (task us2): what saving the header answers did. */
        scheduleCChoicesRequest?: {
          taxYear: string;
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** issue 111 (task vn11): what marking a related party did. */
        relatedPartyRequest?: {
          party: string;
          added: boolean;
          changed: boolean;
          actionId: string | null;
          after: RelatedTerms;
        };
        /** issue 111 C2 (task vn11): what saving a year's statement rates did. */
        vndStatementRatesRequest?: {
          fiscalYear: { fromDate: string; toDate: string };
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** issue 111 (task vn11): what saving VND rates did. */
        vndRatesRequest?: {
          recorded: number;
          replaced: number;
          changed: boolean;
          actionId: string | null;
        };
        /** issue 111 (task vn11): what saving a contractor's terms did. */
        fctDeclareByMonthRequest?: {
          changed: boolean;
          actionId: string | null;
        };
        /** issue 235 round 4: what saving how often VAT/GST is filed did. */
        taxFilingFrequencyRequest?: {
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** issue 308: `setAside`: open findings that won't be sent as new. */
        tellOwnerRequest?: {
          changed: boolean;
          actionId: string | null;
          setAside: number;
        };
        /** issue 258: what saving the 8 % VAT rate's extensions did. */
        vatCutExtensionsRequest?: {
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** issue 109 (task vn11): what saving a tax entry's payment did. */
        fctTaxForPaymentRequest?: {
          before: { schemaName: string; name: string } | null;
          after: { schemaName: string; name: string } | null;
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        /** issue 382: what saving that answer did. */
        goodsPricedApartRequest?: {
          changed: boolean;
          actionId: string | null;
          words: string;
        };
        foreignContractorTermsRequest?: {
          party: string;
          changed: boolean;
          actionId: string | null;
          after: FctTerms;
        };
        /** Task n99: what marking a 1099 payee did (the TIN's last four). */
        payee1099Request?: {
          party: string;
          changed: boolean;
          actionId: string | null;
          after: {
            is1099Payee: boolean;
            form1099: string | null;
            box1099: string | null;
            tinLast4: string | null;
          };
        };
        /** issue 174 (task us6): what saving the 1099 forms received did. */
        received1099Request?: {
          taxYear: string;
          changed: boolean;
          entries: string[];
          actionId: string | null;
          words: string;
        };
        /** Issue 243 piece 3: what adding the Equity group did. */
        addEquityGroupRequest?: {
          changed: boolean;
          actionId: string;
          root: string;
          accounts: string[];
          words: string;
        };
        /** issue 143 (task set4): what saving the tax depreciation did. */
        taxDepreciationRequest?: {
          taxYear: string;
          changed: boolean;
          actionId: string | null;
          saved: { amount: string; source: string } | null;
          words: string;
        };
      }>(token, 'POST', 'api/approvals/settings', body),

    /** #11: the approver actions (the settings' audit log), newest first. */
    /** The approver actions, newest first: `limit` of them (1 to 1000). */
    approverActions: (token: string, limit = 20) =>
      call<{ count: number; actions: ApproverAction[] }>(
        token,
        'GET',
        `api/approvals/actions?limit=${Math.min(Math.max(limit, 1), 1000)}`
      ),

    /** #35: the lock in force and its history (oldest first). */
    periodLock: (token: string) =>
      call<{ periodLock: PeriodLock }>(
        token,
        'GET',
        'api/approvals/period-lock'
      ),

    /**
     * #35: close the books up to `lockDate`, or move it back / remove it
     * (`reopen: true` and a reason of 10 characters or more).
     */
    setPeriodLock: (
      token: string,
      body: {
        lockDate: string | null;
        reopen?: true;
        /** The status in force is right although the setting differs. */
        confirm?: true;
        approverId: string;
        approverKind: 'human' | 'delegate';
        reason: string;
        /** Issue 361: `seen` of what is open and was changed outside. */
        booksSeen?: string;
      }
    ) =>
      call<{
        changed: boolean;
        action: string;
        before: string | null;
        after: string | null;
        auditRecord: string;
        /** The lock after the change, without its history (GET has that). */
        periodLock: Omit<PeriodLock, 'history'>;
      }>(token, 'POST', 'api/approvals/period-lock', body),

    /** #91: a contribution line's value in return (posts nothing). */
    setContributionValue: (
      token: string,
      body: {
        schemaName: string;
        name: string;
        row?: string;
        value: string;
        description?: string | null;
        approverId: string;
        approverKind: 'human' | 'delegate';
        reason: string;
      }
    ) =>
      call<{ contributionValue: { changed: boolean; value: string } }>(
        token,
        'POST',
        'api/approvals/contribution-value',
        body
      ),

    /** issue 220: the owner's evidence-backed choice for one gift settlement. */
    setDonorSettlementPurpose: (
      token: string,
      body: {
        invoice: string;
        sourceType: 'Payment' | 'JournalEntry';
        sourceName: string;
        sourceRow: string;
        purpose: 'processor_fee' | 'forgiven' | 'unknown';
        evidence: string;
        approverId: string;
        approverKind: 'human' | 'delegate';
        reason: string;
      }
    ) =>
      call<{
        settlementPurpose: { changed: boolean; auditRecord: string | null };
      }>(token, 'POST', 'api/approvals/donor-settlement-purpose', body),

    /**
     * issue 138 (task vn9): whether an entry is the household owner's own
     * money; the owner's or a named approver's. Posts and approves nothing.
     */
    householdOwnerAnswer: (
      token: string,
      body: {
        schemaName: string;
        name: string;
        answer: 'owner' | 'business' | 'undone';
        approverId: string;
        approverKind: 'human';
        reason: string;
      }
    ) =>
      call<{ ownerAnswer: { changed: boolean } }>(
        token,
        'POST',
        'api/approvals/household-owner-answer',
        body
      ),

    /**
     * Issue 293, part 2: when a purchase bill was due by contract, or how it
     * was paid; the owner's or a named approver's. Changes no figure.
     */
    purchasePaymentAnswer: (
      token: string,
      body: PurchaseAnswerBody & {
        approverId: string;
        approverKind: 'human';
      }
    ) =>
      call<{ changed: boolean; bills: string[] }>(
        token,
        'POST',
        'api/approvals/purchase-payment-answer',
        body
      ),

    /**
     * Issue 309: a comparison with the old trial balance made again, with its
     * own file; the owner's or a named approver's. Changes nothing in the
     * books.
     */
    oldBooksAgain: (
      token: string,
      body: { comparison: string; approverId: string; approverKind: 'human' }
    ) =>
      call<{ comparison: string }>(
        token,
        'POST',
        'api/approvals/old-books-again',
        body
      ),

    /**
     * Issue 237 round 3: dismiss a control finding of a period, or take the
     * dismissal back; the owner or a named approver (in their sign-in's
     * name). Recorded once, never changed; posts nothing.
     */
    controlFindingAnswer: (
      token: string,
      body: {
        fromDate: string;
        toDate: string;
        fingerprint: string;
        answer: 'dismissed' | 'undone';
        category?: string | null;
        note: string;
        approverId: string;
        approverKind: 'human';
      }
    ) =>
      call<{
        fingerprint: string;
        status: string;
        answer: { id: string; samePerson: boolean };
      }>(token, 'POST', 'api/approvals/control-finding-answer', body),

    /**
     * Issue 308: a person's word on a recurring document's periods that
     * nobody billed or booked, or on a template an agent ended; or taking it
     * back. The owner or a named approver. It changes nothing in the books.
     */
    recurringPeriodAnswer: (
      token: string,
      body: {
        template: string;
        periods?: string[];
        stopped?: string;
        answer: 'dismissed' | 'undone';
        how?: 'elsewhere' | 'notNeeded';
        document?: string;
        note?: string;
        approverId: string;
        approverKind: 'human';
      }
    ) =>
      call<{ template: string; answers: string[] }>(
        token,
        'POST',
        'api/approvals/recurring-period-answer',
        body
      ),

    /**
     * Task fa2b (issue 246 round 2b): match a posted entry naming no asset
     * to fixed assets, or take a match back; the owner or a named approver,
     * in their sign-in's name, as a person (never a Delegate). Records one
     * decision; posts nothing and changes no entry.
     */
    fixedAssetMatch: (
      token: string,
      body:
        | {
            answer: 'matched';
            entry: string;
            account: string;
            fingerprint: string;
            entryAmount: string;
            allocations: { asset: string; amount: string }[];
            acknowledge?: string[];
            note: string;
            approverId: string;
            approverKind: 'human';
          }
        | {
            answer: 'unmatched';
            entry: string;
            account: string;
            /** Task fa6: the id of the match to take back, as read. */
            match: string;
            note: string;
            approverId: string;
            approverKind: 'human';
          }
    ) =>
      call<{
        match: { id: string; action: 'matched' | 'unmatched' };
        consequence?: {
          assets: {
            asset: string;
            amount: string;
            bookedBefore: string;
            bookedAfter: string;
          }[];
          /** A match only. */
          remainingAfter?: string;
          inClosedPeriod?: boolean;
        };
        takesBack?: string;
        lapsed?: boolean;
      }>(token, 'POST', 'api/approvals/fixed-asset-match', body),

    /**
     * Issue 290: the owner corrects a foreign sale's points by the number
     * shown; CONFLICT (POINTS_CHANGED) when it is another one by now.
     */
    correctLoyaltyPoints: (
      token: string,
      body: {
        sale: string;
        points: number;
        currencyWasWhy?: boolean;
        reason: string;
        approverId: string;
        approverKind: 'human';
      }
    ) =>
      call<{
        party: string;
        sale: string;
        points: number;
        left: number;
        actionId: string;
      }>(token, 'POST', 'api/approvals/loyalty-points-correction', body),

    /**
     * Issue 384: the owner puts posted invoices' lines back to what was
     * approved; each by itself, `why` for one that wasn't.
     */
    putLinesBack: (
      token: string,
      body: {
        invoices: { schemaName: string; name: string }[];
        reason: string;
        approverId: string;
        approverKind: 'human';
      }
    ) =>
      call<{
        invoices: { schemaName: string; name: string; why: string | null }[];
      }>(token, 'POST', 'api/approvals/put-lines-back', body),

    /**
     * Issue 237 round 3: sign off a period's findings as read (`digest`);
     * CONFLICT (FINDINGS_CHANGED, details.digest) when they changed since.
     */
    controlSignOff: (
      token: string,
      body: {
        fromDate: string;
        toDate: string;
        note: string;
        digest: string;
        approverId: string;
        approverKind: 'human';
      }
    ) =>
      call<{ signOff: { id: string } }>(
        token,
        'POST',
        'api/approvals/control-signoff',
        body
      ),

    /**
     * ui r172 (core2 r169, #90): add a donor restriction or change one
     * (retire it, bring it back); owner only; recorded, posts nothing.
     */
    donorRestriction: (
      token: string,
      body: Record<string, unknown> & {
        action: 'create' | 'update';
        name: string;
        approverId: string;
        approverKind: 'human' | 'delegate';
        reason: string;
      }
    ) =>
      call<{
        success: boolean;
        restriction: {
          name: string;
          purpose: string;
          kind: 'Purpose' | 'Time';
          availableFrom: string | null;
          donor: string | null;
          longLivedAssets: boolean;
          disabled: boolean;
        };
        changed?: boolean;
        auditRecord: string | null;
      }>(token, 'POST', 'api/approvals/donor-restrictions', body),

    /**
     * ui r186 (core r138, issue 104 P6): add an association's unit, or
     * record a change of its owner from a date; owner only; audited,
     * posts nothing.
     */
    propertyUnit: (
      token: string,
      body: (
        | {
            action: 'create';
            name: string;
            share?: string;
            area?: string;
            residential?: boolean;
            unitOwner?: { party: string; fromDate: string };
          }
        | { action: 'owner'; unit: string; party: string; fromDate: string }
        | { action: 'withdraw'; unit: string }
      ) & {
        approverId: string;
        approverKind: ApproverKind;
        reason: string;
      }
    ) =>
      call<{
        success: boolean;
        unit?: PropertyUnitView | null;
        changed?: boolean;
        auditRecord?: string | null;
        /** ui r189 (core r140): a withdraw's change, and what still bills it. */
        withdrawn?: { party: string; fromDate: string };
        billedInvoices?: string[];
      }>(token, 'POST', 'api/approvals/property-units', body),

    /** #91: a donor's letter for a year; recorded as produced (posts nothing). */
    donorLetter: (
      token: string,
      body: {
        party: string;
        year: number;
        approverId: string;
        approverKind: 'human' | 'delegate';
        reason: string;
      }
    ) =>
      call<{ letter: DonorLetterOut }>(
        token,
        'POST',
        'api/approvals/donor-letter',
        body
      ),
  };
}

function listQuery(status?: string, selfApproved?: boolean): string {
  return `${status ? `&status=${encodeURIComponent(status)}` : ''}${
    selfApproved === undefined ? '' : `&selfApproved=${selfApproved ? 1 : 0}`
  }`;
}

/** #64: the owner's name and reason, sent with each action on a company. */
/** Issue 359: a version of the approval rules, as it was shown. */
export interface RulesVersion {
  version: number;
  hash: string;
}

export interface OwnerActBody {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}

/** Where a batch post stopped (submit_batch's stoppedAt). */
export interface BatchStop {
  schemaName: string;
  name: string;
  code: string;
  error: string;
  details: unknown;
}

/** issue 101 (ui r156): an issue or a transfer of shares, as the owner records it. */
export type ShareholdingWrite =
  | { kind: 'issued'; date: string; party: string; shares: number }
  | {
      kind: 'transferred';
      date: string;
      from: string;
      to: string;
      shares: number;
    };
/** One stored row: one party's count from a day (agent-tools/shareholding.ts). */
export interface ShareholdingRowView {
  party: string;
  shares: number;
  effectiveFrom: string;
  kind: 'issued' | 'transferred' | 'correction';
  changeDate: string;
  approverId: string;
  reason: string;
  actionId: string | null;
  withdrawn?: boolean;
}
export interface ShareholdingSettings {
  asOf: string;
  shareholders: { party: string; shares: number }[];
  totalShares: number;
  /** Every row, sorted by the day it counts from, then as recorded. */
  history: ShareholdingRowView[];
  /** The changes in force, latest first; a transfer's parties seller first. */
  changes: {
    change: string;
    kind: 'issued' | 'transferred' | 'correction';
    changeDate: string;
    effectiveFrom: string;
    parties: string[];
    words: string;
    withdrawable: boolean;
  }[];
}
export interface SCorpStatedFigures {
  openingAAA: {
    fiscalYearStart: string;
    amount: string;
    approverId: string;
    actionId: string | null;
  }[];
  payrollCodes: {
    party: string;
    payrollCode: string;
    approverId: string;
    actionId: string | null;
  }[];
}

/** issue 101 (tools r152b): which fiscal year's start an S election is from. */
export type SElectionFrom = 'thisFiscalYear' | 'nextFiscalYear';

/** issue 100 (core r115; ui r162): a partner's type. */
export type PartnerType = 'general' | 'limited' | 'llc-member';

/** issue 100 (ui r162): one change, every partner from `date`. */
export interface PartnerSharesWrite {
  date: string;
  partners: {
    party: string;
    partnerType: PartnerType;
    /** "60", "33.33". */
    profitPercent: string;
    /** Left out: the same as profit. */
    lossPercent?: string;
  }[];
}

/** issue 100 (core r115; ui r162): GET settings `partners`. */
export interface PartnersSettings {
  asOf: string;
  partners: {
    party: string;
    partnerType: PartnerType;
    /** "60%", "33.33%". */
    profitPercent: string;
    lossPercent: string;
    since: string;
  }[];
  left: { party: string; lastDay: string }[];
  changes: {
    change: string;
    effectiveFrom: string;
    words: string;
    withdrawable: boolean;
    /**
     * core r123: the partners from this change on (as `partners`, without
     * `since`), and who it ended. Absent from an older server.
     */
    partners?: {
      party: string;
      partnerType: PartnerType;
      profitPercent: string;
      lossPercent: string;
    }[];
    left?: { party: string; lastDay: string }[];
  }[];
  /**
   * task u126 (issue 123): each year with a Form 1065 allocation method
   * recorded, latest year first; any other year uses an interim closing.
   * Absent from an older server.
   */
  allocation?: AllocationInForce[];
  notes: { accounts: string; guaranteedPayments: string; split: string };
}

/** task u126 (issue 123): how Form 1065 splits a year whose shares change. */
export type AllocationMethod = 'interim-closing' | 'proration';
export interface AllocationInForce {
  taxYear: string;
  method: AllocationMethod;
  recorded: boolean;
  selectedOn: string | null;
  why: string | null;
  recordedBy: string | null;
  actionId: string | null;
  /** The server's English sentence (the agent's). */
  words: string;
}
export interface PartnershipAllocationWrite {
  taxYear: string;
  method: AllocationMethod;
  selectedOn?: string | null;
  why: string;
}

/**
 * task k113 (issue 113 C7): a Vietnamese cooperative's charter and members,
 * as GET /api/approvals/settings sends them (agent-tools/cooperative.ts
 * cooperativeView); the owner writes them on the same route.
 */
export type CoopKind = 'cooperative' | 'union';
export type CoopMemberKind = 'official' | 'associate-capital' | 'associate';
export type CoopExternalBasis = 'capital' | 'use';
export type CoopUseMeasure = 'sales' | 'purchases';
export interface CoopCharterView {
  effectiveFrom: string;
  kind: CoopKind;
  kindLabel: string;
  funds: {
    name: string;
    /** "20%", "12.5%". */
    fromMembersPercent: string;
    fromOthersPercent: string;
    indivisible: boolean;
    account: string;
  }[];
  useSharePercent: string;
  externalBasis: CoopExternalBasis;
  externalBasisLabel: string;
  useMeasure: CoopUseMeasure;
  useMeasureLabel: string;
  useMeasureItemGroup: string | null;
  useMeasureAccount: string | null;
  minInternalPercent: string | null;
  decidedBy: string;
}
export interface CooperativeSettings {
  asOf: string;
  charter: {
    inForce: CoopCharterView | null;
    changes: {
      change: string;
      effectiveFrom: string;
      words: string;
      withdrawable: boolean;
      rules: CoopCharterView;
    }[];
  };
  members: {
    members: {
      party: string;
      kind: CoopMemberKind;
      kindLabel: string;
      since: string;
      holdsCapital: boolean;
      capitalNote: string | null;
      words: string;
      /** task k113: absent from an older server. */
      capital?: string;
      capitalPercent?: string;
    }[];
    left: {
      party: string;
      lastDay: string;
      words: string;
      capital?: string;
      capitalPercent?: string;
    }[];
    capitalContributed?: string;
    changes: {
      change: string;
      party: string;
      kind: CoopMemberKind | 'left';
      effectiveFrom: string;
      decidedBy: string;
      withdrawable: boolean;
    }[];
  };
  accounts: { membersCapital: string | null; payableToMembers: string | null };
  notes: { preview: string; noMembers: string | null };
}
export interface CoopCharterWrite {
  date: string;
  kind: CoopKind;
  funds: {
    name: string;
    fromMembersPercent: string;
    fromOthersPercent: string;
    indivisible?: boolean;
  }[];
  useSharePercent: string;
  externalBasis: CoopExternalBasis;
  useMeasure: CoopUseMeasure;
  useMeasureItemGroup?: string | null;
  useMeasureAccount?: string | null;
  minInternalPercent?: string | null;
}
/** issue 265: what a posted line was for (agent-tools/cooperativeSplit.ts). */
export interface CoopPurposeWrite {
  documentType:
    | 'SalesInvoice'
    | 'PurchaseInvoice'
    | 'JournalEntry'
    | 'StockMovement'
    | 'Shipment'
    | 'PurchaseReceipt';
  document: string;
  /** Its row name; on a stock document, the account it was posted to. */
  line: string;
  purpose: string;
  /** A sale to, or an entry's income from, a member's household: the member. */
  household?: string;
  /** A journal entry's income for members: the member it is from. */
  member?: string;
}
/** issue 265: one statement for a year, with its kind's own field. */
export interface CoopYearWrite {
  fiscalYear: string;
  kind:
    | 'tax'
    | 'management-basis'
    | 'cost-list'
    | 'not-separable'
    | 'fund-interest';
  tax?: { members: string; others: string; fund: string };
  basis?: { numerator: string; denominator: string; words: string };
  items?: { account: string; entry?: string; side: string }[];
  answer?: 'yes' | 'no';
}
export interface CoopMemberWrite {
  action: 'admit' | 'change' | 'leave';
  party: string;
  kind?: CoopMemberKind;
  date: string;
}
export interface CoopWriteResult {
  changed: boolean;
  actionId: string | null;
  words: string;
}

/** ui r186 (core r138, issue 104 P6): an association's kind. */
export type AssociationKind = 'condominium' | 'residential';
export interface AssociationSettings {
  /** Form 1120-H Item A; null until the owner chooses. */
  associationKind: AssociationKind | null;
  associationKindLabel: string | null;
  /** issue 104 P4: the late-fee rule (null until the owner sets it). */
  lateFeeRule?: LateFeeRuleView | null;
  /** W8's note, always shown under the rule. */
  lateFeeNote?: string;
  /** task u104: the items a fee may bill (they post to 4200). */
  lateFeeItems?: string[];
}
/** task u104 (issue 104 P4's rule, as the owner sends it). */
export interface LateFeeRuleInput {
  graceDays: number;
  amount: string | null;
  percent: string | null;
  minimumOverdue: string | null;
  item: string;
}

/** Issue 258: agent-tools/vatCutStatus.ts VatCutStatus, as the page reads it. */
export interface VatCutSettings {
  /** The company's day, for an extension still to come. */
  today?: string;
  inForce: boolean;
  through: string;
  basis: string;
  recorded: { from: string; through: string; basis: string }[];
  /** The company's own sales templates at 8 %, and what uses them. */
  ownTemplates?: {
    names: string[];
    items: { name: string }[];
    recurring: { name: string }[];
  } | null;
  /** VAT as a share of the revenue: 8 % and 10 % aren't its rates. */
  onRevenue?: boolean;
  /** Issue 462: on "no VAT declared", as fuel was up to `through`. */
  notDeclared?: {
    through: string;
    basis: string;
    ended: boolean;
    /** VAT as a share of the revenue: none is added to a sale. */
    onRevenue: boolean;
    /** What nobody has said yet, so that how it pays VAT isn't known. */
    vatUnknown: 'vatMethod' | 'microTaxGroup' | null;
    /** The 8% rate, extended by the owner, applies after `through`. */
    lowerRate: boolean;
    items: { name: string }[];
    /** Their items take the group's tax, unless they have one of their own. */
    itemGroups: { name: string }[];
    recurring: { name: string }[];
    orders: { name: string }[];
    quotes: { name: string }[];
    drafts: { name: string }[];
  } | null;
  counts: {
    items: number;
    recurring: number;
    orders: number;
    quotes: number;
    drafts: number;
  };
  items: { name: string }[];
  recurring: { name: string }[];
  orders: { name: string }[];
  quotes: { name: string }[];
  drafts: { name: string }[];
}

/** Issue 287: agent-tools/vatMethod.ts vatMethodSettings, as the page reads it. */
export interface VatMethodSettings {
  asOf: string;
  earliestFrom: string;
  method: 'deduction' | 'direct' | null;
  effectiveFrom: string | null;
}
/** Issue 287: agent-tools/purchaseVatCheck.ts vatMethodPreview. */
export interface VatMethodPreview {
  method: 'deduction' | 'direct';
  effectiveFrom: string;
  months: string[];
  purchases: { count: number; vat: string };
}
/** Issue 287: agent-tools/purchaseVatCheck.ts inputVatChange. */
export interface InputVatChange {
  left?: { date: string; amount: string };
  startedOn?: string;
}

export interface ApprovalSettings {
  /** Issue 308: which new findings the owner's agent tells them of. */
  tellOwner?: TellOwner;
  /** Issue 287: absent where the type or the tax group decides. */
  vatMethod?: VatMethodSettings;
  vatMethodPreview?: VatMethodPreview;
  /** Issue 419: only when asked (`vatNumbers`). */
  vatNumbers?: VatNumbersPage;
  vatNumbersPreview?: VatNumbersPreview;
  vatNumbersFiled?: VatFiledPage;
  inputVatChange?: InputVatChange;
  /** Issue 258: Vietnam's 8 % VAT rate; absent elsewhere. */
  vatCut?: VatCutSettings;
  /** ui r186 (core r138): only for a homeowners' or condo association. */
  association?: AssociationSettings;
  requireSecondApprover: boolean;
  /**
   * #53: a purchase order whose total in the company currency is above this
   * needs a sign-off to be confirmed; "0": every one with a positive total;
   * null: none (never needed).
   */
  purchaseOrderApprovalAbove?: string | null;
  /** #84: the company's IANA time zone, and where it came from. */
  timeZone?: string;
  timeZoneSource?: 'set' | 'country' | 'fallback';
  /**
   * #95: the name the owner's approver key decides under as Human; null
   * until the owner sets it. Absent from an older server.
   */
  ownerApproverName?: string | null;
  /**
   * #95 P2: whom the owner said the agent drafts for (`owner` or a named
   * approver's `APC-…`); null: not said. Absent from an older server.
   */
  agentDraftsFor?: string | null;
  /**
   * issue 107/98 (core r95): the organization's type (null: none, e.g. Vietnam
   * on the Standard chart), and the country's list ([] for most).
   */
  organizationType?: string | null;
  organizationTypes?: OrganizationTypeOption[];
  /**
   * issue 116 (tools r144 on the page): a change into or out of micro waiting
   * for its day, a fiscal year's start; absent when none waits.
   */
  organizationTypeChange?: { value: string; effectiveFrom: string };
  /**
   * issue 116 (tools r146): the one day a change into or out of micro,
   * asked now, would take effect (a fiscal year's start).
   */
  microChangeFrom?: string;
  /** verifier-2 r146 S2-1: the start of the fiscal year that holds today. */
  thisFiscalYearStart?: string;
  /**
   * issue 101 (tools r152b): where S corporation is a type (the US), the two
   * days a change into it can take effect from: this fiscal year's start
   * and the next's (IRC §1362(b)). The owner chooses one.
   */
  sElectionFrom?: { thisFiscalYear: string; nextFiscalYear: string };
  /**
   * issue 105 (tools 105-1): the two days a change into or out of private
   * foundation can start on; only where the type is offered.
   */
  foundationFrom?: { thisFiscalYear: string; nextFiscalYear: string };
  /**
   * issue 101 (tools r152, r152b; ui r156): an S corporation's shareholders:
   * today's (`asOf`), every row recorded (withdrawn ones marked), and the
   * changes in force, latest first, with which can be withdrawn now.
   * Absent unless the company is an S corporation today or has rows.
   */
  shareholding?: ShareholdingSettings;
  /**
   * issue 101 (tools r153; ui r156): the figures the owner stated for Form
   * 1120-S: each fiscal year's opening AAA, and shareholders' payroll codes.
   */
  sCorpStatedFigures?: SCorpStatedFigures;
  /**
   * issue 100 P1 (core r115; ui r162): a partnership's partners today, who
   * left, and the changes in force, latest first (each in the server's
   * English words), with the three notes. Absent unless the company is a
   * partnership today or has partner rows.
   */
  partners?: PartnersSettings;
  /** task k113 (issue 113 C7): a cooperative's (or one with rows). */
  cooperative?: CooperativeSettings;
  /**
   * issue 114 (agent r205; ui r158): a Vietnamese company's e-invoice
   * template and series, the symbol and whether e-invoicing is on; null
   * outside Vietnam (absent from an older server).
   */
  einvoice?: EInvoiceSettings | null;
  /**
   * issue 120 SG5: a Singapore company's UEN and GST registration number, with
   * a warning for a stored value that doesn't look like one; absent for any
   * other company.
   */
  sgIdentifiers?: SgIdentifiers;
  /** task set1 (issue 129): what the company is (absent from an older server). */
  company?: CompanyProfile;
  /** ui r160 (core r116): asked with a proposed pair; nothing is saved. */
  einvoicePreview?: EInvoicePreview | null;
  /**
   * issue 116 (tools r144b on the page): a micro-enterprise's tax group, today
   * or from the day micro takes effect (`asOf`); absent for any other
   * company.
   */
  microTaxGroup?: MicroTaxGroupSettings;
  /**
   * issue 112 (agent-tools/household.ts): a household's tax status in
   * force; absent for any other company (task set3 reads it for Settings).
   */
  householdTaxStatus?: {
    asOf: string;
    status: string | null;
    effectiveFrom: string | null;
    /** task hh6: the latest row, when the owner may still correct it today. */
    correctable?: HouseholdTaxStatusCorrectable | null;
  };
  /**
   * issue 130 (task set2): the CIT return's saved choices, Vietnam only:
   * the company's accounts and, by year, the rate and Q1 amount.
   */
  citReturnChoices?: {
    nonDeductibleAccounts: string[];
    interestAccounts: string[];
    interestIncomeAccounts: string[];
    years: Record<
      string,
      {
        rate: string | null;
        priorYearInQ1: string | null;
        /** issue 235 round 4: the 31 December true-up the owner states. */
        yearEndTrueUp?: string | null;
      }
    >;
  };
  /**
   * issue 143 (task set4): a US C or S corporation's tax depreciation saved
   * per tax year (newest first), for Settings' read-only row.
   */
  taxDepreciation?: {
    years: {
      taxYear: string;
      amount: string;
      source: string;
      savedOn: string | null;
      actionId: string | null;
    }[];
  };
  /**
   * issue 120 (c2b, task cs1): a Singapore company's saved Form C-S account
   * lists ([] when none), and the day each was saved (null: none saved).
   */
  sgCitChoices?: {
    nonDeductibleAccounts: string[];
    nonTaxableAccounts: string[];
    separateSourceAccounts: string[];
  };
  sgCitChoicesSavedOn?: {
    nonDeductibleAccounts: string | null;
    nonTaxableAccounts: string | null;
    separateSourceAccounts: string | null;
  };
  /** Issue 241: every lender's covenant set in force. */
  covenants?: CovenantSet[];
}

/** One of Circular 58/2026's four tax groups (Art. 4(1)). */
export interface MicroTaxGroupOption {
  group: number;
  vat: string;
  cit: string;
  article: string;
  books: string[];
  words: { en: string; vi: string; pl: string };
}

/** The settings' `microTaxGroup` (agent-tools/micro.ts). */
export interface MicroTaxGroupSettings {
  asOf: string;
  /** The first day of the micro stretch in force; null: micro since setup. */
  stretchFrom: string | null;
  /** tools r147: the first day a group may apply from (earlier is refused). */
  earliestFrom?: string;
  /**
   * tools r147b: on a day before earliestFrom, the group set from it (null
   * while none is); absent otherwise.
   */
  next?: {
    effectiveFrom: string;
    /** tools r147c: the day it was recorded from, if earlier. */
    recordedFrom?: string;
    group: number;
    words: { en: string; vi: string; pl: string };
    books: string[];
  } | null;
  /** The regime of asOf's fiscal year (Circular 132 before 2026-07-01). */
  regime?: { regime: 'TT132' | 'TT58'; fiscalYearStart: string };
  group: number | null;
  /** No group for the stretch: the words asking for one. */
  missing?: { en: string; vi: string; pl: string };
  vat: string | null;
  cit: string | null;
  effectiveFrom: string | null;
  /** tools r147c: the day it applies from (later than recorded, for a
   * group recorded before the first day a group may apply). */
  appliesFrom?: string | null;
  books: string[];
  groups: MicroTaxGroupOption[];
}

/**
 * tools r144 (issue 116): what a request for the type did. `held`: it waits for
 * `effectiveFrom` and the type stays `now`; asked again, `changed` is false.
 * `takenBack`: a held change taken back.
 */
export interface OrganizationTypeRequest {
  value: string;
  changed: boolean;
  held: boolean;
  takenBack: boolean;
  effectiveFrom: string | null;
  now: string | null;
  words: string;
  /** issue 105 (tools 105-1): the private foundation's accounts this change made. */
  foundationAccounts?: string[];
}

/** One approver action (#11): a recorded change of an approval setting. */
export interface ApproverAction {
  id: string;
  action: string;
  approverId: string;
  /** `system`: Pacioli itself (#87: the approver key replaced at a start). */
  approverKind: ApproverKind | 'system';
  reason: string;
  detail: Record<string, unknown>;
  at: string | null;
}

/** #90: `restriction-release`, a release of a donor restriction (a journal entry). */
export type DraftKind =
  | 'journal-entry'
  | 'sales-invoice'
  | 'purchase-invoice'
  | 'payment'
  | 'restriction-release';

export type Api = ReturnType<typeof createApi>;

/** A view route's payload: its own keys ({ ledger }, { format, trialBalance }, …) without `success`. */
export function unwrapView<T>(json: Record<string, unknown>): T {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { success, ...payload } = json;
  return payload as unknown as T;
}

export const isBatchId = (id: string) => /^APB-\d+$/.test(id);

/** task hh6: a household's latest tax status row, correctable today. */
export interface HouseholdTaxStatusCorrectable {
  seq: number;
  status: string;
  effectiveFrom: string;
  /** Task vn12 (issue 189): the last day it can be taken back; null: today only. */
  until?: string | null;
  /** The statuses the server would take now; none on an older server. */
  to?: string[];
}
