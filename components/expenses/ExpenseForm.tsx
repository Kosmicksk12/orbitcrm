"use client";

import { useState, type FormEvent } from "react";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input, Select, FieldWrapper } from "@/components/ui/Field";
import { EXPENSE_CATEGORIES, EXPENSE_PAYMENT_METHODS, type Expense, type ExpensePaymentMethod } from "@/lib/types";
import { reportDateKey } from "@/lib/reportingPeriod";

export interface ExpenseFormValues {
  category: string;
  description: string;
  amount: string;
  expense_date: string;
  spent_by: string;
  payment_method: ExpensePaymentMethod | "";
}

export function ExpenseForm({
  open,
  onClose,
  onSubmit,
  expense,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: ExpenseFormValues) => Promise<void>;
  expense?: Expense | null;
}) {
  const [values, setValues] = useState<ExpenseFormValues>(
    expense
      ? {
          category: expense.category,
          description: expense.description,
          amount: (expense.amount_cents / 100).toString(),
          expense_date: expense.expense_date,
          spent_by: expense.spent_by ?? "",
          payment_method: expense.payment_method ?? "",
        }
      : { category: "Repuestos", description: "", amount: "", expense_date: reportDateKey(), spent_by: "", payment_method: "" }
  );
  const [errors, setErrors] = useState<Partial<Record<keyof ExpenseFormValues, string>>>({});
  const [loading, setLoading] = useState(false);
  const requiresSpender = !expense || Boolean(expense.spent_by);
  const requiresPaymentMethod = !expense || Boolean(expense.payment_method);
  const categories = expense?.category && !EXPENSE_CATEGORIES.includes(expense.category)
    ? [...EXPENSE_CATEGORIES, expense.category]
    : EXPENSE_CATEGORIES;

  function update<K extends keyof ExpenseFormValues>(key: K, value: ExpenseFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const validationErrors: typeof errors = {};
    if (!values.description.trim()) validationErrors.description = "Describe brevemente en qué se gastó.";
    if (requiresSpender && !values.spent_by.trim()) validationErrors.spent_by = "Escribe el nombre de quien hizo el gasto.";
    if (requiresPaymentMethod && !values.payment_method) validationErrors.payment_method = "Selecciona el método de pago.";
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length) return;
    setLoading(true);
    try {
      await onSubmit(values);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={expense ? "Editar gasto" : "Nuevo gasto"}
      description={expense ? "Actualiza los datos del gasto." : "Registra una compra o gasto del negocio."}
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <FieldWrapper label="Descripción" htmlFor="description" error={errors.description} required>
          <Input
            id="description"
            value={values.description}
            onChange={(e) => update("description", e.target.value)}
            placeholder="Compra de repuestos a proveedor X"
            error={!!errors.description}
            aria-invalid={!!errors.description}
            required
          />
        </FieldWrapper>

        <div className="grid grid-cols-2 gap-3">
          <FieldWrapper label="Categoría" htmlFor="category">
            <Select id="category" value={values.category} onChange={(e) => update("category", e.target.value)}>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </FieldWrapper>
          <FieldWrapper label="Monto" htmlFor="amount">
            <Input
              id="amount"
              type="number"
              min="0"
              step="1"
              inputMode="decimal"
              value={values.amount}
              onChange={(e) => update("amount", e.target.value)}
              placeholder="50000"
            />
          </FieldWrapper>
        </div>

        <FieldWrapper label="Fecha" htmlFor="expense_date">
          <Input
            id="expense_date"
            type="date"
            className="text-base sm:text-sm"
            value={values.expense_date}
            onChange={(e) => update("expense_date", e.target.value)}
          />
        </FieldWrapper>

        <div className="grid gap-3 sm:grid-cols-2">
          <FieldWrapper label="Quién hizo el gasto" htmlFor="spent_by" error={errors.spent_by} required={requiresSpender}>
            <Input
              id="spent_by"
              value={values.spent_by}
              onChange={(e) => update("spent_by", e.target.value)}
              placeholder="Nombre de la persona"
              className="text-base sm:text-sm"
              maxLength={120}
              error={!!errors.spent_by}
              aria-invalid={!!errors.spent_by}
              required={requiresSpender}
            />
          </FieldWrapper>
          <FieldWrapper label="Método de pago" htmlFor="expense_payment_method" error={errors.payment_method} required={requiresPaymentMethod}>
            <Select
              id="expense_payment_method"
              value={values.payment_method}
              onChange={(e) => update("payment_method", EXPENSE_PAYMENT_METHODS.find(({ id }) => id === e.target.value)?.id ?? "")}
              className="text-base sm:text-sm"
              error={!!errors.payment_method}
              aria-invalid={!!errors.payment_method}
              required={requiresPaymentMethod}
            >
              <option value="">{requiresPaymentMethod ? "Selecciona un método" : "Sin registrar"}</option>
              {EXPENSE_PAYMENT_METHODS.map(({ id, label }) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </Select>
          </FieldWrapper>
        </div>

        <div className="flex justify-end gap-3 pt-1">
          <Button type="button" variant="secondary" onClick={onClose} disabled={loading}>
            Cancelar
          </Button>
          <Button type="submit" loading={loading}>
            {expense ? "Guardar cambios" : "Registrar gasto"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
