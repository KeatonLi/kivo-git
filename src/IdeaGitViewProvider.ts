import { mapLimited } from './mapLimited';
import { pickWorktree, preferredWindow, rememberSwitch, switchTargets, treeLabel, type OpenMode } from './WorktreeSwitcher';
import { readWorktreeReviewInventory, verifySwitchTarget, type WorktreeReviewEntry, type WorktreeReviewInventory } from './git/WorktreeReviewGit';
import { openFilePanel, type FileMode } from './FilePanel';
import type { HistoryRequest, ResetMode } from './git/HistoryActions';
import * as vscode from 'vscode';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { operationFailure, type OperationFailure, type RecoveryAction } from './operationFeedback';
import { CheckoutError, sameWorktreePath } from './git/checkout';
import { SyncError } from './git/syncRecovery';
import { FileIconThemeResolver, type WebviewFileIcon } from './FileIconThemeResolver';
import { GitClient } from './git/GitClient';
import type { CherryPickPreview, CommitDetails, PullStrategy, RepositorySnapshot, WorkflowFile, WorktreeSummary } from './git/types';
import { SnapshotCoordinator } from './SnapshotCoordinator';
import { PushReviewSession, type PendingPushReview } from './PushReviewSession';
import { HistoryDiffQueue } from './HistoryDiffQueue';
import { WorktreeReviewController, type WorktreeReviewMessage } from './WorktreeReviewController';
import { isMessageAllowedOnSurface, KivoViewTypes, type KivoSurface, surfaceForViewType } from './viewLayout';

type WebviewMessage = WorktreeReviewMessage
  | { type: 'inspectFile'; root: string; path: string; mode: FileMode; draft?: string }
  | ({ type: 'historyAction' } & HistoryRequest)
  | { type: 'operationRecovery'; root: string; id: number; action: RecoveryAction | 'dismiss' }
  | { type: 'openWorktree'; root: string; branch: string; mode?: OpenMode; expectedPath?: string; requestId?: number }
  | { type: 'switchWorktree'; root: string; previous?: boolean }
  | { type: 'chooseWorktree'; root: string }
  | { type: 'createWorktree'; root: string; startPoint: string }
  | { type: 'workflowRequest'; root: string; requestId: number; kind: 'compare' | 'compareCommits' | 'stashes' | 'stashDetails' | 'cherryPick'; branch?: string; remote?: boolean; hash?: string; hashes?: string[] }
  | { type: 'cherryPick'; root: string; requestId: number }
  | { type: 'closeWorkflow'; requestId: number }
  | { type: 'openWorkflowDiff'; root: string; requestId: number; path: string }
  | { type: 'stashCreate'; root: string; message: string }
  | { type: 'stashApply' | 'stashDrop'; root: string; hash: string }
  | { type: 'openConflict' | 'resolveConflict'; root: string; path: string }
  | { type: 'continueOperation' | 'abortOperation' | 'skipOperation'; root: string; token: string }
  | { type: 'ready'; historyRef?: string; root?: string }
  | { type: 'refresh' | 'fetch' | 'push' | 'showLog' | 'showChanges' | 'openSettings' }
  | { type: 'openFolder' | 'cloneRepository' | 'initializeRepository' }
  | { type: 'loadMoreCommits'; root: string; ref: string; requestId: number }
  | { type: 'setHistoryRef'; branch: string; root?: string }
  | { type: 'searchHistory'; requestId: number; filters: { query?: string; author?: string; age?: string; path?: string; followFile?: boolean; ref?: string }; limit: number }
  | { type: 'pull'; root: string; branch: string; strategy: PullStrategy }
  | { type: 'respondPushReview'; id: number; root: string; choice: 'push' | 'cancel' | 'fetch' }
  | { type: 'pushReviewPage'; id: number; root: string; offset: number }
  | { type: 'pushCommitDetails'; id: number; root: string; hash: string; requestId: number }
  | { type: 'openPushCommitDiff'; id: number; root: string; hash: string; path: string }
  | { type: 'commitDetails'; hash: string }
  | { type: 'recentCommitDetails'; hash: string; root: string; requestId: number }
  | { type: 'openRecentCommitDiff'; hash: string; root: string; path: string; originalPath?: string; kind?: string }
  | { type: 'showRecentCommit'; hash: string }
  | { type: 'openDiff'; path: string; originalPath?: string; kind?: string; preview?: boolean }
  | { type: 'openStagedDiff' | 'openUnstagedDiff'; path: string }
  | { type: 'openFile'; path: string }
  | { type: 'trackFile'; path: string }
  | { type: 'copyPath'; path: string }
  | { type: 'moveFileToChangelist'; path: string }
  | { type: 'moveSelectedFilesToChangelist'; paths: string[] }
  | { type: 'rollbackFiles'; paths: string[] }
  | { type: 'showFileHistory'; path: string }
  | { type: 'showBranchHistory'; branch: string }
  | { type: 'revealInExplorer'; path: string }
  | { type: 'openCommitDiff'; root: string; hash: string; path: string; preview: boolean }
  | { type: 'cancelHistoryDiff' }
  | { type: 'captureCommitReview'; root: string; branch: string; head?: string; requestId: number; paths: string[] }
  | { type: 'commit' | 'commitAndPush'; root: string; branch: string; head?: string; message: string; paths: string[]; review: string }
  | { type: 'reuseCommitMessage'; draft: string }
  | { type: 'configureGitIdentity' }
  | { type: 'configureUpstream'; root?: string; branch?: string }
  | { type: 'chooseRepository' }
  | { type: 'checkout'; root: string; expectedPath?: string; branch: string; remote: boolean }
  | { type: 'createBranch'; root: string; startPoint: string }
  | { type: 'mergeBranch'; branch: string }
  | { type: 'updateBranch'; root: string; branch: string }
  | { type: 'pushBranch'; branch: string }
  | { type: 'renameBranch'; branch: string }
  | { type: 'deleteBranch'; branch: string; remote: boolean }
  | { type: 'copyBranchName'; branch: string }
  | { type: 'createTag'; hash: string }
  | { type: 'checkoutRevision'; root: string; hash: string }
  | { type: 'copyCommitHash'; hash: string }
  | { type: 'copyCommitSubject'; hash: string }
  | { type: 'createChangelist' }
  | { type: 'renameChangelist'; id: string; name: string }
  | { type: 'deleteChangelist'; id: string; name: string }
  | { type: 'setActiveChangelist'; id: string }
  | { type: 'moveFiles'; paths: string[]; listId: string };
type OperationKind = 'commit' | 'checkout' | 'branch' | 'tag' | 'changelist' | 'move' | 'track' | 'rollback' | 'fetch' | 'pull' | 'push' | 'identity' | 'stash' | 'conflict' | 'cherry-pick';
type CommitPushContext = { root: string; branch: string; head?: string; destination?: string };
type WebviewRepositorySnapshot = RepositorySnapshot & { historyRef: string; failure?: OperationFailure; fileIcons: Record<string, WebviewFileIcon>; repositoryCount: number; allRepositoryChanges: number };
const HISTORY_PAGE_SIZE = 80;

export class IdeaGitViewProvider implements vscode.WebviewViewProvider, vscode.TextDocumentContentProvider, vscode.Disposable {
  static readonly changesViewType = KivoViewTypes.changes;
  static readonly historyViewType = KivoViewTypes.history;
  static readonly revisionScheme = 'ideagit';
  static readonly productName = 'Kivo Git';
  private readonly views = new Map<KivoSurface, vscode.WebviewView>();
  private readonly readyViews = new Set<KivoSurface>();
  private client?: GitClient;
  private selectedWorkspaceRoot?: string;
  private repositories: vscode.WorkspaceFolder[] = [];
  private repositoriesLoading?: Promise<void>;
  private readonly gitStateListeners = new Map<string, vscode.Disposable>();
  private badgeCount = 0;
  private badgeCounts = new Map<string, number>();
  private badgeRefreshPromise?: Promise<void>;
  private badgeRefreshQueued = false;
  private badgeRefreshTimer?: NodeJS.Timeout;
  private readonly badgePollTimer: NodeJS.Timeout;
  private refreshTimer?: NodeJS.Timeout;
  private autoFetchTimer?: NodeJS.Timeout;
  private autoFetchPromise?: Promise<void>;
  private debounceTimer?: NodeJS.Timeout;
  private watcher?: vscode.FileSystemWatcher;
  private watchedRoot?: string;
  private operationId = 0;
  private readonly operationFailures = new Map<string, OperationFailure>();
  private operationOutput?: vscode.OutputChannel;
  private operationRunning = false;
  private openingWorktree?: symbol;
  private pickingWorktree = false;
  private checkoutReview?: { root: string; branch: string };
  private readonly pushReview = new PushReviewSession();
  private readonly worktreeReview: WorktreeReviewController;
  private readonly workflowSessions = new Map<KivoSurface, { root: string; id: number; files: WorkflowFile[]; cherryPick?: CherryPickPreview }>();
  private pushPreviewRequestId = 0;
  private readonly pendingPushPages = new WeakSet<PendingPushReview>();
  private lastFetchAttemptAt = 0;
  private lastFetchedAt?: number;
  private syncError?: string;
  private syncGeneration = 0;
  private commitLimit = HISTORY_PAGE_SIZE;
  private historyRef?: string;
  private readonly historyDiffs = new HistoryDiffQueue();
  private historyDiffDetails?: { root: string; hash: string; details: Promise<CommitDetails> };
  private historyPage?: { root: string; ref: string; requestId: number; previousLimit: number };
  private lastSnapshot?: RepositorySnapshot;
  private pendingHistoryPathFilter?: string;
  private pendingHistoryBranchFilter?: string;
  private pendingHistoryCommitHash?: string;
  private pendingChangesReveal?: string;
  private readonly fileIconTheme = new FileIconThemeResolver();
  private fileIconThemeRefresh?: Promise<void>;
  private readonly coordinator = new SnapshotCoordinator(
    () => this.getClient().then((client) => client.snapshot(this.commitLimit, this.historyRef)),
    async (snapshot) => {
      this.historyPage = undefined;
      this.lastSnapshot = snapshot;
      this.updateViewTitles(snapshot);
      await this.postSnapshotToReadyViews(snapshot);
      this.refreshWorktreeReview();
      await this.deliverPendingNavigation('history');
      if (this.hasVisibleView() && vscode.workspace.getConfiguration('ideaGit').get<boolean>('autoFetch', true)) void this.autoFetchIfDue();
    },
    (error) => { void this.reportSnapshotError(error); }
  );
  private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange = this.emitter.event;
  private readonly repositoryEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeRepository = this.repositoryEmitter.event;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.worktreeReview = new WorktreeReviewController(
      context.globalState,
      () => this.selectedWorkspace()?.uri.fsPath,
      () => this.hasVisibleView() && vscode.window.state.focused,
      (surface, message) => surface === undefined ? this.postToReadyViews(message) : this.readyViews.has(surface)
        ? Promise.resolve(this.views.get(surface)?.webview.postMessage(message)) : Promise.resolve(false),
      () => this.showLog(),
      (client, hash, file, original, kind, details) => this.openCommitDiff(client, hash, file, original, kind, details, true),
      (root, file) => this.openWorkflowFileDiff(root, file)
    );
    this.context.subscriptions.push(
      vscode.window.onDidChangeWindowState(state => {
        if (!state.focused) this.worktreeReview.stopListening();
        else this.refreshWorktreeReview();
      }),
      vscode.workspace.onDidSaveTextDocument(() => { this.scheduleRefresh(40); this.scheduleBadgeRefresh(); }),
      vscode.workspace.onDidCreateFiles(() => { this.scheduleRefresh(); this.scheduleBadgeRefresh(); }),
      vscode.workspace.onDidDeleteFiles(() => { this.scheduleRefresh(); this.scheduleBadgeRefresh(); }),
      vscode.workspace.onDidRenameFiles(() => { this.scheduleRefresh(); this.scheduleBadgeRefresh(); }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('ideaGit')) this.configurePolling();
        if (event.affectsConfiguration('workbench.iconTheme')) void this.refreshFileIconTheme();
      }),
      vscode.window.onDidChangeActiveColorTheme(() => void this.refreshFileIconTheme()),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void this.discoverRepositories();
        this.resetRepository();
        void this.postToReadyViews({ type: 'repositoryLoading' });
        this.configurePolling();
        void this.preloadSnapshot();
        this.scheduleBadgeRefresh();
      })
    );
    this.badgePollTimer = setInterval(() => void this.refreshBadge(), 30000);
    void this.refreshBadge();
    void this.preloadSnapshot();
    void this.refreshFileIconTheme();
  }

  async resolveWebviewView(view: vscode.WebviewView): Promise<void> {
    await Promise.all([this.discoverRepositories(), this.refreshFileIconTheme()]);
    const surface = surfaceForViewType(view.viewType);
    if (!surface) throw new Error(`Unsupported Kivo Git view type: ${view.viewType}`);
    this.views.set(surface, view);
    view.title = surface === 'changes' ? 'Commit' : 'History';
    if (surface === 'changes') this.updateBadge();
    this.readyViews.delete(surface);
    this.configureWebviewResources(view);
    view.webview.html = this.html(view.webview, surface);
    view.webview.onDidReceiveMessage((message: WebviewMessage) => void this.handle(surface, message));
    view.onDidChangeVisibility(() => this.configurePolling());
    view.onDidDispose(() => {
      if (this.views.get(surface) === view) {
        this.views.delete(surface);
        this.readyViews.delete(surface);
        this.workflowSessions.delete(surface);
        if (surface === 'history') {
          this.worktreeReview.closeReview();
          this.historyDiffs.clear();
          this.historyDiffDetails = undefined;
        }
        if (this.pushReview.current?.surface === surface) this.pushReview.clear();
      }
      this.configurePolling();
    });
    this.configurePolling();
  }

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    await this.discoverRepositories();
    const parameters = new URLSearchParams(uri.query);
    if (parameters.get('empty') === '1') return '';
    const root = parameters.get('repo');
    const workspace = root
      ? this.availableRepositories().find((folder) => folder.uri.fsPath === root)
      : this.selectedWorkspace();
    if (!workspace) throw new Error('The repository for this diff is no longer available. Reopen it and try again.');
    const client = workspace.uri.fsPath === this.selectedWorkspace()?.uri.fsPath
      ? await this.getClient()
      : new GitClient(workspace.uri.fsPath);
    if (parameters.get('index') === '1') return client.showIndexFile(uri.path.replace(/^\//, ''));
    const revision = parameters.get('commit');
    return revision
      ? client.showFileAtRevision(revision, uri.path.replace(/^\//, ''))
      : client.showHeadFile(uri.path.replace(/^\//, ''));
  }

  async refresh(silent = false): Promise<void> {
    if (!silent) await this.autoFetchIfDue(true);
    this.coordinator.request();
    if (!silent && !this.availableRepositories().length) void vscode.window.showInformationMessage(`${IdeaGitViewProvider.productName}: Open a Git repository to start.`);
  }

  private async preloadSnapshot(): Promise<void> {
    await this.discoverRepositories();
    if (this.availableRepositories().length) this.coordinator.request();
  }

  async showChanges(): Promise<void> {
    await vscode.commands.executeCommand(`${IdeaGitViewProvider.changesViewType}.focus`);
  }

  async showLog(): Promise<void> {
    await vscode.commands.executeCommand(`${IdeaGitViewProvider.historyViewType}.focus`);
  }

  async openResourceDiff(uri?: vscode.Uri): Promise<void> {
    try {
      const filePath = await this.workspaceRelativePath(uri);
      const client = await this.getClient();
      const changes = await client.workingTreeChanges();
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
      const change = changes.find((candidate) => candidate.path === filePath);
      if (!change) {
        void vscode.window.showInformationMessage(`${IdeaGitViewProvider.productName}: ${filePath} has no working tree changes.`);
        return;
      }
      await this.openDiff(change.path, change.originalPath, change.kind, false, change.indexStatus);
    } catch (error) {
      void vscode.window.showErrorMessage(`${IdeaGitViewProvider.productName}: ${this.errorText(error)}`);
    }
  }

  async showFileHistory(uri?: vscode.Uri): Promise<void> {
    try {
      const filePath = await this.workspaceRelativePath(uri);
      this.historyPage = undefined;
      this.historyRef = undefined;
      this.pendingHistoryBranchFilter = undefined;
      this.pendingHistoryPathFilter = filePath;
      await this.showLog();
      await this.deliverPendingNavigation('history');
    } catch (error) {
      void vscode.window.showErrorMessage(`${IdeaGitViewProvider.productName}: ${this.errorText(error)}`);
    }
  }

  async showCommitInHistory(hash: string, uri?: vscode.Uri): Promise<void> {
    try {
      if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(hash)) throw new Error('The Blame commit hash is invalid.');
      if (uri) await this.workspaceRelativePath(uri);
      this.historyPage = undefined;
      this.historyRef = undefined;
      this.commitLimit = HISTORY_PAGE_SIZE;
      this.lastSnapshot = undefined;
      this.coordinator.reset();
      this.pendingHistoryBranchFilter = undefined;
      this.pendingHistoryPathFilter = undefined;
      this.pendingHistoryCommitHash = hash;
      await this.showLog();
      await this.refresh(true);
      await this.deliverPendingNavigation('history');
    } catch (error) {
      void vscode.window.showErrorMessage(`${IdeaGitViewProvider.productName}: ${this.errorText(error)}`);
    }
  }

  async showResourceInChanges(uri?: vscode.Uri): Promise<void> {
    try {
      const filePath = await this.workspaceRelativePath(uri);
      const client = await this.getClient();
      const changes = await client.workingTreeChanges();
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
      if (!changes.some((change) => change.path === filePath)) {
        void vscode.window.showInformationMessage(`${IdeaGitViewProvider.productName}: ${filePath} has no working tree changes.`);
        return;
      }
      this.pendingChangesReveal = filePath;
      await this.showChanges();
      await this.deliverPendingNavigation('changes');
    } catch (error) {
      void vscode.window.showErrorMessage(`${IdeaGitViewProvider.productName}: ${this.errorText(error)}`);
    }
  }

  async moveResourceToChangelist(uri?: vscode.Uri): Promise<void> {
    try {
      const filePath = await this.workspaceRelativePath(uri);
      await this.moveFileToChangelist(await this.getClient(), filePath);
    } catch (error) {
      void vscode.window.showErrorMessage(`${IdeaGitViewProvider.productName}: ${this.errorText(error)}`);
    }
  }

  async inspectFile(mode: FileMode, uri?: vscode.Uri) {
    try {
      const file = await this.workspaceRelativePath(uri);
      this.openInspection(await this.getClient(), file, mode);
    } catch (e) {
      void vscode.window.showErrorMessage(this.errorText(e));
    }
  }

  private openInspection(client: GitClient, file: string, mode: FileMode, draft = '') {
    const root = client.workspaceRoot;
    const check = (saved: boolean) => {
      if (this.selectedWorkspace()?.uri.fsPath !== root) throw new Error('Repository changed. Reopen the file review.');
      if (saved) this.requireSavedCommitFiles(root, [file]);
    };
    check(false);
    const uri = this.workspaceFileUri(file);
    openFilePanel(this.context.extensionUri, client, file, uri, mode, draft, {
      check,
      revision: (name, query) => this.revisionUri(name, query),
      show: hash => this.showCommitInHistory(hash, uri),
      commit: run => this.operation('branch', 'Committing hunks…', run, 'Selected hunks committed locally')
    });
  }

  private async workspaceRelativePath(uri?: vscode.Uri): Promise<string> {
    await this.discoverRepositories();
    const resource = uri ?? vscode.window.activeTextEditor?.document.uri;
    if (!resource || resource.scheme !== 'file') throw new Error('Choose a file in the current workspace.');
    const resolved = path.resolve(resource.fsPath);
    const workspace = this.availableRepositories()
      .filter((candidate) => resolved.startsWith(`${path.resolve(candidate.uri.fsPath)}${path.sep}`))
      .sort((left, right) => right.uri.fsPath.length - left.uri.fsPath.length)[0];
    if (!workspace) throw new Error('The selected file is outside the open workspaces.');
    this.selectWorkspace(workspace);
    const root = path.resolve(workspace.uri.fsPath);
    if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) throw new Error('The selected file is outside the current workspace.');
    return path.relative(root, resolved).split(path.sep).join('/');
  }

  private async deliverPendingNavigation(surface: KivoSurface): Promise<void> {
    if (!this.readyViews.has(surface) || !this.lastSnapshot) return;
    if (surface === 'history' && this.pendingHistoryPathFilter) {
      const filePath = this.pendingHistoryPathFilter;
      this.pendingHistoryPathFilter = undefined;
      await this.postToView(surface, { type: 'applyPathFilter', path: filePath });
    }
    if (surface === 'history' && this.pendingHistoryBranchFilter !== undefined) {
      const branch = this.pendingHistoryBranchFilter;
      this.pendingHistoryBranchFilter = undefined;
      await this.postToView(surface, { type: 'applyBranchFilter', branch });
    }
    if (surface === 'history' && this.pendingHistoryCommitHash) {
      const hash = this.pendingHistoryCommitHash;
      this.pendingHistoryCommitHash = undefined;
      await this.postToView(surface, { type: 'revealCommit', hash });
    }
    if (surface === 'changes' && this.pendingChangesReveal) {
      const filePath = this.pendingChangesReveal;
      this.pendingChangesReveal = undefined;
      await this.postToView(surface, { type: 'revealFile', path: filePath });
    }
  }

  private async reportSnapshotError(error: unknown): Promise<void> {
    const page = this.historyPage;
    this.historyPage = undefined;
    if (page && page.root === this.selectedWorkspace()?.uri.fsPath && page.ref === (this.historyRef || '')) {
      this.commitLimit = page.previousLimit;
      await this.postToView('history', { type: 'historyPageError', root: page.root, ref: page.ref,
        requestId: page.requestId, message: this.errorText(error) });
      return;
    }
    await this.showEmpty(error);
  }

  private async showEmpty(error: unknown): Promise<void> {
    this.client = undefined;
    this.lastSnapshot = undefined;
    this.coordinator.reset();
    const workspace = this.selectedWorkspace();
    const message = this.errorText(error);
    const reason = !workspace || /not a git repository/i.test(message) ? 'no-repository' : 'error';
    await this.postToReadyViews({ type: 'empty', message, reason,
      canInitialize: reason === 'no-repository' && workspace?.uri.scheme === 'file', workspaceName: workspace?.name });
  }

  private refreshWorktreeReview(): void {
    const root = this.lastSnapshot?.root;
    if (root && this.hasVisibleView() && vscode.window.state.focused) void this.worktreeReview.refresh(root);
  }

  private hasVisibleView(): boolean {
    return [...this.views.values()].some((view) => view.visible);
  }

  private async postToReadyViews(message: Record<string, unknown>): Promise<void> {
    await Promise.all([...this.readyViews].map(async (surface) => {
      const view = this.views.get(surface);
      if (view) await view.webview.postMessage(message);
    }));
  }

  private async postToView(surface: KivoSurface, message: Record<string, unknown>): Promise<void> {
    if (!this.readyViews.has(surface)) return;
    await this.views.get(surface)?.webview.postMessage(message);
  }

  private async postSnapshotToReadyViews(snapshot: RepositorySnapshot): Promise<void> {
    this.badgeCounts.set(snapshot.root, snapshot.changes.length);
    this.badgeCount = [...this.badgeCounts.values()].reduce((total, count) => total + count, 0);
    this.updateBadge();
    await Promise.all([...this.readyViews].map((surface) => this.postSnapshotToView(surface, snapshot)));
  }

  private updateBadge(): void {
    const view = this.views.get('changes');
    // A zero badge replaces the old activity; some VS Code versions do not clear
    // the previous activity when a WebviewView badge is set to undefined.
    if (view) view.badge = {
      value: this.badgeCount,
      tooltip: this.badgeCount ? `${this.badgeCount} uncommitted ${this.badgeCount === 1 ? 'file' : 'files'} across all Git repositories. The Commit view shows the selected repository.` : ''
    };
  }

  private scheduleBadgeRefresh(): void {
    if (this.badgeRefreshTimer) clearTimeout(this.badgeRefreshTimer);
    this.badgeRefreshTimer = setTimeout(() => {
      this.badgeRefreshTimer = undefined;
      void this.refreshBadge();
    }, 180);
  }

  private async refreshBadge(): Promise<void> {
    if (this.badgeRefreshPromise) {
      this.badgeRefreshQueued = true;
      return this.badgeRefreshPromise;
    }
    const task = (async () => {
      await this.discoverRepositories();
      const roots = [...new Set(this.availableRepositories().map((repository) => repository.uri.fsPath))];
      if (!roots.length) {
        this.badgeCount = 0;
        this.badgeCounts.clear();
        this.updateBadge();
        return;
      }
      const counts = await mapLimited(roots, 3, root => new GitClient(root).changedFilesCount().catch(() => undefined));
      // Keep the last complete count if a repository is temporarily unavailable.
      if (counts.some(count => count === undefined)) return;
      const previousCount = this.badgeCount;
      this.badgeCounts = new Map(roots.map((root, index) => [root, counts[index] ?? 0]));
      this.badgeCount = [...this.badgeCounts.values()].reduce((total, count) => total + count, 0);
      this.updateBadge();
      if (this.lastSnapshot && this.badgeCount !== previousCount) {
        await Promise.all([...this.readyViews].map((surface) => this.postSnapshotToView(surface, this.lastSnapshot!)));
      }
    })();
    this.badgeRefreshPromise = task;
    try {
      await task;
    } finally {
      this.badgeRefreshPromise = undefined;
      if (this.badgeRefreshQueued) {
        this.badgeRefreshQueued = false;
        this.scheduleBadgeRefresh();
      }
    }
  }

  private async postSnapshotToView(surface: KivoSurface, snapshot: RepositorySnapshot): Promise<void> {
    if (!this.readyViews.has(surface)) return;
    const view = this.views.get(surface);
    if (!view) return;
    const payload: WebviewRepositorySnapshot = {
      ...snapshot,
      historyRef: this.historyRef ?? '',
      failure: this.operationFailures?.get(snapshot.root),
      repositoryCount: this.availableRepositories().length,
      allRepositoryChanges: this.badgeCount,
      fileIcons: surface === 'changes'
        ? this.fileIconTheme.iconsFor(view.webview, snapshot.changes.map((change) => change.path))
        : {}
    };
    await view.webview.postMessage({ type: 'snapshot', payload });
  }

  private async getClient(): Promise<GitClient> {
    await this.discoverRepositories();
    const workspace = this.selectedWorkspace();
    if (!workspace) throw new Error('Open a folder containing a Git repository.');
    if (!this.client || this.client.workspaceRoot !== workspace.uri.fsPath) {
      this.client = new GitClient(workspace.uri.fsPath);
      await this.client.initialize();
    }
    if (this.watchedRoot !== workspace.uri.fsPath) this.watch(workspace);
    return this.client;
  }

  private selectedWorkspace(): vscode.WorkspaceFolder | undefined {
    const repositories = this.availableRepositories();
    const chosen = repositories.find(folder => folder.uri.fsPath === this.selectedWorkspaceRoot);
    if (chosen || repositories.length < 2) return chosen ?? repositories[0];
    // The Git extension can report sibling worktrees before the folder the user opened.
    const folders = vscode.workspace.workspaceFolders;
    const root = folders?.length === 1 ? folders[0]?.uri.fsPath : undefined;
    return (root && repositories.find(folder => sameWorktreePath(folder.uri.fsPath, root))) || repositories[0];
  }

  private availableRepositories(): vscode.WorkspaceFolder[] {
    return this.repositories.length ? this.repositories : [...(vscode.workspace.workspaceFolders || [])];
  }

  private async discoverRepositories(): Promise<void> {
    if (this.repositoriesLoading) return this.repositoriesLoading;
    this.repositoriesLoading = (async () => {
      type GitRepository = { rootUri: vscode.Uri; state?: { onDidChange: vscode.Event<void> } };
      type GitApi = {
        repositories: GitRepository[];
        onDidOpenRepository: vscode.Event<GitRepository>;
        onDidCloseRepository: vscode.Event<GitRepository>;
      };
      const extension = vscode.extensions.getExtension<{ getAPI(version: 1): GitApi }>('vscode.git');
      if (!extension) return;
      const api = (await extension.activate()).getAPI(1);
      const update = () => {
        const previousRoot = this.selectedWorkspace()?.uri.fsPath;
        const previous = this.repositories.map((repository) => repository.uri.fsPath).join('\0');
        const gitRepositories = api.repositories.filter((repository) => repository.rootUri.scheme === 'file');
        const roots = new Set(gitRepositories.map((repository) => repository.rootUri.fsPath));
        for (const [root, listener] of this.gitStateListeners) {
          if (!roots.has(root)) {
            listener.dispose();
            this.gitStateListeners.delete(root);
          }
        }
        for (const repository of gitRepositories) {
          const root = repository.rootUri.fsPath;
          if (this.gitStateListeners.has(root) || !repository.state?.onDidChange) continue;
          this.gitStateListeners.set(root, repository.state.onDidChange(() => {
            if (this.selectedWorkspace()?.uri.fsPath === root) this.scheduleRefresh(80);
          }));
        }
        this.repositories = gitRepositories
          .map((repository, index) => ({ uri: repository.rootUri, name: path.basename(repository.rootUri.fsPath), index }));
        if (previous === this.repositories.map((repository) => repository.uri.fsPath).join('\0')) return;
        if (this.selectedWorkspaceRoot && !this.availableRepositories().some(folder => folder.uri.fsPath === this.selectedWorkspaceRoot)) {
          this.selectedWorkspaceRoot = undefined;
        }
        if (previousRoot && previousRoot !== this.selectedWorkspace()?.uri.fsPath) {
          if (this.operationRunning && roots.has(previousRoot)) this.selectedWorkspaceRoot = previousRoot;
          else {
            this.resetRepository();
            void this.postToReadyViews({ type: 'repositoryLoading' });
          }
        }
        void this.refresh(true);
        this.scheduleBadgeRefresh();
      };
      this.context.subscriptions.push(api.onDidOpenRepository(update), api.onDidCloseRepository(update));
      update();
    })().catch(() => { /* Fall back to the workspace folders when Git is unavailable. */ });
    return this.repositoriesLoading;
  }

  private selectWorkspace(workspace: vscode.WorkspaceFolder): void {
    if (workspace.uri.fsPath === this.selectedWorkspace()?.uri.fsPath) return;
    if (this.operationRunning) throw new Error('Finish the current Git operation before switching repositories.');
    this.selectedWorkspaceRoot = workspace.uri.fsPath;
    this.resetRepository();
    void this.postToReadyViews({ type: 'repositoryLoading' });
    this.configurePolling();
    if (!this.hasVisibleView()) void this.refresh(true);
  }

  private resetRepository(): void {
    this.openingWorktree = undefined;
    this.checkoutReview = undefined;
    this.historyDiffs.clear();
    this.historyDiffDetails = undefined;
    this.worktreeReview.reset();
    this.workflowSessions.clear();
    this.pushReview.clear();
    this.pushPreviewRequestId++;
    this.client = undefined;
    this.watcher?.dispose();
    this.watchedRoot = undefined;
    this.lastSnapshot = undefined;
    this.lastFetchAttemptAt = 0;
    this.lastFetchedAt = undefined;
    this.syncError = undefined;
    this.syncGeneration += 1;
    this.commitLimit = HISTORY_PAGE_SIZE;
    this.historyPage = undefined;
    this.historyRef = undefined;
    this.pendingHistoryPathFilter = undefined;
    this.pendingHistoryBranchFilter = undefined;
    this.pendingHistoryCommitHash = undefined;
    this.pendingChangesReveal = undefined;
    this.coordinator.reset();
  }

  private async chooseRepository(): Promise<void> {
    await this.discoverRepositories();
    const folders = this.availableRepositories();
    if (folders.length < 2) return;
    const selected = await vscode.window.showQuickPick(folders.map((folder) => ({
      label: folder.name,
      description: `${this.badgeCounts.get(folder.uri.fsPath) ?? '—'} changed files`,
      detail: folder.uri.fsPath,
      folder
    })), { title: 'Choose Kivo Git Repository', placeHolder: 'Select a detected Git repository' });
    if (!selected) return;
    try {
      this.selectWorkspace(selected.folder);
    } catch (error) {
      await this.postToReadyViews({ type: 'notice', phase: 'error', message: this.errorText(error) });
    }
  }

  private watch(workspace: vscode.WorkspaceFolder): void {
    this.watcher?.dispose();
    this.watchedRoot = workspace.uri.fsPath;
    this.watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(workspace, '**/*'));
    const onChange = (uri: vscode.Uri) => {
      // Snapshot reads acquire a changelist lock. Watching that lock would make
      // every snapshot trigger another snapshot indefinitely.
      if (!this.client?.isChangelistStorageFile(uri.fsPath)) {
        this.scheduleRefresh();
        this.scheduleBadgeRefresh();
      }
    };
    this.watcher.onDidChange(onChange);
    this.watcher.onDidCreate(onChange);
    this.watcher.onDidDelete(onChange);
  }

  private refreshDueAt?: number;

  private scheduleRefresh(delay = 140): void {
    const dueAt = Date.now() + delay;
    if (this.debounceTimer && this.refreshDueAt !== undefined && this.refreshDueAt <= dueAt) return;
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.refreshDueAt = dueAt;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      this.refreshDueAt = undefined;
      void this.refresh(true);
    }, Math.max(0, dueAt - Date.now()));
  }

  private async handle(surface: KivoSurface, message: WebviewMessage): Promise<void> {
    if (!isMessageAllowedOnSurface(surface, message.type)) {
      await this.postToView(surface, { type: 'notice', phase: 'error', message: 'This action is not available in this Git tool window.' });
      return;
    }
    if (message.type === 'cancelHistoryDiff') {
      this.historyDiffs.clear();
      return;
    }
    if (message.type === 'openCommitDiff') {
      const view = this.views.get(surface);
      if (!view || typeof message.preview !== 'boolean' || typeof message.root !== 'string' ||
          typeof message.path !== 'string' || typeof message.hash !== 'string' ||
          !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/i.test(message.hash) ||
          this.selectedWorkspace()?.uri.fsPath !== message.root) return;
      try {
        await this.historyDiffs.request(message, async () => {
          const client = await this.getClient();
          if (client.workspaceRoot !== message.root || this.selectedWorkspace()?.uri.fsPath !== message.root) return;
          const details = await this.getHistoryDiffDetails(client, message.hash);
          const file = details.files.find(item => item.path === message.path);
          if (!file) throw new Error('That file is no longer in this commit’s changed-file list.');
          return { client, details, file };
        }, async ({ client, details, file }) => {
          if (this.views.get(surface) !== view || this.selectedWorkspace()?.uri.fsPath !== message.root ||
              (message.preview && (!view.visible ||
                !vscode.workspace.getConfiguration('workbench.editor').get<boolean>('enablePreview', true)))) return;
          await this.openCommitDiff(client, message.hash, file.path, file.originalPath, file.status, details, message.preview, message.preview);
        });
      } catch (error) {
        await this.postToView(surface, { type: 'notice', phase: 'error', message: this.errorText(error) });
      }
      return;
    }
    if (message.type === 'ready') {
      if (surface === 'history' && this.pendingHistoryBranchFilter === undefined && !this.pendingHistoryPathFilter && !this.pendingHistoryCommitHash) {
        this.historyRef = message.root && message.root !== this.selectedWorkspace()?.uri.fsPath
          ? undefined : message.historyRef || undefined;
      }
      this.readyViews.add(surface);
      await this.setSyncState(this.autoFetchPromise ? 'fetching' : this.syncError ? 'error' : 'idle', undefined, this.syncError);
      if (this.lastSnapshot) {
        await this.postSnapshotToView(surface, this.lastSnapshot);
        await this.worktreeReview.ready(surface, this.lastSnapshot.root);
      }
      await this.deliverPendingNavigation(surface);
      await this.refresh(true);
      return;
    }
    if (message.type === 'worktreeReviewOpen' || message.type === 'worktreeReviewClose' || message.type === 'worktreeReviewList' ||
      message.type === 'worktreeReviewDetails' || message.type === 'worktreeReviewCommit' || message.type === 'worktreeReviewDiff' || message.type === 'worktreeReviewMark' ||
      message.type === 'worktreeReviewPage' || message.type === 'worktreeReviewDelivery' || message.type === 'worktreeReviewDeliveryDiff') {
      await this.worktreeReview.handle(surface, message);
      return;
    }
    if (message.type === 'refresh') {
      await this.refresh();
      return;
    }
    if (message.type === 'showLog') {
      await this.showLog();
      return;
    }
    if (message.type === 'showRecentCommit') {
      if (![...(this.lastSnapshot?.recentCommits || []), ...(this.lastSnapshot?.commits || [])].some((commit) => commit.hash === message.hash)) return;
      this.pendingHistoryCommitHash = message.hash;
      await this.showLog();
      await this.deliverPendingNavigation('history');
      return;
    }
    if (message.type === 'showChanges') {
      await this.showChanges();
      return;
    }
    if (message.type === 'switchWorktree') {
      await this.switchWorktree(message.previous, message.root);
      return;
    }
    if (message.type === 'openWorktree') {
      await this.openBranchWorktree(surface, message);
      return;
    }
    if (message.type === 'chooseRepository') {
      await this.chooseRepository();
      return;
    }
    if (message.type === 'openSettings') {
      await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:KeatonLi.kivo-git');
      return;
    }
    let messageRoot: string | undefined;
    try {
      // Empty-state navigation must work before a Git client can be created.
      if (message.type === 'openFolder') {
        await vscode.commands.executeCommand('workbench.action.files.openFolder');
        return;
      }
      if (message.type === 'cloneRepository') {
        await vscode.commands.executeCommand('git.clone');
        return;
      }
      if (message.type === 'initializeRepository') {
        if (this.lastSnapshot || this.selectedWorkspace()?.uri.scheme !== 'file') return;
        // The built-in command selects the workspace when multiple folders are open.
        await vscode.commands.executeCommand('git.init', true);
        await this.refresh(true);
        return;
      }
      const client = await this.getClient();
      messageRoot = client.workspaceRoot;
      if (['checkout', 'createBranch', 'checkoutRevision'].includes(message.type) && (!('root' in message) || message.root !== client.workspaceRoot)) {
        await this.postToView(surface, { type: 'notice', phase: 'error', message: 'Repository changed. Refresh and choose the branch again.' });
        await this.refresh(true);
        return;
      }
      switch (message.type) {
        case 'inspectFile':
          if (message.root === client.workspaceRoot && ['timeline','blame','hunks'].includes(message.mode)) {
            this.openInspection(client, message.path, message.mode, message.draft);
          }
          return;
        case 'historyAction':
          await this.reviewHistory(client, surface, message);
          return;
        case 'operationRecovery':
          await this.recoverOperation(client, surface, message);
          return;
        case 'chooseWorktree': {
          if (message.root !== client.workspaceRoot || this.operationRunning) return;
          const trees = await client.getWorktrees();
          // The workspace can be a subdirectory or a symlink. Find its most
          // specific containing worktree before displaying a Current label.
          const workspacePath = await fs.realpath(client.workspaceRoot).catch(() => path.resolve(client.workspaceRoot));
          const resolved = await Promise.all(trees.map(async tree => ({ tree,
            canonical: await fs.realpath(tree.path).catch(() => path.resolve(tree.path)) })));
          const current = resolved.filter(({ canonical }) => {
            const relative = path.relative(canonical, workspacePath);
            return !relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
          }).sort((a, b) => b.canonical.length - a.canonical.length)[0]?.tree;
          if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
          const choices = [
            { label: '$(add) Create Worktree…', description: 'Use an unused local branch', action: 'create' as const },
            ...(current?.branch && current.head && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(current.head) && !/^0+$/.test(current.head) ? [{
              label: '$(git-branch) New Branch Worktree from Current…', description: current.branch,
              action: 'createFromCurrent' as const, base: { oid: current.head, label: current.branch }
            }] : []),
            { label: '$(trash) Remove Worktree…', description: 'Review removal of a clean linked worktree', action: 'remove' as const },
            ...trees.map(tree => ({
              label: this.worktreeLabel(tree),
              detail: tree.path,
              description: [tree === current ? 'Current' : 'Other', tree.bare ? 'Bare' : '',
                tree.locked !== undefined ? 'Locked' : '', tree.prunable !== undefined ? 'Unavailable · check directory' : ''].filter(Boolean).join(' · '),
              tree, action: 'open' as const
            }))
          ];
          const chosen = await vscode.window.showQuickPick(choices, { title: 'Worktrees', placeHolder: 'Open or manage a worktree' });
          if (!chosen || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot || this.operationRunning) return;
          if (chosen.action === 'create') await this.createWorktreeWithReview(client, surface);
          else if (chosen.action === 'createFromCurrent') await this.createWorktreeWithReview(client, surface, chosen.base);
          else if (chosen.action === 'remove') await this.removeWorktreeWithReview(client, surface, trees.slice(1).filter(tree =>
            tree !== current && !tree.bare && tree.locked === undefined && tree.prunable === undefined));
          else if (chosen.tree === current) void vscode.window.showInformationMessage('This worktree is already open in the current window.');
          else if (chosen.tree.bare || chosen.tree.prunable !== undefined) void vscode.window.showInformationMessage('This worktree cannot be opened. Check its directory and Git worktree registration.');
          else await this.openRegisteredWorktree(client, chosen.tree.path);
          return;
        }
        case 'createWorktree': {
          if (message.root !== client.workspaceRoot || typeof message.startPoint !== 'string' ||
              !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(message.startPoint)) return;
          await this.createWorktreeWithReview(client, surface, { oid: message.startPoint, label: 'Selected commit' });
          return;
        }
        case 'searchHistory': {
          const requestId = Number(message.requestId);
          if (!Number.isSafeInteger(requestId) || requestId < 0) return;
          const root = client.workspaceRoot;
          const filters = message.filters || {};
          try {
            const result = await client.searchCommits({
              query: String(filters.query || '').slice(0, 300), author: String(filters.author || '').slice(0, 200),
              age: String(filters.age || ''), ref: String(filters.ref || ''), followFile: filters.followFile === true,
              path: String(filters.path || '').slice(0, filters.followFile === true ? 32768 : 300)
            }, Math.max(1, Number(message.limit) || HISTORY_PAGE_SIZE));
            if (this.selectedWorkspace()?.uri.fsPath === root) await this.postToView(surface, { type: 'historySearchResults', requestId, root, ...result });
          } catch (error) {
            await this.postToView(surface, { type: 'historySearchError', requestId, root, message: this.errorText(error) });
          }
          return;
        }
        case 'loadMoreCommits':
          if (!Number.isSafeInteger(message.requestId) || message.requestId < 1) return;
          if (message.root !== client.workspaceRoot || message.ref !== (this.historyRef || '')) {
            await this.postToView(surface, { type: 'historyPageError', root: message.root, ref: message.ref,
              requestId: message.requestId, message: 'The repository or branch changed. Refresh History before retrying.' });
            return;
          }
          if (this.historyPage) return;
          this.historyPage = { root: message.root, ref: message.ref, requestId: message.requestId, previousLimit: this.commitLimit };
          this.commitLimit += HISTORY_PAGE_SIZE;
          await this.refresh(true);
          return;
        case 'setHistoryRef':
          if (message.root !== undefined && message.root !== client.workspaceRoot) return;
          this.historyPage = undefined;
          this.historyRef = message.branch || undefined;
          this.commitLimit = HISTORY_PAGE_SIZE;
          // A different ref can produce byte-identical commits; still acknowledge the selection.
          this.coordinator.reset();
          await this.refresh(true);
          return;
        case 'pushReviewPage': {
          const review = this.pushReview.current;
          const { id, root, offset } = message;
          if (!review || review.id !== id || review.surface !== surface || review.root !== root ||
              client.workspaceRoot !== root || this.selectedWorkspace()?.uri.fsPath !== root ||
              !Number.isSafeInteger(offset) || offset !== review.preview.commits.length || offset >= review.preview.ahead ||
              this.pendingPushPages.has(review)) return;
          this.pendingPushPages.add(review);
          const send = async (result: { commits?: PendingPushReview['preview']['commits']; error?: string }) => {
            if (this.pushReview.current !== review || this.selectedWorkspace()?.uri.fsPath !== root) return;
            if (result.commits) review.preview.commits.push(...result.commits);
            await this.postToView(surface, { type: 'pushReviewPage', id, root, offset, ...result });
          };
          try {
            await send({ commits: await client.pushReviewPage(review.preview, offset) });
          } catch (error) {
            await send({ error: this.errorText(error) });
          } finally {
            this.pendingPushPages.delete(review);
          }
          return;
        }
        case 'pushCommitDetails': {
          if (message.root !== client.workspaceRoot || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot ||
              !this.pushReview.allowsCommit(message.id, surface, message.root, message.hash) ||
              !Number.isSafeInteger(message.requestId) || message.requestId < 0) return;
          try {
            const details = await client.commitDetails(message.hash);
            if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot ||
                !this.pushReview.allowsCommit(message.id, surface, message.root, message.hash)) return;
            const view = this.views.get(surface);
            await this.postToView(surface, { type: 'pushCommitDetails', id: message.id, root: message.root, requestId: message.requestId,
              payload: { ...details, fileIcons: view ? this.fileIconTheme.iconsFor(view.webview, details.files.map((file) => file.path)) : {} } });
          } catch (error) {
            await this.postToView(surface, { type: 'pushCommitDetailsError', id: message.id, root: message.root, requestId: message.requestId, hash: message.hash, message: this.errorText(error) });
          }
          return;
        }
        case 'openPushCommitDiff': {
          if (message.root !== client.workspaceRoot || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot ||
              !this.pushReview.allowsCommit(message.id, surface, message.root, message.hash)) return;
          const details = await client.commitDetails(message.hash);
          const file = details.files.find((candidate) => candidate.path === message.path);
          if (!file || !this.pushReview.allowsCommit(message.id, surface, message.root, message.hash)) return;
          await this.openCommitDiff(client, message.hash, file.path, file.originalPath, file.status, details, true);
          return;
        }
        case 'recentCommitDetails': {
          if (message.root !== this.lastSnapshot?.root || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot ||
              !this.lastSnapshot?.recentCommits?.some((commit) => commit.hash === message.hash) ||
              !Number.isSafeInteger(message.requestId) || message.requestId < 0) return;
          const root = message.root;
          try {
            const details = await client.commitDetails(message.hash);
            if (this.lastSnapshot?.root !== root || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
            const view = this.views.get(surface);
            await this.postToView(surface, { type: 'recentCommitDetails', root, requestId: message.requestId,
              payload: { ...details, fileIcons: view ? this.fileIconTheme.iconsFor(view.webview, details.files.map((file) => file.path)) : {} } });
          } catch (error) {
            await this.postToView(surface, { type: 'recentCommitDetailsError', root, requestId: message.requestId, hash: message.hash, message: this.errorText(error) });
          }
          return;
        }
        case 'openRecentCommitDiff':
          if (message.root !== this.lastSnapshot?.root || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot ||
              !this.lastSnapshot?.recentCommits?.some((commit) => commit.hash === message.hash)) return;
          await this.openCommitDiff(client, message.hash, message.path, message.originalPath, message.kind);
          return;
        case 'commitDetails':
          try {
            const details = await this.getHistoryDiffDetails(client, message.hash, true);
            const view = this.views.get(surface);
            await this.postToView(surface, {
              type: 'commitDetails',
              payload: {
                ...details,
                fileIcons: view ? this.fileIconTheme.iconsFor(view.webview, details.files.map((file) => file.path)) : {}
              }
            });
          } catch (error) {
            await this.postToView(surface, { type: 'commitDetailsError', hash: message.hash, message: this.errorText(error) });
          }
          return;
        case 'openDiff':
          await this.openDiff(message.path, message.originalPath, message.kind, message.preview);
          return;
        case 'openStagedDiff':
          await this.openPartialDiff(message.path, 'staged');
          return;
        case 'openUnstagedDiff':
          await this.openPartialDiff(message.path, 'unstaged');
          return;
        case 'openFile':
          await this.openFile(message.path);
          return;
        case 'trackFile':
          await this.operation('track', `Tracking ${message.path}…`, () => client.trackFile(message.path), `Tracked and staged ${message.path}`);
          return;
        case 'copyPath':
          await vscode.env.clipboard.writeText(message.path);
          await this.postToView(surface, { type: 'notice', phase: 'success', message: 'Relative path copied' });
          return;
        case 'moveFileToChangelist':
          await this.moveFileToChangelist(client, message.path);
          return;
        case 'moveSelectedFilesToChangelist':
          await this.chooseChangelistForFiles(client, message.paths);
          return;
        case 'rollbackFiles':
          await this.rollbackFiles(client, message.paths);
          return;
        case 'showFileHistory':
          this.workspaceFileUri(message.path);
          this.historyPage = undefined;
          this.historyRef = undefined;
          this.pendingHistoryBranchFilter = undefined;
          this.pendingHistoryPathFilter = message.path;
          await this.showLog();
          await this.deliverPendingNavigation('history');
          return;
        case 'showBranchHistory':
          if (!this.lastSnapshot?.branches.some((branch) => branch.name === message.branch) &&
              !this.lastSnapshot?.tags?.some((tag) => tag.name === message.branch)) {
            throw new Error('The selected branch or tag no longer exists. Refresh and try again.');
          }
          this.pendingHistoryPathFilter = undefined;
          this.historyPage = undefined;
          this.historyRef = message.branch;
          this.commitLimit = HISTORY_PAGE_SIZE;
          this.pendingHistoryBranchFilter = message.branch;
          await this.showLog();
          await this.deliverPendingNavigation('history');
          return;
        case 'revealInExplorer':
          await vscode.commands.executeCommand('revealInExplorer', this.workspaceFileUri(message.path));
          return;
        case 'workflowRequest': {
          if (!Number.isSafeInteger(message.requestId) || message.requestId < 0) return;
          if (message.root !== client.workspaceRoot) {
            await this.postToView(surface, { type: 'workflowResult', root: message.root, requestId: message.requestId,
              error: 'The selected repository changed. Close this view and try again.' });
            return;
          }
          const session: { root: string; id: number; files: WorkflowFile[]; cherryPick?: CherryPickPreview } = { root: client.workspaceRoot, id: message.requestId, files: [] };
          this.workflowSessions.set(surface, session);
          try {
            let payload;
            if (message.kind === 'compare' && typeof message.branch === 'string') {
              payload = await client.workflows.compare(`refs/${message.remote ? 'remotes' : 'heads'}/${message.branch}`);
              session.files = payload.files;
            } else if (message.kind === 'compareCommits' && surface === 'history' && Array.isArray(message.hashes)) {
              payload = await client.workflows.compareCommits(message.hashes);
              session.files = payload.files;
            } else if (message.kind === 'stashDetails' && typeof message.hash === 'string') {
              payload = await client.workflows.stashDetails(message.hash);
              session.files = payload.files;
            } else if (message.kind === 'cherryPick' && surface === 'history' && Array.isArray(message.hashes)) {
              payload = await client.workflows.cherryPickPreview(message.hashes);
              session.cherryPick = payload;
            } else if (message.kind === 'stashes') payload = await client.workflows.stashes();
            else throw new Error('Choose a valid Git workflow.');
            if (this.workflowSessions.get(surface) !== session || this.selectedWorkspace()?.uri.fsPath !== session.root) return;
            await this.postToView(surface, { type: 'workflowResult', root: session.root, requestId: session.id, payload });
          } catch (error) {
            if (this.workflowSessions.get(surface) === session) await this.postToView(surface, { type: 'workflowResult', root: session.root, requestId: session.id, error: this.errorText(error) });
          }
          return;
        }
        case 'closeWorkflow':
          if (this.workflowSessions.get(surface)?.id === message.requestId) this.workflowSessions.delete(surface);
          return;
        case 'cherryPick': {
          const session = this.workflowSessions.get(surface);
          if (!session?.cherryPick || session.root !== client.workspaceRoot || message.root !== session.root || message.requestId !== session.id) return;
          this.workflowSessions.delete(surface);
          const preview = session.cherryPick;
          await this.operation('cherry-pick', `Cherry-picking ${preview.commits.length} commit${preview.commits.length === 1 ? '' : 's'}…`,
            () => client.workflows.cherryPick(preview), `Cherry-picked ${preview.commits.length} commit${preview.commits.length === 1 ? '' : 's'} into ${preview.branch}`, false, surface);
          return;
        }
        case 'openWorkflowDiff': {
          const session = this.workflowSessions.get(surface);
          if (!session || session.root !== client.workspaceRoot || message.root !== session.root || message.requestId !== session.id) return;
          const file = session.files.find(file => file.path === message.path);
          if (!file || file.binary) return;
          await this.openWorkflowFileDiff(session.root, file);
          return;
        }
        case 'stashCreate':
          if (message.root !== client.workspaceRoot || typeof message.message !== 'string') return;
          await this.operation('stash', 'Saving changes…', async () => { await client.workflows.saveStash(message.message); }, 'Changes saved in Stashes', false, surface);
          return;
        case 'stashApply':
          if (message.root !== client.workspaceRoot) return;
          await this.operation('stash', 'Restoring stash…', () => client.workflows.applyStash(message.hash), 'Stash restored; saved copy kept', false, surface);
          return;
        case 'stashDrop': {
          if (message.root !== client.workspaceRoot) return;
          const stash = (await client.workflows.stashes()).find(stash => stash.hash === message.hash);
          if (!stash) return;
          const answer = await vscode.window.showWarningMessage(`Delete saved stash ${stash.hash.slice(0, 8)}?`, { modal: true, detail: `${stash.subject}\nThis deletes the saved copy. Files already restored to the working tree remain.` }, 'Delete Stash');
          if (answer === 'Delete Stash' && this.selectedWorkspace()?.uri.fsPath === client.workspaceRoot) await this.operation('stash', 'Deleting stash…', () => client.workflows.dropStash(stash.hash), 'Saved stash deleted', false, surface);
          return;
        }
        case 'openConflict': {
          if (message.root !== client.workspaceRoot || !(await client.workflows.operationState())?.files.includes(message.path)) return;
          const uri = vscode.Uri.file(path.join(client.workspaceRoot, message.path));
          const extension = vscode.extensions.getExtension('vscode.git');
          if (extension && !extension.isActive) await extension.activate();
          if (!(await vscode.commands.getCommands(true)).includes('git.openMergeEditor')) throw new Error('Enable the built-in Git extension to open the Merge Editor.');
          await vscode.commands.executeCommand('git.openMergeEditor', uri);
          return;
        }
        case 'resolveConflict':
          if (message.root !== client.workspaceRoot) return;
          await this.operation('conflict', 'Marking file resolved…', () => client.workflows.resolveConflict(message.path), 'File staged as resolved', false, surface);
          return;
        case 'continueOperation':
          if (message.root !== client.workspaceRoot) return;
          await this.operation('conflict', 'Continuing Git operation…', () => client.workflows.finishOperation(message.token, 'continue'), 'Git operation continued', false, surface);
          return;
        case 'skipOperation':
          if (message.root !== client.workspaceRoot) return;
          await this.operation('conflict', 'Skipping empty commit…', () => client.workflows.finishOperation(message.token, 'skip'), 'Empty commit skipped', false, surface);
          return;
        case 'abortOperation': {
          if (message.root !== client.workspaceRoot) return;
          const state = await client.workflows.operationState();
          if (!state || state.token !== message.token || state.kind === 'conflicts') return;
          const answer = await vscode.window.showWarningMessage(`Abort ${state.kind}?`, { modal: true, detail: 'Git will return to the state before this operation. Resolution edits made during it may be discarded.' }, 'Abort Operation');
          if (answer === 'Abort Operation' && this.selectedWorkspace()?.uri.fsPath === client.workspaceRoot) await this.operation('conflict', 'Aborting Git operation…', () => client.workflows.finishOperation(message.token, 'abort'), 'Git operation aborted', false, surface);
          return;
        }
        case 'captureCommitReview': {
          const { root, branch, head, paths, requestId } = message;
          let review: string | undefined;
          let error: string | undefined;
          try {
            if (root !== client.workspaceRoot || this.selectedWorkspace()?.uri.fsPath !== root || !branch) {
              throw new Error('Repository changed. Review the selected files again.');
            }
            this.requireSavedCommitFiles(root, paths);
            review = await client.captureCommitReview(paths, { branch, head });
          } catch (failure) { error = this.errorText(failure); }
          await this.postToView(surface, { type: 'commitReviewCaptured', root, requestId, review, error });
          return;
        }
        case 'commit':
        case 'commitAndPush': {
          if (message.root !== client.workspaceRoot || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) {
            await this.postToView(surface, { type: 'notice', phase: 'error', message: 'Repository changed. Review the selected files again.' });
            await this.refresh(true);
            return;
          }
          const { root, branch, head } = message;
          const target = { root, branch, head };
          if (!branch || this.lastSnapshot?.root !== root || this.lastSnapshot.branch !== branch || this.lastSnapshot.headOid !== head) {
            await this.postToView(surface, { type: 'notice', phase: 'error', message: 'Branch or HEAD changed. Review the selected files again.' });
            await this.refresh(true);
            return;
          }
          if (typeof message.review !== 'string' || !/^[0-9a-f]{64}$/.test(message.review)) {
            await this.postToView(surface, { type: 'notice', phase: 'error', message: 'Reopen the review before committing these files.' });
            return;
          }
          let oid: string | undefined;
          const committed = await this.operation('commit', 'Creating commit…', async () => oid = await client.commit(message.message, message.paths, {
            ...target, review: message.review, beforeWrite: () => {
              if (this.selectedWorkspace()?.uri.fsPath !== root) throw new Error('Repository changed. Reopen the commit review.');
              this.requireSavedCommitFiles(root, message.paths);
            }
          }), 'Commit created locally', true, surface, target);
          if (committed && oid && message.type === 'commitAndPush') await this.reviewPushAfterCommit(client, surface, { ...target, head: oid });
          return;
        }
        case 'reuseCommitMessage':
          await this.reuseCommitMessage(client, message.draft);
          return;
        case 'configureGitIdentity':
          await this.configureGitIdentity(client);
          return;
        case 'configureUpstream':
          if (message.root !== undefined && message.root !== client.workspaceRoot) return;
          await this.configureTrackingBranch(client, message.branch ?? this.lastSnapshot?.branch);
          return;
        case 'checkout':
          await this.checkoutWithReview(client, surface, message.branch, message.remote, message.expectedPath);
          return;
        case 'createBranch':
          await this.createBranch(client, message.startPoint);
          return;
        case 'mergeBranch':
          await this.mergeBranch(client, message.branch);
          return;
        case 'updateBranch':
          if (message.root !== client.workspaceRoot) return;
          await this.operation('branch', `Updating ${message.branch}…`, () => client.updateLocalBranch(message.branch), `${message.branch} checked against its remote`);
          return;
        case 'pushBranch':
          await this.pushWithPreview(client, surface, false, message.branch);
          return;
        case 'renameBranch':
          await this.renameBranch(client, message.branch);
          return;
        case 'deleteBranch':
          await this.deleteBranch(client, message.branch, message.remote);
          return;
        case 'copyBranchName':
          await vscode.env.clipboard.writeText(message.branch);
          await this.postToView(surface, { type: 'notice', phase: 'success', message: 'Branch name copied' });
          return;
        case 'createTag':
          await this.createTag(client, message.hash);
          return;
        case 'checkoutRevision':
          await this.checkoutRevision(client, message.hash);
          return;
        case 'copyCommitHash':
          if (!/^[0-9a-f]{4,64}$/i.test(message.hash)) throw new Error('Invalid commit hash.');
          await vscode.env.clipboard.writeText(message.hash);
          await this.postToView(surface, { type: 'notice', phase: 'success', message: 'Commit hash copied' });
          return;
        case 'copyCommitSubject': {
          const details = await client.commitDetails(message.hash);
          await vscode.env.clipboard.writeText(details.subject);
          await this.postToView(surface, { type: 'notice', phase: 'success', message: 'Commit subject copied' });
          return;
        }
        case 'createChangelist':
          await this.createChangelist(client);
          return;
        case 'renameChangelist':
          await this.renameChangelist(client, message.id, message.name);
          return;
        case 'deleteChangelist':
          await this.deleteChangelist(client, message.id, message.name);
          return;
        case 'setActiveChangelist':
          await this.operation('changelist', 'Activating changelist…', () => client.setActiveChangelist(message.id), 'Active changelist updated');
          return;
        case 'moveFiles':
          await this.operation('move', 'Moving files…', () => client.moveToChangelist(message.paths, message.listId), 'Files moved');
          return;
        case 'fetch':
          await this.operation('fetch', 'Fetching…', () => client.fetch(), 'Fetch complete');
          return;
        case 'pull':
          if (message.root !== client.workspaceRoot || typeof message.branch !== 'string') return;
          await this.operation('pull', `Pulling ${message.branch} (${message.strategy === 'ff-only' ? 'fast-forward only' : message.strategy})…`, () => client.pull(message.strategy, message.branch), 'Pull complete');
          return;
        case 'push':
          await this.pushWithPreview(client, surface);
          return;
        case 'respondPushReview':
          await this.respondPushReview(client, surface, message);
          return;
      }
    } catch (error) {
      const detail = this.errorText(error);
      if (message.type === 'loadMoreCommits') {
        if (this.historyPage?.requestId === message.requestId) await this.reportSnapshotError(error);
        else await this.postToView(surface, { type: 'historyPageError', root: message.root, ref: message.ref,
          requestId: message.requestId, message: detail });
        return;
      }
      if (message.type === 'captureCommitReview') {
        await this.postToView(surface, { type: 'commitReviewCaptured', root: message.root, requestId: message.requestId, error: detail });
        return;
      }
      if (message.type === 'workflowRequest' && Number.isSafeInteger(message.requestId) && message.requestId >= 0) {
        await this.postToView(surface, { type: 'workflowResult', root: message.root, requestId: message.requestId, error: detail });
      }
      if (['checkout', 'checkoutRevision', 'createBranch'].includes(message.type)) {
        const root = messageRoot || this.selectedWorkspace()?.uri.fsPath;
        if (root) { await this.recordOperationFailure(error, root, 'checkout', ++this.operationId); return; }
      }
      await this.postToView(surface, { type: 'notice', phase: 'error', message: detail });
      void vscode.window.showErrorMessage(`${IdeaGitViewProvider.productName}: ${detail}`);
    }
  }

  private reviewingHistory = false;

  private async reviewHistory(client: GitClient, surface: KivoSurface, request: HistoryRequest): Promise<void> {
    if (this.reviewingHistory || this.operationRunning) return;
    const { action, root, branch, head, hash, paths = [], draft } = request;
    const current = () => this.selectedWorkspace()?.uri.fsPath === root && client.workspaceRoot === root;
    if (!current() || (surface === 'changes' && !['amend', 'undo'].includes(action)) ||
        (surface === 'history' && paths.length)) throw new Error('Repository or selection changed. Review again.');
    this.reviewingHistory = true;
    try {
      let mode: ResetMode | undefined;
      if (action === 'reset') {
        const choice = await vscode.window.showQuickPick([
          { label: 'Soft', description: 'Keep staging and working files', mode: 'soft' as const },
          { label: 'Mixed', description: 'Keep working files and reset staging', mode: 'mixed' as const },
          { label: 'Hard', description: 'Replace tracked files and staging. Requires a clean checkout.', mode: 'hard' as const }
        ], { title: 'Reset ' + branch + ' to ' + hash.slice(0, 8), ignoreFocusOut: true });
        if (!choice || !current()) return;
        mode = choice.mode;
      }
      const saved = () => {
        if (action === 'amend') this.requireSavedCommitFiles(root, paths);
        if ((mode === 'hard' || action === 'revert') && vscode.workspace.textDocuments.some(doc => doc.isDirty &&
          doc.uri.scheme === 'file' && path.resolve(doc.uri.fsPath).startsWith(path.resolve(root) + path.sep))) {
          throw new Error('Save edits in this repository before replacing working files.');
        }
      };
      saved();
      const plan = await client.history.prepare(request, mode);
      if (!current()) return;
      let mainline: number | undefined;
      let message = '';
      if (action === 'amend') {
        const [subject, ...body] = (draft?.trim() || plan.body).split('\n');
        const title = await vscode.window.showInputBox({ title: 'Amend last commit', value: subject,
          prompt: 'Edit the subject. The message body is preserved. Use the Commit draft to replace the full message.',
          ignoreFocusOut: true, validateInput: value => value.trim() ? undefined : 'Enter a subject.' });
        if (!title || !current()) return;
        message = [title, ...body].join('\n');
      }
      if (action === 'revert' && plan.parents.length > 1) {
        const chosen = await vscode.window.showQuickPick(plan.parents.map((parent, i) => ({
          label: 'Parent ' + (i + 1), description: parent, number: i + 1
        })), { title: 'Keep this parent as the mainline and revert the merge relative to it' });
        if (!chosen || !current()) return;
        mainline = chosen.number;
      }
      const label = { amend: 'Amend Commit', undo: 'Undo Commit', revert: 'Revert Commit', reset: 'Reset (' + mode + ')' }[action];
      const effect = action === 'amend' ? 'Replace HEAD. Include all edits in each listed file. Other staged files stay staged.\n\n' + message
        : action === 'revert' ? 'Create a new inverse commit.' + (mainline ? ' Mainline parent ' + mainline + ' (' + plan.parents[mainline - 1]!.slice(0, 8) + ').' : '')
        : mode === 'hard' ? 'Replace tracked files and staging with the target tree.'
        : mode === 'mixed' ? 'Reset staging and keep working files.'
        : 'Move the branch and keep staging and working files.';
      const detail = [
        root, branch + ' · HEAD ' + head.slice(0, 10),
        hash.slice(0, 10) + '  ' + plan.body.split('\n')[0],
        plan.counts.length ? 'Target ' + plan.target.slice(0, 10) + ' · ' + plan.counts[0] + ' commits leaving branch · ' + plan.counts[1] + ' joining branch' : '',
        effect, plan.stat, plan.remotes ? 'History rewrite! HEAD exists on ' + plan.remotes + '. Coordinate before pushing.' : ''
      ].filter(Boolean).join('\n\n');
      const confirm = await vscode.window.showWarningMessage(label + ' on ' + branch + '?', { modal: true, detail }, label);
      if (confirm !== label || !current()) return;
      await this.operation('branch', label + '…', async () => {
        if (!current()) throw new Error('Repository changed. Review again.');
        saved();
        await client.history.execute(plan, message, mainline);
      }, label + ' completed locally', false, surface);
    } finally { this.reviewingHistory = false; }
  }

  private async checkoutWithReview(client: GitClient, surface: KivoSurface, branch: string, remote: boolean, expectedPath?: string): Promise<void> {
    if (this.openingWorktree || this.operationRunning) {
      await this.postToView(surface, { type: 'notice', phase: 'error', message: 'Finish the current operation before switching branches.' });
      return;
    }
    const root = client.workspaceRoot;
    if (this.checkoutReview?.root === root) {
      if (this.checkoutReview.branch !== branch) {
        await this.postToView(surface, { type: 'notice', phase: 'error', message: `Finish switching to ${this.checkoutReview.branch} before choosing another branch.` });
      }
      return;
    }
    const pending = { root, branch };
    this.checkoutReview = pending;
    const current = () => this.checkoutReview === pending && this.selectedWorkspace()?.uri.fsPath === root;
    const annotate = (error: unknown, actualBranch?: string) => {
      if (error instanceof CheckoutError) {
        error.actualBranch ??= actualBranch;
        error.targetBranch ??= branch;
        if (error.actualBranch && ['changes-blocked', 'operation-in-progress', 'stash-incomplete'].includes(error.code)) {
          error.retryCheckout = { branch, remote };
        }
      }
      return error;
    };
    try {
      const review = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Window, title: 'Kivo Git: Checking ' + branch + '…'
      }, async () => {
        // Only time out the read-only preflight. Never abandon a running Git write or a user decision.
        let timer: NodeJS.Timeout | undefined;
        try {
          return await Promise.race([client.checkCheckout(branch, remote, true), new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new CheckoutError('checkout-stale',
              'Git did not respond while checking the branch. Refresh and try again.')), 12000);
          })]);
        } finally {
          clearTimeout(timer);
        }
      });
      if (!current()) return;
      if (expectedPath !== undefined && expectedPath !== review.shared?.path) {
        throw new CheckoutError('checkout-stale', 'The worktree assignment changed. Refresh and choose the branch again.');
      }
      let stashFirst = false;
      if (review.shared) {
        const { branch: local, path: location } = review.shared;
        const mode = preferredWindow();
        const open = 'Open Existing Worktree';
        const shared = 'Checkout Anyway';
        const choice = await vscode.window.showWarningMessage('Worktree Conflict', {
          modal: true,
          detail: [
            local + ' is already checked out at:', location, '',
            open + ' opens that folder in ' + (mode === 'here' ? 'this window.' : 'a new window.'),
            shared + ' shares the branch between both folders. A commit or reset in either folder moves HEAD for both. Avoid concurrent writes by you or an AI agent.',
            review.changeCount ? review.changeCount + ' local changes will be carried over only if Git can preserve them.' : ''
          ].join('\n').trim()
        }, { title: open }, { title: shared }, { title: 'Cancel', isCloseAffordance: true });
        if (!current()) return;
        if (choice?.title === open) {
          await this.openBranchWorktree(surface, { type: 'openWorktree', root, branch: local, expectedPath: location, mode });
          return;
        }
        if (choice?.title !== shared) {
          await this.postToView(surface, { type: 'notice', phase: 'success', message: 'Switch canceled. Git did not change branches.' });
          return;
        }
      } else if (review.changeCount) {
        const choice = await vscode.window.showQuickPick([
          { label: 'Stash and Switch', description: `Save ${review.changeCount} changed files, including untracked files; keep ignored files` },
          { label: 'Switch with Changes', description: 'Carry changes over; Git refuses if they would be overwritten' }
        ], { title: `Switch to ${branch}`, placeHolder: 'Keep your current work before switching branches', ignoreFocusOut: true });
        if (!current()) return;
        if (!choice) {
          await this.postToView(surface, { type: 'notice', phase: 'success', message: 'Switch canceled. Git did not change branches.' });
          return;
        }
        stashFirst = choice.label === 'Stash and Switch';
      }
      const previous = this.operationFailures.get(root);
      const ok = await this.operation('checkout', `Switching to ${branch}…`, async () => {
        try {
          if (!current()) throw new Error('Repository changed. Review the branch again.');
          if (review.shared) await client.checkoutAnyway(branch, remote, review);
          else if (stashFirst) await client.stashAndCheckout(branch, remote, review);
          else await client.checkout(branch, remote, review);
        } catch (error) {
          throw annotate(error);
        }
      }, review.shared ? 'Switched to ' + review.shared.branch + ' · Shared with ' + review.shared.path : `Switched to ${branch}${stashFirst ? '; changes saved in Stashes' : ''}`, false, surface);
      if (ok && previous?.kind === 'checkout' && this.operationFailures.get(root) === previous) {
        this.operationFailures.delete(root);
        await this.postToReadyViews({ type: 'operationFailure', root, id: previous.id, failure: null });
      }
    } catch (error) {
      const actual = error instanceof CheckoutError && error.code === 'checkout-stale'
        ? undefined : await client.getBranches().then(branches => branches.find(item => item.current)?.name).catch(() => undefined);
      await this.recordOperationFailure(annotate(error, actual), root, 'checkout', ++this.operationId);
    } finally {
      if (this.checkoutReview === pending) this.checkoutReview = undefined;
    }
  }

  private async createChangelist(client: GitClient): Promise<void> {
    const name = await vscode.window.showInputBox({ title: 'Create Changelist', prompt: 'Changes made afterward will be assigned to this active changelist.', placeHolder: 'Changelist name', validateInput: (value) => value.trim() ? undefined : 'Enter a changelist name.' });
    if (name === undefined) return;
    await this.operation('changelist', 'Creating changelist…', () => client.createChangelist(name), `Created and activated ${name.trim()}`);
  }

  private async createBranch(client: GitClient, startPoint: string): Promise<void> {
    const name = await vscode.window.showInputBox({
      title: 'New Branch',
      prompt: `Create and checkout a new branch from ${startPoint}.`,
      placeHolder: 'feature/my-change',
      ignoreFocusOut: true,
      validateInput: (value) => value.trim() ? undefined : 'Enter a branch name.'
    });
    if (name === undefined || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
    const branch = name.trim();
    await this.operation('branch', `Creating ${branch} from ${startPoint}…`, () => client.createBranch(branch, startPoint), `Created and switched to ${branch}`);
  }

  private async createTag(client: GitClient, hash: string): Promise<void> {
    const name = await vscode.window.showInputBox({
      title: 'New Tag',
      prompt: `Create a lightweight tag at ${hash.slice(0, 8)}.`,
      placeHolder: 'v1.0.0',
      ignoreFocusOut: true,
      validateInput: (value) => value.trim() ? undefined : 'Enter a tag name.'
    });
    if (name === undefined) return;
    const tag = name.trim();
    await this.operation('tag', `Creating tag ${tag}…`, () => client.createTag(tag, hash), `Created tag ${tag}`);
  }

  private async checkoutRevision(client: GitClient, hash: string): Promise<void> {
    const choice = await vscode.window.showWarningMessage(
      `Checkout commit ${hash.slice(0, 8)} in detached HEAD mode?`,
      { modal: true, detail: 'You can inspect the repository at this revision. Create a branch before committing new work.' },
      'Checkout Revision'
    );
    if (choice !== 'Checkout Revision' || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
    await this.operation('checkout', `Checking out ${hash.slice(0, 8)}…`, () => client.checkoutRevision(hash), `Checked out ${hash.slice(0, 8)}`);
  }

  private async mergeBranch(client: GitClient, branch: string): Promise<void> {
    const current = this.lastSnapshot?.branch || 'the current branch';
    const choice = await vscode.window.showWarningMessage(
      `Merge “${branch}” into “${current}”?`,
      { modal: true, detail: 'Git may stop for conflict resolution if the branches cannot be merged automatically.' },
      'Merge'
    );
    if (choice !== 'Merge') return;
    await this.operation('branch', `Merging ${branch} into ${current}…`, () => client.mergeBranch(branch), `Merged ${branch} into ${current}`);
  }

  private async renameBranch(client: GitClient, currentName: string): Promise<void> {
    const name = await vscode.window.showInputBox({
      title: 'Rename Branch',
      value: currentName,
      valueSelection: [0, currentName.length],
      ignoreFocusOut: true,
      validateInput: (value) => value.trim() ? undefined : 'Enter a branch name.'
    });
    if (name === undefined || name.trim() === currentName) return;
    const nextName = name.trim();
    if (await this.operation('branch', `Renaming ${currentName}…`, () => client.renameBranch(currentName, nextName), `Renamed ${currentName} to ${nextName}`)) {
      await this.retargetHistoryRef(currentName, nextName);
    }
  }

  private async deleteBranch(client: GitClient, branch: string, remote: boolean): Promise<void> {
    const target = remote ? 'remote branch' : 'local branch';
    const detail = remote
      ? 'This deletes the branch from the remote repository for everyone.'
      : 'Only fully merged local branches are deleted. Unmerged work is protected.';
    const choice = await vscode.window.showWarningMessage(
      `Delete ${target} “${branch}”?`,
      { modal: true, detail },
      'Delete Branch'
    );
    if (choice !== 'Delete Branch') return;
    if (await this.operation('branch', `Deleting ${branch}…`, () => client.deleteBranch(branch, remote), `Deleted ${branch}`)) {
      await this.retargetHistoryRef(branch, '');
    }
  }

  private async retargetHistoryRef(previous: string, next: string): Promise<void> {
    if (this.historyRef !== previous) return;
    this.historyPage = undefined;
    this.historyRef = next || undefined;
    this.commitLimit = HISTORY_PAGE_SIZE;
    this.coordinator.reset();
    this.pendingHistoryBranchFilter = next;
    await this.deliverPendingNavigation('history');
    await this.refresh(true);
  }

  private async renameChangelist(client: GitClient, id: string, currentName: string): Promise<void> {
    const name = await vscode.window.showInputBox({ title: 'Rename Changelist', value: currentName, valueSelection: [0, currentName.length], validateInput: (value) => value.trim() ? undefined : 'Enter a changelist name.' });
    if (name === undefined || name.trim() === currentName) return;
    await this.operation('changelist', 'Renaming changelist…', () => client.renameChangelist(id, name), `Renamed to ${name.trim()}`);
  }

  private async deleteChangelist(client: GitClient, id: string, name: string): Promise<void> {
    const choice = await vscode.window.showWarningMessage(`Delete changelist “${name}”? Its files will move to Default Changelist.`, { modal: true }, 'Delete');
    if (choice !== 'Delete') return;
    await this.operation('changelist', 'Deleting changelist…', () => client.deleteChangelist(id), 'Changelist deleted');
  }

  private async reviewPushAfterCommit(client: GitClient, surface: KivoSurface, target: CommitPushContext): Promise<void> {
    try {
      if (!await this.pushWithPreview(client, surface, true, undefined, target)) {
        void vscode.window.showInformationMessage('The commit is saved locally. You can push it later from Kivo Git.');
      }
    } catch (error) {
      void vscode.window.showWarningMessage(`The commit is saved locally, but push could not start: ${this.errorText(error)}`);
    }
  }

  private async pushWithPreview(client: GitClient, surface: KivoSurface, afterCommit = false, branch?: string, committed?: CommitPushContext): Promise<boolean> {
    if (this.operationRunning || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return false;
    const snapshot = this.lastSnapshot?.root === client.workspaceRoot ? this.lastSnapshot : undefined;
    const context = committed || {
      root: client.workspaceRoot,
      branch: branch || snapshot?.branch,
      head: branch ? snapshot?.branches.find(candidate => !candidate.remote && candidate.name === branch)?.oid : snapshot?.headOid
    };
    const requestId = ++this.pushPreviewRequestId;
    const generation = this.syncGeneration;
    const previous = this.pushReview.current;
    this.pushReview.clear();
    if (previous) await this.postToView(previous.surface, { type: 'pushReviewClosed', id: previous.id });
    const isCurrent = () => requestId === this.pushPreviewRequestId && generation === this.syncGeneration && this.selectedWorkspace()?.uri.fsPath === client.workspaceRoot;
    let failure: string | undefined;
    await this.postToView(surface, { type: 'pushPreparing', ...context, requestId, active: true });
    try {
      const target = await client.pushTarget(branch);
      if (!isCurrent()) return false;
      if (context.branch && target.branch !== context.branch) throw new Error('The current branch changed. Open Push again.');
      let remote = target.remote;
      if (!remote) {
        const choice = await vscode.window.showQuickPick(target.remotes.map((name) => ({ label: name })), {
          title: `Publish ${target.branch}`, placeHolder: 'Choose the remote for this branch'
        });
        if (!choice || !isCurrent()) return false;
        remote = choice.label;
      }
      const preview = branch ? await client.pushBranchPreview(target.branch, remote) : await client.pushPreview(remote);
      if (!isCurrent() || preview.branch !== target.branch) return false;
      if (committed && preview.head !== committed.head) throw new Error('HEAD changed after the local commit. Open Push again.');
      if (!preview.ahead && !preview.publish && !preview.setUpstream) {
        void vscode.window.showInformationMessage('There are no outgoing commits to push.');
        return false;
      }
      const review = this.pushReview.open({ surface, root: client.workspaceRoot, preview, afterCommit, branch });
      await this.postToView(surface, { type: 'pushReview', ...review });
      return true;
    } catch (error) {
      if (isCurrent()) failure = this.errorText(error);
      throw error;
    } finally {
      await this.postToView(surface, { type: 'pushPreparing', ...context, requestId, active: false, error: failure });
    }
  }

  private async respondPushReview(client: GitClient, surface: KivoSurface, message: Extract<WebviewMessage, { type: 'respondPushReview' }>): Promise<void> {
    if (!['push', 'cancel', 'fetch'].includes(message.choice) || message.root !== client.workspaceRoot) return;
    const review = this.pushReview.take(message.id, surface, client.workspaceRoot);
    if (!review) return;
    await this.postToView(surface, { type: 'pushReviewClosed', id: review.id });
    if (message.choice === 'cancel') return;
    if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
    if (message.choice === 'fetch') { await this.fetchAndReview(client, review); return; }
    if (review.preview.behind || review.rejection) return;
    const { preview, branch } = review;
    const destination = `${preview.remote}/${preview.targetBranch}`;
    const target = { root: client.workspaceRoot, branch: preview.branch, head: preview.head, destination };
    const pushed = await this.operation('push', preview.publish ? 'Publishing branch…' : 'Pushing…', () => review.refreshed ? client.pushRefreshedReview(preview) : branch ? client.pushBranch(branch, preview) : client.push(preview), preview.setUpstream ? `Tracking ${destination}` : 'Push complete', false, surface, target);
    if (!pushed && /rejected|non-fast-forward|fetch first|failed to push/i.test(this.syncError || '')) {
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
      const rejected = this.pushReview.open({ ...review, rejection: 'The remote rejected this push. Fetch the latest commits and review the branch before pushing again.' });
      await this.postToView(surface, { type: 'pushReview', ...rejected });
    }
  }

  private async fetchAndReview(client: GitClient, review: PendingPushReview): Promise<void> {
    if (this.pushReview.current || this.operationRunning || this.selectedWorkspace()?.uri.fsPath !== review.root) return;
    const request = ++this.pushPreviewRequestId;
    const generation = this.syncGeneration;
    const destination = `${review.preview.remote}/${review.preview.targetBranch}`;
    let preview: PendingPushReview['preview'] | undefined;
    const fetched = await this.operation('fetch', `Fetching ${destination} for review…`, async () => {
      preview = await client.refreshPushReview(review.preview);
    }, `Refreshed ${destination} for review`, false, review.surface, { root: review.root, branch: review.preview.branch });
    if (!fetched || !preview || request !== this.pushPreviewRequestId || generation !== this.syncGeneration
        || this.selectedWorkspace()?.uri.fsPath !== review.root || this.pushReview.current) return;
    const reopened = this.pushReview.open({ ...review, preview, refreshed: true, rejection: undefined });
    await this.postToView(review.surface, { type: 'pushReview', ...reopened });
  }

  private async moveFileToChangelist(client: GitClient, filePath: string): Promise<void> {
    await this.chooseChangelistForFiles(client, [filePath]);
  }

  private async reuseCommitMessage(client: GitClient, draft: string): Promise<void> {
    const commits = await client.recentCommitMessages();
    if (!commits.length) {
      void vscode.window.showInformationMessage('No commit messages on the current branch yet.');
      return;
    }
    const selected = await vscode.window.showQuickPick(commits.map((commit) => ({
      label: commit.subject,
      description: commit.hash.slice(0, 8),
      hash: commit.hash
    })), { title: 'Reuse Commit Message', placeHolder: 'Choose a recent commit on the current branch' });
    if (!selected) return;
    if (draft.trim()) {
      const choice = await vscode.window.showWarningMessage('Replace the current commit message draft?', { modal: true }, 'Replace Draft');
      if (choice !== 'Replace Draft') return;
    }
    const details = await client.commitDetails(selected.hash);
    await this.postToView('changes', { type: 'reuseCommitMessage', body: details.body, expectedDraft: draft });
  }

  private async rollbackFiles(client: GitClient, paths: string[]): Promise<void> {
    const uniquePaths = Array.isArray(paths) ? [...new Set(paths)] : [];
    if (!uniquePaths.length || uniquePaths.some((filePath) => typeof filePath !== 'string' || !filePath || filePath.includes('\0'))) {
      throw new Error('Select changed files to roll back.');
    }
    const root = path.resolve(client.workspaceRoot);
    const changes = await client.workingTreeChanges();
    if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) throw new Error('The selected repository changed. Select the files again.');
    const changesByPath = new Map(changes.map((change) => [change.path, change]));
    const selected = uniquePaths.map((filePath) => {
      const change = changesByPath.get(filePath);
      if (!change) throw new Error(`The selected file is no longer changed: ${filePath}. Refresh and try again.`);
      return change;
    });
    const fileUris = selected.map((change) => {
      const resolved = path.resolve(root, change.path);
      if (!resolved.startsWith(`${root}${path.sep}`)) throw new Error('The selected file is outside the repository.');
      return vscode.Uri.file(resolved);
    });
    const fileState = async (uri: vscode.Uri): Promise<string> => {
      try {
        const stat = await vscode.workspace.fs.stat(uri);
        return `${stat.type}:${stat.size}:${stat.mtime}`;
      } catch (error) {
        if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return 'missing';
        throw error;
      }
    };
    const expectedFileStates = await Promise.all(fileUris.map(fileState));
    const newFiles = selected.filter((change) => change.kind === 'untracked' || change.indexStatus === 'A' && change.kind !== 'conflict');
    const existing = selected.filter((change) => !newFiles.includes(change));
    const detail = [
      ...(existing.length ? [`Restore ${existing.length} tracked ${existing.length === 1 ? 'file' : 'files'} to HEAD, including staged changes:`, ...existing.map((change) => `  ${change.path}`)] : []),
      ...(newFiles.length ? [`Move ${newFiles.length} new ${newFiles.length === 1 ? 'file' : 'files'} to Trash:`, ...newFiles.map((change) => `  ${change.path}`)] : []),
      '', 'This will discard the selected working changes. Other files stay untouched.'
    ].join('\n');
    const choice = await vscode.window.showWarningMessage(
      `Rollback ${selected.length} selected ${selected.length === 1 ? 'file' : 'files'}?`,
      { modal: true, detail }, 'Rollback Files'
    );
    if (choice !== 'Rollback Files') return;
    await this.operation('rollback', `Rolling back ${selected.length} ${selected.length === 1 ? 'file' : 'files'}…`, async () => {
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) throw new Error('The selected repository changed. Select the files again.');
      const current = await client.workingTreeChanges();
      const currentByPath = new Map(current.map((change) => [change.path, change]));
      for (const change of selected) {
        const latest = currentByPath.get(change.path);
        if (!latest || latest.kind !== change.kind || latest.indexStatus !== change.indexStatus ||
            latest.workingTreeStatus !== change.workingTreeStatus || latest.originalPath !== change.originalPath) {
          throw new Error(`The state of ${change.path} changed. Review the files before rolling back.`);
        }
      }
      const currentFileStates = await Promise.all(fileUris.map(fileState));
      if (currentFileStates.some((state, index) => state !== expectedFileStates[index])) {
        throw new Error('A selected file changed during confirmation. Review the files before rolling back.');
      }
      const restorePaths = [...new Set(existing.flatMap((change) => change.originalPath
        ? [change.originalPath, change.path] : [change.path]))];
      if (restorePaths.length) await client.restoreFilesToHead(restorePaths);
      const stagedNew = newFiles.filter((change) => change.indexStatus === 'A').map((change) => change.path);
      if (stagedNew.length) await client.unstageNewFiles(stagedNew);
      for (const change of newFiles) {
        const index = selected.indexOf(change);
        if (expectedFileStates[index] !== 'missing') await vscode.workspace.fs.delete(fileUris[index]!, { useTrash: true });
      }
    }, `Rolled back ${selected.length} ${selected.length === 1 ? 'file' : 'files'}`);
  }

  private async configureGitIdentity(client: GitClient): Promise<void> {
    const current = this.lastSnapshot?.identity;
    const name = await vscode.window.showInputBox({
      title: 'Git Identity for This Repository',
      prompt: 'Name to record on new commits in this repository',
      value: current?.name || '',
      validateInput: (value) => value.trim() && !/[\r\n]/.test(value) ? undefined : 'Enter your Git author name.'
    });
    if (name === undefined) return;
    const email = await vscode.window.showInputBox({
      title: 'Git Identity for This Repository',
      prompt: 'Email to record on new commits in this repository',
      value: current?.email || '',
      validateInput: (value) => /^[^\s@<>]+@[^\s@<>]+$/.test(value.trim()) ? undefined : 'Enter a Git author email.'
    });
    if (email === undefined) return;
    await this.operation('identity', 'Saving Git identity…', () => client.setLocalCommitIdentity(name, email), 'Repository Git identity configuration saved');
  }

  async showLineBlame(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage(`${IdeaGitViewProvider.productName}: Open a file and place the cursor on a line first.`);
      return;
    }
    try {
      if (editor.document.isDirty) {
        const choice = await vscode.window.showWarningMessage(
          'Save this file before checking line history? Unsaved edits can shift the line number.',
          'Save and Blame'
        );
        if (choice !== 'Save and Blame') return;
        if (!await editor.document.save()) throw new Error('The file could not be saved. Line history was not checked.');
      }
      const filePath = await this.workspaceRelativePath(editor.document.uri);
      const line = editor.selection.active.line + 1;
      const blame = await (await this.getClient()).blameLine(filePath, line);
      const shortHash = blame.hash.slice(0, 8);
      const authoredAt = blame.authorTime ? new Date(blame.authorTime * 1000).toLocaleString() : 'time unknown';
      const summary = blame.summary || 'No commit message';
      const message = blame.uncommitted
        ? `${path.basename(filePath)}:${line} · Uncommitted line · no commit author yet`
        : `${path.basename(filePath)}:${line} · ${blame.author} · ${authoredAt}\n${summary} (${shortHash})`;
      const actions = blame.uncommitted ? ['Show File History'] : ['Show Commit in History', 'Copy Commit Hash', 'Show File History'];
      const action = await vscode.window.showInformationMessage(message, ...actions);
      if (action === 'Show Commit in History' && !blame.uncommitted) {
        await this.showCommitInHistory(blame.hash, editor.document.uri);
      } else if (action === 'Copy Commit Hash' && !blame.uncommitted) {
        await vscode.env.clipboard.writeText(blame.hash);
        void vscode.window.showInformationMessage('Commit hash copied.');
      } else if (action === 'Show File History') {
        await this.showFileHistory(editor.document.uri);
      }
    } catch (error) {
      const message = this.errorText(error);
      if (/no such path|no such file/i.test(message)) {
        void vscode.window.showInformationMessage(`${path.basename(editor.document.uri.fsPath)} has no committed history yet.`);
        return;
      }
      void vscode.window.showErrorMessage(`${IdeaGitViewProvider.productName}: ${message}`);
    }
  }

  private async chooseChangelistForFiles(client: GitClient, paths: string[]): Promise<void> {
    const uniquePaths = [...new Set(paths)].filter((filePath) => typeof filePath === 'string' && filePath.length > 0);
    if (!uniquePaths.length) return;
    const snapshot = await client.snapshot(this.commitLimit);
    const changedPaths = new Set(snapshot.changes.map((change) => change.path));
    if (uniquePaths.some((filePath) => !changedPaths.has(filePath))) {
      void vscode.window.showInformationMessage(`${IdeaGitViewProvider.productName}: The selected files changed. Refresh the Commit view and try again.`);
      return;
    }
    const selected = new Set(uniquePaths);
    const sourceLists = snapshot.changelists.filter((list) => list.changes.some((change) => selected.has(change.path)));
    const options = snapshot.changelists
      .filter((list) => sourceLists.length !== 1 || list.id !== sourceLists[0]?.id)
      .map((list) => ({ label: list.name, description: list.active ? 'Active changelist' : undefined, id: list.id }));
    if (!options.length) {
      void vscode.window.showInformationMessage(`${IdeaGitViewProvider.productName}: Create another changelist before moving this file.`);
      return;
    }
    const target = await vscode.window.showQuickPick(options, {
      title: uniquePaths.length === 1 ? 'Move to Changelist' : `Move ${uniquePaths.length} Files to Changelist`,
      placeHolder: uniquePaths.length === 1 ? uniquePaths[0] : `${uniquePaths.length} selected files`,
      ignoreFocusOut: true
    });
    if (!target) return;
    await this.operation('move', uniquePaths.length === 1 ? `Moving ${uniquePaths[0]}…` : `Moving ${uniquePaths.length} files…`, () => client.moveToChangelist(uniquePaths, target.id), `Moved to ${target.label}`);
  }

  private async recordOperationFailure(error: unknown, root: string, kind: string, id: number): Promise<void> {
    const failure = operationFailure(error, { id, root, kind });
    // Keep only one recent failure per worktree and bound retention in long sessions.
    this.operationFailures.delete(root);
    this.operationFailures.set(root, failure);
    if (this.operationFailures.size > 20) this.operationFailures.delete(this.operationFailures.keys().next().value!);
    this.operationOutput ||= vscode.window.createOutputChannel('Kivo Git Operations');
    this.operationOutput.appendLine(`[${new Date().toISOString()}] ${kind} · ${root}\n${failure.title}\n${failure.details}\n${failure.stashHash ? `Saved stash: ${failure.stashHash}\n` : ''}`);
    await this.postToReadyViews({ type: 'operationFailure', root, failure, id });
    if (![...this.views.values()].some(view => view.visible) && this.selectedWorkspace()?.uri.fsPath === root) {
      void vscode.window.showErrorMessage(`Kivo Git: ${failure.title}`, 'Show Details', 'Open History').then(choice => {
        if (choice === 'Show Details') this.operationOutput?.show(true);
        if (choice === 'Open History') void this.showLog();
      });
    }
  }

  private worktreeLabel(tree: WorktreeSummary): string {
    return tree.branch || (tree.detached ? `Detached HEAD${tree.head ? ` · ${tree.head.slice(0, 8)}` : ''}` : tree.bare ? 'Bare repository' : 'Worktree');
  }

  private async createWorktreeWithReview(client: GitClient, surface: KivoSurface, base?: { oid: string; label: string }): Promise<void> {
    const current = () => this.selectedWorkspace()?.uri.fsPath === client.workspaceRoot && !this.operationRunning;
    if (!current()) return;
    let branch: string | undefined;
    if (base) {
      branch = await vscode.window.showInputBox({ title: 'Create Worktree: New Branch',
        prompt: `Name a new branch from ${base.label} (${base.oid.slice(0, 8)}).`, placeHolder: 'feature/my-change',
        validateInput: value => !value || value !== value.trim() ? 'Enter a branch name without surrounding spaces.' : undefined });
    } else {
      const branches = await client.listAvailableWorktreeBranches();
      if (!current()) return;
      if (!branches.length) {
        void vscode.window.showInformationMessage('No available local branches. Create a new branch worktree or open an existing worktree.');
        return;
      }
      branch = (await vscode.window.showQuickPick(branches.map(item => ({ label: item.name })), {
        title: 'Create Worktree: Select a Local Branch', placeHolder: 'Only branches not used by another worktree are shown'
      }))?.label;
    }
    if (!branch || !current()) return;
    const parents = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, canSelectMany: false,
      openLabel: 'Select Parent Folder', title: 'Choose a parent folder for the new worktree' });
    if (!parents?.[0] || parents[0].scheme !== 'file' || !current()) return;
    const validateName = (value: string) => {
      if (!value.trim() || value !== value.trim() || value === '.' || value === '..' || /[\\/\0]/.test(value)) return 'Enter one new directory name without slashes or surrounding spaces.';
      if (process.platform === 'win32' && (/[<>:"|?*]/.test(value) || /[. ]$/.test(value))) return 'Enter a directory name supported by Windows.';
      return undefined;
    };
    const name = await vscode.window.showInputBox({ title: 'Create Worktree: Directory Name',
      prompt: `A new folder will be created inside ${parents[0].fsPath}.`, validateInput: validateName });
    if (!name || validateName(name) || !current()) return;
    const target = path.join(parents[0].fsPath, name);
    const plan = base ? await client.prepareNewBranchWorktree(branch, target, base.oid) : await client.prepareWorktree(branch, target);
    if (!current()) return;
    const confirm = base ? 'Create and Open' : 'Create Worktree';
    const answer = await vscode.window.showInformationMessage('Create this worktree?', {
      modal: true, detail: `${base ? 'New branch' : 'Branch'}: ${plan.branch}\n${base ? `Base: ${base.label}\n` : ''}Commit: ${plan.head}\nNew directory: ${plan.path}\n\nThe worktree has its own files and Git index. The current checkout stays in place.`
    }, confirm);
    if (answer !== confirm || !current()) return;
    const success = await this.operation('branch', `Creating worktree for ${plan.branch}…`, async () => {
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) throw new Error('The repository changed. Review the worktree again.');
      await client.createWorktree(plan);
    }, `Created worktree for ${plan.branch}`, false, surface);
    if (!success || !current()) return;
    if (base) {
      await this.openRegisteredWorktree(client, plan.path);
      return;
    }
    const open = await vscode.window.showInformationMessage(`Worktree created at ${plan.path}`, 'Open Worktree');
    if (open === 'Open Worktree' && current()) await this.openRegisteredWorktree(client, plan.path);
  }

  private async checkWorktreeNotOpenInWindow(target: string): Promise<void> {
    const contains = (parent: string, child: string) => {
      const relative = path.relative(parent, child);
      return !relative || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
    };
    const resolvedTarget = await fs.realpath(target).catch(() => target);
    const inside = async (uri: vscode.Uri) => uri.scheme === 'file' && (contains(target, uri.fsPath) ||
      contains(resolvedTarget, await fs.realpath(uri.fsPath).catch(() => uri.fsPath)));
    const workspaceFolders = vscode.workspace.workspaceFolders || [];
    if ((await Promise.all(workspaceFolders.map(folder => inside(folder.uri)))).some(Boolean)) {
      throw new Error('Remove this worktree from the current VS Code workspace before deleting it.');
    }
    const dirtyFiles = vscode.workspace.textDocuments.filter(document => document.isDirty);
    if ((await Promise.all(dirtyFiles.map(document => inside(document.uri)))).some(Boolean)) {
      throw new Error('Save or close unsaved editors in this worktree before removing it.');
    }
  }

  private async removeWorktreeWithReview(client: GitClient, surface: KivoSurface, candidates: WorktreeSummary[]): Promise<void> {
    const current = () => this.selectedWorkspace()?.uri.fsPath === client.workspaceRoot && !this.operationRunning;
    if (!candidates.length) {
      void vscode.window.showInformationMessage('No linked worktrees available for removal. The main, current, locked and unavailable worktrees cannot be removed here.');
      return;
    }
    const chosen = await vscode.window.showQuickPick(candidates.map(tree => ({ label: this.worktreeLabel(tree), detail: tree.path, tree })), {
      title: 'Remove Worktree: Select a Linked Worktree', placeHolder: 'Git checks for local changes before allowing removal'
    });
    if (!chosen || !current()) return;
    await this.checkWorktreeNotOpenInWindow(chosen.tree.path);
    const plan = await client.prepareWorktreeRemoval(chosen.tree.path);
    if (!current()) return;
    const tree = plan.worktree;
    const answer = await vscode.window.showWarningMessage('Remove this worktree and its directory?', {
      modal: true, detail: `Checkout: ${this.worktreeLabel(tree)}\nCommit: ${tree.head}\nDirectory: ${tree.path}\n\nThe directory and its checked-out files will be deleted. No branch will be deleted. Close other windows using this worktree before removing it.`
    }, 'Remove Worktree');
    if (answer !== 'Remove Worktree' || !current()) return;
    await this.operation('branch', `Removing worktree at ${tree.path}…`, async () => {
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) throw new Error('The repository changed. Review the worktree again.');
      await this.checkWorktreeNotOpenInWindow(tree.path);
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) throw new Error('The repository changed. Review the worktree again.');
      await client.removeWorktree(plan);
    }, `Removed worktree at ${tree.path}`, false, surface);
  }

  async switchWorktree(previous = false, expectedRoot?: string): Promise<void> {
    if (this.pickingWorktree || this.openingWorktree || this.checkoutReview || this.operationRunning) {
      void vscode.window.showInformationMessage('Finish the current operation before switching worktrees.');
      return;
    }
    this.pickingWorktree = true;
    try {
      const client = await this.getClient();
      const root = client.workspaceRoot;
      if (expectedRoot !== undefined && expectedRoot !== root) throw new Error('Repository changed. Open the switcher again.');
      const inventory = await vscode.window.withProgress({ location: vscode.ProgressLocation.Window,
        title: 'Kivo Git: Reading worktrees…' }, () => readWorktreeReviewInventory(root));
      if (this.selectedWorkspace()?.uri.fsPath !== root) throw new Error('Repository changed. Open the switcher again.');
      const choices = switchTargets(this.context.globalState, inventory);
      if (!choices.targets.length) throw new Error('No other worktree found. Use Manage Worktrees to create one or check unavailable directories.');
      if (previous && !choices.previous) void vscode.window.showInformationMessage('No previous worktree yet. Choose a worktree to start.');
      const choice = previous && choices.previous ? { entry: choices.previous, mode: 'smart' as const }
        : await pickWorktree(root, inventory, choices.targets, choices.previous, this.lastSnapshot?.branches ?? []);
      if (!choice) return;
      const { entry, mode } = choice;
      await this.runWorktreeOpen(root, treeLabel(entry), current => this.openRegisteredWorktree(client, entry.path, {
        branch: entry.branch, mode, current, selection: { inventory, entry }
      }));
      if (mode === 'copy') void vscode.window.showInformationMessage('Copied ' + entry.path);
    } catch (error) {
      void this.offerWorktreeRetry(this.errorText(error));
    } finally {
      this.pickingWorktree = false;
    }
  }

  private async offerWorktreeRetry(message: string): Promise<void> {
    const action = await vscode.window.showErrorMessage(message, 'Switch Worktree…', 'Refresh');
    if (action === 'Switch Worktree…') await this.switchWorktree();
    if (action === 'Refresh') await this.refresh();
  }

  private async runWorktreeOpen(root: string, label: string, open: (current: () => boolean) => Promise<void>): Promise<void> {
    if (this.openingWorktree) throw new Error('Another worktree is opening. Wait a moment and try again.');
    const token = Symbol();
    this.openingWorktree = token;
    const current = () => this.openingWorktree === token && this.selectedWorkspace()?.uri.fsPath === root;
    let timer: NodeJS.Timeout | undefined;
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'Kivo Git: Opening ' + label + '…' },
        () => Promise.race([open(current), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('No response for ' + label + '. Check the Window menu and Manage Worktrees before retrying.')), 12000);
        })]));
    } finally {
      clearTimeout(timer);
      if (this.openingWorktree === token) this.openingWorktree = undefined;
    }
  }

  private async openBranchWorktree(surface: KivoSurface, message: Extract<WebviewMessage, { type: 'openWorktree' }>): Promise<void> {
    const { branch, root, requestId, mode = 'new', expectedPath } = message;
    let failure: string | undefined;
    try {
      if (!branch || typeof branch !== 'string' || !['new', 'here', 'copy', 'review', 'smart'].includes(mode)) {
        throw new Error('Invalid worktree selection. Refresh and select a local branch.');
      }
      await this.runWorktreeOpen(root, branch, async current => {
        const client = await this.getClient();
        if (!current() || client.workspaceRoot !== root) throw new Error('Repository changed. Select the branch again.');
        if (this.operationRunning) throw new Error('Git is busy. Wait for the current operation to finish and try again.');
        const tree = await client.getOccupiedWorktree(branch);
        if (!current()) throw new Error('Repository changed. Select the branch again.');
        if (!tree || (expectedPath !== undefined && tree.path !== expectedPath)) {
          throw new Error('The worktree for ' + branch + ' changed. Refresh and select it again.');
        }
        if (tree.status !== 'live') throw new Error('Cannot open ' + branch + ' (' + tree.status + '). Check Manage Worktrees: ' + tree.path);
        await this.openRegisteredWorktree(client, tree.path, { branch, mode, current });
      });
    } catch (error) {
      failure = this.errorText(error);
    }
    if (requestId === undefined) {
      if (failure) void this.offerWorktreeRetry(failure);
      else await this.postToView(surface, { type: 'notice', phase: 'success', message: 'Requested ' + branch + ' · ' + expectedPath });
      return;
    }
    await this.postToView(surface, { type: 'worktreeOpenResult', root, requestId, error: failure });
  }

  private async openRegisteredWorktree(client: GitClient, target: string,
    request?: { branch?: string; mode: OpenMode; current: () => boolean;
      selection?: { inventory: WorktreeReviewInventory; entry: WorktreeReviewEntry } }): Promise<void> {
    const check = () => {
      if (this.operationRunning) throw new Error('Git is busy. Finish the current operation and try again.');
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot || (request && !request.current())) {
        throw new Error('Repository changed. Select the worktree again.');
      }
    };
    check();
    const tree = (await client.getWorktrees()).find(item => sameWorktreePath(item.path, target));
    if (!tree || tree.bare || tree.prunable !== undefined || (request && tree.branch !== request.branch) ||
        !(await fs.stat(tree.path).catch(() => undefined))?.isDirectory()) {
      throw new Error('The worktree changed, is unavailable or is no longer registered. Refresh and check its directory: ' + target);
    }
    check();
    const mode = request?.mode === 'smart' ? preferredWindow() : request?.mode ?? 'new';
    if (request) {
      const inventory = request.selection?.inventory ?? await readWorktreeReviewInventory(client.workspaceRoot);
      const entry = request.selection?.entry ?? inventory.entries.find(item => sameWorktreePath(item.path, tree.path) && item.branch === tree.branch);
      if (!entry) throw new Error('Worktree changed. Refresh and select it again.');
      await verifySwitchTarget(client.workspaceRoot, inventory, entry);
      check();
      if (mode === 'copy') {
        await vscode.env.clipboard.writeText(tree.path);
        return;
      }
      if (mode === 'review') {
        await this.worktreeReview.open(client.workspaceRoot, { path: tree.path, branch: tree.branch });
        return;
      }
      // In-place open may terminate this extension host before the command returns.
      await rememberSwitch(this.context.globalState, inventory, entry);
      check();
    }
    if (mode === 'here') {
      const existing = this.availableRepositories().find(folder => sameWorktreePath(folder.uri.fsPath, tree.path));
      if (existing && vscode.workspace.workspaceFolders?.some(folder => sameWorktreePath(folder.uri.fsPath, tree.path))) {
        this.selectWorkspace(existing);
        void vscode.window.showInformationMessage('Kivo Git selected ' + tree.path + ' in this workspace.');
        return;
      }
    }
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(tree.path), mode === 'here' ? { forceReuseWindow: true } : true);
  }

  private async configureTrackingBranch(client: GitClient, branch?: string): Promise<void> {
    if (!branch || branch === '(detached)' || branch === 'Detached HEAD' || this.operationRunning) return;
    const branches = await client.getBranches();
    if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot || !branches.some(item => !item.remote && item.name === branch)) return;
    const remoteBranches = branches.filter(item => item.remote);
    if (!remoteBranches.length) {
      void vscode.window.showInformationMessage('No remote branches found. Add a remote or Fetch, then try again.');
      return;
    }
    const choice = await vscode.window.showQuickPick(remoteBranches.map(item => ({ label: item.name,
      description: item.name.endsWith(`/${branch}`) ? 'Same branch name' : undefined })),
    { title: `Set upstream for ${branch}`, placeHolder: 'Choose a remote branch; this does not switch branches or pull' });
    if (choice && this.selectedWorkspace()?.uri.fsPath === client.workspaceRoot && !this.operationRunning) {
      await this.operation('branch', `Setting upstream for ${branch}…`, () => client.setUpstream(choice.label, branch), `${branch} tracks ${choice.label}`);
    }
  }

  private async recoverOperation(client: GitClient, surface: KivoSurface, message: Extract<WebviewMessage, { type: 'operationRecovery' }>): Promise<void> {
    if (message.root !== client.workspaceRoot) return;
    const failure = this.operationFailures.get(message.root);
    if (!failure || failure.id !== message.id) return;
    if (message.action === 'dismiss') {
      this.operationFailures.delete(message.root);
      await this.postToReadyViews({ type: 'operationFailure', root: message.root, id: failure.id, failure: null });
      return;
    }
    if (!failure.actions.includes(message.action)) return;
    if (message.action === 'details') this.operationOutput?.show(true);
    if (message.action === 'copy') await vscode.env.clipboard.writeText(`${failure.title}\nWorking directory: ${failure.root}\n${failure.details}${failure.worktreePath ? `\nWorktree: ${failure.worktreePath}` : ''}${failure.stashHash ? `\nSaved stash: ${failure.stashHash}` : ''}`);
    if (message.action === 'refresh') await this.refresh(true);
    if (message.action === 'changes') await this.showChanges();
    if (message.action === 'stashes' && failure.stashHash) await this.postToView(surface, { type: 'openSavedStash', root: failure.root, hash: failure.stashHash });
    if (this.operationRunning || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
    if (message.action === 'retryCheckout' && failure.retryCheckout) {
      const branches = await client.getBranches();
      if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot || this.operationRunning ||
          this.operationFailures.get(message.root) !== failure) return;
      const actual = branches.find(item => item.current)?.name;
      if (actual !== failure.actualBranch) {
        await this.postToView(surface, { type: 'notice', phase: 'error', message: 'The current branch changed. Choose the target branch again.' });
        return;
      }
      await this.checkoutWithReview(client, surface, failure.retryCheckout.branch, failure.retryCheckout.remote);
      return;
    }
    if (message.action === 'retryFetch') await this.operation('fetch', 'Fetching remote refs…', () => client.fetch(), 'Fetch complete');
    if (message.action === 'setUpstream') await this.configureTrackingBranch(client, failure.targetBranch);
    if (message.action === 'viewBranch' && failure.targetBranch) {
      const branch = failure.targetBranch;
      if (!(await client.getBranches()).some(item => !item.remote && item.name === branch) || this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
      this.pendingHistoryPathFilter = undefined;
      this.pendingHistoryCommitHash = undefined;
      this.pendingHistoryBranchFilter = branch;
      await this.showLog();
      await this.deliverPendingNavigation('history');
    }
    if ((message.action === 'openWorktree' || message.action === 'reviewWorktree') && failure.worktreePath) {
      if (failure.targetBranch) {
        const tree = await client.getOccupiedWorktree(failure.targetBranch);
        if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot || this.operationFailures.get(message.root) !== failure) return;
        if (!tree || !sameWorktreePath(tree.path, failure.worktreePath) || (message.action === 'openWorktree' && tree.status !== 'live')) {
          throw new Error('The worktree or branch changed. Refresh before trying again.');
        }
      }
      if (message.action === 'openWorktree') await this.openRegisteredWorktree(client, failure.worktreePath);
      else if (failure.targetBranch) await this.worktreeReview.open(message.root, { path: failure.worktreePath, branch: failure.targetBranch });
    }
  }

  private async operation(kind: OperationKind, label: string, action: () => Promise<void | string>, success: string, clearsCommit = false, feedbackSurface?: KivoSurface, context?: CommitPushContext): Promise<boolean> {
    if (this.operationRunning) throw new Error('Another Git operation is already running.');
    if (context && this.selectedWorkspace()?.uri.fsPath !== context.root) return false;
    this.operationRunning = true;
    const root = context?.root ?? this.selectedWorkspace()?.uri.fsPath;
    const id = ++this.operationId;
    const event = { type: 'operation', root, id, kind, context, feedbackSurface };
    let writeStarted = false;
    try {
      await this.postToReadyViews({ ...event, phase: 'loading', message: label });
      if (this.autoFetchPromise) await this.autoFetchPromise;
      this.coordinator.beginWrite();
      writeStarted = true;
      const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.SourceControl, title: `${IdeaGitViewProvider.productName}: ${label}` }, action);
      if (kind === 'commit' || kind === 'pull' || kind === 'cherry-pick' || kind === 'conflict') this.repositoryEmitter.fire();
      if (kind === 'fetch' || kind === 'pull' || kind === 'push') await this.setSyncState('idle', Date.now());
      if (kind === 'commit' && typeof result !== 'string') {
        await this.postToReadyViews({ ...event, phase: 'unverified', message: 'Git finished the commit command, but the new HEAD could not be verified. Check History before retrying.' });
        return false;
      }
      await this.postToReadyViews({ ...event, phase: 'success', message: success, clearsCommit, commitOid: typeof result === 'string' ? result : undefined });
      return true;
    } catch (error) {
      this.coordinator.reset();
      if (error instanceof SyncError) {
        if (error.fetched) await this.setSyncState('idle', Date.now());
        else if (error.phase === 'fetch') await this.setSyncState('error', undefined, this.errorText(error));
      } else if (kind === 'fetch' || kind === 'pull' || kind === 'push') await this.setSyncState('error', undefined, this.errorText(error));
      if (root) await this.recordOperationFailure(error, root, kind, id);
      await this.postToReadyViews({ ...event, phase: 'error', message: this.errorText(error) });
      return false;
    } finally {
      this.operationRunning = false;
      if (writeStarted) {
        if (kind === 'checkout' || kind === 'branch') this.repositoryEmitter.fire();
        this.coordinator.endWrite();
      }
    }
  }

  private requireSavedCommitFiles(root: string, paths: string[]): void {
    if (!Array.isArray(paths) || paths.some(file => typeof file !== 'string')) {
      throw new Error('Invalid commit selection. Refresh and select the files again.');
    }
    const normalized = (file: string) => process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
    const selected = new Set(paths.map(file => normalized(path.join(root, file))));
    if (vscode.workspace?.textDocuments?.some(document => document.isDirty && document.uri.scheme === 'file' && selected.has(normalized(document.uri.fsPath)))) {
      throw new Error('Save the selected file edits in VS Code, then reopen the commit review.');
    }
  }

  private async openDiff(filePath: string, originalPath?: string, kind?: string, preview = false, indexStatus?: string): Promise<void> {
    const workspace = this.selectedWorkspace();
    if (!workspace) return;
    const change = this.lastSnapshot?.root === workspace.uri.fsPath
      ? this.lastSnapshot.changes.find((candidate) => candidate.path === filePath)
      : undefined;
    // Newly added files have no HEAD blob; use an explicitly empty side rather
    // than treating a Git read failure as an empty file. A staged new file can
    // also have unstaged edits, in which case its kind is "modified".
    const headIsEmpty = !originalPath && (kind === 'untracked' || kind === 'added' || (indexStatus ?? change?.indexStatus) === 'A');
    const oldUri = this.revisionUri(originalPath ?? filePath, headIsEmpty ? 'empty=1' : '');
    const currentUri = kind === 'deleted'
      ? this.revisionUri(filePath, 'empty=1')
      : vscode.Uri.file(path.join(workspace.uri.fsPath, filePath));
    await vscode.commands.executeCommand('vscode.diff', oldUri, currentUri, `${filePath} (HEAD ↔ Working Tree)`, { preview, preserveFocus: preview });
  }

  private async openPartialDiff(filePath: string, layer: 'staged' | 'unstaged'): Promise<void> {
    const change = this.lastSnapshot?.changes.find((candidate) => candidate.path === filePath);
    if (!change || !change.staged || change.kind === 'conflict' || change.workingTreeStatus === '.' || change.workingTreeStatus === 'R') {
      throw new Error('This file no longer has both staged and unstaged changes. Refresh and try again.');
    }
    const file = this.workspaceFileUri(filePath);
    const nonce = Date.now();
    const revisionUri = (revisionPath: string, query: string) => this.revisionUri(revisionPath, `${query}&view=${nonce}`);
    const indexUri = revisionUri(filePath, 'index=1');
    if (layer === 'staged') {
      const headPath = change.indexStatus === 'R' ? change.originalPath || filePath : filePath;
      this.workspaceFileUri(headPath);
      const headUri = change.indexStatus === 'A' ? revisionUri(headPath, 'empty=1') : revisionUri(headPath, 'head=1');
      await vscode.commands.executeCommand('vscode.diff', headUri, indexUri, `${filePath} (HEAD ↔ Index)`, { preview: false });
      return;
    }
    const workingUri = change.workingTreeStatus === 'D' ? revisionUri(filePath, 'empty=1') : file;
    await vscode.commands.executeCommand('vscode.diff', indexUri, workingUri, `${filePath} (Index ↔ Working Tree)`, { preview: false });
  }

  private async openFile(filePath: string): Promise<void> {
    const file = this.workspaceFileUri(filePath);
    const document = await vscode.workspace.openTextDocument(file);
    await vscode.window.showTextDocument(document, { preview: false, preserveFocus: false });
  }

  private workspaceFileUri(filePath: string): vscode.Uri {
    const workspace = this.selectedWorkspace();
    if (!workspace) throw new Error('Open a folder containing a Git repository.');
    const root = path.resolve(workspace.uri.fsPath);
    const resolved = path.resolve(root, filePath);
    if (resolved === root || !resolved.startsWith(`${root}${path.sep}`)) throw new Error('The selected file is outside the workspace.');
    return vscode.Uri.file(resolved);
  }

  private revisionUri(filePath: string, query = ''): vscode.Uri {
    const parameters = new URLSearchParams(query);
    const root = this.selectedWorkspace()?.uri.fsPath;
    if (root) parameters.set('repo', root);
    return vscode.Uri.from({ scheme: IdeaGitViewProvider.revisionScheme, path: `/${filePath}`, query: parameters.toString() });
  }

  private async openWorkflowFileDiff(root: string, file: WorkflowFile): Promise<void> {
    if (this.selectedWorkspace()?.uri.fsPath !== root) throw new Error('The selected repository changed. Open the comparison again.');
    const oldUri = this.revisionUri(file.originalPath || file.path, file.status === 'A' ? 'empty=1' : `commit=${file.oldRevision}`);
    const newUri = this.revisionUri(file.path, file.status === 'D' ? 'empty=1' : `commit=${file.newRevision}`);
    await vscode.commands.executeCommand('vscode.diff', oldUri, newUri, `${file.path} (${file.oldRevision.slice(0, 7)} ↔ ${file.newRevision.slice(0, 7)})`, { preview: false, preserveFocus: true });
  }

  private getHistoryDiffDetails(client: GitClient, hash: string, refresh = false): Promise<CommitDetails> {
    const previous = this.historyDiffDetails;
    if (!refresh && previous?.root === client.workspaceRoot && previous.hash === hash) return previous.details;
    const entry = { root: client.workspaceRoot, hash, details: client.commitDetails(hash) };
    this.historyDiffDetails = entry;
    void entry.details.catch(() => {
      if (this.historyDiffDetails === entry) this.historyDiffDetails = undefined;
    });
    return entry.details;
  }

  private async openCommitDiff(client: GitClient, hash: string, filePath: string, originalPath?: string, kind?: string, loadedDetails?: CommitDetails, preserveFocus = false, preview = false): Promise<void> {
    const details = loadedDetails || await client.commitDetails(hash);
    if (this.selectedWorkspace()?.uri.fsPath !== client.workspaceRoot) return;
    const parent = details.parents[0];
    const oldUri = kind === 'A' || !parent
      ? this.revisionUri(originalPath ?? filePath, 'empty=1')
      : this.revisionUri(originalPath ?? filePath, `commit=${encodeURIComponent(parent)}`);
    const currentUri = kind === 'D'
      ? this.revisionUri(filePath, 'empty=1')
      : this.revisionUri(filePath, `commit=${encodeURIComponent(hash)}`);
    await vscode.commands.executeCommand('vscode.diff', oldUri, currentUri, `${filePath} (${hash.slice(0, 8)} · ${details.subject})`, { preview, preserveFocus });
  }

  private configurePolling(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    if (this.autoFetchTimer) clearInterval(this.autoFetchTimer);
    if (!this.hasVisibleView()) {
      this.worktreeReview.stopListening();
      return;
    }
    this.refreshWorktreeReview();
    const configuration = vscode.workspace.getConfiguration('ideaGit');
    const interval = configuration.get<number>('autoRefreshInterval', 30000);
    this.refreshTimer = setInterval(() => {
      this.refreshWorktreeReview();
      void this.refresh(true);
    }, interval);
    void this.refresh(true);
    if (configuration.get<boolean>('autoFetch', true)) {
      const autoFetchInterval = configuration.get<number>('autoFetchInterval', 60000);
      this.autoFetchTimer = setInterval(() => void this.autoFetchIfDue(), autoFetchInterval);
      if (this.lastSnapshot) void this.autoFetchIfDue();
    }
  }

  private async autoFetchIfDue(force = false): Promise<void> {
    if (this.autoFetchPromise || this.operationRunning || !this.hasVisibleView()) return this.autoFetchPromise;
    const interval = vscode.workspace.getConfiguration('ideaGit').get<number>('autoFetchInterval', 60000);
    if (!force && Date.now() - this.lastFetchAttemptAt < interval) return;
    this.lastFetchAttemptAt = Date.now();
    const generation = this.syncGeneration;
    const task = (async () => {
      await this.setSyncState('fetching');
      this.coordinator.beginWrite();
      try {
        const client = await this.getClient();
        await client.fetch(true);
        if (generation !== this.syncGeneration) return;
        await this.setSyncState('idle', Date.now());
      } catch (error) {
        if (generation !== this.syncGeneration) return;
        await this.setSyncState('error', undefined, this.errorText(error));
      } finally {
        this.coordinator.endWrite();
      }
    })();
    this.autoFetchPromise = task.finally(() => {
      this.autoFetchPromise = undefined;
      if (generation !== this.syncGeneration) void this.autoFetchIfDue();
    });
    return this.autoFetchPromise;
  }

  private async setSyncState(phase: 'idle' | 'fetching' | 'error', fetchedAt?: number, error?: string): Promise<void> {
    if (fetchedAt !== undefined) this.lastFetchedAt = fetchedAt;
    this.syncError = error;
    await this.postToReadyViews({ type: 'syncStatus', phase, lastFetchedAt: this.lastFetchedAt, error: this.syncError });
  }

  private updateViewTitles(snapshot: RepositorySnapshot): void {
    const changes = this.views.get('changes');
    if (changes) {
      changes.title = `${snapshot.repositoryName} · Commit`;
      changes.description = undefined;
    }
    const history = this.views.get('history');
    if (history) {
      history.title = 'History';
      history.description = snapshot.branch === '(detached)'
        ? `Detached HEAD${snapshot.headOid ? ` · ${snapshot.headOid.slice(0, 8)}` : ''}`
        : snapshot.branch;
    }
  }

  private configureWebviewResources(view: vscode.WebviewView): void {
    const roots = [
      vscode.Uri.joinPath(this.context.extensionUri, 'media'),
      ...this.fileIconTheme.localResourceRoots
    ].filter((uri, index, values) => values.findIndex((candidate) => candidate.toString() === uri.toString()) === index);
    view.webview.options = { enableScripts: true, localResourceRoots: roots };
  }

  private async refreshFileIconTheme(): Promise<void> {
    if (this.fileIconThemeRefresh) return this.fileIconThemeRefresh;
    const refresh = (async () => {
      await this.fileIconTheme.refresh();
      for (const view of this.views.values()) this.configureWebviewResources(view);
      await Promise.all([...this.readyViews].map(async (surface) => {
        const view = this.views.get(surface);
        if (view) await this.postToView(surface, { type: 'fileIconCss', css: this.fileIconTheme.fontCss(view.webview) });
      }));
      if (this.lastSnapshot) await this.postSnapshotToReadyViews(this.lastSnapshot);
    })();
    this.fileIconThemeRefresh = refresh;
    try {
      await refresh;
    } finally {
      if (this.fileIconThemeRefresh === refresh) this.fileIconThemeRefresh = undefined;
    }
  }

  private errorText(error: unknown): string {
    return error instanceof Error ? error.message.replace(/^fatal:\s*/i, '') : String(error);
  }

  private html(webview: vscode.Webview, surface: KivoSurface): string {
    const cssUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'main.css'));
    const codiconUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'codicons', 'codicon.css'));
    const graphLayoutUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'graph-layout.js'));
    const selectionUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'change-selection.js'));
    const jsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.context.extensionUri, 'media', 'main.js'));
    const nonce = Math.random().toString(36).slice(2);
    const locale = /^zh(?:-|$)/i.test(vscode.env.language) ? 'zh' : 'en';
    return `<!doctype html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';">
        <link rel="stylesheet" href="${codiconUri}">
        <link rel="stylesheet" href="${cssUri}">
        <style id="kivo-file-icon-fonts" nonce="${nonce}">${this.fileIconTheme.fontCss(webview)}</style>
        <title>${IdeaGitViewProvider.productName}</title>
      </head>
      <body class="parity-mode" data-surface="${surface}" data-locale="${locale}">
        <main id="app"></main>
        <div id="toast-region"></div>
        <script nonce="${nonce}" src="${graphLayoutUri}"></script>
        <script nonce="${nonce}" src="${selectionUri}"></script>
        <script nonce="${nonce}" src="${jsUri}"></script>
      </body>
      </html>`;
  }

  dispose(): void {
    this.worktreeReview.dispose();
    this.pushReview.clear();
    for (const listener of this.gitStateListeners.values()) listener.dispose();
    this.gitStateListeners.clear();
    clearInterval(this.badgePollTimer);
    if (this.badgeRefreshTimer) clearTimeout(this.badgeRefreshTimer);
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    if (this.autoFetchTimer) clearInterval(this.autoFetchTimer);
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.refreshDueAt = undefined;
    this.watcher?.dispose();
    this.operationOutput?.dispose();
    this.emitter.dispose();
    this.repositoryEmitter.dispose();
  }
}
