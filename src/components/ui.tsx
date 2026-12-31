"use client";
import { clsx, type ClassValue } from "clsx";
import { X } from "lucide-react";
import { Dialog as D, DropdownMenu as DM, Tooltip as TT } from "radix-ui";
import { Children, forwardRef, isValidElement, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";

export function cn(...c: ClassValue[]) {
  return twMerge(clsx(c));
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

type Variant = "primary" | "secondary" | "ghost" | "danger" | "outline";
const variants: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-2 shadow-[0_0_0_1px_#ffffff14_inset] disabled:hover:bg-accent",
  secondary: "bg-panel-3 text-fg hover:bg-line-2",
  ghost: "text-muted hover:text-fg hover:bg-panel-3",
  danger: "bg-bad/15 text-bad hover:bg-bad/25",
  outline: "border border-line-2 text-fg hover:bg-panel-3",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: "sm" | "md" | "lg";
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = "secondary", size = "md", icon, className, children, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-accent select-none whitespace-nowrap",
        size === "sm" && "h-7 px-2.5 text-xs",
        size === "md" && "h-9 px-3.5 text-sm",
        size === "lg" && "h-11 px-5 text-[15px]",
        variants[variant],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
});

export const IconButton = forwardRef<HTMLButtonElement, ButtonProps & { label: string; active?: boolean }>(function IconButton(
  { label, active, className, size = "md", variant = "ghost", children, ...rest },
  ref,
) {
  return (
    <Tip label={label}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={active}
        className={cn(
          "inline-flex shrink-0 items-center justify-center rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-accent",
          size === "sm" ? "h-6 w-6" : size === "lg" ? "h-10 w-10" : "h-8 w-8",
          variants[variant],
          active && "bg-accent-soft text-accent-2 hover:text-accent-2",
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    </Tip>
  );
});

/* ------------------------------------------------------------------ */
/* Tooltip                                                             */
/* ------------------------------------------------------------------ */

export function Tip({ label, children, side = "top" }: { label: ReactNode; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  if (!label) return <>{children}</>;
  return (
    <TT.Root delayDuration={350}>
      <TT.Trigger asChild>{children}</TT.Trigger>
      <TT.Portal>
        <TT.Content side={side} sideOffset={6} className="z-[100] max-w-xs rounded-md border border-line-2 bg-panel-3 px-2 py-1 text-xs text-fg shadow-xl">
          {label}
        </TT.Content>
      </TT.Portal>
    </TT.Root>
  );
}

export function TipProvider({ children }: { children: ReactNode }) {
  return <TT.Provider delayDuration={350}>{children}</TT.Provider>;
}

/* ------------------------------------------------------------------ */
/* Form controls                                                       */
/* ------------------------------------------------------------------ */

/** `group`: what is inside is several buttons, not one field (rows of choices are recognised by themselves). */
export function Field({ label, hint, children, className, help, group }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; help?: string; group?: boolean }) {
  const body = (
    <>
      <span className="flex items-center justify-between text-xs font-medium text-muted">
        {label}
        {hint && <span className="font-normal text-faint">{hint}</span>}
      </span>
      {children}
    </>
  );
  // A <label> passes a tap on its text to the first button inside: over a row of choices that would
  // pick the first one by accident.
  const choices = group || Children.toArray(children).some((c) => isValidElement(c) && (c.type === Segmented || c.type === Button || c.type === "button"));
  const props = { "data-help": help, className: cn("block space-y-1.5", className) };
  return choices ? (
    <div role="group" aria-label={typeof label === "string" ? label : undefined} {...props}>
      {body}
    </div>
  ) : (
    <label {...props}>{body}</label>
  );
}

export function Slider({
  label,
  value,
  min,
  max,
  step = 0.01,
  onChange,
  onStart,
  onEnd,
  format,
  disabled,
  defaultValue,
}: {
  label?: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  onStart?: () => void;
  onEnd?: () => void;
  format?: (v: number) => string;
  disabled?: boolean;
  defaultValue?: number;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className={cn("space-y-1", disabled && "opacity-50")}>
      {label !== undefined && (
        <div className="flex items-center justify-between text-xs">
          <span
            className={cn("text-muted", defaultValue !== undefined && "cursor-pointer hover:text-fg")}
            title={defaultValue !== undefined ? "Double-click to reset" : undefined}
            onDoubleClick={() => defaultValue !== undefined && onChange(defaultValue)}
          >
            {label}
          </span>
          <span className="tabular-nums text-fg/80">{format ? format(value) : Math.round(value * 100) / 100}</span>
        </div>
      )}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onPointerDown={onStart}
        onPointerUp={onEnd}
        // A finger that turns into a scroll cancels the drag: close its undo step too.
        onPointerCancel={onEnd}
        aria-label={typeof label === "string" ? label : undefined}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-line-2"
        style={{ background: `linear-gradient(to right, var(--color-accent) ${pct}%, var(--color-line-2) ${pct}%)` }}
      />
    </div>
  );
}

export function Select<T extends string | number>({
  value,
  options,
  onChange,
  className,
  disabled,
  mixed,
  "aria-label": ariaLabel,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  /** It stands for several things with different values: shows "Different", so any value can be picked for all. */
  mixed?: boolean;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <select
      aria-label={ariaLabel}
      value={mixed ? "" : String(value)}
      disabled={disabled}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      className={cn(
        "h-8 w-full rounded-md border border-line bg-panel-2 px-2 text-sm text-fg outline-none focus:border-accent disabled:opacity-50",
        className,
      )}
    >
      {mixed && (
        <option value="" disabled>
          Different
        </option>
      )}
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function TextInput({ className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      onKeyDown={(e) => e.stopPropagation()}
      {...rest}
      className={cn("h-8 w-full rounded-md border border-line bg-panel-2 px-2.5 text-sm text-fg outline-none placeholder:text-faint focus:border-accent", className)}
    />
  );
}

/** Numeric input that commits on blur/Enter and supports drag-free arrow stepping. */
export function NumberInput({
  value,
  onChange,
  step = 0.1,
  min,
  max,
  suffix,
  className,
  decimals = 2,
  label,
  mixed = false,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  className?: string;
  decimals?: number;
  /** Its name for screen readers, when no visible label belongs to it. */
  label?: string;
  /** It stands for several things with different values: empty until a number is typed for all. */
  mixed?: boolean;
}) {
  const shown = mixed ? "" : Number(value.toFixed(decimals)).toString();
  const [text, setText] = useState(shown);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(shown);
  }, [shown]);
  const commit = (raw: string) => {
    let v = Number(raw);
    if (!Number.isFinite(v)) return setText(String(value));
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    onChange(v);
  };
  return (
    <div className={cn("relative", className)}>
      <input
        value={text}
        inputMode="decimal"
        aria-label={label}
        placeholder={mixed ? "different" : undefined}
        onFocus={() => (focused.current = true)}
        onBlur={(e) => {
          focused.current = false;
          // Only looked at, not changed: leave the value as it is.
          if (e.target.value.trim() && e.target.value !== shown) commit(e.target.value);
          else setText(shown);
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const v = Number(text || value) + (e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1);
            setText(v.toFixed(decimals));
            commit(String(v));
          }
        }}
        className="h-7 w-full rounded-md border border-line bg-panel-2 px-2 pr-6 text-xs tabular-nums text-fg outline-none focus:border-accent"
      />
      {suffix && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-faint">{suffix}</span>}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className={cn("flex cursor-pointer items-center justify-between gap-3 text-sm", disabled && "opacity-50 cursor-not-allowed")}>
      {label && <span className="text-muted">{label}</span>}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors", checked ? "bg-accent" : "bg-line-2")}
      >
        <span className={cn("absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all", checked ? "left-[18px]" : "left-0.5")} />
      </button>
    </label>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  className,
  size = "md",
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  className?: string;
  size?: "sm" | "md";
}) {
  return (
    <div className={cn("inline-flex rounded-lg bg-panel-2 p-0.5 ring-1 ring-line", className)}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex-1 rounded-md font-medium transition-colors",
            size === "sm" ? "h-6 px-2 text-[11px]" : "h-7 px-3 text-xs",
            value === o.value ? "bg-panel-3 text-fg shadow ring-1 ring-line-2" : "text-muted hover:text-fg",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, children, actions, className, help }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; help?: string }) {
  return (
    <section data-help={help} className={cn("space-y-3 border-b border-line px-4 py-4 last:border-b-0", className)}>
      {title && (
        <div className="flex items-center justify-between">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-muted">{title}</h3>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

export function Progress({ value, className, indeterminate }: { value: number; className?: string; indeterminate?: boolean }) {
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-line", className)}>
      <div
        className={cn("h-full rounded-full bg-accent transition-[width] duration-300", indeterminate && "animate-pulse-soft")}
        style={{ width: `${Math.max(2, Math.min(100, value * 100))}%` }}
      />
    </div>
  );
}

export function Badge({ children, className, color }: { children: ReactNode; className?: string; color?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide", !color && "bg-panel-3 text-muted", className)}
      style={color ? { background: `${color}22`, color } : undefined}
    >
      {children}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span className={cn("inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent", className)} />;
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      {icon && <div className="mb-1 text-faint">{icon}</div>}
      <p className="text-sm font-medium text-fg/90">{title}</p>
      {children && <div className="text-xs text-muted">{children}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Dialog & menu                                                       */
/* ------------------------------------------------------------------ */

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  className,
  footer,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  footer?: ReactNode;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm" />
        <D.Content
          onKeyDown={(e) => e.stopPropagation()}
          className={cn(
            "fixed left-1/2 top-1/2 z-50 flex max-h-[90dvh] w-[min(560px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line-2 bg-panel shadow-2xl outline-none",
            className,
          )}
        >
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <D.Title className="text-base font-semibold">{title}</D.Title>
              {description ? <D.Description className="mt-0.5 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{String(title)}</D.Description>}
            </div>
            <D.Close className="rounded-md p-1 text-muted hover:bg-panel-3 hover:text-fg" aria-label="Close">
              <X size={18} />
            </D.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
          {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export interface MenuItem {
  label: ReactNode;
  icon?: ReactNode;
  shortcut?: string;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  hint?: ReactNode;
}

export function Menu({ trigger, items, align = "start", side = "bottom" }: { trigger: ReactNode; items: MenuItem[]; align?: "start" | "end" | "center"; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <DM.Root>
      <DM.Trigger asChild>{trigger}</DM.Trigger>
      <DM.Portal>
        <DM.Content
          align={align}
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="z-[90] max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-[220px] max-w-[calc(100vw-16px)] overflow-y-auto rounded-xl border border-line-2 bg-panel-2 p-1 shadow-2xl"
        >
          {items.map((it, i) =>
            it.separator ? (
              <DM.Separator key={i} className="my-1 h-px bg-line" />
            ) : (
              <DM.Item
                key={i}
                disabled={it.disabled}
                onSelect={it.onSelect}
                className={cn(
                  "flex cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm outline-none data-[disabled]:cursor-not-allowed data-[disabled]:opacity-40 data-[highlighted]:bg-panel-3",
                  it.danger ? "text-bad" : "text-fg",
                )}
              >
                {it.icon && <span className="text-muted">{it.icon}</span>}
                <span className="flex-1">
                  {it.label}
                  {it.hint && <span className="block text-[11px] text-faint">{it.hint}</span>}
                </span>
                {it.shortcut && <kbd className="text-[10px] text-faint">{it.shortcut}</kbd>}
              </DM.Item>
            ),
          )}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-line-2 bg-panel-3 px-1.5 py-0.5 font-mono text-[10px] text-fg/80">{children}</kbd>;
}
