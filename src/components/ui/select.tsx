"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

type NativeProps = Omit<React.ComponentProps<"select">, "size" | "multiple">;

interface Item {
  value: string;
  label: string;
  disabled: boolean;
}

/**
 * A drop-in replacement for <select> whose open list matches the site theme
 * (the browser's own list cannot be styled). A real, visually hidden <select>
 * stays in the DOM, so form posting, `name`, `required`, `defaultValue`,
 * controlled `value` and `onChange` all behave exactly as before. Write
 * <select> with ordinary <option> children.
 */
export function Select({ className, id, children, disabled, onChange, ...rest }: NativeProps) {
  const nativeRef = useRef<HTMLSelectElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();

  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [selected, setSelected] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [active, setActive] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number; width: number; up: boolean } | null>(
    null,
  );

  const readItems = useCallback((): Item[] => {
    const el = nativeRef.current;
    if (!el) return [];
    return Array.from(el.options).map((o) => ({
      value: o.value,
      label: o.text,
      disabled: o.disabled,
    }));
  }, []);

  // Keep the visible label in step with the hidden select after every render
  // (covers controlled changes, resets and options that load later). It runs
  // every render on purpose: the hidden select can change without React knowing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = nativeRef.current;
    if (!el) return;
    const next = el.options[el.selectedIndex]?.text ?? "";
    if (next !== label) setLabel(next);
    if (el.value !== selected) setSelected(el.value);
  });

  const place = useCallback(() => {
    const b = buttonRef.current?.getBoundingClientRect();
    if (!b) return;
    const room = window.innerHeight - b.bottom;
    const up = room < 220 && b.top > room;
    setBox({ top: up ? b.top : b.bottom, left: b.left, width: b.width, up });
  }, []);

  function openList() {
    if (disabled) return;
    const list = readItems();
    setItems(list);
    const current = nativeRef.current?.selectedIndex ?? 0;
    setActive(Math.max(0, current));
    place();
    setOpen(true);
  }

  function choose(index: number) {
    const el = nativeRef.current;
    const item = items[index];
    if (!el || !item || item.disabled) return;
    if (el.value !== item.value) {
      el.value = item.value;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setOpen(false);
    buttonRef.current?.focus();
  }

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "scroll" && listRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!listRef.current?.contains(t) && !buttonRef.current?.contains(t)) setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    document.addEventListener("mousedown", away);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      document.removeEventListener("mousedown", away);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>('[data-active="true"]')?.scrollIntoView({
      block: "nearest",
    });
  }, [open, active]);

  function onKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    const step = (dir: 1 | -1) => {
      let i = active;
      for (let n = 0; n < items.length; n++) {
        i = (i + dir + items.length) % items.length;
        if (!items[i].disabled) break;
      }
      setActive(i);
    };
    if (e.key === "ArrowDown") {
      e.preventDefault();
      step(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      step(-1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key.length === 1) {
      const typed = e.key.toLowerCase();
      const from = items.findIndex((it, i) => i > active && it.label.toLowerCase().startsWith(typed));
      const hit = from >= 0 ? from : items.findIndex((it) => it.label.toLowerCase().startsWith(typed));
      if (hit >= 0) setActive(hit);
    }
  }

  return (
    <div className="relative">
      <select
        {...rest}
        ref={nativeRef}
        disabled={disabled}
        onChange={onChange}
        tabIndex={-1}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      >
        {children}
      </select>

      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={cn("select block truncate text-left", className)}
      >
        {label || "\u00a0"}
      </button>

      {open &&
        box &&
        createPortal(
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            style={{
              position: "fixed",
              left: box.left,
              width: box.width,
              ...(box.up ? { bottom: window.innerHeight - box.top + 6 } : { top: box.top + 6 }),
              maxHeight: 260,
            }}
            className="z-[100] overflow-auto rounded-xl border border-line bg-white p-1 shadow-[0_12px_32px_-8px_rgba(31,42,46,0.25)]"
          >
            {items.map((item, i) => {
              const isSelected = item.value === selected;
              return (
                <li
                  key={`${item.value}-${i}`}
                  role="option"
                  aria-selected={isSelected}
                  aria-disabled={item.disabled || undefined}
                  data-active={i === active}
                  onMouseEnter={() => !item.disabled && setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(i)}
                  className={cn(
                    "cursor-pointer rounded-lg px-3 py-2 text-[0.9375rem] font-light text-ink",
                    i === active && "bg-ocean-soft",
                    isSelected && "font-medium text-ocean",
                    item.disabled && "cursor-not-allowed opacity-40",
                  )}
                >
                  {item.label || "\u00a0"}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </div>
  );
}
