// Angajare (Colaborări → Angajare): constants and pure helpers shared by the pages (browser) and the server.

export const JOB_ROLES = {
  evaluator: "Evaluator autorizat", stagiar: "Evaluator stagiar", inspector: "Inspector / tehnician", asistent: "Asistent evaluare", verificator: "Verificator (VE)",
} as const;
export type JobRole = keyof typeof JOB_ROLES;
export const RELATIONS = {
  full: "Angajat · normă întreagă", part: "Angajat · part-time", colab: "Colaborator permanent (PFA / SRL)", lucrari: "Colaborator pe lucrări",
} as const;
export type Relation = keyof typeof RELATIONS;
/** The "Angajat / Colaborator" filter. */
export const relGroup = (r: string) => (r === "full" || r === "part" ? "angajat" : "colaborator");
export const SCHEDULES = { fix: "Fix", flexibil: "Flexibil", acasa: "Rapoartele și de acasă" } as const;
/** The ANEVAR specializations, as the Tablou writes them. */
export const JOB_SPECS = ["EPI", "EBM", "EI", "EIF", "VE-EPI", "VE-EBM", "VE-EI", "VE-EIF"];
export const ANEVAR_KINDS = { titular: "Membru titular", stagiar: "Stagiar", oricare: "Oricare", fara: "Fără legitimație cerută" } as const;
export type AnevarKind = keyof typeof ANEVAR_KINDS;
/** The minimum experience, on the same steps as the Colaborări profile (YEARS), so the match is exact. */
export const YEARS_MIN: [number, string][] = [[0, "Fără"], [2, "Cel puțin 2 ani"], [5, "Cel puțin 5 ani"], [10, "Peste 10 ani"]];
/** The lower bound of each experience step of the profile. */
export const YEARS_LO: Record<string, number> = { "Sub 2 ani": 0, "2–5 ani": 2, "5–10 ani": 5, "Peste 10 ani": 10 };
export const WORK_TYPES = ["Rezidențial · garantare", "Comercial", "Industrial", "Terenuri", "Agricol", "Fiscal", "Instanță / expertize"];
export const CAR = { permis: "Permis B", proprie: "Mașină proprie, cu decontare", serviciu: "Mașină de serviciu" } as const;
export const PAY_KINDS = { lunar: "Salariu lunar", lucrare: "Pe lucrare", mixt: "Fix + pe lucrare" } as const;
export const BENEFITS = ["Mașină de serviciu", "Decontare km", "Telefon și laptop", "Program flexibil", "Pregătire profesională plătită", "Bonus de performanță", "Asigurare medicală"];
export const CV_MODES = { cerut: "Cerut", optional: "Opțional", nu: "Nu cer" } as const;
export const AVAIL = { imediat: "Imediat", "30": "Peste 30 de zile", alta: "Altă dată" } as const;
/** The options in the form's order ("30" looks like a number, so an object would put it first). */
export const AVAIL_OPTS: [keyof typeof AVAIL, string][] = (["imediat", "30", "alta"] as const).map((k) => [k, AVAIL[k]]);
/** The stages the firm sees (the candidate sees a simpler status, candStatus). Închise and retrase sit with the rejected ones. */
export const STAGES = { nou: "Noi", discutie: "În discuție", interviu: "Interviu", oferta: "Ofertă", angajat: "Angajați", respins: "Respinși" } as const;
export type Stage = keyof typeof STAGES | "inchis" | "retras";
export const stageTab = (s: string): keyof typeof STAGES => (s === "inchis" || s === "retras" ? "respins" : (s in STAGES ? s : "nou") as keyof typeof STAGES);
export const STAGE_ONE: Record<string, string> = {
  nou: "Nouă", discutie: "În discuție", interviu: "Interviu", oferta: "Ofertă", angajat: "Angajat", respins: "Respins", inchis: "Închisă", retras: "Retrasă",
};
export const REJECT = { altul: "Am ales un alt candidat", profil: "Profilul nu se potrivește cu cerințele postului", ocupat: "Postul a fost ocupat" } as const;
export type RejectKind = keyof typeof REJECT;
export const HIRE_KINDS = { membru: "Evaluator în birou", angajat: "Angajat asociat", colaborator: "Colaborator asociat" } as const;
export type HireKind = keyof typeof HIRE_KINDS;
export const INTERVIEW_PLACES = { birou: "La birou", online: "Online", telefon: "La telefon" } as const;
export const POST_STATUS: Record<string, string> = { ciorna: "Ciornă", activ: "Activ", pauza: "Pe pauză", ocupat: "Ocupat", inchis: "Închis" };
export const MAX_QUESTIONS = 3;
export const CV_MAX = 5 * 1024 * 1024;

export type Question = { id: string; text: string; type: "yesno" | "short"; expected?: "da" | "nu" | null };

/** The ad as the pages use it (JSON columns parsed). */
export type JobPost = {
  id: string; org_id: string; title: string; role: string; relation: string; seats: number; county: string | null; city: string | null;
  field_counties: string[]; schedule: string[]; specs_req: string[]; specs_plus: string[]; anevar_kind: string; years_min: number; work_types: string[];
  volume: string | null; car: string[]; other_req: string | null; pay_kind: string; pay_min: number | null; pay_max: number | null; pay_net: number; pay_show: number;
  benefits: string[]; start_kind: string; start_on: string | null; about: string | null; description: string | null; questions: Question[]; cv: string;
  deadline: string | null; receivers: string[]; digest: string; confidential: number; status: string; close_reason: string | null;
  published_at: string | null; closed_at: string | null; expire_asked_at: string | null; hidden_at: string | null; created_at: string; updated_at: string;
};

const nf = (n: number) => n.toLocaleString("ro-RO");
/** "6.500–8.500 lei net / lună" · "150–250 lei / lucrare" · "Remunerație de discutat". */
export function payText(p: Pick<JobPost, "pay_kind" | "pay_min" | "pay_max" | "pay_net" | "pay_show">) {
  if (!p.pay_show || (p.pay_min == null && p.pay_max == null)) return "Remunerație de discutat";
  const sum = p.pay_min != null && p.pay_max != null && p.pay_max !== p.pay_min ? `${nf(p.pay_min)}–${nf(p.pay_max)}` : p.pay_min != null ? `${p.pay_max == null ? "de la " : ""}${nf(p.pay_min)}` : `până la ${nf(p.pay_max!)}`;
  if (p.pay_kind === "lucrare") return `${sum} lei / lucrare`;
  return `${sum} lei ${p.pay_net ? "net" : "brut"} / lună${p.pay_kind === "mixt" ? " + pe lucrare" : ""}`;
}

/** The firm's name on the ad: a confidential ad says "Firmă de evaluare din Timiș" until the firm opens the conversation. */
export const firmLabel = (name: string, county: string | null, confidential: boolean) => (confidential ? `Firmă de evaluare${county ? ` din ${county}` : ""}` : name);

/** "Timișoara · teren în Timiș, Arad" · "De acasă · Cluj-Napoca". */
export function placeText(p: Pick<JobPost, "city" | "county" | "field_counties" | "schedule">) {
  const base = p.city || p.county || "";
  const field = p.field_counties.length ? `teren în ${p.field_counties.join(", ")}` : "";
  return [base, field].filter(Boolean).join(" · ");
}

/** "Cât mai curând" · "De la 1 feb." */
export const startText = (p: Pick<JobPost, "start_kind" | "start_on">) =>
  p.start_kind === "date" && p.start_on ? `De la ${new Date(`${p.start_on}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" })}` : "Cât mai curând";

/** Who the candidate is, for the match: the Tablou (card, specializations) and what they declared (profile, application). */
export type Cand = { legit: boolean; specs: string[]; years: string | null; driving: boolean | null; answers?: Record<string, string> | null };
export type MatchRow = { label: string; ok: boolean | null; src: "Tablou" | "Profil" | "Răspuns"; plus?: boolean; note?: string };

/**
 * The requirements of the ad against the candidate. `ok = null` = asked at application (before applying); the "plus"
 * rows do not count. met / total = the required rows that can be judged now.
 */
export function matchOf(p: Pick<JobPost, "specs_req" | "specs_plus" | "anevar_kind" | "years_min" | "car" | "questions">, c: Cand) {
  const rows: MatchRow[] = [];
  for (const s of p.specs_req) rows.push({ label: `Specializarea ${s}`, ok: c.legit && c.specs.includes(s), src: "Tablou" });
  if (p.anevar_kind === "titular") rows.push({ label: "Membru titular ANEVAR", ok: c.legit, src: "Tablou" });
  if (p.years_min > 0) {
    const lo = c.years ? YEARS_LO[c.years] : undefined;
    rows.push({ label: p.years_min >= 10 ? "Experiență de peste 10 ani" : `Experiență de cel puțin ${p.years_min} ani`, ok: lo != null && lo >= p.years_min, src: "Profil",
      note: c.years ? `în profil: ${c.years}` : "nu e în profil" });
  }
  if (p.car.includes("permis")) rows.push({ label: "Permis B", ok: !!c.driving, src: "Profil" });
  const ans = c.answers ?? null;
  if (p.car.includes("proprie")) rows.push({ label: "Mașină proprie", ok: ans ? ans._car === "da" : null, src: "Răspuns", note: ans ? undefined : "întrebare la aplicare" });
  for (const q of p.questions) {
    if (q.type !== "yesno" || !q.expected) continue;
    rows.push({ label: q.text, ok: ans ? ans[q.id] === q.expected : null, src: "Răspuns", note: ans ? undefined : "întrebare la aplicare" });
  }
  for (const s of p.specs_plus) if (!p.specs_req.includes(s)) rows.push({ label: `${s}, un plus`, ok: c.legit && c.specs.includes(s), src: "Tablou", plus: true });
  const req = rows.filter((r) => !r.plus && r.ok !== null);
  return { rows, met: req.filter((r) => r.ok).length, total: req.length };
}

/** Who may see an ad: one that asks for an ANEVAR membership card only the valuers (with a card in the account). */
export const visibleTo = (p: Pick<JobPost, "anevar_kind">, legit: boolean) => legit || p.anevar_kind !== "titular";

/** The application as the candidate sees it: a simple status (the firm's internal stages stay internal). */
export function candStatus(a: { stage: string; seen_at: string | null; hire_state?: string | null; interview_at?: string | null }) {
  if (a.stage === "retras") return { label: "Retrasă", step: -1, tone: "muted" as const };
  if (a.stage === "respins" || a.stage === "inchis") return { label: "Cerere închisă", step: 4, tone: "muted" as const };
  if (a.stage === "angajat") return { label: a.hire_state === "accepted" ? "Ai intrat în birou" : a.hire_state === "declined" ? "Invitație refuzată" : "Invitație în birou", step: 4, tone: "ok" as const };
  if (a.stage === "interviu") return { label: "Interviu", step: 3, tone: "gold" as const };
  if (a.stage === "discutie" || a.stage === "oferta") return { label: "În discuție", step: 2, tone: "gold" as const };
  return a.seen_at ? { label: "Văzută", step: 1, tone: "" as const } : { label: "Trimisă", step: 0, tone: "" as const };
}
export const CAND_STEPS = ["Trimisă", "Văzută", "În discuție", "Interviu", "Răspuns"];

/** The polite answer at rejection: the reason only changes the sentence, it is never shown as a label. */
export function rejectText(kind: RejectKind, title: string, firm: string, personal?: string | null) {
  const first = `Mulțumim pentru interesul arătat postului „${title}”.`;
  const mid = kind === "ocupat" ? `Postul a fost ocupat între timp.` : kind === "profil" ? `${firm} caută pentru acest post un profil diferit de al tău.` : `${firm} a mers mai departe cu alt candidat.`;
  return [first, mid, personal?.trim() || "", "Îți dorim succes!"].filter(Boolean).join(" ");
}

/** The interview card's line: "luni 8 dec., 11:00 · La birou, Str. … · 45 de minute". */
export function interviewText(m: { date: string; time: string; dur?: number; place_kind?: string; place?: string | null }) {
  const day = new Date(`${m.date}T12:00:00Z`).toLocaleDateString("ro-RO", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });
  const where = [INTERVIEW_PLACES[(m.place_kind ?? "birou") as keyof typeof INTERVIEW_PLACES] ?? "", m.place?.trim() || ""].filter(Boolean).join(", ");
  return `${day}, ${m.time}${where ? ` · ${where}` : ""}${m.dur ? ` · ${m.dur} de minute` : ""}`;
}

/** Today in Romania, YYYY-MM-DD. */
export const todayRoJ = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Bucharest" });
export const dmShort = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" });
