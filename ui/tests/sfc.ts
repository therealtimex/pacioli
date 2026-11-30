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
      : parent(id)) as NodeRequire;
  mod._compile(js, abs);
  const comp = (mod.exports as { default: Component }).default;
  if (!mocked) cache.set(abs, comp);
  return comp;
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

const node = (kind: TestNode['kind'], tag = '', text = ''): TestNode => ({
  kind,
  tag,
  text,
  props: {},
  children: [],
  parent: null,
});

function detach(n: TestNode) {
  if (!n.parent) return;
  const i = n.parent.children.indexOf(n);
  if (i >= 0) n.parent.children.splice(i, 1);
  n.parent = null;
}

const testRenderer = createRenderer<TestNode, TestNode>({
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

/** Mount a component (props in) into a plain-object tree; find and click by data-test. */
export function mountSfc(
  file: string,
  props: Record<string, unknown>,
  mocks: Record<string, unknown> = {}
) {
  const root = node('element', 'root');
  const app = testRenderer.createApp(loadSfc(file, mocks), props);
  app.config.warnHandler = () => undefined;
  app.mount(root);
  const byTest = (id: string) =>
    allNodes(root).find((n) => n.props['data-test'] === id) ?? null;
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
