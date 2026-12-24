import type { RequirementCategory } from "../types";

/**
 * Kompyle's own trade vocabulary (French, English, German).
 *
 * Every form of an entry is a STRICT synonym: finding one in the CV fully
 * satisfies a posting that uses another. Related but different things
 * ("soins palliatifs" and "gériatrie") are separate entries. When in doubt,
 * leave it out: an unknown line is shown "to check", a wrong synonym is a lie.
 *
 * Forms are compared after light folding (accents, plural, gender: see fold.ts).
 */
export interface OwnEntry {
  id: string;
  category: RequirementCategory;
  forms: string[];
  /** Personal quality: never called critical, and "to check" rather than "missing" when the CV does not say it. */
  soft?: boolean;
}

const parse = (category: RequirementCategory, rows: string, soft = false): OwnEntry[] =>
  rows.trim().split("\n").map((row) => {
    const forms = row.split("|").map((f) => f.trim()).filter(Boolean);
    return { id: `kw-${forms[0].toLowerCase()}`, category, forms, ...(soft ? { soft } : {}) };
  });

/** Tasks, methods and tools, by trade. */
const SKILLS = parse("skill", `
tests automatisés | automated tests | automated testing | test automation | automatisierte tests | testautomatisierung
tests unitaires | unit tests | unit testing | unittests
API REST | REST API | RESTful API | REST-Schnittstellen
intégration continue | continuous integration | CI/CD | déploiement continu
accessibilité web | web accessibility | WCAG | barrierefreiheit | accessibilité | accessibility
apprentissage automatique | machine learning | maschinelles lernen
R | langage R | RStudio
Go | Golang
Jetpack Compose
RabbitMQ
Elasticsearch
MLflow
dbt
Spring Boot
gouvernance des données | data governance | datenqualität und governance
visualisation de données | data visualization | data visualisation | datenvisualisierung
tableaux de bord | dashboards | dashboard
ventilation mécanique | mechanical ventilation | maschinelle beatmung | beatmung
pose de cathéters | cathéter | cathéters | cathétérisme | catheterisation | catheterization | catheter care | katheterisierung
perfusions | pose de perfusions | perfusion intraveineuse | infusion | infusions | intravenous infusion | infusionstherapie
hémodialyse | dialyse | haemodialysis | hemodialysis | dialysis | hämodialyse
prélèvements sanguins | prise de sang | prises de sang | bilan sanguin | phlebotomy | venepuncture | venipuncture | blutentnahme
injections | injection
pansements | pansement | wound care | wound dressing | wundversorgung | wundmanagement
administration de médicaments | administration des médicaments | distribution des médicaments | medication administration | administered medication | administering medication | medikamentengabe | medikamentenverabreichung
transmissions ciblées | transmission ciblée | transmissions infirmières
plan de soins | plans de soins | projet de soins | care plan | care plans | care planning | pflegeplanung
traçabilité des soins | dossier de soins | dossier patient informatisé
soins palliatifs | palliative care | palliativpflege | palliativversorgung
fin de vie | accompagnement de fin de vie | end of life care | sterbebegleitung
gérontologie | gériatrie | geriatrics | geriatric care | geriatrie
asepsie | règles d'asepsie | aseptic technique | asepsis | aseptisches arbeiten
instrumentation chirurgicale | instrumentation opératoire | surgical instrumentation
soins intensifs | réanimation | intensive care | intensivpflege | intensivmedizin
hygiène hospitalière | infection control | infection prevention | krankenhaushygiene
éducation thérapeutique | éducation thérapeutique du patient | patient education
surveillance des constantes | prise de constantes | constantes vitales | vital signs | vitalzeichen | überwachung von vitalzeichen
aide à la toilette | toilette | aide à l'hygiène | soins d'hygiène | personal care | grundpflege | körperpflege
aide aux repas | aide à la prise des repas | préparation des repas | préparation de repas | meal preparation | mahlzeitenzubereitung
lève-personne | lève-malade | soulève-personne | patient hoist | patientenlifter
manutention des personnes | gestes et postures | moving and handling | patient handling
maladie d'Alzheimer | Alzheimer | démence | dementia | dementia care | demenz
accompagnement des personnes âgées | personnes âgées | elderly care | care of the elderly | seniorenbetreuung | altenpflege
mobilisation | mobilisation des patients | mobilisierung
pflegedokumentation | documentation des soins | care documentation | nursing documentation
langue des signes | LSF | sign language | gebärdensprache
Makaton
safeguarding | protection de l'enfance | kinderschutz
tenue des dossiers | record keeping | recordkeeping | aktenführung
sage 100 | sage 100 comptabilité
Sage
Cegid
EBP
QuickBooks
Xero
NetSuite
DATEV
Lexware
Silae
DSN | déclaration sociale nominative
déclarations de TVA | déclaration de TVA | TVA | VAT returns | VAT return | umsatzsteuervoranmeldung | umsatzsteuererklärung
liasse fiscale | liasses fiscales | corporate tax return | steuererklärung
clôture mensuelle | clôtures mensuelles | arrêté mensuel | month-end close | month end closing | monatsabschluss
clôture annuelle | clôtures annuelles | year-end close | year end closing | jahresabschluss | jahresabschlüsse
bilan comptable | établissement du bilan | bilan | balance sheet | bilanzierung
compte de résultat | comptes de résultat | income statement | profit and loss | gewinn- und verlustrechnung
comptes annuels | statutory accounts | annual accounts
rapprochement bancaire | rapprochements bancaires | bank reconciliation | bankabstimmung
lettrage des comptes | lettrage
comptabilité fournisseurs | factures fournisseurs | accounts payable | kreditorenbuchhaltung
comptabilité clients | comptes clients | accounts receivable | debitorenbuchhaltung
comptabilité générale | tenue de la comptabilité | general ledger | general accounting | finanzbuchhaltung
comptabilité analytique | cost accounting | kostenrechnung
consolidation des comptes | consolidation | consolidated accounts | konzernabschluss
bulletins de paie | bulletin de paie | fiches de paie | gestion de la paie | établissement de la paie | payroll | payroll processing | lohnabrechnung | gehaltsabrechnung | lohn- und gehaltsabrechnung
droit social | droit du travail | employment law | labour law | arbeitsrecht
droit fiscal | fiscalité | tax law | taxation | steuerrecht
notes de frais | note de frais | expense reports | expenses management | reisekostenabrechnung
budgétisation | élaboration du budget | budgeting | budgetierung | budgetplanung
prévisions financières | forecasting | finanzplanung
contrôle de gestion | management control | controlling
facturation | invoicing | billing | rechnungsstellung | fakturierung
vérification des factures | contrôle des factures | invoice verification | invoice checking | rechnungsprüfung
IFRS
prospection | prospection commerciale | démarchage | lead generation | neukundengewinnung | kundenakquise | akquise
prospection téléphonique | cold calling | kaltakquise | telefonakquise
négociation | négociation commerciale | sales negotiation | negotiation | vertragsverhandlungen | verhandlungen | verhandlungsführung
fidélisation | fidélisation client | customer retention | kundenbindung
gestion de portefeuille clients | portefeuille clients | account management
démonstrations produit | démonstration de produits | product demos | product demonstrations | produktvorführung
angebotserstellung | élaboration de devis | rédaction de devis | quotation preparation
HubSpot
vente additionnelle | ventes additionnelles | upselling | up-selling | cross-selling | zusatzverkauf
accueil des clients | accueil client | accueil de la clientèle | customer reception | welcoming customers | kundenempfang
encaissement | tenue de caisse | cash handling | till operation | operated the till | kassieren | kassentätigkeit
mise en rayon | réassort | shelf stacking | shelf stocking | stock replenishment | regalpflege | warenverräumung
vitrine | tenue de la vitrine | window display | schaufenstergestaltung
merchandising | visual merchandising | marchandisage | warenpräsentation
relation client | relations clients | service client | service clientèle | customer service | customer care | customer relations | kundenservice | kundenbetreuung
conseil client | kundenberatung | customer advice
gestion des réclamations | traitement des réclamations | réclamations | complaint handling | complaints handling | handling complaints | handled complaints | reklamationsbearbeitung | beschwerdemanagement
appels entrants | réception d'appels | inbound calls | eingehende anrufe
appels sortants | émission d'appels | outbound calls | ausgehende anrufe
Zendesk
Freshdesk
Intercom
Doctolib
préparation de commandes | préparation des commandes | order picking | picking and packing | kommissionierung | kommissionieren
port de charges | port de charges lourdes | manutention manuelle | manual handling | heavy lifting | heben schwerer lasten
manutention
chargement et déchargement | chargement déchargement | loading and unloading | be- und entladen
gestion des stocks | gestion de stock | gestion des stock | stock management | stock control | inventory management | bestandsführung | lagerverwaltung
inventaire | inventaires | stock count | stock counts | stocktaking | inventur
réception des marchandises | réception de marchandises | goods receipt | goods-in | wareneingang
expédition | expéditions | dispatch | warenausgang | versand
bons de livraison | bon de livraison | delivery notes | lieferscheine
bons de commande | bon de commande | purchase orders | bestellscheine
arrimage | arrimage du chargement | load securing | ladungssicherung
planification des tournées | tournées de livraison | route planning | tourenplanung
douane | opérations douanières | dédouanement | customs clearance | zollabwicklung
scanner | lecteur code-barres | RF scanner | RF scanners | barcode scanner | handscanner
SAP
SAP MM
SAP FI
lecture de plans | lecture de plan | lire des plans | plan reading | reading blueprints | blueprint reading | technische zeichnungen lesen
coffrage | formwork | schalung
ferraillage | rebar | reinforcement work | bewehrung
maçonnerie | bricklaying | masonry | mauerwerk
pose de parpaings | montage de parpaings | blockwork
échafaudage | montage d'échafaudages | montage d'échafaudage | scaffolding | gerüstbau
travail en hauteur | travaux en hauteur | working at height | work at height | höhenarbeit | arbeiten in der höhe
soudure | soudage | welding | schweißen
plomberie | plumbing | sanitärinstallation
pompes à chaleur | pompe à chaleur | heat pump | heat pumps | wärmepumpen
entretien de chaudières | maintenance de chaudières | boiler maintenance | heizungswartung
dépannage | diagnostic de pannes | recherche de pannes | troubleshooting | fault finding | fehlersuche | störungsbehebung
domotique | home automation | smart home | gebäudeautomation
fibre optique | raccordement fibre | fibre optic | fiber optic | glasfaser
installation électrique | installations électriques | electrical installation | elektroinstallation
câblage | tirage de câbles | cabling | verkabelung
photovoltaïque | panneaux solaires | solar panels | photovoltaic | photovoltaik
KNX
métré | métrés | quantity surveying
ouvrages provisoires | temporary works
santé et sécurité | hygiène et sécurité | sécurité au travail | health and safety | arbeitssicherheit | arbeitsschutz
évaluation des risques | document unique | risk assessment | risk assessments | gefährdungsbeurteilung
gestion des sous-traitants | subcontractor management | managed subcontractors | nachunternehmersteuerung
HACCP | normes HACCP
hygiène alimentaire | food hygiene | food safety | lebensmittelhygiene
allergènes | allergen | allergens | allergen awareness | allergenmanagement
fiches techniques | fiche technique | recipe cards | rezepturen
coût matière | food cost | food costing | wareneinsatz
élaboration des menus | élaboration de menus | création de menus | menu planning | menu design | menüplanung
dressage | dressage des assiettes | plating
pâtisserie | pastry | konditorei
service en salle | service à table | table service | waiting tables | tischservice
port de trois assiettes | port de plateaux | port de plateau | carrying trays | tragen von tabletts
vins | conseil sur les vins | wine service | wine knowledge | weinkenntnisse
bar | cocktails | bartending
encadrer une brigade | encadrement de brigade | gestion de brigade | managing a brigade | brigade management | küchenleitung
check-in | check-in et check-out | check-in und check-out
réservations | gestion des réservations | reservations | reservierungen | reservierung
Opera PMS | Opera
gestion de classe | classroom management | behaviour management | behavior management | klassenführung
différenciation pédagogique | pédagogie différenciée | differentiated instruction | binnendifferenzierung
préparation des cours | préparation de cours | lesson planning | unterrichtsvorbereitung | unterrichtsplanung
supports pédagogiques | support pédagogique | teaching materials | learning materials | lehrmaterialien
ingénierie pédagogique | ingénierie de formation | instructional design
animation de formations | animation de formation | animer des formations | training delivery | schulungen durchführen
animation de groupes | animation de groupe | group facilitation | gruppenleitung
évaluation des élèves | évaluation des stagiaires | student assessment | leistungsbeurteilung
tableau numérique interactif | TNI | TBI | interactive whiteboard | interaktives whiteboard
besoins éducatifs particuliers | élèves à besoins particuliers | special educational needs | SEND | sonderpädagogischer förderbedarf
FLE | français langue étrangère | french as a foreign language
Qualiopi
Moodle
elternarbeit | relation avec les parents | relations avec les familles | rencontres avec les parents | elterngespräche | parents' evenings
sprachförderung | language support
Pack Office | Microsoft Office | MS Office | MS-Office | suite Office | Office 365 | Microsoft 365
gestion d'agenda | gestion des agendas | gestion d'agendas | tenue d'agenda | diary management | calendar management | managed diaries | terminkoordination | terminplanung | terminverwaltung
accueil téléphonique | standard téléphonique | telephone reception | switchboard | telefonzentrale
accueil physique | accueil des visiteurs | front desk | empfang von besuchern
comptes rendus | compte rendu | compte-rendu | comptes-rendus | rédaction de comptes rendus | prise de notes | minute taking | taking minutes | took minutes | meeting minutes | protokollführung
déplacements professionnels | organisation de déplacements | organisation des déplacements | organisation de voyages | travel arrangements | travel booking | business travel | international travel | reiseplanung | reiseorganisation
classement | archivage | filing | archiving | ablage | archivierung
saisie de données | data entry | datenerfassung | dateneingabe
courrier | gestion du courrier | traitement du courrier | mail handling | postbearbeitung
korrespondenz | correspondance | business correspondence
terminologie médicale | vocabulaire médical | medical terminology | medizinische terminologie
bestellabwicklung | gestion des commandes | suivi des commandes | order processing | order management | auftragsabwicklung
SharePoint
Notion
Asana
PowerPoint
Word | Microsoft Word
Outlook
gestion d'équipe | management d'équipe | encadrer une équipe | encadrement d'équipe | encadrement d'une équipe | gérer une équipe | team management | people management | managing a team | teamleitung | mitarbeiterführung
gestion de projet | gestion de projets | conduite de projet | project management | projektmanagement | projektleitung
gestion budgétaire | budget management | budgetverantwortung
`);

/** Permits, cards and training certificates. Driving licences and CACES are read by credentials.ts. */
const CERTIFICATIONS = parse("certification", `
SST | sauveteur secouriste du travail | PSC1 | premiers secours | first aid | first aid at work | ersthelfer | erste hilfe | erste hilfe am kind
AFGSU | attestation de formation aux gestes et soins d'urgence
BLS | basic life support
ACLS | advanced cardiac life support
habilitation électrique | habilitations électriques | electrical authorisation | elektrofachkraft
FIMO
FCO
FIMO FCO
carte conducteur | carte chronotachygraphe | tachograph card | driver card | fahrerkarte
ADR | ADR-Schein | formation ADR | ADR certificate | matières dangereuses | gefahrgutschein | gefahrgutführerschein
staplerschein | gabelstaplerschein | flurfördermittelschein | forklift licence | forklift license | forklift certificate | permis cariste
attestation de fluides frigorigènes | attestation fluides frigorigènes | attestation de capacité fluides | fluides frigorigènes | F-gas certificate | kälteschein
carte professionnelle | carte pro
carte VTC
SSIAP
permis d'exploitation
CSCS card | CSCS
SMSTS
NMC registration | NMC registered | NMC pin
QTS | qualified teacher status
ACCA
CIMA
NVQ Level 2 | NVQ 2
NVQ Level 3 | NVQ 3
CRPE
CAPES
BAFA
BAFD
BPJEPS
`);

/** Named diplomas: compared by name, because their level alone proves nothing. */
const DIPLOMAS = parse("education", `
diplôme d'État d'infirmier | diplôme d'État infirmier | DEI | infirmier diplômé d'État | diplôme d'infirmier | registered nurse | nursing degree | BSc nursing | gesundheits- und krankenpfleger | gesundheits- und krankenpflegerin | examinierte pflegefachkraft
diplôme d'État d'aide-soignant | DEAS | diplôme d'aide-soignant | aide-soignant diplômé
diplôme d'État d'accompagnant éducatif et social | DEAES | DEAVS | diplôme d'accompagnant éducatif et social
titre professionnel ADVF | ADVF | titre d'assistant de vie aux familles
diplôme d'État d'auxiliaire de puériculture | DEAP | auxiliaire de puériculture diplômée
diplôme d'État d'éducateur spécialisé | DEES
diplôme d'État d'éducateur de jeunes enfants | DEEJE
diplôme d'expertise comptable
DSCG
DCG
master MEEF | MEEF
PGCE
staatlich anerkannter erzieher | staatlich anerkannte erzieherin
`);

/** Personal qualities. */
const QUALITIES = parse("keyword", `
esprit d'équipe | travail en équipe | travail d'équipe | teamwork | team player | teamfähigkeit | teamgeist
rigueur | rigoureux | sorgfalt | sorgfältige arbeitsweise
autonomie | autonome | self-motivation | work independently | selbstständige arbeitsweise | eigeninitiative
organisation | sens de l'organisation | organisational skills | organizational skills | organisationstalent | organisationsgeschick
ponctualité | punctuality | pünktlichkeit
sens du relationnel | aisance relationnelle | qualités relationnelles | interpersonal skills | kontaktfreude
sens de l'écoute | écoute active | capacité d'écoute | active listening | einfühlungsvermögen
adaptabilité | capacité d'adaptation | adaptability | flexibilité | flexibility | flexibilität
dynamisme | dynamique
discrétion | confidentialité | confidentiality | discretion | diskretion
polyvalence | polyvalent | versatility
réactivité | réactif
résistance au stress | gestion du stress | stress management | belastbarkeit
sens du service | goût du service | service orientation | serviceorientierung
esprit d'initiative | sens de l'initiative | force de proposition | initiative
patience | geduld
orthographe | orthographe irréprochable | spelling
capacités rédactionnelles | aisance rédactionnelle | writing skills
`, true);

export const OWN_ENTRIES: readonly OwnEntry[] = [...DIPLOMAS, ...CERTIFICATIONS, ...SKILLS, ...QUALITIES];
