// What the app keeps in localStorage. Reads and writes never throw because of the browser (private windows, blocked
// storage, SSR); they just find or keep nothing.

/** Somewhere to keep one value between visits. */
export interface Slot<T> {
  get(): T | null;
  set(value: T | null): void;
}

/** What's saved is from a newer version of the app, so it can't be read safely. */
export class NewerVersionError extends Error {
  constructor(key: string) {
    super(`"${key}" was saved by a newer version of 89TV.`);
  }
}

/** The fields of T, with nothing known about their values yet: it's what should have been saved, not what was. */
type Unchecked<T> = { [K in keyof T]?: unknown };

interface EntryBuilder<Data> {
  /**
   * Adds a version: `step` turns what the last one saved into what this one does. To change what's saved, add one of
   * these to the end, and give the step before it a copy of the old type, so that keeps describing the old data.
   */
  upgrade<Next extends object>(step: (data: Data) => Next): EntryBuilder<Next>;
  /** Finishes the entry. `check` drops whatever it doesn't recognise (null for all of it) rather than trust it. */
  parse(check: (data: Unchecked<Data>) => Data | null): Slot<Data>;
}

/**
 * A localStorage entry that knows which version of the app's data it holds. `V0` is what was saved before entries had
 * versions, and each upgrade() is one version more. Older data is upgraded and saved again when it's read. Reading newer
 * data throws a NewerVersionError and leaves it alone.
 */
export const savedEntry = <V0>(key: string): EntryBuilder<V0> => buildEntry(key, []);

// Each step takes what the one before it returns. upgrade() checks that; a list of them can't say so.
function buildEntry<Data>(key: string, steps: ((data: never) => unknown)[]): EntryBuilder<Data> {
  const currentVersion = steps.length;
  const set = (value: Data | null) => write(key, value && { ...value, version: currentVersion });
  return {
    upgrade: (step) => buildEntry(key, [...steps, step]),
    parse: (check) => {
      const get = () => {
        const { version, data } = splitVersion(read(key));
        if (version > currentVersion) throw new NewerVersionError(key);
        if (data === null) return null;
        let value: Data | null;
        try {
          const upgraded = steps
            .slice(version)
            .reduce<unknown>((d, step) => step(d as never), data);
          value = check(upgraded as Unchecked<Data>);
        } catch (e) {
          // Damaged data can trip up a step or the check. It's no use, and shouldn't stop the app from starting.
          console.error(`Couldn't read "${key}" from version ${version}:`, e);
          return null;
        }
        if (value && version < currentVersion) set(value);
        return value;
      };

      return { get, set };
    },
  };
}

function splitVersion(saved: unknown): { version: number; data: unknown } {
  if (!saved || typeof saved !== "object") return { version: 0, data: saved };
  const { version, ...data } = saved as { version?: unknown };
  return { version: typeof version === "number" ? version : 0, data };
}

function read(key: string): unknown {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
