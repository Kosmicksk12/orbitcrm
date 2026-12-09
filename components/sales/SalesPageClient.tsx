"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { useShop } from "@/components/shop/ShopContext";
import { useToast } from "@/components/ui/Toaster";
import { useWriteGuard } from "@/hooks/useWriteGuard";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Field";
import { Card, Badge } from "@/components/ui/Primitives";
import { EmptyState, ErrorState, SkeletonRow } from "@/components/ui/States";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { IconBox, IconCart, IconDownload, IconEdit, IconPlus, IconSearch, IconTrash } from "@/components/ui/Icons";
import { PAYMENT_METHODS, type InventoryProduct, type PaymentMethod, type Sale, type SaleItem } from "@/lib/types";
import { cn, formatCurrency, formatDateTime } from "@/lib/utils";
import { getSaleCost } from "@/lib/financialSummary";
import { reportMonthKey, reportRange, shiftReportMonth } from "@/lib/reportingPeriod";
import { EditSaleModal, type EditSalePayload } from "./EditSaleModal";
import { ReceiptModal, type ReceiptClientDetails } from "./ReceiptModal";

interface CartLine {
  key: string;
  name: string;
  unitPriceCents: number;
  costCents: number;
  quantity: number;
  productId: string | null; // null = ítem personalizado, no descuenta stock
  maxStock: number | null; // null = sin límite (personalizado)
}

const EMPTY_SALES: Sale[] = [];

function isRecharge(item: SaleItem) {
  return /^recargas?(?![\p{L}\p{N}])/iu.test(item.product_name.trimStart());
}

function monthLabel(value: string) {
  const [y, m] = value.split("-").map(Number);
  const label = new Date(y, m - 1, 1).toLocaleDateString("es-CO", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function SalesPageClient() {
  const supabase = createClient();
  const { toast } = useToast();
  const { isAdmin, shopName } = useShop();
  const { readOnly } = useWriteGuard();

  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [clientName, setClientName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState<Sale | null>(null);
  const [editingSale, setEditingSale] = useState<Sale | null>(null);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);

  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customCost, setCustomCost] = useState("");
  const [customQty, setCustomQty] = useState("1");

  const [month, setMonth] = useState(() => reportMonthKey());
  const isCurrentMonth = month === reportMonthKey();
  const [methodFilter, setMethodFilter] = useState<PaymentMethod | "todos" | "sin">("todos");
  const [onlyRecharges, setOnlyRecharges] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [history, setHistory] = useState<{ month: string; refreshCount: number; sales: Sale[]; error: boolean } | null>(null);
  const loading = history?.month !== month || history.refreshCount !== refreshCount;
  const error = history?.error ?? false;
  const sales = history?.sales ?? EMPTY_SALES;

  function refreshSales() {
    setRefreshCount((count) => count + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const { start, end } = reportRange(month);
      const [productsRes, salesRes] = await Promise.all([
        supabase.from("inventory_products").select("*").order("name").abortSignal(controller.signal),
        readAllRows<Sale>((from, to) => supabase.from("sales").select("*, sale_items(*)")
          .gte("created_at", start).lt("created_at", end)
          .order("created_at", { ascending: false }).order("id", { ascending: false })
          .range(from, to).abortSignal(controller.signal)),
      ]);

      if (controller.signal.aborted) return;
      if (!productsRes.error) setProducts((productsRes.data ?? []) as InventoryProduct[]);
      setHistory({ month, refreshCount, sales: salesRes.data ?? [], error: Boolean(salesRes.error) });
    }
    void load();
    return () => controller.abort();
  }, [month, refreshCount, supabase]);

  const filteredSales = useMemo(() => {
    if (methodFilter === "todos") return sales;
    if (methodFilter === "sin") return sales.filter((s) => !s.payment_method);
    return sales.filter((s) => s.payment_method === methodFilter);
  }, [sales, methodFilter]);
  const visibleSales = useMemo(() => filteredSales.flatMap((sale) => {
    const allItems = sale.sale_items ?? [];
    const items = onlyRecharges ? allItems.filter(isRecharge) : allItems;
    if (onlyRecharges && items.length === 0) return [];

    const itemRevenue = items.reduce((sum, item) => sum + item.unit_price_cents * item.quantity, 0);
    return [{ sale, items, revenue: onlyRecharges ? itemRevenue : sale.total_cents, itemRevenue, cost: getSaleCost(items) }];
  }), [filteredSales, onlyRecharges]);

  const visibleRevenue = visibleSales.reduce((sum, row) => sum + row.revenue, 0);
  const rechargeTotals = onlyRecharges ? visibleSales.reduce((totals, { items, cost }) => {
    totals.cost += cost;
    for (const item of items) {
      totals.units += item.quantity;
      if (!item.unit_cost_cents) totals.zeroCostUnits += item.quantity;
    }
    return totals;
  }, { units: 0, cost: 0, zeroCostUnits: 0 }) : null;
  const topProducts = useMemo(() => {
    const catalog = new Map(products.map((product) => [product.id, product]));
    const byProduct = new Map<string, { key: string; name: string; detail: string; units: number }>();
    for (const sale of filteredSales) {
      for (const item of sale.sale_items ?? []) {
        const name = item.product_name.trim() || "Producto sin nombre";
        const key = item.product_id
          ? `inventory:${item.product_id}`
          : `custom:${name.normalize("NFC").replace(/\s+/g, " ").toLocaleLowerCase("es-CO")}`;
        const existing = byProduct.get(key);
        if (existing) {
          existing.units += item.quantity;
        } else {
          const product = item.product_id ? catalog.get(item.product_id) : undefined;
          const detail = [product?.brand, product?.detail].filter(Boolean).join(" · ");
          byProduct.set(key, { key, name, detail, units: item.quantity });
        }
      }
    }
    return [...byProduct.values()]
      .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, "es-CO"))
      .slice(0, 3);
  }, [filteredSales, products]);

  const q = query.trim().toLowerCase();
  const searchResults = q
    ? products.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.brand?.toLowerCase().includes(q) ||
          p.detail?.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
    : [];

  function addToCart(product: InventoryProduct) {
    setCart((prev) => {
      const existing = prev.find((l) => l.productId === product.id);
      if (existing) {
        return prev.map((l) =>
          l.productId === product.id ? { ...l, quantity: Math.min(l.quantity + 1, product.stock_qty) } : l
        );
      }
      return [
        ...prev,
        {
          key: product.id,
          name: product.name,
          unitPriceCents: product.sale_price_cents,
          costCents: product.cost_price_cents,
          quantity: 1,
          productId: product.id,
          maxStock: product.stock_qty,
        },
      ];
    });
    setQuery("");
  }

  function addCustomItem() {
    if (!customName.trim()) return;
    const priceCents = Math.round((parseFloat(customPrice || "0") || 0) * 100);
    const costCents = Math.round((parseFloat(customCost || "0") || 0) * 100);
    const qty = Math.max(1, parseInt(customQty || "1", 10) || 1);
    setCart((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}`,
        name: customName.trim(),
        unitPriceCents: priceCents,
        costCents,
        quantity: qty,
        productId: null,
        maxStock: null,
      },
    ]);
    setCustomName("");
    setCustomPrice("");
    setCustomCost("");
    setCustomQty("1");
    setCustomOpen(false);
  }

  function updateQuantity(key: string, quantity: number) {
    setCart((prev) =>
      prev
        .map((l) => {
          if (l.key !== key) return l;
          const capped = l.maxStock != null ? Math.min(quantity, l.maxStock) : quantity;
          return { ...l, quantity: Math.max(1, capped) };
        })
        .filter((l) => l.quantity > 0)
    );
  }

  function removeFromCart(key: string) {
    setCart((prev) => prev.filter((l) => l.key !== key));
  }

  const cartTotal = cart.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);

  async function handleCheckout() {
    if (cart.length === 0 || readOnly) return;
    setSubmitting(true);

    const { error: err } = await supabase.rpc("create_sale", {
      p_client_name: clientName || null,
      p_payment_method: paymentMethod || null,
      p_items: cart.map((l) =>
        l.productId
          ? { product_id: l.productId, quantity: l.quantity }
          : {
              product_id: null,
              quantity: l.quantity,
              custom_name: l.name,
              custom_price_cents: l.unitPriceCents,
              custom_cost_cents: l.costCents,
            }
      ),
    });

    setSubmitting(false);
    if (err) {
      toast({ title: "No se pudo registrar la venta", description: err.message, variant: "danger" });
      return;
    }

    toast({ title: "Venta registrada", description: formatCurrency(cartTotal), variant: "success" });
    setCart([]);
    setClientName("");
    setPaymentMethod("");
    refreshSales();
  }

  async function handleReceipt(sale: Sale, details: ReceiptClientDetails) {
    try {
      const { downloadSaleReceiptPdf } = await import("@/lib/saleReceiptPdf");
      await downloadSaleReceiptPdf(sale, shopName, details);
      setReceiptSale(null);
    } catch {
      toast({ title: "No se pudo descargar el recibo", description: "Intenta de nuevo.", variant: "danger" });
      return;
    }

    // El recibo ya se descargó: si guardar los datos falla, solo se avisa.
    const unchanged =
      details.name === (sale.client_name ?? "") &&
      details.document === (sale.client_document ?? "") &&
      details.phone === (sale.client_phone ?? "") &&
      (sale.sale_items ?? []).every((i) => (details.warranties[i.id] ?? "") === (i.warranty ?? ""));
    if (readOnly || unchanged) return;
    const { error: err } = await supabase.rpc("set_sale_client_details", {
      p_sale_id: sale.id,
      p_name: details.name,
      p_document: details.document,
      p_phone: details.phone,
      p_warranties: (sale.sale_items ?? []).map((i) => ({ id: i.id, warranty: details.warranties[i.id] ?? "" })),
    });
    if (err) {
      toast({ title: "No se pudieron guardar los datos del cliente", description: err.message, variant: "danger" });
      return;
    }
    refreshSales();
  }

  async function handleDeleteSale() {
    if (!deleting || readOnly) return;
    const { error: err } = await supabase.rpc("delete_sale", { p_sale_id: deleting.id });
    if (err) {
      toast({ title: "No se pudo eliminar", description: err.message, variant: "danger" });
    } else {
      toast({ title: "Venta eliminada", description: "El stock de sus productos ya se repuso.", variant: "success" });
      refreshSales();
    }
    setDeleting(null);
  }

  async function handleUpdateSale(payload: EditSalePayload) {
    if (!editingSale || readOnly) return;
    const { error: err } = await supabase.rpc("update_sale", {
      p_sale_id: editingSale.id,
      p_client_name: payload.clientName || null,
      p_payment_method: payload.paymentMethod || null,
      p_items: payload.items,
    });
    if (err) {
      toast({ title: "No se pudo guardar", description: err.message, variant: "danger" });
      return;
    }
    if (payload.newItems.length > 0) {
      const { error: addErr } = await supabase.rpc("add_sale_items", {
        p_sale_id: editingSale.id,
        p_items: payload.newItems,
      });
      if (addErr) {
        // Los cambios anteriores ya quedaron guardados; solo falló agregar el producto.
        toast({ title: "No se pudo agregar el producto", description: addErr.message, variant: "danger" });
        setEditingSale(null);
        refreshSales();
        return;
      }
    }
    toast({ title: "Venta actualizada", variant: "success" });
    setEditingSale(null);
    refreshSales();
  }

  return (
    <div>
      <PageHeader title="Ventas" description="Vende accesorios sueltos — descuenta el stock automáticamente." />

      <div className="grid grid-cols-1 gap-4 p-4 sm:p-6 lg:grid-cols-5">
        {/* Carrito / punto de venta */}
        <Card className="p-5 lg:col-span-2">
          <h2 className="font-display text-base font-semibold text-ink dark:text-ink-dark">
            Nueva venta
          </h2>

          <div className="relative mt-3">
            <IconSearch
              width={16}
              height={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-muted"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Busca un producto para agregar…"
              className="pl-9"
              aria-label="Buscar producto"
            />
            {q && (
              <div className="absolute z-20 mt-1.5 max-h-64 w-full overflow-y-auto rounded-xl border border-line bg-surface shadow-popover dark:border-line-dark dark:bg-surface-dark">
                {searchResults.length === 0 ? (
                  <p className="px-3 py-4 text-center text-sm text-ink-muted dark:text-ink-dark-muted">
                    Sin resultados.
                  </p>
                ) : (
                  searchResults.slice(0, 8).map((p) => (
                    <button
                      key={p.id}
                      onClick={() => addToCart(p)}
                      disabled={p.stock_qty === 0}
                      className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-bg disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/5"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent dark:bg-accent/15">
                        <IconBox width={15} height={15} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-ink dark:text-ink-dark">{p.name}</p>
                        <p className="truncate text-xs text-ink-muted dark:text-ink-dark-muted">
                          {p.detail ? `${p.detail} · ` : ""}
                          {p.stock_qty === 0 ? "Sin stock" : `${p.stock_qty} en stock`}
                        </p>
                      </div>
                      <span className="shrink-0 font-mono text-sm text-ink dark:text-ink-dark">
                        {formatCurrency(p.sale_price_cents)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {!customOpen ? (
            <button
              onClick={() => setCustomOpen(true)}
              className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line py-2 text-xs font-medium text-ink-muted hover:border-accent hover:text-accent dark:border-line-dark"
            >
              <IconPlus width={13} height={13} />
              Ítem personalizado (no descuenta stock)
            </button>
          ) : (
            <div className="mt-2.5 space-y-2 rounded-xl border border-line p-3 dark:border-line-dark">
              <p className="text-xs font-medium text-ink-muted dark:text-ink-dark-muted">
                Para cosas que no llevas en inventario, como vidrios templados por encargo.
                Registra el costo para saber tu ganancia real.
              </p>
              <Input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Ej. Vidrio templado iPhone 13"
              />
              <div className="flex gap-2">
                <Input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="decimal"
                  value={customCost}
                  onChange={(e) => setCustomCost(e.target.value)}
                  placeholder="Costo"
                  className="flex-1"
                />
                <Input
                  type="number"
                  min="0"
                  step="1"
                  inputMode="decimal"
                  value={customPrice}
                  onChange={(e) => setCustomPrice(e.target.value)}
                  placeholder="Precio"
                  className="flex-1"
                />
                <Input
                  type="number"
                  min="1"
                  step="1"
                  value={customQty}
                  onChange={(e) => setCustomQty(e.target.value)}
                  className="w-20"
                  aria-label="Cantidad"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => setCustomOpen(false)}>
                  Cancelar
                </Button>
                <Button size="sm" onClick={addCustomItem} disabled={!customName.trim()}>
                  Agregar al carrito
                </Button>
              </div>
            </div>
          )}

          {!loading && !error && topProducts.length > 0 && (
            <section aria-labelledby="top-products-title" className="mt-3 rounded-xl border border-line bg-bg/60 p-3 dark:border-line-dark dark:bg-white/[0.03]">
              <h3 id="top-products-title" className="text-sm font-semibold text-ink dark:text-ink-dark">
                Más vendidos por unidades
              </h3>
              <ol className="mt-2 divide-y divide-line dark:divide-line-dark">
                {topProducts.map((product) => (
                  <li key={product.key} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                    <div className="min-w-0">
                      <p className="break-words font-medium">{product.name}</p>
                      {product.detail && <p className="break-words text-xs text-ink-muted dark:text-ink-dark-muted">{product.detail}</p>}
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-accent dark:text-accent-400">
                      {product.units} {product.units === 1 ? "unidad" : "unidades"}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          <div className="mt-4 space-y-2">
            {cart.length === 0 ? (
              <p className="py-8 text-center text-sm text-ink-muted dark:text-ink-dark-muted">
                Busca arriba y agrega productos al carrito.
              </p>
            ) : (
              cart.map((line) => (
                <div
                  key={line.key}
                  className="flex items-center gap-2 rounded-xl border border-line p-2.5 dark:border-line-dark"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink dark:text-ink-dark">
                      {line.name}
                      {line.productId === null && (
                        <span className="ml-1.5 text-xs font-normal text-accent">· personalizado</span>
                      )}
                    </p>
                    <p className="text-xs text-ink-muted dark:text-ink-dark-muted">
                      {formatCurrency(line.unitPriceCents)} c/u
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => updateQuantity(line.key, line.quantity - 1)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-muted hover:bg-bg dark:border-line-dark dark:hover:bg-white/5"
                    >
                      −
                    </button>
                    <span className="w-6 text-center font-mono text-sm text-ink dark:text-ink-dark">
                      {line.quantity}
                    </span>
                    <button
                      onClick={() => updateQuantity(line.key, line.quantity + 1)}
                      disabled={line.maxStock != null && line.quantity >= line.maxStock}
                      className="flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-muted hover:bg-bg disabled:cursor-not-allowed disabled:opacity-30 dark:border-line-dark dark:hover:bg-white/5"
                    >
                      +
                    </button>
                  </div>
                  <span className="w-20 shrink-0 text-right font-mono text-sm text-ink dark:text-ink-dark">
                    {formatCurrency(line.unitPriceCents * line.quantity)}
                  </span>
                  <button
                    onClick={() => removeFromCart(line.key)}
                    aria-label={`Quitar ${line.name}`}
                    className="shrink-0 rounded-md p-1 text-ink-muted hover:bg-danger-soft hover:text-danger dark:hover:bg-danger/10"
                  >
                    <IconTrash width={14} height={14} />
                  </button>
                </div>
              ))
            )}
          </div>

          {cart.length > 0 && (
            <>
              <Input
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Nombre del cliente (opcional)"
                className="mt-3"
              />
              <div className="mt-3">
                <p className="mb-1.5 text-xs font-medium text-ink-muted dark:text-ink-dark-muted">
                  Método de pago <span className="font-normal">(opcional)</span>
                </p>
                <div className="grid grid-cols-4 gap-1.5">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod((cur) => (cur === m.id ? "" : m.id))}
                      aria-pressed={paymentMethod === m.id}
                      className={cn(
                        "rounded-xl border px-2 py-2 text-xs font-medium transition-colors",
                        paymentMethod === m.id
                          ? "border-accent bg-accent-50 text-accent-700 dark:bg-accent/15 dark:text-accent-400"
                          : "border-line text-ink-muted hover:bg-bg dark:border-line-dark dark:text-ink-dark-muted dark:hover:bg-white/5"
                      )}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-line pt-3 dark:border-line-dark">
                <span className="text-sm font-medium text-ink dark:text-ink-dark">Total</span>
                <span className="font-mono text-lg font-semibold text-ink dark:text-ink-dark">
                  {formatCurrency(cartTotal)}
                </span>
              </div>
              <Button
                className="mt-3 w-full"
                onClick={handleCheckout}
                loading={submitting}
                disabled={readOnly}
              >
                <IconCart width={16} height={16} />
                Registrar venta
              </Button>
            </>
          )}
        </Card>

        {/* Historial de ventas */}
        <Card className="p-5 lg:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-ink dark:text-ink-dark">
              Historial
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMonth((cur) => shiftReportMonth(cur, -1))}
                disabled={month === "0001-01"}
                aria-label="Mes anterior"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted hover:bg-bg dark:border-line-dark dark:hover:bg-white/5"
              >
                ‹
              </button>
              <span className="min-w-[8.5rem] text-center text-sm font-medium text-ink dark:text-ink-dark">
                {monthLabel(month)}
              </span>
              <button
                type="button"
                onClick={() => setMonth((cur) => shiftReportMonth(cur, 1))}
                disabled={isCurrentMonth}
                aria-label="Mes siguiente"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-muted hover:bg-bg disabled:cursor-not-allowed disabled:opacity-30 dark:border-line-dark dark:hover:bg-white/5"
              >
                ›
              </button>
              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={() => setMonth(reportMonthKey())}
                  className="ml-1 text-xs font-medium text-accent hover:underline"
                >
                  Este mes
                </button>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar por método de pago">
            {[
              { id: "todos" as const, label: "Todos" },
              ...PAYMENT_METHODS,
              { id: "sin" as const, label: "Sin registrar" },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMethodFilter(m.id)}
                aria-pressed={methodFilter === m.id}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  methodFilter === m.id
                    ? "border-accent bg-accent-50 text-accent-700 dark:bg-accent/15 dark:text-accent-400"
                    : "border-line text-ink-muted hover:bg-bg dark:border-line-dark dark:text-ink-dark-muted dark:hover:bg-white/5"
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
          <div className="mt-2.5">
            <button
              type="button"
              aria-pressed={onlyRecharges}
              onClick={() => setOnlyRecharges((active) => !active)}
              className={cn(
                "min-h-9 rounded-lg border px-3 text-xs font-semibold transition-colors",
                onlyRecharges
                  ? "border-accent bg-accent-50 text-accent-700 dark:bg-accent/15 dark:text-accent-400"
                  : "border-line text-ink hover:bg-bg dark:border-line-dark dark:text-ink-dark dark:hover:bg-white/5"
              )}
            >
              Solo recargas
            </button>
          </div>
          {!loading && !error && (rechargeTotals ? (
            <section aria-labelledby="recharge-totals" className="mt-3 min-w-0 rounded-xl border border-line bg-bg/60 p-3 dark:border-line-dark dark:bg-white/[0.03]">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 id="recharge-totals" className="text-sm font-semibold">Resumen de recargas</h3>
                <p className="text-xs text-ink-muted dark:text-ink-dark-muted">
                  {rechargeTotals.units} {rechargeTotals.units === 1 ? "recarga" : "recargas"} · {monthLabel(month)}
                </p>
              </div>
              <dl className="mt-2.5 grid grid-cols-2 gap-x-2 gap-y-2.5 sm:grid-cols-3">
                {[
                  { label: "Cobrado", amount: visibleRevenue },
                  { label: "Costo registrado", amount: rechargeTotals.cost },
                  { label: "Ganancia de recargas", amount: visibleRevenue - rechargeTotals.cost },
                ].map(({ label, amount }) => (
                  <div key={label} className="min-w-0 last:col-span-2 sm:last:col-span-1">
                    <dt className="text-xs text-ink-muted dark:text-ink-dark-muted">{label}</dt>
                    <dd className={cn("mt-0.5 [overflow-wrap:anywhere] text-sm font-semibold tabular-nums", amount < 0 && "text-danger dark:text-red-300")}>
                      {formatCurrency(amount)}
                    </dd>
                  </div>
                ))}
              </dl>
              {rechargeTotals.zeroCostUnits > 0 && (
                <p className="mt-2.5 text-xs text-ink-muted dark:text-ink-dark-muted">
                  {rechargeTotals.zeroCostUnits === 1
                    ? "Una recarga tiene costo de $0."
                    : `${rechargeTotals.zeroCostUnits} recargas tienen costo de $0.`}{" "}
                  Si anotaste el valor total cobrado, registra también lo que pagaste al operador para calcular la ganancia.
                </p>
              )}
            </section>
          ) : (
            <p className="mt-2 text-xs text-ink-muted dark:text-ink-dark-muted">
              {methodFilter === "todos" ? "Entró en " : "Entró por este método en "}
              {monthLabel(month)}: {visibleSales.length}{" "}
              {visibleSales.length === 1 ? "venta" : "ventas"} · Total{" "}
              <span className="font-mono font-semibold text-ink dark:text-ink-dark">
                {formatCurrency(visibleRevenue)}
              </span>
            </p>
          ))}

          {loading ? (
            <div className="mt-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <SkeletonRow key={i} />
              ))}
            </div>
          ) : error ? (
            <ErrorState message="No pudimos cargar tus ventas." onRetry={refreshSales} />
          ) : visibleSales.length === 0 ? (
            <EmptyState
              icon={<IconCart width={22} height={22} />}
              title={
                onlyRecharges
                  ? "Sin recargas para estos filtros"
                  : methodFilter !== "todos"
                  ? "Sin ventas con ese método de pago"
                  : isCurrentMonth
                    ? "Sin ventas este mes todavía"
                    : "Sin ventas en ese mes"
              }
              description={
                onlyRecharges && methodFilter === "todos"
                  ? "Las ventas con nombres como «Recarga Claro» aparecen en este filtro."
                  : methodFilter !== "todos"
                  ? "Prueba con otro método o cambia de mes."
                  : isCurrentMonth
                    ? "Registra una venta desde el carrito de la izquierda."
                    : "Prueba con otro mes."
              }
            />
          ) : (
            <ul className="mt-3 divide-y divide-line dark:divide-line-dark">
              {visibleSales.map(({ sale: s, items, revenue, itemRevenue, cost }) => {
                const summary = items.map((i) => `${i.quantity}× ${i.product_name}`).join(", ");
                const showsPartialSale = onlyRecharges && items.length < (s.sale_items?.length ?? 0);
                return (
                  <li key={s.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-ink dark:text-ink-dark">
                        {s.client_name || "Cliente sin nombre"}
                      </p>
                      <p className="truncate text-xs text-ink-muted dark:text-ink-dark-muted">
                        {summary || "—"}
                      </p>
                      <p className="text-xs text-ink-muted dark:text-ink-dark-muted">
                        {formatDateTime(s.created_at)} · {onlyRecharges ? "Ganancia en recargas" : "Ganancia"} {formatCurrency(itemRevenue - cost)}
                        {s.payment_method
                          ? ` · ${PAYMENT_METHODS.find((m) => m.id === s.payment_method)?.label ?? s.payment_method}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-ink dark:text-ink-dark">
                        {formatCurrency(revenue)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setReceiptSale(s)}
                        className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-xs font-medium text-ink-muted hover:bg-black/5 dark:border-line-dark dark:hover:bg-white/10"
                      >
                        <IconDownload width={13} height={13} aria-hidden />
                        Recibo
                      </button>
                      <button
                        onClick={() => setEditingSale(s)}
                        disabled={readOnly}
                        aria-label={showsPartialSale ? "Editar venta completa" : "Editar venta"}
                        title={showsPartialSale ? "Editar venta completa" : undefined}
                        className="rounded-lg p-1.5 text-ink-muted hover:bg-black/5 disabled:hidden dark:hover:bg-white/10"
                      >
                        <IconEdit width={14} height={14} />
                      </button>
                      <button
                        onClick={() => setDeleting(s)}
                        disabled={!isAdmin || readOnly}
                        aria-label={showsPartialSale ? "Eliminar venta completa" : "Eliminar venta"}
                        title={showsPartialSale ? "Eliminar venta completa" : undefined}
                        className="rounded-lg p-1.5 text-ink-muted hover:bg-danger-soft hover:text-danger disabled:hidden dark:hover:bg-danger/10"
                      >
                        <IconTrash width={14} height={14} />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>

      <ReceiptModal
        key={`receipt-${receiptSale?.id ?? "none"}`}
        sale={receiptSale}
        onClose={() => setReceiptSale(null)}
        onDownload={handleReceipt}
      />

      <EditSaleModal
        key={editingSale?.id ?? "none"}
        open={!!editingSale}
        onClose={() => setEditingSale(null)}
        onSubmit={handleUpdateSale}
        sale={editingSale}
        products={products}
      />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDeleteSale}
        title="Eliminar venta"
        description="Se eliminará la venta completa, incluidos todos sus ítems, y se repondrá el stock de los productos de inventario. Esta acción no se puede deshacer."
        confirmLabel="Eliminar"
      />
    </div>
  );
}
