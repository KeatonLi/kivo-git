# Kivo Git

**English** · [简体中文](README.zh-CN.md)

> A tactile, graph-first Git workbench for Visual Studio Code.

[![CI](https://github.com/KeatonLi/kivo-git/actions/workflows/ci.yml/badge.svg)](https://github.com/KeatonLi/kivo-git/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/KeatonLi/kivo-git?include_prereleases&label=latest%20release)](https://github.com/KeatonLi/kivo-git/releases)
[![License: MIT](https://img.shields.io/github/license/KeatonLi/kivo-git)](LICENSE)

Kivo Git keeps a familiar two-surface workflow in VS Code: **Commit** stays in the Activity Bar for changes, while **Kivo Git History** stays in the bottom Panel for branches, Graph, commits, and file history. The goal is simple: make everyday Git work easier to scan, easier to operate, and more satisfying to use.

## Why Kivo Git

- **A stable mental model** — changes and changelists on the left; branch-aware history in the bottom Panel.
- **Clear sync state** — fetch, pull, and push feedback includes explicit incoming and outgoing commit counts.
- **Native VS Code integration** — diffs, file icons, themes, keyboard navigation, and the local `git` executable stay part of the workflow.
- **A focused visual language** — Kivo’s restrained cyan–violet accent system adds hierarchy and feedback without moving familiar Git controls.

## Features

0.6.0 adds a Worktrees overview and reviewed creation from an available local branch. [See the animated preview and motion rules](docs/interaction-motion.md).

Checkout failures now retain their reason, Git details and recovery actions. Branches occupied by another worktree can open that directory directly; known blockers are checked before saving a stash. See [checkout and worktree recovery](docs/checkout-reliability.md).

### Switch between worktrees

Click a branch for History. Double-click or press Alt+Enter to check it out. If another directory owns the branch, choose **Open Existing Worktree**, **Checkout Anyway**, or **Cancel**. Checkout Anyway shares one branch reference between both directories. Avoid concurrent writes. Use **Open in New Window** to keep an active terminal or agent in its own window.

Use **Switch** to search by branch or path, review changes, or open a registered folder. Use the back arrow for the previous worktree. The commands are **Kivo Git: Switch Worktree…** and **Kivo Git: Previous Worktree**. Set `ideaGit.worktreeOpenMode` to `newWindow` to keep the current window by default. History interleaves branches by commit time, newest first. Rows show local time to the minute. Children stay above their parents even when clocks disagree. [Switching guide in Chinese](docs/WORKTREE_SWITCHING.md).

Open **Manage** in History to inspect and open registered directories, create one from an unused local branch, or choose **New Branch Worktree from Current…**. To start elsewhere, right-click a single commit in History and choose **New Branch in Worktree…**. Review the exact branch, commit and new directory before confirming. New-branch creation opens the new worktree in a separate VS Code window without switching the current checkout. If Git reports an error after registration, Kivo shows the actual state instead of trying to roll back automatically.

**Remove Worktree…** checks that the selected linked worktree is clean, including untracked and ignored files, before showing the directory, checkout and commit for review. Removal deletes the working directory, not its branch. Kivo does not offer forced removal; close any other window using that directory and save all edits first.

### Commit workspace

- Real repository status powered by the native Git CLI
- IDE-style named changelists with drag-and-drop assignment
- Selective commits without forcing a staged/unstaged workflow
- A two-pane sidebar keeps the file list above the commit message, even when the working tree is clean. Drag the divider to resize or double-click to restore automatic sizing.
- History highlights unpushed commits. Push review shows the destination and outgoing commits.
- Expand Push review commits to inspect colored filenames and short directories, then open committed diffs while keeping the review available
- Local and remote branch popup with checkout
- Branch context actions to create and checkout a new branch from any local branch, remote ref, or tag
- Native VS Code diff preview on single-click and a pinned editor on double-click
- Arrow-key file navigation, Space toggle, and Shift range selection
- Changed-file icons resolved from the active VS Code file icon theme, including compound extensions
- Tracking and staging details on hover, with less-used toolbar actions in a named menu
- One **Review Commit…** action showing the repository, branch, selected files, and a diff shortcut for each. Choose **Commit Locally** or **Commit & Review Push…**; the second choice saves the commit locally first and sends nothing until the separate push review is confirmed.

Commit operates on whole selected files, including their working-tree edits; the Staged filter does not turn it into an index-only commit. Unrelated staged files are preserved. Selection counts appear beside the commit form. Filtering never silently drops an existing selection: hidden selections must be reviewed by clearing the filter, or removed with **Remove hidden**, before committing. List checkboxes select matching files, while keyboard select-all and range selection use the expanded, visible rows.

The **Message** heading expands or collapses the editor while retaining the draft and commit actions. Selected and hidden file counts remain readable in narrow sidebars. Without a repository, Commit offers **Open Folder**, **Clone Repository**, or **Initialize Repository** for the current folder.

Changelist data is stored in the worktree's Git directory under `ideagit/changelists.json`. Writes are atomic and serialized across windows, and tracked renames retain their list assignment. Invalid data is reported without overwriting it. Locks left by a terminated local Kivo Git process are recovered automatically. If an older or unreadable `changelists.json.lock` persists, close all Kivo Git windows and verify no operation is still running before removing that lock file; keep the JSON file.

### History workspace

- A dense, multi-lane Git Log with a branch/tag tree, author, Graph, commit, and date columns
- Kivo Git History lives in the bottom Panel; Graph is its first column, not a separate sidebar
- Selected-commit details with file-level history diffs
- History loads older commits as you approach the bottom. If loading fails, use Retry without losing your place. Filter by branch, author, time window or text.
- **Show File History** matches a single file and follows renames detected by Git. Edit the path filter to search by partial path again.
- A draggable branch-tree / history divider with keyboard resizing and saved per-view width
- Keyboard-first navigation with roving focus, instant selection, and lazy detail loading
- Current checkout pinned above the branch search, even while filtering or viewing another branch
- Multiple commit selection with Ctrl/Cmd-click, Shift-click, Shift-arrow keys or right-button dragging
- A remembered focus mode that expands the commit graph; Blame navigation restores the detail pane automatically

### Context menu shortcuts

Right-click a file, branch or commit, or focus the row and press **Shift+F10**. With its menu open, **C** copies the relative path, branch name or commit hash. In the file menu, **D** opens the diff, **H** opens file history and **B** opens blame. Move with the arrow keys, use Home or End to jump, or press Escape to return. Letter shortcuts only apply while the menu has focus.

### Edit or reverse commits

Use the Commit overflow menu to amend HEAD with a draft and selected whole files, or undo to the first parent while keeping the index and working files. For message-only changes, right-click HEAD in History. Undo needs a parent commit.

Right-click a commit in History to reset or revert. Soft keeps staging and working files. Mixed requires an empty staging area. Hard requires clean tracked files and checks for obstructing untracked and ignored paths. Revert creates an inverse commit and asks which parent to keep for merges. Coordinate with collaborators before rewriting shared history.

### File inspection and partial commits

Right-click a file in the Explorer, editor or Commit view.

- **File History & Diff** follows renames on HEAD in batches of 80. Open a revision, compare it with the working tree or use Compare from to compare two revisions.
- **Blame Entire File** shows 250 lines per page. Search by author, hash, summary or code, jump to a line or click a hash to reveal it in History. Local edits are marked Local.
- **Commit Selected Hunks** commits checked diff blocks in one modified tracked UTF-8 text file. Save edits first. If the file has staged changes, only staged hunks appear. Otherwise the review uses the working tree. Other edits stay in place. Use whole-file commits for additions, deletions, renames, mode changes and binaries.

### Inline blame

Kivo Git shows a quiet author, relative time, and commit summary after the current line in saved files. It waits until the cursor settles before asking Git, reuses recent results, and hides the annotation while the file has unsaved edits. Hover for the full commit details and a direct **Open commit in History** link, or use **Kivo Git: Show Line Blame** from the editor context menu for its actions.

Inline blame is on by default. Run **Kivo Git: Toggle Inline Blame** from the Command Palette, or change `ideaGit.inlineBlame.enabled` in Settings, to turn it off or back on.

### Branch comparison, stashes and conflicts

- Select commits in History, right-click and choose **Cherry-pick…**. Review the actual target checkout and selected commits before confirming; only selected commits are applied in parent-before-child order. Commit or stash unfinished work first. Batches support up to 200 ordinary commits; merge commits require choosing a mainline parent and are currently unavailable.
- After a Cherry-pick conflict, resolve and stage the files, then **Continue** the remaining batch. **Abort** returns to the start of the whole batch. An empty commit offers **Skip empty commit** when there are no staged changes.
- Right-click another local or remote branch and choose **Compare with Current**. File diffs compare the two branch tips; the two commit tabs show commits unique to each side (up to 80 per side). Opening a diff retains the comparison. No checkout is needed.
- Open **Stashes** from History's action rail or Commit's **More actions** menu. Save staged/unstaged work and untracked files, preview saved files, and restore their original staged state into a clean working tree. Restoration keeps the saved copy; deletion is a separate confirmed action. Ignored files are left in place.
- Switching branches with unfinished work offers **Stash and Switch** or **Switch with Changes**. A failed switch keeps the saved stash available for recovery.
- An in-progress merge, rebase, cherry-pick or revert appears in Commit and History with unresolved files, **Open Merge Editor**, **Mark resolved**, **Continue** and confirmed **Abort** actions. Continuing requires all conflicts to be staged. Conflicts from stash restoration can be resolved here too; their saved copy stays available.

The Merge Editor requires VS Code's built-in Git extension. Use it to edit and save the resolution, then mark the file resolved if it is still listed. Mark resolved stages the complete file. Ordinary commits are unavailable while a Git operation is in progress; use its Continue action.

### Sync and safety

- Ahead/behind state with fetch, pull, and push actions
- Quiet background auto-fetch with explicit incoming and outgoing commit counts
- Explicit pull strategies: fast-forward only, Rebase, and Merge
- A push review showing destination, outgoing commits, and changed-file count; rejection offers Fetch and Review without force-pushing
- Clear loading, retry, disabled, and error feedback for remote sync and history
- Theme-aware motion with reduced-motion accessibility

## Install

Install **Kivo Git** from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=KeatonLi.kivo-git), or run:

```bash
code --install-extension KeatonLi.kivo-git
```

Alternatively, download the `.vsix` asset from the [latest GitHub Release](https://github.com/KeatonLi/kivo-git/releases), then install it from VS Code’s Extensions view (`⋯` → **Install from VSIX…**) or with:

```bash
code --install-extension kivo-git-<version>.vsix
```

Kivo Git is an early release. Report problems through [GitHub Issues](https://github.com/KeatonLi/kivo-git/issues).

For support, run **Kivo Git: Review Diagnostic Summary** from the Command Palette. You can preview and copy the extension, VS Code and Git versions and extension-host platform and architecture. The summary excludes repository contents, paths, remotes and logs, and is never uploaded by Kivo Git.

## Run locally

```bash
npm install
npm run compile
```

Open this folder in VS Code and press `F5` to launch the Extension Development Host. Open a Git repository there, then select **Kivo Git** in the left Activity Bar to open **Commit**. Open VS Code’s bottom Panel (`View → Appearance → Panel`, or `Ctrl/Cmd+J`) and select **Kivo Git History** to inspect history and Graph.

Use **Kivo Git: Show Changes** or **Kivo Git: Show History** from the Command Palette to focus the respective surface. Graph is a column inside bottom History, never a sidebar or separate page.

Kivo Git checks remote refs in the background every minute while its view is visible. Manual Refresh also checks the remote, and changes from VS Code Git refresh the branch display promptly. Configure `ideaGit.autoFetch` or `ideaGit.autoFetchInterval` when a repository needs a different network policy.

The extension prepares the selected repository's local status and history after activation, and keeps this snapshot current when its views are hidden. Opening Commit or History shows the prepared snapshot immediately; remote checks continue in the background.

In Commit, select files and use **Rollback…** to review exactly what will be discarded. Tracked edits return to `HEAD` (including staged edits); new files move to the system Trash. Unselected files and the commit message are left alone.

Run the complete local verification suite with:

```bash
npm run check
npm test
npm run package
```

## Release a test build

From a clean `main` branch, run:

```bash
npm run release -- <version>
```

The release tool verifies the repository and version, promotes the Unreleased changelog, runs all checks and tests, packages the VSIX, and pushes a version commit. After CI succeeds for that exact main-branch commit, GitHub Actions creates the matching tag and publishes the VSIX plus SHA-256 checksum to GitHub Releases. Pre-release semantic versions are published as GitHub pre-releases.

Release versions are immutable: a complete existing release is checked and left unchanged. If its tag or assets are incomplete or inconsistent, investigate the failure and publish a new version rather than replacing a published package.

The release workflow checks that the tested commit is still the tip of `main` before building and again before creating its tag. If `main` advances, the older run does not publish; wait for CI on the newer commit. These checks are not an atomic branch lock, so maintainers should avoid pushing during a release and use protected branch rules for coordinated releases.

## Design principles

Kivo Git borrows the best IDE workflow ideas without copying another product’s pixels. Its K-topology mark combines the initial “K” with a commit graph: recognisable at small sizes, quiet in the Panel, and distinct in extension listings. Git operations use the local `git` executable, so GitHub, GitLab, Gitee, Bitbucket, and internal remotes work without Kivo Git storing credentials.

See [docs/DESIGN.md](docs/DESIGN.md) for the product model and roadmap. The executable system backlog, release phases, and definition of done are tracked in [docs/TODO.md](docs/TODO.md).

## Project status

Kivo Git is an early open-source MVP. The layout and core workflow are stable enough for hands-on testing, while interaction polish and broader Git parity are still evolving.

## License

MIT
