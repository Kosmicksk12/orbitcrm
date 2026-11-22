import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { PageHeader } from "@/components/layout/PageHeader";
import { DailyCashExport } from "@/components/dashboard/DailyCashExport";
import { CashRegister } from "@/components/dashboard/CashRegister";
import { Badge, Card } from "@/components/ui/Primitives";
import { Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { cn, formatCurrency, formatDate } from "@/lib/utils";
import { isReportDateKey, reportDateKey, reportDayRange } from "@/lib/reportingPeriod";
import { summarizeDailyCash } from "@/lib/dailyCash";
import { CASH_SESSION_COLUMNS, formatCashAmount, type CashSession } from "@/lib/cashRegister";
import { isMissingOrderPayments, ORDER_PAYMENTS_SETUP_MESSAGE } from "@/lib/orderPayments";
import type { Expense, OrderPayment, Sale } from "@/lib/types";

export const metadata = { title: "Caja diaria" };

export default async function CashPage({ searchParams }: {
  searchParams: Promise<{ date?: string | string[] }>;
}) {
  const { date } = await searchParams;
  const today = reportDateKey();
  const day = typeof date === "string" && isReportDateKey(date) && date <= today ? date : today;
  const { start, end } = reportDayRange(day);
  const supabase = await createClient();
  const [payments, sales, expenses, session, history] = await Promise.all([
    readAllRows<Pick<OrderPayment, "id" | "order_number" | "payment_method" | "amount_cents" | "reverses_id">>((from, to) =>
      supabase.from("order_payments").select("id, order_number, payment_method, amount_cents, reverses_id")
        .eq("payment_date", day).order("created_at", { ascending: false }).order("id").range(from, to)
    ),
    readAllRows<Pick<Sale, "id" | "client_name" | "payment_method" | "total_cents">>((from, to) =>
      supabase.from("sales").select("id, client_name, payment_method, total_cents")
        .gte("created_at", start).lt("created_at", end).order("created_at", { ascending: false }).order("id").range(from, to)
    ),
    readAllRows<Expense>((from, to) =>
      supabase.from("expenses").select("*").is("deleted_at", null)
        .eq("expense_date", day).order("created_at", { ascending: false }).order("id").range(from, to)
    ),
    supabase.from("daily_cash_sessions").select(CASH_SESSION_COLUMNS).eq("cash_date", day).maybeSingle<CashSession>(),
    supabase.from("daily_cash_sessions").select("cash_date, closed_at, opening_cents, counted_cents")
      .order("cash_date", { ascending: false }).limit(10),
  ]);

  if (payments.error || sales.error || expenses.error) {
    return (
      <>
        <PageHeader title="Caja diaria" />
        <div className="p-4 sm:p-6">
          <Card className="p-4 text-sm">
            <p role="alert">{isMissingOrderPayments(payments.error) ? ORDER_PAYMENTS_SETUP_MESSAGE : "No pudimos cargar todos los movimientos del día."}</p>
          </Card>
        </div>
      </>
    );
  }

  const report = summarizeDailyCash(payments.data ?? [], sales.data ?? [], expenses.data ?? []);
  const stats = [
    { label: "Cobros de reparaciones", amount: report.repairs },
    { label: "Ventas de accesorios", amount: report.accessories },
    { label: "Gastos registrados", amount: report.totalExpenses },
    { label: "Flujo neto registrado", amount: report.net },
  ];

  return (
    <>
      <PageHeader title="Caja diaria" description={formatDate(day)} actions={<DailyCashExport day={day} report={report} />} />
      <div className="mx-auto max-w-screen-xl space-y-4 p-4 sm:p-6">
        <form action="/cash" method="get" className="flex flex-wrap items-end gap-2">
          <label className="block min-w-0 flex-1 text-sm font-medium sm:max-w-[15rem]">
            Fecha de caja
            <Input className="mt-1 block h-11 min-w-0 text-base sm:text-sm" name="date" type="date" defaultValue={day} max={today} min="0001-01-01" required />
          </label>
          <Button type="submit" className="h-11 shrink-0">Ver día</Button>
        </form>

        {session.error ? (
          <Card className="p-4 text-sm">
            <h2 className="mb-1 font-display text-lg font-semibold">Control de efectivo</h2>
            <p role="status" className="text-ink-muted dark:text-ink-dark-muted">
              {session.error.code === "PGRST205" || session.error.code === "42P01"
                ? "El registro de apertura y cierre estará disponible después de actualizar Supabase."
                : "No pudimos consultar la apertura y el cierre de esta fecha. Vuelve a cargar la página."}
            </p>
          </Card>
        ) : (
          <CashRegister key={day} day={day} session={session.data} cashReceived={report.cashReceived}
            cashSpent={report.cashSpent} unclassifiedCount={report.unclassifiedCount} />
        )}

        {!!history.data?.length && (
          <Card className="p-4 sm:p-5">
            <details>
              <summary className="cursor-pointer font-display text-base font-semibold">Registros recientes de caja</summary>
              <ul className="mt-2 divide-y divide-line dark:divide-line-dark">
                {history.data.map((entry) => (
                  <li key={entry.cash_date}>
                    <Link href={`/cash?date=${entry.cash_date}`} aria-current={entry.cash_date === day ? "date" : undefined}
                      prefetch={false} className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2 text-sm hover:bg-bg dark:hover:bg-white/5">
                      <time dateTime={entry.cash_date} className="font-semibold text-accent dark:text-accent-400">{formatDate(entry.cash_date)}</time>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs tabular-nums text-ink-muted dark:text-ink-dark-muted">
                          {entry.counted_cents === null ? `Base ${formatCashAmount(entry.opening_cents)}` : `Conteo ${formatCashAmount(entry.counted_cents)}`}
                        </span>
                        <Badge tone={entry.closed_at ? "success" : "accent"} dot={false}>{entry.closed_at ? "Cerrada" : "Abierta"}</Badge>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          </Card>
        )}

        <dl className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
          {stats.map((stat) => (
            <div key={stat.label} className="min-w-0">
              <Card className="h-full p-3 sm:p-4">
                <dt className="text-xs font-medium text-ink-muted dark:text-ink-dark-muted sm:text-sm">{stat.label}</dt>
                <dd className={cn("mt-2 break-words text-lg font-semibold tabular-nums sm:text-2xl", stat.amount < 0 && "text-danger dark:text-red-300")}>
                  {formatCurrency(stat.amount)}
                </dd>
              </Card>
            </div>
          ))}
        </dl>
        <p className="text-sm text-ink-muted dark:text-ink-dark-muted">
          El flujo neto suma los abonos fechados y las ventas del día, y descuenta las reversiones de abonos y los gastos registrados.
        </p>

        <Card className="overflow-hidden">
          <h2 id="cash-methods" className="border-b border-line px-3 py-3 font-display text-base font-semibold dark:border-line-dark sm:px-4">Cobros por método de pago</h2>
          <table aria-labelledby="cash-methods" className="w-full table-fixed tabular-nums">
            <thead className="bg-bg/60 text-xs text-ink-muted dark:bg-white/5 dark:text-ink-dark-muted">
              <tr>
                <th scope="col" className="px-2 py-2.5 text-left sm:px-4">Método</th>
                <th scope="col" className="break-words px-2 py-2.5 text-right sm:px-4">Reparación</th>
                <th scope="col" className="break-words px-2 py-2.5 text-right sm:px-4">Accesorios</th>
                <th scope="col" className="px-2 py-2.5 text-right sm:px-4">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-xs dark:divide-line-dark sm:text-sm">
              {report.methods.map((method) => (
                <tr key={method.id ?? "unrecorded"}>
                  <th scope="row" className="break-words px-2 py-2.5 text-left font-medium sm:px-4">{method.label}</th>
                  <td className="break-words px-2 py-2.5 text-right sm:px-4">{formatCurrency(method.repairs)}</td>
                  <td className="break-words px-2 py-2.5 text-right sm:px-4">{formatCurrency(method.accessories)}</td>
                  <td className="break-words px-2 py-2.5 text-right font-semibold sm:px-4">{formatCurrency(method.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card className="p-3 sm:p-4">
          <h2 className="font-display text-base font-semibold">Movimientos del día</h2>
          {report.movements.length === 0 ? (
            <p className="mt-2 text-sm text-ink-muted dark:text-ink-dark-muted">Sin movimientos registrados en esta fecha.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line dark:divide-line-dark">
              {report.movements.map((movement) => (
                <li key={`${movement.kind}:${movement.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">{movement.description}</p>
                    <p className="break-words text-xs text-ink-muted dark:text-ink-dark-muted">
                      {movement.kind} · {movement.methodLabel}{movement.spentBy && ` · ${movement.spentBy}`}
                    </p>
                  </div>
                  <Badge tone={movement.amount < 0 ? "warning" : "success"} dot={false} className="break-words tabular-nums">
                    {formatCurrency(movement.amount)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
