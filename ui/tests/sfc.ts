/**
 * Render a single-file component on the server, for tests: the page's own
 * template, not a copy of it. `<script setup lang="ts">` is compiled with
 * its template inlined (@vue/compiler-sfc), the TypeScript stripped
 * (typescript's transpileModule), and child .vue files loaded the same way.
 * Styles are left out. For presentational components (props in, HTML out):
 * nothing here provides a router or the session.
 */
import fs from 'fs';
import Module from 'module';
import path from 'path';
import ts from 'typescript';
import { compileScript, parse } from '@vue/compiler-sfc';
import { createRenderer, createSSRApp } from 'vue';
import type { Component } from 'vue';
import { renderToString } from '@vue/server-renderer';
// #58: loaded with this file, before any test stubs \`window\`: vue-router
// decides once, when it loads, whether it runs in a browser, and a later
// mount without that stub would then look for \`history\`.
import { createMemoryHistory, createRouter } from 'vue-router';

const cache = new Map<string, Component>();

/**
 * Compile and load a .vue file. `mocks` replaces modules by the id the file
 * imports them with (e.g. '../lib/download', './ui/Dialog.vue'); a file
 * loaded with mocks is not cached.
 */
export function loadSfc(
  file: string,
  mocks: Record<string, unknown> = {}
): Component {
  const abs = path.resolve(file);
  const mocked = Object.keys(mocks).length > 0;
  const hit = mocked ? undefined : cache.get(abs);
  if (hit) return hit;
  const { descriptor, errors } = parse(fs.readFileSync(abs, 'utf8'), {
    filename: abs,
  });
  if (errors.length) throw errors[0];
  const script = compileScript(descriptor, {
    id: path.basename(abs),
    inlineTemplate: true,
    isProd: true,
  });
  const js = ts.transpileModule(script.content, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: `${abs}.ts`,
  }).outputText;
  const mod = new Module(abs) as Module & {
    _compile(code: string, filename: string): void;
    paths: string[];
  };
  mod.filename = abs;
  mod.paths = (
    Module as unknown as { _nodeModulePaths(d: string): string[] }
  )._nodeModulePaths(path.dirname(abs));
  const parent = Module.createRequire(abs);
  mod.require = ((id: string) =>
    id in mocks
      ? { __esModule: true, ...(mocks[id] as object) }
      : id.endsWith('.vue')
      ? // An ES module, or esModuleInterop wraps it a second time.
        {
          __esModule: true,
          default: loadSfc(path.resolve(path.dirname(abs), id)),
        }
      : (parent(id) as unknown)) as NodeRequire;
  mod._compile(js, abs);
  const comp = (mod.exports as { default: Component }).default;
  if (!mocked) cache.set(abs, comp);
  return comp;
}

/**
 * Forget every compiled component (ui r139, verifier-2's r93 note). A page
 * compiled without a module mocked binds the real one (its `require` is
 * Node's), and keeps it while cached: a later spec that mocks that module
 * for the same page then reaches the real one. A spec that mounts pages
 * with only some modules mocked calls this in its teardown, so the next
 * spec compiles its pages afresh, with its own mocks. Returns how many
 * were forgotten.
 */
export function forgetCompiled(): number {
  const n = cache.size;
  cache.clear();
  return n;
}

/**
 * Task set1 (a shard regrouping, 12-13): forget the page mocks and the pages
 * an earlier spec file left mounted. While `mountsOpen > 0` every relative
 * import of a mocked module answers with the mock, from any file: a page
 * testDonors left mounted made testGstF5Page120's sheet import its
 * `lib/focusHeading` fake (no `focus()`) when a shard put the two together.
 * tests/harness/isolate.ts calls this before each file, beside
 * forgetCompiled, so each file starts with the real modules and only its
 * own mounts' mocks. Returns how many mocks were forgotten.
 *
 * And the app's own modules that were first loaded while a page was mounted:
 * each may have bound a mock, or a module that did, and Node would hand it to
 * every later file, whose own mocks or the real module it then never meets.
 * 187 of 270 page specs left one behind; which specs that broke went by how a
 * shard grouped them. With them go the app's modules that hold one of these,
 * whenever they were loaded: else the next file has two copies of it.
 */
export function forgetPageMocks(): number {
  // The objects stay (a module loaded under them is bound to them, and a
  // later mount refills them); only which of them answer imports resets.
  const n = activeMocks.size;
  activeMocks.clear();
  mountsOpen = 0;
  liveRoots.clear();
  const kept = new Map(
    Object.entries(require.cache).filter(([k]) => k.startsWith(SRC + path.sep))
  );
  const forgotten = new Set<NodeModule>();
  const forget = (file: string) => {
    const its = kept.get(file);
    if (its) forgotten.add(its);
    kept.delete(file);
    delete require.cache[file];
  };
  loadedMocked.forEach(forget);
  loadedMocked.clear();
  for (let before = -1; before !== forgotten.size; ) {
    before = forgotten.size;
    for (const [file, its] of [...kept])
      if (its?.children.some((x) => forgotten.has(x))) forget(file);
  }
  return n;
}

/** The component's HTML for these props (and listeners, as onX props). */
export async function renderSfc(
  file: string,
  props: Record<string, unknown>
): Promise<string> {
  return renderToString(createSSRApp(loadSfc(file), props));
}

/* ------------------------------------------------------------------ */
/* Mounting with a renderer of plain objects (no DOM), to click things   */
/* ------------------------------------------------------------------ */

export interface TestNode {
  kind: 'element' | 'text' | 'comment';
  tag: string;
  text: string;
  props: Record<string, unknown>;
  children: TestNode[];
  parent: TestNode | null;
}

const node = (kind: TestNode['kind'], tag = '', text = ''): TestNode => {
  const n: TestNode = {
    kind,
    tag,
    text,
    props: {},
    children: [],
    parent: null,
  };
  // #58: Vue's DOM directives (v-model on a native input) listen on the
  // element itself: a quiet listener API, the handlers kept by event.
  const listeners: Record<string, unknown[]> = {};
  Object.defineProperties(n, {
    addEventListener: {
      value: (event: string, h: unknown) => (listeners[event] ??= []).push(h),
    },
    removeEventListener: {
      value: (event: string, h: unknown) => {
        listeners[event] = (listeners[event] ?? []).filter((x) => x !== h);
      },
    },
    listeners: { value: listeners },
    // v-show sets style.display: the element's inline style, kept here.
    style: { value: {} as Record<string, string> },
    // What components call on their element refs: focus and scrolling (no
    // effect here), and a query by id or by one attribute.
    focus: { value: () => undefined },
    blur: { value: () => undefined },
    scrollIntoView: { value: () => undefined },
    querySelector: { value: (sel: string) => query(n, sel)[0] ?? null },
    querySelectorAll: { value: (sel: string) => query(n, sel) },
    // tools r118: Node.contains (itself or a descendant), for focusout.
    contains: {
      value: (other: TestNode | null | undefined) => {
        for (let x = other ?? null; x; x = x.parent) if (x === n) return true;
        return false;
      },
    },
  });
  return n;
};

/** `#id` or `[attr="value"]` (one simple selector) under `root`. */
function query(root: TestNode, sel: string): TestNode[] {
  const id = /^#(.+)$/.exec(sel)?.[1]?.replace(/\\(.)/g, '$1');
  const attr = /^\[([\w-]+)(?:=["']?([^"'\]]*)["']?)?\]$/.exec(sel);
  return allNodes(root)
    .slice(1)
    .filter((x) =>
      id !== undefined
        ? x.props.id === id
        : attr
        ? attr[2] === undefined
          ? attr[1] in x.props
          : String(x.props[attr[1]]) === attr[2]
        : false
    );
}

function detach(n: TestNode | null) {
  if (!n || !n.parent) return;
  const i = n.parent.children.indexOf(n);
  if (i >= 0) n.parent.children.splice(i, 1);
  n.parent = null;
}

/**
 * #58: where a Teleport to "body" renders (the dialogs): searched with the
 * mounted page or component, so a dialog's content is found like the rest.
 */
export const testBody = node('element', 'body');

const testRenderer = createRenderer<TestNode, TestNode>({
  querySelector: (sel) => (sel === 'body' ? testBody : null),
  createElement: (tag) => node('element', tag),
  createText: (text) => node('text', '', text),
  createComment: (text) => node('comment', '', text),
  setText: (n, text) => {
    n.text = text;
  },
  setElementText: (el, text) => {
    el.children.forEach((c) => (c.parent = null));
    const t = node('text', '', text);
    t.parent = el;
    el.children = [t];
  },
  insert: (child, parent, anchor) => {
    detach(child);
    child.parent = parent;
    const at = anchor ? parent.children.indexOf(anchor) : -1;
    if (at >= 0) parent.children.splice(at, 0, child);
    else parent.children.push(child);
  },
  remove: detach,
  parentNode: (n) => n.parent,
  nextSibling: (n) => {
    if (!n.parent) return null;
    const i = n.parent.children.indexOf(n);
    return n.parent.children[i + 1] ?? null;
  },
  patchProp: (el, key, _prev, next) => {
    el.props[key] = next;
  },
});

/** All nodes under `root` (itself included), depth first. */
export function allNodes(root: TestNode): TestNode[] {
  return [root, ...root.children.flatMap(allNodes)];
}

/** The text under a node, as rendered. */
export function textOf(n: TestNode): string {
  return n.kind === 'text' ? n.text : n.children.map(textOf).join('');
}

/**
 * Mount a component (props in) into a plain-object tree; find and click by
 * data-test. `file` is a .vue file, or a component (e.g. a wrapper that
 * changes a child's props after mounting).
 */
export function mountSfc(
  file: string | Component,
  props: Record<string, unknown>,
  mocks: Record<string, unknown> = {}
) {
  const root = node('element', 'root');
  const app = testRenderer.createApp(
    typeof file === 'string' ? loadSfc(file, mocks) : file,
    props
  );
  app.config.warnHandler = () => undefined;
  app.mount(root);
  const byTest = (id: string) =>
    [...allNodes(root), ...allNodes(testBody)].find(
      (n) => n.props['data-test'] === id
    ) ?? null;
  return {
    root,
    byTest,
    click(id: string) {
      const n = byTest(id);
      const handler = n?.props.onClick;
      if (typeof handler !== 'function') throw new Error(`no click on ${id}`);
      (handler as (e: unknown) => void)({});
    },
    unmount: () => app.unmount(),
  };
}

/* ------------------------------------------------------------------ */
/* Mounting a page: its router and its data, as the app gives them       */
/* ------------------------------------------------------------------ */

/**
 * #58: the app's routes by name and path, read from ui/src/router.ts, each
 * with a stub page: a page under test resolves its RouterLinks (to a name
 * or a path) to the app's own hrefs, without loading every page.
 */
function appRoutes(): { path: string; name?: string }[] {
  const src = fs.readFileSync(
    path.resolve(__dirname, '..', 'src', 'router.ts'),
    'utf8'
  );
  const out: { path: string; name?: string }[] = [];
  for (const m of src.matchAll(
    /\{\s*path:\s*'([^']+)',\s*(?:name:\s*'([^']+)')?/g
  ))
    out.push({ path: m[1], ...(m[2] ? { name: m[2] } : {}) });
  return out;
}

/**
 * Modules replaced for every importer while pages are mounted (#58),
 * keyed by their path under ui/src without extension (e.g. 'lib/useApi',
 * which imports the router and every page). Each is one stable object,
 * refilled per mount: a module that bound it once (cached) sees the
 * current mount's fake.
 */
const SRC = path.resolve(__dirname, '..', 'src');
const pageMocks = new Map<string, Record<string, unknown>>();
/**
 * Task set1: the mocks this spec file installed (forgetPageMocks resets it
 * before each file); only these answer imports, so an earlier file's mock
 * doesn't reach this file's pages.
 */
const activeMocks = new Set<string>();
/** The files under ui/src that were first loaded while a page was mounted. */
const loadedMocked = new Set<string>();
let loadPatched = false;
/**
 * Pages mounted and not yet unmounted: the mocks answer imports only then,
 * so a module another spec file imports later gets the real one (verifier-2
 * r54 note 2). The objects stay, for the pages that bound them.
 */
let mountsOpen = 0;
/** The roots of the pages mounted now (mountPage), for mountedNodes. */
const liveRoots = new Set<TestNode>();
/**
 * #68 (tools-verify2 r72): every node of the pages mounted now and what they
 * teleported to "body", as rendered at this moment. A focus mock looks a
 * selector up here, to see whether the target was on the page when focus
 * was due to move to it.
 */
export function mountedNodes(): TestNode[] {
  // ui r171 (sfc N1, tools-dev's r178 sweep, agreed): the newest page still
  // mounted only (liveRoots keeps mount order and unmount deletes, so it
  // falls back to the next newest). A page an earlier test left mounted
  // stays in liveRoots, and its stale nodes could satisfy a focus mock
  // looking for this page's target. What pages teleported to the body is
  // still shared: a dialog a left-mounted page teleported is still found.
  const newest = [...liveRoots].pop();
  return [...(newest ? allNodes(newest) : []), ...allNodes(testBody).slice(1)];
}
function installPageMocks(mocks: Record<string, Record<string, unknown>>) {
  for (const [rel, value] of Object.entries(mocks)) {
    const key = path.resolve(SRC, rel);
    let o = pageMocks.get(key);
    if (!o) {
      o = { __esModule: true };
      pageMocks.set(key, o);
    }
    for (const k of Object.keys(o)) if (k !== '__esModule') delete o[k];
    Object.assign(o, value);
    activeMocks.add(key);
  }
  if (loadPatched) return;
  loadPatched = true;
  const M = Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    _resolveFilename(request: string, parent: unknown, isMain: boolean): string;
  };
  const original = M._load;
  M._load = function (this: unknown, ...args: unknown[]) {
    const [request, parent, isMain] = args as [string, unknown, boolean];
    if (
      mountsOpen > 0 &&
      pageMocks.size &&
      (request.startsWith('.') || request.startsWith('/'))
    ) {
      let file = '';
      try {
        file = M._resolveFilename(request, parent, isMain);
      } catch {
        file = '';
      }
      const key = file.replace(/\.(ts|js)$/, '');
      const hit = activeMocks.has(key) ? pageMocks.get(key) : undefined;
      if (hit) return hit;
      if (file.startsWith(SRC + path.sep) && !require.cache[file])
        loadedMocked.add(file);
    }
    return original.apply(this, args as [string, unknown, boolean]);
  };
}

/**
 * A stub that does nothing and returns undefined (task tl1: fakes'
 * `preventDefault() {}` and the like, without empty functions).
 */
export const noop = (): void => undefined;

/** Let the page's loads (promises, timers of 0) settle. */
export async function settle(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
}

/**
 * How long waitFor, click and clickWhere wait. A page's loads go to the
 * suite's server over HTTP, so a number of event-loop turns (settle) says
 * nothing about time: on the macOS CI runner (3 cores, two shards) 40 ×
 * settle(2) ran out before the page drew ("no click on own-approve-post",
 * "no click on threshold-set", run 48837479418 and 48927537274).
 */
export const WAIT_MS = 10_000;

/**
 * Wait, by the clock, until `ok()` holds; whether it did. Never throws: the
 * test's own assertion then says what's missing.
 */
export async function waitFor(
  ok: () => boolean,
  ms = WAIT_MS
): Promise<boolean> {
  const end = Date.now() + ms;
  for (;;) {
    if (ok()) return true;
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 10));
  }
}

/**
 * #58: mount a page (props in, at a route) with the app's routes, the
 * modules in `mocks` replaced for every importer (installPageMocks: e.g.
 * 'lib/useApi' with a fake `api`), and its data loaded: the template
 * rendered as the browser would, not read as text. Find by data-test,
 * click, read text; `push` moves the route (query changes re-run watchers).
 */
export async function mountPage(
  file: string,
  opts: {
    props?: Record<string, unknown>;
    /** By path under ui/src without extension: { 'lib/useApi': { api, … } }. */
    mocks?: Record<string, Record<string, unknown>>;
    route?: string;
  } = {}
) {
  installPageMocks(opts.mocks ?? {});
  mountsOpen++;
  // No DOM in Node: what pages touch of `document` (the title, focus after
  // an action, the visibility poll) as a quiet stub.
  const g = globalThis as unknown as {
    document?: unknown;
    CSS?: unknown;
    HTMLElement?: unknown;
  };
  // The dialog keeps its opener when it is an element (instanceof): none
  // here, so a class nothing is an instance of.
  if (!g.HTMLElement) g.HTMLElement = class {};
  // Tabs focuses the chosen tab by id (CSS.escape).
  if (!g.CSS)
    g.CSS = { escape: (v: string) => v.replace(/[^\w-]/g, (c) => `\\${c}`) };
  if (!g.document)
    g.document = {
      title: '',
      visibilityState: 'visible',
      // The shell sets the page's language (lang) and reads its theme.
      documentElement: {
        lang: '',
        getAttribute: () => null,
        setAttribute: noop,
      },
      body: { classList: { add: noop, remove: noop, contains: () => false } },
      querySelector: () => null,
      querySelectorAll: () => [],
      getElementById: () => null,
      addEventListener: noop,
      removeEventListener: noop,
    };
  const stub = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: appRoutes().map((r) => ({ ...r, component: stub })),
  });
  await router.push(opts.route ?? '/');
  await router.isReady();
  const root = node('element', 'root');
  liveRoots.add(root);
  const app = testRenderer.createApp(loadSfc(file), opts.props ?? {});
  app.config.warnHandler = () => undefined;
  app.use(router);
  app.mount(root);
  await settle();
  let unmounted = false;
  // The page and what it teleported to "body" (its dialogs).
  const all = () => [...allNodes(root), ...allNodes(testBody).slice(1)];
  const byTest = (id: string) =>
    all().filter((n) => n.props['data-test'] === id);
  return {
    root,
    router,
    /** Every element with this data-test, in document order. */
    byTest,
    /** The first one, or null. */
    one: (id: string) => byTest(id)[0] ?? null,
    /** Its text, spaces collapsed ('' when absent). */
    text: (id: string) =>
      byTest(id)
        .map((n) => textOf(n))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    /** Whether `a` comes before `b` in the page. */
    before: (a: string, b: string) => {
      const list = all();
      const i = list.findIndex((n) => n.props['data-test'] === a);
      const j = list.findIndex((n) => n.props['data-test'] === b);
      return i >= 0 && j >= 0 && i < j;
    },
    /** Elements whose prop `key` equals `value` (e.g. data-cumulative '1'). */
    where: (key: string, value: unknown) =>
      all().filter((n) => n.props[key] === value),
    /**
     * Click the first element whose prop `key` equals `value`, once the page
     * has drawn one (waitFor).
     */
    async clickWhere(key: string, value: unknown) {
      await waitFor(() => all().some((x) => x.props[key] === value));
      const n = all().find((x) => x.props[key] === value);
      const handler = n?.props.onClick;
      if (typeof handler !== 'function')
        throw new Error(`no click on [${key}=${String(value)}]`);
      await (handler as (e: unknown) => unknown)({ preventDefault: noop });
      await settle();
    },
    /** The route now (path and query), after the page's own replaces. */
    route: () => router.currentRoute.value,
    /**
     * Click the first element with this data-test, once the page has drawn
     * one (waitFor). One drawn without onClick fails at once.
     */
    async click(id: string) {
      await waitFor(() => byTest(id).length > 0);
      const n = byTest(id)[0];
      const handler = n?.props.onClick;
      if (typeof handler !== 'function') throw new Error(`no click on ${id}`);
      await (handler as (e: unknown) => unknown)({ preventDefault: noop });
      await settle();
    },
    async push(to: string) {
      await router.push(to);
      await settle();
    },
    unmount: () => {
      if (unmounted) return;
      unmounted = true;
      mountsOpen--;
      app.unmount();
      liveRoots.delete(root);
    },
  };
}
