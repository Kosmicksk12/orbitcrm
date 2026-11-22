type CashOpening = {
  cash_date: string;
  opening_cents: number;
  opened_at: string;
};

export type ClosedCashSession = CashOpening & {
  closed_at: string;
  counted_cents: number;
  cash_received_cents: number;
  cash_spent_cents: number;
  unclassified_count: number;
};

export type CashSession = ClosedCashSession | (CashOpening & {
  closed_at: null;
  counted_cents: null;
  cash_received_cents: null;
  cash_spent_cents: null;
  unclassified_count: null;
});

export const CASH_SESSION_COLUMNS = "cash_date, opening_cents, opened_at, counted_cents, cash_received_cents, cash_spent_cents, unclassified_count, closed_at";

const cashAmountFormat = new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", minimumFractionDigits: 0, maximumFractionDigits: 2,
});

const cashTimeFormat = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

export function formatCashAmount(cents: number) {
  return cashAmountFormat.format(cents / 100);
}

export function formatCashTime(iso: string) {
  return cashTimeFormat.format(new Date(iso));
}

export function cashDifferenceLabel(difference: number) {
  if (difference === 0) return "Sin diferencia";
  return difference > 0 ? "Sobrante" : "Faltante";
}
