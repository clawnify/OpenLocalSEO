# OpenLocalSEO: The Open-Source Google Review Reply Tool for Local Businesses

[![Deploy with Clawnify](https://app.clawnify.com/deploy-button.svg)](https://app.clawnify.com/deploy?repo=clawnify/OpenLocalSEO)

Every Google review answered in your own voice. Reviews come in from your Google Business Profile every few hours, each with a reply drafted from how you describe your business. You read it, change what you want and post it. An open-source app template provided by [Clawnify.com](https://clawnify.com).

Built with **React + Tailwind** on a **Hono API** and a **SQLite** database, with a full OpenAPI surface so an agent can drive it.

## What it does

Replying to reviews helps a business on Google Maps, and Google takes down replies that read as automated. OpenLocalSEO drafts every reply and leaves the posting to you:

- **Reviews come in on their own.** The app checks each location you pick every few hours, and only reads what changed since the last check.
- **New reviews arrive with a drafted reply**, and any older one is a click away. Drafts are written from your own description of the business, in the review's language, in two to four sentences.
- **Every reply is checked before it goes out**, whoever wrote it. The app refuses stock phrases ("thrilled to hear", "your kind words"), the reviewer's name, and a reply too close to one you posted recently.
- **Sensitive reviews go to you.** Reviews of three stars or less, and anything about an injury, a refund, legal action or safety, land in a separate list for a person to answer.
- **Google's verdict comes back.** If Google rejects a posted reply, the review returns to your list with the reason.
- **Any reply can be taken down.** The review goes back to your list with the old text as its draft.
- **Health, legal and financial businesses** can switch on a setting that keeps replies from confirming that a reviewer was a patient or client.

### Auto-reply, with limits

Auto-reply is off until a person turns it on. When it is on:

- it answers only 4 and 5 star reviews, and only ones written after it was switched on, so your backlog stays with you;
- a draft the checks or the drafting model flag waits for a person instead;
- it stops at a daily cap per location;
- it never runs for health, legal or financial businesses;
- every auto-reply is listed apart, with a button to take it down.

### Your agent drafts, a person posts

The org's agent can list reviews and write drafts through the API. Posting a reply, taking one down and changing the settings refuse anything but a person.

## Setup

1. Deploy it with the button above.
2. Connect **Google Business Profile** in your workspace's Integrations, with the Google account that manages your business on Maps. The app never sees the password or the token.
3. Pick the locations to answer for, and describe your business under Settings.
4. Read in your reviews. After that, the app checks every few hours by itself.

Drafting uses your workspace's model key. To change the model, set `LOCAL_SEO_MODEL` to any OpenRouter model id.

## Run it locally

```bash
pnpm install
pnpm dev
```

Without a Google connection the app opens on its setup steps. `demo/seed.sql` holds a fictional bike shop with two locations to try the screens with.

<!-- clawnify:access:start -->
## Sign-in and access

On [Clawnify](https://clawnify.com), sign-in, access and roles are run by the platform, not written into this app: they are the code where one mistake exposes your data.

- **One sign-in for every app.** Your team signs in to Clawnify once. This app has no login page, password reset or user table of its own.
- **Private by default.** Only your workspace's members and agents can open it. Every other request is refused before it reaches the app's code. Owners can require two-factor sign-in.
- **People and roles.** Each request carries the verified person (`user(c)` from `@clawnify/app`), and `members(env)` (0.4.20 and later) lists the workspace with names, photos and roles. `hasRole(c, "admin")` keeps an action to admins on Team plans and above.
- **Public only where declared.** As shipped, `clawnify.json` opens these paths to anyone under `api.public_routes`: `/api/sync/run` (POST). Everything else stays private.

Running this app outside Clawnify? There is no sign-in in the code, so put your own in front of it. [How access works](https://docs.clawnify.com/concepts/apps/#who-can-open-your-app)
<!-- clawnify:access:end -->

## License

MIT
