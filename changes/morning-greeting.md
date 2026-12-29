---
bump: patch
title: The morning WhatsApp greets people by the name they go by
public: The morning WhatsApp can greet someone by the name they go by.
---
- `whatsapp_day_people.call_me`: a name to greet someone with, when it isn't the first name on their profile. Empty = the profile's first name, as before. Migration: `instance/migrations/20270501900000_protopia_morning_greeting.sql`. No code change.
