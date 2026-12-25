# proposal.json

A pattern that reviewers should catch. `detect` may be `{"type": "reader"}` when no rule can find it.

```json
{
  "kind": "pattern",
  "why": "The owner cut this line in three jobs.",
  "evidence": ["A real text that holds the defect and passes the linter today."],
  "entry": {
    "id": "d-short-name", "half": "diagnostic", "kind": "slop pattern", "name": "Short name",
    "definition": "What the line does wrong.", "example": "A line that has the defect.", "counterexample": "A close line that is fine.",
    "permitted": [], "severity": "major", "detect": { "type": "regex", "pattern": "\\bwords\\b" }, "blocks": false,
    "fix": "What the writer does instead.", "status": "active", "version": "1.0.0", "source": "edits in jobs a, b and c"
  }
}
```

A device that writers may use has `"kind": "device"` and an entry with `"half": "generative"`, a `use`, and no `detect`, `blocks` or `fix`.

A change to a voice or a kind of text names only what changes. A comparison can judge only what a writer reads for a first draft: the `summary`, `humor` and `samples` of a voice, and the `name` and `words` of a kind of text. A person changes the rest in its file.

```json
{ "kind": "voice", "id": "dry-wit", "why": "It explains its jokes.", "change": { "summary": "One calm line that treats the reader as clever and never explains itself." } }
```

`"kind": "style"` works the same way.
