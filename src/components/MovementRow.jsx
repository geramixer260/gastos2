import {
  cuitDigits,
  dateTime,
  formatCuit,
  formatInvoiceType,
  money,
  shortDate,
} from "../lib/format";

export default function MovementRow({
  item,
  expanded,
  categories,
  palette,
  buyerNames,
  onToggle,
  onEdit,
  onDelete,
}) {
  const categoryIndex = Math.max(0, categories.indexOf(item.cat));
  const color = palette[categoryIndex % palette.length];
  const sourceLabel = item.source === "audio"
    ? "Audio sin comprobante"
    : item.source === "manual"
      ? "Carga manual"
      : item.invoiceType
        ? formatInvoiceType(item.invoiceType)
        : "Comprobante";
  const uploadedBy = item.uploadedByName || "No registrado";

  function toggleFromKeyboard(event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle(item.id);
    }
  }

  return (
    <article
      className={`movement-row${expanded ? " expanded" : ""}`}
      role="button"
      tabIndex={0}
      aria-expanded={expanded}
      onClick={() => onToggle(item.id)}
      onKeyDown={toggleFromKeyboard}
    >
      <div className="movement-summary">
        <span className="movement-category" style={{ color, background: `${color}1c` }}>
          {item.cat.slice(0, 1).toUpperCase()}
        </span>
        <div className="movement-description">
          <strong>{item.name}</strong>
          <span>{item.cat} · {shortDate(item.date)}</span>
        </div>
        <strong className="movement-amount">{money(item.total)}</strong>
        <span className="movement-chevron" aria-hidden="true">{expanded ? "⌃" : "⌄"}</span>
      </div>
      <div className="movement-actions">
        <button
          className="icon-button small"
          title="Editar gasto"
          aria-label={`Editar ${item.name}`}
          onClick={event => {
            event.stopPropagation();
            onEdit(item);
          }}
        >✎</button>
        <button
          className="icon-button small danger"
          title="Borrar gasto"
          aria-label={`Borrar ${item.name}`}
          onClick={event => {
            event.stopPropagation();
            onDelete(item.id);
          }}
        >×</button>
      </div>
      {expanded && (
        <div className="movement-details" onClick={event => event.stopPropagation()}>
          <div>
            <span>Comercio / servicio</span>
            <strong>{item.name || "Sin nombre"}</strong>
          </div>
          <div>
            <span>Fecha del gasto</span>
            <strong>{shortDate(item.date)}</strong>
          </div>
          <div>
            <span>Categoría</span>
            <strong>{item.cat}</strong>
          </div>
          <div>
            <span>Total</span>
            <strong>{money(item.total)}</strong>
          </div>
          <div>
            <span>Origen</span>
            <strong>{sourceLabel}</strong>
          </div>
          <div>
            <span>Subido por</span>
            <strong>
              {uploadedBy}{item.uploadedByEmail ? ` · ${item.uploadedByEmail}` : ""}
            </strong>
          </div>
          {item.uploadedAt && (
            <div>
              <span>Fecha de subida</span>
              <strong>{dateTime(item.uploadedAt)}</strong>
            </div>
          )}
          {item.buyerCuit && (
            <div>
              <span>Comprador</span>
              <strong>
                {buyerNames[cuitDigits(item.buyerCuit)] || item.buyerName || "Sin nombre"} · {formatCuit(item.buyerCuit)}
              </strong>
            </div>
          )}
          {item.receiptWebViewLink && (
            <div className="movement-detail-link">
              <span>Comprobante</span>
              <a
                className="receipt-drive-link"
                href={item.receiptWebViewLink}
                target="_blank"
                rel="noreferrer"
              >
                Abrir foto en Drive
              </a>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
