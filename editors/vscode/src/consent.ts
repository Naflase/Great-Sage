export type Choice = "oui" | "non";

// Structural equivalent of VS Code's Thenable, keeping this module host-independent.
type Thenable<T> = PromiseLike<T>;

export interface Memento {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void>;
}

const CONSENT = "grandSage.consent";
const PAUSE = "grandSage.pause";
const DEPENDENCIES = "grandSage.dependances";

export class Consent {
  constructor(private readonly store: Memento) {}

  choice(folder: string): Choice | undefined {
    return this.store.get<Record<string, Choice>>(CONSENT)?.[folder];
  }

  async set(folder: string, c: Choice): Promise<void> {
    await this.store.update(CONSENT, { ...this.store.get<Record<string, Choice>>(CONSENT), [folder]: c });
  }

  paused(): boolean {
    return this.store.get<boolean>(PAUSE) === true;
  }

  async setPaused(p: boolean): Promise<void> {
    await this.store.update(PAUSE, p);
  }

  deps(folder: string): boolean {
    return this.store.get<Record<string, boolean>>(DEPENDENCIES)?.[folder] === true;
  }

  async setDeps(folder: string, on: boolean): Promise<void> {
    await this.store.update(DEPENDENCIES, {
      ...this.store.get<Record<string, boolean>>(DEPENDENCIES), [folder]: on,
    });
  }
}
