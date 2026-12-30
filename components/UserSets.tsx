"use client";

import { useRef, useState } from "react";
import { Button, Form, Input, Label, TextField } from "react-aria-components";
import { Image } from "@/components/Image";
import { Spinner } from "@/components/Spinner";
import { ErrorText } from "@/components/ui";
import { countRequests } from "@/lib/requests";
import { useServices } from "@/lib/services";
import {
  type EmoteSetInfo,
  type UserSearchResult,
  friendlyError,
  parseUserId,
  platformName,
} from "@/lib/seventv";
import { plural } from "@/lib/util";

/**
 * Finds a 7TV user and hands their emote sets to `onSets`. A profile link or user ID goes straight to that user.
 * Names aren't unique on 7TV (they come from the linked Twitch, Kick… accounts): if exactly one user has the name, their
 * sets load right away (with a way to see the other matches); otherwise the matches are listed to choose from, with the
 * accounts that tell them apart.
 */
export function UserSets({
  token,
  onSets,
}: {
  token: string;
  onSets: (sets: EmoteSetInfo[]) => void;
}) {
  const { api } = useServices();
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<UserSearchResult[]>([]);
  /** Whether the matches are on screen, or only offered because one was an exact match. */
  const [listOpen, setListOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  /** What's loading: the search, or the sets of the user with this ID. */
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (what: string, load: () => Promise<void>) => {
    if (busy) return;
    setBusy(what);
    setStatus(null);
    setError(null);
    try {
      await load();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(null);
    }
  };

  const loadSets = async (userId: string) => {
    const found = await api.fetchUserSets(userId, token);
    setListOpen(false);
    if (!found) return setError("No channel found.");
    if (!found.sets.length) return setStatus(`${found.name} has no emote sets.`);
    onSets(found.sets);
    setStatus(`Loaded ${plural(found.sets.length, "set")} from ${found.name}.`);
  };

  const submit = () => {
    const text = query.trim();
    if (!text) return;
    void run("search", async () => {
      const requests = countRequests(setProgress);
      const id = parseUserId(text);
      if (id) {
        setUsers([]);
        return loadSets(id);
      }
      const found = await requests.track(api.searchUsers(text, token));
      setUsers(found);
      list.current?.scrollTo({ top: 0 });
      const exact = found.filter((u) => u.exact);
      if (exact.length === 1) {
        const sets = requests.track(loadSets(exact[0].id));
        requests.allAdded();
        return sets;
      }
      setListOpen(found.length > 0);
      if (!found.length) setStatus("No channels found.");
    });
  };

  return (
    <div className="field-group">
      <Form
        className="user-search"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <TextField
          className="field"
          value={query}
          onChange={(text) => {
            setQuery(text);
            list.current?.scrollTo({ top: 0 });
          }}
        >
          <Label>Copy from another channel</Label>
          <div className="search-row">
            <Input
              className="react-aria-Input grow"
              placeholder="Channel name or 7TV profile link"
            />
            <Button type="submit" className="btn" isDisabled={!query.trim() || !!busy}>
              {busy === "search" && <Spinner label="Searching" size="sm" progress={progress} />}
              Find sets
            </Button>
          </div>
        </TextField>
      </Form>
      {listOpen && <span className="small">Select a channel</span>}
      {listOpen && (
        <ul className="user-results" aria-label="Matching channels" ref={list}>
          {users.map((u) => (
            <li key={u.id}>
              <Button
                className="user-result"
                isDisabled={!!busy}
                onPress={() => void run(u.id, () => loadSets(u.id))}
              >
                <Avatar url={u.mainConnection?.platformAvatarUrl ?? null} />
                <span className="user-names">
                  <b>{u.mainConnection?.platformDisplayName ?? u.id}</b>
                  <span className="muted small">
                    {u.connections
                      .map((c) => `${platformName(c.platform)}: ${c.platformUsername}`)
                      .join(" · ")}
                  </span>
                </span>
                {busy === u.id && <Spinner label="Loading sets" size="sm" />}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="small" aria-live="polite">
        {error ? (
          <span className="error">
            <ErrorText message={error} />
          </span>
        ) : (
          status && <span className="muted">{status}</span>
        )}
        {status && !listOpen && !busy && users.length > 1 && (
          <>
            {" "}
            <Button className="link-button" onPress={() => setListOpen(true)}>
              Choose a different channel
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** A user's picture, or a plain circle if they have none or it's gone (platforms' picture links can expire). */
function Avatar({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? (
    <Image src={url} alt="" onError={() => setFailed(true)} />
  ) : (
    <span className="no-avatar" aria-hidden />
  );
}
