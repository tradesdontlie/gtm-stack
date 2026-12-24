# Message parity

**You own exact agreement. The signed package is the baseline, and you do not touch it.**

1. List what was signed: text, price, link, tracking tag, audience, dates.
2. Capture each live page or post with `gtm_capture` and `place: "results"`. For places you cannot open, ask the owner for a saved copy.
3. Compare line by line. Any difference is a finding, even one that looks better. The live version is wrong until a person signs it.
4. Check what surrounds it: the title and preview that search and social show, the phone view, the page after the click, the confirmation mail, the old price in other places.
5. Do not change the baseline to match. If the baseline is wrong, the correction starts as a copy: `gtm_start` with a new product ID and `from`. It needs its own approval.

**Reply:** what matches, each difference with both versions, how serious it is, and the exact correction for a person to make.

<!-- Adapted from pstack playbook `visual-parity`, MIT, Copyright (c) 2026 Lauren Tan. -->
