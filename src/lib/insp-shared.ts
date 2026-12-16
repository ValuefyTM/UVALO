// Inspecții: types, statuses and the UVALO default templates, shared by the pages (browser) and the server.

export type QKind = "one" | "many" | "text" | "number" | "date" | "comp";
/** A follow-up of a composite question, asked only after a given answer (e.g. „Branșat” → „Apometru montat”). */
export type SubKind = "one" | "many" | "text" | "number";
export type SubQ = { id: string; t: string; kind: SubKind; options?: string[]; unit?: string };
/**
 * A question. "comp" (composite) = one choice whose answers can ask follow-ups (`sub`, by answer); the choice is kept at
 * answers[id], each follow-up at answers["id.subId"].
 */
export type Question = { id: string; t: string; kind: QKind; options?: string[]; def?: string; unit?: string; req?: boolean; pdf?: boolean; photo?: boolean; sub?: Record<string, SubQ[]> };
export type Group = { id: string; name: string; qs: Question[] };
/**
 * `rooms` = the sheet asks the finishes of each room (floor, walls, ceiling, state); off by default, turned on in the sheet editor.
 * `photos` = the photo groups the sheet suggests (else the ones of the property type).
 */
export type Template = { groups: Group[]; rooms?: boolean; photos?: string[] };

export const QKIND_LABEL: Record<QKind, string> = { one: "Alegere unică", many: "Alegere multiplă", text: "Text", number: "Număr", date: "Dată", comp: "Compusă (întrebări după răspuns)" };
export const SUBKIND_LABEL: Record<SubKind, string> = { one: "Alegere unică", many: "Alegere multiplă", text: "Text", number: "Număr" };
export const subKey = (q: Pick<Question, "id">, s: Pick<SubQ, "id">) => `${q.id}.${s.id}`;

/** A composite answer on one line: „Branșat · Apometru montat: Da”. */
export function compSummary(q: Question, answers: Record<string, string | string[] | undefined>) {
  const v = answers[q.id];
  if (typeof v !== "string" || !v) return "";
  const parts = (q.sub?.[v] ?? []).map((s) => {
    const a = answers[subKey(q, s)];
    const t = Array.isArray(a) ? a.join(", ") : a;
    return t ? `${s.t}: ${t}${s.unit ? ` ${s.unit}` : ""}` : "";
  }).filter(Boolean);
  return [v, ...parts].join(" · ");
}

export type Status = "prog" | "plan" | "lucru" | "gata" | "pred";
export const STATUS: Record<Status, { label: string; fg: string; bg: string }> = {
  prog: { label: "De programat", fg: "#8A5A00", bg: "#FBEBD0" },
  plan: { label: "Programată", fg: "#1D3F6E", bg: "#E4ECF7" },
  lucru: { label: "În lucru", fg: "#7A3A12", bg: "#F6E3D5" },
  gata: { label: "Finalizată", fg: "#2F4A0E", bg: "#E3EFD3" },
  pred: { label: "Predată", fg: "#4A423A", bg: "#EEE8DC" },
};
export const STATUSES = Object.keys(STATUS) as Status[];

/** The property types that have sheets (the standard ones first, then the person's own types, alphabetically). */
export function typesOf(list: (string | null | undefined)[]) {
  const set = [...new Set(list.filter((x): x is string => !!x && !!x.trim()))];
  return [...PROP_TYPES.filter((p) => set.includes(p)), ...set.filter((p) => !PROP_TYPES.includes(p)).sort((a, b) => a.localeCompare(b, "ro"))];
}
export const PROP_TYPES = ["Apartament", "Casă", "Teren", "Spațiu comercial / Hală", "Accesoriu (parcare, garaj, boxă)", "Bun mobil (autovehicul, utilaj)"];
/** A movable good (car, van, machine): no rooms, its own photo groups. */
export const isMovable = (propType: string | null | undefined) => /bun mobil|autovehicul|autoturism|autoutilitar|utilaj|motoscuter|vehicul/i.test(propType ?? "");
export const CONTACT_ROLES = ["Proprietar", "Client", "Chiriaș", "Agent imobiliar", "Altă persoană"];
/** Who does it. `coleg` = a colleague linked in Inspecții → Colegi asociați (chosen in the same list as the office's people; stored apart). */
export const ASSIGN_LABEL = { me: "Eu", office: "Cineva din birou", coleg: "Un coleg asociat", collab: "Un coleg din Colaborări" } as const;

/** The inspection's property type → the Colaborări `prop` of a post published from it (browser and server). */
export const propForPost = (propType: string | null | undefined) => {
  const p = propType ?? "";
  if (/apartament/i.test(p)) return "Apartament";
  if (/cas[ăa]|vil[ăa]/i.test(p)) return "Casă";
  if (/teren/i.test(p)) return "Teren";
  if (/birou/i.test(p)) return "Birouri";
  if (/industrial|hal[ăa]/i.test(p)) return "Industrial";
  if (/comercial|spa[țt]iu/i.test(p)) return "Comercial";
  if (/mobil|autovehicul|utilaj/i.test(p)) return "Bunuri mobile";
  return "";
};
export type AssignKind = keyof typeof ASSIGN_LABEL;

/** Inspection list row (the list, map and calendar views). */
export type InspRow = {
  id: string; code: string; status: Status; address: string; prop_type: string | null; cad_nr: string | null; lat: number | null; lng: number | null;
  contact_name: string | null; scheduled_at: string | null; duration_min: number; created_by: string; owner_name: string; assignee_id: string | null;
  org_id?: string | null; assign_state?: string | null; org_name?: string | null; place?: "home" | "collab"; firm?: string | null; ro?: number; owner_av?: number; assignee_av?: number; assignee_name: string | null; assignee_kind: AssignKind; finished_at: string | null; photos: number; test: number; redo_note?: string | null;
  /** phone: the name of the colleague who prepared it, when it came from an associated colleague or from a Colaborări post (not from a firm) */
  peer?: string | null;
  /** the list on the web: an active Colaborări post looks for a colleague for it — how many colleagues asked for details */
  post_n?: number | null;
  redo_prev_at?: string | null; redo_keep_sig?: number; signed_name?: string | null; signed_at?: string | null;
  /** the sheet as a record of the property: number and date given when it starts being filled in; rev = +1 at each deletion */
  sheet_no?: string | null; sheet_at?: string | null; sheet_rev?: number;
};

/* ---------- the UVALO sheets: the same structure as the VALUEFY inspection form (v2, October 2026) ---------- */

type QOpt = Partial<Question>;
const q = (id: string, t: string, kind: QKind, options?: string[], more: QOpt = {}): Question => ({ id, t, kind, ...(options ? { options } : {}), req: false, pdf: true, ...more });
const one = (id: string, t: string, options: string[], more?: QOpt) => q(id, t, "one", options, more);
const many = (id: string, t: string, options: string[], more?: QOpt) => q(id, t, "many", options, more);
const num = (id: string, t: string, unit?: string, more?: QOpt) => q(id, t, "number", undefined, { ...(unit ? { unit } : {}), ...more });
const txt = (id: string, t: string, more?: QOpt) => q(id, t, "text", undefined, more);

const STARE = ["Foarte bună", "Bună", "Satisfăcătoare", "Deteriorată"];
const FINISAJ = ["Superioare", "Medii-superioare", "Medii", "Medii-inferioare", "Inferioare"];
const DA_NU = ["Da", "Nu"];
const VECINATATI = ["Deosebit de favorabile", "Civilizate", "Aspect dezolant"];
const FINISAJ_EXT = ["Termosistem", "Tencuială decorativă", "Placaj", "Tencuială simplă", "Neterminat"];
const USA_EXT = ["Metalică / antiefracție", "PVC", "Lemn", "Aluminiu"];
const USI_INT = ["MDF / celular", "Lemn masiv", "PVC", "Sticlă"];
const TAMPLARIE = ["PVC cu termopan", "Aluminiu cu termopan", "Lemn stratificat", "Lemn simplu"];
const DRUM = ["Asfalt", "Pavat", "Pietruit", "De pământ"];

/** Utility connections (composite, as in the VALUEFY sheet): connected → meter fitted; not connected → distance to the network. */
const util = (id: string, t: string, meter?: string): Question => q(id, t, "comp", ["Branșat", "Nebranșat"], { sub: {
  ...(meter ? { Branșat: [{ id: "meter", t: meter, kind: "one", options: ["Da", "Nu"] }] } : {}),
  Nebranșat: [{ id: "dist", t: "Distanța până la rețea", kind: "number", unit: "ml" }],
} });
const UTILS = (power = "Curent electric", powerMeter = "Contor electric montat") => [util("water", "Apă", "Apometru montat"), util("sewer", "Canalizare"), util("gas", "Gaz", "Contor gaz montat"), util("power", power, powerMeter)];

/** First group of every sheet: where the property is (banks ask for position, zone type, transport and flood risk). */
const amplasament = (extra: Question[] = [], neighbours: Question = one("neighbourhood", "Vecinătăți", VECINATATI)): Group => ({ id: "amplasament", name: "Amplasament și zonă", qs: [
  one("locality_position", "Poziția în localitate", ["Central", "Semicentral", "Median", "Periferic", "Izolat / extravilan"]),
  one("zone_type", "Tipul zonei", ["Rezidențial", "Mixt rezidențial-comercial", "Comercial", "Industrial", "Agricol"]),
  neighbours,
  ...extra,
  many("public_transport", "Transport public în zonă", ["Autobuz", "Troleibuz", "Tramvai", "Metrou", "Maxi-taxi", "Tren", "Nu există"]),
  num("transport_distance_m", "Distanța până la stația de transport public", "m"),
  one("flood_risk", "Risc de inundație vizibil", ["Fără risc vizibil", "Aproape de râu / canal, cu dig", "Aproape de râu / canal, fără dig", "Urme de băltire / inundații"]),
  num("water_body_distance_m", "Distanța până la cel mai apropiat râu / canal", "m"),
] });

const RESIDENTIAL_EXTRA = [
  many("telecom", "Telecomunicații", ["Internet / cablu", "Telefon fix", "Nu există"]),
  many("renewables", "Surse regenerabile", ["Panouri fotovoltaice", "Panouri solare apă caldă", "Pompă de căldură", "Nu există"]),
  num("thermal_renovation_year", "Anul renovării termice (dacă e cazul)"),
];

/** Last group of every sheet: what the inspector found compared with the documents. */
const constatari = (occupancy = true): Group => ({ id: "constatari", name: "Constatări", qs: [
  one("inspection_scope", "Tipul inspecției", ["Interior și exterior", "Doar exterior"]),
  ...(occupancy ? [one("occupancy", "Utilizarea la data inspecției", ["Locuit de proprietar", "Închiriat", "Nelocuit", "În construcție"])] : []),
  one("completed", "Construcție finalizată", DA_NU),
  num("completion_pct", "Grad de finalizare (dacă nu e finalizată)", "%"),
  many("doc_differences", "Diferențe față de acte", ["Nu există", "Construcții / anexe neintabulate", "Extindere sau supraetajare", "Compartimentare modificată", "Mansardă / pod amenajat", "Suprafață diferită de acte", "Altă destinație decât în acte"]),
  txt("doc_differences_notes", "Detalii diferențe"),
  many("defects", "Defecte vizibile", ["Nu sunt", "Infiltrații", "Igrasie / umezeală", "Mucegai", "Fisuri", "Tencuieli căzute", "Instalații degradate", "Azbest (învelitoare / plăci)"]),
  txt("notes", "Observații"),
] });

const APARTAMENT: Group[] = [
  amplasament([one("access_road", "Drum de acces", DRUM), one("parking", "Parcare", ["Loc propriu", "Stradă", "Garaj", "Lipsă"])]),
  { id: "cladire", name: "Clădirea", qs: [
    one("building_kind", "Tipul clădirii", ["Bloc de locuințe", "Casă / duplex", "Vilă"]),
    num("year_built", "An construcție"),
    txt("height_regime", "Regim de înălțime"),
    txt("floor", "Etaj"),
    one("structure", "Structură", ["Panouri mari prefabricate", "Cadre beton armat", "Zidărie portantă", "Metalică"]),
    one("foundation", "Fundație", ["Fundații continue de beton", "Radier general", "Fundații izolate", "Nu se cunoaște"]),
    one("walls", "Închideri", ["Cărămidă", "BCA", "Cărămidă și BCA", "Panouri prefabricate", "Bolțari"]),
    one("roof", "Acoperiș", ["Terasă", "Șarpantă de lemn", "Șarpantă metalică"]),
    one("roof_cover", "Învelitoare", ["Țiglă", "Tablă", "Bitum / membrană", "Azbociment"]),
    one("elevator", "Lift", DA_NU),
    one("thermal_insulation", "Clădire anvelopată termic", ["Da", "Parțial", "Nu"]),
    one("seismic_class", "Risc seismic (plăcuța clădirii)", ["Fără încadrare / neexpertizat", "Bulină roșie / clasa I", "Clasa II", "Clasa III", "Clasa IV"]),
    many("common_areas", "Spații comune", ["Hol / casa scării", "Lift", "Curte comună", "Loc de parcare", "Boxă", "Terasă comună", "Nu există"]),
    one("building_condition", "Starea clădirii", STARE),
  ] },
  { id: "apartament", name: "Apartamentul", qs: [
    num("rooms", "Număr camere"),
    num("usable_area", "Suprafață utilă măsurată", "m²"),
    num("bathrooms", "Băi"),
    one("layout", "Compartimentare", ["Decomandat", "Semidecomandat", "Nedecomandat", "Circular"]),
    one("balconies", "Balcon / logie / terasă", ["Nu", "1", "2", "3+", "Închis"]),
    num("balcony_area", "Suprafață balcoane / terase", "m²"),
    num("ceiling_height_m", "Înălțimea interioară", "m"),
    many("orientation", "Orientare", ["N", "S", "E", "V"]),
  ] },
  { id: "finisaje", name: "Finisaje", qs: [
    one("finish_level", "Nivelul finisajelor", FINISAJ),
    many("floors_rooms", "Pardoseli camere", ["Parchet", "Laminat", "Gresie", "Mozaic", "Dușumea lemn"]),
    many("floors_wet", "Pardoseli zone umede", ["Gresie", "Mozaic", "Ciment"]),
    many("wall_finish", "Pereți", ["Vopsea lavabilă", "Tapet", "Faianță", "Tencuieli simple"]),
    one("windows", "Tâmplărie exterioară", TAMPLARIE),
    one("entrance_door", "Ușa de intrare", USA_EXT),
    one("interior_doors", "Tâmplărie interioară", USI_INT),
    num("last_renovation", "Anul ultimei renovări"),
  ] },
  { id: "instalatii", name: "Instalații și branșamente", qs: [
    one("heating", "Încălzire", ["Centrală proprie pe gaz", "Termoficare", "Centrală de bloc", "Sobe", "Electric", "Pompă de căldură", "Fără sistem de încălzire"]),
    ...UTILS(),
    many("own_sources", "Surse proprii (apartament în casă)", ["Puț", "Fosă septică", "Rezervor GPL", "Nu există"]),
    ...RESIDENTIAL_EXTRA,
    one("installations_condition", "Starea instalațiilor", STARE),
    one("air_conditioning", "Climatizare", DA_NU),
  ] },
  constatari(),
];

const CASA: Group[] = [
  amplasament(),
  { id: "teren", name: "Terenul", qs: [
    num("land_area", "Suprafață teren", "m²"),
    num("frontage_m", "Front stradal", "m"),
    one("shape", "Formă", ["Regulată", "Neregulată"]),
    one("slope", "Planeitate", ["Plan", "Ușor înclinat", "Înclinat"]),
    many("fencing", "Împrejmuire", ["Gard beton", "Gard metalic", "Gard lemn", "Plasă", "Lipsă"]),
    one("access_road", "Drum de acces", DRUM),
  ] },
  { id: "constructie", name: "Construcția principală", qs: [
    txt("height_regime", "Regim de înălțime"),
    num("year_built", "An construcție"),
    num("last_renovation", "Anul modernizării / renovării majore"),
    num("rooms", "Număr camere"),
    num("bathrooms", "Băi"),
    num("usable_area", "Suprafață utilă măsurată", "m²"),
    num("built_area", "Suprafață construită la sol", "m²"),
    num("balcony_area", "Suprafață terase / balcoane", "m²"),
    num("ceiling_height_m", "Înălțimea interioară", "m"),
    one("foundation", "Fundație", ["Fundații continue de beton", "Radier general", "Fundații izolate", "Fără fundație"]),
    one("structure", "Structură", ["Zidărie portantă cu centuri", "Cadre beton armat", "Lemn", "Metalică", "Chirpici / paiantă"]),
    one("walls", "Închideri", ["Cărămidă", "BCA", "Cărămidă și BCA", "Bolțari", "Lemn"]),
    one("roof", "Acoperiș", ["Șarpantă de lemn", "Șarpantă metalică", "Terasă"]),
    one("roof_cover", "Învelitoare", ["Țiglă", "Tablă", "Bitum", "Azbociment"]),
    one("building_condition", "Starea construcției", STARE),
  ] },
  { id: "finisaje", name: "Finisaje", qs: [
    one("finish_level", "Nivelul finisajelor", FINISAJ),
    one("exterior_finish", "Finisaj exterior", FINISAJ_EXT),
    many("floors_rooms", "Pardoseli camere", ["Parchet", "Gresie", "Laminat", "Marmură", "Dușumea lemn", "Ciment"]),
    many("floors_wet", "Pardoseli zone umede", ["Gresie", "Mozaic", "Ciment"]),
    many("wall_finish", "Pereți", ["Vopsea lavabilă", "Tapet", "Faianță", "Tencuieli simple"]),
    one("windows", "Tâmplărie exterioară", TAMPLARIE),
    one("entrance_door", "Ușa de intrare", USA_EXT),
    one("interior_doors", "Tâmplărie interioară", USI_INT),
  ] },
  { id: "instalatii", name: "Instalații și branșamente", qs: [
    one("heating", "Încălzire", ["Centrală pe gaz", "Pompă de căldură", "Combustibil solid", "Sobe", "Electric", "Fără sistem de încălzire"]),
    ...UTILS(),
    many("own_sources", "Surse proprii", ["Puț", "Fosă septică", "Rezervor GPL", "Generator", "Nu există"]),
    ...RESIDENTIAL_EXTRA,
    one("installations_condition", "Starea instalațiilor", STARE),
  ] },
  { id: "anexe", name: "Anexe", qs: [many("annexes", "Anexe pe teren", ["Garaj", "Magazie", "Foișor", "Piscină", "Nu există"])] },
  constatari(),
];

const TEREN: Group[] = [
  amplasament([one("access_road", "Drum de acces", ["Asfalt", "Pietruit", "De pământ", "Fără acces direct"])],
    many("surroundings", "Vecinătăți", ["Rezidențial", "Agricol", "Industrial", "Comercial"])),
  { id: "incadrare", name: "Încadrare", qs: [
    num("land_area", "Suprafață măsurată", "m²"),
    one("urban_zone", "Încadrare", ["Intravilan", "Extravilan"]),
    one("land_use", "Categorie de folosință", ["Curți-construcții", "Arabil", "Pășune", "Livadă", "Vie", "Pădure"]),
    many("urban_docs", "Documente de urbanism", ["PUG", "PUZ aprobat", "Certificat de urbanism", "Nu se cunosc"]),
  ] },
  { id: "configuratie", name: "Configurație", qs: [
    one("shape", "Formă", ["Regulată", "Neregulată"]),
    num("frontage_m", "Front stradal", "m"),
    num("street_fronts", "Număr de deschideri la stradă"),
    num("depth_m", "Adâncime", "m"),
    one("slope", "Planeitate", ["Plan", "Ușor înclinat", "Înclinat"]),
    many("fencing", "Împrejmuire", ["Gard", "Parțială", "Lipsă"]),
    many("land_improvements", "Îmbunătățiri", ["Pavaje / alei", "Platforme betonate", "Drenaje", "Nu există"]),
    many("easements", "Rețele care traversează terenul", ["Linie electrică aeriană", "Conducte / rețele subterane", "Drum de servitute", "Nu există vizibile"]),
  ] },
  { id: "bransamente", name: "Branșamente", qs: UTILS("Curent electric", "Contor electric montat (firidă)") },
  { id: "constructii", name: "Construcții pe teren", qs: [one("land_constructions", "Construcții pe teren", ["Nu există", "Provizorii", "De demolat", "În construcție"])] },
  { id: "constatari", name: "Constatări", qs: [
    one("inspection_scope", "Tipul inspecției", ["La fața locului", "Doar de la limita terenului"]),
    many("doc_differences", "Diferențe față de acte", ["Nu există", "Construcții neintabulate", "Suprafață / limite diferite de acte", "Altă folosință decât în acte"]),
    txt("doc_differences_notes", "Detalii diferențe"),
    txt("notes", "Observații"),
  ] },
];

const COMERCIAL: Group[] = [
  amplasament([
    one("road_access", "Acces rutier", ["Drum național", "Drum județean", "Stradă", "Drum de exploatare"]),
    one("visibility", "Vizibilitate de la drum", ["Ridicată", "Medie", "Redusă"]),
    num("yard_area", "Curte / parcare", "m²"),
  ]),
  { id: "spatiu", name: "Spațiul", qs: [
    one("use_type", "Destinație", ["Comercial stradal", "Birouri", "Hală de producție", "Depozit / logistică", "Turism / cazare"]),
    num("built_area", "Suprafață construită", "m²"),
    num("usable_area", "Suprafață utilă", "m²"),
    num("clear_height_m", "Înălțime liberă", "m"),
    txt("height_regime", "Regim de înălțime"),
    num("year_built", "An construcție"),
    one("occupancy", "Utilizare curentă", ["Ocupat de proprietar", "Închiriat", "Liber"]),
  ] },
  { id: "constructie", name: "Construcția", qs: [
    one("structure", "Structură", ["Metalică", "Beton armat prefabricat", "Cadre beton armat", "Zidărie"]),
    one("walls", "Închideri", ["Panouri sandwich", "Zidărie", "Tablă cutată", "Pereți cortină"]),
    one("roof", "Acoperiș", ["Panouri sandwich", "Tablă", "Terasă"]),
    one("floor_type", "Pardoseală", ["Beton elicopterizat", "Rășină epoxidică", "Gresie", "Mochetă / PVC"]),
    many("logistics", "Uși, rampe, echipamente", ["Uși secționale", "Rampe de încărcare", "Acces TIR", "Pod rulant"]),
    one("building_condition", "Starea construcției", STARE),
  ] },
  { id: "instalatii", name: "Instalații și branșamente", qs: [
    one("heating", "Încălzire", ["Aeroterme pe gaz", "Centrală termică", "Pompă de căldură", "Termoficare", "Fără"]),
    ...UTILS("Curent electric (trifazic)"),
    num("power_kw", "Putere electrică", "kW"),
    many("renewables", "Surse regenerabile", ["Panouri fotovoltaice", "Pompă de căldură", "Nu există"]),
    many("fire_safety", "Siguranță la incendiu", ["Hidranți", "Sprinklere", "Detecție incendiu", "Avizat ISU"]),
  ] },
  { id: "birouri", name: "Birouri și anexe", qs: [
    num("offices_area", "Birouri incluse", "m²"),
    one("offices_finish", "Finisaje birouri", ["Superioare", "Medii", "Inferioare", "Nu există"]),
    one("sanitary", "Grupuri sanitare / vestiare", DA_NU),
  ] },
  constatari(false),
];

const ACCESORIU: Group[] = [
  { id: "accesoriu", name: "Accesoriul", qs: [
    one("acc_kind", "Tip", ["Loc de parcare subteran", "Loc de parcare suprateran", "Garaj", "Boxă / debara"]),
    txt("acc_ident", "Număr / identificare"),
    txt("acc_level", "Nivel"),
    num("acc_area", "Suprafață măsurată", "m²"),
    one("acc_cover", "Acoperire", ["Închis", "Acoperit, deschis", "Descoperit"]),
    many("acc_access", "Acces", ["Rampă auto", "Lift auto", "Lift", "Scări", "Direct din curte / stradă", "Telecomandă / barieră"]),
    one("acc_condition", "Stare", STARE),
  ] },
  { id: "obs", name: "Observații", qs: [txt("notes", "Observații")] },
];

const BUN_MOBIL: Group[] = [
  { id: "identificare", name: "Identificare", qs: [
    txt("make", "Marca", { req: true }), txt("model", "Model", { req: true }), num("year", "An fabricație", undefined, { req: true }),
    txt("plate", "Nr. înmatriculare"), txt("vin", "Serie șasiu (VIN)", { req: true }), num("mileage", "Kilometraj / ore funcționare", "km"),
    one("fuel", "Combustibil", ["Benzină", "Motorină", "GPL", "Hibrid", "Electric", "Altul"]), one("gearbox", "Cutie de viteze", ["Manuală", "Automată"]),
    txt("color", "Culoare"),
  ] },
  { id: "stare", name: "Stare tehnică", qs: [
    one("body", "Caroserie", STARE, { req: true }), one("interior", "Interior", STARE, { req: true }), one("engine", "Motor / funcționare", ["Pornește și funcționează", "Pornește cu probleme", "Nu pornește", "Neverificat"], { req: true }),
    one("tyres", "Anvelope", STARE), many("equipment", "Dotări", ["Climatizare", "Navigație", "Senzori parcare", "Cameră marșarier", "Scaune încălzite", "Cârlig remorcare"]),
    txt("damages", "Degradări vizibile"),
  ] },
  { id: "obs", name: "Observații", qs: [txt("notes", "Observații")] },
];

/** The UVALO templates (read-only; a person or a firm duplicates one to change it). */
export const UVALO_TEMPLATES: { key: string; name: string; prop: string; tpl: Template }[] = [
  { key: "apartament", name: "Template UVALO", prop: "Apartament", tpl: { groups: APARTAMENT } },
  { key: "casa", name: "Template UVALO", prop: "Casă", tpl: { groups: CASA } },
  { key: "teren", name: "Template UVALO", prop: "Teren", tpl: { groups: TEREN } },
  { key: "comercial", name: "Template UVALO", prop: "Spațiu comercial / Hală", tpl: { groups: COMERCIAL } },
  { key: "accesoriu", name: "Template UVALO", prop: "Accesoriu (parcare, garaj, boxă)", tpl: { groups: ACCESORIU } },
  { key: "bun-mobil", name: "Template UVALO", prop: "Bun mobil (autovehicul, utilaj)", tpl: { groups: BUN_MOBIL } },
];

/** Rooms of the floor survey (releveu), described at the visit: the same lists as the VALUEFY sheet. */
export const ROOM_FIELDS = {
  floor: { label: "Pardoseală", opts: ["Parchet", "Laminat", "Gresie", "Mozaic", "Dușumea lemn", "Ciment", "Mochetă / PVC"] },
  walls: { label: "Pereți", opts: ["Vopsea lavabilă", "Faianță", "Tapet", "Tencuieli simple", "Lambriu", "Neterminat"] },
  ceiling: { label: "Plafon", opts: ["Vopsea lavabilă", "Gips-carton", "Tavan fals", "Lambriu", "Tencuială simplă"] },
  state: { label: "Stare", opts: STARE },
} as const;

/** Rooms filled in on every inspection of a building when the floor survey gave none (replaced by "Preia din RLV"). */
export const STANDARD_ROOMS = ["Bucătărie", "Băi (spații umede)", "Dormitoare", "Living", "Alte dependințe"];
/** A room's finishes are complete when all four are chosen (floor, walls, ceiling, state). */
export const roomDone = (r: { floor?: string; walls?: string; ceiling?: string; state?: string }) => !!(r.floor && r.walls && r.ceiling && r.state);

/** The photo groups of a movable good. */
export const MOVABLE_PHOTOS = ["Exterior – față", "Exterior – spate", "Lateral stânga", "Lateral dreapta", "Interior / bord", "Kilometraj / ore", "Serie șasiu (VIN)",
  "Compartiment motor", "Anvelope / jante", "Degradări", "Documente (talon, CIV)", "Altele"];

/** Photo categories: the ones the sheet sets, else by the kind of property (the VALUEFY list); the rooms are added between them. */
export function photoCategories(propType: string | null | undefined, own?: string[] | null) {
  if (own?.length) return { before: own.filter((x) => x !== "Altele"), after: ["Altele"] };
  if (isMovable(propType)) return { before: MOVABLE_PHOTOS.filter((x) => x !== "Altele"), after: ["Altele"] };
  const t = (propType ?? "").toLowerCase();
  const land = t.startsWith("teren"), acc = t.startsWith("accesoriu"), home = /apartament|cas/.test(t) || !t;
  return {
    before: ["Exterior / fațadă", ...(land ? [] : ["Interior"]), ...(home ? ["Bucătărie", "Baie"] : [])],
    after: [...(acc ? [] : ["Accesorii (parcare, garaj, boxă)"]), "Instalații", "Contoare / branșamente", "Degradări", "Vecinătăți / acces", "Documente", "Altele"],
  };
}

/** Answers needed only in some cases (details, notes, completion %, distance to a network not connected) do not count towards completion. */
export const isOptional = (q: Question) => !q.req && (q.id === "notes" || q.id.endsWith("_notes") || q.id === "completion_pct");

export const qCount = (t: Template | null | undefined) => (t?.groups ?? []).reduce((s, g) => s + g.qs.length, 0);

/** A template read from storage, cleaned (unknown shapes are dropped, limits applied). */
export function cleanTemplate(v: unknown): Template {
  const g0 = (v && typeof v === "object" && Array.isArray((v as Template).groups) ? (v as Template).groups : []).slice(0, 30);
  const s = (x: unknown, m = 160) => (typeof x === "string" ? x.trim().slice(0, m) : "");
  return {
    ...((v as Template | null)?.rooms === true ? { rooms: true } : {}),
    ...(Array.isArray((v as Template | null)?.photos) && (v as Template).photos!.length
      ? { photos: [...new Set((v as Template).photos!.map((x) => s(x, 60)).filter(Boolean))].slice(0, 30) } : {}),
    groups: g0.map((g, gi) => ({
      id: s(g?.id, 40) || `g${gi + 1}`,
      name: s(g?.name, 80) || "Grup",
      qs: (Array.isArray(g?.qs) ? g.qs : []).slice(0, 60).map((x, qi) => {
        const kind: QKind = (["one", "many", "text", "number", "date", "comp"] as const).includes(x?.kind) ? x.kind : "text";
        const options = Array.isArray(x?.options) ? x.options.map((o: unknown) => s(o, 80)).filter(Boolean).slice(0, 30) : [];
        const sub: Record<string, SubQ[]> = {};
        if (kind === "comp" && x?.sub && typeof x.sub === "object") {
          for (const o of options) {
            const list = Array.isArray(x.sub[o]) ? x.sub[o] : [];
            const clean = list.slice(0, 8).map((y: Partial<SubQ>, yi: number) => {
              const k: SubKind = (["one", "many", "text", "number"] as const).includes(y?.kind as SubKind) ? (y!.kind as SubKind) : "text";
              const opts = Array.isArray(y?.options) ? y!.options.map((z) => s(z, 80)).filter(Boolean).slice(0, 20) : [];
              return { id: s(y?.id, 40).replace(/[^\w-]/g, "") || `s${yi + 1}`, t: s(y?.t) || "Întrebare", kind: k,
                ...(k === "one" || k === "many" ? { options: opts.length ? opts : ["Da", "Nu"] } : {}), ...(s(y?.unit, 12) ? { unit: s(y?.unit, 12) } : {}) };
            });
            if (clean.length) sub[o] = clean;
          }
        }
        return {
          id: s(x?.id, 40) || `${g?.id ?? "g"}q${qi + 1}`, t: s(x?.t) || "Întrebare", kind,
          ...(kind === "one" || kind === "many" || kind === "comp" ? { options } : {}),
          ...(kind === "comp" ? { sub } : {}),
          ...(s(x?.def, 80) ? { def: s(x?.def, 80) } : {}), ...(s(x?.unit, 12) ? { unit: s(x?.unit, 12) } : {}),
          req: !!x?.req, pdf: x?.pdf !== false, photo: !!x?.photo,
        };
      }),
    })),
  };
}

/** "2026-10-16T10:00" → "16.10.2026, 10:00" */
export function fmtWhen(s: string | null | undefined) {
  if (!s) return "—";
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
  return m ? `${m[3]}.${m[2]}.${m[1]}${m[4] ? `, ${m[4]}:${m[5]}` : ""}` : s;
}

/** The sheet's profile photo: the one chosen, else the first exterior photo, else the first photo. */
export function coverPhoto<F extends { id: string; kind: string; room: string | null }>(files: F[], coverId: string | null | undefined): F | null {
  const ph = files.filter((f) => f.kind === "photo");
  return ph.find((f) => f.id === coverId) ?? ph.find((f) => /^exterior/i.test(f.room ?? "")) ?? ph[0] ?? null;
}

/** Search without diacritics: "timisoara" finds "Timișoara"; ș (comma) and ş (cedilla) are the same letter. */
export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
