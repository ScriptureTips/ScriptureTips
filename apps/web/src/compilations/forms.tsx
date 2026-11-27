"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useRef, useState } from "react";
import { useHydrated } from "../hydrated.ts";
import type { PublishCheck } from "../publications/api.ts";
import { PublishChecks } from "../publications/PublishChecks.tsx";
import { useMoreTranslations } from "../translations/MoreTranslations.tsx";
import type { TranslationOption } from "../translations/menu.ts";
import type { NoteEdit } from "./api.ts";
import { errorCode, useErrorText } from "./errors.ts";

/** A translation offered as a base or a source: `label` is "KJV: King James Version". */
export interface Choice {
  id: string;
  label: string;
}

/** Sends JSON to the API (through the web app's proxy); returns the error code, if any. */
async function send(
  method: "POST" | "PATCH" | "DELETE",
  url: string,
  body?: object,
): Promise<string | null> {
  try {
    const res = await fetch(url, {
      method,
      ...(body
        ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
        : {}),
    });
    return res.ok ? null : await errorCode(res);
  } catch {
    return "unavailable";
  }
}

function useSubmit() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hydrated = useHydrated();
  const run = async (action: () => Promise<string | null>, done: () => void) => {
    setBusy(true);
    setError(null);
    const code = await action();
    setBusy(false);
    if (code) setError(code);
    else done();
  };
  return { error, busy, hydrated, run };
}

function ErrorText({ code }: { code: string | null }) {
  const text = useErrorText();
  return code ? (
    <p role="alert" className="error">
      {text(code)}
    </p>
  ) : null;
}

export function NewCompilationForm({ bases }: { bases: TranslationOption[] }) {
  const t = useTranslations("compilations");
  const { error, busy, hydrated, run } = useSubmit();
  const [base, setBase] = useState("");
  const list = useMoreTranslations(bases, [base]);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const abbreviation = String(form.get("abbreviation") ?? "");
    run(
      () =>
        send("POST", "/api/compilations", {
          title: String(form.get("title") ?? ""),
          abbreviation,
          base: String(form.get("base") ?? ""),
        }),
      () => window.location.assign(`/compilations/${abbreviation.toLowerCase()}`),
    );
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <label>
        <span>{t("titleField")}</span>
        <input name="title" required maxLength={100} />
        <small>{t("titleHelp")}</small>
      </label>
      <label>
        <span>{t("abbreviation")}</span>
        <input name="abbreviation" required pattern="[A-Za-z0-9]{2,12}" maxLength={12} />
        <small>{t("abbreviationHelp")}</small>
      </label>
      <label>
        <span>{t("base")}</span>
        <select
          name="base"
          required
          value={base}
          onChange={(e) => {
            if (!list.intercept(e.target.value)) setBase(e.target.value);
          }}
        >
          <option value="" disabled />
          {list.shown.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
          {list.moreOption}
        </select>
        <small>{t("baseHelp")}</small>
      </label>
      <ErrorText code={error} />
      <button type="submit" disabled={busy || !hydrated}>
        {t("create")}
      </button>
    </form>
  );
}

/**
 * Adds an edition based on one of the user's compilations (book-designer.md §8), then reloads the
 * page so its list shows it.
 */
export function NewEditionForm({
  compilations,
}: {
  compilations: { slug: string; title: string; abbreviation: string }[];
}) {
  const t = useTranslations("printing");
  const { error, busy, hydrated, run } = useSubmit();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const slug = String(form.get("compilation") ?? "");
    run(
      () =>
        send("POST", `/api/compilations/${slug}/editions`, {
          title: String(form.get("title") ?? "").trim(),
        }),
      () => window.location.reload(),
    );
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <label>
        <span>{t("compilation")}</span>
        <select name="compilation" required defaultValue="">
          <option value="" disabled />
          {compilations.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.title} ({c.abbreviation})
            </option>
          ))}
        </select>
        <small>{t("compilationHelp")}</small>
      </label>
      <label>
        <span>{t("name")}</span>
        <input name="title" required maxLength={80} />
        <small>{t("nameHelp")}</small>
      </label>
      <ErrorText code={error} />
      <button type="submit" disabled={busy || !hydrated}>
        {t("add")}
      </button>
    </form>
  );
}

/**
 * The compilation's title and abbreviation, in its settings dialog, saved together (only what
 * changed is sent). A new abbreviation moves the compilation to its new path, at the same chapter
 * and mode.
 */
export function CompilationSettingsForm({
  slug,
  title,
  abbreviation,
  onSaved,
}: {
  slug: string;
  title: string;
  abbreviation: string;
  /** Saved, or nothing to save: the dialog closes. */
  onSaved: () => void;
}) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const { error, busy, run } = useSubmit();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const next = {
      title: String(form.get("title") ?? "").trim(),
      abbreviation: String(form.get("abbreviation") ?? ""),
    };
    const changed = {
      ...(next.title !== title ? { title: next.title } : {}),
      ...(next.abbreviation !== abbreviation ? { abbreviation: next.abbreviation } : {}),
    };
    if (Object.keys(changed).length === 0) return onSaved();
    run(
      () => send("PATCH", `/api/compilations/${slug}`, changed),
      () => {
        const moved = next.abbreviation.toLowerCase();
        if (changed.abbreviation && moved !== slug)
          window.location.replace(`/compilations/${moved}${window.location.search}`);
        else {
          router.refresh();
          onSaved();
        }
      },
    );
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <label>
        <span>{t("titleField")}</span>
        <input name="title" required maxLength={100} defaultValue={title} />
        <small>{t("titleHelp")}</small>
      </label>
      <label>
        <span>{t("abbreviation")}</span>
        <input
          name="abbreviation"
          required
          pattern="[A-Za-z0-9]{2,12}"
          maxLength={12}
          defaultValue={abbreviation}
        />
        <small>{t("abbreviationHelp")}</small>
      </label>
      <ErrorText code={error} />
      <button type="submit" disabled={busy}>
        {t("save")}
      </button>
    </form>
  );
}

/**
 * Deletes the compilation, in its Delete dialog: the warning, then the phrase typed to confirm,
 * before the button works.
 */
export function DeleteCompilationForm({ slug, title }: { slug: string; title: string }) {
  const t = useTranslations("compilations");
  const { error, busy, hydrated, run } = useSubmit();
  const [typed, setTyped] = useState("");
  const confirmed = typed.trim().toLowerCase() === t("deletePhrase");
  return (
    <form
      className="account-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (confirmed)
          run(
            () => send("DELETE", `/api/compilations/${slug}`),
            () => window.location.assign("/compilations"),
          );
      }}
    >
      <p className="warning">{t("deleteWarning", { title })}</p>
      <label>
        <span>{t("deleteTypeLabel", { phrase: t("deletePhrase") })}</span>
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      </label>
      <ErrorText code={error} />
      <button type="submit" className="danger-button" disabled={!confirmed || busy || !hydrated}>
        {t("deleteConfirm")}
      </button>
    </form>
  );
}

/** Takes one verse from a translation, unchanged (domain-model §2.3, CompilationVerse `source`). */
export function UseVerseButton({
  slug,
  reference,
  source,
  label,
}: {
  slug: string;
  reference: string;
  source: string;
  label: string;
}) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const { error, busy, hydrated, run } = useSubmit();
  return (
    <>
      <button
        type="button"
        className="secondary"
        aria-label={label}
        disabled={busy || !hydrated}
        onClick={() =>
          run(
            () => send("POST", `/api/compilations/${slug}/verses`, { reference, source }),
            () => router.refresh(),
          )
        }
      >
        {t("useThis")}
      </button>
      <ErrorText code={error} />
    </>
  );
}

/** A translation whose wording may be changed, with what the editor starts from. */
export interface Editable {
  id: string;
  label: string;
  abbreviation: string;
  text: string;
  correctionLimit: number;
}

/**
 * Corrects or adapts one translation's wording of a verse (domain-model §2.3, `edited`). The API
 * decides the kind: a change beyond the correction limit is an adaptation, whatever was chosen.
 */
/**
 * What the last save said, kept outside a form that the page renders again from what was saved:
 * the page changes the form's `resetKey` with the saved values, so its fields start over from
 * them, while the status shows until the next save. (Kept in the form, it went with the form when
 * the page refreshed, as soon as it was shown.)
 */
type SavedStatus = { saved: string | null; setSaved: (saved: string | null) => void };

interface VerseEditProps {
  slug: string;
  reference: string;
  sources: Editable[];
  /** The source to start from, and its text (the compilation's own, if it already edited it). */
  initial: { source: string; text: string };
}

export function VerseEditForm({ resetKey, ...props }: VerseEditProps & { resetKey: string }) {
  const [saved, setSaved] = useState<string | null>(null);
  return <VerseEditFields key={resetKey} {...props} saved={saved} setSaved={setSaved} />;
}

function VerseEditFields({
  slug,
  reference,
  sources,
  initial,
  saved,
  setSaved,
}: VerseEditProps & SavedStatus) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const [source, setSource] = useState(initial.source);
  const [text, setText] = useState(initial.text);
  const { error, busy, hydrated, run } = useSubmit();
  const from = sources.find((s) => s.id === source) ?? sources[0];
  const choose = (id: string) => {
    setSource(id);
    setText(id === initial.source ? initial.text : (sources.find((s) => s.id === id)?.text ?? ""));
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const kind = String(form.get("kind") ?? "correction");
    setSaved(null);
    run(
      async () => {
        try {
          const res = await fetch(`/api/compilations/${slug}/verses`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              reference,
              source,
              text,
              kind,
              changeNote: String(form.get("changeNote") ?? ""),
            }),
          });
          if (!res.ok) return errorCode(res);
          const body = (await res.json()) as {
            choice: { origin: string; editKind: string | null; source: { abbreviation: string } };
            changes: number;
          };
          const { choice } = body;
          setSaved(
            choice.origin === "source"
              ? t("savedSource", { source: choice.source.abbreviation })
              : choice.editKind === "adaptation" && kind === "correction"
                ? t("becameAdaptation", { count: body.changes })
                : choice.editKind === "adaptation"
                  ? t("savedAdaptation")
                  : t("savedCorrection"),
          );
          return null;
        } catch {
          return "unavailable";
        }
      },
      () => router.refresh(),
    );
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <label>
        <span>{t("startFrom")}</span>
        {/* Not editable until hydrated: text typed earlier would be mixed with the original. */}
        <select value={source} disabled={!hydrated} onChange={(e) => choose(e.target.value)}>
          {sources.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>{t("wording")}</span>
        <textarea
          name="text"
          required
          maxLength={5000}
          rows={5}
          readOnly={!hydrated}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <fieldset className="choices">
        <legend>{t("kind")}</legend>
        <label className="choice">
          <input type="radio" name="kind" value="correction" defaultChecked />
          <span>
            <strong>{t("correction")}</strong>{" "}
            <small>{t("correctionHelp", { limit: from?.correctionLimit ?? 3 })}</small>
          </span>
        </label>
        <label className="choice">
          <input type="radio" name="kind" value="adaptation" />
          <span>
            <strong>{t("adaptation")}</strong> <small>{t("adaptationHelp")}</small>
          </span>
        </label>
      </fieldset>
      <label>
        <span>{t("changeNote")}</span>
        <input name="changeNote" maxLength={1000} />
      </label>
      <ErrorText code={error} />
      {saved ? (
        <p role="status" className="saved">
          {saved}
        </p>
      ) : null}
      <button type="submit" disabled={busy || !hydrated}>
        {t("save")}
      </button>
    </form>
  );
}

/** Resets a single verse to inherited (domain-model §2.3); its history is kept. */
export function RemoveVerseButton({
  slug,
  id,
  label,
  text,
}: {
  slug: string;
  id: string;
  /** For screen readers: which verse. */
  label: string;
  text: string;
}) {
  const router = useRouter();
  const { error, busy, hydrated, run } = useSubmit();
  return (
    <>
      <button
        type="button"
        className="link-button"
        aria-label={label}
        disabled={busy || !hydrated}
        onClick={() =>
          run(
            () => send("DELETE", `/api/compilations/${slug}/verses/${id}`),
            () => router.refresh(),
          )
        }
      >
        {text}
      </button>
      <ErrorText code={error} />
    </>
  );
}

type EventKind = "insert" | "delete" | "replace" | "paste" | "undo" | "redo";

/** The change from `before` to `after`, as one edit at one place; null if they're the same. */
function delta(before: string, after: string) {
  if (before === after) return null;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  )
    end++;
  return {
    position: start,
    removed: before.slice(start, before.length - end),
    inserted: after.slice(start, after.length - end),
  };
}

/** Typing is sent in bursts: after a pause, or once a burst has gone on this long. */
const PAUSE = 1500;
const LONGEST_BURST = 10_000;

/** Input types recorded as their own events, apart from typing. */
const SEPARATE: Record<string, EventKind> = {
  insertFromPaste: "paste",
  insertFromDrop: "paste",
  historyUndo: "undo",
  historyRedo: "redo",
};

/**
 * Writes the user's own rendering of a verse (domain-model §2.3.1, vision §6.1). What they type
 * is recorded in an authorship journal, in short bursts rather than keystrokes; pastes, undo
 * and redo are recorded as their own events. Saving needs the declaration, unless the text was
 * pasted from outside (then it's saved as pasted, to declare later). Words pasted from a
 * translation on this page make it an edit of that translation, which the API decides.
 */
interface OwnRenderingProps {
  slug: string;
  reference: string;
  /** The compilation's own wording of the verse, if it has one: the journal starts from it. */
  initial: string;
  statement: { version: number; text: string };
}

export function OwnRenderingForm({ resetKey, ...props }: OwnRenderingProps & { resetKey: string }) {
  const [saved, setSaved] = useState<string | null>(null);
  return <OwnRenderingFields key={resetKey} {...props} saved={saved} setSaved={setSaved} />;
}

function OwnRenderingFields({
  slug,
  reference,
  initial,
  statement,
  saved,
  setSaved,
}: OwnRenderingProps & SavedStatus) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const [text, setText] = useState(initial);
  const { error, busy, hydrated, run } = useSubmit();
  const journal = useRef<Promise<string | null> | null>(null);
  /** The text as the journal has it. */
  const recorded = useRef(initial);
  const latest = useRef(initial);
  const queue = useRef<Promise<string | null>>(Promise.resolve(null));
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const burstStart = useRef(0);
  const started = useRef(0);

  const open = () => {
    journal.current ??= (async () => {
      started.current = Date.now();
      try {
        const res = await fetch(`/api/compilations/${slug}/journals`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reference }),
        });
        if (!res.ok) return null;
        const body = (await res.json()) as { id: string; text: string };
        // The journal starts from what the compilation has saved.
        recorded.current = body.text;
        return body.id;
      } catch {
        return null;
      }
    })();
    return journal.current;
  };

  /** Records the change up to `value`; resolves to an error code once it's sent, if it failed. */
  const record = (value: string, kind?: EventKind) => {
    queue.current = queue.current.then(async (failed) => {
      if (failed) return failed;
      const id = await open();
      if (!id) return "journal-failed";
      const d = delta(recorded.current, value);
      if (!d) return null;
      recorded.current = value;
      const event = {
        kind: kind ?? (d.removed && d.inserted ? "replace" : d.removed ? "delete" : "insert"),
        ...d,
        elapsed: Date.now() - started.current,
      };
      return send("POST", `/api/compilations/${slug}/journals/${id}/events`, {
        events: [event],
      });
    });
    return queue.current;
  };

  const flush = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    burstStart.current = 0;
    return record(latest.current);
  };

  const change = (value: string, inputType: string | undefined) => {
    const separate = inputType ? SEPARATE[inputType] : undefined;
    if (separate) {
      // What was typed before it is its own burst.
      flush();
      latest.current = value;
      record(value, separate);
    } else {
      latest.current = value;
      if (timer.current) clearTimeout(timer.current);
      if (!burstStart.current) burstStart.current = Date.now();
      if (Date.now() - burstStart.current > LONGEST_BURST) flush();
      else timer.current = setTimeout(flush, PAUSE);
    }
    setText(value);
    setSaved(null);
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const declared = new FormData(e.currentTarget).get("declaration") === "yes";
    const changeNote = String(new FormData(e.currentTarget).get("changeNote") ?? "");
    setSaved(null);
    run(
      async () => {
        const failed = await flush();
        if (failed) return failed;
        const id = await open();
        if (!id) return "journal-failed";
        try {
          const res = await fetch(`/api/compilations/${slug}/verses`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              reference,
              journal: id,
              changeNote,
              ...(declared ? { declaration: statement.version } : {}),
            }),
          });
          if (!res.ok) return errorCode(res);
          const body = (await res.json()) as {
            choice: { origin: string; editKind: string | null };
            pastedFrom?: { abbreviation: string };
          };
          const { choice, pastedFrom } = body;
          setSaved(
            pastedFrom
              ? t(
                  choice.editKind === "adaptation"
                    ? "savedPastedAdaptation"
                    : "savedPastedCorrection",
                  {
                    source: pastedFrom.abbreviation,
                  },
                )
              : choice.origin === "pasted"
                ? t("savedPasted")
                : t("savedOwn"),
          );
          return null;
        } catch {
          return "unavailable";
        }
      },
      () => {
        // The next save is a new writing session.
        journal.current = null;
        router.refresh();
      },
    );
  };

  return (
    <form className="account-form" onSubmit={submit}>
      <label>
        <span>{t("ownWording")}</span>
        {/* Not editable until hydrated, so nothing typed goes unrecorded. */}
        <textarea
          name="own"
          required
          maxLength={5000}
          rows={5}
          readOnly={!hydrated}
          value={text}
          onFocus={() => {
            open();
          }}
          onChange={(e) =>
            change(e.target.value, (e.nativeEvent as InputEvent | undefined)?.inputType)
          }
        />
        <small>{t("ownHelp")}</small>
      </label>
      <label>
        <span>{t("ownNote")}</span>
        <input name="changeNote" maxLength={1000} />
      </label>
      <label className="choice">
        <input type="checkbox" name="declaration" value="yes" />
        <span>{statement.text}</span>
      </label>
      <ErrorText code={error} />
      {saved ? (
        <p role="status" className="saved">
          {saved}
        </p>
      ) : null}
      <button type="submit" disabled={busy || !hydrated}>
        {t("saveOwn")}
      </button>
    </form>
  );
}

/** Declares a pasted rendering the user's own (domain-model §2.3, `pasted` → `own`). */
export function DeclareForm({
  slug,
  id,
  statement,
}: {
  slug: string;
  id: string;
  statement: { version: number; text: string };
}) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const { error, busy, hydrated, run } = useSubmit();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    run(
      () =>
        send("POST", `/api/compilations/${slug}/verses/${id}/declaration`, {
          statement: statement.version,
        }),
      () => router.refresh(),
    );
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <label className="choice">
        <input type="checkbox" name="declaration" required />
        <span>{statement.text}</span>
      </label>
      <ErrorText code={error} />
      <button type="submit" disabled={busy || !hydrated}>
        {t("declare")}
      </button>
    </form>
  );
}

/** Where an own note's mark goes: before the verse's first word, or after one of its words. */
function MarkAfter({
  words,
  label,
  value,
  onChange,
}: {
  words: readonly string[];
  label: string;
  value: number;
  onChange: (after: number) => void;
}) {
  const t = useTranslations("compilations");
  return (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>
        <option value={0}>{t("beforeFirst")}</option>
        {words.map((word, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a word's place in the verse is its identity here.
          <option key={i} value={i + 1}>
            {t("afterWord", { word, n: i + 1 })}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Sends one change to a verse's notes (`POST …/notes`). */
const changeNote = (slug: string, reference: string, change: object) =>
  send("POST", `/api/compilations/${slug}/notes`, { reference, change });

/**
 * One of a verse's translator's notes (domain-model §2.3): a source's note reworded, removed or
 * restored, or the user's own reworded, moved or removed.
 */
function NoteForm({
  slug,
  reference,
  note,
  n,
  words,
  source,
}: {
  slug: string;
  reference: string;
  note: NoteEdit;
  /** Its number in the editor's list, for labels. */
  n: number;
  words: readonly string[];
  /** The source translation's abbreviation. */
  source: string;
}) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const [text, setText] = useState(note.text);
  const [after, setAfter] = useState(note.after ?? words.length);
  const { error, busy, hydrated, run } = useSubmit();
  const act = (change: object) =>
    run(
      () => changeNote(slug, reference, { position: note.position, ...change }),
      () => router.refresh(),
    );
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    act(note.origin === "own" ? { text, after } : { text });
  };
  const original = note.sourceText ?? "";
  return (
    <form className="account-form note-edit" onSubmit={submit}>
      <p>
        {note.removed
          ? t("noteRemoved", { source, original })
          : note.origin === "modified"
            ? t("noteModified", { source, original })
            : note.origin === "own"
              ? t("noteOwn")
              : t("noteOriginal", { source })}
      </p>
      {note.removed ? null : (
        <>
          <label>
            <span>{t("noteLabel", { n })}</span>
            <textarea
              required
              maxLength={2000}
              rows={2}
              readOnly={!hydrated}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {note.origin === "own" ? (
            <MarkAfter
              words={words}
              label={t("markAfterLabel", { n })}
              value={after}
              onChange={setAfter}
            />
          ) : null}
        </>
      )}
      <ErrorText code={error} />
      <p className="actions">
        {note.removed ? null : (
          <button
            type="button"
            className="secondary"
            disabled={busy || !hydrated}
            onClick={() => act({ removed: true })}
          >
            {t("removeNote", { n })}
          </button>
        )}
        {note.removed || note.origin === "modified" ? (
          <button
            type="button"
            className="secondary"
            disabled={busy || !hydrated}
            onClick={() => act({ restore: true })}
          >
            {t("restoreNote", { source, n })}
          </button>
        ) : null}
        {note.removed ? null : (
          <button type="submit" disabled={busy || !hydrated}>
            {t("saveNote", { n })}
          </button>
        )}
      </p>
    </form>
  );
}

/** Adds a translator's note of the user's own, marked after one of the verse's words. */
function AddNoteForm({
  slug,
  reference,
  words,
}: {
  slug: string;
  reference: string;
  words: readonly string[];
}) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const [text, setText] = useState("");
  const [after, setAfter] = useState(words.length);
  const { error, busy, hydrated, run } = useSubmit();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    run(
      () => changeNote(slug, reference, { add: { text, after } }),
      () => {
        setText("");
        router.refresh();
      },
    );
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <label>
        <span>{t("newNote")}</span>
        <textarea
          required
          maxLength={2000}
          rows={2}
          readOnly={!hydrated}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <MarkAfter words={words} label={t("markAfter")} value={after} onChange={setAfter} />
      <ErrorText code={error} />
      <button type="submit" disabled={busy || !hydrated}>
        {t("addNote")}
      </button>
    </form>
  );
}

/**
 * A verse's translator's notes as the compilation has them (domain-model §2.3), to change: its
 * translation's and the user's own. A change to a note on a verse taken unchanged edits the verse.
 */
export function NotesEditor({
  slug,
  reference,
  notes,
  words,
  source,
}: {
  slug: string;
  reference: string;
  notes: NoteEdit[];
  words: string[];
  source: string;
}) {
  const t = useTranslations("compilations");
  // Keyed by the note's state, so a saved change shows as saved.
  const key = (n: NoteEdit) => `${n.position}-${n.origin}-${n.removed}-${n.text}-${n.after}`;
  return (
    <>
      {notes.length === 0 ? (
        <p>{t("noNotes")}</p>
      ) : (
        <ol className="note-edits">
          {notes.map((note, i) => (
            <li key={key(note)}>
              <NoteForm
                slug={slug}
                reference={reference}
                note={note}
                n={i + 1}
                words={words}
                source={source}
              />
            </li>
          ))}
        </ol>
      )}
      <AddNoteForm key={words.join(" ")} slug={slug} reference={reference} words={words} />
    </>
  );
}

/**
 * Publishes the compilation as its next version (domain-model §2.3), unlisted or public. The
 * publishing procedure's checks come later; for now only verses still pasted stop it.
 */
export function PublishForm({
  slug,
  visibility,
  published,
}: {
  slug: string;
  /** The current visibility, once published. */
  visibility: "unlisted" | "public" | null;
  published: boolean;
}) {
  const t = useTranslations("compilations");
  const router = useRouter();
  const [saved, setSaved] = useState<string | null>(null);
  // The pre-publish checks (domain-model §1.4, step 2): run on request, as they read every verse.
  const [check, setCheck] = useState<PublishCheck | null>(null);
  const { error, busy, hydrated, run } = useSubmit();
  const runCheck = () => {
    setSaved(null);
    run(
      async () => {
        try {
          const res = await fetch(`/api/compilations/${slug}/publication/check`);
          if (!res.ok) return errorCode(res);
          setCheck((await res.json()) as PublishCheck);
          return null;
        } catch {
          return "unavailable";
        }
      },
      () => undefined,
    );
  };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setSaved(null);
    run(
      async () => {
        try {
          const res = await fetch(`/api/compilations/${slug}/publication`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              visibility: String(form.get("visibility") ?? "unlisted"),
              consent: check?.consent,
              changeNote: String(form.get("changeNote") ?? ""),
            }),
          });
          if (!res.ok) {
            const code = await errorCode(res);
            if (code === "publish-returned") setCheck(null);
            return code;
          }
          setCheck(null);
          const body = (await res.json()) as { publication: { versions: { number: number }[] } };
          setSaved(t("publishedAs", { number: body.publication.versions[0]?.number ?? 1 }));
          return null;
        } catch {
          return "unavailable";
        }
      },
      () => router.refresh(),
    );
  };
  return (
    <form className="account-form" onSubmit={submit}>
      <fieldset className="choices">
        <legend>{t("visibility")}</legend>
        <label className="choice">
          <input
            type="radio"
            name="visibility"
            value="unlisted"
            defaultChecked={visibility !== "public"}
          />
          <span>
            <strong>{t("unlisted")}</strong> <small>{t("unlistedHelp")}</small>
          </span>
        </label>
        <label className="choice">
          <input
            type="radio"
            name="visibility"
            value="public"
            defaultChecked={visibility === "public"}
          />
          <span>
            <strong>{t("public")}</strong> <small>{t("publicHelp")}</small>
          </span>
        </label>
      </fieldset>
      {published ? (
        <label>
          <span>{t("publishChangeNote")}</span>
          <input name="changeNote" maxLength={1000} />
        </label>
      ) : null}
      {check ? (
        <>
          <PublishChecks check={check} />
          {check.problems.length === 0 ? (
            <label className="choice">
              <input type="checkbox" name="consent" required />
              <span>{t(`consent${check.consent}`)}</span>
            </label>
          ) : null}
        </>
      ) : null}
      <ErrorText code={error} />
      {saved ? (
        <p role="status" className="saved">
          {saved}
        </p>
      ) : null}
      {check && check.problems.length === 0 ? (
        <button type="submit" disabled={busy || !hydrated}>
          {published ? t("publishAgain") : t("publishFirst")}
        </button>
      ) : (
        <button
          type="button"
          className="primary-button"
          onClick={runCheck}
          disabled={busy || !hydrated}
        >
          {check ? t("checkAgain") : t("checkFirst")}
        </button>
      )}
    </form>
  );
}
