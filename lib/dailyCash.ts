import { expensePaymentMethodLabel } from "@/lib/expensePayments";
import { paymentMethodLabel } from "@/lib/orderPayments";
import { PAYMENT_METHODS, type Expense, type OrderPayment, type Sale } from "@/lib/types";

export type CashMovement = {
  id: string;
  kind: "Abono de reparación" | "Reversión de abono" | "Venta de accesorios" | "Gasto";
  description: string;
  methodLabel: string;
  spentBy?: string | null;
  amount: number;
};

export type DailyCash = ReturnType<typeof summarizeDailyCash>;

export function summarizeDailyCash(
  payments: Pick<OrderPayment, "id" | "order_number" | "amount_cents" | "payment_method" | "reverses_id">[],
  sales: Pick<Sale, "id" | "client_name" | "total_cents" | "payment_method">[],
  expenses: Pick<Expense, "id" | "description" | "amount_cents" | "spent_by" | "payment_method">[]
) {
  const movements: CashMovement[] = [
    ...payments.map((payment): CashMovement => ({
      id: payment.id,
      kind: payment.reverses_id ? "Reversión de abono" : "Abono de reparación",
      description: payment.order_number,
      methodLabel: paymentMethodLabel(payment.payment_method),
      amount: payment.amount_cents,
    })),
    ...sales.map((sale): CashMovement => ({
      id: sale.id, kind: "Venta de accesorios", description: sale.client_name || "Ventas de accesorios",
      methodLabel: paymentMethodLabel(sale.payment_method), amount: sale.total_cents,
    })),
    ...expenses.map((expense): CashMovement => ({
      id: expense.id,
      kind: "Gasto",
      description: expense.description,
      methodLabel: expensePaymentMethodLabel(expense.payment_method),
      spentBy: expense.spent_by ?? null,
      amount: -expense.amount_cents,
    })),
  ];

  const methods = [...PAYMENT_METHODS, { id: null, label: "Sin registrar" }].map((method) => {
    const repairs = payments.filter((row) => row.payment_method === method.id).reduce((sum, row) => sum + row.amount_cents, 0);
    const accessories = sales.filter((row) => (row.payment_method ?? null) === method.id).reduce((sum, row) => sum + row.total_cents, 0);
    return { ...method, repairs, accessories, total: repairs + accessories };
  });
  const repairs = payments.reduce((sum, row) => sum + row.amount_cents, 0);
  const accessories = sales.reduce((sum, row) => sum + row.total_cents, 0);
  const totalExpenses = expenses.reduce((sum, row) => sum + row.amount_cents, 0);
  const cashReceived = methods.find((method) => method.id === "efectivo")?.total ?? 0;
  const cashSpent = expenses.reduce((sum, row) => sum + (row.payment_method === "efectivo" ? row.amount_cents : 0), 0);
  const unclassifiedCount = sales.filter((row) => row.payment_method == null).length
    + expenses.filter((row) => row.payment_method == null).length;
  return { movements, methods, repairs, accessories, totalExpenses, net: repairs + accessories - totalExpenses,
    cashReceived, cashSpent, unclassifiedCount };
}
