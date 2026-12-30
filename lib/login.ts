import { load, save } from "./storage";

export interface Login {
  token: string;
  /** The user's name, only for sizing its placeholder on the next visit. Missing until 7TV has accepted the token. */
  username?: string;
}

// The inline <head> script in app/layout.tsx reads both of these too.
const LOGIN_KEY = "89tv:login";
/** Where the token was saved, as a plain string, before entries had versions. */
const OLD_TOKEN_KEY = "89tv:token";

const LOGIN_VERSION = 1;

export function saveLogin(login: Login | null) {
  save(OLD_TOKEN_KEY, null);
  save(LOGIN_KEY, login && { ...login, version: LOGIN_VERSION });
}

export function loadLogin(): Login | null {
  // Moving the old token removes it, so if there's one here, it's newer than any saved login: it's from a tab still
  // running the old version.
  const oldToken = load<unknown>(OLD_TOKEN_KEY, null);
  if (typeof oldToken === "string" && oldToken) {
    const login = { token: oldToken };
    saveLogin(login);
    return login;
  }
  const saved = load<Partial<Login> | null>(LOGIN_KEY, null);
  if (typeof saved?.token !== "string" || !saved.token) return null;
  const { token, username } = saved;
  return { token, username: typeof username === "string" ? username : undefined };
}
