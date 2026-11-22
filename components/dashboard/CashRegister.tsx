"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useShop } from "@/components/shop/ShopContext";
import { Badge, Card } from "@/components/ui/Primitives";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Field";
import { IconDownload } from "@/components/ui/Icons";
import { useToast } from "@/components/ui/Toaster";
import { cashDifferenceLabel, formatCashAmount, formatCashTime, type CashSession } from "@/lib/cashRegister";
import { paymentAmountCents } from "@/lib/orderPayments";
import { createClient } from "@/lib/supabase/client";
import type { DailyCash } from "@/lib/dailyCash";
import { formatDate } from "@/lib/utils";

type PendingClose = { opening: number; counted: number };

export function CashRegister({ day, session, cashReceived, cashSpent, unclassifiedCount }: {
  day: string;
  session: CashSession | null;
} & Pick<DailyCash, "cashReceived" | "cashSpent" | "unclassifiedCount">) {
  const { shopId, shopName, readOnly } = useShop();
  const { toast } = useToast();
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [editingOpening, setEditingOpening] = useState(false);
  const [pendingClose, setPendingClose] = useState<PendingClose | null>(null);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [inputError, setInputError] = useState("");
  const busy = saving || refreshing;
  const closed = session?.closed_at ? session : null;
  const received = closed?.cash_received_cents ?? cashReceived;
  const spent = closed?.cash_spent_cents ?? cashSpent;
  const unclassified = closed?.unclassified_count ?? unclassifiedCount;
  const expected = session ? session.opening_cents + received - spent : null;
  const difference = closed && expected !== null ? closed.counted_cents - expected : null;
  const editing = !session || editingOpening;

  async function save(amount: number, closing?: PendingClose) {
    if (readOnly || busy) return;
    setSaving(true);
    const payload = { p_shop_id: shopId, p_cash_date: day };
    try {
      const supabase = createClient();
      const { error } = closing
        ? await supabase.rpc("close_daily_cash", { ...payload, p_opening_cents: closing.opening, p_counted_cents: amount })
        : await supabase.rpc("save_daily_cash_opening", { ...payload, p_opening_cents: amount });
      setPendingClose(null);
      if (error) {
        toast({ title: "No se pudo guardar la caja", description: error.message, variant: "danger" });
      } else {
        setEditingOpening(false);
        toast({ title: closing ? "Cierre de caja guardado" : "Efectivo de apertura guardado", variant: "success" });
      }
      startRefresh(() => router.refresh());
    } catch {
      setPendingClose(null);
      toast({ title: "No se pudo confirmar el guardado", description: "Revisa la conexión y el estado de la caja antes de reintentar.", variant: "danger" });
    } finally {
      setSaving(false);
    }
  }

  function submitAmount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const entered = String(new FormData(event.currentTarget).get("amount") ?? "");
    const amount = paymentAmountCents(entered.replace(",", "."));
    if (amount === null) {
      setInputError("Ingresa un monto válido en pesos. Puedes ingresar 0.");
      return;
    }
    setInputError("");
    if (editing) void save(amount);
    else if (session) setPendingClose({ opening: session.opening_cents, counted: amount });
  }

  async function download() {
    if (!closed) return;
    setDownloading(true);
    try {
      const { downloadCashClosingPdf } = await import("@/lib/cashClosingPdf");
      await downloadCashClosingPdf(closed, shopName);
    } catch {
      toast({ title: "No se pudo descargar el PDF", description: "Intenta descargarlo de nuevo.", variant: "danger" });
    } finally {
      setDownloading(false);
    }
  }

  const amounts = session ? [
    { label: "Efectivo de apertura", amount: session.opening_cents },
    { label: "Cobros netos en efectivo", amount: received },
    { label: "Gastos en efectivo", amount: spent },
    { label: "Efectivo esperado", amount: expected ?? 0 },
  ] : [];

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-display text-lg font-semibold">Control de efectivo</h2>
          <Badge tone={closed ? "success" : session ? "accent" : "neutral"}>{closed ? "Cerrada" : session ? "Abierta" : "Sin apertura"}</Badge>
        </div>
        {closed && (
          <Button type="button" variant="secondary" className="h-11" onClick={download} loading={downloading}>
            <IconDownload width={16} height={16} aria-hidden /> Descargar PDF
          </Button>
        )}
      </div>

      {session ? (
        <dl className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {amounts.map(({ label, amount }) => (
            <div key={label} className="min-w-0 rounded-xl bg-bg p-3 dark:bg-white/5">
              <dt className="text-xs font-medium text-ink-muted dark:text-ink-dark-muted">{label}</dt>
              <dd className="mt-1 [overflow-wrap:anywhere] font-semibold tabular-nums">{formatCashAmount(amount)}</dd>
            </div>
          ))}
        </dl>
      ) : <p className="text-sm text-ink-muted dark:text-ink-dark-muted">Anota con cuánto efectivo empiezas el día.</p>}

      {unclassified > 0 && (
        <p className="rounded-lg bg-warning-soft p-2.5 text-sm text-warning dark:bg-amber-400/15 dark:text-amber-300">
          {unclassified === 1
            ? "Hay 1 movimiento sin método de pago. Queda fuera del saldo de efectivo."
            : `Hay ${unclassified} movimientos sin método de pago. Quedan fuera del saldo de efectivo.`}
        </p>
      )}

      {closed && difference !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3 dark:border-line-dark">
          <div>
            <p className="text-sm font-semibold">Efectivo contado · {formatCashAmount(closed.counted_cents)}</p>
            <p className="mt-1 text-xs text-ink-muted dark:text-ink-dark-muted">Cierre guardado el {formatCashTime(closed.closed_at)}</p>
          </div>
          <Badge tone={difference < 0 ? "danger" : difference > 0 ? "warning" : "success"} dot={false}>
            {cashDifferenceLabel(difference)}{difference !== 0 && ` · ${formatCashAmount(Math.abs(difference))}`}
          </Badge>
        </div>
      )}

      {!closed && !readOnly && (
        <form className="space-y-2" onSubmit={submitAmount}>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block min-w-0 grow basis-full text-sm font-medium sm:max-w-[17rem] sm:basis-auto">
              {editing ? "Efectivo de apertura (COP)" : "Efectivo contado (COP)"}
              <Input
                key={editing ? `opening-${session?.opening_cents ?? "new"}` : "counted"}
                name="amount"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                className="mt-1 block h-11 min-w-0 text-base sm:text-sm"
                defaultValue={editing && session ? session.opening_cents / 100 : undefined}
                placeholder="0"
                error={Boolean(inputError)}
                aria-invalid={Boolean(inputError)}
                onChange={() => setInputError("")}
                required
                disabled={busy}
              />
            </label>
            <Button type="submit" className="h-11" disabled={busy} loading={saving && editing}>
              {editing ? "Guardar apertura" : "Revisar cierre"}
            </Button>
            {session && (
              <Button type="button" className="h-11" variant="ghost" disabled={busy} onClick={() => {
                setInputError("");
                setEditingOpening(!editingOpening);
              }}>
                {editingOpening ? "Cancelar" : "Corregir apertura"}
              </Button>
            )}
          </div>
          {inputError && <p role="alert" className="text-sm text-danger">{inputError}</p>}
        </form>
      )}

      <ConfirmDialog
        open={pendingClose !== null}
        onClose={() => { if (!saving) setPendingClose(null); }}
        onConfirm={async () => { if (pendingClose) await save(pendingClose.counted, pendingClose); }}
        title="Cerrar caja del día"
        description={pendingClose ? `Guardarás ${formatCashAmount(pendingClose.counted)} como efectivo contado del ${formatDate(day)}. El historial conservará el saldo calculado al confirmar.` : ""}
        confirmLabel="Guardar cierre"
        danger={false}
      />
    </Card>
  );
}
