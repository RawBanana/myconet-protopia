---
bump: minor
title: The Playbook, how the place works, in one place
public: A Playbook page with everything about visiting, living here and running the place. You see the pages meant for you, and can search them; admins edit them in the portal.
---
Roux (Protopia, 21 Dec): "add the playbook in the portal which will be the complete playbook with internal and external
bringing everything together", with the internal half in two layers (residents, team). A new optional module,
`"playbook"` in `instance/config.jsonc` › modules: a Playbook item under Community and the pages `/playbook`,
`/playbook/<page>` and `/playbook/edit` (`web/src/modules/playbook/`, see its README). Row security decides who reads
which page. The assistant reads the pages too, with the same limits.

Second brain: the pages live in the portal's database for now; writing them to the second brain as notes is a
follow-up. Undo: every earlier version is kept and can be put back.

Tables `playbook_pages` and `playbook_versions`: `instance/migrations/20270213900000_protopia_playbook.sql`.
