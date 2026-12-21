import { useMemo, useState } from "react";
import { money, normalize, shortDate } from "../lib/format";

export default function SuppliersPage({ suppliers, items, onMarkPaid }) {
  const [search, setSearch] = useState("");
  const pendingExpenses = items.filter(item => item.paymentStatus === "Pendiente");
  const supplierRows = useMemo(() => {
    const query = normalize(search);
    return suppliers
      .map(supplier => {
        const expenses = pendingExpenses.filter(item =>
          item.supplierId === supplier.id ||
          (!item.supplierId && normalize(item.name) === normalize(supplier.name)),
        );
        return {
          ...supplier,
          expenses,
          debt: expenses.reduce((sum, item) => sum + item.total, 0),
        };
      })
      .filter(supplier =>
        !query ||
        normalize(supplier.name).includes(query) ||
        normalize(supplier.cuit).includes(query),
      )
      .sort((left, right) => right.debt - left.debt || left.name.localeCompare(right.name, "es"));
  }, [suppliers, pendingExpenses, search]);
  const unlinkedExpenses = pendingExpenses.filter(item =>
    !suppliers.some(supplier =>
      item.supplierId
        ? supplier.id === item.supplierId
        : normalize(supplier.name) === normalize(item.name),
    ),
  );

  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">CUENTAS POR PAGAR</p>
          <h2>Proveedores</h2>
          <p className="intro-copy">Revisá la deuda pendiente y registrá los pagos desde la cuenta correspondiente.</p>
        </div>
        <div className="supplier-debt-total">
          <span>Deuda pendiente</span>
          <strong>{money(pendingExpenses.reduce((sum, item) => sum + item.total, 0))}</strong>
        </div>
      </header>

      <div className="client-toolbar">
        <label className="search-field">
          <span aria-hidden="true">⌕</span>
          <input
            aria-label="Buscar proveedores"
            placeholder="Buscar proveedor o CUIT"
            value={search}
            onChange={event => setSearch(event.target.value)}
          />
        </label>
      </div>

      <div className="supplier-list">
        {supplierRows.map(supplier => (
          <article className="supplier-card" key={supplier.id}>
            <header className="supplier-card-heading">
              <div>
                <h3>{supplier.name}</h3>
                <p>{supplier.cuit || "CUIT no registrado"}</p>
              </div>
              <div className="client-balance">
                <span>Deuda</span>
                <strong>{money(supplier.debt)}</strong>
              </div>
            </header>
            {supplier.expenses.length > 0 ? (
              <div className="supplier-debts">
                {supplier.expenses.map(expense => (
                  <div className="supplier-debt-row" key={expense.id}>
                    <div>
                      <strong>{expense.concept || expense.name || "Gasto pendiente"}</strong>
                      <span>{shortDate(expense.date)} · {money(expense.total)}</span>
                    </div>
                    <button type="button" className="primary-button" onClick={() => onMarkPaid(expense)}>
                      Marcar como pagado
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="finance-empty">Sin deuda pendiente.</p>
            )}
          </article>
        ))}
        {!supplierRows.length && !unlinkedExpenses.length && (
          <div className="empty-dashboard">
            {suppliers.length ? "No hay proveedores que coincidan con la búsqueda." : "Los proveedores aparecen al confirmar gastos con IA."}
          </div>
        )}
      </div>

      {unlinkedExpenses.length > 0 && (
        <section className="supplier-unlinked">
          <h3>Gastos pendientes sin proveedor vinculado</h3>
          {unlinkedExpenses.map(expense => (
            <div className="supplier-debt-row" key={expense.id}>
              <div>
                <strong>{expense.name || "Proveedor sin identificar"} · {expense.concept || "Gasto pendiente"}</strong>
                <span>{shortDate(expense.date)} · {money(expense.total)}</span>
              </div>
              <button type="button" className="primary-button" onClick={() => onMarkPaid(expense)}>
                Marcar como pagado
              </button>
            </div>
          ))}
        </section>
      )}
    </section>
  );
}
