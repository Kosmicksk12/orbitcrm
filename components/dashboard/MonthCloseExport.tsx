"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { readAllRows } from "@/lib/supabase/readAllRows";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toaster";
import { IconDownload } from "@/components/ui/Icons";
import { exportWorkbook } from "@/lib/export";
import { PAYMENT_METHODS, type Expense, type PaymentMethod, type Sale, type ServiceOrder } from "@/lib/types";
import { getOrderBalance } from "@/lib/utils";
import { reportDateKey, reportRange } from "@/lib/reportingPeriod";
import { getSaleCost, summarizeFinances } from "@/lib/financialSummary";

export function MonthCloseExport({ monthKey, monthLabel }: { monthKey: string; monthLabel: string }) {
  const supabase = createClient();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  async function handleExport() {
    setLoading(true);
    try {
      const { start, end, startDate, endDate } = reportRange(monthKey);
      const [{ data: ordersData, error: ordersErr }, { data: salesData, error: salesErr }, { data: expensesData, error: expensesErr }] =
        await Promise.all([
          readAllRows<ServiceOrder>((from, to) => supabase.from("service_orders").select("*").is("deleted_at", null)
            .gte("created_at", start).lt("created_at", end).order("created_at").order("id").range(from, to)),
          readAllRows<Sale>((from, to) => supabase.from("sales").select("*, sale_items(*)")
            .gte("created_at", start).lt("created_at", end).order("created_at").order("id").range(from, to)),
          readAllRows<Expense>((from, to) => supabase.from("expenses").select("*").is("deleted_at", null)
            .gte("expense_date", startDate).lt("expense_date", endDate)
            .order("expense_date").order("id").range(from, to)),
        ]);

      const exportError = ordersErr || salesErr || expensesErr;
      if (exportError) throw new Error(exportError.message);

      const orders = ordersData ?? [];
      const sales = salesData ?? [];
      const expenses = expensesData ?? [];

      const { repairSales, repairCost, repairMargin, accessorySales, accessoryCost, accessoryMargin, totalExpenses, netResult } =
        summarizeFinances(orders, sales, expenses);
      const repairsPaid = orders.reduce((sum, o) => sum + o.paid_cents, 0);
      const repairsPending = orders.reduce((sum, o) => sum + getOrderBalance(o), 0);
      const repairsOverpaid = repairsPaid + repairsPending - repairSales;

      const toPesos = (cents: number) => Math.round(cents) / 100;
      const methodLabel = (m: string | null) =>
        PAYMENT_METHODS.find((x) => x.id === m)?.label ?? "";

      const paidByMethod = new Map<PaymentMethod | null, number>();
      for (const order of orders) {
        const method = order.payment_method ?? null;
        paidByMethod.set(method, (paidByMethod.get(method) ?? 0) + order.paid_cents);
      }
      const salesByMethod = new Map<PaymentMethod | null, number>();
      for (const sale of sales) {
        const method = sale.payment_method ?? null;
        salesByMethod.set(method, (salesByMethod.get(method) ?? 0) + sale.total_cents);
      }
      const methodRows = [
        ...[...PAYMENT_METHODS, { id: null, label: "Sin registrar" }].map((method) => ({
          "Método de pago": method.label,
          "Abonos acumulados de reparaciones": toPesos(paidByMethod.get(method.id) ?? 0),
          "Ventas de accesorios": toPesos(salesByMethod.get(method.id) ?? 0),
        })),
        {
          "Método de pago": "TOTAL",
          "Abonos acumulados de reparaciones": toPesos(repairsPaid),
          "Ventas de accesorios": toPesos(accessorySales),
        },
      ];

      const summaryRows = [
        { Concepto: "Valor de las órdenes de reparación", Valor: toPesos(repairSales) },
        { Concepto: "Abonos registrados de reparaciones", Valor: toPesos(repairsPaid) },
        { Concepto: "Saldo pendiente de reparaciones", Valor: toPesos(repairsPending) },
        ...(repairsOverpaid > 0 ? [{ Concepto: "Excedente abonado", Valor: toPesos(repairsOverpaid) }] : []),
        { Concepto: "Costo de repuestos (reparaciones)", Valor: toPesos(repairCost) },
        { Concepto: "Margen de reparaciones", Valor: toPesos(repairMargin) },
        { Concepto: "Ventas de accesorios", Valor: toPesos(accessorySales) },
        { Concepto: "Costo de accesorios vendidos", Valor: toPesos(accessoryCost) },
        { Concepto: "Margen de accesorios", Valor: toPesos(accessoryMargin) },
        { Concepto: "Gastos del mes", Valor: toPesos(totalExpenses) },
        { Concepto: "Resultado según el valor de las órdenes", Valor: toPesos(netResult) },
        { Concepto: "Período", Valor: monthLabel },
        { Concepto: "Selección de reparaciones", Valor: "Órdenes creadas durante el mes" },
        { Concepto: "Período de los pagos de reparación", Valor: "Acumulado al generar el Excel" },
        { Concepto: "Método de los abonos", Valor: "Método guardado en cada orden" },
      ];

      const repairRows = orders.map((o) => ({
        "N.º de orden": o.order_number,
        Cliente: o.client_name,
        Equipo: [o.device_brand, o.device_model].filter(Boolean).join(" ") || "—",
        Total: toPesos(o.total_cents),
        "Abonado registrado": toPesos(o.paid_cents),
        "Saldo pendiente": toPesos(getOrderBalance(o)),
        Costo: toPesos(o.cost_cents),
        Ganancia: toPesos(o.total_cents - o.cost_cents),
        "Método de pago": methodLabel(o.payment_method),
        Fecha: reportDateKey(o.created_at),
      }));

      const saleRows = sales.map((s) => {
        const items = s.sale_items ?? [];
        const cost = getSaleCost(items);
        return {
          Cliente: s.client_name || "Sin nombre",
          Productos: items.map((i) => `${i.quantity}× ${i.product_name}`).join(", ") || "—",
          Total: toPesos(s.total_cents),
          Costo: toPesos(cost),
          Ganancia: toPesos(s.total_cents - cost),
          "Método de pago": methodLabel(s.payment_method),
          Fecha: reportDateKey(s.created_at),
        };
      });

      const expenseRows = expenses.map((e) => ({
        Categoría: e.category,
        Descripción: e.description,
        Valor: toPesos(e.amount_cents),
        Fecha: e.expense_date,
      }));

      exportWorkbook(`cierre-de-mes-${monthKey}`, [
        { name: "Resumen", rows: summaryRows },
        { name: "Por método de pago", rows: methodRows },
        { name: "Reparaciones", rows: repairRows },
        { name: "Ventas accesorios", rows: saleRows },
        { name: "Gastos", rows: expenseRows },
      ]);

      toast({ title: "Cierre generado", description: monthLabel, variant: "success" });
    } catch {
      toast({ title: "No se pudo generar el cierre", description: "Intenta de nuevo.", variant: "danger" });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button variant="secondary" onClick={handleExport} loading={loading} aria-label="Exportar cierre de mes a Excel">
      <IconDownload width={14} height={14} />
      Cierre en Excel
    </Button>
  );
}
