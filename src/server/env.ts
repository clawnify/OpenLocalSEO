// The shared vocabulary every server module imports: the bindings, the app
// type, and the few helpers that would otherwise be rewritten per file.

import { OpenAPIHono, z } from "@clawnify/app";
import type { CredentialBinding } from "@clawnify/connections";

export interface Env {
  Bindings: {
    DB: D1Database;
    /** The connection broker. Present on the platform, absent locally. */
    CREDENTIALS?: CredentialBinding;
    /** Minted per org by the platform: the queue and Company Knowledge use it. */
    CLAWNIFY_TOKEN?: string;
    CLAWNIFY_ORG_ID?: string;
    /** The org's own OpenRouter key, else its managed one. Drafts need it. */
    OPENROUTER_API_KEY?: string;
    /** Set beside the key: the org's regional host when it has a data region. */
    OPENROUTER_BASE_URL?: string;
    /** Overrides the model that writes replies. */
    LOCAL_SEO_MODEL?: string;
  };
}

export type Bindings = Env["Bindings"];
export type App = OpenAPIHono<Env>;

export const now = () => new Date().toISOString();

export const ErrorSchema = z.object({ error: z.string() }).openapi("Error");
export const OkSchema = z.object({ ok: z.boolean() }).openapi("Ok");

export function ok<T extends z.ZodTypeAny>(description: string, schema: T) {
  return { description, content: { "application/json": { schema } } };
}

export function fail(description: string) {
  return { description, content: { "application/json": { schema: ErrorSchema } } };
}

export const NO_ORG = { error: "No organisation on this request" } as const;

/** Callers that act for a person. Posting to Google is public, so only these may. */
export const PERSON_CALLERS = ["user", "api"];
