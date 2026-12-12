# Lej Generator (React + Vite + SQLite)

A web version of the Tkinter **Lej Generator** app. It has two parts:

- A **React + Vite** frontend in `src/`.
- A small **Node/Express** server in `server/` that runs the calculations and stores everything in a **SQLite** database file.

## Run it

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
npm run dev        # open http://localhost:5173
```

`npm run dev` starts both the API server (port 3001) and the Vite dev server (port 5173). Vite forwards `/api` calls to the server.

To run it without Vite, as one server:

```bash
npm run build
npm start          # open http://localhost:3001
```

The database is created automatically at `data/lej.db`. To keep it somewhere else, set `LEJ_DB=path\to\file.db`. To use another port, set `PORT`. To back up your data, copy `data/lej.db` while the app is stopped. To start fresh, delete the file.

**Tests:** run `npm test` to check every tool against the original Python output (56 tests).

If `npm install` fails on Windows while building `better-sqlite3`, you're probably on a Node version too new for a prebuilt binary. Install the current LTS version of Node.js and try again.

## What's stored in SQLite

| Table | Contents |
| --- | --- |
| `datasets` | Saved data files: uploaded `.txt` combination lists and Lav-Xuj sets generated in the app. |
| `dataset_lines` | The lines of each data file, in order. |
| `runs` | Every Generate run (Lej Generator, Khiav 1 Lav Xuj, Find Catch): the tool, the data file it used, and the inputs as JSON. |
| `run_results` | The matched pairs of each run (Match 2 and up, or the 1 Lav Xuj matches). |
| `outs` | Previous outs: each draw's 20 numbers and its date. |

This changes how the app works:

- **Previous outs** is a table of each draw's 20 numbers and its date. Rows show as plain text, shaded every other row; double-click a row or press **Edit** to change it, and **Delete** to remove it. **Add row** adds an empty row at the top, with example text in grey, and **Save** (or Enter) stores it. **Add multiple rows** takes many at once, pasted one per line (e.g. copied from Excel: `12345678912345678900  01/25/2026`). Find Catch can copy any saved out into its 20-digit box.
- **Upload a data file once.** After that, pick it from the dropdown in any tool. The selected file stays selected across tabs.
- **Generate Lav-Xuj** can save its output as a data file, up to 10 million lines. It's then ready to use in the other tools. "Download only" makes a file without saving it, for any size.
- **Khiav 1 Lav Xuj** has been removed from the app. Its results from earlier runs can still be downloaded from History.
- **History** lists every run. You can download its results again, or use **Load inputs** to fill the tool's form with that run's lej and HTF entries.
- **Find Catch** output is as long as the data file, so it isn't stored. Downloading it from History recomputes it, which only works while that data file still exists.
- **Deleting a data file** keeps the saved results of runs that used it.

Txis Lej and Delete Duplicates run entirely in the browser and aren't saved.

## Project layout

| Path | What it is |
| --- | --- |
| `shared/lej.ts` | All calculation code ported from the Python files. The server and browser both use it. |
| `server/db.ts` | SQLite schema and queries. |
| `server/app.ts` | API routes: data files, runs and downloads. |
| `server/index.ts` | Starts the server, and serves the built React app in production. |
| `src/components/LejGenerator.tsx` | Main window (`LejGenerator.py`). |
| `src/components/Tools.tsx` | Find Catch, Generate Lav-Xuj, Txis Lej, Delete Duplicates. |
| `src/components/Records.tsx` | Data files and History pages. |
| `src/components/PreviousOuts.tsx` | Previous outs page. |
| `src/components/ui.tsx` | Shared pieces, including the digit cells used for every 20-digit entry. |
| `tests/` | Logic tests and API tests (on a temporary SQLite database), compared with output from the original Python code. |

## Using the app

- Pages are in the sidebar, grouped into Generate, Saved data and Tools. Pick the data file once at the top of the page.
- Each 20-digit entry is a row of cells under the letters B–U, in groups of five. Typing moves to the next cell, and at the end of a row it moves on to the HTF cells and then the next row. Pasting a number fills the cells from where you paste. Backspace and the arrow keys move back and forth.
- **Clear rows** asks before clearing anything.
- There's no SET button any more. The page shows what's missing, and Generate turns on once every row is filled. H, T and F are three buttons that show the digits each one would use.
- Txis Lej and Delete Duplicates update as you type.

## Other changes from the Python version

- **Rows to run** (Lej Generator tab): choose 2 to 10 rows instead of always 5. N rows show "N+1 Xuj Dhau los" down to "2 Xuj Dhau los" and produce Match_2 … Match_N. The rule is the same as the original: Match_2 needs rows 2 and 3, and each higher Match level adds the next row up. The default of 5 rows works exactly like the Python app. To allow more than 10 rows, change `MAX_ROWS` in `shared/lej.ts`.
- SET checks all five 20-digit entries and all five HTF boxes. Editing any of them clears SET.
- Blank lines in data files are skipped. A letter outside B–U shows an error message instead of crashing.
- Results download as files instead of being saved to a folder path.
- "Generate percentage" was an empty function (`pass`) in the original, so it's not included.
