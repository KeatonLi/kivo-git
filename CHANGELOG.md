# Changelog

## Unreleased

- Interleave merged branches by commit time in History, search, file history and Worktree Review. Show the same commit time in details, even after a rebase or cherry-pick.

- Add Switch Worktree and Previous Worktree commands, branch and path search, on-demand status, and direct worktree review.
- Single-click for History and double-click or press Alt+Enter to request checkout. For occupied branches, choose Open Existing Worktree, Checkout Anyway or Cancel in a native dialog.
- Revalidate the source and target after confirmation. Shared checkout bypasses only the other-worktree check and retains Git file protection.
- Bound background worktree checks and show when the current branch is shared with another directory.

- Choose Open in This Window or Open in New Window for a branch checked out in another worktree. The menu shows its location and can copy the verified path.
- Show progress, timeouts and stale worktree errors. Recheck the branch and directory before opening, and ignore repeat clicks while the request is pending.
- Prefer the folder opened in a single-folder window when Git detects several repositories. Keep an explicit repository selection.

- Show the local date and time to the minute in every History row. Hover over the time or open commit details to see seconds.

- Make History easier to trace with solid commit dots, open merge rings and rounded branch connections. Keep unrelated lines in place and tighten spacing only where many branches overlap.

- Fix History getting stuck on the same commits while the count grows. Virtual rows now reserve their full scroll space under the VS Code Webview content policy. The first new row briefly highlights when it replaces the loading button.

- Keep Changes and Message in two resizable panes. The list keeps its space when the working tree becomes clean. Double-click the divider to restore automatic sizing.
- Prefetch older commits as you approach the bottom of History, resume after Git operations, and keep the current row in view. Use the footer to retry if loading fails.

## 0.10.0 - 2026-12-13

- Align toolbar and menu icons with VS Code. Place incoming and outgoing counts beside their arrows, wrap status hints when needed and keep the full counts in tooltips.
- Group file, branch and commit actions. Open a context menu with Shift+F10 and use the displayed letter shortcuts. C copies a relative path, branch name or commit hash depending on the menu.
- Improve light, dark and high-contrast selection states, graph lane spacing and merge markers.

- Review individual hunks of a tracked text file and commit a subset while preserving other staged and working changes.
- Browse revision paths across renames, open historical files and compare two revisions. Inspect full-file blame with search, line navigation and links to History.

- Amend the current commit message or include selected whole files from Commit. Undo moves HEAD to its first parent and keeps staged and working changes.
- Review Soft, Mixed and Hard reset from History. Hard reset requires clean tracked files. Revert creates an inverse commit and supports mainline selection for merges.

- Keep hash searches on the requested commit when you add an author or path filter. Show File History follows renames and excludes similarly named files.
- Keep your reading position when loading older search results fails. Retry the same page on demand. Opening a branch history dismisses pending file searches.
- Drag the branch divider from either edge and reverse immediately at the width limit. Escape restores your previous width.
- Distinguish browsing a branch from switching to it. See blocking files, review the current checkout and retry a blocked switch. Repeated clicks open a single review, and Kivo rechecks the branch tips and file statuses before stashing or switching.

## 0.8.0 - 2026-12-08

- Compare any two commits in History without checking out either one. Swap sides, open native file diffs, and return to the same selection and scroll position.
- Browse Changed Files in one reusable VS Code Diff preview. Press Enter or double-click to keep a diff open.
- Keep History visible through fast scrolling and host updates. Browse longer histories with less data loaded per page, and retry failed pagination without losing the existing list.
- Wait for East Asian input composition to finish before searching, and keep your place when unrelated repository updates arrive.
- Keep the right-hand splitter under the pointer, even in short History panels.

## 0.7.3 - 2026-12-08

- Make the divider between commit details and changed files easier to grab, and keep it under the pointer without jumping when a drag starts.
- Enter the Commit file list with one Tab stop, identify files with both staged and unstaged edits, and keep the draft readable in short sidebars.
- Open Push review on a safe focus target, return to the control that opened it, and page through outgoing commits without changing the reviewed destination.
- In narrow History layouts, distinguish the checked-out branch from the ref being viewed. Remove individual filters without resetting search.
- Explain what blocks Stash restoration, preserve the preview on failure, and move deletion into Stash options with its existing confirmation.

## 0.7.2 - 2026-12-08

- Recheck the selected files before creating a reviewed commit; changes to the selected contents require another review without clearing the draft.
- Keep your place when opening native diffs from Commit or History, and move between History files with the keyboard.
- Fetch and reopen a rejected Push review for the same branch, remote, and target without automatically retrying the push.
- Refuse to switch branches or revisions when Git would overwrite a local ignored file.
- When a stash saves some changes but leaves other changes behind, show the remaining paths and open the exact saved stash without applying it.
- Open a different commit’s details at the top without resetting your reading position when the same commit refreshes.

## 0.7.1 - 2026-12-07

- Keep History rows visible when a saved scroll position is clamped or the repository refreshes during a fast scroll.
- Read only current file status when opening a resource diff, revealing a changed file, or checking rollback selections. These actions no longer load Git history, worktree inventory, or changelists to validate files.

## 0.7.0 - 2026-11-29

- Separate Pull and Update from Remote into a targeted fetch and an integration step. Report what failed, whether fetching completed, and the next safe action for missing upstreams, divergence, local files, conflicts, or remote access failures.
- Detect branches registered in another worktree before switching or advancing them. Open an available worktree in a new window, or go straight to its read-only Delivery review. Missing or prunable registrations are not removed automatically.
- Give the current branch a full row in Commit, show worktree review counts without crowding the branch, and keep the commit message and recent activity closer when the working tree is clean.
- Give branch names and search more room in History, and remove an exact duplicate subject from the displayed commit body without changing the original commit message.

## 0.6.5 - 2026-11-26

- Discover linked worktrees and changes to their HEAD from the Commit and History views, including worktrees created by external tools. Review pinned commits and native file diffs without checking out the branch, inspect uncommitted files separately, and explicitly mark the observed HEAD as reviewed.
- Keep commit subjects on one line in History and Worktree Review. Hover or focus a clipped subject for its full text, or select the commit to read it in the details. Author initials are generated locally without an avatar service.
- Page through the pinned commit range before marking it reviewed. Compare a worktree's delivery against an explicitly selected branch and open native file diffs from the pinned merge base to the reviewed HEAD without changing checkout.
- Improve History scanability with distinct merge rows, aligned dates, compact ref labels and branch folders, and a More menu for secondary actions. Original commit subjects remain available in previews, details, search, and copy.

## 0.6.3

- Read complete commit subjects in History. Long titles and metadata wrap rather than disappearing in narrow panels; the branch graph follows the height of each row without dropping merge edges.
- Use the compact top toolbar to locate HEAD and access worktrees, stashes and sync actions. Browse refs without checking them out; use Advanced filters for author, date and path.
- See local commit and push status separately in the Commit sidebar, including verified local saves, outgoing commits, diverged branches and missing upstreams.

## 0.6.1 - 2026-11-22

- Use a smaller Marketplace icon without changing the design, and verify its size inside the VSIX.
- Start from one Review Commit action. The refreshed review groups the repository, branch, message and file diffs, and keeps confirmation visible while content scrolls. Choose between committing locally and opening a separate push review. Reject confirmations from a different repository.
- Create a new branch in a separate worktree from the current branch or a selected History commit. Review the exact commit and destination, then open the worktree without switching the current checkout.
- Review and remove clean linked worktrees without deleting branches or forcing removal. Check the actual resulting state if Git reports a failure.

## 0.6.0

- Show a Worktrees entry in History even when only one worktree exists, with current, detached, locked and unavailable states.
- Create a worktree from an available local branch after reviewing its commit and destination. Revalidate the repository, branch and directory before Git runs.
- Check the actual registered worktree after Git errors; expose its path and an open action when creation partially succeeds. Never automatically delete the destination.
- Add real-Git race and recovery tests, host review tests and narrow History interaction coverage across the supported platform matrix.
- Use the official npm registry for the locked `yauzl` package so clean installs do not depend on a separate mirror.

## 0.5.10

- Support SHA-256 Git repositories and short object IDs in History, blame, checkout and stash recovery.
- Report Git diff read errors and the 8 MiB limit instead of showing failed reads as empty files; preserve empty comparisons for new files.
- Keep whole-file commit scope visible, including when the Staged filter is active.
- Add a previewable, locally generated diagnostic summary containing only version and host-platform information.
- Verify real Git and VS Code extension entry points across Linux, macOS and Windows in CI; publish only the current commit after CI succeeds, with immutable release assets.

## 0.5.9

- Animate the visible branch name, including detached HEAD, after a real checkout state change.
- Preserve keyboard focus when a previous error is dismissed while another control or a newer error has focus.
- Restore focus to an available control when operation notifications finish or are replaced, after busy state is cleared.
- Add browser regressions using independent snapshots and real message sequences for these cases.

## 0.5.8

- Add short, state-triggered entrances for branch pickers, menus, review dialogs and operation failures, while keeping ordinary refreshes and file lists still.
- Delay checkout waiting feedback by 120ms to avoid flashing on fast operations; keep the actual current branch until Git reports its new state.
- Fade dismissed errors and notifications out after immediately releasing their keyboard path. Cancel overlapping animations and preserve newer errors during interrupted exits.
- Respect reduced-motion preferences and hidden views, and give the actual branch title one restrained transition after checkout.
- Fix menu background fallbacks for themes or previews without an editor-widget surface variable. Add real-browser motion regressions and an animated preview.

## 0.5.7 - 2026-10-26

- Detect branches used by other worktrees before saving changes. Show their location and open registered worktrees in a new VS Code window.
- Keep operation failures visible across panel refresh/recreation, with Git details, an Output log, copy and relevant recovery actions. Notify when no Kivo panel is visible.
- Verify the actual branch and HEAD after checkout, branch creation and detached checkout, including post-checkout hook failures and exact saved-stash recovery.
- Keep late failures and operation feedback associated with their originating repository; revalidate selection before switching after an asynchronous review.
- Add isolated real-Git, host-routing and browser regressions for occupied worktrees, external races, partial success, narrow panels and stale replies.

## 0.5.6 - 2026-10-09

- Pin the actual checked-out branch above History's branch search, with HEAD and sync status. Searching or viewing another branch keeps the checkout visible without duplicating it in Local.
- Select History commits with Ctrl/Cmd-click, Shift-click, Shift-arrow keys or right-button dragging. Preserve the full selection when opening a context menu, refreshing or scrolling virtual rows.
- Add single and batch Cherry-pick to commit context menus and the selection bar. Review the target checkout and exact selected commits in parent-before-child order before applying.
- Apply only the reviewed commits through one Git sequencer operation; continue after resolving conflicts, abort the entire batch or skip an empty commit. Revalidate checkout, HEAD and clean working state before writing.
- Explain unsupported merge selections, detached checkouts, commits already in the target branch and batches above 200 commits. Clear hidden selections when navigating filters and restore focus when cancelling review.
- Add real-Git regressions for selected-only application, ordering, stale reviews, prevalidation, conflicts and empty commits, plus browser regressions for selection, context menus and the pinned checkout.

## 0.5.5 - 2026-10-08

- Allow Publish from the Commit toolbar and local-branch context menus before an upstream exists, including branches with no new commits and branches not currently checked out.
- Explain local branches without tracking and remote branches removed after Fetch; offer publication with a reviewed destination and establish tracking after a successful push.
- Let Commit and Push commit locally and then review first publication. Show progress while inspecting the destination and preserve drafts and selected files when cancelled.
- Choose a remote explicitly in repositories with several remotes; review existing same-name server branches, retain fast-forward checks, and reject changed commits, destinations or branches created during publication review.
- Add real Git and browser regressions for first publication, existing and deleted remote branches, cancellation, narrow layouts and concurrent remote creation.

## 0.5.4 - 2026-10-08

- Show five recent commits by default, including when upgrading from a saved three-item view; remove the redundant Show 3/Show 5 control.
- Give expanded recent-commit details more room while fitting their contents, keeping Commit actions visible in short sidebars and respecting manually resized dividers.
- Wrap expanded commit titles to two lines, space changed-file rows more comfortably, and use one scroll area for the list and its preview.
- Reveal the selected commit and its details when expanding lower rows by mouse or keyboard; retain cached details, loading/retry states and reduced-motion support.

## 0.5.3 - 2026-10-03

- Preserve the caret, text selection and live input controls while editing Commit, History and branch searches; stop moving each keystroke to the end.
- Synchronize edited input and select values with cleared filters without losing the commit draft or file selection.
- Keep commit details and exact file diffs available for complete-history search results outside the initial loaded page, including loading and retry states.
- Make all commit information reachable in short History panes with native scrolling, a shrinking metadata area and keyboard focus.
- Restore workflow focus to its actual Stash or branch entry after closing, including nested stash views, Escape and branch comparisons.
- Add five browser regression groups that reproduce the original failures and verify the repaired task flows.

## 0.5.2 - 2026-10-03

- Match History branch names, folders and changed files to the existing commit-title typography, using one shared font family, 13px size and 450 weight.
- Use the same list typography in Commit and the branch picker; enlarge parent-directory labels and reclaim file-row space for clearer sidebar review.
- Document 42 experience acceptance cases and the remaining interaction and layout issues found during review.

## 0.5.1 - 2026-10-03

- Keep one exact host/Webview repository identity on Windows, including short-path aliases. Restore Push review, Stashes, branch comparison and Merge Editor actions, and prevent duplicate repository badge counts.
- Clear stale Activity Bar badges when the working tree becomes clean, including after Stash save or conflict resolution.
- Finish workflow loading with an error response when a repository becomes unavailable or a request is rejected; preserve stale-request and repository-switch guards.
- Keep selected-file and hidden-selection counts readable in narrow sidebars, with separate actions to clear filters or remove hidden selections.
- Add an explicit, accessible Message expand/collapse toggle without losing the draft or hiding commit actions. Preserve the default space available for changed files.
- Guide empty workspaces to Open Folder or Clone Repository, and offer Initialize Repository for folders without Git. Keep technical errors in expandable details.
- Make Git integration fixtures portable on Windows and independent of global line-ending settings; retain POSIX-only filename coverage on supported platforms.
- Package and verify VSIX files on Windows without shell-specific version expansion or an external unzip command.
- Added Track and Stage to untracked files' Commit context menu, with a fresh Git status check before staging so the action cannot silently target a file whose state changed.

## 0.5.0 - 2026-10-02

- Give changed files the main sidebar space; show the current branch in the repository header and three recent commits by default, with a compact option to show five.
- Resize only the commit message editor, defaulting to 64px. Allow full collapse without shrinking commit actions; keep drafts, selection and per-repository sizes. Migrate old whole-form sizes to the new default.
- Make message dragging respond immediately after reaching either boundary, preserve fractional pointer movement, support cancellation, keyboard adjustment and double-click reset. Constrain large editors to the available file-review budget.
- Preserve file and History reading anchors when changes or new commits arrive above the visible rows. Retain native scrolling and fixed-height pagination feedback.
- Distinguish initial repository loading, no repository, clean working tree, filtered-empty results and failures. Add a clear-filter action and keep errors available until dismissed.
- Unify compact spacing, theme tokens, focus and restrained panel motion; respect reduced-motion preferences. Keep existing branch comparison, stash, conflict and review workflows.
- Document the complete experience checklist and release criteria in docs/0.5-experience.md.

## 0.4.3 - 2026-10-01

- Keep the Pull strategy menu anchored to its toolbar button and inside narrow sidebars, including after resizing.
- Make the Commit Message area compact by default, with a clearer drag handle, correct relative dragging, keyboard resizing and saved layout. Reset heights from the previous faulty resize behavior on upgrade.
- Add subtle theme-aware backgrounds to the Local and Remote branch groups.
- Preserve live History scroll positions while virtual rows change or older commits load; keep pagination feedback at a constant height and avoid stale next-frame scroll restoration.

## 0.4.2 - 2026-09-30

- Keep History commit titles readable as its pane narrows or dividers move: compact dates and progressively hide secondary columns, retaining full timestamps and metadata in hover text and details.
- Show the current branch in the Commit toolbar where space permits, and reserve changed-file space when conflict controls are visible.
- Capture Commit, History, Push, branch comparison, Stashes and conflict layouts alongside passing browser interaction tests for visual review before release.

## 0.4.1 - 2026-09-30

- Initialize the Webview event binder before registering workflow and conflict actions, preserving file selection, drag-and-drop and toolbar interactions on first render.
- Check for startup runtime errors before exercising Webview interactions.

## 0.4.0 - 2026-09-30

- Give History commit titles priority over branch labels: show one readable primary ref and summarize the rest, with full names on hover and in commit details.
- Compare another local or remote branch with the current branch without checkout, inspect each side's unique commits, and open immutable branch-tip file diffs.
- Save, preview, restore and explicitly delete Git stashes. Include untracked files, preserve staged state, keep saved copies after restore, and offer Stash and Switch for unfinished work.
- Detect merge, rebase, cherry-pick, revert and stash-restore conflicts; open VS Code's native Merge Editor, stage resolved files, and continue or confirm abort with operation-state revalidation.
- Add real-Git workflow tests, browser interaction and narrow-view coverage, and a native Merge Editor smoke test in VS Code's Extension Host.

## 0.3.15 - 2026-09-30

- Keep operation notifications compact at the bottom right, with a dismiss button and a single message instead of stacked full-width bars.
- Show Push progress and results only in the initiating tool window while preserving shared busy state in Commit and History.
- Use polite success announcements, longer-lived scrollable errors, and pause dismissal while hovering or focusing a notification.

## 0.3.14 - 2026-09-30

- Prioritize filenames in recent-commit previews, with muted short directory labels and complete paths on hover; retain Git change colors and rename information.
- Expand outgoing commits inside Push review to load their changed files, reuse cached details, retry failed reads, and open exact committed diffs without closing the review.
- Scope file inspection to the active review and full commit hashes; ignore late responses after changing commits, repositories, or reviews.

## 0.3.13 - 2026-09-30

- Highlight commits not yet pushed to their tracking branch with a subtle green row, green node, and Unpushed badge in History and Recent commits; refresh the exact commit membership after tracking refs move.
- Replace the native Push warning dialog with a themed in-extension review showing repository, source and destination branches, outgoing commits, and changed-file count.
- Keep actions visible in narrow and short views, support Escape and keyboard focus containment, and route behind or rejected branches to Fetch and Review.
- Keep reviewed refs on the extension host with one-use confirmation IDs, revalidate before pushing, and dismiss stale reviews after repository or branch changes.

## 0.3.12 - 2026-09-30

- Show the current branch's latest five commits independently of History filters; click a commit to preview its changed files, then open a file diff or full History.
- Group recent commits by absolute date and show compact times with seconds, keeping the full timestamp on hover.
- Remove redundant counts for a single changelist or file group; retain counts when they distinguish multiple lists or tracked/untracked groups.
- Cache recent commit files, support retry, and ignore late responses after selecting another commit or repository.

## 0.3.11 - 2026-09-30

- Show the selected repository in a compact header above Commit actions, with the full path on hover and a clickable picker in multi-repository workspaces.
- Truncate long repository names without squeezing toolbar controls and update the header when the selected repository changes.

## 0.3.10 - 2026-09-30

- Remove repeated file-status labels from the changes list; keep Git state in filename colors, hover details, and screen-reader descriptions, including when selected.
- Use normal theme foregrounds for Commit toolbar icons and the same clear accent for Branches and History.
- Fit Recent commits to its contents, move timestamps below full-width subjects, and add a persistent collapse control; retain manual resizing with a reset to automatic height.

## 0.3.9 - 2026-09-29

- Add Rollback for selected files in the Commit view and file context menu, with a native confirmation listing affected paths.
- Restore selected tracked changes to HEAD, move new files to Trash, and recheck file state before changing anything; keep unrelated staged work intact.

## 0.3.8 - 2026-09-29

- Preload the selected repository's local Git snapshot and file icon theme after extension activation, keeping the snapshot current while views are hidden.
- Show the cached snapshot as soon as a view opens, then check the remote asynchronously so Fetch does not hold up the first render.

## 0.3.7 - 2026-09-29

- Group tracked changes above untracked files within each changelist, and color file names and status by added, modified, deleted, renamed, or untracked state using VS Code theme colors.
- Keep only Recent commits in the lower Commit area; move Git identity, upstream setup, and detached-HEAD branch creation into the toolbar menu.

## 0.3.6 - 2026-09-29

- Replace unclear Working and Untracked file badges with Modified, New file, or the specific change type; explain Git tracking and staging in the tooltip.

## 0.3.5 - 2026-09-29

- Show the active repository name before Commit in the left view title, updating when the selected repository changes.
- Refresh branch status when VS Code Git updates repository state, and check the selected repository immediately after switching.
- Check remote refs on manual Refresh and every minute by default while Kivo Git is visible.

## 0.3.4 - 2026-09-29

- Search the full repository history by commit text or hash, author, date, path, and ref while retaining automatic pagination.
- Show per-repository and aggregate working-tree counts clearly in multi-repository workspaces, and avoid redundant status scans.
- Explain remote checks and failures in the Commit view and offer a direct action to configure a branch's upstream.
- Show absolute timestamps in History, commit details, and recent commits; preserve whitespace in committed file paths.
- Load the next History page only at the bottom of the scrollable list, with a compact pagination hint.
- Display numeric incoming and outgoing commit counts beside local branches, including non-current branches.

## 0.3.3 - 2026-09-28

- Show the total number of uncommitted files on the Kivo Git Activity Bar icon, updating on file changes and while the view is hidden; clear the badge for a clean workspace.
- Keep full History timestamps legible at narrow widths by wrapping the date and time.

## 0.3.2 - 2026-09-28

- Show incoming and outgoing markers beside each local branch with a configured remote upstream when the refs differ.
- Add an Update action to tracked non-current local branches in History; fetch only the selected upstream and fast-forward only that branch without switching HEAD or changing the working tree. Diverged branches remain untouched.
- Align the Commit branch picker typography with History and highlight the branch toolbar button.
- Automatically load older History while scrolling, show local timestamps to the second, and strengthen the graph lanes and selected commits.
- Add Update and Push to tracked local branch menus, including other local branches without switching checkout; review the destination and outgoing commits before pushing.
- Label History's action rail, remove the duplicate clear control and change summary, and show five recent commits in a compact timeline with working tree and remote counts.
- Discover repositories through VS Code's Git integration so nested repositories appear in the switcher and file actions use the matching repository.

## 0.3.1 - 2026-09-28

- Kept Pull available on tracking branches even when no incoming commits are cached; Push still requires outgoing commits.
- Made the branch picker compact, placed the current branch first, and collapsed remote branches until expanded or searched.
- Added a visible Commit toolbar button that opens Kivo Git History in the bottom Panel.

## 0.3.0 - 2026-09-28

- Corrected the Marketplace category to `SCM Providers` so the release can be uploaded.
- Renamed the Marketplace extension ID to `KeatonLi.kivo-git` because `idea-git` was already taken.
- Added optional current-line inline blame with delayed, bounded Git lookups, short-lived caching, unsaved-edit safety, hover details, and a Command Palette toggle.
- Preserved ID-keyed controls when opening file search so the file tree cannot inherit splitter drag handlers during DOM reuse.
- Made checkbox decorations ignore pointer events so mouse selection reaches the actual input reliably.
- Gave file review and the commit form 65% of the initial sidebar height while preserving user-resized layouts, and removed obsolete branch-flight animation bookkeeping.
- Restricted file movement animation to actual changelist transfers, removed repeat row/detail entrance effects and counter bounce, and stopped active animations when motion is reduced or the view is hidden.
- Improved keyboard focus, selected-row text contrast, high-contrast selection borders, narrow summary wrapping, and long notification text; reduced-motion mode now disables animations rather than accelerating them.
- Unified filtered selection, list checkboxes, and keyboard ranges; added an inline selected-file count, hidden-selection guard, and whole-file commit explanation for staged changes.
- Preserved unrelated staged work and restored newly staged files after commit failures; validated current selections, treated Git pathspecs literally, and committed both sides of selected staged renames.
- Protected changelist data with schema validation, atomic writes, and cross-window locking; preserved assignments across tracked renames and recognized all unmerged Git states.
- Serialized Git identity updates with other Git operations and added regression coverage for selection, persistence, failed hooks, literal paths, and recent messages.
- Displayed the effective Git commit identity in Repository status and added a guided repository-local name and email setup action when it is missing, so commit authorship is clear before committing.
- Added a Recent Messages action beside Commit that lists the current branch's last 20 commits and reuses the full selected message; replacing an existing draft requires confirmation, and edits made while choosing are preserved.
- Previewed the focused changed file while navigating the Commit list with Arrow keys, Home, or End, so keyboard review follows the selected row without leaving the list.
- Added Staged and Working tree choices to Commit file filtering, so partial staging and untracked edits can be found directly; existing saved type filters are preserved.
- Added Show Line Blame to the editor context menu to identify the current line's author, commit time, message, and hash, with quick actions to copy the hash or open file history.
- Explained detached HEAD in Repository status and the History title, showed its commit hash, and added a Create branch action that starts from that exact commit so new work stays easy to find.
- Added separate staged and unstaged diff actions for files changed in both the index and working tree, so commit review can distinguish HEAD → Index from Index → Working Tree without altering either state.
- Updated History typography to use the native macOS system font where available, with a Segoe UI Variable fallback on Windows, and increased commit-row text for easier reading.
- Added Ctrl+A / ⌘A on a focused Commit file row to select every changed file while keeping keyboard focus on the current row.
- Added an expandable Commit file search, opened with Ctrl+F / ⌘F or the toolbar, that filters by path and Git status and remembers its query per repository.
- Added a type filter beside Commit file search for modified, added, deleted, renamed, untracked, and conflicted files; the active filter is saved per repository.
- Made History hash searches load older commit pages automatically until a matching commit is found or the repository history ends.
- Showed index and working-tree status separately on changed-file rows (for example, `M·`, `·M`, and `MM`) with accessible explanations.
- Added the `M` keyboard action on a focused Commit file to move that file, or the current multi-selection, to another changelist.

## 0.3.0-beta.25 - 2026-09-24

- Added a restrained Repository Status summary beneath Changelists, using real working-tree and upstream counts to explain whether the branch is in sync, ahead, behind, or diverged.
- Showed the tracked branch and last remote check state, with a direct fetch action and clear missing-upstream or fetch-error messages.
- Kept the displayed remote-check timestamp tied to fetches, so push and pull do not claim a new fetch happened.

## 0.3.0-beta.24 - 2026-09-24

- Removed the extra space between branch icons and names in the History branch tree.
- Displayed the current branch's behind and ahead counts beside a remote check action in History; counts update after fetching and show an explicit state without an upstream.

## 0.3.0-beta.23 - 2026-09-24

- Fixed History getting stuck loading when switching between refs with identical commit windows.
- Showed changed files for merge commits by comparing against the first parent.
- Kept the selected History ref in sync after renaming or deleting that branch.

## 0.3.0-beta.22 - 2026-09-24

- Loaded History from the selected branch or tag directly, including tips beyond the recent all-ref window; retained clear partial-result messaging when searching older history.
- Kept commit details aligned with active filters and restored selected commit details when reopening History.
- Cached parsed Git history until HEAD, refs, or the requested window changes so working-tree refreshes avoid repeating Git log.
- Improved History filter spacing, commit row legibility, empty states, and the load-more action; included detached HEAD commits in the all-ref view.

## 0.3.0-beta.21 - 2026-09-23

- Fixed Show History from the Commit branch popup to open and filter the History panel, including tags and newly opened History views.
- Kept Local, Remote, and tag searches incremental even when many branches match, and avoided rendering the closed branch popup on every update.
- Reset incompatible History filters during file and branch navigation, restored keyboard focus after the final batch, and removed repeated Graph row entrance animation.

## 0.3.0-beta.20 - 2026-09-23

- Added complete File, Branch, and Commit context menus with keyboard access and native Explorer/history actions.
- Added draggable, persisted Commit pane sizing plus lazy Branch groups/search and consistent Graph loading/selection feedback.
- Refined the compact UI with shared spacing, row states, lighter surfaces, and fewer borders and radii.

## 0.3.0-beta.19 - 2026-09-23

- Added a compact Kivo Git submenu to Explorer files for opening a working-tree diff, filtering History to a file, revealing it in Commit, and moving it to another changelist.
- Added commit-row context actions in History for copying the full hash, creating a branch or lightweight tag at that commit, and confirmed detached-HEAD checkout, with mouse and keyboard access.
- Removed the disabled Amend placeholder from the Commit footer so every visible control now performs a real action.

## 0.3.0-beta.18 - 2026-09-23

- Isolated Commit and History view state per repository, including filters, drafts, selections, expansion, Graph position, and resizable pane dimensions; switching projects no longer carries stale filters into the next repository.
- Made Commit and Commit and Push react immediately to file selection, commit-message content, and running operations, with clear disabled-state explanations.
- Restored focus to the invoking file or branch after dismissing a context menu with Escape.
- Removed the retired spectral CSS layer so the compact host-theme UI now has one predictable restrained style path instead of competing overrides.

## 0.3.0-beta.17 - 2026-09-23

- Made changed-file actions reliably accessible through document-level right-click capture, including composed event paths across Webview refreshes.
- Added a compact, hover-revealed file action button that opens the same menu for mouse, trackpad, and keyboard users.
- Simplified the Commit and History visual layer to flat VS Code theme surfaces with quieter selection, focus, resize, and hover feedback; removed decorative gradients, glow, and lateral hover motion.

## 0.3.0-beta.16 - 2026-09-23

- Expanded the IDEA-style History branch menu with checkout, branch creation, merge into current, local rename, safe local/confirmed remote delete, copy name, and history filtering.
- Made every History pane boundary adjustable: branch tree/history, history/commit details, and Changed Files/commit information now support pointer dragging, keyboard resizing, double-click reset, Escape cancellation, responsive orientation, and persisted sizes.
- Added Git integration coverage for merge, rename, safe deletion, and protection of unmerged local branches.

## 0.3.0-beta.15 - 2026-09-21

- Fixed History branch and changed-file context menus by routing right-clicks through a stable webview root listener, so refreshes and lazy-loaded Graph rows no longer fall back to the native Cut/Copy/Paste menu.
- Kept the existing IDEA-style branch action flow: create and check out a new local branch from the exact selected branch, remote ref, or tag.

## 0.3.0-beta.14 - 2026-09-20

- Reworked Kivo Git History for large and highly branched repositories: history now loads in incremental pages as the user reaches the end of the list, without the former 800-commit ceiling.
- Virtualized History rows so the Webview only renders the visible commit window plus a small buffer, while retaining full scroll position, mouse selection, and Arrow/Home/End keyboard navigation.
- Made the Graph width react to the actual visible history window and available Panel width. Dense topology compresses safely instead of allowing an off-screen branch fan-out to consume the Commit column.
- Added pure layout regression coverage for dense 48-lane topology and a 1,000-commit virtual window, plus VSIX verification of the new runtime asset.

## 0.3.0-beta.13 - 2026-09-20

- Added the Kivo visual layer without changing the IDEA-style layout: restrained cyan-violet accents, clearer sync direction badges, focused branch and commit states, file status signals, tactile toolbar/commit controls, and Kivo Graph/Changes marks at the two surface entrances.
- Preserved the compact density and reduced-motion behavior while adding state-driven hover, focus, selected-row, and detail feedback.

## 0.3.0-beta.12 - 2026-09-20

- Added a real branch context menu to Kivo Git History. Right-click any local branch, remote ref, or tag to create and check out a new branch from that exact ref, check out an existing branch, or focus its history.
- Added Git ref validation and integration coverage proving a new branch starts at the selected branch commit instead of the current HEAD.

## 0.3.0-beta.11 - 2026-09-20

- Renamed the bottom Panel container to **Kivo Git History**, with the active branch retained as context instead of replacing the product name.
- Added an IDEA-style draggable divider between the History branch tree and commit graph. It has a subtle host-theme hover/focus treatment, keyboard resizing, double-click reset, Escape cancellation, responsive collapse behavior, and saved width.
- Changed files in the left Commit tool now resolve against the user's active VS Code file icon theme. Filename, parent-qualified filename, compound extension, parent-qualified extension, language, light, and high-contrast associations follow VS Code's documented precedence; image and font themes are both supported with a safe native fallback.
- Added association-precedence tests plus browser-fixture checks for drag, keyboard resize, reset, and History layout.

## 0.3.0-beta.10 - 2026-09-20

- Added a visible native **Show Log** action beside Refresh in the left **Commit** view title. It directly focuses the separate bottom **Log** panel, so the Commit-to-History transition follows the requested IDEA-style mental model.

## 0.3.0-beta.9 - 2026-09-20

- Rebuilt the left Activity Bar surface as an IDEA-style **Commit** tool window: compact operation strip, single blue **Changes** row, flat dense file list, and an anchored Amend/message/Commit/Commit-and-Push base.
- Rebuilt the bottom Panel surface as **Log: &lt;branch&gt;** with a narrow action rail, searchable local/remote/tag tree, compact filter strip, **Author → Graph → Commit → Date** rows, and a nested Changed Files tree above commit details.
- Changed the contributed View names from `Changes`/`History` to `Commit`/`Log`, and update the real VS Code Log title with the active branch.
- Added a real **Commit and Push…** operation: the commit completes and clears the draft first; a later push failure remains visible without pretending that the commit failed.
- Fixed a root incremental-rendering defect that stripped `#app` after the first snapshot and collapsed the full-height Log tool window.
- Added Git integration coverage for commit-then-push, surface/manifest/layout contracts, a visual Webview fixture, and browser-fixture interaction checks.

## 0.3.0-beta.8 - 2026-09-19

- Corrected the Git window architecture to match the requested IDEA mental model: **Changes** is a real left Activity Bar view, while **History** is a real bottom Panel view.
- Retired the single bottom-panel `Local Changes | Log` tab switcher. Graph, branches, filters, and commit details now render only in bottom History; files, changelists, diffs, and Commit render only in left Changes.
- Made the two views share one repository snapshot, sync state, and operation feedback while retaining independent UI context.
- Added view-routing, manifest, webview-composition, real-Git integration, VSIX structural, and Extension Development Host command-smoke checks. CI and the release workflow now run the Extension Host check before publishing a release.

## 0.3.0-beta.7 - 2026-09-19

- Locked the next iteration to a Rebased/IntelliJ IDEA parity contract before adding Kivo-specific polish.
- Tightened the bottom Git Tool Window header, peer tabs, compact Log filters, branch/ref navigator, and right-side Changed Files/details layout.
- Added path-aware history filtering and tag refs, and disabled Kivo-only Graph/list/counter motion in parity mode.
- Added a reproducible parity QA report that stays blocked until the VSIX is verified in a real VS Code Extension Host.

## 0.3.0-beta.6 - 2026-09-19

- Realigned the bottom Kivo Git surface with the familiar Git Tool Window hierarchy: `Local Changes` and `Log` are peer tabs, while the graph is only the first column inside Log.
- Added `Kivo Git: Show Log`, which focuses the bottom Panel and opens Log directly instead of creating a separate Graph destination.
- Rebuilt Log into a three-region workspace: branch navigator, commit graph/table, and selected-commit details; narrow Panels collapse gracefully.
- Made branch filtering follow reachable commit history rather than matching only the commit carrying the branch label.

## 0.3.0-beta.5 - 2026-09-19

- Moved Kivo Git from the left Activity Bar to VS Code’s bottom Panel, so Changes and Log have the width of a real Git tool window.
- Rebuilt Graph as a compact Log table: fixed graph lanes, commit, author, and date columns; inline refs; denser rows; and faster selection feedback.
- Replaced the extension and Panel artwork with Kivo’s K-topology mark, including a dedicated Marketplace PNG icon.

## 0.3.0-beta.4 - 2026-09-19

- Added loading-state motion and keyboard navigation for Graph filters, history loading, and Pull strategy menus.

## 0.3.0-beta.3 - 2026-09-19

- Added incremental Graph history loading with branch, author, time-window, and text filters.
- Added explicit Pull strategies: fast-forward only, Rebase, and Merge, with safer intent feedback.
- Added a first Kivo icon layer for Graph, Changes, and synchronization surfaces.

## 0.3.0-beta.2 - 2026-09-19

- Improved Graph hand feel with roving focus, Arrow/Home/End navigation, lazy detail requests, retryable detail errors, and stable scroll context.
- Added lane-aware Graph colors and clearer sync disabled/loading feedback.
- Renamed the GitHub repository to `KeatonLi/kivo-git` and aligned release artifacts with the Kivo Git brand.

## 0.3.0-beta.1 - 2026-09-19

- Formalized the Kivo Git brand and Graph history milestone in the release artifacts.

## 0.2.0-beta.3 - 2026-09-19

- Renamed the product to Kivo Git while preserving the internal extension and command IDs for upgrade compatibility.
- Added a real multi-lane Git Graph with branch, remote, tag, and HEAD refs, merge topology, commit search, commit details, and file-level history diffs.

## 0.2.0-beta.2 - 2026-09-19

- Reworked the repository header, changelists, popovers, and feedback states with a cohesive theme-aware visual system and VS Code Codicons.
- Added quiet background auto-fetch with a configurable interval and non-interactive timeout.
- Added explicit upstream, incoming commit, outgoing commit, last-sync, and remote-error states.
- Added real-repository coverage proving fetch refreshes diverged ahead and behind counts.

## 0.2.0-beta.1 - 2026-09-19

- Added event-driven repository refresh with unchanged-snapshot suppression.
- Added stale-read protection around Git write operations.
- Preserved Webview controls across updates to keep focus, cursor, selection, and scroll state stable.
- Added FLIP motion for files moving between changelists and smooth branch/changelist transitions.
- Added active changelists with create, rename, delete, whole-list selection, and persisted automatic assignment.
- Added keyboard branch navigation, accessible file selection, and Webview syntax validation.
- Added single-click diff preview, roving file keyboard navigation, Space toggle, and Shift range selection.
- Added optimistic changelist drag-and-drop with a native-feeling drag avatar and immediate FLIP feedback.
- Added inline operation feedback and reliable focus restoration for changelist menus.
- Added a guarded release command and version-driven GitHub workflow that publishes the tag, VSIX, and checksum.

## 0.1.0

- Initial Kivo Git MVP (the internal compatibility identifiers remain `ideaGit.*`).
- Added repository status, local changelists, selective commit, native diff, branch checkout, sync actions, and recent history.
- Added a theme-aware motion system with reduced-motion support.
