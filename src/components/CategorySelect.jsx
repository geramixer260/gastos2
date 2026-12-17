import { FALLBACK } from "../lib/format";

export default function CategorySelect({ id, value, categories, onChange, label }) {
  const options = categories.includes(value) || !value
    ? categories
    : [...categories, value];

  return (
    <select
      id={id}
      aria-label={label}
      value={value || FALLBACK}
      onChange={event => onChange(event.target.value)}
    >
      {options.map(category => (
        <option key={category} value={category}>{category}</option>
      ))}
    </select>
  );
}
