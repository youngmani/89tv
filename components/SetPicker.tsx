"use client";

import { useState } from "react";
import { FieldError, Input, Label, TextField } from "react-aria-components";
import { SelectField, type SelectSection } from "@/components/ui";
import { type EmoteSetInfo, parseSetId } from "@/lib/seventv";
import { plural } from "@/lib/util";

const CUSTOM = "__custom__";

/** Groups sets by the channel that owns them, in the order given. `userId`'s own are titled "Your sets". */
function sectionsByOwner(
  sets: EmoteSetInfo[],
  userId: string | undefined,
  showCapacity: boolean,
  disabledId: string | null | undefined,
) {
  const sections = new Map<string, SelectSection>();
  for (const s of sets) {
    const mine = !!userId && s.ownerId === userId;
    const owner = s.owner?.mainConnection?.platformDisplayName;
    const key = `owner:${s.ownerId}`;
    const section = sections.get(key) ?? {
      id: key,
      title: mine ? "Your sets" : (owner ?? "Other sets"),
      items: [],
    };
    sections.set(key, section);
    const count = s.emotes.totalCount;
    const used = showCapacity && s.capacity ? `${count}/${s.capacity}` : null;
    section.items.push({
      id: s.id,
      label: s.name,
      detail: used ?? plural(count, "emote"),
      valueLabel: `${s.name}${owner && !mine ? ` · ${owner}` : ""}${used ? ` (${used})` : ""}`,
      isDisabled: s.id === disabledId,
    });
  }
  return [...sections.values()];
}

/**
 * Picks one of the user's editable sets, or (when allowCustom) any set by ID / 7tv URL.
 * `value` is the chosen set ID.
 */
export function SetPicker({
  label,
  description,
  sets,
  value,
  onChange,
  allowCustom,
  disabledId,
  linkError,
  userId,
  showCapacity = false,
}: {
  label: string;
  description?: string;
  sets: EmoteSetInfo[];
  value: string | null;
  onChange: (id: string | null) => void;
  allowCustom?: boolean;
  disabledId?: string | null;
  /** A problem found when the pasted link was checked with 7TV (only happens on submit). */
  linkError?: string | null;
  /** The logged-in user, to tell their own sets from other channels'. */
  userId?: string;
  /** Show how full each set is, rather than just how many emotes it has. */
  showCapacity?: boolean;
}) {
  const [customChosen, setCustomChosen] = useState(false);
  const [text, setText] = useState<string | null>(null);
  // `sets` may still be loading when a saved value is restored, so only treat an unknown ID as custom once
  // the list is in.
  const inList = !!value && sets.some((s) => s.id === value);
  const custom = !!allowCustom && (customChosen || (!!value && sets.length > 0 && !inList));

  // The link field's own checks are local (no request): "required" and "looks like a set link". They only
  // show once the field has been visited and left, so nothing is flagged while someone is still typing.
  const [touched, setTouched] = useState(false);
  const raw = text ?? value ?? "";
  const localError = !raw.trim()
    ? "Paste a link to an emote set."
    : parseSetId(raw)
      ? null
      : "Invalid emote set link.";
  const error = (touched ? localError : null) ?? linkError ?? null;

  const sections = sectionsByOwner(sets, userId, showCapacity, disabledId);
  if (allowCustom)
    sections.push({
      id: "custom",
      items: [{ id: CUSTOM, label: "Any other set (paste a link)…" }],
    });

  return (
    <div className="field-group">
      <SelectField
        label={label}
        description={description}
        sections={sections}
        placeholder="Choose a set…"
        value={custom ? CUSTOM : inList ? value : null}
        onChange={(id) => {
          if (id === CUSTOM) {
            setCustomChosen(true);
            onChange(parseSetId(text ?? ""));
          } else {
            setCustomChosen(false);
            onChange(id);
          }
        }}
      />
      {custom && (
        <TextField
          className="field"
          value={raw}
          onChange={(v) => {
            setText(v);
            onChange(parseSetId(v));
          }}
          onBlur={() => setTouched(true)}
          isInvalid={!!error}
          validationBehavior="aria"
          // Focus it when the user picks "Any other set", not when a saved choice is restored.
          autoFocus={customChosen}
        >
          <Label className="visually-hidden">Emote set link or ID</Label>
          <Input placeholder="https://7tv.app/emote-sets/01H…" />
          <FieldError className="field-error">{error}</FieldError>
        </TextField>
      )}
    </div>
  );
}
