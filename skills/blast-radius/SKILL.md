---
name: blast-radius
description: "Find what a price, name, message or offer change breaks elsewhere, before it goes live."
disable-model-invocation: true
---

# Blast radius

A small change in one place can break a promise in another. The job is every place that shows the old words, and the damage nobody would think of.

1. State the change in one line, old and new, including what it says by accident.
2. **Search every page, not the pages you already have.** Capture the site's own list of pages, usually `/sitemap.xml`, and look in each of them. Shared parts such as a closing section, a bar or a pop-up repeat on pages that nobody lists, so name the part and each kind of page that has it. Also look at what a visitor does not see: the description for search engines and link previews, and the price in the structured data. `/robots.txt` often names old or unlisted checkouts. On the owner's own site, open each of them once when the owner asked for every place, and fill in nothing. On anybody else's site, leave alone what that file asks programs to leave alone.
3. **Look where searching stops:**
   - Current customers: what they were promised, what they pay, what they will think when they see it.
   - People halfway: open quotes, trials, carts, emails already sent.
   - Partners and affiliates with their own copies, links and codes.
   - Search results, previews, directories, comparison pages, old articles, app stores.
   - Billing: renewals, coupons, taxes, refunds, invoices.
   - Our own people: sales scripts, support answers, saved replies.
   - Legal text, guarantees and claims that depended on the old wording.
   - Tracking and tests that compare before with after.
4. For each one: how it breaks, who notices, how likely, how bad, and how to check.
5. **Find the one fact that makes this safe**, such as "existing subscribers keep their price". Prove it in the billing settings or by asking the owner. If it is not proven, write "unproven".
6. Sort the rest into confirmed risks and things you checked and cleared.

**Return:** the change, the one fact and its proof, the risks with owners, what was cleared, and the order to update things in.

<!-- Adapted from pstack `blast-radius`, MIT, Copyright (c) 2026 Lauren Tan. -->
