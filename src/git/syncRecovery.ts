import type { GitCommandError, OccupiedWorktree } from './checkout';
import type { PullStrategy } from './types';

export type SyncStrategy = PullStrategy;
export type SyncOperation = 'pull' | 'update';
export type SyncPhase = 'preflight' | 'fetch' | 'integration';
export type SyncErrorCode = 'no-upstream' | 'upstream-deleted' | 'authentication' | 'network' | 'dirty-worktree'
  | 'conflict' | 'operation-in-progress' | 'diverged' | 'checked-out-in-other-worktree' | 'unknown';

interface SyncContext {
  operation: SyncOperation;
  phase: SyncPhase;
  branch: string;
  strategy: SyncStrategy;
  /** The upstream fetch completed, not necessarily that its tracking ref changed. */
  fetched: boolean;
  remote?: string;
  upstream?: string;
  occupiedWorktree?: OccupiedWorktree;
  ahead?: number;
  behind?: number;
}

export class SyncError extends Error {
  readonly operation: SyncOperation;
  readonly phase: SyncPhase;
  readonly branch: string;
  readonly strategy: SyncStrategy;
  readonly fetched: boolean;
  readonly remote?: string;
  readonly upstream?: string;
  readonly occupiedWorktree?: OccupiedWorktree;
  readonly worktreePath?: string;
  readonly ahead?: number;
  readonly behind?: number;

  constructor(readonly code: SyncErrorCode, message: string, context: SyncContext, readonly gitError?: GitCommandError) {
    super(message, gitError && { cause: gitError });
    this.name = 'SyncError';
    this.operation = context.operation;
    this.phase = context.phase;
    this.branch = context.branch;
    this.strategy = context.strategy;
    this.fetched = context.fetched;
    this.remote = context.remote;
    this.upstream = context.upstream;
    this.occupiedWorktree = context.occupiedWorktree;
    this.worktreePath = context.occupiedWorktree?.status === 'live' ? context.occupiedWorktree.path : undefined;
    this.ahead = context.ahead;
    this.behind = context.behind;
  }
}

/** These are fallbacks for transport failures that Git reports through stderr, not exit status. */
export function fetchErrorCode(error: GitCommandError, sourceRef: string): SyncErrorCode {
  const output = `${error.stderr}\n${error.stdout}`;
  if (output.split(/\r?\n/).includes(`fatal: couldn't find remote ref ${sourceRef}`)) return 'upstream-deleted';
  if (/authentication failed|authentication required|authorization failed|could not read (?:username|password)|permission denied \([^\r\n)]*\)|requested URL returned error:\s*(?:401|403)\b/i.test(output)) return 'authentication';
  if (/could not (?:resolve (?:host|hostname|proxy)|connect)|failed to connect|connection (?:refused|timed out|reset|closed)|network is unreachable|no route to host|operation timed out|requested URL returned error:\s*(?:408|429|5\d\d)\b|SSL (?:certificate|connection) problem|TLS (?:connection|handshake)/i.test(output)) return 'network';
  return 'unknown';
}

export function isDirtyIntegrationError(error: GitCommandError): boolean {
  return /(?:local changes|untracked working tree files)[^\r\n]*would be overwritten|entry .+ (?:not uptodate|would be overwritten by merge)\. cannot merge|cannot rebase: (?:you have unstaged changes|your index contains uncommitted changes)|please commit your changes or stash them before you merge/i.test(error.stderr);
}
