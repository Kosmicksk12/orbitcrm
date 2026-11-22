import { EXPENSE_PAYMENT_METHODS, type ExpensePaymentMethod } from "@/lib/types";

export function expensePaymentMethodLabel(method: ExpensePaymentMethod | null | undefined) {
  return EXPENSE_PAYMENT_METHODS.find(({ id }) => id === method)?.label ?? "Sin registrar";
}
