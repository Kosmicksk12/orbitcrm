"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/Primitives";
import { Logo } from "@/components/ui/Logo";
import { IconBuilding, IconChevronDown, IconLogout, IconSettings } from "@/components/ui/Icons";
import { QuickPartsSearch } from "@/components/inventory/QuickPartsSearch";
import { NotificationBell } from "@/components/layout/NotificationBell";

export function Topbar({
  userEmail,
  userName,
  isPlatformAdmin = false,
}: {
  userEmail: string;
  userName: string;
  isPlatformAdmin?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const router = useRouter();
  const supabase = createClient();

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setOpen(false);
        menuButtonRef.current?.focus();
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onClickOutside);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function handleSignOut() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header
      className="no-print sticky top-[env(safe-area-inset-top)] z-30 flex h-16 items-center gap-2 border-b border-line bg-surface px-4 dark:border-line-dark dark:bg-surface-dark sm:px-6"
    >
      <Link href="/dashboard" className="mr-auto flex shrink-0 items-center gap-2 md:hidden">
        <Logo size={30} />
        <span className="font-display text-lg font-bold tracking-[-0.03em] text-ink dark:text-ink-dark">
          Danivo
        </span>
      </Link>

      <QuickPartsSearch />

      <div className="flex shrink-0 items-center gap-1 md:ml-auto md:gap-3">
        <NotificationBell />

        <div className="relative" ref={menuRef}>
          <button
            ref={menuButtonRef}
            onClick={() => setOpen((v) => !v)}
            className="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-1 hover:bg-bg dark:hover:bg-white/5 md:border md:border-line md:px-2 dark:md:border-line-dark"
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="Menú de usuario"
          >
            <Avatar name={userName || userEmail} size={30} />
            <span className="hidden max-w-36 truncate text-sm font-medium text-ink dark:text-ink-dark lg:inline">
              {userName || "Mi cuenta"}
            </span>
            <IconChevronDown width={14} height={14} className="hidden text-ink-muted dark:text-ink-dark-muted md:block" aria-hidden />
          </button>

          {open && (
            <div
              role="menu"
              className="absolute right-0 top-full mt-2 w-56 animate-slide-up rounded-xl border border-line bg-surface p-1.5 shadow-popover dark:border-line-dark dark:bg-surface-dark"
            >
              <div className="px-3 py-2 border-b border-line dark:border-line-dark mb-1">
                <p className="truncate text-sm font-medium text-ink dark:text-ink-dark">
                  {userName || "Tu cuenta"}
                </p>
                <p className="truncate text-xs text-ink-muted dark:text-ink-dark-muted">
                  {userEmail}
                </p>
              </div>
              <Link
                href="/settings"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink hover:bg-bg dark:text-ink-dark dark:hover:bg-white/5"
              >
                <IconSettings width={16} height={16} />
                Ajustes
              </Link>
              {isPlatformAdmin && (
                <Link
                  href="/admin"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink hover:bg-bg dark:text-ink-dark dark:hover:bg-white/5"
                >
                  <IconBuilding width={16} height={16} />
                  Panel de administración
                </Link>
              )}
              <button
                role="menuitem"
                onClick={handleSignOut}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm text-danger hover:bg-danger-soft dark:hover:bg-danger/10"
              >
                <IconLogout width={16} height={16} />
                Cerrar sesión
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
