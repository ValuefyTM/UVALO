"use client";

// Angajare (Colaborări → Angajare): the pieces shared by the candidate's and the firm's screens on the web.
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { INTERVIEW_PLACES, interviewText, placeText, RELATIONS, todayRoJ } from "@/lib/jobs-shared";

export type Res = Record<string, unknown> & { error?: string };

/** POST /api/angajare: JSON, or a form when it carries a PDF (applying, the account's CV). */
export async function jcall(body: Record<string, unknown> | FormData): Promise<Res> {
  const form = body instanceof FormData;
  const r = await fetch("/api/angajare", { method: "POST", headers: form ? undefined : { "Content-Type": "application/json" }, body: form ? body : JSON.stringify(body) }).catch(() => null);
  const d = ((await r?.json().catch(() => ({}))) ?? {}) as Res;
  if (!r?.ok) return { error: d.error || "Nu am putut salva. Verifică conexiunea și încearcă din nou." };
  return d;
}
export async function jget<T>(q: string): Promise<T | { error: string }> {
  const r = await fetch(`/api/angajare${q}`, { cache: "no-store" }).catch(() => null);
  const d = ((await r?.json().catch(() => ({}))) ?? {}) as T & { error?: string };
  if (!r?.ok) return { error: d.error || "Nu am putut încărca. Verifică conexiunea." };
  return d;
}

/**
 * Where we are in Angajare, in the address (so the browser's Back works and a link opens the same screen):
 * ?view=jobs[&tab=mine|firm] the lists · &post= an ad · &app= my application · &firm=<ad> its applications · &cand= a candidate · &edit=<ad>|new the form.
 */
export function useNav() {
  const q = useSearchParams();
  const nav = useCallback((p: Record<string, string> | null, replace = false) => {
    const u = new URLSearchParams({ view: "jobs", ...(p ?? {}) });
    window.history[replace ? "replaceState" : "pushState"](null, "", `/colaborari?${u}`);
    if (!replace) window.scrollTo({ top: 0 });
  }, []);
  return { q, nav };
}

const TZ = "Europe/Bucharest";
export function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "chiar acum";
  if (m < 60) return `acum ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? "acum o oră" : `acum ${h} ore`;
  const d = Math.round(h / 24);
  return d === 1 ? "ieri" : `acum ${d} zile`;
}
export const Ago = ({ iso }: { iso: string }) => <span suppressHydrationWarning>{ago(iso)}</span>;
const roDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
export const hm = (iso: string) => new Date(iso).toLocaleTimeString("ro-RO", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
export const dm = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" });
const dayDiff = (day: string) => Math.round((Date.parse(`${day}T12:00:00Z`) - Date.parse(`${todayRoJ()}T12:00:00Z`)) / 864e5);
/** "azi" · "ieri" · "8 dec." */
export function dayText(iso: string) { const d = roDay(iso); const x = dayDiff(d); return x === 0 ? "azi" : x === -1 ? "ieri" : dm(d); }
/** A calendar day (YYYY-MM-DD, Romania): "azi" · "mâine" · "luni 8 dec." */
export function dayWord(day: string) {
  const x = dayDiff(day.slice(0, 10));
  if (x === 0) return "azi";
  if (x === 1) return "mâine";
  if (x === -1) return "ieri";
  return new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: x > 0 && x < 7 ? "long" : undefined, day: "numeric", month: "short", timeZone: "UTC" });
}
/** The interview as the lists show it: "Interviu mâine, 11:00" (interview_at is the local "YYYY-MM-DDTHH:MM"). */
export const interviewWhen = (at: string) => `${dayWord(at)}, ${at.slice(11, 16)}`;
/** "azi, 09:34" · "8 dec., 14:20" */
export const when = (iso: string) => `${dayText(iso)}, ${hm(iso)}`;
export const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const initials = (name: string) => (name.trim() ? name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("") : "?").toUpperCase();
/** "Publicat azi" · "acum 2 zile" */
export const published = (iso: string | null) => (!iso ? "" : dayDiff(roDay(iso)) === 0 ? "Publicat azi" : ago(iso));

export const Check = () => <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><path d="m5 12 5 5L20 7" /></svg>;
export const Bell = () => <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></svg>;
export const Star = ({ on }: { on: boolean }) => <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill={on ? "#E0AD4F" : "none"} stroke={on ? "#E0AD4F" : "#b5ae9f"} strokeWidth="2"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z" /></svg>;

/** The firm's logo (Firma mea), or its initials; a confidential ad shows a neutral mark. */
export function FirmLogo({ firm, size: px = 40 }: { firm: { id: string | null; name: string; logo: boolean }; size?: number }) {
  const style = { width: px, height: px, borderRadius: 10, fontSize: px < 34 ? 11 : 13 };
  // eslint-disable-next-line @next/next/no-img-element
  if (firm.id && firm.logo) return <img className="jbLogo img" src={`/api/org/logo/${firm.id}`} alt="" style={style} />;
  return <span className={`jbLogo${firm.id ? "" : " anon"}`} style={style} aria-hidden="true">{firm.id ? initials(firm.name.replace(/\b(S\.?R\.?L\.?|S\.?A\.?|PFA)\b/gi, "")) : "?"}</span>;
}

/** An ad as a card in the list (and the preview of the form). */
export type CardLike = {
  id: string; title: string; relation: string; schedule: string[]; city: string | null; county: string | null; field_counties: string[]; pay: string; anevar_kind?: string;
  firm: { id: string | null; name: string; corp: boolean; logo: boolean; confidential: boolean }; rows: { label: string; ok: boolean }[]; met: number; total: number;
  published_at: string | null; deadline: string | null; saved?: boolean;
};
const shortReq = (l: string) => l.replace(/ ANEVAR$/, "").replace(/^Experiență de cel puțin (\d+) ani$/, "Cel puțin $1 ani").replace(/^Experiență de peste 10 ani$/, "Peste 10 ani");
const Mark = ({ on }: { on: boolean }) => <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2"><path d="M6 3h12v18l-6-4-6 4z" /></svg>;

export function JobCardView({ p, onOpen, onSave, tag, tagTone = "", foot, cta = "Vezi postul" }: {
  p: CardLike; onOpen?: () => void; onSave?: () => void; tag?: string | null; tagTone?: string; foot?: ReactNode; cta?: string;
}) {
  const sched = p.schedule.filter((x) => x !== "fix").map((x) => (x === "flexibil" ? "Program flexibil" : "Rapoartele și de acasă"));
  return (
    <article className="cbCard2 jbCard">
      <div className="jbCardHead">
        <FirmLogo firm={p.firm} size={40} />
        <div className="cbWho">
          <b>{p.firm.name}</b>
          <small>{p.firm.confidential && !p.firm.id ? "confidențial · numele apare în conversație" : [p.firm.corp ? "membru corporativ ANEVAR" : null, !p.firm.corp ? p.city : null].filter(Boolean).join(" · ")}</small>
        </div>
        {tag && <span className={`jbCardTag ${tagTone}`}>{tag}</span>}
        {onSave && (
          <button type="button" className="jbSave" aria-pressed={!!p.saved} aria-label={p.saved ? "Scoate din salvate" : "Salvează anunțul"} title={p.saved ? "Salvat" : "Salvează"}
            onClick={(e) => { e.stopPropagation(); onSave(); }}><Mark on={!!p.saved} /></button>
        )}
      </div>
      <h3 className="jbCardTitle">{onOpen ? <button type="button" onClick={onOpen}>{p.title || "Titlul anunțului"}</button> : p.title || "Titlul anunțului"}</h3>
      <div className="jbCardFacts">
        <span className="jbTag">{RELATIONS[p.relation as keyof typeof RELATIONS] ?? p.relation}</span>
        {sched.map((x) => <span key={x} className="jbTag">{x}</span>)}
        <span className="jbPlace">{placeText(p)}</span>
      </div>
      <div className="jbCardReq">
        <b className="jbPay">{p.pay}</b>
        {p.anevar_kind === "fara" && <span className="jbReq">Fără legitimație cerută</span>}
        {p.rows.map((r) => <span key={r.label} className={`jbReq${r.ok ? " ok" : ""}`}>{shortReq(r.label)}{r.ok && <Check />}</span>)}
      </div>
      <div className="cbPFoot">
        <span className="cbMuted">{foot ?? [published(p.published_at) || "Publicat azi", p.deadline ? `aplică până pe ${dm(p.deadline)}` : null, p.total ? `${p.met} din ${p.total} cerințe` : null].filter(Boolean).join(" · ")}</span>
        {onOpen && <button type="button" className="btn btnGhost btnSm" onClick={onOpen}>{cta}</button>}
      </div>
    </article>
  );
}

export function PersonAv({ p, size: px = 36 }: { p: { id: string; init: string; avatar: boolean }; size?: number }) {
  const style = { width: px, height: px, borderRadius: 999, fontSize: px < 30 ? 10 : px > 40 ? 14 : 12 };
  // eslint-disable-next-line @next/next/no-img-element
  return p.avatar ? <img className="cbAv" src={`/api/avatar/${p.id}`} alt="" style={style} /> : <span className="cbAv" style={style} aria-hidden="true">{p.init}</span>;
}

/** Trimisă › Văzută › În discuție › Interviu › Răspuns (the current one gold). */
export function Steps({ steps, now }: { steps: string[]; now: number }) {
  return (
    <div className="cbSteps" aria-label="Pașii cererii">
      {steps.map((l, i) => (
        <span key={l} className="cbStepWrap">
          {i > 0 && <span className="cbStepSep" aria-hidden="true" />}
          <span className={`cbStepI${i < now ? " done" : i === now ? " now" : ""}`}><i aria-hidden="true" />{l}</span>
        </span>
      ))}
    </div>
  );
}

export function useEscape(fn: () => void) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") fn(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [fn]);
}

/** A window over the page (Escape and the backdrop close it). */
export function Modal({ title, sub, children, foot, onClose, wide = false }: { title: ReactNode; sub?: ReactNode; children: ReactNode; foot?: ReactNode; onClose: () => void; wide?: boolean }) {
  useEscape(onClose);
  return (
    <div className="cbModal" role="dialog" aria-modal="true" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`cbModalBox jbModal${wide ? " wide" : ""}`}>
        <div className="cbModalHead">
          <div className="cbWho"><b className="big">{title}</b>{sub && <small>{sub}</small>}</div>
          <button type="button" className="cbX" aria-label="Închide" onClick={onClose}>×</button>
        </div>
        <div className="cbModalBody">{children}</div>
        {foot && <div className="cbModalFoot">{foot}</div>}
      </div>
    </div>
  );
}

/** A row of options as chips: one value (radio) or several (checkbox). */
export function Pick<T extends string>({ options, value, onChange, label }: { options: [T, string][]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="cbChips" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} className="cbChip" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}
export function Multi({ options, value, onChange, label, max }: { options: [string, string][]; value: string[]; onChange: (v: string[]) => void; label: string; max?: number }) {
  return (
    <div className="cbChips" role="group" aria-label={label}>
      {options.map(([v, l]) => {
        const on = value.includes(v);
        return (
          <button key={v} type="button" className="cbChip" aria-pressed={on} disabled={!on && !!max && value.length >= max}
            onClick={() => onChange(on ? value.filter((x) => x !== v) : [...value, v])}>{on && <Check />}{l}</button>
        );
      })}
    </div>
  );
}

/* ---------- the conversation of an application ---------- */

export type JMsg = { id: number; side: string; body: string; kind: string | null; meta: Record<string, unknown> | null; at: string; name: string | null; user_id: string | null };
type SlotMeta = { date: string; time: string; dur?: number; place_kind?: string; place?: string | null; state?: string; by?: string };

/**
 * The messages between the firm and the candidate: the interview cards (Accept / Propun altă oră), the polite answer, the
 * invitation into the office and the system lines. `me` = the side reading it.
 */
export function Thread({ messages, me, canWrite, writeNote, onSend, onAccept, onCounter, sending }: {
  messages: JMsg[]; me: "firm" | "cand"; canWrite: boolean; writeNote?: ReactNode; onSend: (body: string) => Promise<boolean>; onAccept: (id: number) => void;
  onCounter: (m: SlotMeta) => void; sending?: boolean;
}) {
  const [text, setText] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = box.current; if (el) el.scrollTop = el.scrollHeight; }, [messages.length]);
  let lastDay = "";
  return (
    <div className="jbThread">
      <div className="cbMsgs jbMsgs" ref={box}>
        {messages.length === 0 && <p className="cbEmptySmall">{me === "firm" ? "Niciun mesaj încă. Primul mesaj deschide conversația: candidatul e anunțat și îți poate răspunde." : "Firma nu ți-a scris încă."}</p>}
        {messages.map((m) => {
          const day = new Date(m.at).toLocaleDateString("en-CA", { timeZone: TZ });
          const sep = day !== lastDay ? <div className="cbDay"><i />{dayText(m.at)}<i /></div> : null;
          lastDay = day;
          if (m.side === "sys") return <div key={m.id}>{sep}<div className="cbSys">{m.body} <small>· {hm(m.at)}</small></div></div>;
          const mine = m.side === me;
          const cls = mine ? "isMe" : "them";
          if (m.kind === "slot" && m.meta) {
            const meta = m.meta as SlotMeta;
            const open = meta.state === "open", mineSlot = (meta.by === "cand") === (me === "cand");
            return (
              <div key={m.id} className="jbMsgWrap">
                {sep}
                <div className={`cbB slotC ${cls}`}>
                  <div className="cbBHead">Interviu propus{mine ? "" : m.name ? ` · ${m.name}` : ""}</div>
                  <div className="cbBBody">
                    <b className={meta.state === "replaced" ? "old" : ""}>{interviewText(meta)}</b>
                    {m.body && m.body !== "Interviu propus" && <span>{m.body}</span>}
                    {meta.state === "accepted" && <small className="okT"><Check /> Acceptat</small>}
                    {meta.state === "replaced" && <small>Înlocuit de altă propunere</small>}
                    {open && mineSlot && <small>Așteaptă răspunsul {me === "firm" ? "candidatului" : "firmei"}</small>}
                    {open && !mineSlot && (
                      <div className="cbActs">
                        <button type="button" className="btn btnGold btnSm" onClick={() => onAccept(m.id)}>Accept</button>
                        <button type="button" className="btn btnGhost btnSm" onClick={() => onCounter(meta)}>Propun altă oră</button>
                      </div>
                    )}
                  </div>
                </div>
                <span className={`cbTm ${cls}`}>{hm(m.at)}</span>
              </div>
            );
          }
          return (
            <div key={m.id} className="jbMsgWrap">
              {sep}
              <div className={`cbB ${cls}${m.kind === "reject" ? " jbReject" : m.kind === "hire" ? " jbHireMsg" : ""}`}>
                {m.kind === "hire" && <span className="jbMsgTag">Invitație în birou</span>}
                {m.kind === "reject" && <span className="jbMsgTag">Răspuns la cerere</span>}
                {m.body}
              </div>
              <span className={`cbTm ${cls}`}>{m.name && ((me === "firm" && mine) || (me === "cand" && !mine)) ? `${m.name} · ` : ""}{hm(m.at)}</span>
            </div>
          );
        })}
      </div>
      {canWrite ? (
        <form className="cbSend" onSubmit={async (e) => { e.preventDefault(); const t = text.trim(); if (!t || sending) return; if (await onSend(t)) setText(""); }}>
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Scrie un mesaj…" aria-label="Mesaj" maxLength={3000} />
          <button type="submit" className="btn btnGold cbSendBtn" aria-label="Trimite" disabled={!text.trim() || sending}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M5 12h14M13 6l6 6-6 6" /></svg>
          </button>
        </form>
      ) : writeNote ? <div className="jbThreadNote">{writeNote}</div> : null}
    </div>
  );
}

/** "Invită la interviu" / "Propun altă oră": the day (the next two working days or another), the hour, the length, where. */
export function InterviewModal({ who, init, onClose, onSend }: { who: string; init?: SlotMeta | null; onClose: () => void; onSend: (m: SlotMeta & { note: string }) => Promise<string | null> }) {
  const days = (() => {
    const out: string[] = [];
    let d = new Date(`${todayRoJ()}T12:00:00Z`);
    while (out.length < 2) { d = new Date(d.getTime() + 864e5); const w = d.getUTCDay(); if (w !== 0 && w !== 6) out.push(d.toISOString().slice(0, 10)); }
    return out;
  })();
  const dayLabel = (d: string) => { const t = new Date(`${d}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }); return t.charAt(0).toUpperCase() + t.slice(1); };
  const [date, setDate] = useState(init?.date && init.date >= todayRoJ() ? init.date : days[0]);
  const [other, setOther] = useState(!!init?.date && !days.includes(init.date));
  const [time, setTime] = useState(init?.time ?? "11:00");
  const [dur, setDur] = useState(init?.dur ?? 45);
  const [kind, setKind] = useState(init?.place_kind ?? "birou");
  const [place, setPlace] = useState(init?.place ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const meta = { date, time, dur, place_kind: kind, place: place.trim() || null };
  return (
    <Modal title={init ? "Propun altă oră" : `Invită la interviu · ${who}`} onClose={onClose}
      foot={<>
        <span className="cbMuted">Acceptat → etapa „Interviu” și memento pe telefon cu o oră înainte, la amândoi.</span>
        <button type="button" className="btn btnGhost" onClick={onClose}>Renunță</button>
        <button type="button" className="btn btnGold" disabled={busy || !date || !time} onClick={async () => { setBusy(true); setError(""); const e = await onSend({ ...meta, note: note.trim() }); setBusy(false); if (e) setError(e); }}>
          {busy ? "Se trimite…" : init ? "Trimite propunerea" : "Trimite invitația"}
        </button>
      </>}>
      <div className="field"><span className="label">Ziua</span>
        <div className="cbChips">
          {days.map((d) => <button key={d} type="button" className="cbChip" aria-pressed={!other && date === d} onClick={() => { setOther(false); setDate(d); }}>{dayLabel(d)}</button>)}
          <button type="button" className="cbChip" aria-pressed={other} onClick={() => setOther(true)}>Altă zi</button>
          {other && <input className="input jbDate" type="date" min={todayRoJ()} value={date} onChange={(e) => setDate(e.target.value)} aria-label="Altă zi" />}
        </div>
      </div>
      <div className="cbGrid3">
        <label className="field"><span className="label">Ora</span><input className="input" type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="field"><span className="label">Durata</span>
          <select className="select" value={dur} onChange={(e) => setDur(Number(e.target.value))}>{[30, 45, 60, 90].map((n) => <option key={n} value={n}>{n} de minute</option>)}</select>
        </label>
      </div>
      <div className="field"><span className="label">Unde</span><Pick label="Unde" options={Object.entries(INTERVIEW_PLACES) as [string, string][]} value={kind} onChange={setKind} /></div>
      <label className="field"><span className="label">{kind === "birou" ? "Adresa" : kind === "online" ? "Linkul (opțional)" : "Detalii (opțional)"}</span>
        <input className="input" value={place} maxLength={160} onChange={(e) => setPlace(e.target.value)} placeholder={kind === "birou" ? "Str. …, nr. …" : kind === "online" ? "Google Meet, Teams, Zoom…" : "Te sun eu la ora stabilită"} />
      </label>
      <label className="field"><span className="label">Un rând (opțional)</span><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      <div className="jbPreviewMsg">
        <span className="cbLabel">AȘA APARE ÎN CONVERSAȚIE</span>
        <div className="cbB slotC isMe"><div className="cbBHead">Interviu propus</div><div className="cbBBody"><b>{interviewText(meta)}</b>{note.trim() && <span>{note.trim()}</span>}</div></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}
