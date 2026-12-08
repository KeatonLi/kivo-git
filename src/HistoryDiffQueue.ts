export interface HistoryDiffRequest {
  root: string;
  hash: string;
  path: string;
  preview: boolean;
}

/** Coalesce transient browsing, but keep an explicit pin for the current commit. */
export class HistoryDiffQueue {
  private scope?: { root: string; hash: string };
  private generation = 0;
  private version = 0;
  private opening: Promise<void> = Promise.resolve();

  constructor(private readonly previewDelay = 140) {}

  clear(): void {
    this.scope = undefined;
    this.generation++;
  }

  async request<T>(
    request: HistoryDiffRequest,
    prepare: () => Promise<T | undefined>,
    open: (value: T) => Promise<void>
  ): Promise<void> {
    if (this.scope?.root !== request.root || this.scope?.hash !== request.hash) {
      this.clear();
      this.scope = { root: request.root, hash: request.hash };
    }
    const generation = this.generation, version = ++this.version;
    const current = () => generation === this.generation && (!request.preview || version === this.version);
    try {
      if (request.preview) await new Promise(resolve => setTimeout(resolve, this.previewDelay));
      if (!current()) return;
      const value = await prepare();
      if (!current() || value === undefined) return;
      // An editor command already sent to VS Code cannot be canceled. Execute
      // the still-current winner after it settles, never before it.
      const command = this.opening.then(async () => {
        if (current()) await open(value);
      });
      this.opening = command.catch(() => {});
      await command;
    } catch (error) {
      if (current()) throw error;
    }
  }
}
