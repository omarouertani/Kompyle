/**
 * Annotated fictional postings of the ATS benchmark.
 *
 * Each posting line starts with a marker:
 *   #  heading            -  not a requirement (company, benefits, "not needed")
 *   !  mandatory line     +  optional line        ~  duties: findings are accepted, not counted
 * Expected requirements are in [[ ]]. A final "=" means the CV shows it, a final
 * "!" means the CV does not. Without either, only the detection is checked.
 */
export interface BenchCv {
  role: string;
  summary?: string;
  /** "Title | dates | bullet ; bullet" */
  exp: string[];
  skills?: string;
  edu?: string[];
  certs?: string;
  langs?: string[];
}

export interface BenchPosting {
  id: string;
  trade: Trade;
  lang: "fr" | "en" | "de";
  cv: BenchCv;
  text: string;
}

export type Trade =
  | "development" | "data" | "nursing" | "care" | "accounting" | "sales"
  | "customer-service" | "logistics" | "construction" | "hospitality" | "teaching" | "administration";
