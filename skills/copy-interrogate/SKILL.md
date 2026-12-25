---
name: copy-interrogate
description: "Attack a text as a skeptical buyer, a competitor, a fact-checker and a reader who knows nothing. Use before a person sees copy, or on any text that is live."
disable-model-invocation: true
---

# Copy interrogate

`copy check request.json text.md` runs it on any text. Every copy job runs it by itself.

- **Buyer:** would I care, and what do I do next?
- **Competitor:** could I publish this line unchanged?
- **Fact-checker:** what is stated, implied or borrowed without a source?
- **Cold reader:** says what is offered after one reading, without the brief.

Every finding quotes the text, names the defect, gives a severity and offers new words. A finding whose quote does not stand in the text is dropped. "No findings" is a valid answer.

The reviewer is of another model family than the writer. When it was not, the record calls the review weaker, and you say so.

You may report that this skill is wrong. You may not change it.

<!-- Adapted from pstack `interrogate`, MIT, Copyright (c) 2026 Lauren Tan. -->
