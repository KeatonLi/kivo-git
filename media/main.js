const vscode = acquireVsCodeApi();
const app = document.querySelector('#app');
const toastRegion = document.querySelector('#toast-region');
const persisted = vscode.getState?.() || {};
const repositoryStates = persisted.repositoryStates && typeof persisted.repositoryStates === 'object'
  ? { ...persisted.repositoryStates }
  : {};
const legacyRepositoryState = persisted.repositoryStates ? undefined : persisted;
const initialRepositoryState = persisted.activeRoot && repositoryStates[persisted.activeRoot]
  ? repositoryStates[persisted.activeRoot]
  : legacyRepositoryState || {};
const surface = document.body.dataset.surface === 'history' ? 'history' : 'changes';
const LOG_BRANCH_MIN_WIDTH = 156;
const LOG_BRANCH_MAX_WIDTH = 420;
const LOG_BRANCH_DEFAULT_WIDTH = 216;
const LOG_DETAIL_MIN_WIDTH = 220;
const LOG_DETAIL_MAX_WIDTH = 520;
const LOG_DETAIL_DEFAULT_WIDTH = 306;
const LOG_DETAIL_MIN_HEIGHT = 112;
const LOG_DETAIL_DEFAULT_HEIGHT = 190;
const COMMIT_METADATA_MIN_HEIGHT = 96;
const COMMIT_METADATA_COMPACT_MIN_HEIGHT = 22;
const COMMIT_METADATA_DEFAULT_HEIGHT = 180;
const COMMIT_PANEL_MIN_HEIGHT = 0;
const COMMIT_PANEL_COMPACT_HEIGHT = 48;
const COMMIT_PANEL_MAX_HEIGHT = 320;
const COMMIT_PANEL_DEFAULT_HEIGHT = 64;
// Recent commits fit their contents until the user explicitly resizes the split.
const COMMIT_ZONE_DEFAULT_PERCENT = 65;
const BRANCH_PAGE_SIZE = 36;
const GRAPH_MAX_WIDTH = 132;
const GRAPH_MIN_WIDTH = 64;
const GRAPH_ROW_HEIGHT = 44;
const GRAPH_VIRTUAL_OVERSCAN = 12;
// The first 80-commit page (or two pages with a simple graph) remains mounted
// so direct native scrolling never passes through a spacer in common histories.
const GRAPH_UNWINDOWED_FIRST_PAGE = 80;
const GRAPH_UNWINDOWED_LIMIT = 160;
const GRAPH_UNWINDOWED_LANES = 4;
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const restoredBranchWidth = Number(initialRepositoryState.logBranchWidth);
const restoredDetailWidth = Number(initialRepositoryState.logDetailWidth);
const restoredDetailHeight = Number(initialRepositoryState.logDetailHeight);
const restoredCommitMetadataHeight = Number(initialRepositoryState.commitMetadataHeight);
const restoredCommitPanelHeight = initialRepositoryState.commitPanelLayoutVersion === 2
  ? Number(initialRepositoryState.commitMessageHeight) : NaN;
const hasCustomCommitSplit = (state) => state.commitPanelLayoutVersion === 2 && (state.commitZoneResized === true
  || (state.commitZoneResized === undefined && Number.isFinite(Number(state.commitZonePercent))
    && Number(state.commitZonePercent) !== COMMIT_ZONE_DEFAULT_PERCENT));

const ui = {
  failure: undefined,
  failureVersions: new Map(),
  workflow: undefined,
  workflowRequestId: 0,
  worktreeReview: undefined,
  worktreeReviewRequestId: 0,
  worktreeReviewStatus: new Map(),
  pendingWorktreeReviewOpen: undefined,
  stashMessage: '',
  snapshot: undefined,
  repositoryLoading: true,
  repositoryUnavailable: false,
  emptyMessage: undefined,
  canInitializeRepository: false,
  emptyWorkspaceName: undefined,
  selected: new Set(initialRepositoryState.selected || []),
  collapsed: new Set(initialRepositoryState.collapsed || []),
  branchOpen: false,
  toolbarMenuOpen: false,
  branchQuery: '',
  changeQuery: initialRepositoryState.changeQuery || '',
  changeFilter: initialRepositoryState.changeFilter || initialRepositoryState.changeKindFilter || 'all',
  changeSearchOpen: false,
  logBranchQuery: initialRepositoryState.logBranchQuery || '',
  historyFocusMode: initialRepositoryState.historyFocusMode === true,
  logBranchWidth: Number.isFinite(restoredBranchWidth)
    ? clamp(restoredBranchWidth, LOG_BRANCH_MIN_WIDTH, LOG_BRANCH_MAX_WIDTH)
    : LOG_BRANCH_DEFAULT_WIDTH,
  logDetailWidth: Number.isFinite(restoredDetailWidth)
    ? clamp(restoredDetailWidth, LOG_DETAIL_MIN_WIDTH, LOG_DETAIL_MAX_WIDTH)
    : LOG_DETAIL_DEFAULT_WIDTH,
  logDetailHeight: Number.isFinite(restoredDetailHeight)
    ? Math.max(LOG_DETAIL_MIN_HEIGHT, restoredDetailHeight)
    : LOG_DETAIL_DEFAULT_HEIGHT,
  commitMetadataHeight: Number.isFinite(restoredCommitMetadataHeight)
    ? Math.max(COMMIT_METADATA_COMPACT_MIN_HEIGHT, restoredCommitMetadataHeight)
    : COMMIT_METADATA_DEFAULT_HEIGHT,
  commitMessageHeight: Number.isFinite(restoredCommitPanelHeight)
    ? clamp(restoredCommitPanelHeight, COMMIT_PANEL_MIN_HEIGHT, COMMIT_PANEL_MAX_HEIGHT)
    : COMMIT_PANEL_DEFAULT_HEIGHT,
  commitZonePercent: clamp(Number(initialRepositoryState.commitZonePercent) || COMMIT_ZONE_DEFAULT_PERCENT, 50, 90),
  commitZoneResized: hasCustomCommitSplit(initialRepositoryState),
  recentCommitsCollapsed: initialRepositoryState.recentCommitsCollapsed === true,
  changesScrollTop: Number(initialRepositoryState.changesScrollTop) || 0,
  recentScrollTop: Number(initialRepositoryState.recentScrollTop) || 0,
  recentSelectedHash: undefined,
  recentDetails: undefined,
  recentDetailsLoading: false,
  recentDetailsError: undefined,
  recentRequestId: 0,
  recentDetailsCache: new Map(),
  branchGroupsExpanded: {
    local: initialRepositoryState.branchGroupsExpanded?.local !== false,
    remote: initialRepositoryState.branchGroupsExpanded?.remote !== false,
    tags: initialRepositoryState.branchGroupsExpanded?.tags === true
  },
  collapsedLogBranchFolders: new Set(initialRepositoryState.collapsedLogBranchFolders || []),
  branchVisibleCounts: { local: BRANCH_PAGE_SIZE, remote: BRANCH_PAGE_SIZE, tags: BRANCH_PAGE_SIZE },
  branchPopupVisibleCounts: { local: BRANCH_PAGE_SIZE, remote: BRANCH_PAGE_SIZE },
  branchPopupRemoteExpanded: false,
  busy: false,
  operationKind: undefined,
  operationMessage: '',
  checkoutPending: false,
  operationId: 0,
  syncPhase: 'idle',
  lastFetchedAt: undefined,
  syncError: undefined,
  branchContextMenu: undefined,
  commitContextMenu: undefined,
  fileContextMenu: undefined,
  listMenuId: undefined,
  focusedPath: initialRepositoryState.focusedPath,
  historyFile: initialRepositoryState.historyFile,
  selectionAnchor: undefined,
  commitMessage: initialRepositoryState.commitMessage || '',
  commitReviewOpen: false,
  commitReview: undefined,
  commitReviewSequence: 0,
  commitPushOutcomes: new Map(),
  pushReview: undefined,
  pushReviewOrigin: undefined,
  pushPreparing: undefined,
  pushSelectedHash: undefined,
  pushDetails: undefined,
  pushDetailsLoading: false,
  pushDetailsError: undefined,
  pushDetailsRequestId: 0,
  pushDetailsCache: new Map(),
  graphQuery: initialRepositoryState.graphQuery || '',
  pendingRevealHash: undefined,
  graphPathFilter: initialRepositoryState.graphPathFilter || '',
  followFile: initialRepositoryState.followFile === true,
  graphBranchFilter: initialRepositoryState.graphBranchFilter || '',
  graphAuthorFilter: initialRepositoryState.graphAuthorFilter || '',
  graphAgeFilter: initialRepositoryState.graphAgeFilter || 'all',
  historyActionsOpen: false,
  historyFiltersOpen: false,
  graphLoadingMore: false,
  historyPageRequestId: 0,
  historyPageBaseline: undefined,
  historyPageError: undefined,
  historySearch: undefined,
  historySearchRequest: undefined,
  historySearchLoading: false,
  historySearchRequestId: 0,
  historySearchLimit: 80,
  historyRefLoading: false,
  graphViewportWidth: 0,
  graphViewportHeight: 0,
  graphScrollTop: Number(initialRepositoryState.graphScrollTop) || 0,
  pullMenuOpen: false,
  selectedCommitHash: initialRepositoryState.selectedCommitHash,
  selectedCommitHashes: new Set(initialRepositoryState.selectedCommitHashes || (initialRepositoryState.selectedCommitHash ? [initialRepositoryState.selectedCommitHash] : [])),
  commitSelectionAnchor: initialRepositoryState.commitSelectionAnchor || initialRepositoryState.selectedCommitHash,
  commitRangeDragging: false,
  focusedCommitHash: initialRepositoryState.focusedCommitHash || initialRepositoryState.selectedCommitHash,
  commitDetailsDismissed: initialRepositoryState.commitDetailsDismissed || false,
  commitDetails: undefined,
  commitDetailsLoading: false,
  commitDetailsError: undefined
};
let lastSnapshot = '';
let historySearchTimer;
let previewTimer;
let diffReturn;
let historyDiffContext;
let commitDetailTimer;
let dragAvatar;
let activeLogResize;
let activeLogDetailResize;
let activeCommitDetailResize;
let activeCommitPanelResize;
let activeCommitZoneResize;
let graphResizeObserver;
let observedGraphList;
let graphViewportFrame;
let graphScrollFrame;
let commitScrollTimer;
let renderedRoot;
let checkoutFeedbackTimer;
let commitResizeObserver;
let observedCommitUpper;
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const runningMotion = new Set();
const elementMotion = new WeakMap();
let motionPreferenceFrame;
const motionTiming = { enter: 140, exit: 100, result: 180, easing: 'cubic-bezier(.2,.8,.2,1)' };

function motionEnabled() { return !reducedMotion.matches && !document.hidden; }

function playMotion(element, frames, options) {
  if (!element || !motionEnabled()) return;
  elementMotion.get(element)?.cancel();
  const animation = element.animate(frames, options);
  elementMotion.set(element, animation);
  runningMotion.add(animation);
  const cleanup = () => {
    runningMotion.delete(animation);
    if (elementMotion.get(element) === animation) elementMotion.delete(element);
    if (!runningMotion.size && motionPreferenceFrame !== undefined) {
      cancelAnimationFrame(motionPreferenceFrame);
      motionPreferenceFrame = undefined;
    }
  };
  animation.finished.then(cleanup, cleanup);
  if (motionPreferenceFrame === undefined) motionPreferenceFrame = requestAnimationFrame(watchMotionPreferences);
  return animation;
}

// Embedded browsers can deliver media-query change events after the next paint.
// Check only while a WAAPI transition is active, then stop scheduling frames.
function watchMotionPreferences() {
  motionPreferenceFrame = undefined;
  if (!motionEnabled()) { stopMotion(); return; }
  if (runningMotion.size) motionPreferenceFrame = requestAnimationFrame(watchMotionPreferences);
}

function stopMotion() {
  if (motionPreferenceFrame !== undefined) cancelAnimationFrame(motionPreferenceFrame);
  motionPreferenceFrame = undefined;
  for (const animation of runningMotion) animation.cancel();
  runningMotion.clear();
}
reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) stopMotion(); });
document.addEventListener('visibilitychange', () => {
  document.body.dataset.motionPaused = String(document.hidden);
  if (document.hidden) stopMotion();
});

function transientSurfaces() {
  return new Map(['.branch-popup', '.context-menu', '.commit-toolbar-menu.open', '.sync-menu.open', '.list-menu.open', '.workflow-dialog', '.push-review-dialog:not(.workflow-dialog)', '.operation-failure'].map(selector => {
    const element = app.querySelector(selector);
    return [selector, { element, identity: element?.getAttribute('data-failure-id') || element?.getAttribute('aria-label') }];
  }));
}

function revealSurfaces(previous) {
  if (!motionEnabled()) return;
  for (const [selector, next] of transientSurfaces()) {
    const before = previous.get(selector);
    if (!next.element || before?.element === next.element && before?.identity === next.identity) continue;
    playMotion(next.element, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: selector === '.operation-failure' ? 160 : motionTiming.enter, easing: motionTiming.easing });
  }
}

function closeFailureMotion() {
  const element = app.querySelector('.operation-failure');
  if (element) {
    element.inert = true;
    element.setAttribute('aria-hidden', 'true');
  }
  const start = element ? { opacity: getComputedStyle(element).opacity, transform: getComputedStyle(element).transform } : { opacity: 1, transform: 'none' };
  const animation = playMotion(element, [start, { opacity: 0, transform: 'translateY(-3px)' }],
    { duration: motionTiming.exit, easing: 'ease-in' });
  const finish = () => { if (!ui.failure) render(); };
  if (animation) animation.finished.then(finish, finish);
  else finish();
}

function updateCheckoutFeedback(message) {
  clearTimeout(checkoutFeedbackTimer);
  ui.checkoutPending = false;
  ui.operationMessage = message.phase === 'loading' ? message.message : '';
  if (message.phase !== 'loading' || !['checkout', 'branch'].includes(message.kind)) return;
  const id = ui.operationId, root = ui.snapshot?.root;
  checkoutFeedbackTimer = setTimeout(() => {
    if (!ui.busy || ui.operationId !== id || ui.snapshot?.root !== root) return;
    ui.checkoutPending = true;
    render();
    if (!message.feedbackSurface || message.feedbackSurface === surface) toast(message.message, 'loading');
  }, 120);
}

function changelistMovement(before, after, viewportHeight) {
  if (!before || before.listId === after.listId || !before.width || !before.height || !after.width || !after.height) return undefined;
  const x = before.left - after.left;
  const y = before.top - after.top;
  return (x || y) && Math.abs(y) < viewportHeight ? { x, y } : undefined;
}
const commandKey = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const escapeHtml = (value = '') => String(value)
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&#039;');

const authorGraphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function renderCommitAuthor(author) {
  const name = String(author ?? '').trim().normalize('NFC');
  const words = name.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) || [];
  const initial = word => authorGraphemes.segment(word)[Symbol.iterator]().next().value?.segment || '';
  const cjk = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(words[0] || '');
  const initials = words.length ? (cjk ? initial(words[0]) : (initial(words[0]) + (words.length > 1 ? initial(words.at(-1)) : '')).toUpperCase()) : '?';
  let tone = 0;
  for (const char of name.toLowerCase()) tone = (Math.imul(tone, 31) + char.codePointAt(0)) >>> 0;
  return `<span class="commit-author"><span class="commit-author-avatar" data-tone="${tone % 5}" aria-hidden="true">${escapeHtml(initials)}</span><span class="commit-author-name">${escapeHtml(name || (document.body.dataset.locale === 'zh' ? '未知作者' : 'Unknown author'))}</span></span>`;
}

const iconFor = (kind) => ({ modified: 'M', added: 'A', deleted: 'D', renamed: 'R', untracked: '?', conflict: '!' })[kind] || 'M';
const describeFileState = (status) => ({ '.': 'unchanged', M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', U: 'conflicted', '?': 'untracked' })[status] || 'changed';
function fileStateTitle(change) {
  if (change.kind === 'untracked') return 'New file · Git is not tracking it yet';
  return `Staged: ${describeFileState(change.indexStatus)} · Unstaged: ${describeFileState(change.workingTreeStatus)}`;
}
function hasStagedAndWorkingTreeEdits(change) {
  return change.kind !== 'conflict' && change.kind !== 'untracked' && change.indexStatus !== '.' && change.workingTreeStatus !== '.';
}
function fileStateSummary(change) {
  if (change.kind === 'conflict') return 'Conflict';
  if (change.kind === 'untracked') return 'New file';
  if (hasStagedAndWorkingTreeEdits(change)) return 'Staged + edits';
  if (change.indexStatus !== '.') return 'Staged';
  return ({ deleted: 'Deleted', renamed: 'Renamed', added: 'Added' })[change.kind] || 'Modified';
}
const icon = (name, classes = '') => `<span class="codicon codicon-${name} ${classes}" aria-hidden="true"></span>`;
const relativeTime = (date) => {
  const seconds = Math.floor((Date.now() - new Date(date).getTime()) / 1000);
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`;
  return `${Math.floor(seconds / 86400)}d`;
};
const absoluteTime = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const pad = (part) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};
const updatedLabel = (date) => {
  const relative = relativeTime(date);
  return relative === 'now' ? 'Updated just now' : `Updated ${relative} ago`;
};

function post(type, payload = {}) {
  const origin = ['checkout', 'createBranch', 'checkoutRevision', 'setHistoryRef'].includes(type) ? { root: ui.snapshot?.root } : {};
  vscode.postMessage({ type, ...payload, ...origin });
}
function serializeRepositoryState() {
  return {
    selected: [...ui.selected],
    collapsed: [...ui.collapsed],
    focusedPath: ui.focusedPath,
    historyFile: ui.historyFile,
    changeQuery: ui.changeQuery,
    changeFilter: ui.changeFilter,
    changeSearchOpen: ui.changeSearchOpen,
    commitMessage: ui.commitMessage,
    graphQuery: ui.graphQuery,
    graphPathFilter: ui.graphPathFilter,
    followFile: ui.followFile,
    graphBranchFilter: ui.graphBranchFilter,
    graphAuthorFilter: ui.graphAuthorFilter,
    graphAgeFilter: ui.graphAgeFilter,
    logBranchQuery: ui.logBranchQuery,
    historyFocusMode: ui.historyFocusMode,
    logBranchWidth: ui.logBranchWidth,
    logDetailWidth: ui.logDetailWidth,
    logDetailHeight: ui.logDetailHeight,
    commitMetadataHeight: ui.commitMetadataHeight,
    commitMessageHeight: ui.commitMessageHeight,
    commitPanelLayoutVersion: 2,
    commitZonePercent: ui.commitZonePercent,
    commitZoneResized: ui.commitZoneResized,
    recentCommitsCollapsed: ui.recentCommitsCollapsed,
    changesScrollTop: ui.changesScrollTop,
    recentScrollTop: ui.recentScrollTop,
    branchGroupsExpanded: ui.branchGroupsExpanded,
    collapsedLogBranchFolders: [...ui.collapsedLogBranchFolders],
    graphScrollTop: ui.graphScrollTop,
    selectedCommitHash: ui.selectedCommitHash,
    selectedCommitHashes: [...ui.selectedCommitHashes],
    commitSelectionAnchor: ui.commitSelectionAnchor,
    focusedCommitHash: ui.focusedCommitHash,
    commitDetailsDismissed: ui.commitDetailsDismissed
  };
}

function saveRepositoryState(root = ui.snapshot?.root) {
  if (!root) return;
  repositoryStates[root] = serializeRepositoryState();
}

function persist() {
  const root = ui.snapshot?.root;
  if (!root) return;
  saveRepositoryState(root);
  vscode.setState?.({ activeRoot: root, repositoryStates });
}

function restoreRepositoryState(root, state = {}) {
  const branchWidth = Number(state.logBranchWidth);
  const detailWidth = Number(state.logDetailWidth);
  const detailHeight = Number(state.logDetailHeight);
  const metadataHeight = Number(state.commitMetadataHeight);
  const panelHeight = state.commitPanelLayoutVersion === 2 ? Number(state.commitMessageHeight) : NaN;
  ui.selected = new Set(state.selected || []);
  ui.collapsed = new Set(state.collapsed || []);
  ui.focusedPath = state.focusedPath;
  ui.historyFile = state.historyFile;
  ui.changeQuery = state.changeQuery || '';
  const savedChangeFilter = state.changeFilter || state.changeKindFilter;
  ui.changeFilter = ['all', 'staged', 'worktree', 'modified', 'added', 'deleted', 'renamed', 'untracked', 'conflict'].includes(savedChangeFilter)
    ? savedChangeFilter
    : 'all';
  ui.changeSearchOpen = state.changeSearchOpen === true;
  ui.selectionAnchor = undefined;
  ui.commitMessage = state.commitMessage || '';
  ui.commitReviewOpen = false;
  ui.commitReview = undefined;
  ui.pushReview = undefined;
  ui.pushReviewOrigin = undefined;
  ui.pushPreparing = undefined;
  clearPushCommitPreview(true);
  ui.graphQuery = state.graphQuery || '';
  ui.graphPathFilter = state.graphPathFilter || '';
  ui.followFile = state.followFile === true;
  ui.graphBranchFilter = state.graphBranchFilter || '';
  ui.graphAuthorFilter = state.graphAuthorFilter || '';
  ui.graphAgeFilter = state.graphAgeFilter || 'all';
  ui.historyActionsOpen = false;
  ui.historyFiltersOpen = false;
  ui.logBranchQuery = state.logBranchQuery || '';
  ui.historyFocusMode = state.historyFocusMode === true;
  ui.logBranchWidth = Number.isFinite(branchWidth) ? clamp(branchWidth, LOG_BRANCH_MIN_WIDTH, LOG_BRANCH_MAX_WIDTH) : LOG_BRANCH_DEFAULT_WIDTH;
  ui.logDetailWidth = Number.isFinite(detailWidth) ? clamp(detailWidth, LOG_DETAIL_MIN_WIDTH, LOG_DETAIL_MAX_WIDTH) : LOG_DETAIL_DEFAULT_WIDTH;
  ui.logDetailHeight = Number.isFinite(detailHeight) ? Math.max(LOG_DETAIL_MIN_HEIGHT, detailHeight) : LOG_DETAIL_DEFAULT_HEIGHT;
  ui.commitMetadataHeight = Number.isFinite(metadataHeight) ? Math.max(COMMIT_METADATA_COMPACT_MIN_HEIGHT, metadataHeight) : COMMIT_METADATA_DEFAULT_HEIGHT;
  ui.commitMessageHeight = Number.isFinite(panelHeight)
    ? clamp(panelHeight, COMMIT_PANEL_MIN_HEIGHT, COMMIT_PANEL_MAX_HEIGHT)
    : COMMIT_PANEL_DEFAULT_HEIGHT;
  ui.commitZonePercent = clamp(Number(state.commitZonePercent) || COMMIT_ZONE_DEFAULT_PERCENT, 50, 90);
  ui.commitZoneResized = hasCustomCommitSplit(state);
  ui.recentCommitsCollapsed = state.recentCommitsCollapsed === true;
  ui.changesScrollTop = Number(state.changesScrollTop) || 0;
  ui.recentScrollTop = Number(state.recentScrollTop) || 0;
  clearRecentCommitPreview(true);
  ui.branchGroupsExpanded = {
    local: state.branchGroupsExpanded?.local !== false,
    remote: state.branchGroupsExpanded?.remote !== false,
    tags: state.branchGroupsExpanded?.tags === true
  };
  ui.collapsedLogBranchFolders = new Set(state.collapsedLogBranchFolders || []);
  ui.branchVisibleCounts = { local: BRANCH_PAGE_SIZE, remote: BRANCH_PAGE_SIZE, tags: BRANCH_PAGE_SIZE };
  ui.branchPopupVisibleCounts = { local: BRANCH_PAGE_SIZE, remote: BRANCH_PAGE_SIZE };
  ui.branchPopupRemoteExpanded = false;
  queueGraphScroll(Number(state.graphScrollTop) || 0);
  ui.graphViewportWidth = 0;
  ui.graphViewportHeight = 0;
  resetHistorySearch();
  ui.historyRefLoading = false;
  ui.selectedCommitHash = state.selectedCommitHash;
  ui.selectedCommitHashes = new Set(state.selectedCommitHashes || (state.selectedCommitHash ? [state.selectedCommitHash] : []));
  ui.commitSelectionAnchor = state.commitSelectionAnchor || state.selectedCommitHash;
  ui.commitRangeDragging = false;
  ui.focusedCommitHash = state.focusedCommitHash || state.selectedCommitHash;
  ui.commitDetailsDismissed = state.commitDetailsDismissed || false;
  ui.commitDetails = undefined;
  ui.commitDetailsLoading = false;
  ui.commitDetailsError = undefined;
  ui.branchOpen = false;
  ui.toolbarMenuOpen = false;
  ui.branchQuery = '';
  ui.branchContextMenu = undefined;
  ui.commitContextMenu = undefined;
  ui.fileContextMenu = undefined;
  ui.listMenuId = undefined;
  ui.pullMenuOpen = false;
  repositoryStates[root] = serializeRepositoryState();
}

function historyPath() {
  return ui.followFile ? ui.graphPathFilter : ui.graphPathFilter.trim();
}

function historySearchActive() {
  return Boolean(ui.graphQuery.trim() || historyPath() || ui.graphAuthorFilter.trim() || ui.graphAgeFilter !== 'all');
}

function historySearchScopeKey() {
  return JSON.stringify([ui.snapshot?.root, ui.graphBranchFilter, ui.graphQuery.trim(),
    ui.graphAuthorFilter.trim(), ui.graphAgeFilter, historyPath(), ui.followFile]);
}

function historySearchKey() {
  const snapshot = ui.snapshot;
  const ref = ui.graphBranchFilter;
  const branches = snapshot?.branches || [];
  const tags = snapshot?.tags || [];
  const branch = ref ? branches.find(candidate => candidate.name === ref) : undefined;
  const upstream = branch && branches.find(candidate => candidate.name === branch.upstream);
  const tag = ref && !branch ? tags.find(candidate => candidate.name === ref) : undefined;
  // Search the selected tip (and refresh its outgoing markers), not all refs
  // that happened to move during a background fetch.
  const revision = ref
    ? [branch?.oid || tag?.oid || snapshot?.commits?.[0]?.hash, branch?.upstream, upstream?.oid]
    : [snapshot?.headOid, snapshot?.commits?.[0]?.hash,
        branches.map(candidate => [candidate.name, candidate.oid, candidate.upstream]),
        tags.map(candidate => [candidate.name, candidate.oid])];
  return JSON.stringify([historySearchScopeKey(), revision]);
}

function resetHistorySearch() {
  ui.graphLoadingMore = false;
  ui.historyPageBaseline = undefined;
  ui.historyPageError = undefined;
  clearTimeout(historySearchTimer);
  ui.historySearch = undefined;
  ui.historySearchRequest = undefined;
  ui.historySearchError = undefined;
  ui.historySearchLoading = false;
  ui.historySearchLimit = 80;
}

function requestHistorySearch(reset = true, delay = 160) {
  if (reset) {
    resetHistorySearch();
    queueGraphScroll(0);
  }
  if (surface !== 'history' || !ui.snapshot || !historySearchActive()) return;
  clearTimeout(historySearchTimer);
  const requestId = ++ui.historySearchRequestId;
  // Advance the limit only when this page actually arrives. A refresh or retry
  // while paging must ask for the same range, even if Git failed last time.
  const limit = ui.historySearchLimit + (ui.graphLoadingMore ? 80 : 0);
  ui.historySearchRequest = { id: requestId, scopeKey: historySearchScopeKey(), key: historySearchKey(), limit };
  ui.historySearchLoading = true;
  ui.historySearchError = undefined;
  const payload = { requestId, limit, filters: {
    query: ui.graphQuery, path: ui.graphPathFilter, followFile: ui.followFile, author: ui.graphAuthorFilter,
    age: ui.graphAgeFilter, ref: ui.graphBranchFilter
  } };
  render();
  historySearchTimer = setTimeout(() => post('searchHistory', payload), delay);
}

function isCurrentHistorySearch(message) {
  const pending = ui.historySearchRequest;
  return ui.historySearchLoading && pending?.id === message.requestId &&
    message.root === ui.snapshot?.root && historySearchActive() &&
    pending.scopeKey === historySearchScopeKey() && pending.key === historySearchKey();
}

function bindHistorySearchInput(input, field) {
  if (!input || input.__ideaGitListeners) return;
  input.__ideaGitListeners = new Set([field]);
  const apply = () => {
    if (!input.isConnected || ui[field] === input.value) return;
    if (field === 'graphPathFilter') ui.followFile = false;
    ui[field] = input.value;
    persist();
    requestHistorySearch();
    if (!historySearchActive()) { reconcileHistorySelection(); render(); }
  };
  input.addEventListener('compositionstart', () => { input.__kivoHistoryComposing = true; });
  input.addEventListener('input', (event) => {
    if (!event.isComposing && !input.__kivoHistoryComposing) apply();
  });
  input.addEventListener('compositionend', () => {
    input.__kivoHistoryComposing = false;
    apply();
  });
}

let scopedHistory;
function graphCommits() {
  if (historySearchActive()) return ui.historySearch?.scopeKey === historySearchScopeKey() ? ui.historySearch.commits : [];
  const commits = ui.snapshot?.commits ?? [];
  const ref = ui.graphBranchFilter;
  if (!ref) return commits;
  if (scopedHistory?.source === commits && scopedHistory.ref === ref) return scopedHistory.commits;
  const reachable = reachableCommitHashes(commits, ref);
  const scoped = commits.filter((commit) => reachable.has(commit.hash));
  scopedHistory = { source: commits, ref, commits: scoped };
  return scoped;
}

function reconcileHistorySelection() {
  if (surface !== 'history' || !ui.snapshot || ui.historyRefLoading || ui.historySearchLoading) return;
  const commits = graphCommits();
  const visibleHashes = new Set(commits.map(commit => commit.hash));
  ui.selectedCommitHashes = new Set([...ui.selectedCommitHashes].filter(hash => visibleHashes.has(hash)));
  if (!visibleHashes.has(ui.commitSelectionAnchor)) ui.commitSelectionAnchor = undefined;
  if (commits.some((commit) => commit.hash === ui.selectedCommitHash)) {
    if (!ui.commitDetails && !ui.commitDetailsLoading && !ui.commitDetailsError && !ui.commitDetailsDismissed) {
      ui.commitDetailsLoading = true;
      postCommitDetails(ui.selectedCommitHash, false);
    }
    return;
  }
  clearTimeout(commitDetailTimer);
  ui.selectedCommitHash = undefined;
  ui.selectedCommitHashes.clear();
  ui.commitSelectionAnchor = undefined;
  ui.focusedCommitHash = undefined;
  ui.commitDetails = undefined;
  ui.commitDetailsError = undefined;
  ui.commitDetailsLoading = false;
  if (!ui.commitDetailsDismissed && commits[0]) {
    ui.selectedCommitHash = commits[0].hash;
    ui.focusedCommitHash = commits[0].hash;
    ui.selectedCommitHashes.add(commits[0].hash);
    ui.commitSelectionAnchor = commits[0].hash;
    ui.commitDetailsLoading = true;
    postCommitDetails(commits[0].hash, false);
  }
}

function setHistoryRef(branch) {
  if (ui.graphBranchFilter === branch) return;
  ui.graphBranchFilter = branch;
  queueGraphScroll(0);
  ui.historyRefLoading = true;
  resetHistorySearch();
  clearTimeout(commitDetailTimer);
  ui.selectedCommitHash = undefined;
  ui.selectedCommitHashes.clear();
  ui.commitSelectionAnchor = undefined;
  ui.focusedCommitHash = undefined;
  ui.commitDetails = undefined;
  ui.commitDetailsLoading = false;
  persist();
  render();
  post('setHistoryRef', { branch });
}

function graphWidthBudget() {
  if (!ui.graphViewportWidth) return GRAPH_MAX_WIDTH;
  const width = ui.graphViewportWidth;
  return clamp(width * .22, GRAPH_MIN_WIDTH, GRAPH_MAX_WIDTH);
}

let historyGraphMetrics;
function graphLayoutFor(commits) {
  const maximumWidth = Math.floor(graphWidthBudget());
  if (historyGraphMetrics?.commits === commits && historyGraphMetrics.maximumWidth === maximumWidth) return historyGraphMetrics.graph;
  const graph = globalThis.KivoGraphLayout.layout(commits, { maximumWidth });
  historyGraphMetrics = { commits, maximumWidth, graph };
  return graph;
}

// Cache measured heights for the current repository and column geometry;
// unseen commits start at the minimum row size until mounted.
const graphRowHeights = new Map();
let graphRowGeometry;
let graphOffsetCache;
function graphOffsets(commits) {
  const geometry = JSON.stringify([ui.snapshot?.root, ui.graphViewportWidth, graphLayoutFor(commits).graphWidth]);
  if (geometry !== graphRowGeometry) {
    graphRowGeometry = geometry;
    graphRowHeights.clear();
    graphOffsetCache = undefined;
  }
  if (graphOffsetCache?.commits === commits) return graphOffsetCache.offsets;
  const offsets = [0];
  for (const commit of commits) offsets.push(offsets.at(-1) + (graphRowHeights.get(commit.hash) ?? GRAPH_ROW_HEIGHT));
  graphOffsetCache = { commits, offsets };
  return offsets;
}

function graphIndexAt(offsets, position) {
  let low = 0;
  let high = offsets.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (offsets[mid] <= position) low = mid;
    else high = mid - 1;
  }
  return Math.min(low, offsets.length - 2);
}

function graphRenderWindow(commits) {
  if (commits.length <= GRAPH_UNWINDOWED_FIRST_PAGE ||
      commits.length <= GRAPH_UNWINDOWED_LIMIT && graphLayoutFor(commits).laneCount <= GRAPH_UNWINDOWED_LANES) {
    return { start: 0, end: commits.length, topSpacer: 0, bottomSpacer: 0 };
  }
  const offsets = graphOffsets(commits);
  const top = ui.graphScrollTop;
  const bottom = top + (ui.graphViewportHeight || GRAPH_ROW_HEIGHT * 18);
  const start = Math.max(0, graphIndexAt(offsets, top) - GRAPH_VIRTUAL_OVERSCAN);
  const end = Math.min(commits.length, graphIndexAt(offsets, bottom) + 1 + GRAPH_VIRTUAL_OVERSCAN);
  return { start, end, topSpacer: offsets[start], bottomSpacer: offsets.at(-1) - offsets[end] };
}

// Distinguish intentional moves (reset, reveal, re-anchor) from the position
// cached by scroll events, which can lag behind the live browser viewport.
let graphScrollTargetPending = false;
function queueGraphScroll(top) {
  ui.graphScrollTop = top;
  graphScrollTargetPending = true;
}

function restoreGraphScroll(scrollTop) {
  if (!Number.isFinite(scrollTop)) return;
  const list = app.querySelector('[data-graph-list]');
  if (list && Math.abs(list.scrollTop - scrollTop) > .5) list.scrollTop = scrollTop;
  ui.graphScrollTop = list?.scrollTop ?? scrollTop;
  // A clamped restore can leave the range stale without emitting a scroll event.
  if (list) scheduleGraphWindow(list);
}

function requestMoreHistory(scrollTop, explicit = false) {
  const hasMore = historySearchActive() ? ui.historySearch?.hasMore : ui.snapshot?.commitsHasMore;
  if (!hasMore || ui.graphLoadingMore || ui.historyRefLoading || ui.historySearchLoading || ui.busy || (!explicit && ui.historyPageError)) return false;
  ui.graphLoadingMore = true;
  ui.historyPageError = undefined;
  if (historySearchActive()) {
    requestHistorySearch(false, 0);
    return true;
  }
  ui.historyPageBaseline = ui.snapshot.commits.length;
  render();
  post('loadMoreCommits', { root: ui.snapshot.root, ref: ui.graphBranchFilter, requestId: ++ui.historyPageRequestId });
  return true;
}

// If a page arrives while the footer is visible, show where reading resumes.
// Never scroll to an offscreen prefetch or mark a new HEAD as an older page.
function highlightHistoryAppend(previous) {
  if (!previous?.length || !motionEnabled()) return;
  const commits = graphCommits();
  const index = previous.length;
  if (!commits[index] || commits[index - 1].hash !== previous[index - 1].hash) return;
  const list = app.querySelector('[data-graph-list]');
  const row = list?.querySelector(`[data-commit][aria-posinset="${index + 1}"]`);
  if (!row || row.dataset.commit !== commits[index].hash) return;
  const bounds = row.getBoundingClientRect();
  const viewport = list.getBoundingClientRect();
  if (bounds.top >= viewport.bottom || bounds.bottom <= viewport.top) return;
  playMotion(row, [
    { backgroundColor: 'color-mix(in srgb, var(--vscode-focusBorder, var(--accent)) 22%, transparent)' },
    { backgroundColor: 'transparent' }
  ], { duration: 680, easing: 'ease-out' });
}

function requestOlderHistoryForHash() {
  if (historySearchActive()) { requestHistorySearch(true, 0); return true; }
  const hashPrefix = ui.graphQuery.trim().toLowerCase();
  if (surface !== 'history' || !/^[0-9a-f]{4,64}$/.test(hashPrefix)) return false;
  const snapshot = ui.snapshot;
  if (!snapshot?.commitsHasMore || snapshot.commits.some((commit) => commit.hash.toLowerCase().startsWith(hashPrefix))) return false;
  return requestMoreHistory(ui.graphScrollTop);
}

function syncGraphViewport(list) {
  if (!list?.isConnected) return;
  const nextWidth = Math.round(list.clientWidth);
  const nextHeight = Math.round(list.clientHeight);
  if (!nextWidth || !nextHeight) return;
  const viewportChanged = nextWidth !== ui.graphViewportWidth || nextHeight !== ui.graphViewportHeight;
  const commits = graphCommits();
  const rows = [...list.querySelectorAll('[data-commit]')].map(row => [row.dataset.commit, row.getBoundingClientRect().height]);
  const anchor = captureReadingAnchor(list, '[data-commit]');
  ui.graphViewportWidth = nextWidth;
  ui.graphViewportHeight = nextHeight;
  graphOffsets(commits); // Validate the geometry before recording measurements.
  let measured = false;
  for (const [hash, height] of rows) {
    if (height < GRAPH_ROW_HEIGHT || height === (graphRowHeights.get(hash) ?? GRAPH_ROW_HEIGHT)) continue;
    if (height === GRAPH_ROW_HEIGHT) graphRowHeights.delete(hash);
    else graphRowHeights.set(hash, height);
    measured = true;
  }
  if (!viewportChanged && !measured) return;
  if (measured) graphOffsetCache = undefined;
  const index = anchor ? commits.findIndex(commit => commit.hash === anchor.key) : -1;
  queueGraphScroll(index >= 0 ? Math.max(0, graphOffsets(commits)[index] - anchor.offset) : list.scrollTop);
  render();
}

function scheduleGraphViewportWidth(list) {
  if (graphViewportFrame) cancelAnimationFrame(graphViewportFrame);
  graphViewportFrame = requestAnimationFrame(() => {
    graphViewportFrame = undefined;
    syncGraphViewport(list);
  });
}

function bindGraphViewport() {
  const list = app.querySelector('[data-graph-list]');
  if (!list) {
    graphResizeObserver?.disconnect();
    graphResizeObserver = undefined;
    observedGraphList = undefined;
    return;
  }
  if (typeof ResizeObserver !== 'undefined' && observedGraphList !== list) {
    graphResizeObserver?.disconnect();
    graphResizeObserver = new ResizeObserver(() => scheduleGraphViewportWidth(list));
    graphResizeObserver.observe(list);
    observedGraphList = list;
  }
  scheduleGraphViewportWidth(list);
}

function onGraphScroll(event) {
  const list = event.currentTarget;
  const scrollTop = list.scrollTop;
  ui.graphScrollTop = scrollTop;
  const rendered = list.querySelector?.('[data-graph-window]');
  if (rendered?.getBoundingClientRect && Number(list.getAttribute('aria-setsize')) > Number(rendered.dataset.windowEnd) - Number(rendered.dataset.windowStart)) {
    // Momentum or a scrollbar jump can move into an estimated spacer before
    // the queued frame. Only pay for a synchronous window swap in that case.
    const viewport = list.getBoundingClientRect();
    const bounds = rendered.getBoundingClientRect();
    const historyEnd = list.querySelector('.graph-load-sentinel')?.getBoundingClientRect().top ?? viewport.bottom;
    if (bounds.top > viewport.top + 1 || bounds.bottom < Math.min(viewport.bottom, historyEnd) - 1) render();
  }
  scheduleGraphWindow(list);
  prefetchHistory(list);
}

function prefetchHistory(list) {
  const scrollTop = list.scrollTop;
  // Fetch before the reader runs out of rows. Bound the lookahead on tall displays.
  const remaining = list.scrollHeight - list.clientHeight - scrollTop;
  if (scrollTop > 0 && remaining <= Math.min(list.clientHeight * 1.5, GRAPH_ROW_HEIGHT * 24)) {
    requestMoreHistory(scrollTop);
  }
}

function scheduleGraphWindow(list) {
  if (graphScrollFrame !== undefined) return;
  graphScrollFrame = requestAnimationFrame(() => {
    graphScrollFrame = undefined;
    if (!list.isConnected) return;
    // Read the live position, even when the model already has the same value.
    ui.graphScrollTop = list.scrollTop;
    const rendered = list.querySelector('[data-graph-window]');
    if (!rendered) return;
    const range = graphRenderWindow(graphCommits());
    if (range.start !== Number(rendered.dataset.windowStart) || range.end !== Number(rendered.dataset.windowEnd)) render();
  });
}

function reachableCommitHashes(commits, branch) {
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const queue = commits
    .filter((commit) => (commit.refs || []).some((ref) => ref.name === branch))
    .map((commit) => commit.hash);
  const reachable = new Set(queue);
  while (queue.length) {
    const hash = queue.pop();
    const commit = byHash.get(hash);
    for (const parent of commit?.parents || []) {
      if (!byHash.has(parent) || reachable.has(parent)) continue;
      reachable.add(parent);
      queue.push(parent);
    }
  }
  return reachable;
}

function postCommitDetails(hash, immediate = true) {
  clearTimeout(commitDetailTimer);
  const request = () => {
    if (ui.selectedCommitHash === hash) post('commitDetails', { hash });
  };
  if (immediate) request();
  else commitDetailTimer = setTimeout(request, 90);
}

function revealGraphCommit(hash) {
  if (surface !== 'history') return undefined;
  const commits = graphCommits();
  const index = commits.findIndex((commit) => commit.hash === hash);
  if (index < 0) return undefined;
  const list = app.querySelector('[data-graph-list]');
  const viewportHeight = list?.clientHeight || ui.graphViewportHeight || GRAPH_ROW_HEIGHT * 18;
  const currentTop = list?.scrollTop ?? ui.graphScrollTop;
  const offsets = graphOffsets(commits);
  const rowTop = offsets[index];
  const rowBottom = offsets[index + 1];
  const viewportBottom = currentTop + viewportHeight;
  const maximum = Math.max(0, offsets.at(-1) - viewportHeight);
  const nextTop = rowTop < currentTop
    ? rowTop
    : rowBottom > viewportBottom
      ? rowBottom - viewportHeight
      : currentTop;
  queueGraphScroll(clamp(nextTop, 0, maximum));
  return ui.graphScrollTop;
}

function selectCommit(hash, { focus = false, immediate = true, toggle = false, range = false, preserveSelection = false } = {}) {
  if (!hash) return;
  const commits = graphCommits();
  if (!commits.some(commit => commit.hash === hash)) return;
  if (range) {
    const anchor = commits.findIndex(commit => commit.hash === ui.commitSelectionAnchor);
    const end = commits.findIndex(commit => commit.hash === hash);
    if (!toggle) ui.selectedCommitHashes.clear();
    if (anchor < 0) ui.commitSelectionAnchor = hash;
    for (const commit of commits.slice(Math.min(anchor < 0 ? end : anchor, end), Math.max(anchor < 0 ? end : anchor, end) + 1)) ui.selectedCommitHashes.add(commit.hash);
  } else if (toggle) {
    ui.selectedCommitHashes.has(hash) ? ui.selectedCommitHashes.delete(hash) : ui.selectedCommitHashes.add(hash);
    ui.commitSelectionAnchor = hash;
  } else if (!preserveSelection) {
    ui.selectedCommitHashes = new Set([hash]);
    ui.commitSelectionAnchor = hash;
  }
  const activeHash = ui.selectedCommitHashes.has(hash) ? hash : commits.find(commit => ui.selectedCommitHashes.has(commit.hash))?.hash;
  const revealScrollTop = focus ? revealGraphCommit(hash) : undefined;
  const detailsChanged = ui.selectedCommitHash !== activeHash;
  ui.selectedCommitHash = activeHash;
  ui.focusedCommitHash = hash;
  if (detailsChanged) {
    clearTimeout(commitDetailTimer);
    ui.commitDetails = undefined;
    ui.commitDetailsError = undefined;
  }
  ui.commitDetailsLoading = Boolean(activeHash && (detailsChanged || !ui.commitDetails));
  ui.commitDetailsDismissed = !activeHash;
  persist();
  render();
  if (focus) {
    restoreGraphScroll(revealScrollTop);
    const row = [...app.querySelectorAll('[data-commit]')].find((item) => item.dataset.commit === hash);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  }
  if (activeHash && (detailsChanged || !ui.commitDetails)) postCommitDetails(activeHash, immediate);
}

function selectedHistoryCommits() {
  return graphCommits().filter(commit => ui.selectedCommitHashes.has(commit.hash));
}

function compareSelectedCommits() {
  const selected = selectedHistoryCommits();
  if (selected.length !== 2) return;
  // History normally shows newer commits first. Use the lower graph row as the
  // initial left side; the explicit Swap control also covers divergent refs.
  requestWorkflow('compareCommits', { hashes: selected.map(commit => commit.hash).reverse() });
}

function cherryPickUnavailable() {
  const selected = selectedHistoryCommits();
  return ui.busy ? 'A Git operation is running' : ui.snapshot.operation ? 'Finish the current Git operation first'
    : ui.snapshot.branch === '(detached)' ? 'Checkout a local branch first' : selected.length > 200 ? 'Select at most 200 commits'
      : selected.some(commit => commit.parents.length > 1) ? 'Merge commits need a mainline parent; select ordinary commits' : !selected.length ? 'Select commits first' : '';
}

function changeSelection() {
  return KivoChangeSelection.model(ui.snapshot, { filter: ui.changeFilter, query: ui.changeQuery, collapsed: ui.collapsed, selected: ui.selected });
}

function orderedPaths() {
  return changeSelection().visiblePaths;
}

function setSelection(path, checked, range = false) {
  if (ui.busy) return;
  const paths = orderedPaths();
  const anchorIndex = range ? paths.indexOf(ui.selectionAnchor) : -1;
  const affected = range ? KivoChangeSelection.range(paths, ui.selectionAnchor, path) : [path];
  for (const affectedPath of affected) checked ? ui.selected.add(affectedPath) : ui.selected.delete(affectedPath);
  if (!range || anchorIndex < 0) ui.selectionAnchor = path;
  persist();
}

function postDiff(button, preview = false) {
  if (!preview) rememberDiffReturn('data-diff', button.dataset.diff);
  post('openDiff', {
    path: button.dataset.diff,
    originalPath: button.dataset.originalPath || undefined,
    kind: button.dataset.kind,
    preview
  });
}

function rememberDiffReturn(attribute, path, commit) {
  diffReturn = { root: ui.snapshot?.root, attribute, path, commit, left: false };
}

window.addEventListener('blur', () => {
  if (diffReturn) diffReturn.left = true;
});
window.addEventListener('focus', () => {
  const origin = diffReturn;
  if (!origin?.left) return;
  // Let a click that activates the webview choose its own target first.
  requestAnimationFrame(() => {
    if (diffReturn !== origin) return;
    diffReturn = undefined;
    if (document.activeElement !== document.body || origin.root !== ui.snapshot?.root ||
        (origin.commit && origin.commit !== ui.selectedCommitHash)) return;
    const button = fileButton(origin.attribute, origin.path);
    if (button?.getClientRects().length && !button.closest('[inert]')) button.focus({ preventScroll: true });
  });
});
document.addEventListener('pointerdown', () => { diffReturn = undefined; }, true);
document.addEventListener('focusin', event => {
  if (diffReturn && event.target.getAttribute?.(diffReturn.attribute) !== diffReturn.path) diffReturn = undefined;
});

function focusFile(path) {
  ui.focusedPath = path;
  persist();
  render();
  requestAnimationFrame(() => app.querySelectorAll('[data-diff]').forEach((button) => {
    if (button.dataset.diff === path) button.focus();
  }));
}

function moveOptimistically(paths, targetId) {
  const target = ui.snapshot?.changelists.find((list) => list.id === targetId);
  if (!target) return false;
  const moving = new Set(paths);
  const moved = [];
  for (const list of ui.snapshot.changelists) {
    if (list.id === targetId) continue;
    const remaining = [];
    for (const change of list.changes) moving.has(change.path) ? moved.push(change) : remaining.push(change);
    list.changes = remaining;
  }
  if (!moved.length) return false;
  target.changes.push(...moved);
  render();
  return true;
}

function clearDragFeedback() {
  app.querySelectorAll('.dragging, .drag-over').forEach((node) => node.classList.remove('dragging', 'drag-over'));
  dragAvatar?.remove();
  dragAvatar = undefined;
}

// Keep the actual controls alive across snapshots: input focus, selection and scroll
// are browser state, not something a fresh innerHTML string can reproduce reliably.
function fileButton(attribute, path) {
  return path ? app.querySelector(`[${attribute}="${CSS.escape(path)}"]`) : undefined;
}

function rememberHistoryFile(button) {
  const hash = ui.selectedCommitHash;
  if (!hash) return;
  const path = button.dataset.commitFile;
  if (ui.historyFile?.hash === hash && ui.historyFile.path === path) return;
  const previous = app.querySelector('[data-commit-file][tabindex="0"]');
  if (previous && previous !== button) {
    previous.tabIndex = -1;
    previous.removeAttribute('aria-current');
  }
  button.tabIndex = 0;
  button.setAttribute('aria-current', 'true');
  ui.historyFile = { hash, path };
  persist();
}

function keyFor(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  if (node.id) return `id:${node.id}`;
  if (node.dataset.failureId) return `failure:${node.dataset.failureId}`;
  if (node.dataset.path) return `file:${node.dataset.path}`;
  if (node.dataset.commitFile) return `history-file:${node.dataset.commitFile}`;
  if (node.dataset.listId && node.classList.contains('changelist')) return `list:${node.dataset.listId}`;
  if (node.dataset.checkout) return `branch:${node.dataset.checkout}`;
  if (node.dataset.hash) return `commit:${node.dataset.hash}`;
  return null;
}

function interactionIdentity(node) {
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  return [...node.attributes]
    .filter(({ name }) => (name.startsWith('data-') && !name.startsWith('data-px-')) || name === 'role')
    .map((attribute) => `${attribute.name}=${attribute.value}`)
    .sort()
    .join('|');
}

function patchNode(current, desired, pool) {
  if (current.nodeType === Node.TEXT_NODE) {
    if (current.textContent !== desired.textContent) current.textContent = desired.textContent;
    return;
  }
  if (current.nodeType !== Node.ELEMENT_NODE) return;
  for (const attribute of [...current.attributes]) {
    if (attribute.name === 'data-bound') continue;
    if (!desired.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
  }
  for (const attribute of desired.attributes) {
    if (attribute.name === 'value' && current.__kivoHistoryComposing) continue;
    if (current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name, attribute.value);
    // The Webview CSP rejects style attributes in HTML and setAttribute.
    // Apply numeric lengths via CSSOM during the patch, before any scroll reads.
    if (attribute.name.startsWith('data-px-') && Number.isFinite(Number(attribute.value))) {
      current.style.setProperty('--' + attribute.name.slice('data-px-'.length), Number(attribute.value) + 'px');
    }
  }
  if (current.hasAttribute('data-zone-percent')) current.style.flexBasis = Number(current.dataset.zonePercent) + '%';
  if (current.hasAttribute('data-glyph-family')) {
    current.style.fontFamily = current.dataset.glyphFamily;
    current.style.color = current.dataset.glyphColor || '';
    current.style.fontSize = current.dataset.glyphSize || '';
  }
  const desiredChildren = [...desired.childNodes];
  for (let index = 0; index < desiredChildren.length; index += 1) {
    const wanted = desiredChildren[index];
    const key = keyFor(wanted);
    let child = key ? pool.get(key) : current.childNodes[index];
    if (child && (child.nodeType !== wanted.nodeType || child.nodeName !== wanted.nodeName || (keyFor(child) && keyFor(child) !== key) ||
        (child.__ideaGitListeners && interactionIdentity(child) !== interactionIdentity(wanted)))) child = null;
    if (!child) child = wanted.cloneNode(true);
    if (child !== current.childNodes[index]) current.insertBefore(child, current.childNodes[index] || null);
    if (child !== wanted) patchNode(child, wanted, pool);
    if (key) pool.delete(key);
  }
  while (current.childNodes.length > desiredChildren.length) current.lastChild.remove();
  // The value attribute does not update a control after the user has edited it.
  // Write only changed model values, so ordinary renders retain the live caret.
  if (!current.__kivoHistoryComposing && (current.nodeName === 'INPUT' && current.type !== 'file' || current.nodeName === 'SELECT') && current.value !== desired.value) {
    current.value = desired.value;
  }
}

function patchApp(html) {
  // Patch the app root against the same element shape. Using a generic div here
  // would strip #app on the first snapshot and collapse the flex-height tool
  // window after every webview reload.
  const previousSurfaces = transientSurfaces();
  const target = document.createElement('main');
  target.id = 'app';
  target.innerHTML = html;
  const graphList = app.querySelector('[data-graph-list]');
  const sameRepository = app.querySelector('[data-root]')?.dataset.root === ui.snapshot?.root;
  const detailChanged = !sameRepository || (app.querySelector('#kivo-log-details')?.dataset.detailCommit || '') !== (ui.selectedCommitHash || '');
  const activeElement = document.activeElement;
  const focusedCommit = sameRepository && activeElement?.closest('[data-commit]')?.dataset.commit;
  const focusedChange = sameRepository && activeElement?.dataset.diff;
  const focusedHistoryFile = !detailChanged && activeElement?.dataset.commitFile;
  const regions = [
    ['#kivo-commit-changes', '[data-path]'],
    ['#kivo-recent-list', '[data-hash]'],
    ...(!detailChanged ? [['#kivo-log-details', ''], ['#kivo-log-details .commit-files-panel', '[data-commit-file]']] : [])
  ];
  const reading = sameRepository ? regions.map(([selector, rows]) => {
    const list = app.querySelector(selector);
    return { list, top: list?.scrollTop || 0, anchor: rows && captureReadingAnchor(list, rows) };
  }) : [];
  const poolSelector = '[id], [data-path], [data-list-id], [data-checkout], [data-hash], [data-failure-id]';
  const pool = new Map([...app.querySelectorAll(detailChanged ? poolSelector : `${poolSelector}, [data-commit-file]`)].map(node => [keyFor(node), node]));
  const before = new Map();
  if (motionEnabled()) {
    const destinations = new Map([...target.querySelectorAll('.file-row')].filter((row) => !row.closest('.collapsed')).map((row) => [row.dataset.path, row.dataset.listId]));
    for (const row of app.querySelectorAll('.file-row')) {
      const destination = destinations.get(row.dataset.path);
      if (!destination || destination === row.dataset.listId || row.closest('.collapsed')) continue;
      const rect = row.getBoundingClientRect();
      before.set(row.dataset.path, { listId: row.dataset.listId, left: rect.left, top: rect.top, width: rect.width, height: rect.height });
    }
  }
  patchNode(app, target, pool);
  if (detailChanged) {
    // Reused DOM keeps scroll on refresh, but a different commit is a new read.
    const detail = app.querySelector('#kivo-log-details');
    if (detail) {
      detail.scrollTop = 0;
      for (const pane of detail.querySelectorAll('.commit-metadata, .commit-files-panel')) pane.scrollTop = 0;
    }
  }
  revealSurfaces(previousSurfaces);
  if (focusedCommit && document.activeElement === document.body) {
    const row = app.querySelector(`[data-commit="${CSS.escape(focusedCommit)}"]`);
    if (row && !row.closest('[inert]')) row.focus({ preventScroll: true });
  }
  if (sameRepository && activeElement?.id === 'kivo-history-page-more' && document.activeElement === document.body) {
    (app.querySelector('#kivo-history-page-more') || app.querySelector('#kivo-history-page-end'))?.focus({ preventScroll: true });
  }
  // DOM changes must not rewind a newer wheel/trackpad position on a later frame.
  if (graphList?.isConnected && Math.abs(graphList.scrollTop - ui.graphScrollTop) > .5) {
    graphList.scrollTop = ui.graphScrollTop;
    if (Math.abs(graphList.scrollTop - ui.graphScrollTop) > .5) {
      ui.graphScrollTop = graphList.scrollTop;
      scheduleGraphWindow(graphList);
    }
  }
  for (const { list, top, anchor } of reading) {
    if (!list?.isConnected) continue;
    list.scrollTop = top;
    restoreReadingAnchor(list, anchor);
  }
  if (document.activeElement === document.body) {
    // Moving a keyed row (for example when a changelist refresh reorders it)
    // can still drop DOM focus. Restore it only for the same repository/commit.
    const file = focusedChange ? fileButton('data-diff', focusedChange)
      : fileButton('data-commit-file', focusedHistoryFile);
    if (file?.getClientRects().length && !file.closest('[inert]')) file.focus({ preventScroll: true });
  }
  if (!sameRepository) {
    const changes = app.querySelector('#kivo-commit-changes');
    const recent = app.querySelector('#kivo-recent-list');
    if (changes) changes.scrollTop = ui.changesScrollTop;
    if (recent) recent.scrollTop = ui.recentScrollTop;
  }
  if (before.size && motionEnabled()) {
    for (const row of app.querySelectorAll('.file-row')) {
      const old = before.get(row.dataset.path);
      if (!old) continue;
      const next = row.getBoundingClientRect();
      const movement = changelistMovement(old, { listId: row.dataset.listId, left: next.left, top: next.top, width: next.width, height: next.height }, window.innerHeight);
      if (movement) playMotion(row, [
        { transform: `translate(${movement.x}px, ${movement.y}px)` }, { transform: 'translate(0, 0)' }
      ], { duration: 180, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
  }
}

function captureReadingAnchor(list, selector) {
  if (!list || list.scrollTop <= 0) return undefined;
  const viewport = list.getBoundingClientRect();
  for (const row of list.querySelectorAll(selector)) {
    const bounds = row.getBoundingClientRect();
    if (bounds.bottom > viewport.top + 1 && bounds.top < viewport.bottom) {
      return { key: row.dataset.path || row.dataset.hash || row.dataset.commitFile, offset: bounds.top - viewport.top };
    }
  }
  return undefined;
}

function restoreReadingAnchor(list, anchor) {
  if (!anchor) return;
  const row = [...list.querySelectorAll('[data-path], [data-hash], [data-commit-file]')].find(row => (row.dataset.path || row.dataset.hash || row.dataset.commitFile) === anchor.key);
  if (row) list.scrollTop += row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.offset;
}

function renderRepositoryLoading() {
  return `<section class="repository-loading" aria-busy="true" role="status"><span class="repository-loading-label">${icon('loading', 'codicon-modifier-spin')} Reading repository…</span><div class="skeleton-heading" aria-hidden="true"></div><div class="skeleton-list" aria-hidden="true">${Array.from({ length: 8 }, () => '<div class="skeleton-row"><span></span><i></i></div>').join('')}</div><div class="skeleton-message" aria-hidden="true"></div></section>`;
}

function recentCommitTime(date) {
  const value = new Date(date);
  const today = new Date();
  return value.toDateString() === today.toDateString()
    ? absoluteTime(date).split(' ')[1]?.slice(0, 5) || '—'
    : absoluteTime(date).slice(5, 10);
}

function renderRepositoryEmpty() {
  const hasError = Boolean(ui.emptyMessage) && !ui.repositoryUnavailable;
  const canInitialize = ui.repositoryUnavailable && ui.canInitializeRepository;
  const title = hasError ? 'Could not read repository' : canInitialize ? 'Set up Git for this folder' : 'Open a Git repository';
  const description = hasError
    ? 'Retry to read the repository. Open the details below if the problem continues.'
    : canInitialize
      ? `${ui.emptyWorkspaceName || 'This folder'} is not a Git repository yet. Initialize it here, or open or clone an existing repository.`
      : 'Open a folder with a Git repository, or clone one to start reviewing changes.';
  const actions = hasError
    ? `<button class="primary-button" data-action="refresh">${icon('refresh')}<span>Retry</span></button>`
    : `${canInitialize ? `<button class="primary-button" data-action="initialize-repository">${icon('repo')}<span>Initialize Repository</span></button>` : ''}<button ${canInitialize ? '' : 'class="primary-button"'} data-action="open-folder">${icon('folder-opened')}<span>Open Folder</span></button><button data-action="clone-repository">${icon('git-clone')}<span>Clone Repository</span></button>`;
  return `<section class="empty-state" role="${hasError ? 'alert' : 'status'}"><div class="empty-mark">${icon(hasError ? 'error' : 'repo')}</div><h2>${title}</h2><p>${escapeHtml(description)}</p><div class="empty-state-actions">${actions}</div>${ui.emptyMessage ? `<details class="empty-state-details"><summary>Details</summary><pre>${escapeHtml(ui.emptyMessage)}</pre></details>` : ''}</section>`;
}

function renderOperationFailure() {
  const failure = ui.failure;
  if (!failure || failure.root !== ui.snapshot?.root) return '';
  const text = worktreeText;
  const labels = { openWorktree: text('Open worktree', '打开工作树'), reviewWorktree: text('Review delivery', '审阅交付'), stashes: text('View saved changes', '查看已保存改动'), changes: text('Open Changes', '查看改动'), details: text('View log', '查看日志'), copy: text('Copy details', '复制详情'), refresh: text('Refresh', '刷新'), retryFetch: text('Fetch remotes', '抓取远程更新'), setUpstream: text('Choose upstream', '选择上游'), viewBranch: text('View branch history', '查看分支历史'), retryCheckout: text('Retry switch', '重试切换') };
  const sync = failure.sync;
  const remainder = failure.stashRemainder;
  const blockers = failure.checkoutBlockers;
  const stage = !sync ? '' : sync.fetched ? text('Fetch completed', '抓取已完成') : sync.phase === 'fetch' ? text('Fetch did not complete', '抓取未完成') : sync.phase === 'preflight' ? text('Blocked before fetch', '抓取前已拦截') : text('Integration stopped', '整合已停止');
  return `<section class="operation-failure" role="region" aria-live="polite" aria-label="Last Git operation issue" data-failure-id="${failure.id}">
    <div class="operation-failure-heading"><strong>${icon('warning')}${escapeHtml(failure.title)}</strong><button class="icon-button" data-operation-recovery="dismiss" aria-label="Dismiss operation issue" title="Dismiss">${icon('close')}</button></div>
    ${stage || failure.targetBranch ? `<div class="operation-failure-context">${stage ? `<span class="operation-failure-stage">${stage}</span>` : ''}${failure.targetBranch ? `${failure.kind === 'checkout' ? `<span>${text('Target branch:', '目标分支：')}</span>` : ''}<code title="${escapeHtml(failure.targetBranch)}">${escapeHtml(failure.targetBranch)}</code>` : ''}${failure.upstream ? `<span title="${escapeHtml(failure.upstream)}">↔ ${escapeHtml(failure.upstream)}</span>` : ''}</div>` : ''}
    ${Number.isInteger(sync?.ahead) && Number.isInteger(sync?.behind) ? `<p>${text(`${sync.ahead} ahead · ${sync.behind} behind`, `领先 ${sync.ahead} · 落后 ${sync.behind}`)}</p>` : ''}
    ${failure.explanation ? `<p class="operation-failure-help">${escapeHtml(failure.explanation)}</p>` : ''}
    ${failure.worktreePath ? `<p class="operation-failure-path" title="${escapeHtml(failure.worktreePath)}">${escapeHtml(failure.worktreePath)}</p>` : ''}
    ${failure.actualBranch ? `<p>Current checkout: ${escapeHtml(failure.actualBranch)}</p>` : ''}
    ${failure.stashHash ? `<p>Saved changes: <code>${escapeHtml(failure.stashHash.slice(0, 8))}</code> · The saved copy is kept.</p>` : ''}
    ${blockers?.count ? `<p class="operation-failure-blockers">${text('Blocking files', '阻止切换的文件')} (${blockers.count}): ${blockers.preview.map(path => `<code title="${escapeHtml(path)}">${escapeHtml(path)}</code>`).join(' · ')}${blockers.count > blockers.preview.length ? ' …' : ''}</p>` : ''}
    <div class="operation-recovery-actions">${failure.actions.filter(action => labels[action]).map(action => `<button data-operation-recovery="${action}" ${ui.busy ? 'disabled' : ''}>${labels[action]}</button>`).join('')}</div>
    ${remainder?.count ? `<p class="operation-failure-remaining">${text('Still in the working tree', '仍在工作区')} (${remainder.count}): ${remainder.preview.map(change => `<code>${escapeHtml(`${change.indexStatus}${change.workingTreeStatus} ${change.path}`)}</code>`).join(' · ')}${remainder.count > remainder.preview.length ? ' …' : ''}</p>` : ''}
    <details><summary>Git details</summary><pre>${escapeHtml(failure.details)}</pre></details>
  </section>`;
}

function render() {
  const s = ui.snapshot;
  if (surface === 'history') {
    const context = s && ui.selectedCommitHash && !ui.historyFocusMode && !ui.workflow && !ui.pushReview && !ui.worktreeReview
      ? JSON.stringify([s.root, ui.selectedCommitHash]) : undefined;
    if (historyDiffContext !== undefined && historyDiffContext !== context) post('cancelHistoryDiff');
    historyDiffContext = context;
  }
  if (!s) {
    app.innerHTML = ui.repositoryLoading ? renderRepositoryLoading() : renderRepositoryEmpty();
    bind();
    return;
  }
  if (surface === 'history' && !graphScrollTargetPending) {
    const content = app.querySelector('[data-root]');
    const graph = content?.querySelector('[data-graph-list]');
    if (graph && content.dataset.root === s.root) ui.graphScrollTop = graph.scrollTop;
  }
  graphScrollTargetPending = false;
  const worktreeFocus = document.activeElement;
  const switchHadFocus = worktreeFocus?.id === 'kivo-switch-viewed-branch';
  const worktreeHadFocus = worktreeFocus?.closest('#worktree-review-dialog');
  patchApp(`
    <section class="content ${surface}-content ${surface === 'changes' && ui.commitZoneResized && !ui.recentCommitsCollapsed ? 'recent-resized' : ''} ${surface === 'changes' && ui.recentCommitsCollapsed ? 'recent-collapsed' : ''}" data-root="${escapeHtml(s.root)}" aria-busy="${ui.busy}" ${ui.commitReviewOpen || ui.pushReview || ui.workflow || ui.worktreeReview ? 'inert' : ''}>
      <div id="kivo-operation-failure-slot">${renderOperationFailure()}</div>
      ${surface === 'changes' ? renderChanges(s) : renderGraph(s)}
    </section>
    ${surface === 'changes' && ui.branchOpen ? renderBranchPopup(s) : ''}
    ${surface === 'changes' ? renderBranchContextMenu() : ''}
    ${surface === 'changes' && ui.commitReviewOpen ? renderCommitReview(s) : ''}
    ${ui.pushReview ? renderPushReview(s) : ''}
    ${ui.workflow ? renderWorkflow(s) : ''}
    ${ui.worktreeReview ? renderWorktreeReview(s) : ''}
  `);
  if (switchHadFocus && document.activeElement === document.body && !app.querySelector('#kivo-switch-viewed-branch')) {
    app.querySelector('#kivo-history-filter-ref')?.focus({ preventScroll: true });
  }
  if (worktreeHadFocus && ui.worktreeReview && document.activeElement === document.body) {
    const fallback = {
      'worktree-review-load-more': '#worktree-review-commit-count',
      'worktree-review-delivery-retry': '#worktree-review-delivery-target',
      'worktree-review-mark-guide': '#worktree-review-mark'
    }[worktreeFocus.id];
    (fallback && app.querySelector(fallback) || app.querySelector('#worktree-review-dialog'))?.focus({ preventScroll: true });
  }
  const textarea = app.querySelector('#commit-message');
  if (textarea && (renderedRoot !== s.root || document.activeElement !== textarea) && textarea.value !== ui.commitMessage) textarea.value = ui.commitMessage;
  renderedRoot = s.root;
  const search = app.querySelector('#branch-search');
  if (search && (!ui.branchOpen || document.activeElement !== search) && search.value !== ui.branchQuery) search.value = ui.branchQuery;
  const logBranchSearch = app.querySelector('#log-branch-search');
  if (logBranchSearch && document.activeElement !== logBranchSearch && logBranchSearch.value !== ui.logBranchQuery) logBranchSearch.value = ui.logBranchQuery;
  app.querySelectorAll('[data-select]').forEach((input) => { input.checked = ui.selected.has(input.dataset.select); });
  app.querySelectorAll('[data-select-list]').forEach((input) => {
    const list = s.changelists.find((candidate) => candidate.id === input.dataset.selectList);
    const changes = list?.changes.filter(matchesChangeFilter) || [];
    const selected = changes.filter((change) => ui.selected.has(change.path)).length;
    input.checked = Boolean(changes.length && selected === changes.length);
    input.indeterminate = selected > 0 && selected < changes.length;
  });
  bind();
  positionContextMenu();
  positionPullMenu();
  positionHistoryActions();
  positionHistoryFilters();
  updateCommitMessageBudget();
  bindCommitViewport();
  if (shownCommitSubject || hoveredCommitSubject || focusedCommitSubject) updateCommitSubjectPreview();
}

function bindCommitViewport() {
  const upper = app.querySelector('.commit-upper');
  if (upper === observedCommitUpper) return;
  commitResizeObserver?.disconnect();
  observedCommitUpper = upper;
  if (!upper) return;
  commitResizeObserver = new ResizeObserver(updateCommitMessageBudget);
  commitResizeObserver.observe(upper);
}

function positionContextMenu() {
  const anchor = ui.fileContextMenu || ui.branchContextMenu || ui.commitContextMenu;
  if (!anchor) return;
  const menu = app.querySelector('.context-menu');
  if (!menu) return;
  const { offsetWidth, offsetHeight } = menu;
  menu.style.left = clamp(anchor.x, 8, Math.max(8, window.innerWidth - offsetWidth - 8)) + 'px';
  menu.style.top = clamp(anchor.y, 8, Math.max(8, window.innerHeight - offsetHeight - 8)) + 'px';
}

function positionPullMenu() {
  const menu = app.querySelector('.sync-menu.open');
  const anchor = app.querySelector('[data-action="pull-menu"]');
  if (!menu || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  const margin = 8;
  menu.style.left = `${clamp(rect.left, margin, Math.max(margin, window.innerWidth - menu.offsetWidth - margin))}px`;
  menu.style.top = `${clamp(rect.bottom + 4, margin, Math.max(margin, window.innerHeight - menu.offsetHeight - margin))}px`;
}

function renderPullMenu() {
  return `<div class="sync-menu ${ui.pullMenuOpen ? 'open' : ''}" role="menu" ${ui.pullMenuOpen ? '' : 'inert'}>
    <div class="sync-menu-title">Pull strategy</div>
    <button role="menuitem" data-pull-strategy="ff-only" ${ui.busy ? 'disabled' : ''}><strong>Fast-forward only</strong><small>Safest · refuse divergence</small></button>
    <button role="menuitem" data-pull-strategy="rebase" ${ui.busy ? 'disabled' : ''}><strong>Rebase</strong><small>Replay local commits on top</small></button>
    <button role="menuitem" data-pull-strategy="merge" ${ui.busy ? 'disabled' : ''}><strong>Merge</strong><small>Create a merge commit if needed</small></button>
  </div>`;
}

function workflowReturnFocus() {
  const element = document.activeElement;
  const menu = ui.branchContextMenu;
  const selector = ui.commitContextMenu ? `[data-commit="${CSS.escape(ui.commitContextMenu.hash)}"]` : menu
    ? menu.fromPopup ? '[data-action="branches"]' : `[data-log-branch="${CSS.escape(menu.ref)}"]`
    : element?.closest('[data-action="compare-selected-commits"]') ? '[data-action="compare-selected-commits"]'
    : element?.closest('.commit-toolbar-menu') ? '[data-action="toolbar-more"]'
      : surface === 'changes' ? '[data-action="toolbar-more"]' : '#kivo-history-actions-trigger';
  return { element, selector };
}

function requestWorkflow(kind, options = {}) {
  const previous = ui.workflow;
  const requestId = ++ui.workflowRequestId;
  const returnFocus = previous?.root === ui.snapshot.root ? previous.returnFocus : workflowReturnFocus();
  ui.workflow = { kind, root: ui.snapshot.root, requestId, loading: true, tab: 'files', ...options, returnFocus };
  ui.branchOpen = false;
  ui.toolbarMenuOpen = false;
  ui.historyActionsOpen = false;
  ui.branchContextMenu = undefined;
  ui.commitContextMenu = undefined;
  ui.commitReviewOpen = false;
  ui.commitReview = undefined;
  render();
  post('workflowRequest', { kind, root: ui.workflow.root, requestId, branch: options.branch, remote: options.remote, hash: options.hash, hashes: options.hashes });
  if (!previous) requestAnimationFrame(() => app.querySelector('.workflow-dialog header button')?.focus());
}

function closeWorkflow() {
  if (!ui.workflow) return;
  const origin = ui.workflow.returnFocus;
  post('closeWorkflow', { requestId: ui.workflow.requestId });
  ui.workflow = undefined;
  ui.workflowRequestId++;
  render();
  requestAnimationFrame(() => {
    if (ui.workflow) return;
    if (document.activeElement !== document.body && document.activeElement !== document.documentElement) return;
    const fallback = surface === 'changes' ? '[data-action="toolbar-more"]' : '#kivo-history-actions-trigger';
    const candidates = [origin?.element, origin?.selector && app.querySelector(origin.selector), app.querySelector(fallback)];
    const target = candidates.find(element => element?.isConnected && element !== document.body &&
      !element.disabled && !element.closest('[inert]') && element.getClientRects().length);
    target?.focus({ preventScroll: true });
  });
}

function renderWorkflowFiles(files, rovingPath = undefined) {
  return files.length ? files.map(file => {
    const { kind, label } = commitFileState(file);
    return `<button class="commit-recent-file workflow-file ${kind}" data-workflow-file="${escapeHtml(file.path)}" ${rovingPath !== undefined ? `tabindex="${rovingPath === file.path ? 0 : -1}"` : ''} title="${label}: ${escapeHtml(file.originalPath ? `${file.originalPath} → ${file.path}` : file.path)}" aria-label="${label}: ${escapeHtml(file.path)}; open diff">${renderFileTypeIcon(file)}${renderCompactCommitFile(file)}</button>`;
  }).join('') : '<p class="workflow-empty">No file differences.</p>';
}

function renderComparedCommitFiles(files, focusedPath) {
  if (!files.length) return '<p class="workflow-empty">No file differences.</p>';
  const rovingPath = files.some(file => !file.binary && file.path === focusedPath) ? focusedPath : files.find(file => !file.binary)?.path;
  const groups = new Map();
  for (const file of files) {
    const directory = file.path.slice(0, file.path.lastIndexOf('/') + 1).replace(/\/$/, '');
    if (!groups.has(directory)) groups.set(directory, []);
    groups.get(directory).push(file);
  }
  return `<div class="workflow-files commit-comparison-files" data-commit-comparison-files aria-label="Changed files">${[...groups].map(([directory, group]) =>
    `<div class="commit-comparison-directory" role="group" aria-label="${escapeHtml(directory || 'Repository root')}"><h3>${escapeHtml(directory || 'Repository root')}</h3>${group.map(file => file.binary
      ? `<div class="commit-recent-file workflow-file commit-comparison-binary" title="${escapeHtml(file.originalPath ? `${file.originalPath} → ${file.path}` : file.path)}">${renderFileTypeIcon(file)}${renderCompactCommitFile(file)}<small>Binary • No text diff</small></div>`
      : renderWorkflowFiles([file], rovingPath)).join('')}</div>`).join('')}</div>`;
}

function renderWorkflow(s) {
  const w = ui.workflow, p = w.payload;
  let title = w.kind === 'cherryPick' ? `Cherry-pick ${p?.commits.length || w.hashes.length} commit${(p?.commits.length || w.hashes.length) === 1 ? '' : 's'}` : w.kind === 'compare' ? 'Compare branches' : w.kind === 'stashes' ? 'Stashes' : 'Saved changes';
  let body = w.loading ? `<div class="workflow-empty" role="status">${icon('loading', 'codicon-modifier-spin')} Loading…</div>` : w.error ? `<div class="detail-error" role="alert"><span>${escapeHtml(w.error)}</span><button data-action="retry-workflow">Retry</button></div>` : '';
  let footer = '';
  if (w.kind === 'compareCommits') {
    title = 'Compare commits';
    footer = `<button class="push-review-cancel" data-action="swap-compared-commits">${icon('arrow-swap')} Swap sides</button><button class="push-review-cancel" data-action="close-workflow">Close</button>`;
    if (p && !w.loading && !w.error) {
      const endpoint = (side, commit) => `<div class="commit-comparison-endpoint"><small>${side}</small><code title="${escapeHtml(commit.hash)}">${escapeHtml(commit.hash.slice(0, 8))}</code><strong title="${escapeHtml(commit.subject)}">${escapeHtml(commit.subject || '(no subject)')}</strong></div>`;
      body = `<div class="workflow-route commit-comparison-route">${endpoint('Left', p.left)}${icon('arrow-right')}${endpoint('Right', p.right)}</div><p>${p.files.length} changed file${p.files.length === 1 ? '' : 's'} · Read-only comparison</p>${renderComparedCommitFiles(p.files, w.focusedPath)}`;
    }
  }
  if (p && !w.loading && !w.error && w.kind === 'cherryPick') {
    const stale = s.branch !== p.branch || (s.headOid && s.headOid !== p.head);
    body = `<div class="cherry-pick-target"><small>Apply to current checkout</small><strong>${icon('git-branch')} ${escapeHtml(p.branch)}</strong><code>HEAD ${escapeHtml(p.head.slice(0, 7))}</code></div><p>Only these selected commits will be applied, in the order below. Each creates a local commit on this branch.</p><ol class="cherry-pick-commits">${p.commits.map(commit => `<li><code title="${escapeHtml(commit.hash)}">${escapeHtml(commit.hash.slice(0, 7))}</code><span title="${escapeHtml(commit.subject)}">${escapeHtml(commit.subject)}</span></li>`).join('')}</ol>${stale ? '<p class="detail-error" role="alert">The current branch changed. Close this preview and review again.</p>' : '<p class="workflow-hint">If a conflict occurs, resolve it in the Merge Editor, then continue. Abort returns to the start of this batch.</p>'}`;
    footer = `<button class="push-review-cancel" data-action="close-workflow">Cancel</button><button class="primary-button" data-action="confirm-cherry-pick" ${ui.busy || s.operation || stale ? 'disabled' : ''}>Cherry-pick ${p.commits.length} commit${p.commits.length === 1 ? '' : 's'}</button>`;
  }
  if (p && !w.loading && !w.error && w.kind === 'compare') {
    const tabs = [['files', `${p.files.length} file${p.files.length === 1 ? '' : 's'}`], ['current', `${p.current.count} only in current`], ['target', `${p.target.count} only in target`]];
    body = `<div class="workflow-route"><strong title="${escapeHtml(p.currentName)}">${escapeHtml(p.currentName)}</strong>${icon('arrow-right')}<strong title="${escapeHtml(p.targetName)}">${escapeHtml(p.targetName)}</strong></div><p>Files compare the two branch tips. Each commit list shows commits absent from the other branch.</p><div class="workflow-tabs" role="tablist" aria-label="Branch comparison">${tabs.map(([tab, label]) => `<button role="tab" aria-selected="${w.tab === tab}" data-workflow-tab="${tab}">${escapeHtml(label)}</button>`).join('')}</div><div class="workflow-files" role="tabpanel">${w.tab === 'files' ? renderWorkflowFiles(p.files) : p[w.tab].commits.length ? p[w.tab].commits.map(commit => `<div class="workflow-commit" title="${escapeHtml(commit.hash)}"><code>${escapeHtml(commit.hash.slice(0, 7))}</code><span>${escapeHtml(commit.subject)}</span></div>`).join('') + (p[w.tab].count > p[w.tab].commits.length ? '<p>Showing the latest 80 commits.</p>' : '') : '<p class="workflow-empty">No unique commits on this side.</p>'}</div>`;
  }
  if (p && !w.loading && !w.error && w.kind === 'stashes') {
    body = `<div class="workflow-save"><label for="stash-message">Save current changes</label><div><input id="stash-message" placeholder="Optional description" value="${escapeHtml(ui.stashMessage)}" ${ui.busy ? 'disabled' : ''}><button class="primary-button" data-action="save-stash" ${ui.busy || s.operation || !s.changes.length ? 'disabled' : ''}>Save</button></div><p>Includes untracked files and staged edits. Ignored files stay in place.</p></div>${w.stashError ? `<div class="workflow-stash-notice" role="alert"><strong>Could not save changes</strong><p>${escapeHtml(w.stashError)}</p></div>` : ''}<div class="workflow-stashes">${p.length ? p.map(stash => `<button class="workflow-stash" data-stash-details="${escapeHtml(stash.hash)}" title="${escapeHtml(stash.subject)}"><span>${icon('archive')}<strong>${escapeHtml(stash.subject)}</strong>${icon('chevron-right')}</span><small><code>${escapeHtml(stash.ref)}</code><time>${absoluteTime(stash.date)}</time></small></button>`).join('') : '<p class="workflow-empty">No saved stashes. Save unfinished work here before switching branches.</p>'}</div>`;
  }
  if (p && !w.loading && !w.error && w.kind === 'stashDetails') {
    const conflicted = Boolean(s.operation?.files.length);
    const blocked = Boolean(s.operation || s.changes.length);
    const blocker = s.operation
      ? conflicted ? 'Resolve the current conflicts before restoring a stash.' : 'Finish the current Git operation before restoring a stash.'
      : 'Save or commit your current changes before restoring this stash.';
    const failureTitle = w.stashAction === 'drop' ? 'Could not delete the saved copy' : 'Could not restore this stash';
    const failure = w.stashError ? `<div class="workflow-stash-notice" role="alert"><strong>${failureTitle}</strong><p>${escapeHtml(w.stashError)}</p></div>` : '';
    const nextStep = blocked ? `<div class="workflow-stash-notice"><p>${blocker}</p><button class="text-button" data-action="review-stash-blocker">${conflicted ? 'Open conflicts in Commit' : 'Open Commit to review changes'}</button></div>` : '';
    body = `<button class="text-button" data-action="stashes">${icon('arrow-left')} Back to Stashes</button>
      <div class="workflow-stash-heading"><strong>${escapeHtml(p.subject)}</strong><small>${escapeHtml(p.ref)} · <code>${escapeHtml(p.hash.slice(0, 8))}</code> · ${absoluteTime(p.date)} · ${p.files.length} files</small></div>
      <p>Restore brings back the staged state and keeps the saved copy.</p>
      ${failure}${nextStep}
      <div class="workflow-files">${renderWorkflowFiles(p.files)}</div>
      <div class="workflow-stash-options"><button class="text-button" data-action="toggle-stash-options" aria-expanded="${Boolean(w.stashOptions)}" aria-controls="kivo-stash-options" ${ui.busy ? 'disabled' : ''}>${icon(w.stashOptions ? 'chevron-down' : 'chevron-right')} Stash options</button>
      <div id="kivo-stash-options" ${w.stashOptions ? '' : 'hidden'}>${w.stashOptions ? `<button class="text-button" data-action="drop-stash" ${ui.busy ? 'disabled' : ''}>Delete saved copy…</button>` : ''}</div></div>`;
    footer = `<button class="push-review-cancel" data-action="close-workflow">Close</button><button class="primary-button" data-action="apply-stash" ${ui.busy || blocked ? 'disabled' : ''} title="${blocked ? blocker : 'Restore changes and keep the saved copy'}">Restore</button>`;
  }
  return `<div class="push-review-overlay workflow-overlay"><div class="push-review-scrim" data-action="close-workflow"></div><section class="push-review-dialog workflow-dialog" role="dialog" aria-modal="true" aria-labelledby="workflow-title"><header><div><small>${icon('repo')} ${escapeHtml(s.repositoryName)}</small><h2 id="workflow-title">${title}</h2></div><button data-action="close-workflow" aria-label="Close workflow">${icon('close')}</button></header><div class="push-review-body">${body}</div><footer>${footer || '<button class="push-review-cancel" data-action="close-workflow">Close</button>'}</footer></section></div>`;
}

function worktreeText(en, zh) {
  return document.body.dataset.locale === 'zh' ? zh : en;
}

function worktreeCountLabel(status) {
  if (!status) return worktreeText('Worktrees …', '工作树 …');
  return worktreeText(`Worktrees ${status.count} · ${status.pending} to review`, `工作树 ${status.count} · ${status.pending} 待审查`);
}

function renderWorktreeReviewTrigger(s) {
  const status = ui.worktreeReviewStatus.get(s.root);
  const label = worktreeCountLabel(status);
  const title = status?.stale ? `${label} — ${worktreeText('Last known counts; refresh in Worktree Review', '上次的统计结果；请在工作树审查中刷新')}` : label;
  const compact = surface === 'changes';
  const content = compact ? `<span class="commit-worktree-label">${worktreeText('Worktrees', '工作树')}</span><span class="commit-worktree-count">${status ? status.count : '…'}</span>${status?.pending ? `<span class="commit-worktree-pending">${status.pending} ${worktreeText('pending', '待看')}</span>` : ''}` : `<span>${escapeHtml(label)}</span>`;
  return `<button class="idea-toolbar-button worktree-review-trigger" id="worktree-review-trigger" data-action="open-worktree-review" lang="${worktreeText('en', 'zh')}" aria-label="${escapeHtml(label)}" title="${escapeHtml(title)}" ${!compact ? 'aria-haspopup="dialog"' : ''}>${icon('git-compare')}${content}</button>`;
}

function openWorktreeReview(root, entryId, entryVersion) {
  if (surface !== 'history' || root !== ui.snapshot?.root) return;
  if (ui.worktreeReview && !entryId) {
    if (!document.activeElement?.closest('#worktree-review-dialog')) app.querySelector('#worktree-review-dialog')?.focus({ preventScroll: true });
    return;
  }
  if (ui.workflow) {
    post('closeWorkflow', { requestId: ui.workflow.requestId });
    ui.workflow = undefined;
  }
  ui.branchContextMenu = undefined;
  ui.commitContextMenu = undefined;
  ui.fileContextMenu = undefined;
  ui.worktreeReview = { root, section: 'commits', initialEntry: entryId ? { id: entryId, version: entryVersion } : undefined };
  requestWorktreeReviewList();
  app.querySelector('#worktree-review-dialog')?.focus({ preventScroll: true });
}

function closeWorktreeReview(restoreFocus = true) {
  const review = ui.worktreeReview;
  if (!review) return;
  post('worktreeReviewClose', { root: review.root });
  ui.worktreeReview = undefined;
  if (!restoreFocus) return;
  render();
  app.querySelector('#worktree-review-trigger')?.focus({ preventScroll: true });
}

function requestWorktreeReviewList() {
  const review = ui.worktreeReview;
  if (!review || review.markRequest || review.listRequest) return;
  review.listRequest = ++ui.worktreeReviewRequestId;
  review.listError = undefined;
  review.markError = undefined;
  render();
  post('worktreeReviewList', { root: review.root, requestId: review.listRequest });
}

function requestWorktreeReviewDetails(entry, preserveSelection = false, section = 'commits') {
  const review = ui.worktreeReview;
  if (!review || review.markRequest || review.listRequest) return;
  review.selected = entry;
  if (!preserveSelection) {
    review.section = section;
    review.selectedHash = undefined;
  }
  review.details = undefined;
  review.detailsError = undefined;
  review.markError = undefined;
  review.marked = false;
  review.commitRequest = undefined;
  review.commitDetails = undefined;
  review.commitError = undefined;
  review.diffError = undefined;
  review.diffFile = undefined;
  review.pageRequest = undefined;
  review.pageError = undefined;
  review.deliveryRef = undefined;
  review.deliveryRequest = undefined;
  review.delivery = undefined;
  review.deliveryError = undefined;
  review.deliveryDiffPath = undefined;
  review.deliveryDiffError = undefined;
  review.detailsRequest = ++ui.worktreeReviewRequestId;
  render();
  post('worktreeReviewDetails', { root: review.root, requestId: review.detailsRequest, id: entry.id, version: entry.version });
}

function requestWorktreeReviewCommit(hash) {
  const review = ui.worktreeReview;
  if (!review?.selected || !review.details?.commits.some(commit => commit.hash === hash)) return;
  const { root, selected: { id, version } } = review;
  review.selectedHash = hash;
  review.commitRequest = ++ui.worktreeReviewRequestId;
  review.commitDetails = undefined;
  review.commitError = undefined;
  review.diffError = undefined;
  review.diffFile = undefined;
  render();
  post('worktreeReviewCommit', { root, id, version, requestId: review.commitRequest, hash });
}

function openWorktreeReviewDiff(path) {
  const review = ui.worktreeReview;
  if (!review?.selected || !review.commitDetails?.files.some(file => file.path === path)) return;
  const { root, selected: { id, version }, selectedHash: hash } = review;
  review.diffError = undefined;
  review.diffFile = path;
  render();
  post('worktreeReviewDiff', { root, id, version, hash, path });
}

function requestWorktreeReviewPage() {
  const review = ui.worktreeReview;
  if (!review?.selected || !review.details?.hasMore || review.pageRequest || review.listRequest) return;
  const { root, selected: { id, version } } = review;
  review.pageRequest = ++ui.worktreeReviewRequestId;
  review.pageError = undefined;
  render();
  post('worktreeReviewPage', { root, requestId: review.pageRequest, id, version });
}

function requestWorktreeReviewDelivery(ref) {
  const review = ui.worktreeReview;
  if (!review?.selected || !review.details?.targets?.some(choice => choice.ref === ref)) return;
  const { root, selected: { id, version } } = review;
  review.deliveryRef = ref;
  review.deliveryRequest = ++ui.worktreeReviewRequestId;
  review.delivery = undefined;
  review.deliveryError = undefined;
  review.deliveryDiffPath = undefined;
  review.deliveryDiffError = undefined;
  render();
  post('worktreeReviewDelivery', { root, requestId: review.deliveryRequest, id, version, ref });
}

function openWorktreeReviewDeliveryDiff(path) {
  const review = ui.worktreeReview;
  if (!review?.selected || !review.delivery?.files.some(file => file.path === path)) return;
  const { root, selected: { id, version }, delivery: { deliveryId } } = review;
  review.deliveryDiffPath = path;
  review.deliveryDiffError = undefined;
  render();
  post('worktreeReviewDeliveryDiff', { root, id, version, deliveryId, path });
}

function showWorktreeReviewSection(section, moveFocus = false) {
  const review = ui.worktreeReview;
  if (!review?.details) return;
  review.section = section;
  render();
  if (moveFocus) app.querySelector(`#worktree-review-${section}-tab`)?.focus();
}

function canMarkWorktreeReview(review) {
  const entry = review?.selected;
  const inspected = review?.details || entry?.kind === 'removed' && review.detailsError;
  return Boolean(entry && (entry.pending || entry.head && !entry.previousReviewHead) && inspected && !review.details?.hasMore && !review.listRequest && !review.markRequest && !review.stale);
}

function markWorktreeReview() {
  const review = ui.worktreeReview;
  if (!canMarkWorktreeReview(review)) return;
  const { root, selected: { id, version } } = review;
  review.markRequest = ++ui.worktreeReviewRequestId;
  review.markError = undefined;
  render();
  post('worktreeReviewMark', { root, id, version, requestId: review.markRequest });
}

function worktreeReviewBranch(entry) {
  return entry.branch || (entry.detached ? worktreeText('Detached HEAD', '分离的 HEAD') : worktreeText('No branch', '无分支'));
}

function worktreeReviewKind(entry) {
  if (entry.kind === 'removed') return worktreeText('Removed', '已移除');
  if (!entry.pending) return entry.previousReviewHead ? worktreeText('Reviewed', '已审查') : worktreeText('No review pending', '暂无待审查');
  if (entry.kind === 'discovered') return worktreeText('Discovered · To review', '已发现 · 待审查');
  if (entry.kind === 'changed') return worktreeText('Changed · To review', '有更新 · 待审查');
  return worktreeText('To review', '待审查');
}

function renderWorktreeReviewList(review) {
  const entries = review.entries || [];
  const groups = [
    [worktreeText('Current worktree', '当前工作树'), entries.filter(entry => entry.isCurrent && entry.kind !== 'removed')],
    [worktreeText('Other worktrees', '其他工作树'), entries.filter(entry => !entry.isCurrent && entry.kind !== 'removed')],
    [worktreeText('Removed worktrees', '已移除的工作树'), entries.filter(entry => entry.kind === 'removed')]
  ];
  return groups.filter(([, items]) => items.length).map(([label, items]) => `<section class="worktree-review-group"><h3>${label}</h3>${items.map(entry => {
    const branch = escapeHtml(worktreeReviewBranch(entry));
    return `<button id="worktree-review-entry-${escapeHtml(entry.id)}" class="worktree-review-row" data-worktree-review-entry="${escapeHtml(entry.id)}" aria-pressed="${review.selected?.id === entry.id}" aria-controls="worktree-review-detail" aria-disabled="${Boolean(review.listRequest || review.markRequest)}" title="${escapeHtml(entry.path)}"><span>${icon(entry.kind === 'removed' ? 'history' : 'git-branch')}<strong>${branch}</strong></span><code>${escapeHtml(entry.path)}</code><small data-pending="${entry.pending}">${worktreeReviewKind(entry)}${entry.kind === 'removed' && entry.pending ? ` · ${worktreeText('To review', '待审查')}` : ''}</small></button>`;
  }).join('')}</section>`).join('');
}

function renderWorktreeReviewChanges(details) {
  if (!details?.changes || details.statusError) return `<p>${worktreeText('Uncommitted files are unavailable for this worktree.', '无法读取此工作树的未提交文件。')}</p>`;
  if (!details.changes.length) return `<p>${worktreeText('No uncommitted files.', '没有未提交的文件。')}</p>`;
  const changeLabels = {
    added: worktreeText('Added', '新增'), modified: worktreeText('Modified', '已修改'), deleted: worktreeText('Deleted', '已删除'),
    renamed: worktreeText('Renamed', '已重命名'), untracked: worktreeText('Untracked', '未跟踪'), conflict: worktreeText('Conflict', '冲突'),
    copied: worktreeText('Copied', '已复制'), ignored: worktreeText('Ignored', '已忽略')
  };
  return `<ul class="worktree-review-changes">${details.changes.map(change => `<li>${icon('file')}<code>${escapeHtml(change.path)}</code><small>${escapeHtml(changeLabels[change.kind] || change.kind)}</small></li>`).join('')}</ul>`;
}

function renderWorktreeReviewCommit(review, commit) {
  const hash = escapeHtml(commit.hash);
  const open = review.selectedHash === commit.hash;
  const details = open && review.commitDetails;
  const date = absoluteTime(commit.date);
  const subject = escapeHtml(commit.subject);
  return `<li><button id="worktree-review-commit-${hash}" class="push-review-commit worktree-review-commit" data-worktree-review-commit="${hash}" aria-expanded="${open}">${icon(open ? 'chevron-down' : 'chevron-right', 'push-commit-disclosure')}<code title="${escapeHtml(`${commit.hash} · ${commit.author} · ${date}`)}">${escapeHtml(commit.shortHash || commit.hash.slice(0, 8))}</code><span class="worktree-review-commit-subject" data-commit-subject>${subject}</span></button>${open ? `<div class="push-commit-files">
    <p class="worktree-review-commit-full-subject">${subject}</p>
    <div class="worktree-review-commit-meta"><code>${hash}</code>${renderCommitAuthor(commit.author)}<span>${escapeHtml(date)}</span></div>
    ${review.commitRequest ? `<p role="status">${worktreeText('Loading committed files…', '正在加载已提交的文件…')}</p>` : ''}
    ${review.commitError ? `<div class="worktree-review-error" role="alert">${escapeHtml(review.commitError)} <button class="text-button" data-action="retry-worktree-review-commit">${worktreeText('Retry', '重试')}</button></div>` : ''}
    ${details ? details.files.map(file => {
      const { kind } = commitFileState(file);
      const label = worktreeText('Open diff', '打开差异');
      const path = escapeHtml(file.path);
      return `<button class="commit-recent-file ${kind}" data-worktree-review-file="${path}" title="${label}: ${escapeHtml(file.originalPath ? `${file.originalPath} → ${file.path}` : file.path)}" aria-label="${label}: ${path}">${renderFileTypeIcon(file)}${renderCompactCommitFile(file)}</button>`;
    }).join('') || `<p>${worktreeText('No file differences in this commit.', '此提交没有文件差异。')}</p>` : ''}
    ${review.diffError ? `<p class="worktree-review-error" role="alert">${escapeHtml(review.diffError)}</p>` : ''}
  </div>` : ''}</li>`;
}

function renderWorktreeReviewCommits(review) {
  const { commits, hasMore, mode } = review.details;
  const descriptions = {
    recent: worktreeText('Recent commits from the observed HEAD.', '从观察到的 HEAD 开始的最近提交。'),
    since: worktreeText('Commits from the observed HEAD that are not in the reviewed HEAD.', '观察到的 HEAD 中尚未在上次审查的 HEAD 中出现的提交。'),
    rewritten: worktreeText('History was rewritten. Showing recent commits at the observed HEAD, not a new-commit range.', '提交历史已改写。此处显示观察到的 HEAD 的最近提交，而不是新增提交的范围。'),
    'baseline-unavailable': worktreeText('The previously reviewed HEAD is unavailable. Only recent commits can be shown.', '上次审查的 HEAD 不可用，因此仅显示最近的提交。')
  };
  const count = commits.length;
  const loaded = worktreeText(`${count} ${count === 1 ? 'commit' : 'commits'} loaded`, `已加载 ${count} 条提交`);
  const availability = hasMore ? worktreeText('More available', '还有更多') : worktreeText('End of this review range', '已到达此审查范围的末尾');
  const load = review.pageRequest ? worktreeText('Loading commits…', '正在加载提交…') : review.pageError ? worktreeText('Retry', '重试') : worktreeText('Load more', '加载更多');
  return `<p class="worktree-review-description">${descriptions[mode] || ''}</p>
    ${count ? `<ol id="worktree-review-commits" class="worktree-review-commits">${commits.map(commit => renderWorktreeReviewCommit(review, commit)).join('')}</ol>` : `<p>${worktreeText('No commits to show.', '没有可显示的提交。')}</p>`}
    <div class="worktree-review-pagination">
      <p id="worktree-review-commit-count" class="worktree-review-commit-count" role="status" tabindex="-1">${loaded} · ${availability}</p>
      ${review.pageError ? `<p class="worktree-review-error" role="alert">${escapeHtml(review.pageError)}</p>` : ''}
      ${hasMore ? `<button id="worktree-review-load-more" class="text-button" data-action="load-more-worktree-review-commits" aria-disabled="${Boolean(review.pageRequest || review.listRequest)}" aria-describedby="worktree-review-commit-count">${load}</button>` : ''}
    </div>`;
}

function renderWorktreeReviewDelivery(review) {
  const targets = review.details.targets || [];
  if (!targets.length) return `<p>${worktreeText('No target branches are available for this worktree.', '此工作树没有可用的目标分支。')}</p>`;
  const { delivery } = review;
  const revision = (label, oid, ref) => `<div><dt>${label}</dt><dd><code title="${escapeHtml(ref ? `${ref} · ${oid}` : oid)}">${escapeHtml(oid.slice(0, 8))}</code></dd></div>`;
  return `<div class="worktree-review-delivery-picker"><label for="worktree-review-delivery-target">${worktreeText('Target branch', '目标分支')}</label>
    <select id="worktree-review-delivery-target" aria-describedby="worktree-review-delivery-description"><option value="" disabled ${!review.deliveryRef ? 'selected' : ''}>${worktreeText('Choose a target branch…', '选择目标分支…')}</option>
      ${targets.map(choice => `<option value="${escapeHtml(choice.ref)}" title="${escapeHtml(`${choice.ref} · ${choice.oid}`)}" ${choice.ref === review.deliveryRef ? 'selected' : ''}>${escapeHtml(choice.label)}</option>`).join('')}
    </select></div>
    <p id="worktree-review-delivery-description" class="worktree-review-description">${worktreeText('Shows committed changes from the merge base to the worktree HEAD. Comparing does not mark anything as reviewed.', '显示从合并基点到工作树 HEAD 的已提交改动。比较不会将任何内容标记为已审查。')}</p>
    ${review.deliveryRequest ? `<p role="status">${worktreeText('Comparing with the target branch…', '正在与目标分支比较…')}</p>` : ''}
    ${review.deliveryError ? `<div class="worktree-review-error" role="alert">${escapeHtml(review.deliveryError)} <button id="worktree-review-delivery-retry" class="text-button" data-action="retry-worktree-review-delivery">${worktreeText('Retry', '重试')}</button></div>` : ''}
    ${delivery ? `<dl class="worktree-review-delivery-revisions" aria-label="${worktreeText('Pinned revisions', '固定的提交版本')}">
      ${revision(worktreeText('Merge base', '合并基点'), delivery.base)}
      ${revision(worktreeText('Target tip', '目标分支顶端'), delivery.target.oid, delivery.target.ref)}
      ${revision(worktreeText('Worktree HEAD', '工作树 HEAD'), delivery.head)}
    </dl>
    <p class="worktree-review-delivery-count" role="status">${worktreeText(`${delivery.files.length} committed ${delivery.files.length === 1 ? 'file' : 'files'} changed`, `${delivery.files.length} 个已提交的文件有改动`)}</p>
    ${delivery.files.length ? `<ul class="worktree-review-delivery-files">${delivery.files.map(file => {
      const path = escapeHtml(file.path);
      const name = escapeHtml(file.originalPath ? `${file.originalPath} → ${file.path}` : file.path);
      const status = file.status?.[0];
      const { kind } = commitFileState(file);
      const label = ({ A: worktreeText('Added', '新增'), D: worktreeText('Deleted', '已删除'), R: worktreeText('Renamed', '已重命名'), C: worktreeText('Copied', '已复制'), T: worktreeText('Type changed', '类型已变更') })[status] || worktreeText('Modified', '已修改');
      const action = worktreeText('Open diff', '打开差异');
      return `<li><button class="commit-recent-file worktree-review-delivery-file ${kind}" data-worktree-review-delivery-file="${path}" title="${action}: ${name} · ${label}" aria-label="${action}: ${name} · ${label}">${renderFileTypeIcon(file)}<code>${name}</code><small>${label}</small></button></li>`;
    }).join('')}</ul>` : `<p>${worktreeText('No committed file differences from the merge base.', '从合并基点开始没有已提交的文件差异。')}</p>`}
    ${review.deliveryDiffError ? `<p class="worktree-review-error" role="alert">${escapeHtml(review.deliveryDiffError)}</p>` : ''}` : ''}`;
}

function renderWorktreeReviewDetails(review) {
  const { selected, details } = review;
  if (!selected) return `<p class="worktree-review-placeholder">${worktreeText('Select a worktree to review its commits and check for uncommitted files.', '选择工作树后可审查其提交并检查未提交的文件。')}</p>`;
  const branch = escapeHtml(worktreeReviewBranch(selected));
  const flags = [selected.kind === 'removed' && worktreeText('Removed', '已移除'), selected.locked !== undefined && worktreeText('Locked', '已锁定'), selected.prunable !== undefined && worktreeText('Prunable', '可清理'), selected.bare && worktreeText('Bare', '裸仓库')].filter(Boolean);
  const knownChanges = details?.changes && !details.statusError;
  const canOpen = selected.branch && !selected.isCurrent && selected.kind !== 'removed' && selected.prunable === undefined && !selected.bare;
  const open = canOpen ? `<button class="text-button" data-action="open-reviewed-worktree" ${ui.busy ? 'disabled' : ''}>${icon('folder-opened')}${worktreeText('Open Worktree', '打开工作树')}</button>` : '';
  return `<div class="worktree-review-selection"><h3>${icon('git-branch')}${branch}${open}</h3><code>${escapeHtml(selected.path)}</code>${selected.head ? `<small>HEAD <code>${escapeHtml(selected.head)}</code></small>` : ''}${flags.length ? `<small>${flags.join(' · ')}</small>` : ''}</div>
    ${review.detailsRequest ? `<p class="worktree-review-placeholder" role="status">${worktreeText('Loading worktree details…', '正在加载工作树详情…')}</p>` : ''}
    ${review.detailsError ? `<div class="worktree-review-error" role="alert">${escapeHtml(review.detailsError)} <button class="text-button" data-action="retry-worktree-review-details">${worktreeText('Retry', '重试')}</button></div>` : ''}
    ${details ? `<div class="workflow-tabs worktree-review-tabs" role="group" aria-label="${worktreeText('Worktree details', '工作树详情')}">
      <button id="worktree-review-commits-tab" data-worktree-review-section="commits" aria-controls="worktree-review-section-content" aria-pressed="${review.section === 'commits'}">${worktreeText('Commits', '提交')} ${details.commits.length}${details.hasMore ? '+' : ''}</button>
      <button id="worktree-review-changes-tab" data-worktree-review-section="changes" aria-controls="worktree-review-section-content" aria-pressed="${review.section === 'changes'}">${worktreeText('Uncommitted files', '未提交文件')} ${knownChanges ? details.changes.length : '—'}</button>
      <button id="worktree-review-delivery-tab" data-worktree-review-section="delivery" aria-controls="worktree-review-section-content" aria-pressed="${review.section === 'delivery'}">${worktreeText('Delivery', '相对目标分支')}</button></div>
      <section id="worktree-review-section-content" aria-labelledby="worktree-review-${review.section}-tab">
      ${review.section === 'changes' ? `<p class="worktree-review-description">${worktreeText('These files are separate from commits and are not marked as reviewed.', '这些文件与提交分开显示，不会被标记为已审查。')}</p>${renderWorktreeReviewChanges(details)}` : review.section === 'delivery' ? renderWorktreeReviewDelivery(review) : renderWorktreeReviewCommits(review)}
      </section>` : ''}`;
}

function sameWorktreeReviewStatus(left, right) {
  return Boolean(left && right && left.revision === right.revision && left.count === right.count && left.pending === right.pending);
}

function renderWorktreeReview(s) {
  const review = ui.worktreeReview;
  const status = ui.worktreeReviewStatus.get(s.root);
  const changed = review.viewedStatus && status && !sameWorktreeReviewStatus(review.viewedStatus, status);
  const close = worktreeText('Close Worktree Review', '关闭工作树审查');
  return `<div class="push-review-overlay worktree-review-overlay"><div class="push-review-scrim" data-action="close-worktree-review"></div><section class="push-review-dialog workflow-dialog worktree-review-dialog" id="worktree-review-dialog" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="worktree-review-title" lang="${worktreeText('en', 'zh')}">
    <header><div><small>${icon('repo')} ${escapeHtml(s.repositoryName)}</small><h2 id="worktree-review-title">${worktreeText('Worktree Review', '工作树审查')}</h2></div><button id="worktree-review-close" data-action="close-worktree-review" aria-label="${close}" title="${close}">${icon('close')}</button></header>
    <div class="worktree-review-summary"><strong>${escapeHtml(worktreeCountLabel(status))}</strong><p>${worktreeText('Reviewing does not change Git or worktree files.', '审查不会更改 Git 或工作树文件。')}</p></div>
    <div class="worktree-review-banner" aria-live="polite">
      ${review.listRequest ? `<p role="status">${worktreeText('Refreshing worktrees…', '正在刷新工作树…')}</p>` : ''}
      ${review.listError ? `<p class="worktree-review-error" role="alert">${escapeHtml(review.listError)}</p>` : ''}
      ${(status?.stale || review.stale) && !review.listRequest ? `<p>${worktreeText('Worktree information could not be refreshed. Showing the last known results.', '无法刷新工作树信息，当前显示上次的结果。')}</p>` : changed && !review.listRequest ? `<p>${worktreeText('The worktree list changed. Refresh to see the latest information.', '工作树列表已更新。请刷新以查看最新信息。')}</p>` : ''}
    </div>
    <div class="worktree-review-layout"><nav id="worktree-review-list" class="worktree-review-list" aria-label="${worktreeText('Worktrees', '工作树')}">${renderWorktreeReviewList(review) || (!review.listRequest && !review.listError ? `<p class="worktree-review-placeholder">${worktreeText('No worktrees to display.', '没有可显示的工作树。')}</p>` : '')}</nav>
      <section id="worktree-review-detail" class="worktree-review-detail" aria-label="${worktreeText('Selected worktree', '选中的工作树')}">${renderWorktreeReviewDetails(review)}</section></div>
    <div class="worktree-review-feedback" aria-live="polite">${review.markError ? `<p class="worktree-review-error">${escapeHtml(review.markError)}</p>` : review.marked ? `<p>${icon('check')} ${worktreeText('Marked as reviewed.', '已标记为已审查。')}</p>` : ''}</div>
    <footer>
      ${review.details?.hasMore ? `<div class="worktree-review-mark-guide"><p id="worktree-review-mark-reason">${worktreeText('Load the remaining commits before marking this worktree as reviewed.', '加载剩余提交后，才能将此工作树标记为已审查。')}</p>${review.section !== 'commits' ? `<button id="worktree-review-mark-guide" class="text-button" data-action="show-worktree-review-commits">${worktreeText('Go to Commits', '转到提交')}</button>` : ''}</div>` : ''}
      <button id="worktree-review-refresh" class="push-review-cancel" data-action="refresh-worktree-review" aria-disabled="${Boolean(review.listRequest || review.markRequest)}">${icon('refresh')}${worktreeText('Refresh', '刷新')}</button><button id="worktree-review-mark" class="primary-button" data-action="mark-worktree-review" aria-disabled="${!canMarkWorktreeReview(review)}" ${review.details?.hasMore ? 'aria-describedby="worktree-review-mark-reason"' : ''}>${icon('check')}${review.markRequest ? worktreeText('Marking…', '正在标记…') : worktreeText('Mark as reviewed', '标记为已审查')}</button>
    </footer>
  </section></div>`;
}

function renderConflictState(s) {
  const operation = s.operation;
  if (!operation) return '';
  const label = ({ merge: 'Merge', rebase: 'Rebase', 'cherry-pick': 'Cherry-pick', revert: 'Revert', conflicts: 'Resolve conflicts' })[operation.kind];
  return `<section class="conflict-state" aria-label="Git operation"><div class="conflict-state-heading">${icon('warning')}<strong>${label}${operation.kind === 'conflicts' ? '' : ' in progress'}</strong><span>${operation.files.length} unresolved</span></div>${operation.files.length ? `<div class="conflict-files">${operation.files.map(file => `<div class="conflict-file"><button data-open-conflict="${escapeHtml(file)}" title="Open Merge Editor: ${escapeHtml(file)}">${icon('git-merge')}<span>${escapeHtml(file)}</span></button><button data-resolve-conflict="${escapeHtml(file)}" title="Stage the resolved result for ${escapeHtml(file)}" ${ui.busy ? 'disabled' : ''}>Mark resolved</button></div>`).join('')}</div>` : operation.canSkip ? '<p>This commit has no remaining changes. Skip it to continue the batch.</p>' : '<p>All conflicts are staged. Review your changes, then continue.</p>'}${operation.kind === 'conflicts' ? '<p>Review each file and mark it resolved. The saved stash remains available if these came from a restore.</p>' : `<div class="conflict-actions"><button data-action="abort-operation" ${ui.busy ? 'disabled' : ''}>Abort…</button>${operation.canSkip ? `<button class="primary-button" data-action="skip-operation" ${ui.busy ? 'disabled' : ''}>Skip empty commit</button>` : ''}<button class="primary-button" data-action="continue-operation" ${ui.busy || operation.files.length || operation.canSkip ? 'disabled' : ''}>Continue ${label}</button></div>`}</section>`;
}

function renderCommitRepository(s) {
  const name = s.repositoryName || 'Repository';
  const title = `${name}${s.root ? `\n${s.root}` : ''}`;
  const label = `${icon('repo')}<span class="commit-repository-name">${escapeHtml(name)}</span>`;
  const branch = s.branch === '(detached)' ? 'Detached HEAD' : s.branch;
  return `<div class="commit-repository-header">${s.repositoryCount > 1
    ? `<button class="commit-repository-label commit-repository-picker" data-action="choose-repository" aria-label="Choose repository, current ${escapeHtml(name)}" aria-haspopup="dialog" title="${escapeHtml(title)}\nChoose repository" ${ui.busy ? 'disabled' : ''}>${label}${icon('chevron-down')}</button>`
    : `<div class="commit-repository-label" aria-label="Current repository ${escapeHtml(name)}" title="${escapeHtml(title)}">${label}</div>`}${renderWorktreeReviewTrigger(s)}<button class="commit-header-branch" data-checkout-pending="${ui.checkoutPending}" data-action="branches" aria-haspopup="dialog" aria-expanded="${ui.branchOpen}" title="${escapeHtml(branch)}" aria-label="Current branch ${escapeHtml(branch)}; open branches" ${ui.busy ? 'disabled' : ''}>${icon(ui.checkoutPending ? 'loading' : 'git-branch', ui.checkoutPending ? 'codicon-modifier-spin' : '')}<span class="checkout-branch-label">${escapeHtml(branch)}</span>${icon('chevron-down', 'commit-branch-chevron')}</button></div>`;
}

function renderCommitToolbar(s) {
  const syncing = ui.syncPhase === 'fetching';
  const fetchIcon = syncing || ui.operationKind === 'fetch' ? 'loading' : 'refresh';
  const hasUpstream = Boolean(s.upstream) && !s.upstreamGone;
  const canPublish = !hasUpstream && s.branch !== '(detached)';
  const preparing = ui.pushPreparing?.active && (!ui.pushPreparing.branch || ui.pushPreparing.branch === s.branch);
  const compactCount = count => count > 999 ? '999+' : String(count);
  const pullTitle = hasUpstream
    ? s.behind ? `Pull ${s.behind} known incoming commit${s.behind === 1 ? '' : 's'} (checks remote)` : 'Pull from upstream (checks remote for new commits)'
    : s.upstreamGone ? 'Remote branch is missing. Publish it again before pulling.' : 'Publish or set an upstream branch before pulling';
  const pushTitle = preparing ? 'Checking push destination…' : canPublish ? s.upstreamGone ? 'Publish this branch again; its remote branch is missing' : 'Publish this local branch and set its upstream' : s.ahead ? `Push ${s.ahead} outgoing commit${s.ahead === 1 ? '' : 's'}` : 'No commits to push';
  return `<header class="commit-toolbar" aria-label="Commit tool window actions" aria-busy="${syncing}">
    <button class="idea-toolbar-button" data-action="refresh" aria-label="Refresh changes" title="Refresh changes" ${ui.busy ? 'disabled' : ''}>${icon('refresh')}</button>
    <div class="sync-action-wrap compact-sync-action">
    <button class="idea-toolbar-button ${s.behind ? 'has-count incoming-count' : ''}" data-action="pull-menu" aria-label="${escapeHtml(pullTitle)}" title="${escapeHtml(pullTitle)}" aria-haspopup="menu" aria-expanded="${ui.pullMenuOpen}" ${!hasUpstream || ui.busy || syncing ? 'disabled' : ''}>${icon('arrow-down')}${s.behind ? `<span class="tool-count">${compactCount(s.behind)}</span>` : ''}</button>
      ${renderPullMenu()}
    </div>
    <button class="idea-toolbar-button ${canPublish ? 'publish-branch-button' : s.ahead ? 'has-count outgoing-count' : ''}" data-action="push" aria-label="${escapeHtml(pushTitle)}" title="${escapeHtml(pushTitle)}" ${!canPublish && (!hasUpstream || !s.ahead) || ui.busy || syncing || preparing ? 'disabled' : ''}>${icon(preparing ? 'loading' : canPublish ? 'cloud-upload' : 'arrow-up', preparing ? 'codicon-modifier-spin' : '')}${canPublish ? '<span>Publish…</span>' : s.ahead ? `<span class="tool-count">${compactCount(s.ahead)}</span>` : ''}</button>
    <span class="idea-toolbar-divider" aria-hidden="true"></span>
    <button class="idea-toolbar-button" data-action="show-log" aria-label="Open Kivo Git History in bottom Panel" title="Open History in bottom Panel">${icon('source-control')}</button>
    <span class="toolbar-spacer"></span>
    <button class="idea-toolbar-button" data-action="search-changes" aria-label="${ui.changeSearchOpen ? 'Close changed-file search' : 'Search changed files'}" title="${ui.changeSearchOpen ? 'Close changed-file search' : 'Search changed files'}" aria-expanded="${ui.changeSearchOpen}">${icon(ui.changeSearchOpen ? 'close' : 'search')}</button>
    <div class="commit-toolbar-more">
      <button class="idea-toolbar-button ${ui.syncPhase === 'error' ? 'has-error' : ''}" data-action="toolbar-more" aria-label="${escapeHtml(ui.syncPhase === 'error' ? 'Remote check failed; more Commit actions' : 'More Commit actions')}" title="${escapeHtml(ui.syncPhase === 'error' ? ui.syncError || 'Remote check failed' : 'More Commit actions')}" aria-haspopup="menu" aria-expanded="${ui.toolbarMenuOpen}">${icon('ellipsis')}</button>
      <div class="commit-toolbar-menu ${ui.toolbarMenuOpen ? 'open' : ''}" role="menu" aria-label="More Commit actions" ${ui.toolbarMenuOpen ? '' : 'inert'}>
        <button role="menuitem" data-toolbar-action="fetch" ${ui.busy || syncing ? 'disabled' : ''}>${icon(fetchIcon, syncing || ui.operationKind === 'fetch' ? 'codicon-modifier-spin' : '')}<span>${syncing ? 'Checking remote…' : ui.syncPhase === 'error' ? 'Remote check failed · Retry' : 'Fetch remote updates'}</span></button>
        ${!s.upstream && s.branch !== '(detached)' ? `<button role="menuitem" data-toolbar-action="configure-upstream" ${ui.busy ? 'disabled' : ''}>${icon('git-branch')}<span>Set tracking branch…</span></button>` : ''}
        <button role="menuitem" data-toolbar-action="configure-git-identity" ${ui.busy ? 'disabled' : ''}>${icon('account')}<span>${s.identity?.ready ? 'Edit Git identity…' : 'Set Git identity…'}</span></button>
        ${s.branch === '(detached)' ? `<button role="menuitem" data-toolbar-action="save-detached-head" ${ui.busy ? 'disabled' : ''}>${icon('git-branch')}<span>Create branch from HEAD…</span></button>` : ''}
        <span class="commit-toolbar-menu-divider" role="separator"></span>
        <button role="menuitem" data-toolbar-action="amend" ${ui.busy || s.operation || !s.headOid ? 'disabled' : ''}>${icon('edit')}<span>Amend last commit…</span></button>
        <button role="menuitem" data-toolbar-action="undo" ${ui.busy || s.operation || !s.headOid ? 'disabled' : ''}>${icon('discard')}<span>Undo last commit…</span></button>
        <span class="commit-toolbar-menu-divider" role="separator"></span>
        <button role="menuitem" data-toolbar-action="new-list" ${ui.busy ? 'disabled' : ''}>${icon('add')}<span>Create changelist</span></button>
        <button role="menuitem" data-action="stashes">${icon('archive')}<span>Stashes</span></button><button role="menuitem" data-toolbar-action="collapse-all">${icon('chevron-up')}<span>Collapse all changelists</span></button>
        <button role="menuitem" data-toolbar-action="expand-all">${icon('chevron-down')}<span>Expand all changelists</span></button>
      </div>
    </div>
  </header>`;
}

function matchesChangeFilter(change) {
  return KivoChangeSelection.matches(change, ui.changeFilter, ui.changeQuery);
}

function commitPushContextKey({ root, branch }) {
  return JSON.stringify([root, branch]);
}

function recordCommitPushOutcome(message) {
  const { context, kind, phase, commitOid } = message;
  if (!context?.root || context.root !== message.root || !context.branch || !['commit', 'push'].includes(kind)) return;
  const outcomes = ui.commitPushOutcomes;
  const key = commitPushContextKey(context);
  const entries = outcomes.get(key) || {};
  if (entries[kind]?.id > message.id) return;
  entries[kind] = { ...context, id: message.id, phase, commitOid, detail: message.message };
  if (kind === 'commit' && phase === 'success') entries.commit.seen = ui.snapshot?.branch === context.branch && ui.snapshot.headOid === commitOid;
  outcomes.delete(key);
  outcomes.set(key, entries);
  if (outcomes.size > 32) outcomes.delete(outcomes.keys().next().value);
}

function reconcileCommitPushOutcomes(snapshot, fromSnapshot = false) {
  const entries = ui.commitPushOutcomes.get(commitPushContextKey(snapshot));
  if (!entries) return;
  const { commit, push } = entries;
  if (commit?.phase === 'success') {
    if (commit.commitOid === snapshot.headOid) commit.seen = true;
    else if (commit.seen || commit.head !== snapshot.headOid) delete entries.commit;
  } else if ((commit?.phase === 'error' || commit?.phase === 'unverified') && commit.head !== snapshot.headOid) delete entries.commit;
  if (push && push.phase !== 'loading' && (push.head !== snapshot.headOid || (snapshot.upstream && snapshot.upstream !== push.destination) ||
      (fromSnapshot && push.phase === 'success' && (!snapshot.upstream || snapshot.upstreamGone || snapshot.ahead > 0 || snapshot.behind > 0)))) delete entries.push;
}

function commitPushStatusRows(s) {
  const zh = document.body.dataset.locale === 'zh';
  const text = (en, cn) => zh ? cn : en;
  const statuses = ui.commitPushOutcomes.get(commitPushContextKey(s)) || {};
  const commit = statuses.commit;
  const push = statuses.push;
  const preparing = ui.pushPreparing?.branch === s.branch ? ui.pushPreparing : undefined;
  const state = (id, tone, symbol, label, detail = label) => ({ id, tone, symbol, label, detail });
  const blocker = commitBlocker();
  const blockers = {
    'Finish the current Git operation or resolve conflicts before committing': text('Finish the Git operation', '完成当前 Git 操作'),
    'A Git operation is in progress': text('Git is busy', 'Git 正忙'),
    'Select at least one changed file': s.changes.length ? text('Select files', '选择文件') : text('Working tree clean', '工作区干净'),
    'Review or remove hidden selected files before committing': text('Review hidden files', '检查隐藏的已选文件'),
    'Resolve merge conflicts before committing': text('Resolve conflicts', '解决冲突'),
    'Set your Git identity before committing': text('Set Git identity', '设置 Git 身份'),
    'Write a commit message': text('Write a message', '填写提交说明')
  };
  let local;
  if (commit?.phase === 'loading') local = state('committing', 'progress', 'loading', text('Committing…', '正在提交…'));
  else if (commit?.phase === 'error') local = state('failed', 'error', 'error', text('Commit failed', '提交失败'), commit.detail);
  else if (commit?.phase === 'unverified') local = state('unverified', 'warning', 'warning', text('Local commit unverified', '本地提交未核实'), text('Check History before retrying.', '重试前请检查最近提交。'));
  else if (commit?.phase === 'success' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(commit.commitOid) && !ui.commitMessage.trim()) {
    local = state('verified', 'success', 'check', `${text('Saved locally', '已提交到本地')} · ${commit.commitOid.slice(0, 7)}`, `${text('Verified local commit', '已核实的本地提交')} ${commit.commitOid}`);
  } else if (!blocker) local = state('ready', 'ready', 'circle-filled', text('Ready to review', '可检查并提交'));
  else local = state('not-ready', 'muted', 'circle-outline', blockers[blocker] || text('Not ready', '尚未就绪'), zh ? blockers[blocker] : blocker);

  let remote;
  if (push?.phase === 'loading') remote = state('pushing', 'progress', 'loading', text('Pushing…', '正在推送…'), push.destination);
  else if (preparing?.active) remote = state('checking', 'progress', 'loading', text('Checking destination…', '正在检查目标…'));
  else if (s.branch === '(detached)') remote = state('detached', 'muted', 'circle-outline', text('Detached HEAD', '分离的 HEAD'));
  else if (s.remotes?.length === 0) remote = state('missing-remote', 'warning', 'warning', text('No remote configured · add a Git remote', '未配置远程仓库 · 请添加远程仓库'));
  else if (push?.phase === 'error') remote = state('failed', 'error', 'error', text('Push failed', '推送失败'), push.detail);
  else if (s.upstreamGone) remote = state('missing-upstream', 'warning', 'warning', text('Remote branch missing · publish again', '远程分支不存在 · 请重新发布'));
  else if (s.behind > 0) remote = state(s.ahead > 0 ? 'diverged' : 'behind', 'warning', 'warning', s.ahead > 0 ? text('Diverged from upstream', '已与上游分叉') : text('Behind upstream', '落后于上游'), s.upstream);
  else if (push?.phase === 'success' && push.head && push.head === s.headOid && push.destination && s.upstream === push.destination) {
    remote = state('pushed', 'success', 'check', `${text('Pushed to', '已推送到')} ${push.destination}`);
  } else if (preparing?.error) remote = state('review-failed', 'error', 'error', text('Push review failed', '检查推送失败'), preparing.error);
  else if (!s.headOid) remote = state('no-head', 'muted', 'circle-outline', text('No commits yet', '尚无提交'));
  else if (!s.upstream) remote = state('unpublished', 'warning', 'cloud-upload', text('No upstream · publish branch', '未设置上游 · 请发布分支'));
  else if (s.ahead > 0) {
    const count = s.ahead;
    remote = state('ahead', 'ready', 'arrow-up', text(`${count} outgoing ${count === 1 ? 'commit' : 'commits'}`, `${count} 个待推送提交`), s.upstream);
  } else if (s.trackingKnown === true) remote = state('none', 'muted', 'circle-outline', text('No known outgoing commits', '没有已知的待推送提交'));
  else remote = state('unknown', 'muted', 'question', text('Outgoing status unknown', '待推送状态未知'));

  const clean = !s.changes.length && !s.operation && !ui.busy && local.id === 'not-ready' &&
    !ui.changeQuery.trim() && ui.changeFilter === 'all';
  const rows = [[text('Commit', '提交'), 'commit', local], [text('Push', '推送'), 'push', remote]];
  return rows.filter(([, kind]) => !clean || kind !== 'commit').map(([name, kind, item]) => {
    const description = item.label === item.detail ? item.label : `${item.label} · ${item.detail}`;
    return `<div class="commit-status-row" data-commit-status="${kind}" data-state="${item.id}" data-tone="${item.tone}" title="${escapeHtml(description)}"><span class="commit-status-name">${name}</span>${icon(item.symbol, item.tone === 'progress' ? 'codicon-modifier-spin' : '')}<span class="commit-status-value ${item.id === 'missing-remote' || item.id === 'missing-upstream' || item.id === 'unpublished' ? 'commit-publish-hint' : ''}">${escapeHtml(item.label)}</span></div>`;
  }).join('');
}

function renderChanges(s) {
  const query = ui.changeQuery.trim().toLowerCase();
  const filtersActive = Boolean(query || ui.changeFilter !== 'all');
  const selection = changeSelection();
  const changesByList = new Map(selection.lists.map((list) => [list.id, list.changes]));
  const filteredTotal = [...changesByList.values()].reduce((count, changes) => count + changes.length, 0);
  const visiblePaths = s.changelists
    .filter((list) => !ui.collapsed.has(list.id))
    .flatMap((list) => (changesByList.get(list.id) || []).map((change) => change.path));
  if (!visiblePaths.includes(ui.focusedPath)) ui.focusedPath = visiblePaths[0];
  const lists = s.changelists.filter((list) => !filtersActive || changesByList.get(list.id)?.length).map((list) => {
    const collapsed = ui.collapsed.has(list.id);
    const changes = changesByList.get(list.id) || [];
    const tracked = changes.filter((change) => change.kind !== 'untracked');
    const untracked = changes.filter((change) => change.kind === 'untracked');
    const selected = changes.filter((change) => ui.selected.has(change.path)).length;
    const allSelected = changes.length > 0 && selected === changes.length;
    return `<section class="changelist ${collapsed ? 'collapsed' : ''} ${list.active ? 'active-list' : ''}" data-list-id="${escapeHtml(list.id)}">
      <div class="list-heading"><label class="list-check check"><input type="checkbox" data-select-list="${escapeHtml(list.id)}" aria-label="Select matching files in ${escapeHtml(list.name)}" ${allSelected ? 'checked' : ''} ${ui.busy || !changes.length ? 'disabled' : ''}><span></span></label><button class="list-collapse" data-collapse="${escapeHtml(list.id)}" aria-expanded="${!collapsed}">
        ${icon('chevron-down', 'disclosure')}<span class="active-dot" title="${list.active ? 'Active changelist' : ''}"></span><span class="list-name">${escapeHtml(list.name)}</span>${s.changelists.length > 1 ? `<span class="count">${filtersActive ? `${changes.length}/${list.changes.length}` : list.changes.length}</span>` : ''}
      </button><button class="list-more" data-list-menu="${escapeHtml(list.id)}" aria-label="Actions for ${escapeHtml(list.name)}" aria-expanded="${ui.listMenuId === list.id}">${icon('more')}</button></div>
      <div class="file-list-shell" ${collapsed ? 'inert' : ''}><div class="file-list ${list.changes.length ? '' : 'empty'}" data-drop-list="${escapeHtml(list.id)}">
        ${tracked.length ? `<div class="file-group-heading" role="heading" aria-level="3"><span>Tracked</span>${untracked.length ? `<span>${tracked.length}</span>` : ''}</div>${tracked.map((change) => renderFile(change, list.id)).join('')}` : ''}
        ${untracked.length ? `<div class="file-group-heading untracked-group" role="heading" aria-level="3"><span>Untracked</span>${tracked.length ? `<span>${untracked.length}</span>` : ''}</div>${untracked.map((change) => renderFile(change, list.id)).join('')}` : ''}
      </div></div><div class="list-menu ${ui.listMenuId === list.id ? 'open' : ''}" role="menu" ${ui.listMenuId === list.id ? '' : 'inert'}>
        ${list.active ? '' : `<button role="menuitem" data-list-action="active" data-list-id="${escapeHtml(list.id)}">Set Active</button>`}
        <button role="menuitem" data-list-action="rename" data-list-id="${escapeHtml(list.id)}" data-list-name="${escapeHtml(list.name)}">Rename</button>
        ${list.id === 'default' ? '' : `<button role="menuitem" class="danger" data-list-action="delete" data-list-id="${escapeHtml(list.id)}" data-list-name="${escapeHtml(list.name)}">Delete</button>`}
      </div>
    </section>`;
  }).join('');
  const blocker = commitBlocker();
  const commitHint = blocker || 'Review the selected files before committing';
  const canCommit = !blocker;
  return `
    <div class="commit-upper" id="kivo-commit-upper" ${ui.commitZoneResized && !ui.recentCommitsCollapsed ? `data-zone-percent="${ui.commitZonePercent}"` : ''}>
      ${renderCommitRepository(s)}
      ${renderCommitToolbar(s)}
      <div class="commit-status-board" role="status" aria-atomic="true" lang="${document.body.dataset.locale === 'zh' ? 'zh' : 'en'}">${commitPushStatusRows(s)}</div>
      ${renderConflictState(s)}
      <div class="commit-changes-heading" role="heading" aria-level="2"><span class="changes-heading-label">${icon('diff-multiple','changes-heading-icon')}<span>Changes</span></span><small>${filtersActive ? `${filteredTotal}/${s.changes.length}` : s.changes.length} ${s.changes.length === 1 ? 'file' : 'files'}</small></div>
      ${ui.changeSearchOpen ? `<div class="commit-change-search"><input id="change-search" type="search" aria-label="Search changed files by path or status" placeholder="Path or status…" value="${escapeHtml(ui.changeQuery)}"><select id="change-filter" aria-label="Filter changed files by type or Git state"><option value="all" ${ui.changeFilter === 'all' ? 'selected' : ''}>All changes</option><option value="staged" ${ui.changeFilter === 'staged' ? 'selected' : ''}>Staged</option><option value="worktree" ${ui.changeFilter === 'worktree' ? 'selected' : ''}>Working tree</option><option value="modified" ${ui.changeFilter === 'modified' ? 'selected' : ''}>Modified</option><option value="added" ${ui.changeFilter === 'added' ? 'selected' : ''}>Added</option><option value="deleted" ${ui.changeFilter === 'deleted' ? 'selected' : ''}>Deleted</option><option value="renamed" ${ui.changeFilter === 'renamed' ? 'selected' : ''}>Renamed</option><option value="untracked" ${ui.changeFilter === 'untracked' ? 'selected' : ''}>Untracked</option><option value="conflict" ${ui.changeFilter === 'conflict' ? 'selected' : ''}>Conflicts</option></select><kbd>Esc</kbd></div>` : ''}
      <div class="lists commit-changes-tree" id="kivo-commit-changes">${lists}${!filteredTotal ? `<div class="commit-empty-list ${filtersActive ? 'is-filtered' : 'is-clean'}" role="status">${icon(filtersActive ? 'search' : 'check')}<strong>${filtersActive ? worktreeText('No matching files', '没有符合条件的文件') : worktreeText('Working tree clean', '工作区干净')}</strong>${filtersActive ? `<span>${worktreeText('Try another path or clear your filters.', '请更换路径或清除筛选。')}</span><button class="text-button" data-action="clear-change-filters">${worktreeText('Clear filters', '清除筛选')}</button>` : ''}</div>` : ''}</div>
      <div class="commit-panel-splitter" data-commit-panel-splitter role="separator" aria-label="Resize changes and commit message" aria-controls="kivo-commit-changes kivo-commit-message" aria-orientation="horizontal" aria-valuemin="${COMMIT_PANEL_MIN_HEIGHT}" aria-valuenow="${Math.round(ui.commitMessageHeight)}" tabindex="0" title="Drag to resize. Double-click to reset."></div>
      <footer class="commit-panel ${ui.commitMessageHeight === 0 ? 'message-collapsed' : ''}" id="kivo-commit-message" data-px-commit-message-height="${Math.round(ui.commitMessageHeight)}">
      <div class="commit-message-heading"><button class="commit-message-label" data-action="edit-commit-message" aria-controls="commit-message" aria-expanded="${ui.commitMessageHeight > 0}" aria-label="${ui.commitMessageHeight > 0 ? 'Collapse' : 'Expand'} commit message" title="${ui.commitMessageHeight > 0 ? 'Collapse' : 'Expand'} commit message">${icon(ui.commitMessageHeight > 0 ? 'chevron-down' : 'chevron-right')}<span>Message</span><span class="commit-message-hint" ${ui.commitMessageHeight > 0 ? 'hidden' : ''}>Expand</span></button><button class="idea-toolbar-button commit-message-tool" data-action="reuse-commit-message" aria-label="Reuse a recent commit message" title="Reuse a recent commit message" ${ui.busy ? 'disabled' : ''}>${icon('history')}</button><button class="idea-toolbar-button commit-message-tool" data-action="open-settings" aria-label="Kivo Git settings" title="Kivo Git settings">${icon('gear')}</button>${!selection.selectedChanges.length ? renderSelectionStatus() : ''}</div>
      ${selection.selectedChanges.length ? renderSelectionStatus() : ''}
      <textarea id="commit-message" rows="3" placeholder="Commit Message" aria-label="Commit Message" spellcheck="true" ${ui.operationKind === 'commit' ? 'disabled' : ''}>${escapeHtml(ui.commitMessage)}</textarea>
      <div class="commit-actions">
        <button class="primary-button ${ui.operationKind === 'commit' ? 'working' : ''}" data-action="commit" aria-haspopup="dialog" title="${escapeHtml(commitHint)} (${commandKey}+Enter)" ${!canCommit ? 'disabled' : ''}>${ui.operationKind === 'commit' ? `${icon('loading', 'codicon-modifier-spin button-spinner')}<span>Committing…</span>` : '<span>Review Commit…</span>'}</button>
      </div>
      </footer>
    </div>
    ${ui.recentCommitsCollapsed ? '' : `<div class="commit-zone-splitter" data-commit-zone-splitter role="separator" aria-label="Resize changes and recent commits" aria-controls="kivo-commit-upper kivo-commit-lower" aria-orientation="horizontal" aria-valuenow="${ui.commitZonePercent}" aria-valuemin="50" aria-valuemax="90" tabindex="0" title="Drag to resize. Double-click to fit recent commits to content."></div>`}
    <div class="commit-lower ${ui.recentSelectedHash ? 'recent-preview-open' : ''}" id="kivo-commit-lower">
      ${renderRecentCommits(s)}
    </div>
    ${renderFileContextMenu()}`;
}

function renderCommitReview(s) {
  const { selectedChanges } = changeSelection();
  const partial = selectedChanges.filter(hasStagedAndWorkingTreeEdits).length;
  const detached = s.branch === '(detached)';
  const canReviewPush = canReviewCommitPush(s);
  const hasUpstream = Boolean(s.upstream && !s.upstreamGone);
  const destination = canReviewPush
    ? hasUpstream ? `Push review opens separately for <strong>${escapeHtml(s.upstream)}</strong>. Nothing is sent until you confirm it.` : 'Push review lets you choose where to publish this branch. Nothing is sent until you confirm it.'
    : detached ? 'Push review is unavailable on a detached HEAD. Create a branch to push this work later.' : 'No remote is configured. You can commit locally and add a remote later.';
  const blocker = commitBlocker();
  const reviewing = ui.commitReview;
  const locked = blocker || !reviewing?.fingerprint;
  return `<div class="commit-review-overlay"><div class="commit-review-scrim" data-action="close-commit-review"></div>
    <section class="commit-review-dialog" role="dialog" aria-modal="true" aria-labelledby="commit-review-title" aria-describedby="commit-review-description">
      <header class="commit-review-header"><span class="commit-review-mark" aria-hidden="true">${icon('git-commit')}</span><div><small>Local commit</small><h2 id="commit-review-title">Review ${selectedChanges.length} selected ${selectedChanges.length === 1 ? 'file' : 'files'}</h2></div><button class="idea-toolbar-button" data-action="close-commit-review" aria-label="Close commit review" title="Close review">${icon('close')}</button></header>
      <div class="commit-review-body">
        <div class="commit-review-target"><span>${icon('repo')}<strong>${escapeHtml(s.repositoryName)}</strong></span><span>${icon('git-branch')}<strong>${escapeHtml(detached ? 'Detached HEAD' : s.branch)}</strong></span></div>
        <section class="commit-review-changes" aria-labelledby="commit-review-files-label">
          <h3 id="commit-review-files-label" class="commit-review-label">Included files</h3>
          <p id="commit-review-description">Includes staged and unstaged edits in the selected files. Other staged files stay untouched.</p>
          ${partial ? `<p class="commit-review-warning" role="note">${icon('warning')}<span>${partial} ${partial === 1 ? 'file has' : 'files have'} both staged and working-tree edits. Both will be included.</span></p>` : ''}
          <ul class="commit-review-files">${selectedChanges.map((change) => {
            const split = change.path.lastIndexOf('/');
            const leaf = change.path.slice(split + 1);
            const directory = split < 0 ? '' : change.path.slice(0, split);
            return `<li class="commit-review-file">${renderFileTypeIcon(change)}<div class="commit-review-path" title="${escapeHtml(change.path)}"><strong>${escapeHtml(leaf)}</strong>${directory ? `<small>${escapeHtml(directory)}</small>` : ''}</div><span class="commit-review-state">${escapeHtml(fileStateSummary(change))}</span><button data-review-diff="${escapeHtml(change.path)}" data-original-path="${escapeHtml(change.originalPath || '')}" data-kind="${escapeHtml(change.kind)}" aria-label="Review diff for ${escapeHtml(change.path)}" ${locked ? 'disabled' : ''}>${icon('diff')}<span>Diff</span></button></li>`;
          }).join('')}</ul>
        </section>
        <div class="commit-review-message"><span class="commit-review-label">Commit message</span><strong>${escapeHtml(ui.commitMessage.trim())}</strong></div>
        <p class="commit-review-push">${icon('cloud')}<span>${destination}</span></p>
        ${blocker ? `<p class="commit-review-warning" role="status">${escapeHtml(blocker)}.</p>` : ''}
        ${reviewing?.error ? `<p class="commit-review-warning" role="alert">${escapeHtml(reviewing.error)}</p>` : !reviewing?.fingerprint ? '<p role="status">Checking selected file contents…</p>' : ''}
      </div>
      <footer><button class="commit-review-cancel" data-action="close-commit-review">Back</button><button class="primary-button" data-action="confirm-commit-review" ${locked ? 'disabled' : ''}>Commit Locally</button>${canReviewPush ? `<button class="commit-review-secondary" data-action="confirm-commit-and-review-push" ${locked ? 'disabled' : ''}>Commit &amp; Review Push…</button>` : ''}</footer>
    </section>
  </div>`;
}

function renderPushReview(s) {
  const review = ui.pushReview;
  const p = review.preview;
  const blocked = Boolean(p.behind || review.rejection);
  const noOutgoing = !blocked && !p.ahead && !p.publish && !p.setUpstream;
  const connecting = p.setUpstream && !p.publish;
  const confirmLabel = p.publish ? 'Publish branch' : connecting ? p.ahead ? 'Push and set upstream' : 'Set upstream' : `Push ${p.ahead} ${p.ahead === 1 ? 'commit' : 'commits'}`;
  const incoming = `${p.behind} incoming ${p.behind === 1 ? 'commit' : 'commits'}`;
  const warning = review.rejection || (p.behind
    ? review.refreshed
      ? p.ahead
        ? `Branches diverged: ${p.ahead} outgoing and ${incoming}. Integrate the remote changes before pushing.`
        : `The branch is behind by ${incoming}. Integrate the remote changes before pushing.`
      : `${incoming}. Fetch and review the branch before pushing.`
    : '');
  return `<div class="push-review-overlay"><div class="push-review-scrim" data-action="cancel-push-review"></div>
    <section class="push-review-dialog" role="dialog" aria-modal="true" aria-labelledby="push-review-title" aria-describedby="push-review-description">
      <header><div><small>${icon('repo')} ${escapeHtml(s.repositoryName)}</small><h2 id="push-review-title" tabindex="-1">${icon(p.publish ? 'cloud-upload' : 'arrow-up')} ${review.rejection ? 'Push rejected' : p.publish ? 'Publish branch' : connecting ? 'Connect branch' : 'Push commits'}</h2></div><button data-action="cancel-push-review" aria-label="Close push review" title="Close">${icon('close')}</button></header>
      <div class="push-review-body"><p id="push-review-description">${review.afterCommit ? 'Commit saved locally. Review the destination.' : 'Review the destination and outgoing commits.'}</p>
        <div class="push-review-route"><div><span class="push-route-label">Local</span>${icon('git-branch')}<strong>${escapeHtml(p.branch)}</strong></div><div class="push-route-target"><span class="push-route-label">Remote</span>${icon('cloud')}<strong>${escapeHtml(`${p.remote}/${p.targetBranch}`)}</strong></div></div>
        ${p.setUpstream ? `<p class="push-publish-note">${icon('git-branch')}<span>${p.publish ? 'Creates this remote branch' : 'Uses the existing remote branch'} and sets it as the local branch’s upstream.</span></p>` : ''}
        ${warning ? `<p class="push-review-warning" role="alert">${icon('warning')}<span>${escapeHtml(warning)}</span></p>` : ''}
        ${noOutgoing ? '<p class="push-review-empty" role="status">No outgoing commits for this destination.</p>' : ''}
        <div class="push-review-summary"><span><b>${p.ahead}</b> ${p.ahead === 1 ? 'commit' : 'commits'} to push</span><span><b>${p.fileCount}</b> ${p.publish ? p.fileCount === 1 ? 'file on branch' : 'files on branch' : p.fileCount === 1 ? 'changed file' : 'changed files'}</span></div>
        ${!p.ahead && p.setUpstream ? `<p class="push-review-empty">${p.publish ? 'No new commits. The remote branch will still be created at' : 'No new commits. Tracking will be set at'} <code>${escapeHtml(p.head.slice(0, 7))}</code>.</p>` : ''}
        <div class="push-review-commits" aria-label="Outgoing commits">${p.commits.map((commit) => {
          const expanded = ui.pushSelectedHash === commit.hash;
          return `<div class="push-review-entry" data-hash="${escapeHtml(commit.hash)}"><button class="push-review-commit" data-push-commit="${escapeHtml(commit.hash)}" aria-expanded="${expanded}" ${expanded ? `aria-controls="push-files-${review.id}-${escapeHtml(commit.hash)}"` : ''} title="${expanded ? 'Hide' : 'Show'} changed files · ${escapeHtml(commit.subject)}">${icon(expanded ? 'chevron-down' : 'chevron-right', 'push-commit-disclosure')}<span class="push-commit-dot" aria-hidden="true"></span><code title="${escapeHtml(commit.hash)}">${escapeHtml(commit.hash.slice(0, 7))}</code><span class="push-commit-subject">${escapeHtml(commit.subject)}</span></button>${expanded ? renderPushCommitPreview(commit) : ''}</div>`;
        }).join('')}${p.ahead > p.commits.length ? `<button class="push-review-more" data-action="load-more-push-commits"${review.loadingMore ? ' aria-disabled="true"' : ''}>${review.loadingMore ? 'Loading commits…' : `Show ${Math.min(40, p.ahead - p.commits.length)} more commits`}</button>` : ''}${review.pageError ? `<p class="push-review-warning" role="alert">${escapeHtml(review.pageError)}</p>` : ''}</div>
      </div>
      <footer><button class="push-review-cancel" data-action="cancel-push-review">Cancel</button><button class="primary-button" data-action="${blocked ? 'fetch-push-review' : 'confirm-push-review'}" ${noOutgoing ? 'disabled' : ''}>${icon(blocked ? 'sync' : p.publish ? 'cloud-upload' : 'arrow-up')} ${blocked ? review.refreshed ? 'Refresh Review' : 'Fetch and Review' : confirmLabel}</button></footer>
    </section>
  </div>`;
}

function rememberPushReviewOrigin(kind, branch) {
  ui.pushReviewOrigin = { root: ui.snapshot?.root, kind, branch };
}

function restorePushReviewFocus(origin, review) {
  if (ui.pushReview || ui.workflow || ui.commitReviewOpen || ui.worktreeReview || review.root !== ui.snapshot?.root) return;
  const kind = origin?.root === review.root ? origin.kind : undefined;
  const preferred = kind === 'history-branch'
    ? [`[data-log-branch="${CSS.escape(origin.branch)}"][data-branch-remote="false"]`]
    : kind === 'branch-picker' ? ['[data-action="branches"]']
    : kind === 'toolbar-more' ? ['[data-action="toolbar-more"]']
    : kind === 'history-more' ? ['[data-action="history-toolbar-more"]']
    : kind === 'commit-message' || (!kind && review.afterCommit) ? ['#commit-message', '[data-action="edit-commit-message"]']
    : ['[data-action="push"]'];
  const fallback = surface === 'history' ? ['#graph-search', '[data-action="history-toolbar-more"]'] : ['#commit-message', '[data-action="branches"]'];
  const visible = element => !element.matches(':disabled') && element.getClientRects().length && !element.closest('[inert]');
  for (const choice of [...preferred, ...fallback]) {
    const element = [...app.querySelectorAll(choice)].find(visible);
    if (element) { element.focus({ preventScroll: true }); return; }
  }
}

function respondPushReview(choice) {
  if (!ui.pushReview) return;
  const review = ui.pushReview;
  const { id, root } = review;
  const origin = ui.pushReviewOrigin;
  ui.pushReview = undefined;
  if (choice === 'cancel') ui.pushReviewOrigin = undefined;
  clearPushCommitPreview(true);
  render();
  post('respondPushReview', { id, root, choice });
  restorePushReviewFocus(origin, review);
}

function clearPushCommitPreview(clearCache = false) {
  ui.pushDetailsRequestId++;
  ui.pushSelectedHash = undefined;
  ui.pushDetails = undefined;
  ui.pushDetailsLoading = false;
  ui.pushDetailsError = undefined;
  if (clearCache) ui.pushDetailsCache.clear();
}

function selectPushCommit(hash, retry = false) {
  if (!ui.pushReview?.preview.commits.some((commit) => commit.hash === hash)) return;
  if (ui.pushSelectedHash === hash && !retry) clearPushCommitPreview();
  else {
    clearPushCommitPreview();
    ui.pushSelectedHash = hash;
    ui.pushDetails = ui.pushDetailsCache.get(hash);
    ui.pushDetailsLoading = !ui.pushDetails;
    if (ui.pushDetailsLoading) post('pushCommitDetails', { id: ui.pushReview.id, root: ui.pushReview.root, hash, requestId: ui.pushDetailsRequestId });
  }
  render();
}

function renderPushCommitPreview(commit) {
  let content = '';
  if (ui.pushDetailsLoading) content = '<div class="commit-recent-status" role="status">Loading changed files…</div>';
  else if (ui.pushDetailsError) content = `<div class="commit-recent-status" role="alert">${escapeHtml(ui.pushDetailsError)} <button data-push-retry="${escapeHtml(commit.hash)}">Retry</button></div>`;
  else if (ui.pushDetails) {
    const files = ui.pushDetails.files || [];
    content = `<div class="commit-recent-file-count">${files.length ? `${files.length} ${files.length === 1 ? 'changed file' : 'changed files'}` : 'No file changes in this commit'}</div>${files.map((file) => {
      const { kind, label } = commitFileState(file);
      return `<button class="commit-recent-file push-preview-file ${kind}" data-push-file="${escapeHtml(file.path)}" data-push-hash="${escapeHtml(commit.hash)}" title="${label}: ${escapeHtml(file.originalPath ? `${file.originalPath} → ${file.path}` : file.path)}" aria-label="${label}: ${escapeHtml(file.path)}; view committed diff">${renderFileTypeIcon(file, ui.pushDetails.fileIcons)}${renderCompactCommitFile(file)}</button>`;
    }).join('')}`;
  }
  return `<div class="push-commit-files" id="push-files-${ui.pushReview.id}-${escapeHtml(commit.hash)}" aria-busy="${ui.pushDetailsLoading}">${content}</div>`;
}

function commitFileState(file) {
  const kind = ({ A: 'added', D: 'deleted', R: 'renamed', C: 'added' })[file.status?.[0]] || 'modified';
  return { kind, label: ({ added: 'Added', deleted: 'Deleted', renamed: 'Renamed', modified: 'Modified' })[kind] };
}

function renderCompactCommitFile(file) {
  const split = file.path.lastIndexOf('/');
  const filename = file.path.slice(split + 1);
  const directory = split < 0 ? '' : file.path.slice(0, split);
  const parts = directory.split('/');
  const shortDirectory = parts.length > 2 ? `…/${parts.slice(-2).join('/')}` : directory;
  return `<span class="preview-file-copy ${directory ? 'has-directory' : ''}"><span class="preview-file-name">${escapeHtml(filename)}</span>${directory ? `<span class="preview-file-directory">${escapeHtml(shortDirectory)}</span>` : ''}</span>`;
}

function clearRecentCommitPreview(clearCache = false) {
  ui.recentRequestId++;
  ui.recentSelectedHash = undefined;
  ui.recentDetails = undefined;
  ui.recentDetailsLoading = false;
  ui.recentDetailsError = undefined;
  if (clearCache) ui.recentDetailsCache.clear();
}

function selectRecentCommit(hash, retry = false) {
  if (!ui.snapshot || !recentCommits(ui.snapshot).some((commit) => commit.hash === hash)) return;
  if (ui.recentSelectedHash === hash && !retry) {
    clearRecentCommitPreview();
  } else {
    clearRecentCommitPreview();
    ui.recentSelectedHash = hash;
    ui.recentDetails = ui.recentDetailsCache.get(hash);
    ui.recentDetailsLoading = !ui.recentDetails;
    if (ui.recentDetailsLoading) post('recentCommitDetails', { hash, root: ui.snapshot.root, requestId: ui.recentRequestId });
  }
  render();
  if (ui.recentSelectedHash === hash) requestAnimationFrame(() => revealRecentCommit(hash));
}

function revealRecentCommit(hash) {
  if (ui.recentSelectedHash !== hash || ui.recentCommitsCollapsed) return;
  const list = app.querySelector('#kivo-recent-list');
  const entry = list?.querySelector(`[data-recent-commit="${CSS.escape(hash)}"]`)?.closest('.commit-recent-entry');
  if (!entry || !list.clientHeight) return;
  const bounds = list.getBoundingClientRect();
  const focused = document.activeElement;
  const target = entry.contains(focused) && !focused.matches('[data-recent-commit]') ? focused : entry;
  const item = target.getBoundingClientRect();
  if (item.top < bounds.top || item.height > list.clientHeight) list.scrollTop += item.top - bounds.top;
  else if (item.bottom > bounds.bottom) list.scrollTop += item.bottom - bounds.bottom;
  ui.recentScrollTop = list.scrollTop;
}

function recentCommits(s) { return (s.recentCommits || s.commits || []).slice(0, 5); }

function renderRecentCommitPreview(commit) {
  let content = '';
  if (ui.recentDetailsLoading) content = '<div class="commit-recent-status" role="status">Loading changed files…</div>';
  else if (ui.recentDetailsError) content = `<div class="commit-recent-status" role="alert">${escapeHtml(ui.recentDetailsError)} <button data-recent-retry="${escapeHtml(commit.hash)}">Retry</button></div>`;
  else if (ui.recentDetails) {
    const files = ui.recentDetails.files || [];
    content = `<div class="commit-recent-file-count">${files.length} ${files.length === 1 ? 'changed file' : 'changed files'}</div>${files.slice(0, 8).map((file) => {
      const { kind, label } = commitFileState(file);
      return `<button class="commit-recent-file ${kind}" data-recent-file="${escapeHtml(file.path)}" data-original-path="${escapeHtml(file.originalPath || '')}" data-kind="${escapeHtml(file.status || '')}" title="${label}: ${escapeHtml(file.originalPath ? `${file.originalPath} → ${file.path}` : file.path)}" aria-label="${label}: ${escapeHtml(file.path)}; view committed diff">${renderFileTypeIcon(file, ui.recentDetails.fileIcons)}${renderCompactCommitFile(file)}</button>`;
    }).join('')}${files.length > 8 ? `<div class="commit-recent-status">${files.length - 8} more in History</div>` : ''}`;
  }
  return `<div class="commit-recent-preview" id="recent-${escapeHtml(commit.hash)}" aria-busy="${ui.recentDetailsLoading}">${content}<button class="commit-recent-history" data-recent-history="${escapeHtml(commit.hash)}">Open in History ${icon('arrow-right')}</button></div>`;
}

function renderRecentCommits(s) {
  const commits = recentCommits(s);
  return `<section class="commit-recent" aria-label="Recent commits">
    <div class="commit-lower-heading"><button class="commit-recent-toggle" data-action="toggle-recent-commits" aria-label="${ui.recentCommitsCollapsed ? 'Expand' : 'Collapse'} recent commits" aria-expanded="${!ui.recentCommitsCollapsed}" aria-controls="kivo-recent-list">${icon(ui.recentCommitsCollapsed ? 'chevron-right' : 'chevron-down')}<span>Recent commits</span></button><button class="commit-recent-view-all" data-action="show-log" aria-label="Show all commit history">View all</button></div>
    <div class="commit-recent-list" id="kivo-recent-list" ${ui.recentCommitsCollapsed ? 'hidden' : ''}>${commits.length ? commits.map((commit) => {
      const timestamp = absoluteTime(commit.date);
      const time = recentCommitTime(commit.date);
      const expanded = ui.recentSelectedHash === commit.hash;
      return `<div class="commit-recent-entry" data-hash="${escapeHtml(commit.hash)}"><button class="commit-recent-row ${commit.unpushedTo ? 'unpushed' : ''}" data-recent-commit="${escapeHtml(commit.hash)}" aria-expanded="${expanded}" ${expanded ? `aria-controls="recent-${escapeHtml(commit.hash)}"` : ''} title="${expanded ? 'Hide' : 'Show'} changed files · ${escapeHtml(commit.subject)}">
        <span class="commit-recent-node" aria-hidden="true"></span><span class="commit-recent-copy"><strong title="${escapeHtml(commit.subject)}">${escapeHtml(commit.subject)}</strong><span class="commit-recent-meta"><code>${escapeHtml(commit.shortHash)}</code>${renderUnpushedBadge(commit)}<span class="commit-recent-author" title="${escapeHtml(commit.author)}">${escapeHtml(commit.author)}</span><time datetime="${escapeHtml(commit.date)}" title="${timestamp}">${escapeHtml(time)}</time></span></span>
      </button>${expanded ? renderRecentCommitPreview(commit) : ''}</div>`;
    }).join('') : '<div class="commit-recent-empty" role="status">No commits yet. Your first commit will appear here.</div>'}</div>
  </section>`;
}

function renderFile(change, listId) {
  const checked = ui.selected.has(change.path);
  const fileState = fileStateSummary(change);
  const mixed = hasStagedAndWorkingTreeEdits(change);
  const filename = change.path.split('/').pop();
  const parent = change.path.includes('/') ? change.path.slice(0, change.path.lastIndexOf('/')) : '';
  return `<div class="file-row ${change.kind} ${checked ? 'selected' : ''} ${ui.focusedPath === change.path ? 'focused' : ''}" draggable="${!ui.busy}" data-file-row data-path="${escapeHtml(change.path)}" data-list-id="${escapeHtml(listId)}" title="${escapeHtml(change.path)}">
    <label class="check"><input type="checkbox" tabindex="-1" aria-label="Select ${escapeHtml(change.path)}" data-select="${escapeHtml(change.path)}" ${checked ? 'checked' : ''} ${ui.busy ? 'disabled' : ''}><span></span></label>
    <button class="file-main" data-diff="${escapeHtml(change.path)}" data-original-path="${escapeHtml(change.originalPath || '')}" data-kind="${escapeHtml(change.kind)}" tabindex="${ui.focusedPath === change.path ? '0' : '-1'}" aria-keyshortcuts="Enter Space Shift+F10 M" aria-label="Preview diff for ${escapeHtml(change.path)}; ${escapeHtml(fileState)}; ${escapeHtml(fileStateTitle(change))}; ${checked ? 'selected for commit' : 'not selected for commit'}; Space to toggle selection, Shift+F10 for actions, M to move to another changelist" title="${escapeHtml(change.path)} · ${escapeHtml(fileStateTitle(change))} · Press M to move to another changelist">
      ${renderFileTypeIcon(change)}<span class="file-name">${escapeHtml(filename)}</span>${parent ? `<span class="file-parent">${escapeHtml(parent)}</span>` : ''}
    </button>
    ${mixed ? `<span class="file-mixed-state" aria-hidden="true" title="${escapeHtml(fileStateTitle(change))}">${worktreeText('Staged + edits', '已暂存 + 未暂存')}</span>` : ''}
    <button class="file-more" tabindex="-1" data-file-menu aria-label="More actions for ${escapeHtml(change.path)}" title="More actions" aria-haspopup="menu" aria-expanded="${ui.fileContextMenu?.path === change.path}">${icon('more')}</button>
  </div>`;
}

function renderFileTypeIcon(change, fileIcons = ui.snapshot?.fileIcons) {
  const fileIcon = fileIcons?.[change.path];
  if (fileIcon?.kind === 'image' && fileIcon.uri) {
    return `<img class="file-type-icon" src="${escapeHtml(fileIcon.uri)}" alt="" aria-hidden="true">`;
  }
  if (fileIcon?.kind === 'font' && fileIcon.character && /^[a-zA-Z0-9_-]+$/.test(fileIcon.fontFamily || '')) {
    const color = /^#[0-9a-f]{3,8}$/i.test(fileIcon.color || '') ? ` data-glyph-color="${fileIcon.color}"` : '';
    const fontSize = /^\d+(?:\.\d+)?%$/.test(fileIcon.fontSize || '') ? ` data-glyph-size="${fileIcon.fontSize}"` : '';
    return `<span class="file-type-icon file-type-glyph" aria-hidden="true" data-glyph-family="${fileIcon.fontFamily}"${color}${fontSize}>${escapeHtml(fileIcon.character)}</span>`;
  }
  return icon('file-code', 'file-type-icon file-type-icon-fallback');
}

function renderFileContextMenu() {
  const menu = ui.fileContextMenu;
  if (!menu) return '';
  const change = ui.snapshot?.changes.find((candidate) => candidate.path === menu.path) || menu.change || { path: menu.path, kind: menu.kind || 'modified' };
  const filename = change.path.split('/').pop() || change.path;
  const list = ui.snapshot?.changelists.find((candidate) => candidate.id === menu.listId);
  const partialDiff = change.staged && change.kind !== 'conflict' && change.workingTreeStatus !== '.' && change.workingTreeStatus !== 'R';
  const openFileDisabled = change.kind === 'deleted' || ui.busy;
  return `<div class="context-menu file-context-menu" data-file-context role="menu" aria-label="Actions for ${escapeHtml(change.path)}">
    <div class="context-menu-title file-context-title">
      <span class="file-context-icon">${renderFileTypeIcon(change)}</span>
      <span class="file-context-copy"><strong title="${escapeHtml(change.path)}">${escapeHtml(filename)}</strong><small title="${escapeHtml(change.path)}">${escapeHtml(change.path)}</small></span>
      <span class="file-context-status status ${change.kind}">${iconFor(change.kind)}</span>
    </div>
    <div class="context-menu-separator" role="separator"></div>
    <button role="menuitem" data-file-context-action="open-diff" aria-keyshortcuts="D" ${ui.busy ? 'disabled' : ''}>${icon('diff')}<span>Open Diff</span><kbd aria-hidden="true">D</kbd></button>
    ${partialDiff ? `<button role="menuitem" data-file-context-action="open-staged-diff" ${ui.busy ? 'disabled' : ''}>${icon('diff')}<span>Staged Diff</span><kbd>HEAD → Index</kbd></button><button role="menuitem" data-file-context-action="open-unstaged-diff" ${ui.busy ? 'disabled' : ''}>${icon('diff')}<span>Unstaged Diff</span><kbd>Index → File</kbd></button>` : ''}
    <button role="menuitem" data-file-context-action="open-file" aria-keyshortcuts="F" ${openFileDisabled ? 'disabled' : ''}>${icon('go-to-file')}<span>Open File</span><kbd aria-hidden="true">F</kbd></button>
    <button role="menuitem" data-file-context-action="reveal" ${change.kind === 'deleted' ? 'disabled' : ''}>${icon('folder-opened')}<span>Reveal in Explorer</span></button>
    <button role="menuitem" data-file-context-action="copy-path" aria-keyshortcuts="C">${icon('copy')}<span>Copy Relative Path</span><kbd aria-hidden="true">C</kbd></button>
    <div class="context-menu-separator" role="separator"></div>
    <button role="menuitem" data-file-context-action="timeline" aria-keyshortcuts="H">${icon('history')}<span>File History &amp; Diff</span><kbd aria-hidden="true">H</kbd></button>
    <button role="menuitem" data-file-context-action="history">${icon('filter')}<span>Filter History by File</span></button>
    <button role="menuitem" data-file-context-action="blame" aria-keyshortcuts="B" ${openFileDisabled ? 'disabled' : ''}>${icon('account')}<span>Blame Entire File</span><kbd aria-hidden="true">B</kbd></button>
    <div class="context-menu-separator" role="separator"></div>
    ${change.kind === 'modified' ? '<button role="menuitem" data-file-context-action="hunks">' + icon('code') + '<span>Commit Selected Hunks…</span></button>' : ''}
    ${change.kind === 'untracked' ? `<button role="menuitem" data-file-context-action="track" ${ui.busy ? 'disabled' : ''}>${icon('add')}<span>Track and Stage</span></button>` : ''}
    <button role="menuitem" data-file-context-action="move" aria-keyshortcuts="M" ${ui.busy ? 'disabled' : ''}>${icon('arrow-swap')}<span>Move to Changelist…</span><kbd aria-hidden="true">M</kbd></button>
    ${list?.changes.length && list.changes.length > 1 ? `<button role="menuitem" data-file-context-action="select-list" ${ui.busy ? 'disabled' : ''}>${icon('list-selection')}<span>Select Matching Files in Changelist</span></button>` : ''}
    <div class="context-menu-separator" role="separator"></div>
    <button role="menuitem" class="danger-action" data-file-context-action="rollback" ${ui.busy ? 'disabled' : ''}>${icon('discard')}<span>${ui.selected.has(change.path) && changeSelection().selectedChanges.length > 1 && !changeSelection().hiddenCount ? `Rollback ${changeSelection().selectedChanges.length} selected files…` : 'Rollback file…'}</span></button>
  </div>`;
}

function renderRef(ref) {
  const kind = ref.kind === 'remote' ? 'remote' : ref.kind === 'tag' ? 'tag' : 'local';
  return `<span class="graph-ref ${kind} ${ref.current ? 'current' : ''}" title="${escapeHtml(`${ref.current ? 'HEAD · ' : ''}${ref.name}`)}">${icon(ref.kind === 'tag' ? 'tag' : ref.kind === 'remote' ? 'cloud' : 'git-branch')}<span>${ref.current ? 'HEAD · ' : ''}${escapeHtml(ref.name)}</span></span>`;
}

function renderRowRefs(refs = []) {
  if (!refs.length) return '';
  const primary = refs.find(ref => ref.current) || refs[0];
  const full = refs.map(ref => `${ref.current ? 'HEAD · ' : ''}${ref.name}`).join('\n');
  const kind = primary.kind === 'tag' ? 'tag' : primary.kind === 'remote' ? 'remote' : 'local';
  return `<span class="log-row-refs" title="${escapeHtml(full)}"><span class="graph-ref ${kind}">${icon(kind === 'tag' ? 'tag' : kind === 'remote' ? 'cloud' : 'git-branch')}<span>${escapeHtml(primary.name)}</span></span>${refs.length > 1 ? `<span class="ref-overflow" aria-label="${refs.length - 1} more refs: ${escapeHtml(full)}">+${refs.length - 1}</span>` : ''}</span>`;
}

function renderHistorySubject(commit, repositoryName, headBranch) {
  const original = commit.subject || '';
  const merge = (commit.parents?.length || 0) > 1;
  // Only abbreviate unambiguous generated labels. Free-form subjects are
  // kept intact, and the original remains the value for search/copy/details.
  const request = merge && /^(?:Accept )?Merge Request #(\d+)(?=\s*(?:[:(]|$))/i.exec(original);
  const issue = !merge && /^((?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([\w.-]+\))?!?):\s+([\w.-]+)#(\d+)\s+(\S.*)$/u.exec(original);
  const projectIssue = issue && issue[2].toLowerCase() === repositoryName?.toLowerCase();
  const label = request ? (document.body.dataset.locale === 'zh' ? `合并请求 #${request[1]}` : `Merge Request #${request[1]}`) : projectIssue ? issue[4] : original;
  const abbreviated = label !== original;
  const head = headBranch === '(detached)' ? 'Detached HEAD' : headBranch;
  return {
    title: `<div class="log-subject">${merge ? icon('git-merge', 'log-merge-mark') : ''}<strong data-commit-subject ${abbreviated ? `data-full-subject="${escapeHtml(original)}" aria-hidden="true"` : ''}>${escapeHtml(label)}</strong>${abbreviated ? `<span class="log-original-subject">${escapeHtml(original)}</span>` : ''}${head ? `<span class="log-head-badge" title="${escapeHtml(head === 'Detached HEAD' ? head : `HEAD · ${head}`)}">HEAD</span>` : ''}</div>`,
    issue: projectIssue ? `<span class="log-issue-label" title="${escapeHtml(`${issue[2]}#${issue[3]}`)}">${escapeHtml(`${issue[1]} · #${issue[3]}`)}</span>` : ''
  };
}

function renderUnpushedBadge(commit) {
  if (!commit.unpushedTo) return '';
  const label = `Not pushed to ${commit.unpushedTo} · Compared with the local tracking ref`;
  return `<span class="unpushed-badge" role="img" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">${icon('arrow-up')}<span>Unpushed</span></span>`;
}

// If the common parent is on the next row, round into the actual node.
// Read neighbors from the full list so a virtual window boundary is invisible.
function joinsNextRow(child, parent) {
  return child?.parents?.length === 1 && parent && child.parents[0] === parent.hash &&
    child.lane !== parent.lane && child.parentLanes?.[0] === parent.lane &&
    child.laneTransitions?.some(route => route.kind === 'through' && route.to === parent.lane);
}

function renderGraphSvg(commits, index, graph, rowHeight = GRAPH_ROW_HEIGHT) {
  const commit = commits[index];
  const previous = commits[index - 1];
  const { graphWidth, origin } = graph;
  const { laneWidth, nodeRadius, mergeNodeRadius } = graph.rows[index] || graph;
  const point = lane => origin + lane * laneWidth;
  const x = point(commit.lane);
  const mid = rowHeight / 2;
  const lines = [];
  const edge = (kind, lane, path, color = lane) => {
    lines.push(`<path class="graph-edge ${kind} graph-lane-${color % 6}" data-lane="${lane}" d="${path}"/>`);
  };
  const transitions = commit.laneTransitions || [];
  const through = transitions.filter(route => route.kind === 'through');
  for (const route of through) {
    const from = point(route.from);
    const to = point(route.to);
    edge('through', route.from, from === to ? `M ${from} 0 V ${rowHeight}`
      : `M ${from} 0 C ${from} ${mid * .82}, ${to} ${mid * 1.18}, ${to} ${rowHeight}`);
  }
  const routed = transitions.length || commit.hasIncoming !== undefined;
  const incoming = routed ? (commit.hasIncoming ? [commit.lane] : []) : commit.incomingLanes || [];
  for (const lane of incoming) {
    const from = point(lane);
    edge('incoming', lane, from === x ? `M ${x} 0 V ${mid}`
      : `M ${from} 0 C ${from} ${mid / 2}, ${x} ${mid / 2}, ${x} ${mid}`);
  }
  if (joinsNextRow(previous, commit)) {
    // The previous section may have used a different lane spacing.
    const from = origin + previous.lane * (graph.rows[index - 1] || graph).laneWidth;
    edge('incoming', previous.lane, `M ${from} 0 C ${from} ${mid * .65}, ${x + (from - x) * .65} ${mid}, ${x} ${mid}`);
  }
  const parents = routed ? transitions.filter(route => route.kind === 'parent').map(route => route.to) : commit.parentLanes || [];
  for (const lane of parents) {
    const to = point(lane);
    // Keep the side branch's color right up to the line it rejoins.
    const returning = through.some(route => route.to === lane);
    if (returning && joinsNextRow(commit, commits[index + 1])) {
      edge('outgoing', lane, `M ${x} ${mid} V ${rowHeight}`, commit.lane);
      continue;
    }
    const path = x === to ? `M ${x} ${mid} V ${rowHeight}`
      : `M ${x} ${mid} C ${x + (to - x) * .65} ${mid}, ${to} ${mid * 1.35}, ${to} ${rowHeight}`;
    edge('outgoing', lane, path, returning && parents.length === 1 ? commit.lane : lane);
  }
  const merge = commit.parents?.length > 1;
  const radius = merge ? mergeNodeRadius : nodeRadius;
  const laneClass = `graph-lane-${commit.lane % 6}`;
  const halo = laneWidth >= 12
    ? `<circle class="selection-halo ${laneClass}" cx="${x}" cy="${mid}" r="${Math.min(radius + 3.5, laneWidth / 2 - .5)}"/>` : '';
  const node = `<circle class="graph-node ${laneClass}${merge ? ' merge' : ''}" data-lane="${commit.lane}" cx="${x}" cy="${mid}" r="${radius}"/>`;
  const viewBox = `0 0 ${graphWidth} ${rowHeight}`;
  const tight = laneWidth < 11 ? ' graph-tight' : '';
  return `<svg class="graph-svg${tight}" viewBox="${viewBox}" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg><svg class="graph-node-svg${tight}" viewBox="${viewBox}" aria-hidden="true">${halo}${node}</svg>`;
}

function buildPathTree(items) {
  const root = { directories: new Map(), leaves: [] };
  for (const item of items) {
    const segments = String(item.path || item.name || '').split('/').filter(Boolean);
    const leaf = segments.pop();
    if (!leaf) continue;
    let node = root;
    for (const segment of segments) {
      if (!node.directories.has(segment)) node.directories.set(segment, { directories: new Map(), leaves: [] });
      node = node.directories.get(segment);
    }
    node.leaves.push({ ...item, leaf });
  }
  return root;
}

function compactPathDirectory(name, child) {
  const segments = [name];
  while (!child.leaves.length && child.directories.size === 1) {
    const [segment, next] = child.directories.entries().next().value;
    segments.push(segment);
    child = next;
  }
  return { segments, child };
}

// Deep paths still need room for labels in user-resized side panes.
const historyTreeIndent = (depth) => Math.min(depth, 3) * 7;
const renderHistoryPathLabel = (path) => path.split('/').map(escapeHtml).join('/<wbr>');

function renderCommitFileTree(node, reading, depth = 0, parentPath = '') {
  const indent = historyTreeIndent(depth);
  const folders = [...node.directories.entries()].sort(([left], [right]) => left.localeCompare(right));
  return `${folders.map(([name, child]) => {
    const compact = compactPathDirectory(name, child);
    const label = compact.segments.join('/');
    const folderPath = parentPath ? `${parentPath}/${label}` : label;
    return `<div class="commit-file-folder" data-px-tree-indent="${indent}" title="${escapeHtml(folderPath)}">${icon('folder')}<span class="commit-file-folder-name">${renderHistoryPathLabel(label)}</span></div>${renderCommitFileTree(compact.child, reading, depth + 1, folderPath)}`;
  }).join('')}${node.leaves.sort((left, right) => left.leaf.localeCompare(right.leaf)).map((file) => {
    const kind = file.status === 'D' ? 'deleted' : file.status === 'A' ? 'added' : 'modified';
    const current = file.path === reading.path;
    const tabStop = current || (!reading.path && !reading.firstSeen);
    reading.firstSeen = true;
    return `<button class="commit-file tree-file" data-px-tree-indent="${indent}" tabindex="${tabStop ? 0 : -1}" ${current ? 'aria-current="true"' : ''} data-commit-file="${escapeHtml(file.path)}" data-commit-kind="${escapeHtml(file.status)}" data-commit-original="${escapeHtml(file.originalPath || '')}" title="Preview diff for ${escapeHtml(file.path)} · Enter or double-click to pin">${renderFileTypeIcon(file, ui.commitDetails?.fileIcons)}<span class="commit-file-name">${escapeHtml(file.leaf)}</span><span class="status ${kind}">${escapeHtml(file.status)}</span></button>`;
  }).join('')}`;
}

function commitDetailBody(body, subject) {
  if (!body || body === subject) return '';
  if (!subject || !body.startsWith(subject)) return body;
  // Git sends %B, but the fixture and some callers may supply body-only text.
  // Strip an exact subject line, never a same-line prefix of distinct text.
  const remainder = body.slice(subject.length);
  return /^\r?\n/.test(remainder) ? remainder.replace(/^\r?\n(?:[\t ]*\r?\n)*/, '') : body;
}

function renderCommitDetails(s) {
  const toolbar = `<div class="commit-detail-toolbar"><span class="commit-detail-caption">Commit details</span><span class="toolbar-spacer"></span><button class="idea-toolbar-button" data-action="refresh" aria-label="Refresh History" title="Refresh History">${icon('refresh')}</button>${ui.selectedCommitHash ? `<button class="idea-toolbar-button" data-action="close-commit" aria-label="Clear selected commit" title="Clear selection">${icon('close')}</button>` : ''}</div>`;
  if (!ui.selectedCommitHash) {
    return `<aside class="commit-detail commit-detail-empty" id="kivo-log-details" aria-label="Commit details">${toolbar}<div class="commit-detail-empty-copy"><div class="detail-empty-mark">${icon('git-commit')}</div><strong>Select a commit</strong><span>Its changed files and commit message appear here.</span></div></aside>`;
  }
  const details = ui.commitDetails?.hash === ui.selectedCommitHash ? ui.commitDetails : undefined;
  const commit = graphCommits().find(item => item.hash === ui.selectedCommitHash)
    || s.commits.find(item => item.hash === ui.selectedCommitHash) || details;
  if (!commit) {
    return `<aside class="commit-detail commit-detail-empty" id="kivo-log-details" data-detail-commit="${escapeHtml(ui.selectedCommitHash)}" aria-label="Commit details">${toolbar}<div class="inline-empty" role="${ui.commitDetailsError ? 'alert' : 'status'}">${ui.commitDetailsError ? `${escapeHtml(ui.commitDetailsError)} <button data-action="retry-commit">Retry</button>` : `${icon('loading', 'codicon-modifier-spin')} Loading commit details…`}</div></aside>`;
  }
  const metadataHeight = Math.round(ui.commitMetadataHeight);
  const body = commitDetailBody(details?.body, commit.subject);
  const readingPath = ui.historyFile?.hash === ui.selectedCommitHash ? ui.historyFile?.path : undefined;
  const reading = { path: details?.files.some(file => file.path === readingPath) ? readingPath : undefined, firstSeen: false };
  return `<aside class="commit-detail" id="kivo-log-details" data-detail-commit="${escapeHtml(ui.selectedCommitHash)}" aria-label="Commit details" data-px-commit-metadata-height="${metadataHeight}">
    ${toolbar}
    <div class="commit-metadata" tabindex="0" aria-label="Commit metadata">
      <h3 class="commit-detail-head"><strong title="${escapeHtml(commit.subject)}">${escapeHtml(commit.subject)}</strong></h3>
      <div class="commit-detail-meta">${renderCommitAuthor(commit.author)}<time datetime="${escapeHtml(commit.date || '')}">${absoluteTime(commit.date)}</time><code title="${escapeHtml(commit.hash)}">${escapeHtml(commit.shortHash || commit.hash.slice(0, 7))}</code></div>
      ${commit.refs?.length ? `<div class="commit-detail-refs">${commit.refs.map(renderRef).join('')}</div>` : ''}
      ${body ? `<p class="commit-body">${escapeHtml(body)}</p>` : ''}
      ${details?.parents?.length ? `<div class="detail-parents"><span>Parents</span>${details.parents.map((parent) => `<code title="${escapeHtml(parent)}">${escapeHtml(parent.slice(0, 8))}</code>`).join('')}</div>` : ''}
    </div>
    <div class="commit-detail-splitter" data-commit-detail-splitter role="separator" aria-label="Resize commit information and changed files" aria-orientation="horizontal" tabindex="0" title="Drag to resize. Double-click to reset."></div>
    <section class="commit-files-panel" aria-labelledby="kivo-log-changed-files">
      <h3 class="details-section-heading"><span id="kivo-log-changed-files">Changed Files</span>${details ? `<span class="details-count">${details.files.length}</span>` : ''}</h3>
      ${ui.commitDetailsLoading && !details ? `<div class="detail-loading">${icon('loading', 'codicon-modifier-spin')} Loading changed files…</div>` : ''}
      ${ui.commitDetailsError && !details ? `<div class="detail-error" role="alert">${icon('error')}<span>${escapeHtml(ui.commitDetailsError)}</span><button class="text-button" data-action="retry-commit">Retry</button></div>` : ''}
      ${details ? `<div class="commit-files file-tree">${details.files.length ? renderCommitFileTree(buildPathTree(details.files), reading) : '<span class="detail-muted">No file changes reported</span>'}</div>` : ''}
    </section>
  </aside>`;
}

function renderLogBranchLabel(label) {
  const lastSlash = label.lastIndexOf('/');
  const prefix = lastSlash === -1 ? '' : `<span class="log-branch-prefix">${renderHistoryPathLabel(label.slice(0, lastSlash + 1))}</span>`;
  return `<span class="checkout-branch-label">${prefix}<span class="log-branch-tail">${escapeHtml(label.slice(lastSlash + 1))}</span></span>`;
}

function renderLogBranchRow(branch, depth = 0, sync = '') {
  const kind = branch.kind === 'tag' ? 'tag' : 'branch';
  const label = branch.leaf || branch.name;
  const blockedWorktree = branch.occupiedWorktree && branch.occupiedWorktree.status !== 'live';
  const worktreePath = branch.occupiedWorktree?.path || branch.worktreePath;
  const badges = `${branch.current ? '<small class="log-branch-head" title="Current checkout (HEAD)">HEAD</small>' : ''}${sync}${worktreePath ? `<small class="worktree-badge" title="${escapeHtml(worktreePath)}">${blockedWorktree ? 'Worktree unavailable' : branch.current ? 'Shared branch' : 'Worktree'}</small>` : ''}`;
  const row = `<button class="log-branch-row ${branch.current ? 'current' : ''} ${ui.graphBranchFilter === branch.name ? 'selected' : ''}" data-px-tree-indent="${historyTreeIndent(depth)}" data-log-branch="${escapeHtml(branch.name)}" data-branch-ref="${escapeHtml(branch.name)}" data-branch-remote="${branch.remote ? 'true' : 'false'}" data-branch-kind="${kind}" aria-pressed="${ui.graphBranchFilter === branch.name}" aria-haspopup="menu" title="Show ${escapeHtml(branch.name)} history${kind === 'branch' && !branch.current ? ' · Double-click or Alt+Enter to switch' : ''} · Right-click for ${kind} actions">${icon(branch.current && ui.checkoutPending ? 'loading' : branch.remote ? 'cloud' : kind === 'tag' ? 'tag' : 'git-branch', branch.current && ui.checkoutPending ? 'codicon-modifier-spin' : '')}<span class="log-branch-copy">${renderLogBranchLabel(label)}${badges ? `<span class="log-branch-status">${badges}</span>` : ''}</span></button>`;
  if (branch.remote || branch.current || kind === 'tag' || (!branch.worktreePath && (!branch.upstream || branch.upstreamGone))) return row;
  const title = branch.worktreePath ? `Open worktree · ${branch.worktreePath}` : `Update ${branch.name} from ${branch.upstream} (fast-forward only)`;
  return `<div class="log-branch-entry ${ui.graphBranchFilter === branch.name ? 'selected' : ''}">${row}<button class="log-branch-update" data-update-branch="${escapeHtml(branch.name)}" aria-label="${escapeHtml(title)}" title="${escapeHtml(title)}" ${ui.busy ? 'disabled' : ''}>${icon(branch.worktreePath ? 'folder-opened' : 'arrow-down')}</button></div>`;
}

function renderLogBranchSync(branch, snapshot) {
  if (branch.remote || branch.kind === 'tag') return '';
  const upstream = branch.current ? snapshot.upstream : branch.upstream;
  if (!upstream || branch.upstreamGone || branch.current && snapshot.upstreamGone) {
    const gone = branch.upstreamGone || branch.current && snapshot.upstreamGone;
    const title = gone ? 'Remote branch is missing. Right-click to publish it again.' : 'No upstream branch. Right-click to publish this local branch.';
    return `<small class="branch-publish-status" title="${title}">${gone ? 'Remote missing' : 'No upstream'}</small>`;
  }
  const behind = branch.current ? snapshot.behind : branch.behind;
  const ahead = branch.current ? snapshot.ahead : branch.ahead;
  const incoming = behind !== undefined ? behind > 0 : branch.tracking?.includes('<');
  const outgoing = ahead !== undefined ? ahead > 0 : branch.tracking?.includes('>');
  const failed = branch.current && ui.syncPhase === 'error';
  if (!incoming && !outgoing && !failed) return '';
  const title = `${behind === undefined && incoming ? 'Incoming commits' : `${behind ?? 0} incoming`}, ${ahead === undefined && outgoing ? 'outgoing commits' : `${ahead ?? 0} outgoing`} · ${upstream}${failed ? ' · Remote check failed' : ''}`;
  return `<span class="branch-sync-indicator" role="img" aria-label="${escapeHtml(title)}" title="${escapeHtml(title)}">${incoming ? `<span class="branch-sync-count branch-sync-incoming">${icon('arrow-down')}<b>${behind ?? ''}</b></span>` : ''}${outgoing ? `<span class="branch-sync-count branch-sync-outgoing">${icon('arrow-up')}<b>${ahead ?? ''}</b></span>` : ''}${failed ? icon('warning', 'branch-sync-error') : ''}</span>`;
}

function renderLogBranchTree(node, depth = 0, parentPath = '', forceExpanded = false, keepRemoteRoot = false) {
  const folders = [...node.directories.entries()].sort(([left], [right]) => left.localeCompare(right));
  return `${folders.map(([name, child]) => {
    const folderKey = parentPath ? `${parentPath}/${name}` : name;
    const compact = keepRemoteRoot ? { segments: [name], child } : compactPathDirectory(name, child);
    const label = compact.segments.join('/');
    const folderPath = parentPath ? `${parentPath}/${label}` : label;
    const expanded = forceExpanded || !ui.collapsedLogBranchFolders.has(folderKey);
    return `<div class="log-branch-folder-node ${expanded ? 'expanded' : 'collapsed'}" data-log-branch-folder-node="${escapeHtml(folderKey)}"><button class="log-branch-folder" data-px-tree-indent="${historyTreeIndent(depth)}" data-log-folder-toggle="${escapeHtml(folderKey)}" aria-expanded="${expanded}" title="${expanded ? 'Collapse' : 'Expand'} ${escapeHtml(folderPath)}">${icon('chevron-right', 'branch-folder-chevron')}<span class="log-branch-folder-name">${renderHistoryPathLabel(label)}</span></button>${expanded ? `<div class="log-branch-folder-children">${renderLogBranchTree(compact.child, depth + 1, folderPath, forceExpanded)}</div>` : ''}</div>`;
  }).join('')}${node.leaves.sort((left, right) => left.leaf.localeCompare(right.leaf)).map((branch) => renderLogBranchRow(branch, depth)).join('')}`;
}

function renderLogBranchPane(s) {
  const query = ui.logBranchQuery.trim().toLowerCase();
  const matches = (item) => !query || item.name.toLowerCase().includes(query);
  const current = s.branches.find(branch => !branch.remote && branch.current);
  const local = s.branches.filter((branch) => !branch.remote && !branch.current && matches(branch))
    .sort((left, right) => Number(right.current) - Number(left.current) || left.name.localeCompare(right.name));
  const remote = s.branches.filter((branch) => branch.remote && matches(branch));
  const tags = (s.tags || []).filter(matches).map((tag) => ({ ...tag, path: tag.name, name: tag.name, remote: false, kind: 'tag' }));
  const tagCount = (s.tags || []).length;
  const group = (key, label, items, emptyLabel) => {
    const expanded = Boolean(query) || ui.branchGroupsExpanded[key];
    const visibleCount = ui.branchVisibleCounts[key];
    const visible = expanded ? items.slice(0, visibleCount) : [];
    const remaining = Math.max(0, items.length - visible.length);
    const tree = key === 'local'
      ? visible.map((branch) => renderLogBranchRow(branch, 0, renderLogBranchSync(branch, s))).join('')
      : visible.length ? renderLogBranchTree(buildPathTree(visible), 0, '', Boolean(query), key === 'remote') : '';
    return `<section class="log-branch-group ${expanded ? 'expanded' : 'collapsed'}" data-branch-group-section="${key}">
      <button class="log-branch-group-title" data-branch-group="${key}" aria-expanded="${expanded}">${icon('chevron-right', 'branch-group-chevron')}<span>${label}</span><small>${items.length}</small></button>
      ${expanded ? `<div class="log-branch-group-body">${tree || (key === 'local' && !query ? '' : `<div class="branch-tree-empty">${emptyLabel}</div>`)}${remaining ? `<button class="branch-load-more" data-branch-more="${key}">Show ${Math.min(BRANCH_PAGE_SIZE, remaining)} more</button>` : ''}</div>` : ''}
    </section>`;
  };
  return `<aside class="log-branch-pane" id="kivo-log-branches" aria-label="History branches">
    <section class="log-current-branch" data-checkout-pending="${ui.checkoutPending}" aria-label="Current checkout"><small role="status" title="${escapeHtml(ui.checkoutPending ? ui.operationMessage : 'Current checkout')}">${escapeHtml(ui.checkoutPending ? ui.operationMessage : 'Current checkout')}</small>${current ? renderLogBranchRow(current, 0, renderLogBranchSync(current, s)) : `<span class="detached-checkout" title="${escapeHtml(s.branch === '(detached)' ? 'Detached HEAD' : s.branch)}">${icon(s.branch === '(detached)' ? 'git-commit' : 'git-branch')}${renderLogBranchLabel(s.branch === '(detached)' ? 'Detached HEAD' : s.branch)}</span>`}</section>
    <label class="log-branch-search">${icon('search')}<input id="log-branch-search" aria-label="Branch or tag" placeholder="Branch or tag" value="${escapeHtml(ui.logBranchQuery)}"></label>
    <div class="log-branch-tree">
      ${group('local', 'Local', local, query ? 'No matching local branches' : 'No other local branches')}
      ${group('remote', 'Remote', remote, query ? 'No matching remote branches' : 'No remote branches')}
      ${tagCount || query ? group('tags', 'Tags', tags, query ? 'No matching tags' : 'No tags') : ''}
    </div>
  </aside>`;
}

function renderBranchContextMenu() {
  const menu = ui.branchContextMenu;
  if (!menu) return '';
  const local = menu.kind === 'branch' && !menu.remote;
  const selected = local && ui.snapshot?.branches.find(branch => !branch.remote && branch.name === menu.ref);
  const target = local && !menu.current && menu.worktreePath;
  const worktreeAction = (mode, glyph, en, zh) => `<button role="menuitem" data-branch-context-action="worktree-${mode}" title="${escapeHtml(target)}" ${ui.busy ? 'disabled' : ''}>${icon(glyph)}<span>${worktreeText(en, zh)}</span></button>`;
  const trackedLocal = local && Boolean(menu.current ? ui.snapshot?.upstream : selected?.upstream) && !(menu.current ? ui.snapshot?.upstreamGone : selected?.upstreamGone);
  const refLabel = menu.kind === 'tag' ? 'tag' : 'branch';
  return `<div class="context-menu branch-context-menu" data-branch-context role="menu" aria-label="Actions for ${escapeHtml(menu.ref)}">
    <div class="context-menu-title branch-context-title"><span>${icon(menu.remote ? 'cloud' : menu.kind === 'tag' ? 'tag' : 'git-branch')}</span><strong title="${escapeHtml(menu.ref)}">${escapeHtml(menu.ref)}</strong></div>
    ${target ? `<small class="worktree-menu-path" title="${escapeHtml(target)}"><bdi dir="ltr">${escapeHtml(target)}</bdi></small>
      <button role="menuitem" data-branch-context-action="checkout" ${ui.busy ? 'disabled' : ''}>${icon('check')}<span>${worktreeText('Checkout…', '检出…')}</span></button>
      ${worktreeAction('review', 'git-compare', 'Review Worktree', '审查工作树')}
      ${worktreeAction('new', 'multiple-windows', 'Open in New Window', '在新窗口打开')}
      ${worktreeAction('here', 'folder-opened', 'Open in This Window', '在当前窗口打开')}`
      : menu.kind === 'branch' && !menu.current ? `<button role="menuitem" data-branch-context-action="checkout" ${ui.busy ? 'disabled' : ''}>${icon('check')}<span>Checkout</span></button>` : ''}
    ${trackedLocal && !target ? `<button role="menuitem" data-branch-context-action="update" ${ui.busy ? 'disabled' : ''}>${icon('arrow-down')}<span>Update from Remote</span></button>` : ''}
    ${local ? `<button role="menuitem" data-branch-context-action="push" ${ui.busy || ui.pushPreparing?.active ? 'disabled' : ''}>${icon(trackedLocal ? 'arrow-up' : 'cloud-upload')}<span>${trackedLocal ? 'Push…' : 'Publish Branch…'}</span></button>` : ''}
    ${menu.kind === 'branch' ? '<div class="context-menu-separator" role="separator"></div>' : ''}
    ${menu.kind === 'branch' && !menu.current ? `<button role="menuitem" data-branch-context-action="compare" aria-keyshortcuts="D" ${ui.busy ? 'disabled' : ''}>${icon('compare-changes')}<span>Compare with Current</span><kbd aria-hidden="true">D</kbd></button>` : ''}
    <button role="menuitem" data-branch-context-action="filter" aria-keyshortcuts="H">${icon('filter')}<span>Show History</span><kbd aria-hidden="true">H</kbd></button>
    ${target ? worktreeAction('copy', 'files', 'Copy Worktree Path', '复制工作树路径') : ''}
    <button role="menuitem" data-branch-context-action="copy" aria-keyshortcuts="C">${icon('copy')}<span>Copy ${menu.kind === 'tag' ? 'Tag' : 'Branch'} Name</span><kbd aria-hidden="true">C</kbd></button>
    <div class="context-menu-separator" role="separator"></div>
    <button role="menuitem" data-branch-context-action="new" ${ui.busy ? 'disabled' : ''}>${icon('git-branch-create')}<span>New Branch from this ${refLabel}…</span></button>
    ${menu.kind === 'branch' && !menu.current ? `<button role="menuitem" data-branch-context-action="merge" ${ui.busy ? 'disabled' : ''}>${icon('git-merge')}<span>Merge into Current…</span></button>` : ''}
    ${menu.kind === 'branch' && !menu.remote ? `<button role="menuitem" data-branch-context-action="rename" ${ui.busy ? 'disabled' : ''}>${icon('edit')}<span>Rename…</span></button>` : ''}
    ${menu.kind === 'branch' && !menu.current ? '<div class="context-menu-separator" role="separator"></div>' : ''}
    ${menu.kind === 'branch' && !menu.current ? `<button class="danger-action" role="menuitem" data-branch-context-action="delete" ${ui.busy ? 'disabled' : ''}>${icon('trash')}<span>${menu.remote ? 'Delete Remote Branch…' : 'Delete…'}</span></button>` : ''}
  </div>`;
}

function renderCommitContextMenu() {
  const menu = ui.commitContextMenu;
  if (!menu) return '';
  const commit = graphCommits().find((candidate) => candidate.hash === menu.hash);
  if (!commit) return '';
  const count = selectedHistoryCommits().length;
  const unavailable = cherryPickUnavailable();
  return `<div class="context-menu commit-context-menu" data-commit-context role="menu" aria-label="${count > 1 ? `Actions for ${count} selected commits` : `Actions for commit ${escapeHtml(commit.shortHash)}`}">
    <div class="context-menu-title commit-context-title">${icon('git-commit')}<span><strong title="${escapeHtml(commit.subject)}">${count > 1 ? `${count} commits selected` : escapeHtml(commit.subject)}</strong><code>${count > 1 ? `Apply to ${escapeHtml(ui.snapshot.branch)}` : escapeHtml(commit.shortHash)}</code></span></div>
    <button role="menuitem" data-commit-context-action="cherry-pick" ${unavailable ? 'disabled' : ''} title="${escapeHtml(unavailable || `Apply selected commits to ${ui.snapshot.branch}`)}">${icon('git-pull-request-go-to-changes')}<span>Cherry-pick${count > 1 ? ` ${count} Commits` : ''}…</span></button>
    ${count === 2 ? `<button role="menuitem" data-commit-context-action="compare-commits" aria-keyshortcuts="D">${icon('git-compare')}<span>Compare Commits…</span><kbd aria-hidden="true">D</kbd></button>` : ''}
    ${count > 1 ? `<button role="menuitem" data-action="close-commit">${icon('clear-all')}<span>Clear Selection</span></button>` : `
    <div class="context-menu-separator" role="separator"></div>
    <button role="menuitem" data-commit-context-action="details" aria-keyshortcuts="D">${icon('preview')}<span>Show Commit Details</span><kbd aria-hidden="true">D</kbd></button>
    <button role="menuitem" data-commit-context-action="copy" aria-keyshortcuts="C">${icon('copy')}<span>Copy Commit Hash</span><kbd aria-hidden="true">C</kbd></button>
    <button role="menuitem" data-commit-context-action="copy-subject" aria-keyshortcuts="S">${icon('symbol-string')}<span>Copy Commit Subject</span><kbd aria-hidden="true">S</kbd></button>
    <div class="context-menu-separator" role="separator"></div>
    <button role="menuitem" data-commit-context-action="branch" ${ui.busy ? 'disabled' : ''}>${icon('git-branch-create')}<span>New Branch from Commit…</span></button>
    <button role="menuitem" data-commit-context-action="worktree" ${ui.busy ? 'disabled' : ''}>${icon('folder-opened')}<span>New Branch in Worktree…</span></button>
    <button role="menuitem" data-commit-context-action="tag" ${ui.busy ? 'disabled' : ''}>${icon('tag')}<span>New Tag…</span></button>
    <button role="menuitem" data-commit-context-action="checkout" ${ui.busy ? 'disabled' : ''}>${icon('inspect')}<span>Checkout Revision…</span></button>
    <div class="context-menu-separator" role="separator"></div>
    ${['revert', 'reset', ...(commit.hash === ui.snapshot.headOid ? ['amend', 'undo'] : [])].map(action =>
      `<button role="menuitem" class="${action === 'reset' || action === 'undo' ? 'danger-action' : ''}" data-commit-context-action="${action}" ${ui.busy || ui.snapshot.operation ? 'disabled' : ''}>${icon(({ revert: 'discard', reset: 'history', amend: 'edit', undo: 'arrow-left' })[action])}<span>${({ revert: 'Revert Commit', reset: 'Reset Current Branch to Here', amend: 'Amend Commit Message', undo: 'Undo Commit' })[action]}…</span></button>`).join('')}
    `}
  </div>`;
}

function renderLogActionToolbar(s) {
  const locate = worktreeText('Locate current commit', '定位当前提交');
  const more = worktreeText('More History actions', '更多历史操作');
  const head = s.headOid || s.commits.find(commit => commit.refs?.some(ref => ref.current))?.hash;
  const canLocate = head && !ui.historyRefLoading && !ui.historySearchLoading && graphCommits().some(commit => commit.hash === head);
  const fetching = ui.syncPhase === 'fetching';
  return `<div class="log-action-toolbar" role="group" aria-label="History actions">
    <button class="idea-toolbar-button" data-action="switch-worktree" title="${worktreeText('Switch Worktree…', '切换工作树…')}" aria-label="${worktreeText('Switch Worktree', '切换工作树')}" ${ui.busy ? 'disabled' : ''}>${icon('arrow-swap')}<span class="log-action-label">${worktreeText('Switch', '切换')}</span></button>
    <button class="idea-toolbar-button" data-action="previous-worktree" title="${worktreeText('Previous Worktree', '上一个工作树')}" aria-label="${worktreeText('Previous Worktree', '上一个工作树')}" ${ui.busy ? 'disabled' : ''}>${icon('arrow-left')}</button>
    ${renderWorktreeReviewTrigger(s)}
    <button class="idea-toolbar-button" data-action="choose-worktree" aria-label="${worktreeText('Manage Worktrees', '管理工作树')}" title="${worktreeText('Manage Worktrees', '管理工作树')}" ${ui.busy ? 'disabled' : ''}>${icon('folder-opened')}<span class="log-action-label">${worktreeText('Manage', '管理')}</span></button>
    <span class="idea-toolbar-divider" aria-hidden="true"></span>
    <button class="idea-toolbar-button" data-action="refresh" aria-label="Refresh History" title="Refresh History">${icon('refresh')}<span class="log-action-label">Refresh</span></button>
    <button class="idea-toolbar-button" data-action="locate-history-head" data-head="${escapeHtml(head || '')}" aria-label="${locate}" title="${canLocate ? locate : worktreeText('Current commit is outside this list', '当前提交不在此列表中')}" ${canLocate ? '' : 'disabled'}>${icon('target')}<span class="log-action-label">HEAD</span></button>
    <button class="idea-toolbar-button" data-action="toggle-history-focus" aria-label="${ui.historyFocusMode ? 'Show History side panels' : 'Focus on commit history'}" title="${ui.historyFocusMode ? 'Show branches and commit details' : 'Focus on commit history'}" aria-pressed="${ui.historyFocusMode}">${icon(ui.historyFocusMode ? 'screen-full' : 'screen-normal')}<span class="log-action-label">${ui.historyFocusMode ? 'Panels' : 'Focus'}</span></button>
    <div class="history-actions-overflow">
      <button type="button" id="kivo-history-actions-trigger" class="idea-toolbar-button" data-action="history-toolbar-more" aria-label="${more}" title="${more}" aria-haspopup="menu" aria-controls="kivo-history-actions-menu" aria-expanded="${ui.historyActionsOpen}">${icon('ellipsis')}<span class="log-action-label">${worktreeText('More', '更多')}</span></button>
      <div class="history-actions-menu" id="kivo-history-actions-menu" role="menu" aria-labelledby="kivo-history-actions-trigger" ${ui.historyActionsOpen ? '' : 'hidden'}>
        <button type="button" role="menuitem" tabindex="-1" data-action="stashes" aria-label="Open saved Stashes" ${ui.busy ? 'disabled' : ''}>${icon('archive')}<span>Stashes</span></button>
        <button type="button" role="menuitem" tabindex="-1" data-action="show-changes">${icon('diff-multiple')}<span>Open Commit tool window</span></button>
        <button type="button" role="menuitem" tabindex="-1" data-action="fetch" ${ui.busy || fetching ? 'disabled' : ''}>${icon(fetching ? 'loading' : 'cloud-download', fetching ? 'codicon-modifier-spin' : '')}<span>${fetching ? 'Fetching remote updates…' : 'Fetch remote updates'}</span></button>
        ${s.repositoryCount > 1 ? `<button type="button" role="menuitem" tabindex="-1" data-action="choose-repository" aria-label="Choose repository, current ${escapeHtml(s.repositoryName)}" title="Repository: ${escapeHtml(s.repositoryName)}" ${ui.busy ? 'disabled' : ''}>${icon('repo')}<span>Choose repository…</span></button>` : ''}
      </div>
    </div>
  </div>`;
}

function positionHistoryActions() {
  if (!ui.historyActionsOpen) return;
  const menu = app.querySelector('#kivo-history-actions-menu');
  const anchor = app.querySelector('#kivo-history-actions-trigger');
  if (!menu || !anchor) return;
  const { right, bottom, top } = anchor.getBoundingClientRect();
  const margin = 8, gap = 4;
  const below = window.innerHeight - bottom - gap - margin;
  const above = top - gap - margin;
  const opensAbove = menu.scrollHeight + 2 > below && above > below;
  menu.style.maxHeight = `${Math.max(0, opensAbove ? above : below)}px`;
  menu.style.left = `${clamp(right - menu.offsetWidth, margin, Math.max(margin, window.innerWidth - menu.offsetWidth - margin))}px`;
  menu.style.top = `${opensAbove ? top - gap - menu.offsetHeight : bottom + gap}px`;
}

function openHistoryActions(last = false) {
  ui.historyActionsOpen = true;
  ui.historyFiltersOpen = false;
  render();
  const items = app.querySelectorAll('#kivo-history-actions-menu button:not(:disabled)');
  items[last ? items.length - 1 : 0]?.focus();
}

function closeHistoryActions(returnFocus = false) {
  if (!ui.historyActionsOpen) return;
  ui.historyActionsOpen = false;
  render();
  if (returnFocus) app.querySelector('#kivo-history-actions-trigger')?.focus({ preventScroll: true });
}

function renderLogFilterBar(s, commits) {
  const zh = document.body.dataset.locale === 'zh';
  const text = (en, cn) => zh ? cn : en;
  const ref = ui.graphBranchFilter;
  const branchOptions = [...new Set([ref, ...[...s.branches, ...(s.tags || [])].map((branch) => branch.name)])]
    .filter(Boolean).sort((a, b) => a.localeCompare(b));
  const authorOptions = [...new Set(s.commits.map((commit) => commit.author))].sort((a, b) => a.localeCompare(b));
  const dateRanges = { '7d': text('7 days', '最近 7 天'), '30d': text('30 days', '最近 30 天'), '90d': text('90 days', '最近 90 天') };
  const activeFilters = [
    ['author', text('Author', '作者'), ui.graphAuthorFilter.trim()],
    ['age', text('Date', '日期'), dateRanges[ui.graphAgeFilter]],
    ['path', ui.followFile ? text('File', '文件') : text('Path', '路径'), historyPath()]
  ].filter(([, , value]) => value);
  const filterCount = activeFilters.length;
  const canReset = Boolean(filterCount || ref || ui.graphQuery.trim());
  const countLabel = historySearchActive()
    ? ui.historySearchLoading ? (commits.length ? text('Updating history…', '正在更新历史记录…') : text('Searching history…', '正在搜索历史记录…'))
      : `${commits.length}${ui.historySearch?.hasMore ? '+' : ''}${text(' matching', ' 条匹配')}`
    : ref ? `${commits.length}${text(' of ', ' / ')}${s.commits.length}${text(s.commitsHasMore ? ' loaded' : '', ' 条')}`
      : text(`${s.commits.length}${s.commitsHasMore ? '+ loaded' : ''}`, `已加载 ${s.commits.length}${s.commitsHasMore ? '+' : ''} 条`);
  const allRefs = text('All refs', '所有引用');
  const filters = text('Advanced filters', '高级筛选');
  const filterLabel = filterCount ? `${filters}${text(`, ${filterCount} active`, `，已启用 ${filterCount} 项`)}` : filters;
  const resetLabel = text('Reset search and filters', '重置搜索和筛选条件');
  const checkout = s.branch === '(detached)' ? text('Detached HEAD', '分离 HEAD') : s.branch || 'HEAD';
  const viewing = ref || allRefs;
  const checkoutLabel = text('Checked out', '当前检出');
  const viewingLabel = text('Viewing', '正在查看');
  const scope = `<div class="history-compact-scope" role="group" aria-label="${text('History scope', '历史记录范围')}">
    <span class="history-scope-item" title="${escapeHtml(`${checkoutLabel}: ${checkout}`)}"><small>${checkoutLabel}</small> <strong>${escapeHtml(checkout)}</strong></span>
    <span class="history-scope-item" title="${escapeHtml(`${viewingLabel}: ${viewing}`)}"><small>${viewingLabel}</small> <strong>${escapeHtml(viewing)}</strong></span>
  </div>`;
  const chips = activeFilters.length ? `<div class="history-active-filters" role="group" aria-label="${text('Active history filters', '已启用的历史筛选')}">${activeFilters.map(([key, label, value]) => {
    const remove = text(`Remove ${label.toLowerCase()} filter: ${value}`, `移除${label}筛选：${value}`);
    return `<button type="button" id="kivo-active-history-filter-${key}" data-history-filter="${key}" aria-label="${escapeHtml(remove)}" title="${escapeHtml(remove)}"><span>${label}: ${escapeHtml(value)}</span>${icon('close')}</button>`;
  }).join('')}</div>` : '';
  const viewedBranch = ref && s.branches.find(branch => branch.name === ref && !branch.current);
  const switchLabel = viewedBranch?.worktreePath ? text('Switch to branch…', '切换到此分支…') : text('Switch to branch', '切换到此分支');
  const viewedAction = viewedBranch ? `<div class="history-viewed-branch"><span title="${escapeHtml(viewing)}">${text('Viewing history:', '正在查看历史：')} <strong>${escapeHtml(viewing)}</strong></span><button type="button" id="kivo-switch-viewed-branch" data-switch-viewed-branch class="text-button" aria-label="${escapeHtml(`${switchLabel}: ${viewing}`)}" ${ui.busy ? 'disabled' : ''}>${switchLabel}</button></div>` : '';
  return `<div class="log-filter-bar" lang="${zh ? 'zh' : 'en'}">${scope}<div class="graph-toolbar-head">
    <label class="graph-search log-search" title="${text('Search commits by text or hash', '按文本或哈希搜索提交')}">${icon('search')}<input id="graph-search" aria-label="${text('Search by text or hash', '按文本或哈希搜索')}" placeholder="${text('Search commits', '搜索提交或哈希')}" value="${escapeHtml(ui.graphQuery)}"></label>
    <select id="kivo-history-filter-ref" class="history-ref-select" data-graph-filter="branch" aria-label="${text('Filter by branch or tag', '按分支或标签筛选')}" title="${escapeHtml(ref || allRefs)}"><option value="" ${ref ? '' : 'selected'}>${allRefs}</option>${branchOptions.map((branch) => `<option value="${escapeHtml(branch)}" ${ref === branch ? 'selected' : ''}>${escapeHtml(branch)}</option>`).join('')}</select>
    <div class="history-filter-disclosure">
      <button type="button" id="kivo-history-filters-trigger" class="history-filters-trigger" data-action="toggle-history-filters" aria-controls="kivo-history-filters" aria-expanded="${ui.historyFiltersOpen}" aria-label="${filterLabel}" title="${filterLabel}">${icon('filter')}<span>${text('Filters', '筛选')}</span><span class="history-filters-count" aria-hidden="true" ${filterCount ? '' : 'hidden'}>${filterCount}</span>${icon('chevron-down')}</button>
      <div class="history-filters-panel" id="kivo-history-filters" role="group" aria-labelledby="kivo-history-filters-title" ${ui.historyFiltersOpen ? '' : 'hidden'}>
        <strong id="kivo-history-filters-title">${filters}</strong>
        <div class="graph-filters">
          <label class="graph-filter"><span>${text('Author', '作者')}</span><input id="graph-author" aria-label="${text('Filter by author', '按作者筛选')}" list="graph-author-options" placeholder="${text('Any', '不限')}" value="${escapeHtml(ui.graphAuthorFilter)}"><datalist id="graph-author-options">${authorOptions.map((author) => `<option value="${escapeHtml(author)}"></option>`).join('')}</datalist></label>
          <label class="graph-filter"><span>${text('Date', '日期')}</span><select id="kivo-history-filter-date" data-graph-filter="age" aria-label="${text('Filter by date', '按日期筛选')}"><option value="all" ${ui.graphAgeFilter === 'all' ? 'selected' : ''}>${text('All', '不限')}</option><option value="7d" ${ui.graphAgeFilter === '7d' ? 'selected' : ''}>${text('7 days', '最近 7 天')}</option><option value="30d" ${ui.graphAgeFilter === '30d' ? 'selected' : ''}>${text('30 days', '最近 30 天')}</option><option value="90d" ${ui.graphAgeFilter === '90d' ? 'selected' : ''}>${text('90 days', '最近 90 天')}</option></select></label>
          <label class="graph-filter path-filter"><span>${text('Paths', '路径')}</span><input id="graph-path" aria-label="${text('Filter by path', '按路径筛选')}" placeholder="${text('Any', '不限')}" value="${escapeHtml(ui.graphPathFilter)}"></label>
        </div>
        <footer><button type="button" id="kivo-history-filters-reset" class="text-button graph-clear" data-action="clear-graph-filters" aria-label="${resetLabel}" title="${resetLabel}" ${canReset ? '' : 'disabled'}>${text('Reset', '重置')}</button></footer>
      </div>
    </div>
    <span class="log-result-count" aria-live="polite" title="${countLabel}">${countLabel}</span>${historySearchActive() && ui.historySearchError && commits.length ? `<button type="button" class="text-button" data-action="retry-history-search" title="${escapeHtml(ui.historySearchError)}">${text('Retry search', '重试搜索')}</button>` : ''}
  </div>${viewedAction}${chips}</div>`;
}

function positionHistoryFilters() {
  if (!ui.historyFiltersOpen) return;
  const panel = app.querySelector('#kivo-history-filters');
  const row = panel?.closest('.graph-toolbar-head');
  if (!row) return;
  const { top, bottom } = row.getBoundingClientRect();
  const below = window.innerHeight - bottom - 10;
  const above = top - 10;
  const opensAbove = above > below && panel.scrollHeight + 2 > below;
  panel.classList.toggle('opens-above', opensAbove);
  panel.style.setProperty('--history-filters-max-height', `${Math.max(0, opensAbove ? above : below)}px`);
}

function focusHistoryFilter(selector) {
  if (ui.historyFiltersOpen) app.querySelector(selector)?.focus();
}

function closeHistoryFilters(returnFocus = false) {
  if (!ui.historyFiltersOpen) return;
  ui.historyFiltersOpen = false;
  render();
  if (returnFocus) app.querySelector('#kivo-history-filters-trigger')?.focus({ preventScroll: true });
}

function renderLogDate(date) {
  const full = absoluteTime(date);
  const label = full.slice(0, 16); // YYYY-MM-DD HH:mm, with seconds available on hover.
  return `<time class="log-date" datetime="${escapeHtml(date)}" title="${escapeHtml(full)}" aria-label="${escapeHtml(full)}"><span class="log-time-compact" aria-hidden="true">${escapeHtml(label)}</span></time>`;
}

function renderHistoryRow(commits, graph, snapshot, index, focusHash) {
  const commit = commits[index];
  const isHead = snapshot.headOid ? snapshot.headOid === commit.hash : commit.refs?.some(ref => ref.current);
  const { title, issue } = renderHistorySubject(commit, snapshot.repositoryName, isHead ? snapshot.branch : undefined);
  const selected = ui.selectedCommitHashes.has(commit.hash);
  return `<article class="graph-row ${commit.unpushedTo ? 'unpushed' : ''} ${commit.parents.length > 1 ? 'merge-row' : ''} ${selected ? 'selected' : ''}"${isHead ? ' data-history-head="true"' : ''} data-commit="${escapeHtml(commit.hash)}" data-hash="${escapeHtml(commit.hash)}" role="option" aria-selected="${selected}" aria-posinset="${index + 1}" tabindex="${focusHash === commit.hash ? '0' : '-1'}">
    <div class="graph-canvas">${renderGraphSvg(commits, index, graph)}</div><div class="graph-commit">${title}<div class="log-meta"><span class="log-author">${renderCommitAuthor(commit.author)}</span><code title="${escapeHtml(commit.hash)}">${escapeHtml(commit.shortHash)}</code>${issue}${renderUnpushedBadge(commit)}${renderRowRefs(commit.refs)}${renderLogDate(commit.date)}</div></div><span class="commit-row-menu" data-commit-row-menu aria-hidden="true" title="Commit actions">${icon('ellipsis')}</span>
  </article>`;
}

function renderHistoryFooter(hasMore) {
  const failed = ui.historyPageError;
  const label = ui.graphLoadingMore ? worktreeText('Loading older commits…', '正在加载更早的提交…')
    : failed ? worktreeText('Retry loading older commits', '重试加载更早的提交')
    : worktreeText('Load older commits', '加载更早的提交');
  const symbol = ui.graphLoadingMore ? icon('loading', 'codicon-modifier-spin') : icon(failed ? 'refresh' : 'chevron-down');
  return `<div class="graph-load-sentinel" id="kivo-history-page-end" tabindex="-1">
    ${hasMore ? `<button type="button" id="kivo-history-page-more" data-action="load-more-commits" aria-disabled="${ui.graphLoadingMore || ui.historySearchLoading || ui.busy}">${symbol}${label}</button>
      ${failed ? `<span role="alert" class="history-page-error" title="${escapeHtml(failed)}">${worktreeText('Could not load older commits', '加载失败')}</span>` : ''}`
    : `<span>${worktreeText('End of history', '已到达历史记录末尾')}</span>`}
  </div>`;
}

function renderGraph(s) {
  const commits = graphCommits();
  const hasMore = historySearchActive() ? ui.historySearch?.hasMore : s.commitsHasMore;
  const windowed = graphRenderWindow(commits);
  const visibleCommits = commits.slice(windowed.start, windowed.end);
  const graph = graphLayoutFor(commits);
  const { laneCount, graphWidth } = graph;
  const focusHash = ui.focusedCommitHash && commits.some((commit) => commit.hash === ui.focusedCommitHash)
    ? ui.focusedCommitHash
    : commits[0]?.hash;
  const searchingHash = /^[0-9a-f]{4,64}$/i.test(ui.graphQuery.trim());
  const branchWidth = Math.round(clamp(ui.logBranchWidth, LOG_BRANCH_MIN_WIDTH, LOG_BRANCH_MAX_WIDTH));
  const detailWidth = Math.round(clamp(ui.logDetailWidth, LOG_DETAIL_MIN_WIDTH, LOG_DETAIL_MAX_WIDTH));
  const detailHeight = Math.round(Math.max(LOG_DETAIL_MIN_HEIGHT, ui.logDetailHeight));
  const detailUsesRows = logDetailUsesRows();
  const detailSize = detailUsesRows ? detailHeight : detailWidth;
  const detailMinimum = detailUsesRows ? LOG_DETAIL_MIN_HEIGHT : LOG_DETAIL_MIN_WIDTH;
  const detailMaximum = detailUsesRows ? Math.max(LOG_DETAIL_DEFAULT_HEIGHT * 2, detailHeight) : LOG_DETAIL_MAX_WIDTH;
  return `<div class="graph-view log-view" role="tabpanel" aria-label="Kivo Git History">
    <div class="log-workspace ${ui.historyFocusMode ? 'history-focus' : ''}" data-px-log-branch-width="${branchWidth}" data-px-log-detail-width="${detailWidth}" data-px-log-detail-height="${detailHeight}">
      ${renderLogActionToolbar(s)}
      ${renderLogBranchPane(s)}
      <div class="log-splitter" data-log-splitter role="separator" aria-label="Resize History branch tree" aria-controls="kivo-log-branches kivo-log-history" aria-orientation="vertical" aria-valuemin="${LOG_BRANCH_MIN_WIDTH}" aria-valuemax="${LOG_BRANCH_MAX_WIDTH}" aria-valuenow="${branchWidth}" tabindex="0" title="Drag to resize the branch tree. Double-click to reset."></div>
      <section class="log-history-pane" id="kivo-log-history" aria-label="Commit history">${renderConflictState(s)}
        ${renderLogFilterBar(s, commits)}
        ${ui.selectedCommitHashes.size > 1 && !ui.commitRangeDragging ? `<div class="history-selection-bar"><span role="status">${ui.selectedCommitHashes.size} commits selected</span>${selectedHistoryCommits().length === 2 ? '<button class="history-selection-action" data-action="compare-selected-commits">Compare…</button>' : ''}<button class="history-selection-action" data-action="cherry-pick-selected" title="${escapeHtml(cherryPickUnavailable() || `Apply to ${s.branch}`)}" ${cherryPickUnavailable() ? 'disabled' : ''}>Cherry-pick…</button><button class="idea-toolbar-button" data-action="close-commit" aria-label="Clear selected commits">${icon('close')}</button></div>` : ''}
        <div class="log-column-header" aria-hidden="true" data-px-graph-width="${graphWidth}"><span data-log-column="graph">${document.body.dataset.locale === 'zh' ? '分支图' : 'Graph'}</span><span data-log-column="commit">${document.body.dataset.locale === 'zh' ? '提交' : 'Commit'}</span></div>
        <div class="graph-list ${graph.compressed ? 'graph-compressed' : ''} ${ui.graphLoadingMore ? 'is-loading' : ''}" id="kivo-graph-list" data-graph-list role="listbox" aria-multiselectable="true" aria-label="Commit history${graph.compressed ? `, compact ${laneCount}-lane topology` : ''}" aria-busy="${ui.graphLoadingMore || ui.historyRefLoading || ui.historySearchLoading}" aria-setsize="${commits.length}" data-px-graph-width="${graphWidth}" data-px-graph-row-height="${GRAPH_ROW_HEIGHT}">${ui.historyRefLoading || ui.historySearchLoading && !commits.length ? `<div class="inline-empty" role="status">${icon('loading', 'codicon-modifier-spin')} ${ui.historyRefLoading ? 'Loading branch history…' : 'Searching complete history…'}</div>` : commits.length ? `<div class="graph-rows" id="kivo-graph-rows"><div class="graph-virtual-spacer" id="kivo-graph-top" aria-hidden="true" data-px-spacer-height="${windowed.topSpacer}"></div><div class="graph-row-window" id="kivo-graph-window" data-graph-window data-window-start="${windowed.start}" data-window-end="${windowed.end}">${visibleCommits.map((_, index) => renderHistoryRow(commits, graph, s, windowed.start + index, focusHash)).join('')}</div><div class="graph-virtual-spacer" id="kivo-graph-bottom" aria-hidden="true" data-px-spacer-height="${windowed.bottomSpacer}"></div></div>` : `<div class="inline-empty" role="status">${ui.historySearchError ? `Search failed. <button data-action="retry-history-search">Retry</button>` : historySearchActive() ? 'No matching commits in this repository' : 'No commits yet'}</div>`}${commits.length && !ui.historyRefLoading ? renderHistoryFooter(hasMore) : ''}</div>
      </section>
      <div class="log-detail-splitter" data-log-detail-splitter role="separator" aria-label="Resize commit history and details" aria-controls="kivo-log-history kivo-log-details" aria-orientation="${detailUsesRows ? 'horizontal' : 'vertical'}" aria-valuemin="${detailMinimum}" aria-valuemax="${detailMaximum}" aria-valuenow="${detailSize}" tabindex="0" title="Drag to resize. Double-click to reset."></div>
      ${renderCommitDetails(s)}
    </div>
    ${renderBranchContextMenu()}
    ${renderCommitContextMenu()}
  </div>`;
}

function logBranchBounds(splitter) {
  const workspace = splitter.closest('.log-workspace');
  const stacked = logDetailUsesRows();
  const detailWidth = stacked ? 0 : workspace.querySelector('.commit-detail')?.getBoundingClientRect().width || 0;
  const rails = splitter.offsetWidth + (stacked ? 0 : workspace.querySelector('.log-detail-splitter')?.offsetWidth || 0);
  const historyMinimum = window.matchMedia('(max-width: 1180px)').matches ? 0 : 430;
  const width = workspace.clientWidth;
  const cap = parseFloat(getComputedStyle(workspace).getPropertyValue('--log-branch-width-cap'));
  const maximum = Math.max(LOG_BRANCH_MIN_WIDTH, Math.floor(Math.min(LOG_BRANCH_MAX_WIDTH,
    width * cap / 100, width - rails - detailWidth - historyMinimum)));
  return { minimum: LOG_BRANCH_MIN_WIDTH, maximum };
}

function visibleBranchWidth(splitter) {
  return splitter.closest('.log-workspace').querySelector('.log-branch-pane').getBoundingClientRect().width;
}

function refreshLogBranchAria(splitter) {
  const { minimum, maximum } = logBranchBounds(splitter);
  splitter.setAttribute('aria-valuemin', String(minimum));
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(Math.round(visibleBranchWidth(splitter))));
}

function applyLogBranchWidth(splitter, width, { minimum, maximum } = logBranchBounds(splitter)) {
  const next = Math.round(clamp(width, minimum, maximum));
  ui.logBranchWidth = next;
  splitter.closest('.log-workspace').style.setProperty('--log-branch-width', `${next}px`);
  splitter.setAttribute('aria-valuemin', String(minimum));
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(next));
}

function finishLogResize(commit = true) {
  const resize = activeLogResize;
  if (!resize) return;
  const { splitter, pointerId } = resize;
  splitter.removeEventListener('pointermove', resize.move);
  splitter.removeEventListener('pointerup', resize.complete);
  splitter.removeEventListener('pointercancel', resize.cancel);
  splitter.removeEventListener('lostpointercapture', resize.cancel);
  if (splitter.hasPointerCapture?.(pointerId)) splitter.releasePointerCapture?.(pointerId);
  document.body.classList.remove('log-resizing');
  activeLogResize = undefined;
  if (commit) persist();
  else {
    ui.logBranchWidth = resize.initialWidth;
    splitter.closest('.log-workspace')?.style.setProperty('--log-branch-width', `${resize.initialWidth}px`);
    if (splitter.isConnected) refreshLogBranchAria(splitter);
  }
}

function startLogResize(event) {
  if (event.button !== 0 || activeLogResize) return;
  const splitter = event.currentTarget;
  if (!splitter.offsetWidth) return;
  event.preventDefault();
  const initialWidth = ui.logBranchWidth;
  const bounds = logBranchBounds(splitter);
  let width = visibleBranchWidth(splitter);
  let previous = event.clientX;
  const pointerId = event.pointerId;
  const move = (pointerEvent) => {
    if (pointerEvent.pointerId !== pointerId) return;
    const next = clamp(width + pointerEvent.clientX - previous, bounds.minimum, bounds.maximum);
    previous = pointerEvent.clientX;
    if (next === width) return;
    width = next;
    applyLogBranchWidth(splitter, width, bounds);
  };
  const complete = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishLogResize(true);
  };
  const cancel = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishLogResize(false);
  };
  activeLogResize = { splitter, pointerId, initialWidth, move, complete, cancel };
  splitter.setPointerCapture?.(pointerId);
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', complete);
  splitter.addEventListener('pointercancel', cancel);
  splitter.addEventListener('lostpointercapture', cancel);
  document.body.classList.add('log-resizing');
}

function resetLogBranchWidth(event) {
  const splitter = event.currentTarget;
  applyLogBranchWidth(splitter, LOG_BRANCH_DEFAULT_WIDTH);
  persist();
}

function openFileContextMenu(event, targetRow = event.currentTarget) {
  event.preventDefault();
  event.stopPropagation();
  const row = targetRow;
  const path = row.dataset.path;
  if (!path) return;
  const change = ui.snapshot?.changes.find((candidate) => candidate.path === path);
  ui.branchContextMenu = undefined;
  ui.commitContextMenu = undefined;
  ui.listMenuId = undefined;
  ui.pullMenuOpen = false;
  const anchor = event.currentTarget?.closest?.('[data-file-menu]')?.getBoundingClientRect();
  ui.fileContextMenu = {
    path,
    listId: row.dataset.listId || row.closest('[data-list-id]')?.dataset.listId,
    kind: change?.kind || 'modified',
    originalPath: change?.originalPath,
    change,
    returnFocus: anchor ? 'menu' : 'file',
    x: anchor ? anchor.right - 8 : event.clientX,
    y: anchor ? anchor.bottom + 2 : event.clientY
  };
  render();
  requestAnimationFrame(() => app.querySelector('[data-file-context-action]:not(:disabled)')?.focus());
}

function runFileContextAction(event) {
  event.preventDefault();
  event.stopPropagation();
  const menu = ui.fileContextMenu;
  const action = event.currentTarget.dataset.fileContextAction;
  if (!menu || !action) return;
  const change = ui.snapshot?.changes.find((candidate) => candidate.path === menu.path) || menu.change;
  ui.fileContextMenu = undefined;
  if (!change) {
    render();
    return;
  }
  if (action === 'open-diff' && !ui.busy) {
    post('openDiff', { path: change.path, originalPath: change.originalPath, kind: change.kind, preview: false });
  }
  if (action === 'open-staged-diff' && !ui.busy) post('openStagedDiff', { path: change.path });
  if (action === 'open-unstaged-diff' && !ui.busy) post('openUnstagedDiff', { path: change.path });
  if (action === 'open-file' && !ui.busy && change.kind !== 'deleted') {
    post('openFile', { path: change.path });
  }
  if (['timeline','blame','hunks'].includes(action) && !ui.busy) {
    post('inspectFile', { mode: action, root: ui.snapshot.root, path: change.path, draft: ui.commitMessage });
  }
  if (action === 'history') post('showFileHistory', { path: change.path });
  if (action === 'reveal' && change.kind !== 'deleted') post('revealInExplorer', { path: change.path });
  if (action === 'move' && !ui.busy) {
    post('moveFileToChangelist', { path: change.path });
  }
  if (action === 'track' && !ui.busy && change.kind === 'untracked') post('trackFile', { path: change.path });
  if (action === 'select-list' && !ui.busy) {
    const list = ui.snapshot?.changelists.find((candidate) => candidate.id === menu.listId);
    if (list) {
      const matching = list.changes.filter(matchesChangeFilter);
      for (const item of matching) ui.selected.add(item.path);
      ui.selectionAnchor = change.path;
      persist();
      toast(`Selected ${matching.length} matching files`, 'success');
    }
  }
  if (action === 'copy-path') post('copyPath', { path: change.path });
  if (action === 'rollback' && !ui.busy) {
    const selection = changeSelection();
    const paths = ui.selected.has(change.path) && selection.selectedChanges.length > 1 && !selection.hiddenCount
      ? selection.selectedChanges.map((item) => item.path) : [change.path];
    post('rollbackFiles', { paths });
  }
  render();
}

function openBranchContextMenu(event, targetRow = event.currentTarget) {
  event.preventDefault();
  event.stopPropagation();
  const row = targetRow;
  const ref = row.dataset.branchRef || row.dataset.checkout;
  if (!ref) return;
  ui.fileContextMenu = undefined;
  ui.commitContextMenu = undefined;
  ui.listMenuId = undefined;
  ui.pullMenuOpen = false;
  const remote = row.dataset.branchRemote === 'true' || row.dataset.remote === 'true';
  ui.branchContextMenu = {
    ref, remote,
    worktreePath: remote ? undefined : ui.snapshot?.branches.find(branch => !branch.remote && branch.name === ref)?.worktreePath,
    current: row.classList.contains('current'),
    kind: row.dataset.branchKind === 'tag' ? 'tag' : 'branch',
    fromPopup: Boolean(row.closest('.branch-popup')),
    x: event.clientX,
    y: event.clientY
  };
  render();
  requestAnimationFrame(() => app.querySelector('[data-branch-context-action]:not(:disabled)')?.focus());
}

function openCommitContextMenu(event, targetRow = event.currentTarget) {
  event.preventDefault();
  event.stopPropagation();
  const hash = targetRow.dataset.commit;
  if (!hash) return;
  selectCommit(hash, { preserveSelection: ui.selectedCommitHashes.has(hash), immediate: false });
  ui.branchContextMenu = undefined;
  ui.fileContextMenu = undefined;
  ui.listMenuId = undefined;
  ui.pullMenuOpen = false;
  ui.commitContextMenu = { hash, x: event.clientX, y: event.clientY };
  render();
  requestAnimationFrame(() => app.querySelector('[data-commit-context-action]:not(:disabled)')?.focus());
}

// Context menus must survive snapshot patches and virtualized history updates.
// Binding only to the current row nodes is fragile: patchApp can preserve or
// replace those nodes while the repository refreshes. Capturing on document
// and resolving the composed event path prevents the native Cut/Copy/Paste
// menu from winning the race and works across every render.
function bindContextMenuDelegation() {
  if (document.__kivoContextMenuBound) return;
  document.__kivoContextMenuBound = true;
  let drag;
  let suppressUntil = 0;
  let scrollFrame;
  const updateDrag = (x, y) => {
    if (!drag || drag.root !== ui.snapshot?.root) return;
    const list = app.querySelector('[data-graph-list]');
    if (!list) return;
    drag.x = x; drag.y = y;
    if (!drag.moved && Math.hypot(x - drag.startX, y - drag.startY) < 4) return;
    drag.moved = true;
    ui.commitRangeDragging = true;
    const bounds = list.getBoundingClientRect();
    const commits = graphCommits();
    const hit = document.elementFromPoint(clamp(x, bounds.left + 1, bounds.right - 2), clamp(y, bounds.top, bounds.bottom - 1))?.closest('[data-commit]');
    const index = graphIndexAt(graphOffsets(commits), clamp(y, bounds.top, bounds.bottom - 1) - bounds.top + list.scrollTop);
    const hash = (hit && list.contains(hit) ? hit.dataset.commit : commits[index]?.hash);
    if (!hash || hash === drag.lastHash) return;
    ui.commitSelectionAnchor = drag.anchor;
    drag.lastHash = hash;
    selectCommit(hash, { range: true, immediate: false });
  };
  const autoScroll = () => {
    if (!drag) return;
    const list = app.querySelector('[data-graph-list]');
    if (drag.moved && list) {
      const bounds = list.getBoundingClientRect();
      const speed = drag.y < bounds.top + 24 ? -8 : drag.y > bounds.bottom - 24 ? 8 : 0;
      if (speed) { list.scrollTop += speed; ui.graphScrollTop = list.scrollTop; updateDrag(drag.x, drag.y); }
    }
    scrollFrame = requestAnimationFrame(autoScroll);
  };
  document.addEventListener('pointerdown', event => {
    const row = event.target instanceof Element ? event.target.closest('[data-commit]') : undefined;
    if (event.button !== 2 || !row || !app.contains(row) || row.closest('[inert]')) return;
    drag = { root: ui.snapshot.root, anchor: row.dataset.commit, lastHash: undefined, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
    scrollFrame = requestAnimationFrame(autoScroll);
  }, true);
  document.addEventListener('pointermove', event => { if (drag && (event.buttons & 2)) updateDrag(event.clientX, event.clientY); }, true);
  document.addEventListener('pointerup', event => {
    if (event.button !== 2 || !drag) return;
    const completed = drag;
    drag = undefined;
    ui.commitRangeDragging = false;
    cancelAnimationFrame(scrollFrame);
    suppressUntil = performance.now() + 500;
    if (completed.root === ui.snapshot?.root) openCommitContextMenu(event, { dataset: { commit: completed.moved ? completed.lastHash || completed.anchor : completed.anchor } });
  }, true);
  const cancelDrag = () => {
    const moved = drag?.moved;
    drag = undefined; cancelAnimationFrame(scrollFrame); ui.commitRangeDragging = false;
    if (moved && ui.snapshot) render();
  };
  document.addEventListener('pointercancel', cancelDrag, true);
  window.addEventListener('blur', cancelDrag);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') cancelDrag(); }, true);
  document.addEventListener('contextmenu', (event) => {
    const target = event.target;
    const pathElement = event.composedPath?.().find((node) => node instanceof Element && (node.matches?.('[data-log-branch]') || node.matches?.('[data-checkout]') || node.matches?.('[data-file-row]') || node.matches?.('[data-commit]')));
    const element = pathElement || (target instanceof Element ? target : target?.parentElement);
    const branch = element?.closest('[data-log-branch], [data-checkout]');
    if (branch && app.contains(branch)) {
      openBranchContextMenu(event, branch);
      return;
    }
    const file = element?.closest('[data-file-row]');
    if (file && app.contains(file)) {
      openFileContextMenu(event, file);
      return;
    }
    const commit = element?.closest('[data-commit]');
    if (commit && app.contains(commit)) {
      if (drag || performance.now() < suppressUntil) { event.preventDefault(); event.stopPropagation(); return; }
      openCommitContextMenu(event, commit);
    }
  }, true);
}

function reviewHistoryAction(action, hash) {
  const { root, branch, headOid: head } = ui.snapshot;
  if (ui.busy || ui.snapshot.operation) return;
  if (!head || branch === '(detached)') return toast('Check out a local branch with a commit first.', 'error');
  const amend = action === 'amend' && surface === 'changes';
  if (amend && changeSelection().hiddenCount) return toast('Clear filters to review all selected files first.', 'error');
  post('historyAction', { root, branch, head, hash: hash || head, action,
    ...(amend ? { paths: changeSelection().selectedChanges.map(c => c.path), draft: ui.commitMessage } : {}) });
}

function runCommitContextAction(event) {
  event.preventDefault();
  event.stopPropagation();
  const menu = ui.commitContextMenu;
  const action = event.currentTarget.dataset.commitContextAction;
  if (!menu || !action) return;
  if (action === 'compare-commits') { compareSelectedCommits(); return; }
  if (action === 'cherry-pick' && !cherryPickUnavailable()) { requestWorkflow('cherryPick', { hashes: selectedHistoryCommits().map(commit => commit.hash) }); return; }
  ui.commitContextMenu = undefined;
  if (['amend', 'undo', 'reset', 'revert'].includes(action)) reviewHistoryAction(action, menu.hash);
  if (action === 'details') selectCommit(menu.hash, { focus: true, immediate: true });
  if (action === 'copy') post('copyCommitHash', { hash: menu.hash });
  if (action === 'copy-subject') post('copyCommitSubject', { hash: menu.hash });
  if (action === 'branch' && !ui.busy) post('createBranch', { startPoint: menu.hash });
  if (action === 'worktree' && !ui.busy) {
    const selected = selectedHistoryCommits();
    if (selected.length === 1 && selected[0].hash === menu.hash) {
      post('createWorktree', { root: ui.snapshot.root, startPoint: menu.hash });
    }
  }
  if (action === 'tag' && !ui.busy) post('createTag', { hash: menu.hash });
  if (action === 'checkout' && !ui.busy) post('checkoutRevision', { hash: menu.hash });
  render();
}

let worktreeRequestId = 0;
let pendingWorktree;
function clearWorktreeRequest() {
  if (!pendingWorktree) return;
  clearTimeout(pendingWorktree.timer);
  if (pendingWorktree.notice.isConnected) dismissToast(pendingWorktree.notice);
  pendingWorktree = undefined;
}

function requestCheckout(branch) {
  if (!branch || !ui.snapshot || ui.busy || pendingWorktree) return;
  if (branch.current) {
    toast(worktreeText('Already on ', '当前已在 ') + branch.name);
    return;
  }
  persist();
  const local = branch.remote ? ui.snapshot.branches.find(item => !item.remote &&
    item.name === branch.name.slice(branch.name.indexOf('/') + 1) && item.upstream === branch.name) : branch;
  const expectedPath = local?.occupiedWorktree?.path || local?.worktreePath;
  post('checkout', { branch: branch.name, remote: !!branch.remote, ...(expectedPath ? { expectedPath } : {}) });
}

function switchLogBranch(row) {
  if (row.dataset.branchKind !== 'branch') return;
  const branch = ui.snapshot?.branches.find(item => item.name === row.dataset.logBranch &&
    !!item.remote === (row.dataset.branchRemote === 'true'));
  requestCheckout(branch);
}

function requestWorktree(branch, mode = 'smart') {
  if (!ui.snapshot || !branch?.worktreePath) return;
  if (pendingWorktree) {
    const name = pendingWorktree.branch;
    pendingWorktree.notice = toast(worktreeText(`Waiting for ${name}…`, `正在等待 ${name}…`), 'loading');
    return;
  }
  const requestId = ++worktreeRequestId;
  const root = ui.snapshot.root;
  const name = branch.name;
  persist();
  const action = mode === 'smart' ? worktreeText('Opening worktree', '正在打开工作树')
    : mode === 'review' ? worktreeText('Loading review', '正在加载审查')
    : mode === 'copy' ? worktreeText('Copying path', '正在复制路径')
    : mode === 'here' ? worktreeText('Opening in this window', '正在当前窗口打开') : worktreeText('Opening in a new window', '正在新窗口打开');
  const notice = toast(`${action} · ${name}…`, 'loading');
  const timer = setTimeout(() => {
    if (pendingWorktree?.requestId !== requestId) return;
    receiveWorktreeResult({ root, requestId, error: worktreeText('No response. Check Manage Worktrees.', '暂无响应，请在「管理工作树」中检查目录。') });
  }, 15000);
  pendingWorktree = { root, requestId, branch: name, mode, path: branch.worktreePath, notice, timer };
  post('openWorktree', { root, requestId, branch: name, mode, expectedPath: branch.worktreePath });
}

function receiveWorktreeResult(message) {
  const pending = pendingWorktree;
  if (!pending || pending.root !== message.root || pending.requestId !== message.requestId) return;
  clearWorktreeRequest();
  if (message.root !== ui.snapshot?.root) return;
  if (message.error) {
    const notice = toast(`${pending.branch} · ${message.error}`, 'error');
    const retry = document.createElement('button');
    retry.className = 'text-button';
    retry.textContent = worktreeText('Retry', '重试');
    retry.onclick = () => {
      if (ui.snapshot?.root === message.root) requestWorktree({ name: pending.branch, worktreePath: pending.path }, pending.mode);
    };
    notice.insertBefore(retry, notice.lastElementChild);
    return;
  }
  if (pending.mode === 'review') return;
  const label = pending.mode === 'smart' ? worktreeText('Open requested', '已请求打开')
    : pending.mode === 'copy' ? worktreeText('Path copied', '已复制路径')
    : pending.mode === 'here' ? worktreeText('Sent to this window', '已请求在当前窗口打开')
      : worktreeText('New window requested. Check the Window menu', '已请求在新窗口打开，可在「窗口」菜单查看');
  toast(`${label} · ${pending.branch} · ${pending.path}`);
}

function updateBranchFromHistory(name) {
  const snapshot = ui.snapshot;
  if (!snapshot || ui.busy) return;
  const branch = snapshot.branches.find(item => !item.remote && item.name === name);
  if (!branch) return;
  if (branch.worktreePath) requestWorktree(branch);
  else post('updateBranch', { root: snapshot.root, branch: name });
}

function runBranchContextAction(event) {
  event.preventDefault();
  event.stopPropagation();
  const menu = ui.branchContextMenu;
  const action = event.currentTarget.dataset.branchContextAction;
  if (action === 'compare' && !ui.busy && menu) { requestWorkflow('compare', { branch: menu.ref, remote: menu.remote }); return; }
  if (!menu || !action) return;
  ui.branchContextMenu = undefined;
  if (menu.fromPopup) {
    ui.branchOpen = false;
    ui.branchQuery = '';
  }
  if (action === 'new' && !ui.busy) post('createBranch', { startPoint: menu.ref });
  if (action.startsWith('worktree-') && menu.worktreePath && !ui.busy) {
    requestWorktree({ name: menu.ref, worktreePath: menu.worktreePath }, action.slice('worktree-'.length));
  }
  if (action === 'checkout' && !ui.busy) {
    const branch = ui.snapshot?.branches.find(branch => branch.name === menu.ref && branch.remote === menu.remote);
    if (menu.worktreePath && branch?.worktreePath !== menu.worktreePath) toast('Worktree changed. Refresh and select it again.', 'error');
    else requestCheckout(branch);
  }
  if (action === 'merge' && !ui.busy) post('mergeBranch', { branch: menu.ref });
  if (action === 'update' && !ui.busy && !menu.remote) {
    if (menu.current) post('pull', { root: ui.snapshot.root, branch: menu.ref, strategy: 'ff-only' });
    else updateBranchFromHistory(menu.ref);
  }
  if (action === 'push' && !ui.busy && !menu.remote) {
    rememberPushReviewOrigin(menu.fromPopup ? 'branch-picker' : 'history-branch', menu.ref);
    if (menu.current) post('push');
    else post('pushBranch', { branch: menu.ref });
  }
  if (action === 'rename' && !ui.busy) post('renameBranch', { branch: menu.ref });
  if (action === 'delete' && !ui.busy) post('deleteBranch', { branch: menu.ref, remote: menu.remote });
  if (action === 'copy') post('copyBranchName', { branch: menu.ref });
  if (action === 'filter') {
    if (menu.fromPopup) post('showBranchHistory', { branch: menu.ref });
    else {
      setHistoryRef(menu.ref);
      return;
    }
  }
  render();
}

function adjustLogBranchWidth(event) {
  const splitter = event.currentTarget;
  const { minimum, maximum } = logBranchBounds(splitter);
  const step = event.shiftKey ? 24 : 12;
  let width;
  if (event.key === 'ArrowLeft') width = visibleBranchWidth(splitter) - step;
  if (event.key === 'ArrowRight') width = visibleBranchWidth(splitter) + step;
  if (event.key === 'Home') width = minimum;
  if (event.key === 'End') width = maximum;
  if (width === undefined) return;
  event.preventDefault();
  applyLogBranchWidth(splitter, width);
  persist();
}

function logDetailUsesRows() {
  return window.matchMedia('(max-width: 860px)').matches;
}

function logDetailBounds(splitter) {
  const workspace = splitter.closest('.log-workspace');
  const usesRows = logDetailUsesRows();
  if (usesRows) {
    const toolbarHeight = workspace?.querySelector('.log-action-toolbar')?.offsetHeight || 0;
    const maximum = workspace?.clientHeight
      ? Math.max(LOG_DETAIL_MIN_HEIGHT, workspace.clientHeight - toolbarHeight - 132 - splitter.offsetHeight)
      : LOG_DETAIL_DEFAULT_HEIGHT * 2;
    return { minimum: LOG_DETAIL_MIN_HEIGHT, maximum };
  }
  const branchWidth = workspace?.querySelector('.log-branch-pane')?.getBoundingClientRect().width || ui.logBranchWidth;
  // Compact columns already reserve graph space via the CSS percentage caps.
  // A separate 300px clamping rule could disagree with the rendered grid.
  const historyMinimum = window.matchMedia('(max-width: 1180px)').matches ? 0 : 430;
  const availableWidth = workspace?.clientWidth || 0;
  const railWidth = (workspace?.querySelector('.log-splitter')?.offsetWidth || 0) + splitter.offsetWidth;
  const widthCap = workspace ? Number.parseFloat(getComputedStyle(workspace).getPropertyValue('--log-detail-width-cap')) : NaN;
  const maximum = availableWidth
    ? Math.max(LOG_DETAIL_MIN_WIDTH, Math.floor(Math.min(LOG_DETAIL_MAX_WIDTH,
        availableWidth - branchWidth - railWidth - historyMinimum,
        availableWidth * (Number.isFinite(widthCap) ? widthCap / 100 : 1))))
    : LOG_DETAIL_MAX_WIDTH;
  return { minimum: LOG_DETAIL_MIN_WIDTH, maximum };
}

function refreshLogDetailAria(splitter) {
  const usesRows = logDetailUsesRows();
  const details = splitter.closest('.log-workspace')?.querySelector('.commit-detail');
  if (!details || splitter.offsetWidth === 0 || splitter.offsetHeight === 0) return;
  const { minimum, maximum } = logDetailBounds(splitter);
  const rect = details.getBoundingClientRect();
  const size = usesRows ? rect.height : rect.width;
  splitter.setAttribute('aria-orientation', usesRows ? 'horizontal' : 'vertical');
  splitter.setAttribute('aria-valuemin', String(minimum));
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(Math.round(size)));
}

function applyLogDetailSize(splitter, size, { minimum, maximum } = logDetailBounds(splitter), usesRows = logDetailUsesRows()) {
  const workspace = splitter.closest('.log-workspace');
  const next = Math.round(clamp(size, minimum, maximum));
  if (usesRows) {
    ui.logDetailHeight = next;
    workspace?.style.setProperty('--log-detail-height', `${next}px`);
  } else {
    ui.logDetailWidth = next;
    workspace?.style.setProperty('--log-detail-width', `${next}px`);
  }
  splitter.setAttribute('aria-orientation', usesRows ? 'horizontal' : 'vertical');
  splitter.setAttribute('aria-valuemin', String(minimum));
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(next));
  return next;
}

function finishLogDetailResize(commit = true) {
  const resize = activeLogDetailResize;
  if (!resize) return;
  resize.splitter.removeEventListener('pointermove', resize.move);
  resize.splitter.removeEventListener('pointerup', resize.complete);
  resize.splitter.removeEventListener('pointercancel', resize.cancel);
  resize.splitter.removeEventListener('lostpointercapture', resize.cancel);
  if (resize.splitter.hasPointerCapture?.(resize.pointerId)) resize.splitter.releasePointerCapture?.(resize.pointerId);
  document.body.classList.remove('log-detail-resizing');
  delete document.body.dataset.resizeAxis;
  activeLogDetailResize = undefined;
  if (!resize.changed) return;
  if (commit) persist();
  else {
    const property = resize.usesRows ? 'logDetailHeight' : 'logDetailWidth';
    ui[property] = resize.initialPreference;
    const cssProperty = resize.usesRows ? '--log-detail-height' : '--log-detail-width';
    resize.splitter.closest('.log-workspace')?.style.setProperty(cssProperty, `${resize.initialPreference}px`);
    resize.splitter.setAttribute('aria-valuenow', String(Math.round(resize.initialSize)));
  }
}

function startLogDetailResize(event) {
  if (event.button !== 0 || activeLogDetailResize) return;
  const splitter = event.currentTarget;
  const workspace = splitter.closest('.log-workspace');
  if (!workspace || getComputedStyle(splitter).display === 'none') return;
  const details = workspace.querySelector('.commit-detail');
  if (!details) return;
  event.preventDefault();
  const usesRows = logDetailUsesRows();
  const rect = details.getBoundingClientRect();
  const initialSize = usesRows ? rect.height : rect.width;
  const initialPreference = usesRows ? ui.logDetailHeight : ui.logDetailWidth;
  const bounds = logDetailBounds(splitter);
  let size = initialSize;
  let previous = usesRows ? event.clientY : event.clientX;
  const pointerId = event.pointerId;
  const move = (pointerEvent) => {
    if (pointerEvent.pointerId !== pointerId) return;
    const current = usesRows ? pointerEvent.clientY : pointerEvent.clientX;
    if (current === previous) return;
    const next = clamp(size + previous - current, bounds.minimum, bounds.maximum);
    previous = current;
    if (next === size) return;
    size = next;
    applyLogDetailSize(splitter, size, bounds, usesRows);
    resize.changed = true;
  };
  const complete = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishLogDetailResize(true);
  };
  const cancel = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishLogDetailResize(false);
  };
  const resize = { splitter, pointerId, initialSize, initialPreference, usesRows, changed: false, move, complete, cancel };
  activeLogDetailResize = resize;
  splitter.setPointerCapture?.(pointerId);
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', complete);
  splitter.addEventListener('pointercancel', cancel);
  splitter.addEventListener('lostpointercapture', cancel);
  document.body.classList.add('log-detail-resizing');
  document.body.dataset.resizeAxis = usesRows ? 'row' : 'column';
}

function adjustLogDetailSize(event) {
  const splitter = event.currentTarget;
  const usesRows = logDetailUsesRows();
  const { minimum, maximum } = logDetailBounds(splitter);
  const step = event.shiftKey ? 24 : 12;
  const rect = splitter.closest('.log-workspace')?.querySelector('.commit-detail')?.getBoundingClientRect();
  const current = usesRows ? rect?.height ?? ui.logDetailHeight : rect?.width ?? ui.logDetailWidth;
  let size;
  if (usesRows && event.key === 'ArrowUp') size = current + step;
  if (usesRows && event.key === 'ArrowDown') size = current - step;
  if (!usesRows && event.key === 'ArrowLeft') size = current + step;
  if (!usesRows && event.key === 'ArrowRight') size = current - step;
  if (event.key === 'Home') size = minimum;
  if (event.key === 'End') size = maximum;
  if (size === undefined) return;
  event.preventDefault();
  applyLogDetailSize(splitter, size);
  persist();
}

function resetLogDetailSize(event) {
  const splitter = event.currentTarget;
  applyLogDetailSize(splitter, logDetailUsesRows() ? LOG_DETAIL_DEFAULT_HEIGHT : LOG_DETAIL_DEFAULT_WIDTH);
  persist();
}

function commitMetadataBounds(splitter) {
  const details = splitter.closest('.commit-detail');
  const toolbarHeight = details?.querySelector('.commit-detail-toolbar')?.getBoundingClientRect().height || 38;
  const metadata = splitter.previousElementSibling;
  const metadataMinimum = metadata ? Number.parseFloat(getComputedStyle(metadata).minHeight) : NaN;
  const minimum = Number.isFinite(metadataMinimum) ? Math.ceil(metadataMinimum) : COMMIT_METADATA_MIN_HEIGHT;
  const files = details?.querySelector('.commit-files-panel');
  const filesMinimum = files ? Number.parseFloat(getComputedStyle(files).minHeight) || 0 : 0;
  const available = details?.clientHeight || 0;
  const maximum = available
    ? Math.max(minimum, Math.floor(available - toolbarHeight - splitter.offsetHeight - filesMinimum))
    : COMMIT_METADATA_DEFAULT_HEIGHT * 2;
  return { minimum, maximum };
}

function refreshCommitMetadataAria(splitter) {
  const metadata = splitter.previousElementSibling;
  if (!metadata || splitter.offsetHeight === 0) return;
  const { minimum, maximum } = commitMetadataBounds(splitter);
  splitter.setAttribute('aria-valuemin', String(minimum));
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(Math.round(metadata.getBoundingClientRect().height)));
}

function applyCommitMetadataHeight(splitter, height, { minimum, maximum } = commitMetadataBounds(splitter)) {
  const details = splitter.closest('.commit-detail');
  const next = Math.round(clamp(height, minimum, maximum));
  ui.commitMetadataHeight = next;
  details?.style.setProperty('--commit-metadata-height', `${next}px`);
  splitter.setAttribute('aria-valuemin', String(minimum));
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(next));
  return next;
}

function finishCommitDetailResize(commit = true) {
  const resize = activeCommitDetailResize;
  if (!resize) return;
  resize.splitter.removeEventListener('pointermove', resize.move);
  resize.splitter.removeEventListener('pointerup', resize.complete);
  resize.splitter.removeEventListener('pointercancel', resize.cancel);
  resize.splitter.removeEventListener('lostpointercapture', resize.cancel);
  if (resize.splitter.hasPointerCapture?.(resize.pointerId)) resize.splitter.releasePointerCapture?.(resize.pointerId);
  document.body.classList.remove('commit-detail-resizing');
  activeCommitDetailResize = undefined;
  if (!resize.changed) return;
  if (commit) persist();
  else {
    ui.commitMetadataHeight = resize.initialPreference;
    resize.splitter.closest('.commit-detail')?.style.setProperty('--commit-metadata-height', `${resize.initialPreference}px`);
    refreshCommitMetadataAria(resize.splitter);
  }
}

function startCommitDetailResize(event) {
  if (event.button !== 0 || activeCommitDetailResize) return;
  const splitter = event.currentTarget;
  const metadata = splitter.previousElementSibling;
  if (!metadata?.matches('.commit-metadata')) return;
  event.preventDefault();
  // The pane can render shorter than its saved preference. Anchor the gesture
  // to the visible height and the point on the grip the user actually grabbed.
  const initialHeight = metadata.getBoundingClientRect().height;
  let previousY = event.clientY;
  let height = initialHeight;
  const initialPreference = ui.commitMetadataHeight;
  const bounds = commitMetadataBounds(splitter);
  const pointerId = event.pointerId;
  const move = (pointerEvent) => {
    if (pointerEvent.pointerId !== pointerId) return;
    if (pointerEvent.clientY === previousY) return;
    // Advance the pointer anchor even at the bounds. Reversing should resize
    // immediately rather than consuming all the overshoot first.
    const next = clamp(height + pointerEvent.clientY - previousY, bounds.minimum, bounds.maximum);
    previousY = pointerEvent.clientY;
    if (next === height) return;
    height = next;
    applyCommitMetadataHeight(splitter, height, bounds);
    resize.changed = true;
  };
  const complete = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishCommitDetailResize(true);
  };
  const cancel = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishCommitDetailResize(false);
  };
  const resize = { splitter, pointerId, initialPreference, changed: false, move, complete, cancel };
  activeCommitDetailResize = resize;
  splitter.setPointerCapture?.(pointerId);
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', complete);
  splitter.addEventListener('pointercancel', cancel);
  splitter.addEventListener('lostpointercapture', cancel);
  document.body.classList.add('commit-detail-resizing');
}

function adjustCommitMetadataHeight(event) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const splitter = event.currentTarget;
  const { minimum, maximum } = commitMetadataBounds(splitter);
  const step = event.shiftKey ? 24 : 12;
  const current = splitter.previousElementSibling?.getBoundingClientRect().height ?? ui.commitMetadataHeight;
  const height = event.key === 'Home'
    ? minimum
    : event.key === 'End'
      ? maximum
      : current + (event.key === 'ArrowDown' ? step : -step);
  event.preventDefault();
  applyCommitMetadataHeight(splitter, height);
  persist();
}

function resetCommitMetadataHeight(event) {
  applyCommitMetadataHeight(event.currentTarget, COMMIT_METADATA_DEFAULT_HEIGHT);
  persist();
}

function commitPanelBounds(splitter) {
  const content = splitter?.closest('.commit-upper');
  const panel = content?.querySelector('.commit-panel');
  const editor = panel?.querySelector('#commit-message');
  const tree = content?.querySelector('.commit-changes-tree');
  const chrome = [...(content?.children || [])].filter(child => child !== panel && child !== tree).reduce((height, child) => {
    const style = getComputedStyle(child);
    return height + child.getBoundingClientRect().height + (Number.parseFloat(style.marginTop) || 0) + (Number.parseFloat(style.marginBottom) || 0);
  }, 0);
  const form = (panel?.getBoundingClientRect().height || 0) - (editor?.getBoundingClientRect().height || 0);
  const view = content?.closest('.changes-content');
  const fitsCleanContent = view && !view.matches('.recent-resized, .recent-collapsed') &&
    tree?.querySelector('.commit-empty-list.is-clean') && !content.querySelector('.conflict-state') &&
    window.matchMedia('(min-height: 560px)').matches;
  // A content-sized upper pane cannot use its current height as its growth budget.
  const paneHeight = fitsCleanContent
    ? view.clientHeight - (view.querySelector('.commit-lower')?.offsetHeight || 0) - (view.querySelector('.commit-zone-splitter')?.offsetHeight || 0)
    : (content?.clientHeight || 0);
  const available = paneHeight - chrome - form;
  // Normally reserve four rows of changes. If selection controls wrap, yield
  // some of that space to the editor instead of clipping the line being typed.
  // This adjusts the ceiling only; an explicitly collapsed editor stays at 0.
  const treeReserve = clamp(available - COMMIT_PANEL_COMPACT_HEIGHT, 40, 112);
  // The short, scrollable layout can fit an editor independently of the
  // visible pane height, so even a collapsed draft can be expanded there.
  const shortScrollable = panel?.querySelector('.commit-selection-hidden') &&
    window.matchMedia('(max-height: 600px)').matches;
  const floor = shortScrollable ? COMMIT_PANEL_COMPACT_HEIGHT : 0;
  const maximum = content ? Math.min(COMMIT_PANEL_MAX_HEIGHT, Math.max(floor, available - treeReserve)) : COMMIT_PANEL_MAX_HEIGHT;
  return { minimum: COMMIT_PANEL_MIN_HEIGHT, maximum };
}

function updateCommitMessageBudget() {
  const splitter = app.querySelector('[data-commit-panel-splitter]');
  if (!splitter) return;
  const { maximum } = commitPanelBounds(splitter);
  const panel = splitter.closest('.commit-upper')?.querySelector('.commit-panel');
  panel?.style.setProperty('--commit-message-max-height', `${maximum}px`);
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(Math.round(panel?.querySelector('#commit-message')?.getBoundingClientRect().height || 0)));
}

function applyCommitPanelHeight(splitter, height) {
  if (!splitter) return 0;
  const panel = splitter.closest('.commit-upper')?.querySelector('.commit-panel');
  const { minimum, maximum } = commitPanelBounds(splitter);
  const next = clamp(height, minimum, maximum);
  ui.commitMessageHeight = next;
  panel?.style.setProperty('--commit-message-height', `${next}px`);
  panel?.classList.toggle('message-collapsed', next === 0);
  syncCommitMessageDisclosure(panel, next > 0);
  splitter.setAttribute('aria-valuemin', String(minimum));
  splitter.setAttribute('aria-valuemax', String(maximum));
  splitter.setAttribute('aria-valuenow', String(next));
  return next;
}

function syncCommitMessageDisclosure(panel, expanded) {
  const toggle = panel?.querySelector('[data-action="edit-commit-message"]');
  if (!toggle) return;
  toggle.setAttribute('aria-expanded', String(expanded));
  toggle.setAttribute('aria-label', `${expanded ? 'Collapse' : 'Expand'} commit message`);
  toggle.title = `${expanded ? 'Collapse' : 'Expand'} commit message`;
  toggle.querySelector('.codicon')?.setAttribute('class', `codicon codicon-${expanded ? 'chevron-down' : 'chevron-right'}`);
  const hint = toggle.querySelector('.commit-message-hint');
  if (hint) hint.hidden = expanded;
}

function finishCommitPanelResize(commit = true) {
  const resize = activeCommitPanelResize;
  if (!resize) return;
  resize.splitter.removeEventListener('pointermove', resize.move);
  resize.splitter.removeEventListener('pointerup', resize.complete);
  resize.splitter.removeEventListener('pointercancel', resize.cancel);
  resize.splitter.removeEventListener('lostpointercapture', resize.complete);
  activeCommitPanelResize = undefined;
  if (resize.splitter.hasPointerCapture?.(resize.pointerId)) resize.splitter.releasePointerCapture?.(resize.pointerId);
  document.body.classList.remove('commit-panel-resizing');
  if (commit) persist();
  else applyCommitPanelHeight(resize.splitter, resize.initialHeight);
}

function startCommitPanelResize(event) {
  if (event.button !== 0 || activeCommitPanelResize) return;
  const splitter = event.currentTarget;
  const content = splitter.closest('.changes-content');
  if (!content) return;
  event.preventDefault();
  const editor = content.querySelector('#commit-message');
  const initialHeight = editor?.getBoundingClientRect().height ?? ui.commitMessageHeight;
  let previousY = event.clientY;
  let height = initialHeight;
  const pointerId = event.pointerId;
  const move = (pointerEvent) => {
    if (pointerEvent.pointerId !== pointerId) return;
    height = applyCommitPanelHeight(splitter, height + previousY - pointerEvent.clientY);
    previousY = pointerEvent.clientY;
  };
  const complete = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishCommitPanelResize(true);
  };
  const cancel = (pointerEvent) => {
    if (pointerEvent.pointerId === pointerId) finishCommitPanelResize(false);
  };
  activeCommitPanelResize = { splitter, pointerId, initialHeight, move, complete, cancel };
  splitter.setPointerCapture?.(pointerId);
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', complete);
  splitter.addEventListener('pointercancel', cancel);
  splitter.addEventListener('lostpointercapture', complete);
  document.body.classList.add('commit-panel-resizing');
}

function adjustCommitPanelHeight(event) {
  if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
  const { minimum, maximum } = commitPanelBounds(event.currentTarget);
  const step = event.shiftKey ? 24 : 12;
  const height = event.key === 'Home'
    ? minimum
    : event.key === 'End'
      ? maximum
      : ui.commitMessageHeight + (event.key === 'ArrowUp' ? step : -step);
  event.preventDefault();
  applyCommitPanelHeight(event.currentTarget, height);
  persist();
}

function resetCommitPanelHeight(event) {
  applyCommitPanelHeight(event.currentTarget, COMMIT_PANEL_DEFAULT_HEIGHT);
  persist();
}

function applyCommitZonePercent(splitter, percent) {
  const next = Math.round(clamp(percent, 50, 90));
  ui.commitZonePercent = next;
  ui.commitZoneResized = true;
  splitter.parentElement?.classList.add('recent-resized');
  splitter.parentElement?.querySelector('.commit-upper')?.style.setProperty('flex-basis', `${next}%`);
  updateCommitMessageBudget();
  splitter.setAttribute('aria-valuenow', String(next));
  return next;
}

function resetCommitZoneSize() {
  ui.commitZonePercent = COMMIT_ZONE_DEFAULT_PERCENT;
  ui.commitZoneResized = false;
  persist();
  render();
}

function finishCommitZoneResize(save = true) {
  const resize = activeCommitZoneResize;
  if (!resize) return;
  resize.splitter.removeEventListener('pointermove', resize.move);
  resize.splitter.removeEventListener('pointerup', resize.complete);
  resize.splitter.removeEventListener('pointercancel', resize.cancel);
  if (resize.splitter.hasPointerCapture?.(resize.pointerId)) resize.splitter.releasePointerCapture?.(resize.pointerId);
  document.body.classList.remove('commit-zone-resizing');
  activeCommitZoneResize = undefined;
  if (save) persist();
  else {
    ui.commitZoneResized = resize.initialResized;
    ui.commitZonePercent = resize.initialPercent;
    render();
  }
}

function startCommitZoneResize(event) {
  if (event.button !== 0 || activeCommitZoneResize) return;
  const splitter = event.currentTarget;
  const content = splitter.closest('.changes-content');
  if (!content?.clientHeight) return;
  event.preventDefault();
  const initialResized = ui.commitZoneResized;
  const initialPercent = ui.commitZonePercent;
  const startPercent = (content.querySelector('.commit-upper')?.getBoundingClientRect().height || 0) * 100 / content.clientHeight;
  const startY = event.clientY;
  const move = (pointerEvent) => {
    if (pointerEvent.pointerId !== event.pointerId) return;
    applyCommitZonePercent(splitter, startPercent + (pointerEvent.clientY - startY) * 100 / content.clientHeight);
  };
  const complete = (pointerEvent) => { if (pointerEvent.pointerId === event.pointerId) finishCommitZoneResize(true); };
  const cancel = (pointerEvent) => { if (pointerEvent.pointerId === event.pointerId) finishCommitZoneResize(false); };
  activeCommitZoneResize = { splitter, pointerId: event.pointerId, initialPercent, initialResized, move, complete, cancel };
  splitter.setPointerCapture?.(event.pointerId);
  splitter.addEventListener('pointermove', move);
  splitter.addEventListener('pointerup', complete);
  splitter.addEventListener('pointercancel', cancel);
  document.body.classList.add('commit-zone-resizing');
}

function adjustCommitZonePercent(event) {
  if (!['ArrowUp', 'ArrowDown', 'Home'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'Home') {
    resetCommitZoneSize();
    return;
  }
  const content = event.currentTarget.closest('.changes-content');
  const percent = ui.commitZoneResized ? ui.commitZonePercent
    : (content?.querySelector('.commit-upper')?.getBoundingClientRect().height || 0) * 100 / (content?.clientHeight || 1);
  applyCommitZonePercent(event.currentTarget, percent + (event.key === 'ArrowDown' ? 3 : -3));
  persist();
}

function renderBranchPopup(s) {
  const query = ui.branchQuery.trim().toLowerCase();
  const filtered = s.branches.filter((branch) => branch.name.toLowerCase().includes(query));
  const local = filtered.filter((branch) => !branch.remote).sort((a, b) => Number(b.current) - Number(a.current));
  const remote = filtered.filter((branch) => branch.remote);
  const rows = (items) => items.map((branch) => `<button class="branch-row ${branch.current ? 'current' : ''}" data-checkout="${escapeHtml(branch.name)}" data-remote="${branch.remote}" title="${branch.worktreePath ? `Checkout options · ${escapeHtml(branch.worktreePath)}` : escapeHtml(branch.name)}" ${ui.busy ? 'disabled' : ''}>
      ${icon(branch.current ? 'check' : branch.remote ? 'cloud' : 'git-branch')}<span class="branch-row-name">${escapeHtml(branch.name)}</span>${branch.worktreePath ? '<small class="worktree-badge">Worktree ↗</small>' : ''}${branch.tracking ? `<small>${escapeHtml(branch.tracking)}</small>` : ''}
    </button>`).join('');
  const popupGroup = (key, label, items) => {
    const count = ui.branchPopupVisibleCounts[key];
    const visible = items.slice(0, count);
    const remaining = Math.max(0, items.length - visible.length);
    const expanded = key !== 'remote' || ui.branchPopupRemoteExpanded || Boolean(query);
    return `<section class="branch-popup-group"><h3>${key === 'remote' ? `<button class="branch-popup-toggle" data-branch-popup-toggle="remote" aria-expanded="${expanded}">${icon(expanded ? 'chevron-down' : 'chevron-right')}${label}<span>${items.length}</span></button>` : `${label}<span>${items.length}</span>`}</h3>${expanded ? `${rows(visible) || `<p class="no-results">No ${label.toLowerCase()}</p>`}${remaining ? `<button class="branch-popup-more" data-branch-popup-more="${key}">Show ${Math.min(BRANCH_PAGE_SIZE, remaining)} more</button>` : ''}` : ''}</section>`;
  };
  return `<div class="branch-overlay ${ui.branchOpen ? 'open' : ''}" ${ui.branchOpen ? '' : 'inert'} aria-hidden="${!ui.branchOpen}"><div class="scrim" data-action="close-branches"></div><aside class="branch-popup" role="dialog" aria-modal="true" aria-label="Git branches">
    <div class="popup-title"><strong>Git Branches</strong><button class="icon-button" aria-label="Close branches" data-action="close-branches">${icon('close')}</button></div>
    <div class="search-wrap">${icon('search')}<input id="branch-search" aria-label="Search branches" placeholder="Search branches" value="${escapeHtml(ui.branchQuery)}"></div>
    <div class="branch-groups">${popupGroup('local', 'LOCAL BRANCHES', local)}${popupGroup('remote', 'REMOTE BRANCHES', remote)}</div>
  </aside></div>`;
}

function bind() {
  const once = (selector, event, handler) => app.querySelectorAll(selector).forEach((node) => {
    const token = `${selector}:${event}`;
    if (!node.__ideaGitListeners) node.__ideaGitListeners = new Set();
    if (node.__ideaGitListeners.has(token)) return;
    node.__ideaGitListeners.add(token);
    node.addEventListener(event, handler);
  });
  once('[data-worktree-review-entry]', 'click', event => {
    const review = ui.worktreeReview;
    const entry = review?.entries?.find(item => item.id === event.currentTarget.dataset.worktreeReviewEntry);
    if (entry && entry.id !== review.selected?.id) requestWorktreeReviewDetails(entry);
  });
  once('[data-worktree-review-section]', 'click', event => showWorktreeReviewSection(event.currentTarget.dataset.worktreeReviewSection));
  once('[data-worktree-review-commit]', 'click', event => {
    const review = ui.worktreeReview;
    const hash = event.currentTarget.dataset.worktreeReviewCommit;
    if (review?.selectedHash === hash) { review.selectedHash = undefined; render(); }
    else requestWorktreeReviewCommit(hash);
  });
  once('[data-worktree-review-file]', 'click', event => openWorktreeReviewDiff(event.currentTarget.dataset.worktreeReviewFile));
  once('#worktree-review-delivery-target', 'change', event => requestWorktreeReviewDelivery(event.currentTarget.value));
  once('[data-worktree-review-delivery-file]', 'click', event => openWorktreeReviewDeliveryDiff(event.currentTarget.dataset.worktreeReviewDeliveryFile));
  once('#worktree-review-dialog', 'keydown', event => {
    if (event.key !== 'Tab') return;
    const items = [...event.currentTarget.querySelectorAll('button:not(:disabled), select:not(:disabled)')];
    if (!items.length) { event.preventDefault(); return; }
    const current = document.activeElement;
    const first = items[0];
    const last = items.at(-1);
    if (current === event.currentTarget || event.shiftKey && current === first || !event.shiftKey && current === last) {
      event.preventDefault();
      (event.shiftKey ? items.at(-1) : items[0]).focus();
    }
  });
  once('[data-workflow-file]', 'click', event => { const w = ui.workflow; if (w) post('openWorkflowDiff', { root: w.root, requestId: w.requestId, path: event.currentTarget.dataset.workflowFile }); });
  once('[data-commit-comparison-files]', 'focusin', event => {
    if (ui.workflow?.kind !== 'compareCommits' || !event.target.matches('[data-workflow-file]')) return;
    ui.workflow.focusedPath = event.target.dataset.workflowFile;
    event.currentTarget.querySelector('[data-workflow-file][tabindex="0"]')?.setAttribute('tabindex', '-1');
    event.target.tabIndex = 0;
  });
  once('[data-commit-comparison-files]', 'keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !event.target.matches('[data-workflow-file]')) return;
    const rows = [...event.currentTarget.querySelectorAll('[data-workflow-file]')];
    const index = rows.indexOf(event.target), last = rows.length - 1;
    event.preventDefault();
    rows[event.key === 'Home' ? 0 : event.key === 'End' ? last : clamp(index + (event.key === 'ArrowDown' ? 1 : -1), 0, last)]?.focus();
  });
  once('[data-operation-recovery]', 'click', event => {
    if (!ui.failure || ui.busy) return;
    post('operationRecovery', { root: ui.failure.root, id: ui.failure.id, action: event.currentTarget.dataset.operationRecovery });
  });
  once('[data-stash-details]', 'click', event => requestWorkflow('stashDetails', { hash: event.currentTarget.dataset.stashDetails }));
  once('[data-workflow-tab]', 'click', event => { ui.workflow.tab = event.currentTarget.dataset.workflowTab; render(); });
  once('#stash-message', 'input', event => { ui.stashMessage = event.currentTarget.value; });
  once('[data-open-conflict]', 'click', event => post('openConflict', { root: ui.snapshot.root, path: event.currentTarget.dataset.openConflict }));
  once('[data-resolve-conflict]', 'click', event => { if (!ui.busy) post('resolveConflict', { root: ui.snapshot.root, path: event.currentTarget.dataset.resolveConflict }); });
  bindContextMenuDelegation();
  once('[data-action]', 'click', (event) => {
    const button = event.currentTarget;
    const fromHistoryMenu = Boolean(button.closest('#kivo-history-actions-menu'));
    if (fromHistoryMenu && button.dataset.action !== 'stashes') closeHistoryActions(true);
    handleAction(button.dataset.action, fromHistoryMenu ? 'history-more' : undefined);
  });
  once('[data-toolbar-action]', 'click', (event) => {
    event.stopPropagation();
    const action = event.currentTarget.dataset.toolbarAction;
    ui.toolbarMenuOpen = false;
    render();
    handleAction(action, 'toolbar-more');
  });
  once('[data-review-diff]', 'click', (event) => {
    if (!ui.commitReview?.fingerprint) return;
    const button = event.currentTarget;
    post('openDiff', { path: button.dataset.reviewDiff, originalPath: button.dataset.originalPath || undefined, kind: button.dataset.kind, preview: false });
  });
  once('.commit-review-dialog', 'keydown', (event) => {
    if (event.key !== 'Tab') return;
    const items = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  });
  once('.commit-toolbar-menu', 'keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      ui.toolbarMenuOpen = false;
      render();
      app.querySelector('[data-action="toolbar-more"]')?.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
    const current = items.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[Math.max(0, next)]?.focus();
  });
  once('[data-file-menu]', 'click', (event) => openFileContextMenu(event, event.currentTarget.closest('[data-file-row]')));
  once('[data-graph-list]', 'scroll', onGraphScroll);
  bindGraphViewport();
  once('[data-commit]', 'click', (event) => {
    if (event.target.closest('[data-commit-row-menu]')) return openCommitContextMenu(event);
    selectCommit(event.currentTarget.dataset.commit, { toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });
  });
  once('[data-recent-commit]', 'click', (event) => selectRecentCommit(event.currentTarget.dataset.recentCommit));
  once('[data-recent-retry]', 'click', (event) => selectRecentCommit(event.currentTarget.dataset.recentRetry, true));
  once('[data-recent-history]', 'click', (event) => post('showRecentCommit', { hash: event.currentTarget.dataset.recentHistory }));
  once('[data-recent-file]', 'click', (event) => {
    const file = event.currentTarget.dataset;
    post('openRecentCommitDiff', { root: ui.snapshot.root, hash: ui.recentSelectedHash, path: file.recentFile, originalPath: file.originalPath, kind: file.kind });
  });
  once('[data-push-commit]', 'click', (event) => selectPushCommit(event.currentTarget.dataset.pushCommit));
  once('[data-push-retry]', 'click', (event) => selectPushCommit(event.currentTarget.dataset.pushRetry, true));
  once('[data-push-file]', 'click', (event) => {
    if (!ui.pushReview) return;
    post('openPushCommitDiff', { id: ui.pushReview.id, root: ui.pushReview.root, hash: event.currentTarget.dataset.pushHash, path: event.currentTarget.dataset.pushFile });
  });
  once('[data-commit]', 'keydown', (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const bounds = event.currentTarget.getBoundingClientRect();
      openCommitContextMenu({
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation(),
        clientX: bounds.left + Math.min(48, bounds.width / 2),
        clientY: bounds.top + Math.min(bounds.height, 24)
      }, event.currentTarget);
      return;
    }
    if (['Enter', ' '].includes(event.key)) {
      event.preventDefault();
      selectCommit(event.currentTarget.dataset.commit, { focus: true, toggle: event.ctrlKey || event.metaKey, range: event.shiftKey });
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const commits = graphCommits();
    if (!commits.length) return;
    event.preventDefault();
    const current = commits.findIndex((commit) => commit.hash === event.currentTarget.dataset.commit);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? commits.length - 1 : current + (event.key === 'ArrowDown' ? 1 : -1);
    const target = commits[Math.max(0, Math.min(commits.length - 1, next))];
    if (target && target.hash !== event.currentTarget.dataset.commit) selectCommit(target.hash, { focus: true, immediate: false, range: event.shiftKey, toggle: event.shiftKey && (event.ctrlKey || event.metaKey) });
  });
  const requestHistoryDiff = (button, preview) => {
    const root = ui.snapshot?.root, hash = ui.selectedCommitHash, path = button.dataset.commitFile;
    if (!root || !hash || !path) return;
    button.focus({ preventScroll: true });
    rememberHistoryFile(button);
    if (!preview) rememberDiffReturn('data-commit-file', path, hash);
    post('openCommitDiff', { root, hash, path, preview });
  };
  once('[data-commit-file]', 'click', (event) => {
    if (event.detail <= 1) requestHistoryDiff(event.currentTarget, event.detail !== 0);
  });
  once('[data-commit-file]', 'dblclick', event => requestHistoryDiff(event.currentTarget, false));
  once('[data-commit-file]', 'focus', event => rememberHistoryFile(event.currentTarget));
  once('[data-commit-file]', 'keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const files = [...app.querySelectorAll('[data-commit-file]')];
    const current = files.indexOf(event.currentTarget);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? files.length - 1
      : current + (event.key === 'ArrowDown' ? 1 : -1);
    event.preventDefault();
    const target = files[clamp(next, 0, files.length - 1)];
    if (target && target !== event.currentTarget) {
      target.focus();
      requestHistoryDiff(target, true);
    }
  });
  once('.history-actions-overflow', 'keydown', (event) => {
    if (event.defaultPrevented || event.isComposing) return;
    const { key, currentTarget, target } = event;
    if (!ui.historyActionsOpen) {
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        openHistoryActions(key === 'ArrowUp');
      }
      return;
    }
    if (key === 'Escape' || key === 'Tab') {
      if (key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
      }
      // On Tab, navigate normally from the trigger, not from a hidden menu item.
      closeHistoryActions(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return;
    const items = [...currentTarget.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!items.length) return;
    const index = items.indexOf(target);
    const next = key === 'Home' ? 0 : key === 'End' ? items.length - 1
      : key === 'ArrowDown' ? (index + 1) % items.length
        : (index <= 0 ? items.length - 1 : index - 1);
    event.preventDefault();
    items[next].focus();
  });
  once('.history-actions-overflow', 'focusout', (event) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeHistoryActions();
  });
  once('.history-filter-disclosure', 'keydown', (event) => {
    if (event.key !== 'Escape' || !ui.historyFiltersOpen) return;
    event.stopPropagation();
    if (event.defaultPrevented || event.isComposing) return;
    event.preventDefault();
    closeHistoryFilters(true);
  });
  once('.history-filter-disclosure', 'focusout', (event) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) closeHistoryFilters();
  });
  bindHistorySearchInput(app.querySelector('#graph-search'), 'graphQuery');
  bindHistorySearchInput(app.querySelector('#graph-path'), 'graphPathFilter');
  bindHistorySearchInput(app.querySelector('#graph-author'), 'graphAuthorFilter');
  const logBranchSearch = app.querySelector('#log-branch-search');
  if (logBranchSearch && !logBranchSearch.__ideaGitListeners) {
    logBranchSearch.__ideaGitListeners = new Set(['branch-tree-search']);
    logBranchSearch.addEventListener('input', () => {
      ui.logBranchQuery = logBranchSearch.value;
      ui.branchVisibleCounts = { local: BRANCH_PAGE_SIZE, remote: BRANCH_PAGE_SIZE, tags: BRANCH_PAGE_SIZE };
      persist();
      render();
    });
  }
  const changeSearch = app.querySelector('#change-search');
  if (changeSearch && !changeSearch.__ideaGitListeners) {
    changeSearch.__ideaGitListeners = new Set(['changed-file-search']);
    changeSearch.addEventListener('input', () => {
      ui.changeQuery = changeSearch.value;
      persist();
      render();
    });
    changeSearch.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      ui.changeQuery = '';
      ui.changeFilter = 'all';
      ui.changeSearchOpen = false;
      persist();
      render();
      app.querySelector('[data-action="search-changes"]')?.focus();
    });
  }
  const changeFilter = app.querySelector('#change-filter');
  if (changeFilter && !changeFilter.__ideaGitListeners) {
    changeFilter.__ideaGitListeners = new Set(['changed-file-filter']);
    changeFilter.addEventListener('change', () => {
      ui.changeFilter = changeFilter.value;
      persist();
      render();
      requestAnimationFrame(() => app.querySelector('#change-filter')?.focus());
    });
  }
  once('[data-branch-group]', 'click', (event) => {
    const group = event.currentTarget.dataset.branchGroup;
    if (!group || ui.logBranchQuery.trim()) return;
    ui.branchGroupsExpanded[group] = !ui.branchGroupsExpanded[group];
    persist();
    render();
    requestAnimationFrame(() => app.querySelector(`[data-branch-group="${group}"]`)?.focus());
  });
  once('[data-log-folder-toggle]', 'click', (event) => {
    const folder = event.currentTarget.dataset.logFolderToggle;
    if (!folder || ui.logBranchQuery.trim()) return;
    if (ui.collapsedLogBranchFolders.has(folder)) ui.collapsedLogBranchFolders.delete(folder);
    else ui.collapsedLogBranchFolders.add(folder);
    persist();
    render();
    requestAnimationFrame(() => app.querySelector(`[data-log-folder-toggle="${CSS.escape(folder)}"]`)?.focus());
  });
  once('[data-branch-more]', 'click', (event) => {
    const group = event.currentTarget.dataset.branchMore;
    if (!group) return;
    ui.branchVisibleCounts[group] = (ui.branchVisibleCounts[group] || BRANCH_PAGE_SIZE) + BRANCH_PAGE_SIZE;
    render();
    requestAnimationFrame(() => (app.querySelector(`[data-branch-more="${group}"]`) || app.querySelector(`[data-branch-group="${group}"]`))?.focus());
  });
  once('[data-history-filter]', 'click', (event) => {
    const button = event.currentTarget;
    const key = button.dataset.historyFilter;
    if (key === 'author') ui.graphAuthorFilter = '';
    else if (key === 'age') ui.graphAgeFilter = 'all';
    else if (key === 'path') { ui.graphPathFilter = ''; ui.followFile = false; }
    else return;
    const nextId = (button.nextElementSibling || button.previousElementSibling)?.id;
    queueGraphScroll(0);
    requestHistorySearch();
    if (!historySearchActive()) { reconcileHistorySelection(); render(); }
    persist();
    const next = (nextId && document.getElementById(nextId)) || app.querySelector('#kivo-history-filters-trigger');
    next?.focus({ preventScroll: true });
  });
  once('[data-graph-filter]', 'change', (event) => {
    const select = event.currentTarget;
    if (select.dataset.graphFilter === 'branch') {
      setHistoryRef(select.value);
      return;
    }
    if (select.dataset.graphFilter === 'age') ui.graphAgeFilter = select.value || 'all';
    persist();
    requestHistorySearch();
    if (!historySearchActive()) { reconcileHistorySelection(); render(); }
  });
  once('[data-switch-viewed-branch]', 'click', () => {
    if (ui.busy) return;
    const branch = ui.snapshot?.branches.find(item => item.name === ui.graphBranchFilter && !item.current);
    if (!branch) return;
    requestCheckout(branch);
  });
  once('[data-log-branch]', 'click', (event) => {
    if (event.detail < 2) setHistoryRef(event.currentTarget.dataset.logBranch || '');
  });
  once('[data-log-branch]', 'dblclick', event => switchLogBranch(event.currentTarget));
  once('[data-update-branch]', 'click', (event) => {
    updateBranchFromHistory(event.currentTarget.dataset.updateBranch);
  });
  once('[data-log-branch]', 'keydown', (event) => {
    if (event.key === 'Enter' && event.altKey) {
      event.preventDefault();
      if (!event.repeat) switchLogBranch(event.currentTarget);
      return;
    }
    if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    openBranchContextMenu({
      preventDefault: () => event.preventDefault(),
      stopPropagation: () => event.stopPropagation(),
      clientX: bounds.left + Math.min(48, bounds.width / 2),
      clientY: bounds.bottom
    }, event.currentTarget);
  });
  once('[data-branch-context-action]', 'click', runBranchContextAction);
  once('[data-commit-context-action]', 'click', runCommitContextAction);
  once('[data-file-context-action]', 'click', runFileContextAction);
  once('.context-menu', 'keydown', (event) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    // Mnemonics are scoped to the open menu. Destructive actions have none.
    if (/^[a-z]$/i.test(event.key)) {
      const target = event.currentTarget.querySelector(`button[aria-keyshortcuts="${event.key.toUpperCase()}"]:enabled`);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) target.click();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll('button:not(:disabled)')];
    const current = items.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[Math.max(0, next)]?.focus();
  });
  once('[data-log-splitter]', 'pointerdown', startLogResize);
  once('[data-log-splitter]', 'dblclick', resetLogBranchWidth);
  once('[data-log-splitter]', 'keydown', adjustLogBranchWidth);
  once('[data-log-splitter]', 'focus', event => refreshLogBranchAria(event.currentTarget));
  if (document.activeElement?.matches('[data-log-splitter]')) refreshLogBranchAria(document.activeElement);
  once('[data-log-detail-splitter]', 'pointerdown', startLogDetailResize);
  once('[data-log-detail-splitter]', 'dblclick', resetLogDetailSize);
  once('[data-log-detail-splitter]', 'keydown', adjustLogDetailSize);
  once('[data-log-detail-splitter]', 'focus', (event) => refreshLogDetailAria(event.currentTarget));
  if (document.activeElement?.matches('[data-log-detail-splitter]')) refreshLogDetailAria(document.activeElement);
  once('[data-commit-detail-splitter]', 'pointerdown', startCommitDetailResize);
  once('[data-commit-detail-splitter]', 'dblclick', resetCommitMetadataHeight);
  once('[data-commit-detail-splitter]', 'keydown', adjustCommitMetadataHeight);
  once('[data-commit-detail-splitter]', 'focus', (event) => refreshCommitMetadataAria(event.currentTarget));
  if (document.activeElement?.matches('[data-commit-detail-splitter]')) refreshCommitMetadataAria(document.activeElement);
  once('#commit-message', 'focus', () => {
    if (ui.commitMessageHeight === 0) { applyCommitPanelHeight(app.querySelector('[data-commit-panel-splitter]'), COMMIT_PANEL_DEFAULT_HEIGHT); persist(); }
  });
  once('[data-commit-panel-splitter]', 'pointerdown', startCommitPanelResize);
  once('[data-commit-panel-splitter]', 'dblclick', resetCommitPanelHeight);
  once('[data-commit-panel-splitter]', 'keydown', adjustCommitPanelHeight);
  once('#kivo-commit-changes, #kivo-recent-list', 'scroll', event => {
    if (event.currentTarget.id === 'kivo-commit-changes') ui.changesScrollTop = event.currentTarget.scrollTop;
    else ui.recentScrollTop = event.currentTarget.scrollTop;
    clearTimeout(commitScrollTimer);
    commitScrollTimer = setTimeout(persist, 120);
  });
  once('[data-commit-zone-splitter]', 'pointerdown', startCommitZoneResize);
  once('[data-commit-zone-splitter]', 'dblclick', resetCommitZoneSize);
  once('[data-commit-zone-splitter]', 'keydown', adjustCommitZonePercent);
  once('[data-pull-strategy]', 'click', (event) => {
    event.stopPropagation();
    if (ui.busy) return;
    const strategy = event.currentTarget.dataset.pullStrategy;
    ui.pullMenuOpen = false;
    render();
    if (ui.snapshot) post('pull', { root: ui.snapshot.root, branch: ui.snapshot.branch, strategy });
  });
  once('[data-pull-strategy]', 'keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      ui.pullMenuOpen = false;
      render();
      app.querySelector('[data-action="pull-menu"]')?.focus();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...app.querySelectorAll('[data-pull-strategy]:not(:disabled)')];
    const current = items.indexOf(event.currentTarget);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items[Math.max(0, next)]?.focus();
  });
  once('[data-list-menu]', 'click', (event) => {
    event.stopPropagation();
    const id = event.currentTarget.dataset.listMenu;
    ui.listMenuId = ui.listMenuId === id ? undefined : id;
    render();
    if (ui.listMenuId) requestAnimationFrame(() => {
      const section = [...app.querySelectorAll('.changelist')].find((item) => item.dataset.listId === id);
      section?.querySelector('.list-menu.open button')?.focus();
    });
  });
  once('[data-list-action]', 'click', (event) => {
    event.stopPropagation();
    const button = event.currentTarget;
    const type = button.dataset.listAction;
    ui.listMenuId = undefined;
    if (type === 'active') post('setActiveChangelist', { id: button.dataset.listId });
    if (type === 'rename') post('renameChangelist', { id: button.dataset.listId, name: button.dataset.listName });
    if (type === 'delete') post('deleteChangelist', { id: button.dataset.listId, name: button.dataset.listName });
    render();
  });
  once('[data-collapse]', 'click', (event) => {
    const button = event.currentTarget;
    const id = button.dataset.collapse;
    ui.collapsed.has(id) ? ui.collapsed.delete(id) : ui.collapsed.add(id);
    persist();
    render();
  });
  once('[data-select]', 'click', (event) => {
    const input = event.currentTarget;
    input.dataset.selectionRange = String(event.shiftKey);
  });
  once('[data-select]', 'change', (event) => {
    const input = event.currentTarget;
    const range = input.dataset.selectionRange === 'true';
    delete input.dataset.selectionRange;
    setSelection(input.dataset.select, input.checked, range);
    render();
  });
  once('[data-select-list]', 'change', (event) => {
    const input = event.currentTarget;
    const list = ui.snapshot?.changelists.find((candidate) => candidate.id === input.dataset.selectList);
    if (!list) return;
    for (const change of list.changes.filter(matchesChangeFilter)) input.checked ? ui.selected.add(change.path) : ui.selected.delete(change.path);
    persist();
    render();
  });
  once('[data-diff]', 'click', (event) => {
    const button = event.currentTarget;
    ui.focusedPath = button.dataset.diff;
    ui.selectionAnchor = button.dataset.diff;
    persist();
    render();
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => postDiff(button, true), 140);
  });
  once('[data-diff]', 'dblclick', (event) => {
    clearTimeout(previewTimer);
    postDiff(event.currentTarget);
  });
  once('[data-diff]', 'keydown', (event) => {
    const button = event.currentTarget;
    if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key.toLowerCase() === 'm') {
      event.preventDefault();
      if (ui.busy) return;
      const paths = ui.selected.has(button.dataset.diff) ? [...ui.selected] : [button.dataset.diff];
      post('moveSelectedFilesToChangelist', { paths });
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      ui.changeSearchOpen = true;
      render();
      requestAnimationFrame(() => app.querySelector('#change-search')?.focus());
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      if (ui.busy) return;
      for (const path of orderedPaths()) ui.selected.add(path);
      focusFile(button.dataset.diff);
      return;
    }
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const bounds = button.getBoundingClientRect();
      openFileContextMenu({
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation(),
        clientX: bounds.left + Math.min(48, bounds.width / 2),
        clientY: bounds.bottom,
        currentTarget: button
      }, button.closest('[data-file-row]'));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      clearTimeout(previewTimer);
      postDiff(button);
      return;
    }
    if (event.key === ' ') {
      event.preventDefault();
      setSelection(button.dataset.diff, !ui.selected.has(button.dataset.diff), event.shiftKey);
      focusFile(button.dataset.diff);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = [...app.querySelectorAll('[data-diff]')].filter((item) => !item.closest('.collapsed'));
    const current = buttons.indexOf(button);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : current + (event.key === 'ArrowDown' ? 1 : -1);
    const target = buttons[Math.max(0, Math.min(buttons.length - 1, next))];
    if (!target) return;
    if (event.shiftKey) {
      if (!ui.selectionAnchor) ui.selectionAnchor = button.dataset.diff;
      setSelection(target.dataset.diff, true, true);
    } else {
      ui.selectionAnchor = target.dataset.diff;
    }
    focusFile(target.dataset.diff);
    if (target.dataset.diff !== button.dataset.diff) {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => postDiff(target, true), 140);
    }
  });
  once('[data-checkout]', 'click', (event) => {
    const button = event.currentTarget;
    if (button.classList.contains('current') || ui.busy) return;
    ui.branchOpen = false;
    ui.branchQuery = '';
    const branch = ui.snapshot.branches.find(branch => branch.name === button.dataset.checkout && branch.remote === (button.dataset.remote === 'true'));
    requestCheckout(branch);
    render();
  });
  once('[draggable="true"]', 'dragstart', (event) => {
    if (ui.busy) { event.preventDefault(); return; }
    const row = event.currentTarget;
    const paths = ui.selected.has(row.dataset.path) ? [...ui.selected] : [row.dataset.path];
    event.dataTransfer.setData('application/x-ideagit-paths', JSON.stringify(paths));
    event.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
    dragAvatar = document.createElement('div');
    dragAvatar.className = 'drag-avatar';
    dragAvatar.textContent = paths.length === 1 ? paths[0].split('/').pop() : `${paths.length} files`;
    document.body.append(dragAvatar);
    event.dataTransfer.setDragImage(dragAvatar, 16, 14);
  });
  once('[draggable="true"]', 'dragend', clearDragFeedback);
  once('[data-drop-list]', 'dragover', (event) => { event.preventDefault(); event.currentTarget.classList.add('drag-over'); });
  once('[data-drop-list]', 'dragleave', (event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.classList.remove('drag-over');
  });
  once('[data-drop-list]', 'drop', (event) => {
      const zone = event.currentTarget;
      event.preventDefault();
      clearDragFeedback();
      const paths = JSON.parse(event.dataTransfer.getData('application/x-ideagit-paths') || '[]');
      if (paths.length && moveOptimistically(paths, zone.dataset.dropList)) post('moveFiles', { paths, listId: zone.dataset.dropList });
  });
  once('.list-menu', 'keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll('button')];
    const current = items.indexOf(document.activeElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : current + (event.key === 'ArrowDown' ? 1 : -1);
    items[(next + items.length) % items.length]?.focus();
  });
  const textarea = app.querySelector('#commit-message');
  if (textarea) {
    if (!textarea.__ideaGitListeners) textarea.__ideaGitListeners = new Set();
    if (!textarea.__ideaGitListeners.has('commit')) {
      textarea.__ideaGitListeners.add('commit');
      textarea.addEventListener('input', () => {
        ui.commitMessage = textarea.value;
        persist();
        syncCommitActionState();
      });
      textarea.addEventListener('keydown', (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); commit(); }
      });
    }
  }
  const search = app.querySelector('#branch-search');
  if (search && !search.__ideaGitListeners) {
    search.__ideaGitListeners = new Set(['search']);
    search.addEventListener('input', () => {
      ui.branchQuery = search.value;
      ui.branchPopupVisibleCounts = { local: BRANCH_PAGE_SIZE, remote: BRANCH_PAGE_SIZE };
      render();
    });
    search.addEventListener('keydown', (event) => {
      if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
      event.preventDefault();
      const rows = [...app.querySelectorAll('[data-checkout]:not([hidden])')];
      (event.key === 'ArrowDown' ? rows[0] : rows.at(-1))?.focus();
    });
  }
  once('[data-checkout]', 'keydown', (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      const bounds = event.currentTarget.getBoundingClientRect();
      openBranchContextMenu({
        preventDefault: () => event.preventDefault(),
        stopPropagation: () => event.stopPropagation(),
        clientX: bounds.left + Math.min(48, bounds.width / 2),
        clientY: bounds.bottom
      }, event.currentTarget);
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const rows = [...app.querySelectorAll('[data-checkout]:not([hidden])')];
    const next = rows.indexOf(event.currentTarget) + (event.key === 'ArrowDown' ? 1 : -1);
    (rows[next] || app.querySelector('#branch-search'))?.focus();
  });
  once('[data-branch-popup-more]', 'click', (event) => {
    const group = event.currentTarget.dataset.branchPopupMore;
    if (!group) return;
    ui.branchPopupVisibleCounts[group] = (ui.branchPopupVisibleCounts[group] || BRANCH_PAGE_SIZE) + BRANCH_PAGE_SIZE;
    render();
    requestAnimationFrame(() => (app.querySelector(`[data-branch-popup-more="${group}"]`) || app.querySelector('#branch-search'))?.focus());
  });
  once('[data-branch-popup-toggle]', 'click', () => {
    ui.branchPopupRemoteExpanded = !ui.branchPopupRemoteExpanded;
    render();
    requestAnimationFrame(() => app.querySelector('[data-branch-popup-toggle]')?.focus());
  });
}

function handleAction(action, origin) {
  if (action === 'switch-worktree' || action === 'previous-worktree') {
    if (!ui.busy && ui.snapshot) {
      persist();
      post('switchWorktree', { root: ui.snapshot.root, previous: action === 'previous-worktree' });
    }
    return;
  }
  if (action === 'open-reviewed-worktree') {
    const entry = ui.worktreeReview?.selected;
    if (entry?.branch && !ui.busy) requestWorktree({ name: entry.branch, worktreePath: entry.path });
    return;
  }
  if (action === 'open-worktree-review') { if (ui.snapshot) post('worktreeReviewOpen', { root: ui.snapshot.root }); return; }
  if (action === 'close-worktree-review') { closeWorktreeReview(); return; }
  if (action === 'refresh-worktree-review') { requestWorktreeReviewList(); return; }
  if (action === 'mark-worktree-review') { markWorktreeReview(); return; }
  if (action === 'retry-worktree-review-details') { if (ui.worktreeReview?.selected) requestWorktreeReviewDetails(ui.worktreeReview.selected, true); return; }
  if (action === 'retry-worktree-review-commit') { if (ui.worktreeReview?.selectedHash) requestWorktreeReviewCommit(ui.worktreeReview.selectedHash); return; }
  if (action === 'load-more-worktree-review-commits') { requestWorktreeReviewPage(); return; }
  if (action === 'retry-worktree-review-delivery') { requestWorktreeReviewDelivery(ui.worktreeReview?.deliveryRef); return; }
  if (action === 'show-worktree-review-commits') { showWorktreeReviewSection('commits', true); return; }
  if (action === 'stashes') { requestWorkflow('stashes'); return; }
  if (action === 'close-workflow') { closeWorkflow(); return; }
  if (action === 'compare-selected-commits') { compareSelectedCommits(); return; }
  if (action === 'swap-compared-commits' && ui.workflow?.kind === 'compareCommits') {
    requestWorkflow('compareCommits', { hashes: [...ui.workflow.hashes].reverse() });
    return;
  }
  if (action === 'retry-workflow' && ui.workflow) { const { kind, branch, remote, hash, hashes } = ui.workflow; requestWorkflow(kind, { branch, remote, hash, hashes }); return; }
  if (action === 'cherry-pick-selected' && !cherryPickUnavailable()) { requestWorkflow('cherryPick', { hashes: selectedHistoryCommits().map(commit => commit.hash) }); return; }
  if (action === 'confirm-cherry-pick' && !ui.busy && ui.workflow?.kind === 'cherryPick' && ui.workflow.payload && !ui.workflow.loading && !ui.workflow.error) {
    const { root, requestId } = ui.workflow;
    ui.workflow = undefined;
    render();
    post('cherryPick', { root, requestId });
    requestAnimationFrame(() => app.querySelector('[data-commit][tabindex="0"]')?.focus({ preventScroll: true }));
    return;
  }
  if (action === 'save-stash' && !ui.busy && ui.workflow?.kind === 'stashes') {
    ui.workflow.stashAction = 'save';
    post('stashCreate', { root: ui.snapshot.root, message: ui.stashMessage });
    return;
  }
  if (action === 'toggle-stash-options' && !ui.busy && ui.workflow?.kind === 'stashDetails') {
    ui.workflow.stashOptions = !ui.workflow.stashOptions;
    render();
    return;
  }
  if (action === 'review-stash-blocker' && ui.workflow?.kind === 'stashDetails') {
    closeWorkflow();
    if (surface === 'history') post('showChanges');
    else requestAnimationFrame(() => app.querySelector('.conflict-state button:not(:disabled), .commit-changes-tree [data-diff][tabindex="0"], #commit-message')?.focus());
    return;
  }
  if (action === 'apply-stash' || action === 'drop-stash') {
    const w = ui.workflow, s = ui.snapshot;
    if (ui.busy || w?.kind !== 'stashDetails' || !w.payload || w.root !== s?.root) return;
    if (action === 'apply-stash' ? s.operation || s.changes.length : !w.stashOptions) return;
    w.stashAction = action === 'apply-stash' ? 'apply' : 'drop';
    post(action === 'apply-stash' ? 'stashApply' : 'stashDrop', { root: w.root, hash: w.payload.hash });
    return;
  }
  if (['continue-operation', 'abort-operation', 'skip-operation'].includes(action) && !ui.busy && ui.snapshot.operation) { post(({ 'continue-operation': 'continueOperation', 'abort-operation': 'abortOperation', 'skip-operation': 'skipOperation' })[action], { root: ui.snapshot.root, token: ui.snapshot.operation.token }); return; }
  if (action === 'cancel-push-review') { respondPushReview('cancel'); return; }
  if (action === 'confirm-push-review') { respondPushReview('push'); return; }
  if (action === 'fetch-push-review') { respondPushReview('fetch'); return; }
  if (action === 'load-more-push-commits') {
    const review = ui.pushReview;
    if (review && !review.loadingMore && review.preview.commits.length < review.preview.ahead) {
      review.loadingMore = true;
      review.pageError = undefined;
      render();
      post('pushReviewPage', { id: review.id, root: review.root, offset: review.preview.commits.length });
    }
    return;
  }
  if (action === 'edit-commit-message') {
    const expand = ui.commitMessageHeight === 0;
    applyCommitPanelHeight(app.querySelector('[data-commit-panel-splitter]'), expand ? COMMIT_PANEL_DEFAULT_HEIGHT : 0);
    persist();
    if (expand) app.querySelector('#commit-message')?.focus();
    return;
  }
  if (action === 'clear-change-filters') {
    ui.changeQuery = ''; ui.changeFilter = 'all'; persist(); render();
    app.querySelector('#change-search')?.focus();
    return;
  }
  if (action === 'toggle-recent-commits') {
    ui.recentCommitsCollapsed = !ui.recentCommitsCollapsed;
    persist();
    render();
    requestAnimationFrame(() => app.querySelector('[data-action="toggle-recent-commits"]')?.focus());
    return;
  }
  if (action === 'close-commit-review') {
    ui.commitReviewOpen = false;
    ui.commitReview = undefined;
    render();
    requestAnimationFrame(() => {
      if (!ui.commitReviewOpen) (app.querySelector('[data-action="commit"]:not(:disabled)') || app.querySelector('[data-action="edit-commit-message"]'))?.focus();
    });
    return;
  }
  if (action === 'confirm-commit-review' || action === 'confirm-commit-and-review-push') {
    submitReviewedCommit(action === 'confirm-commit-and-review-push');
    return;
  }
  if (action === 'toolbar-more') {
    ui.toolbarMenuOpen = !ui.toolbarMenuOpen;
    ui.pullMenuOpen = false;
    render();
    if (ui.toolbarMenuOpen) requestAnimationFrame(() => app.querySelector('[data-toolbar-action]:not(:disabled)')?.focus());
    return;
  }
  if (action === 'history-toolbar-more') {
    if (ui.historyActionsOpen) closeHistoryActions(true);
    else openHistoryActions();
    return;
  }
  if (action === 'locate-history-head') {
    const head = app.querySelector('[data-action="locate-history-head"]')?.dataset.head;
    if (head) selectCommit(head, { focus: true });
    return;
  }
  if (action === 'toggle-history-focus') {
    ui.historyFocusMode = !ui.historyFocusMode;
    persist();
    render();
    requestAnimationFrame(() => app.querySelector('[data-action="toggle-history-focus"]')?.focus());
    return;
  }
  if (action === 'choose-worktree' && !ui.busy) post('chooseWorktree', { root: ui.snapshot.root });
  if (action === 'choose-repository' && !ui.busy) post('chooseRepository');
  if (action === 'clear-selection' && !ui.busy) {
    ui.selected.clear();
    persist();
    render();
  }
  if (action === 'clear-hidden-selection' && !ui.busy) {
    const { filteredPaths } = changeSelection();
    ui.selected = new Set([...ui.selected].filter((path) => filteredPaths.has(path)));
    persist();
    render();
  }
  if (action === 'rollback-selected' && !ui.busy) {
    const selection = changeSelection();
    if (selection.selectedChanges.length && !selection.hiddenCount) {
      post('rollbackFiles', { paths: selection.selectedChanges.map((change) => change.path) });
    }
  }
  if (action === 'refresh') post('refresh');
  if (action === 'open-folder') post('openFolder');
  if (action === 'clone-repository') post('cloneRepository');
  if (action === 'initialize-repository' && ui.repositoryUnavailable && ui.canInitializeRepository) post('initializeRepository');
  if (action === 'show-log') post('showLog');
  if (action === 'show-changes') post('showChanges');
  if (action === 'open-settings') post('openSettings');
  if (action === 'amend' || action === 'undo') reviewHistoryAction(action);
  if (action === 'reuse-commit-message' && !ui.busy) post('reuseCommitMessage', { draft: ui.commitMessage });
  if (action === 'configure-git-identity' && !ui.busy) post('configureGitIdentity');
  if (action === 'configure-upstream' && !ui.busy) post('configureUpstream');
  if (action === 'save-detached-head' && !ui.busy && ui.snapshot?.branch === '(detached)') {
    post('createBranch', { startPoint: ui.snapshot.headOid || 'HEAD' });
  }
  if ((action === 'fetch' || action === 'push') && !ui.busy && ui.syncPhase !== 'fetching') {
    if (action === 'push') rememberPushReviewOrigin(origin || 'push');
    post(action);
  }
  if (action === 'pull-menu' && !ui.busy && ui.syncPhase !== 'fetching') {
    ui.pullMenuOpen = !ui.pullMenuOpen;
    render();
    if (ui.pullMenuOpen) requestAnimationFrame(() => app.querySelector('[data-pull-strategy]:not(:disabled)')?.focus());
  }
  if (action === 'load-more-commits') requestMoreHistory(ui.graphScrollTop, true);
  if (action === 'retry-history-search') requestHistorySearch(false, 0);
  if (action === 'toggle-history-filters') {
    if (ui.historyFiltersOpen) closeHistoryFilters(true);
    else {
      ui.historyActionsOpen = false;
      ui.historyFiltersOpen = true;
      render();
      focusHistoryFilter('#graph-author');
    }
    return;
  }
  if (action === 'clear-graph-filters') {
    ui.graphQuery = '';
    ui.graphPathFilter = '';
    ui.followFile = false;
    const hadRef = Boolean(ui.graphBranchFilter);
    ui.graphBranchFilter = '';
    ui.graphAuthorFilter = '';
    ui.graphAgeFilter = 'all';
    resetHistorySearch();
    queueGraphScroll(0);
    if (hadRef) {
      ui.historyRefLoading = true;
      ui.selectedCommitHash = undefined;
      ui.selectedCommitHashes.clear();
      ui.commitSelectionAnchor = undefined;
      ui.commitDetails = undefined;
      post('setHistoryRef', { branch: '' });
    } else reconcileHistorySelection();
    persist();
    render();
    focusHistoryFilter('#graph-author');
    return;
  }
  if (action === 'branches') {
    ui.branchOpen = !ui.branchOpen;
    if (!ui.branchOpen) ui.branchQuery = '';
    else ui.branchPopupRemoteExpanded = false;
    render();
    if (ui.branchOpen) setTimeout(() => app.querySelector('#branch-search')?.focus(), 30);
  }
  if (action === 'close-branches') { ui.branchOpen = false; ui.branchQuery = ''; render(); app.querySelector('[data-action="branches"]')?.focus(); }
  if (action === 'new-list') {
    post('createChangelist');
  }
  if (action === 'search-changes') {
    ui.changeSearchOpen = !ui.changeSearchOpen;
    if (!ui.changeSearchOpen) {
      ui.changeQuery = '';
      ui.changeFilter = 'all';
      persist();
    }
    render();
    requestAnimationFrame(() => {
      if (ui.changeSearchOpen) app.querySelector('#change-search')?.focus();
      else app.querySelector('[data-action="search-changes"]')?.focus();
    });
  }
  if (action === 'collapse-all') {
    for (const list of ui.snapshot?.changelists || []) ui.collapsed.add(list.id);
    persist();
    render();
  }
  if (action === 'expand-all') {
    ui.collapsed.clear();
    persist();
    render();
  }
  if (action === 'commit') commit();
  if (action === 'close-commit') {
    ui.commitContextMenu = undefined;
    clearTimeout(commitDetailTimer);
    ui.selectedCommitHash = undefined;
    ui.selectedCommitHashes.clear();
    ui.commitSelectionAnchor = undefined;
    ui.focusedCommitHash = undefined;
    ui.commitDetails = undefined;
    ui.commitDetailsError = undefined;
    ui.commitDetailsLoading = false;
    ui.commitDetailsDismissed = true;
    persist();
    render();
  }
  if (action === 'retry-commit' && ui.selectedCommitHash) selectCommit(ui.selectedCommitHash);
}

function commitBlocker() {
  if (ui.snapshot?.operation) return 'Finish the current Git operation or resolve conflicts before committing';
  const selection = changeSelection();
  if (ui.busy) return 'A Git operation is in progress';
  if (!selection.selectedChanges.length) return 'Select at least one changed file';
  if (selection.hiddenCount) return 'Review or remove hidden selected files before committing';
  if (ui.snapshot?.changes.some((change) => change.kind === 'conflict')) return 'Resolve merge conflicts before committing';
  if (ui.snapshot?.identity?.ready === false) return 'Set your Git identity before committing';
  if (!ui.commitMessage.trim()) return 'Write a commit message';
  return undefined;
}

function renderSelectionStatus() {
  const { selectedChanges, hiddenCount } = changeSelection();
  const scope = ui.changeFilter === 'staged'
    ? 'Staged filters the list only. Commit includes all working-tree changes in selected files.'
    : 'Whole-file commit: includes even unstaged edits.';
  return `<div class="commit-selection-status" role="status"><div class="commit-selection-counts" title="${selectedChanges.length ? scope : 'Select files to commit'}"><span class="commit-selection-total">${selectedChanges.length} ${selectedChanges.length === 1 ? 'file' : 'files'} selected</span>${hiddenCount ? `<span class="commit-selection-hidden">${hiddenCount} hidden by filters</span>` : ''}</div>${selectedChanges.length ? `<div class="commit-selection-actions"><button class="text-button rollback-selection" data-action="rollback-selected" title="Restore tracked changes to HEAD; move new files to Trash" ${ui.busy || hiddenCount ? 'disabled' : ''}>Rollback…</button>${hiddenCount ? '<button class="text-button" data-action="clear-change-filters">Clear filters</button>' : ''}<button class="text-button" data-action="${hiddenCount ? 'clear-hidden-selection' : 'clear-selection'}" ${ui.busy ? 'disabled' : ''}>${hiddenCount ? 'Remove hidden' : 'Clear'}</button></div>` : ''}</div>${hiddenCount ? '<div class="commit-selection-note warning">Hidden selections must be reviewed or removed.</div>' : ''}${selectedChanges.length ? `<div class="commit-selection-note commit-selection-scope">${scope}</div>` : ''}`;
}

function syncCommitActionState() {
  const hint = commitBlocker();
  const enabled = !hint;
  const messageCheck = app.querySelector('[data-commit-message-check]');
  if (messageCheck) {
    const ready = Boolean(ui.commitMessage.trim());
    messageCheck.classList.toggle('pending', !ready);
    messageCheck.innerHTML = `${icon(ready ? 'check' : 'circle-outline')} ${ready ? 'Message ready' : 'Message needed'}`;
  }
  const button = app.querySelector('[data-action="commit"]');
  if (button) {
    button.disabled = !enabled;
    button.title = `${hint || 'Review the selected files before committing'} (${commandKey}+Enter)`;
  }
  const board = app.querySelector('.commit-status-board');
  if (board && ui.snapshot) {
    const rows = commitPushStatusRows(ui.snapshot);
    if (board.innerHTML !== rows) board.innerHTML = rows;
  }
}

function canReviewCommitPush(snapshot) {
  return Boolean(snapshot && snapshot.branch !== '(detached)' && snapshot.remotes?.length !== 0);
}

function commitReviewScope(snapshot, paths) {
  const changed = new Map(snapshot.changes.map(change => [change.path, change]));
  return JSON.stringify([snapshot.root, snapshot.branch, snapshot.headOid, [...paths].sort().map(path => {
    const change = changed.get(path);
    return change ? [path, change.originalPath, change.indexStatus, change.workingTreeStatus] : [path];
  })]);
}

function commit() {
  const blocker = commitBlocker();
  if (blocker) {
    toast(blocker, 'error');
    return;
  }
  const paths = changeSelection().selectedChanges.map(change => change.path);
  const { root, branch, headOid } = ui.snapshot;
  const requestId = (ui.commitReviewSequence || 0) + 1;
  ui.commitReviewSequence = requestId;
  ui.commitReview = { root, requestId, paths, scope: commitReviewScope(ui.snapshot, paths) };
  ui.commitReviewOpen = true;
  render();
  post('captureCommitReview', { root, branch, ...(headOid ? { head: headOid } : {}), requestId, paths });
  requestAnimationFrame(() => app.querySelector('.commit-review-dialog header button')?.focus());
}

function receiveCommitReview(message) {
  if (!ui.commitReviewOpen || message.root !== ui.commitReview?.root || message.requestId !== ui.commitReview.requestId || ui.commitReview.fingerprint || ui.commitReview.error) return;
  if (typeof message.review === 'string' && /^[0-9a-f]{64}$/.test(message.review)) ui.commitReview.fingerprint = message.review;
  else ui.commitReview.error = message.error || 'Could not check selected files. Go back and reopen the review.';
  render();
}

function submitReviewedCommit(andPush = false) {
  const review = ui.commitReview;
  if (!ui.commitReviewOpen || !review?.fingerprint) return;
  const blocker = commitBlocker();
  if (blocker) { toast(blocker, 'error'); return; }
  if (andPush && !canReviewCommitPush(ui.snapshot)) return;
  const paths = changeSelection().selectedChanges.map((change) => change.path);
  if (commitReviewScope(ui.snapshot, paths) !== review.scope) {
    handleAction('close-commit-review');
    toast('Selected files changed. Reopen the review before committing.', 'error');
    return;
  }
  const { root, branch, headOid } = ui.snapshot;
  ui.commitReviewOpen = false;
  ui.commitReview = undefined;
  render();
  if (andPush) rememberPushReviewOrigin('commit-message');
  post(andPush ? 'commitAndPush' : 'commit', { root, branch, ...(headOid ? { head: headOid } : {}), message: ui.commitMessage, paths, review: review.fingerprint });
}

function toast(message, phase = 'success') {
  const element = document.createElement('div');
  element.className = `toast ${phase}`;
  element.setAttribute('role', phase === 'error' ? 'alert' : 'status');
  element.innerHTML = `${icon(phase === 'success' ? 'check' : phase === 'loading' ? 'loading' : 'error', phase === 'loading' ? 'codicon-modifier-spin' : '')}<p>${escapeHtml(message)}</p><button class="toast-close" aria-label="Dismiss notification" title="Dismiss">${icon('close')}</button>`;
  const previous = toastRegion.firstElementChild;
  const heldFocus = previous?.contains(document.activeElement);
  clearTimeout(previous?.dismissTimer);
  element.returnFocus = heldFocus ? previous.returnFocus : document.activeElement;
  toastRegion.replaceChildren(element);
  if (heldFocus && document.hasFocus()) restoreToastFocus(element, element.querySelector('.toast-close'));
  playMotion(element, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 120, easing: motionTiming.easing });
  const scheduleDismiss = () => {
    clearTimeout(element.dismissTimer);
    if (phase === 'success' && !element.matches(':hover, :focus-within')) element.dismissTimer = setTimeout(() => dismissToast(element), phase === 'error' ? 8000 : 2800);
  };
  element.querySelector('button').addEventListener('click', () => dismissToast(element));
  element.addEventListener('mouseenter', () => clearTimeout(element.dismissTimer));
  element.addEventListener('focusin', () => clearTimeout(element.dismissTimer));
  element.addEventListener('mouseleave', scheduleDismiss);
  element.addEventListener('focusout', () => requestAnimationFrame(scheduleDismiss));
  scheduleDismiss();
  return element;
}

function restoreToastFocus(element, replacement) {
  const original = element.returnFocus;
  const usable = (target) => target && target !== document.body && target !== document.documentElement && target.isConnected && !target.disabled &&
    !target.closest('[inert]') && target.getClientRects().length > 0;
  let target = usable(original) ? original : usable(replacement) ? replacement :
    [...app.querySelectorAll('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].find(usable);
  if (!target) { app.tabIndex = -1; target = app; }
  target.focus({ preventScroll: true });
}

function dismissToast(element) {
  if (!element?.isConnected || element.classList.contains('leaving')) return;
  clearTimeout(element.dismissTimer);
  const heldFocus = element.contains(document.activeElement);
  element.classList.add('leaving');
  element.inert = true;
  element.setAttribute('aria-hidden', 'true');
  if (heldFocus && document.hasFocus()) restoreToastFocus(element);
  const start = { opacity: getComputedStyle(element).opacity, transform: getComputedStyle(element).transform };
  const animation = playMotion(element, [start, { opacity: 0, transform: 'translateY(3px)' }], { duration: motionTiming.exit, easing: 'ease-in' });
  if (animation) animation.finished.then(() => element.remove(), () => element.remove());
  else element.remove();
}

function receiveWorktreeReview(message) {
  const { type, root } = message;
  if (type === 'worktreeReviewStatus') {
    const current = ui.worktreeReviewStatus.get(root);
    if (current?.revision > message.revision) return;
    const review = ui.worktreeReview;
    if (review?.root === root && review.markedStatus && message.revision >= review.markedStatus.revision) {
      if (sameWorktreeReviewStatus(review.markedStatus, message)) review.viewedStatus = message;
      review.markedStatus = undefined;
    }
    ui.worktreeReviewStatus.set(root, message);
    if (root === ui.snapshot?.root) render();
    return;
  }
  if (surface !== 'history') return;
  if (type === 'worktreeReviewShown') {
    if (!ui.snapshot) ui.pendingWorktreeReviewOpen = { root, entryId: message.entryId, entryVersion: message.entryVersion };
    else if (root === ui.snapshot.root) openWorktreeReview(root, message.entryId, message.entryVersion);
    return;
  }
  const review = ui.worktreeReview;
  if (!review || review.root !== root || ui.snapshot?.root !== root) return;
  const { requestId, id, version, error } = message;
  if (type === 'worktreeReviewListResult') {
    if (review.listRequest !== requestId) return;
    review.listRequest = undefined;
    review.listError = error;
    review.stale = Boolean(message.stale || error);
    if (!review.stale) {
      const previous = review.selected;
      review.entries = message.entries || [];
      review.viewedStatus = ui.worktreeReviewStatus.get(root);
      const initial = review.initialEntry;
      review.initialEntry = undefined;
      const selected = review.entries.find(entry => entry.id === (initial?.id || previous?.id));
      if (selected && (!initial || selected.kind !== 'removed' && selected.version === initial.version)) {
        requestWorktreeReviewDetails(selected, !initial && selected.version === previous?.version, initial ? 'delivery' : 'commits');
        return;
      }
      if (initial) review.listError = worktreeText('The selected worktree changed. Choose an entry to review its latest version.', '选中的工作树已变化，请选择要审阅的最新版本。');
      review.selected = undefined;
      review.detailsRequest = undefined;
      review.commitRequest = undefined;
      review.marked = false;
    } else if (!review.entries && message.entries) review.entries = message.entries;
  } else {
    if (!review.selected || id !== review.selected.id || version !== review.selected.version) return;
    if (type === 'worktreeReviewDetailsResult') {
      if (review.detailsRequest !== requestId) return;
      review.detailsRequest = undefined;
      review.detailsError = error;
      review.details = message.payload;
      if (review.selectedHash && review.details?.commits.some(commit => commit.hash === review.selectedHash)) {
        requestWorktreeReviewCommit(review.selectedHash);
        return;
      }
      review.selectedHash = undefined;
    } else if (type === 'worktreeReviewPageResult') {
      if (!review.pageRequest || review.pageRequest !== requestId || !review.details) return;
      review.pageRequest = undefined;
      const page = message.payload;
      review.pageError = error || (!page ? worktreeText('Could not load more commits.', '无法加载更多提交。') : undefined);
      if (!review.pageError) {
        review.details.commits = review.details.commits.concat(page.commits);
        review.details.hasMore = page.hasMore;
      }
    } else if (type === 'worktreeReviewDeliveryResult') {
      if (!review.deliveryRequest || review.deliveryRequest !== requestId) return;
      review.deliveryRequest = undefined;
      const delivery = message.payload;
      review.deliveryError = error || (delivery?.target.ref !== review.deliveryRef && worktreeText('Could not compare with the target branch.', '无法与目标分支比较。'));
      if (!review.deliveryError) review.delivery = delivery;
    } else if (type === 'worktreeReviewDeliveryDiffResult') {
      if (!review.delivery || message.deliveryId !== review.delivery.deliveryId || message.path !== review.deliveryDiffPath) return;
      review.deliveryDiffError = error;
    } else if (type === 'worktreeReviewCommitResult') {
      if (review.commitRequest !== requestId || message.hash !== review.selectedHash) return;
      review.commitRequest = undefined;
      review.commitError = error;
      review.commitDetails = message.payload;
    } else if (type === 'worktreeReviewDiffResult') {
      if (message.hash !== review.selectedHash || message.path !== review.diffFile) return;
      review.diffError = error;
    } else if (type === 'worktreeReviewMarkResult') {
      if (review.markRequest !== requestId) return;
      review.markRequest = undefined;
      review.markError = message.ok ? undefined : error || worktreeText('Could not mark this worktree as reviewed.', '无法将此工作树标记为已审查。');
      if (message.ok) {
        const status = ui.worktreeReviewStatus.get(root);
        if (sameWorktreeReviewStatus(review.viewedStatus, status) && Number.isFinite(status.revision)) {
          review.markedStatus = { ...status, revision: status.revision + 1, pending: status.pending - Number(review.selected.pending) };
        }
        review.selected.pending = false;
        review.selected.previousReviewHead = review.selected.head;
        review.marked = true;
      }
    } else return;
  }
  render();
}

window.addEventListener('message', (event) => {
  const message = event.data;
  if (message.type === 'worktreeOpenResult') { receiveWorktreeResult(message); return; }
  if (message.type?.startsWith('worktreeReview')) { receiveWorktreeReview(message); return; }
  if (message.type === 'pushPreparing') {
    if (message.root !== ui.snapshot?.root || ui.pushPreparing?.requestId > message.requestId) return;
    ui.pushPreparing = { requestId: message.requestId, branch: message.branch, head: message.head, active: message.active, error: message.error };
    render();
    return;
  }
  if (message.type === 'workflowResult') {
    const w = ui.workflow;
    if (!w || w.requestId !== message.requestId || w.root !== message.root || ui.snapshot?.root !== message.root) return;
    w.loading = false; w.error = message.error; w.payload = message.payload;
    render();
  }
  if (message.type === 'pushReview') {
    if (message.root !== ui.snapshot?.root || ui.pushReview?.id > message.id) return;
    const opening = ui.pushReview?.id !== message.id;
    if (opening) clearPushCommitPreview(true);
    ui.pushReview = message;
    ui.commitReviewOpen = false;
    ui.commitReview = undefined;
    ui.branchOpen = false;
    ui.branchContextMenu = undefined;
    ui.commitContextMenu = undefined;
    ui.fileContextMenu = undefined;
    ui.toolbarMenuOpen = false;
    render();
    if (opening) requestAnimationFrame(() => {
      if (ui.pushReview?.id === message.id && !document.activeElement?.closest('.push-review-dialog')) {
        app.querySelector('#push-review-title')?.focus();
      }
    });
    return;
  }
  if (message.type === 'pushReviewClosed') {
    if (message.id !== ui.pushReview?.id) return;
    const review = ui.pushReview;
    const origin = ui.pushReviewOrigin;
    ui.pushReview = undefined;
    ui.pushReviewOrigin = undefined;
    clearPushCommitPreview(true);
    render();
    restorePushReviewFocus(origin, review);
    return;
  }
  if (message.type === 'pushReviewPage') {
    const review = ui.pushReview;
    if (!review || review.id !== message.id || review.root !== message.root || ui.snapshot?.root !== message.root ||
        !review.loadingMore || review.preview.commits.length !== message.offset) return;
    const focusNext = document.activeElement?.matches('[data-action="load-more-push-commits"]');
    review.loadingMore = false;
    review.pageError = message.error;
    if (message.commits?.length) review.preview.commits.push(...message.commits);
    render();
    if (focusNext && message.commits?.length) app.querySelector(`[data-push-commit="${CSS.escape(message.commits[0].hash)}"]`)?.focus();
    return;
  }
  if (message.type === 'pushCommitDetails' || message.type === 'pushCommitDetailsError') {
    const hash = message.payload?.hash || message.hash;
    if (!ui.pushReview || message.id !== ui.pushReview.id || message.root !== ui.snapshot?.root ||
        message.requestId !== ui.pushDetailsRequestId || hash !== ui.pushSelectedHash) return;
    ui.pushDetailsLoading = false;
    ui.pushDetailsError = message.type === 'pushCommitDetailsError' ? message.message || 'Unable to load changed files.' : undefined;
    ui.pushDetails = message.type === 'pushCommitDetails' ? message.payload : undefined;
    if (ui.pushDetails) ui.pushDetailsCache.set(hash, ui.pushDetails);
    render();
    return;
  }
  if (message.type === 'historyPageError' && surface === 'history') {
    if (message.requestId !== ui.historyPageRequestId || message.root !== ui.snapshot?.root ||
        message.ref !== ui.graphBranchFilter || !ui.graphLoadingMore || historySearchActive()) return;
    ui.graphLoadingMore = false;
    ui.historyPageBaseline = undefined;
    ui.historyPageError = message.message || 'Could not load older commits.';
    render();
    return;
  }
  if (message.type === 'historySearchResults' && surface === 'history') {
    if (!isCurrentHistorySearch(message)) return;
    const { key, scopeKey } = ui.historySearchRequest;
    const list = app.querySelector('[data-graph-list]');
    const retainPosition = ui.historySearch?.scopeKey === scopeKey;
    const previousPage = retainPosition && ui.graphLoadingMore ? ui.historySearch.commits : undefined;
    const anchor = retainPosition && captureReadingAnchor(list, '[data-hash]');
    const position = list?.scrollTop ?? ui.graphScrollTop;
    ui.historySearchLimit = ui.historySearchRequest.limit;
    ui.historyPageError = undefined;
    ui.historySearch = { key, scopeKey, commits: message.commits, hasMore: message.hasMore };
    if (retainPosition) {
      const index = anchor ? message.commits.findIndex(commit => commit.hash === anchor.key) : -1;
      queueGraphScroll(index < 0 ? position : Math.max(0, graphOffsets(message.commits)[index] - anchor.offset));
    }
    ui.historySearchLoading = false;
    ui.graphLoadingMore = false;
    if (ui.pendingRevealHash && message.commits.some((commit) => commit.hash === ui.pendingRevealHash)) {
      const hash = ui.pendingRevealHash;
      ui.pendingRevealHash = undefined;
      selectCommit(hash, { focus: true });
    } else {
      if (ui.pendingRevealHash && !message.hasMore) {
        ui.pendingRevealHash = undefined;
        toast('Commit is not in the available history.', 'error');
      }
      reconcileHistorySelection();
      render();
      highlightHistoryAppend(previousPage);
    }
    return;
  }
  if (message.type === 'historySearchError' && surface === 'history') {
    if (!isCurrentHistorySearch(message)) return;
    ui.historySearchLoading = false;
    if (ui.graphLoadingMore) {
      ui.historyPageError = message.message || 'Could not load older commits.';
      ui.graphLoadingMore = false;
    } else {
      ui.historySearchError = message.message;
      toast(`History search failed: ${message.message}`, 'error');
    }
    render();
    return;
  }
  if (message.type === 'reuseCommitMessage' && surface === 'changes') {
    if (ui.commitMessage !== message.expectedDraft) {
      toast('Draft changed while choosing a message. Choose again to replace it.', 'error');
      return;
    }
    ui.commitMessage = message.body;
    persist();
    render();
    app.querySelector('#commit-message')?.focus();
    return;
  }
  if (message.type === 'revealCommit' && surface === 'history') {
    // A Blame jump needs the detail pane even if the user left History in focus mode.
    ui.historyFocusMode = false;
    ui.graphBranchFilter = '';
    ui.graphPathFilter = '';
    ui.followFile = false;
    ui.graphQuery = message.hash;
    ui.graphAuthorFilter = '';
    ui.graphAgeFilter = 'all';
    ui.pendingRevealHash = message.hash;
    persist();
    render();
    requestHistorySearch(true, 0);
  }
  if (message.type === 'applyPathFilter') {
    ui.historyActionsOpen = false;
    ui.historyFiltersOpen = surface === 'history';
    ui.graphPathFilter = message.path || '';
    ui.followFile = Boolean(message.path);
    ui.graphBranchFilter = '';
    ui.graphAuthorFilter = '';
    ui.graphAgeFilter = 'all';
    ui.graphQuery = '';
    resetHistorySearch();
    queueGraphScroll(0);
    ui.historyRefLoading = true;
    ui.selectedCommitHash = undefined;
    ui.selectedCommitHashes.clear();
    ui.commitSelectionAnchor = undefined;
    ui.commitDetails = undefined;
    persist();
    render();
    post('setHistoryRef', { branch: '' });
    restoreGraphScroll(0);
    requestAnimationFrame(() => focusHistoryFilter('#graph-path'));
  }
  if (message.type === 'applyBranchFilter') {
    ui.historyFiltersOpen = false;
    ui.graphBranchFilter = message.branch || '';
    ui.graphPathFilter = '';
    ui.followFile = false;
    ui.graphQuery = '';
    ui.graphAuthorFilter = '';
    ui.graphAgeFilter = 'all';
    resetHistorySearch();
    queueGraphScroll(0);
    ui.historyRefLoading = true;
    ui.selectedCommitHash = undefined;
    ui.selectedCommitHashes.clear();
    ui.commitSelectionAnchor = undefined;
    ui.commitDetails = undefined;
    persist();
    render();
    post('setHistoryRef', { branch: ui.graphBranchFilter });
    restoreGraphScroll(0);
    if (surface === 'history') requestAnimationFrame(() => app.querySelector('#kivo-history-filter-ref')?.focus({ preventScroll: true }));
  }
  if (message.type === 'revealFile') {
    const filePath = message.path;
    const list = ui.snapshot?.changelists.find((candidate) => candidate.changes.some((change) => change.path === filePath));
    if (list) ui.collapsed.delete(list.id);
    ui.focusedPath = filePath;
    persist();
    render();
    requestAnimationFrame(() => {
      const row = [...app.querySelectorAll('[data-file-row]')].find((item) => item.dataset.path === filePath);
      row?.scrollIntoView({ block: 'center' });
      row?.querySelector('[data-diff]')?.focus();
    });
  }
  if (message.type === 'fileIconCss') {
    const style = document.querySelector('#kivo-file-icon-fonts');
    if (style) style.textContent = typeof message.css === 'string' ? message.css : '';
  }
  if (message.type === 'commitReviewCaptured') receiveCommitReview(message);
  if (message.type === 'snapshot') {
    ui.repositoryLoading = false;
    ui.repositoryUnavailable = false;
    ui.canInitializeRepository = false;
    ui.emptyWorkspaceName = undefined;
    const previousCommitCount = ui.snapshot?.commits.length;
    const previousPage = ui.graphLoadingMore && !historySearchActive() && ui.snapshot?.root === message.payload.root
      ? graphCommits() : undefined;
    const fingerprint = JSON.stringify(message.payload);
    if (fingerprint === lastSnapshot && !ui.historyRefLoading && !ui.graphLoadingMore) return;
    if (ui.commitReviewOpen && ui.commitReview && commitReviewScope(message.payload, ui.commitReview.paths) !== ui.commitReview.scope) {
      handleAction('close-commit-review');
      toast('Selected files or current checkout changed. Reopen the review before committing.', 'error');
    }
    const readingList = app.querySelector('[data-graph-list]');
    const readingScrollTop = !ui.historyRefLoading ? readingList?.scrollTop : undefined;
    const historyAnchor = !ui.historyRefLoading ? captureReadingAnchor(readingList, '[data-hash]') : undefined;
    const previousRoot = ui.snapshot?.root;
    const previousBranch = ui.snapshot?.branch;
    const nextRoot = message.payload.root;
    if (ui.worktreeReview && ui.worktreeReview.root !== nextRoot) closeWorktreeReview(false);
    if (ui.workflow && (ui.workflow.root !== nextRoot || ui.workflow.kind === 'compare' && ui.workflow.payload && ui.workflow.payload.currentOid !== message.payload.headOid)) closeWorkflow();
    if (previousRoot && previousRoot !== nextRoot) saveRepositoryState(previousRoot);
    if (previousRoot !== nextRoot) {
      clearWorktreeRequest();
      clearTimeout(previewTimer);
      diffReturn = undefined;
      const nextState = repositoryStates[nextRoot] || (!previousRoot ? legacyRepositoryState : undefined) || {};
      restoreRepositoryState(nextRoot, nextState);
    }
    lastSnapshot = fingerprint;
    ui.emptyMessage = undefined;
    ui.snapshot = message.payload;
    if (surface === 'changes') reconcileCommitPushOutcomes(ui.snapshot, true);
    const version = ui.failureVersions.get(nextRoot) || 0;
    if (previousRoot !== nextRoot) { clearTimeout(checkoutFeedbackTimer); ui.failure = undefined; ui.busy = false; ui.operationKind = undefined; ui.checkoutPending = false; ui.operationMessage = ''; }
    if (message.payload.failure && message.payload.failure.id >= version && message.payload.failure.id > (ui.failureVersions.get(`dismissed:${nextRoot}`) || 0)) {
      ui.failure = message.payload.failure;
      ui.failureVersions.set(nextRoot, message.payload.failure.id);
    }
    if (readingScrollTop !== undefined && previousRoot === nextRoot && previousBranch === message.payload.branch) {
      const commits = graphCommits();
      const index = historyAnchor ? commits.findIndex(commit => commit.hash === historyAnchor.key) : -1;
      // A fast scrollbar jump can outrun the mounted rows; keep the live offset
      // instead of anchoring to a row that was never visible.
      queueGraphScroll(index >= 0 ? Math.max(0, graphOffsets(commits)[index] - historyAnchor.offset) : readingScrollTop);
    }
    if (ui.pushReview) {
      const p = ui.pushReview.preview;
      const branch = message.payload.branches.find((candidate) => candidate.name === p.branch && !candidate.remote);
      const upstream = message.payload.branches.find((candidate) => candidate.name === p.upstream);
      // A refreshed review reads the push destination, which may differ from
      // the cached fetch ref. The host revalidates that destination on confirm.
      if (!branch || branch.oid && branch.oid !== p.head ||
          !ui.pushReview.refreshed && upstream?.oid && upstream.oid !== p.upstreamOid ||
          branch.upstream && branch.upstream !== p.upstream) {
        respondPushReview('cancel');
        toast('Branch changed. Reopen Push to review the latest commits.', 'error');
      }
    }
    if (previousRoot === nextRoot && previousBranch !== message.payload.branch) {
      clearRecentCommitPreview(true);
      requestAnimationFrame(() => {
        if (ui.snapshot?.root !== nextRoot || ui.snapshot?.branch !== message.payload.branch) return;
        const title = app.querySelector(surface === 'history' ? '.log-current-branch .checkout-branch-label' : '.commit-header-branch .checkout-branch-label');
        playMotion(title, [{ opacity: .45, transform: 'translateY(2px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: motionTiming.result, easing: motionTiming.easing });
      });
    }
    else if (ui.recentSelectedHash && !recentCommits(message.payload).some((commit) => commit.hash === ui.recentSelectedHash)) clearRecentCommitPreview();
    // An ordinary repository snapshot cannot acknowledge a filtered page.
    if (!historySearchActive()) {
      if (ui.historyPageBaseline === undefined || message.payload.commits.length > ui.historyPageBaseline || !message.payload.commitsHasMore) {
        ui.graphLoadingMore = false;
        ui.historyPageBaseline = undefined;
      }
      if (!message.payload.commitsHasMore || message.payload.commits.length > (previousCommitCount || 0)) ui.historyPageError = undefined;
    }
    ui.historyRefLoading = false;
    if (surface === 'history' && previousRoot !== nextRoot && typeof message.payload.historyRef === 'string') {
      const ref = ui.graphBranchFilter;
      if (ref && ![...ui.snapshot.branches, ...(ui.snapshot.tags || [])].some(item => item.name === ref)) ui.graphBranchFilter = '';
      if (ui.graphBranchFilter !== message.payload.historyRef) {
        ui.historyRefLoading = true;
        post('setHistoryRef', { branch: ui.graphBranchFilter });
      }
    }
    if (surface === 'history' && historySearchActive()) {
      const key = historySearchKey();
      if (ui.historySearchRequest?.key !== key) {
        requestHistorySearch(ui.historySearch?.scopeKey !== historySearchScopeKey(), 0);
      }
    }
    if (ui.selectedCommitHash && !message.payload.commits.some((commit) => commit.hash === ui.selectedCommitHash) &&
        !ui.historySearch?.commits.some((commit) => commit.hash === ui.selectedCommitHash)) {
      clearTimeout(commitDetailTimer);
      ui.selectedCommitHash = undefined;
      ui.selectedCommitHashes.clear();
      ui.commitSelectionAnchor = undefined;
      ui.focusedCommitHash = undefined;
      ui.commitDetails = undefined;
      ui.commitDetailsError = undefined;
      ui.commitDetailsLoading = false;
    }
    reconcileHistorySelection();
    const valid = new Set(message.payload.changes.map((change) => change.path));
    ui.selected = new Set([...ui.selected].filter((path) => valid.has(path)));
    if (!valid.has(ui.focusedPath)) ui.focusedPath = message.payload.changes[0]?.path;
    persist();
    render();
    if (previousRoot !== nextRoot) restoreGraphScroll(ui.graphScrollTop);
    else if (!ui.graphLoadingMore) highlightHistoryAppend(previousPage);
    if (ui.pendingRevealHash && message.payload.commits.some((commit) => commit.hash === ui.pendingRevealHash)) {
      const hash = ui.pendingRevealHash;
      ui.pendingRevealHash = undefined;
      selectCommit(hash, { focus: true });
    } else if (ui.pendingRevealHash && !historySearchActive() && !message.payload.commitsHasMore) {
      ui.pendingRevealHash = undefined;
      toast('Commit is not in the available history.', 'error');
    }
    if (ui.pendingRevealHash && !historySearchActive()) requestOlderHistoryForHash();
    const pendingReview = ui.pendingWorktreeReviewOpen;
    ui.pendingWorktreeReviewOpen = undefined;
    if (pendingReview?.root === nextRoot) openWorktreeReview(nextRoot, pendingReview.entryId, pendingReview.entryVersion);
  }
  if (message.type === 'empty' || message.type === 'repositoryLoading') {
    clearWorktreeRequest();
    persist();
    closeWorktreeReview(false);
    if (message.type === 'empty') ui.pendingWorktreeReviewOpen = undefined;
    ui.pushReview = undefined;
    ui.pushReviewOrigin = undefined;
    ui.pushPreparing = undefined;
    clearPushCommitPreview(true);
    clearRecentCommitPreview(true);
    ui.snapshot = undefined;
    ui.repositoryLoading = message.type === 'repositoryLoading';
    ui.repositoryUnavailable = message.reason === 'no-repository';
    ui.emptyMessage = ui.repositoryLoading ? undefined : message.message;
    ui.canInitializeRepository = ui.repositoryUnavailable && message.canInitialize === true;
    ui.emptyWorkspaceName = typeof message.workspaceName === 'string' ? message.workspaceName : undefined;
    resetHistorySearch();
    lastSnapshot = '';
    render();
  }
  if (message.type === 'operationFailure') {
    if (message.root !== ui.snapshot?.root || message.id < (ui.failureVersions.get(message.root) || 0)) return;
    if (message.failure && message.id <= (ui.failureVersions.get(`dismissed:${message.root}`) || 0)) return;
    ui.failureVersions.set(message.root, message.id);
    if (!message.failure) ui.failureVersions.set(`dismissed:${message.root}`, message.id);
    else ui.failureVersions.delete(`dismissed:${message.root}`);
    const oldCard = app.querySelector('.operation-failure');
    const previousFocus = document.activeElement;
    const restoreFocus = !message.failure && document.hasFocus() && oldCard?.contains(previousFocus);
    ui.failure = message.failure || undefined;
    if (message.failure) render();
    else closeFailureMotion();
    if (restoreFocus) requestAnimationFrame(() => {
      if (!document.hasFocus() || ui.snapshot?.root !== message.root || ui.failure ||
          ui.failureVersions.get(message.root) !== message.id) return;
      if (document.activeElement !== document.body && document.activeElement !== previousFocus && !oldCard.contains(document.activeElement)) return;
      app.querySelector(surface === 'history' ? '.log-branch-row.current' : '[data-action="branches"]')?.focus({ preventScroll: true });
    });
  }
  if (message.type === 'openSavedStash' && message.root === ui.snapshot?.root) requestWorkflow('stashDetails', { hash: message.hash });
  if (message.type === 'operation') {
    if (surface === 'changes') recordCommitPushOutcome(message);
    if (message.root && message.root !== ui.snapshot?.root) return;
    if (message.id && message.id < ui.operationId) return;
    if (message.id) ui.operationId = message.id;
    const loadingToasts = [...document.querySelectorAll('.toast.loading')];
    if (surface === 'changes' && ui.snapshot) reconcileCommitPushOutcomes(ui.snapshot);
    const inContext = !message.context || message.context.branch === ui.snapshot?.branch;
    const clearsCommit = message.phase === 'success' && message.clearsCommit && inContext &&
      (!message.context || ui.snapshot.headOid === message.context.head || ui.snapshot.headOid === message.commitOid);
    const wasBusy = ui.busy;
    ui.busy = message.phase === 'loading';
    ui.operationKind = message.phase === 'loading' ? message.kind : undefined;
    updateCheckoutFeedback(message);
    if (message.phase === 'loading') ui.pullMenuOpen = false;
    if (clearsCommit) { ui.commitMessage = ''; ui.selected.clear(); persist(); }
    const stashWorkflow = ui.workflow;
    if (message.kind === 'stash' && stashWorkflow?.stashAction && (!message.feedbackSurface || message.feedbackSurface === surface)) {
      if (message.phase === 'loading') {
        stashWorkflow.stashOperationId = message.id;
        stashWorkflow.stashError = undefined;
      } else if (stashWorkflow.stashOperationId === message.id) {
        if (message.phase === 'success') {
          if (stashWorkflow.stashAction === 'save') ui.stashMessage = '';
          requestWorkflow('stashes');
        } else stashWorkflow.stashError = message.message;
      }
    }
    render();
    // A fetch can finish while the reader is resting at the end of the list.
    if (surface === 'history' && wasBusy && !ui.busy) {
      const list = app.querySelector('[data-graph-list]');
      if (list) prefetchHistory(list);
    }
    loadingToasts.forEach((item) => dismissToast(item));
    if (inContext && message.phase !== 'error' && !(message.phase === 'loading' && ['checkout', 'branch'].includes(message.kind)) && (!message.feedbackSurface || message.feedbackSurface === surface)) {
      toast(message.message, message.phase === 'unverified' ? 'error' : message.phase);
    }
    if (clearsCommit) {
      const textarea = app.querySelector('#commit-message');
      if (textarea) textarea.value = '';
    }
  }
  if (message.type === 'syncStatus') {
    ui.syncPhase = message.phase;
    ui.lastFetchedAt = message.lastFetchedAt;
    ui.syncError = message.error;
    render();
  }
  if (message.type === 'recentCommitDetails' || message.type === 'recentCommitDetailsError') {
    const hash = message.payload?.hash || message.hash;
    if (message.root !== ui.snapshot?.root || message.requestId !== ui.recentRequestId || hash !== ui.recentSelectedHash) return;
    ui.recentDetailsLoading = false;
    ui.recentDetailsError = message.type === 'recentCommitDetailsError' ? message.message || 'Unable to load changed files.' : undefined;
    ui.recentDetails = message.type === 'recentCommitDetails' ? message.payload : undefined;
    if (ui.recentDetails) ui.recentDetailsCache.set(hash, ui.recentDetails);
    render();
    requestAnimationFrame(() => revealRecentCommit(hash));
  }
  if (message.type === 'commitDetails') {
    if (message.payload?.hash !== ui.selectedCommitHash) return;
    ui.commitDetails = message.payload;
    ui.commitDetailsError = undefined;
    ui.commitDetailsLoading = false;
    render();
  }
  if (message.type === 'commitDetailsError') {
    if (message.hash !== ui.selectedCommitHash) return;
    ui.commitDetails = undefined;
    ui.commitDetailsLoading = false;
    ui.commitDetailsError = message.message || 'Unable to load commit details.';
    render();
  }
  if (message.type === 'notice') toast(message.message, message.phase || 'error');
});

// Render a single visual copy outside the scrolling/virtualized rows. The
// untouched subject text in the row remains its accessible name content.
const commitSubjectSelector = '[data-commit-subject]';
const commitSubjectRowSelector = '[data-commit], [data-worktree-review-commit]';
const commitSubjectPreview = document.createElement('div');
commitSubjectPreview.className = 'commit-subject-preview';
commitSubjectPreview.setAttribute('aria-hidden', 'true');
commitSubjectPreview.hidden = true;
app.after(commitSubjectPreview);
let hoveredCommitSubject, focusedCommitSubject, shownCommitSubject;
let dismissedHoverSubject, dismissedFocusSubject;

function updateCommitSubjectPreview() {
  const subject = hoveredCommitSubject === dismissedHoverSubject ? undefined : hoveredCommitSubject;
  const anchor = subject || (focusedCommitSubject === dismissedFocusSubject ? undefined : focusedCommitSubject);
  const row = anchor?.closest(commitSubjectRowSelector);
  const scrollport = row?.closest('.graph-list, .worktree-review-detail');
  const bounds = anchor?.getBoundingClientRect();
  const clip = scrollport?.getBoundingClientRect();
  if (!anchor?.isConnected || row?.closest('[inert]') || ui.commitContextMenu || ui.branchContextMenu ||
      (!anchor.dataset.fullSubject && anchor.scrollWidth <= anchor.clientWidth) || !bounds?.height || bounds.bottom <= Math.max(0, clip?.top ?? 0) ||
      bounds.top >= Math.min(window.innerHeight, clip?.bottom ?? window.innerHeight)) {
    shownCommitSubject = undefined;
    commitSubjectPreview.hidden = true;
    return;
  }
  shownCommitSubject = anchor;
  commitSubjectPreview.textContent = anchor.dataset.fullSubject || anchor.textContent;
  commitSubjectPreview.hidden = false;
  const { offsetWidth: width, offsetHeight: height } = commitSubjectPreview;
  const { top, bottom } = row.getBoundingClientRect();
  const margin = 8;
  const preferBelow = bottom + height + margin <= window.innerHeight || window.innerHeight - bottom >= top;
  commitSubjectPreview.style.left = `${clamp(bounds.left, margin, Math.max(margin, window.innerWidth - width - margin))}px`;
  commitSubjectPreview.style.top = `${clamp(preferBelow ? bottom : top - height, margin, Math.max(margin, window.innerHeight - height - margin))}px`;
}

function setHoveredCommitSubject(subject) {
  if (subject === hoveredCommitSubject) return;
  hoveredCommitSubject = subject;
  dismissedHoverSubject = undefined;
  updateCommitSubjectPreview();
}

document.addEventListener('pointermove', event => {
  if (event.pointerType === 'touch' || event.buttons) return;
  const subject = event.target.closest?.(commitSubjectSelector);
  if (shownCommitSubject && shownCommitSubject === hoveredCommitSubject && subject !== hoveredCommitSubject) {
    // Keep the preview open when moving from its row onto it, but don't turn
    // it into a hit target that steals clicks/focus from the panel beneath.
    const { left, right, top, bottom } = commitSubjectPreview.getBoundingClientRect();
    if (event.target.closest?.(commitSubjectRowSelector) === hoveredCommitSubject.closest(commitSubjectRowSelector) ||
        event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom) return;
  }
  setHoveredCommitSubject(subject);
});
document.addEventListener('pointerout', event => {
  if (!event.relatedTarget) setHoveredCommitSubject(undefined);
});
document.addEventListener('focusin', event => {
  const row = event.target.closest?.(commitSubjectRowSelector);
  if (!row?.matches(':focus-visible')) return;
  hoveredCommitSubject = undefined;
  dismissedHoverSubject = undefined;
  focusedCommitSubject = row.querySelector(commitSubjectSelector);
  dismissedFocusSubject = undefined;
  updateCommitSubjectPreview();
});
document.addEventListener('focusout', event => {
  if (!focusedCommitSubject || event.target !== focusedCommitSubject.closest(commitSubjectRowSelector)) return;
  focusedCommitSubject = undefined;
  dismissedFocusSubject = undefined;
  updateCommitSubjectPreview();
});
window.addEventListener('scroll', () => {
  hoveredCommitSubject = undefined;
  dismissedHoverSubject = undefined;
  if (shownCommitSubject || focusedCommitSubject) updateCommitSubjectPreview();
}, true);

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (ui.historyActionsOpen) {
    event.preventDefault();
    closeHistoryActions(true);
    return;
  }
  if (shownCommitSubject) {
    event.preventDefault();
    dismissedHoverSubject = hoveredCommitSubject;
    dismissedFocusSubject = focusedCommitSubject;
    updateCommitSubjectPreview();
    return;
  }
  if (ui.worktreeReview) { event.preventDefault(); closeWorktreeReview(); return; }
  if (ui.workflow) { event.preventDefault(); closeWorkflow(); return; }
  if (ui.pushReview) {
    event.preventDefault();
    respondPushReview('cancel');
    return;
  }
  if (activeLogResize) {
    event.preventDefault();
    finishLogResize(false);
    return;
  }
  if (activeLogDetailResize) {
    event.preventDefault();
    finishLogDetailResize(false);
    return;
  }
  if (activeCommitDetailResize) {
    event.preventDefault();
    finishCommitDetailResize(false);
    return;
  }
  if (activeCommitPanelResize) {
    event.preventDefault();
    finishCommitPanelResize(false);
    return;
  }
  if (activeCommitZoneResize) {
    event.preventDefault();
    finishCommitZoneResize(false);
    return;
  }
  if (ui.branchContextMenu) {
    event.preventDefault();
    const { ref, fromPopup } = ui.branchContextMenu;
    ui.branchContextMenu = undefined;
    render();
    requestAnimationFrame(() => {
      const selector = fromPopup ? '[data-checkout]' : '[data-log-branch]';
      [...app.querySelectorAll(selector)].find((row) => (row.dataset.branchRef || row.dataset.checkout) === ref)?.focus();
    });
    return;
  }
  if (ui.commitContextMenu) {
    event.preventDefault();
    const hash = ui.commitContextMenu.hash;
    ui.commitContextMenu = undefined;
    render();
    [...app.querySelectorAll('[data-commit]')].find((row) => row.dataset.commit === hash)?.focus({ preventScroll: true });
    return;
  }
  if (ui.fileContextMenu) {
    event.preventDefault();
    const { path, returnFocus } = ui.fileContextMenu;
    ui.fileContextMenu = undefined;
    render();
    requestAnimationFrame(() => {
      const row = [...app.querySelectorAll('[data-file-row]')].find((item) => item.dataset.path === path);
      row?.querySelector(returnFocus === 'menu' ? '[data-file-menu]' : '[data-diff]')?.focus();
    });
    return;
  }
  if (ui.pullMenuOpen) {
    event.preventDefault();
    ui.pullMenuOpen = false;
    render();
    app.querySelector('[data-action="pull-menu"]')?.focus();
    return;
  }
  if (ui.commitReviewOpen) {
    event.preventDefault();
    handleAction('close-commit-review');
    return;
  }
  if (ui.toolbarMenuOpen) {
    event.preventDefault();
    ui.toolbarMenuOpen = false;
    render();
    app.querySelector('[data-action="toolbar-more"]')?.focus();
    return;
  }
  if (ui.listMenuId) {
    event.preventDefault();
    const id = ui.listMenuId;
    ui.listMenuId = undefined;
    render();
    requestAnimationFrame(() => [...app.querySelectorAll('[data-list-menu]')].find((button) => button.dataset.listMenu === id)?.focus());
    return;
  }
  if (ui.selectedCommitHash && !ui.branchOpen) {
    event.preventDefault();
    clearTimeout(commitDetailTimer);
    ui.selectedCommitHash = undefined;
    ui.selectedCommitHashes.clear();
    ui.commitSelectionAnchor = undefined;
    ui.focusedCommitHash = undefined;
    ui.commitDetails = undefined;
    ui.commitDetailsError = undefined;
    ui.commitDetailsLoading = false;
    persist();
    render();
    return;
  }
  if (!ui.branchOpen) return;
  event.preventDefault();
  ui.branchOpen = false;
  ui.branchQuery = '';
  render();
  app.querySelector('[data-action="branches"]')?.focus();
});

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' || !ui.pushReview && !ui.workflow) return;
  const buttons = [...app.querySelectorAll(`${ui.workflow ? '.workflow-dialog' : '.push-review-dialog'} :is(button, input):not(:disabled):not([tabindex="-1"])`)];
  if (!buttons.length) return;
  const first = buttons[0], last = buttons.at(-1);
  if (event.shiftKey && document.activeElement === first || !event.shiftKey && document.activeElement === last || !buttons.includes(document.activeElement)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
});

function closeContextMenusOutside(target) {
  const element = target instanceof Element ? target : target?.parentElement;
  let closed = false;
  if (ui.branchContextMenu && !element?.closest('[data-branch-context]')) {
    ui.branchContextMenu = undefined;
    closed = true;
  }
  if (ui.commitContextMenu && !element?.closest('[data-commit-context]')) {
    ui.commitContextMenu = undefined;
    closed = true;
  }
  if (ui.fileContextMenu && !element?.closest('[data-file-context]')) {
    ui.fileContextMenu = undefined;
    closed = true;
  }
  if (closed) render();
  return closed;
}

document.addEventListener('pointerdown', (event) => {
  if (ui.historyActionsOpen && !event.target.closest?.('.history-actions-overflow')) closeHistoryActions();
  if (ui.historyFiltersOpen && !event.target.closest?.('.history-filter-disclosure')) closeHistoryFilters();
  closeContextMenusOutside(event.target);
}, true);

document.addEventListener('click', (event) => {
  if (closeContextMenusOutside(event.target)) return;
  if (ui.toolbarMenuOpen && !event.target.closest('.commit-toolbar-more')) {
    ui.toolbarMenuOpen = false;
    render();
    return;
  }
  if (ui.pullMenuOpen && !event.target.closest('.sync-action-wrap')) {
    ui.pullMenuOpen = false;
    render();
    return;
  }
  if (!ui.listMenuId || event.target.closest('.list-menu, .list-more')) return;
  ui.listMenuId = undefined;
  render();
});

setInterval(() => {
  if (ui.snapshot && ui.lastFetchedAt && ui.syncPhase !== 'fetching') render();
}, 60000);

window.addEventListener('resize', () => {
  positionContextMenu();
  positionPullMenu();
  positionHistoryActions();
  positionHistoryFilters();
  updateCommitMessageBudget();
  if (hoveredCommitSubject || focusedCommitSubject) updateCommitSubjectPreview();
});
window.addEventListener('beforeunload', persist);

post('ready', { root: persisted.activeRoot, historyRef: surface === 'history' ? ui.graphBranchFilter : undefined });
render();
