import { PAYMENT_METHODS, type Sale } from "@/lib/types";
import { formatCurrency, formatDate } from "@/lib/utils";

const ACCENT = "#2647E0";
const INK = "#14233B";
const MUTED = "#526279";
const LINE = "#DCE1EC";

/** Recibo para el cliente, con el mismo estilo del comprobante de garantía.
 * Nunca incluye costos ni ganancia. */
export async function downloadSaleReceiptPdf(
  sale: Sale,
  shopName: string,
  client: { name: string; document: string; phone: string; warranties: Record<string, string> }
) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ format: "a4", compress: true, putOnlyUsedFonts: true });
  const printable = (value: string) => value.replace(/\s+/g, " ").replace(/[^\x20-\xFF]/g, "").trim();
  const money = (cents: number) => printable(formatCurrency(cents));
  const number = sale.id.slice(0, 8).toUpperCase();
  const method = PAYMENT_METHODS.find((m) => m.id === sale.payment_method)?.label;

  doc.setProperties({ title: `Recibo de venta ${number}`, creator: "Danivo CRM" });

  // Encabezado azul
  doc.setFillColor(ACCENT);
  doc.roundedRect(18, 18, 174, 32, 4, 4, "F");
  doc.setTextColor("#FFFFFF").setFont("helvetica", "bold").setFontSize(18);
  doc.text(doc.splitTextToSize(printable(shopName) || "Danivo CRM", 158)[0], 26, 33);
  doc.setFont("helvetica", "normal").setFontSize(11);
  doc.text("Comprobante de venta", 26, 41);

  doc.setFont("courier", "bold").setFontSize(10).setTextColor(MUTED);
  doc.text(`N.° ${number}`, 184, 60, { align: "right" });
  doc.setDrawColor(LINE).line(26, 65, 184, 65);

  // Datos en dos columnas
  const field = (label: string, value: string, x: number, y: number) => {
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(MUTED);
    doc.text(label, x, y);
    doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(INK);
    doc.text(doc.splitTextToSize(value, 74)[0] ?? "-", x, y + 6);
  };
  const fields: [string, string][] = [
    ["Fecha de compra", printable(formatDate(sale.created_at))],
    ["Cliente", printable(client.name) || "Sin nombre"],
    ["Método de pago", method ?? "Sin registrar"],
  ];
  if (printable(client.document)) fields.push(["Cédula", printable(client.document)]);
  if (printable(client.phone)) fields.push(["Teléfono", printable(client.phone)]);
  fields.forEach(([label, value], i) => field(label, value, i % 2 === 0 ? 26 : 108, 74 + Math.floor(i / 2) * 16));

  // Productos
  let y = 74 + Math.ceil(fields.length / 2) * 16 + 2;
  const ensureSpace = (height: number) => {
    if (y + height > 280) {
      doc.addPage();
      y = 20;
    }
  };
  doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(MUTED);
  doc.text("Producto", 26, y);
  doc.text("Cant.", 130, y, { align: "right" });
  doc.text("Valor", 184, y, { align: "right" });
  doc.line(26, y + 3, 184, y + 3);
  y += 10;

  for (const item of sale.sale_items ?? []) {
    doc.setFont("helvetica", "normal").setFontSize(11);
    const name: string[] = doc.splitTextToSize(printable(item.product_name) || "Producto", 90);
    const warranty = printable(client.warranties[item.id] ?? "");
    const subLines: string[] = [];
    if (item.quantity > 1) subLines.push(`${money(item.unit_price_cents)} c/u`);
    if (warranty) subLines.push(`Garantía: ${warranty}`);
    const height = name.length * 5 + subLines.length * 4.5 + 4;
    ensureSpace(height);
    doc.setTextColor(INK);
    doc.text(name, 26, y);
    doc.text(String(item.quantity), 130, y, { align: "right" });
    doc.text(money(item.unit_price_cents * item.quantity), 184, y, { align: "right" });
    doc.setFontSize(9).setTextColor(MUTED);
    subLines.forEach((line, i) => doc.text(doc.splitTextToSize(line, 100)[0], 26, y + name.length * 5 + i * 4.5));
    y += height;
  }

  // Total
  ensureSpace(40);
  doc.setDrawColor(LINE).roundedRect(26, y + 2, 158, 16, 3, 3, "S");
  doc.setFont("helvetica", "normal").setFontSize(11).setTextColor(MUTED);
  doc.text("Total", 32, y + 12);
  doc.setFont("courier", "bold").setFontSize(14).setTextColor(INK);
  doc.text(money(sale.total_cents), 178, y + 12, { align: "right" });

  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(MUTED);
  doc.text("¡Gracias por su compra! Conserve este comprobante.", 105, y + 32, { align: "center" });

  doc.save(`recibo-${number}.pdf`);
}
