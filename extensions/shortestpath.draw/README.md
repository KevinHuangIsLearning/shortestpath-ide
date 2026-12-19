# ShortestPath Notes

The fourth navigation tab embeds Excalidraw locally. Scripts, translations and fonts
ship with the IDE; drawing requires no account, server or network connection.

The library starts with 16 editable competition templates: arrays, indexed grids,
binary trees, a linked list, a key-value table, undirected graphs, coordinate axes,
a number line, a Venn diagram, a triangle and a hexagon. Templates use consistent
outline styling and localized names. Existing custom library items are kept;
templates are seeded once per saved draft and removing them is remembered.
The online library browser and publishing actions are hidden. Local library
import/export and adding canvas selections to the library remain available.
Template sources and their MIT license are recorded in `THIRD_PARTY_NOTICES.txt`.

Notes uses the native Explorer. Opening a note selects its existing tab or creates
a new one. Renaming a note updates its tab title.

Independent notes mirror the Explorer hierarchy under `.shortestpath/drafts/`
in the first local workspace folder. For example, a note named `BFS` in `Graphs`
stores its Markdown in `Graphs/BFS/notes.md`, its drawing in
`Graphs/BFS/drawing/draft.json` and its saved address in `Graphs/BFS/website.json`.
The drawing and address files are created on demand. Each directory has a hidden
`.entry.json` with its stable ID and type. The root `active.json` tracks selection.
On first use, existing `files.json` data is imported and retained as a backup.
With no local workspace folder, the same layout uses extension storage.

Drawings autosave one second after the last operation; holding the pointer pauses
autosave until release. File/mode switches and hiding the page flush pending edits.
The native tab bar offers "Draw beside Code" to open the same
drawing alongside editor groups, and the companion tab can return to Notes.
Right-click a drawing in the file tree to clear, import or export it. Clear Drawing
and Import require confirmation before replacing the selected file. Export uses a
native format picker and file dialog for `.excalidraw`, PNG or SVG. The canvas has
no duplicate file toolbar; save failures retain an inline retry action.

Run `npm ci`, `npm test` and `npm run typecheck` in this directory. The repository's
`compile-oi-extensions` command builds the extension and its offline Webview assets.

The native file tree uses Explorer row inputs for creating and renaming notes and folders. Drag a note or folder into another folder, or into the empty tree area to move it to the root.
