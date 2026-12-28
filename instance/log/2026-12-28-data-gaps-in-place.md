# 28 Dec 2026: data gaps dealt with on their page (Roux)

- Roux: "You need to be able to action the data gaps from the data gaps page."
- `/data-gaps`: sort what WhatsApp couldn't place (task, someone's details, answer, shopping, note, feedback), answer gaps with buttons and lists, change what was saved. Module `web/src/modules/gaps/`.
- Migration `20270405900000_protopia_data_gaps_in_place.sql`, before the portal goes out. Test: `supabase/tests/data-gaps-in-place.sql`, 24 checks on a local copy.
- Second brain: notes and answers land in `brain_notes` as from WhatsApp; a changed answer replaces its note.
- Status: tested on a local copy with made-up people; not live when this was written.
