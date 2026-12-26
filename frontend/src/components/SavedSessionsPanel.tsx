import { getCurrentGame, type DraftSeriesState } from "@c9/draft-engine";
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Database,
  FolderOpen,
  HardDrive,
  Link2,
  Lock,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type {
  DraftSessionSummary,
  SessionFallbackReason,
  SessionStorageMode,
} from "../api/types.ts";

interface SavedSessionsPanelProps {
  series: DraftSeriesState;
  patchWindow: string;
  sessions: DraftSessionSummary[];
  storage: SessionStorageMode;
  fallbackReason?: SessionFallbackReason;
  loading: boolean;
  saving: boolean;
  loadingId: string | null;
  deletingId: string | null;
  errorMessage: string | null;
  onRefresh: () => void;
  onSave: (title: string, coachNotes: string) => Promise<boolean>;
  onLoad: (id: string) => void;
  onDelete: (id: string) => void;
  onAnnounce: (message: string) => void;
}

function storagePresentation(
  storage: SessionStorageMode,
  fallbackReason?: SessionFallbackReason,
): { badge: string; detail: string; tone: string; isNeon: boolean } {
  if (storage === "neon_postgres") {
    return {
      badge: "Neon Postgres",
      detail: "Scoped to this browser workspace plus the shared read-only demo showcase.",
      tone: "border-positive/45 bg-positive/12 text-positive",
      isNeon: true,
    };
  }
  if (storage === "connecting") {
    return {
      badge: "Connecting...",
      detail: "Checking Neon PostgreSQL session storage.",
      tone: "border-line-strong bg-elevated text-ink-muted",
      isNeon: false,
    };
  }
  if (storage === "unavailable") {
    return {
      badge: "Unavailable",
      detail: "Saved drafts API returned an error. Retry refresh to reconnect.",
      tone: "border-red-side/45 bg-red-side/12 text-red-side",
      isNeon: false,
    };
  }
  const detail =
    fallbackReason === "unconfigured"
      ? "Database not configured — stored in this browser only."
      : "Sessions API unreachable — stored in this browser only.";
  return {
    badge: "Local Browser",
    detail,
    tone: "border-warn/45 bg-warn/12 text-warn",
    isNeon: false,
  };
}

function sessionLabel(session: DraftSessionSummary): string {
  return `${session.title} (G${session.gameNumber}, ${session.teamAWins}-${session.teamBWins})`;
}

export function SavedSessionsPanel({
  series,
  patchWindow,
  sessions,
  storage,
  fallbackReason,
  loading,
  saving,
  loadingId,
  deletingId,
  errorMessage,
  onRefresh,
  onSave,
  onLoad,
  onDelete,
  onAnnounce,
}: SavedSessionsPanelProps) {
  const game = getCurrentGame(series);
  const defaultTitle = `${series.teamAId} vs ${series.teamBId} · G${game.gameNumber}`;
  const [title, setTitle] = useState("");
  const [coachNotes, setCoachNotes] = useState("");
  const [armedDeleteId, setArmedDeleteId] = useState<string | null>(null);
  const [expandedNotes, setExpandedNotes] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyFallback, setCopyFallback] = useState<{ id: string; url: string } | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopyShareLink(session: DraftSessionSummary) {
    const shareUrl = `${window.location.origin}/?session=${encodeURIComponent(session.id)}`;
    if (!navigator.clipboard?.writeText) {
      setCopyFallback({ id: session.id, url: shareUrl });
      onAnnounce(`Clipboard unavailable. Share link: ${shareUrl}`);
      return;
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopyFallback(null);
      setCopiedId(session.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 1600);
      onAnnounce(`Copied share link for ${session.title}.`);
    } catch {
      setCopyFallback({ id: session.id, url: shareUrl });
      onAnnounce(`Clipboard permission denied. Share link: ${shareUrl}`);
    }
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    const submittedTitle = title;
    const submittedNotes = coachNotes;
    const resolvedTitle = (submittedTitle.trim() || defaultTitle).slice(0, 120);
    const saved = await onSave(resolvedTitle, submittedNotes.trim().slice(0, 2000));
    if (saved) {
      setTitle((curr) => (curr === submittedTitle ? "" : curr));
      setCoachNotes((curr) => (curr === submittedNotes ? "" : curr));
    }
  }

  function handleDeleteClick(session: DraftSessionSummary) {
    if (armedDeleteId === session.id) {
      setArmedDeleteId(null);
      onDelete(session.id);
      return;
    }
    setArmedDeleteId(session.id);
    onAnnounce(`Delete armed for ${sessionLabel(session)}. Press Confirm to delete or Cancel to abort.`);
  }

  function handleCancelDelete(session: DraftSessionSummary) {
    setArmedDeleteId(null);
    onAnnounce(`Cancelled delete for ${sessionLabel(session)}.`);
  }

  function handleItemKeyDown(e: KeyboardEvent<HTMLLIElement>, session: DraftSessionSummary) {
    if (e.key === "Escape" && armedDeleteId === session.id) {
      e.stopPropagation();
      handleCancelDelete(session);
    }
  }

  function handleRefreshClick() {
    if (!loading) {
      onRefresh();
    }
  }

  const statusMeta = storagePresentation(storage, fallbackReason);
  const describedBy = errorMessage ? "saved-sessions-error" : "saved-sessions-storage-note";

  return (
    <section
      aria-label="Saved draft sessions"
      className="ds-panel cv-auto @container"
    >
      <div className="space-y-1.5 border-b border-line px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-c9" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">Saved Drafts</h2>
          </div>

          <div className="flex items-center gap-1.5" data-print="hide">
            <span
              className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${statusMeta.tone}`}
            >
              {statusMeta.isNeon ? (
                <Database className="h-3 w-3" aria-hidden="true" />
              ) : (
                <HardDrive className="h-3 w-3" aria-hidden="true" />
              )}
              {statusMeta.badge}
            </span>
            <button
              type="button"
              aria-label="Refresh saved drafts"
              aria-disabled={loading}
              onClick={handleRefreshClick}
              className={`ds-icon-btn border border-line-strong bg-canvas ${
                loading ? "cursor-wait opacity-70" : ""
              }`}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
        <p id="saved-sessions-storage-note" className="text-[11px] text-ink-subtle">
          {statusMeta.detail}
        </p>
        {loading && sessions.length > 0 ? (
          <p role="status" className="sr-only">
            Refreshing saved drafts...
          </p>
        ) : null}
      </div>

      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        data-print="hide"
        className="space-y-2 border-b border-line bg-canvas/40 p-3"
      >
        <div className="flex flex-col gap-2">
          <div className="space-y-1">
            <label htmlFor="session-title-input" className="block text-[11px] font-medium text-ink-muted">
              Draft session title
            </label>
            <input
              id="session-title-input"
              type="text"
              placeholder={`Default: ${defaultTitle}`}
              maxLength={120}
              value={title}
              disabled={saving}
              aria-invalid={Boolean(errorMessage)}
              aria-describedby={describedBy}
              onChange={(e) => setTitle(e.target.value)}
              className="ds-control w-full placeholder:text-ink-subtle"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="session-notes-input" className="block text-[11px] font-medium text-ink-muted">
              Coach notes (patch {patchWindow})
            </label>
            <textarea
              id="session-notes-input"
              rows={2}
              placeholder="Optional ban rationale, flex options, or adaptation notes"
              maxLength={2000}
              value={coachNotes}
              disabled={saving}
              aria-invalid={Boolean(errorMessage)}
              aria-describedby={describedBy}
              onChange={(e) => setCoachNotes(e.target.value)}
              className="ds-control min-h-[3.5rem] w-full resize-y py-1.5 placeholder:text-ink-subtle"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="ds-btn ds-btn-primary w-full"
        >
          <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
          {saving ? "Saving..." : "Save Draft"}
        </button>
      </form>

      {errorMessage ? (
        <div
          id="saved-sessions-error"
          role="alert"
          className="flex items-center gap-2 border-b border-red-side/45 bg-red-side/12 px-4 py-2 text-xs text-ink"
        >
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-side" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {loading && sessions.length === 0 ? (
        <div
          role="status"
          aria-busy="true"
          aria-label="Loading saved drafts"
          className="space-y-2 p-4"
        >
          <div className="h-12 animate-pulse rounded bg-elevated" />
          <div className="h-12 animate-pulse rounded bg-elevated" />
        </div>
      ) : sessions.length === 0 ? (
        <div className="px-4 py-5 text-xs text-ink-muted">
          No saved drafts yet. Save the current Fearless Bo5 state to revisit or compare scouting notes later.
        </div>
      ) : (
        <ul className="divide-y divide-line">
          {sessions.map((session) => {
            const armed = armedDeleteId === session.id;
            const busyLoad = loadingId === session.id;
            const anyLoading = loadingId !== null;
            const busyDelete = deletingId === session.id;
            const label = sessionLabel(session);
            const noteLong = session.coachNotes.length > 100;
            const noteExpanded = Boolean(expandedNotes[session.id]);
            return (
              <li
                key={session.id}
                onKeyDown={(e) => handleItemKeyDown(e, session)}
                className="space-y-1.5 px-4 py-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <div className="truncate text-xs font-semibold text-ink">
                        {session.title}
                      </div>
                      {session.readOnly ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-line-strong bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-ink-muted">
                          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          Demo
                        </span>
                      ) : storage === "neon_postgres" && session.source === "local_browser" ? (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded border border-warn/45 bg-warn/12 px-1.5 py-0.5 text-[10px] font-medium text-warn">
                          <HardDrive className="h-2.5 w-2.5" aria-hidden="true" />
                          Local
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-ink-muted">
                      <span>vs {session.opponentId}</span>
                      <span>G{session.gameNumber}</span>
                      <span>
                        {session.teamAWins}–{session.teamBWins}
                      </span>
                      <span>{session.fearlessLockoutCount} locked</span>
                      <span>{session.patchWindow}</span>
                    </div>
                    {session.coachNotes ? (
                      <div className="mt-1 space-y-0.5">
                        <p
                          className={`text-[11px] text-ink-subtle ${
                            noteLong && !noteExpanded ? "line-clamp-2" : "whitespace-pre-wrap break-words"
                          }`}
                        >
                          {session.coachNotes}
                        </p>
                        {noteLong ? (
                          <button
                            type="button"
                            aria-expanded={noteExpanded}
                            onClick={() =>
                              setExpandedNotes((prev) => ({
                                ...prev,
                                [session.id]: !noteExpanded,
                              }))
                            }
                            className="text-[11px] font-medium text-c9 hover:underline"
                          >
                            {noteExpanded ? "Hide note" : "Show full note"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-0.5" data-print="hide">
                  <button
                    type="button"
                    aria-label={`Load ${label}`}
                    onClick={() => onLoad(session.id)}
                    disabled={anyLoading || busyDelete}
                    className="ds-btn ds-btn-subtle flex-1"
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    {busyLoad ? "Loading..." : "Load"}
                  </button>
                  {session.readOnly ? (
                    <button
                      type="button"
                      aria-label={`Copy share link for ${label}`}
                      onClick={() => {
                        void handleCopyShareLink(session);
                      }}
                      className="ds-btn ds-btn-subtle"
                    >
                      {copiedId === session.id ? (
                        <Check className="h-3.5 w-3.5 text-positive" aria-hidden="true" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {copiedId === session.id ? "Copied" : "Copy Link"}
                    </button>
                  ) : armed ? (
                      <>
                        <button
                          type="button"
                          aria-label={`Confirm delete ${label}`}
                          onClick={() => handleDeleteClick(session)}
                          disabled={busyDelete || anyLoading}
                          className="ds-btn border border-warn bg-warn/15 font-semibold text-warn hover:bg-warn/25"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Confirm
                        </button>
                        <button
                          type="button"
                          aria-label={`Cancel delete ${label}`}
                          onClick={() => handleCancelDelete(session)}
                          disabled={busyDelete}
                          className="ds-btn ds-btn-subtle"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete ${label}`}
                        onClick={() => handleDeleteClick(session)}
                        disabled={busyDelete || anyLoading}
                        className="ds-btn ds-btn-subtle"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Delete
                      </button>
                    )}
                </div>
                {copyFallback?.id === session.id ? (
                  <div
                    role="alert"
                    data-print="hide"
                    className="rounded border border-warn/45 bg-warn/10 px-2.5 py-1.5 text-[11px] text-ink"
                  >
                    Copy unavailable. Share link:{" "}
                    <span className="select-all font-mono break-all">{copyFallback.url}</span>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
