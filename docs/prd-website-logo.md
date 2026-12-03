# PRD: Add a logo to Company Health Tracker

## Goal

Add a logo to the Company Health Tracker website. The logo appears beside the page title and as the browser tab icon. The company table, the credit check form, and both API routes stay the same.

## Product

Company Health Tracker helps a supplier decide whether to offer a UK restaurant or café credit terms. The page lists companies and lets the user run a model on a company number.

The app is a React page in `frontend/` served by Flask. Production builds the React app with Vite and serves `frontend/dist`.

## Current page

`frontend/src/App.jsx` renders this, in order:

1. An `h1`: “Company Health Tracker”
2. A company table, or a loading or error message
3. A section titled “Check a company before offering credit”, with a company-number field and a **Run model** button

`frontend/src/index.css` sets the look: Georgia, white background, `#1a1a1a` text, content column `max-width: 48rem`. Status text uses green, orange, and gray. `frontend/index.html` has the title “Company Health Tracker” and no favicon.

## Logo

Create one simple mark and use it in both places.

- A black (`#1a1a1a`) line mark on a transparent background. No green, orange, or gray, so it is not confused with a company status.
- The mark suggests a company record that has been checked: a small document or shield with a check. No words inside the mark. The existing title remains the name.
- One SVG file: `frontend/src/assets/logo.svg`
- Also copy that SVG to `frontend/public/logo.svg` so the favicon can be a plain URL.

## Where it appears

1. **Page header.** In `frontend/src/App.jsx`, put the logo immediately to the left of the existing `h1`. Keep the words “Company Health Tracker”. The logo image `alt` text is “Company Health Tracker”.
2. **Browser tab.** In `frontend/index.html`, add `<link rel="icon" href="/logo.svg" type="image/svg+xml" />`.

## Layout

- The logo is 32px tall and wide, aligned with the title on one row.
- Below 480px, the logo stays on the same row as the title. The title may wrap. The logo does not sit on its own line above the title.
- Do not change the page’s max width, font, table, or form spacing except for the new header row.

## Out of scope

- Do not change `app.py`, `tree_rules.py`, API responses, or database code.
- Do not add a wordmark, tagline, animation, or extra page.
- Do not add an npm package.
- Do not redesign colors, type, or the table.

## Done when

- The local Vite page (`cd frontend && npm run dev`) shows the logo beside “Company Health Tracker”.
- The browser tab uses the same mark.
- The table still loads, and **Run model** still posts a company number and shows the decision text.
- A narrow window keeps the logo and title on one row.
