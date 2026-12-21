import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { CASH_ACCOUNTS } from "../lib/cash";
import {
  buildExpenseCategorySeries,
  buildMonthlyCashSeries,
  createCashReportCsv,
  filterMovementsByRange,
  resolveDashboardRange,
} from "../lib/dashboard";

const CHART_COLORS = ["#7048eb", "#44a982", "#f0a840", "#4b8fd8", "#e36c78", "#44bdb0", "#9463c7"];

const formatARS = value =>
  `$ ${Number(value || 0).toLocaleString("es-AR", { maximumFractionDigits: 2 })}`;

const formatCompactARS = value =>
  new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number(value) || 0);

function downloadReport(csv, filename) {
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExecutiveDashboard({ movements, expenses, clients, suppliers }) {
  const initialRange = resolveDashboardRange("this-month", "", "");
  const [period, setPeriod] = useState("this-month");
  const [customFrom, setCustomFrom] = useState(initialRange.from);
  const [customTo, setCustomTo] = useState(initialRange.to);
  const range = useMemo(
    () => resolveDashboardRange(period, customFrom, customTo),
    [period, customFrom, customTo],
  );
  const periodMovements = useMemo(
    () => filterMovementsByRange(movements, range),
    [movements, range],
  );
  const monthlySeries = useMemo(
    () => buildMonthlyCashSeries(periodMovements, range),
    [periodMovements, range],
  );
  const categorySeries = useMemo(
    () => buildExpenseCategorySeries(periodMovements),
    [periodMovements],
  );
  const currentCash = movements.reduce((balance, movement) => {
    const sign = movement.type === "Ingreso" ? 1 : movement.type === "Egreso" ? -1 : 0;
    return balance + sign * (Number(movement.amount) || 0);
  }, 0);
  const incomeTotal = periodMovements
    .filter(movement => movement.type === "Ingreso")
    .reduce((sum, movement) => sum + (Number(movement.amount) || 0), 0);
  const expenseTotal = periodMovements
    .filter(movement => movement.type === "Egreso")
    .reduce((sum, movement) => sum + (Number(movement.amount) || 0), 0);
  const payableTotal = expenses
    .filter(expense => expense.paymentStatus === "Pendiente")
    .reduce((sum, expense) => sum + (Number(expense.total) || 0), 0);
  const receivableTotal = clients.reduce((sum, client) =>
    sum + Math.max(0, Number(client.accountsReceivable ?? client.balance) || 0), 0);
  const accountBalances = CASH_ACCOUNTS.map(account => ({
    account,
    balance: movements
      .filter(movement => movement.account === account)
      .reduce((sum, movement) => {
        const sign = movement.type === "Ingreso" ? 1 : movement.type === "Egreso" ? -1 : 0;
        return sum + sign * (Number(movement.amount) || 0);
      }, 0),
  }));
  const customRangeError = period === "custom" && (!range.from || !range.to || range.from > range.to);

  function exportReport() {
    const csv = createCashReportCsv({
      movements: periodMovements,
      expenses,
      clients,
      suppliers,
    });
    const nameRange = range.valid ? `${range.from}_${range.to}` : "periodo";
    downloadReport(csv, `reporte-balance-${nameRange}.csv`);
  }

  return (
    <section className="executive-dashboard">
      <header className="executive-heading">
        <div>
          <p className="eyebrow">PANEL DIRECTIVO</p>
          <h2>Balance general</h2>
          <p className="intro-copy">Caja, actividad del período y compromisos con clientes y proveedores.</p>
        </div>
        <button type="button" className="primary-button report-export-button" disabled={!range.valid} onClick={exportReport}>
          <span aria-hidden="true">↓</span> Exportar Reporte
        </button>
      </header>

      <section className="executive-period" aria-label="Período del balance">
        <label htmlFor="dashboard-period">Período</label>
        <select id="dashboard-period" value={period} onChange={event => setPeriod(event.target.value)}>
          <option key="this-month" value="this-month">Este mes</option>
          <option key="previous-month" value="previous-month">Mes anterior</option>
          <option key="last-three-months" value="last-three-months">Últimos 3 meses</option>
          <option key="this-year" value="this-year">Este año</option>
          <option key="custom" value="custom">Rango personalizado</option>
        </select>
        {period === "custom" && (
          <div className="executive-custom-range">
            <label>
              <span>Desde</span>
              <input type="date" value={customFrom} onChange={event => setCustomFrom(event.target.value)} />
            </label>
            <label>
              <span>Hasta</span>
              <input type="date" value={customTo} onChange={event => setCustomTo(event.target.value)} />
            </label>
          </div>
        )}
        {customRangeError
          ? <p className="module-error" role="alert">Elegí un rango válido: la fecha inicial debe ser anterior o igual a la final.</p>
          : <p className="executive-period-summary">{range.from} — {range.to}</p>}
      </section>

      <section className="executive-kpis" aria-label="Indicadores financieros">
        <article className="executive-kpi cash">
          <span className="executive-kpi-label">Caja Actual (Haber)</span>
          <strong>{formatARS(currentCash)}</strong>
          <div className="executive-account-breakdown">
            {accountBalances.map(entry => (
              <div key={entry.account}>
                <span>{entry.account}</span>
                <b>{formatARS(entry.balance)}</b>
              </div>
            ))}
          </div>
        </article>
        <article className="executive-kpi income">
          <span className="executive-kpi-label">Ingresos del período</span>
          <strong>{formatARS(incomeTotal)}</strong>
          <small>{range.from} — {range.to}</small>
        </article>
        <article className="executive-kpi expense">
          <span className="executive-kpi-label">Egresos del período</span>
          <strong>{formatARS(expenseTotal)}</strong>
          <small>{range.from} — {range.to}</small>
        </article>
        <article className="executive-kpi payable">
          <span className="executive-kpi-label">Cuentas por Pagar</span>
          <strong>{formatARS(payableTotal)}</strong>
          <small>Deuda pendiente con proveedores</small>
        </article>
        <article className="executive-kpi receivable">
          <span className="executive-kpi-label">Cuentas por Cobrar</span>
          <strong>{formatARS(receivableTotal)}</strong>
          <small>Saldo deudor registrado de clientes</small>
        </article>
      </section>

      <section className="executive-charts" aria-label="Análisis financiero">
        <article className="executive-chart-card">
          <div className="executive-chart-heading">
            <div>
              <h3>Ingresos vs. egresos</h3>
              <p>Comparación por mes dentro del período seleccionado</p>
            </div>
          </div>
          {monthlySeries.length ? (
            <div className="executive-chart-area">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlySeries} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
                  <CartesianGrid stroke="#eeeaf4" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="label" tick={{ fill: "#665e75", fontSize: 12 }} />
                  <YAxis width={72} tickFormatter={formatCompactARS} tick={{ fill: "#665e75", fontSize: 11 }} />
                  <Tooltip formatter={value => formatARS(value)} />
                  <Legend />
                  <Bar dataKey="ingresos" name="Ingresos" fill="#35a875" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="egresos" name="Egresos" fill="#d95b67" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="executive-chart-empty">No hay movimientos dentro del período elegido.</div>
          )}
        </article>

        <article className="executive-chart-card">
          <div className="executive-chart-heading">
            <div>
              <h3>Gastos por categoría</h3>
              <p>Egresos pagados durante el período seleccionado</p>
            </div>
          </div>
          {categorySeries.length ? (
            <div className="executive-category-chart">
              <div className="executive-chart-area pie">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categorySeries}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="54%"
                      outerRadius="82%"
                      paddingAngle={2}
                    >
                      {categorySeries.map((entry, index) => (
                        <Cell key={entry.name} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={value => formatARS(value)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="executive-category-legend">
                {categorySeries.map((entry, index) => (
                  <div key={entry.name}>
                    <span className="executive-category-name">
                      <i style={{ backgroundColor: CHART_COLORS[index % CHART_COLORS.length] }} />
                      {entry.name}
                    </span>
                    <strong>{formatARS(entry.value)}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="executive-chart-empty">No hay egresos en el período seleccionado.</div>
          )}
        </article>
      </section>
    </section>
  );
}
