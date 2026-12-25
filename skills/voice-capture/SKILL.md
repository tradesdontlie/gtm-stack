---
name: voice-capture
description: "Build a voice profile from real samples, with source, date, channel, audience and rights. Use for the owner's own voice, or to add or repair a voice."
disable-model-invocation: true
---

# Voice capture

**Learn traits, never copy lines. Store links and brief excerpts. Do not impersonate a real person or brand.**

1. Ask whose voice it is and for permission. Private mail needs a yes for exactly those messages.
2. Collect five real samples, or twenty for the owner. None by agencies or models.
3. List title, link or file, date, channel, audience and rights for each. Remove other people's names.
4. `copy voice collect list.json --data <private folder>`. Samples never go into the repository.
5. Describe its moves, taboos and humor in `<private folder>/traits/<voice>.json`. Name the trait, never the person.
6. `copy voice build <voice> --data <private folder>`.
7. The owner's voice, `owner`, stays on this computer. The person runs `copy adopt <profile>`. Other voices change through `copy propose`.
8. Counts can rule a voice out. Only the person's ear confirms it, once, on their desk.

<!-- Adapted from pstack `automate-me`, MIT, Copyright (c) 2026 Lauren Tan. -->
