import { type ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { Icon } from "./Icon";
import { errorMessage } from "../lib/api";
import { copyText } from "../lib/format";

// ---------- Toasts ----------
type Toast = { id: number; text: string; error?: boolean };
let toastId = 0;
const toastListeners = new Set<(t: Toast[]) => void>();
let toasts: Toast[] = [];
export function toast(text: string, error = false) {
  const t = { id: ++toastId, text, error };
  toasts = [...toasts, t];
  toastListeners.forEach((l) => l(toasts));
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    toastListeners.forEach((l) => l(toasts));
  }, error ? 5000 : 2600);
}
export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    toastListeners.add(setList);
    return () => void toastListeners.delete(setList);
  }, []);
  return (
    <div class="toasts" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} class={`toast${t.error ? " error" : ""}`}>
          <Icon name={t.error ? "x" : "check"} />
          {t.text}
        </div>
      ))}
    </div>
  );
}

// ---------- Modal ----------
export function Modal(props: {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  footer?: ComponentChildren;
  size?: "sm";
  onSubmit?: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && props.onClose();
    addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, []);
  const Wrap = props.onSubmit ? "form" : "div";
  return (
    <div
      class="overlay"
      role="dialog"
      aria-modal="true"
      aria-label={props.title}
      onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}
    >
      <Wrap
        class={`modal${props.size ? ` ${props.size}` : ""}`}
        onSubmit={(e: Event) => {
          e.preventDefault();
          props.onSubmit?.();
        }}
      >
        <div class="modal-head">
          <h2>{props.title}</h2>
          <button type="button" class="icon-btn" onClick={props.onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div class="modal-body">{props.children}</div>
        {props.footer && <div class="modal-foot">{props.footer}</div>}
      </Wrap>
    </div>
  );
}

export function Confirm(props: { title: string; text: string; action: string; onConfirm: () => Promise<void> | void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={props.title}
      size="sm"
      onClose={props.onClose}
      footer={
        <>
          <button class="btn" type="button" onClick={props.onClose}>Cancel</button>
          <button
            class="btn btn-solid-danger"
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await props.onConfirm();
                props.onClose();
              } catch (e) {
                toast(errorMessage(e), true);
              } finally {
                setBusy(false);
              }
            }}
          >
            {props.action}
          </button>
        </>
      }
    >
      <p style="margin:0;color:var(--fg-2)">{props.text}</p>
    </Modal>
  );
}

// ---------- Small pieces ----------
export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      class={`icon-btn${done ? " ok" : ""}`}
      title="Copy"
      aria-label={`Copy ${text}`}
      onClick={async (e) => {
        e.stopPropagation();
        if (!(await copyText(text))) return toast("Couldn't copy. Select the text and copy it manually.", true);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
    >
      <Icon name={done ? "check" : "copy"} size={15} />
    </button>
  );
}

export function Menu({ children }: { children: (close: () => void) => ComponentChildren }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const toggle = () => {
    // Open upward when there isn't room below, e.g. on the last rows of a list.
    const r = ref.current?.getBoundingClientRect();
    setUp(Boolean(r && innerHeight - r.bottom < 200 && r.top > 200));
    setOpen(!open);
  };
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        ref.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("mousedown", off);
      document.removeEventListener("keydown", dismiss);
    };
  }, [open]);
  return (
    <div ref={ref} style="position:relative">
      <button type="button" class="icon-btn" aria-label="More actions" aria-expanded={open} onClick={toggle}>
        <Icon name="more" />
      </button>
      {open && <div class={up ? "menu up" : "menu"}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

export const Spinner = () => (
  <div class="center">
    <div class="spinner" role="status" aria-label="Loading" />
  </div>
);

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then(
      (data) => live && setState({ data, loading: false }),
      (e) => live && setState({ error: errorMessage(e), loading: false }),
    );
    return () => void (live = false);
  }, [...deps, tick]);
  return { ...state, reload: () => setTick((t) => t + 1), set: (data: T) => setState({ data, loading: false }) };
}
