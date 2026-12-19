/**
 * The two independent VS Code surfaces that make up the Git workflow.
 *
 * Changes deliberately lives in the Activity Bar; History deliberately lives
 * in the bottom Panel. Keeping the routing here (rather than in the webview)
 * makes the placement a testable product contract.
 */
export const KivoViewTypes = {
  changes: 'ideaGit.changes',
  history: 'ideaGit.history'
} as const;

export type KivoSurface = keyof typeof KivoViewTypes;

export function surfaceForViewType(viewType: string): KivoSurface | undefined {
  return (Object.entries(KivoViewTypes) as Array<[KivoSurface, string]>)
    .find(([, candidate]) => candidate === viewType)?.[0];
}

const sharedMessages = new Set([
  'ready', 'historyAction',
  'operationRecovery', 'openWorktree', 'switchWorktree', 'chooseWorktree', 'worktreeReviewOpen',
  'workflowRequest', 'closeWorkflow', 'openWorkflowDiff',
  'stashCreate', 'stashApply', 'stashDrop',
  'openConflict', 'resolveConflict', 'continueOperation', 'abortOperation', 'skipOperation',
  'refresh',
  'openFolder', 'cloneRepository', 'initializeRepository',
  'fetch',
  'pull',
  'push',
  'respondPushReview',
  'pushCommitDetails', 'pushReviewPage',
  'openPushCommitDiff',
  'checkout',
  'createBranch',
  'chooseRepository'
]);

const messagesBySurface: Record<KivoSurface, ReadonlySet<string>> = {
  changes: new Set([
    'openDiff',
    'openStagedDiff',
    'openUnstagedDiff',
    'openFile',
    'trackFile',
    'copyPath',
    'moveFileToChangelist',
    'moveSelectedFilesToChangelist',
    'rollbackFiles',
    'inspectFile', 'showFileHistory',
    'showBranchHistory',
    'revealInExplorer',
    'captureCommitReview',
    'commit',
    'commitAndPush',
    'reuseCommitMessage',
    'configureGitIdentity',
    'configureUpstream',
    'showLog',
    'showRecentCommit',
    'recentCommitDetails',
    'openRecentCommitDiff',
    'openSettings',
    'createChangelist',
    'renameChangelist',
    'deleteChangelist',
    'setActiveChangelist',
    'moveFiles'
  ]),
  history: new Set([
    'worktreeReviewList', 'worktreeReviewDetails', 'worktreeReviewCommit', 'worktreeReviewDiff', 'worktreeReviewMark', 'worktreeReviewClose',
    'worktreeReviewPage', 'worktreeReviewDelivery', 'worktreeReviewDeliveryDiff',
    'createWorktree',
    'cherryPick',
    'searchHistory',
    'loadMoreCommits',
    'setHistoryRef',
    'commitDetails',
    'openCommitDiff',
    'cancelHistoryDiff',
    'showChanges',
    'mergeBranch',
    'updateBranch',
    'pushBranch',
    'renameBranch',
    'deleteBranch',
    'copyBranchName',
    'createTag',
    'checkoutRevision',
    'copyCommitHash',
    'copyCommitSubject'
  ])
};

/** Prevents a hidden/incorrect webview surface from issuing foreign actions. */
export function isMessageAllowedOnSurface(surface: KivoSurface, type: string): boolean {
  return sharedMessages.has(type) || messagesBySurface[surface].has(type);
}
