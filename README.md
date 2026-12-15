# Lej Generator (React + Vite + SQLite)

A web version of the Tkinter **Lej Generator** app. It has two parts:

- A **React + Vite** frontend in `src/`.
- A small **Node/Express** server in `server/` that runs the calculations and stores everything in a **Turso** (SQLite) database, or in a local SQLite file when no Turso settings are given.

## Connect the database (Turso on Vercel)

The app reads two settings, the same names Vercel's Turso integration creates:

| Setting | Example |
| --- | --- |
| `TURSO_DATABASE_URL` | `libsql://lej-generator-yourname.turso.io` |
| `TURSO_AUTH_TOKEN` | a long token starting with `eyJ` |

1. Copy `.env.example` to a new file named `.env` in this folder.
2. Fill in the two values. Find them in Vercel under your project's **Storage** tab: open the Turso database, then the **.env.local** tab. You can also run `vercel env pull .env.local` in this folder; the app reads `.env.local` as well as `.env`.
3. Run `npm run db:check`. It connects, creates the tables if needed, and shows how many outs, data files and runs are stored.

`.env` and `.env.local` are in `.gitignore`, so the token is never committed. When the app runs on Vercel itself, it uses the variables the integration added to the project instead of a file.

If neither setting is present, the app uses a local file, `data/lej.db`, so it still works offline. To keep that file somewhere else, set `LEJ_DB=path\to\file.db`.

## Accounts

- Everyone logs in. **Sign up** creates a normal **user** account.
- The first start, when there are no accounts yet, creates the admin account **`adminuser`** with password **`adminpassword`**. It is never re-created after that, so renaming or deleting it can't bring back a login with the known password. The app shows a banner until that password is changed. Change it straight away (Settings > Password): anyone who knows the default can log in as admin.
- **Users** can generate, use Find Catch, see History, pick an existing data file, and fill rows from previous outs with the pop-up.
- **Users can also use their own .txt data file** ("Use my own .txt"). It never leaves their browser: it isn't uploaded or saved, the Lej Generator and Find Catch work it out in the browser (in a background worker, so the page stays responsive), and the results are downloaded straight from the browser and not added to History. The file is gone after logging out, reloading or closing the tab. Admin uploads are still saved on the server for everyone.
- **Admins** can also use the **Previous outs** page (add, edit, delete), upload and delete data files, use Generate Lav-Xuj, and manage accounts on the **Users** page (each account's **Edit** button, or a double-click on its row, opens a window to change its username, make someone an admin, disable or re-enable it, or set a new password; **Delete** removes it). Only admins can change usernames. A **disabled** account is logged out straight away and can't log in (it sees "This account is disabled" only after typing the right password, so strangers can't tell which accounts exist). Admins can't disable or demote themselves, and the last admin who can log in can't be disabled or deleted. The server enforces this, not just the menu.
- Previous outs and data files are shared by everyone. History is per user (see below).
- Passwords are stored as salted scrypt hashes. Sign-ins last 30 days, in an httpOnly cookie.

## Deploy on Vercel

- Vercel serves the built React app from `dist/`. The Express server runs as a Vercel Function from `api/index.ts`, and `vercel.json` sends every `/api/...` request to it.
- The function reads `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` from the Vercel project. Check they exist under **Project > Settings > Environment Variables** for **Production** (and Preview, if you use preview links). Redeploy after adding or changing them.
- To check a deployment, open `https://<your-app>.vercel.app/api/health`. It shows `"ok": true` and the Turso host when connected. Otherwise it says which setting is missing or what went wrong.
- On Vercel the app never falls back to a local file: without the Turso settings, it reports the problem instead of silently losing data.
- Vercel refuses any single request over 4.5 MB (error 413). Data file uploads get around this: the browser sends the file in pieces of up to 3 MB, each ending on a whole line, and the server adds each piece to the file. The file stays hidden until the last piece arrives, and a failed upload is removed. So data files of any size upload the same way on Vercel and locally.
- Vercel also sends at most 4.5 MB back from one request. So the app never opens a download link directly: it fetches the file (data files and Find Catch results in parts of about 2 MB, using `?part=N` and the `X-Part-Count` header), joins it in the browser and saves it under its real name. If something goes wrong, the message shows next to the button. Generate Lav-Xuj's **Download only** is made entirely in the browser. When preparing a big file takes more than a few seconds, the button turns into **Save …**, because browsers only allow saving straight after a click.
- `vite.config.ts` sets `base` to `/react-vite-deploy` unless `VITE_BASE_PATH` is set. `vercel.json` maps that path back to the site root, so the app opens at both `/` and `/react-vite-deploy/`.

## Run it

Requires [Node.js](https://nodejs.org) 22 (the version Vercel builds with, set in `package.json`).

```bash
npm install
npm run db:check   # optional: confirm the database connection
npm run dev        # open http://localhost:5173
```

The server prints which database it's using when it starts.

`npm run dev` starts both the API server (port 3001) and the Vite dev server (port 5173). Vite forwards `/api` calls to the server.

To run it without Vite, as one server:

```bash
npm run build
npm start          # open http://localhost:3001
```

The tables are created automatically on first start. To use another port, set `PORT`.

**Tests:** run `npm test` to check every tool against the original Python output (71 tests).

## What's stored in the database

| Table | Contents |
| --- | --- |
| `data_files` | Saved data files: uploaded `.txt` combination lists and Lav-Xuj sets generated in the app. |
| `data_file_blocks` | The lines of each data file, in order, as compressed blocks of about 512 KB. |
| `generate_runs` | Every Generate run: the tool, the data file it used, and the inputs as JSON. |
| `run_blocks` | The matched pairs of each run (Match 2 and up), as compressed blocks. |
| `outs` | Previous outs: each draw's 20 numbers and its date. |

Data files and results are stored as compressed blocks instead of one row per line. Over the network this keeps an upload to a few requests, and it keeps Turso's row reads low: a 10,000-line file is one row, not 10,000.

This changes how the app works:

- **Previous outs** is a table of each draw's 20 numbers and its date. Rows show as plain text, shaded every other row; double-click a row or press **Edit** to change it, and **Delete** to remove it. **Add row** adds an empty row at the top, with example text in grey, and **Save** (or Enter) stores it. **Add multiple rows** takes many at once, pasted one per line (e.g. copied from Excel: `12345678912345678900  01/25/2026`). Find Catch can copy any saved out into its 20-digit box.
- **Upload a data file once.** After that, pick it from the dropdown in any tool. The selected file stays selected across tabs.
- **Generate Lav-Xuj** takes an end length of 15 at most; anything higher is refused (on the page and by the server). It can save its output as a data file, up to 10 million lines. It's then ready to use in the other tools. "Download only" makes a file without saving it, for any size.
- **Khiav 1 Lav Xuj** has been removed from the app. Its results from earlier runs can still be downloaded from History.
- **History** is per user: each user sees only their own runs, and can download, load or delete only those (someone else's run looks like it doesn't exist). Admins see everyone's runs, marked with who ran each one, and can show one person's runs with the **Show** menu. Runs saved before History was per user have no owner, so only admins see them. You can download a run's results again, or use **Load inputs** to fill the tool's form with that run's lej and HTF entries.
- **Find Catch** output is as long as the data file, so it isn't stored. Downloading it from History recomputes it, which only works while that data file still exists.
- **Deleting a data file** keeps the saved results of runs that used it.

Txis Lej, Delete Duplicates and Generate Percentage run entirely in the browser and aren't saved.

## Project layout

| Path | What it is |
| --- | --- |
| `shared/lej.ts` | All calculation code ported from the Python files. The server and browser both use it. |
| `server/env.ts` | Reads the database settings from `.env` / `.env.local` or the environment. |
| `server/db.ts` | Database schema and queries (`@libsql/client`, for Turso or a local file). |
| `server/check.ts` | `npm run db:check`: tests the connection. |
| `server/auth.ts` | Accounts, passwords and sign-in sessions. |
| `server/app.ts` | API routes: data files, runs and downloads. |
| `server/index.ts` | Starts the server locally, and serves the built React app with `npm start`. |
| `api/index.ts` | The same server as a Vercel Function. |
| `vercel.json` | Sends `/api/...` to the function on Vercel. |
| `src/components/LejGenerator.tsx` | Main window (`LejGenerator.py`). |
| `src/components/Tools.tsx` | Find Catch, Generate Lav-Xuj, Txis Lej, Delete Duplicates, Generate Percentage. |
| `src/components/Records.tsx` | Data files and History pages. |
| `src/components/PreviousOuts.tsx` | Previous outs page. |
| `src/components/Settings.tsx`, `src/theme.ts` | Settings page (password, theme). |
| `src/components/Login.tsx`, `src/components/Users.tsx`, `src/auth.tsx` | Log in / Sign up, the admin's Users page, and who's signed in. |
| `src/components/ui.tsx` | Shared pieces, including the digit cells used for every 20-digit entry. |
| `tests/` | Logic tests and API tests (on a temporary in-memory database), compared with output from the original Python code. |

## Using the app

- Pages are in the sidebar, grouped into Generate, Saved data and Tools. Pick the data file once at the top of the page.
- Each 20-digit entry is a row of cells under the letters B–U, in groups of five. Typing moves to the next cell, and at the end of a row it moves on to the HTF cells and then the next row. Pasting a number fills the cells from where you paste. Backspace and the arrow keys move back and forth.
- **Clear rows** asks before clearing anything.
- There's no SET button any more. The page shows what's missing, and Generate turns on once every row is filled. H, T and F are three buttons that show the digits each one would use.
- Txis Lej, Delete Duplicates and Generate Percentage update as you type.
- **Generate Percentage** (from `generatePercentage` in the Python app): enter the 20 numbers and paste lines of letters (or open a .txt, which stays in the browser). Each line's letters are added up using the 20 numbers, mod 10, and the page shows how often each digit 0–9 comes up, most common first, plus the original text output to copy. As in the original, lines of 2 characters or fewer are skipped, and percentages are rounded exactly as Python's `round(x, 2)` does. The original's H/T/F menu didn't affect the result, so it isn't included.
- In Lej Generator, only the HTF for 2 Xuj Dhau los is typed. Every other row's HTF is read-only: it is always the 4th, 5th and 6th numbers of the row above it (rows run 2, 3, 4 … from the top), and stays empty until that row has all 20 numbers. Loading inputs from an older History run that had a different HTF typed says which rows changed.
- **Settings** chooses the appearance (System, Light or Dark) and an accent color (Jade, Ocean, Plum or Amber). The choice is saved in that browser, so each device can have its own.

## Other changes from the Python version

- **Rows to run** (Lej Generator tab): choose 2 to 10 rows instead of always 5. N rows show "N+1 Xuj Dhau los" down to "2 Xuj Dhau los" and produce Match_2 … Match_N. The rule is the same as the original: Match_2 needs rows 2 and 3, and each higher Match level adds the next row up. The default of 5 rows works exactly like the Python app. To allow more than 10 rows, change `MAX_ROWS` in `shared/lej.ts`.
- SET checks all five 20-digit entries and all five HTF boxes. Editing any of them clears SET.
- Blank lines in data files are skipped. A letter outside B–U shows an error message instead of crashing.
- Results download as files instead of being saved to a folder path.
- "Generate percentage" was an empty function (`pass`) in the original, so it's not included.
