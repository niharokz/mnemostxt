# Keyboard shortcuts

Notepad++ defaults. They work the same on Linux, Windows, the web and (with a
hardware keyboard) Android. In the app: **? → Keyboard shortcuts** (F1).
Generated from `frontend/src/ui/commands.js`.

Change any of them in **Preferences → Keyboard**, or in `settings.json`:
`"keybindings": { "edit.duplicate": ["Ctrl+Shift+D"], "file.print": [] }`
(a list replaces the keys, an empty list removes them; the ids are shown in Preferences).

Mouse: **Alt+drag** selects a column · **Ctrl+click** adds a cursor ·
**middle-click** a tab closes it · a lone **Alt** opens the collapsed menu.

## File

| Action | Keys |
|---|---|
| New | `Ctrl+N` |
| Open file | `Ctrl+O` |
| Reopen closed file | `Ctrl+Shift+T` |
| Save | `Ctrl+S` |
| Save as | `Ctrl+Alt+S` |
| Save all | `Ctrl+Shift+S` |
| Close | `Ctrl+W` · `Ctrl+F4` |
| Close all | `Ctrl+Shift+W` |
| Print | `Ctrl+P` |
| Exit | `Alt+F4` |
| Next tab | `Ctrl+Tab` · `Ctrl+PageDown` |
| Previous tab | `Ctrl+Shift+Tab` · `Ctrl+PageUp` |

## Edit

| Action | Keys |
|---|---|
| Undo | `Ctrl+Z` |
| Redo | `Ctrl+Y` · `Ctrl+Shift+Z` |
| Cut | `Ctrl+X` |
| Copy | `Ctrl+C` |
| Paste | `Ctrl+V` |
| Select all | `Ctrl+A` |
| Duplicate current line | `Ctrl+D` |
| Delete current line | `Ctrl+Shift+L` |
| Cut current line | `Ctrl+L` |
| Move line up | `Ctrl+Shift+Up` |
| Move line down | `Ctrl+Shift+Down` |
| Swap line with previous | `Ctrl+T` |
| Join lines | `Ctrl+J` |
| UPPERCASE | `Ctrl+Shift+U` |
| lowercase | `Ctrl+U` |
| Toggle single-line comment | `Ctrl+Q` |
| Single-line comment | — (Ctrl+K is Quick find since 0.1.2; set a key in Preferences → Keyboard) |
| Single-line uncomment | `Ctrl+Shift+K` |
| Block comment | `Ctrl+Shift+Q` |
| Word completion | `Ctrl+Enter` · `Ctrl+Space` |
| Add cursor above | `Ctrl+Alt+Up` · `Alt+Shift+Up` |
| Add cursor below | `Ctrl+Alt+Down` · `Alt+Shift+Down` |
| Add next occurrence | `Ctrl+Alt+D` |
| Select all occurrences | `Alt+F3` |

## Search

| Action | Keys |
|---|---|
| Find | `Ctrl+F` |
| Replace | `Ctrl+H` |
| Find next | `F3` |
| Find previous | `Shift+F3` |
| Quick find: notes by name, then text inside them | `Ctrl+K` |
| Find in files | `Ctrl+Shift+F` |
| Go to line | `Ctrl+G` |
| Go to matching brace | `Ctrl+B` |
| Select to matching brace | `Ctrl+Alt+B` |
| Toggle bookmark | `Ctrl+F2` |
| Next bookmark | `F2` |
| Previous bookmark | `Shift+F2` |

## View

| Action | Keys |
|---|---|
| Sidebar | `Ctrl+Shift+E` |
| View / Edit (markdown, CSV) | `Ctrl+Shift+V` |
| Markdown preview | `Ctrl+Shift+M` |
| Word wrap | `Alt+Z` |
| Zoom in | `Ctrl+=` · `Ctrl+Num+` |
| Zoom out | `Ctrl+-` · `Ctrl+Num-` |
| Restore default zoom | `Ctrl+0` · `Ctrl+Num/` |
| Fold all | `Alt+0` |
| Unfold all | `Alt+Shift+0` |
| Fold current level | `Ctrl+Alt+F` |
| Unfold current level | `Ctrl+Alt+Shift+F` |
| Split view (two notes side by side) | `Ctrl+\` |
| Switch pane (split view) | `Ctrl+Alt+\` |
| Focus mode: full screen, only the note (desktop) | `F11` · `Ctrl+Alt+Z` (F11 or Escape leaves it; with vim on, F11) |
| Mini window, always on top (desktop) | `F12` |

## Notes

| Action | Keys |
|---|---|
| Home: inbox, recently edited, pinned folders | `Alt+H` · the logo |
| Today's note | `Alt+D` |
| Move to… (another folder; an inbox note gets a name from its first line) | `Ctrl+M` |
| Check notes (conflict copies, empty notes, broken [[links]], very large files) | — (Notes menu) |
| Go to file | `Ctrl+Shift+O` |
| Go to heading | `Ctrl+Shift+G` |
| Open link under cursor | `Alt+Enter` |

## Everything else

`Ctrl+Shift+P` opens the command palette: every command by name, the ones
used last at the top.

## Vim mode

The *Vim* switch in the status bar (or Edit → Vim mode; per device) turns on
vim keys in the editor, not in Compare. While it is on, Ctrl+<key> belongs to
vim (Ctrl+D, Ctrl+V, Ctrl+R …), except Ctrl+S, Ctrl+Shift+S, Ctrl+W and
Ctrl+Tab / Ctrl+Shift+Tab. `:w` saves, `:q` closes the tab, `:wq` and `:x`
do both, `:wa` saves all. The status bar shows the mode.

## Quick capture (desktop)

`Ctrl+Alt+N` from any app while MnemoTXT runs (keep it in the tray) opens a
small window: `Ctrl+Enter` saves it as a new note in the inbox, `Escape`
closes it. Preferences → This device → Quick capture key changes or clears
the key. Linux needs X11.

`Ctrl+Alt+M` (0.1.2) brings the main window to the front from any app, or
hides it when it already is in front (Preferences → This device → Show/hide
key). With *Start with Windows/Linux* on, MnemoTXT starts hidden in the tray.

## Phone

The formatting bar above the keyboard: bold, italic, heading (taps cycle
# → ## → ### → none), list, checkbox, quote, link (a link on the clipboard
is filled in), code, outdent, indent; `#{}` swaps it for the symbol keys.
Tapping a checkbox in the View ticks it in the note. A quick sideways swipe
on the page goes to the next or previous tab. Long-press the app icon for
New note, Today's note, Search and Quick capture.

## Compare

`Ctrl+Alt+Shift+C` compares two folders. `Ctrl+Alt+C` opens Compare (as in Notepad++'s Compare plugin). In the Compare
window:

| Action | Keys |
|---|---|
| Next / previous difference | `Alt+Down` / `Alt+Up` (also `F8` / `Shift+F8`) |
| Copy the difference to the right / left | `Alt+Right` / `Alt+Left` |
| Save the side the cursor is in / both | `Ctrl+S` / `Ctrl+Shift+S` |
| Recompare | `F5` |
| Find in a side | `Ctrl+F` |
| Undo / redo in a side | `Ctrl+Z` / `Ctrl+Y` |
| Close | `Esc`, `Ctrl+W` |

## Settings and help

| Action | Keys |
|---|---|
| Preferences | `Ctrl+,` |
| Keyboard shortcuts | `F1` |

## Differences from Notepad++

- Multi-cursor keys come from VS Code (Notepad++ has none by default):
  Ctrl+Alt+↑/↓ add a cursor, Ctrl+Alt+D adds the next match, Alt+F3 selects all matches.
- Ctrl+Shift+M (Markdown preview), Ctrl+Shift+E (sidebar), Alt+Z (word wrap),
  Ctrl+, (preferences) and the Notes keys are mnemostxt additions that clash
  with nothing in Notepad++.
- No macros, plugins or Run menu — mnemostxt is just a notepad.
