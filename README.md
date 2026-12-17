# dsh-session-set

Session recycle bin for DeepSeek Harness: manage archived sessions in one place.

- Entry: a pure icon button in the Workspace header row (same size and track as neighboring native icons), with an archived-count badge at its top-right that hides at 0; opens a centered panel
- Search by name, filter by workspace chips, grouped by workspace registry order and sorted by creation time (newest first)
- Restore (unarchive back to its workspace) or permanently delete (always confirmed); multi-select, select-all over the current filter, bulk restore and bulk delete
- Permanent delete removes the session's conversation record / disk cache and drops it from the archive set — workspace artifacts, worktrees and branches are never touched; live sessions are refused; entries whose cache is already gone are simply removed from the bin
- UI language follows the DSH language setting (zh / en)

See `docs/DETAIL.md` (zh) for the full feature and safety notes.
