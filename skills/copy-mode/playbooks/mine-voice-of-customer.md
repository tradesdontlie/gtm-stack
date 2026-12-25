# Mine the voice of the customer

**Read-only. You bring back words and write no copy.**

1. Agree on the question: which customers, which product, which moment.
2. Gather sources: reviews, support mails, calls, forum posts. For each one note where it is from, its date, and whether we may quote it: `public`, `agreed` or `internal only`. Leave out names and contact details.
3. Write `sources.json`: `{"product": "...", "sources": [{"source": "...", "date": "...", "permission": "public", "text": "..."}]}`.
4. `copy mine sources.json`. It keeps a phrase only when it stands in the source word for word.
5. Put the phrases that fit into `language` of a request. Take its `permission` along. An `internal only` phrase may shape the text, and a draft that repeats it is refused.

**Reply:** the phrases by problem, wish, doubt and result, what no source showed, and how many people the sources stand for. Ten reviews are ten people and not the market.

<!-- Adapted from pstack playbook `investigation`, MIT, Copyright (c) 2026 Lauren Tan. -->
