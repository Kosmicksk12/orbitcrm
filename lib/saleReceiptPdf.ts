import { PAYMENT_METHODS, type Sale } from "@/lib/types";
import { formatCurrency, formatDate } from "@/lib/utils";

const ACCENT = "#2647CB";
const INK = "#132343";
const MUTED = "#4A5B74";
const LINE = "#DCE3F0";
const TINT = "#EEF3FF";

/** Genera el comprobante PDF para entregar al cliente. No muestra costos ni ganancias. */
export async function downloadSaleReceiptPdf(
  sale: Sale,
  shopName: string,
  client: { name: string; document: string; phone: string; warranties: Record<string, string> }
) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ format: "a4", compress: true, putOnlyUsedFonts: true });
  const printable = (value: string) => value.replace(/\s+/g, " ").replace(/[^\x20-\xFF]/g, "").trim();
  const money = (cents: number) => printable(formatCurrency(cents));
  const reference = sale.id.slice(0, 8).toUpperCase();
  const shop = printable(shopName).slice(0, 160) || "Danivo CRM";
  const date = printable(formatDate(sale.created_at));
  const method = PAYMENT_METHODS.find((item) => item.id === sale.payment_method)?.label ?? "Sin registrar";

  doc.setProperties({ title: `Recibo de venta ${reference}`, creator: "Danivo CRM" });

  // Encabezado de marca, referencia y fecha.
  doc.setFillColor(ACCENT).roundedRect(16, 16, 3, 27, 1, 1, "F");
  doc.setTextColor(MUTED).setFont("helvetica", "bold").setFontSize(9);
  doc.text("COMPROBANTE DE VENTA", 23, 22);
  doc.setTextColor(INK).setFontSize(20);
  const shopLines: string[] = doc.splitTextToSize(shop, 116).slice(0, 2);
  doc.text(shopLines, 23, 33, { lineHeightFactor: 1.06 });
  doc.setTextColor(ACCENT).setFontSize(10).text(`N.º ${reference}`, 194, 22, { align: "right" });
  doc.setTextColor(MUTED).setFont("helvetica", "normal").setFontSize(9.5);
  doc.text(date, 194, 30, { align: "right" });

  let y = shopLines.length > 1 ? 49 : 44;
  const field = (label: string, value: string, x: number, baseline: number, width: number) => {
    doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(MUTED);
    doc.text(label, x, baseline);
    doc.setFont("helvetica", "normal").setFontSize(10).setTextColor(INK);
    doc.text(doc.splitTextToSize(value, width).slice(0, 2), x, baseline + 5, { lineHeightFactor: 1.15 });
  };

  // Datos del cliente y pago.
  const customer = printable(client.name) || "Sin nombre registrado";
  const contact = [
    printable(client.document) && `Cédula: ${printable(client.document)}`,
    printable(client.phone) && `Teléfono: ${printable(client.phone)}`,
  ].filter(Boolean);
  const cardHeight = contact.length ? 40 : 25;
  doc.setFillColor(TINT).roundedRect(16, y, 178, cardHeight, 3, 3, "F");
  field("CLIENTE", customer, 21, y + 7, 81);
  field("MÉTODO DE PAGO", method, 111, y + 7, 77);
  if (contact.length) field("DATOS DEL CLIENTE", contact.join("   |   "), 21, y + 26, 168);
  y += cardHeight + 9;

  const pageBreak = () => {
    doc.addPage();
    doc.setTextColor(INK).setFont("helvetica", "bold").setFontSize(10);
    doc.text(`Comprobante de venta · ${reference}`, 16, 19);
    y = 25;
  };
  const tableHeader = () => {
    doc.setFillColor(TINT).roundedRect(16, y, 178, 9, 1.5, 1.5, "F");
    doc.setTextColor(MUTED).setFont("helvetica", "bold").setFontSize(8);
    doc.text("PRODUCTO", 21, y + 6);
    doc.text("CANT.", 123, y + 6, { align: "right" });
    doc.text("PRECIO UNIT.", 157, y + 6, { align: "right" });
    doc.text("IMPORTE", 190, y + 6, { align: "right" });
    y += 10;
  };

  tableHeader();
  const items = sale.sale_items ?? [];
  if (items.length === 0) {
    doc.setTextColor(MUTED).setFont("helvetica", "normal").setFontSize(9.5);
    doc.text("Detalle de productos no disponible.", 21, y + 5);
    y += 12;
  }

  for (const item of items) {
    const productName = printable(item.product_name).slice(0, 400) || "Producto";
    doc.setFont("helvetica", "bold").setFontSize(9.5);
    const names: string[] = doc.splitTextToSize(productName, 91);
    const warranty = printable(client.warranties[item.id] ?? "");
    doc.setFont("helvetica", "normal").setFontSize(8.5);
    const warranties: string[] = warranty ? doc.splitTextToSize(`Garantía: ${warranty}`, 91) : [];
    const rowHeight = 6 + names.length * 4.3 + warranties.length * 4;
    if (y + rowHeight > 270) {
      pageBreak();
      tableHeader();
    }

    doc.setTextColor(INK).setFont("helvetica", "bold").setFontSize(9.5);
    doc.text(names, 21, y + 5, { lineHeightFactor: 1.2 });
    doc.setFont("helvetica", "normal").setFontSize(9);
    doc.text(String(item.quantity), 123, y + 5, { align: "right" });
    doc.text(money(item.unit_price_cents), 157, y + 5, { align: "right" });
    doc.text(money(item.subtotal_cents), 190, y + 5, { align: "right" });
    if (warranties.length) {
      doc.setFontSize(8.5).setTextColor(MUTED);
      doc.text(warranties, 21, y + 5 + names.length * 4.3, { lineHeightFactor: 1.25 });
    }
    y += rowHeight;
    doc.setDrawColor(LINE).line(16, y, 194, y);
  }

  // Total destacado y pie con numeración para impresión.
  y += 9;
  if (y + 35 > 276) pageBreak();
  doc.setFillColor(TINT).roundedRect(16, y, 178, 25, 3, 3, "F");
  doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(MUTED);
  doc.text("TOTAL", 23, y + 15);
  doc.setFont("courier", "bold").setFontSize(15).setTextColor(INK);
  doc.text(money(sale.total_cents), 187, y + 15, { align: "right" });

  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(MUTED);
  doc.text("Gracias por su compra. Conserve este comprobante.", 105, y + 34, { align: "center" });
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setDrawColor(LINE).line(16, 280, 194, 280);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(MUTED);
    doc.text("Valores en pesos colombianos (COP)", 16, 286);
    doc.text(`${page} / ${pages}`, 194, 286, { align: "right" });
  }

  doc.save(`recibo-${reference}.pdf`);
}
