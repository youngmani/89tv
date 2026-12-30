import { type Slot, savedEntry } from "./storage";

export interface Login {
  token: string;
  /** The user's name, only for sizing its placeholder on the next visit. Missing until 7TV has accepted the token. */
  username?: string;
}

// The inline <head> script in app/layout.tsx reads both of these keys too.
const KEY = "89tv:login";
/** Where the token was saved before entries had versions. */
const OLD_KEY = "89tv:token";

const entry = savedEntry<string>(KEY)
  // Only the token was saved, as a plain string.
  .upgrade((token): Login => ({ token }))
  .parse(({ token, username }) => {
    if (typeof token !== "string" || !token) return null;
    return {
      token,
      username: typeof username === "string" ? username : undefined,
    };
  });

/**
 * Moves a token saved under the old key to the new one, as version 0 of the login. It replaces any login there: moving
 * it removes the old key, so one that's back is newer, from a tab still running the old version.
 */
function moveOldToken() {
  try {
    const old = window.localStorage.getItem(OLD_KEY);
    if (old === null) return;
    window.localStorage.setItem(KEY, old);
    window.localStorage.removeItem(OLD_KEY);
  } catch {
    /* ignore */
  }
}

export const savedLogin: Slot<Login> = {
  get: () => {
    moveOldToken();
    return entry.get();
  },
  set: (login) => {
    moveOldToken();
    entry.set(login);
  },
};
