"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { useShop } from "@/components/shop/ShopContext";
import { useToast } from "@/components/ui/Toaster";
import { useWriteGuard } from "@/hooks/useWriteGuard";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Card, Badge } from "@/components/ui/Primitives";
import { EmptyState, ErrorState, SkeletonRow } from "@/components/ui/States";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ExpenseForm, type ExpenseFormValues } from "./ExpenseForm";
import { ExpensesTrashModal } from "./ExpensesTrashModal";
import { IconDownload, IconEdit, IconPlus, IconReceipt, IconSearch, IconTrash } from "@/components/ui/Icons";
import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_METHODS, type Expense } from "@/lib/types";
import { expensePaymentMethodLabel } from "@/lib/expensePayments";
import { formatCurrency, formatDate } from "@/lib/utils";
import { exportToExcel } from "@/lib/export";
import { reportMonthKey } from "@/lib/reportingPeriod";

const DATE_FILTER_CLASS =
  "block h-11 min-w-0 px-1.5 text-base font-normal tracking-tight [&::-webkit-calendar-picker-indicator]:m-0 [&::-webkit-calendar-picker-indicator]:p-0 [&::-webkit-datetime-edit]:p-0 sm:px-2 sm:text-sm sm:tracking-normal";

export function ExpensesPageClient() {
  const supabase = createClient();
  const { toast } = useToast();
  const { shopId, isAdmin } = useShop();
  const { readOnly } = useWriteGuard();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);

  async function load() {
    setLoading(true);
    setError(false);
    const { data, error: err } = await readAllRows<Expense>((from, to) =>
      supabase.from("expenses").select("*").is("deleted_at", null)
        .order("expense_date", { ascending: false }).order("id", { ascending: false }).range(from, to)
    );
    if (err) setError(true);
    else setExpenses(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return expenses.filter((e) => {
      const matchesQuery = [e.description, e.category, e.spent_by ?? ""].some((value) => value.toLowerCase().includes(q));
      const matchesCategory = !category || e.category === category;
      const matchesPayment = !paymentMethod || (e.payment_method ?? "unrecorded") === paymentMethod;
      const matchesFrom = !dateFrom || e.expense_date >= dateFrom;
      const matchesTo = !dateTo || e.expense_date <= dateTo;
      return matchesQuery && matchesCategory && matchesPayment && matchesFrom && matchesTo;
    });
  }, [expenses, query, category, paymentMethod, dateFrom, dateTo]);

  const categories = useMemo(() => Array.from(new Set([
    ...EXPENSE_CATEGORIES, ...expenses.map((expense) => expense.category),
  ])), [expenses]);
  const hasFilters = Boolean(query || category || paymentMethod || dateFrom || dateTo);
  const monthKey = reportMonthKey();
  const totalThisMonth = expenses
    .filter((e) => e.expense_date.slice(0, 7) === monthKey)
    .reduce((sum, e) => sum + e.amount_cents, 0);
  const totalFiltered = filtered.reduce((sum, e) => sum + e.amount_cents, 0);

  function openExpense(expense: Expense | null = null) {
    setEditing(expense);
    setFormOpen(true);
  }

  async function handleSubmit(values: ExpenseFormValues) {
    if (readOnly) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const payload = {
      category: values.category,
      description: values.description.trim(),
      amount_cents: Math.round((parseFloat(values.amount || "0") || 0) * 100),
      expense_date: values.expense_date,
      spent_by: values.spent_by.trim() || null,
      payment_method: values.payment_method || null,
    };

    if (editing) {
      const { error: err } = await supabase.from("expenses").update(payload).eq("id", editing.id);
      if (err) {
        toast({ title: "No se pudo actualizar", description: err.message, variant: "danger" });
        return;
      }
      toast({ title: "Gasto actualizado", variant: "success" });
    } else {
      const { error: err } = await supabase
        .from("expenses")
        .insert({ ...payload, owner_id: user.id, shop_id: shopId });
      if (err) {
        toast({ title: "No se pudo registrar el gasto", description: err.message, variant: "danger" });
        return;
      }
      toast({ title: "Gasto registrado", variant: "success" });
    }

    setFormOpen(false);
    setEditing(null);
    load();
  }

  async function handleDelete() {
    if (!deleting || readOnly || !isAdmin) return;
    const { error: err } = await supabase
      .from("expenses")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", deleting.id);
    if (err) {
      toast({ title: "No se pudo eliminar", description: err.message, variant: "danger" });
    } else {
      toast({ title: "Gasto movido a la papelera", variant: "success" });
      setExpenses((prev) => prev.filter((e) => e.id !== deleting.id));
    }
    setDeleting(null);
  }

  function handleExport() {
    const rows = filtered.map((e) => ({
      Fecha: formatDate(e.expense_date),
      Categoría: e.category,
      Descripción: e.description,
      "Quién hizo el gasto": e.spent_by ?? "Sin registrar",
      "Método de pago": expensePaymentMethodLabel(e.payment_method),
      Monto: e.amount_cents / 100,
    }));
    if (rows.length === 0) {
      toast({ title: "No hay gastos para exportar", variant: "danger" });
      return;
    }
    exportToExcel("gastos-danivo", "Gastos", rows);
    toast({ title: `${rows.length} gastos exportados`, variant: "success" });
  }

  function renderExpenseActions(expense: Expense) {
    if (readOnly) return null;
    return (
      <div className="flex shrink-0 items-center justify-end gap-1">
        <button
          type="button"
          onClick={() => openExpense(expense)}
          aria-label={`Editar gasto ${expense.description}`}
          title="Editar gasto"
          className="inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-2.5 text-sm font-semibold text-accent hover:bg-accent-50 dark:text-accent-400 dark:hover:bg-accent/15 lg:h-10 lg:min-w-10 lg:text-ink-muted"
        >
          <IconEdit width={16} height={16} aria-hidden />
          <span className="lg:hidden">Editar</span>
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setDeleting(expense)}
            aria-label={`Mover a papelera el gasto ${expense.description}`}
            title="Mover a papelera"
            className="grid h-11 w-11 place-items-center rounded-lg text-ink-muted hover:bg-danger-soft hover:text-danger dark:text-ink-dark-muted dark:hover:bg-danger/15 dark:hover:text-red-300 lg:h-10 lg:w-10"
          >
            <IconTrash width={16} height={16} aria-hidden />
          </button>
        )}
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Gastos"
        description="Compras y gastos del negocio."
        actions={
          <>
            <Button type="button" className="min-h-11 whitespace-nowrap" disabled={readOnly} onClick={() => openExpense()}>
              <IconPlus width={17} height={17} aria-hidden />
              Nuevo gasto
            </Button>
            <Button type="button" variant="secondary" className="h-11 min-w-11 px-2.5 sm:px-3" disabled={loading || error} onClick={handleExport} aria-label="Exportar gastos a Excel" title="Exportar Excel">
              <IconDownload width={16} height={16} aria-hidden />
              <span className="hidden sm:inline">Exportar</span>
            </Button>
            <Button type="button" variant="secondary" className="h-11 min-w-11 px-2.5 sm:px-3" onClick={() => setTrashOpen(true)} aria-label="Papelera de gastos" title="Papelera">
              <IconTrash width={16} height={16} aria-hidden />
              <span className="hidden sm:inline">Papelera</span>
            </Button>
          </>
        }
      />

      <div className="min-w-0 space-y-4 p-4 sm:p-6">
        <Card className="flex items-center justify-between gap-3 p-3.5 sm:p-5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-ink-muted dark:text-ink-dark-muted">Gastos del mes</p>
            <p className="mt-1 break-words text-2xl font-semibold tabular-nums">{loading || error ? "—" : formatCurrency(totalThisMonth)}</p>
          </div>
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent-50 text-accent dark:bg-accent/15 dark:text-accent-400">
            <IconReceipt width={19} height={19} aria-hidden />
          </span>
        </Card>

        <Card className="space-y-2.5 p-3 sm:p-4">
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_11rem_12rem_17rem] xl:items-end">
            <div className="relative min-w-0 sm:col-span-2 xl:col-span-1">
              <IconSearch width={16} height={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Descripción, categoría o persona"
                className="h-11 pl-9 text-base sm:text-sm"
                aria-label="Buscar gastos"
              />
            </div>
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-11 text-base sm:text-sm"
              aria-label="Filtrar por categoría"
            >
              <option value="">Todas las categorías</option>
              {categories.map((name) => <option key={name} value={name}>{name}</option>)}
            </Select>
            <Select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="h-11 text-base sm:text-sm"
              aria-label="Filtrar por método de pago"
            >
              <option value="">Todos los métodos</option>
              {EXPENSE_PAYMENT_METHODS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              <option value="unrecorded">Método sin registrar</option>
            </Select>
            <div className="grid grid-cols-2 gap-2 sm:col-span-2 xl:col-span-1">
              <label className="min-w-0 space-y-1 text-xs font-medium text-ink-muted dark:text-ink-dark-muted">
                <span>Desde</span>
                <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={DATE_FILTER_CLASS} />
              </label>
              <label className="min-w-0 space-y-1 text-xs font-medium text-ink-muted dark:text-ink-dark-muted">
                <span>Hasta</span>
                <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={DATE_FILTER_CLASS} />
              </label>
            </div>
          </div>
          {hasFilters && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {!loading && !error && (
                <p role="status" className="text-xs text-ink-muted dark:text-ink-dark-muted">
                  {filtered.length} {filtered.length === 1 ? "gasto" : "gastos"} · Total filtrado{" "}
                  <span className="font-semibold tabular-nums text-ink dark:text-ink-dark">{formatCurrency(totalFiltered)}</span>
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("");
                  setPaymentMethod("");
                  setDateFrom("");
                  setDateTo("");
                }}
                className="min-h-9 text-sm font-semibold text-accent hover:underline dark:text-accent-400"
              >
                Limpiar filtros
              </button>
            </div>
          )}
        </Card>

        {loading ? (
          <Card>{Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)}</Card>
        ) : error ? (
          <Card><ErrorState message="No pudimos cargar tus gastos." onRetry={load} /></Card>
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<IconReceipt width={22} height={22} />}
              title={hasFilters ? "No encontramos gastos" : "Aún no tienes gastos registrados"}
              description={hasFilters ? "Prueba otros filtros de búsqueda." : "Registra tu primera compra o gasto del negocio."}
              action={!hasFilters && (
                <Button size="sm" disabled={readOnly} onClick={() => openExpense()}>
                  <IconPlus width={16} height={16} aria-hidden />
                  Nuevo gasto
                </Button>
              )}
            />
          </Card>
        ) : (
          <>
            <ul aria-label="Gastos registrados" className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 lg:hidden">
              {filtered.map((expense) => (
                <li key={expense.id} className="min-w-0">
                  <Card className="flex h-full flex-col p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                      <Badge tone="neutral" className="max-w-full">
                        <span className="min-w-0 break-words">{expense.category}</span>
                      </Badge>
                      <time dateTime={expense.expense_date} className="text-xs text-ink-muted dark:text-ink-dark-muted">{formatDate(expense.expense_date)}</time>
                    </div>
                    <p className="mt-2.5 break-words text-sm font-semibold leading-relaxed">{expense.description}</p>
                    <dl className="mb-3 mt-2 grid grid-cols-2 gap-2 text-xs">
                      <div className="min-w-0">
                        <dt className="text-ink-muted dark:text-ink-dark-muted">Quién hizo el gasto</dt>
                        <dd className="break-words font-medium">{expense.spent_by ?? "Sin registrar"}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-ink-muted dark:text-ink-dark-muted">Método de pago</dt>
                        <dd className="break-words font-medium">{expensePaymentMethodLabel(expense.payment_method)}</dd>
                      </div>
                    </dl>
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 dark:border-line-dark">
                      <p className="min-w-0 break-words text-base font-semibold tabular-nums">{formatCurrency(expense.amount_cents)}</p>
                      {renderExpenseActions(expense)}
                    </div>
                  </Card>
                </li>
              ))}
            </ul>

            <Card className="hidden overflow-x-auto lg:block">
              <table aria-label="Gastos registrados" className="w-full min-w-[690px] text-sm">
                <thead className="bg-bg/60 dark:bg-white/[0.03]">
                  <tr className="border-b border-line text-left text-xs text-ink-muted dark:border-line-dark dark:text-ink-dark-muted">
                    <th scope="col" className="px-4 py-3 font-semibold">Fecha</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Categoría</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Descripción</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Quién hizo el gasto</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Método de pago</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Monto</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line dark:divide-line-dark">
                  {filtered.map((expense) => (
                    <tr key={expense.id}>
                      <td className="whitespace-nowrap px-4 py-3 text-ink-muted dark:text-ink-dark-muted">
                        <time dateTime={expense.expense_date}>{formatDate(expense.expense_date)}</time>
                      </td>
                      <td className="px-3 py-3"><Badge tone="neutral">{expense.category}</Badge></td>
                      <th scope="row" className="px-3 py-3 text-left font-medium [overflow-wrap:anywhere]">{expense.description}</th>
                      <td className="px-3 py-3 [overflow-wrap:anywhere]">{expense.spent_by ?? "Sin registrar"}</td>
                      <td className="px-3 py-3">{expensePaymentMethodLabel(expense.payment_method)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">{formatCurrency(expense.amount_cents)}</td>
                      <td className="px-3 py-3">{renderExpenseActions(expense)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )}
      </div>

      {formOpen && (
        <ExpenseForm
          key={editing?.id ?? "new"}
          open
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSubmit={handleSubmit}
          expense={editing}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title="Mover a la papelera"
        description={`¿Mover "${deleting?.description}" a la papelera? Puedes restaurarlo después desde ahí.`}
        confirmLabel="Mover a papelera"
      />

      <ExpensesTrashModal
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        isAdmin={isAdmin}
        onRestored={load}
      />
    </div>
  );
}
