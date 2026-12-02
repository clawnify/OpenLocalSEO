// Drafting a reply to one review. The model writes from the business's own
// words (its voice setting and, when pinned, its Company Knowledge offering)
// and says when a person has to look before anything is posted. The rules
// Google enforces are checked again in code (lint.ts) on whatever comes back.

import { offering } from "@clawnify/knowledge";
import type { Bindings } from "./env.js";
import { lintReply } from "./lint.js";

const DEFAULT_MODEL = "anthropic/claude-haiku-5.5";
const DEFAULT_BASE = "https://openrouter.ai/api/v1";

export interface DraftContext {
  business: string; // the location's name
  category: string;
  voice: string;
  signature: string;
  regulated: boolean;
  review: { reviewer: string; rating: number; comment: string };
  /** Replies already on Google for this location, newest first: not to repeat. */
  recent: string[];
}

export interface Draft {
  reply: string;
  /** Why a person must decide, or null when the reply may go out as it is. */
  needsPerson: string | null;
}

const SYSTEM = `You write the owner's public reply to one Google review of a local business.

How the reply reads:
- In the language the review is written in. If the review has no text, in the language of the business's description.
- Two to four short sentences. Plain, warm, specific to what the review says. No exclamation marks in a row, no emoji.
- Sounds like the owner talking, not a company. Never use stock phrases such as "thrilled to hear", "your kind words", "we truly appreciate", "valued customer", "don't hesitate to reach out", "we look forward to serving you again".
- Never write the reviewer's name. Never repeat personal details, order numbers or prices from the review.
- Say what the business does and where, once and naturally, only where it fits the sentence (for example "the hardware shop in Padova"). Never stuff keywords.
- Different wording from every reply in RECENT REPLIES.
- For a negative review: acknowledge it, do not argue, do not admit legal fault, offer a way to talk offline using only contact routes given in the business description.
- If the business is REGULATED (health, legal, financial): never confirm or imply that the reviewer is or was a patient or client, and never mention any treatment, case or account.
- Never sign the reply or add a closing name: the app adds the signature.

When a person must decide (set needs_person to a short reason, in English):
- The rating is 3 stars or less.
- The review mentions health, injury, legal action, a refund or payment dispute, discrimination, safety, an employee by name, or anything that could be a legal matter.
- The review looks like spam, is about a different business, or makes a claim you cannot answer without facts.
Otherwise needs_person is null.

Respond ONLY with JSON: {"reply": "...", "needs_person": null | "reason"}`;

function prompt(c: DraftContext, offer: string | null): string {
  return [
    `BUSINESS: ${c.business}${c.category ? ` (${c.category})` : ""}`,
    `REGULATED: ${c.regulated ? "yes" : "no"}`,
    `HOW THE OWNER DESCRIBES THE BUSINESS AND HOW THEY TALK:\n${c.voice || "(not set)"}`,
    offer ? `WHAT THE BUSINESS OFFERS (from its own documents):\n${offer.slice(0, 4000)}` : "",
    `RECENT REPLIES:\n${c.recent.slice(0, 8).map((r) => `- ${r.replace(/\s+/g, " ").slice(0, 300)}`).join("\n") || "(none)"}`,
    `REVIEW (${c.review.rating} stars):\n${c.review.comment || "(no text, rating only)"}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

async function complete(env: Bindings, messages: { role: string; content: string }[]): Promise<Draft> {
  const base = (env.OPENROUTER_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.OPENROUTER_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: env.LOCAL_SEO_MODEL || DEFAULT_MODEL,
      temperature: 0.8,
      max_tokens: 600,
      response_format: { type: "json_object" },
      messages,
    }),
  });
  if (!res.ok) throw new Error(`The model answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? "";
  const json = JSON.parse(content.slice(content.indexOf("{"), content.lastIndexOf("}") + 1)) as {
    reply?: unknown;
    needs_person?: unknown;
  };
  return {
    reply: typeof json.reply === "string" ? json.reply.trim() : "",
    needsPerson: typeof json.needs_person === "string" && json.needs_person.trim() ? json.needs_person.trim() : null,
  };
}

/** Write a reply. One retry when the first one breaks a rule; then a person decides. */
export async function draftReply(env: Bindings, ctx: DraftContext): Promise<Draft> {
  if (!env.OPENROUTER_API_KEY) throw new Error("Drafting needs a model key: add OPENROUTER_API_KEY, or run the app on Clawnify.");
  let offer: string | null = null;
  try {
    offer = (await offering(env))?.body ?? null;
  } catch {
    // The offering is extra context; a draft without it is still a draft.
  }
  const messages = [
    { role: "system", content: SYSTEM },
    { role: "user", content: prompt(ctx, offer) },
  ];
  let draft = await complete(env, messages);
  let problems = lintReply({ reply: draft.reply, reviewer: ctx.review.reviewer, recent: ctx.recent });
  if (problems.length) {
    messages.push({ role: "assistant", content: JSON.stringify({ reply: draft.reply, needs_person: draft.needsPerson }) });
    messages.push({ role: "user", content: `Rewrite it. Problems: ${problems.join(" ")}` });
    draft = await complete(env, messages);
    problems = lintReply({ reply: draft.reply, reviewer: ctx.review.reviewer, recent: ctx.recent });
  }
  // The rating rule is the app's, not the model's: it holds even if the model forgets it.
  const reasons = [
    ctx.review.rating <= 3 ? `${ctx.review.rating}-star review` : null,
    draft.needsPerson,
    problems.length ? problems[0] : null,
  ].filter(Boolean);
  return { reply: withSignature(draft.reply, ctx.signature), needsPerson: reasons.length ? reasons.join("; ") : null };
}

/** The signature is the owner's fixed text, so code adds it rather than the model. */
function withSignature(reply: string, signature: string): string {
  const sig = signature.trim();
  if (!reply || !sig) return reply;
  const body = reply.trimEnd();
  return body.endsWith(sig) ? body : `${body}\n${sig}`;
}
