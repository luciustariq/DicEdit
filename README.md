# WortTrek Editor

Edits the words of the WortTrek dictionary: meanings, English, Burmese pronunciation, stress, IPA, examples, verb forms, notes, topics. Words can be added and deleted.

The editor is a web page without any server. It reads the data from the private project **WortTrek-Dictionary** (folder `data`) and saves back there. For that it needs a GitHub key (fine-grained token) that may only change this one project. The key is typed into the editor and stays on that device. It is never part of this project.

- Every change is kept on the device at once and works without internet. “Save” sends all open changes to GitHub in one step.
- “Earlier saves” in the menu can undo each save.
- When a change affects the recorded voice or a game, the editor says so and writes it down in `data/todo.json` for the next app version. Saving here does not change the app itself.
- `data/review.json` holds notes about words that should be checked.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `editor.css`, `js/app.js` | The screens |
| `js/core.js` | Rules for the data: file format, merging, checks, links to games and topics |
| `js/github.js` | Reading from and saving to GitHub |
| `js/store.js`, `js/voice.js` | Storage on the device, recorded voices |
| `sw.js` | Opens the editor without internet |
| `dictionary-editor3.html` | Old version, not used any more |

For a new version, change `VERSION` in `js/app.js` and in `sw.js`.

Test: `DATA=/path/to/data npm test`

Fonts: Inter and Noto Sans Myanmar (SIL Open Font License). Symbols: Lucide (ISC).
