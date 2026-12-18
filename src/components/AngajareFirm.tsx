"use client";

// Colaborări → Angajare, the firm's side (web): "Anunțurile firmei", the form of an ad in 5 steps with the preview and the
// draft that saves itself, the applications of an ad on stages (bulk move / polite answer), the candidate's profile with the
// team's notes and stars, the interview card, the answer and the invitation into the office.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Candidate, FirmPost, Inbox, JobsState } from "@/lib/jobs";
import {
  ANEVAR_KINDS, AVAIL, BENEFITS, CAR, CV_MODES, firmLabel, HIRE_KINDS, JOB_ROLES, JOB_SPECS, matchOf, MAX_QUESTIONS, PAY_KINDS, payText, POST_STATUS, REJECT, rejectText,
  RELATIONS, SCHEDULES, STAGE_ONE, STAGES, stageTab, todayRoJ, WORK_TYPES, YEARS_MIN, type HireKind, type Question, type RejectKind,
} from "@/lib/jobs-shared";
import { COUNTIES } from "@/lib/collab-shared";
import { nr } from "@/lib/plural";
import {
  ago, Check, dm, FirmLogo, interviewWhen, InterviewModal, jcall, jget, JobCardView, Modal, Multi, PersonAv, Pick, size, Star, Thread, useNav, when, type CardLike, type JMsg,
} from "./AngajareBits";

type Flash = (m: ReactNode) => void;
type Props = { s: JobsState; reload: () => Promise<void>; flash: Flash };
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const OPEN = ["nou", "discutie", "interviu", "oferta"];

/* ---------- "Anunțurile firmei" ---------- */

export function FirmHome({ s }: { s: JobsState }) {
  const { nav } = useNav();
  const acc = s.access;
  if (!acc.ok) return <FirmLocked s={s} />;
  const f = s.firm;
  const posts = f?.posts ?? [];
  const org = f?.org ?? (acc.org ? { id: acc.org.id, name: acc.org.name, corp: false, logo: false, city: null, about: null } : null);
  return (
    <div className="cbFeedGrid">
      <div className="jbList">
        <div className="jbFirmBar">
          {org && <FirmLogo firm={{ id: org.id, name: org.name, logo: org.logo }} size={44} />}
          <div className="cbWho"><b className="big">{org?.name}</b><small>{org?.corp ? "membru corporativ ANEVAR · " : ""}anunțurile de angajare ale firmei</small></div>
          <button type="button" className="btn btnGold" onClick={() => nav({ edit: "new" })}>+ Post nou</button>
        </div>
        {!posts.length && (
          <div className="cbEmpty">
            <b>Niciun anunț de angajare încă</b>
            <span className="cbMuted">Descrii postul în 5 pași, cu previzualizarea alături. Evaluatorii cu alertele potrivite îl primesc pe loc, iar cererile vin aici, cu potrivirea calculată din Tablou, din profil și din răspunsuri.</span>
            <button type="button" className="btn btnGold btnSm" onClick={() => nav({ edit: "new" })}>+ Post nou</button>
          </div>
        )}
        {posts.map((p) => <FirmPostRow key={p.id} p={p} />)}
      </div>
      <aside className="cbSide">
        <div className="cbSideCard dark">
          <span className="cbEyebrow">GRATUIT ACUM</span>
          <h2>Anunțurile de angajare nu costă nimic în perioada de lansare</h2>
          <p>{acc.limit ? `Anunțuri active: ${acc.active} din ${acc.limit}.` : `Anunțuri active acum: ${acc.active}.`} Vă anunțăm din timp înainte să intre în abonamentul pentru birouri.</p>
        </div>
        <div className="cbSideCard">
          <h2>Cum lucrezi cu cererile</h2>
          <ol className="jbHow">
            <li><b>Noi</b> · deschiderea unei cereri o marchează „Văzută” pentru candidat.</li>
            <li><b>În discuție</b> · primul mesaj deschide conversația; atunci vezi și telefonul.</li>
            <li><b>Interviu</b> · propui o oră, candidatul acceptă; amândoi primiți un memento.</li>
            <li><b>Răspuns</b> · invitație în birou sau un răspuns politicos. „Postul e ocupat” le răspunde automat celorlalți.</li>
          </ol>
        </div>
      </aside>
    </div>
  );
}

function FirmLocked({ s }: { s: JobsState }) {
  const acc = s.access;
  return (
    <div className="cbEmpty jbLocked">
      {acc.kind === "plan" ? <>
        <b>Anunțurile de angajare sunt în abonamentul pentru birouri</b>
        <span className="cbMuted">Scrie-ne la office@uvalo.ro ca să-l activezi pentru {acc.org?.name ?? "firma ta"}.</span>
      </> : <>
        <b>Anunțurile de angajare le publică birourile de evaluare</b>
        <span className="cbMuted">{acc.officeAllowed ? "Activează funcția de birou din Contul meu: denumirea, logo-ul și descrierea firmei apar pe anunțuri." : "Funcția de birou e în testare. O poți cere din Contul meu și te anunțăm când e disponibilă pentru contul tău."}</span>
        <a className="btn btnGold btnSm" href="/cont">Contul meu</a>
      </>}
    </div>
  );
}

function FirmPostRow({ p }: { p: FirmPost }) {
  const { nav } = useNav();
  const draft = p.status === "ciorna";
  const open = p.status === "activ" || p.status === "pauza";
  const c = (k: string) => p.counts[k] ?? 0;
  const hired = c("angajat");
  const chips: [string, number][] = [["Noi", c("nou")], ["În discuție", c("discutie")], ["Interviu", c("interviu")], ["Ofertă", c("oferta")], ["Angajați", hired]];
  return (
    <article className={`cbCard2 jbFirmPost${draft ? " draft" : ""}`}>
      <div className="jbFirmPostHead">
        <div className="cbWho">
          <b>{p.title || "Anunț fără titlu"}</b>
          <small>{[JOB_ROLES[p.role as keyof typeof JOB_ROLES], RELATIONS[p.relation as keyof typeof RELATIONS], p.city || p.county].filter(Boolean).join(" · ")}</small>
        </div>
        <span className="jbBadges">
          {p.fresh > 0 && <span className="cbBadge gold">{p.fresh} {p.fresh === 1 ? "nouă" : "noi"}</span>}
          {p.unread > 0 && <span className="cbBadge">{nr(p.unread, "mesaj", "mesaje")}</span>}
          <span className={`cbSt${p.status === "activ" ? " ok" : draft || p.status === "pauza" ? "" : " muted"}`}>{POST_STATUS[p.status] ?? p.status}</span>
        </span>
      </div>
      {!draft && (
        <div className="jbCounts">
          {chips.map(([l, n]) => <span key={l} className={n ? "on" : ""}><b>{n}</b>{l}</span>)}
        </div>
      )}
      {p.expire_asked_at && open && <div className="cbAsk gold"><span><b>Termenul a trecut.</b> Prelungești, e ocupat sau îl închizi? Fără răspuns, anunțul se închide singur pe {dm(addDays(p.expire_asked_at.slice(0, 10), 7))}.</span></div>}
      <div className="cbPFoot">
        <span className="cbMuted">
          {draft ? `Ciornă · ultima modificare ${ago(p.updated_at)}`
            : open ? [p.published_at ? `Publicat pe ${dm(p.published_at)}` : null, p.deadline ? `aplică până pe ${dm(p.deadline)}` : null, `văzut de ${nr(p.views, "evaluator", "evaluatori")}`, nr(p.total, "cerere", "cereri")].filter(Boolean).join(" · ")
            : `${POST_STATUS[p.status]} pe ${dm(p.closed_at ?? p.updated_at)} · ${nr(p.total, "cerere", "cereri")}${hired ? ` · ${nr(hired, "angajat", "angajați")}` : ""}`}
        </span>
        <span className="cbActs">
          {draft ? <button type="button" className="btn btnGold btnSm" onClick={() => nav({ edit: p.id })}>Continuă ciorna</button>
            : <button type="button" className={`btn btnSm ${open ? "btnGold" : "btnGhost"}`} onClick={() => nav({ firm: p.id })}>Vezi cererile</button>}
        </span>
      </div>
    </article>
  );
}

/* ---------- the form: 5 steps, the preview, the draft that saves itself ---------- */

type Form = {
  title: string; role: string; relation: string; seats: string; county: string; city: string; field_counties: string[]; schedule: string[];
  specs_req: string[]; specs_plus: string[]; anevar_kind: string; years_min: number; work_types: string[]; volume: string; car: string[]; other_req: string;
  pay_kind: string; pay_min: string; pay_max: string; pay_net: boolean; pay_show: boolean; benefits: string[]; start_kind: string; start_on: string;
  about: string; description: string; questions: Question[]; cv: string; deadline: string; receivers: string[]; digest: string; confidential: boolean;
};
const anevarFor = (role: string) => (role === "inspector" || role === "asistent" ? "fara" : role === "stagiar" ? "stagiar" : "titular");

function initForm(p: FirmPost | undefined, s: JobsState): Form {
  if (p) return {
    title: p.title, role: p.role, relation: p.relation, seats: String(p.seats), county: p.county ?? "", city: p.city ?? "", field_counties: p.field_counties, schedule: p.schedule,
    specs_req: p.specs_req, specs_plus: p.specs_plus, anevar_kind: p.anevar_kind, years_min: p.years_min, work_types: p.work_types, volume: p.volume ?? "", car: p.car,
    other_req: p.other_req ?? "", pay_kind: p.pay_kind, pay_min: p.pay_min == null ? "" : String(p.pay_min), pay_max: p.pay_max == null ? "" : String(p.pay_max),
    pay_net: !!p.pay_net, pay_show: !!p.pay_show, benefits: p.benefits, start_kind: p.start_kind, start_on: p.start_on ?? "", about: p.about ?? "", description: p.description ?? "",
    questions: p.questions, cv: p.cv, deadline: p.deadline ?? "", receivers: p.receivers, digest: p.digest, confidential: !!p.confidential,
  };
  const county = s.me.county && COUNTIES.includes(s.me.county) ? s.me.county : "";
  return {
    title: "", role: "evaluator", relation: "full", seats: "1", county, city: s.firm?.org?.city ?? "", field_counties: county ? [county] : [], schedule: [],
    specs_req: [], specs_plus: [], anevar_kind: "titular", years_min: 0, work_types: [], volume: "", car: [], other_req: "", pay_kind: "lunar", pay_min: "", pay_max: "",
    pay_net: true, pay_show: true, benefits: [], start_kind: "asap", start_on: "", about: s.firm?.org?.about ?? "", description: "", questions: [], cv: "optional",
    deadline: "", receivers: s.firm?.admins.some((a) => a.id === s.me.id) ? [s.me.id] : [], digest: "each", confidential: false,
  };
}
const STEPS = ["Postul", "Cerințe", "Oferta", "Candidatura", "Publicare"];
const num = (v: string) => { const n = Number(v.replace(/[^\d]/g, "")); return v.trim() && Number.isFinite(n) ? n : null; };

/**
 * The form of an ad. A link to a draft that is not in the page's state yet (e.g. opened again with Back / Forward) waits for a
 * fresh state first, so the form never starts empty over a saved draft.
 */
export function PostForm(props: Props & { id: string | null; onCreated: (id: string) => void }) {
  const { id, s, reload, flash } = props;
  const { nav } = useNav();
  const post = id ? s.firm?.posts.find((p) => p.id === id) : undefined;
  const [phase, setPhase] = useState<"ok" | "loading" | "checked">(id && !post ? "loading" : "ok");
  useEffect(() => {
    if (phase !== "loading") return;
    let live = true;
    reload().then(() => { if (live) setPhase("checked"); });
    return () => { live = false; };
  }, [phase, reload]);
  if (phase !== "ok" && !post) return (
    <>
      <button type="button" className="linkBtn jbBack" onClick={() => nav({ tab: "firm" })}>‹ Anunțurile firmei</button>
      <div className="cbEmpty"><b>{phase === "checked" ? "Anunțul nu mai există" : "Se încarcă anunțul…"}</b></div>
    </>
  );
  return <PostFormInner {...props} flash={flash} />;
}

function PostFormInner({ id: startId, s, reload, flash, onCreated }: Props & { id: string | null; onCreated: (id: string) => void }) {
  const { nav } = useNav();
  const [id, setId] = useState<string | null>(startId);
  const post = s.firm?.posts.find((p) => p.id === (id ?? startId));
  const published = !!post && post.status !== "ciorna";
  const closed = !!post && (post.status === "ocupat" || post.status === "inchis");
  const qLocked = !!post && Object.keys(post.counts).length > 0;
  const [F, setF] = useState<Form>(() => initForm(post, s));
  const [step, setStep] = useState(0);
  const [seen, setSeen] = useState<Set<number>>(() => new Set(post ? [0, 1, 2, 3, 4] : [0]));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(post && !published ? post.updated_at : null);
  const [reach, setReach] = useState<number | null>(null);
  const [confirmDel, setConfirmDel] = useState(false);
  const fRef = useRef(F), idRef = useRef(id), ver = useRef(0), savedVer = useRef(0), chain = useRef<Promise<unknown>>(Promise.resolve());
  const [tick, setTick] = useState(0);
  const cbs = useRef({ onCreated, reload });
  cbs.current = { onCreated, reload };
  fRef.current = F;
  idRef.current = id;
  const today = todayRoJ();
  const org = s.firm?.org ?? (s.access.org ? { id: s.access.org.id, name: s.access.org.name, corp: false, logo: false, city: null, about: null } : null);
  const admins = s.firm?.admins ?? [];

  const set = (patch: Partial<Form>) => { setF((f) => ({ ...f, ...patch })); ver.current++; setTick((t) => t + 1); };
  const body = (f: Form) => ({ ...f, seats: Number(f.seats) || 1 });
  // the draft saves itself 1.5 s after the last change (in order, so a new draft is created only once)
  const saveDraft = useCallback(() => {
    const run = async () => {
      if (ver.current === savedVer.current) return idRef.current;
      const v = ver.current;
      const r = await jcall({ action: "draft", ...(idRef.current ? { id: idRef.current } : {}), ...body(fRef.current) });
      if (r.error) { setError(r.error); return null; }
      savedVer.current = v;
      setSavedAt(new Date().toISOString());
      if (!idRef.current) {
        const nid = String(r.id);
        idRef.current = nid;
        setId(nid);
        cbs.current.onCreated(nid);
        nav({ edit: nid }, true);
        cbs.current.reload();
      }
      return idRef.current;
    };
    const p = chain.current.then(run, run);
    chain.current = p;
    return p as Promise<string | null>;
  }, [nav]);
  useEffect(() => {
    if (published || ver.current === savedVer.current) return;
    const t = setTimeout(() => { saveDraft(); }, 1500);
    return () => clearTimeout(t);
  }, [tick, published, saveDraft]);
  // "Cine e anunțat": counted on the last step
  useEffect(() => {
    if (step !== 4) return;
    const t = setTimeout(async () => { const r = await jcall({ action: "reach", ...body(fRef.current) }); if (!r.error) setReach(Number(r.n) || 0); }, 300);
    return () => clearTimeout(t);
  }, [step, F.county, F.field_counties, F.role, F.relation, F.anevar_kind]);

  const ok = (i: number) => (i === 0 ? !!F.title.trim() && !!F.county : i === 2 ? F.description.trim().length >= 40 : true);
  const go = (i: number) => { setStep(i); setSeen((x) => new Set([...x, i])); window.scrollTo({ top: 0 }); };
  const missing = [!F.title.trim() && "titlul", !F.county && "județul biroului", F.description.trim().length < 40 && "descrierea postului (cel puțin câteva rânduri)"].filter(Boolean) as string[];

  const doPublish = async () => {
    setError("");
    if (missing.length) { setError(`Mai completează: ${missing.join(", ")}.`); return; }
    setBusy(true);
    await chain.current.catch(() => {});
    const r = await jcall({ action: "publish", ...(idRef.current ? { id: idRef.current } : {}), ...body(fRef.current) });
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    const n = Number(r.notified) || 0;
    await reload();
    nav({ firm: String(r.id) }, true);
    flash(`Anunțul a fost publicat.${n ? ` L-au primit ${nr(n, "evaluator", "evaluatori")} cu alertele potrivite.` : " Apare în fila Angajare a evaluatorilor."}`);
  };
  const doEdit = async () => {
    setError("");
    if (missing.length) { setError(`Mai completează: ${missing.join(", ")}.`); return; }
    setBusy(true);
    const r = await jcall({ action: "edit", id, ...body(F) });
    setBusy(false);
    if (r.error) { setError(r.error); return; }
    await reload();
    nav({ firm: id! }, true);
    flash("Modificările au fost salvate.");
  };
  const saveNow = async () => { setBusy(true); const r = await saveDraft(); setBusy(false); if (r) { await reload(); flash("Ciorna a fost salvată. O găsești în Anunțurile firmei."); } };
  const delDraft = async () => {
    if (!id) { nav({ tab: "firm" }, true); return; }
    const r = await jcall({ action: "delete_draft", id });
    if (r.error) { flash(r.error); return; }
    ver.current = savedVer.current;
    await reload();
    nav({ tab: "firm" }, true);
    flash("Ciorna a fost ștearsă.");
  };

  const preview: CardLike = useMemo(() => {
    const m = matchOf({ specs_req: F.specs_req, specs_plus: F.specs_plus, anevar_kind: F.anevar_kind, years_min: F.years_min, car: F.car, questions: F.questions },
      { legit: true, specs: [...F.specs_req, ...F.specs_plus], years: "Peste 10 ani", driving: true, answers: null });
    return {
      id: "preview", title: F.title, relation: F.relation, schedule: F.schedule, city: F.city || null, county: F.county || null, field_counties: F.field_counties, anevar_kind: F.anevar_kind,
      pay: payText({ pay_kind: F.pay_kind, pay_min: num(F.pay_min), pay_max: num(F.pay_max), pay_net: F.pay_net ? 1 : 0, pay_show: F.pay_show ? 1 : 0 }),
      firm: F.confidential || !org ? { id: null, name: firmLabel(org?.name ?? "", F.county || null, true), corp: false, logo: false, confidential: true }
        : { id: org.id, name: org.name, corp: org.corp, logo: org.logo, confidential: false },
      rows: m.rows.filter((r) => !r.plus && r.ok !== null).map((r) => ({ label: r.label.replace(/^Specializarea /, ""), ok: !!r.ok })), met: m.met, total: m.total,
      published_at: post?.published_at ?? null, deadline: F.deadline || addDays(today, 30),
    };
  }, [F, org, post, today]);

  if (closed) return (
    <>
      <button type="button" className="linkBtn jbBack" onClick={() => nav({ firm: post!.id })}>‹ Cererile anunțului</button>
      <div className="cbEmpty"><b>Anunțul este închis</b><span className="cbMuted">Un anunț ocupat sau închis nu se mai modifică. Poți publica unul nou.</span></div>
    </>
  );
  const crumbs = published ? "Editează anunțul" : "Post nou";
  return (
    <>
      <div className="jbFormTop">
        <button type="button" className="linkBtn jbBack" onClick={() => nav(published ? { firm: id! } : { tab: "firm" })}>‹ Anunțurile firmei</button>
        <span className="cbMuted">Colaborări › Angajare › {crumbs}{org ? ` · pentru ${org.name}` : ""}</span>
      </div>
      <div className="jbFormGrid">
        <div className="cbCard jbForm">
          <nav className="jbSteps" aria-label="Pașii anunțului">
            {STEPS.map((l, i) => (
              <button key={l} type="button" aria-current={step === i ? "step" : undefined} className={`${step === i ? "now" : ""}${seen.has(i) && ok(i) && step !== i ? " done" : ""}`} onClick={() => go(i)}>
                <i aria-hidden="true">{seen.has(i) && ok(i) && step !== i ? <Check /> : i + 1}</i>{l}
              </button>
            ))}
            <span className="jbSaved" aria-live="polite">{published ? "Anunț publicat · schimbările se salvează cu butonul de jos" : savedAt ? <>Ciornă salvată {ago(savedAt)}</> : "Ciorna se salvează singură"}</span>
          </nav>

          {step === 0 && <>
            <h2 className="jbStepH">1 · Postul</h2>
            <label className="field">Titlul anunțului<input className="input" value={F.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder="ex. Evaluator autorizat EPI · Timișoara" />
              <small className="cbMuted">Apare ca titlu în listă. Numele firmei îl adăugăm noi, sub titlu.</small></label>
            <div className="field"><span>Rolul{published && <small> · rămâne cel ales la publicare</small>}</span>
              {published ? <b>{JOB_ROLES[F.role as keyof typeof JOB_ROLES]}</b> : <Pick label="Rolul" options={Object.entries(JOB_ROLES)} value={F.role} onChange={(v) => set({ role: v, anevar_kind: anevarFor(v) })} />}</div>
            <div className="field"><span>Relația{published && <small> · rămâne cea aleasă la publicare</small>}</span>
              {published ? <b>{RELATIONS[F.relation as keyof typeof RELATIONS]}</b> : <Pick label="Relația" options={Object.entries(RELATIONS)} value={F.relation} onChange={(v) => set({ relation: v })} />}</div>
            <div className="cbGrid2">
              <label className="field">Județul biroului<select className="select" value={F.county} onChange={(e) => set({ county: e.target.value, field_counties: F.field_counties.length ? F.field_counties : e.target.value ? [e.target.value] : [] })}>
                <option value="">Alege…</option>{COUNTIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label className="field">Localitatea biroului<input className="input" value={F.city} maxLength={80} onChange={(e) => set({ city: e.target.value })} placeholder="ex. Timișoara" /></label>
            </div>
            <div className="field"><span>Inspecții pe teren în</span><CountyPick value={F.field_counties} onChange={(v) => set({ field_counties: v })} max={10} /></div>
            <div className="field"><span>Program</span><Multi label="Program" options={Object.entries(SCHEDULES)} value={F.schedule} onChange={(v) => set({ schedule: v })} /></div>
            <label className="field jbNarrow">Câte persoane cauți<input className="input" type="number" min={1} max={50} value={F.seats} onChange={(e) => set({ seats: e.target.value })} /></label>
          </>}

          {step === 1 && <>
            <h2 className="jbStepH">2 · Cerințe</h2>
            <div className="field"><span>Specializări ANEVAR obligatorii</span><Multi label="Specializări obligatorii" options={JOB_SPECS.map((x) => [x, x])} value={F.specs_req}
              onChange={(v) => set({ specs_req: v, specs_plus: F.specs_plus.filter((x) => !v.includes(x)) })} /></div>
            <div className="field"><span>Un plus, nu obligatorii</span><Multi label="Specializări care sunt un plus" options={JOB_SPECS.filter((x) => !F.specs_req.includes(x)).map((x) => [x, x])} value={F.specs_plus} onChange={(v) => set({ specs_plus: v })} /></div>
            <div className="field"><span>Calitatea în ANEVAR</span><Pick label="Calitatea în ANEVAR" options={Object.entries(ANEVAR_KINDS)} value={F.anevar_kind} onChange={(v) => set({ anevar_kind: v })} />
              {F.anevar_kind === "titular" && <small className="cbMuted">Anunțul îl văd doar evaluatorii cu legitimație în cont.</small>}</div>
            <div className="field"><span>Experiență minimă</span><Pick label="Experiență minimă" options={YEARS_MIN.map(([n, l]) => [String(n), l])} value={String(F.years_min)} onChange={(v) => set({ years_min: Number(v) })} /></div>
            <div className="field"><span>Ce fel de lucrări face</span><ChipsOther label="Lucrări" options={WORK_TYPES} value={F.work_types} onChange={(v) => set({ work_types: v })} /></div>
            <label className="field">Volum estimat <small>(opțional)</small><input className="input" value={F.volume} maxLength={120} onChange={(e) => set({ volume: e.target.value })} placeholder="ex. 25–35 de rapoarte pe lună" /></label>
            <div className="field"><span>Mașina</span><Multi label="Mașina" options={Object.entries(CAR)} value={F.car} onChange={(v) => set({ car: v })} />
              {F.car.includes("proprie") && <small className="cbMuted">Candidații răspund la aplicare la „Ai mașină proprie?”.</small>}</div>
            <label className="field">Altele <small>(opțional)</small><input className="input" value={F.other_req} maxLength={240} onChange={(e) => set({ other_req: e.target.value })} placeholder="ex. experiență cu rapoarte pentru bănci" /></label>
            <p className="cbNote">Specializările și calitatea în ANEVAR se verifică în Tablou; restul se compară cu profilul și cu răspunsurile candidatului.</p>
          </>}

          {step === 2 && <>
            <h2 className="jbStepH">3 · Oferta</h2>
            <div className="field"><span>Remunerația</span><Pick label="Remunerația" options={Object.entries(PAY_KINDS)} value={F.pay_kind} onChange={(v) => set({ pay_kind: v })} /></div>
            <div className="cbGrid2">
              <label className="field">De la (lei)<input className="input" inputMode="numeric" value={F.pay_min} maxLength={9} onChange={(e) => set({ pay_min: e.target.value })} placeholder={F.pay_kind === "lucrare" ? "150" : "6.500"} /></label>
              <label className="field">Până la (lei)<input className="input" inputMode="numeric" value={F.pay_max} maxLength={9} onChange={(e) => set({ pay_max: e.target.value })} placeholder={F.pay_kind === "lucrare" ? "250" : "8.500"} /></label>
            </div>
            {F.pay_kind !== "lucrare" && <div className="field"><span>Suma este</span><Pick label="Suma este" options={[["net", "Netă"], ["brut", "Brută"]]} value={F.pay_net ? "net" : "brut"} onChange={(v) => set({ pay_net: v === "net" })} /></div>}
            <label className="jbCheck"><input type="checkbox" checked={F.pay_show} onChange={(e) => set({ pay_show: e.target.checked })} /><span>Arată suma în anunț <small className="cbMuted">Fără sumă, anunțul spune „Remunerație de discutat”.</small></span></label>
            <div className="field"><span>Beneficii</span><ChipsOther label="Beneficii" options={BENEFITS} value={F.benefits} onChange={(v) => set({ benefits: v })} /></div>
            <div className="field"><span>Începere</span><Pick label="Începere" options={[["asap", "Cât mai curând"], ["date", "De la o dată"]]} value={F.start_kind} onChange={(v) => set({ start_kind: v })} />
              {F.start_kind === "date" && <input className="input jbDate" type="date" min={today} value={F.start_on} onChange={(e) => set({ start_on: e.target.value })} aria-label="Data începerii" />}</div>
            <label className="field">Despre firmă<textarea className="textarea" rows={3} value={F.about} maxLength={1500} onChange={(e) => set({ about: e.target.value })} />
              <small className="cbMuted">Preluat din Firma mea; aici se schimbă doar pentru anunț.</small></label>
            <label className="field">Descrierea postului<textarea className="textarea" rows={6} value={F.description} maxLength={5000} onChange={(e) => set({ description: e.target.value })}
              placeholder="Ce face persoana, cu cine lucrează, cum arată o săptămână, ce oferiți în plus." />
              <small className={F.description.trim().length < 40 ? "cbMuted warn" : "cbMuted"}>{F.description.trim().length < 40 ? "Câteva rânduri, cel puțin 40 de caractere." : `${F.description.trim().length} caractere`}</small></label>
          </>}

          {step === 3 && <>
            <h2 className="jbStepH">4 · Candidatura</h2>
            <div className="field"><span>Întrebări pentru candidați <small>(cel mult {MAX_QUESTIONS})</small></span>
              {qLocked && <small className="cbMuted">Întrebările nu se mai schimbă: candidații au răspuns deja la ele.</small>}
              <div className="jbQs">
                {F.questions.map((q, i) => (
                  <div key={q.id} className="jbQ">
                    <input className="input" value={q.text} maxLength={160} disabled={qLocked} aria-label={`Întrebarea ${i + 1}`} placeholder="ex. Câte rapoarte de garantare ai semnat în ultimul an?"
                      onChange={(e) => set({ questions: F.questions.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
                    <select className="select" value={q.type} disabled={qLocked} aria-label="Felul răspunsului"
                      onChange={(e) => set({ questions: F.questions.map((x, j) => (j === i ? { ...x, type: e.target.value as Question["type"], expected: null } : x)) })}>
                      <option value="yesno">Da / Nu</option><option value="short">Răspuns scurt</option>
                    </select>
                    {q.type === "yesno" && (
                      <select className="select" value={q.expected ?? ""} disabled={qLocked} aria-label="Răspunsul așteptat"
                        onChange={(e) => set({ questions: F.questions.map((x, j) => (j === i ? { ...x, expected: (e.target.value || null) as Question["expected"] } : x)) })}>
                        <option value="">Oricare răspuns</option><option value="da">Așteptat: Da</option><option value="nu">Așteptat: Nu</option>
                      </select>
                    )}
                    {!qLocked && <button type="button" className="cbX" aria-label="Șterge întrebarea" onClick={() => set({ questions: F.questions.filter((_, j) => j !== i) })}>×</button>}
                  </div>
                ))}
              </div>
              {!qLocked && F.questions.length < MAX_QUESTIONS && <button type="button" className="linkBtn" onClick={() => set({ questions: [...F.questions, { id: `q${Date.now().toString(36)}`, text: "", type: "yesno", expected: null }] })}>+ Adaugă o întrebare</button>}
              <small className="cbMuted">Un răspuns diferit de cel așteptat marchează cererea „nu îndeplinește”, nu o respinge singur.</small>
            </div>
            <div className="field"><span>CV</span><Pick label="CV" options={Object.entries(CV_MODES)} value={F.cv} onChange={(v) => set({ cv: v })} /></div>
            <label className="field jbNarrow">Termen de aplicare<input className="input" type="date" min={today} max={addDays(today, 90)} value={F.deadline} onChange={(e) => set({ deadline: e.target.value })} />
              <small className="cbMuted">Implicit 30 de zile de la publicare; cel mult 90.</small></label>
            {admins.length > 0 && (
              <div className="field"><span>Cine primește cererile</span>
                <Multi label="Cine primește cererile" options={admins.map((a) => [a.id, `${a.name}${a.id === s.me.id ? " (tu)" : ` · ${a.role === "owner" ? "titular" : "administrator"}`}`])} value={F.receivers} onChange={(v) => set({ receivers: v })} />
                <small className="cbMuted">Toți administratorii firmei văd cererile; aici alegi cine e anunțat.</small></div>
            )}
            <div className="field"><span>Anunță-mă</span><Pick label="Anunță-mă" options={[["each", "La fiecare cerere"], ["daily", "Un rezumat pe zi"]]} value={F.digest} onChange={(v) => set({ digest: v })} /></div>
            <div className="field"><span>Numele firmei în anunț</span><Pick label="Numele firmei în anunț" options={[["public", "Public"], ["conf", "Confidențial"]]} value={F.confidential ? "conf" : "public"} onChange={(v) => set({ confidential: v === "conf" })} />
              <small className="cbMuted">Confidențial: candidații văd „{firmLabel("", F.county || null, true)}”, iar numele apare când le deschizi conversația.</small></div>
          </>}

          {step === 4 && <>
            <h2 className="jbStepH">5 · Publicare</h2>
            <div className="jbPubBox">
              <span className="cbLabel">CINE E ANUNȚAT</span>
              <p>{reach == null ? "Se numără evaluatorii cu alerte potrivite…" : reach > 0
                ? <><b>{nr(reach, "evaluator are", "evaluatori au")}</b> alerte pentru {F.field_counties.length || F.county ? [...new Set([F.county, ...F.field_counties].filter(Boolean))].join(" sau ") : "zona aleasă"} și rolul ales: îl primesc în aplicație, pe telefon sau pe email. Ceilalți îl văd în fila Angajare.</>
                : "Încă niciun evaluator nu are alerte care să se potrivească. Anunțul apare oricum în fila Angajare a tuturor evaluatorilor."}</p>
            </div>
            <div className="jbPubBox">
              <span className="cbLabel">ABONAMENTUL</span>
              <p><b>Gratuit acum.</b> {s.access.limit ? `Anunțuri active: ${s.access.active} din ${s.access.limit}.` : `Anunțuri active acum: ${s.access.active}.`}{!published ? ` Acesta ar fi ${s.access.active === 0 ? "primul" : `al ${s.access.active + 1}-lea`}.` : ""}</p>
            </div>
            <p className="cbNote">După publicare se pot schimba textul, beneficiile și termenul. Rolul și relația rămân, pentru că cererile primite s-au făcut pe ele.</p>
            {missing.length > 0 && <p className="cbNote warn">Mai completează: {missing.join(", ")}.</p>}
          </>}

          {error && <p className="error" role="alert">{error}</p>}
          <div className="jbFormFoot">
            {step > 0 ? <button type="button" className="btn btnGhost" onClick={() => go(step - 1)}>Înapoi</button> : <span />}
            <span className="cbActs">
              {!published && (id || ver.current > 0) && <button type="button" className="linkBtn danger" onClick={() => setConfirmDel(true)}>Șterge ciorna</button>}
              {!published && <button type="button" className="btn btnGhost" disabled={busy} onClick={saveNow}>Salvează ciorna</button>}
              {step < 4 ? <button type="button" className="btn btnGold" onClick={() => go(step + 1)}>Continuă</button>
                : published ? <button type="button" className="btn btnGold" disabled={busy} onClick={doEdit}>{busy ? "Se salvează…" : "Salvează modificările"}</button>
                : <button type="button" className="btn btnGold" disabled={busy} onClick={doPublish}>{busy ? "Se publică…" : "Publică anunțul"}</button>}
            </span>
          </div>
        </div>
        <aside className="jbFormSide">
          <span className="cbLabel">AȘA ÎL VĂD EVALUATORII</span>
          <JobCardView p={preview} foot={`${post?.published_at ? `Publicat pe ${dm(post.published_at)}` : "Publicat azi"} · aplică până pe ${dm(preview.deadline!)}`} />
          <p className="cbMuted">Bifele verzi le vede doar cine îndeplinește cerința; aici le vezi pe toate.</p>
          <div className="cbSideCard">
            <h2>Ca anunțul să primească cereri bune</h2>
            <ul className="jbTips">
              <li>Rolul și orașul în titlu: așa se caută.</li>
              <li>Intervalul de remunerație spune din prima dacă postul se potrivește.</li>
              <li>Întrebările Da / Nu se completează repede pe telefon.</li>
            </ul>
          </div>
        </aside>
      </div>
      {confirmDel && (
        <Modal title="Ștergi ciorna?" onClose={() => setConfirmDel(false)}
          foot={<><span /><button type="button" className="btn btnGhost" onClick={() => setConfirmDel(false)}>Renunță</button><button type="button" className="btn btnGold" onClick={delDraft}>Șterge ciorna</button></>}>
          <p className="cbNote">Ciorna nu a fost publicată, deci nimeni nu a văzut-o. Se șterge definitiv.</p>
        </Modal>
      )}
    </>
  );
}

/** Counties as chips, with "+ Județ" to add one. */
function CountyPick({ value, onChange, max = 10 }: { value: string[]; onChange: (v: string[]) => void; max?: number }) {
  return (
    <div className="cbChips">
      {value.map((c) => <button key={c} type="button" className="cbChip" aria-pressed onClick={() => onChange(value.filter((x) => x !== c))} aria-label={`Scoate ${c}`}>{c} ×</button>)}
      {value.length < max && (
        <select className="select jbAdd" value="" aria-label="Adaugă un județ" onChange={(e) => { const v = e.target.value; if (v && !value.includes(v)) onChange([...value, v]); }}>
          <option value="">+ Județ</option>{COUNTIES.filter((c) => !value.includes(c)).map((c) => <option key={c}>{c}</option>)}
        </select>
      )}
    </div>
  );
}

/** Chips from a list, plus "+ Altul" for a value of the firm's own. */
function ChipsOther({ options, value, onChange, label }: { options: string[]; value: string[]; onChange: (v: string[]) => void; label: string }) {
  const [adding, setAdding] = useState(false);
  const [t, setT] = useState("");
  const extra = value.filter((v) => !options.includes(v));
  const add = () => { const v = t.trim().slice(0, 60); if (v && !value.includes(v)) onChange([...value, v]); setT(""); setAdding(false); };
  return (
    <div className="cbChips" role="group" aria-label={label}>
      {[...options, ...extra].map((o) => {
        const on = value.includes(o);
        return <button key={o} type="button" className="cbChip" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}>{on && <Check />}{o}</button>;
      })}
      {adding ? (
        <span className="jbOther">
          <input className="input" autoFocus value={t} maxLength={60} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } if (e.key === "Escape") setAdding(false); }} aria-label="Altul" />
          <button type="button" className="btn btnGhost btnSm" onClick={add}>Adaugă</button>
        </span>
      ) : <button type="button" className="cbChip dashed" onClick={() => setAdding(true)}>+ Altul</button>}
    </div>
  );
}

/* ---------- the applications of an ad ---------- */

type App = Inbox["apps"][number];
const yn = (v: string | undefined) => (v === "da" ? "Da" : v === "nu" ? "Nu" : v ?? "");

function answersLine(a: App, qs: Inbox["post"]["questions"]) {
  const out: string[] = [];
  if (a.answers._car) out.push(`Mașină: ${yn(a.answers._car)}`);
  for (const q of qs) {
    const v = a.answers[q.id];
    if (!v) continue;
    out.push(q.type === "yesno" ? `${q.text.length > 26 ? `${q.text.slice(0, 25)}…` : q.text}: ${yn(v)}` : v.length > 34 ? `${v.slice(0, 33)}…` : v);
  }
  return out;
}

export function InboxScreen({ id, s, reload, flash }: Props & { id: string }) {
  const { nav } = useNav();
  const [d, setD] = useState<Inbox | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<keyof typeof STAGES | null>(null);
  const [fAll, setFAll] = useState(false), [fCv, setFCv] = useState(false), [fCounty, setFCounty] = useState(false);
  const [sort, setSort] = useState("potrivire");
  const [sel, setSel] = useState<string[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [modal, setModal] = useState<{ k: "reject"; ids: string[] } | { k: "close"; to: "ocupat" | "inchis" } | { k: "extend" } | { k: "interview"; app: App } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await jget<Inbox>(`?inbox=${id}`); if ("error" in r) setError(r.error); else setD(r); }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 30000);
    return () => clearInterval(t);
  }, [load]);
  const by = useMemo(() => {
    const m: Record<string, App[]> = {};
    for (const a of d?.apps ?? []) (m[stageTab(a.stage)] ??= []).push(a);
    return m;
  }, [d]);
  // the first tab with applications (Noi first)
  useEffect(() => { if (d && !tab) setTab((Object.keys(STAGES) as (keyof typeof STAGES)[]).find((k) => by[k]?.length) ?? "nou"); }, [d, tab, by]);
  const back = <button type="button" className="linkBtn jbBack" onClick={() => nav({ tab: "firm" })}>‹ Anunțurile firmei</button>;
  if (error) return <>{back}<div className="cbEmpty"><b>{error}</b></div></>;
  if (!d || !tab) return <>{back}<div className="cbEmpty"><b>Se încarcă cererile…</b></div></>;
  const p = d.post;
  const open = p.status === "activ" || p.status === "pauza";
  const list = (by[tab] ?? [])
    .filter((a) => (!fAll || (a.total > 0 && a.met === a.total)) && (!fCv || a.cv) && (!fCounty || (!!p.county && a.county === p.county)))
    .sort((x, y) => sort === "noi" ? y.created_at.localeCompare(x.created_at)
      : sort === "stele" ? (y.stars ?? 0) - (x.stars ?? 0) || y.created_at.localeCompare(x.created_at)
      : (y.total ? y.met / y.total : 1) - (x.total ? x.met / x.total : 1) || y.created_at.localeCompare(x.created_at));
  const f = list.find((a) => a.id === focus) ?? list[0] ?? null;
  const selectable = (a: App) => OPEN.includes(a.stage);
  const selOpen = sel.filter((x) => d.apps.some((a) => a.id === x && selectable(a)));
  const openCount = d.apps.filter((a) => OPEN.includes(a.stage)).length;
  const firmName = s.firm?.org?.name ?? "";
  const act = async (b: Record<string, unknown>, okMsg: string) => {
    setBusy(true);
    const r = await jcall(b);
    setBusy(false);
    if (r.error) { flash(r.error); return null; }
    await load(); reload();
    flash(okMsg);
    return r;
  };
  const status = async (to: string) => { await act({ action: "status", id, to }, to === "pauza" ? "Anunțul e pe pauză: nu mai apare în listă și nu primește cereri." : "Anunțul e din nou activ."); };
  return (
    <>
      {back}
      <div className="cbCard jbInboxHead">
        <div className="jbInboxTitle">
          <div className="cbWho">
            <b className="big">{p.title}</b>
            <small>{[p.published_at ? `Publicat pe ${dm(p.published_at)}` : null, open && p.deadline ? `aplică până pe ${dm(p.deadline)}` : null,
              !open && p.closed_at ? `${POST_STATUS[p.status]} pe ${dm(p.closed_at)}` : null, `văzut de ${nr(d.views, "evaluator", "evaluatori")}`,
              d.receivers.length ? `cererile ajung la ${d.receivers.length > 1 ? `${d.receivers.slice(0, -1).join(", ")} și ${d.receivers[d.receivers.length - 1]}` : d.receivers[0]}` : null].filter(Boolean).join(" · ")}</small>
          </div>
          <span className={`cbSt${p.status === "activ" ? " ok" : p.status === "pauza" ? "" : " muted"}`}>{POST_STATUS[p.status]}</span>
        </div>
        {open && (
          <div className="cbActs">
            <button type="button" className="btn btnGhost btnSm" onClick={() => nav({ edit: id })}>Editează</button>
            {p.status === "activ" ? <button type="button" className="btn btnGhost btnSm" disabled={busy} onClick={() => status("pauza")}>Pune pe pauză</button>
              : <button type="button" className="btn btnGhost btnSm" disabled={busy} onClick={() => status("activ")}>Reia anunțul</button>}
            <button type="button" className="btn btnGhost btnSm" onClick={() => setModal({ k: "extend" })}>Prelungește</button>
            <button type="button" className="btn btnGold btnSm" onClick={() => setModal({ k: "close", to: "ocupat" })}>Postul e ocupat</button>
            <button type="button" className="linkBtn" onClick={() => setModal({ k: "close", to: "inchis" })}>Închide anunțul</button>
          </div>
        )}
        {p.expire_asked_at && open && (
          <div className="cbAsk gold">
            <span><b>Termenul de aplicare a trecut.</b> Prelungești, e ocupat sau îl închizi? Fără răspuns, anunțul se închide singur pe {dm(addDays(p.expire_asked_at.slice(0, 10), 7))}, iar candidații rămași primesc răspuns automat.</span>
          </div>
        )}
      </div>
      <nav className="cbTabs jbStageTabs" aria-label="Etapele">
        {(Object.entries(STAGES) as [keyof typeof STAGES, string][]).map(([k, l]) => (
          <button key={k} type="button" className="cbTab sm" aria-current={tab === k ? "page" : undefined} onClick={() => { setTab(k); setSel([]); setFocus(null); }}>
            {l} · {by[k]?.length ?? 0}{k === "nou" && (by.nou ?? []).some((a) => !a.seen) && <span className="cbBadge gold">{(by.nou ?? []).filter((a) => !a.seen).length}</span>}
          </button>
        ))}
      </nav>
      <div className="cbChips jbFilters">
        <button type="button" className="cbChip" aria-pressed={fAll} onClick={() => setFAll(!fAll)}>Îndeplinesc tot</button>
        <button type="button" className="cbChip" aria-pressed={fCv} onClick={() => setFCv(!fCv)}>Cu CV</button>
        {p.county && <button type="button" className="cbChip" aria-pressed={fCounty} onClick={() => setFCounty(!fCounty)}>Din {p.county}</button>}
        <span className="jbGrow" />
        <label className="cbChip cbChipSel"><span>{sort === "noi" ? "Cele mai noi" : sort === "stele" ? "Steluțele echipei" : "După potrivire"}</span>
          <select aria-label="Ordonează" value={sort} onChange={(e) => setSort(e.target.value)}><option value="potrivire">După potrivire</option><option value="noi">Cele mai noi</option><option value="stele">Steluțele echipei</option></select>
        </label>
      </div>
      {selOpen.length > 0 && (
        <div className="jbBulk" role="region" aria-label="Acțiuni pentru cererile bifate">
          <b>{nr(selOpen.length, "cerere bifată", "cereri bifate")}</b>
          <select className="select" value="" aria-label="Mută în etapă" disabled={busy} onChange={async (e) => {
            const to = e.target.value; if (!to) return;
            if (await act({ action: "stage", ids: selOpen, to }, `${nr(selOpen.length, "cerere mutată", "cereri mutate")} în „${STAGE_ONE[to]}”.`)) setSel([]);
          }}>
            <option value="">Mută în etapă…</option><option value="discutie">În discuție</option><option value="interviu">Interviu</option><option value="oferta">Ofertă</option>
          </select>
          <button type="button" className="btn btnGhost btnSm" onClick={() => setModal({ k: "reject", ids: selOpen })}>Respinge politicos</button>
          <button type="button" className="linkBtn" onClick={() => setSel([])}>Renunță</button>
        </div>
      )}
      {list.length === 0 ? (
        <div className="cbEmpty">
          <b>{(by[tab]?.length ?? 0) ? "Nicio cerere cu filtrele alese" : tab === "nou" ? "Nicio cerere nouă" : `Nicio cerere în „${STAGES[tab]}”`}</b>
          {tab === "nou" && !(d.apps.length) && <span className="cbMuted">Când aplică cineva, cererea apare aici și primești o notificare{p.digest === "daily" ? " (pe email, un rezumat pe zi)" : ""}.</span>}
        </div>
      ) : (
        <div className="jbInbox">
          <div className="cbTableWrap jbTableWrap">
            <table className="cbCands jbTable">
              <thead><tr>
                <th className="jbCk">{list.some(selectable) && <input type="checkbox" aria-label="Bifează toate" checked={list.filter(selectable).every((a) => sel.includes(a.id))}
                  onChange={(e) => setSel(e.target.checked ? [...new Set([...sel, ...list.filter(selectable).map((a) => a.id)])] : sel.filter((x) => !list.some((a) => a.id === x)))} />}</th>
                <th>Candidat</th><th>Potrivire</th><th className="jbHide">Experiență</th><th className="jbHide">Răspunsuri</th><th>Aplicat</th>
              </tr></thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} className={`${f?.id === a.id ? "on" : ""}${a.seen ? "" : " fresh"}`} onClick={() => setFocus(a.id)}>
                    <td className="jbCk" onClick={(e) => e.stopPropagation()}>{selectable(a) && <input type="checkbox" aria-label={`Bifează ${a.name}`} checked={sel.includes(a.id)} onChange={(e) => setSel(e.target.checked ? [...sel, a.id] : sel.filter((x) => x !== a.id))} />}</td>
                    <td>
                      <div className="jbCandCell">
                        <PersonAv p={{ id: a.user_id, init: a.init, avatar: a.avatar }} size={32} />
                        <span className="cbWho">
                          <button type="button" className="jbNameBtn" onClick={(e) => { e.stopPropagation(); nav({ cand: a.id }); }}>{a.name}</button>
                          <small>{[a.legit ? `leg. ${a.legit} · Tablou ✓` : "fără legitimație", a.cv ? "CV" : null, a.stage === "retras" ? "Retrasă" : a.stage === "inchis" ? "Închisă" : null].filter(Boolean).join(" · ")}
                            {a.unread > 0 && <span className="cbBadge">{nr(a.unread, "mesaj", "mesaje")}</span>}</small>
                        </span>
                      </div>
                    </td>
                    <td><span className={`jbMatch${a.total && a.met === a.total ? " ok" : ""}`}>{a.total ? `${a.met} din ${a.total}` : "—"}</span></td>
                    <td className="jbHide">{[a.years, a.specs.join(", ")].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="jbHide">{answersLine(a, p.questions).slice(0, 2).map((x) => <div key={x}>{x}</div>)}</td>
                    <td className="jbNowrap">{when(a.created_at)}{a.stars ? <small className="jbStarsSm">{"★".repeat(Math.round(a.stars))}</small> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="cbMuted jbTableNote">Bifează mai multe pentru „Respinge politicos” sau „Mută în etapă”. Deschiderea profilului marchează cererea „Văzută” pentru candidat.</p>
          </div>
          {f && (
            <aside className="cbCard jbQuick">
              <div className="jbQuickHead">
                <PersonAv p={{ id: f.user_id, init: f.init, avatar: f.avatar }} size={44} />
                <div className="cbWho"><b className="big">{f.name}</b><small>{[f.legit ? "Evaluator autorizat" : null, f.city || f.county, f.dist != null ? `${f.dist} km de birou` : null].filter(Boolean).join(" · ")}</small></div>
              </div>
              <div className="jbCardReq">{f.rows.filter((r) => !r.plus && r.ok !== null).map((r) => <span key={r.label} className={`jbReq${r.ok ? " ok" : " no"}`}>{r.label.replace(/^Specializarea /, "").replace(/ ANEVAR$/, "")}{r.ok ? <Check /> : " ×"}</span>)}</div>
              {f.message && <p className="cbQuote">„{f.message}”</p>}
              {answersLine(f, p.questions).length > 0 && (
                <dl className="jbDl">
                  {f.answers._car && <div><dt>Ai mașină proprie?</dt><dd>{yn(f.answers._car)}</dd></div>}
                  {p.questions.filter((q) => f.answers[q.id]).map((q) => <div key={q.id}><dt>{q.text}</dt><dd>{yn(f.answers[q.id])}</dd></div>)}
                </dl>
              )}
              <p className="cbMuted">{[`Disponibil: ${(AVAIL[f.available as keyof typeof AVAIL] ?? "—").toLowerCase()}${f.available_note ? ` (${f.available_note})` : ""}`, f.expect ? `așteaptă ${f.expect}` : null].filter(Boolean).join(" · ")}</p>
              {f.cv && <a className="jbFile" href={`/api/angajare/cv?app=${f.id}`} target="_blank" rel="noopener"><span className="cbFileIco">PDF</span><span><b>CV</b><small>trimis cu cererea</small></span></a>}
              {f.share_collab && <p className="cbMuted">A trimis și istoricul din Colaborări: îl vezi în profilul complet.</p>}
              <div className="cbActs wrap">
                <button type="button" className="btn btnGold btnSm" onClick={() => nav({ cand: f.id })}>Profilul complet</button>
                {OPEN.includes(f.stage) && !f.opened && <button type="button" className="btn btnGhost btnSm" disabled={busy}
                  onClick={async () => { if (await act({ action: "open_chat", app_id: f.id }, "Conversația e deschisă: candidatul a fost anunțat.")) nav({ cand: f.id }); }}>Deschide conversația</button>}
                {OPEN.includes(f.stage) && <button type="button" className="btn btnGhost btnSm" onClick={() => setModal({ k: "interview", app: f })}>Invită la interviu</button>}
                {OPEN.includes(f.stage) && <button type="button" className="linkBtn danger" onClick={() => setModal({ k: "reject", ids: [f.id] })}>Respinge</button>}
              </div>
              <p className="cbMuted">Telefonul apare după ce deschizi conversația. Emailul candidatului nu apare.</p>
            </aside>
          )}
        </div>
      )}
      {modal?.k === "reject" && (
        <RejectModal ids={modal.ids} names={d.apps.filter((a) => modal.ids.includes(a.id)).map((a) => a.name)} title={p.title}
          firm={firmLabel(firmName, p.county, !!p.confidential && !d.apps.find((a) => a.id === modal.ids[0])?.opened)}
          onClose={() => setModal(null)} onDone={async (n) => { setModal(null); setSel([]); await load(); reload(); flash(`${n === 1 ? "Răspunsul a fost trimis" : `${n} răspunsuri au fost trimise`}. Candidații îl primesc în aplicație și pe email.`); }} />
      )}
      {modal?.k === "close" && (
        <CloseModal to={modal.to} id={id} title={p.title} open={openCount} onClose={() => setModal(null)}
          onDone={async (n) => { setModal(null); await load(); reload(); flash(`Anunțul a fost închis${n ? `; ${nr(n, "candidat a primit", "candidați au primit")} răspunsul automat` : ""}.`); }} />
      )}
      {modal?.k === "extend" && <ExtendModal id={id} cur={p.deadline} onClose={() => setModal(null)} onDone={async () => { setModal(null); await load(); reload(); flash("Termenul a fost prelungit."); }} />}
      {modal?.k === "interview" && (
        <InterviewModal who={modal.app.name} onClose={() => setModal(null)}
          onSend={async (m) => { const r = await jcall({ action: "slot", app_id: modal.app.id, ...m }); if (r.error) return r.error; setModal(null); await load(); flash(`Invitația a fost trimisă. ${modal.app.name} o vede în cerere și pe telefon.`); return null; }} />
      )}
    </>
  );
}

/* ---------- a candidate ---------- */

export function CandScreen({ id, s, reload, flash }: Props & { id: string }) {
  const { nav } = useNav();
  const [d, setD] = useState<Candidate | null>(null);
  const [error, setError] = useState("");
  const [modal, setModal] = useState<"reject" | "hire" | "interview" | null>(null);
  const [counter, setCounter] = useState<Record<string, unknown> | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await jget<Candidate>(`?cand=${id}`); if ("error" in r) setError(r.error); else setD(r); }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") load(); }, 10000);
    return () => clearInterval(t);
  }, [load]);
  const back = (pid?: string, title?: string) => <button type="button" className="linkBtn jbBack" onClick={() => (pid ? nav({ firm: pid }) : nav({ tab: "firm" }))}>‹ Candidații{title ? ` · ${title}` : ""}</button>;
  if (error) return <>{back()}<div className="cbEmpty"><b>{error}</b></div></>;
  if (!d) return <>{back()}<div className="cbEmpty"><b>Se încarcă profilul…</b></div></>;
  const a = d.app, u = d.person;
  const open = OPEN.includes(a.stage);
  const firm = firmLabel(s.firm?.org?.name ?? "", d.post.county, d.post.confidential && !a.opened_at);
  const act = async (b: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    const r = await jcall(b);
    setBusy(false);
    if (r.error) { flash(r.error); return false; }
    await load(); reload();
    if (okMsg) flash(okMsg);
    return true;
  };
  const answers = [
    ...(a.answers._car ? [["Ai mașină proprie?", yn(a.answers._car)]] : []),
    ...d.post.questions.filter((q) => a.answers[q.id]).map((q) => [q.text, yn(a.answers[q.id])]),
  ] as [string, string][];
  const hireLabel = HIRE_KINDS[a.hire_kind as HireKind]?.toLowerCase();
  const reqValue = (r: Candidate["match"]["rows"][number]) => (r.src === "Profil" && /Experiență/.test(r.label) ? a.years ?? "nu e în profil" : r.ok === null ? "—" : r.ok ? "Da" : "Nu");
  return (
    <>
      {back(d.post.id, d.post.title)}
      <div className="jbDetail">
        <div className="jbMain">
          <article className="cbCard jbPerson">
            <div className="jbPersonHead">
              <PersonAv p={{ id: u.id, init: u.init, avatar: u.avatar }} size={60} />
              <div className="cbWho">
                <b className="big">{u.name}{u.verified && <span className="jbVerified"><Check /> Legitimație verificată în Tablou</span>}</b>
                <small>{[u.legit ? `Evaluator autorizat · leg. ANEVAR ${u.legit}` : "Fără legitimație ANEVAR", u.specs.join(", ") || null, u.legit ? "membru titular" : null,
                  [u.city || u.county, u.dist != null ? `${u.dist} km de birou` : null].filter(Boolean).join(", ") || null].filter(Boolean).join(" · ")}</small>
              </div>
            </div>
            <div className="jbPhone">
              {u.phone ? <><span>Telefon <b>{u.phone}</b></span><a className="btn btnGhost btnSm" href={`tel:${u.phone.replace(/\s+/g, "")}`}>Sună</a><small className="cbMuted">vizibil de când ai deschis conversația{a.opened_at ? `, pe ${dm(a.opened_at)}` : ""}</small></>
                : a.opened_at ? <small className="cbMuted">Candidatul nu are telefon în cont. Îi poți scrie în conversație.</small>
                : <><small className="cbMuted">Telefonul apare după ce deschizi conversația. Emailul candidatului nu apare.</small>
                  {open && <button type="button" className="btn btnGhost btnSm" disabled={busy} onClick={() => act({ action: "open_chat", app_id: a.id }, "Conversația e deschisă: candidatul a fost anunțat și vede numele firmei.")}>Deschide conversația</button>}</>}
            </div>
            {open && (
              <div className="jbStageRow">
                <span className="cbLabel">ETAPA</span>
                <div className="cbSeg" role="radiogroup" aria-label="Etapa">
                  {(["discutie", "interviu", "oferta"] as const).map((k) => (
                    <button key={k} type="button" role="radio" aria-checked={a.stage === k} className={a.stage === k ? "on" : ""} disabled={busy || a.stage === k}
                      onClick={() => act({ action: "stage", ids: [a.id], to: k }, `Cererea e acum în „${STAGE_ONE[k]}”.`)}>{STAGE_ONE[k]}</button>
                  ))}
                </div>
                <span className="cbActs">
                  <button type="button" className="btn btnGhost btnSm" onClick={() => document.getElementById("jbConv")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Mesaj</button>
                  <button type="button" className="btn btnGhost btnSm" onClick={() => setModal("interview")}>Invită la interviu</button>
                  <button type="button" className="btn btnGold btnSm" onClick={() => setModal("hire")}>Angajează</button>
                  <button type="button" className="linkBtn danger" onClick={() => setModal("reject")}>Respinge</button>
                </span>
              </div>
            )}
            {a.stage === "retras" && <div className="cbAsk soft"><span>Candidatul și-a retras cererea: mesajul, răspunsurile și CV-ul au fost șterse.</span></div>}
            {(a.stage === "respins" || a.stage === "inchis") && <div className="cbAsk soft"><span>Cererea e închisă: candidatul a primit răspunsul de mai jos, din conversație.</span></div>}
            {a.stage === "angajat" && (
              <div className={`jbHire${a.hire_state === "pending" ? " gold" : ""}`}>
                <span>{a.hire_state === "pending" ? <><b>Invitație în birou trimisă</b> ca {hireLabel}. Așteaptă răspunsul candidatului.</>
                  : a.hire_state === "accepted" ? <><b>A acceptat invitația</b> și apare în Firma mea → Utilizatori, ca {hireLabel}.</>
                  : <><b>A refuzat invitația în birou.</b></>}</span>
              </div>
            )}
            {a.interview_at && open && <div className="cbAsk"><span><b>Interviu: {interviewWhen(a.interview_at)}</b>{a.interview_place ? ` · ${a.interview_place}` : ""}. Amândoi primiți un memento cu o oră înainte.</span></div>}
          </article>

          <section className="cbCard">
            <div className="jbSecHead"><h2>Pentru acest post</h2>{d.match.total > 0 && <span className={`jbMatch${d.match.met === d.match.total ? " ok" : ""}`}>{d.match.met} din {d.match.total}</span>}</div>
            {d.match.rows.length === 0 ? <p className="cbMuted">Anunțul nu are cerințe care se pot verifica.</p> : (
              <table className="cbCands jbReqTable">
                <thead><tr><th>Cerința</th><th>Candidatul</th><th>Sursa</th></tr></thead>
                <tbody>{d.match.rows.map((r) => (
                  <tr key={r.label} className={r.ok === null ? "" : r.ok ? "ok" : r.plus ? "" : "no"}>
                    <td>{r.label.replace(/^Specializarea (.+)$/, "$1, obligatorie")}</td><td><b>{reqValue(r)}</b></td><td className="cbMuted">{r.src}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
          </section>

          {a.stage !== "retras" && (
            <section className="cbCard">
              <h2>Mesajul și răspunsurile</h2>
              {a.message ? <p className="cbQuote">„{a.message}”</p> : <p className="cbMuted">Fără mesaj.</p>}
              {answers.length > 0 && <dl className="jbDl">{answers.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
              <p className="cbMuted">{[`Disponibil: ${(AVAIL[a.available as keyof typeof AVAIL] ?? "—").toLowerCase()}${a.available_note ? ` (${a.available_note})` : ""}`, a.expect ? `așteaptă ${a.expect}` : null].filter(Boolean).join(" · ")}</p>
            </section>
          )}

          {(u.experience.length > 0 || u.about) && (
            <section className="cbCard">
              <h2>Experiența</h2>
              {u.experience.map((e, i) => <div key={i} className="jbExp"><span><b>{e.role || "Evaluator"}</b>{e.firm ? ` · ${e.firm}` : ""}</span><small>{e.period}</small></div>)}
              {u.about && <p className="cbQuote">„{u.about}”</p>}
              <p className="cbMuted">Din profilul din Colaborări · se actualizează de acolo.</p>
            </section>
          )}

          {a.stage !== "retras" && (
            <section className="cbCard">
              <h2>CV</h2>
              {a.cv ? <a className="jbFile" href={`/api/angajare/cv?app=${a.id}`} target="_blank" rel="noopener"><span className="cbFileIco">PDF</span><span><b>{a.cv.name}</b><small>{size(a.cv.size)} · trimis cu cererea · deschide CV-ul</small></span></a>
                : <p className="cbMuted">Candidatul nu a trimis CV.</p>}
              <p className="cbMuted">Se șterge cu cererea, la 6 luni după închiderea anunțului.</p>
            </section>
          )}

          {(d.history || d.insp != null) && (
            <section className="cbCard">
              <div className="jbSecHead"><h2>Istoricul în UVALO</h2><span className="cbMuted">trimis pentru că l-a bifat la cerere</span></div>
              <div className="cbColStats jbStats">
                {d.history && <>
                  <div><b>{d.history.jobs}</b><span>Lucrări finalizate în Colaborări</span></div>
                  <div><b>{d.history.good}</b><span>„Excelent, aș lucra din nou”</span></div>
                  <div><b>{d.history.ok}</b><span>„Bine”</span></div>
                  <div><b>{d.history.withFirm}</b><span>Lucrări cu firma ta</span></div>
                </>}
                {d.insp != null && <div><b>{d.insp}</b><span>Inspecții finalizate în aplicație, în ultimele 12 luni</span></div>}
              </div>
              {d.history?.phrases.map((x, i) => <p key={i} className="cbQuote">„{x.text}” <small>{x.by} · {new Date(x.at).toLocaleDateString("ro-RO", { month: "long", year: "numeric" })}</small></p>)}
            </section>
          )}

          {a.stage !== "retras" && (
            <section className="cbCard jbConvCard" id="jbConv">
              <div className="jbSecHead"><h2>Conversația</h2>{!a.opened_at && <span className="cbMuted">primul mesaj o deschide</span>}</div>
              <Thread messages={d.messages as JMsg[]} me="firm" canWrite sending={busy}
                writeNote={undefined}
                onSend={async (body) => { const ok = await act({ action: "message", app_id: a.id, body }); return ok; }}
                onAccept={(msgId) => act({ action: "accept_slot", msg_id: msgId }, "Interviul a fost stabilit. Amândoi primiți un memento cu o oră înainte.")}
                onCounter={(m) => setCounter(m)} />
              {!a.opened_at && <p className="cbMuted">Primul mesaj deschide conversația: candidatul e anunțat{d.post.confidential ? ", vede numele firmei" : ""} și îți poate răspunde. Atunci vezi și telefonul.</p>}
            </section>
          )}
        </div>

        <aside className="jbSideCol">
          <div className="cbSideCard">
            <h2>Echipa ta · doar firma</h2>
            <div className="jbMyStars" role="group" aria-label="Steluțele tale">
              <span className="cbMuted">Steluțele tale</span>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className="jbStarBtn" aria-label={`${n} ${n === 1 ? "steluță" : "steluțe"}`} aria-pressed={d.team.mine >= n}
                  onClick={() => act({ action: "stars", app_id: a.id, stars: d.team.mine === n ? 0 : n })}><Star on={d.team.mine >= n} /></button>
              ))}
            </div>
            {d.team.stars.filter((x) => x.user_id !== s.me.id).map((x) => (
              <div key={x.user_id} className="jbTeamStars"><span>{x.name}</span><span aria-label={`${x.stars} din 5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} on={x.stars >= n} />)}</span></div>
            ))}
            <div className="jbNotes">
              {d.team.notes.map((n) => (
                <div key={n.id} className="jbNote">
                  <small>{n.name} · {dm(n.created_at)}{n.user_id === s.me.id && <button type="button" className="linkBtn" onClick={() => act({ action: "note_delete", id: n.id })}>Șterge</button>}</small>
                  <p>{n.text}</p>
                </div>
              ))}
            </div>
            <form className="jbNoteForm" onSubmit={async (e) => { e.preventDefault(); if (!note.trim()) return; if (await act({ action: "note", app_id: a.id, text: note })) setNote(""); }}>
              <textarea className="textarea" rows={2} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="Notă pentru echipă" aria-label="Notă pentru echipă" />
              <button type="submit" className="btn btnGhost btnSm" disabled={busy || !note.trim()}>Adaugă nota</button>
            </form>
            <p className="cbMuted">Notele și steluțele nu le vede candidatul.</p>
          </div>
          <div className="cbSideCard">
            <h2>Istoricul cererii</h2>
            <ul className="jbLog">{d.log.map((x, i) => <li key={i}><span>{x.text}</span><small>{when(x.at)}</small></li>)}</ul>
          </div>
          {d.others.length > 0 && (
            <div className="cbSideCard">
              <h2>Alte cereri la firma ta</h2>
              {d.others.map((o) => <button key={o.id} type="button" className="jbMiniRow" onClick={() => nav({ cand: o.id })}><span>{o.title}</span><span className="cbSt">{STAGE_ONE[o.stage] ?? o.stage}</span></button>)}
            </div>
          )}
          <p className="cbMuted jbSideNote">Ce nu vede firma: emailul candidatului, notele „Au fost probleme” din Colaborări (le vede doar echipa UVALO) și posturile la care a mai aplicat.</p>
        </aside>
      </div>

      {modal === "reject" && (
        <RejectModal ids={[a.id]} names={[u.name]} title={d.post.title} firm={firm} onClose={() => setModal(null)}
          onDone={async () => { setModal(null); await load(); reload(); flash("Răspunsul a fost trimis. Candidatul îl primește în aplicație și pe email."); }} />
      )}
      {modal === "hire" && (
        <HireModal appId={a.id} name={u.name} legit={!!u.legit} seats={d.seats} others={d.openOthers} onClose={() => setModal(null)}
          onDone={async (n) => { setModal(null); await load(); reload(); flash(`Invitația în birou a fost trimisă.${n ? ` Anunțul s-a închis, iar ${nr(n, "candidat a primit", "candidați au primit")} răspunsul automat.` : ""}`); }} />
      )}
      {modal === "interview" && (
        <InterviewModal who={u.name} onClose={() => setModal(null)}
          onSend={async (m) => { const r = await jcall({ action: "slot", app_id: a.id, ...m }); if (r.error) return r.error; setModal(null); await load(); flash("Invitația la interviu a fost trimisă."); return null; }} />
      )}
      {counter && (
        <InterviewModal who={u.name} init={counter as never} onClose={() => setCounter(null)}
          onSend={async (m) => { const r = await jcall({ action: "slot", app_id: a.id, ...m }); if (r.error) return r.error; setCounter(null); await load(); flash("Ai propus altă oră."); return null; }} />
      )}
    </>
  );
}

/* ---------- the windows ---------- */

function RejectModal({ ids, names, title, firm, onClose, onDone }: { ids: string[]; names: string[]; title: string; firm: string; onClose: () => void; onDone: (n: number) => void }) {
  const [kind, setKind] = useState<RejectKind>("altul");
  const [personal, setPersonal] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const one = ids.length === 1;
  const send = async () => {
    setBusy(true); setError("");
    const r = await jcall({ action: "reject", ids, reason: kind, personal: one ? personal : "" });
    setBusy(false);
    if (r.error) setError(r.error); else onDone(Number(r.n) || ids.length);
  };
  return (
    <Modal title={one ? `Respinge · ${names[0] ?? ""}` : `Respinge ${ids.length} cereri`} sub={one ? undefined : names.slice(0, 4).join(", ") + (names.length > 4 ? ` și încă ${names.length - 4}` : "")} onClose={onClose}
      foot={<><span className="cbMuted">Motivul ales nu se arată ca etichetă. Notele echipei nu pleacă niciodată la candidat.</span>
        <button type="button" className="btn btnGhost" onClick={onClose}>Renunță</button>
        <button type="button" className="btn btnGold" disabled={busy} onClick={send}>{busy ? "Se trimite…" : one ? "Trimite răspunsul" : "Trimite răspunsurile"}</button></>}>
      <div className="field"><span>Ce îi trimitem?</span>
        <div className="jbOpts" role="radiogroup" aria-label="Ce îi trimitem">
          {(Object.entries(REJECT) as [RejectKind, string][]).map(([k, l]) => (
            <label key={k} className={`cbKindOpt${kind === k ? " on" : ""}`}><input type="radio" name="rj" checked={kind === k} onChange={() => setKind(k)} /><span>{l}</span></label>
          ))}
        </div>
      </div>
      {one && <label className="field">Un rând personal <small>(opțional)</small><input className="input" value={personal} maxLength={400} onChange={(e) => setPersonal(e.target.value)} placeholder="ex. Ne-a plăcut experiența ta pe evaluări de întreprinderi." /></label>}
      <div className="jbPreviewMsg">
        <span className="cbLabel">{one ? "CE PRIMEȘTE CANDIDATUL" : "CE PRIMEȘTE FIECARE"}</span>
        <div className="cbB isMe jbReject"><span className="jbMsgTag">Răspuns la cerere</span>{rejectText(kind, title, firm, one ? personal : null)}</div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

const HIRE_DESC: Record<HireKind, string> = {
  membru: "Lucrează doar prin firmă.",
  angajat: "Își păstrează contul și lucrările proprii. Primește inspecțiile firmei direct.",
  colaborator: "Primește o solicitare pentru fiecare inspecție și o acceptă.",
};
const HIRE_GROUP: Record<HireKind, string> = { membru: "Evaluatori", angajat: "Angajați asociați", colaborator: "Colaboratori asociați" };

function HireModal({ appId, name, legit, seats, others, onClose, onDone }: { appId: string; name: string; legit: boolean; seats: { used: number; total: number }; others: number; onClose: () => void; onDone: (answered: number) => void }) {
  const full = seats.used >= seats.total;
  const [kind, setKind] = useState<HireKind>(legit ? "angajat" : "membru");
  const [close, setClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const can = (k: HireKind) => (k === "membru" ? !full : legit);
  return (
    <Modal title={`Angajează · ${name}`} onClose={onClose}
      foot={<><span className="cbMuted">Contractul se semnează în afara UVALO.</span>
        <button type="button" className="btn btnGhost" onClick={onClose}>Renunță</button>
        <button type="button" className="btn btnGold" disabled={busy || !can(kind)} onClick={async () => {
          setBusy(true); setError("");
          const r = await jcall({ action: "hire", app_id: appId, kind, close });
          setBusy(false);
          if (r.error) setError(r.error); else onDone(Number(r.answered) || 0);
        }}>{busy ? "Se trimite…" : "Trimite invitația în birou"}</button></>}>
      <div className="field"><span>Cum lucrează {name} cu firma?</span>
        <div className="jbOpts" role="radiogroup" aria-label="Cum lucrează cu firma">
          {(Object.keys(HIRE_KINDS) as HireKind[]).map((k) => (
            <label key={k} className={`cbKindOpt${kind === k ? " on" : ""}${can(k) ? "" : " off"}`}>
              <input type="radio" name="hk" checked={kind === k} disabled={!can(k)} onChange={() => setKind(k)} />
              <span><b>{k === "membru" && !legit ? "Membru în birou" : HIRE_KINDS[k]}</b>
                <small>{HIRE_DESC[k]}{k === "membru" ? ` Ocupă un loc: ${seats.used} din ${seats.total} folosite.${full ? " Toate locurile sunt ocupate." : ""}` : !legit ? " Doar pentru evaluatorii cu legitimație." : ""}</small></span>
            </label>
          ))}
        </div>
      </div>
      <label className="jbCheck"><input type="checkbox" checked={close} onChange={(e) => setClose(e.target.checked)} />
        <span><b>Postul e ocupat</b>: închide anunțul{others ? ` și trimite răspunsul celorlalți ${nr(others, "candidat", "candidați")}` : ""}</span></label>
      <p className="cbNote">{name} acceptă invitația din aplicație și apare în Firma mea → Utilizatori → {HIRE_GROUP[kind]}.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

function CloseModal({ to, id, title, open, onClose, onDone }: { to: "ocupat" | "inchis"; id: string; title: string; open: number; onClose: () => void; onDone: (n: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title={to === "ocupat" ? "Postul e ocupat" : "Închizi anunțul?"} onClose={onClose}
      foot={<><span /><button type="button" className="btn btnGhost" onClick={onClose}>Renunță</button>
        <button type="button" className="btn btnGold" disabled={busy} onClick={async () => {
          setBusy(true); setError("");
          const r = await jcall({ action: "status", id, to });
          setBusy(false);
          if (r.error) setError(r.error); else onDone(Number(r.answered) || 0);
        }}>{busy ? "Se închide…" : to === "ocupat" ? "Marchează ocupat" : "Închide anunțul"}</button></>}>
      <p className="cbNote">Anunțul „{title}” iese din lista de posturi și nu mai primește cereri.{open ? ` Cei ${nr(open, "candidat rămas primește", "candidați rămași primesc")} automat, în aplicație și pe email:` : ""}</p>
      {open > 0 && <div className="jbPreviewMsg"><div className="cbB isMe jbReject"><span className="jbMsgTag">Răspuns la cerere</span>
        {to === "ocupat" ? rejectText("ocupat", title, "") : `Mulțumim pentru interesul arătat postului „${title}”. Firma a închis anunțul fără să mai continue selecția. Îți dorim succes!`}</div></div>}
      {error && <p className="error" role="alert">{error}</p>}
    </Modal>
  );
}

function ExtendModal({ id, cur, onClose, onDone }: { id: string; cur: string | null; onClose: () => void; onDone: () => void }) {
  const today = todayRoJ();
  const [date, setDate] = useState(cur && cur > today ? addDays(cur, 30) > addDays(today, 90) ? addDays(today, 90) : addDays(cur, 30) : addDays(today, 30));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal title="Prelungește anunțul" onClose={onClose}
      foot={<><span /><button type="button" className="btn btnGhost" onClick={onClose}>Renunță</button>
        <button type="button" className="btn btnGold" disabled={busy || !date} onClick={async () => {
          setBusy(true); setError("");
          const r = await jcall({ action: "extend", id, deadline: date });
          setBusy(false);
          if (r.error) setError(r.error); else onDone();
        }}>Prelungește</button></>}>
      <label className="field">Termen nou de aplicare<input className="input jbDate" type="date" min={today} max={addDays(today, 90)} value={date} onChange={(e) => setDate(e.target.value)} />
        <small className="cbMuted">Cel mult 90 de zile de azi.{cur ? ` Termenul de acum: ${dm(cur)}.` : ""}</small></label>
    </Modal>
  );
}
