import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { Card, Badge } from "@/components/ui/Primitives";
import { EmptyState } from "@/components/ui/States";
import { IconArrowLeft, IconBox, IconCart, IconDeal, IconPlus, IconReceipt, IconTrendingUp, IconUsers, IconWrench } from "@/components/ui/Icons";
import { ORDER_STATUSES, type Expense, type OrderStatus, type Sale, type SaleItem, type ServiceOrder } from "@/lib/types";
import { resolveAccess, type SubscriptionStatus } from "@/lib/subscription";
import { cn, formatCurrency, formatRelativeTime, getOrderBalance } from "@/lib/utils";
import { reportMonthKey, reportRange, shiftReportMonth } from "@/lib/reportingPeriod";
import { summarizeFinances } from "@/lib/financialSummary";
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

type ReportSale = Pick<Sale, "created_at" | "total_cents"> & {
  sale_items: Pick<SaleItem, "unit_cost_cents" | "quantity">[];
};
type ReportExpense = Pick<Expense, "expense_date" | "amount_cents">;

const SUMMARY_ANCHOR = "#resumen-mensual";

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

function groupByMonth<Row>(rows: Row[], monthFor: (row: Row) => string) {
  const months = new Map<string, Row[]>();
  for (const row of rows) {
    const key = monthFor(row);
    const month = months.get(key);
    if (month) month.push(row);
    else months.set(key, [row]);
  }
  return months;
}

function MetricGrid({
  metrics,
}: {
  metrics: {
    label: string;
    value: string | number;
    icon: typeof IconWrench;
    href?: string;
    alert?: boolean;
  }[];
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-2.5 sm:gap-4", metrics.length === 6 ? "lg:grid-cols-3" : "xl:grid-cols-4")}>
      {metrics.map(({ label, value, icon: Icon, href, alert }) => {
        const content = (
          <Card className={cn("h-full p-3 sm:p-4", href && "transition-colors hover:border-accent/40 dark:hover:border-accent-400/40")}>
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
        );
        return href
          ? <Link key={label} href={href} className="min-w-0 rounded-2xl">{content}</Link>
          : <div key={label} className="min-w-0">{content}</div>;
      })}
    </div>
  );
}

export default async function DashboardPage(
  props: {
    searchParams?: Promise<{ month?: string | string[]; year?: string | string[] }>;
  }
) {
  const searchParams = await props.searchParams;
  const supabase = await createClient();
  const currentMonth = reportMonthKey();
  const currentYear = currentMonth.slice(0, 4);
  const requestedMonth = searchParams?.month;
  const requestedYear = searchParams?.year;
  const isAnnual = typeof requestedYear === "string";
  const monthKey = typeof requestedMonth === "string" &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) &&
    requestedMonth >= "0001-01" &&
    requestedMonth <= currentMonth
      ? requestedMonth
      : currentMonth;
  const yearKey = isAnnual && /^\d{4}$/.test(requestedYear) && requestedYear >= "0001" && requestedYear <= currentYear
    ? requestedYear
    : currentYear;
  const { start, end, startDate, endDate } = reportRange(isAnnual ? `${yearKey}-01` : monthKey, isAnnual ? 12 : 1);

  const [
    { data, error: ordersError },
    { data: inventory, error: inventoryError },
    { data: salesData, error: salesError },
    { data: expensesData, error: expensesError },
    { data: shopRow },
    { count: memberCount },
    { count: inviteCount },
  ] = await Promise.all([
    readAllRows<ServiceOrder>((from, to) => supabase.from("service_orders").select("*")
      .is("deleted_at", null).order("created_at", { ascending: false }).order("id", { ascending: false }).range(from, to)),
    supabase.from("inventory_products").select("stock_qty, low_stock_threshold"),
    readAllRows<ReportSale>((from, to) => supabase.from("sales").select("created_at, total_cents, sale_items(*)")
      .gte("created_at", start).lt("created_at", end).order("created_at").order("id").range(from, to)),
    readAllRows<ReportExpense>((from, to) => supabase.from("expenses").select("expense_date, amount_cents").is("deleted_at", null)
      .gte("expense_date", startDate).lt("expense_date", endDate).order("expense_date").order("id").range(from, to)),
    supabase.from("shops").select("name, subscription_status, trial_ends_at").maybeSingle(),
    supabase.from("shop_members").select("user_id", { count: "exact", head: true }),
    supabase.from("shop_invites").select("id", { count: "exact", head: true }),
  ]);

  if (ordersError || inventoryError || salesError || expensesError) {
    throw new Error("No se pudieron cargar los indicadores del taller.");
  }

  const sales = salesData ?? [];
  const expenses = expensesData ?? [];
  const orders = data ?? [];
  const lowStockCount = (inventory ?? []).filter((p) => p.stock_qty <= p.low_stock_threshold).length;

  const onboarding = {
    named: !!shopRow?.name?.trim(),
    hasOrder: orders.length > 0,
    hasProduct: (inventory ?? []).length > 0,
    hasTeam: (memberCount ?? 1) > 1 || (inviteCount ?? 0) > 0,
  };

  const canCreateOrder = resolveAccess({
    status: (shopRow?.subscription_status as SubscriptionStatus | undefined) ?? "active",
    trialEndsAt: shopRow?.trial_ends_at ?? "",
  }).writable;

  const activeOrders = orders.filter((o) => o.status !== "entregado" && o.status !== "pagada");
  const startTime = Date.parse(start);
  const endTime = Date.parse(end);
  const ordersInPeriod = orders.filter((order) => {
    const time = Date.parse(order.created_at);
    return time >= startTime && time < endTime;
  });
  const finance = summarizeFinances(ordersInPeriod, sales, expenses);
  const outstandingBalance = orders.reduce((sum, order) => sum + getOrderBalance(order), 0);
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
      href: "/orders?saldo=pendiente",
      alert: outstandingBalance > 0,
    },
    { label: "Stock bajo", value: lowStockCount, icon: IconBox, href: "/inventory", alert: lowStockCount > 0 },
  ];

  const monthStats = [
    { label: "Ventas de reparaciones", value: formatCurrency(finance.repairSales), icon: IconWrench, href: "/orders" },
    { label: "Ventas de accesorios", value: formatCurrency(finance.accessorySales), icon: IconCart, href: "/sales" },
    { label: "Margen de reparaciones", value: formatCurrency(finance.repairMargin), icon: IconTrendingUp, href: "/orders" },
    { label: "Gastos", value: formatCurrency(finance.totalExpenses), icon: IconReceipt, href: "/expenses" },
  ];
  const yearStats = [
    { label: "Ventas totales", value: formatCurrency(finance.totalSales), icon: IconDeal },
    { label: "Resultado estimado", value: formatCurrency(finance.netResult), icon: IconTrendingUp, alert: finance.netResult < 0 },
    { label: "Gastos registrados", value: formatCurrency(finance.totalExpenses), icon: IconReceipt },
    { label: "Ventas de reparaciones", value: formatCurrency(finance.repairSales), icon: IconWrench },
    { label: "Ventas de accesorios", value: formatCurrency(finance.accessorySales), icon: IconCart },
    { label: "Costos registrados", value: formatCurrency(finance.totalCosts), icon: IconBox },
  ];
  const annualBreakdown = isAnnual ? (() => {
    const ordersByMonth = groupByMonth(ordersInPeriod, (order) => reportMonthKey(order.created_at));
    const salesByMonth = groupByMonth(sales, (sale) => reportMonthKey(sale.created_at));
    const expensesByMonth = groupByMonth(expenses, (expense) => expense.expense_date.slice(0, 7));
    return MONTH_NAMES.map((label, index) => {
      const key = `${yearKey}-${String(index + 1).padStart(2, "0")}`;
      return {
        label,
        ...summarizeFinances(ordersByMonth.get(key) ?? [], salesByMonth.get(key) ?? [], expensesByMonth.get(key) ?? []),
      };
    });
  })() : [];

  const monthLabel = formatMonthLabel(monthKey);
  const periodName = isAnnual ? "Año" : "Mes";
  const periodLabel = isAnnual ? yearKey : monthLabel;
  const isCurrentPeriod = isAnnual ? yearKey === currentYear : monthKey === currentMonth;
  const canGoBack = isAnnual ? yearKey > "0001" : monthKey > "0001-01";
  const yearForYearView = isAnnual ? yearKey : monthKey.slice(0, 4);
  const monthForMonthView = isAnnual && monthKey.slice(0, 4) !== yearKey ? `${yearKey}-12` : monthKey;
  const monthlyHref = (key: string) => `/dashboard${key === currentMonth ? "" : `?month=${key}`}${SUMMARY_ANCHOR}`;
  const annualHref = (key: string) => `/dashboard?year=${key}${SUMMARY_ANCHOR}`;
  const earlierHref = isAnnual ? annualHref(String(Number(yearKey) - 1).padStart(4, "0")) : monthlyHref(shiftReportMonth(monthKey, -1));
  const laterHref = isAnnual ? annualHref(String(Number(yearKey) + 1).padStart(4, "0")) : monthlyHref(shiftReportMonth(monthKey, 1));
  const periodControlClass = "grid h-10 w-10 shrink-0 place-items-center text-ink-muted transition-colors hover:bg-bg hover:text-ink dark:text-ink-dark-muted dark:hover:bg-white/5 dark:hover:text-ink-dark";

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
        <div className="flex flex-wrap items-center gap-2">
          {canCreateOrder && (
          <Link
            href="/orders?nueva=1"
            className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg bg-white px-4 text-sm font-semibold text-accent-700 transition-colors hover:bg-accent-50"
          >
            <IconPlus width={18} height={18} aria-hidden />
            Nueva orden
          </Link>
          )}
          <Link href="/cash" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg border border-white/30 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10">
            <IconDeal width={17} height={17} aria-hidden />
            Caja diaria
          </Link>
        </div>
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

      <section id="resumen-mensual" aria-labelledby="financial-heading" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="financial-heading" className="font-display text-lg font-semibold tracking-tight">
            {isAnnual ? "Resumen anual" : "Resumen mensual"}
          </h2>
          <nav aria-label="Tipo de período" className="inline-flex shrink-0 rounded-lg border border-line bg-bg p-0.5 dark:border-line-dark dark:bg-bg-dark">
            {[
              { label: "Mes", href: monthlyHref(monthForMonthView), active: !isAnnual },
              { label: "Año", href: annualHref(yearForYearView), active: isAnnual },
            ].map(({ label, href, active }) => (
              <a
                key={label}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-md px-3 text-sm font-semibold transition-colors",
                  active
                    ? "bg-surface text-accent shadow-card dark:bg-surface-dark dark:text-accent-400"
                    : "text-ink-muted hover:text-ink dark:text-ink-dark-muted dark:hover:text-ink-dark"
                )}
              >
                {label}
              </a>
            ))}
          </nav>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center overflow-hidden rounded-lg border border-line bg-surface dark:border-line-dark dark:bg-surface-dark">
              {canGoBack ? (
                <a href={earlierHref} className={cn(periodControlClass, "focus-visible:outline-offset-[-2px]")} aria-label={`${periodName} anterior`}>
                  <IconArrowLeft width={16} height={16} aria-hidden />
                </a>
              ) : (
                <span className={cn(periodControlClass, "pointer-events-none opacity-40")} aria-hidden="true">
                  <IconArrowLeft width={16} height={16} />
                </span>
              )}
              <span className={cn("px-1 text-center text-sm font-semibold tabular-nums", isAnnual ? "min-w-16" : "min-w-28")}>{periodLabel}</span>
              {!isCurrentPeriod ? (
                <a href={laterHref} className={cn(periodControlClass, "focus-visible:outline-offset-[-2px]")} aria-label={`${periodName} siguiente`}>
                  <IconArrowLeft width={16} height={16} className="rotate-180" aria-hidden />
                </a>
              ) : (
                <span className={cn(periodControlClass, "pointer-events-none opacity-40")} aria-hidden="true">
                  <IconArrowLeft width={16} height={16} className="rotate-180" />
                </span>
              )}
            </div>
            {!isCurrentPeriod && (
              <a href={isAnnual ? annualHref(currentYear) : monthlyHref(currentMonth)} className="inline-flex min-h-10 items-center px-1 text-sm font-semibold text-accent hover:underline dark:text-accent-400">
                {periodName} actual
              </a>
            )}
          </div>
          {!isAnnual && <MonthCloseExport monthKey={monthKey} monthLabel={monthLabel} />}
        </div>

        <MetricGrid metrics={isAnnual ? yearStats : monthStats} />
        {isAnnual && (
          <>
            <p className="text-sm text-ink-muted dark:text-ink-dark-muted">
              El resultado estimado resta los costos y gastos registrados al valor de las ventas y las órdenes ingresadas en el año.
            </p>
            <Card className="overflow-hidden">
              <h3 id="annual-breakdown-title" className="border-b border-line px-3 py-3 font-display text-base font-semibold dark:border-line-dark sm:px-4">
                Ventas y resultado por mes
              </h3>
              <table aria-labelledby="annual-breakdown-title" className="w-full table-fixed text-sm tabular-nums">
                <thead className="bg-bg/60 text-xs text-ink-muted dark:bg-white/[0.03] dark:text-ink-dark-muted">
                  <tr>
                    <th scope="col" className="px-2 py-2.5 text-left font-semibold sm:px-4">Mes</th>
                    <th scope="col" className="px-2 py-2.5 text-right font-semibold sm:px-4">Ventas</th>
                    <th scope="col" className="px-2 py-2.5 text-right font-semibold sm:px-4">Resultado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line dark:divide-line-dark">
                  {annualBreakdown.map((row) => (
                    <tr key={row.label}>
                      <th scope="row" className="break-words px-2 py-2.5 text-left font-medium sm:px-4">{row.label}</th>
                      <td className="break-words px-2 py-2.5 text-right sm:px-4">{formatCurrency(row.totalSales)}</td>
                      <td className={cn("break-words px-2 py-2.5 text-right font-semibold sm:px-4", row.netResult < 0 && "text-danger dark:text-red-300")}>
                        {formatCurrency(row.netResult)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )}
      </section>

      <OnboardingChecklist {...onboarding} />
    </div>
  );
}
