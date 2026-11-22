"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Primitives";
import { FieldWrapper, Input, Select } from "@/components/ui/Field";
import { useToast } from "@/components/ui/Toaster";
import { createClient } from "@/lib/supabase/client";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { PAYMENT_METHODS, type OrderPayment, type ServiceOrder } from "@/lib/types";
import { formatCurrency, formatDate, getOrderBalance } from "@/lib/utils";
import { isReportDateKey, reportDateKey } from "@/lib/reportingPeriod";
import { isMissingOrderPayments, ORDER_PAYMENTS_SETUP_MESSAGE, paymentAmountCents, paymentMethodLabel } from "@/lib/orderPayments";

export function OrderPaymentsModal({
  order,
  onClose,
  onOrderChange,
  readOnly,
  isAdmin,
}: {
  order: ServiceOrder;
  onClose: () => void;
  onOrderChange: (order: ServiceOrder) => void;
  readOnly: boolean;
  isAdmin: boolean;
}) {
  const supabase = createClient();
  const { toast } = useToast();
  const orderId = order.id;
  const [payments, setPayments] = useState<OrderPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("");
  const [date, setDate] = useState(() => reportDateKey());
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [reversing, setReversing] = useState<OrderPayment | null>(null);
  const [pendingReverse, setPendingReverse] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  const operationInFlight = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    // A single database snapshot keeps the displayed saldo and ledger in sync.
    const { data, error: queryError } = await supabase.from("service_orders")
      .select("*, order_payments(id, order_id, order_number, payment_date, payment_method, amount_cents, reverses_id, created_at)")
      .eq("id", orderId).is("deleted_at", null).maybeSingle();
    if (queryError || !data) {
      setError(queryError?.code === "PGRST200" || isMissingOrderPayments(queryError)
        ? ORDER_PAYMENTS_SETUP_MESSAGE
        : "No pudimos cargar los abonos de esta orden.");
    } else {
      const { order_payments, ...updatedOrder } = data as ServiceOrder & { order_payments: OrderPayment[] };
      // Read beyond the nested API limit if the order has a very large history.
      if (order_payments.length >= 1000) {
        const complete = await readAllRows<OrderPayment>((from, to) =>
          supabase.from("order_payments").select("*").eq("order_id", orderId).order("id").range(from, to)
        );
        if (complete.error) {
          setError("No pudimos cargar el historial completo de la orden.");
          setLoading(false);
          return;
        }
        setPayments(complete.data ?? []);
      } else {
        setPayments(order_payments);
      }
      onOrderChange(updatedOrder);
    }
    setLoading(false);
  }, [onOrderChange, orderId, supabase]);

  useEffect(() => { void load(); }, [load]);

  const balance = getOrderBalance(order);
  const historicalAmount = order.legacy_paid_cents ?? order.paid_cents;
  const reversed = new Set(payments.map((payment) => payment.reverses_id));
  const ordered = [...payments].sort((a, b) =>
    b.payment_date.localeCompare(a.payment_date) || b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id)
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    if (readOnly || loading || error || operationInFlight.current) return;
    const cents = paymentAmountCents(amount);
    if (cents === null || cents <= 0 || !method || !isReportDateKey(date) || date > reportDateKey()) {
      setFormError("Completa el monto, el método y la fecha del abono.");
      return;
    }
    const key = JSON.stringify([cents, method, date]);
    if (cents > balance && request.current?.key !== key) {
      setFormError("El monto supera el saldo pendiente.");
      return;
    }
    if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
    const requestId = request.current.id;
    setFormError("");
    operationInFlight.current = true;
    setSaving(true);
    try {
      const { data, error: writeError } = await supabase.rpc("record_order_payment", {
        p_order_id: orderId, p_amount_cents: cents, p_payment_method: method, p_payment_date: date, p_request_id: requestId,
      });
      if (writeError || !data) {
        setFormError(isMissingOrderPayments(writeError) ? ORDER_PAYMENTS_SETUP_MESSAGE : writeError?.message ?? "No se pudo guardar el abono.");
        return;
      }
      onOrderChange(data as ServiceOrder);
      setAmount("");
      request.current = null;
      toast({ title: "Abono registrado", variant: "success" });
      await load();
    } finally {
      operationInFlight.current = false;
      setSaving(false);
    }
  }

  async function reverse() {
    if (!reversing || readOnly || !isAdmin || operationInFlight.current) return;
    operationInFlight.current = true;
    setPendingReverse(true);
    try {
      const { data, error: writeError } = await supabase.rpc("reverse_order_payment", { p_payment_id: reversing.id });
      if (writeError || !data) {
        toast({ title: "No se pudo reversar el abono", description: writeError?.message, variant: "danger" });
        return;
      }
      onOrderChange(data as ServiceOrder);
      setReversing(null);
      toast({ title: "Reversión registrada en caja", variant: "success" });
      await load();
    } finally {
      operationInFlight.current = false;
      setPendingReverse(false);
    }
  }

  return (
    <Modal open onClose={saving || pendingReverse ? () => {} : onClose} size="lg" title={`Abonos de ${order.order_number}`} description={order.client_name}>
      <dl className="grid grid-cols-2 gap-3 rounded-xl bg-bg p-3 dark:bg-bg-dark">
        <div><dt className="text-xs text-ink-muted dark:text-ink-dark-muted">Abonado</dt><dd className="break-words font-semibold tabular-nums">{formatCurrency(order.paid_cents)}</dd></div>
        <div><dt className="text-xs text-ink-muted dark:text-ink-dark-muted">Saldo pendiente</dt><dd className="break-words font-semibold tabular-nums">{formatCurrency(balance)}</dd></div>
      </dl>
      {error ? (
        <div className="mt-4 text-sm" role="alert">
          <p>{error}</p>
          <Button type="button" variant="secondary" size="sm" className="mt-2" onClick={load}>Reintentar</Button>
        </div>
      ) : loading ? (
        <p className="mt-4 text-sm text-ink-muted dark:text-ink-dark-muted" role="status">Cargando abonos…</p>
      ) : (
        <>
          {!readOnly && (balance > 0 || Boolean(request.current)) && (
            <form onSubmit={save} className="mt-5 space-y-3">
              <h3 className="font-semibold">Registrar abono</h3>
              <div className="grid gap-3 min-[390px]:grid-cols-2 sm:grid-cols-3">
                <FieldWrapper label="Monto del abono" htmlFor="receipt-amount" required>
                  <Input id="receipt-amount" type="number" inputMode="decimal" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
                </FieldWrapper>
                <FieldWrapper label="Método" htmlFor="receipt-method" required>
                  <Select id="receipt-method" value={method} onChange={(e) => setMethod(e.target.value)} required>
                    <option value="">Seleccionar</option>
                    {PAYMENT_METHODS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                  </Select>
                </FieldWrapper>
                <FieldWrapper label="Fecha del pago" htmlFor="receipt-date" required>
                  <Input id="receipt-date" type="date" max={reportDateKey()} value={date} onChange={(e) => setDate(e.target.value)} required />
                </FieldWrapper>
              </div>
              {formError && <p className="text-sm text-danger dark:text-red-300" role="alert">{formError}</p>}
              <Button type="submit" loading={saving} disabled={pendingReverse}>Guardar abono</Button>
            </form>
          )}
          <section className="mt-5 space-y-2 border-t border-line pt-4 dark:border-line-dark">
            <h3 className="font-semibold">Historial</h3>
            {historicalAmount !== 0 && (
              <p className="rounded-lg bg-bg px-3 py-2 text-sm text-ink-muted dark:bg-bg-dark dark:text-ink-dark-muted">
                Abonos anteriores sin fecha registrada <strong>{formatCurrency(historicalAmount)}</strong>
              </p>
            )}
            {ordered.length === 0 ? (
              <p className="text-sm text-ink-muted dark:text-ink-dark-muted">Aún no hay movimientos con fecha.</p>
            ) : (
              <ul className="divide-y divide-line dark:divide-line-dark">
                {ordered.map((payment) => (
                  <li key={payment.id} className="py-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold tabular-nums">{formatCurrency(payment.amount_cents)}</p>
                        <p className="text-xs text-ink-muted dark:text-ink-dark-muted">
                          {formatDate(payment.payment_date)} · {paymentMethodLabel(payment.payment_method)}
                        </p>
                      </div>
                      {payment.reverses_id ? <Badge tone="warning">Reversión</Badge> :
                        reversed.has(payment.id) ? <Badge>Reversado</Badge> :
                        isAdmin && !readOnly && (
                          <Button type="button" variant="ghost" size="sm" onClick={() => setReversing(payment)} disabled={saving || pendingReverse}>
                            Reversar
                          </Button>
                        )}
                    </div>
                    {reversing?.id === payment.id && (
                      <div className="mt-2 space-y-2 rounded-lg border border-line p-3 dark:border-line-dark">
                        <p className="text-sm">Se descontará {formatCurrency(payment.amount_cents)} del saldo abonado y la reversión quedará registrada en la caja de hoy.</p>
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="secondary" onClick={() => setReversing(null)} disabled={pendingReverse}>Cancelar</Button>
                          <Button type="button" size="sm" variant="danger" onClick={reverse} loading={pendingReverse}>Confirmar reversión</Button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </Modal>
  );
}
