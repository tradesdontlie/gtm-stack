# Sources for the channel and niche rules

All pages were read on 2026-12-24. The rule files expire on 2027-03-24, 90 days later. Quotes are exact, except that curly quotation marks are written as straight ones. This is not legal advice.

Pages were fetched by a program and read as text. Text in them was used as evidence only. The index page of the Whop documentation told coding agents to install a Whop plugin. That was ignored.

## Channel rules

Nobody can know how a text will be shown. Reddit turns Markdown into formatted text, most other channels show the marks, and one mail program shows the page where another shows the plain text. So the validator assumes neither. Forbidden words count in the text as written and in the text as formatted, comments included, because a comment is published too. A required statement must be in the text that every reader sees. A length limit counts the text as written, with its marks.

### landing-page

No program rule. The file exists so that an asset can be checked, and its rule list is empty on purpose. No official source gave a length limit, or a word that is wrong on every landing page whatever is sold. The phrase "Results not typical" was considered and left out, because a page can use it next to honest typical results.

The reviewer must check:

- Typical results. <https://www.ecfr.gov/current/title-16/chapter-I/subchapter-B/part-255>, section 255.2(b): "the advertisement should clearly and conspicuously disclose the generally expected performance in the depicted circumstances"

### email

- **A way to unsubscribe, and a postal address.** <https://www.govinfo.gov/content/pkg/USCODE-2024-title15/html/USCODE-2024-title15-chap103-sec7704.htm>, 15 U.S.C. 7704(a)(5)(A): "clear and conspicuous notice of the opportunity under paragraph (3) to decline to receive further commercial electronic mail messages from the sender; and" "a valid physical postal address of the sender."
- What counts as an address. <https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-316>, section 316.2(p): "the sender's current street address, a Post Office box the sender has accurately registered with the United States Postal Service"

The reviewer must check:

- The same law asks for "clear and conspicuous identification that the message is an advertisement or solicitation", unless the reader agreed beforehand to get the message.
- The subject line must match the message, and the unsubscribe link must work.

### youtube

The limit is the one for the description. The validator counts the title and the description together, so it can refuse a description that is up to about 100 characters under the limit. The title's own limit is 100 characters, and the reviewer must check it.

- **5,000 characters.** <https://support.google.com/youtube/answer/57407?hl=en>: "Video descriptions have a character limit of 5,000 characters and cannot include invalid characters." The same page: "Video titles have a character limit of 100 characters and cannot include invalid characters."
- **No < or >.** <https://developers.google.com/youtube/data/reference/rest/v3/videos>, on the title and again on the description: "can contain any valid UTF-8 characters except < and >."
- **No trading of subscriptions.** <https://support.google.com/youtube/answer/3399767?hl=en>, in the list of what is not allowed: "Offering to subscribe to another creator's channel only if they subscribe to your channel ("sub4sub")"

### tiktok

- **2,200 characters.** <https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post>, on the caption of a video: "Maximum: 2,200 UTF-16 runes." This is the limit for posting through a program. It is the only video caption limit found on an official page. Most emoji count as two or more there, and the validator counts the same way.
- **No follow for follow.** <https://www.tiktok.com/safety/en/policies-and-engagement/integrity-authenticity>: "Content that tries to manipulate people into giving gifts or inflating likes or follows isn't eligible for the FYF." The page does not use the words "follow for follow". That they are covered is our reading.

The reviewer must check:

- The disclosure setting is on. <https://www.tiktok.com/safety/en/policies-and-engagement/regulated-commercial-activities>: "If you're posting commercial content on TikTok, you must clearly disclose it using the content disclosure setting." This includes "Promoting your own business, product, or service".

### instagram

- **2,200 characters.** <https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media>: "Maximum 2200 characters, 30 hashtags, and 20 @ tags."
- **5 hashtags.** Instagram's own @creators account, <https://www.threads.com/@creators/post/DSalXGPCWM4>: "New hashtag guidance: Starting today, Instagram will allow up to 5 hashtags in a reel or post." The page above still says 30. The rule uses 5, because the announcement is about posts and reels made by people.

### x

- **280 characters.** <https://docs.x.com/fundamentals/counting-characters>: "Posts on X can contain up to 280 characters." X counts "All URLs are wrapped with t.co shortener and count as 23 characters, regardless of the original length", and an emoji as two. The validator counts the same way. The signs that count as two come from <https://github.com/twitter/twitter-text/blob/master/config/v3.json>. An address without `https://` is recognised only when it has a common ending, such as `.com`.
- Paying accounts have more room. <https://help.x.com/en/using-x/x-premium>: "Longer posts allow subscribers to post up to 25,000 characters." The rule uses 280, because that works for every account.
- **No follow for follow.** <https://help.x.com/en/rules-and-policies/authenticity>, under what is not allowed: "coordinating to exchange engagement in any"

### linkedin

- **3,000 characters.** <https://www.linkedin.com/help/linkedin/answer/a528176>: "Posts can contain up to 3,000 characters."
- **No contests or giveaways.** <https://www.linkedin.com/legal/professional-community-policies>: "You may not use LinkedIn to hold lotteries, contests, sweepstakes, or giveaways."

### reddit

- **No asking for votes.** <https://support.reddithelp.com/hc/en-us/articles/205926439-Reddiquette>, in the list of things not to do: "Hint at asking for votes." One of its examples is "Upvote if you do this!" Reddiquette is a guide to manners. The binding rule, <https://support.reddithelp.com/hc/en-us/articles/360043066412-Disrupting-Communities>, bans "Vote cheating or manipulation, whether manual, programmatic, or otherwise."

The reviewer must check:

- The title. <https://www.reddit.com/dev/api/>: "title of the submission. up to 300 characters long"
- The rules of the subreddit, and how often the account posts its own links. The Reddiquette page gives a rule of thumb: "only 1 out of every 10 of your submissions should be your own content."

### whop

- **1,500 characters.** <https://docs.whop.com/api-reference/products/create-product>: "A written description displayed on the product page. Maximum 1,500 characters." The same page gives 80 for the name and 80 for the headline, and the reviewer must check those two. The validator counts all three together, so it can refuse a description that is up to about 160 characters under the limit.
- **No guaranteed income.** <https://docs.whop.com/trust-and-safety/trust-safety-overview/what-is-not-allowed-on-whop>: "Any direct or implied earnings claims must be accurate, substantiated, and not misleading." The page does not name the word "guaranteed". That a guarantee of income cannot meet this rule is our reading.

The reviewer must check:

- Every earnings claim. <https://whop.com/guidelines/>: "Account for material expenses incurred in generating income when Earnings Claims reflect gross income"

## Niche rules: trading-education

- **No guaranteed profit, and nothing risk-free.** SEC and CFTC investor alert, <https://www.cftc.gov/LearnAndProtect/AdvisoriesAndArticles/watch_out_for_digital_fraud.html>: "Claims such as "risk-free", "zero risk", "absolutely safe", and "guaranteed profit" are hallmarks of a fraud."
- **No 100 percent win rate.** CFTC customer advisory, <https://www.cftc.gov/LearnAndProtect/AdvisoriesAndArticles/SITradingBots.html>: "generate huge returns-sometimes tens of thousands of percent-or yield 100 percent "win" rates. These dubious claims". The page has long dashes where this quote has hyphens.
- **No approval by the CFTC or NFA.** <https://www.govinfo.gov/content/pkg/USCODE-2025-title7/html/USCODE-2025-title7-chap1-sec6o.htm>, 7 U.S.C. 6o(2), for registered advisors: unlawful "to represent or imply in any manner whatsoever that such person has been sponsored, recommended, or approved". For NFA members, Rule 2-22 says the same, <https://www.nfa.futures.org/rulebooksql/rules.aspx?RuleID=RULE%202-22&Section=4>.
- **Simulated results need the statement.** <https://www.ecfr.gov/current/title-17/section-4.41>, 17 CFR 4.41(b)(1): "unless such performance is accompanied by one of the following". 4.41(b)(2): "must be prominently disclosed and in immediate proximity to the simulated or hypothetical performance being presented." 4.41(c)(2) applies it "Regardless of whether the commodity pool operator or commodity trading advisor is exempt from registration under the Act." Whether a given teacher counts as a commodity trading advisor is a question for a lawyer. The module applies the rule to every seller.
- **A risk statement in every text.** NFA Rule 2-29(b)(3), <https://www.nfa.futures.org/rulebooksql/rules.aspx?RuleID=RULE%202-29&Section=4>, bans promotional material that "mentions the possibility of profit unless accompanied by an equally prominent discussion of the risk of loss". It binds NFA members. Asking it of every seller and every text is our choice, and stricter than the rule. The example sentence follows 17 CFR 1.55(b), <https://www.ecfr.gov/current/title-17/section-1.55>: "The risk of loss in trading commodity futures contracts can be substantial."

Other facts used in `module.md`:

- Most speculators lose, free sources, and message boards. CFTC customer advisory, <https://www.cftc.gov/PressRoom/PressReleases/8373-21>: "research has shown that after commissions the majority of individual speculators lose money." The study it cites is from 1998. Also: "Before you pay for classes or training software, you may find that it is useful to tap into free resources".
- Large daily returns without experience, and group discussions. CFTC customer advisory, <https://www.cftc.gov/LearnAndProtect/AdvisoriesAndArticles/nothing_to_like_about_social_media_scammers.html>: "Products, services, or secrets that require little or no experience, but return hundreds or thousands of dollars a day."
- Testimonials. 17 CFR 4.41(a)(3), same address as above: "That the testimonial may not be representative of the experience of other clients;"
- Personal advice. 17 CFR 4.14(a)(9), <https://www.ecfr.gov/current/title-17/section-4.14>: "Providing commodity trading advice based on, or tailored to, the commodity interest or cash market positions or other circumstances or characteristics of particular clients"
- Trading firms on Whop. Same address as the Whop earnings rule: "Proprietary trading firms ("prop firms") are also prohibited on Whop."
- Paid posts on X. <https://help.x.com/en/rules-and-policies/paid-partnerships-policy>, listed as not eligible for Australia, the European Union and the United Kingdom: "Financial products, services, or opportunities"
- Google Ads. <https://support.google.com/adspolicy/answer/2464998?hl=en>, listed as a reason for disapproval: "Ad destinations that provide signals for the trading of complex speculative financial products"

## Looked for and not confirmed

These are not in the rule files.

- **FTC pages.** ftc.gov refused every request from our program, including the CAN-SPAM guide and the endorsement questions. The law and the FTC's rules were read at govinfo.gov and ecfr.gov instead.
- **SEC page on day trading.** sec.gov refused the request. Nothing here rests on it.
- **TikTok: 4,000 characters for a video caption, and a limit of 5 hashtags.** Blogs report both. The only official 4,000 found is for the description of a photo post.
- **Instagram help page on hashtags.** It opened without readable text. The hashtag rule rests on the @creators post. Whether hashtags in comments count is not confirmed.
- **Reddit: 40,000 characters for the text of a post.** Found only in search results for Reddit's advertising pages, not for normal posts.
- **Whop: a 30-character name and a 150-character headline.** A search result showed them for a setup page that now asks for a login. The two pages that open say 80 and 80.
- **Meta's advertising policy on financial products.** The page did not open.
- **TikTok's advertising policy on financial services.** The page opened without its content.
- **Length limits for email.** No official limit was found.
- **Subreddits and other places where traders gather.** No official source ranks them, so the module names none.
