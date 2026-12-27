"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useSyncExternalStore } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, Ref } from "react";
import { useReducedMotion } from "motion/react";
import styles from "./wave-text.module.css";

export type WaveTextVariant = "wave" | "bounce" | "scatter";

export interface WaveTextHandle {
  /** Sends a wave through the text, starting at a letter index (0 by default) and travelling outward. */
  play: (from?: number) => void;
}

/**
 * Text whose letters ride a travelling wave. Hovering sends a ripple out from the letter under the pointer and a sweep can
 * run when the text scrolls into view. Every letter is its own little spring, so motion overlaps and follows through
 * instead of playing back a keyframe. Screen readers get the plain text once; the animated letters are hidden from them.
 */
export interface WaveTextProps {
  text: string;
  /** Element to render. Defaults to "span". */
  as?: "h1" | "h2" | "h3" | "h4" | "p" | "span" | "div";
  /** "wave" rises and settles, "bounce" hops and lands with a squash, "scatter" knocks letters loose and pulls them home. */
  variant?: WaveTextVariant;
  /** What starts the motion. "both" (default) sweeps once in view and ripples on hover. "manual" only runs play(). */
  trigger?: "hover" | "in-view" | "both" | "manual";
  /** Peak lift as a fraction of the font size. Defaults to 0.4. */
  amplitude?: number;
  /** Seconds between neighbouring letters. Defaults to 0.032. */
  stagger?: number;
  /** Color a letter takes at the top of its travel, fading back as it settles. Defaults to the accent; pass "currentColor" to keep one color. */
  color?: string;
  ref?: Ref<WaveTextHandle>;
  className?: string;
  style?: CSSProperties;
}

interface Body { y: number; vy: number; x: number; vx: number; r: number; vr: number; s: number; vs: number; active: boolean }
interface Kick { at: number; i: number; strength: number; dir: number }

const subscribe = () => () => {};
function useReducedFlag() {
  const hydrated = useSyncExternalStore(subscribe, () => true, () => false);
  return !!useReducedMotion() && hydrated;
}

function graphemes(text: string) {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), part => part.segment);
  return Array.from(text);
}

/** Pseudo random but stable per letter, so a scatter is lively without being noisy. */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

export function WaveText({ text, as: Tag = "span", variant = "wave", trigger = "both", amplitude = .4, stagger = .032, color, ref, className, style }: WaveTextProps) {
  const reduced = useReducedFlag();
  const rootRef = useRef<HTMLElement>(null);
  const letters = useRef<(HTMLSpanElement | null)[]>([]);
  const bodies = useRef<Body[]>([]);
  const queue = useRef<Kick[]>([]);
  const frame = useRef({ raf: 0, last: 0, hovered: -1, kicks: 0 });
  const loopRef = useRef<FrameRequestCallback>(() => {});
  const config = useRef({ variant, amplitude, stagger, reduced });
  useEffect(() => { config.current = { variant, amplitude, stagger, reduced }; }, [variant, amplitude, stagger, reduced]);

  // Words stay together so wrapping happens between words, never inside one.
  const words = useMemo(() => {
    let index = 0;
    const result: ({ space: true; text: string } | { space: false; chars: { char: string; index: number }[] })[] = [];
    for (const part of text.split(/(\s+)/).filter(Boolean)) {
      if (/^\s+$/.test(part)) result.push({ space: true, text: part });
      else {
        const chars = graphemes(part).map((char, offset) => ({ char, index: index + offset }));
        result.push({ space: false, chars });
        index += chars.length;
      }
    }
    return result;
  }, [text]);
  const count = words.reduce((sum, word) => sum + (word.space ? 0 : word.chars.length), 0);

  const paint = (i: number, b: Body) => {
    const el = letters.current[i];
    if (!el) return;
    const { variant: v, amplitude: a } = config.current;
    let sx = 1, sy = 1;
    if (v === "bounce") {
      // Stretch while flying, squash on landing.
      const stretch = Math.min(.18, Math.abs(b.vy) * .012);
      sx = 1 + b.s * .55 - stretch * .5;
      sy = 1 - b.s + stretch;
    }
    el.style.transform = `translate3d(${b.x.toFixed(4)}em, ${b.y.toFixed(4)}em, 0) rotate(${b.r.toFixed(2)}deg) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    // The farther a letter travels from home, the more of the lift color it takes.
    const lift = Math.min(1, Math.hypot(b.x, b.y) / Math.max(.05, a * .7));
    el.style.setProperty("--wave-lift", lift < .01 ? "0" : lift.toFixed(3));
  };

  const tick = useCallback((now: number) => {
    const f = frame.current;
    const dt = Math.min(.032, (now - (f.last || now)) / 1000) || 1 / 60;
    f.last = now;
    const { variant: v, amplitude: a } = config.current;

    // Deliver kicks that are due.
    const due = queue.current.filter(kick => kick.at <= now);
    if (due.length) queue.current = queue.current.filter(kick => kick.at > now);
    for (const kick of due) {
      const b = bodies.current[kick.i];
      if (!b) continue;
      const k = kick.strength;
      b.active = true;
      if (v === "wave") {
        // Set rather than add, so a pointer lingering on a letter cannot pump it higher and higher.
        b.vy = Math.min(b.vy, -a * 19 * k);
        b.vr = Math.abs(b.vr) > Math.abs(kick.dir * 90 * k) ? b.vr : kick.dir * 90 * k;
      } else if (v === "bounce") {
        if (b.y > -.04 && b.vy > -1) { b.vy = -Math.sqrt(2 * 70 * a * 1.5) * Math.max(.45, k); b.vs -= 4 * k; }
      } else {
        const angle = (hash(kick.i + (f.kicks++ % 7) * 13) - .5) * Math.PI * .9 - Math.PI / 2;
        const force = a * 15 * k;
        b.vx = Math.cos(angle) * force;
        b.vy = Math.min(b.vy, Math.sin(angle) * force);
        b.vr = (hash(kick.i * 3.1 + f.kicks) - .5) * 520 * k;
      }
    }

    let busy = queue.current.length > 0;
    const steps = 3, h = dt / steps;
    bodies.current.forEach((b, i) => {
      if (!b.active) return;
      for (let n = 0; n < steps; n++) {
        if (v === "bounce") {
          b.vy += 70 * h;
          b.y += b.vy * h;
          if (b.y > 0) {
            const impact = b.vy;
            b.y = 0;
            b.vy = 0;
            b.vs = impact * .35;
          }
          b.vs += (-640 * b.s - 50 * b.vs) * h;
          b.s += b.vs * h;
          b.x = 0; b.r = 0; b.vx = 0; b.vr = 0;
        } else {
          // Critically damp each letter so a new sweep can redirect it in flight.
          const k = v === "wave" ? 520 : 440, c = 2 * Math.sqrt(k);
          b.vy += (-k * b.y - c * b.vy) * h; b.y += b.vy * h;
          b.vx += (-k * b.x - c * b.vx) * h; b.x += b.vx * h;
          b.vr += (-k * b.r - c * b.vr) * h; b.r += b.vr * h;
          b.s = 0; b.vs = 0;
        }
      }
      const still = Math.abs(b.y) < .0008 && Math.abs(b.vy) < .01 && Math.abs(b.x) < .0008 && Math.abs(b.vx) < .01 && Math.abs(b.r) < .02 && Math.abs(b.vr) < .5 && Math.abs(b.s) < .0008 && Math.abs(b.vs) < .01;
      if (still) Object.assign(b, { y: 0, vy: 0, x: 0, vx: 0, r: 0, vr: 0, s: 0, vs: 0, active: false });
      else busy = true;
      paint(i, b);
    });

    if (busy) f.raf = requestAnimationFrame(loopRef.current);
    else { f.raf = 0; f.last = 0; }
  }, []);
  useEffect(() => { loopRef.current = tick; }, [tick]);

  const wake = useCallback(() => {
    const f = frame.current;
    if (!f.raf) { f.last = 0; f.raf = requestAnimationFrame(tick); }
  }, [tick]);

  // Keep one body per letter, and reset transforms when the text or motion preference changes.
  useEffect(() => {
    bodies.current = Array.from({ length: count }, () => ({ y: 0, vy: 0, x: 0, vx: 0, r: 0, vr: 0, s: 0, vs: 0, active: false }));
    queue.current = [];
    letters.current.slice(0, count).forEach(el => { if (el) { el.style.transform = ""; el.style.removeProperty("--wave-lift"); } });
  }, [count, text, reduced]);

  useEffect(() => () => cancelAnimationFrame(frame.current.raf), []);

  const ripple = useCallback((from: number, reach: number, falloff: number) => {
    if (config.current.reduced || !bodies.current.length) return;
    const now = performance.now();
    const gap = config.current.stagger * 1000;
    queue.current = queue.current.filter(kick => Math.abs(kick.i - from) > reach);
    for (let i = 0; i < bodies.current.length; i++) {
      const distance = Math.abs(i - from);
      if (distance > reach) continue;
      queue.current.push({ at: now + distance * gap, i, strength: Math.max(.25, 1 - distance * falloff), dir: i === from ? 0 : Math.sign(i - from) });
    }
    wake();
  }, [wake]);

  const play = useCallback((from = 0) => ripple(Math.max(0, Math.min(count - 1, from)), Infinity, 0), [ripple, count]);
  useImperativeHandle(ref, () => ({ play }), [play]);

  // Sweep once when the text first scrolls into view.
  useEffect(() => {
    if (reduced || (trigger !== "in-view" && trigger !== "both")) return;
    const el = rootRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      play(0);
    }, { threshold: .6 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [trigger, reduced, play]);

  const hover = trigger === "hover" || trigger === "both";
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-wave-index]");
    if (!target) return;
    const index = Number(target.dataset.waveIndex);
    const f = frame.current;
    if (index === f.hovered) return;
    const entering = f.hovered === -1;
    f.hovered = index;
    // Entering sends a ripple through the whole line; moving along it pushes a short swell that follows the pointer.
    if (entering) ripple(index, Infinity, .06);
    else ripple(index, 2, .38);
  };
  const onPointerLeave = () => { frame.current.hovered = -1; };

  return <Tag
    ref={rootRef as never}
    className={[styles.root, className].filter(Boolean).join(" ")}
    style={color ? { ...style, "--wave-text-color": color } as CSSProperties : style}
    onPointerMove={hover ? onPointerMove : undefined}
    onPointerLeave={hover ? onPointerLeave : undefined}
    data-variant={variant}
  >
    <span className={styles.srOnly}>{text}</span>
    <span className={styles.letters} aria-hidden="true">
      {words.map((word, w) => word.space
        ? <span key={w}>{word.text}</span>
        : <span key={w} className={styles.word}>
          {word.chars.map(({ char, index }) => <span key={index} ref={el => { letters.current[index] = el; }} className={styles.letter} data-wave-index={index}>{char}</span>)}
        </span>)}
    </span>
  </Tag>;
}
