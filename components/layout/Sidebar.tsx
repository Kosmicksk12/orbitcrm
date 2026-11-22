"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/ui/Logo";
import {
  IconBox,
  IconBuilding,
  IconCart,
  IconDashboard,
  IconDeal,
  IconReceipt,
  IconSettings,
  IconUsers,
  IconWrench,
} from "@/components/ui/Icons";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Panel", icon: IconDashboard },
  { href: "/orders", label: "Órdenes", icon: IconWrench },
  { href: "/sales", label: "Ventas", icon: IconCart },
  { href: "/expenses", label: "Gastos", icon: IconReceipt },
  { href: "/cash", label: "Caja diaria", icon: IconDeal },
  { href: "/clients", label: "Clientes", icon: IconUsers },
  { href: "/inventory", label: "Inventario", icon: IconBox },
  { href: "/settings", label: "Ajustes", icon: IconSettings },
];

export function Sidebar({ shopName }: { shopName: string }) {
  const pathname = usePathname();

  return (
    <aside className="no-print sticky top-[env(safe-area-inset-top)] hidden h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-52 shrink-0 self-start border-r border-white/10 bg-nav text-white dark:bg-nav-dark md:flex md:flex-col xl:w-60">
      <Link href="/dashboard" className="flex h-16 shrink-0 items-center gap-3 border-b border-white/10 px-5">
        <Logo size={33} />
        <span className="font-display text-lg font-bold tracking-tight">Danivo CRM</span>
      </Link>

      <nav aria-label="Navegación principal" className="flex-1 space-y-1 overflow-y-auto p-3 pt-5">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group flex min-h-11 items-center gap-3 rounded-lg border border-transparent px-3 text-sm font-medium transition-colors",
                active
                  ? "border-white/10 bg-white/10 text-white"
                  : "text-slate-300 hover:bg-white/5 hover:text-white"
              )}
            >
              <Icon
                width={18}
                height={18}
                className={cn(
                  "shrink-0",
                  active ? "text-blue-300" : "text-slate-400 group-hover:text-white"
                )}
              />
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <Link href="/settings" className="flex min-w-0 items-center gap-3 rounded-lg p-2 transition-colors hover:bg-white/5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white/10 text-blue-200">
            <IconBuilding width={17} height={17} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold" title={shopName}>{shopName}</span>
            <span className="block text-xs text-slate-400">Ajustes del taller</span>
          </span>
        </Link>
      </div>
    </aside>
  );
}

export { NAV_ITEMS };
