"use client";

import { useLayoutEffect, useRef } from "react";
import { ProgressBar } from "react-aria-components";

/** How much of the ring is filled while it spins. */
const SPIN_LENGTH = 0.25;
/** The least that's filled when showing progress, so that 0% looks like a start and not like an empty circle. */
const MIN_LENGTH = 0.04;
/** How much longer the last turn takes than at full speed, to leave time to brake. */
const BRAKING = 1.25;
/** How long the filled part takes to change size, once it isn't turning anymore. */
const RESIZE_S = 0.4;

/** One end of the filled part on its way to a stop. Positions are in turns, clockwise, with 0 at the top. */
interface Move {
  from: number;
  to: number;
  /** Its speed at the start, in turns per second, so it carries on from what it was doing. */
  speed: number;
  /** In ms, on the clock animation frames use. */
  startedAt: number;
  /** In seconds. */
  duration: number;
}

/** Where an end is at a given time, and how fast it's going: a smooth curve from its first position and speed. */
function at({ from, to, speed, startedAt, duration }: Move, now: number) {
  const seconds = (now - startedAt) / 1000;
  if (seconds >= duration) return { position: to, speed: 0 };
  const t = Math.max(0, seconds / duration);
  return {
    position: from + (to - from) * t * t * (3 - 2 * t) + speed * duration * t * (1 - t) ** 2,
    speed: ((6 * (to - from)) / duration) * t * (1 - t) + speed * (1 - t) * (1 - 3 * t),
  };
}

/** The filled part's two ends. */
interface Arc {
  /** Finishes the turn it's in, and stays at the top. */
  start: Move;
  /** Goes to the current progress. */
  end: Move;
}

/**
 * Sends the filled part's end to `progress`, starting from the arc as it is, or from a ring that has spun `turned`
 * (0 to 1) of the way around since its start was at the top. While the start is still finishing its turn, both arrive
 * together, so the filled part turns and changes size in one movement.
 */
function aim(
  current: Arc | { turned: number; spinSpeed: number },
  progress: number,
  now: number,
): Arc {
  let start: Move;
  let end: { position: number; speed: number };
  if ("start" in current) {
    start = current.start;
    end = at(current.end, now);
  } else {
    const { turned, spinSpeed: speed } = current;
    const from = turned && turned - 1;
    start = { from, to: 0, speed, startedAt: now, duration: (BRAKING * -from) / speed };
    end = { position: from + SPIN_LENGTH, speed };
  }
  const turning = Math.max(0, start.duration - (now - start.startedAt) / 1000);
  // Any slower than this, and it would shoot past before coming back.
  const slowest = (3 * (progress - end.position)) / end.speed;
  const resizing = slowest > 0 ? Math.min(RESIZE_S, slowest) : RESIZE_S;
  return {
    start,
    end: {
      from: end.position,
      to: progress,
      speed: end.speed,
      startedAt: now,
      duration: Math.max(turning, resizing),
    },
  };
}

/** The arc at a given time: where it starts and ends, and whether it's done moving. */
const arcAt = (arc: Arc, now: number) => ({
  start: at(arc.start, now).position,
  end: at(arc.end, now).position,
  done: [arc.start, arc.end].every((m) => now - m.startedAt >= m.duration * 1000),
});

/**
 * Turns the spinning ring (a CSS animation) into one that shows `progress`, from wherever it is in its turn. Draws
 * straight to the element: it changes every frame, which is no reason to render every frame.
 */
function useProgressArc(progress: number | null) {
  const ring = useRef<SVGSVGElement>(null);
  const arc = useRef<Arc | null>(null);

  useLayoutEffect(() => {
    const svg = ring.current;
    if (!svg) return;
    if (progress === null) {
      arc.current = null;
      svg.removeAttribute("style"); // back to spinning
      return;
    }
    const now = Number(document.timeline.currentTime ?? performance.now());
    const spin = svg.getAnimations()[0]?.effect?.getComputedTiming();
    const spinning = {
      turned: spin?.progress ?? 0,
      spinSpeed: 1000 / (Number(spin?.duration) || 800),
    };
    const next = aim(arc.current ?? spinning, Math.max(MIN_LENGTH, progress), now);
    arc.current = next;

    let frame = 0;
    const draw = (time: number) => {
      const { start, end, done } = arcAt(next, time);
      svg.style.animation = "none";
      svg.style.transform = `rotate(${start - 0.25}turn)`;
      const length = Math.max(MIN_LENGTH, end - start);
      // A full ring is drawn without dashes, so there's no seam where they meet.
      svg.style.strokeDasharray = length < 1 ? `${length} 1` : "none";
      if (!done) frame = requestAnimationFrame(draw);
    };
    draw(now);
    return () => cancelAnimationFrame(frame);
  }, [progress]);

  return ring;
}

/**
 * A ring that spins, or fills up to `progress` (0 to 1) once that's known. Announced to screen readers via `label`
 * (react-aria ProgressBar).
 */
export function Spinner({
  label,
  size = "md",
  progress = null,
  className,
}: {
  label: string;
  size?: "sm" | "md";
  progress?: number | null;
  className?: string;
}) {
  const ring = useProgressArc(progress);
  // In hundredths of a pixel: browsers measure small circles roughly, which leaves dashes up to 3% short.
  const [box, stroke] = size === "sm" ? [1400, 200] : [3400, 300];
  const circle = { cx: box / 2, cy: box / 2, r: (box - stroke) / 2, strokeWidth: stroke };
  return (
    <ProgressBar
      className={`spinner-wrap ${className ?? ""}`}
      isIndeterminate={progress === null}
      value={(progress ?? 0) * 100}
      aria-label={label}
    >
      <svg
        ref={ring}
        className={`spinner-ring${size === "sm" ? " sm" : ""}`}
        viewBox={`0 0 ${box} ${box}`}
        aria-hidden
      >
        <circle className="spinner-track" {...circle} />
        {/* pathLength: dashes are measured in turns. */}
        <circle {...circle} pathLength={1} />
      </svg>
    </ProgressBar>
  );
}
