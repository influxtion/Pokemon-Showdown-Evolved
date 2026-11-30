# v1.0.0 final audit

Audited November 30, 2026, against fetched main **3e15a22f6e627665553d1ee0802342a1694ec6a7** on branch `fix/v1.0.0-final-audit`. The scope is everything merged since the last audited merge (`7ae7991`): the chat dock and its Settings, the Showdex battle-log tabs, the Stats & training teambuilder card, Mac/Linux icons and Linux desktop registration, and the cross-platform Showdex build. The earlier baseline checks were also repeated. Main, deployed services and published releases were not changed. No installers were built.

**Recommendation: do not give v1.0.0 release sign-off yet.** F1 and F3–F5 are fixed on this branch. F2 is resolved by the owner's decision that the chat column always starts folded. Five live suites must be rerun on a healthy host, and the items under Remaining release acceptance from the November 28 audit still apply.

## Findings

### F1 — P1, fixed: the Showdown page keeps stray scrollbars beside the chat column

**Where:** `app/client-chat-dock.css`.

With the chat dock on (the default), the docked room and its header are positioned from the page's `innerWidth`/`innerHeight` in side and stack modes. Only the launcher-page mode (`sd-chat-only`) hid document overflow. When anything overflowed for a moment, such as a window resize before the dock script re-laid out the column, the document grew scrollbars. The column, sized to the full `innerWidth`, then overflowed the narrowed `clientWidth` by the scrollbar width. Both scrollbars stayed for good.

**Effect:** every client room (Teambuilder, Ladder, Profile and others) showed a page-wide horizontal scrollbar and an outer vertical scrollbar. The chat column's fold button was clipped at the right edge. Measured in the 1366×768 test window: `scrollWidth` 1268 against `clientWidth` 1253. It reproduced with both transparent and painted test windows; with the original CSS, a horizontal scrollbar cut 16px off the bottom of the room.

**Fix:** hide document overflow in side and stack modes, as the launcher-page mode already did. Rooms scroll inside themselves, so the document never needs to. After the fix, `scrollWidth` equals `clientWidth` at both test sizes, and the fold button is fully visible.

### F2 — P1, resolved by owner decision: pages do not adapt to the 320px chat column at small windows

**Where:** launcher pages (`renderer/styles.css`, `renderer/home-appearance.css`) and the replay review split.

The chat dock is on by default and takes 320px (plus its border) from every page. Breakpoints are still keyed to the window width, so at the smaller supported sizes pages lay out for space they no longer have:

| Page | Window | What the player sees |
| --- | --- | --- |
| Home, Classic layout | 1024×640 (minimum) | News, Chat rooms and Friends are crushed into narrow strips beside the 340px hero. The Chat rooms and Friends windows are under 80px wide and clip their headings and contents. |
| Home, Revamped layout | 1024×640 | Format and Team selects truncate to "[Gen 9] R" and "Team is p". |
| Stats | 1024×640 | The format table (minimum 790px) scrolls sideways: Losses, GXE and Play are off screen, and the summary notes truncate ("198 won · 10…"). |
| Replay review with notes shown | 1366×768 (default) | The official replay page gets 582px. Its 640px battlefield extends past the right edge. |

`stats-desktop` catches the Stats row (`stats-body` overflow at 1024), and `replay-review-live` times out on the replay row. No assertion caught the crushed Classic Home; its overflow check passes because the windows clip rather than overflow.

**Decision and fix:** the owner chose to have the chat column **always start folded**. `chatDockFolded` now defaults to on, and main sets it again at every launch (`app/main.js`), so opening the column lasts only until the app quits. The launcher page caches the column width in `sessionStorage` instead of `localStorage`, so the first page after a launch reserves the 40px strip with no 320px flash. The "Connecting to chat…" note is hidden while folded, since it doesn't fit the strip. A launch on a profile saved with the chat open was confirmed to come up folded (`--chat-dock-w` 40px).

Folded, pages lose only 40px. Classic Home and Stats lay out correctly at 1024×640, and `stats-desktop` passes.

**Residual:** if a player opens the column on a small window, the table above applies again until they fold it or the app restarts. Making those pages respond to their own width (container queries plus narrow Classic Home and Stats arrangements, with mockups first) remains a possible later improvement. A partial container-query attempt is kept in `git stash` (see F6).

### F3 — P3, fixed: a legal 510-EV spread is shown as over budget

**Where:** `app/showdown.js`, Stats & training card (`statRules`, `syncStatEditor`).

The meter uses 508 as its budget, the largest total that changes a stat. Showdown allows 510, and imported spreads such as 252/252/4 + 2 total 510. The card turned red and said "2 EVs over budget" for a legal set.

**Fix:** keep 508 as the target, but judge "over" against the legal 510 limit (66 for Champions points). At 509–510 the card shows "510 / 510" and "All EVs assigned"; only totals above the limit are marked over. The typed and stepped controls still never assign beyond 508. `teambuilder-live` now checks a 510 total.

### F4 — Test drift, fixed: live suites did not account for the chat dock

The chat dock merge did not update the live suites, so on unmodified main six of eight failed in the plain runner. Corrections, none of which relaxes a layout assertion:

- `shell-live`: the docked Lobby has no tab by design. The suite now confirms that, uses Help for the tab switch and close steps, and leaves the docked Lobby out of its one-room and all-closed counts.
- `showdex-dock-live`: the calculator must line up with the log column within 1px. The chat column leaves the log at a fractional offset, and exact rounding failed by one pixel (683 against 684).
- `desktop`: wait for the launcher's own navigation (a battle auto-switch) to settle before loading the next page. A load started mid-navigation was aborted (`ERR_ABORTED` on `play.html`).
- `practice-desktop`: the practice battle view now spans the chat column (`ChatDock.extend`), so its expected bounds include the column. The merge had updated the calculator checks but not this one.
- `home-appearance-desktop`: commit 9ed93d0 deliberately tightens Classic Home's row gap to 10px on windows shorter than 820px, but the test still expected 20px at 1024×640. It now expects 10px there.
- `teambuilder-live`, `app-appearance-live`: retry screenshots on Electron's intermittent `UnknownVizError`.

The remaining live failures are covered under Verification: five could not be judged on this host.

### F5 — P3, fixed: update and release links used the repository's old name

`electron-builder.yml` (`publish.repo`), `app/updates.js` (`RELEASES_URL`), `api/README.md` and a `gh api` example in `docs/design.md` named `influxtion/Pokemon-Showdown-Launcher-App`. The repository is now `influxtion/Pokemon-Showdown-Evolved`, and update checks and links worked only through GitHub's rename redirect. All now use the current name, and the local `origin` remote was updated too.

Installed copies (0.4.0 and earlier) still carry the old name in their bundled `app-update.yml`, so they reach the 1.0.0 update through the redirect. Builds made from this source embed the new name. The live Ubuntu host runs from `/opt/showdown-desktop` and is unaffected by the README's clone-path change. When the release is built, check that the generated `app-update.yml` names the new repository.

### F6 — Housekeeping

- Uncommitted work left on the deleted `fix/v1-full-app-audit` branch is kept as `stash@{0}`: the F3 fix, the harness fixes above, a partial container-query layout change and eight scratch `tests/_nodock-*.cjs` copies. F3 and the harness fixes were taken from it; the rest was not applied.
- `vendor/practice/pending-1795203733805/` is an ignored leftover from an interrupted November 20 practice build. It is not packaged and can be deleted.
- The Showdex battle tabs use `role="tab"`, but arrow keys don't move between them and there is no `aria-controls`. Both tabs are buttons that Tab and Enter reach. A minor accessibility gap, not a blocker.

## Verification and coverage

Logs and reproduction scripts are under ignored `out/final-audit-1.0.0/`. Final Electron runs used a test-only painted-window entry (`painted-entry.cjs`, as in earlier audits): opaque, shown test windows, with screenshot retries.

| Area | Result |
| --- | --- |
| Source baseline | The audit branch starts at fetched `origin/main` 3e15a22. Its upstream is unset, so it cannot push to main by accident. |
| Syntax and unit/API tests | Syntax passed. **329 passed, 0 failed, 0 skipped**, with the staged practice server enabled (`unit-final.log`). |
| Electron desktop | **All 16 suites passed** with the chat starting folded (`desktop-fold2/`). Before that change, 14 of 16 passed, failing on Stats at 1024 (F2) and the outdated Home gap check (F4). |
| Practice | The real loopback Foul Play battle passed, with and without Showdex and again after the fold change: moves, switch, server-confirmed Tera, view retention, sizes and themes, Stop, Forfeit, rematch, crash and disconnect cleanup. With Showdex, the calculator showed live damage ranges (for example 86–101.4%). |
| Live guest suites | `startup-live` and `shell-live` passed. `replay-review-live` failed on F2 with the chat open; it was not rerun after the fold change. The other five are inconclusive on this host (see below). No login, search, challenge or chat message was sent; all used disposable guest profiles. |
| npm dependency advisories | Root (including build tools), API and staged practice server (production): zero reported. |
| Dependency currency | Electron 45.5.0, electron-updater 6.8.11 and electron-builder 26.18.0 are the latest releases. ws 8.23.0 has a newer patch, 8.23.1, with no advisory. |
| Hosted bot service | `/healthz` and `/v1/info` returned 200 over trusted TLS. All four bot cards were available, with 0 of 8 sessions active. Read-only probes only. |
| Secrets | Private-key and token patterns: no matches in tracked files or in the commits since `7ae7991`. |
| Code review | Chat dock IPC (`chat:dock`, `client:show`), console-message parsing (main frame and Showdown URL only for the client, main frame only for practice), bounds validation, settings validation, the Showdex tabs, the Stats & training card, Linux desktop registration and the Showdex build changes. No new privileged API reaches remote pages. |

**Inconclusive on this host:** `showdex-live`, `showdex-dock-live`, `teambuilder-live`, `app-appearance-live` and `profile-live`. During this audit the PC ran low on memory: RuntimeBroker grew past 22 GB of private memory and commit headroom fell to about 1–3 GB. Electron could not use the GPU even in a new process (`gpu_compositing: disabled_software`, `gl=none`). In that state the Showdown view kept a 320px viewport inside 1268px bounds, and even an explicit `setBounds` did not resize it. App code cannot cause that. The same failure occurred with this branch's changes reverted (identical to main), while `showdex-live` passed on main earlier the same afternoon. These five suites, and `replay-review-live`, need a rerun after a reboot. If the stuck viewport still reproduces on a healthy host, it should be treated as a P1 bug in moving the client from the chat column to the Showdown page.

## Remaining release acceptance

These are unchanged from the November 28 audit and are not new findings:

- **Exact release artifacts:** clean standard-user Windows installation, installed 0.4.0 → 1.0.0 upgrade with profile retention, uninstall/reinstall and signatures; native Linux AppImage launch, now including the new desktop-entry and icon registration; signed, notarized and stapled Mac artifacts on each advertised architecture.
- **Authenticated integration:** login persistence, signed-in teams, friends and preferences, and real own battles, challenges and messages. The chat dock also joins Lobby under the player's own name; that was not exercised signed in.
- **Owner facts:** a private privacy contact and request handling, and branding/artwork rights.
- **Deployment:** none of the fixes on this branch reach installed apps until an approved release.

Main integration, deployment and publication require separate owner approval.
