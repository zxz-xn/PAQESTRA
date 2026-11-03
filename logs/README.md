# Diagnostic logs (local only)

This folder is **git-ignored** (only this README is tracked). It stores copies of
diagnostic reports and app logs that testers send us, so a debugging session can
grep/read the newest file instead of keeping the whole log in the chat context.

## File naming

```
logs/diagnostics-YYYYMMDD-HHMMSS-<tag>.txt
```

- `YYYYMMDD-HHMMSS` — local time when the file was saved.
- `<tag>` — last 4 characters of the (redacted) UDID, or `manual`.
- Example: `logs/diagnostics-20261103-213015-801C.txt`

App/sidecar logs pulled from a tester's machine use:

```
logs/app-YYYYMMDD-<tag>.log
logs/sidecar-YYYYMMDD-<tag>.log
```

## How the log gets here

**Preferred: save it directly (zero context cost for the agent).**

1. Copy the diagnostic report (the **Copy report** button in PAQESTRA).
2. Double-click **`save-log.cmd`** in the repository root. It writes the
   clipboard into this folder and prints the new path; no log text is printed.

Equivalent commands:

```powershell
# copy the report first, then:
Get-Clipboard -Raw | node scripts/save-diagnostic.mjs

# or from an existing file:
Get-Content .\report.txt -Raw | node scripts/save-diagnostic.mjs
```

The script prints the created path. It never prints the log content.

**Or: paste it into the chat.** The rules in the repository `AGENTS.md` tell the
agent to hand the paste to a one-off subagent that writes this file and returns
only a short structured summary. Note that pasted text still enters the chat
once, so saving it yourself with the command above is the cheapest option.

## How agents use it

1. List `logs/` sorted by `LastWriteTime` and open the newest matching file.
2. Use `grep`/`read` with offsets for the sections under investigation (for
   example `trust`, `tunnel`, `DDI`, `E_`).
3. Do not paste the whole log back into the conversation; quote at most the
   failing lines and cite the file path.
4. Keep the folder small: after a bug is closed, keep the newest report and
   delete older duplicates.

## Privacy

Reports are already redacted by PAQESTRA (`***abcd`), but treat every file as
private: do not commit it, do not paste full paths containing user names into
issues, and delete files you no longer need.
