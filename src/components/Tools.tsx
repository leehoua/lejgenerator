// The tool windows from the original app's bottom button row, redesigned.
import { useMemo, useRef, useState } from "react";
import {
  MAX_LAVXUJ_END,
  deleteDuplicates,
  formatOutDate,
  generatePercentage,
  lavXujLineCount,
  safeFileName,
  txisLej,
  validateLavXuj,
} from "../../shared/lej";
import { api, plural, urls, type Run } from "../api";
import { useDatasets } from "../datasets";
import { fetchFile, type FileResult } from "../download";
import { makeLavXujFile, runLocalFind } from "../localRunner";
import { usePrefill, type Prefill } from "../prefill";
import {
  DigitCells,
  DownloadButton,
  LETTER_LABELS,
  NeedsDataFile,
  OutputBox,
  Page,
  Section,
  Status,
} from "./ui";
import { OutsDialog } from "./OutsDialog";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isLej = (v = "") => /^\d{20}$/.test(v);

/** One generated file with its download button. */
function ResultRow({
  title,
  detail,
  file,
  get,
  saved = true,
}: {
  title: string;
  detail: string;
  file: string;
  get: (onProgress: (done: number) => void) => Promise<FileResult>;
  saved?: boolean;
}) {
  return (
    <div className="result-card" role="status">
      <div>
        <strong>{title}</strong>
        <span className="hint">
          {detail}.{" "}
          {saved
            ? "Saved to History."
            : "Made in your browser from your own file, not saved."}
        </span>
      </div>
      <DownloadButton className="btn btn-primary" get={get}>
        Download {file}
      </DownloadButton>
    </div>
  );
}

/** A 20-digit entry that can be typed or copied from a previous out (chosen in a pop-up). */
function LejField({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoFocus?: boolean;
}) {
  const [from, setFrom] = useState("");
  const [choosing, setChoosing] = useState(false);
  return (
    <div className="field">
      <div className="field-head">
        <span className="label">
          {label}
          {from && (
            <span className="row-source-inline">
              {" "}
              From {formatOutDate(from)}
            </span>
          )}
        </span>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => setChoosing(true)}
          aria-label={`Choose a previous out for ${label}`}
        >
          {from ? "Change" : "Choose previous out"}
        </button>
      </div>
      <DigitCells
        value={value}
        onChange={(v) => {
          onChange(v);
          setFrom("");
        }}
        length={20}
        labels={LETTER_LABELS}
        ariaLabel={label}
        autoFocus={autoFocus}
        size="lg"
      />
      <OutsDialog
        open={choosing}
        title={`Choose a previous out for ${label}`}
        onClose={() => setChoosing(false)}
        onPick={(o) => {
          onChange(o.lej);
          setFrom(o.draw_date);
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ Find Catch (addToFindCatch.py)

export function FindCatch({
  prefill,
  onRun,
}: {
  prefill: Prefill | null;
  onRun: () => void;
}) {
  const { selectedId, sessionFile } = useDatasets();
  const [lej, setLej] = useState("");
  const [catchValue, setCatchValue] = useState("");
  const [outName, setOutName] = useState("FindCatch");
  const [error, setError] = useState("");
  const [run, setRun] = useState<{
    key: string;
    lines: number;
    file: string;
    saved: boolean;
    get: (onProgress: (done: number) => void) => Promise<FileResult>;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  usePrefill(prefill, "find", (p) => {
    setLej(p.lej);
    setCatchValue(String(p.catch));
    setOutName(p.outName.replace(/\.txt$/i, ""));
    setRun(null);
  });

  const ready = isLej(lej) && /^\d+$/.test(catchValue.trim());

  const generate = async () => {
    if (!selectedId)
      return setError("Choose or upload a data file first (top of the page).");
    setError("");
    setRun(null);
    setBusy(true);
    try {
      const file = sessionFile(selectedId);
      if (file) {
        // The user's own file: worked out in this browser, nothing sent or saved.
        const name = safeFileName(outName, "FindCatch", ".txt");
        const r = await runLocalFind(file, lej, Number(catchValue.trim()));
        setRun({
          key: `local-${Date.now()}`,
          lines: r.lines,
          file: name,
          saved: false,
          get: async () => ({ blob: r.file, name }),
        });
      } else {
        const r = (await api.runFind(selectedId, {
          lej,
          catch: catchValue,
          outName,
        })) as Extract<Run, { tool: "find" }>;
        setRun({
          key: `run-${r.id}`,
          lines: r.summary.lines,
          file: r.params.outName,
          saved: true,
          get: (onProgress) =>
            fetchFile(urls.run(r.id), r.params.outName, onProgress),
        });
        onRun();
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Find Catch"
      description="Write every line of the data file with how far its total is from the catch."
    >
      <NeedsDataFile />
      <Section>
        <LejField
          label="20 tus lej tawm"
          value={lej}
          onChange={(v) => {
            setLej(v);
            setRun(null);
          }}
          autoFocus
        />
        <div className="row-fields">
          <label className="field">
            <span className="label">Catch</span>
            <input
              className="text text-short"
              inputMode="numeric"
              value={catchValue}
              onChange={(e) => {
                setCatchValue(e.target.value);
                setRun(null);
              }}
            />
          </label>
          <label className="field grow">
            <span className="label">Output file name</span>
            <input
              className="text"
              value={outName}
              onChange={(e) => setOutName(e.target.value)}
            />
          </label>
        </div>
        <Status kind="error">{error}</Status>
        <button
          type="button"
          className="btn btn-primary btn-big"
          onClick={generate}
          disabled={!ready || busy}
        >
          {busy ? "Generating …" : "Generate"}
        </button>
        {run && (
          <ResultRow
            key={run.key}
            title="Done"
            detail={plural(run.lines, "line")}
            file={run.file}
            saved={run.saved}
            get={run.get}
          />
        )}
      </Section>
    </Page>
  );
}

// ------------------------------------------------------ Generate Lav-Xuj (PairsGenerator.py)

const MAX_SAVE = 10_000_000;

export function GenerateLavXuj() {
  const { refresh, select, datasets } = useDatasets();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [outName, setOutName] = useState("comboPairsData_Letters");
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [busy, setBusy] = useState(false);

  const valid =
    /^\d+$/.test(start) &&
    /^\d+$/.test(end) &&
    validateLavXuj(start, end) === null;
  const endTooLong = /^\d+$/.test(end) && Number(end) > MAX_LAVXUJ_END;
  const s = Number(start);
  const e = Number(end);
  const total = valid ? lavXujLineCount(s, e) : 0;
  const approxMB = valid ? (total * (e + 1)) / 1e6 : 0;
  const tooBig = total > MAX_SAVE;
  // The server saves the name with .txt; warn before generating if it's taken.
  const savedName = safeFileName(outName, `Lav-Xuj ${start}-${end}`, ".txt");
  const nameTaken = datasets.some(
    (d) => d.name.toLowerCase() === savedName.toLowerCase(),
  );

  const save = async () => {
    setBusy(true);
    setError("");
    setDone("");
    try {
      const ds = await api.saveLavXuj(s, e, outName);
      await refresh();
      select(ds.id);
      setDone(
        `Saved “${ds.name}” (${plural(ds.line_count, "line")}) and chose it as the data file.`,
      );
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page
      title="Generate Lav-Xuj"
      description="Make every letter combination from B to U, with repeats, from the end length down to the start length."
    >
      <Section>
        <div className="row-fields">
          <label className="field">
            <span className="label">Start length</span>
            <input
              className="text text-short"
              inputMode="numeric"
              value={start}
              onChange={(ev) => setStart(ev.target.value)}
              autoFocus
            />
          </label>
          <label className="field">
            <span className="label">
              End length <span className="hint">({MAX_LAVXUJ_END} at most)</span>
            </span>
            <input
              className="text text-short"
              inputMode="numeric"
              value={end}
              onChange={(ev) => setEnd(ev.target.value)}
              aria-invalid={endTooLong}
              aria-label="End length"
            />
          </label>
          <label className="field grow">
            <span className="label">Name</span>
            <input
              className="text"
              value={outName}
              onChange={(ev) => {
                setOutName(ev.target.value);
                setDone("");
              }}
            />
          </label>
        </div>
        <p
          className={`estimate ${tooBig || endTooLong ? "warn" : ""}`}
          aria-live="polite"
        >
          {endTooLong
            ? `The end length can be ${MAX_LAVXUJ_END} at most. Type ${MAX_LAVXUJ_END} or less.`
            : valid
            ? `${plural(total, "line")}, ${approxMB < 1 ? "less than 1" : `about ${Math.round(approxMB).toLocaleString()}`} MB.${tooBig ? " Too large to save as a data file, but you can download it." : ""}`
            : start || end
              ? "Type whole numbers, with the start no bigger than the end."
              : "Type a start and end length to see how big the file will be."}
        </p>
        {nameTaken && !done && (
          <p className="hint warn">
            A data file named “{savedName}” already exists. Choose another name
            to save it.
          </p>
        )}
        <Status kind="error">{error}</Status>
        <Status kind="success">{done}</Status>
        <div className="button-row">
          <button
            type="button"
            className="btn btn-primary btn-big grow"
            onClick={save}
            disabled={!valid || busy || tooBig || nameTaken}
          >
            {busy ? "Generating …" : "Save as data file"}
          </button>
          <DownloadButton
            key={`${start}-${end}-${outName}`}
            className="btn btn-secondary btn-big"
            disabled={!valid || busy}
            get={async (onProgress) => ({
              blob: await makeLavXujFile(s, e, onProgress),
              name: safeFileName(outName, "comboPairsData_Letters", ".txt"),
            })}
          >
            Download only
          </DownloadButton>
        </div>
      </Section>
    </Page>
  );
}

// ---------------------------------------------------------------------- Txis Lej

export function TxisLej() {
  const [h, setH] = useState("");
  const [t, setT] = useState("");
  const [f, setF] = useState("");
  const ok = [h, t, f].every((v) => /^\d+$/.test(v));
  // Results update as you type: there's nothing to submit.
  const out = ok ? txisLej(h, t, f) : "";

  return (
    <Page
      title="Txis Lej"
      description="Type the possible H, T and F digits to list every combination."
    >
      <Section>
        <div className="row-fields">
          {(
            [
              ["H", h, setH],
              ["T", t, setT],
              ["F", f, setF],
            ] as const
          ).map(([label, v, set], i) => (
            <label className="field grow" key={label}>
              <span className="label">{label} digits</span>
              <input
                className="text digits-text"
                inputMode="numeric"
                value={v}
                onChange={(e) => set(e.target.value)}
                autoFocus={i === 0}
                placeholder="e.g. 124"
                aria-label={label}
              />
            </label>
          ))}
        </div>
        {(h || t || f) && !ok && (
          <Status kind="error">
            Use digits only, and fill in all three boxes.
          </Status>
        )}
        <OutputBox label="Possible pairs" value={out} rows={12} />
      </Section>
    </Page>
  );
}

// -------------------------------------------------------------- Delete Duplicates

export function DeleteDuplicates() {
  const [keep, setKeep] = useState("");
  const [remove, setRemove] = useState("");
  const out = keep ? deleteDuplicates(keep, remove) : "";
  const removed = keep
    ? keep.split("\n").filter((l) => l.replace(/ /g, "")).length -
      out.split("\n").filter(Boolean).length
    : 0;

  return (
    <Page
      title="Delete Duplicates"
      description="Remove every line from the first list that also appears in the second."
    >
      <Section>
        <div className="two-col">
          <label className="field">
            <span className="label">Data to keep</span>
            <textarea
              className="text"
              rows={9}
              value={keep}
              onChange={(e) => setKeep(e.target.value)}
              autoFocus
            />
          </label>
          <label className="field">
            <span className="label">Duplicated data to delete</span>
            <textarea
              className="text"
              rows={9}
              value={remove}
              onChange={(e) => setRemove(e.target.value)}
            />
          </label>
        </div>
        {keep && (
          <p className="hint">
            {removed > 0
              ? `${plural(removed, "line")} removed.`
              : "No lines removed yet."}
          </p>
        )}
        <OutputBox label="Result data" value={out} rows={10} />
      </Section>
    </Page>
  );
}

// ------------------------------------------------- Generate Percentage (generatePercentage)

export function GeneratePercentage() {
  const [lej, setLej] = useState("");
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  // Results update as you type, like Txis Lej. Everything is worked out in the browser.
  const result = useMemo(() => {
    if (!isLej(lej) || !text.trim()) return null;
    try {
      return { ok: generatePercentage(text, lej) };
    } catch (e) {
      return { error: message(e) };
    }
  }, [lej, text]);
  const ok = result?.ok;
  const top = ok ? Math.max(1, ok.rows[0].count) : 1;

  const openFile = async (file?: File) => {
    if (!file) return;
    setFileError("");
    try {
      setText(await file.text());
    } catch (e) {
      setFileError(message(e));
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  return (
    <Page
      title="Generate Percentage"
      description="Add up each line's numbers, then see how often each digit 0–9 comes up."
    >
      <Section>
        <LejField label="20 tus lej" value={lej} onChange={setLej} autoFocus />
        <div className="field">
          <div className="output-head">
            <span className="label" id="percent-lines-label">
              Lines of letters
            </span>
            <span>
              {text && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setText("")}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => fileInput.current?.click()}
              >
                Open a .txt
              </button>
            </span>
            <input
              ref={fileInput}
              type="file"
              accept=".txt,.csv,text/plain"
              className="visually-hidden"
              aria-label="Open a .txt of lines"
              onChange={(e) => openFile(e.target.files?.[0])}
            />
          </div>
          <textarea
            className="text"
            rows={10}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-labelledby="percent-lines-label"
            placeholder={"One combination per line, for example\nBCDEF\nGHKLM"}
            spellCheck={false}
          />
          <span className="hint">
            Lines of 2 letters or fewer are skipped. A file you open stays in
            your browser.
          </span>
        </div>
        <Status kind="error">{fileError || result?.error}</Status>
        {!isLej(lej) && text.trim() && (
          <p className="missing">
            Fill in all 20 numbers to see the percentages.
          </p>
        )}
        {ok && ok.lines === 0 && (
          <Status kind="info">
            No lines to count yet. Each line needs 3 or more letters.
          </Status>
        )}
      </Section>

      {ok && ok.lines > 0 && (
        <Section
          title="Results"
          hint={`From ${plural(ok.lines, "line")}, most common digit first.`}
        >
          <ol className="ladder percent-list">
            {ok.rows.map((r) => (
              <li key={r.digit}>
                <span className="percent-digit">{r.digit}</span>
                <span className="ladder-bar" aria-hidden>
                  <span style={{ width: `${(r.count / top) * 100}%` }} />
                </span>
                <span className="ladder-count percent-value">{r.percent}%</span>
                <span className="ladder-count muted">
                  {plural(r.count, "line")}
                </span>
              </li>
            ))}
          </ol>
          <OutputBox label="As text" value={ok.text} rows={4} />
        </Section>
      )}
    </Page>
  );
}
