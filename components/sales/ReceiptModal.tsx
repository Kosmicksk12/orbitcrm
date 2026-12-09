"use client";

import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, FieldWrapper } from "@/components/ui/Field";
import type { Sale } from "@/lib/types";

export interface ReceiptClientDetails {
  name: string;
  document: string;
  phone: string;
  /** Garantía escrita a mano, por id de ítem de la venta. */
  warranties: Record<string, string>;
}

/** Datos del cliente que salen en el recibo; se pueden editar y quedan guardados con la venta. */
export function ReceiptModal({
  sale,
  onClose,
  onDownload,
}: {
  sale: Sale | null;
  onClose: () => void;
  onDownload: (sale: Sale, details: ReceiptClientDetails) => Promise<void>;
}) {
  const [details, setDetails] = useState<ReceiptClientDetails>({
    name: sale?.client_name ?? "",
    document: sale?.client_document ?? "",
    phone: sale?.client_phone ?? "",
    warranties: Object.fromEntries((sale?.sale_items ?? []).map((i) => [i.id, i.warranty ?? ""])),
  });
  const [loading, setLoading] = useState(false);

  function update(key: "name" | "document" | "phone", value: string) {
    setDetails((d) => ({ ...d, [key]: value }));
  }

  function updateWarranty(itemId: string, value: string) {
    setDetails((d) => ({ ...d, warranties: { ...d.warranties, [itemId]: value } }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sale) return;
    setLoading(true);
    try {
      await onDownload(sale, {
        name: details.name.trim(),
        document: details.document.trim(),
        phone: details.phone.trim(),
        warranties: Object.fromEntries(Object.entries(details.warranties).map(([id, w]) => [id, w.trim()])),
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={!!sale}
      onClose={onClose}
      title="Datos del recibo"
      description="Completa o corrige los datos del cliente y la garantía de cada producto. Quedan guardados con la venta."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <FieldWrapper label="Nombre del cliente" htmlFor="receipt-client-name">
          <Input
            id="receipt-client-name"
            value={details.name}
            onChange={(e) => update("name", e.target.value)}
            maxLength={120}
            autoComplete="off"
          />
        </FieldWrapper>
        <div className="grid grid-cols-2 gap-3">
          <FieldWrapper label="Cédula" htmlFor="receipt-client-id">
            <Input
              id="receipt-client-id"
              value={details.document}
              onChange={(e) => update("document", e.target.value)}
              inputMode="numeric"
              maxLength={20}
              autoComplete="off"
            />
          </FieldWrapper>
          <FieldWrapper label="Teléfono" htmlFor="receipt-client-phone">
            <Input
              id="receipt-client-phone"
              value={details.phone}
              onChange={(e) => update("phone", e.target.value)}
              inputMode="tel"
              maxLength={30}
              autoComplete="off"
            />
          </FieldWrapper>
        </div>
        {(sale?.sale_items ?? []).length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium text-ink dark:text-ink-dark">Garantía por producto</p>
            {(sale?.sale_items ?? []).map((item) => (
              <FieldWrapper key={item.id} label={item.product_name} htmlFor={`receipt-warranty-${item.id}`}>
                <Input
                  id={`receipt-warranty-${item.id}`}
                  value={details.warranties[item.id] ?? ""}
                  onChange={(e) => updateWarranty(item.id, e.target.value)}
                  placeholder="Ej. 3 meses, 30 días, sin garantía"
                  maxLength={60}
                  autoComplete="off"
                />
              </FieldWrapper>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button type="submit" loading={loading}>
            Descargar recibo
          </Button>
        </div>
      </form>
    </Modal>
  );
}
