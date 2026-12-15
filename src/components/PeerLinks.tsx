"use client";

import { useEffect, useState } from "react";
import { UserAv } from "./UserAv";
import type { PeerRow } from "@/lib/peers";

type Found = { id: string; name: string; legit: string | null; county: string | null; av: boolean };

async function act(body: Record<string, unknown>) {
  const r = await fetch("/api/inspectii/colegi", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const d = ((await r?.json().catch(() => ({}))) ?? {}) as { error?: string };
  return r?.ok ? "" : d.error || "Nu a mers. Încearcă din nou.";
}

/**
 * Inspecții → Colegi asociați: invitations received (Acceptă / Refuză), the colleagues I can give inspections to (and who can give
 * me), with the choice "direct / ca solicitare", invitations sent, the ended ones, and inviting a colleague (by name, card or email).
 */
export function PeerLinks({ rows, canInvite, meName }: { rows: PeerRow[]; canInvite: boolean; meName: string }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Found[] | null>(null);
  const [pick, setPick] = useState<Found | null>(null);
  const [sent, setSent] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) { setFound(null); return; }
    const t = setTimeout(async () => {
      const r = await fetch(`/api/inspectii/colegi?q=${encodeURIComponent(q.trim())}`).catch(() => null);
      const d = (await r?.json().catch(() => null)) as { people?: Found[] } | null;
      setFound(d?.people ?? []);
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const run = async (key: string, body: Record<string, unknown>, ask?: string) => {
    if (ask && !confirm(ask)) return;
    setBusy(key); setErr("");
    const e = await act(body);
    setBusy("");
    if (e) return setErr(e);
    location.reload();
  };
  const by = (s: string) => rows.filter((r) => r.status === s);
  const invitesIn = by("invited").filter((r) => !r.byMe), invitesOut = by("invited").filter((r) => r.byMe);
  const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ro-RO", { day: "numeric", month: "short", year: "numeric" }) : "");
  const who = (r: PeerRow, extra: string) => (
    <span className="lkOrg"><UserAv id={r.user.id} name={r.user.name} has={r.user.av} size={36} />
      <span><b>{r.user.name}</b><small>{[r.user.legit ? `leg. ANEVAR ${r.user.legit}` : null, r.user.county, extra].filter(Boolean).join(" · ")}</small></span></span>
  );

  return (
    <>
      <section className="card" id="colegi">
        <div className="cardHead"><h2>Colegi asociați</h2>{invitesIn.length > 0 && <span className="pill pillWarn"><i />{invitesIn.length} {invitesIn.length === 1 ? "invitație" : "invitații"}</span>}</div>
        <p className="hint" style={{ margin: 0 }}>Un coleg asociat apare la <b>„Cine face inspecția”</b> când pregătești o inspecție, iar tu apari la el. Inspecția îi ajunge pe telefon
          — direct sau ca <b>solicitare</b> pe care o acceptă, cum alege fiecare — iar fișa, pozele și actele vin înapoi la cine a pregătit-o. Asocierea e între voi doi, fără birou, și se încheie oricând.</p>
        {err && <div role="alert" className="error">{err}</div>}

        {invitesIn.map((r) => (
          <div key={r.id} className="leaveRow lkInvite">
            {who(r, `te-a invitat pe ${fmt(r.created_at)}`)}
            <span className="actions" style={{ gap: 10 }}>
              <button type="button" className="linkBtn" disabled={!!busy} onClick={() => run(r.id, { action: "decline", id: r.id })}>Refuză</button>
              <button type="button" className="btn btnNavy btnSm" disabled={!!busy} onClick={() => run(r.id, { action: "accept", id: r.id })}>{busy === r.id ? "…" : "Acceptă"}</button>
            </span>
          </div>
        ))}
        {by("active").length === 0 && !invitesIn.length && <p className="hint" style={{ margin: "14px 0 0" }}>Nu ai încă niciun coleg asociat.</p>}
        {by("active").map((r) => (
          <div key={r.id} className="leaveRow prRow">
            {who(r, `asociați din ${fmt(r.decided_at ?? r.created_at)}`)}
            <span className="prOpts">
              <label className="check" title="Cum primești inspecțiile pe care ți le dă acest coleg">
                <input type="checkbox" checked={r.myAuto} disabled={!!busy} onChange={(e) => run(`a-${r.id}`, { action: "auto", id: r.id, on: e.target.checked })} />
                Primesc inspecțiile lui direct, fără solicitare
              </label>
              <small className="hint">{r.theirAuto ? `${r.user.name.split(" ")[0]} primește inspecțiile tale direct.` : `${r.user.name.split(" ")[0]} primește inspecțiile tale ca solicitare, pe care o acceptă pe telefon.`}</small>
              <button type="button" className="linkBtn danger" disabled={!!busy}
                onClick={() => run(r.id, { action: "end", id: r.id }, `Închei asocierea cu ${r.user.name}? Nu vă mai puteți da inspecții; cele deja date rămân.`)}>Încheie asocierea</button>
            </span>
          </div>
        ))}
        {invitesOut.map((r) => (
          <div key={r.id} className="leaveRow">
            {who(r, `invitat pe ${fmt(r.created_at)} · așteaptă răspunsul`)}
            <button type="button" className="linkBtn danger" disabled={!!busy} onClick={() => run(r.id, { action: "cancel", id: r.id })}>Retrage invitația</button>
          </div>
        ))}
        {by("ended").length > 0 && (
          <details className="lkEnded"><summary>Asocieri încheiate ({by("ended").length})</summary>
            {by("ended").map((r) => <div key={r.id} className="leaveRow">{who(r, `${fmt(r.decided_at ?? r.created_at)} – ${fmt(r.ended_at)}`)}</div>)}
          </details>
        )}
      </section>

      {canInvite && (
        <section className="card" style={{ marginTop: 18 }}>
          <h2 style={{ marginBottom: 6 }}>Asociază un coleg</h2>
          {sent ? <div className="okMsg" role="status">Invitația a fost trimisă lui {sent}. Primește un email și o vede în Inspecții → Colegi asociați.</div> : <>
            <p className="hint" style={{ margin: "0 0 10px" }}>Caută după nume (ca în Tabloul ANEVAR), după legitimație sau scrie emailul contului. Colegul trebuie să aibă deja cont UVALO, ca evaluator.</p>
            <label className="field"><span>Numele, legitimația sau emailul colegului</span>
              <input className="input" value={q} onChange={(e) => { setQ(e.target.value); setPick(null); }} placeholder="ex. Popescu Maria · 12345 · maria@…" />
            </label>
            {found && !pick && (
              <div className="lkFound" style={{ marginTop: 8 }}>
                {!found.length && <p className="hint" style={{ margin: 0 }}>Niciun evaluator cu acest nume în UVALO{q.includes("@") || /^\d/.test(q.trim()) ? "" : " (încearcă legitimația sau emailul)"}. Poate îl inviți în UVALO din „Recomandă unui coleg”.</p>}
                {found.map((o) => (
                  <button key={o.id} type="button" onClick={() => setPick(o)}>
                    <UserAv id={o.id} name={o.name} has={o.av} size={32} /><span><b>{o.name}</b><small>{[o.legit ? `leg. ANEVAR ${o.legit}` : null, o.county].filter(Boolean).join(" · ")}</small></span>
                  </button>
                ))}
              </div>
            )}
            {pick && (
              <div className="lkPicked" style={{ marginTop: 10, flexWrap: "wrap" }}>
                <UserAv id={pick.id} name={pick.name} has={pick.av} size={32} /><b>{pick.name}</b>
                <button type="button" className="linkBtn" onClick={() => setPick(null)}>Schimbă</button>
                <span style={{ flex: 1 }} />
                <button type="button" className="btn btnNavy" disabled={!!busy} onClick={async () => {
                  setBusy("inv"); setErr(""); const e = await act({ action: "invite", user_id: pick.id }); setBusy("");
                  if (e) setErr(e); else { setSent(pick.name); setTimeout(() => location.reload(), 1800); }
                }}>{busy === "inv" ? "Se trimite…" : "Trimite invitația"}</button>
              </div>
            )}
            {!pick && q.includes("@") && found && !found.length && (
              <div className="actions" style={{ marginTop: 10 }}>
                <button type="button" className="btn btnGhost btnSm" disabled={!!busy} onClick={async () => {
                  setBusy("inv"); setErr(""); const e = await act({ action: "invite", who: q.trim() }); setBusy("");
                  if (e) setErr(e); else { setSent(q.trim()); setTimeout(() => location.reload(), 1800); }
                }}>Invită după acest email</button>
              </div>
            )}
            <p className="hint" style={{ margin: "12px 0 0" }}>Tu ești {meName}: colegul te vede cu acest nume în invitație.</p>
          </>}
        </section>
      )}
    </>
  );
}
