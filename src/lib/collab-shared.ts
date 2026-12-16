// Colaborări: constants shared by the page (browser) and the server.

export const COUNTIES = ["Alba", "Arad", "Argeș", "Bacău", "Bihor", "Bistrița-Năsăud", "Botoșani", "Brașov", "Brăila", "București", "Buzău", "Caraș-Severin",
  "Călărași", "Cluj", "Constanța", "Covasna", "Dâmbovița", "Dolj", "Galați", "Giurgiu", "Gorj", "Harghita", "Hunedoara", "Ialomița", "Iași", "Ilfov",
  "Maramureș", "Mehedinți", "Mureș", "Neamț", "Olt", "Prahova", "Satu Mare", "Sălaj", "Sibiu", "Suceava", "Teleorman", "Timiș", "Tulcea", "Vaslui",
  "Vâlcea", "Vrancea"];

/** The county seat: the base locality proposed at the first opening, from the county in the account. */
export const SEATS: Record<string, string> = {
  Alba: "Alba Iulia", Arad: "Arad", Argeș: "Pitești", Bacău: "Bacău", Bihor: "Oradea", "Bistrița-Năsăud": "Bistrița", Botoșani: "Botoșani", Brăila: "Brăila",
  Brașov: "Brașov", București: "București", Buzău: "Buzău", Călărași: "Călărași", "Caraș-Severin": "Reșița", Cluj: "Cluj-Napoca", Constanța: "Constanța",
  Covasna: "Sfântu Gheorghe", Dâmbovița: "Târgoviște", Dolj: "Craiova", Galați: "Galați", Giurgiu: "Giurgiu", Gorj: "Târgu Jiu", Harghita: "Miercurea Ciuc",
  Hunedoara: "Deva", Ialomița: "Slobozia", Iași: "Iași", Ilfov: "Buftea", Maramureș: "Baia Mare", Mehedinți: "Drobeta-Turnu Severin", Mureș: "Târgu Mureș",
  Neamț: "Piatra Neamț", Olt: "Slatina", Prahova: "Ploiești", Sălaj: "Zalău", "Satu Mare": "Satu Mare", Sibiu: "Sibiu", Suceava: "Suceava",
  Teleorman: "Alexandria", Timiș: "Timișoara", Tulcea: "Tulcea", Vâlcea: "Râmnicu Vâlcea", Vaslui: "Vaslui", Vrancea: "Focșani",
};

export const KINDS = { inspectie: "Inspecție", raport: "Raport + inspecție" } as const;
export type Kind = keyof typeof KINDS;
export const PROPS = ["Apartament", "Casă", "Teren", "Comercial", "Birouri", "Industrial", "Bunuri mobile"];
export const POST_SPECS = ["EPI", "EI", "EBM", "EIF"];
export const YEARS = ["Sub 2 ani", "2–5 ani", "5–10 ani", "Peste 10 ani"];
export const SKILL_SUGGESTIONS = ["Inspecții rezidențiale", "Proprietăți comerciale", "Proprietăți industriale", "Terenuri agricole", "Abordarea prin venit",
  "Rapoarte pentru bănci", "Expertize pentru instanță", "Utilaje și echipamente", "Studii de piață", "Releveu / AutoCAD"];

export type CollabMode = "off" | "test" | "on";
export const MODE_LABEL: Record<CollabMode, string> = { off: "Dezactivat", test: "Test", on: "Activ" };

/** "Cum a mers?" when a job is marked done: good counts as a recommendation; bad goes only to the UVALO team. */
export const RATINGS = { good: "Excelent, aș lucra din nou", ok: "Bine", bad: "Au fost probleme" } as const;
export type Rating = keyof typeof RATINGS;

/** Distance on the road, estimated: straight line × 1.25 (km). */
export function km(a: { lat: number | null; lng: number | null }, b: { lat: number | null; lng: number | null }) {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const r = (x: number) => (x * Math.PI) / 180, dLa = r(b.lat - a.lat), dLo = r(b.lng - a.lng);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.25;
}

/** "7,6 km" under 10 km, "62 km" above: the same on the web and on the phone. */
export const kmText = (d: number) => `${d < 10 ? String(Math.round(d * 10) / 10).replace(".", ",") : Math.round(d)} km`;
/** The distance from the base: "în localitate" when closer than 3 km; null without coordinates. */
export const distText = (d: number | null | undefined) => (d == null ? null : d < 3 ? "în localitate" : kmText(d));

/** Today in Romania, YYYY-MM-DD. */
export const todayRo = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Bucharest" });
const dm = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("ro-RO", { day: "numeric", month: "short", timeZone: "UTC" });
/** Days from today to the due date (negative = passed), or null without one. */
export const daysTo = (due: string | null, today = todayRo()) => (due ? Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 864e5) : null);

/**
 * The first name in a sentence ("Așteaptă răspunsul lui Claudiu"). Colaborări are between valuers, named as in the ANEVAR list,
 * "Surname Given names", so it is the second word ("Stan Claudiu Bogdan" → Claudiu); written in capitals → "Maria".
 */
export function givenName(name: string): string {
  const w = name.trim().split(/\s+/).filter(Boolean);
  const g = (w.length > 1 ? w[1] : w[0]) ?? name;
  return g === g.toLocaleUpperCase("ro") ? g.toLocaleLowerCase("ro").replace(/(^|-)(\p{L})/gu, (_, a: string, b: string) => a + b.toLocaleUpperCase("ro")) : g;
}

type MineLike = { status: string; created_at: string; requests: { status: string }[]; expire_asked_at?: string | null };
const OPEN = (s: string) => s === "active" || s === "inlucru";
/** My posts in the order they need me: the expiry question first, then new requests, then active / în lucru / archived, the newest first. */
export function byNeed<T extends MineLike>(mine: T[]): T[] {
  const asked = (p: T) => (p.expire_asked_at && OPEN(p.status) ? 1 : 0);
  const fresh = (p: T) => p.requests.filter((r) => r.status === "nou").length;
  const rank = (p: T) => ({ active: 0, inlucru: 1, archived: 2 } as Record<string, number>)[p.status] ?? 3;
  return [...mine].sort((a, b) => asked(b) - asked(a) || fresh(b) - fresh(a) || rank(a) - rank(b) || b.created_at.localeCompare(a.created_at));
}
/** My open posts (active / în lucru), in the same order (Home, the feed). */
export const openMine = <T extends MineLike>(mine: T[]): T[] => byNeed(mine.filter((p) => OPEN(p.status)));

/**
 * The due date on a card: urgent (colored) only up to 2 days ahead ("Termen mâine", "Termen în 2 zile"), otherwise the date in gray
 * ("Termen 19 dec."); after the date "Expiră curând" (the post archives itself if the author does not answer).
 */
export function dueInfo(due: string | null, today = todayRo()): { label: string; short: string; tone: "hot" | "late" | "" } {
  const n = daysTo(due, today);
  if (n == null || !due) return { label: "Fără termen", short: "Fără termen", tone: "" };
  if (n < 0) return { label: "Expiră curând", short: "Expiră curând", tone: "late" };
  if (n === 0) return { label: "Termen azi", short: "Azi", tone: "hot" };
  if (n === 1) return { label: "Termen mâine", short: "Mâine", tone: "hot" };
  if (n === 2) return { label: "Termen în 2 zile", short: "În 2 zile", tone: "hot" };
  return { label: `Termen ${dm(due)}`, short: dm(due), tone: "" };
}

/** A coverage zone, as saved in the profile (the parts that decide what is "in my zone"). */
export type ZoneLike = { available: number | boolean; kinds: string[]; county: string | null; zone_mode: string; lat: number | null; lng: number | null; radius: number; extra: string[] };

/** Whether a post falls in a zone: the home county (within the radius, or all of it), plus the extra counties. */
export function inZoneOf(p: { kind: string; county: string; lat: number | null; lng: number | null }, z: ZoneLike | null) {
  if (!z || !z.available || !z.kinds.includes(p.kind)) return false;
  if (z.county && p.county === z.county) {
    if (z.zone_mode === "judet") return true;
    const d = km(z, p);
    return d == null ? true : d <= z.radius; // no coordinates: the whole county counts
  }
  return z.extra.includes(p.county);
}

/** "Timiș, rază 80 km · plus Arad" / "Tot județul Timiș". */
export function zoneSummary(z: Pick<ZoneLike, "county" | "zone_mode" | "radius" | "extra"> & { city?: string | null; available?: number | boolean }) {
  if (z.available === 0 || z.available === false) return "Doar mă uit · fără notificări";
  const home = !z.county ? "Zonă nesetată" : z.zone_mode === "judet" ? `Tot județul ${z.county}` : `${z.city || z.county} · ${z.radius} km`;
  return `${home}${z.extra.length ? ` + ${z.extra.join(", ")}` : ""}`;
}
