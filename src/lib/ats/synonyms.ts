import { foldWord } from "./fold";

/**
 * Words that mean nearly the same thing at work, across French, English and
 * German. "Gestion des plannings" is close to "Organisation des horaires".
 *
 * Used only for wording no lexicon knows, only when EVERY word of the line has
 * a counterpart in one passage of the CV, and never for more than a partial match.
 * Keep out words with two trades' meanings ("caisse", "conduite", "stock").
 * Small multilingual embedding models were measured instead and rejected: they
 * rated "Permis C" / "permis B" closer than the pair above.
 */
const GROUPS = `
gestion gérer organisation organiser coordination coordonner pilotage piloter management manage managed managing organise organised organize organized organizing coordinate coordinated coordination verwaltung verwalten organisieren koordination koordinieren
planning plannings horaire horaires calendrier calendriers schedule schedules scheduling roster rota timetable dienstplan dienstpläne zeitplan
accueil accueillir réception recevoir orientation welcome welcomed greeting greeted reception empfang empfangen
patient patients malade malades résident résidents residents bewohner patienten
client clients clientèle usager usagers customer customers kunde kunden käufer
nettoyage nettoyer entretien propreté cleaning cleaned clean reinigung reinigen
locaux bureaux bâtiments premises offices facilities räume büros
repas menus plats cuisine meals dishes mahlzeiten speisen
préparation préparer élaboration élaborer prepare prepared preparing preparation planned planning vorbereitung vorbereiten zubereitung
relance relances relancer rappel rappels reminder reminders mahnung mahnungen
impayés impayé retard créances overdue unpaid outstanding offene
facture factures facturation invoice invoices invoicing billing rechnung rechnungen
rédaction rédiger écriture écrire writing wrote written drafting drafted verfassen schreiben
rapport rapports compte-rendu bilan bilans report reports reporting bericht berichte
réunion réunions meeting meetings besprechung besprechungen sitzungen
animation animer conduite mener lead led facilitated facilitating leiten moderation
formation former encadrement encadrer tutorat training trained mentoring mentored coaching coached schulung einarbeitung
équipe équipes collaborateurs team teams staff mitarbeiter
réclamation réclamations plainte plaintes litige litiges complaint complaints dispute disputes reklamation reklamationen beschwerde beschwerden
résolution résoudre traitement traiter resolve resolved resolution solve solved settle settled handle handled handling lösen gelöst bearbeiten bearbeitung
vérification vérifier contrôle contrôler inspection inspecter check checked checking inspect inspected inspection prüfen prüfung kontrolle
machine machines équipement équipements equipment maschinen anlagen
maintenance réparation réparer dépannage repair repaired repairs servicing wartung instandhaltung reparatur
sécurité prévention safety sicherheit arbeitsschutz
élève élèves pupils students schüler
cours leçon leçons lesson lessons class classes unterricht
achat achats approvisionnement approvisionnements commander purchasing purchased procurement ordered reordered einkauf beschaffung
livraison livraisons livrer expédition expéditions delivery deliveries shipping shipments lieferung versand
fournisseur fournisseurs prestataire prestataires supplier suppliers vendor vendors lieferant lieferanten
amélioration améliorer optimisation optimiser improve improved improvement optimise optimised optimize optimized verbesserung optimierung
analyse analyser étude étudier analysis analyse analyze analyzed auswertung auswerten
tests test essais essai testing tested testen
`.trim().split("\n").map((line) => [...new Set(line.split(/\s+/).map(foldWord))]);

const GROUPS_OF = new Map<string, number[]>();
GROUPS.forEach((words, i) => words.forEach((word) => GROUPS_OF.set(word, [...(GROUPS_OF.get(word) ?? []), i])));

/** The word itself or a near-synonym appears among the folded words of a passage. */
export function hasNearWord(word: string, passage: ReadonlySet<string>): boolean {
  return passage.has(word) || !!GROUPS_OF.get(word)?.some((i) => GROUPS[i].some((w) => passage.has(w)));
}
