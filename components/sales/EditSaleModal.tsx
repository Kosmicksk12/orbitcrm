"use client";

import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, FieldWrapper } from "@/components/ui/Field";
import { PAYMENT_METHODS, type InventoryProduct, type Sale } from "@/lib/types";
import { cn, formatCurrency } from "@/lib/utils";

interface EditableLine {
  id: string;
  name: string;
  quantity: number;
  price: string; // pesos, as text for the input
  cost: string; // pesos, as text for the input
}

interface NewLine {
  key: string;
  name: string;
  productId: string | null; // null = personalizado (no toca stock)
  quantity: number;
  maxStock: number | null;
  priceCents: number;
  costCents: number;
}

export interface NewSaleItem {
  product_id: string | null;
  quantity: number;
  custom_name?: string;
  custom_price_cents?: number;
  custom_cost_cents?: number;
}

export interface EditSalePayload {
  clientName: string;
  paymentMethod: string;
  items: { id: string; unit_price_cents: number; unit_cost_cents: number }[];
  newItems: NewSaleItem[];
}

export function EditSaleModal({
  open,
  onClose,
  onSubmit,
  sale,
  products,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: EditSalePayload) => Promise<void>;
  sale: Sale | null;
  products: InventoryProduct[];
}) {
  const [newLines, setNewLines] = useState<NewLine[]>([]);
  const [query, setQuery] = useState("");
  const [customOpen, setCustomOpen] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customPrice, setCustomPrice] = useState("");
  const [customCost, setCustomCost] = useState("");
  const [customQty, setCustomQty] = useState("1");
  const [clientName, setClientName] = useState(sale?.client_name ?? "");
  const [paymentMethod, setPaymentMethod] = useState<string>(sale?.payment_method ?? "");
  const [lines, setLines] = useState<EditableLine[]>(
    (sale?.sale_items ?? []).map((i) => ({
      id: i.id,
      name: i.product_name,
      quantity: i.quantity,
      price: (i.unit_price_cents / 100).toString(),
      cost: (i.unit_cost_cents / 100).toString(),
    }))
  );
  const [loading, setLoading] = useState(false);

  function updateLine(id: string, field: "price" | "cost", value: string) {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, [field]: value } : l)));
  }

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

  function addProduct(p: InventoryProduct) {
    setNewLines((prev) => {
      const existing = prev.find((l) => l.productId === p.id);
      if (existing) {
        return prev.map((l) => (l.productId === p.id ? { ...l, quantity: Math.min(l.quantity + 1, p.stock_qty) } : l));
      }
      return [
        ...prev,
        {
          key: p.id,
          name: p.name,
          productId: p.id,
          quantity: 1,
          maxStock: p.stock_qty,
          priceCents: p.sale_price_cents,
          costCents: p.cost_price_cents,
        },
      ];
    });
    setQuery("");
  }

  function addCustom() {
    if (!customName.trim()) return;
    setNewLines((prev) => [
      ...prev,
      {
        key: `custom-${Date.now()}`,
        name: customName.trim(),
        productId: null,
        quantity: Math.max(1, parseInt(customQty || "1", 10) || 1),
        maxStock: null,
        priceCents: Math.round((parseFloat(customPrice || "0") || 0) * 100),
        costCents: Math.round((parseFloat(customCost || "0") || 0) * 100),
      },
    ]);
    setCustomName("");
    setCustomPrice("");
    setCustomCost("");
    setCustomQty("1");
    setCustomOpen(false);
  }

  function changeNewQty(key: string, delta: number) {
    setNewLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = l.quantity + delta;
        const capped = l.maxStock != null ? Math.min(next, l.maxStock) : next;
        return { ...l, quantity: Math.max(1, capped) };
      })
    );
  }

  const totalPreview =
    lines.reduce((sum, l) => sum + Math.round((parseFloat(l.price || "0") || 0) * 100) * l.quantity, 0) +
    newLines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
  const profitPreview =
    lines.reduce((sum, l) => {
      const price = Math.round((parseFloat(l.price || "0") || 0) * 100);
      const cost = Math.round((parseFloat(l.cost || "0") || 0) * 100);
      return sum + (price - cost) * l.quantity;
    }, 0) + newLines.reduce((sum, l) => sum + (l.priceCents - l.costCents) * l.quantity, 0);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      await onSubmit({
        clientName,
        paymentMethod,
        items: lines.map((l) => ({
          id: l.id,
          unit_price_cents: Math.round((parseFloat(l.price || "0") || 0) * 100),
          unit_cost_cents: Math.round((parseFloat(l.cost || "0") || 0) * 100),
        })),
        newItems: newLines.map((l) =>
          l.productId
            ? { product_id: l.productId, quantity: l.quantity }
            : {
                product_id: null,
                quantity: l.quantity,
                custom_name: l.name,
                custom_price_cents: l.priceCents,
                custom_cost_cents: l.costCents,
              }
        ),
      });
    } finally {
      setLoading(false);
    }
  }

  if (!sale) return null;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Editar venta"
      description="Corrige el cliente, el precio o el costo de cada ítem, o agrega otro producto a esta venta. La cantidad de los ítems ya vendidos no se cambia aquí."
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <FieldWrapper label="Cliente" htmlFor="edit-client-name">
          <Input
            id="edit-client-name"
            value={clientName}
            onChange={(e) => setClientName(e.target.value)}
            placeholder="Nombre del cliente (opcional)"
          />
        </FieldWrapper>

        <div>
          <p className="mb-1.5 text-sm font-medium text-ink dark:text-ink-dark">
            Método de pago <span className="font-normal text-ink-muted dark:text-ink-dark-muted">(opcional)</span>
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

        <div className="space-y-3">
          {lines.map((l) => (
            <div key={l.id} className="rounded-xl border border-line p-3 dark:border-line-dark">
              <p className="text-sm font-medium text-ink dark:text-ink-dark">
                {l.quantity}× {l.name}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <FieldWrapper label="Costo" htmlFor={`cost-${l.id}`}>
                  <Input
                    id={`cost-${l.id}`}
                    type="number"
                    min="0"
                    step="1"
                    inputMode="decimal"
                    value={l.cost}
                    onChange={(e) => updateLine(l.id, "cost", e.target.value)}
                  />
                </FieldWrapper>
                <FieldWrapper label="Precio de venta" htmlFor={`price-${l.id}`}>
                  <Input
                    id={`price-${l.id}`}
                    type="number"
                    min="0"
                    step="1"
                    inputMode="decimal"
                    value={l.price}
                    onChange={(e) => updateLine(l.id, "price", e.target.value)}
                  />
                </FieldWrapper>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-2 rounded-xl border border-dashed border-line p-3 dark:border-line-dark">
          <p className="text-sm font-medium text-ink dark:text-ink-dark">Agregar otro producto</p>
          <div className="relative">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Busca un producto del inventario…"
              aria-label="Buscar producto para agregar"
              autoComplete="off"
            />
            {q && (
              <div className="absolute z-20 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-line bg-surface shadow-popover dark:border-line-dark dark:bg-surface-dark">
                {searchResults.length === 0 ? (
                  <p className="px-3 py-4 text-center text-sm text-ink-muted dark:text-ink-dark-muted">Sin resultados.</p>
                ) : (
                  searchResults.slice(0, 8).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProduct(p)}
                      disabled={p.stock_qty === 0}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-bg disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-white/5"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm text-ink dark:text-ink-dark">{p.name}</span>
                        <span className="block truncate text-xs text-ink-muted dark:text-ink-dark-muted">
                          {p.detail ? `${p.detail} · ` : ""}
                          {p.stock_qty === 0 ? "Sin stock" : `${p.stock_qty} en stock`}
                        </span>
                      </span>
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
              type="button"
              onClick={() => setCustomOpen(true)}
              className="text-xs font-medium text-accent hover:underline"
            >
              + Ítem personalizado (no descuenta stock)
            </button>
          ) : (
            <div className="space-y-2">
              <Input
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Nombre del ítem"
                aria-label="Nombre del ítem personalizado"
              />
              <div className="flex gap-2">
                <Input type="number" min="0" step="1" inputMode="decimal" value={customCost} onChange={(e) => setCustomCost(e.target.value)} placeholder="Costo" className="flex-1" aria-label="Costo" />
                <Input type="number" min="0" step="1" inputMode="decimal" value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} placeholder="Precio" className="flex-1" aria-label="Precio" />
                <Input type="number" min="1" step="1" value={customQty} onChange={(e) => setCustomQty(e.target.value)} className="w-20" aria-label="Cantidad" />
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" size="sm" variant="secondary" onClick={() => setCustomOpen(false)}>
                  Cancelar
                </Button>
                <Button type="button" size="sm" onClick={addCustom} disabled={!customName.trim()}>
                  Agregar
                </Button>
              </div>
            </div>
          )}

          {newLines.map((l) => (
            <div key={l.key} className="flex items-center gap-2 rounded-lg bg-accent-50 p-2.5 dark:bg-accent/10">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink dark:text-ink-dark">
                  {l.name}
                  <span className="ml-1.5 text-xs font-normal text-accent">· nuevo</span>
                </p>
                <p className="text-xs text-ink-muted dark:text-ink-dark-muted">{formatCurrency(l.priceCents)} c/u</p>
              </div>
              <button type="button" onClick={() => changeNewQty(l.key, -1)} aria-label="Menos" className="flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-muted dark:border-line-dark">
                −
              </button>
              <span className="w-6 text-center font-mono text-sm">{l.quantity}</span>
              <button
                type="button"
                onClick={() => changeNewQty(l.key, 1)}
                disabled={l.maxStock != null && l.quantity >= l.maxStock}
                aria-label="Más"
                className="flex h-7 w-7 items-center justify-center rounded-lg border border-line text-ink-muted disabled:opacity-30 dark:border-line-dark"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => setNewLines((prev) => prev.filter((x) => x.key !== l.key))}
                aria-label={`Quitar ${l.name}`}
                className="rounded-md p-1 text-xs text-ink-muted hover:text-danger"
              >
                ✕
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between rounded-xl bg-accent-50 p-3 text-sm dark:bg-accent/10">
          <div>
            <p className="text-ink-muted dark:text-ink-dark-muted">Nuevo total</p>
            <p className="font-mono font-semibold text-ink dark:text-ink-dark">
              {formatCurrency(totalPreview)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-ink-muted dark:text-ink-dark-muted">Ganancia neta</p>
            <p className="font-mono font-semibold text-accent-700 dark:text-accent-400">
              {formatCurrency(profitPreview)}
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-1">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button type="submit" loading={loading}>
            Guardar cambios
          </Button>
        </div>
      </form>
    </Modal>
  );
}
