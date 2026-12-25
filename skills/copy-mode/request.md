# request.json

```json
{
  "product": "Tablepay",
  "what": "a payroll app for restaurants",
  "reader": "the owner of one small restaurant who runs payroll by hand",
  "awareness": "problem",
  "channel": "email",
  "action": { "do": "start the free trial", "words": ["free trial"] },
  "facts": [{ "id": "F1", "text": "Free trial is 30 days. No card needed.", "source": "price page, 2026-12-01" }],
  "language": [{ "text": "It never stops being Thursday.", "source": "support call, 2026-11-20", "permission": "agreed" }],
  "rivals": [{ "text": "Payroll made easy for busy teams.", "source": "a competitor's home page" }]
}
```

- `awareness`: `unaware`, `problem`, `solution`, `product` or `most`. What the reader knows today.
- `action`: one action. `words` are the words that have to stand in the text. The web address goes into `link`, and a draft with any other address is refused. For a text that asks for nothing, `"do": "nothing"` and an empty list.
- `facts`: one statement each, as exact as the source. In a launch, `copy facts <product>` prints them from the package, together with a `note` that belongs in the request.
- `language`: what customers said, word for word. `permission` is `public`, `agreed` or `internal only`. A phrase of the last kind may shape the text, and a draft that repeats it is refused.
- `rivals`: lines that competitors publish. The list may be empty.

Optional:

- `style`: the kind of text, when the channel does not settle it. The `style-rules` skill lists them.
- `sender`: the name that signs an email or an answer. No other name of a person passes without a source.
- `voice`, `second`: the main voice, and one more for humor and attitude only.
- `footer`: what the law wants from the sender, such as a postal address and a way to unsubscribe.
- `note`: anything else a writer has to know. Never write here what reviewers look for.
- `occasion`: what somebody wrote that makes this text worth writing now, as `{"text": "...", "source": "link", "date": "2026-12-18", "why": "one sentence"}`. The person sees it on the desk. With `"answer": true` the text goes under that message, so the writer reads it too.
- `current`, `shorten`: for a rewrite.
- `practice`: `true` for made-up facts. Such a job can never be approved.
