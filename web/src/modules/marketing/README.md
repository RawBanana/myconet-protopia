# Marketing assets

What the community posts and prints, in folders. Route: `/marketing` (menu › Work). Instance migration `20270415900000`.

- **Folders** (`marketing_folders`) go one deep: a folder can hold folders, those can't. A folder is removed when it is empty.
- **Files** (`marketing_assets`): pictures, PDFs, MP4 and MOV, up to 25 MB each and 400 MB together
  (`private.marketing_has_room()`), in the private bucket `marketing`, with a little picture beside each for the list.
  `files.ts › addFile` stores each file and `addRows` saves their rows in one go (one save per file made every open page reload); it draws photos again as JPEG (an iPhone's format opens everywhere, and where it was taken is dropped);
  PNG, SVG, PDF and clips stay as they are, so a clip can still say where it was filmed.
- **Who:** accepted people (`private.i_am_accepted()`) read and add, and can say an approved one was posted. Whoever added one
  and the team (admins, circle leads) change and remove it. Only the team approves. New words by someone who isn't on the team
  make it a draft again. The database decides (`private.marketing_asset_guard`); the page only hides buttons.
- **Status:** Draft, Approved, Posted (where and when).
- **Copy link** gives this page's address, for people who sign in. With **Make a public link** on (team, never a draft) it gives
  `/api/marketing/<id>.<ext>`, which anyone can open: a posting tool can fetch it. Turning it off closes the address.
- The list comes at once without files; pictures get signed addresses kept while the page is open (`files.ts › useSigned`).

## Reason and use

`reason` is why we have it, in our own words (Launch, Ask people…); `uses` is how it can be used, from a short list
(`assets.ts › USES`, and the check in the database: change both). Search finds both, and each has a filter.

## Into the posting schedule (Postiz)

Instance migration `20270417900000`. Off until the server secret `POSTIZ_API_KEY` is set; then **Schedule a post** shows on
approved files, for the team.

- **Channels:** only those in the Postiz group with the community's name (`postiz.ts › channelsOf`). One Postiz workspace can
  hold other people's channels: they are neither shown nor accepted.
- **Going in** (`postiz-server.ts › schedule`): written in `marketing_posts` first, then Postiz fetches the file from an address
  that ends after 15 minutes, then the post is made with the approved words. No answer after it was sent: **Not sure**, and never
  tried again by itself, so nothing goes out twice.
- **LinkedIn** gets the words without their hashtags (`postiz.ts › wordsFor`); the form says so before it goes.
- **While it waits** the words, the approval and the file stay as they are (`private.marketing_asset_keep_schedule`).
- **Coming back** (`check`): Postiz is asked when someone opens the page and a post's time has come, or an hour went by. Moved
  there, posted (with its link), refused or taken off: it shows here, and the file becomes Posted, where and when.
- A poll or question sticker on a story can't be sent through Postiz; it is added in Instagram itself.

## Posting plan

`/marketing/plan` (`plan/`), instance migration `20270519900000`. Three posts a day (`marketing_slots`: our assets, a film, someone here), each with an hour and places the team can change.

- **What they are about** is worked out on each load (`plan/lib.ts › topics`, `plan`) from public events, standing sessions, our own confirmed programs and the steps of the order of
  events that have a `post_reason`. Nothing of that is stored, so it moves with the program. A retreat of someone else's is never named, and while one has the whole place nobody is invited to come by.
  That counts from its entry in the year, from a calendar event with "No other guests on these days", and while nobody has decided it yet. Our own meetings aren't suggested.
- **Chosen ones** (`marketing_plan`) stay. `topic_mark` keeps the days and hours they were planned with; when those no longer match, the post says "The plan changed" and is not handed over.
- **The yes** (`marketing_plan_yes`) is an admin's, for one post or the week at once, for the file and words as they were on the page. Changing the words takes it back.
  Films and posts from people also need "Everyone who can be recognised said yes".
- **Handing over** (`postiz-server.ts › schedulePlanned`): checks the program once more, then one post per connected place.
- **What came of it** (`marketing_results`): opened links and contacts per reason. From three posts a reason moves up or down in the suggestions (`learned`).
- `/order` shows this week's posts and the step each helps (`plan/order.ts`).

**Second brain:** not written there yet. Follow-up: a note per folder with the words and where each was posted.
