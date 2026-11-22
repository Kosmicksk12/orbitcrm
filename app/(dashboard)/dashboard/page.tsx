import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, Badge } from "@/components/ui/Primitives";
import { EmptyState } from "@/components/ui/States";
import { IconArrowLeft, IconBox, IconCart, IconDeal, IconPlus, IconReceipt, IconTrendingUp, IconUsers, IconWrench } from "@/components/ui/Icons";
import { ORDER_STATUSES, type Expense, type OrderStatus, type Sale, type ServiceOrder } from "@/lib/types";
import { resolveAccess, type SubscriptionStatus } from "@/lib/subscription";
import { cn, formatCurrency, formatRelativeTime } from "@/lib/utils";
import { MonthCloseExport } from "@/components/dashboard/MonthCloseExport";
import { OnboardingChecklist } from "@/components/dashboard/OnboardingChecklist";

export const metadata = { title: "Panel" };

const STATUS_STYLE = {
  recibido: { bar: "bg-slate-400", tone: "neutral" },
  diagnostico: { bar: "bg-blue-500", tone: "accent" },
  en_reparacion: { bar: "bg-amber-500", tone: "warning" },
  listo: { bar: "bg-teal-500", tone: "success" },
  entregado: { bar: "bg-emerald-500", tone: "success" },
  pagada: { bar: "bg-emerald-700 dark:bg-emerald-300", tone: "success" },
} as const satisfies Record<OrderStatus, { bar: string; tone: string }>;

const MONTH_NAMES = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function shiftMonth(monthKey: string, delta: number): string {
  const d = new Date(`${monthKey}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

function MetricGrid({
  metrics,
}: {
  metrics: {
    label: string;
    value: string | number;
    icon: typeof IconWrench;
    href: string;
    alert?: boolean;
  }[];
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
      {metrics.map(({ label, value, icon: Icon, href, alert }) => (
        <Link key={label} href={href} className="min-w-0 rounded-2xl">
          <Card className="h-full p-3 transition-colors hover:border-accent/40 dark:hover:border-accent-400/40 sm:p-4">
            <div className="flex items-center gap-2.5">
              <span className={cn(
                "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
                alert
                  ? "bg-warning-soft text-warning dark:bg-amber-400/15 dark:text-amber-300"
                  : "bg-accent-50 text-accent dark:bg-accent/20 dark:text-accent-400"
              )}>
                <Icon width={16} height={16} aria-hidden />
              </span>
              <p className="text-xs font-medium leading-tight text-ink-muted dark:text-ink-dark-muted sm:text-sm">
                {label}
              </p>
            </div>
            <p className={cn(
              "mt-3 break-words text-lg font-semibold leading-tight tracking-tight tabular-nums sm:text-2xl",
              alert ? "text-warning dark:text-amber-300" : "text-ink dark:text-ink-dark"
            )}>
              {value}
            </p>
          </Card>
        </Link>
      ))}
    </div>
  );
}

export default async function DashboardPage(
  props: {
    searchParams?: Promise<{ month?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const supabase = await createClient();

  const [
    { data, error: ordersError },
    { data: inventory, error: inventoryError },
    { data: salesData, error: salesError },
    { data: expensesData, error: expensesError },
    { data: shopRow },
    { count: memberCount },
    { count: inviteCount },
  ] = await Promise.all([
    supabase.from("service_orders").select("*").is("deleted_at", null).order("created_at", { ascending: false }),
    supabase.from("inventory_products").select("stock_qty, low_stock_threshold"),
    supabase.from("sales").select("*").order("created_at", { ascending: false }),
    supabase.from("expenses").select("*").is("deleted_at", null).order("expense_date", { ascending: false }),
    supabase.from("shops").select("name, subscription_status, trial_ends_at").maybeSingle(),
    supabase.from("shop_members").select("user_id", { count: "exact", head: true }),
    supabase.from("shop_invites").select("id", { count: "exact", head: true }),
  ]);

  if (ordersError || inventoryError || salesError || expensesError) {
    throw new Error("No se pudieron cargar los indicadores del taller.");
  }

  const sales = (salesData ?? []) as Sale[];
  const expenses = (expensesData ?? []) as Expense[];
  const orders = (data ?? []) as ServiceOrder[];
  const lowStockCount = (inventory ?? []).filter((p) => p.stock_qty <= p.low_stock_threshold).length;

  const onboarding = {
    named: !!shopRow?.name?.trim(),
    hasOrder: orders.length > 0,
    hasProduct: (inventory ?? []).length > 0,
    hasTeam: (memberCount ?? 1) > 1 || (inviteCount ?? 0) > 0,
  };

  const currentMonthKey = new Date().toISOString().slice(0, 7);
  const requestedMonth = searchParams?.month;
  const monthKey =
    typeof requestedMonth === "string" &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) &&
    requestedMonth >= "0001-01" &&
    requestedMonth <= currentMonthKey
      ? requestedMonth
      : currentMonthKey;
  const isCurrentMonth = monthKey === currentMonthKey;
  const prevMonthKey = shiftMonth(monthKey, -1);
  const nextMonthKey = shiftMonth(monthKey, 1);
  const canCreateOrder = resolveAccess({
    status: (shopRow?.subscription_status as SubscriptionStatus | undefined) ?? "active",
    trialEndsAt: shopRow?.trial_ends_at ?? "",
  }).writable;

  const activeOrders = orders.filter((o) => o.status !== "entregado" && o.status !== "pagada");
  const ordersInMonth = orders.filter((o) => o.created_at.slice(0, 7) === monthKey);
  const salesInMonth = ordersInMonth.reduce((sum, o) => sum + o.total_cents, 0);
  const profitInMonth = ordersInMonth.reduce((sum, o) => sum + (o.total_cents - o.cost_cents), 0);
  const accessorySalesInMonth = sales
    .filter((s) => s.created_at.slice(0, 7) === monthKey)
    .reduce((sum, s) => sum + s.total_cents, 0);
  const expensesInMonth = expenses
    .filter((e) => e.expense_date.slice(0, 7) === monthKey)
    .reduce((sum, e) => sum + e.amount_cents, 0);
  const outstandingBalance = orders.reduce((sum, o) => sum + Math.max(0, o.total_cents - o.paid_cents), 0);
  const uniqueClients = new Set(orders.map((o) => o.client_phone)).size;
  const recentOrders = orders.slice(0, 5);

  const statusCounts = ORDER_STATUSES.map((s) => ({
    ...s,
    count: orders.filter((o) => o.status === s.id).length,
  }));
  const maxStatusCount = Math.max(1, ...statusCounts.map((s) => s.count));

  const currentStats = [
    { label: "Reparaciones activas", value: activeOrders.length, icon: IconWrench, href: "/orders" },
    { label: "Clientes", value: uniqueClients, icon: IconUsers, href: "/clients" },
    {
      label: "Saldo pendiente",
      value: formatCurrency(outstandingBalance),
      icon: IconDeal,
      href: "/orders",
      alert: outstandingBalance > 0,
    },
    { label: "Stock bajo", value: lowStockCount, icon: IconBox, href: "/inventory", alert: lowStockCount > 0 },
  ];

  const monthStats = [
    { label: "Ventas de reparaciones", value: formatCurrency(salesInMonth), icon: IconWrench, href: "/orders" },
    { label: "Ventas de accesorios", value: formatCurrency(accessorySalesInMonth), icon: IconCart, href: "/sales" },
    { label: "Margen de reparaciones", value: formatCurrency(profitInMonth), icon: IconTrendingUp, href: "/orders" },
    { label: "Gastos", value: formatCurrency(expensesInMonth), icon: IconReceipt, href: "/expenses" },
  ];

  const monthLabel = formatMonthLabel(monthKey);
  const monthControlClass = "grid h-10 w-10 shrink-0 place-items-center text-ink-muted transition-colors hover:bg-bg hover:text-ink dark:text-ink-dark-muted dark:hover:bg-white/5 dark:hover:text-ink-dark";

  return (
    <div className="mx-auto max-w-screen-2xl space-y-6 px-4 py-5 sm:px-6 sm:py-7 lg:space-y-7 xl:px-8">
      <section className="dashboard-intro flex flex-wrap items-end justify-between gap-x-8 gap-y-5 rounded-2xl border border-white/10 px-5 py-6 text-white sm:px-7 sm:py-8">
        <div className="min-w-0">
          <h1 className="break-words font-display text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
            {shopRow?.name?.trim() || "Panel del taller"}
          </h1>
          <p className="mt-2 text-sm text-slate-200 sm:text-base">
            Reparaciones, saldos e inventario de tu taller.
          </p>
        </div>
        {canCreateOrder && (
          <Link
            href="/orders?nueva=1"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-accent-700 transition-colors hover:bg-accent-50"
          >
            <IconPlus width={18} height={18} aria-hidden />
            Nueva orden
          </Link>
        )}
      </section>

      <section aria-labelledby="operacion-heading" className="space-y-3">
        <h2 id="operacion-heading" className="font-display text-lg font-semibold tracking-tight">Operación del taller</h2>
        <MetricGrid metrics={currentStats} />
      </section>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">
        <Card className="flex flex-col p-4 sm:p-5">
          <h2 className="font-display text-lg font-semibold tracking-tight">Órdenes por estado</h2>
          <dl className="mt-4 grid flex-1 auto-rows-fr gap-3.5">
            {statusCounts.map((s) => (
              <div key={s.id} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-2.5">
                <dt className="text-sm text-ink-muted dark:text-ink-dark-muted">{s.label}</dt>
                <dd className="h-2 overflow-hidden rounded-full bg-bg dark:bg-white/5" aria-hidden="true">
                  <div
                    className={cn("h-full rounded-full", STATUS_STYLE[s.id].bar)}
                    style={{ width: `${(s.count / maxStatusCount) * 100}%` }}
                  />
                </dd>
                <dd className="min-w-5 text-right text-sm font-semibold tabular-nums">{s.count}</dd>
              </div>
            ))}
          </dl>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3.5 dark:border-line-dark sm:px-5">
            <h2 className="font-display text-lg font-semibold tracking-tight">Órdenes recientes</h2>
            <Link href="/orders" className="inline-flex min-h-8 items-center gap-1.5 text-sm font-semibold text-accent hover:underline dark:text-accent-400">
              Ver todas
              <IconArrowLeft width={14} height={14} className="rotate-180" aria-hidden />
            </Link>
          </div>

          {recentOrders.length === 0 ? (
            <EmptyState
              icon={<IconWrench width={22} height={22} />}
              title="Sin órdenes todavía"
              description="Registra el primer equipo que ingresa al taller."
            />
          ) : (
            <ul className="divide-y divide-line dark:divide-line-dark">
              {recentOrders.map((order) => (
                <li key={order.id}>
                  <Link
                    href={`/orders?orden=${encodeURIComponent(order.id)}`}
                    className="flex min-w-0 items-center justify-between gap-2 px-4 py-3 transition-colors hover:bg-bg/70 focus-visible:outline-offset-[-2px] dark:hover:bg-white/5 sm:gap-3 sm:px-5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="hidden h-9 w-9 shrink-0 place-items-center rounded-lg bg-bg text-ink-muted dark:bg-white/5 dark:text-ink-dark-muted sm:grid lg:hidden xl:grid">
                        <IconWrench width={16} height={16} aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{order.client_name}</p>
                        <div className="min-w-0 text-xs text-ink-muted dark:text-ink-dark-muted xl:flex xl:items-center xl:gap-1.5">
                          <p className="truncate">
                            {order.order_number} · {[order.device_brand, order.device_model].filter(Boolean).join(" ") || "Sin equipo"}
                          </p>
                          <span className="hidden shrink-0 xl:inline" aria-hidden>·</span>
                          <p className="shrink-0">{formatRelativeTime(order.created_at)}</p>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-semibold tabular-nums">{formatCurrency(order.total_cents)}</span>
                      <Badge tone={STATUS_STYLE[order.status]?.tone}>
                        {ORDER_STATUSES.find((s) => s.id === order.status)?.label ?? order.status}
                      </Badge>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <section id="resumen-mensual" aria-labelledby="mes-heading" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="mes-heading" className="font-display text-lg font-semibold tracking-tight">Resumen mensual</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-line bg-surface dark:border-line-dark dark:bg-surface-dark">
              {monthKey > "0001-01" ? (
                <a href={`/dashboard?month=${prevMonthKey}#resumen-mensual`} className={cn(monthControlClass, "focus-visible:outline-offset-[-2px]")} aria-label="Mes anterior">
                  <IconArrowLeft width={16} height={16} aria-hidden />
                </a>
              ) : (
                <span className={cn(monthControlClass, "pointer-events-none opacity-40")} aria-hidden="true">
                  <IconArrowLeft width={16} height={16} />
                </span>
              )}
              <span className="min-w-28 px-1 text-center text-sm font-semibold tabular-nums">{monthLabel}</span>
              {!isCurrentMonth ? (
                <a href={`/dashboard?month=${nextMonthKey}#resumen-mensual`} className={cn(monthControlClass, "focus-visible:outline-offset-[-2px]")} aria-label="Mes siguiente">
                  <IconArrowLeft width={16} height={16} className="rotate-180" aria-hidden />
                </a>
              ) : (
                <span className={cn(monthControlClass, "pointer-events-none opacity-40")} aria-hidden="true">
                  <IconArrowLeft width={16} height={16} className="rotate-180" />
                </span>
              )}
            </div>
            {!isCurrentMonth && (
              <a href="/dashboard#resumen-mensual" className="inline-flex min-h-10 items-center px-1 text-sm font-semibold text-accent hover:underline dark:text-accent-400">
                Mes actual
              </a>
            )}
            <MonthCloseExport monthKey={monthKey} monthLabel={monthLabel} />
          </div>
        </div>
        <MetricGrid metrics={monthStats} />
      </section>

      <OnboardingChecklist {...onboarding} />
    </div>
  );
}
