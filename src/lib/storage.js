import { FALLBACK, isValidCuit, normalize } from "./format";

export const DEFAULT_CATEGORIES = [
  "Combustible",
  "Supermercado",
  "Comida y restaurantes",
  "Farmacia y salud",
  "Transporte",
  "Hogar",
  "Ropa",
  "Ocio",
  "Insumos",
  "Mecanizado",
  "Herramientas",
  "Ferretería",
  "Servicios",
  "Otros",
];
export const EXTRACTION_CATEGORIES = [
  "Insumos",
  "Mecanizado",
  "Herramientas",
  "Servicios",
  "Combustible",
  "Ferretería",
  "Otros",
];

export const MODEL_DEFAULT = "gemini-3.5-flash-lite";
export const MAX_TICKETS = 6;
export const MAX_AUDIO_SECONDS = 60;

export const STORAGE = {
  model: "gastos-tickets-gmodel2",
  categories: "gastos-tickets-cats",
  items: "gastos-tickets-v1",
  budgets: "gastos-tickets-budgets",
  rules: "gastos-tickets-merchant-rules",
  buyerNames: "gastos-tickets-buyer-cuits",
  suppliers: "gastos-tickets-suppliers",
  clients: "gastos-tickets-clients",
  cashMovements: "gastos-tickets-cash-movements",
  deletedCashMovementIds: "gastos-tickets-deleted-cash-movements",
  deletedItemIds: "gastos-tickets-deleted-items",
};

export function readStored(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value == null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function initialCategories() {
  const stored = readStored(STORAGE.categories, null);
  const categories = Array.isArray(stored) && stored.length
    ? [...new Set([...stored, ...EXTRACTION_CATEGORIES])]
    : [...DEFAULT_CATEGORIES];
  return categories.includes(FALLBACK) ? categories : [...categories, FALLBACK];
}

export function initialBudgets() {
  const stored = readStored(STORAGE.budgets, {});
  return stored && typeof stored === "object" && !Array.isArray(stored) ? stored : {};
}

export function initialRules() {
  const stored = readStored(STORAGE.rules, []);
  return Array.isArray(stored)
    ? stored.filter(rule => rule && typeof rule.name === "string" && typeof rule.cat === "string")
    : [];
}

export function initialBuyerNames() {
  const stored = readStored(STORAGE.buyerNames, {});
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
  return Object.entries(stored).reduce((names, [cuit, name]) => {
    const digits = String(cuit).replace(/\D/g, "");
    if (isValidCuit(digits) && typeof name === "string" && name.trim()) {
      names[digits] = name.trim();
    }
    return names;
  }, {});
}

export function initialSuppliers() {
  const stored = readStored(STORAGE.suppliers, []);
  return Array.isArray(stored)
    ? stored.filter(supplier =>
        supplier &&
        typeof supplier.id === "string" &&
        typeof supplier.name === "string" &&
        supplier.name.trim(),
      )
      .map(supplier => ({
        ...supplier,
        name: supplier.name.trim(),
        cuit: typeof supplier.cuit === "string" ? supplier.cuit : "",
      }))
    : [];
}

export function initialClients() {
  const stored = readStored(STORAGE.clients, []);
  return Array.isArray(stored)
    ? stored.filter(client =>
        client &&
        typeof client.id === "string" &&
        typeof client.name === "string" &&
        client.name.trim(),
      )
      .map(client => ({
        ...client,
        name: client.name.trim(),
        cuit: typeof client.cuit === "string" ? client.cuit : "",
      }))
    : [];
}

export function initialCashMovements() {
  const stored = readStored(STORAGE.cashMovements, []);
  return Array.isArray(stored)
    ? stored.filter(movement =>
        movement &&
        typeof movement.id === "string" &&
        typeof movement.date === "string" &&
        ["Ingreso", "Egreso"].includes(movement.type) &&
        Number(movement.amount) > 0,
      )
    : [];
}

export function initialDeletedCashMovementIds() {
  const stored = readStored(STORAGE.deletedCashMovementIds, []);
  return Array.isArray(stored)
    ? [...new Set(stored.filter(id => typeof id === "string"))]
    : [];
}

export function initialDeletedItemIds() {
  const stored = readStored(STORAGE.deletedItemIds, []);
  return Array.isArray(stored)
    ? [...new Set(stored.filter(id => typeof id === "string"))]
    : [];
}

export function mergeSharedSnapshots(local = {}, remote = {}) {
  const deletedItemIds = [...new Set([
    ...(Array.isArray(local.deletedItemIds) ? local.deletedItemIds : []),
    ...(Array.isArray(remote.deletedItemIds) ? remote.deletedItemIds : []),
  ].filter(id => typeof id === "string"))];
  const deletedCashMovementIds = [...new Set([
    ...(Array.isArray(local.deletedCashMovementIds) ? local.deletedCashMovementIds : []),
    ...(Array.isArray(remote.deletedCashMovementIds) ? remote.deletedCashMovementIds : []),
  ].filter(id => typeof id === "string"))];
  const deleted = new Set(deletedItemIds);
  const deletedCashMovements = new Set(deletedCashMovementIds);
  const itemsById = new Map();

  [...(Array.isArray(local.items) ? local.items : []), ...(Array.isArray(remote.items) ? remote.items : [])]
    .filter(item => item && typeof item.id === "string" && !deleted.has(item.id))
    .forEach(item => {
      const current = itemsById.get(item.id);
      const currentTime = Date.parse(current?.updatedAt || "") || 0;
      const itemTime = Date.parse(item.updatedAt || "") || 0;
      if (!current || itemTime >= currentTime) itemsById.set(item.id, item);
    });

  const rulesByName = new Map();
  [
    ...(Array.isArray(local.merchantRules) ? local.merchantRules : []),
    ...(Array.isArray(remote.merchantRules) ? remote.merchantRules : []),
  ]
    .filter(rule => rule && typeof rule.name === "string" && typeof rule.cat === "string")
    .forEach(rule => rulesByName.set(normalize(rule.name), rule));

  const localBudgets = local.budgets && typeof local.budgets === "object" && !Array.isArray(local.budgets)
    ? local.budgets
    : {};
  const remoteBudgets = remote.budgets && typeof remote.budgets === "object" && !Array.isArray(remote.budgets)
    ? remote.budgets
    : null;
  const localBuyerNames = local.buyerNames && typeof local.buyerNames === "object" ? local.buyerNames : {};
  const remoteBuyerNames = remote.buyerNames && typeof remote.buyerNames === "object" ? remote.buyerNames : {};
  const suppliersById = new Map();
  [
    ...(Array.isArray(local.suppliers) ? local.suppliers : []),
    ...(Array.isArray(remote.suppliers) ? remote.suppliers : []),
  ]
    .filter(supplier =>
      supplier &&
      typeof supplier.id === "string" &&
      typeof supplier.name === "string" &&
      supplier.name.trim(),
    )
    .forEach(supplier => suppliersById.set(supplier.id, supplier));
  const clientsById = new Map();
  [
    ...(Array.isArray(local.clients) ? local.clients : []),
    ...(Array.isArray(remote.clients) ? remote.clients : []),
  ]
    .filter(client =>
      client &&
      typeof client.id === "string" &&
      typeof client.name === "string" &&
      client.name.trim(),
    )
    .forEach(client => {
      const current = clientsById.get(client.id);
      const currentTime = Date.parse(current?.updatedAt || "") || 0;
      const clientTime = Date.parse(client.updatedAt || "") || 0;
      if (!current || clientTime >= currentTime) clientsById.set(client.id, client);
    });
  const cashMovementsById = new Map();
  [
    ...(Array.isArray(local.cashMovements) ? local.cashMovements : []),
    ...(Array.isArray(remote.cashMovements) ? remote.cashMovements : []),
  ]
    .filter(movement =>
      movement &&
      typeof movement.id === "string" &&
      !deletedCashMovements.has(movement.id),
    )
    .forEach(movement => {
      const current = cashMovementsById.get(movement.id);
      const currentTime = Date.parse(current?.updatedAt || "") || 0;
      const movementTime = Date.parse(movement.updatedAt || "") || 0;
      if (!current || movementTime >= currentTime) cashMovementsById.set(movement.id, movement);
    });

  return {
    items: [...itemsById.values()].sort((a, b) =>
      String(a.date || "").localeCompare(String(b.date || ""))
    ),
    deletedItemIds,
    deletedCashMovementIds,
    categories: [...new Set([
      ...(Array.isArray(remote.categories)
        ? remote.categories
        : Array.isArray(local.categories) ? local.categories : []),
      FALLBACK,
    ])],
    budgets: { ...(remoteBudgets || localBudgets) },
    merchantRules: [...rulesByName.values()],
    buyerNames: { ...localBuyerNames, ...remoteBuyerNames },
    suppliers: [...suppliersById.values()],
    clients: [...clientsById.values()],
    cashMovements: [...cashMovementsById.values()].sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || ""))
    ),
  };
}
