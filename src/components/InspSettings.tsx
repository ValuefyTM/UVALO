"use client";

import { useEffect, useRef, useState } from "react";
import { InstallModal } from "./HdPhone";

/**
 * Inspecții → the gear in the page's top corner: the inspection sheets and the module's other settings (more will come here).
 * `children` = extra rows rendered by the page (e.g. the connected phone).
 */
export function InspSettings({ children, appUrl, phones = 0, peers }: { children?: React.ReactNode; appUrl?: string; phones?: number;
  /** Colegi asociați: how many I have, and how many invitations wait for my answer (the badge) */
  peers?: { n: number; pending: number } }) {
  const [open, setOpen] = useState(false);
  const [inst, setInst] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open]);
  const ico = (d: React.ReactNode) => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
  return (
    <div className="inSet" ref={box}>
      <button type="button" className="btn btnGhost inSetBtn" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen(!open)} title="Setări inspecții">
        {ico(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></>)}
        <span>Setări</span>
        {!!peers?.pending && <i className="inSetBadge" aria-label={`${peers.pending} invitații de la colegi`}>{peers.pending}</i>}
      </button>
      {open && (
        <div className="inSetMenu" role="menu">
          <small className="inSetCap">INSPECȚII</small>
          <a role="menuitem" href="/inspectii/fise">
            {ico(<><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></>)}
            <span><b>Fișe de inspecție</b><small>Întrebările, încăperile, publicarea pe versiuni</small></span>
          </a>
          {peers && (
            <a role="menuitem" href="/inspectii/colegi">
              {ico(<><circle cx="9" cy="8" r="3.2" /><path d="M2.5 19a6.5 6.5 0 0 1 13 0" /><circle cx="17" cy="9" r="2.6" /><path d="M15.5 14.2a5 5 0 0 1 6 4.8" /></>)}
              <span><b>Colegi asociați{peers.pending ? <em className="inSetNew">{peers.pending} {peers.pending === 1 ? "invitație" : "invitații"}</em> : null}</b>
                <small>{peers.n ? `${peers.n} ${peers.n === 1 ? "coleg căruia îi poți da" : "colegi cărora le poți da"} inspecții` : "Evaluatori cărora le dai inspecții direct, fără birou"}</small></span>
            </a>
          )}
          {appUrl && (
            <a role="menuitem" href="#telefon" onClick={(e) => { e.preventDefault(); setOpen(false); setInst(true); }}>
              {ico(<><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></>)}
              <span><b>Conectează telefonul</b><small>{phones ? `${phones} ${phones === 1 ? "telefon conectat" : "telefoane conectate"} · un cod nou pentru alt telefon sau după reinstalare` : "Codul QR și pașii de instalare"}</small></span>
            </a>
          )}
          {children}
          <span className="inSetSoon" role="menuitem" aria-disabled="true">
            {ico(<><path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></>)}
            <span><b>Notificări și mementouri</b><small>În curând</small></span>
          </span>
          <span className="inSetSoon" role="menuitem" aria-disabled="true">
            {ico(<><path d="M3 7h18M3 12h18M3 17h12" /></>)}
            <span><b>Câmpuri implicite și numerotare</b><small>În curând</small></span>
          </span>
        </div>
      )}
      {inst && appUrl && <InstallModal appUrl={appUrl} again={phones > 0} onClose={() => setInst(false)} />}
    </div>
  );
}
