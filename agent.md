# OpenLocalSEO: agent guide

## Applying the deploy answers

The person answered up to three questions when they deployed: `about`, `tone`
and `signature`. Write them into `src/server/defaults.ts` and change nothing
else.

- `DEFAULT_VOICE`: two or three plain sentences built from `about` and `tone`,
  in the owner's words: what the business does, where, and how they talk to
  customers. Keep any phone number or email they gave, since drafts send
  unhappy customers to it. Do not invent facts they did not give.
- `DEFAULT_SIGNATURE`: the `signature` answer as written, or leave it empty.
- `DEFAULT_REGULATED`: `true` only when `about` describes a clinic, dentist,
  doctor, therapist, lawyer, accountant or financial adviser.

Auto-reply stays off. Only a person turns it on, in Settings.

## Division of labour

**You may read reviews and draft replies. A person posts them.**

- `GET /api/reviews?status=new` lists reviews waiting for a reply, newest
  first. `?status=flagged` lists the ones that need a person.
- `POST /api/reviews/{id}/draft` writes a draft from the business's voice.
- `PATCH /api/reviews/{id}` with `{ "draft": "..." }` saves your own wording.
- Posting (`POST /api/reviews/{id}/reply`), taking a reply down and changing
  settings refuse agents. Never try another route to Google for these.

When you write a reply yourself: the review's language, two to four sentences,
never the reviewer's name, no stock phrases ("thrilled to hear", "your kind
words"), and never a copy of an earlier reply. For a health, legal or financial
business, never confirm that the reviewer was a patient or client.
