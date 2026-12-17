import Icon from "../components/Icon";

const features = [
  {
    icon: "receipt",
    title: "Escaneá comprobantes",
    description: "Leé tickets y facturas para extraer comercio, fecha, total y tipo de comprobante.",
  },
  {
    icon: "pie",
    title: "Ordená tus gastos",
    description: "Clasificá compras por categoría, consultá movimientos y seguí tus presupuestos.",
  },
  {
    icon: "chart",
    title: "Revisá tu evolución",
    description: "Consultá resúmenes mensuales y mantené tus datos sincronizados en Google Drive.",
  },
];

export default function LandingPage() {
  const loginError = new URLSearchParams(window.location.search).get("loginError");

  return (
    <main className="public-home">
      <header className="public-header">
        <a className="public-brand" href="/" aria-label="Pumpster, inicio">
          Pumpster<span>.</span>
        </a>
        <a className="public-header-link" href="/privacy">Privacidad</a>
      </header>

      <section className="public-hero">
        <p className="public-eyebrow">CONTROL SIMPLE DE GASTOS</p>
        <h1>Tus gastos, más claros.<br /><span>Tu tiempo, mejor usado.</span></h1>
        <p className="public-description">
          Pumpster te ayuda a registrar y organizar tus gastos. Escaneá tickets o describí una compra por voz,
          revisá los datos y consultá tus categorías, presupuestos y movimientos en un solo lugar.
        </p>
        {loginError && <p className="public-login-error" role="alert">{loginError}</p>}
        <a className="public-cta" href="/api/auth?mode=start">
          Ingresar con Google
          <span aria-hidden="true">→</span>
        </a>
        <p className="public-access-note">El registro y la sincronización requieren una cuenta autorizada.</p>
      </section>

      <section className="public-features" aria-labelledby="public-features-title">
        <div className="public-section-heading">
          <p className="public-eyebrow">QUÉ PODÉS HACER</p>
          <h2 id="public-features-title">Una forma práctica de llevar tus gastos</h2>
        </div>
        <div className="public-feature-grid">
          {features.map(feature => (
            <article className="public-feature-card" key={feature.title}>
              <span className="public-feature-icon">
                <Icon name={feature.icon} size={21} />
              </span>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
            </article>
          ))}
        </div>
      </section>

      <footer className="public-footer">
        <span>© 2026 Pumpster</span>
        <nav aria-label="Información legal">
          <a href="/privacy">Política de privacidad</a>
          <a href="/conditions">Condiciones de uso</a>
        </nav>
      </footer>
    </main>
  );
}
