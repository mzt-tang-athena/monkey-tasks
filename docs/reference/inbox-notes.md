# Inbox Notes

How the Inbox Notes tab reads, shows and saves the notes in `Inbox/`.

## Pieces

`features/inbox-notes` shows the notes in `Inbox/` as a card grid, newest
first, in one column or two. It reads no task state and does not use the
task store. The tab's action is the note composer. The header is a
search bar with the view button inside it, and the note count under it.
The search filters by title and body as you type. The view choice is the
`inboxColumns` setting, so it survives a restart. A search does not.

| Piece | Holds |
|---|---|
| `inbox-notes-screen.tsx` | The read, the grid, the header and the bottom bar's action slot. |
| `note-editor-screen.tsx` | The body-only editor and its conflict notice. |
| `note-edits-provider.tsx` | The one owner of each note's typed text, and its save. |
| `components/report-note-edits.tsx` | What the queue of unsaved text says of a lost note, or of a save that failed off the page. |
| `hooks/use-back-saves.ts` | Back in the editor: save, then leave. |
| `lib/note-edits.ts` | The store of typed texts, over the draft files in `lib/drafts`. |
| `components/inbox-header.tsx` | The search bar, the view button and the count line. |
| `components/note-card.tsx` | One card: the name as the title and the body as the preview. A one-column card shows more of the body. |
| `components/note-dock.tsx` | The Add button and the note sheet. |
| `components/note-form.tsx` | The body field, the optional title and the send control. |
| `hooks/use-note-sheet.ts` | The sheet's clock and its title field. The draft is `lib/drafts/use-draft.ts`, and `features/capture/sends-provider.tsx` saves it. |

## The model

`lib/inbox-notes/model.ts` holds the name and preview rules as pure
functions. A bare `YYYYMMDDHHmm` name shows as a local date and time.
Every other name shows exactly as written, so a slug or a sentence
keeps its words. A card shows up to eight lines of the body with the markdown
marks gone and the indentation flattened. Search reads the whole body in
that plain form, and every word of the query must match. A long name wraps after a hyphen,
never inside a word. `lib/inbox-notes/read-inbox.ts`
lists, reads, creates and saves the notes. A read never makes the
folder; the first capture does.

A save writes the body below the frontmatter through
`writeNoteIfUnchanged`. The frontmatter keeps every byte, a byte order
mark included. A body typed under a fence that ends the file starts on
its own line. `round-trip.test.ts` checks both on generated notes.

`lib/inbox-notes/body-text.ts` turns the body into the field's text and
back. A save changes only the lines that the user typed. The other
lines keep their own endings. A note with CR or mixed endings can
change more, as `20261228-mixed-line-endings-keep-every-line` says.

A conflict keeps the draft and offers Save a copy, Reload note and Keep
editing. ADR `20261117-inbox-note-model` records the model.

Typed text is a draft file until the note holds it. Save and Back write
it. Cancel and Reload note drop it. ADR
`20261228-typed-text-is-a-draft-file-until-it-lands` has the rules.
