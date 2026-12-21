import { makeId } from "./format";

export const CASH_ACCOUNTS = ["Efectivo", "Banco", "Mercado Pago", "Tarjeta", "Cheque"];
export const INCOME_ACCOUNTS = ["Efectivo", "Banco", "Mercado Pago", "Cheque"];
export const INCOME_CATEGORIES = ["Ventas", "Servicios", "Otros ingresos"];

export function expenseMovementId(expenseId) {
  return `expense-${expenseId}`;
}

export function upsertExpenseMovement(movements, expense, updatedAt = "", deletedMovementIds = []) {
  const existing = movements.find(movement => movement.expenseId === expense.id);
  const withoutExpense = movements.filter(movement => movement.expenseId !== expense.id);
  if (expense.paymentStatus !== "Pagado" || !CASH_ACCOUNTS.includes(expense.paymentAccount)) {
    return withoutExpense;
  }
  const stableId = expenseMovementId(expense.id);
  const movementId = existing?.id ||
    (deletedMovementIds.includes(stableId) ? `${stableId}-${makeId()}` : stableId);
  return [...withoutExpense, {
    id: movementId,
    date: expense.paidAt || expense.date,
    type: "Egreso",
    amount: Number(expense.total),
    account: expense.paymentAccount,
    category: expense.cat || "Otros",
    concept: expense.concept || expense.name || "Gasto",
    clientId: null,
    clientName: "",
    supplierId: expense.supplierId || null,
    supplierName: expense.name || "",
    expenseId: expense.id,
    receiptDriveUrl: expense.receiptWebViewLink || "",
    updatedAt: updatedAt || existing?.updatedAt || expense.updatedAt || new Date().toISOString(),
  }];
}

export function reconcileExpenseMovements(expenses, movements, deletedMovementIds = []) {
  return expenses.reduce(
    (current, expense) => upsertExpenseMovement(current, expense, "", deletedMovementIds),
    movements,
  );
}
