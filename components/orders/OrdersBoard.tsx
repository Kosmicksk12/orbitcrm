"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { useShop } from "@/components/shop/ShopContext";
import { useToast } from "@/components/ui/Toaster";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Card, Badge } from "@/components/ui/Primitives";
import { EmptyState, ErrorState, Skeleton, SkeletonRow } from "@/components/ui/States";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { OrderForm, type OrderFormValues } from "./OrderForm";
import { OrderPaymentsModal } from "./OrderPaymentsModal";
import { OrdersTrashModal } from "./OrdersTrashModal";
import { WhatsAppLink } from "./WhatsAppLink";
import { ActionMenu } from "@/components/ui/ActionMenu";
import {
  IconDownload,
  IconDeal,
  IconLayoutGrid,
  IconList,
  IconPlus,
  IconPrinter,
  IconSearch,
  IconTrash,
  IconWrench,
} from "@/components/ui/Icons";
import { ORDER_STATUSES, PAYMENT_METHODS, type OrderStatus, type ServiceOrder } from "@/lib/types";
import { cn, formatCurrency, formatDate, getOrderBalance } from "@/lib/utils";
import { orderWhatsAppMessage } from "@/lib/whatsapp";
import { uploadOrderPhoto } from "@/lib/orderPhotos";
import { exportToExcel } from "@/lib/export";
import { useWriteGuard } from "@/hooks/useWriteGuard";
import { isMissingOrderPayments, ORDER_PAYMENTS_SETUP_MESSAGE, paymentAmountCents } from "@/lib/orderPayments";
import { isReportDateKey, reportDateKey } from "@/lib/reportingPeriod";

type View = "kanban" | "list";
type StatusFilter = OrderStatus | "todos";

type OrderFilters = {
  query: string;
  view: View;
  statusFilter: StatusFilter;
  dateFrom: string;
  dateTo: string;
  pendingOnly: boolean;
};

const DEFAULT_FILTERS: OrderFilters = {
  query: "",
  view: "list",
  statusFilter: "todos",
  dateFrom: "",
  dateTo: "",
  pendingOnly: false,
};

function readOrderFilters(key: string, view: View): OrderFilters {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? "null") as Partial<OrderFilters> | null;
    if (saved) {
      return {
        query: typeof saved.query === "string" ? saved.query : "",
        view: saved.view === "list" || saved.view === "kanban" ? saved.view : view,
        statusFilter: ORDER_STATUSES.find((status) => status.id === saved.statusFilter)?.id ?? "todos",
        dateFrom: typeof saved.dateFrom === "string" ? saved.dateFrom : "",
        dateTo: typeof saved.dateTo === "string" ? saved.dateTo : "",
        pendingOnly: saved.pendingOnly === true,
      };
    }
  } catch {
    // The filters still work if session storage is unavailable.
  }
  return { ...DEFAULT_FILTERS, view };
}

function saveOrderFilters(key: string, filters: OrderFilters) {
  try {
    sessionStorage.setItem(key, JSON.stringify(filters));
  } catch {
    // Keep the current filters in memory.
  }
}

const STATUS_ACCENT: Record<OrderStatus, string> = {
  recibido: "bg-ink-muted",
  diagnostico: "bg-accent",
  en_reparacion: "bg-warning",
  listo: "bg-success",
  entregado: "bg-success",
  pagada: "bg-success",
};

export function OrdersBoard({
  initialOrderId,
  startNewOrder,
  startWithPendingBalance,
}: {
  initialOrderId: string;
  startNewOrder: boolean;
  startWithPendingBalance: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  const { toast } = useToast();
  const { shopId, isAdmin } = useShop();
  const { readOnly } = useWriteGuard();

  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const filtersKey = `danivo:orders-filters:${shopId}`;
  const [filters, setFilters] = useState<OrderFilters>(() => ({
    ...DEFAULT_FILTERS,
    pendingOnly: startWithPendingBalance,
  }));
  const { query, view, statusFilter, dateFrom, dateTo, pendingOnly } = filters;

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceOrder | null>(null);
  const [defaultStatus, setDefaultStatus] = useState<OrderStatus>("recibido");
  const [deleting, setDeleting] = useState<ServiceOrder | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<OrderStatus | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [paymentOrderId, setPaymentOrderId] = useState<string | null>(null);
  const initialPaymentRequest = useRef<{ key: string; id: string } | null>(null);
  const paymentOrder = orders.find((order) => order.id === paymentOrderId);
  const closePayments = useCallback(() => setPaymentOrderId(null), []);

  const updatePaidOrder = useCallback((order: ServiceOrder) => {
    setOrders((previous) => previous.map((candidate) => candidate.id === order.id ? order : candidate));
  }, []);

  function updateFilters(next: Partial<OrderFilters>) {
    const updated = { ...filters, ...next };
    setFilters(updated);
    saveOrderFilters(filtersKey, updated);
    if (startWithPendingBalance && !updated.pendingOnly) router.replace("/orders", { scroll: false });
  }

  function openOrder(order: ServiceOrder) {
    setEditing(order);
    setFormOpen(true);
  }

  function newOrder(status: OrderStatus = "recibido") {
    initialPaymentRequest.current = null;
    setEditing(null);
    setDefaultStatus(status);
    setFormOpen(true);
  }

  const closeOrderForm = useCallback(() => {
    setFormOpen(false);
    setEditing(null);
    if (initialOrderId || startNewOrder) router.replace("/orders", { scroll: false });
  }, [initialOrderId, router, startNewOrder]);

  async function load(openLinkedOrder = false) {
    setLoading(true);
    setError(false);
    const { data, error: err } = await readAllRows<ServiceOrder>((from, to) => supabase
      .from("service_orders")
      .select("*")
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to));
    if (err) {
      setError(true);
    } else {
      const loadedOrders = data ?? [];
      setOrders(loadedOrders);
      if (openLinkedOrder && initialOrderId && !startNewOrder) {
        const order = loadedOrders.find((item) => item.id === initialOrderId);
        if (order) {
          openOrder(order);
        } else {
          toast({ title: "No encontramos la orden", variant: "danger" });
          router.replace("/orders", { scroll: false });
        }
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    const prefersBoard = !initialOrderId && window.matchMedia("(min-width: 1024px) and (hover: hover)").matches;
    const initialFilters = startWithPendingBalance
      ? { ...DEFAULT_FILTERS, pendingOnly: true }
      : readOrderFilters(filtersKey, prefersBoard ? "kanban" : "list");
    setFilters(initialFilters);
    if (startWithPendingBalance) saveOrderFilters(filtersKey, initialFilters);
    if (startNewOrder && !readOnly) newOrder();
    void load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((o) => {
      const matchesQuery =
        !q ||
        o.client_name.toLowerCase().includes(q) ||
        o.client_phone.includes(q) ||
        o.order_number.toLowerCase().includes(q) ||
        `${o.device_brand ?? ""} ${o.device_model ?? ""}`.toLowerCase().includes(q);
      const day = o.created_at.slice(0, 10);
      const matchesFrom = !dateFrom || day >= dateFrom;
      const matchesTo = !dateTo || day <= dateTo;
      const matchesBalance = !pendingOnly || getOrderBalance(o) > 0;
      return matchesQuery && matchesFrom && matchesTo && matchesBalance;
    });
  }, [orders, query, dateFrom, dateTo, pendingOnly]);

  const columns = useMemo(
    () => ORDER_STATUSES.map((s) => ({ ...s, orders: searched.filter((o) => o.status === s.id) })),
    [searched]
  );

  const listRows = useMemo(
    () => (statusFilter === "todos" ? searched : searched.filter((o) => o.status === statusFilter)),
    [searched, statusFilter]
  );
  const visibleOrders = view === "list" ? listRows : searched;
  const hasFilters = Boolean(query || dateFrom || dateTo || pendingOnly || (view === "list" && statusFilter !== "todos"));
  const visibleBalance = pendingOnly
    ? visibleOrders.reduce((sum, order) => sum + getOrderBalance(order), 0)
    : 0;

  async function handleSubmit(values: OrderFormValues, stagedPhotos: File[]) {
    if (readOnly) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const totalCents = paymentAmountCents(values.total || "0");
    const initialCents = editing ? 0 : paymentAmountCents(values.paid || "0");
    if (totalCents === null || initialCents === null || initialCents > totalCents) {
      toast({ title: "Revisa el valor y el abono inicial", description: "El abono debe estar entre cero y el valor de la reparación.", variant: "danger" });
      return;
    }
    if (initialCents > 0 && (!PAYMENT_METHODS.some((method) => method.id === values.payment_method) ||
      !isReportDateKey(values.payment_date) || values.payment_date > reportDateKey())) {
      toast({ title: "Completa el abono inicial", description: "Selecciona el método y una fecha de pago válida.", variant: "danger" });
      return;
    }
    if (values.status === "pagada" && (editing?.paid_cents ?? initialCents) < totalCents &&
      (editing?.status !== "pagada" || editing.total_cents !== totalCents)) {
      toast({ title: "Queda saldo pendiente", description: "Registra el pago completo antes de marcar la orden como pagada.", variant: "danger" });
      return;
    }

    const payload = {
      client_name: values.client_name.trim(),
      client_phone: values.client_phone.trim(),
      device_brand: values.device_brand.trim() || null,
      device_model: values.device_model.trim() || null,
      problem_description: values.problem_description.trim() || null,
      technician: values.technician.trim() || null,
      status: values.status,
      total_cents: totalCents,
      cost_cents: Math.round((parseFloat(values.cost || "0") || 0) * 100),
      warranty_days: parseInt(values.warranty_days || "0", 10) || 0,
      notes: values.notes.trim() || null,
    };

    if (editing) {
      const { error: err } = await supabase.from("service_orders").update(payload).eq("id", editing.id);
      if (err) {
        toast({ title: "No se pudo actualizar", description: err.message, variant: "danger" });
        return;
      }
      toast({ title: "Orden actualizada", variant: "success" });
    } else {
      let orderId: string;
      if (initialCents > 0) {
        const key = JSON.stringify([payload, initialCents, values.payment_method, values.payment_date]);
        if (initialPaymentRequest.current?.key !== key) initialPaymentRequest.current = { key, id: crypto.randomUUID() };
        const { data, error: err } = await supabase.rpc("create_order_with_payment", {
          p_shop_id: shopId,
          p_order: payload,
          p_amount_cents: initialCents,
          p_payment_method: values.payment_method,
          p_payment_date: values.payment_date,
          p_request_id: initialPaymentRequest.current.id,
        });
        if (err || typeof data !== "string") {
          toast({ title: "No se pudo crear la orden con el abono", description: isMissingOrderPayments(err) ? ORDER_PAYMENTS_SETUP_MESSAGE : err?.message, variant: "danger" });
          return;
        }
        orderId = data;
        initialPaymentRequest.current = null;
      } else {
        const { data, error: err } = await supabase.from("service_orders")
          .insert({ ...payload, owner_id: user.id, shop_id: shopId })
          .select("id").single();
        if (err || !data) {
          toast({ title: "No se pudo crear la orden", description: err?.message, variant: "danger" });
          return;
        }
        orderId = data.id;
      }
      toast({ title: "Orden creada", variant: "success" });

      if (stagedPhotos.length > 0) {
        let failed = 0;
        for (const file of stagedPhotos) {
          const ok = await uploadOrderPhoto(supabase, { shopId, orderId, file });
          if (!ok) failed += 1;
        }
        if (failed > 0) {
          toast({
            title: `La orden se creó, pero ${failed} foto(s) no se subieron`,
            description: "Puedes agregarlas editando la orden.",
            variant: "danger",
          });
        }
      }
    }

    closeOrderForm();
    if (!initialOrderId && !startNewOrder) void load();
  }

  async function handleDelete() {
    if (!deleting || readOnly) return;
    const { error: err } = await supabase
      .from("service_orders")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", deleting.id);
    if (err) {
      toast({ title: "No se pudo eliminar", description: err.message, variant: "danger" });
    } else {
      toast({ title: "Orden movida a la papelera", variant: "success" });
      setOrders((prev) => prev.filter((o) => o.id !== deleting.id));
    }
    setDeleting(null);
  }

  async function moveOrder(orderId: string, status: OrderStatus) {
    if (readOnly) return;
    const order = orders.find((o) => o.id === orderId);
    if (!order || order.status === status) return;
    if (status === "pagada" && getOrderBalance(order) > 0) {
      toast({ title: "Registra el saldo para marcar la orden como pagada", variant: "default" });
      setPaymentOrderId(orderId);
      return;
    }
    const { data, error: err } = await supabase.from("service_orders")
      .update({ status }).eq("id", orderId).is("deleted_at", null).select("*").maybeSingle();
    if (err || !data) {
      toast({ title: "No se pudo mover la orden", description: err?.message, variant: "danger" });
    } else {
      updatePaidOrder(data as ServiceOrder);
    }
  }

  function handleExport() {
    const rows = visibleOrders.map((o) => ({
      "N.º de orden": o.order_number,
      Cliente: o.client_name,
      Teléfono: o.client_phone,
      Equipo: [o.device_brand, o.device_model].filter(Boolean).join(" "),
      Técnico: o.technician ?? "",
      Estado: ORDER_STATUSES.find((s) => s.id === o.status)?.label ?? o.status,
      Total: o.total_cents / 100,
      Costo: o.cost_cents / 100,
      Ganancia: (o.total_cents - o.cost_cents) / 100,
      Abonado: o.paid_cents / 100,
      Saldo: (o.total_cents - o.paid_cents) / 100,
      "Método de pago": PAYMENT_METHODS.find((m) => m.id === o.payment_method)?.label ?? "",
      "Garantía (días)": o.warranty_days,
      Fecha: formatDate(o.created_at),
    }));

    if (rows.length === 0) {
      toast({ title: "No hay órdenes para exportar", variant: "danger" });
      return;
    }

    exportToExcel("ordenes-danivo", "Órdenes", rows);
    toast({ title: `${rows.length} órdenes exportadas`, variant: "success" });
  }

  function renderStatus(order: ServiceOrder, className?: string) {
    return (
      <Select
        value={order.status}
        disabled={readOnly}
        onChange={(e) => moveOrder(order.id, e.target.value as OrderStatus)}
        aria-label={`Cambiar estado de ${order.order_number}`}
        className={cn("h-10 py-1 text-xs font-semibold", className)}
      >
        {ORDER_STATUSES.map((status) => (
          <option key={status.id} value={status.id}>{status.label}</option>
        ))}
      </Select>
    );
  }

  function renderOrderActions(order: ServiceOrder) {
    return (
      <div className="relative z-[1] flex shrink-0 items-center gap-1">
        <WhatsAppLink
          phone={order.client_phone}
          clientName={order.client_name}
          message={orderWhatsAppMessage(order)}
          context="orden"
          shopId={order.shop_id}
          orderId={order.id}
          orderNumber={order.order_number}
          className="grid h-9 w-9 place-items-center rounded-lg text-ink-muted hover:bg-accent-50 hover:text-accent dark:text-ink-dark-muted dark:hover:bg-accent/15 dark:hover:text-accent-400"
        />
        <ActionMenu
          label={`Más acciones para ${order.order_number}`}
          items={[
            {
              label: "Abonos",
              icon: <IconDeal width={16} height={16} />,
              onSelect: () => setPaymentOrderId(order.id),
            },
            {
              label: "Imprimir garantía",
              icon: <IconPrinter width={16} height={16} />,
              onSelect: () => window.open(`/orders/${order.id}/warranty`, "_blank", "noopener,noreferrer"),
            },
            {
              label: "Mover a papelera",
              icon: <IconTrash width={16} height={16} />,
              danger: true,
              disabled: !isAdmin || readOnly,
              disabledReason: readOnly
                ? "Tu prueba terminó. Suscríbete para hacer cambios."
                : "Solo un administrador puede mover órdenes a la papelera.",
              onSelect: () => setDeleting(order),
            },
          ]}
        />
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      <PageHeader
        title="Órdenes de servicio"
        description={
          loading ? "Cargando órdenes…" : error ? undefined :
            `${orders.length} ${orders.length === 1 ? "orden registrada" : "órdenes registradas"}`
        }
        actions={
          <Button className="min-h-11" disabled={readOnly} onClick={() => newOrder()}>
            <IconPlus width={17} height={17} aria-hidden />
            Nueva orden
          </Button>
        }
      />

      <div className="px-4 pt-4 sm:px-6 sm:pt-6">
        <Card className="space-y-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex rounded-lg border border-line bg-bg p-0.5 dark:border-line-dark dark:bg-bg-dark" role="group" aria-label="Vista de órdenes">
              {([
                { id: "list", label: "Lista", icon: IconList },
                { id: "kanban", label: "Tablero", icon: IconLayoutGrid },
              ] as const).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => updateFilters({ view: id })}
                  aria-pressed={view === id}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors sm:px-3 sm:text-sm",
                    view === id
                      ? "bg-surface text-accent shadow-card dark:bg-surface-dark dark:text-accent-400"
                      : "text-ink-muted hover:text-ink dark:text-ink-dark-muted dark:hover:text-ink-dark"
                  )}
                >
                  <Icon width={16} height={16} aria-hidden />
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" className="px-2.5 sm:px-3" onClick={handleExport} disabled={loading || error} aria-label="Exportar órdenes">
                <IconDownload width={16} height={16} aria-hidden />
                <span className="hidden sm:inline">Exportar</span>
              </Button>
              <Button variant="secondary" className="px-2.5 sm:px-3" onClick={() => setTrashOpen(true)} aria-label="Papelera">
                <IconTrash width={16} height={16} aria-hidden />
                <span className="hidden sm:inline">Papelera</span>
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-end">
            <div className="relative min-w-0 flex-1 sm:min-w-52">
              <IconSearch
                width={16}
                height={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
                aria-hidden
              />
              <Input
                value={query}
                onChange={(e) => updateFilters({ query: e.target.value })}
                placeholder="Orden, cliente o equipo"
                className="h-11 pl-9 text-base sm:text-sm"
                aria-label="Buscar órdenes"
              />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:w-[19rem]">
              <label className="min-w-0 space-y-1 text-xs font-medium text-ink-muted dark:text-ink-dark-muted">
                <span>Desde</span>
                <Input type="date" value={dateFrom} onChange={(e) => updateFilters({ dateFrom: e.target.value })} className="block h-11 min-w-0 px-1.5 text-base font-normal tracking-tight sm:px-2 sm:text-sm sm:tracking-normal" />
              </label>
              <label className="min-w-0 space-y-1 text-xs font-medium text-ink-muted dark:text-ink-dark-muted">
                <span>Hasta</span>
                <Input type="date" value={dateTo} onChange={(e) => updateFilters({ dateTo: e.target.value })} className="block h-11 min-w-0 px-1.5 text-base font-normal tracking-tight sm:px-2 sm:text-sm sm:tracking-normal" />
              </label>
            </div>
            {hasFilters && (
              <button
                type="button"
                onClick={() => updateFilters({ ...DEFAULT_FILTERS, view })}
                className="min-h-9 self-start px-1 text-sm font-semibold text-accent hover:underline dark:text-accent-400 sm:self-end"
              >
                Limpiar filtros
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-3 dark:border-line-dark">
            <button
              type="button"
              aria-pressed={pendingOnly}
              onClick={() => updateFilters({ pendingOnly: !pendingOnly })}
              className={cn(
                "min-h-8 rounded-full border px-3 text-xs font-semibold transition-colors",
                pendingOnly
                  ? "border-warning/30 bg-warning-soft text-warning dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300"
                  : "border-line text-ink-muted hover:bg-bg dark:border-line-dark dark:text-ink-dark-muted dark:hover:bg-white/10"
              )}
            >
              Con saldo pendiente
            </button>
            {hasFilters && !loading && !error && (
              <p role="status" className="text-xs text-ink-muted dark:text-ink-dark-muted">
                {visibleOrders.length} {visibleOrders.length === 1 ? "orden" : "órdenes"}
                {pendingOnly && (
                  <span className="ml-2 font-semibold text-warning dark:text-amber-300">
                    {formatCurrency(visibleBalance)} por cobrar
                  </span>
                )}
              </p>
            )}
          </div>

          {view === "list" && (
            <div role="group" aria-label="Filtrar por estado" className="flex flex-wrap gap-1.5">
              {[{ id: "todos" as const, label: "Todos" }, ...ORDER_STATUSES].map((status) => (
                <button
                  key={status.id}
                  type="button"
                  onClick={() => updateFilters({ statusFilter: status.id })}
                  aria-pressed={statusFilter === status.id}
                  className={cn(
                    "min-h-8 rounded-full px-3 text-xs font-semibold transition-colors",
                    statusFilter === status.id
                      ? "bg-accent-50 text-accent-700 dark:bg-accent/20 dark:text-accent-400"
                      : "bg-bg text-ink-muted hover:bg-line dark:bg-white/5 dark:text-ink-dark-muted dark:hover:bg-white/10"
                  )}
                >
                  {status.label}
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="min-w-0 flex-1 p-4 sm:p-6">
        {loading ? (
          view === "kanban" ? (
            <div className="flex gap-4 overflow-hidden">
              {ORDER_STATUSES.map((s) => (
                <div key={s.id} className="w-64 shrink-0 space-y-3">
                  <Skeleton className="h-5 w-24" />
                  <Skeleton className="h-28 w-full rounded-xl" />
                  <Skeleton className="h-28 w-full rounded-xl" />
                </div>
              ))}
            </div>
          ) : (
            <Card>
              {Array.from({ length: 5 }).map((_, i) => (
                <SkeletonRow key={i} />
              ))}
            </Card>
          )
        ) : error ? (
          <ErrorState message="No pudimos cargar tus órdenes." onRetry={() => void load(true)} />
        ) : orders.length === 0 ? (
          <Card>
            <EmptyState
              icon={<IconWrench width={22} height={22} />}
              title="Aún no tienes órdenes"
              description="Registra el primer equipo que ingresa al taller."
              action={
                <Button size="sm" disabled={readOnly} onClick={() => newOrder()}>
                  <IconPlus width={16} height={16} />
                  Nueva orden
                </Button>
              }
            />
          </Card>
        ) : visibleOrders.length === 0 ? (
          <Card>
            <EmptyState
              icon={<IconSearch width={22} height={22} />}
              title={pendingOnly ? "Sin órdenes por cobrar con estos filtros" : "No encontramos órdenes"}
              description="Cambia la búsqueda o los filtros para ver más resultados."
            />
          </Card>
        ) : view === "list" ? (
          <>
            <ul className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:hidden">
              {listRows.map((order) => {
                const balance = order.total_cents - order.paid_cents;
                const device = [order.device_brand, order.device_model].filter(Boolean).join(" ") || "Sin equipo registrado";
                return (
                  <li key={order.id} className="min-w-0">
                    <Card className="flex h-full flex-col gap-3 p-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <button type="button" onClick={() => openOrder(order)} className="min-w-0 text-left hover:underline">
                          <span className="block text-xs font-semibold text-accent dark:text-accent-400">{order.order_number}</span>
                          <span className="mt-0.5 block break-words text-sm font-semibold">{order.client_name}</span>
                          <span className="block break-words text-xs text-ink-muted dark:text-ink-dark-muted">{device}</span>
                        </button>
                        {renderOrderActions(order)}
                      </div>
                      <dl className="grid grid-cols-3 gap-2 rounded-lg bg-bg p-2.5 dark:bg-bg-dark">
                        <div>
                          <dt className="text-xs text-ink-muted dark:text-ink-dark-muted">Total</dt>
                          <dd className="break-words text-xs font-semibold tabular-nums">{formatCurrency(order.total_cents)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-muted dark:text-ink-dark-muted">Margen</dt>
                          <dd className="break-words text-xs font-semibold tabular-nums">{formatCurrency(order.total_cents - order.cost_cents)}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-ink-muted dark:text-ink-dark-muted">Saldo</dt>
                          <dd className={cn("break-words text-xs font-semibold tabular-nums", balance > 0 && "text-warning dark:text-amber-300")}>
                            {formatCurrency(balance)}
                          </dd>
                        </div>
                      </dl>
                      <div className="mt-auto flex flex-wrap items-center justify-between gap-2">
                        <time dateTime={order.created_at} className="text-xs text-ink-muted dark:text-ink-dark-muted">
                          {formatDate(order.created_at)}
                        </time>
                        {renderStatus(order, "w-36")}
                      </div>
                    </Card>
                  </li>
                );
              })}
            </ul>

            <Card className="hidden overflow-x-auto xl:block">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="bg-bg/60 dark:bg-white/[0.03]">
                  <tr className="border-b border-line text-left text-xs text-ink-muted dark:border-line-dark dark:text-ink-dark-muted">
                    <th scope="col" className="px-4 py-3 font-semibold">Orden</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Cliente y equipo</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Fecha</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Total</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Margen</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Saldo</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Estado</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line dark:divide-line-dark">
                  {listRows.map((order) => {
                    const balance = order.total_cents - order.paid_cents;
                    const device = [order.device_brand, order.device_model].filter(Boolean).join(" ") || "Sin equipo registrado";
                    return (
                      <tr key={order.id} onClick={() => openOrder(order)} className="cursor-pointer transition-colors hover:bg-bg/70 dark:hover:bg-white/5">
                        <td className="whitespace-nowrap px-4 py-3">
                          <button type="button" onClick={(event) => { event.stopPropagation(); openOrder(order); }} className="text-xs font-semibold text-accent hover:underline dark:text-accent-400">
                            {order.order_number}
                          </button>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-medium">{order.client_name}</p>
                          <p className="text-xs text-ink-muted dark:text-ink-dark-muted">{device}</p>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-ink-muted dark:text-ink-dark-muted">{formatDate(order.created_at)}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">{formatCurrency(order.total_cents)}</td>
                        <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">{formatCurrency(order.total_cents - order.cost_cents)}</td>
                        <td className={cn("whitespace-nowrap px-3 py-3 text-right tabular-nums", balance > 0 && "font-medium text-warning dark:text-amber-300")}>
                          {formatCurrency(balance)}
                        </td>
                        <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>{renderStatus(order, "w-36")}</td>
                        <td className="px-3 py-3" onClick={(event) => event.stopPropagation()}>
                          <div className="flex justify-end">{renderOrderActions(order)}</div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          </>
        ) : (
          <div className="flex items-start gap-3 overflow-x-auto px-1 pb-3 sm:gap-4" tabIndex={0} role="region" aria-label="Tablero de órdenes por estado">
            {columns.map((col) => {
              const columnTotal = col.orders.reduce((sum, o) => sum + o.total_cents, 0);
              return (
                <div
                  key={col.id}
                  className={cn(
                    "w-64 shrink-0 rounded-2xl border border-line bg-white/45 p-2.5 transition-colors dark:border-line-dark dark:bg-white/[0.03] sm:w-72",
                    dragOverStatus === col.id && "border-accent/40 bg-accent-50/60 dark:border-accent-400/40 dark:bg-accent/10"
                  )}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverStatus(col.id);
                  }}
                  onDragLeave={() => setDragOverStatus((s) => (s === col.id ? null : s))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const orderId = e.dataTransfer.getData("text/order-id");
                    setDragOverStatus(null);
                    if (orderId) moveOrder(orderId, col.id);
                  }}
                >
                  <div className="flex items-center justify-between px-2 py-2">
                    <div className="flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full", STATUS_ACCENT[col.id])} />
                      <h3 className="text-sm font-semibold text-ink dark:text-ink-dark">{col.label}</h3>
                      <span className="font-mono text-xs text-ink-muted dark:text-ink-dark-muted">
                        {col.orders.length}
                      </span>
                    </div>
                  </div>
                  <p className="px-2 pb-2 font-mono text-xs text-ink-muted dark:text-ink-dark-muted">
                    {formatCurrency(columnTotal)}
                  </p>

                  <div className="space-y-2.5">
                    {col.orders.map((o) => {
                      const balance = o.total_cents - o.paid_cents;
                      const device = [o.device_brand, o.device_model].filter(Boolean).join(" ");
                      return (
                        <div
                          key={o.id}
                          draggable={!readOnly}
                          onDragStart={(e) => e.dataTransfer.setData("text/order-id", o.id)}
                          className={cn(
                            "relative isolate rounded-xl border border-line bg-surface p-3 shadow-card transition-colors hover:border-accent/40 dark:border-line-dark dark:bg-surface-dark dark:hover:border-accent-400/40",
                            !readOnly && "active:cursor-grabbing"
                          )}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-accent dark:text-accent-400">{o.order_number}</span>
                            {renderOrderActions(o)}
                          </div>
                          <button
                            type="button"
                            onClick={() => openOrder(o)}
                            aria-label={`Abrir ${o.order_number} de ${o.client_name}`}
                            className="after:absolute after:inset-0 after:rounded-xl text-left text-sm font-semibold hover:underline"
                          >
                            {o.client_name}
                          </button>
                          {device && (
                            <p className="truncate text-xs text-ink-muted dark:text-ink-dark-muted">
                              {device}
                              {o.technician ? ` · ${o.technician}` : ""}
                            </p>
                          )}
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-sm font-semibold tabular-nums">{formatCurrency(o.total_cents)}</span>
                            <Badge tone={balance > 0 ? "warning" : "success"}>
                              {balance > 0 ? `Saldo ${formatCurrency(balance)}` : "Pagado"}
                            </Badge>
                          </div>
                          <p className="mt-1 text-xs text-ink-muted dark:text-ink-dark-muted">
                            Margen {formatCurrency(o.total_cents - o.cost_cents)}
                          </p>
                        </div>
                      );
                    })}
                  </div>

                  <button
                    disabled={readOnly}
                    onClick={() => newOrder(col.id)}
                    className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line py-2.5 text-xs font-medium text-ink-muted hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-ink-muted dark:border-line-dark"
                  >
                    <IconPlus width={14} height={14} />
                    Añadir
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {formOpen && (
        <OrderForm
          key={editing?.id ?? "new"}
          open
          onClose={closeOrderForm}
          onSubmit={handleSubmit}
          order={editing}
          defaultStatus={defaultStatus}
          shopId={shopId}
          readOnly={readOnly}
        />
      )}

      {paymentOrder && (
        <OrderPaymentsModal
          key={paymentOrder.id}
          order={paymentOrder}
          onClose={closePayments}
          onOrderChange={updatePaidOrder}
          readOnly={readOnly}
          isAdmin={isAdmin}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title="Mover a la papelera"
        description={`¿Mover la orden ${deleting?.order_number} a la papelera? Puedes restaurarla después desde ahí.`}
        confirmLabel="Mover a papelera"
      />

      <OrdersTrashModal
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        isAdmin={isAdmin}
        onRestored={load}
      />
    </div>
  );
}
