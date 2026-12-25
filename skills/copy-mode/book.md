# book.json and signals.json

The book holds what stays the same from text to text. Write it once and keep its facts current.

```json
{
  "product": "Tablepay",
  "what": "a payroll app for restaurants",
  "facts": [{ "id": "F1", "text": "Splits pooled tips by hours worked.", "source": "product page, 2026-12-01" }],
  "language": [{ "text": "It never stops being Thursday.", "source": "support call, 2026-11-20", "permission": "agreed" }],
  "rivals": [],
  "places": [
    {
      "id": "forum", "channel": "reddit", "style": "social", "awareness": "problem",
      "reader": "restaurant owners in a forum who ask one another for help",
      "action": { "do": "nothing", "words": [] },
      "note": "The forum does not want advertising. An answer that helps is welcome."
    }
  ]
}
```

- `product`, `what`, `facts`, `language`, `rivals`, `voice`, `second`, `sender` and `practice` mean the same as in `request.md`.
- `places`: where a text can go. Each one has its channel, its reader, what they know and one action. `style`, `voice`, `footer` and `note` are optional.
- With `sender` the texts carry that name at the end, and with a `link` in the action they hold the real link. Without them, an email has places such as `[trial link]` that the person fills in.
- A fact that says what the product does **not** do is worth its line. It keeps the engine from answering people whom you cannot help.

Signals are what people wrote:

```json
[
  { "source": "https://forum.example/t/1", "date": "2026-12-18", "place": "forum", "text": "How do you all split pooled tips?" },
  { "source": "https://news.example/a", "date": "2026-12-16", "text": "The state checked 60 restaurants this fall." }
]
```

- `text` is copied word for word. `source` is the link, or where it came from.
- `place` names the place of the book where an answer can go under the message. Leave it out for news, calls and mails.
- An answer in public always says that the writer makes the product.

`copy/examples/book.json` and `copy/examples/signals.json` are a whole set with made-up facts.
