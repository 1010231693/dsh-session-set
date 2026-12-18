# dsh-session-set

Session recycle bin for DeepSeek Harness: manage archived sessions in one place.

- Entry: a pure icon button in the Workspace header row (same size and track as neighboring native icons), with an archived-count badge at its top-right that hides at 0; opens a centered panel
- Search by name, filter by workspace chips (the active chip is a blue highlighted pill), grouped by workspace registry order and sorted by creation time (newest first)
- Restore (unarchive back to its workspace) or permanently delete (always confirmed); multi-select, select-all over the current filter, bulk restore and bulk delete
- Permanent delete walks the hidden descendants of a main session (subagent / side conversations) and removes children first, then the main session; rewind children and ordinary forks are kept
- Every removed session is detached from workspace accounting, cleared from pin / archive references, stripped of its disk cache directory and projection cache entries (per-session and legacy aggregate), and announced to the session list
- Projection cache removal blocks late checkpoint writes from the same deleted lifecycle so the entry cannot reappear
- Sessions still open/live are cancelled, drained to idle, flushed, detached from memory, closed at the persistence writer and removed from the agent registry before files are touched; any teardown failure keeps the files and reports an error
- Workspace artifacts, worktrees and branches are never touched; entries whose cache is already gone still lose their stale references and report that no disk cache existed
- All targets in one request are validated before anything is deleted; failures report partial results per session
- Optional workspace-folder cleanup: the confirm dialog can also remove session-bound workspace folders under the session cwd — only folders whose `.session` marker records this session id (`DSH_SESSION_ID=`, `session_id:` or a bare id); nothing is guessed by folder name; the checkbox is pre-checked when a match exists and the whole section stays hidden when none does
- UI language follows the DSH language setting (zh / en)

See `docs/DETAIL.md` (zh) for the full feature and safety notes.
