import * as React from "react";

type NativeField = HTMLInputElement | HTMLSelectElement;

const bridged = new WeakSet<NativeField>();

const protoValue = (el: NativeField) =>
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!;

/**
 * Lets a hand-drawn control (calendar, dropdown) sit on top of a hidden native
 * <input>/<select>, so every existing way of using the field keeps working:
 *
 * - `value` + `onChange(e)` (controlled) — `e.target.value` is the new value;
 * - react-hook-form `register(...)` — it gets the ref, reads `.value`, and its
 *   `setValue` / `reset` writes to `.value`, which we watch;
 * - `defaultValue`, `name`, form submit.
 *
 * `commit(v)` writes through the prototype setter (skipping React's value
 * tracker) and fires the event React listens to, so React sees a real change.
 */
export function useNativeBridge<T extends NativeField>(
  forwardedRef: React.ForwardedRef<T>,
  controlledValue: unknown,
) {
  const elRef = React.useRef<T | null>(null);
  const [domValue, setDomValue] = React.useState("");

  const setRef = React.useCallback(
    (el: T | null) => {
      elRef.current = el;
      if (el && !bridged.has(el)) {
        // Watch programmatic writes (RHF setValue/reset, React updates).
        const current =
          Object.getOwnPropertyDescriptor(el, "value") ?? protoValue(el);
        Object.defineProperty(el, "value", {
          configurable: true,
          get() {
            return current.get!.call(this);
          },
          set(v) {
            current.set!.call(this, v);
            setDomValue(current.get!.call(this));
          },
        });
        bridged.add(el);
        setDomValue(el.value);
      }
      if (typeof forwardedRef === "function") forwardedRef(el);
      else if (forwardedRef) forwardedRef.current = el;
    },
    [forwardedRef],
  );

  // Catches value changes that bypass `.value` (React marking an <option>
  // selected, options arriving after the value, defaultValue). Runs after
  // every render on purpose; it only sets state when the value differs.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  React.useLayoutEffect(() => {
    const el = elRef.current;
    if (el && el.value !== domValue) setDomValue(el.value);
  });

  const value =
    controlledValue !== undefined && controlledValue !== null
      ? String(controlledValue)
      : domValue;

  const commit = React.useCallback((next: string) => {
    const el = elRef.current;
    if (!el) return;
    protoValue(el).set!.call(el, next);
    setDomValue(el.value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? "change" : "input", {
        bubbles: true,
      }),
    );
  }, []);

  /** Lets react-hook-form `onBlur` (touched / validation) run. */
  const blur = React.useCallback(() => {
    elRef.current?.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  }, []);

  return { setRef, value, commit, blur, elRef };
}

/** Visually hidden but still in the form (for name / submit / RHF). */
export const hiddenNativeClass =
  "pointer-events-none absolute h-px w-px overflow-hidden opacity-0 [clip:rect(0,0,0,0)]";
