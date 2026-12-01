import type { ReactNode } from "react";
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  FileClock,
  FileText,
  ListChecks,
  MapPin,
  MessageCircle,
  Paperclip,
  Pencil,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  Users,
} from "lucide-react";

const C = {
  ink: "#17334e",
  muted: "#6e8190",
  quiet: "#91a0ab",
  blue: "#1768c5",
  blueDeep: "#15569e",
  blueSoft: "#e5f0fc",
  blueWash: "#f1f6fb",
  teal: "#267f78",
  tealSoft: "#e5f3f0",
  orange: "#c96c3f",
  orangeSoft: "#fbefe8",
  gold: "#a98231",
  line: "#d8e2e9",
  paper: "#eef3f7",
  card: "#fffefa",
};

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-field">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function CapabilityRow({
  icon,
  title,
  detail,
  badge,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  badge?: string;
}) {
  return (
    <div className="p-cap-row">
      <span className="p-cap-icon">{icon}</span>
      <span className="p-cap-copy">
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
      {badge && <span className="p-cap-badge">{badge}</span>}
      <ChevronRight className="p-cap-chevron" size={15} />
    </div>
  );
}

export function Proposed() {
  return (
    <main className="p-page">
      <style>{`
        * { box-sizing:border-box; }
        .p-page {
          min-height:100dvh; width:100%; overflow:auto; color:${C.ink};
          background:${C.paper}; font-family:'DM Sans','Aptos',sans-serif;
          -webkit-font-smoothing:antialiased;
        }
        .p-nav {
          position:sticky; top:0; z-index:4; height:59px; padding:0 18px;
          display:flex; align-items:center; gap:12px;
          background:rgba(255,254,250,.97); border-bottom:1px solid ${C.line};
        }
        .p-back {
          height:33px;width:33px;border-radius:11px;display:grid;place-items:center;
          color:${C.blue};background:${C.blueSoft};margin-left:-4px;
        }
        .p-nav-title { font-size:15px;font-weight:750;letter-spacing:-.25px; }
        .p-nav-context { margin-left:auto;color:${C.quiet};font:600 9px 'Space Mono',monospace;letter-spacing:.06em; }
        .p-main { max-width:520px;margin:auto;padding:17px 17px 36px; }
        .p-identity { padding:2px 1px 13px; }
        .p-identity-top { display:flex;align-items:center;gap:8px;margin-bottom:9px; }
        .p-number { color:${C.blueDeep};background:${C.blueSoft};border:1px solid #ccdfef;
          padding:5px 9px;border-radius:8px;font:600 10px 'Space Mono',monospace; }
        .p-opened { display:inline-flex;align-items:center;gap:5px;color:${C.muted};font-size:10px; }
        .p-edit { margin-left:auto;display:inline-flex;align-items:center;gap:5px;color:${C.blue};
          border:1px solid #cad9e7;background:${C.card};padding:6px 8px;border-radius:9px;
          font-size:10px;font-weight:700;white-space:nowrap; }
        .p-title { margin:0;max-width:350px;font:750 24px/1.1 'Outfit','DM Sans',sans-serif;
          letter-spacing:-.8px;color:${C.ink}; }
        .p-command {
          position:relative;overflow:hidden;padding:14px 14px 13px;
          border-radius:17px;background:#e3eef8;border:1px solid #cfdeeb;
          box-shadow:0 5px 15px rgba(34,72,103,.045);margin-bottom:13px;
        }
        .p-command:before { content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:${C.blue}; }
        .p-command-title { display:flex;align-items:center;gap:7px;margin:0 0 10px 1px;
          color:${C.blueDeep};font:700 11px 'Space Mono',monospace;letter-spacing:.035em;text-transform:uppercase; }
        .p-controls { display:grid;grid-template-columns:1.15fr .85fr;gap:9px; }
        .p-control { min-height:61px;background:${C.card};border:1px solid #d4e0e9;border-radius:12px;padding:9px 10px; }
        .p-control-label { display:block;color:${C.muted};font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:.065em;margin-bottom:6px; }
        .p-control-value { display:flex;align-items:center;gap:6px;font-size:13px;font-weight:750; }
        .p-control-value.status { color:${C.teal}; }
        .p-control-value.priority { color:${C.orange}; }
        .p-control-foot { display:flex;align-items:center;gap:5px;margin-top:10px;color:#6f8392;font-size:9px; }
        .p-summary {
          display:flex;align-items:center;gap:0;border:1px solid ${C.line};
          border-radius:12px;background:${C.card};margin:0 0 19px;padding:0 4px;
        }
        .p-summary-item { flex:1;min-width:0;padding:10px 9px; }
        .p-summary-item + .p-summary-item { border-left:1px solid #e5ebef; }
        .p-summary-label { display:block;color:${C.quiet};font-size:9px;margin-bottom:4px; }
        .p-summary-value { display:flex;align-items:center;gap:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
          font-size:11px;font-weight:700;color:${C.ink}; }
        .p-block { margin-bottom:19px; }
        .p-heading { display:flex;align-items:center;gap:8px;margin-bottom:9px; }
        .p-heading-icon { width:29px;height:29px;border-radius:9px;display:grid;place-items:center;
          color:${C.blue};background:#dfeafa; }
        .p-heading-text { font:700 15px 'Outfit','DM Sans',sans-serif;letter-spacing:-.25px; }
        .p-heading-meta { margin-left:auto;color:${C.muted};font:600 9px 'Space Mono',monospace; }
        .p-description {
          padding:14px 15px;border-radius:13px;border:1px solid #d2dfe8;background:${C.card};
          border-left:3px solid #6b9bd3;white-space:pre-line;font-size:14px;line-height:1.5;color:#2d465a;
          box-shadow:0 3px 10px rgba(35,67,93,.025);
        }
        .p-activity {
          border:1px solid #d2e1df;border-radius:17px;background:#edf6f4;
          padding:12px 12px 13px;
        }
        .p-activity-label { display:flex;align-items:center;gap:7px;color:#55736f;
          font:600 9px 'Space Mono',monospace;text-transform:uppercase;letter-spacing:.055em;margin:0 0 10px 2px; }
        .p-resolution {
          position:relative;padding:12px 12px 11px 14px;border-radius:13px;
          border:1px solid #b9d6d2;background:#dfefec;margin:0 0 12px;
        }
        .p-resolution:before { content:'';position:absolute;top:14px;bottom:14px;left:0;width:2px;background:${C.teal};border-radius:2px; }
        .p-resolution-head {display:flex;align-items:center;gap:6px;color:${C.teal};font-size:11px;font-weight:750;margin-bottom:7px;}
        .p-resolution-edit {margin-left:auto;display:flex;align-items:center;gap:4px;color:${C.blue};font-size:10px;white-space:nowrap;}
        .p-resolution-text {font-size:13px;line-height:1.45;color:#29495d;}
        .p-resolution-meta {margin-top:7px;color:#687f8d;font-size:9px;line-height:1.4;}
        .p-comment-item { display:flex;gap:9px;padding:5px 3px 11px; }
        .p-avatar { width:28px;height:28px;flex:0 0 auto;border-radius:10px;display:grid;place-items:center;
          background:#d6e4f1;color:${C.blueDeep};font-size:10px;font-weight:800; }
        .p-no-comments { color:#71858f;font-size:10px;padding:5px 0 2px; }
        .p-composer { display:flex;align-items:center;gap:8px;margin-top:4px; }
        .p-input { flex:1;min-height:44px;padding:0 12px;display:flex;align-items:center;
          border:1px solid #cfdddf;border-radius:15px;color:#85959d;background:${C.card};font-size:12px; }
        .p-send { width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:${C.blue};color:white; }
        .p-mention { margin:7px 0 0 2px;color:#71858d;font-size:9px; }
        .p-details {
          display:grid;grid-template-columns:1fr 1fr;gap:0 12px;
          margin:10px 0 18px;padding:5px 12px;background:#f6f8fa;
          border:1px solid #dce5eb;border-radius:13px;
        }
        .p-field { padding:8px 0;border-bottom:1px solid #e5ebef; }
        .p-field:nth-last-child(-n+2) { border-bottom:0; }
        .p-field span { display:block;color:${C.quiet};font-size:9px;margin-bottom:4px; }
        .p-field strong { display:block;font-size:11px;font-weight:700;color:${C.ink}; }
        .p-operations { margin-top:3px; }
        .p-ops-intro { margin:-4px 0 10px;color:${C.muted};font-size:10px;line-height:1.45; }
        .p-ops-group { margin-bottom:10px;border:1px solid ${C.line};border-radius:14px;background:${C.card};overflow:hidden; }
        .p-ops-group-head { display:flex;align-items:center;gap:8px;padding:10px 11px;background:#f4f7f9;
          border-bottom:1px solid #e3eaf0;color:${C.blueDeep}; }
        .p-ops-group-head strong { font:700 11px 'Outfit','DM Sans',sans-serif;letter-spacing:-.1px; }
        .p-ops-group-head small { margin-left:auto;color:#83939e;font:600 8px 'Space Mono',monospace;letter-spacing:.03em;text-transform:uppercase; }
        .p-cap-row { min-height:48px;padding:8px 10px;display:flex;align-items:center;gap:9px; }
        .p-cap-row + .p-cap-row { border-top:1px solid #edf1f4; }
        .p-cap-icon { width:27px;height:27px;flex:0 0 auto;border-radius:9px;background:${C.blueSoft};color:${C.blue};display:grid;place-items:center; }
        .p-cap-copy { min-width:0;display:flex;flex-direction:column;gap:2px; }
        .p-cap-copy strong {font-size:10px;font-weight:750;line-height:1.2;}
        .p-cap-copy small {font-size:9px;line-height:1.3;color:${C.muted};}
        .p-cap-badge { padding:4px 6px;border-radius:6px;background:#f1f3f5;color:#71808a;font:600 7px 'Space Mono',monospace;white-space:nowrap;text-transform:uppercase; }
        .p-cap-chevron { margin-left:auto;flex:0 0 auto;color:#91a0aa; }
        .p-quick-chips { display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px 10px; }
        .p-chip { display:inline-flex;align-items:center;gap:5px;border:1px solid #d8e2e9;background:#fafcfd;
          border-radius:8px;padding:6px 7px;color:#536c7e;font-size:9px;font-weight:650; }
        .p-chip.blue {color:${C.blueDeep};background:${C.blueWash};border-color:#d4e3f0;}
        .p-chip.orange {color:#a55633;background:${C.orangeSoft};border-color:#f0d7ca;}
        .p-admin-note {display:flex;align-items:flex-start;gap:7px;margin:3px 2px 12px;color:#7c8992;font-size:9px;line-height:1.4;}
        .p-admin-note svg {flex:0 0 auto;color:${C.gold};}
        .p-foot { text-align:center;color:#8797a2;padding:7px 0 2px;font:500 8px 'Space Mono',monospace;letter-spacing:.05em; }
        @media(max-width:360px) {
          .p-main {padding-left:14px;padding-right:14px;}
          .p-title {font-size:22px;}
          .p-control-value {font-size:12px;}
          .p-cap-badge {display:none;}
        }
      `}</style>

      <header className="p-nav">
        <span className="p-back" aria-hidden="true"><ArrowLeft size={19} /></span>
        <span className="p-nav-title">Dettaglio ticket</span>
        <span className="p-nav-context">TASKDESK · OPERATIVO</span>
      </header>

      <div className="p-main">
        <section className="p-identity">
          <div className="p-identity-top">
            <span className="p-number">#10618</span>
            <span className="p-opened"><Clock3 size={12} /> 29 nov 2026, 10:56</span>
            <span className="p-edit"><Pencil size={12} /> Modifica</span>
          </div>
          <h1 className="p-title">SALDO CAST E ONLINE PORTO</h1>
        </section>

        <section className="p-command">
          <div className="p-command-title"><SlidersHorizontal size={13} /> Controlli ticket</div>
          <div className="p-controls">
            <div className="p-control">
              <span className="p-control-label">Stato · aggiorna</span>
              <span className="p-control-value status"><CheckCircle2 size={15} /> Risolto <ChevronDown size={13} /></span>
            </div>
            <div className="p-control">
              <span className="p-control-label">Priorità · modifica</span>
              <span className="p-control-value priority">Alta <ChevronDown size={13} /></span>
            </div>
          </div>
          <div className="p-control-foot"><ShieldCheck size={12} /> Azioni disponibili in base a ruolo e permessi</div>
        </section>

        <section className="p-summary" aria-label="Classificazione">
          <div className="p-summary-item">
            <span className="p-summary-label">Categoria</span>
            <span className="p-summary-value">Generale</span>
          </div>
          <div className="p-summary-item">
            <span className="p-summary-label">Sede</span>
            <span className="p-summary-value"><MapPin size={11} /> Verdi</span>
          </div>
          <div className="p-summary-item">
            <span className="p-summary-label">Scadenza</span>
            <span className="p-summary-value">—</span>
          </div>
        </section>

        <section className="p-block">
          <div className="p-heading">
            <span className="p-heading-icon"><FileText size={15} /></span>
            <span className="p-heading-text">Descrizione</span>
            <span className="p-heading-meta">ORIGINALE</span>
          </div>
          <div className="p-description">h10:55.<br /><br />CAST 1839.21<br />ONLINE -2530.78<br />@[Titolari]</div>
        </section>

        <section className="p-block">
          <div className="p-heading">
            <span className="p-heading-icon" style={{ color:C.teal, background:C.tealSoft }}><MessageCircle size={15} /></span>
            <span className="p-heading-text">Conversazione</span>
            <span className="p-heading-meta">0 COMMENTI</span>
          </div>
          <div className="p-activity">
            <div className="p-activity-label"><CheckCircle2 size={13} /> Esito registrato</div>
            <article className="p-resolution">
              <div className="p-resolution-head">
                <CheckCircle2 size={14} /> Come è stato risolto
                <span className="p-resolution-edit"><Pencil size={11} /> Modifica nota</span>
              </div>
              <div className="p-resolution-text">accreditati 5k on line e 5k terrestre, segnato a Paolo</div>
              <div className="p-resolution-meta">Registrata da Angelo Giuseppe Breda · 29 nov 2026, 18:38</div>
            </article>
            <div className="p-comment-item">
              <span className="p-avatar">TD</span>
              <span className="p-no-comments">Nessun commento. La conversazione del team apparirà qui.</span>
            </div>
            <div className="p-composer">
              <div className="p-input">Aggiungi un commento...</div>
              <span className="p-send"><Send size={16} /></span>
            </div>
            <div className="p-mention">Digita @ per taggare un utente o un gruppo</div>
          </div>
        </section>

        <section className="p-details" aria-label="Dettagli ticket">
          <Field label="Creato da" value="—" />
          <Field label="Assegnato a" value="—" />
          <Field label="Cliente" value="—" />
          <Field label="Risorsa" value="—" />
          <Field label="Tempo lavorato" value="—" />
        </section>

        <section className="p-operations">
          <div className="p-heading">
            <span className="p-heading-icon"><Settings2 size={15} /></span>
            <span className="p-heading-text">Strumenti della pratica</span>
            <span className="p-heading-meta">ALTRE AZIONI</span>
          </div>
          <p className="p-ops-intro">Le opzioni disponibili seguono permessi, assegnazione e impostazioni dell’organizzazione.</p>

          <div className="p-ops-group">
            <div className="p-ops-group-head">
              <CalendarClock size={14} />
              <strong>Gestione e pianificazione</strong>
              <small>Ruoli autorizzati</small>
            </div>
            <div className="p-quick-chips">
              <span className="p-chip blue"><RefreshCw size={11} /> Stato</span>
              <span className="p-chip orange"><SlidersHorizontal size={11} /> Priorità</span>
            </div>
            <CapabilityRow icon={<CalendarClock size={14} />} title="Ricorrenza" detail="Imposta o rimuovi la ripetizione" badge="Admin" />
            <CapabilityRow icon={<Copy size={14} />} title="Duplica pratica" detail="Crea una copia del ticket" badge="Admin" />
          </div>

          <div className="p-ops-group">
            <div className="p-ops-group-head">
              <Paperclip size={14} />
              <strong>Allegati e checklist</strong>
              <small>Contenuti</small>
            </div>
            <CapabilityRow icon={<Paperclip size={14} />} title="Allegati in sospeso" detail="— · sostituisci file o riprova il caricamento" />
            <CapabilityRow icon={<ListChecks size={14} />} title="Checklist" detail="Crea, modifica, riordina o rimuovi elementi" />
            <div className="p-quick-chips">
              <span className="p-chip"><Check size={11} /> Completa / riapri elemento</span>
              <span className="p-chip">+ Nuova checklist</span>
            </div>
          </div>

          <div className="p-ops-group">
            <div className="p-ops-group-head">
              <FileClock size={14} />
              <strong>Cronologia e tempo</strong>
              <small>Visibilità condizionale</small>
            </div>
            <CapabilityRow icon={<FileClock size={14} />} title="Cronologia modifiche principali" detail="Stato, priorità e altri campi registrati" />
            <CapabilityRow icon={<Timer size={14} />} title="Riepilogo ore" detail="Totale — · fatturabile — · riconoscibile —" />
            <CapabilityRow icon={<Clock3 size={14} />} title="Cronologia correzioni ore" detail="Durate e classificazioni aggiornate" badge="Admin" />
            <CapabilityRow icon={<Settings2 size={14} />} title="Impostazioni di tracciamento" detail="Visibili secondo configurazione organizzazione" badge="Admin" />
          </div>

          <div className="p-admin-note"><ShieldCheck size={13} /> Le funzioni amministrative e il tempo tracciato compaiono solo quando ruolo e impostazioni dell’organizzazione lo consentono.</div>
        </section>

        <div className="p-foot">TASKDESK · INFORMAZIONI E AZIONI, NELLO STESSO FLUSSO</div>
      </div>
    </main>
  );
}
