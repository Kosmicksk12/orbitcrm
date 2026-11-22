import { cashDifferenceLabel, formatCashAmount, formatCashTime, type ClosedCashSession } from "@/lib/cashRegister";
import { formatDate } from "@/lib/utils";

export async function downloadCashClosingPdf(session: ClosedCashSession, shopName: string) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ format: "a4", compress: true, putOnlyUsedFonts: true });
  const expected = session.opening_cents + session.cash_received_cents - session.cash_spent_cents;
  const difference = session.counted_cents - expected;
  const rows = [
    { label: "Efectivo de apertura", amount: session.opening_cents },
    { label: "Cobros netos en efectivo", amount: session.cash_received_cents },
    { label: "Gastos en efectivo", amount: session.cash_spent_cents },
    { label: "Efectivo esperado", amount: expected },
    { label: "Efectivo contado", amount: session.counted_cents },
    { label: cashDifferenceLabel(difference), amount: Math.abs(difference) },
  ];
  const printable = (value: string) => value.replace(/\s+/g, " ").replace(/[^\x20-\xFF]/g, "").trim();

  doc.setProperties({ title: `Cierre de caja ${session.cash_date}`, subject: "Registro diario de efectivo", creator: "Danivo CRM" });
  doc.setFillColor("#eef5ff");
  doc.roundedRect(18, 18, 174, 42, 3, 3, "F");
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor("#1e40af");
  doc.text("DANIVO CRM", 24, 27);
  doc.setFontSize(24).setTextColor("#14233b");
  doc.text("Cierre de caja", 24, 39);
  doc.setFont("helvetica", "normal").setFontSize(11);
  const name = printable(shopName).slice(0, 120);
  doc.text(doc.splitTextToSize(name || "Taller", 110).slice(0, 2), 24, 48);
  doc.text(printable(formatDate(session.cash_date)), 186, 48, { align: "right" });

  doc.setFontSize(10).setTextColor("#526279");
  doc.text(`Apertura registrada ${printable(formatCashTime(session.opened_at))}`, 18, 71);
  doc.text(`Cierre registrado ${printable(formatCashTime(session.closed_at))}`, 18, 77);

  rows.forEach(({ label, amount }, index) => {
    const y = 86 + index * 11;
    doc.setFillColor(index === rows.length - 1 ? "#eef5ff" : "#f5f7fa");
    doc.roundedRect(18, y, 174, 9, 1.5, 1.5, "F");
    doc.setFont("helvetica", index >= 3 ? "bold" : "normal").setFontSize(11).setTextColor("#14233b");
    doc.text(label, 23, y + 6);
    doc.text(printable(formatCashAmount(amount)), 187, y + 6, { align: "right" });
  });

  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor("#526279");
  doc.text(`Movimientos sin método de pago excluidos del saldo de efectivo: ${session.unclassified_count}`, 18, 160);
  doc.text("Importes en pesos colombianos (COP)", 18, 167);
  doc.save(`cierre-caja-${session.cash_date}.pdf`);
}
