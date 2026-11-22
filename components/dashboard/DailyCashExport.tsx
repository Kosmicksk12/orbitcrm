"use client";

import { Button } from "@/components/ui/Button";
import { IconDownload } from "@/components/ui/Icons";
import { exportWorkbook } from "@/lib/export";
import { paymentMethodLabel } from "@/lib/orderPayments";
import type { DailyCash } from "@/lib/dailyCash";

export function DailyCashExport({ day, report }: { day: string; report: DailyCash }) {
  function download() {
    exportWorkbook(`caja-diaria-${day}`, [
      {
        name: "Resumen",
        rows: [
          { Concepto: "Fecha", Valor: day },
          { Concepto: "Cobros de reparaciones con reversiones", Valor: report.repairs / 100 },
          { Concepto: "Ventas de accesorios", Valor: report.accessories / 100 },
          { Concepto: "Gastos registrados", Valor: report.totalExpenses / 100 },
          { Concepto: "Flujo neto registrado", Valor: report.net / 100 },
        ],
      },
      {
        name: "Por método de pago",
        rows: report.methods.map((method) => ({
          Método: method.label,
          Reparaciones: method.repairs / 100,
          Accesorios: method.accessories / 100,
          Total: method.total / 100,
        })),
      },
      {
        name: "Movimientos",
        rows: report.movements.map((row) => ({
          Fecha: day,
          Tipo: row.kind,
          Referencia: row.description,
          Método: row.kind === "Gasto" ? "" : paymentMethodLabel(row.method),
          Monto: row.amount / 100,
        })),
      },
    ]);
  }

  return (
    <Button type="button" variant="secondary" onClick={download} disabled={report.movements.length === 0}>
      <IconDownload width={16} height={16} aria-hidden />
      Exportar Excel
    </Button>
  );
}
