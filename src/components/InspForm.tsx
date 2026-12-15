"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { InspLocMap } from "./InspLocMap";
import { UserAv } from "./UserAv";
import { ASSIGN_LABEL, CONTACT_ROLES, fold, propForPost, qCount, typesOf, type AssignKind, type Template } from "@/lib/insp-shared";
import { COUNTIES, KINDS, PROPS, type Kind } from "@/lib/collab-shared";
import { nr } from "@/lib/plural";

export type FormTpl = { id: string; name: string; owner: string; version: number; prop: string | null; enforced: boolean; tpl: Template };
export type FormInit = {
  id?: string; address: string; cad_nr: string; cf_nr: string; uat: string; county: string; lat: number | null; lng: number | null; prop_type: string;
  area_util: string; area_land: string; rooms: { n: string; a: string }[]; template_id: string; contact_name: string; contact_phone: string; contact_role: string;
  date: string; time: string; duration_min: number; assignee_kind: AssignKind; assignee_id: string; notes: string;
  /** on the colleagues' radar (phone app): yes / no / collab = only collaborators */
  radar: "yes" | "no" | "collab";
};

/** Inspecție nouă / editare: the property (with a CF read automatically), the template, contact and schedule, who does it. */
export type TeamPerson = { id: string; name: string; group: "membru" | "angajat" | "colaborator" | "coleg"; legit: string | null; av?: boolean;
  /** colegi asociați: this colleague takes my inspections directly (no request to accept) */
  auto?: boolean; busy: { id: string; at: string; min: number }[] };
const GROUPS: [TeamPerson["group"], string, string][] = [["membru", "Evaluatori din birou", ""], ["angajat", "Angajați asociați", "o primesc direct"],
  ["colaborator", "Colaboratori asociați", "primesc o solicitare pe care o acceptă"], ["coleg", "Colegii mei asociați", "fiecare a ales: direct sau ca solicitare"]];
/** The "office" choice's label depends on who is in the list: office people, associated colleagues, or both. */
export const officeLabel = (team: TeamPerson[]) => {
  const office = team.some((p) => p.group !== "coleg"), peers = team.some((p) => p.group === "coleg");
  return office && peers ? "Din birou sau un coleg asociat" : peers ? ASSIGN_LABEL.coleg : ASSIGN_LABEL.office;
};
const hm = (at: string) => at.slice(11, 16);
const addMin = (at: string, m: number) => { const [h, mi] = hm(at).split(":").map(Number); const t = h * 60 + mi + m; return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; };
const toMin = (x: string) => { const [h, m] = x.split(":").map(Number); return h * 60 + m; };

/** "Cine o face" → din birou: the office's people grouped (evaluators, angajați, colaboratori), with the availability on the chosen day. */
export function TeamPick({ team, value, onPick, date, time, dur, selfId }: { team: TeamPerson[]; value: string; onPick: (id: string) => void; date: string; time: string; dur: number; selfId?: string }) {
  const [q, setQ] = useState("");
  const shown = team.filter((p) => !q.trim() || fold(p.name).includes(fold(q.trim())));
  const day = (p: TeamPerson) => p.busy.filter((b) => b.id !== selfId && b.at.slice(0, 10) === date);
  const clash = (p: TeamPerson) => !!date && !!time && day(p).some((b) => toMin(hm(b.at)) < toMin(time) + dur && toMin(time) < toMin(hm(b.at)) + b.min);
  const next = (p: TeamPerson) => p.busy.find((b) => b.id !== selfId && b.at.slice(0, 16) >= new Date().toISOString().slice(0, 16));
  return (
    <div className="tpBox">
      {team.length > 6 && <input className="input tpSearch" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Caută după nume…" aria-label="Caută în birou" />}
      {GROUPS.map(([g, label, hint]) => {
        const list = shown.filter((p) => p.group === g);
        if (!list.length) return null;
        return (
          <div key={g} className={`tpGroup tp-${g}`} role="radiogroup" aria-label={label}>
            <h4><i aria-hidden="true" />{label} <span>{list.length}</span>{hint && <small>{hint}</small>}</h4>
            {list.map((p) => {
              const d = day(p), bad = clash(p), nx = next(p);
              return (
                <button key={p.id} type="button" role="radio" aria-checked={value === p.id} className={`tpRow${value === p.id ? " on" : ""}`} onClick={() => onPick(p.id)}>
                  <i className="tpRadio" aria-hidden="true" /><UserAv id={p.id} name={p.name} has={p.av} size={32} />
                  <span className="tpName"><b>{p.name}</b><small>{[p.legit ? `leg. ANEVAR ${p.legit}` : "", p.group === "coleg" ? (p.auto ? "o primește direct" : "primește o solicitare") : ""].filter(Boolean).join(" · ")}</small></span>
                  <span className={`tpAvail${bad ? " bad" : date && !d.length ? " free" : ""}`}>
                    {date
                      ? bad ? `ocupat atunci · ${d.map((b) => `${hm(b.at)}–${addMin(b.at, b.min)}`).join(", ")}`
                        : d.length ? `${d.length === 1 ? "o inspecție" : nr(d.length, "inspecție", "inspecții")} în ziua aleasă · ${d.map((b) => `${hm(b.at)}–${addMin(b.at, b.min)}`).join(", ")}` : "liber în ziua aleasă"
                      : nx ? `următoarea: ${nx.at.slice(8, 10)}.${nx.at.slice(5, 7)}, ${hm(nx.at)}` : "nicio inspecție programată"}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
      {!shown.length && <p className="hint" style={{ margin: 0 }}>Nimeni cu acest nume.</p>}
    </div>
  );
}

type Located = { nr: string; uat: string; county: string; lat: number; lng: number; address: string; link: string | null };

/** The Colaborări post published together with the inspection ("Un coleg din Colaborări"). */
type CollabPost = { on: boolean; kind: Kind; note: string; city: string; county: string; prop: string; due: string; budget: string; tbd: boolean };

export function InspForm({ init, tpls, team, canRead, ops, lookup, collab = null, hasPost = false }: {
  init: FormInit; tpls: FormTpl[]; team: TeamPerson[]; canRead: boolean; ops?: boolean; lookup?: boolean;
  /** the person has Colaborări: the post can be published from here (county = the person's, for the prefill) */
  collab?: { city: string; county: string } | null;
  /** editing: the inspection already has a post in Colaborări */
  hasPost?: boolean;
}) {
  const [v, setV] = useState(init);
  const [cp, setCp] = useState<CollabPost>({ on: !init.id, kind: "inspectie", note: "", city: "", county: "", prop: "", due: "", budget: "", tbd: true });
  // the post's fields follow the property until the person types in them
  const cpCity = cp.city || v.uat, cpCounty = cp.county || v.county || collab?.county || "", cpProp = cp.prop || propForPost(v.prop_type);
  const postNow = v.assignee_kind === "collab" && !!collab && !hasPost && cp.on;
  // the parcel from the locator plans (by the cadastral number): the small map in the side column, the address / position prefilled
  const [loc, setLoc] = useState<Located | null>(null);
  const [locMsg, setLocMsg] = useState("");
  const [locBusy, setLocBusy] = useState(false);
  const locFor = useRef("");
  const locate = useCallback(async (nr: string, uat: string, fill: boolean) => {
    const key = `${nr}|${uat}`;
    if (!nr.trim() || locFor.current === key) return;
    locFor.current = key; setLocBusy(true); setLocMsg("");
    try {
      const r = await fetch(`/api/inspectii/locate?nr=${encodeURIComponent(nr)}${uat ? `&uat=${encodeURIComponent(uat)}` : ""}`);
      const j = (await r.json().catch(() => ({}))) as Partial<Located> & { found?: boolean; error?: string; candidates?: string[] };
      if (!r.ok || !j.found) { setLoc(null); setLocMsg(j.error || "Numărul nu apare în planurile din localizator."); return; }
      const l = j as Located;
      setLoc(l);
      setV((o) => ({ ...o, uat: o.uat || l.uat, county: o.county || l.county, lat: fill || o.lat == null ? l.lat : o.lat, lng: fill || o.lng == null ? l.lng : o.lng,
        address: fill || !o.address.trim() ? l.address : o.address }));
    } catch { setLocMsg("Nu am putut căuta numărul (conexiune)."); }
    finally { setLocBusy(false); }
  }, []);
  useEffect(() => { if (lookup && init.cad_nr) void locate(init.cad_nr, init.uat, true); }, [lookup, init.cad_nr, init.uat, locate]);
  const [later, setLater] = useState(!init.date);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [msg, setMsg] = useState("");
  const [read, setRead] = useState<string[]>([]);
  const [files, setFiles] = useState<{ f: File; kind: "cf" | "releveu" | "doc" }[]>([]);
  const set = <K extends keyof FormInit>(k: K, x: FormInit[K]) => setV((o) => ({ ...o, [k]: x }));

  async function readDoc(f: File) {
    if (!/^(application\/pdf|image\/(jpeg|png|webp))$/.test(f.type)) { setMsg("Documentul trebuie să fie PDF sau imagine."); return; }
    setReading(true); setMsg("");
    try {
      const fd = new FormData(); fd.append("file", f);
      const r = await fetch("/api/amplasament/plan", { method: "POST", body: fd });
      const j = (await r.json().catch(() => ({}))) as any;
      if (!r.ok) throw new Error(j.error || "Documentul nu a putut fi citit.");
      const area = j.suprafata_masurata_mp ?? j.suprafata_din_acte_mp;
      const isCF = /funciar|extras de carte/i.test(j.tip_document || "");
      setV((o) => ({
        ...o,
        address: j.adresa || o.address || [j.uat, j.judet && `jud. ${j.judet}`].filter(Boolean).join(", "),
        cad_nr: j.nr_cadastral || o.cad_nr, cf_nr: j.nr_carte_funciara || o.cf_nr, uat: j.uat || o.uat, county: j.judet || o.county,
        area_land: area ? String(area).replace(".", ",") : o.area_land, lat: j._place?.lat ?? o.lat, lng: j._place?.lng ?? o.lng,
      }));
      setFiles((x) => [...x, { f, kind: isCF ? "cf" : "doc" }]);
      setRead((x) => [...new Set([...x, isCF ? `Extras CF${j.nr_cadastral ? ` ${j.nr_cadastral}` : ""}` : `Plan${j.nr_cadastral ? ` ${j.nr_cadastral}` : ""}`])]);
    } catch (e) { setMsg((e as Error).message); } finally { setReading(false); }
  }

  async function save() {
    if (postNow) {
      if (cp.note.trim().length < 10) { setMsg("Descrie lucrarea pentru anunțul din Colaborări (cel puțin câteva cuvinte) sau debifează publicarea."); return; }
      if (!cpCity.trim() || !cpCounty) { setMsg("Anunțul din Colaborări are nevoie de localitate și județ, ca să ajungă la colegii din zonă."); return; }
    }
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/inspectii", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        action: "save", ...v, rooms: v.rooms.filter((x) => x.n.trim()), scheduled_at: later || !v.date ? "" : `${v.date}T${v.time || "10:00"}`, from_doc: read.length > 0,
        // "Un coleg din Colaborări": the post goes out with the inspection (no exact address, no contact in it)
        collab_post: postNow ? { kind: cp.kind, note: cp.note.trim(), title: "", city: cpCity.trim(), county: cpCounty, prop: cpProp, spec: "EPI", due: cp.due || null, budget: cp.tbd ? null : cp.budget } : undefined,
      }) });
      const j = (await r.json().catch(() => ({}))) as any;
      if (!r.ok) throw new Error(j.error || "Nu am putut salva.");
      // the documents read (and the floor plan) go to the inspection's private storage
      for (const x of files) {
        const fd = new FormData(); fd.append("id", j.id); fd.append("kind", x.kind); fd.append("file", x.f); fd.append("name", x.f.name);
        await fetch("/api/inspectii/files", { method: "POST", body: fd }).catch(() => null);
      }
      // with a post (or an error publishing it) the inspection page shows the Colaborări card
      location.href = files.length || postNow ? `/inspectii/${j.id}${j.post?.error ? `?anunt=${encodeURIComponent(String(j.post.error))}` : ""}` : "/inspectii";
    } catch (e) { setMsg((e as Error).message); setBusy(false); }
  }
  async function remove() {
    if (!v.id || !confirm("Ștergi inspecția?")) return;
    await fetch("/api/inspectii", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", id: v.id }) });
    location.href = "/inspectii";
  }

  const tpl = tpls.find((t) => t.id === v.template_id);
  // only the property types that have a sheet; the sheets shown are those of the chosen type (plus the ones for any property)
  const types = typesOf([...tpls.map((t) => t.prop), v.prop_type]);
  const forType = (ty: string) => (ty ? tpls.filter((t) => t.prop === ty || !t.prop) : tpls);
  const shownTpls = forType(v.prop_type);
  const pickType = (ty: string) => setV((o) => {
    const list = forType(ty);
    return { ...o, prop_type: ty, template_id: list.some((t) => t.id === o.template_id) ? o.template_id : list[0]?.id ?? "" };
  });
  return (
    <div className="inForm">
      <div className="inFormMain">
        <section className="card">
          <h2><span className="inStep">1</span>Bunul</h2>
          {canRead && (
            <label className={`inDrop${reading ? " busy" : ""}`}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void readDoc(f); }}>
              <input type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) void readDoc(f); e.target.value = ""; }} />
              <span><b>{reading ? "Citesc documentul…" : "Încarcă extrasul CF sau planul de amplasament"}</b><small>{reading ? "durează de obicei 20–60 de secunde" : "Le citim automat: adresa, nr. cadastral, CF, suprafața, poziția"}</small></span>
              {read.map((x) => <em key={x}>✓ {x}</em>)}
            </label>
          )}
          <div className="grid2">
            <label className="field span2">Adresa<input className="input" value={v.address} onChange={(e) => set("address", e.target.value)} placeholder="Str. Florilor nr. 7, Giroc, jud. Timiș" /></label>
            <label className="field"><span>Nr. cadastral <small className="hint" style={{ fontWeight: 500 }}>(util pentru localizatorul cadastral)</small></span><input className="input" value={v.cad_nr} onChange={(e) => set("cad_nr", e.target.value)} onBlur={() => void locate(v.cad_nr, v.uat, false)} /></label>
            <label className="field">Carte funciară<input className="input" value={v.cf_nr} onChange={(e) => set("cf_nr", e.target.value)} /></label>
            <label className="field">Tipul imobilului<select className="select" value={v.prop_type} onChange={(e) => pickType(e.target.value)}>
              <option value="">Alege…</option>{types.map((p) => <option key={p}>{p}</option>)}</select></label>
            <label className="field">Suprafață utilă (acte, mp)<input className="input" inputMode="decimal" value={v.area_util} onChange={(e) => set("area_util", e.target.value)} /></label>
            <label className="field">Teren (acte, mp)<input className="input" inputMode="decimal" value={v.area_land} onChange={(e) => set("area_land", e.target.value)} /></label>
          </div>
          <label className="inRlv">
            <input type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; if (f) { setFiles((x) => [...x.filter((y) => y.kind !== "releveu"), { f, kind: "releveu" }]); } e.target.value = ""; }} />
            <span className="btn btnGhost btnSm">{files.some((x) => x.kind === "releveu") ? "✓ Releveu atașat · schimbă" : "Atașează releveul"}</span>
            {files.some((x) => x.kind === "releveu") && <small className="inFileName" title={files.find((x) => x.kind === "releveu")!.f.name}>{files.find((x) => x.kind === "releveu")!.f.name}</small>}
            <small>se păstrează la inspecție; încăperile le scrii mai jos</small>
          </label>
          <div className="inRooms">
            <span className="field">Încăperi (din releveu) <small>apar gata în fișă, pe telefon</small></span>
            {v.rooms.map((r, i) => (
              <div key={i} className="inRoom">
                <input className="input" value={r.n} placeholder="ex. Living" aria-label="Încăperea" onChange={(e) => set("rooms", v.rooms.map((x, j) => (j === i ? { ...x, n: e.target.value } : x)))} />
                <input className="input" value={r.a} placeholder="mp" inputMode="decimal" aria-label="Suprafața" onChange={(e) => set("rooms", v.rooms.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
                <button type="button" className="btn btnGhost btnSm" aria-label="Scoate încăperea" onClick={() => set("rooms", v.rooms.filter((_, j) => j !== i))}>×</button>
              </div>
            ))}
            <button type="button" className="btn btnGhost btnSm" onClick={() => set("rooms", [...v.rooms, { n: "", a: "" }])}>+ Încăpere</button>
          </div>
        </section>

        <section className="card">
          <h2><span className="inStep">2</span>Fișa de inspecție</h2>
          {!v.prop_type && <p className="hint" style={{ margin: "0 0 8px" }}>Alege tipul imobilului (la pasul 1) ca să vezi doar fișele lui.</p>}
          <div className="inTpls">
            {shownTpls.map((t) => (
              <button key={t.id} type="button" aria-pressed={v.template_id === t.id} onClick={() => set("template_id", t.id)}>
                <b>{t.name}</b><small>{t.prop ?? "orice imobil"} · {t.owner}{t.enforced ? " · impusă de birou" : ""} · {qCount(t.tpl)} întrebări{t.version ? ` · v${t.version}` : ""}</small>
              </button>
            ))}
          </div>
          <p className="hint">Fișele se editează în <a className="rowLink" href="/inspectii/fise">Fișe de inspecție</a>. Inspecția păstrează versiunea fișei aleasă acum.</p>
        </section>

        <section className="card">
          <h2><span className="inStep">3</span>Contact și programare</h2>
          <div className="grid2">
            <label className="field">Persoana de contact<input className="input" value={v.contact_name} onChange={(e) => set("contact_name", e.target.value)} /></label>
            <label className="field">Telefon<input className="input" inputMode="tel" value={v.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} /></label>
            <label className="field">Calitatea<select className="select" value={v.contact_role} onChange={(e) => set("contact_role", e.target.value)}>
              <option value="">—</option>{CONTACT_ROLES.map((p) => <option key={p}>{p}</option>)}</select></label>
            <label className="field inLater"><span><input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} /> De programat mai târziu</span></label>
            {!later && <>
              <label className="field">Data<input className="input" type="date" value={v.date} onChange={(e) => set("date", e.target.value)} /></label>
              <label className="field">Ora<input className="input" type="time" step={900} value={v.time} onChange={(e) => set("time", e.target.value)} /></label>
              <label className="field">Durata estimată<select className="select" value={v.duration_min} onChange={(e) => set("duration_min", +e.target.value)}>
                {[30, 45, 60, 90, 120, 180].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} ${m === 60 ? "oră" : "ore"}`.replace(".5", ",5")}</option>)}</select></label>
            </>}
          </div>
        </section>

        <section className="card">
          <h2><span className="inStep">4</span>Cine face inspecția</h2>
          <div className="inWhoPick" role="radiogroup" aria-label="Cine face inspecția">
            {/* "coleg" (an associated colleague) is picked in the same list as the office's people */}
            {(Object.keys(ASSIGN_LABEL) as AssignKind[]).filter((k) => k !== "coleg" && !(ops && k === "me")).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={v.assignee_kind === k} disabled={k === "office" && !team.length} onClick={() => set("assignee_kind", k)}>{k === "office" ? officeLabel(team) : ASSIGN_LABEL[k]}</button>
            ))}
          </div>
          {ops && <p className="hint" style={{ margin: 0 }}>Ai rol operațional: pregătești inspecția pentru firmă, iar un evaluator din birou o face.</p>}
          {v.assignee_kind === "office" && team.length > 0 && (
            <TeamPick team={team} value={v.assignee_id} onPick={(id) => set("assignee_id", id)} date={later ? "" : v.date} time={v.time} dur={v.duration_min} selfId={v.id} />
          )}
          {v.assignee_kind === "collab" && (hasPost ? (
            <p className="note">Inspecția are deja un anunț în Colaborări. Când alegi un coleg acolo („Alege pentru lucrare”), inspecția îi ajunge pe telefon. <a className="rowLink" href="/colaborari?view=mine">Vezi anunțul →</a></p>
          ) : !collab ? (
            <p className="note">Inspecția așteaptă un coleg din Colaborări. Publică un anunț cu bunul; colegul ales o primește pe telefon, iar fișa, pozele și actele vin înapoi la tine. <a className="rowLink" href="/colaborari?compose=1">Pregătește anunțul →</a></p>
          ) : (
            <div className={`inCollabPost${cp.on ? " on" : ""}`}>
              <label className="check"><input type="checkbox" checked={cp.on} onChange={(e) => setCp({ ...cp, on: e.target.checked })} />
                <span><b>Publică anunțul în Colaborări odată cu salvarea</b><small>Colegii din zonă primesc notificare. Când alegi unul („Alege pentru lucrare”), inspecția îi ajunge pe telefon, cu adresa și contactul de aici.</small></span></label>
              {cp.on ? <>
                <div className="inWhoPick" role="radiogroup" aria-label="Tipul anunțului">
                  {(Object.keys(KINDS) as Kind[]).map((k) => <button key={k} type="button" role="radio" aria-checked={cp.kind === k} onClick={() => setCp({ ...cp, kind: k })}>{KINDS[k]}</button>)}
                </div>
                <label className="field">Descrierea lucrării <small className="hint" style={{ fontWeight: 500 }}>(fără adresa exactă și fără datele de contact — le vede doar colegul ales)</small>
                  <textarea className="input" rows={3} maxLength={2000} value={cp.note} onChange={(e) => setCp({ ...cp, note: e.target.value })}
                    placeholder={`ex. ${v.prop_type || "Imobil"} în ${cpCity || "localitate"}: inspecție cu fotografii și releveu, în cursul săptămânii; accesul se face cu proprietarul.`} />
                </label>
                <div className="grid2">
                  <label className="field">Localitate<input className="input" value={cpCity} maxLength={80} onChange={(e) => setCp({ ...cp, city: e.target.value })} placeholder="ex. Lugoj" /></label>
                  <label className="field">Județ<select className="select" value={cpCounty} onChange={(e) => setCp({ ...cp, county: e.target.value })}><option value="">Alege…</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
                  <label className="field">Tip proprietate (în anunț)<select className="select" value={cpProp} onChange={(e) => setCp({ ...cp, prop: e.target.value })}><option value="">—</option>{PROPS.map((c) => <option key={c}>{c}</option>)}</select></label>
                  <label className="field">Termen<input className="input" type="date" value={cp.due} onChange={(e) => setCp({ ...cp, due: e.target.value })} /></label>
                  <div className="field">Onorariu
                    {!cp.tbd && <input className="input" inputMode="numeric" aria-label="Buget în lei" value={cp.budget} onChange={(e) => setCp({ ...cp, budget: e.target.value.replace(/\D/g, "").slice(0, 7) })} placeholder="Buget, ex. 300 (lei)" />}
                    <label className="check"><input type="checkbox" checked={cp.tbd} onChange={(e) => setCp({ ...cp, tbd: e.target.checked })} />De stabilit</label>
                  </div>
                </div>
              </> : <p className="hint" style={{ margin: 0 }}>Anunțul se poate publica și mai târziu, din pagina inspecției.</p>}
            </div>
          ))}
          {!team.length && <p className="hint">„Cineva din birou” apare când biroul are evaluatori (Firma mea → Utilizatori); un <a className="rowLink" href="/inspectii/colegi">coleg asociat</a> apare după ce v-ați asociat (Inspecții → Setări → Colegi asociați).</p>}
          <div className="field inRadarPick">
            <span>Vizibil în radar</span>
            <div className="inWhoPick" role="radiogroup" aria-label="Vizibil în radarul colegilor">
              {([["no", "Nu"], ["yes", "Da"], ["collab", "Doar colaboratori"]] as const).map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={v.radar === k} onClick={() => set("radar", k)}>{l}</button>
              ))}
            </div>
            <p className="hint" style={{ margin: 0 }}>{v.radar === "no" ? "Colegii nu văd inspecția pe radarul din aplicația de telefon." : v.radar === "collab" ? "Doar colaboratorii văd pe radar ora și zona inspecției, nu adresa." : "Colegii din jur văd pe radarul din aplicație ora și zona inspecției, nu adresa."}</p>
          </div>
        </section>
      </div>

      <aside className="inFormSide">
        {(loc || locBusy || locMsg) && (
          <section className="card inFormMap">
            {loc ? <>
              <InspLocMap lat={loc.lat} lng={loc.lng} acc={null} addr={null} label={`nr. cad. ${loc.nr}`} />
              <small>Nr. cad. <b>{loc.nr}</b> · {loc.uat}, jud. {loc.county} · din planul cadastral{loc.link && <> · <a className="rowLink" href={loc.link} target="_blank" rel="noopener">Vezi în localizator ↗</a></>}</small>
            </> : <small className="hint">{locBusy ? "Caut numărul cadastral în planurile din localizator…" : locMsg}</small>}
          </section>
        )}
        <section className="card inSum">
          <b>{v.address || "Bunul"}</b>
          <small>{[v.prop_type, v.cad_nr && `nr. cad. ${v.cad_nr}`, v.lat != null ? "poziție găsită" : null].filter(Boolean).join(" · ") || "Completează datele bunului"}</small>
          <small>{tpl ? tpl.name : "Fișa nu e aleasă"}</small>
          <small>{later || !v.date ? "De programat" : `${v.date.split("-").reverse().join(".")}, ${v.time || "10:00"}`} · {v.assignee_kind === "office" && team.find((p) => p.id === v.assignee_id)?.name || ASSIGN_LABEL[v.assignee_kind]}{postNow ? " · anunț la salvare" : ""}</small>
        </section>
        {msg && <p className="note" role="alert">{msg}</p>}
        <button type="button" className="btn btnGold" disabled={busy} onClick={save}>{v.id ? "Salvează modificările" : "Salvează și trimite pe telefon"}</button>
        <a className="btn btnGhost" href="/inspectii">Renunță</a>
        {v.id && <button type="button" className="btn btnDanger" onClick={remove}>Șterge inspecția</button>}
        <p className="hint">Inspecția apare în aplicația de pe telefonul celui care o face, cu fișa, încăperile și persoana de contact.</p>
      </aside>
    </div>
  );
}
