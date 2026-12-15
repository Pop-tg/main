import type { ComponentChildren } from "preact";

interface PanelProps {
  label: string;
  busy: boolean;
  onSubmit: (form: HTMLFormElement) => void;
  children: ComponentChildren;
}

export function Panel({ label, busy, onSubmit, children }: PanelProps) {
  return (
    <form class="panel" onSubmit={(event) => {
      event.preventDefault();
      if (!busy) onSubmit(event.currentTarget);
    }}>
      <fieldset class="panel-fields" disabled={busy}>
        {children}
      </fieldset>
      <button
        type="submit"
        class="go"
        title={label}
        aria-label={label}
        aria-busy={busy}
        disabled={busy}
        onPointerMove={(e) => {
          e.currentTarget.style.setProperty("--x", `${e.offsetX}px`);
          e.currentTarget.style.setProperty("--y", `${e.offsetY}px`);
        }}
      >
        {busy ? <span class="spinner" /> : (
          <svg width="40" height="60" viewBox="0 0 40 60" aria-hidden="true">
            <polyline points="12 5 37 30 12 55" stroke="currentColor" stroke-width="4" fill="none" stroke-linejoin="round" />
          </svg>
        )}
      </button>
    </form>
  );
}
