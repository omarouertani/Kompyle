import { fold } from "@/lib/experience-evidence";
import { foldTokens } from "./fold";
import occupations from "./lexicon/esco-occupations.json";

/**
 * Which trade a job title belongs to, and which trade a posting asks years in:
 * "Développeuse full-stack" covers "5 ans en développement web" although the
 * title never says "web development".
 *
 * Titles outside this list are looked up in the ESCO job titles, by ISCO group.
 */
interface Trade {
  id: string;
  /** The trade as a posting names it ("la vente", "sales", "Vertrieb"). Unaccented, lower case. */
  activity: RegExp;
  /** The trade as a job title names it. */
  title: RegExp;
  /** ISCO-08 groups, by prefix. */
  isco?: string[];
  /** Broader trades this one also proves: web development is software development. */
  within?: string[];
}

const w = (body: string) => new RegExp(`(?<![a-z0-9])(?:${body})(?![a-z0-9])`);
const DEV = "developp?e(?:ur|use|r|rin)s?|developer|programme(?:ur|use|r)|programmer|entwickler(?:in)?";

const TRADES: Trade[] = [
  { id: "web", within: ["software"], activity: w("(?:developpement|programmation|applications?) web(?: et mobile)?|web (?:application )?(?:development|programming|applications?|apps?)|webentwicklung|web-entwicklung"), title: w(`(?:${DEV}) (?:web|full[- ]?stack|front[- ]?end|back[- ]?end)|(?:web|full[- ]?stack|front[- ]?end|back[- ]?end)[- ](?:software )?(?:${DEV}|engineer)|webentwickler(?:in)?|integrat(?:eur|rice) web|webmaster`) },
  { id: "frontend", within: ["web", "software"], activity: w("(?:developpement |modern |moderne )*front[- ]?end(?:[- ](?:development|entwicklung|engineering))?"), title: w(`(?:${DEV}) (?:front[- ]?end|full[- ]?stack)|(?:front[- ]?end|full[- ]?stack)[- ](?:software )?(?:${DEV}|engineer)`) },
  { id: "backend", within: ["web", "software"], activity: w("(?:developpement )?back[- ]?end(?:[- ](?:development|entwicklung|engineering))?"), title: w(`(?:${DEV}) (?:back[- ]?end|full[- ]?stack)|(?:back[- ]?end|full[- ]?stack)[- ](?:software )?(?:${DEV}|engineer)`) },
  { id: "mobile", within: ["software"], activity: w("(?:developpement|applications?) (?:mobiles?|android|ios)|(?:building )?(?:mobile|android|ios) (?:development|apps?|applications?)|app-entwicklung"), title: w(`(?:${DEV}) (?:mobile|android|ios|flutter)|(?:mobile|android|ios|flutter)[- ](?:app )?(?:${DEV}|engineer)`) },
  { id: "software", activity: w("developpement(?: (?:logiciels?|informatique|d'applications?))?|programmation|(?:software|application) (?:development|engineering)|programming|softwareentwicklung|software-entwicklung|anwendungsentwicklung"), title: w(`${DEV}|software engineer|ingenieure? (?:logiciels?|developpement|etudes et developpement)|softwareentwickler(?:in)?|anwendungsentwickler(?:in)?`), isco: ["2512", "2513", "2514"] },
  { id: "data", activity: w("data (?:science|analysis|analytics|engineering)|analyse (?:de |des )?donnees|science des donnees|datenanalyse"), title: w("data (?:scientist|analyst|engineer|ingenieur)|analyste (?:de )?donnees|datenanalyst(?:in)?"), isco: ["2120"] },
  { id: "nursing", activity: w("soins infirmiers|nursing|krankenpflege|gesundheits- und krankenpflege"), title: w("infirmi(?:er|ere)s?|(?:registered |staff |head )?nurse|krankenschwester|(?:gesundheits- und )?krankenpfleger(?:in)?|pflegefachkraft|pflegefach(?:mann|frau)"), isco: ["2221", "3221"] },
  { id: "care", activity: w("aide a (?:la personne|domicile)|soins aux personnes agees|gerontologie|(?:elderly |social |home )?care(?:giving)?|altenpflege|pflege"), title: w("aides?[- ]soignant(?:e|es|s)?|auxiliaire de vie(?: sociale)?|aide a domicile|(?:care|healthcare|home care) (?:assistant|worker)|carer|altenpfleger(?:in)?|pflegehelfer(?:in)?"), isco: ["5321", "5322"] },
  { id: "accounting", activity: w("(?:la )?comptabilite(?: generale)?|accounting|bookkeeping|(?:finanz)?buchhaltung|rechnungswesen"), title: w("(?:expert[- ]|aide[- ]|chef )?comptable(?: general| unique)?|(?:senior )?accountant|bookkeeper|(?:finanz|bilanz)?buchhalter(?:in)?"), isco: ["2411", "3313", "4311"] },
  { id: "sales", activity: w("(?:la )?vente|(?:le )?commerce|commercial|sales|selling|vertrieb|verkauf"), title: w("commercial(?:e)?|(?:technico|attache|ingenieure?)[- ]commercial(?:e)?|vendeu(?:r|se)|(?:inside |field )?sales (?:representative|manager|executive|associate|assistant|rep)|account (?:executive|manager)|business developer|vertriebsmitarbeiter(?:in)?|verkaufer(?:in)?|aussendienstmitarbeiter(?:in)?"), isco: ["3322", "2433", "5223", "1221"] },
  { id: "customer-service", activity: w("(?:la )?relation clients?|(?:le )?service clients?|customer (?:service|support|care)|kundenservice|kundenbetreuung|kundendienst"), title: w("(?:conseill(?:er|ere)|charge(?:e)?|technicien(?:ne)?|responsable) (?:de |du )?(?:relation |service |support )?clients?|teleconseill(?:er|ere)|customer (?:service|support|success|care) (?:representative|agent|advisor|specialist|manager|associate)|kundenbetreuer(?:in)?|kundenberater(?:in)?"), isco: ["4222", "4225"] },
  { id: "logistics", activity: w("(?:la )?logistique|(?:un |en )?entrepot|magasinage|preparation de commandes|warehous(?:e|ing)|logistics|order picking|lager(?:logistik)?|logistik"), title: w("prepara(?:teur|trice) de commandes|magasini(?:er|ere)|cariste|agent(?:e)? (?:logistique|d'entrepot|de quai)|(?:gestionnaire|responsable) (?:de stocks?|logistique|d'entrepot)|warehouse (?:operative|worker|associate|manager|supervisor)|(?:order )?picker|forklift (?:driver|operator)|lagerist(?:in)?|lagermitarbeiter(?:in)?|fachkraft fur lagerlogistik|staplerfahrer(?:in)?"), isco: ["4321", "9333", "8344"] },
  { id: "driving", activity: w("conduite|transport routier|driving|haulage|fahrpraxis"), title: w("chauffeu(?:r|se)(?:[- ]livreu(?:r|se))?|conduct(?:eur|rice) (?:routier|routiere|spl|pl|de bus)|livreu(?:r|se)|(?:lorry|truck|hgv|lgv|van|bus|delivery) driver|(?:lkw-?|berufskraft|bus)fahrer(?:in)?"), isco: ["8322", "8331", "8332"] },
  { id: "construction", activity: w("(?:le )?batiment|(?:la )?construction(?: industry)?|btp|travaux publics|(?:building|construction) (?:trade|sites?)|baugewerbe|bauwesen|hochbau|tiefbau"), title: w("macon(?:ne)?|couvreu(?:r|se)|plombi(?:er|ere)|carreleu(?:r|se)|charpenti(?:er|ere)|plaquiste|(?:chef|conduct(?:eur|rice)|directeur) (?:de |des )?(?:chantiers?|travaux)|ouvri(?:er|ere) (?:du batiment|btp)|site (?:manager|supervisor|foreman)|construction (?:worker|manager|supervisor)|bricklayer|plumber|roofer|carpenter|maurer(?:in)?|bauleiter(?:in)?|dachdecker(?:in)?|zimmer(?:er|mann)"), isco: ["711", "712", "9312", "9313", "3123", "1323"] },
  { id: "electrical", activity: w("(?:l')?electricite|electrical (?:work|installation)|elektroinstallation|elektrotechnik"), title: w("electricien(?:ne)?|electrician|elektriker(?:in)?|elektroniker(?:in)?"), isco: ["7411", "7412"] },
  { id: "cooking", activity: w("(?:la |en )?cuisine|cooking|(?:professional )?kitchens?|kuche"), title: w("cuisini(?:er|ere)|(?:second|chef(?:fe)?|commis|demi-chef) (?:de )?(?:cuisine|partie)|(?:sous |head |line |pastry )?chef|(?:line )?cook|koch|kochin"), isco: ["5120", "3434"], within: ["hospitality"] },
  { id: "hospitality", activity: w("(?:la )?restauration|(?:l')?hotellerie(?:[- ]restauration)?|hospitality|restaurants?|gastronomie|hotellerie"), title: w("serveu(?:r|se)|barman|barmaid|bartender|maitre d'hotel|receptionniste d'hotel|waiter|waitress|(?:hotel|front desk) receptionist|kellner(?:in)?|hotelfach(?:mann|frau)|restaurantfach(?:mann|frau)"), isco: ["5131", "5132", "4224"] },
  { id: "teaching", activity: w("(?:l')?enseignement|teaching|unterrichten|lehrtatigkeit|padagogik"), title: w("enseignant(?:e)?|professeur(?:e)?(?: des ecoles)?|institut(?:eur|rice)|format(?:eur|rice)|(?:maths? |english |science |primary |secondary |school )*teacher|lecturer|lehrer(?:in)?|lehrkraft"), isco: ["231", "232", "233", "234", "235"] },
  { id: "childcare", activity: w("petite enfance|garde d'enfants|childcare|early years|kinderbetreuung"), title: w("auxiliaire de puericulture|educat(?:eur|rice) de jeunes enfants|assistante? maternelle|nursery (?:nurse|worker|assistant)|erzieher(?:in)?"), isco: ["5311", "2342"] },
  { id: "administration", activity: w("(?:l')?assistanat|(?:le )?secretariat|(?:l')?administrati(?:f|on|ve)|administrative (?:work|support)|office administration|sachbearbeitung|buroorganisation"), title: w("assistante? (?:administrati(?:f|ve)|de direction|polyvalente?)|secretaire(?: medicale| de direction| juridique)?|(?:administrative|office|executive|personal) (?:assistant|administrator|manager)|secretary|sachbearbeiter(?:in)?|burokauf(?:mann|frau)|sekretar(?:in)?"), isco: ["3341", "3343", "3344", "4110", "4120"] },
  { id: "project-management", activity: w("(?:la )?gestion de projets?|(?:le )?pilotage de projets?|project management|projektmanagement|projektleitung"), title: w("(?:chef(?:fe)?|directeur|directrice|gestionnaire|responsable) (?:de )?projets?|project manager|projektleiter(?:in)?|projektmanager(?:in)?") },
  { id: "marketing", activity: w("(?:le )?marketing(?: digital)?|(?:digital |online)?marketing"), title: w("(?:charge(?:e)?|responsable|chef(?:fe)?) (?:de )?(?:produit |projet )?marketing|marketing (?:manager|specialist|assistant|executive|coordinator)|marketingmanager(?:in)?"), isco: ["2431"] },
  { id: "hr", activity: w("(?:les )?ressources humaines|recrutement|human resources|recruit(?:ing|ment)|personalwesen"), title: w("(?:charge(?:e)?|responsable|assistante?|gestionnaire) (?:de |des |du )?(?:rh|ressources humaines|recrutement|paie)|recrut(?:eur|euse)|recruiter|hr (?:manager|assistant|officer|business partner)|personalreferent(?:in)?"), isco: ["2423", "1212"] },
  { id: "security", activity: w("(?:la )?securite privee|surveillance|gardiennage|(?:private )?security (?:work|services)|sicherheitsdienst"), title: w("agent(?:e)? de (?:securite|surveillance)|security (?:guard|officer)|sicherheitsmitarbeiter(?:in)?"), isco: ["5414"] },
  { id: "cleaning", activity: w("(?:le )?nettoyage|(?:l')?entretien|cleaning|housekeeping|(?:gebaude)?reinigung"), title: w("agent(?:e)? (?:d'entretien|de nettoyage|de proprete)|femme de menage|valet de chambre|cleaner|housekeeper|reinigungskraft"), isco: ["9111", "9112"] },
];
const BY_ID = new Map(TRADES.map((t) => [t.id, t]));
const MAX_TITLE_WORDS = 5;

let titles: Map<string, Set<string>> | null = null;
function escoTitles(): Map<string, Set<string>> {
  if (titles) return titles;
  const map = new Map<string, Set<string>>();
  for (const row of occupations.rows as string[]) {
    const [group, ...labels] = row.split("|");
    for (const label of labels) map.set(label, (map.get(label) ?? new Set()).add(group));
  }
  titles = map;
  return map;
}

/** ISCO groups of the longest ESCO job title written in the text. */
function iscoGroups(text: string): Set<string> {
  const keys = foldTokens(text).map((t) => t.key);
  for (let n = Math.min(MAX_TITLE_WORDS, keys.length); n >= 1; n--) {
    for (let i = 0; i + n <= keys.length; i++) {
      const groups = escoTitles().get(keys.slice(i, i + n).join(" "));
      if (groups) return groups;
    }
  }
  return new Set();
}

const withParents = (ids: Iterable<string>): Set<string> => {
  const out = new Set<string>();
  for (const id of ids) { out.add(id); for (const p of BY_ID.get(id)?.within ?? []) out.add(p); }
  return out;
};

/** Trades a job title proves. Empty: the title is not recognised. */
export function tradesOfTitle(title: string): Set<string> {
  const text = fold(title);
  const named = TRADES.filter((t) => t.title.test(text)).map((t) => t.id);
  if (named.length) return withParents(named);
  const groups = [...iscoGroups(title)];
  // A label shared by several groups ("manager") says nothing.
  if (groups.length !== 1) return new Set();
  return withParents(TRADES.filter((t) => t.isco?.some((prefix) => groups[0].startsWith(prefix))).map((t) => t.id));
}

/** Words that narrow nothing: "un poste similaire", "la vente", "professional". */
const NEUTRAL = w("le|la|les|l|un|une|de|des|du|d|en|dans|comme|as|an?|the|in|of|der|die|das|den|dem|als|im|poste|postes|fonction|role|similaire|similar|professionnel(?:le)?|professional|industry|secteur|domaine|metier|experience|modern|moderne|minimum|et|and|und|ou|or|oder|building|h|f|m|w|x");

export interface AskedTrade {
  id: string;
  /** What the trade name leaves out: "b2b" in "vente B2B". The title alone cannot prove it. */
  qualifier: string;
}

/** Trade a posting asks years in, from its own words or from a job title ("comme cuisinier"). */
export function askedTrade(subject: string): AskedTrade | null {
  const text = fold(subject);
  let best: { id: string; found: string } | null = null;
  for (const t of TRADES) {
    for (const re of [t.activity, t.title]) {
      const found = re.exec(text)?.[0];
      if (found && (!best || found.length > best.found.length)) best = { id: t.id, found };
    }
  }
  if (!best) return null;
  const qualifier = text.replace(best.found, " ").replace(new RegExp(NEUTRAL.source, "g"), " ").replace(/[^a-z0-9+#]+/g, " ").trim();
  return { id: best.id, qualifier };
}
