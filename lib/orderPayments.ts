import { PAYMENT_METHODS } from "@/lib/types";

export function paymentMethodLabel(method: string | null | undefined) {
  return PAYMENT_METHODS.find((option) => option.id === method)?.label ?? "Sin registrar";
}

export function paymentAmountCents(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value.trim())) return null;
  const cents = Math.round(Number(value) * 100);
  return Number.isSafeInteger(cents) ? cents : null;
}

export function isMissingOrderPayments(error: { code: string } | null | undefined) {
  return error?.code === "42P01" || error?.code === "PGRST205" || error?.code === "PGRST202";
}

export const ORDER_PAYMENTS_SETUP_MESSAGE = "El historial de abonos estará disponible cuando se aplique la migración de pagos en Supabase.";
