# Testing Kivo Git

Kivo Git has two runtime boundaries, so its tests use two different hosts.

## Webview browser tests

The browser suite runs the production `media/main.js` and `media/main.css` in a small VS Code message-bridge fixture. It does not require VS Code and never runs Git commands. It covers empty changelist drop affordance, incoming/outgoing counts, Fetch message delivery, selected-file commit payloads, adaptive sidebar sizing, history prefetch and retry, and Unpushed markers.

`scripts/webview-experience-regressions.mjs` always runs five task regressions, including when screenshot capture is disabled: middle-of-text edits and preserved selections in six search fields; clearing live filter controls without losing a draft or selected files; details and exact diff messages for the 221st commit outside an initial 80-commit snapshot; keyboard access to the body end, parents and last file in short History panes; and focus return after nested Stash views and branch comparisons. Screenshots are optional; these assertions are not.

The fixture mirrors the extension’s Webview content policy. The pagination regression loads 713 commits, clicks through the 400th row, and checks visible hashes, scroll height, reduced motion and the final reachable row. A growing counter alone cannot establish that the list works.

Push review checks cover destination and commit summaries, cancel/confirm/fetch replies, preserved drafts, focus containment, stale branch tips, and long destinations in narrow and short views. File previews cover lazy loading, cached reopening, retry, stale responses from other commits/reviews/repositories, filename priority, duplicate filenames in different directories, root files, renames, and diff messages. Host-side tests check one-use review IDs, exact commit membership, and isolation between repositories and surfaces. Git integration tests verify exact outgoing membership for diverged and selected branches, partial pushes, cleared marks after publishing, full hashes in previews, and revalidation of reviewed refs before a real push.

First-publication tests additionally cover local branches without upstreams, zero new commits, Commit and Push to an empty remote, publication without checkout, explicit remote selection, distinct fetch/push URLs, existing server branches without fetched objects, and deleted upstreams after Fetch. Real Git rejects changed publication destinations and a same-name branch created immediately before send. Browser checks cover Publish entries, connecting to an existing branch, cancellation, destination-loading replies and visible confirmation at 240px × 420px.

`scripts/history-selection-regressions.mjs` checks the pinned checkout during branch search and history navigation; Ctrl/Cmd-click, Shift ranges, keyboard selection across 220 virtual rows and right-button dragging; context-menu selection retention; exact preview membership/order, cancellation focus and one-use confirmation messages; stale checkout/repository replies; filter resets; and empty-commit Skip controls. These assertions run with or without screenshot capture.

`test/cherryPick.integration.test.ts` executes real Git in disposable repositories. It checks selected-only application across gaps, ancestry order, dirty and detached checkouts, invalid/overlarge/already-applied selections, changed reviewed heads, merge prevalidation, continuing after a conflict, aborting every commit in a batch and skipping an empty commit without dropping staged edits.

```sh
npm ci
npm install --no-save --package-lock=false playwright@1.62.1
npx playwright install chromium
npm run test:webview
```

## Extension Host tests

`npm run test:extension` launches VS Code 1.95.0 by default and checks extension activation, registered commands, the Commit/History entry points, and a real conflict opened in the native Merge Editor. Set `KIVO_VSCODE_VERSION=stable` to test the current stable release, or set it to a specific VS Code version. The executable override below takes precedence over the version selector.

CI runs the Extension Host smoke test on Linux (under Xvfb), Windows and macOS against both 1.95.0 and the current stable VS Code. A separate three-platform job runs the real-Git integration suites for status and commits, workflows, checkout/worktree recovery and cherry-pick. The complete unit and browser suites still run on Linux. Check the actual CI run before claiming support for a platform or version: configuring a matrix does not establish that it passed. These tests use disposable local repositories and do not validate hosted authentication, a system Trash implementation, Remote SSH/containers, every Git version, or all screen-reader and theme combinations.

To test against an installed VS Code instead of downloading the pinned version, set `KIVO_VSCODE_EXECUTABLE_PATH` to its executable before running the command. All Extension Host tests use a temporary, isolated profile.

Git fixtures disable automatic line-ending conversion locally. Filenames with brackets and spaces run on Windows too; literal asterisks and trailing spaces are tested only on POSIX, where those filenames are supported. Repository identity tests cover Windows path spelling and separate linked worktrees; message tests also verify stale responses and repository switches.

The object-format suite exercises SHA-1 and SHA-256 repositories, including four-character abbreviations, stash recovery and worktree races; SHA-256 cases are skipped only when the installed Git explicitly does not support that format. Diff tests distinguish new files from read failures, including blobs above the 8 MiB limit. Release gate and artifact integrity logic can be tested with `node --test scripts/release-gate.test.mjs scripts/release-integrity.test.mjs`.

The real-Git worktree tests cover existing-branch and new-branch creation, preserving source files and index, branch and path races, and partial success from a failed checkout hook. Removal tests exercise clean and blocked worktrees and revalidation of the reviewed checkout. Host tests cover the create/open and remove reviews, cancellation, repository changes and unsaved editors; browser tests check the History toolbar and the single-commit context action. Some hook and symlink cases are skipped on Windows where POSIX shell and symlink privileges are not guaranteed.

`npm run package` produces `kivo-git-<version>.vsix` and verifies its runtime assets and manifest directly as a ZIP file. No external unzip command is needed. `npm run test:vsix -- <path>` can verify a specific package.

Inline blame additionally has focused controller and cache tests for cursor debounce, cancellation, stale results, unsaved edits, non-repository workspaces, and the settings toggle. The Extension Host test verifies the toggle command against VS Code's real configuration API.

The VS Code Web extension host cannot run this extension as-is: Kivo Git uses Node APIs and starts local Git processes. The browser suite therefore tests the real webview front end, while the Extension Development Host suite tests VS Code integration.

## 0.4 workflows

`test/gitWorkflows.integration.test.ts` uses disposable real repositories for branch-tip comparisons, unique commits, remote refs, renames, stash previews (including untracked files), restored index state, checkout prevalidation and failure recovery, stash identity after reflog reordering, merge continuation/abort, linked-worktree rebase, and conflicts from externally started cherry-pick/revert.

Webview E2E covers primary-ref summaries and title space, branch comparison tabs and diff messages, stash save/preview/restore, stale responses, retry, repository changes, conflict controls in both surfaces, and bounded workflow dialogs with keyboard focus containment. The Extension Host suite creates a real Git conflict and verifies that the built-in Merge Editor opens.


## Checkout / worktree recovery (0.5.7)

`test/checkout.integration.test.ts` runs real Git repositories for occupied branches (including remote tracking), untouched staged/unstaged/untracked files on rejection, symmetric linked-worktree snapshots, occupation races after saving, exact stash recovery, checkout/create/detached hook failures, and ordinary switches. `test/operationRecovery.test.ts` checks retained host state, panel replay, invisible-view notifications, late preflight results, repository changes and revalidated worktree opening. `scripts/checkout-recovery-regressions.mjs` checks the production Webview's persistent cards, safe details, stale replies, explicit worktree actions, keyboard/narrow layouts and exact stash-detail routing.


`motion-regressions.mjs` verifies actual WAAPI entrances, stable no-op refreshes, interruption-safe error exits, keyboard availability, active-animation cancellation on reduced-motion changes, fast-operation suppression and actual branch updates. It runs inside the full Webview E2E suite. The preference-change scenario slows a real in-flight animation before yielding, so natural completion cannot masquerade as cancellation on a slow runner.


For 0.5.9, the motion browser regressions send independent snapshots and assert the actual visible text animation target for Changes, History and detached HEAD. They also exercise failure-dismissal broadcasts while users are typing, a newer error taking focus, and checkout loading notifications replaced by success or notice.
