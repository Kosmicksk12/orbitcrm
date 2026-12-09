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
  });
  const [loading, setLoading] = useState(false);

  function update<K extends keyof ReceiptClientDetails>(key: K, value: string) {
    setDetails((d) => ({ ...d, [key]: value }));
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
      description="Completa o corrige los datos del cliente. Quedan guardados con la venta."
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
