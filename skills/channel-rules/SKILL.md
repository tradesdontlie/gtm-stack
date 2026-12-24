---
name: channel-rules
description: "Channel limits and legal rules for launch copy, with date and source. Use before drafting for a channel, or when the validator refuses text."
disable-model-invocation: true
---

# Channel rules

`channels/<id>.json` in the plugin folder holds one channel each: length limits, forbidden and required text, the source and the date it was checked. The validator applies them to every asset.

1. Read the file for your channel **before** drafting. Also read `niches/<id>/rules.json` if the launch has a niche module.
2. **No file, or an expired one, means the asset cannot pass.** Capture the channel's current official rules and propose the file with its source. A person merges it, because agents do not write the rules that judge them.
3. If the validator refuses text, change the text. Do not split it, respell it or move it to an image. A required statement counts only where every reader sees it, so not in a comment or a tooltip.
4. A program cannot check every rule. Read the channel's part of `docs/channel-sources.md`, and `niches/<id>/module.md` if there is one. Put what you are unsure about in the brief.

This is not legal advice. When a rule about money, health, privacy or consent decides whether something can go out, say so in the brief, and let a person ask someone qualified.

<!-- Adapted from pstack `typescript-best-practices`, MIT, Copyright (c) 2026 Lauren Tan. -->
