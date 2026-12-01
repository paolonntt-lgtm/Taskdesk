import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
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
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  Users,
} from "lucide-react";

const c = {
  ink: "#183650",
  secondary: "#506b80",
  quiet: "#7d909d",
  blue: "#1768c5",
  blueDeep: "#124f91",
  blueTint: "#e8f2fd",
  blueLine: "#bfd4e7",
  teal: "#287d75",
  tealTint: "#e6f2ef",
  coral: "#c66d43",
  amber: "#ad822e",
  paper: "#f3f1eb",
  sheet: "#fffefa",
  rule: "#e3e7e8",
};

export function Proposed() {
  return (
    <main className="docket">
      <style>{`
        *{box-sizing:border-box}
        .docket{
          min-height:100dvh;width:100%;overflow:auto;color:${c.ink};
          background-color:${c.paper};background-image:radial-gradient(#d9e0e3 0.65px,transparent 0.65px);
          background-size:12px 12px;font-family:'DM Sans','Aptos',sans-serif;-webkit-font-smoothing:antialiased;
        }
        .d-nav{
          height:54px;position:sticky;top:0;z-index:4;display:flex;align-items:center;gap:10px;
          padding:0 17px;background:rgba(255,254,250,.97);border-bottom:1px solid #dce3e5;
        }
        .d-back{height:30px;width:30px;display:grid;place-items:center;color:${c.blue};border-right:1px solid ${c.blueLine};padding-right:9px}
        .d-nav-label{font-size:14px;font-weight:750;letter-spacing:-.2px}
        .d-brand{margin-left:auto;color:${c.quiet};font:600 8px 'Space Mono',monospace;letter-spacing:.08em}
        .d-wrap{max-width:520px;margin:auto;padding:13px 15px 28px}
        .d-file{
          position:relative;background:${c.sheet};border:1px solid #dce4e8;border-radius:15px;
          box-shadow:0 7px 18px rgba(35,63,81,.06);overflow:hidden;
        }
        .d-file:before{content:"";position:absolute;inset:0 auto 0 0;width:4px;background:${c.blue}}
        .d-file-head{padding:14px 14px 12px 18px;border-bottom:1px solid ${c.rule}}
        .d-meta-line{display:flex;align-items:center;gap:7px;margin-bottom:8px}
        .d-ticketno{font:650 10px 'Space Mono',monospace;letter-spacing:-.3px;color:${c.blueDeep};background:${c.blueTint};padding:5px 7px;border-radius:6px}
        .d-date{display:flex;align-items:center;gap:4px;color:${c.quiet};font-size:9px}
        .d-edit{margin-left:auto;display:inline-flex;align-items:center;gap:4px;color:${c.blue};font-size:9px;font-weight:700}
        .d-title{margin:0;color:${c.ink};font:750 22px/1.08 'Outfit','DM Sans',sans-serif;letter-spacing:-.72px}
        .d-actions{
          display:grid;grid-template-columns:1.08fr .92fr;gap:0;margin:0 14px 0 18px;
          padding:10px 0;border-bottom:1px solid ${c.rule};
        }
        .d-action{padding-right:11px}
        .d-action+.d-action{border-left:1px solid ${c.rule};padding:0 0 0 12px}
        .d-action-label{display:flex;align-items:center;gap:5px;margin-bottom:5px;color:${c.quiet};font:600 8px 'Space Mono',monospace;text-transform:uppercase;letter-spacing:.055em}
        .d-action-value{display:flex;align-items:center;gap:5px;font-size:12px;font-weight:750}
        .d-action-value .closed{color:${c.teal}}
        .d-action-value .high{color:${c.coral}}
        .d-action-hint{font-size:8px;color:${c.quiet};margin-top:3px}
        .d-classify{display:flex;align-items:center;gap:13px;padding:8px 14px 8px 18px;background:#f7f9fa}
        .d-classify-item{display:flex;align-items:baseline;gap:5px;font-size:9px}
        .d-classify-item span{color:${c.quiet}}
        .d-classify-item b{font-size:10px}
        .d-classify-item:last-child{margin-left:auto}
        .d-body{padding:0 13px 12px 18px}
        .d-section{padding-top:12px}
        .d-section-head{display:flex;align-items:center;gap:7px;margin-bottom:7px}
        .d-section-index{color:${c.blue};font:600 8px 'Space Mono',monospace;letter-spacing:.045em}
        .d-section-title{font:700 13px 'Outfit','DM Sans',sans-serif;letter-spacing:-.15px}
        .d-section-rule{height:1px;flex:1;background:${c.rule};margin-left:2px}
        .d-description{
          padding:9px 11px;border-left:2px solid #83acd5;background:
          repeating-linear-gradient(to bottom,transparent 0,transparent 23px,#e8edf0 23px,#e8edf0 24px);
          color:#2b475f;font-size:12px;line-height:24px;white-space:pre-line;
        }
        .d-convo{position:relative;padding:9px 0 0 12px;border-left:1px solid #b9d7d1;margin-left:4px}
        .d-event{position:relative;margin:0 0 8px;background:${c.tealTint};border:1px solid #c9e1dc;border-radius:10px;padding:9px 10px}
        .d-event:before{content:"";position:absolute;width:7px;height:7px;border-radius:50%;left:-16px;top:13px;background:${c.teal};box-shadow:0 0 0 3px ${c.sheet}}
        .d-event-head{display:flex;align-items:center;gap:5px;color:${c.teal};font-size:10px;font-weight:750;margin-bottom:5px}
        .d-event-edit{margin-left:auto;color:${c.blue};font-size:9px;font-weight:700;display:flex;align-items:center;gap:3px}
        .d-event-copy{font-size:12px;line-height:1.4;color:#28475d}
        .d-event-meta{margin-top:5px;color:#6c858d;font-size:8px;line-height:1.35}
        .d-comment-state{font-size:9px;color:${c.quiet};padding:1px 0 7px}
        .d-comment-box{display:flex;align-items:center;gap:7px}
        .d-input{min-height:35px;flex:1;display:flex;align-items:center;padding:0 10px;border:1px solid #d7e1e3;border-radius:11px;background:${c.sheet};color:#86969e;font-size:10px}
        .d-send{width:34px;height:34px;display:grid;place-items:center;border-radius:50%;color:white;background:${c.blue}}
        .d-hint{font-size:8px;color:${c.quiet};margin:5px 0 0 2px}
        .d-data{
          margin-top:11px;padding-top:8px;border-top:1px dashed #d2dcdf;
          display:flex;flex-wrap:wrap;column-gap:12px;row-gap:6px;
        }
        .d-data-item{display:flex;gap:4px;font-size:8px;white-space:nowrap}
        .d-data-item span{color:${c.quiet}}
        .d-data-item b{font-weight:700;color:${c.secondary}}
        .d-tools{margin-top:13px}
        .d-tools-title{display:flex;align-items:center;gap:7px;margin:0 0 4px}
        .d-tools-title strong{font:700 13px 'Outfit','DM Sans',sans-serif}
        .d-tools-title small{margin-left:auto;color:${c.quiet};font:600 8px 'Space Mono',monospace}
        .d-tools-note{font-size:8px;color:${c.quiet};line-height:1.35;margin:0 0 6px}
        .d-toolsheet{background:${c.sheet};border-top:2px solid ${c.blue};}
        .d-tool-line{
          min-height:36px;display:flex;align-items:center;gap:8px;padding:6px 1px;
          border-bottom:1px solid ${c.rule};
        }
        .d-tool-line:last-child{border-bottom:0}
        .d-tool-icon{color:${c.blue};width:16px;flex:0 0 16px;display:grid;place-items:center}
        .d-tool-copy{min-width:0;display:flex;align-items:baseline;gap:5px;flex:1;flex-wrap:wrap}
        .d-tool-copy b{font-size:9px;font-weight:750}
        .d-tool-copy span{font-size:9px;color:${c.quiet};line-height:1.2}
        .d-tool-tag{font:600 7px 'Space Mono',monospace;color:${c.amber};background:#f5f0e4;padding:3px 4px;border-radius:4px;text-transform:uppercase}
        .d-tools-footer{display:flex;align-items:flex-start;gap:5px;padding:8px 0 0;color:${c.quiet};font-size:8px;line-height:1.4}
        .d-tools-footer svg{flex:0 0 auto;color:${c.amber}}
        .d-prototype{text-align:center;margin-top:10px;color:#94a1a5;font:500 7px 'Space Mono',monospace;letter-spacing:.06em}
        @media(max-width:360px){.d-wrap{padding-left:11px;padding-right:11px}.d-title{font-size:20px}.d-classify{gap:8px}.d-tool-copy{gap:3px}}
      `}</style>

      <header className="d-nav">
        <span className="d-back" aria-hidden="true"><ArrowLeft size={18} /></span>
        <span className="d-nav-label">Dettaglio ticket</span>
        <span className="d-brand">TASKDESK / DETTAGLIO</span>
      </header>

      <div className="d-wrap">
        <article className="d-file">
          <header className="d-file-head">
            <div className="d-meta-line">
              <span className="d-ticketno">Ticket #10618</span>
              <span className="d-date"><Clock3 size={10} /> Aperto il 29 nov 2026, 10:56</span>
              <span className="d-edit"><Pencil size={10} /> Modifica</span>
            </div>
            <h1 className="d-title">SALDO CAST E ONLINE PORTO</h1>
          </header>

          <div className="d-actions">
            <div className="d-action">
              <div className="d-action-label"><RefreshCw size={10} /> Stato · aggiorna</div>
              <div className="d-action-value"><CheckCircle2 size={13} className="closed" /> <span className="closed">Risolto</span><ChevronDown size={11} /></div>
              <div className="d-action-hint">In base ai permessi</div>
            </div>
            <div className="d-action">
              <div className="d-action-label"><SlidersHorizontal size={10} /> Priorità · modifica</div>
              <div className="d-action-value"><span className="high">Alta</span><ChevronDown size={11} /></div>
              <div className="d-action-hint">Valore corrente</div>
            </div>
          </div>

          <div className="d-classify">
            <div className="d-classify-item"><span>Categoria</span><b>Generale</b></div>
            <div className="d-classify-item"><span>Sede</span><b><MapPin size={9} style={{ verticalAlign:"-1px" }} /> Verdi</b></div>
            <div className="d-classify-item"><span>Scadenza</span><b>—</b></div>
          </div>

          <div className="d-body">
            <section className="d-section">
              <div className="d-section-head">
                <span className="d-section-index">01</span>
                <span className="d-section-title">Descrizione</span>
                <span className="d-section-rule" />
                <FileText size={13} color={c.blue} />
              </div>
              <div className="d-description">h10:55.<br /><br />CAST 1839.21<br />ONLINE -2530.78<br />@[Titolari]</div>
            </section>

            <section className="d-section">
              <div className="d-section-head">
                <span className="d-section-index">02</span>
                <span className="d-section-title">Conversazione</span>
                <span className="d-section-rule" />
                <span style={{ color:c.quiet, font:"600 8px 'Space Mono',monospace" }}>0</span>
                <MessageCircle size={13} color={c.teal} />
              </div>
              <div className="d-convo">
                <article className="d-event">
                  <div className="d-event-head">
                    <CheckCircle2 size={12} /> Come è stato risolto
                    <span className="d-event-edit"><Pencil size={10} /> Modifica nota</span>
                  </div>
                  <div className="d-event-copy">accreditati 5k on line e 5k terrestre, segnato a Paolo</div>
                  <div className="d-event-meta">Registrata da Angelo Giuseppe Breda · 29 nov 2026, 18:38</div>
                </article>
                <div className="d-comment-state">Nessun commento · Digita @ per menzionare un utente o un gruppo</div>
                <div className="d-comment-box">
                  <div className="d-input">Aggiungi un commento...</div>
                  <span className="d-send"><Send size={14} /></span>
                </div>
                <div className="d-hint">Le menzioni supportano persone e gruppi</div>
              </div>
            </section>

            <div className="d-data" aria-label="Altri dettagli">
              <div className="d-data-item"><span>Creato da</span><b>—</b></div>
              <div className="d-data-item"><span>Assegnato a</span><b>—</b></div>
              <div className="d-data-item"><span>Cliente</span><b>—</b></div>
              <div className="d-data-item"><span>Risorsa</span><b>—</b></div>
              <div className="d-data-item"><span>Tempo lavorato</span><b>—</b></div>
            </div>

            <section className="d-tools">
              <div className="d-tools-title">
                <Users size={14} color={c.blue} />
                <strong>Strumenti della pratica</strong>
                <small>ALTRE AZIONI</small>
              </div>
              <p className="d-tools-note">Funzioni disponibili secondo ruolo, assegnazione e configurazione organizzativa.</p>

              <div className="d-toolsheet">
                <div className="d-tool-line">
                  <span className="d-tool-icon"><CalendarMark /></span>
                  <span className="d-tool-copy"><b>Ricorrenza</b><span>imposta o rimuovi</span></span>
                  <span className="d-tool-tag">Admin</span>
                  <RefreshCw size={11} color={c.quiet} />
                </div>
                <div className="d-tool-line">
                  <span className="d-tool-icon"><Copy size={14} /></span>
                  <span className="d-tool-copy"><b>Duplica pratica</b><span>crea una copia</span></span>
                  <span className="d-tool-tag">Admin</span>
                </div>
                <div className="d-tool-line">
                  <span className="d-tool-icon"><Users size={14} /></span>
                  <span className="d-tool-copy"><b>Assegnazione</b><span>collaboratore o gruppo · —</span></span>
                </div>
                <div className="d-tool-line">
                  <span className="d-tool-icon"><Paperclip size={14} /></span>
                  <span className="d-tool-copy"><b>Allegati in sospeso</b><span>— · sostituisci file / riprova</span></span>
                </div>
                <div className="d-tool-line">
                  <span className="d-tool-icon"><ListChecks size={14} /></span>
                  <span className="d-tool-copy"><b>Checklist</b><span>crea · modifica · riordina · rimuovi · spunta / riapri</span></span>
                </div>
                <div className="d-tool-line">
                  <span className="d-tool-icon"><FileClock size={14} /></span>
                  <span className="d-tool-copy"><b>Cronologia campi</b><span>modifiche principali del ticket</span></span>
                </div>
                <div className="d-tool-line">
                  <span className="d-tool-icon"><Timer size={14} /></span>
                  <span className="d-tool-copy"><b>Ore tracciate</b><span>totale — · fatturabile — · riconoscibile —</span></span>
                </div>
                <div className="d-tool-line">
                  <span className="d-tool-icon"><Clock3 size={14} /></span>
                  <span className="d-tool-copy"><b>Correzioni ore e impostazioni</b><span>visibili se consentite</span></span>
                  <span className="d-tool-tag">Admin</span>
                </div>
              </div>
              <div className="d-tools-footer"><ShieldCheck size={11} /> La cronologia admin e i dati ore dipendono da ruolo e impostazioni dell’organizzazione.</div>
            </section>
          </div>
        </article>
        <div className="d-prototype">ANTEPRIMA STATICA · CONTROLLI NON ATTIVI</div>
      </div>
    </main>
  );
}

function CalendarMark() {
  return <CalendarClock size={14} />;
}
