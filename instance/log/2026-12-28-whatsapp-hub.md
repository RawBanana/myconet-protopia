# 28 Dec 2026: ask and change anything on WhatsApp (Roux)

- Built: the central tools in the database (`20270329900000_protopia_hub.sql`), the WhatsApp engine (`hub.ts`, and `anything.ts` hands questions and other changes to it), `/api/mcp` for AI apps, and "Ask and change anything" in Admin › WhatsApp › Team.
- Order to go live: the migration, then the website (its copies of `anything.ts` and `hub.ts`), then the portal.
- A stay changed this way doesn't email the guest: the reply says so and links to the stay.
- Status: tested on a local copy of the database; not live when this was written.
