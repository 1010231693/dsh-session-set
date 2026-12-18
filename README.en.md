[简体中文](README.md) | English

# dsh-session-set

Delete archived DSH sessions with restore and permanent cache clearing.

## Screenshots

<p align="center">
  <img src="assets/screenshot-entry.png" alt="Recycle-bin entry next to the workspace header" width="360">
</p>

<p align="center">
  <img src="assets/screenshot-panel.png" alt="Recycle-bin panel: search, workspace filter, restore and delete" width="620">
</p>

## Installation

```bash
dsh plugin --profile desktop add dsh-session-set
```

The plugin is enabled by default and needs no configuration.

## Usage

- **Entry**: the trash-can icon at the far right of the sidebar "Workspace" header row; a badge shows the live archived-session count (hidden at 0); clicking it opens the recycle-bin panel
- **Restore**: puts an archived session back into its workspace sidebar list
- **Permanent delete**: after a confirmation dialog, clears the session transcript and disk cache; hidden child sessions (subagent / side) of a main session are removed in cascade, while rewind children and ordinary forks are kept
- **Bulk actions**: select-all and multi-select bulk restore / bulk delete
- **Optional session-folder cleanup**: if a session created its own folder with a `.session` marker under the workspace (the marker records the session id), the delete confirmation dialog pre-checks "also clean session workspace folders", which can be unchecked; with no matching folder the whole section stays hidden. Other workspace artifacts are never touched
- Permanent deletion also clears workspace accounting, pin / archive references and the projection cache

## Settings

No configuration options. UI language follows the DSH language setting (zh / en).

## Updates

### v0.3.2
- UI strings now cover all 8 languages supported by DSH (Chinese, English, Japanese, Spanish, French, German, Russian, Portuguese) and switch live with the DSH language setting
- UI strings moved into a standalone strings.json table served by the host

### v0.3.1
- The "also clean session workspace folders" checkbox is pre-checked when matching folders exist and hidden entirely when none do
- Session-folder markers accept more key spellings (`DSH_SESSION_ID=`, `session_id:`, `session=` etc.)
- Sessions that are still open / live are safely drained (task cancelled, idle awaited, writers closed) before deletion

### v0.3.0
- Optional session-folder cleanup added; deletion engine rewritten with hidden-child cascade and late projection-cache write blocking

### v0.2.1
- Fixed "session is still running" error when deleting an archived session that was still open

### v0.2.0
- Permanent deletion now detaches workspace accounting and clears current and legacy projection caches with late-write blocking

### v0.1.0
- Initial release: recycle-bin panel (search, workspace filter, count badge), restore and permanent delete, bulk actions

Full feature and safety notes in [docs/DETAIL.md](docs/DETAIL.md) (Chinese).
