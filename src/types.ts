import type { Kept } from "./private-notes";
import type { Look, Scope } from "./scope";

export type Contribution = "definition" | "condition" | "distinction" | "other";

export interface QueryCriteria {
  mode: "default" | "generic";
  instructions?: string;
  true?: string;
  false?: string;
  criteria?: Array<{ id: string; instructions: string; true: string; false: string; weight?: number }>;
}

export interface QuerySpec {
  question: string;
  folder: string;
  contextPaths: string[];
  criteria: QueryCriteria;
  limit?: number;
  threshold?: number;
  adjacent?: number;
  /** Where the question looks. Absent: in the whole vault. */
  scope?: Scope;
  /** A line that looks like a part of a scope and was read as words of the question. */
  stray?: string;
  /** Properties of the question note that look like a part of a scope. They do nothing. */
  aside?: string[];
}

export interface Block {
  id: string;
  path: string;
  lineStart: number;
  lineEnd: number;
  text: string;
  searchText: string;
  /** Text assembled for display when a list item needs ancestor context. */
  renderText?: string;
  /** Of a passage with nearby text: the passages that it is made of. Other ones can stand between them in the note. */
  parts?: readonly Block[];
  kind: "paragraph" | "heading" | "list" | "fence" | "table" | "callout" | "blockquote" | "yaml";
  headingPath: string[];
  parentId?: string;
  sectionId?: string;
  /** What this passage said before it was edited, newest first, as far as it was seen. See `recognize`. */
  before?: Block[];
}

export interface IndexedFile {
  path: string;
  mtime: number;
  blocks: Block[];
}

export interface Candidate extends Block {
  lexicalScore: number;
  retrievalScore?: number;
  semanticScore?: number;
}

export interface Judgement {
  /** Why this passage does not go to Jev. It is a local match, and `score` is its local rank, whatever Jev said about it before. */
  kept?: Kept;
  /** Of a kept passage: Jev read this text for this question before. */
  readBefore?: true;
  /** Jev has not judged this passage: it is shown on its local rank, and `score` is that rank. */
  unjudged?: true;
  /** The passage was edited after Jev read it. The score is that of the older text, and holds its place until a new check. */
  changed?: true;
  manuallyIncluded?: boolean;
  /** The reader took this passage out of the Selection. */
  removed?: boolean;
  /** Position in the reader's own order. Absent when they set none, or when this passage came later. */
  place?: number;
  /** It had its place while a wider passage covered it, so the reader never chose to see it there. */
  under?: boolean;
  candidate: Candidate;
  score: number;
  contribution: Contribution;
  scores: Record<string, number>;
}

export interface JevAnswer {
  noul?: number;
  choice?: string;
  probabilities?: Record<string, number>;
  confidence?: number;
}

export interface JevResponse {
  answers: Record<string, JevAnswer>;
  usage?: { input_tokens?: number; output_tokens?: number };
}

export interface QueryStats {
  searchable: number;
  shortlisted: number;
  overlapRemoved: number;
  windowLimit: number;
  truncated: boolean;
  checked: number;
  /** Too long for Jev to judge. */
  skipped: number;
  /** In private notes, and how many notes that are. They are in no other count here. */
  private: number;
  privateNotes: number;
  /** Held back from other notes, because they link to a private note or repeat one. In no other count either. */
  held: number;
  /** Shortlisted passages Jev has not judged as they are now. */
  unjudged: number;
  /** Those of the unjudged that Jev judged before they were edited. */
  changed: number;
  passed: number;
  contextChars: number;
  threshold: number;
}

/** What Jev said about one passage. */
export type Score = Pick<Judgement, "score" | "contribution" | "scores">;

/** What a scope let in, and its passages beside those of the whole vault. */
export interface Scoped extends Look { passages: number; ofPassages: number }

/** One passage of an offer: the exact text that Jev would read. */
export interface OfferedPassage { /** The key its score is stored under. */ key: string; path: string; text: string; /** Jev refused it before, so it goes in a request of its own. */ alone?: true }

/**
 * Everything that one press of “Check” sends, as it was when the reader saw it. Nothing in it is ever changed or
 * read again: a check sends from this, or does not send. Best local match first; a repeated text once.
 */
export interface Offer {
  /** The question and where it looks, in the form `askedKey` gives. */
  question: string;
  asked: Pick<QuerySpec, "question" | "criteria" | "contextPaths">;
  context: string;
  model: string;
  batchSize: number;
  passages: OfferedPassage[];
  /** Where the question looks. It is not sent. A note that does not fit it any more is not sent either. */
  scope?: Scope;
  /** Saved scores could not be read, so some of these may have been judged before. */
  scoresUnread?: boolean;
}

export interface QueryResult {
  status: "ready" | "needs-key" | "error" | "empty";
  judgements: Judgement[];
  belowThreshold?: Judgement[];
  /** Matches the result limit left out, best first. A passage the reader placed is taken back from here. */
  beyondLimit?: Judgement[];
  stats?: QueryStats;
  /** What a press of “Check” would send. Absent without a key, and when nothing is left to send. */
  offer?: Offer;
  /** Of a question with a scope: what it let in. */
  scope?: Scoped;
  /** Why Jev cannot check this question at all: something in it is private. */
  closed?: Kept;
  /** Why this passage does not go to Jev now, or nothing. For passages that a choice brings back. */
  keeps?: (block: Block) => Kept | undefined;
  /** The same result with the answers that came since. Local: it searches nothing and sends nothing. */
  update?: () => QueryResult;
  candidates: Candidate[];
  /** Every passage that was searched for this, whatever the scope. A snapshot: the index replaces it, and never changes it. */
  corpus?: readonly Block[];
  error?: string;
  warning?: string;
  selection?: "jev" | "local";
}
