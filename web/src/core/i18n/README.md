# Languages

Write the portal's text in English, in the page, as always. The JSX runtime in this folder (`jsxImportSource` in
`tsconfig.json`) looks up every text when it's drawn and puts the reader's language in its place. A text that isn't in the
dictionary shows in English, so nothing breaks when a new one hasn't been translated yet.

- **Which language:** the one chosen in the top bar (cookie `lang`, and `user_metadata.lang` on the account for a new
  device), else the first one the browser asks for that we have, else English.
- **What isn't translated:** what people write (tasks, chat, the Playbook), names, and text in the database. `translate="no"`
  on an element keeps its text as it is. Emails and WhatsApp messages have their own texts.
- **Text React doesn't draw** (a file's name, a comparison in a search): `tr('…')` from `current.ts`. `confirm`, `alert` and
  `prompt` are done for you.
- English readers download nothing extra.

## After changing text

```
node scripts/i18n.mjs                  # what each language misses
node scripts/i18n.mjs --todo es        # those texts, as JSON to fill in
node scripts/i18n.mjs --add es f.json  # put them in (checks the {0} holes)
node scripts/i18n.mjs --prune          # take out what's no longer used
```

`{0}`, `{1}` stand for what the page fills in: a name, a number, or an element such as a link. They may change places, but
every one has to be there. Something listed that nobody ever reads goes under `not` in
`scripts/i18n-lists.json`; a piece the script can't see goes under `also`.

## A new language

1. Make `dict/<code>.json` with `{}`, then use `--todo` and `--add`. Give `Jan`, `Feb`… in the way that language writes them, without a dot (some pages put one after a date).
2. Add it to `languages.ts` (its own name for itself) and `dicts.ts`.
