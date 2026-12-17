export const FALLBACK = "Otros";

export const money = value =>
  "$" + Number(value).toLocaleString("es-AR", { maximumFractionDigits: 2 });

export const today = () => new Date().toISOString().slice(0, 10);

export const shortDate = value =>
  new Date(`${value}T12:00:00`)
    .toLocaleDateString("es-AR", { day: "numeric", month: "short" })
    .replace(".", "");

export const dateTime = value => value
  ? new Date(value).toLocaleString("es-AR", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
  : "";

export const makeId = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const normalize = value => String(value ?? "").trim().toLowerCase();

export const cuitDigits = value => String(value ?? "").replace(/\D/g, "");

export const formatCuit = value => {
  const digits = cuitDigits(value);
  return digits.length === 11
    ? `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`
    : String(value ?? "").trim();
};

export const findRule = (rules, name) =>
  rules.find(rule => normalize(rule.name) === normalize(name));

export const formatInvoiceType = type =>
  ["A", "B", "C", "E", "T"].includes(type)
    ? `Factura ${type}`
    : "No identificada";

export function isValidCuit(value) {
  const digits = cuitDigits(value);
  if (!/^\d{11}$/.test(digits)) return false;
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const sum = weights.reduce((total, weight, index) => total + Number(digits[index]) * weight, 0);
  const checkDigit = 11 - (sum % 11);
  const expected = checkDigit === 11 ? 0 : checkDigit === 10 ? 9 : checkDigit;
  return Number(digits[10]) === expected;
}
