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
import { createSSRApp } from 'vue';
import type { Component } from 'vue';
import { renderToString } from '@vue/server-renderer';

const cache = new Map<string, Component>();

export function loadSfc(file: string): Component {
  const abs = path.resolve(file);
  const hit = cache.get(abs);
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
    id.endsWith('.vue')
      ? // An ES module, or esModuleInterop wraps it a second time.
        {
          __esModule: true,
          default: loadSfc(path.resolve(path.dirname(abs), id)),
        }
      : parent(id)) as NodeRequire;
  mod._compile(js, abs);
  const comp = (mod.exports as { default: Component }).default;
  cache.set(abs, comp);
  return comp;
}

/** The component's HTML for these props (and listeners, as onX props). */
export async function renderSfc(
  file: string,
  props: Record<string, unknown>
): Promise<string> {
  return renderToString(createSSRApp(loadSfc(file), props));
}
