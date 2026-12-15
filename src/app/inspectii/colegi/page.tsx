import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { page } from "@/lib/guard";
import { track } from "@/lib/track";
import { myPeers } from "@/lib/peers";
import { AppShell } from "@/components/AppShell";
import { PeerLinks } from "@/components/PeerLinks";

export const metadata: Metadata = { title: "Colegi asociați | UVALO" };
export const dynamic = "force-dynamic";

/** Inspecții → Setări → Colegi asociați: valuers I can give inspections to (and who can give me), outside any office. */
export default async function ColegiPage() {
  const { db, c } = await page();
  if (!c.modules.includes("inspectii")) redirect("/inspectii");
  const valuer = !!c.user.anevar_no?.trim() || c.super;
  const rows = valuer ? await myPeers(db, c.user.id) : [];
  await track(db, c, "inspectii", "peers_page");
  return (
    <AppShell c={c} active="inspectii" title="Colegi asociați" subtitle="Evaluatori cărora le poți da inspecții, și care îți pot da ție"
      actions={<a className="btn btnGhost" href="/inspectii">← Inspecții</a>}>
      <div style={{ maxWidth: 760 }}>
        {valuer ? <PeerLinks rows={rows} canInvite meName={c.user.name?.trim() || c.user.email} />
          : <div className="note">Colegii asociați sunt pentru evaluatori (cu legitimație ANEVAR în cont). Inspecțiile biroului se dau colegilor din „Firma mea”.</div>}
      </div>
    </AppShell>
  );
}
