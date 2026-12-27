"use client";

import { useId, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { StarIcon } from "@hugeicons/core-free-icons";
import { Icon as Glyph } from "@/registry/lib/icons";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { motionTokensV2 as motionTokens } from "@/lib/motion-tokens";
import styles from "./rating.module.css";

export interface RatingProps {
  label: string;
  value?: number;
  defaultValue?: number;
  /** Receives the committed value; 0 means the rating was cleared. */
  onChange?: (value: number) => void;
  max?: number;
  readOnly?: boolean;
  disabled?: boolean;
  description?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Pointer, touch, and arrow keys move in half stars. */
  allowHalf?: boolean;
  /** Choosing the current value again clears it; Backspace and Delete clear from the keyboard. */
  allowClear?: boolean;
  /** Show the word or number for the previewed value beside the stars. */
  showValue?: boolean;
  /** One word per whole star. Five whole stars default to "Poor" through "Excellent"; anything else reads "4 out of 5". */
  valueLabels?: readonly string[];
  /** Shown beside empty stars. */
  emptyLabel?: string;
  /** Submits the value with a surrounding form. */
  name?: string;
}

const defaultWords = ["Poor", "Fair", "Good", "Great", "Excellent"] as const;
function FadeText({ text, reduced }: { text: string; reduced: boolean }) {
  return <span className={styles.roll}>
    <AnimatePresence mode="popLayout" initial={false}>
      <motion.span key={text} className={styles.word} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : motionTokens.duration.instant }}>{text}</motion.span>
    </AnimatePresence>
  </span>;
}

const clip = (fraction: number) => `inset(0 ${Math.min(100, Math.max(0, (1 - fraction) * 100))}% 0 0)`;

function StarGlyph({ fill, kept, pressed, reduced }: { fill: number; kept: number; pressed: boolean; reduced: boolean }) {
  const transition = { duration: reduced ? 0 : motionTokens.duration.instant };
  return <motion.span className={styles.lift} initial={false} animate={{ scale: pressed && !reduced ? .97 : 1 }} transition={transition} aria-hidden="true">
    <span className={styles.base}><Glyph icon={StarIcon} /></span>
    <motion.span className={styles.kept} initial={false} animate={{ clipPath: clip(kept) }} transition={transition}><Glyph icon={StarIcon} /></motion.span>
    <motion.span className={styles.fill} initial={false} animate={{ clipPath: clip(fill) }} transition={transition}><Glyph icon={StarIcon} /></motion.span>
  </motion.span>;
}

type Gesture = { start: number; last: number; scrub: boolean; touch: boolean };

export function Rating({ label, value, defaultValue = 0, onChange, max = 5, readOnly = false, disabled = false, description, size = "md", className, allowHalf = false, allowClear = true, showValue = true, valueLabels, emptyLabel = "Not rated", name }: RatingProps) {
  const generatedId = useId();
  const labelId = `${generatedId}-label`;
  const descriptionId = `${generatedId}-description`;
  const reduced = useReducedMotion() ?? false;
  const step = allowHalf ? .5 : 1;
  const normalize = (next: number) => Math.max(0, Math.min(max, Math.round(next / step) * step));
  const [internalValue, setInternalValue] = useState(defaultValue);
  const [preview, setPreview] = useState<number | null>(null);
  const [pressed, setPressed] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const currentValue = normalize(value ?? internalValue);
  const displayValue = preview ?? currentValue;
  const cells = useRef<(HTMLSpanElement | null)[]>([]);
  const radios = useRef<(HTMLButtonElement | null)[]>([]);
  const group = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  // After a pointer commit the hovered preview steps aside until the pointer reaches a different value.
  const heldAt = useRef<number | null>(null);
  const suppressClickUntil = useRef(0);
  const interactive = !readOnly && !disabled;

  const words = valueLabels ?? (max === 5 && !allowHalf ? defaultWords : undefined);
  const wordFor = (next: number) => Number.isInteger(next) ? words?.[next - 1] : undefined;
  const textFor = (next: number) => next <= 0 ? emptyLabel : wordFor(next) ?? `${next} out of ${max}`;
  const spokenFor = (next: number) => [wordFor(next), `${next} of ${max} stars`].filter(Boolean).join(", ");
  const steps = Array.from({ length: Math.round(max / step) }, (_, index) => (index + 1) * step);

  const commit = (next: number, { toggle = false, announce = true } = {}) => {
    if (!interactive) return;
    let chosen = normalize(next);
    if (toggle && allowClear && chosen === currentValue) chosen = 0;
    if (!allowClear) chosen = Math.max(step, chosen);
    if (preview !== null) heldAt.current = preview;
    setPreview(null);
    if (announce) setAnnouncement(chosen === 0 ? "Rating cleared" : spokenFor(chosen));
    if (chosen === currentValue) return;
    setInternalValue(chosen);
    onChange?.(chosen);
  };

  /** Maps a pointer position to a value; dragging past the first star clears when that is allowed. */
  const valueAt = (x: number) => {
    for (let index = 0; index < max; index += 1) {
      const rect = cells.current[index]?.getBoundingClientRect();
      if (!rect) continue;
      if (index === 0 && x < rect.left - rect.width / 2) return allowClear ? 0 : step;
      if (x <= rect.right + 1 || index === max - 1) return allowHalf && x < rect.left + rect.width / 2 ? index + .5 : index + 1;
    }
    return currentValue;
  };
  const starOf = (next: number) => next > 0 ? Math.ceil(next) - 1 : null;

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!interactive || event.button !== 0) return;
    const at = valueAt(event.clientX);
    const touch = event.pointerType !== "mouse";
    gesture.current = { start: at, last: at, scrub: false, touch };
    // Touch keeps following the finger once it leaves the stars; a mouse keeps its hover path.
    if (touch) { try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is a nicety */ } setPreview(at); }
    setPressed(starOf(at));
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const at = valueAt(event.clientX);
    const active = gesture.current;
    if (active) {
      if (at !== active.last) { active.last = at; active.scrub = true; }
      setPressed(starOf(at));
      if (active.touch || active.scrub) setPreview(at);
      return;
    }
    if (event.pointerType !== "mouse") return;
    if (heldAt.current === at) return;
    heldAt.current = null;
    setPreview(at);
  };
  const endGesture = (event: PointerEvent<HTMLDivElement>, cancelled = false) => {
    const active = gesture.current;
    gesture.current = null;
    setPressed(null);
    if (!active) return;
    if (!cancelled && (active.touch || active.scrub)) {
      const at = valueAt(event.clientX);
      // The browser may still send a click for this press; the pointer already made the choice.
      suppressClickUntil.current = event.timeStamp + 500;
      commit(at, { toggle: !active.scrub });
      heldAt.current = active.touch ? null : at;
      // A drag that began on another star leaves focus behind; keep it on the checked radio.
      if (active.scrub && group.current?.contains(document.activeElement)) radios.current[Math.max(0, Math.round(normalize(at) / step) - 1)]?.focus({ preventScroll: true });
    }
    if (active.touch) setPreview(null);
  };
  const onPointerLeave = (event: PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.touch) return;
    gesture.current = null;
    heldAt.current = null;
    setPressed(null);
    if (event.pointerType === "mouse") setPreview(null);
  };
  const onClick = (event: MouseEvent<HTMLButtonElement>, next: number) => {
    if (event.detail > 0 && event.timeStamp < suppressClickUntil.current) return;
    commit(next, { toggle: true });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, own: number) => {
    const moves: Record<string, number> = { ArrowRight: currentValue + step, ArrowUp: currentValue + step, ArrowLeft: currentValue - step, ArrowDown: currentValue - step, Home: step, End: max };
    let next: number | undefined = moves[event.key];
    let announce = false;
    if (event.key === " " || event.key === "Enter") next = own;
    if ((event.key === "Backspace" || event.key === "Delete") && allowClear) { next = 0; announce = true; }
    if (/^[1-9]$/.test(event.key) && Number(event.key) <= max) next = Number(event.key);
    if (next === undefined) return;
    event.preventDefault();
    const chosen = next === 0 ? 0 : Math.max(step, Math.min(max, next));
    commit(chosen, { announce });
    radios.current[Math.max(0, Math.round(chosen / step) - 1)]?.focus();
  };

  const tabStop = currentValue > 0 ? currentValue : step;
  const radio = (next: number, half: boolean) => <button
    key={next}
    ref={node => { radios.current[Math.round(next / step) - 1] = node; }}
    type="button"
    role="radio"
    className={[styles.hit, half ? styles.half : ""].filter(Boolean).join(" ")}
    aria-checked={currentValue === next}
    aria-label={spokenFor(next)}
    tabIndex={interactive && next === tabStop ? 0 : -1}
    disabled={disabled}
    onClick={event => onClick(event, next)}
    onKeyDown={event => onKeyDown(event, next)}
  />;

  return <div className={[styles.field, styles[size], className].filter(Boolean).join(" ")} data-disabled={disabled || undefined}>
    <span id={labelId} className={styles.label}>{label}</span>
    <div className={styles.row}>
      <div
        ref={group}
        className={styles.stars}
        role={readOnly ? "img" : "radiogroup"}
        aria-labelledby={readOnly ? undefined : labelId}
        aria-label={readOnly ? `${label}: ${currentValue > 0 ? `${currentValue} out of ${max}` : emptyLabel}` : undefined}
        aria-describedby={description && !readOnly ? descriptionId : undefined}
        aria-disabled={disabled || undefined}
        data-rated={displayValue > 0 || undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={event => endGesture(event)}
        onPointerCancel={event => endGesture(event, true)}
        onPointerLeave={onPointerLeave}
      >
        {Array.from({ length: max }, (_, index) => {
          const fill = Math.max(0, Math.min(1, displayValue - index));
          return <span key={`${generatedId}-${index}`} ref={node => { cells.current[index] = node; }} className={styles.cell}>
            <StarGlyph
              fill={fill}
              kept={Math.max(0, Math.min(1, currentValue - index))}
              pressed={pressed === index}
              reduced={reduced}
            />
            {!readOnly && allowHalf && radio(index + .5, true)}
            {!readOnly && radio(index + 1, false)}
          </span>;
        })}
      </div>
      {showValue && <span className={styles.value} aria-hidden="true" data-empty={displayValue === 0 || undefined}>
        {[0, ...steps].map(next => <span key={next} className={styles.sizer}>{textFor(next)}</span>)}
        <FadeText text={textFor(displayValue)} reduced={reduced} />
      </span>}
    </div>
    {description && <span id={descriptionId} className={styles.description}><FadeText text={description} reduced={reduced} /></span>}
    {!readOnly && <span className={styles.srOnly} aria-live="polite">{announcement}</span>}
    {name && <input type="hidden" name={name} value={currentValue} />}
  </div>;
}
