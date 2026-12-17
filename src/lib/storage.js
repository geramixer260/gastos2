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
  "Servicios",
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
  const categories = Array.isArray(stored) && stored.length ? stored : [...DEFAULT_CATEGORIES];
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
  const deleted = new Set(deletedItemIds);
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

  return {
    items: [...itemsById.values()].sort((a, b) =>
      String(a.date || "").localeCompare(String(b.date || ""))
    ),
    deletedItemIds,
    categories: [...new Set([
      ...(Array.isArray(remote.categories)
        ? remote.categories
        : Array.isArray(local.categories) ? local.categories : []),
      FALLBACK,
    ])],
    budgets: { ...(remoteBudgets || localBudgets) },
    merchantRules: [...rulesByName.values()],
    buyerNames: { ...localBuyerNames, ...remoteBuyerNames },
  };
}
