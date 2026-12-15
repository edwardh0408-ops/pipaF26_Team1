# Changelog: what we changed from feedback

Every row is something a peer tester, our instructor or our own testing found, and the pull request that fixed it. Source for the "What we changed from feedback" slide.

## Final release (December 2026)

| Feedback | What we did | PR |
|---|---|---|
| Typing −500 as the monthly order wiped the card and showed a raw API error | Numbers are checked in the browser first, with a plain-English message under the field; the last good result stays on screen | PRD-15 ([#21](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/21)) |
| After searching "tesco", the old company's card stayed under "No companies found" | A new search clears the old card | PRD-15 ([#21](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/21)) |
| Bad input in the list screener was echoed in capitals ("HELLO") | Errors repeat exactly what you typed | PRD-15 ([#21](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/21)) |
| `sc 507869` or 7-digit numbers didn't work; dates looked like `2025-11-18`; statuses looked like `liquidation` | Spaces and lowercase accepted, 7 digits padded to 8; dates as "18 Nov 2025"; statuses as "In liquidation" | PRD-15 ([#21](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/21)) |
| "Check a UK company" promised more than we cover; "tesco" just said nothing found | Copy says we cover 228 UK hospitality businesses; no-match message explains why and offers example companies | PRD-16 ([#22](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/22)) |
| Dissolved and liquidated companies still got a grade and "Ask for payment upfront" | "Do not trade: company is dissolved" banner; left out of the list's savings | PRD-13 ([#23](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/23)) |
| A 6-year-old company that never filed accounts got "A, very low risk, offer 60-day terms" | Never-filed companies get "Insufficient data" and at most a 50% deposit; other low-data scores never get grade A or 60-day terms | PRD-13 ([#23](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/23)) |
| Some reasons made no sense to a credit manager (negative net assets lowering risk) | Surprising signs are kept out of the main reasons and shown separately with an explanation | PRD-13 ([#23](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/23)) |
| "Why this score" didn't add up to the headline % | An "Other factors" line makes average + reasons = this company's % exactly | PRD-14 ([#24](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/24)) |
| Everything was one long scroll; first-time users didn't know where to start | Separate pages with navigation and shareable links per company | PRD-11 ([#25](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/25)) |
| It looked like a homework page, not a product; buttons looked different | Redesign: dashboard, saved customers, risk grade + recommended terms up front, chart of reasons, export to PDF | PRD-12 |
| The list summary showed two lines that were always the same number | One line each, plus totals that skip companies that already failed | PRD-17 |
| Screening a list fired up to 50 separate requests | One `POST /api/predict_batch` request for up to 200 companies, each with its own order size if wanted | PRD-17 |
| The cost table assumed some customers leave under 30-day terms and deposits (1/3 and 2/3) but never said so | Every assumption is listed in plain English, both shares are editable, and lost profit is stated as 12 months | PRD-18 |
| A database hiccup showed "Request failed" from an HTML error page | Every API error is JSON with a clear message; connection pool, health check, rate limit, pinned dependencies | PRD-19 ([#26](https://github.com/edwardh0408-ops/pipaF26_Team1/pull/26)) |
| No automated checks; a bad merge could break the live app | 50+ pytest tests and GitHub Actions CI on every pull request | PRD-20 |
| The model repo had no README and the app README said "depth 2, 24 features" | Model repo README written; app README updated (depth 3, 33 features, pages, architecture, tests) | PRD-21 |

## Earlier releases

- **v2 (10 Dec 2026):** XGBoost model with accounts data (PRD-10), reasons behind the score (PRD-05), recommended terms from your margins (PRD-06), list screening and track record (PRD-07/08).
- **v1:** single decision tree, company search and risk card.
