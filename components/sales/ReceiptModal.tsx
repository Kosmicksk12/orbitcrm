"use client";

import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, FieldWrapper } from "@/components/ui/Field";
import type { Sale } from "@/lib/types";

/** Pide la cédula justo antes de descargar el recibo; queda guardada con la venta. */
export function ReceiptModal({
  sale,
  onClose,
  onDownload,
}: {
  sale: Sale | null;
  onClose: () => void;
  onDownload: (sale: Sale, clientId: string) => Promise<void>;
}) {
  const [clientId, setClientId] = useState(sale?.client_document ?? "");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sale) return;
    setLoading(true);
    try {
      await onDownload(sale, clientId.trim());
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={!!sale} onClose={onClose} title="Descargar recibo" description="Comprobante en PDF para el cliente.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <FieldWrapper label="Cédula del cliente" htmlFor="receipt-client-id" hint="Opcional. Queda guardada con esta venta.">
          <Input
            id="receipt-client-id"
            value={clientId}
            onChange={(e) => setClientId(e.target.value)}
            inputMode="numeric"
            maxLength={20}
            autoComplete="off"
          />
        </FieldWrapper>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button type="submit" loading={loading}>
            Descargar PDF
          </Button>
        </div>
      </form>
    </Modal>
  );
}
