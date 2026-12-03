export interface SaveAttempt<T> { value: T; revision: number; requestId: string }
export interface SaveResult<T, Receipt> { value: T; revision: number; receipt: Receipt }
export interface AutosaveState { busy: boolean; failed: boolean; hasWork: boolean }

/** One memory-only queue per dated entry. Retries never guess whether a write committed. */
export class AutosaveQueue<T extends object, Receipt> {
  private base: { value: T; revision: number };
  private patch: Partial<T> | null = null;
  private failedAttempt: SaveAttempt<T> | null = null;
  private running = false;
  private paused: boolean;
  private disposed = false;
  private deferredResult: { result: SaveResult<T, Receipt>; attempt: SaveAttempt<T> } | null = null;
  private deferredError: { error: unknown } | null = null;

  constructor(base: { value: T; revision: number }, private options: {
    send: (attempt: SaveAttempt<T>) => Promise<SaveResult<T, Receipt>>;
    onSaved?: (result: SaveResult<T, Receipt>, attempt: SaveAttempt<T>) => void;
    onError?: (error: unknown) => void;
    onState?: (state: AutosaveState) => void;
    paused?: boolean;
  }) { this.base = base; this.paused = options.paused ?? false; }

  get state(): AutosaveState {
    return { busy: this.running, failed: !!this.failedAttempt, hasWork: this.running || !!this.failedAttempt || !!this.patch };
  }
  configure(options: Partial<typeof this.options>) { this.options = { ...this.options, ...options }; }
  private emit() { if (!this.disposed) this.options.onState?.(this.state); }
  enqueue(patch: Partial<T>) {
    if (this.disposed || !Object.keys(patch).length) return;
    this.patch = { ...this.patch, ...patch }; this.emit();
    queueMicrotask(() => { void this.run(); });
  }
  setPaused(paused: boolean) {
    this.paused = paused;
    if (!paused) queueMicrotask(() => { void this.run(); });
  }
  retry() {
    if (!this.disposed && !this.running && this.failedAttempt) void this.run(true);
  }
  reset(base: { value: T; revision: number }) {
    if (this.running) return;
    this.base = base; this.patch = null; this.failedAttempt = null; this.emit();
    this.deferredResult = null; this.deferredError = null;
  }
  dispose() { this.disposed = true; this.patch = null; }
  activate() {
    this.disposed = false;
    const completion = this.deferredResult, failure = this.deferredError;
    this.deferredResult = null; this.deferredError = null;
    // React may retain a hidden page's state while its effects are stopped.
    if (completion) this.options.onSaved?.(completion.result, completion.attempt);
    if (failure) this.options.onError?.(failure.error);
    this.emit();
  }

  private async run(retry = false): Promise<void> {
    if (this.disposed || this.paused || this.running || this.failedAttempt && !retry || !this.failedAttempt && !this.patch) return;
    const attempt = this.failedAttempt ?? { value: { ...this.base.value, ...this.patch }, revision: this.base.revision, requestId: crypto.randomUUID() };
    if (!this.failedAttempt) this.patch = null;
    this.running = true; this.failedAttempt = null; this.emit();
    try {
      const result = await this.options.send(attempt);
      this.base = { value: result.value, revision: result.revision };
      if (!this.disposed) this.options.onSaved?.(result, attempt);
      else this.deferredResult = { result, attempt };
    } catch (error) {
      this.failedAttempt = attempt;
      if (!this.disposed) this.options.onError?.(error);
      else this.deferredError = { error };
    } finally {
      this.running = false; this.emit();
      if (!this.failedAttempt) queueMicrotask(() => { void this.run(); });
    }
  }
}
