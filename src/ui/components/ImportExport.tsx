import { useRef, useState } from "preact/hooks";
import { BULK_LIMIT } from "../../shared/api";
import { parseCsv } from "../../shared/csv";
import { api, errorMessage } from "../lib/api";
import { Icon } from "./Icon";
import { toast } from "./ui";

const COLUMNS = ["url", "slug", "domain", "title", "tags", "redirect_type", "expires_at", "disabled"];

type Result = { ok: true } | { ok: false; error: string };
interface Progress {
  done: number;
  total: number;
  failed: number;
  errors?: string[];
}

export function ImportExport({ compact, onImported }: { compact?: boolean; onImported?: () => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);

  async function load(file: File) {
    setBusy(true);
    setProgress(null);
    try {
      if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") throw new Error("Choose a CSV file.");
      const rows = parseCsv(await file.text());
      const header = rows[0]?.map((column) => column.trim().toLowerCase());
      const columns = header?.includes("url") ? header : COLUMNS;
      const start = columns === COLUMNS ? 0 : 1;
      const total = rows.length - start;
      if (!total) return toast("No links to import in that file", true);
      let failed = 0;
      const errors: string[] = [];
      setProgress({ done: 0, total, failed });
      for (let i = start; i < rows.length; i += BULK_LIMIT) {
        const end = Math.min(i + BULK_LIMIT, rows.length);
        const links = [];
        for (let j = i; j < end; j++) {
          const item: Record<string, string | boolean> = {};
          columns.forEach((column, index) => {
            const value = rows[j][index]?.trim();
            if (value && COLUMNS.includes(column)) {
              item[column] = column === "disabled" ? /^(1|true)$/i.test(value) : value;
            }
          });
          links.push(item);
        }
        try {
          const { results } = await api<{ results: Result[] }>("/links/bulk", { body: { links } });
          results.forEach((result, index) => {
            if (result.ok) return;
            failed++;
            if (errors.length < 50) errors.push(`Row ${i + index + 1}: ${result.error}`);
          });
        } catch (e) {
          failed += links.length;
          if (errors.length < 50) errors.push(`Rows ${i + 1} - ${end}: ${errorMessage(e)}`);
        }
        if (end < rows.length) setProgress({ done: end - start, total, failed });
      }
      setProgress({ done: total, total, failed, errors });
      if (failed < total) onImported?.();
      toast(`Imported ${total - failed} of ${total} links`, failed > 0);
    } catch (e) {
      toast(errorMessage(e), true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class={compact ? "csv" : "card card-pad"}>
      {!compact && (
        <>
          <h2>Import & export</h2>
          <p class="sub">CSV columns: {COLUMNS.map((column, index) => (
            <span key={column}>{index > 0 && ", "}<code>{column}</code>{index === 0 && " (required)"}</span>
          ))}.</p>
        </>
      )}
      <input
        hidden
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          if (file) load(file);
          e.currentTarget.value = "";
        }}
      />
      <div class={compact ? "pill" : "row csv-buttons"}>
        <button type="button" class="btn" title="Import CSV" disabled={busy} onClick={() => fileInput.current?.click()}>
          <Icon name="upload" size={compact ? 15 : 14} /> {compact ? "Load" : "Import CSV"}
        </button>
        <a class="btn" title="Export all links as CSV" href="/_/api/links/export" download>
          <Icon name="download" size={compact ? 15 : 14} /> {compact ? "Dump" : "Export all links"}
        </a>
      </div>
      {progress && (!compact || busy || progress.failed > 0) && (
        <div class="csv-progress">
          <p class="notice" role="status">Imported {progress.done - progress.failed} of {progress.total} links{busy && "…"}</p>
          {progress.errors && progress.failed > 0 && (
            <details>
              <summary class="error">{progress.failed} failed</summary>
              <ul>{progress.errors.map((message) => <li key={message}>{message}</li>)}</ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
