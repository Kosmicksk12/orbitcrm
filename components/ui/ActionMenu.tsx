"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { IconMoreVertical } from "@/components/ui/Icons";

export interface ActionMenuItem {
  label: string;
  icon: React.ReactNode;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
  disabledReason?: string;
}

/** Compact "⋯" trigger that opens a small anchored menu of secondary actions.
 * Used to keep row/card action rows from turning into a strip of loose icon
 * buttons — only the primary action stays visible, the rest live here. */
export function ActionMenu({ items, label = "Más acciones" }: { items: ActionMenuItem[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const panel = panelRef.current;
    if (!open || !trigger || !panel) return;

    const anchor = trigger.getBoundingClientRect();
    const { width, height } = panel.getBoundingClientRect();
    const gutter = 8;
    const below = anchor.bottom + 4;
    const above = anchor.top - height - 4;
    const top = below + height <= window.innerHeight - gutter ? below : above;
    panel.style.top = `${Math.max(gutter, top)}px`;
    panel.style.left = `${Math.max(gutter, anchor.right - width)}px`;
    panel.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      const target = e.target as Node;
      if (!triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
      }
    }
    function onScroll(e: Event) {
      if (e.target !== panelRef.current) setOpen(false);
    }
    function onResize() {
      setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className="rounded-lg p-2 text-ink-muted hover:bg-bg hover:text-ink dark:hover:bg-white/5 dark:hover:text-ink-dark"
      >
        <IconMoreVertical width={16} height={16} />
      </button>

      {open && createPortal(
        <div
          ref={panelRef}
          role="menu"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
            if (!buttons.length) return;
            const position = buttons.indexOf(document.activeElement as HTMLButtonElement);
            const offset = e.key === "ArrowDown" ? 1 : -1;
            e.preventDefault();
            buttons[(position + offset + buttons.length) % buttons.length]?.focus();
          }}
          className="fixed z-[45] max-h-[calc(100dvh-1rem)] w-48 animate-fade-in overflow-y-auto rounded-xl border border-line bg-surface p-1 shadow-popover dark:border-line-dark dark:bg-surface-dark"
        >
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              title={item.disabled ? item.disabledReason : undefined}
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
                item.onSelect();
              }}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                item.disabled
                  ? "cursor-not-allowed text-ink-muted/50 dark:text-ink-dark-muted/40"
                  : item.danger
                    ? "text-danger hover:bg-danger-soft dark:hover:bg-danger/10"
                    : "text-ink hover:bg-bg dark:text-ink-dark dark:hover:bg-white/5"
              )}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
}
