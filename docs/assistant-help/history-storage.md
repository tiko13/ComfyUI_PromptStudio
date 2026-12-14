---
{"id":"history-storage","topic":"history-storage","studio":"shared","summary":"Chat and project disk usage, automatic compression and migration, recovery checkpoints, restoring an individual session and storage cleanup."}
---
Image: Settings → General → History storage. Video: Projects → History storage. This view shows current history, recovery storage, checkpoint dates, and the active retention policy.
Startup migrates legacy history. Automatic maintenance skips unchanged history. After edits it checks new or changed file versions in the background and uses the indexes to retire obsolete copies. Optimize now checks all retained sessions and cleans immediately. Temporary legacy backups become eligible for cleanup on the date shown.
To restore one session, choose a checkpoint and session, acknowledge replacing it, then Restore selected session. Other sessions stay intact. Save current edits first; Refresh if history changed. Unfinished work blocks restoration. Recovery preserves text, settings and workflow references, but cannot recreate separately deleted media or external plot files.
