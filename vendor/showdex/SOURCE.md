# Showdex source and build

The desktop integration uses Showdex v1.4.2 from commit
`165abdb05ad08c5b286f71e21cc1907852efd76f` at
<https://github.com/doshidak/showdex>. Showdex is licensed under AGPL-3.0;
its license is preserved in `LICENSE` beside this file.

Run `node scripts/build-showdex.js` with Node.js 24 and Corepack available.
The script checks out the pinned commit into ignored `out/showdex-source`,
applies the desktop readiness patch recorded in `patches/desktop-ready.patch`,
applies `patches/dependency-security.patch` (reviewed dependency/lockfile fixes),
installs the resulting pinned pnpm 10 dependencies, and builds
the standalone target. It writes the runtime assets and a source archive to
ignored `vendor/showdex/dist/`. The archive contains the patched source,
build inputs, and upstream license. `manifest.json` records the expected SHA-256
of each runtime asset; the script verifies the rebuilt files against it.
`--record` intentionally replaces the tracked manifest and is for reviewed
source or patch updates only.

The build reproduces the same hashes on Windows, Linux and macOS. The manifest
was recorded on Windows, so the script pins that platform's two
byte-affecting defaults everywhere. The checkout uses `core.autocrlf=true`, so
text files are CRLF; the SVGs are copied verbatim and `main.js` embeds the SCSS
sources in its CSS source maps. pnpm runs with
`virtual-store-dir-max-length=60`; webpack derives module IDs from
`node_modules/.pnpm` paths, and other platforms default to 120. An existing
`out/showdex-source` made under other settings is re-checked-out and its
`node_modules` rebuilt automatically. On November 29, 2026, a Linux build of the
v0.4.0 inputs matched the Windows-built `main.js` from the v0.4.0 release byte
for byte. Current main reproduced all 57 manifest hashes on Linux.

The desktop patch reports `loaded` only when Showdex has created and rendered
the classic client's Hellodex room. It reports `failed` when that check or
startup fails. The app currently embeds Showdown's classic client.

`app/showdex-theme.css` is a separate desktop stylesheet injected alongside the
client theme at user origin. It follows the desktop color preference and overrides
Showdex chrome only. Selectors use upstream data attributes and the module/local
prefixes retained by this pinned build, without depending on generated hashes.
Recheck these selectors and both calculator themes when updating Showdex. This
stylesheet does not change the generated bundle or the asset manifest.

The November 28, 2026 dependency patch retains the production security pins
(lodash/lodash-es 4.18.1, uuid 13.0.1, qs 6.16.1, ua-parser-js 2.0.10 and
i18next 26.3.4), refreshes the frozen build/development tree, and pins glob
14.0.2 and TypeScript ESLint 8.74.0. Scoped overrides select tmp 0.2.7 for
external-editor, UUID 11.1.1 for SockJS (retaining CommonJS), and Vite 8.1.6
for Vitest 4.1.12. Vitest supports Vite 8; the production bundle uses Webpack.
The upstream logger test double also supplies the existing `shouldCapture`
method, so its assertions reach the capture sink instead of a caught TypeError.
Both patches, the modified package.json/pnpm-lock.yaml and that corrected test
are included in the corresponding source archive. Full and production pnpm
audits reported zero advisories, all 115 Showdex tests passed, and the normal
production build reproduced all 57 asset hashes. This is advisory coverage at
verification time, not a guarantee against unknown vulnerabilities.

The pinned build inputs are `BUILD_DATE=1A000000000`,
`UUID_STANDALONE_NAMESPACE=4f7f1e80-1008-4f00-a7c1-113311331133`,
`STANDALONE_RESOURCE_PROTOCOL=showdex`, and
`STANDALONE_RESOURCE_PREFIX=assets`. Assets resolve to
`showdex://assets/<filename>` in the sandboxed Showdown view.

The generated bundle is kept out of Git. Before distributing it, package the
license, the corresponding source archive, and this source record with the app.
