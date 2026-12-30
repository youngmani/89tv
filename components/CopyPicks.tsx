"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Heading, RadioButton, RadioField, RadioGroup } from "react-aria-components";
import { SetPicker } from "@/components/SetPicker";
import { UserSets } from "@/components/UserSets";
import { Spinner } from "@/components/Spinner";
import { ErrorText } from "@/components/ui";
import { type Choice, type CopyPlan, picksBetween, planCopy } from "@/lib/mapping";
import { useServices } from "@/lib/services";
import { countRequests } from "@/lib/requests";
import { type EmoteSetInfo, type SetEmote, friendlyError } from "@/lib/seventv";
import { listOf, plural } from "@/lib/util";

type Side = "base" | "seasonal";
type Step =
  | { kind: "sets" }
  | { kind: "conflicts"; plan: CopyPlan }
  | { kind: "done"; plan: CopyPlan; copied: number; kept: number };

/** How many of the conflicting names are spelled out. */
const NAMES_SHOWN = 5;

/**
 * The contents of the "Copy seasonal picks" modal: choose a pair of existing sets, then (only if some copied picks clash with
 * what's already there) which ones win, then what was copied. Nothing changes until `onCopy`, so closing the modal
 * before the last step cancels.
 */
export function CopyPicks({
  token,
  userId,
  sets,
  source,
  target,
  rows,
  choices,
  targetEntries,
  onCopy,
  onClose,
}: {
  token: string;
  userId: string;
  /** The user's editable sets. The current target is left out of the lists. */
  sets: EmoteSetInfo[];
  source: EmoteSetInfo;
  target: EmoteSetInfo;
  /** The base emotes of the current mapping. */
  rows: SetEmote[];
  choices: Record<string, Choice>;
  targetEntries: Record<string, SetEmote>;
  onCopy: (choices: Record<string, Choice>) => void;
  onClose: () => void;
}) {
  const { api } = useServices();
  const [ids, setIds] = useState<Record<Side, string | null>>({ base: null, seasonal: null });
  const [linkErrors, setLinkErrors] = useState<Partial<Record<Side, string>>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [step, setStep] = useState<Step>({ kind: "sets" });
  const [conflictsWinner, setConflictsWinner] = useState<"current" | "copied">("current");

  // Closing the modal while the sets load must not copy anything afterwards.
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  /** Sets of users looked up in the modal, latest first. They're listed above the user's own. */
  const [foundSets, setFoundSets] = useState<EmoteSetInfo[]>([]);
  const foundIds = new Set(foundSets.map((s) => s.id));
  const otherSets = [...foundSets, ...sets.filter((s) => !foundIds.has(s.id))].filter(
    (s) => s.id !== target.id,
  );
  const addSets = (added: EmoteSetInfo[]) => {
    const addedIds = new Set(added.map((s) => s.id));
    setFoundSets((prev) => [...added, ...prev.filter((s) => !addedIds.has(s.id))]);
  };
  const pick = (side: Side) => (id: string | null) => {
    // A load in progress is for the old choice.
    request.current?.abort();
    setLoading(false);
    setIds((prev) => ({ ...prev, [side]: id }));
    setLinkErrors((prev) => ({ ...prev, [side]: undefined }));
    setError(null);
  };
  const linkError = (side: Side) =>
    ids[side] === target.id
      ? "This is the set you're editing. Choose a different one."
      : linkErrors[side];
  const sameSet = !!ids.base && ids.base === ids.seasonal;
  const ready =
    !!ids.base && !!ids.seasonal && !sameSet && !linkError("base") && !linkError("seasonal");

  const finish = (plan: CopyPlan, overwrite: boolean) => {
    const copied = { ...plan.additions, ...(overwrite && plan.conflicts) };
    onCopy(copied);
    setStep({
      kind: "done",
      plan,
      copied: Object.keys(copied).length,
      kept: overwrite ? 0 : Object.keys(plan.conflicts).length,
    });
  };

  const load = async () => {
    const { base: baseId, seasonal: seasonalId } = ids;
    if (!baseId || !seasonalId || loading) return;
    const controller = new AbortController();
    request.current = controller;
    const requests = countRequests((p) => {
      if (!controller.signal.aborted) setProgress(p);
    });
    setLoading(true);
    setError(null);
    try {
      const [base, seasonal] = await Promise.all([
        requests.track(api.fetchSetInfo(baseId, token)),
        requests.track(api.fetchSetInfo(seasonalId, token)),
      ]);
      if (controller.signal.aborted) return;
      if (!base || !seasonal) {
        const missing = (["base", "seasonal"] as const).filter(
          (side) => !(side === "base" ? base : seasonal),
        );
        const listed = missing.filter((side) => otherSets.some((s) => s.id === ids[side]));
        setLinkErrors(
          Object.fromEntries(
            missing
              .filter((side) => !listed.includes(side))
              .map((side) => [side, "No emote set found at that link."]),
          ),
        );
        if (listed.length)
          setError(
            `The ${listOf(listed)} ${listed.length > 1 ? "sets no longer exist" : "set no longer exists"}.`,
          );
        return;
      }
      const emotes = Promise.all([
        api.fetchSetEmotes(baseId, token, undefined, requests.pages()),
        api.fetchSetEmotes(seasonalId, token, undefined, requests.pages()),
      ]);
      requests.allAdded();
      const [baseEmotes, seasonalEmotes] = await emotes;
      if (controller.signal.aborted) return;

      const picks = picksBetween(baseEmotes, seasonalEmotes);
      if (!picks.size) {
        setError(
          `${seasonal.name} has no seasonal versions of the emotes in ${base.name}. Check that you chose the right pair.`,
        );
        return;
      }
      const plan = planCopy(picks, rows, choices, targetEntries, target.ownerId);
      if (Object.keys(plan.conflicts).length) setStep({ kind: "conflicts", plan });
      else finish(plan, false);
    } catch (e) {
      if (!controller.signal.aborted) setError(friendlyError(e));
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  if (step.kind === "done") {
    const { plan, copied, kept } = step;
    const noneInCommon = !copied && !kept && !plan.unchanged && !plan.unavailable;
    return (
      <>
        <Heading slot="title">
          {copied
            ? `Copied ${plural(copied, "seasonal emote")}`
            : noneInCommon
              ? "Nothing to copy"
              : "No picks copied"}
        </Heading>
        <div className="dialog-body">
          {noneInCommon && <p>None of the emotes with a seasonal version are in {source.name}.</p>}
          {(kept > 0 || plan.unchanged > 0 || plan.unavailable > 0) && (
            <ul>
              {kept > 0 && <li>Kept {kept} of your picks</li>}
              {plan.unchanged > 0 && (
                <li>{plural(plan.unchanged, "emote")} already had the same seasonal version</li>
              )}
              {plan.unavailable > 0 && (
                <li>
                  {plural(plan.unavailable, "emote")} couldn&apos;t be copied (deleted from 7TV, or
                  private)
                </li>
              )}
            </ul>
          )}
          {copied > 0 && <p>Changes have not been saved. Review the changes, then save.</p>}
        </div>
        <div className="dialog-actions">
          <Button className="btn primary" onPress={onClose} autoFocus>
            Done
          </Button>
        </div>
      </>
    );
  }

  const conflictPlan = step.kind === "conflicts" ? step.plan : null;
  return (
    <>
      <Heading slot="title">
        {conflictPlan ? "Keep existing picks?" : "Copy seasonal picks"}
      </Heading>
      {conflictPlan && (
        <ConflictStep
          plan={conflictPlan}
          value={conflictsWinner}
          onChange={setConflictsWinner}
          onBack={() => setStep({ kind: "sets" })}
          onContinue={() => finish(conflictPlan, conflictsWinner === "copied")}
        />
      )}
      {/* Only hidden during the next step, so going back finds pasted links as they were. */}
      <div hidden={!!conflictPlan}>
        <div className="dialog-body">
          <p>
            Reuse the seasonal picks from last year&apos;s or another channel&apos;s emote sets.
          </p>
          <p className="small">
            You&apos;ll get the seasonal version of every emote you have in common.
          </p>
        </div>
        <div className="copy-sets">
          <UserSets token={token} onSets={addSets} />
          <SetPicker
            label="Base set to copy from"
            description="The everyday emotes"
            userId={userId}
            sets={otherSets}
            value={ids.base}
            onChange={pick("base")}
            allowCustom
            linkError={linkError("base")}
          />
          <SetPicker
            label="Seasonal set to copy from"
            description="The seasonal versions of those emotes"
            userId={userId}
            sets={otherSets}
            value={ids.seasonal}
            onChange={pick("seasonal")}
            allowCustom
            disabledId={ids.base}
            linkError={linkError("seasonal")}
          />
          {sameSet && (
            <span className="error small">The base and seasonal sets must be different.</span>
          )}
          {error && (
            <span className="error small" role="alert">
              <ErrorText message={error} />
            </span>
          )}
        </div>
        <div className="dialog-actions">
          <Button className="btn" onPress={onClose}>
            Cancel
          </Button>
          <Button
            className="btn primary"
            isDisabled={!ready}
            isPending={loading}
            onPress={() => void load()}
          >
            {({ isPending }) => (
              <>
                {isPending && <Spinner label="Loading the sets" size="sm" progress={progress} />}
                Copy picks
              </>
            )}
          </Button>
        </div>
      </div>
    </>
  );
}

function ConflictStep({
  plan,
  value,
  onChange,
  onBack,
  onContinue,
}: {
  plan: CopyPlan;
  value: "current" | "copied";
  onChange: (value: "current" | "copied") => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const names = Object.keys(plan.conflicts);
  const additions = Object.keys(plan.additions).length;
  const extra = names.length - NAMES_SHOWN;
  const shown = extra > 0 ? [...names.slice(0, NAMES_SHOWN), `${extra} more`] : names;
  return (
    <>
      <div className="dialog-body">
        <p>
          You already chose something different for {plural(names.length, "emote")}:{" "}
          <span className="copy-names">{listOf(shown)}</span>.
        </p>
      </div>
      <RadioGroup
        className="choice-list"
        value={value}
        onChange={(v) => onChange(v as "current" | "copied")}
        aria-label="Handle conflicts"
      >
        <RadioField value="current">
          <RadioButton className="choice">
            <b>Keep my picks</b>
            <span className="muted small">
              {additions
                ? additions === 1
                  ? "Only 1 other emote will be copied."
                  : `Only the other ${additions} emotes will be copied.`
                : "Nothing will be copied."}
            </span>
          </RadioButton>
        </RadioField>
        <RadioField value="copied">
          <RadioButton className="choice">
            <b>Overwrite my picks</b>
            <span className="muted small">
              {additions
                ? `All ${additions + names.length} emotes will be copied.`
                : `${plural(names.length, "emote")} will be replaced.`}
            </span>
          </RadioButton>
        </RadioField>
      </RadioGroup>
      <div className="dialog-actions">
        <Button className="btn" onPress={onBack}>
          Back
        </Button>
        <Button className="btn primary" onPress={onContinue} autoFocus>
          Continue
        </Button>
      </div>
    </>
  );
}
