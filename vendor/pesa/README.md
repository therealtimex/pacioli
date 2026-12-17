# pesa 1.1.12, Pacioli's own build

Pacioli's money library: pesa by Alan (18alantom), MIT (LICENSE). It is
loaded as `pesa` through the `paths` of tsconfig.json; nothing comes
from npm any more. Issue 218.

## What changed, and why

**No line of pesa changed.** Only the build differs. The published file
(npm pesa 1.1.12) was built for an old JavaScript (node10.4), so each
private field (`#preciseNumber`, `#value`, …) became an entry in a
WeakMap or WeakSet: about a dozen for every amount. Making an amount took
most of the time when stock was costed (64.5% of a profile, plus 19% to
clear memory). Built for es2022, the private fields stay real ones: the
same sums run 20 to 50 times faster.

## Making the same file again

- Source: https://github.com/frappe/pesa, commit
  152909e237f025e6ad6edc770c39166a4128ad3d ("v1.1.12"; there is no tag).
- In a checkout of that commit, in a folder named `pesa` (esbuild names
  one variable after the folder), with esbuild 0.21.5:

      esbuild index.ts --bundle --platform=node --format=cjs --target=es2022 --outfile=pesa.cjs

- sha256 of pesa.cjs: e72870ba78d157036386d61518ebd8d5d9f9831591bec2f2cdcc53731fd41b1f
- The types: `tsc -p tsconfig.build.json` in the same checkout
  (TypeScript 4.6.2), without the sourceMappingURL lines. They are the
  same as the published package's.

## Rules

- **It must stay a `.cjs` file.** tsconfig.json has allowJs and target
  es2020, so ts-node would compile a `.js` file here and turn the private
  fields back into WeakMaps. `tests/testPesaOwnCopy.spec.ts` fails if the
  fields are turned back, if another copy of pesa is loaded, or if this
  file is changed without its checksum here.
- **Don't edit pesa.cjs by hand.** Build it again as above.
- **Not 1.1.13:** it rewrote PreciseNumber, and its static `mul` and
  `div` both subtract.
- **Compared with the published file** on every public operation, errors
  included, before it came in: same results. The only difference is the
  words of a TypeError where the old file failed too (lodash's cloneDeep
  of an amount, or using one through a Vue reactive proxy).
