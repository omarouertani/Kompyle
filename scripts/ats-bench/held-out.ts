import type { BenchPosting } from "./format";

/**
 * Set-aside postings: written before the engine, run only at the end of a change
 * (`npm run ats:bench -- --held-out`). Never tune a rule on one of these.
 */
export const HELD_OUT: BenchPosting[] = [
  {
    id: "h-fr-dev", trade: "development", lang: "fr",
    cv: { role: "Développeuse back-end", exp: ["Développeuse PHP | 01/2019 - 12/2024 | Développement d'API REST avec Symfony ; Migration MySQL vers PostgreSQL ; Mise en place de tests PHPUnit"], skills: "PHP, Symfony, MySQL, PostgreSQL, Git, Docker", edu: ["Master informatique — Université Exemple"], langs: ["Français (natif)", "Anglais (B2)"] },
    text: `# Développeur back-end PHP (H/F)
- Notre agence accompagne des associations depuis 2008.
# Vos missions
~ Faire évoluer notre plateforme de dons.
# Votre profil
! Vous avez au moins [[4 ans=]] d'expérience en développement
! Vous maîtrisez [[PHP=]] et [[Symfony=]]
! Bonne connaissance de [[PostgreSQL=]] ou [[MySQL=]]
! À l'aise avec [[Elasticsearch!]]
+ La connaissance de [[RabbitMQ!]] est un plus
+ Un niveau d'[[anglais=]] B2 serait apprécié
# Ce que nous offrons
- Télétravail deux jours par semaine, mutuelle prise en charge à 80 %`,
  },
  {
    id: "h-fr-data", trade: "data", lang: "fr",
    cv: { role: "Analyste de données", exp: ["Data analyst | 03/2021 - 12/2024 | Création de tableaux de bord Power BI ; Requêtes SQL sur BigQuery"], skills: "SQL, Python, Power BI, Excel", edu: ["Licence de mathématiques — Université Exemple"], langs: ["Français (natif)", "Anglais (C1)"] },
    text: `# Data analyst confirmé
- Entreprise de distribution alimentaire.
# Profil recherché :
! [[Bac+5!]] en statistiques ou équivalent
! [[SQL=]] et [[Python=]] indispensables
! Expérience sur [[Power BI=]] ou [[Tableau!]]
! Connaissance de [[dbt!]]
! [[Anglais courant=]]
+ Une première expérience de [[Airflow!]] est appréciée
- Aucune connaissance de SAS n'est nécessaire.
# Avantages
- Tickets restaurant et participation`,
  },
  {
    id: "h-fr-nursing-1", trade: "nursing", lang: "fr",
    cv: { role: "Infirmière", exp: ["Infirmière en chirurgie | 09/2018 - 12/2024 | Soins pré et postopératoires ; Pansements complexes ; Pose de perfusions"], skills: "Pansements, perfusions, traçabilité des soins", edu: ["Diplôme d'État d'infirmier — IFSI Exemple"], certs: "AFGSU niveau 2", langs: ["Français (natif)"] },
    text: `# Infirmier de bloc opératoire
- La clinique compte 120 lits.
# Compétences requises
! [[Diplôme d'État d'infirmier=]] obligatoire
! [[AFGSU 2=]] à jour
! Réalisation de [[pansements=]] complexes
! Maîtrise des règles d'[[asepsie!]]
! Pose de [[perfusions=]]
+ Expérience en [[instrumentation!]] souhaitée
# Conditions
- Poste de jour, un week-end sur quatre`,
  },
  {
    id: "h-fr-nursing-2", trade: "nursing", lang: "fr",
    cv: { role: "Infirmier libéral", exp: ["Infirmier | 01/2020 - 12/2024 | Soins à domicile ; Prélèvements sanguins ; Éducation thérapeutique"], skills: "Prélèvements sanguins, injections", edu: ["Diplôme d'État d'infirmier"], certs: "Permis B", langs: ["Français (natif)"] },
    text: `Nous recherchons un infirmier à domicile pour le secteur nord.
! Vous êtes titulaire du [[diplôme d'État d'infirmier=]] et du [[permis B=]].
! Vous savez réaliser les [[prises de sang=]] et les [[injections=]].
! Une expérience en [[soins palliatifs!]] est exigée.
- Le véhicule est fourni par l'association.`,
  },
  {
    id: "h-fr-care", trade: "care", lang: "fr",
    cv: { role: "Aide-soignante", exp: ["Aide-soignante en EHPAD | 02/2017 - 12/2024 | Aide à la toilette et aux repas ; Transmissions ciblées ; Accompagnement de résidents atteints d'Alzheimer"], skills: "Toilette, manutention des personnes", edu: ["Diplôme d'État d'aide-soignant"], certs: "", langs: ["Français (natif)"] },
    text: `# Aide-soignant de nuit
# Missions principales
~ Assurer le confort des résidents pendant la nuit
# Prérequis
! [[Diplôme d'aide-soignant=]] (DEAS)
! [[2 ans=]] d'expérience en EHPAD
! Aide à la [[toilette=]] et à l'habillage
! Gestion de la [[fin de vie!]]
! Utilisation du [[lève-personne!]]
+ [[Permis B!]] souhaité
# Rémunération
- Prime de nuit et reprise de l'ancienneté`,
  },
  {
    id: "h-fr-accounting", trade: "accounting", lang: "fr",
    cv: { role: "Comptable", exp: ["Comptable fournisseurs | 04/2016 - 12/2024 | Saisie et règlement des factures fournisseurs ; Rapprochements bancaires ; Déclarations de TVA"], skills: "Sage, Excel, rapprochement bancaire", edu: ["BTS Comptabilité et gestion"], langs: ["Français (natif)"] },
    text: `# Comptable général H/F
# Profil
! De formation [[Bac+2=]] à Bac+3 en comptabilité
! [[5 ans=]] d'expérience minimum en cabinet ou en entreprise
! [[Rapprochements bancaires=]] et [[déclarations de TVA=]]
! Établissement du [[bilan!]] et du [[compte de résultat!]]
! Maîtrise de [[Cegid!]]
+ La pratique d'un outil de [[notes de frais!]] est un atout
# Nous vous proposons
- 13e mois, RTT et restaurant d'entreprise`,
  },
  {
    id: "h-fr-logistics", trade: "logistics", lang: "fr",
    cv: { role: "Cariste", exp: ["Cariste | 05/2018 - 12/2024 | Chargement et déchargement de camions ; Préparation de commandes au scanner ; Inventaires tournants"], skills: "Préparation de commandes, inventaire", certs: "CACES R489 catégories 1, 3 et 5", langs: ["Français (natif)"] },
    text: `# Cariste magasinier
# Vous avez
! Les [[CACES 3=]] et [[CACES 5=]] en cours de validité
! [[1 an=]] d'expérience dans un entrepôt
! L'habitude du [[port de charges!]] lourdes
! La pratique de la [[préparation de commandes=]]
! Une bonne lecture des [[bons de livraison!]]
+ Le [[CACES 6!]] serait un plus
# Horaires
- Équipe du matin, 5h-13h`,
  },
  {
    id: "h-fr-construction", trade: "construction", lang: "fr",
    cv: { role: "Électricien", exp: ["Électricien du bâtiment | 01/2015 - 12/2024 | Tirage de câbles ; Pose de tableaux électriques ; Lecture de plans ; Dépannage chez les particuliers"], skills: "Câblage, lecture de plans, dépannage", edu: ["CAP Électricien"], certs: "Habilitation électrique B2V BR, permis B", langs: ["Français (natif)"] },
    text: `# Électricien tertiaire
- PME familiale de 30 personnes.
# Votre profil :
! Titulaire d'un [[CAP=]] ou [[BEP]] électricité
! [[Habilitation électrique=]] à jour
! [[Lecture de plans=]] et de schémas
! Expérience de la [[fibre optique!]]
! [[Permis B=]] exigé pour les déplacements
+ Le [[travail en hauteur!]] est un atout`,
  },
  {
    id: "h-fr-hospitality", trade: "hospitality", lang: "fr",
    cv: { role: "Chef de partie", exp: ["Commis de cuisine | 06/2016 - 08/2019 | Préparation des entrées", "Chef de partie | 09/2019 - 12/2024 | Tenue du poste chaud ; Respect des normes HACCP ; Gestion des stocks"], skills: "HACCP, dressage, gestion des stocks", edu: ["CAP Cuisine"], langs: ["Français (natif)", "Anglais (A2)"] },
    text: `Restaurant bistronomique cherche son second de cuisine.
! [[CAP cuisine=]] ou équivalent, [[3 ans=]] d'expérience minimum.
! Connaissance parfaite des normes [[HACCP=]].
! Vous savez élaborer des [[fiches techniques!]] et gérer les [[stocks=]].
! Capacité à [[encadrer une brigade!]].
+ Des notions de [[pâtisserie!]] seraient appréciées.
- Deux jours de repos consécutifs, pourboires partagés.`,
  },
  {
    id: "h-fr-teaching", trade: "teaching", lang: "fr",
    cv: { role: "Formatrice", exp: ["Formatrice pour adultes | 09/2017 - 12/2024 | Animation de formations en bureautique ; Conception de supports pédagogiques ; Évaluation des stagiaires"], skills: "Animation de formation, ingénierie pédagogique, Moodle", edu: ["Master Sciences de l'éducation"], langs: ["Français (natif)"] },
    text: `# Formateur en insertion professionnelle
# Compétences attendues
! [[Animation de groupes=]] d'adultes
! Conception de [[supports pédagogiques=]]
! Connaissance du public [[FLE!]]
! Usage d'une plateforme [[Moodle=]]
! Diplôme de niveau [[Bac+3=]] minimum
+ Notions de [[Qualiopi!]] appréciées
# Le poste
- CDD de six mois renouvelable`,
  },
  {
    id: "h-en-dev", trade: "development", lang: "en",
    cv: { role: "Mobile developer", exp: ["Android developer | 02/2018 - 12/2024 | Built Kotlin apps used by 40,000 people ; Wrote unit tests with JUnit ; Released through Google Play"], skills: "Kotlin, Java, Android, Git", edu: ["BSc Computer Science — Example University"], langs: ["English (native)"] },
    text: `# Senior Android Engineer
- We are a small product company with customers in twelve countries.
# What you'll need
! [[5+ years=]] of experience building Android apps
! Deep knowledge of [[Kotlin=]] and [[Jetpack Compose!]]
! Comfortable with [[unit tests=]]
! [[Bachelor's degree=]] in Computer Science
+ Familiarity with [[Flutter!]] or [[React Native!]] is a bonus
- No experience with iOS is required.
# Benefits
- Private health cover and 28 days of holiday`,
  },
  {
    id: "h-en-sales", trade: "sales", lang: "en",
    cv: { role: "Account executive", exp: ["Sales representative | 01/2019 - 12/2024 | Exceeded quota by 15% ; Managed a pipeline of 60 accounts in Salesforce ; Cold calling"], skills: "Salesforce, cold calling, negotiation", edu: ["BA Business"], langs: ["English (native)", "French (B2)"] },
    text: `# Field Sales Executive
# Requirements
! [[3 years=]] of B2B sales experience
! Confident [[cold calling=]] and [[negotiation=]]
! Working knowledge of a CRM such as [[Salesforce=]]
! Full [[driving licence!]]
! Experience running [[product demos!]]
+ [[French=]] is an advantage
# What we offer
- Company car, uncapped commission`,
  },
  {
    id: "h-en-customer", trade: "customer-service", lang: "en",
    cv: { role: "Support agent", exp: ["Customer support agent | 03/2020 - 12/2024 | Answered 50 tickets a day in Zendesk ; Handled complaints and refunds"], skills: "Zendesk, live chat, complaint handling", langs: ["English (native)"] },
    text: `# Customer Care Advisor
- Join a friendly team near the station.
# About you
! Previous experience in [[customer service=]]
! Skilled at [[complaint handling=]]
! Able to use [[Zendesk=]] or [[Freshdesk!]]
! Typing speed of at least [[45 words per minute]]
! Available to work [[weekend shifts]]
+ [[Spanish!]] speakers preferred
# Perks
- Staff discount and free parking`,
  },
  {
    id: "h-en-nursing", trade: "nursing", lang: "en",
    cv: { role: "Registered nurse", exp: ["Staff nurse | 01/2017 - 12/2024 | Administered medication on a 24-bed ward ; Wound care ; Mentored students"], skills: "Medication administration, wound care, venepuncture", edu: ["BSc Nursing"], certs: "NMC registration, BLS", langs: ["English (native)"] },
    text: `# Staff Nurse, Medical Ward
# Essential criteria
! Current [[NMC registration=]]
! [[Wound care=]] and [[medication administration=]]
! [[Catheterisation!]] skills
! Valid [[BLS=]] certificate
# Desirable
+ [[Phlebotomy=]] training
+ Experience in [[palliative care!]]
# Benefits
- NHS pension and free parking`,
  },
  {
    id: "h-en-admin", trade: "administration", lang: "en",
    cv: { role: "Office administrator", exp: ["Administrative assistant | 04/2018 - 12/2024 | Managed three diaries ; Took minutes at board meetings ; Processed invoices"], skills: "Microsoft Office, diary management, minute taking", langs: ["English (native)"] },
    text: `We need an executive assistant for our London office.
! You must have strong [[diary management=]] and [[minute taking=]] skills.
! Proficiency in [[Microsoft Office=]] is essential.
! Experience arranging [[international travel!]] is required.
+ Knowledge of [[SharePoint!]] would be beneficial.
- The office is closed between Christmas and New Year.`,
  },
  {
    id: "h-de-dev", trade: "development", lang: "de",
    cv: { role: "Softwareentwicklerin", exp: ["Java-Entwicklerin | 01/2018 - 12/2024 | Entwicklung von Microservices mit Spring Boot ; Betrieb auf Kubernetes"], skills: "Java, Spring Boot, Kubernetes, Git", edu: ["Master Informatik — Universität Beispiel"], langs: ["Deutsch (Muttersprache)", "Englisch (C1)"] },
    text: `# Backend-Entwickler (m/w/d)
- Wir sind ein Softwarehaus mit 80 Mitarbeitenden.
# Dein Profil
! Abgeschlossenes [[Studium=]] der Informatik
! Mindestens [[3 Jahre=]] Berufserfahrung
! Sehr gute Kenntnisse in [[Java=]] und [[Spring Boot=]]
! Erfahrung mit [[Kafka!]]
! [[Englischkenntnisse=]] auf Niveau B2
+ Kenntnisse in [[Terraform!]] sind von Vorteil
# Wir bieten
- 30 Tage Urlaub und ein Jobticket`,
  },
  {
    id: "h-de-care", trade: "care", lang: "de",
    cv: { role: "Pflegehelferin", exp: ["Pflegehelferin im Seniorenheim | 05/2019 - 12/2024 | Grundpflege ; Unterstützung bei Mahlzeiten ; Pflegedokumentation"], skills: "Grundpflege, Mobilisation", edu: ["Ausbildung zur Pflegehelferin"], langs: ["Deutsch (C1)"] },
    text: `# Pflegehelfer in Teilzeit
# Ihr Profil
! Erfahrung in der [[Grundpflege=]]
! Sichere [[Pflegedokumentation=]]
! Umgang mit [[Demenz!]]
! Gute [[Deutschkenntnisse=]]
! Bereitschaft zum [[Schichtdienst]]
+ [[Führerschein Klasse B!]] wünschenswert
# Unser Angebot
- Betriebliche Altersvorsorge`,
  },
  {
    id: "h-de-logistics", trade: "logistics", lang: "de",
    cv: { role: "Lagermitarbeiter", exp: ["Fachkraft für Lagerlogistik | 01/2016 - 12/2024 | Kommissionierung ; Wareneingang prüfen ; Inventur"], skills: "Kommissionierung, SAP", edu: ["Ausbildung Fachkraft für Lagerlogistik"], certs: "Staplerschein", langs: ["Deutsch (Muttersprache)"] },
    text: `# Lagerist gesucht
# Anforderungen
! Abgeschlossene [[Ausbildung=]] im Bereich Lagerlogistik
! Gültiger [[Staplerschein=]]
! Routine in der [[Kommissionierung=]]
! Kenntnisse in [[SAP=]]
! Erfahrung in der [[Zollabwicklung!]]
# Das bieten wir
- Weihnachtsgeld und kostenlose Getränke`,
  },
  {
    id: "h-de-hospitality", trade: "hospitality", lang: "de",
    cv: { role: "Hotelfachfrau", exp: ["Mitarbeiterin am Empfang | 04/2018 - 12/2024 | Check-in und Check-out ; Reservierungen in Opera ; Beschwerden bearbeiten"], skills: "Opera, Reservierung, Gästebetreuung", edu: ["Ausbildung zur Hotelfachfrau"], langs: ["Deutsch (Muttersprache)", "Englisch (B2)"] },
    text: `Unser Hotel sucht Verstärkung für die Rezeption.
! Sie haben eine abgeschlossene [[Ausbildung=]] im Hotelfach.
! Sie beherrschen [[Opera=]] und [[MS Office!]].
! [[Fließend Englisch!]] ist zwingend erforderlich.
+ [[Französisch!]] ist wünschenswert.
- Kenntnisse in SIHOT sind nicht erforderlich.
- Wir freuen uns auf Ihre Bewerbung.`,
  },
  {
    id: "h-de-accounting", trade: "accounting", lang: "de",
    cv: { role: "Buchhalter", exp: ["Finanzbuchhalter | 01/2014 - 12/2024 | Kreditorenbuchhaltung ; Umsatzsteuervoranmeldungen ; Mitwirkung am Monatsabschluss"], skills: "DATEV, Excel, Kreditorenbuchhaltung", edu: ["Ausbildung zum Steuerfachangestellten"], langs: ["Deutsch (Muttersprache)"] },
    text: `# Bilanzbuchhalter
# Das bringen Sie mit
! [[5 Jahre=]] Erfahrung in der Finanzbuchhaltung
! Sicherer Umgang mit [[DATEV=]]
! Erstellung von [[Jahresabschlüssen!]]
! Kenntnisse im [[Steuerrecht!]]
! Routine beim [[Monatsabschluss=]]
+ [[IFRS!]] von Vorteil
# Benefits
- Flexible Arbeitszeiten und Homeoffice`,
  },
];
