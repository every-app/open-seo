import {
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "cn";

export function Spinner({
  size = "sm",
  label,
}: {
  size?: "sm" | "xs";
  label?: string;
}) {
  return (
    <span
      className={cn("o-spin", size === "xs" && "o-xs")}
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

export function Checkbox({
  checked,
  indeterminate = false,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (
    checked: boolean,
    event: React.MouseEvent<HTMLInputElement>,
  ) => void;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="o-cbx" onClick={(event) => event.stopPropagation()}>
      <input
        ref={ref}
        type="checkbox"
        aria-label={label}
        checked={checked}
        // Click, not change: the click carries shiftKey for range selection.
        onChange={() => {}}
        onClick={(event) => onChange(event.currentTarget.checked, event)}
      />
      <span />
    </label>
  );
}

export function Switch({
  checked,
  onCheckedChange,
  disabled,
  id,
  ...aria
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <SwitchPrimitive.Root
      id={id}
      className="o-switch"
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      {...aria}
    >
      <SwitchPrimitive.Thumb className="o-switch-thumb" />
    </SwitchPrimitive.Root>
  );
}

/**
 * Slides a glass lozenge under the container's `[data-lz-on]` child, stretching
 * and thinning a little as it travels.
 */
export function useLozenge(
  container: RefObject<HTMLElement | null>,
  lozenge: RefObject<HTMLElement | null>,
  activeKey: unknown,
) {
  const last = useRef<{ l: number; t: number; w: number; h: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    const box = container.current;
    const lz = lozenge.current;
    if (!box || !lz) return;
    const place = (animate: boolean) => {
      const on = box.querySelector<HTMLElement>("[data-lz-on]");
      if (!on || !on.offsetWidth) {
        lz.style.opacity = "0";
        last.current = null;
        return;
      }
      lz.style.opacity = "1";
      const to = {
        l: on.offsetLeft,
        t: on.offsetTop,
        w: on.offsetWidth,
        h: on.offsetHeight,
      };
      const from = last.current;
      last.current = to;
      Object.assign(lz.style, {
        left: `${to.l}px`,
        top: `${to.t}px`,
        width: `${to.w}px`,
        height: `${to.h}px`,
      });
      const reduce = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      if (!animate || reduce || !from || !from.w) return;
      if (from.l === to.l && from.w === to.w && from.t === to.t) return;
      const dx = from.l - to.l;
      const dy = from.t - to.t;
      const sx = from.w / to.w;
      lz.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scaleX(${sx})` },
          {
            transform: `translate(${dx * 0.35}px, ${dy * 0.35}px) scale(${(1 + sx) / 2 + Math.min(Math.abs(dx), 80) / 400}, .9)`,
            offset: 0.45,
          },
          { transform: "none" },
        ],
        { duration: 260, easing: "cubic-bezier(.3, 1.2, .5, 1)" },
      );
    };
    place(true);
    const resize = new ResizeObserver(() => place(false));
    // The container and every item: an item can change width on its own,
    // for example when a tab's status dot comes and goes.
    resize.observe(box);
    for (const child of box.children) resize.observe(child);
    void document.fonts?.ready.then(() => place(false));
    return () => resize.disconnect();
  }, [activeKey, container, lozenge]);
}

export function Seg<T extends string | number>({
  options,
  value,
  onChange,
  label,
  size = "md",
  block = false,
}: {
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: "sm" | "md";
  block?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const lz = useRef<HTMLSpanElement>(null);
  useLozenge(box, lz, value);
  const enabled = options.filter((option) => !option.disabled);
  return (
    <div
      ref={box}
      role="radiogroup"
      aria-label={label}
      className={cn("o-seg", size === "sm" && "o-sm", block && "o-block")}
      onKeyDown={(event) => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (!step) return;
        event.preventDefault();
        const index = enabled.findIndex((option) => option.value === value);
        const next = enabled[(index + step + enabled.length) % enabled.length];
        if (!next) return;
        onChange(next.value);
        box.current
          ?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)
          ?.focus();
      }}
    >
      <span ref={lz} className="o-lz o-thick o-cast" aria-hidden />
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            data-value={option.value}
            data-lz-on={on ? "" : undefined}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
