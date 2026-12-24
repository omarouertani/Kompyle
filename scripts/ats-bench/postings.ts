import type { BenchCv, BenchPosting } from "./format";

/** Working postings: rules and lexicon are developed against these 40. */

const FR: Record<string, BenchCv> = {
  dev: { role: "Développeuse full-stack", exp: ["Développeuse full-stack | 02/2018 - 12/2024 | Développement d'interfaces React et TypeScript ; API Node.js et PostgreSQL ; Déploiement continu avec GitLab CI"], skills: "React, TypeScript, Node.js, PostgreSQL, Docker, Git", edu: ["Master informatique — Université Exemple"], langs: ["Français (natif)", "Anglais (C1)"] },
  data: { role: "Data scientist", exp: ["Data scientist | 01/2020 - 12/2024 | Modèles de prévision avec scikit-learn ; Pipelines Airflow ; Visualisation Tableau"], skills: "Python, SQL, scikit-learn, Airflow, Tableau", edu: ["Master Statistiques"], langs: ["Français (natif)", "Anglais (B2)"] },
  nurse: { role: "Infirmière", exp: ["Infirmière en réanimation | 09/2017 - 12/2024 | Surveillance des constantes ; Ventilation mécanique ; Pose de cathéters veineux ; Transmissions ciblées"], skills: "Prise en charge des urgences, perfusions, prélèvements", edu: ["Diplôme d'État d'infirmier — IFSI Exemple"], certs: "AFGSU 2", langs: ["Français (natif)"] },
  care: { role: "Auxiliaire de vie", exp: ["Auxiliaire de vie | 03/2018 - 12/2024 | Aide à la toilette ; Préparation des repas ; Accompagnement aux courses"], skills: "Aide aux repas, entretien du logement", edu: ["Diplôme d'État d'accompagnant éducatif et social"], certs: "Permis B, SST", langs: ["Français (natif)"] },
  accounting: { role: "Comptable", exp: ["Comptable unique | 01/2015 - 12/2024 | Clôture mensuelle ; Déclarations de TVA ; Liasse fiscale ; Lettrage des comptes clients"], skills: "Sage 100, Excel, comptabilité générale", edu: ["DCG"], langs: ["Français (natif)"] },
  sales: { role: "Commercial terrain", exp: ["Commercial B2B | 04/2017 - 12/2024 | Prospection téléphonique ; Négociation de contrats annuels ; Suivi du portefeuille dans Salesforce"], skills: "Prospection, négociation, Salesforce", edu: ["BTS NDRC"], certs: "Permis B", langs: ["Français (natif)", "Espagnol (B2)"] },
  service: { role: "Conseiller clientèle", exp: ["Téléconseiller | 05/2019 - 12/2024 | Traitement des réclamations ; Appels entrants ; Suivi des dossiers dans Zendesk"], skills: "Relation client, Zendesk, gestion des réclamations", edu: ["Bac pro commerce"], langs: ["Français (natif)", "Anglais (B1)"] },
  logistics: { role: "Préparateur de commandes", exp: ["Préparateur de commandes | 06/2019 - 12/2024 | Préparation au scanner ; Contrôle qualité des colis ; Conduite de transpalette électrique"], skills: "Préparation de commandes, gestion des stocks", certs: "CACES 1, permis B", langs: ["Français (natif)"] },
  driver: { role: "Chauffeur poids lourd", exp: ["Conducteur routier | 01/2016 - 12/2024 | Livraisons régionales ; Arrimage du chargement ; Contrôle des documents de transport"], skills: "Conduite, arrimage", certs: "Permis C, permis CE, FIMO, FCO", langs: ["Français (natif)"] },
  construction: { role: "Maçon", exp: ["Maçon | 03/2014 - 12/2024 | Coffrage et ferraillage ; Lecture de plans ; Montage d'échafaudages"], skills: "Coffrage, maçonnerie, lecture de plans", edu: ["CAP Maçon"], certs: "Permis B", langs: ["Français (natif)"] },
  plumber: { role: "Plombier chauffagiste", exp: ["Plombier | 01/2017 - 12/2024 | Installation de sanitaires ; Soudure cuivre ; Entretien de chaudières gaz"], skills: "Soudure, plomberie, chauffage", edu: ["CAP Installateur sanitaire"], certs: "Permis B", langs: ["Français (natif)"] },
  waiter: { role: "Serveuse", exp: ["Serveuse | 04/2018 - 12/2024 | Service en salle de 60 couverts ; Encaissement ; Conseil sur les vins"], skills: "Service en salle, encaissement", edu: ["Bac pro Commercialisation et services en restauration"], langs: ["Français (natif)", "Anglais (B2)"] },
  teacher: { role: "Professeure des écoles", exp: ["Professeure des écoles | 09/2015 - 12/2024 | Préparation des cours ; Gestion de classe ; Différenciation pédagogique ; Rencontres avec les parents"], skills: "Gestion de classe, différenciation pédagogique", edu: ["Master MEEF"], certs: "CRPE", langs: ["Français (natif)", "Anglais (B2)"] },
  admin: { role: "Assistante administrative", exp: ["Assistante administrative | 02/2016 - 12/2024 | Accueil téléphonique ; Gestion des agendas ; Rédaction de comptes rendus ; Classement"], skills: "Pack Office, accueil téléphonique, gestion d'agenda", edu: ["BTS Assistant de manager"], langs: ["Français (natif)"] },
};

const EN: Record<string, BenchCv> = {
  dev: { role: "Front-end developer", exp: ["Front-end developer | 01/2018 - 12/2024 | Built React and TypeScript interfaces ; Improved accessibility to WCAG AA ; Wrote Cypress tests"], skills: "React, TypeScript, CSS, Cypress, Git", edu: ["BSc Computer Science"], langs: ["English (native)"] },
  data: { role: "Data engineer", exp: ["Data engineer | 03/2019 - 12/2024 | Built Spark pipelines on AWS ; Modelled a Snowflake warehouse ; Python and SQL daily"], skills: "Python, SQL, Spark, Snowflake, AWS", edu: ["MSc Data Science"], langs: ["English (native)"] },
  care: { role: "Care assistant", exp: ["Care assistant | 02/2018 - 12/2024 | Personal care for elderly residents ; Medication prompts ; Care plans and daily records"], skills: "Personal care, moving and handling", certs: "NVQ Level 2 Health and Social Care, full driving licence", langs: ["English (native)"] },
  accounting: { role: "Management accountant", exp: ["Management accountant | 01/2016 - 12/2024 | Month-end close ; Budgeting and forecasting ; VAT returns ; Balance sheet reconciliations"], skills: "Excel, Xero, month-end close", edu: ["BA Accounting"], certs: "ACCA", langs: ["English (native)"] },
  sales: { role: "Retail sales assistant", exp: ["Sales assistant | 05/2019 - 12/2024 | Served customers ; Operated the till ; Visual merchandising ; Stock replenishment"], skills: "Customer service, cash handling, merchandising", langs: ["English (native)"] },
  service: { role: "Call centre agent", exp: ["Call centre agent | 01/2020 - 12/2024 | Handled inbound calls ; Resolved billing issues ; Updated records in Salesforce"], skills: "Inbound calls, Salesforce, problem solving", langs: ["English (native)", "German (B2)"] },
  logistics: { role: "Warehouse operative", exp: ["Warehouse operative | 03/2017 - 12/2024 | Picking and packing ; Loading vehicles ; Stock counts"], skills: "Picking and packing, stock control", certs: "Forklift licence", langs: ["English (native)"] },
  construction: { role: "Site manager", exp: ["Site manager | 01/2012 - 12/2024 | Managed subcontractors on housing projects ; Risk assessments ; Site inductions"], skills: "Health and safety, subcontractor management", certs: "SMSTS, CSCS card, first aid at work", langs: ["English (native)"] },
  chef: { role: "Sous chef", exp: ["Sous chef | 01/2018 - 12/2024 | Ran the grill section ; Menu planning ; Trained four junior chefs ; Food hygiene records"], skills: "Menu planning, food hygiene, stock ordering", certs: "Level 3 Food Hygiene", langs: ["English (native)"] },
  teacher: { role: "Maths teacher", exp: ["Mathematics teacher | 09/2016 - 07/2024 | Lesson planning for GCSE classes ; Behaviour management ; Parents' evenings"], skills: "Lesson planning, classroom management", edu: ["BSc Mathematics", "PGCE"], certs: "QTS", langs: ["English (native)"] },
};

const DE: Record<string, BenchCv> = {
  dev: { role: "Frontend-Entwickler", exp: ["Frontend-Entwickler | 01/2018 - 12/2024 | Entwicklung mit React und TypeScript ; Automatisierte Tests mit Jest ; Codereviews"], skills: "React, TypeScript, JavaScript, Git", edu: ["Bachelor Informatik"], langs: ["Deutsch (Muttersprache)", "Englisch (C1)"] },
  data: { role: "Datenanalystin", exp: ["Datenanalystin | 04/2019 - 12/2024 | Dashboards in Power BI ; SQL-Abfragen ; Datenbereinigung mit Python"], skills: "SQL, Python, Power BI, Excel", edu: ["Master Statistik"], langs: ["Deutsch (Muttersprache)", "Englisch (B2)"] },
  nurse: { role: "Gesundheits- und Krankenpflegerin", exp: ["Pflegefachkraft auf einer Intensivstation | 09/2016 - 12/2024 | Überwachung von Vitalzeichen ; Wundversorgung ; Medikamentengabe ; Pflegedokumentation"], skills: "Intensivpflege, Wundversorgung", edu: ["Ausbildung zur Gesundheits- und Krankenpflegerin"], langs: ["Deutsch (Muttersprache)"] },
  accounting: { role: "Finanzbuchhalterin", exp: ["Finanzbuchhalterin | 02/2015 - 12/2024 | Debitoren- und Kreditorenbuchhaltung ; Umsatzsteuervoranmeldung ; Monatsabschluss"], skills: "DATEV, SAP FI, Excel", edu: ["Kaufmännische Ausbildung"], langs: ["Deutsch (Muttersprache)"] },
  sales: { role: "Vertriebsmitarbeiter", exp: ["Vertriebsmitarbeiter im Außendienst | 01/2017 - 12/2024 | Neukundengewinnung ; Vertragsverhandlungen ; Angebotserstellung"], skills: "Kaltakquise, Verhandlungen, CRM", edu: ["Ausbildung zum Kaufmann im Einzelhandel"], certs: "Führerschein Klasse B", langs: ["Deutsch (Muttersprache)", "Englisch (B2)"] },
  service: { role: "Kundenberaterin", exp: ["Kundenberaterin im Callcenter | 03/2019 - 12/2024 | Kundenberatung am Telefon ; Reklamationsbearbeitung ; Terminvereinbarung"], skills: "Kundenberatung, Reklamationsbearbeitung, MS Office", langs: ["Deutsch (Muttersprache)", "Türkisch (C1)"] },
  driver: { role: "Berufskraftfahrer", exp: ["Berufskraftfahrer im Nahverkehr | 01/2014 - 12/2024 | Auslieferung mit dem Lkw ; Ladungssicherung ; Tourenplanung"], skills: "Ladungssicherung, Tourenplanung", certs: "Führerschein Klasse CE, Fahrerkarte", langs: ["Deutsch (B2)"] },
  construction: { role: "Elektroniker", exp: ["Elektroniker für Gebäudetechnik | 08/2013 - 12/2024 | Elektroinstallation in Neubauten ; Fehlersuche ; Wartung von Anlagen"], skills: "Elektroinstallation, Fehlersuche", edu: ["Ausbildung zum Elektroniker"], certs: "Führerschein Klasse B", langs: ["Deutsch (Muttersprache)"] },
  educator: { role: "Erzieherin", exp: ["Erzieherin in einer Kita | 08/2015 - 12/2024 | Betreuung von Kindern unter drei Jahren ; Elterngespräche ; Entwicklungsdokumentation"], skills: "Elternarbeit, Sprachförderung", edu: ["Staatlich anerkannte Erzieherin"], certs: "Erste Hilfe am Kind", langs: ["Deutsch (Muttersprache)"] },
  admin: { role: "Bürokauffrau", exp: ["Sachbearbeiterin | 05/2014 - 12/2024 | Terminkoordination ; Rechnungsprüfung ; Korrespondenz ; Ablage"], skills: "MS Office, Terminkoordination, Korrespondenz", edu: ["Ausbildung zur Bürokauffrau"], langs: ["Deutsch (Muttersprache)", "Englisch (B1)"] },
};

export const GUIDE: BenchPosting[] = [
  // ─── French (20) ────────────────────────────────────────────────────────
  { id: "fr-dev-1", trade: "development", lang: "fr", cv: FR.dev, text: `# Développeur full-stack
- Startup créée en 2019, 40 personnes.
# Compétences requises :
! Maîtrise de [[React=]], [[TypeScript=]] et [[Node.js=]]
! [[5 ans d'expérience=]] minimum
! [[PostgreSQL=]] ou [[MongoDB!]]
! Bonne connaissance de [[Kubernetes!]]
# Atouts
+ [[GraphQL!]], [[Terraform!]]
# Avantages
- Mutuelle, tickets restaurant et salle de sport` },
  { id: "fr-dev-2", trade: "development", lang: "fr", cv: FR.dev, text: `# Lead développeur front
# Profil recherché
! Expertise en [[React=]] ou [[Vue.js!]] ou [[Angular!]]
! Pratique des [[tests automatisés!]]
! [[Bac+5=]] en informatique
! [[Anglais courant=]]
- Aucune connaissance de Java n'est nécessaire.
+ Des notions d'[[accessibilité!]] sont un plus` },
  { id: "fr-data-1", trade: "data", lang: "fr", cv: FR.data, text: `# Data scientist
# Vos missions
~ Développer des modèles de scoring.
# Votre profil
! [[Python=]] et [[SQL=]] indispensables
! Pratique du [[machine learning]]
! Expérience avec [[Spark!]]
! [[3 ans=]] d'expérience sur un poste similaire
+ [[MLflow!]] apprécié` },
  { id: "fr-nurse-1", trade: "nursing", lang: "fr", cv: FR.nurse, text: `# Infirmier en réanimation
# Profil recherché
! [[Diplôme d'État d'infirmier=]] exigé
! Maîtrise de la [[ventilation mécanique=]]
! Pose de [[cathéters=]] et de [[perfusions=]]
! Connaissance de l'[[hémodialyse!]]
! [[2 ans=]] d'expérience en soins intensifs
+ [[AFGSU 2=]] souhaitée
# Avantages
- Logement possible sur place` },
  { id: "fr-nurse-2", trade: "nursing", lang: "fr", cv: FR.nurse, text: `EHPAD de 80 lits recherche un infirmier coordinateur.
! Vous possédez le [[diplôme d'État d'infirmier=]].
! Vous savez élaborer un [[plan de soins!]] et [[encadrer une équipe!]].
! La gestion des [[transmissions ciblées=]] est indispensable.
+ Une formation en [[gérontologie!]] serait appréciée.
- Poste à pourvoir immédiatement.` },
  { id: "fr-care-1", trade: "care", lang: "fr", cv: FR.care, text: `# Auxiliaire de vie à domicile
# Votre profil
! [[DEAES=]] ou [[titre professionnel ADVF]]
! [[Aide à la toilette=]] et [[préparation des repas=]]
! [[Permis B=]] obligatoire
! [[Discrétion]] et [[sens de l'écoute]]
! Utilisation d'un [[lève-malade!]]
# Avantages
- Voiture de service et téléphone` },
  { id: "fr-care-2", trade: "care", lang: "fr", cv: FR.care, text: `# Assistant de vie en résidence
# Prérequis
! Expérience auprès de [[personnes âgées]]
! [[SST=]] valide
! Connaissance de la [[maladie d'Alzheimer!]]
+ [[Langue des signes!]] appréciée
- Les débutants sont acceptés.` },
  { id: "fr-acc-1", trade: "accounting", lang: "fr", cv: FR.accounting, text: `# Comptable H/F
# Compétences requises
! Maîtrise de [[Sage 100=]]
! [[Déclarations de TVA=]] et [[liasse fiscale=]]
! [[Clôture mensuelle=]]
! [[Lettrage des comptes=]]
! [[Bac+3=]] en comptabilité
! Connaissance de la [[consolidation!]]
# Nous offrons
- Intéressement et télétravail` },
  { id: "fr-acc-2", trade: "accounting", lang: "fr", cv: FR.accounting, text: `# Gestionnaire de paie
# Exigences
! Établissement des [[bulletins de paie!]]
! [[DSN!]] mensuelle
! Maîtrise de [[Silae!]]
! [[Droit social!]]
! À l'aise avec [[Excel=]]
+ [[Bac+2=]] en gestion de la paie souhaité` },
  { id: "fr-sales-1", trade: "sales", lang: "fr", cv: FR.sales, text: `# Commercial itinérant
# Vous avez
! [[3 ans=]] d'expérience en vente B2B
! Le goût de la [[prospection=]]
! De solides capacités de [[négociation=]]
! Le [[permis B=]]
! Une bonne connaissance du [[secteur du bâtiment!]]
+ [[Espagnol=]] apprécié
# Rémunération
- Fixe, primes et véhicule` },
  { id: "fr-sales-2", trade: "sales", lang: "fr", cv: FR.sales, text: `# Vendeur en magasin
# Compétences attendues
! [[Accueil des clients!]]
! [[Encaissement!]] et [[mise en rayon!]]
! Tenue de la [[vitrine!]]
! Disponible le [[samedi]]
- Magasin ouvert de 10h à 19h.` },
  { id: "fr-service-1", trade: "customer-service", lang: "fr", cv: FR.service, text: `# Conseiller client à distance
# Profil
! Aisance dans la [[relation client=]]
! [[Traitement des réclamations=]]
! Maîtrise de [[Zendesk=]]
! [[Vente additionnelle!]]
! [[Orthographe]] irréprochable
+ [[Anglais=]] apprécié
# Avantages
- Prime trimestrielle` },
  { id: "fr-log-1", trade: "logistics", lang: "fr", cv: FR.logistics, text: `# Préparateur de commandes
# Prérequis
! [[CACES 1=]] à jour
! [[Préparation de commandes=]]
! [[Port de charges!]] jusqu'à 25 kg
! Lecture des [[bons de commande!]]
+ [[CACES 3!]] apprécié
+ [[SAP!]] serait un plus
# Horaires
- Travail en 2x8` },
  { id: "fr-log-2", trade: "logistics", lang: "fr", cv: FR.driver, text: `# Conducteur routier
# Vous possédez
! [[Permis CE=]] et [[FCO=]] à jour
! [[Carte conducteur!]] valide
! [[ADR!]] de base
! Connaissance de l'[[arrimage=]]
- Départ du dépôt de Villexemple.` },
  { id: "fr-con-1", trade: "construction", lang: "fr", cv: FR.construction, text: `# Maçon coffreur
# Compétences requises
! [[CAP maçonnerie=]]
! [[Coffrage=]] et [[ferraillage=]]
! [[Lecture de plans=]]
! [[Pose de parpaings!]]
! [[Travail en hauteur!]]
+ [[CACES nacelle!]] apprécié` },
  { id: "fr-con-2", trade: "construction", lang: "fr", cv: FR.plumber, text: `# Plombier chauffagiste
- Entreprise de 12 salariés.
# Votre profil :
! [[Soudure=]] cuivre et acier
! Installation de [[pompes à chaleur!]]
! [[Attestation de fluides frigorigènes!]]
! [[Permis B=]]
! [[Dépannage!]] chez les particuliers
+ [[Domotique!]] : un plus` },
  { id: "fr-hosp-1", trade: "hospitality", lang: "fr", cv: FR.waiter, text: `# Serveur en brasserie
# Profil recherché
! [[Service en salle=]]
! [[Encaissement=]]
! Connaissance des [[vins=]]
! [[Anglais=]] niveau B1
! [[Port de trois assiettes!]]
+ [[Permis d'exploitation!]] apprécié
# Avantages
- Repas fournis` },
  { id: "fr-teach-1", trade: "teaching", lang: "fr", cv: FR.teacher, text: `# Enseignant en école primaire
# Compétences requises
! [[Gestion de classe=]]
! [[Différenciation pédagogique=]]
! [[Master MEEF=]] ou équivalent
! Usage du [[tableau numérique interactif!]]
! Suivi d'élèves à [[besoins éducatifs particuliers!]]
+ [[Anglais=]] souhaité` },
  { id: "fr-admin-1", trade: "administration", lang: "fr", cv: FR.admin, text: `# Assistant de direction
# Votre profil
! [[Pack Office=]] : maîtrise indispensable
! [[Gestion d'agenda=]]
! Organisation de [[déplacements professionnels!]]
! Rédaction de [[comptes rendus=]]
! [[Bac+2=]] minimum
! [[Anglais courant!]]
+ [[Notion!]] ou [[Asana!]] appréciés` },
  { id: "fr-admin-2", trade: "administration", lang: "fr", cv: FR.admin, text: `Notre cabinet médical cherche une secrétaire. L'équipe compte six médecins.
! [[Accueil téléphonique=]] et physique des patients.
! Connaissance de la [[terminologie médicale!]] indispensable.
! Utilisation de [[Doctolib!]] requise.
- Horaires de bureau, pas de garde.
- Cabinet accessible en tramway.` },
  // ─── English (10) ───────────────────────────────────────────────────────
  { id: "en-dev-1", trade: "development", lang: "en", cv: EN.dev, text: `# Frontend Engineer
- We build tools for museums.
# Requirements
! [[4+ years=]] of experience with modern front-end development
! Strong [[React=]] and [[TypeScript=]]
! Knowledge of [[accessibility=]] standards
! Experience with [[GraphQL!]]
# Nice to have
+ [[Next.js!]] or [[Remix!]]
# Benefits
- Learning budget and flexible hours` },
  { id: "en-data-1", trade: "data", lang: "en", cv: EN.data, text: `# Data Engineer
# What you bring
! [[Python=]] and [[SQL=]]
! Hands-on [[Spark=]] experience
! Cloud experience with [[AWS=]] or [[GCP!]]
! [[Data governance!]] practices
! [[Master's degree=]] or equivalent
- No prior experience in healthcare is needed.` },
  { id: "en-care-1", trade: "care", lang: "en", cv: EN.care, text: `# Support Worker
# Essential
! Experience of [[personal care=]]
! [[NVQ Level 2=]] in Health and Social Care
! Full [[driving licence=]]
! Accurate [[record keeping!]]
! [[Safeguarding!]] knowledge
# Desirable
+ [[Makaton!]]
# Benefits
- Paid mileage` },
  { id: "en-acc-1", trade: "accounting", lang: "en", cv: EN.accounting, text: `# Financial Controller
# Requirements
! [[ACCA=]] or [[CIMA!]] qualified
! [[Month-end close=]]
! [[Budgeting=]] and [[forecasting=]]
! [[Statutory accounts!]]
! [[6 years=]] of experience
+ [[NetSuite!]] preferred
- The role reports to the finance director.` },
  { id: "en-sales-1", trade: "sales", lang: "en", cv: EN.sales, text: `# Store Associate
# You have
! Great [[customer service=]]
! [[Cash handling=]] experience
! [[Visual merchandising=]] skills
! Flexibility to work [[evenings]]
+ [[Stock management!]] is a plus
# Perks
- 30% staff discount` },
  { id: "en-service-1", trade: "customer-service", lang: "en", cv: EN.service, text: `We are hiring a customer support specialist for our Leeds team.
! You must have handled [[inbound calls=]] in a busy environment.
! Strong [[problem solving=]] is required.
! Knowledge of [[Intercom!]] is essential.
+ Fluent [[German=]] is a plus.
- You will join a team of nine.` },
  { id: "en-log-1", trade: "logistics", lang: "en", cv: EN.logistics, text: `# Warehouse Operative
# Requirements
! Valid [[forklift licence=]]
! [[Picking and packing=]]
! [[Stock control=]]
! [[Manual handling!]]
! Use of [[RF scanners!]]
# What we offer
- Weekly pay` },
  { id: "en-con-1", trade: "construction", lang: "en", cv: EN.construction, text: `# Site Manager
# Must have
! [[SMSTS=]] and [[CSCS card=]]
! [[First aid=]] certificate
! [[Health and safety=]] management
! [[10 years=]] of experience in construction
! [[Quantity surveying!]]
+ [[Temporary works!]] experience desirable` },
  { id: "en-hosp-1", trade: "hospitality", lang: "en", cv: EN.chef, text: `# Head Chef
# What you'll need
! [[Menu planning=]] and [[food costing!]]
! Level 3 [[food hygiene=]]
! Experience [[managing a brigade!]]
! [[Allergen!]] awareness
+ [[Pastry!]] skills are a bonus
# Benefits
- Closed on Sundays and Mondays` },
  { id: "en-teach-1", trade: "teaching", lang: "en", cv: EN.teacher, text: `# Mathematics Teacher
# Essential criteria
! [[QTS=]]
! [[Lesson planning=]]
! [[Classroom management=]]
! [[A-level!]] teaching experience
! Degree in [[mathematics=]]
+ Willing to run [[extracurricular activities!]]
- The school has 900 pupils.` },
  // ─── German (10) ────────────────────────────────────────────────────────
  { id: "de-dev-1", trade: "development", lang: "de", cv: DE.dev, text: `# Frontend-Entwickler (m/w/d)
# Anforderungen
! [[5 Jahre=]] Erfahrung in der Softwareentwicklung
! Sehr gute Kenntnisse in [[React=]] und [[TypeScript=]]
! Erfahrung mit [[Docker!]]
! [[Fließend Deutsch=]] und [[Englisch=]]
! Abgeschlossenes [[Studium=]] der Informatik
+ [[GraphQL!]] wünschenswert
# Wir bieten
- Homeoffice und Fahrradleasing` },
  { id: "de-data-1", trade: "data", lang: "de", cv: DE.data, text: `# Datenanalyst
# Ihr Profil
! Sicherer Umgang mit [[SQL=]] und [[Power BI=]]
! Kenntnisse in [[Python=]] oder [[R!]]
! Erfahrung mit [[Snowflake!]]
! Gute [[Englischkenntnisse=]]
- Vorkenntnisse in SAS sind nicht erforderlich.
+ Erfahrung im [[Gesundheitswesen!]] von Vorteil` },
  { id: "de-nurse-1", trade: "nursing", lang: "de", cv: DE.nurse, text: `# Pflegefachkraft Intensivstation
# Voraussetzungen
! Abgeschlossene [[Ausbildung=]] in der Gesundheits- und Krankenpflege
! [[Wundversorgung=]]
! Erfahrung in der [[Beatmung!]]
! [[Pflegedokumentation=]]
! Bereitschaft zum [[Schichtdienst]]
+ Weiterbildung [[Intensivpflege=]] wünschenswert` },
  { id: "de-acc-1", trade: "accounting", lang: "de", cv: DE.accounting, text: `# Finanzbuchhalter
# Das bringst du mit
! [[3 Jahre=]] Berufserfahrung in der Buchhaltung
! [[DATEV=]]
! [[Kreditorenbuchhaltung=]]
! [[Umsatzsteuervoranmeldung=]]
! [[Lohnabrechnung!]]
+ [[Englischkenntnisse!]] von Vorteil
# Benefits
- Betriebliche Altersvorsorge` },
  { id: "de-sales-1", trade: "sales", lang: "de", cv: DE.sales, text: `# Außendienstmitarbeiter
# Anforderungen
! Erfahrung in der [[Neukundengewinnung=]]
! [[Führerschein Klasse B=]]
! [[Verhandlungsgeschick]]
! [[Reisebereitschaft]]
! Kenntnisse in [[HubSpot!]]
# Wir bieten
- Firmenwagen zur privaten Nutzung` },
  { id: "de-service-1", trade: "customer-service", lang: "de", cv: DE.service, text: `Wir suchen Kundenberater für unser Servicecenter in Musterstadt.
! Erfahrung in der [[Kundenberatung=]] ist zwingend erforderlich.
! Sie beherrschen [[MS Office=]].
! Sie sprechen [[verhandlungssicher Deutsch=]].
+ [[Türkisch=]] ist von Vorteil.
- Unser Team besteht aus 15 Personen.` },
  { id: "de-log-1", trade: "logistics", lang: "de", cv: DE.driver, text: `# Lkw-Fahrer Nahverkehr
# Voraussetzungen
! [[Führerschein Klasse CE=]]
! [[Fahrerkarte=]]
! [[Ladungssicherung=]]
! [[ADR-Schein!]]
! Gute [[Deutschkenntnisse=]]
# Unser Angebot
- Pünktliche Bezahlung` },
  { id: "de-con-1", trade: "construction", lang: "de", cv: DE.construction, text: `# Elektroniker Gebäudetechnik
# Dein Profil
! Abgeschlossene [[Ausbildung=]] als Elektroniker
! [[Elektroinstallation=]]
! [[KNX!]]
! [[Führerschein=]] Klasse B
! [[Photovoltaik!]]
+ [[Höhentauglichkeit]] wünschenswert` },
  { id: "de-teach-1", trade: "teaching", lang: "de", cv: DE.educator, text: `# Erzieher in der Krippe
# Ihr Profil
! [[Staatlich anerkannter Erzieher=]]
! [[Elternarbeit=]]
! [[Erste Hilfe=]]
! Kenntnisse in [[Montessori-Pädagogik!]]
! [[Teamfähigkeit]]
# Wir bieten
- Zuschuss zum Deutschlandticket` },
  { id: "de-admin-1", trade: "administration", lang: "de", cv: DE.admin, text: `# Sachbearbeiter Einkauf
# Anforderungen
! [[Kaufmännische Ausbildung=]]
! [[MS Office=]]
! [[Bestellabwicklung!]]
! [[Rechnungsprüfung=]]
! [[SAP MM!]]
+ [[Englisch=]] in Wort und Schrift wünschenswert
# Wir bieten
- Gleitzeit` },
];
