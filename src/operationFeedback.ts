import { CheckoutError, GitCommandError, WorktreeCreationError, WorktreeRemovalError } from './git/checkout';

import type { OccupiedWorktree, RemainingChange } from './git/checkout';
import { SyncError } from './git/syncRecovery';

export type RecoveryAction = 'openWorktree' | 'reviewWorktree' | 'stashes' | 'changes' | 'details' | 'copy' | 'refresh' | 'retryFetch' | 'setUpstream' | 'viewBranch' | 'retryCheckout';
export interface OperationFailure {
  id: number;
  root: string;
  kind: string;
  title: string;
  details: string;
  actions: RecoveryAction[];
  worktreePath?: string;
  stashHash?: string;
  actualBranch?: string;
  targetBranch?: string;
  upstream?: string;
  explanation?: string;
  occupiedWorktree?: OccupiedWorktree;
  checkoutBlockers?: { count: number; preview: string[] };
  retryCheckout?: { branch: string; remote: boolean };
  stashRemainder?: { count: number; preview: RemainingChange[] };
  sync?: { code: SyncError['code']; phase: SyncError['phase']; fetched: boolean; ahead?: number; behind?: number };
}

export function redactGitDetail(text: string): string {
  return text.replace(/(https?:\/\/)[^\s/@]+(?::[^\s/@]*)?@/gi, '$1[redacted]@')
    .replace(/([?&](?:access_token|token|password|key)=)[^\s&#]+/gi, '$1[redacted]');
}

function gitDetails(command: GitCommandError): string {
  return `git ${command.args.join(' ')}\nExit: ${command.exitCode ?? 'unknown'}\n${command.stderr}\n${command.stdout}`;
}

function syncGuidance(error: SyncError): { explanation: string; actions: RecoveryAction[] } {
  const worktree = error.occupiedWorktree;
  switch (error.code) {
    case 'no-upstream': return error.branch === 'Detached HEAD'
      ? { explanation: 'Create or switch to a local branch before pulling.', actions: [] }
      : { explanation: 'Choose the remote branch this local branch should track.', actions: ['setUpstream'] };
    case 'upstream-deleted': return { explanation: 'The previously configured upstream was not found. Verify the branch on the remote, then choose a new upstream if needed.', actions: ['setUpstream'] };
    case 'authentication': return { explanation: 'Check the credentials or permissions for this remote, then fetch again.', actions: ['retryFetch'] };
    case 'network': return { explanation: 'Check your connection, VPN, or the remote address, then fetch again.', actions: ['retryFetch'] };
    case 'dirty-worktree': return { explanation: 'Review or save your local changes before trying again. Kivo did not automatically stash them.', actions: ['changes'] };
    case 'conflict': return { explanation: 'Open Changes to inspect conflicts and use the active operation’s Continue or Abort controls if available. Do not pull again while it is active.', actions: ['changes'] };
    case 'operation-in-progress': return { explanation: 'Finish or abort the active Git operation before updating this worktree.', actions: ['changes'] };
    case 'diverged': return { explanation: 'The local branch was not fast-forwarded. Review the branch history, then choose Merge or Rebase explicitly if appropriate.', actions: ['viewBranch'] };
    case 'checked-out-in-other-worktree': return { explanation: worktree?.status === 'live' || error.worktreePath
      ? 'Open the worktree that owns this branch to pull there, or review its changes here without switching branches.'
      : 'The branch is still registered to this worktree, but its directory is unavailable. Check its location and refresh; Kivo does not remove the registration.', actions: [] };
    default: return { explanation: error.phase === 'fetch' ? 'Check the Git log for the failing remote operation.' : 'Check the current branch and Git log before trying again.', actions: error.phase === 'fetch' ? ['retryFetch'] : [] };
  }
}

export function operationFailure(error: unknown, context: { id: number; root: string; kind: string }): OperationFailure {
  const sync = error instanceof SyncError ? error : undefined;
  const issue = error instanceof CheckoutError ? error : undefined;
  const creation = error instanceof WorktreeCreationError ? error : undefined;
  const removal = error instanceof WorktreeRemovalError ? error : undefined;
  const command = error instanceof GitCommandError ? error : undefined;
  const message = error instanceof Error ? error.message : String(error);
  const removalState = removal?.actual;
  const remainder = issue?.code === 'stash-incomplete' ? issue.remainingChanges : undefined;
  const safePath = (path: string) => {
    const clean = redactGitDetail(path).replace(/[\u0000-\u001f\u007f]/g, char => JSON.stringify(char).slice(1, -1));
    return clean.length > 240 ? `${clean.slice(0, 239)}…` : clean;
  };
  const safeRemainder = (limit: number) => remainder?.slice(0, limit).map(change => ({ ...change, path: safePath(change.path) })) ?? [];
  let details = issue?.details || message;
  if (remainder) {
    const files = safeRemainder(20);
    details = [details,
      ...(issue?.targetBranch ? [`Switch to ${issue.targetBranch} was not attempted.`] : []),
      ...(issue?.actualBranch ? [`Current checkout: ${issue.actualBranch}`] : []),
      `Remaining paths: ${remainder.length} (Git index and working-tree status)`,
      ...files.map(change => `${change.indexStatus}${change.workingTreeStatus} ${change.path}`),
      ...(remainder.length > files.length ? [`… plus ${remainder.length - files.length} more; open Changes for the working tree.`] : [])
    ].join('\n');
  } else if (creation) {
    details = [creation.message,
      ...(creation.created ? [`Registered path: ${creation.created.path}`, `Actual checkout: ${creation.created.branch || 'detached or unavailable'}`] : []),
      ...(creation.actualBranch ? [`Local branch: ${creation.actualBranch.name} (${creation.actualBranch.oid})`] : []),
      ...(creation.pathExists !== undefined ? [`Destination present: ${creation.pathExists ? 'yes' : 'no'}`] : []),
      ...(creation.details !== creation.message ? [creation.details] : [])
    ].join('\n');
  } else if (removal) {
    details = [removal.message,
      ...(removalState ? [`Registration: ${removalState.worktree?.path ?? 'none'}`, `Directory present: ${removalState.pathExists ? 'yes' : 'no'}`] : []),
      ...(removal.details !== removal.message ? [removal.details] : [])
    ].join('\n');
  } else if (sync) {
    details = [sync.message, `Phase: ${sync.phase}`, `Branch: ${sync.branch}`, ...(sync.upstream ? [`Upstream: ${sync.upstream}`] : []),
      `Fetch completed: ${sync.fetched ? 'yes' : 'not confirmed'}`, ...(sync.gitError ? [gitDetails(sync.gitError)] : [])].join('\n');
  } else if (command) {
    details = gitDetails(command);
  }
  const inspectedTree = creation?.pathExists !== false && creation?.created ? creation.created
    : removalState?.pathExists ? removalState.worktree : undefined;
  const occupiedWorktree = issue?.occupiedWorktree || sync?.occupiedWorktree;
  const worktreePath = occupiedWorktree?.path || issue?.worktreePath || sync?.worktreePath ||
    (inspectedTree && !inspectedTree.bare && inspectedTree.prunable === undefined ? inspectedTree.path : undefined);
  const targetBranch = issue?.targetBranch || sync?.branch;
  const guidance = sync ? syncGuidance(sync) : remainder ? {
    explanation: issue?.targetBranch
      ? 'Branch switch stopped before checkout. Open Changes to inspect what remains before retrying.'
      : 'The saved stash is kept. Open Changes to inspect what remains in the working tree.',
    actions: ['changes'] as RecoveryAction[]
  } : occupiedWorktree ? {
    explanation: occupiedWorktree.status === 'live'
      ? 'The current window stays on its branch. Open the other worktree to continue, or review its changes here.'
      : 'Git still has this worktree registered, but Kivo cannot open it. Check whether the directory was moved or disconnected, then refresh. Kivo will not remove it.',
    actions: [] as RecoveryAction[]
  } : issue?.code === 'changes-blocked' ? {
    explanation: 'Review or save the blocking files before retrying. An ignored file may not appear in Changes; back it up safely before switching.',
    actions: [] as RecoveryAction[]
  } : issue?.code === 'operation-in-progress' ? {
    explanation: 'Open Changes to finish or abort the active Git operation, then try the switch again.',
    actions: [] as RecoveryAction[]
  } : undefined;
  const actions: RecoveryAction[] = [];
  if (worktreePath && (!occupiedWorktree || occupiedWorktree.status === 'live')) actions.push('openWorktree');
  if (worktreePath && targetBranch && (!occupiedWorktree || occupiedWorktree.status === 'live' || occupiedWorktree.status === 'prunable')) actions.push('reviewWorktree');
  if (guidance) actions.push(...guidance.actions);
  if (issue?.stashHash) actions.push('stashes');
  if (issue?.code === 'changes-blocked' || issue?.code === 'operation-in-progress') actions.push('changes');
  if (issue?.retryCheckout) actions.push('retryCheckout');
  actions.push('details', 'copy', 'refresh');
  return { ...context, title: redactGitDetail(issue ? message : (message.split('\n')[0] || '')).slice(0, 320), details: redactGitDetail(details), actions,
    ...(worktreePath ? { worktreePath } : {}),
    ...(occupiedWorktree ? { occupiedWorktree } : {}),
    ...(targetBranch ? { targetBranch } : {}),
    ...(sync?.upstream ? { upstream: sync.upstream } : {}),
    ...(guidance ? { explanation: guidance.explanation } : {}),
    ...(sync ? { sync: { code: sync.code, phase: sync.phase, fetched: sync.fetched, ahead: sync.ahead, behind: sync.behind } } : {}),
    ...(remainder ? { stashRemainder: { count: remainder.length, preview: safeRemainder(3) } } : {}),
    ...(issue?.blockingPaths?.length ? { checkoutBlockers: { count: issue.blockingPaths.length, preview: issue.blockingPaths.slice(0, 3).map(safePath) } } : {}),
    ...(issue?.retryCheckout ? { retryCheckout: issue.retryCheckout } : {}),
    ...(issue?.stashHash ? { stashHash: issue.stashHash } : {}),
    ...(issue?.actualBranch ? { actualBranch: issue.actualBranch } : {}) };
}
