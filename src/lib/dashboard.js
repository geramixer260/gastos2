const localDateString = date =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const monthKey = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

export function resolveDashboardRange(preset, customFrom, customTo, now = new Date()) {
  const today = localDateString(now);
  const year = now.getFullYear();
  const month = now.getMonth();
  let from = "";
  let to = today;

  if (preset === "previous-month") {
    const previous = new Date(year, month - 1, 1);
    from = `${monthKey(previous)}-01`;
    to = localDateString(new Date(year, month, 0));
  } else if (preset === "last-three-months") {
    from = `${monthKey(new Date(year, month - 2, 1))}-01`;
  } else if (preset === "this-year") {
    from = `${year}-01-01`;
  } else if (preset === "custom") {
    from = customFrom;
    to = customTo;
  } else {
    from = `${monthKey(now)}-01`;
  }

  return { from, to, valid: Boolean(from && to && from <= to) };
}

export function filterMovementsByRange(movements, range) {
  if (!range.valid) return [];
  return movements.filter(movement => {
    const date = String(movement.date || "");
    return date >= range.from && date <= range.to;
  });
}

export function buildMonthlyCashSeries(movements, range) {
  if (!range.valid) return [];
  const totals = new Map();
  const start = new Date(`${range.from.slice(0, 7)}-01T12:00:00`);
  const end = new Date(`${range.to.slice(0, 7)}-01T12:00:00`);

  for (const cursor = new Date(start); cursor <= end; cursor.setMonth(cursor.getMonth() + 1)) {
    const key = monthKey(cursor);
    totals.set(key, { key, label: new Intl.DateTimeFormat("es-AR", {
      month: "short",
      year: "2-digit",
    }).format(cursor).replace(".", ""), ingresos: 0, egresos: 0 });
  }

  movements.forEach(movement => {
    const row = totals.get(String(movement.date || "").slice(0, 7));
    if (!row) return;
    if (movement.type === "Ingreso") row.ingresos += Number(movement.amount) || 0;
    if (movement.type === "Egreso") row.egresos += Number(movement.amount) || 0;
  });

  return [...totals.values()];
}

export function buildExpenseCategorySeries(movements) {
  const totals = new Map();
  movements.forEach(movement => {
    if (movement.type !== "Egreso") return;
    const category = String(movement.category || "Otros");
    totals.set(category, (totals.get(category) || 0) + (Number(movement.amount) || 0));
  });
  return [...totals.entries()]
    .map(([name, value]) => ({ name, value }))
    .sort((left, right) => right.value - left.value);
}

const formatCsvNumber = value =>
  Number(value || 0).toLocaleString("es-AR", { useGrouping: false, maximumFractionDigits: 2 });

const csvCell = value => `"${String(value ?? "").replace(/"/g, '""')}"`;

export function createCashReportCsv({ movements, expenses, clients, suppliers }) {
  const expensesById = new Map(expenses.map(expense => [expense.id, expense]));
  const clientsById = new Map(clients.map(client => [client.id, client]));
  const suppliersById = new Map(suppliers.map(supplier => [supplier.id, supplier]));
  const headers = [
    "Fecha",
    "Tipo",
    "Categoría",
    "Concepto",
    "Cliente / Proveedor",
    "CUIT",
    "Facturado",
    "N° Factura / CAE",
    "IVA",
    "Cuenta",
    "Monto",
    "Link Comprobante Drive",
  ];
  const rows = [...movements]
    .sort((left, right) =>
      String(left.date || "").localeCompare(String(right.date || "")) ||
      String(left.updatedAt || "").localeCompare(String(right.updatedAt || "")),
    )
    .map(movement => {
      const expense = movement.expenseId ? expensesById.get(movement.expenseId) : null;
      const client = (movement.clientId ? clientsById.get(movement.clientId) : null) ||
        clients.find(entry =>
          movement.clientName &&
          String(entry.name || "").trim().toLowerCase() === String(movement.clientName).trim().toLowerCase(),
        );
      const supplierName = expense?.name || movement.supplierName;
      const supplier = suppliersById.get(movement.supplierId || expense?.supplierId) ||
        suppliers.find(entry =>
          supplierName &&
          String(entry.name || "").trim().toLowerCase() === String(supplierName).trim().toLowerCase(),
        );
      const partyName = movement.type === "Ingreso"
        ? client?.name || movement.clientName || ""
        : supplier?.name || expense?.name || movement.supplierName || "";
      const cuit = movement.type === "Ingreso" ? client?.cuit : supplier?.cuit;
      const isInvoiced = typeof expense?.isInvoiced === "boolean"
        ? expense.isInvoiced
        : typeof movement.isInvoiced === "boolean"
          ? movement.isInvoiced
          : null;
      const amount = Number(movement.amount) || 0;
      const signedAmount = movement.type === "Egreso" ? -Math.abs(amount) : Math.abs(amount);
      const taxAmount = expense?.taxAmount ?? movement.taxAmount;

      return [
        movement.date,
        movement.type,
        movement.category || expense?.cat || "",
        movement.concept || expense?.concept || "",
        partyName,
        cuit || "",
        isInvoiced === null ? "" : isInvoiced ? "Sí" : "No",
        expense?.invoiceNumber || movement.invoiceNumber || "",
        taxAmount == null ? "" : formatCsvNumber(taxAmount),
        movement.account,
        formatCsvNumber(signedAmount),
        movement.receiptDriveUrl || expense?.receiptWebViewLink || "",
      ].map(csvCell).join(";");
    });

  return `\ufeff${[headers, ...rows].map(row => Array.isArray(row) ? row.map(csvCell).join(";") : row).join("\r\n")}`;
}
