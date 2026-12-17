# dsh-session-set

Session recycle bin for DeepSeek Harness: manage archived sessions in one place.

- Entry icon at the sidebar foot with an archived-count badge; opens a centered panel
- Search by name, filter by workspace chips, grouped by workspace and sorted by creation time (newest first)
- Restore (unarchive) or permanently delete; multi-select and select-all; delete always asks for confirmation
- Permanent delete purges the session's conversation record and disk cache only — workspace artifacts, worktrees and branches are never touched; live sessions are refused
- UI language follows the DSH language setting (zh / en)

See `docs/DETAIL.md` (zh) for the full feature and safety notes.