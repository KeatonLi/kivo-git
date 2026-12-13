import path from 'node:path';
import type { GitChange } from './types';

export interface WorktreeSummary {
  path: string;
  head?: string;
  branch?: string;
  bare?: boolean;
  detached?: boolean;
  locked?: string;
  prunable?: string;
}

/** A branch registration blocks checkout even when its directory cannot be opened. */
export interface OccupiedWorktree {
  path: string;
  status: 'live' | 'prunable' | 'missing' | 'unavailable';
  /** Undefined means not locked; an empty string means locked without a reason. */
  locked?: string;
  prunable?: string;
}

export function occupiedWorktreeDetails(worktree: OccupiedWorktree): string {
  const locked = worktree.locked === undefined ? '' : `\nLocked${worktree.locked ? `: ${worktree.locked}` : '.'}`;
  const state = worktree.status === 'live' ? 'Open that worktree to work on this branch.'
    : worktree.status === 'prunable' ? `Git marks this registration prunable${worktree.prunable ? `: ${worktree.prunable}` : '.'}`
    : worktree.status === 'missing' ? 'The registered directory is missing.' : 'The registered directory could not be verified as this worktree.';
  return `Registered worktree:\n${worktree.path}${locked}\n${state}${worktree.status === 'live' ? '' : '\nReview the registration in Worktrees before trying again. No automatic cleanup was performed.'}`;
}

export interface WorktreeDirectoryIdentity {
  path: string;
  device: number;
  inode: number;
}

export interface WorktreeRepositoryIdentity {
  root: string;
  sourceRoot: string;
  sourceDevice: number;
  sourceInode: number;
  commonDir: string;
  commonDevice: number;
  commonInode: number;
  sourceGitDir: WorktreeDirectoryIdentity;
}

export interface WorktreeCreationPlan extends WorktreeRepositoryIdentity {
  mode: 'existing-branch' | 'new-branch';
  branch: string;
  path: string;
  head: string;
  parentDevice: number;
  parentInode: number;
}

/** An attempted creation may leave a registered worktree or branch even when Git fails. */
export class WorktreeCreationError extends Error {
  constructor(message: string, readonly created?: WorktreeSummary, readonly details = message,
    readonly actualBranch?: { name: string; oid: string }, readonly pathExists?: boolean) {
    super(message);
    this.name = 'WorktreeCreationError';
  }
}

export interface WorktreeRemovalPlan extends WorktreeRepositoryIdentity {
  worktree: WorktreeSummary;
  directory: WorktreeDirectoryIdentity;
  gitDir: WorktreeDirectoryIdentity;
}

export interface WorktreeRemovalResult {
  /** True only when the registration and directory are both gone. */
  removed: boolean;
  worktree?: WorktreeSummary;
  pathExists: boolean;
}

export class WorktreeRemovalError extends Error {
  constructor(message: string, readonly details = message, readonly actual?: WorktreeRemovalResult) {
    super(message);
    this.name = 'WorktreeRemovalError';
  }
}

/** Porcelain -z leaves paths and lock reasons unquoted, including newlines. */
export function parseWorktrees(output: string): WorktreeSummary[] {
  const result: WorktreeSummary[] = [];
  let current: WorktreeSummary | undefined;
  for (const field of output.split('\0')) {
    if (field.startsWith('worktree ')) {
      current = { path: field.slice(9) };
      result.push(current);
    } else if (current) {
      if (field.startsWith('HEAD ')) current.head = field.slice(5);
      else if (field.startsWith('branch refs/heads/')) current.branch = field.slice(18);
      else if (field === 'bare') current.bare = true;
      else if (field === 'detached') current.detached = true;
      else if (field === 'locked' || field.startsWith('locked ')) current.locked = field.slice(7);
      else if (field === 'prunable' || field.startsWith('prunable ')) current.prunable = field.slice(9);
    }
  }
  return result;
}

export function sameWorktreePath(left: string, right: string): boolean {
  const normalize = (value: string) => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(left) === normalize(right);
}

export class GitCommandError extends Error {
  constructor(readonly args: string[], readonly root: string, readonly exitCode: number | string | undefined,
    readonly stdout: string, readonly stderr: string, fallback: string) {
    super(stderr.trim() || stdout.trim() || fallback);
    this.name = 'GitCommandError';
  }
}

export type CheckoutIssue = 'worktree-occupied' | 'operation-in-progress' | 'branch-missing' | 'tracking-conflict'
  | 'changes-blocked' | 'stash-incomplete' | 'checkout-completed-with-error' | 'checkout-incomplete' | 'checkout-stale' | 'git-error';

export type RemainingChange = Pick<GitChange, 'path' | 'indexStatus' | 'workingTreeStatus'>;

/** Git's overwrite diagnostic emits tab-prefixed paths under a known header.
 * Do not infer paths from arbitrary stderr (e.g. a hook's message). */
export function checkoutOverwritePaths(stderr: string): string[] {
  const paths = new Set<string>();
  let reading = false;
  for (const line of stderr.split(/\r?\n/)) {
    if (/^(?:error: )?(?:Your local changes to the following files|The following untracked working tree files) would be overwritten by checkout:$/i.test(line)) {
      reading = true;
    } else if (reading && line.startsWith('\t') && line.length > 1) {
      paths.add(line.slice(1));
    } else reading = false;
  }
  return [...paths];
}

export class CheckoutError extends Error {
  /** Only set when the occupied registration has a verified checkout to open. */
  worktreePath?: string;
  occupiedWorktree?: OccupiedWorktree;
  targetBranch?: string;
  stashHash?: string;
  remainingChanges?: readonly RemainingChange[];
  blockingPaths?: readonly string[];
  retryCheckout?: { branch: string; remote: boolean };
  actualBranch?: string;
  constructor(readonly code: CheckoutIssue, message: string, readonly details = message) {
    super(message);
    this.name = 'CheckoutError';
  }
}
