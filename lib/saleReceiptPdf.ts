import { PAYMENT_METHODS, type Sale } from "@/lib/types";
import { formatCurrency, formatDateTime } from "@/lib/utils";

/** Recibo para el cliente: nunca incluye costos ni ganancia. */
export async function downloadSaleReceiptPdf(sale: Sale, shopName: string) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ format: "a5", compress: true, putOnlyUsedFonts: true });
  const printable = (value: string) => value.replace(/\s+/g, " ").replace(/[^\x20-\xFF]/g, "").trim();
  const number = sale.id.slice(0, 8).toUpperCase();
  const method = PAYMENT_METHODS.find((m) => m.id === sale.payment_method)?.label;

  doc.setProperties({ title: `Recibo de venta ${number}`, creator: "Danivo CRM" });
  doc.setFont("helvetica", "bold").setFontSize(16).setTextColor("#14233b");
  const title = doc.splitTextToSize(printable(shopName) || "Taller", 124).slice(0, 2);
  doc.text(title, 12, 18);
  let y = 18 + title.length * 7;

  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor("#526279");
  doc.text(`Recibo de venta N.° ${number}`, 12, y);
  doc.text(`Fecha: ${printable(formatDateTime(sale.created_at))}`, 12, (y += 5));
  doc.text(`Cliente: ${printable(sale.client_name ?? "").slice(0, 60) || "Sin nombre"}`, 12, (y += 5));
  if (method) doc.text(`Método de pago: ${method}`, 12, (y += 5));

  y += 10;
  doc.setFont("helvetica", "bold").setTextColor("#14233b");
  doc.text("Cant.", 12, y);
  doc.text("Producto", 26, y);
  doc.text("Valor", 136, y, { align: "right" });
  doc.line(12, y + 2, 136, y + 2);
  y += 8;
  doc.setFont("helvetica", "normal");

  for (const item of sale.sale_items ?? []) {
    const name: string[] = doc.splitTextToSize(printable(item.product_name) || "Producto", 80);
    const height = name.length * 5 + (item.quantity > 1 ? 5 : 0) + 2;
    if (y + height > 190) {
      doc.addPage();
      y = 18;
    }
    doc.text(String(item.quantity), 12, y);
    doc.text(name, 26, y);
    doc.text(printable(formatCurrency(item.unit_price_cents * item.quantity)), 136, y, { align: "right" });
    if (item.quantity > 1) {
      doc.text(`${printable(formatCurrency(item.unit_price_cents))} c/u`, 26, y + name.length * 5);
    }
    y += height;
  }

  if (y > 180) {
    doc.addPage();
    y = 18;
  }
  doc.line(12, y, 136, y);
  doc.setFont("helvetica", "bold").setFontSize(13);
  doc.text("Total", 12, (y += 8));
  doc.text(printable(formatCurrency(sale.total_cents)), 136, y, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor("#526279");
  doc.text("¡Gracias por su compra!", 74, y + 12, { align: "center" });

  doc.save(`recibo-${number}.pdf`);
}
