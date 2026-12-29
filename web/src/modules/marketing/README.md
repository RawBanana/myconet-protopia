# Marketing assets

What the community posts and prints, in folders. Route: `/marketing` (menu › Work). Instance migration `20270415900000`.

- **Folders** (`marketing_folders`) go one deep: a folder can hold folders, those can't. A folder is removed when it is empty.
- **Files** (`marketing_assets`): pictures, PDFs, MP4 and MOV, up to 25 MB each and 400 MB together
  (`private.marketing_has_room()`), in the private bucket `marketing`, with a little picture beside each for the list.
  `files.ts › addFile` draws photos again as JPEG (an iPhone's format opens everywhere, and where it was taken is dropped);
  PNG, SVG, PDF and clips stay as they are, so a clip can still say where it was filmed.
- **Who:** accepted people (`private.i_am_accepted()`) read and add, and can say an approved one was posted. Whoever added one
  and the team (admins, circle leads) change and remove it. Only the team approves. New words by someone who isn't on the team
  make it a draft again. The database decides (`private.marketing_asset_guard`); the page only hides buttons.
- **Status:** Draft, Approved, Posted (where and when).
- **Copy link** gives this page's address, for people who sign in. With **Make a public link** on (team, never a draft) it gives
  `/api/marketing/<id>.<ext>`, which anyone can open: a posting tool can fetch it. Turning it off closes the address.
- The list comes at once without files; pictures get signed addresses kept while the page is open (`files.ts › useSigned`).

**Second brain:** not written there yet. Follow-up: a note per folder with the words and where each was posted.
