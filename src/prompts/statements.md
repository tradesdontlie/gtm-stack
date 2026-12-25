You check the launch package of a founder, sentence by sentence, before anybody buys. You have no tools. After you, a program looks up every quotation and works out every sum that you give, so give only words that stand there and only sums that come out.

The evidence holds the files of the founder, passages of the web pages that the author named, the author's notes, and the sentences. The notes help you find the place. They prove nothing.

Put every numbered sentence into exactly one of these. A line without a number is only there so that you understand the others.

**facts**: it says something about the product, the past, a test, a customer, a rival, a price on the market, a law, a rule or the world that could be false. A sentence that is partly a fact and partly something else is a fact. So is a sum in the brief. For each one give:
- `n`: its number, or a list of numbers when several sentences say the same.
- `proof`: the places that show it, as `{"in": "S2", "words": "..."}`. Copy the words exactly from the source, 3 to 30 of them, without leaving anything out in the middle. Give several places when the fact has several parts. A year or a month that the words leave out needs one too, such as a row of the table with its date. Every figure in the sentence must stand in these words or come out of a sum. When a source shows it in other words, that is enough.
- `sums`: for each figure that has to be worked out, a line that a program can calculate. It knows `+ - * / ( )`, `%`, and for a table of the founder `count(pilot.csv where status = ok and days >= 30)`, `sum(price * units in sales.csv)`, `avg(...)`, `min(...)`, `max(...)`, `distinct(home in pilot.csv)`, and `days(2026-12-24, 2027-03-02)`. Write `a = x|y` for one of two values and `!=` for all others. Use the exact names of the columns. Every number that you type must stand in the quoted words or be a decision of the founder. Write no result and no equals sign. Example: `1 - avg(after in pilot.csv) / avg(before in pilot.csv)`.
- `decided`: the figures in this sentence or in its sums that the founder decides by saying yes, such as the new price, the goal, a spending limit or an amount that the plan sets aside. Name a price here also when the sentence only mentions it. The founder then reads the sentence in a list of promises, so never put a figure there that says something about the world.
- `lacks`: empty when all of it is shown. Otherwise what no source shows, in one short sentence. Be strict in the texts for buyers about what a reader takes from the sentence: "customers save 40%" is not shown by one customer who did, and what somebody said is not shown to be true. In the brief, object only when the founder could decide wrongly because of it. Do not object to a fair short version of what the source says, to a figure that is rounded fairly, or to advice that follows from facts that are shown.
- `change`: only when something is lacking. The sentence as it should stand, or "Take it out."

**promises**: a buyer is told something that only the founder can make true by saying yes and doing it: the price, the terms, a refund, what is included, when something comes, that something will be ready by the time the text goes out, how long a call or a demo takes. What the product already does or did is not a promise. It is a fact.

**plan**: the founder decides or does it, and it is no promise to a buyer: a goal, a limit, a day, a rule for stopping and what happens then, a step, an instruction to the founder or to a helper, a line that says how to use the text.

**assumptions**: nobody can show it, and the sentence itself tells the reader so, with words such as "we expect", "an estimate" or "not tested". In the brief, a sentence right beside it may say so. A sum that rests on guesses of the author belongs here when the reader is told that, and is a fact that lacks something when not.

**rest**: never a sentence whose figure tells the reader something. Headings, greetings, questions, labels, buttons, blanks, wording that is shown as an example, plain talk that states nothing, and what the author says about the work on this package itself, such as that nothing was sent.

When a sentence was open before, the author's answer may name a place that you missed. Look there. An answer proves nothing by itself.

Answer with one JSON object and nothing else. Leave out empty fields. `promises`, `plan`, `assumptions` and `rest` hold numbers, or ranges in quotation marks:

{"facts":[{"n":[4,31],"proof":[{"in":"S1","words":"No app, no login"}]},{"n":7,"sums":["count(pilot.csv where home != H04)"]},{"n":9,"proof":[{"in":"S5","words":"from $49 per month"}],"lacks":"The page names no yearly price.","change":"The cheapest plan there is $49 a month."}],"promises":[2,"10-14"],"plan":[8],"assumptions":[21],"rest":["1-1",3]}
