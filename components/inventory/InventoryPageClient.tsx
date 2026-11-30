"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { useShop } from "@/components/shop/ShopContext";
import { useToast } from "@/components/ui/Toaster";
import { useWriteGuard } from "@/hooks/useWriteGuard";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Input, Select } from "@/components/ui/Field";
import { Badge, Card } from "@/components/ui/Primitives";
import { EmptyState, ErrorState, SkeletonRow } from "@/components/ui/States";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ProductForm, type ProductFormValues } from "./ProductForm";
import { ImportExcelModal } from "./ImportExcelModal";
import { RequestedProductsCard } from "./RequestedProductsCard";
import { IconAlertTriangle, IconBox, IconDownload, IconEdit, IconPlus, IconSearch, IconTrash, IconUpload } from "@/components/ui/Icons";
import type { InventoryProduct } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";
import { exportToExcel } from "@/lib/export";

function isStockLow(product: InventoryProduct) {
  return product.stock_qty <= product.low_stock_threshold;
}

export function InventoryPageClient() {
  const supabase = createClient();
  const { shopId, isAdmin } = useShop();
  const { toast } = useToast();
  const { readOnly } = useWriteGuard();

  const [products, setProducts] = useState<InventoryProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryProduct | null>(null);
  const [deleting, setDeleting] = useState<InventoryProduct | null>(null);
  const stockWrites = useRef(new Set<string>());
  const [updatingStock, setUpdatingStock] = useState<ReadonlySet<string>>(() => new Set());

  async function load() {
    setLoading(true);
    setError(false);
    const { data, error: err } = await readAllRows<InventoryProduct>((from, to) =>
      supabase.from("inventory_products").select("*").order("name").order("id").range(from, to)
    );
    if (err) setError(true);
    else setProducts(data ?? []);
    setLoading(false);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const categories = useMemo(
    () => Array.from(new Set(products.map((p) => p.category).filter(Boolean))).sort(),
    [products]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => {
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.brand?.toLowerCase().includes(q) ||
        p.detail?.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q);
      const matchesCategory = !category || p.category === category;
      return matchesQuery && matchesCategory && (!lowStockOnly || isStockLow(p));
    });
  }, [products, query, category, lowStockOnly]);

  const hasFilters = Boolean(query || category || lowStockOnly);
  const lowStockCount = products.filter(isStockLow).length;
  const totalStock = products.reduce((sum, p) => sum + p.stock_qty, 0);

  function openProduct(product: InventoryProduct | null = null) {
    setEditing(product);
    setFormOpen(true);
  }

  async function handleSubmit(values: ProductFormValues) {
    if (readOnly) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;

    const payload = {
      name: values.name.trim(),
      brand: values.brand.trim() || null,
      category: values.category.trim() || "General",
      detail: values.detail.trim() || null,
      colors: values.colors.trim() || null,
      sale_price_cents: Math.round((parseFloat(values.sale_price || "0") || 0) * 100),
      cost_price_cents: Math.round((parseFloat(values.cost_price || "0") || 0) * 100),
      stock_qty: parseInt(values.stock_qty || "0", 10) || 0,
      low_stock_threshold: parseInt(values.low_stock_threshold || "0", 10) || 0,
    };

    if (editing) {
      const { error: err } = await supabase.from("inventory_products").update(payload).eq("id", editing.id);
      if (err) {
        toast({ title: "No se pudo actualizar", description: err.message, variant: "danger" });
        return;
      }
      toast({ title: "Producto actualizado", variant: "success" });
    } else {
      const { error: err } = await supabase
        .from("inventory_products")
        .insert({ ...payload, owner_id: user.id, shop_id: shopId });
      if (err) {
        toast({ title: "No se pudo crear el producto", description: err.message, variant: "danger" });
        return;
      }
      toast({ title: "Producto agregado", variant: "success" });
    }

    setFormOpen(false);
    setEditing(null);
    await load();
  }

  async function handleDelete() {
    if (!deleting || readOnly || !isAdmin) return;
    const { error: err } = await supabase.from("inventory_products").delete().eq("id", deleting.id);
    if (err) {
      toast({ title: "No se pudo eliminar", description: err.message, variant: "danger" });
    } else {
      toast({ title: "Producto eliminado", variant: "success" });
      setProducts((prev) => prev.filter((p) => p.id !== deleting.id));
    }
    setDeleting(null);
  }

  async function adjustStock(product: InventoryProduct, delta: number) {
    const nextQty = Math.max(0, product.stock_qty + delta);
    const pending = stockWrites.current;
    if (readOnly || nextQty === product.stock_qty || pending.has(product.id)) return;

    pending.add(product.id);
    setUpdatingStock(new Set(pending));
    try {
      const { data, error: err } = await supabase
        .from("inventory_products")
        .update({ stock_qty: nextQty })
        .eq("id", product.id)
        .eq("stock_qty", product.stock_qty)
        .select("*")
        .maybeSingle();
      if (err) throw err;

      if (data) {
        setProducts((prev) => prev.map((p) => p.id === product.id ? data as InventoryProduct : p));
        return;
      }

      const { data: latest, error: reloadError } = await supabase
        .from("inventory_products").select("*").eq("id", product.id).maybeSingle();
      if (reloadError) throw reloadError;
      setProducts((prev) => latest
        ? prev.map((p) => p.id === product.id ? latest as InventoryProduct : p)
        : prev.filter((p) => p.id !== product.id));
      toast({
        title: latest ? "El stock cambió en otra operación" : "El producto ya no está en el inventario",
        description: latest ? "Ya se muestra la cantidad actual. Puedes volver a ajustarla." : undefined,
        variant: "default",
      });
    } catch {
      toast({ title: "No se pudo confirmar el ajuste de stock", description: "Actualiza el listado antes de volver a intentarlo.", variant: "danger" });
    } finally {
      pending.delete(product.id);
      setUpdatingStock(new Set(pending));
    }
  }

  function handleExport() {
    const rows = filtered.map((p) => ({
      Producto: p.name,
      Marca: p.brand ?? "",
      Categoría: p.category,
      Detalle: p.detail ?? "",
      "Precio de venta": p.sale_price_cents / 100,
      Costo: p.cost_price_cents / 100,
      Stock: p.stock_qty,
      "Alerta si stock ≤": p.low_stock_threshold,
    }));

    if (rows.length === 0) {
      toast({ title: "No hay productos para exportar", variant: "danger" });
      return;
    }

    exportToExcel("inventario-danivo", "Inventario", rows);
    toast({ title: `${rows.length} productos exportados`, variant: "success" });
  }

  function renderStock(product: InventoryProduct) {
    const disabled = readOnly || updatingStock.has(product.id);
    const controlClass = "grid h-11 w-11 place-items-center rounded-lg border border-line text-lg text-ink-muted hover:bg-bg disabled:cursor-not-allowed disabled:opacity-40 dark:border-line-dark dark:text-ink-dark-muted dark:hover:bg-white/5 xl:h-8 xl:w-8 xl:text-base";
    return (
      <div className="flex shrink-0 items-center gap-1.5" aria-busy={updatingStock.has(product.id)}>
        <button type="button" onClick={() => void adjustStock(product, -1)} disabled={disabled || product.stock_qty <= 0} aria-label={`Restar stock a ${product.name}`} className={controlClass}>
          −
        </button>
        <span className={cn(
          "min-w-8 text-center font-semibold tabular-nums",
          isStockLow(product) && "text-warning dark:text-amber-300"
        )}>
          <span className="sr-only">Stock de {product.name}: </span>
          {product.stock_qty}
        </span>
        <button type="button" onClick={() => void adjustStock(product, 1)} disabled={disabled} aria-label={`Sumar stock a ${product.name}`} className={controlClass}>
          +
        </button>
      </div>
    );
  }

  function renderProductActions(product: InventoryProduct) {
    if (readOnly) return null;
    const disabled = updatingStock.has(product.id);
    return (
      <div className="flex shrink-0 justify-end gap-1">
        <button
          type="button"
          onClick={() => openProduct(product)}
          disabled={disabled}
          aria-label={`Editar ${product.name}`}
          title="Editar producto"
          className="grid h-11 w-11 place-items-center rounded-lg text-ink-muted hover:bg-bg hover:text-ink disabled:opacity-40 dark:text-ink-dark-muted dark:hover:bg-white/10 dark:hover:text-ink-dark xl:h-10 xl:w-10"
        >
          <IconEdit width={16} height={16} aria-hidden />
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => setDeleting(product)}
            disabled={disabled}
            aria-label={`Eliminar ${product.name}`}
            title="Eliminar producto"
            className="grid h-11 w-11 place-items-center rounded-lg text-ink-muted hover:bg-danger-soft hover:text-danger disabled:opacity-40 dark:text-ink-dark-muted dark:hover:bg-danger/15 dark:hover:text-red-300 xl:h-10 xl:w-10"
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
        title="Inventario"
        description={loading ? "Cargando inventario…" : error ? undefined : `${products.length} ${products.length === 1 ? "producto registrado" : "productos registrados"}`}
        actions={
          <>
            <Button type="button" className="min-h-11 whitespace-nowrap px-3 sm:px-4" disabled={readOnly} onClick={() => openProduct()}>
              <IconPlus width={17} height={17} aria-hidden />
              Agregar producto
            </Button>
            <Button type="button" variant="secondary" className="h-11 min-w-11 px-2.5 sm:px-3" disabled={readOnly} onClick={() => setImportOpen(true)} aria-label="Importar inventario de Excel" title="Importar Excel">
              <IconUpload width={16} height={16} aria-hidden />
              <span className="hidden sm:inline">Importar Excel</span>
            </Button>
            <Button type="button" variant="secondary" className="h-11 min-w-11 px-2.5 sm:px-3" disabled={loading || error} onClick={handleExport} aria-label="Exportar inventario a Excel" title="Exportar Excel">
              <IconDownload width={16} height={16} aria-hidden />
              <span className="hidden sm:inline">Exportar</span>
            </Button>
          </>
        }
      />

      <div className="min-w-0 space-y-4 p-4 sm:p-6">
        <div className="grid grid-cols-3 gap-2 sm:gap-4">
          <Card className="min-w-0 p-2.5 sm:p-4">
            <p className="text-xs font-medium text-ink-muted dark:text-ink-dark-muted sm:text-sm">Productos</p>
            <p className="mt-1.5 break-words text-xl font-semibold tabular-nums sm:text-2xl">{loading || error ? "—" : products.length}</p>
          </Card>
          <Card className="min-w-0 p-2.5 sm:p-4">
            <p className="text-xs font-medium text-ink-muted dark:text-ink-dark-muted sm:text-sm">Unidades</p>
            <p className="mt-1.5 break-words text-xl font-semibold tabular-nums sm:text-2xl">{loading || error ? "—" : totalStock}</p>
          </Card>
          <Card className={cn(
            "min-w-0",
            lowStockOnly && "border-warning bg-warning-soft dark:border-amber-400/45 dark:bg-amber-400/10"
          )}>
            <button
              type="button"
              aria-label="Filtrar por stock bajo"
              aria-pressed={lowStockOnly}
              disabled={loading || error}
              onClick={() => setLowStockOnly((active) => !active)}
              className="flex h-full w-full flex-col items-start rounded-2xl p-2.5 text-left transition-colors hover:bg-warning-soft/55 disabled:cursor-not-allowed dark:hover:bg-amber-400/10 sm:p-4"
            >
              <span className="flex flex-wrap items-center gap-x-1 text-xs font-semibold text-warning dark:text-amber-300 sm:text-sm">
                <IconAlertTriangle width={14} height={14} className="hidden shrink-0 sm:block" aria-hidden />
                Stock bajo
              </span>
              <span className="mt-1.5 max-w-full break-words text-xl font-semibold tabular-nums text-warning dark:text-amber-300 sm:text-2xl">
                {loading || error ? "—" : lowStockCount}
              </span>
            </button>
          </Card>
        </div>

        <RequestedProductsCard />

        <Card className="space-y-2.5 p-3 sm:p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
            <div className="relative min-w-0 flex-1 sm:min-w-52">
              <IconSearch width={16} height={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted" aria-hidden />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Producto, marca o detalle"
                className="h-11 pl-9 text-base sm:text-sm"
                aria-label="Buscar productos"
              />
            </div>
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-11 text-base sm:w-52 sm:text-sm"
              aria-label="Filtrar por categoría"
            >
              <option value="">Todas las categorías</option>
              {categories.map((name) => <option key={name} value={name}>{name}</option>)}
            </Select>
          </div>
          {hasFilters && (
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              {!loading && !error && (
                <p role="status" className="text-xs text-ink-muted dark:text-ink-dark-muted">
                  {filtered.length} {filtered.length === 1 ? "producto" : "productos"}{lowStockOnly && " con stock bajo"}
                </p>
              )}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("");
                  setLowStockOnly(false);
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
          <Card><ErrorState message="No pudimos cargar tu inventario." onRetry={load} /></Card>
        ) : filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<IconBox width={22} height={22} />}
              title={hasFilters ? "No encontramos productos" : "Aún no tienes productos"}
              description={hasFilters ? "Cambia los filtros para ver más productos." : "Agrega tu primer producto o repuesto al inventario."}
              action={!hasFilters && (
                <Button size="sm" disabled={readOnly} onClick={() => openProduct()}>
                  <IconPlus width={16} height={16} aria-hidden />
                  Agregar producto
                </Button>
              )}
            />
          </Card>
        ) : (
          <>
            <ul aria-label="Productos del inventario" className="grid gap-3 sm:grid-cols-2 md:grid-cols-1 lg:grid-cols-2 xl:hidden">
              {filtered.map((product) => (
                <li key={product.id} className="min-w-0">
                  <Card className="flex h-full flex-col gap-3 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="break-words text-xs font-semibold text-ink-muted dark:text-ink-dark-muted">{product.category}</p>
                        <h2 className="mt-0.5 break-words text-base font-semibold leading-snug">{product.name}</h2>
                        {product.brand && <p className="break-words text-xs text-ink-muted dark:text-ink-dark-muted">{product.brand}</p>}
                      </div>
                      {renderProductActions(product)}
                    </div>
                    {product.detail && <p className="break-words text-sm text-ink-muted dark:text-ink-dark-muted">{product.detail}</p>}
                    {product.colors && <p className="break-words text-xs text-ink-muted dark:text-ink-dark-muted">Colores: {product.colors}</p>}
                    <dl className="grid grid-cols-2 gap-2 rounded-lg bg-bg p-2.5 dark:bg-bg-dark">
                      <div className="min-w-0">
                        <dt className="text-xs text-ink-muted dark:text-ink-dark-muted">Precio de venta</dt>
                        <dd className="mt-0.5 break-words text-sm font-semibold tabular-nums">{product.sale_price_cents > 0 ? formatCurrency(product.sale_price_cents) : "—"}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-ink-muted dark:text-ink-dark-muted">Costo</dt>
                        <dd className="mt-0.5 break-words text-sm font-medium tabular-nums">{product.cost_price_cents > 0 ? formatCurrency(product.cost_price_cents) : "—"}</dd>
                      </div>
                    </dl>
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 dark:border-line-dark">
                      <div>
                        <p className="text-xs font-semibold text-ink-muted dark:text-ink-dark-muted">Stock</p>
                        {isStockLow(product) && (
                          <Badge tone={product.stock_qty === 0 ? "danger" : "warning"} className="mt-1">
                            {product.stock_qty === 0 ? "Agotado" : "Stock bajo"}
                          </Badge>
                        )}
                      </div>
                      {renderStock(product)}
                    </div>
                  </Card>
                </li>
              ))}
            </ul>

            <Card className="hidden overflow-x-auto xl:block">
              <table aria-label="Productos del inventario" className="w-full min-w-[720px] text-sm">
                <thead className="bg-bg/60 dark:bg-white/[0.03]">
                  <tr className="border-b border-line text-left text-xs text-ink-muted dark:border-line-dark dark:text-ink-dark-muted">
                    <th scope="col" className="px-4 py-3 font-semibold">Producto</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Categoría</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Detalle</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Costo</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Venta</th>
                    <th scope="col" className="px-3 py-3 font-semibold">Stock</th>
                    <th scope="col" className="px-3 py-3 text-right font-semibold">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line dark:divide-line-dark">
                  {filtered.map((product) => (
                    <tr key={product.id} className={cn(isStockLow(product) && "bg-warning-soft/30 dark:bg-amber-400/5")}>
                      <th scope="row" className="px-4 py-3 text-left font-semibold">
                        {product.name}
                        {product.brand && <span className="block text-xs font-normal text-ink-muted dark:text-ink-dark-muted">{product.brand}</span>}
                      </th>
                      <td className="px-3 py-3 text-ink-muted dark:text-ink-dark-muted">{product.category}</td>
                      <td className="px-3 py-3 text-ink-muted dark:text-ink-dark-muted">{product.detail || "—"}
                        {product.colors && <span className="block text-xs">Colores: {product.colors}</span>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-ink-muted dark:text-ink-dark-muted">
                        {product.cost_price_cents > 0 ? formatCurrency(product.cost_price_cents) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-medium tabular-nums">
                        {product.sale_price_cents > 0 ? formatCurrency(product.sale_price_cents) : "—"}
                      </td>
                      <td className="px-3 py-3">{renderStock(product)}</td>
                      <td className="px-3 py-3">{renderProductActions(product)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )}
      </div>

      {formOpen && (
        <ProductForm
          key={editing?.id ?? "new"}
          open
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onSubmit={handleSubmit}
          product={editing}
          categories={categories}
        />
      )}

      <ImportExcelModal open={importOpen} onClose={() => setImportOpen(false)} onImported={load} />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        title="Eliminar producto"
        description={`¿Seguro que quieres eliminar "${deleting?.name}"? Esta acción no se puede deshacer.`}
        confirmLabel="Eliminar"
      />
    </div>
  );
}
