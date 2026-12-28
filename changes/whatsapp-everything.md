---
bump: minor
title: Ask and change anything on WhatsApp
public:
  - The team can ask anything on WhatsApp, about stays, beds, money, tasks, the schedule or messages, and change it from there. Everyone sees and changes only what they may in the portal.
  - Deletes, money, bookings and messages to others wait for a yes, and most other changes can be undone.
  - Claude and other AI apps can use the same tools with a key from Admin › WhatsApp › Team.
---
Roux: "ask any kind of general questions and make updates … through the same MCP API architecture, whatever the one central
root is into everything". One function in the database, `public.hub_call` (`instance/migrations/20270329900000_protopia_hub.sql`),
looks up, changes, acts and undoes as the person who asks, so row level security and the existing checks decide. Which tables,
columns and actions there are is a list in the migration (`private.hub_tables`, `private.hub_actions`); a new one added there is
on every surface at once. Surfaces: WhatsApp (`web/src/modules/whatsapp/team/hub.ts`, copied to the website) and AI apps
(`/api/mcp`). Roles, who may use this, and bed approval can't be changed through it. Needs the migration first; without it
WhatsApp and the page work as before. Tests: `hub.test.ts`, `supabase/tests/hub-boundary.sql`.
