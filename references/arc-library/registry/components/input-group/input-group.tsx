"use client";

import { forwardRef, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes, PointerEvent, ReactNode } from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { AnimatePresence, motion, useReducedMotion, animate, useMotionValue } from "motion/react";
import { Check, ChevronDown, Copy, X } from "lucide-react";
import { motionTokens } from "@/lib/motion-tokens";
import styles from "./input-group.module.css";
import { writeClipboard } from "@/lib/use-copy-feedback";

/** Eases the copy label's width to `target` on a spring with no overshoot. The first measurement lands at once, so the control
 *  starts at its current word's width instead of the widest one. */
function useFitWidth(target: number | undefined, reduced: boolean | null | undefined) {
  const width = useMotionValue<number | "auto">("auto");
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (!target) return;
    if (!placed.current || reduced) { placed.current = true; width.jump(target); return; }
    const controls = animate(width, target, { ...motionTokens.spring.snappy });
    return () => controls.stop();
  }, [target, reduced, width]);
  return width;
}

const join = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(" ");

export type InputGroupProps = HTMLAttributes<HTMLDivElement>;

/** One field shell around an input and its addons. Pressing anywhere that is not a control focuses the input. */
export const InputGroup = forwardRef<HTMLDivElement, InputGroupProps>(function InputGroup({ className, onPointerDown, ...props }, ref) {
  function focusInput(event: PointerEvent<HTMLDivElement>) {
    onPointerDown?.(event);
    const target = event.target as HTMLElement;
    if (event.defaultPrevented || target.closest("input, button, select, textarea, a, [role='combobox']")) return;
    const input = event.currentTarget.querySelector<HTMLInputElement>("input:not(:disabled)");
    if (!input) return;
    event.preventDefault();
    input.focus();
  }
  return <div {...props} ref={ref} className={join(styles.group, className)} onPointerDown={focusInput} />;
});

export interface InputGroupAddonProps extends HTMLAttributes<HTMLSpanElement> {
  /** inline sits inside the field like an icon or unit; segment is a divided, tinted cell at the edge, such as https:// */
  variant?: "inline" | "segment";
}

/** Text, an icon or a keyboard hint before or after the input. */
export function InputGroupAddon({ variant = "inline", className, ...props }: InputGroupAddonProps) {
  return <span {...props} className={join(styles.addon, variant === "segment" && styles.segment, className)} />;
}

export type InputGroupInputProps = InputHTMLAttributes<HTMLInputElement>;

/** The borderless input that fills the group. Pass aria-label or wire it to a label, for example with FormField. */
export const InputGroupInput = forwardRef<HTMLInputElement, InputGroupInputProps>(function InputGroupInput({ className, ...props }, ref) {
  return <input {...props} ref={ref} className={join(styles.input, className)} />;
});

export interface InputGroupButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Icon only buttons are square; give them an aria-label. */
  iconOnly?: boolean;
}

/** An inline action inside the field, inset so its corners follow the field's radius. */
export const InputGroupButton = forwardRef<HTMLButtonElement, InputGroupButtonProps>(function InputGroupButton({ iconOnly, className, type = "button", ...props }, ref) {
  return <button {...props} ref={ref} type={type} className={join(styles.button, iconOnly && styles.iconOnly, className)} />;
});

export interface InputGroupCopyButtonProps extends Omit<InputGroupButtonProps, "value" | "onClick" | "onCopy" | "children"> {
  /** Text to copy, or a function that returns it at the moment of copying. */
  value: string | (() => string);
  /** Visible label. Pass an empty string for an icon only button. */
  label?: string;
  copiedLabel?: string;
  onCopy?: (ok: boolean) => void;
}

const copyEase = [...motionTokens.ease.standard] as [number, number, number, number];
const copyShow = { duration: motionTokens.duration.fast, ease: copyEase } as const;
const copyHide = { duration: motionTokens.duration.instant, ease: copyEase } as const;

/** Copies a value and confirms it in place. Icon and word crossfade (no blur), the success tick draws in one stroke, and the label
 *  cell eases to the current word's measured width with no overshoot, so a long label never leaves empty space next to "Copied". */
export function InputGroupCopyButton({ value, label = "Copy", copiedLabel = "Copied", onCopy, className, ...props }: InputGroupCopyButtonProps) {
  const reduced = useReducedMotion() ?? false;
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<number | undefined>(undefined);
  const measures = useRef<Record<string, HTMLSpanElement | null>>({});
  const [widths, setWidths] = useState<Record<string, number>>({});
  useEffect(() => () => window.clearTimeout(timer.current), []);
  useLayoutEffect(() => {
    if (!label) return;
    const read = () => setWidths(Object.fromEntries(Object.entries(measures.current).map(([key, node]) => [key, node?.offsetWidth ?? 0])));
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    Object.values(measures.current).forEach(node => { if (node) observer.observe(node); });
    return () => observer.disconnect();
  }, [label, copiedLabel]);
  async function copy() {
    let ok = false;
    try { await writeClipboard(typeof value === "function" ? value() : value); ok = true; } catch { ok = false; }
    setState(ok ? "copied" : "failed");
    onCopy?.(ok);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 1600);
  }
  const text = state === "copied" ? copiedLabel : state === "failed" ? "Failed" : label;
  const width = widths[state];
  const icon = state === "copied"
    ? <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><motion.path d="M4 12l5 5L20 6" initial={reduced ? false : { pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: motionTokens.duration.standard, ease: copyEase, delay: .04 }} /></svg>
    : state === "failed" ? <X size={16} strokeWidth={1.75} /> : <Copy size={16} strokeWidth={1.75} />;
  const fitWidth = useFitWidth(width, reduced);
  return <InputGroupButton {...props} iconOnly={!label} className={join(styles.copy, className)} data-state={state} onClick={copy} aria-label={label ? undefined : state === "copied" ? copiedLabel : state === "failed" ? "Copy failed" : "Copy"}>
    <span className={styles.copyIcon} aria-hidden="true">
      <AnimatePresence initial={false}>
        <motion.span key={state} initial={reduced ? { opacity: 0 } : { opacity: 0, scale: .85 }} animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, transition: reduced ? { duration: 0 } : copyHide }} transition={reduced ? { duration: 0 } : copyShow}>{icon}</motion.span>
      </AnimatePresence>
    </span>
    {label ? <motion.span className={styles.copyLabel} style={{ width: fitWidth }}>
      {([["idle", label], ["copied", copiedLabel], ["failed", "Failed"]] as const).map(([key, option]) => <span key={key} ref={node => { measures.current[key] = node; }} className={styles.copySizer} aria-hidden="true">{option}</span>)}
      <AnimatePresence initial={false}>
        <motion.span key={text} className={styles.copyText} initial={reduced ? { opacity: 0 } : { opacity: 0, y: 2 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, transition: reduced ? { duration: 0 } : copyHide }} transition={reduced ? { duration: 0 } : copyShow}>{text}</motion.span>
      </AnimatePresence>
    </motion.span> : null}
    <span className={styles.srOnly} aria-live="polite">{state === "copied" ? "Copied to clipboard" : state === "failed" ? "Copy failed" : ""}</span>
  </InputGroupButton>;
}

export interface InputGroupSelectProps {
  options: { value: string; label: string; /** Shorter text shown in the field, such as $ for US dollar. */ short?: string }[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Accessible name, such as Currency. */
  "aria-label": string;
  disabled?: boolean;
  className?: string;
}

/** A compact picker that lives in the field as a segment, such as a currency or protocol. */
export function InputGroupSelect({ options, value, defaultValue, onValueChange, disabled, className, "aria-label": ariaLabel }: InputGroupSelectProps) {
  const reduced = useReducedMotion();
  const [own, setOwn] = useState(defaultValue ?? options[0]?.value ?? "");
  const current = value ?? own;
  const index = options.findIndex(option => option.value === current);
  const [previous, setPrevious] = useState(index);
  const [direction, setDirection] = useState(1);
  if (previous !== index) { setPrevious(index); setDirection(index > previous ? 1 : -1); }
  const shown = options[index];
  return <SelectPrimitive.Root value={current} disabled={disabled} onValueChange={next => { setOwn(next); onValueChange?.(next); }}>
    <SelectPrimitive.Trigger className={join(styles.addon, styles.segment, styles.selectTrigger, className)} aria-label={ariaLabel}>
      <span className={styles.srOnly}><SelectPrimitive.Value /></span>
      <span className={styles.selectValue} aria-hidden="true">
        {options.map(option => <span key={option.value} className={styles.selectSizer}>{option.short ?? option.label}</span>)}
        <AnimatePresence initial={false} mode="popLayout" custom={direction}>
          <motion.span key={current} custom={direction} className={styles.selectText}
            variants={{ enter: (d: number) => ({ opacity: 0, y: reduced ? 0 : `${d * .5}em`, filter: reduced ? "blur(0px)" : `blur(${motionTokens.blur.subtle}px)` }), center: { opacity: 1, y: 0, filter: "blur(0px)" }, exit: (d: number) => ({ opacity: 0, y: reduced ? 0 : `${d * -.5}em`, filter: reduced ? "blur(0px)" : `blur(${motionTokens.blur.subtle}px)` }) }}
            initial="enter" animate="center" exit="exit" transition={reduced ? { duration: 0 } : { duration: motionTokens.duration.standard, ease: [...motionTokens.ease.enter] }}>{shown?.short ?? shown?.label}</motion.span>
        </AnimatePresence>
      </span>
      <SelectPrimitive.Icon className={styles.selectChevron}><ChevronDown size={14} strokeWidth={1.75} aria-hidden="true" /></SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content className={styles.menu} position="popper" sideOffset={6} align="start" collisionPadding={12}>
        <SelectPrimitive.Viewport>
          {options.map(option => <SelectPrimitive.Item key={option.value} value={option.value} className={styles.item}>
            <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
            {option.short && option.short !== option.label ? <span className={styles.itemShort} aria-hidden="true">{option.short}</span> : null}
            <SelectPrimitive.ItemIndicator className={styles.indicator}><Check size={15} strokeWidth={2} aria-hidden="true" /></SelectPrimitive.ItemIndicator>
          </SelectPrimitive.Item>)}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  </SelectPrimitive.Root>;
}

/** A small keyboard hint, for example ⌘K, styled for an inline addon. */
export function InputGroupKbd({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={join(styles.kbd, className)}>{children}</kbd>;
}
