---
bump: minor
title: Scenarios for the order of events
public: Under Order of events, Scenarios lets the team try out who does what, who is here and what comes first, see what gets stuck, and make it the plan only when they choose to.
---
Asked for: scenarios of how things could run, to improve the plan.
- `/order/scenarios`: the plan and up to five scenarios side by side: what's now, what's stuck, steps with no lead, who has most, who is here with nothing to do.
- In a scenario: take someone out or add someone (also someone new, like "a farm lead"), another day, other owners and leads, another order, a step parked, something supposed done. "Who could take it" offers someone here with a reason to.
- Saved by itself, and nothing else changes. "Make this the plan" shows every change first and does them together; Undo puts back what nobody changed since. Who is here, new people and what is supposed never reach the plan.
- Migration: `instance/migrations/20270418900000_protopia_brain_scenarios.sql` (run it before this code goes live; without it the page says so).
