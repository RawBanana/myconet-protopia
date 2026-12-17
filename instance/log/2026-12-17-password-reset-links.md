# 2026-12-17 — Password reset links said "expired" as soon as they were opened

- **Who:** Roux (with Claude)
- **Why:** Roux: resetting a password showed "token expired" right when the link from the email was opened.
- **Cause:** the reset page traded the link's `?code=` for a session itself, but the browser Supabase client already does that by itself as it starts (`detectSessionInUrl`, on by default in `@supabase/ssr`). The page's second trade always failed, so every fresh link showed the "expired" message.
- **What:** the reset page waits for the client to start and uses the session it made (`web/src/app/auth/reset-password/page.tsx`). It also takes `?token_hash=&type=recovery` links, which it spends only when the new password is sent: they work in any browser (the `?code=` links only worked in the browser that asked) and a mail scanner that opens the link first can't use them up.
- **Email template (after this is deployed, not before):** `instance/auth-emails/recovery.html` now links to `https://portal.protopia.community/auth/reset-password?token_hash={{ .TokenHash }}&type=recovery`. Apply it with the Management API as in `instance/auth-emails/README.md` (`mailer_templates_recovery_content`). Until it's applied, emails keep `{{ .ConfirmationURL }}`, which the page fix alone makes work in the same browser.
