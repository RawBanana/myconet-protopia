---
bump: patch
title: Handing over is easier
public: The list of people to pass things on to only shows people who are part of the community now, and a long list can be unticked in one tap.
---
- `/handover`: "Pass on to" offers the people the database accepts (`handover_people`); "Select none" on lists of more than three.
- Today: "Arrive" and "Leave" when several people come or go together.
- Migration: `instance/migrations/20270324900000_protopia_handover_people.sql`. Without it the list shows everyone, as before.
