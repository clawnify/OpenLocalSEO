// The checks every reply passes before it can be posted, whoever wrote it.
//
// Google removes review replies that read as automated: stock phrases, the
// same reply sent to several reviewers, and replies that name the reviewer or
// echo specifics back. These are checked in code, not left to the model.

/** Phrases that mark a reply as machine-written. Lower case. */
export const STOCK_PHRASES = [
  "thrilled to hear",
  "your kind words",
  "we truly appreciate",
  "we appreciate your feedback",
  "thank you for taking the time",
  "thank you so much for your feedback",
  "we're delighted",
  "we are delighted",
  "valued customer",
  "valued feedback",
  "means the world to us",
  "we look forward to serving you again",
  "don't hesitate to reach out",
  "do not hesitate to reach out",
  "your satisfaction is our top priority",
  "we strive to",
  "glad you enjoyed your experience",
];

export const MAX_REPLY_CHARS = 1500;

export interface LintInput {
  reply: string;
  reviewer: string;
  /** Replies already on Google for this location, newest first. */
  recent: string[];
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Words in a's set that b shares, over a's set: 1 is a copy. */
function overlap(a: string, b: string): number {
  const wa = new Set(norm(a).split(" ").filter((w) => w.length > 2));
  const wb = new Set(norm(b).split(" ").filter((w) => w.length > 2));
  if (wa.size === 0) return 0;
  let same = 0;
  for (const w of wa) if (wb.has(w)) same++;
  return same / wa.size;
}

/** Every reason the reply cannot go out as it is. Empty means it passes. */
export function lintReply({ reply, reviewer, recent }: LintInput): string[] {
  const problems: string[] = [];
  const text = reply.trim();
  if (!text) return ["The reply is empty."];
  if (new TextEncoder().encode(text).length > 4096) problems.push("Google takes at most 4096 bytes.");
  else if (text.length > MAX_REPLY_CHARS) problems.push("Keep it under 1,500 characters: long replies read as automated.");

  const low = norm(text);
  const hits = STOCK_PHRASES.filter((p) => low.includes(norm(p)));
  if (hits.length) problems.push(`Reads as automated: "${hits[0]}".`);

  // Any name part of three letters or more, so "Maria R." is caught by "maria".
  const names = norm(reviewer)
    .split(" ")
    .filter((w) => w.length >= 3);
  const words = new Set(low.split(" "));
  if (names.some((n) => words.has(n))) problems.push("Leave the reviewer's name out: Google often rejects replies that name them.");

  if (recent.some((r) => overlap(text, r) >= 0.8)) problems.push("Too close to a reply already posted: write it differently.");
  return problems;
}
