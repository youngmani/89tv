// Changes to one name in an emote set. 7TV can report a failure for a change it did make (see mayHaveApplied), so after
// an unclear failure these look at what the set holds, rather than assume nothing happened.

import type { Api } from "./services";
import {
  type EmoteSummary,
  type SetEmote,
  type SetEmoteFlags,
  isConflictError,
  isNotInSetError,
  mayHaveApplied,
} from "./seventv";
import { sleep } from "./util";

export interface TargetSet {
  api: Pick<Api, "addEmoteToSet" | "removeEmoteFromSet" | "fetchSetEntry">;
  token: string;
  id: string;
}

export interface NewEntry {
  alias: string;
  emote: EmoteSummary;
  flags: SetEmoteFlags;
}

/** The name holds an emote that neither we nor the user put there: someone else changed it meanwhile. */
type ChangedElsewhere = { kind: "changed"; now: SetEmote; error: unknown };
/** The change failed, and the set couldn't be read to see whether it was made anyway. */
type Unknown = { kind: "unknown"; error: unknown };

export type AddResult =
  | { kind: "done"; entry: SetEmote }
  /** The name is still empty. */
  | { kind: "failed"; error: unknown }
  | ChangedElsewhere
  | Unknown;

export type RemoveResult =
  | { kind: "done" }
  /** The emote is still there. */
  | { kind: "failed"; error: unknown }
  | ChangedElsewhere
  | Unknown;

export type SwapResult =
  | { kind: "done"; entry: SetEmote }
  /** The old emote was never removed. */
  | { kind: "failed"; error: unknown }
  /** The new emote couldn't be added, so the old one was put back. */
  | { kind: "restored"; entry: SetEmote; error: unknown }
  /** Neither the new emote nor the old one could be added: the name is empty. */
  | { kind: "empty"; error: unknown }
  | ChangedElsewhere
  | Unknown;

/** Waits before each look at the set: time for a change still being made to land, and for a brief outage to pass. */
const LOOK_DELAYS_MS = [1000, 3000];

/**
 * What the set holds under `alias` after a change to it failed with `error` (null for nothing), or undefined if that
 * can't be told. 7TV's reads can lag behind its writes, so if the change doesn't seem to have been made (`unchanged`),
 * that has to still be so at the last look, and is never believed if the error says otherwise.
 */
async function look(
  set: TargetSet,
  alias: string,
  error: unknown,
  unchanged: (now: SetEmote | null) => boolean,
): Promise<SetEmote | null | undefined> {
  let last: SetEmote | null | undefined;
  for (const delay of LOOK_DELAYS_MS) {
    await sleep(delay);
    try {
      last = await set.api.fetchSetEntry(set.id, alias, set.token);
      if (!unchanged(last)) return last;
    } catch {
      last = undefined;
    }
  }
  const contradicted = last ? isNotInSetError(error) : isConflictError(error);
  return contradicted ? undefined : last;
}

/** Adds an emote under a name that's empty. `gone` is what was just removed from it, if anything. */
export async function addEntry(
  set: TargetSet,
  next: NewEntry,
  gone?: SetEmote,
): Promise<AddResult> {
  const { alias, emote, flags } = next;
  const entry: SetEmote = { id: emote.id, alias, flags, emote };
  try {
    // An alias is only sent when it differs from the emote's own name.
    const customAlias = alias !== emote.defaultName ? alias : undefined;
    await set.api.addEmoteToSet(set.token, set.id, emote.id, customAlias, flags);
    return { kind: "done", entry };
  } catch (error) {
    if (!mayHaveApplied(error)) return { kind: "failed", error };
    const now = await look(set, alias, error, (e) => !e || e.id === gone?.id);
    if (now === undefined) return { kind: "unknown", error };
    if (now === null) return { kind: "failed", error };
    return now.id === emote.id ? { kind: "done", entry: now } : { kind: "changed", now, error };
  }
}

export async function removeEntry(set: TargetSet, old: SetEmote): Promise<RemoveResult> {
  try {
    await set.api.removeEmoteFromSet(set.token, set.id, old.id, old.alias);
    return { kind: "done" };
  } catch (error) {
    if (!mayHaveApplied(error)) return { kind: "failed", error };
    const now = await look(set, old.alias, error, (e) => e?.id === old.id);
    if (now === undefined) return { kind: "unknown", error };
    if (now === null) return { kind: "done" };
    return now.id === old.id ? { kind: "failed", error } : { kind: "changed", now, error };
  }
}

/**
 * Replaces an entry with another emote under the same name. 7TV can't do this in one step, so the old one is removed
 * first, and put back if the new one can't be added. The caller must have a record of `old` stored before calling this,
 * and keep it if the result is "empty" or "unknown": the set may then hold nothing under the name. `onRemoved` is called
 * halfway, once the old one is out.
 */
export async function swapEntry(
  set: TargetSet,
  old: SetEmote,
  next: Omit<NewEntry, "alias">,
  onRemoved?: () => void,
): Promise<SwapResult> {
  const { alias } = old;
  const removed = await removeEntry(set, old);
  if (removed.kind !== "done") return removed;
  onRemoved?.();

  const added = await addEntry(set, { ...next, alias }, old);
  if (added.kind === "done") return added;
  // Seeing the old emote isn't someone else's change: 7TV's reads can lag behind its writes.
  if (added.kind === "changed" && added.now.id !== old.id) return added;

  // Worth trying even if it's unknown whether the new emote went in: 7TV refuses to add over an emote that's there.
  const { error } = added;
  const restored = await addEntry(set, { alias, emote: old.emote, flags: old.flags }, old);
  switch (restored.kind) {
    case "done":
      return { kind: "restored", entry: restored.entry, error };
    case "failed":
      return { kind: added.kind === "unknown" ? "unknown" : "empty", error };
    case "changed":
      // The new emote went in after all.
      return restored.now.id === next.emote.id ? { kind: "done", entry: restored.now } : restored;
    case "unknown":
      return { kind: "unknown", error };
  }
}
