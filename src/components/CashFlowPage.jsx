import { useMemo, useState } from "react";
import { CASH_ACCOUNTS, INCOME_ACCOUNTS, INCOME_CATEGORIES } from "../lib/cash";
import { makeId, money, today } from "../lib/format";

const EMPTY_INCOME = {
  date: today(),
  concept: "",
  amount: "",
  account: "Efectivo",
  category: "Ventas",
  clientId: "",
  clientName: "",
};

export default function CashFlowPage({ movements, clients, suppliers, onSaveIncome }) {
  const [dateMode, setDateMode] = useState("month");
  const [month, setMonth] = useState(today().slice(0, 7));
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [account, setAccount] = useState("*");
  const [type, setType] = useState("*");
  const [incomeOpen, setIncomeOpen] = useState(false);
  const [income, setIncome] = useState(EMPTY_INCOME);
  const [formError, setFormError] = useState("");

  const filteredMovements = useMemo(() => movements
    .filter(movement =>
      (dateMode === "month"
        ? String(movement.date || "").slice(0, 7) === month
        : (!dateFrom || movement.date >= dateFrom) && (!dateTo || movement.date <= dateTo)) &&
      (account === "*" || movement.account === account) &&
      (type === "*" || movement.type === type),
    )
    .sort((left, right) =>
      String(right.date || "").localeCompare(String(left.date || "")) ||
      String(right.updatedAt || "").localeCompare(String(left.updatedAt || "")),
    ), [movements, dateMode, month, dateFrom, dateTo, account, type]);

  const totalIncome = filteredMovements
    .filter(movement => movement.type === "Ingreso")
    .reduce((sum, movement) => sum + Number(movement.amount), 0);
  const totalExpense = filteredMovements
    .filter(movement => movement.type === "Egreso")
    .reduce((sum, movement) => sum + Number(movement.amount), 0);
  const netBalance = totalIncome - totalExpense;

  function submitIncome(event) {
    event.preventDefault();
    const amount = Number(income.amount);
    if (!income.date || !(amount > 0) || !Number.isFinite(amount) ||
        !income.concept.trim() || !INCOME_ACCOUNTS.includes(income.account) ||
        !INCOME_CATEGORIES.includes(income.category)) {
      setFormError("Completá concepto, monto, fecha, cuenta y categoría.");
      return;
    }
    if (income.clientId && !clients.some(client => client.id === income.clientId)) {
      setFormError("El cliente seleccionado ya no está disponible.");
      return;
    }
    onSaveIncome({
      id: makeId(),
      date: income.date,
      type: "Ingreso",
      amount,
      account: income.account,
      category: income.category,
      concept: income.concept.trim(),
      clientId: income.clientId || null,
      clientName: income.clientId
        ? clients.find(client => client.id === income.clientId)?.name || ""
        : income.clientName.trim(),
      supplierId: null,
      supplierName: "",
      expenseId: null,
      receiptDriveUrl: "",
      updatedAt: new Date().toISOString(),
    });
    setIncome({ ...EMPTY_INCOME, date: today() });
    setFormError("");
    setIncomeOpen(false);
  }

  function cancelIncome() {
    setIncomeOpen(false);
    setIncome({ ...EMPTY_INCOME, date: today() });
    setFormError("");
  }

  function counterparty(movement) {
    if (movement.type === "Ingreso") {
      return clients.find(client => client.id === movement.clientId)?.name ||
        movement.clientName ||
        "Sin cliente asociado";
    }
    return suppliers.find(supplier => supplier.id === movement.supplierId)?.name ||
      movement.supplierName ||
      "Proveedor no identificado";
  }

  return (
    <section className="module-page cash-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">LIBRO DE CAJA</p>
          <h2>Flujo de caja</h2>
          <p className="intro-copy">Ingresos cobrados y egresos pagados, filtrados por fecha y cuenta.</p>
        </div>
        <button
          type="button"
          className="primary-button"
          onClick={() => {
            setIncomeOpen(true);
            setFormError("");
          }}
        >＋ Registrar ingreso</button>
      </header>

      <div className="cash-summary">
        <article className="cash-summary-card income">
          <span>Total Ingresos</span>
          <strong>{money(totalIncome)}</strong>
        </article>
        <article className="cash-summary-card expense">
          <span>Total Egresos</span>
          <strong>{money(totalExpense)}</strong>
        </article>
        <article className="cash-summary-card net">
          <span>Haber (Saldo Neto)</span>
          <strong>{money(netBalance)}</strong>
        </article>
      </div>

      {incomeOpen && (
        <form className="income-form" onSubmit={submitIncome}>
          <div className="module-subheading">
            <div>
              <h3>Registrar cobro</h3>
              <p>Este movimiento se suma al libro como Ingreso.</p>
            </div>
            <button type="button" className="sec" onClick={cancelIncome}>Cerrar</button>
          </div>
          <div className="grid">
            <div className="full">
              <label htmlFor="income-client">Cliente</label>
              <select
                id="income-client"
                value={income.clientId}
                onChange={event => setIncome(current => ({
                  ...current,
                  clientId: event.target.value,
                  clientName: event.target.value ? "" : current.clientName,
                }))}
              >
                <option value="">Ingreso libre / sin cliente del directorio</option>
                {clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
              </select>
            </div>
            {!income.clientId && (
              <div className="full">
                <label htmlFor="income-client-name">Cliente libre (opcional)</label>
                <input id="income-client-name" value={income.clientName} onChange={event => setIncome(current => ({ ...current, clientName: event.target.value }))} />
              </div>
            )}
            <div className="full">
              <label htmlFor="income-concept">Concepto</label>
              <input id="income-concept" required placeholder="Pago de trabajo, entrega parcial…" value={income.concept} onChange={event => setIncome(current => ({ ...current, concept: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="income-amount">Monto</label>
              <input id="income-amount" type="number" step="0.01" min="0.01" inputMode="decimal" required value={income.amount} onChange={event => setIncome(current => ({ ...current, amount: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="income-date">Fecha</label>
              <input id="income-date" type="date" required value={income.date} onChange={event => setIncome(current => ({ ...current, date: event.target.value }))} />
            </div>
            <div>
              <label htmlFor="income-account">Cuenta de ingreso</label>
              <select id="income-account" value={income.account} onChange={event => setIncome(current => ({ ...current, account: event.target.value }))}>
                {INCOME_ACCOUNTS.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="income-category">Categoría</label>
              <select id="income-category" value={income.category} onChange={event => setIncome(current => ({ ...current, category: event.target.value }))}>
                {INCOME_CATEGORIES.map(value => <option key={value} value={value}>{value}</option>)}
              </select>
            </div>
          </div>
          {formError && <p className="module-error" role="alert">{formError}</p>}
          <div className="row module-form-actions">
            <button type="submit" className="primary-button">Guardar ingreso</button>
            <button type="button" className="sec" onClick={cancelIncome}>Cancelar</button>
          </div>
        </form>
      )}

      <section className="cash-ledger">
        <div className="cash-ledger-heading">
          <div>
            <h3>Movimientos</h3>
            <p>{filteredMovements.length} movimiento(s) encontrados</p>
          </div>
        </div>
        <div className="cash-filters">
          <label>
            <span>Período</span>
            <select value={dateMode} onChange={event => setDateMode(event.target.value)}>
              <option value="month">Mes</option>
              <option value="range">Rango de fechas</option>
            </select>
          </label>
          {dateMode === "month" ? (
            <label>
              <span>Mes</span>
              <input type="month" value={month} onChange={event => setMonth(event.target.value)} />
            </label>
          ) : (
            <>
              <label>
                <span>Desde</span>
                <input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} />
              </label>
              <label>
                <span>Hasta</span>
                <input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} />
              </label>
            </>
          )}
          <label>
            <span>Cuenta</span>
            <select value={account} onChange={event => setAccount(event.target.value)}>
              <option value="*">Todas</option>
              {CASH_ACCOUNTS.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          <label>
            <span>Tipo</span>
            <select value={type} onChange={event => setType(event.target.value)}>
              <option value="*">Todos</option>
              <option value="Ingreso">Ingresos</option>
              <option value="Egreso">Egresos</option>
            </select>
          </label>
        </div>

        <div className="cash-table-wrap">
          <table className="cash-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Tipo</th>
                <th>Concepto</th>
                <th>Cliente / Proveedor</th>
                <th>Cuenta</th>
                <th className="numeric">Monto</th>
                <th>Comprobante</th>
              </tr>
            </thead>
            <tbody>
              {filteredMovements.map(movement => (
                <tr key={movement.id}>
                  <td data-label="Fecha">{movement.date}</td>
                  <td data-label="Tipo"><span className={`cash-type-badge ${movement.type === "Ingreso" ? "in" : "out"}`}>{movement.type}</span></td>
                  <td data-label="Concepto">
                    <strong>{movement.concept}</strong>
                    <small>{movement.category}</small>
                  </td>
                  <td data-label="Cliente / Proveedor">{counterparty(movement)}</td>
                  <td data-label="Cuenta">{movement.account}</td>
                  <td data-label="Monto" className="numeric">{money(movement.amount)}</td>
                  <td data-label="Comprobante">
                    {movement.receiptDriveUrl
                      ? <a href={movement.receiptDriveUrl} target="_blank" rel="noreferrer">Abrir en Drive</a>
                      : "—"}
                  </td>
                </tr>
              ))}
              {!filteredMovements.length && (
                <tr className="cash-empty-row">
                  <td colSpan="7" className="cash-empty-cell">No hay movimientos para los filtros seleccionados.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </section>
  );
}
