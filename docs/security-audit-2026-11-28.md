# v1.0.0 security and bug audit

Audited November 28, 2026, against fetched main **ac3cb40d13a635f3888e4304f0db65d950365a6e**. The original report-only audit was committed as `3acc6e9` on `fix/v1-release-security-audit`. The owner subsequently requested fixes; the repair record below supersedes the original open disposition of A1–A5. The finding descriptions retain the original baseline behavior and evidence. Main, deployed services and published releases were not changed. No installers were built.

**Recommendation: do not give v1.0.0 final release sign-off yet.** The five findings are repaired on this branch, but the exact artifacts, native platforms, authenticated flows and owner facts under Remaining release acceptance still need validation. No critical/high-severity exploit of the shipped desktop app was established. The original Showdex build/development advisory findings are now cleared by the updated frozen tree. Passing tests does not establish that the app is vulnerability-free.

## Repair verification — November 28, 2026

| Finding | Implemented repair |
| --- | --- |
| A1 | Refreshed Showdex build/development dependencies, aligned TypeScript ESLint at 8.74.0, selected glob 14.0.2, and scoped overrides for external-editor/tmp 0.2.7, SockJS/UUID 11.1.1 and Vitest/Vite 8.1.6. Full and production pnpm advisory scans both report zero. The original production security pins remain. |
| A2 | Standalone API exits before listening when either Foul Play or configured Metamon has an obsolete manifest identity. Errors identify the setup command; custom runtime paths are documented. Child-process tests exercise each stale identity and a current-manifest startup control with inert fixtures. |
| A3 | Preserve Quit intent across asynchronous close guards, resume `app.quit()` only after approval, and clear the intent on cancellation. Yield one event-loop turn so a clean quit without any dialog also lets Electron finish cancelling the first close before retrying. Repeated Quit shares the pending confirmation. |
| A4 | Reset replay dirty state in the window's `closed` handler. Accepting discard followed by a cancelled download guard retains dirty state; actual destruction clears it before activation recreates the window. |
| A5 | Stable installations receive stable updates only. Preview installations retain preview eligibility. The installed GitHub provider is tested against mixed stable/beta feeds, including stable build metadata; downgrades remain disabled and installation remains confirmed. |

Fresh repair evidence is under ignored `out/security-audit-fixes/`:

- Syntax and **317 unit/API tests passed, zero skipped** (`syntax-final.log`, `unit-final.log`).
- **16 Electron desktop suites passed** (`desktop.log`), including updater download/hash/IPC protections and both lifecycle suites. The existing test-only painted-window helper was used for deterministic captures. The Mac lifecycle test additionally covers dirty-note/download/battle refusals, repeated Quit, ordinary close/reopen, and clean Quit with no awaited dialog (`mac-lifecycle-final.log`). These exercise the production macOS branch on Windows, not a native Mac.
- **Three integration suites passed** (`live.log`): live guest Showdex, calculator dock, and a real loopback Foul Play battle with Showdex, including moves/switches, Tera, rematch, view retention and cleanup. No signed-in account actions, messages, challenges or public player battles were sent.
- **115 Showdex upstream tests passed** (`showdex-unit-final.log`). The first run exposed an incomplete upstream logger mock: it omitted `teledex.shouldCapture`, causing a caught TypeError before capture assertions. The patch supplies that existing method in the test double; production logging source is unchanged.
- Full and production Showdex dependency scans report **zero advisories** (`showdex-audit-final.json`, `showdex-audit-production.json`). Scoped CommonJS UUID/SockJS and temporary-file overrides also passed API smoke checks. Existing upstream lint peer-range warnings remain; no claim is made that upstream's legacy lint configuration passes with its current ESLint major.
- The deliberate manifest update was followed by normal frozen builds that reproduced **all 57 runtime asset hashes** (`showdex-build-reproduce.log`, `showdex-build-final.log`). Only `main.js` changed in the runtime manifest; its SHA-256 is `64a9083256b1642ac140a6909ae1ddde97b029036743fb34ed8b182ca7f14b6f`. The final source archive matches the patched package, lockfile and logger test (`showdex-source-parity.json`); lockfile SHA-256 is `3b828b2ce76e4bbe884645305df29fc508147c9a9ab6bc094d823cdf9afafe01`. No manifest-verification bypass was added.

Repairs are source changes on the audit branch. A2 is not deployed to the Ubuntu server, and installed apps do not acquire these fixes until an approved release. A prior optional Showdex payload no longer matching the new asset manifest must be installed again through Settings; integrity checks remain in force. Native Mac and exact installer acceptance remain outstanding. Main integration, deployment and publication require separate owner approval.

## Original findings at ac3cb40

### A1 — P2: Showdex's full build dependency tree retains known advisories

`scripts/build-showdex.js:105` installs the complete frozen Showdex dependency tree, including development dependencies, before invoking its production build. The previous dependency-security patch and audits cover production dependencies but leave development/build tooling with **89 audit counts: 3 critical, 42 high, 36 moderate and 8 low**, represented by **85 unique advisory records**. Counts include dependency paths and are not 89 independently demonstrated app exploits.

The audited checkout is the pinned upstream revision `165abdb05ad08c5b286f71e21cc1907852efd76f` with the project's patches. Its lockfile SHA-256 exactly matches `pnpm-lock.yaml` inside the bundled corresponding-source archive: `16c7263b9eada9574f706fda956c96a8d918bdb6307687e050b52c6ba7db3774`.

The three critical-rated dependency records are:

| Package / installed version | Dependency path | Advisory / patched version |
| --- | --- | --- |
| shell-quote 1.8.3 | webpack-dev-server → launch-editor → shell-quote | [GHSA-w7jw-789q-3m8p](https://github.com/advisories/GHSA-w7jw-789q-3m8p), 1.8.4 |
| websocket-driver 0.7.4 | webpack-dev-server → sockjs → websocket-driver | [GHSA-xv26-6w52-cph6](https://github.com/advisories/GHSA-xv26-6w52-cph6), 0.7.5 |
| proxy-addr 2.0.7 | webpack-dev-server → express → proxy-addr | [GHSA-jqcg-44mw-7w3h](https://github.com/advisories/GHSA-jqcg-44mw-7w3h), 2.0.8 |

All three are under the development server, which the normal production build does **not** start. The production dependency audit is clean, and these server dependencies are not a running service inside the packaged app. Other records include PostCSS in the actual build tree. No attack against this project's build was demonstrated. The application-specific priority is P2; advisory severity alone is not the app's exploit severity.

**Action:** update or remove vulnerable development/build dependencies, regenerate the frozen lock and corresponding source, and reproduce the Showdex bundle. Assess any remaining advisories against the exact executed build paths. Do not blindly override incompatible major versions or bypass manifest checks.

**Reproduce:** `npx --yes pnpm@10.33.0 --dir out/showdex-source audit --json`. Compare with `audit --prod --json`. Evidence: `pnpm-showdex-all.json`, `pnpm-showdex.json`, `showdex-source-parity.json`.

### A2 — P2: Standalone API accepts obsolete bot runtimes

`api/server.js:608` only warns when Foul Play's installed lock identity is outdated. The Metamon path at lines 609–614 checks `installed` but never checks `current`. Both runtime inspectors already expose current-identity checks, and `app/practice-engines.js` correctly refuses obsolete local runtimes.

Consequently, updating server source and restarting can continue advertising/launching old Python dependencies or an incompatible runtime with the new worker adapter. This defeats the intended security-update requirement on the hosted/standalone path. It is not evidence that today's deployed host is running an obsolete runtime.

**Reproduction:** start the actual `api/server.js` entry point on loopback with version-1 fixture manifests containing obsolete identities and inert prerequisite files. It starts successfully and `/v1/info` advertises all four bot cards as available. Foul Play produces a warning; Metamon does not. No sessions were requested and no fixture executable was run.

**Action:** fail startup, or explicitly disable the affected bot, when its manifest is not current. Test both adapters through the standalone entry point, including a valid current-runtime control. A deployed repair would require a separately authorized server update.

Evidence: `stale-runtime-probe.cjs`, `stale-runtime-result.json`.

### A3 — P2: macOS Quit loses the intent to terminate the app

`app/main.js:400–424` cancels the initial close event and later calls `win.close()` after its asynchronous guards. If the initial event came from `app.quit()`, that cancellation aborts quitting. After closing the window, the macOS branch of `window-all-closed` at line 1150 deliberately keeps the process alive. There is no preserved quit intent that resumes `app.quit()` after approval.

**Reproduction:** run the actual Electron application with an isolated profile, no active work, and the JavaScript platform branch set to `darwin`. Invoke `app.quit()`: the window disappears, but `will-quit` never fires and the process continues. The harness exits explicitly after recording the result. This exercises the production lifecycle code on Windows; it is **not native macOS acceptance**. The behavior is consistent with [Electron's documented quit/close lifecycle](https://www.electronjs.org/docs/latest/api/app#appquit).

**Action:** distinguish closing the last window from quitting the application. Preserve and resume an approved quit request; cancel that intent when the user declines. Test Command-Q with and without notes, downloads and battles, plus ordinary window close/reopen, on a real Mac.

Evidence: `mac-lifecycle-probe.cjs`, `mac-lifecycle-result.json`, `mac-lifecycle.log` (`willQuit: false`, `windowsAfterQuit: 0`).

### A4 — P2: Discarded replay dirty state survives Mac window recreation

`app/main.js:408` asks whether to discard a dirty replay on close, but accepting only permits closure. The `closed` handler at lines 432–447 clears the window/view state without resetting the global `replayDirty`. On macOS, the process remains alive and recreates Home on activation. The old editor's session storage is gone, but the main-process dirty flag persists until the Replay page sends a new state.

**Reproduction:** mark the Replay editor dirty through its real IPC, accept discard/close, and recreate the window using `activate`. The fresh window has no `replayNote.editorDraft`, yet closing it asks to discard unsaved changes again. This uses the same controlled Windows/macOS-branch harness as A3. The stale flag also gates notification navigation; no new note was lost in this test.

**Action:** clear window-owned replay dirty state after approved destruction of that window, while retaining it if any close guard cancels closure. Verify that reopening does not restore nonexistent drafts or block unrelated actions.

Evidence: `mac-lifecycle-result.json` (`staleDraftDialog: true`).

### A5 — Release policy decision: stable v1.0.0 accepts preview updates

`app/updates.js:44` unconditionally sets `allowPrerelease = true`, carrying forward the earlier preview-release policy. An actual installed `GitHubProvider` supplied inert release-feed fixtures selects **1.1.0-beta.1** for a **1.0.0** stable client even when **1.0.1** stable also exists. The app then automatically downloads an available update; installation still requires the existing explicit confirmation.

This is confirmed behavior, not an authentication bypass. Preview updates were previously intentional, so changing this policy needs a product decision for stable 1.0.0. `allowDowngrade` remained false in the actual installed version; no downgrade bug was found. Do not infer a downgrade from the broader wording in upstream documentation.

**Action:** choose stable-only updates for stable versions, or document an explicit preview opt-in. Test GitHub feed selection as well as generic-provider hash/version tests.

Evidence: `updater-probe.cjs`, `updater-result.json`. Reference: [electron-updater v26 API](https://www.electron.build/v26/docs/api/electron-updater.class.appupdater/); installed provider behavior takes precedence over generic documentation.

## Verification and coverage

All new logs and reproduction scripts are retained under ignored `out/release-audit-2026-11-28/`. They contain test fixtures and audit results, not production credentials. Existing desktop suites also write screenshots to their usual ignored output directories.

| Area | Fresh result |
| --- | --- |
| Source baseline | Clean main matched fetched origin/main at ac3cb40 before creating the audit branch. |
| Syntax and unit/API tests | Syntax passed. Final serialized run: **315 passed, 0 failed, 0 skipped** with the staged simulator enabled (`unit-final.log`). The first run used an incorrect optional-test environment name; that configuration was corrected. |
| Electron desktop | **15 suites passed**: Home/app appearance, Stats, updater, Showdex onboarding, daily challenge, bot roster, navigation, replay notes/import/view, Settings, security, Friends, lifecycle. Existing test-only painted-window helper used. |
| Live guest integration | **9 suites passed**: startup, shell, Profile, teambuilder, Showdex, Showdex dock, practice with Showdex, replay viewer, app appearance. No signed-in actions, real PMs, challenges or public player battles were sent. |
| Full local battles | **6 complete games**, including rematches: two Medium Random Battles, two Casual Anything Goes, two Metamon OU. Actual simulator, API and native/model workers; no cloud load test. |
| npm dependency advisories | Root including build dependencies, API and staged simulator: zero reported. Showdex production: zero. Full Showdex tree: A1. |
| Python/Rust advisories | Current Foul Play and Metamon runtime inventories collected afresh; both `pip check` runs pass. **141 OSV queries**, zero returned advisories: 86 Python distribution/version entries across the two runtimes and 55 Rust registry entries from the pinned engine Cargo.lock. Torch's local `+cpu` suffix normalized. Source-installed amago and poke-env excluded from registry version claims. |
| Artifact integrity | Staged simulator tree verifies against its manifest; Showdex runtime verifies against its tracked asset manifest. No installer built. |
| Download data pins | All five OU/AG data URLs fetched successfully and matched their expected hashes. Mutable upstream URLs remain a future installation-availability risk if their content changes; hash checks correctly fail closed. No full reinstall performed in this audit. |
| Public service | Trusted HTTPS requests to `/healthz` and `/v1/info` returned 200 with four available bot cards. Read-only probes only; no deployment or adversarial production test. |
| Secrets | Selected private-key/token patterns: no matches in 222 tracked text files or available local Git history. Not exhaustive entropy scanning or a scan of private user profiles. |
| Visual sample | Fresh narrow dark Stats and light teambuilder captures inspected; no new clipping issue in those samples. Suite geometry checks cover more states; this is not a full manual accessibility assessment. |

The source review covered main/preload IPC gates; renderer injection sinks; external URLs, permissions, popups and CSP; Showdex serving/install integrity; replay persistence/import/export; update guards; bot install/download/process lifecycle; API authorization, capability tokens, queue/rate/resource bounds and worker protocol; deployment templates; and release workflow/source/signing configuration. Controlled security tests exercised denied remote Node/preload access, untrusted IPC senders, navigation and permission restrictions.

Research used the [Electron security checklist](https://www.electronjs.org/docs/latest/tutorial/security), [OWASP REST security guidance](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html), Electron lifecycle documentation and dependency advisories. The application is pinned to Electron 45.5.0, also shown as the current stable release by the [Electron release listing](https://releases.electronjs.org/?channel=stable) at audit time.

## Remaining release acceptance

These are outstanding requirements, not newly demonstrated vulnerabilities:

- **Exact release artifacts:** clean standard-user Windows installation, installed 0.4.0 → 1.0.0 upgrade/profile retention, uninstall/reinstall and signatures; native Linux AppImage launch; signed/notarized/stapled Mac artifacts on each advertised architecture/OS. Development-host tests cannot supply this evidence. Mac lifecycle branch tests above do not replace native testing.
- **Authenticated integration:** login persistence, signed-in teams/friends/preferences, actual own battle/challenge/message flows and account changes still require controlled account acceptance. Guest fixtures do not prove them.
- **Owner facts:** private privacy contact/request handling and branding/artwork rights remain unresolved in the release documentation. No legal clearance is claimed.
- **Operational scope:** existing Ubuntu capacity evidence is historical and was not repeated. No exhaustive protocol fuzzing, long-duration load test, native-library memory-safety audit, OS/provider audit or independent review of the live upstream Showdown/ad stack was performed.

The fetched main-only release rule and explicit approval requirements for main integration, deployment and exact publication remain in force. Future audit fixes should be verified on a separate branch before approved integration.
