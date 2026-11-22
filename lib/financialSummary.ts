import type { Expense, SaleItem, ServiceOrder } from "@/lib/types";

type SaleCosts = Pick<SaleItem, "unit_cost_cents" | "quantity">;

export function getSaleCost(items: SaleCosts[] = []) {
  return items.reduce((sum, item) => sum + (item.unit_cost_cents ?? 0) * item.quantity, 0);
}

export function summarizeFinances(
  orders: Pick<ServiceOrder, "total_cents" | "cost_cents">[],
  sales: { total_cents: number; sale_items?: SaleCosts[] }[],
  expenses: Pick<Expense, "amount_cents">[]
) {
  const repairSales = orders.reduce((sum, order) => sum + order.total_cents, 0);
  const repairCost = orders.reduce((sum, order) => sum + order.cost_cents, 0);
  const accessorySales = sales.reduce((sum, sale) => sum + sale.total_cents, 0);
  const accessoryCost = sales.reduce((sum, sale) => sum + getSaleCost(sale.sale_items), 0);
  const totalExpenses = expenses.reduce((sum, expense) => sum + expense.amount_cents, 0);
  const repairMargin = repairSales - repairCost;
  const accessoryMargin = accessorySales - accessoryCost;

  return {
    repairSales,
    repairCost,
    repairMargin,
    accessorySales,
    accessoryCost,
    accessoryMargin,
    totalSales: repairSales + accessorySales,
    totalCosts: repairCost + accessoryCost,
    totalExpenses,
    netResult: repairMargin + accessoryMargin - totalExpenses,
  };
}
