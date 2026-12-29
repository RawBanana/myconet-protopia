---
bump: patch
title: The Operations board opens with fewer trips to the database
public: The Operations board asks the database for less before it opens.
---
Nothing on the board changes. What there is to decide was read in six trips one after another, after the person's role and before
the names: eight in a row. It's three now, and seven reads fewer: links, projects, people and names came twice. A Cloudflare Worker
has at most six requests waiting at once, so each extra read also held up the others. A meeting's page uses the same list and gains
too. No database change.
