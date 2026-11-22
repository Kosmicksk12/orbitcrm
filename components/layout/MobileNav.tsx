"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ITEMS } from "./Sidebar";

export function MobileNav() {
  const pathname = usePathname();
  const items = NAV_ITEMS.filter((i) => i.href !== "/settings" && i.href !== "/cash");

  return (
    <nav
      className="dashboard-mobile-nav no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-surface dark:border-line-dark dark:bg-surface-dark md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      aria-label="Navegación principal"
    >
      {items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/") ||
          (pathname === "/cash" && item.href === "/dashboard");
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-[10px] font-semibold transition-colors min-[360px]:text-[11px]",
              active ? "text-accent dark:text-accent-400" : "text-ink-muted dark:text-ink-dark-muted"
            )}
          >
            <span
              className={cn(
                "flex h-7 w-10 max-w-full items-center justify-center rounded-lg",
                active && "bg-accent-50 dark:bg-accent/20"
              )}
            >
              <Icon width={20} height={20} />
            </span>
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
