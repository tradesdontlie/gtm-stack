# Message match

**The reader goes from place to place. Each place keeps what the one before it promised.**

1. List the places in the order in which a reader meets them, such as advert, page, sign-up form, product, first mail.
2. Take the exact text of each one. Capture public pages. Do not write from memory.
3. Write `places.json`: `{"action": ["free trial"], "places": [{"name": "advert", "text": "..."}, {"name": "page", "text": "..."}]}`.
4. `copy match places.json`. It compares promise, words, price, action and proof.
5. For each mismatch, ask which side is true. The product decides, then the price list, then the newest approved text.
6. The repair is a `rewrite` job for the place that is wrong.

**Reply:** each mismatch with both quotes, which side is right and how you know, and the place to change.

<!-- Adapted from pstack playbook `visual-parity`, MIT, Copyright (c) 2026 Lauren Tan. -->
