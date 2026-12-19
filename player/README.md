# Player template

Version 1, built December 2026. One template serves every course: it loads a module's `content.json` and renders it as a guided, narrated, interactive lesson. Content changes never require changing the template.

Files: `index.html`, `player.css`, `player.js`, `markdown.js` (shared text formatting), and the speaker view: `speaker.html`, `speaker.css`, `speaker.js`. Plain HTML, CSS and JavaScript, with one optional CDN dependency for diagrams and no build step.

## Opening a module

```
player/index.html?m=<course>/<module>
```

| Where | Example link |
|---|---|
| Public site (give this to students in Canvas) | `https://professorstarr.github.io/uc-course-modules/player/?m=demo/M00-player-tour` |
| Jump to a section | add `#<section-id>`, for example `...?m=demo/M00-player-tour#choosing` |
| Local preview in VS Code | right-click `player/index.html` > **Show Preview** (Live Preview extension), then add `?m=demo/M00-player-tour` to the address |

The player looks for content in the published layout first (`/<course>/<module>/content.json`), then the repo layout (`courses/<course>/modules/<module>/content.json`), so the same link pattern works on the public site and in local preview. Local preview needs a server (Live Preview); opening the HTML file straight from disk won't load content.

## What the student sees

- **Overview** (objectives with Bloom's level), each **section**, then **Wrap-up** (takeaways, instructor presence, discussion prompt)
- Section list, Previous/Next, progress ("Part 2 of 5"), and deep links
- **Narration** for each section: plays the section's MP3 if one is listed, otherwise the browser reads the narration aloud, picking the most natural voice on the device. Speed and voice choices are remembered. The transcript is collapsed by default (redundancy principle) and opens with one click.
- **Activities** and **practice questions** with immediate feedback, announced to screen readers
- **Presenter mode** (top bar): hides narration and enlarges type for the projector. Your script is never shown here; it's in the separate speaker view. Left/Right and Page Up/Down step through diagrams before changing sections in presenter mode. Form fields and the focused scrolling diagram keep their native keys.
- **Diagrams**: drawn from Mermaid text (flowcharts, ER diagrams and more). With `steps`, the learner selects stages manually (each highlight list replaces the last), with the step's explanation underneath; in presenter mode the arrow keys step through it before moving to the next section. Verify the generated description for simple flows and ER diagrams. Supply a complete description for other syntax. Guidance on when and how: `standards/visuals.md`.
- **Print**: every section in order, with collapsed panels opened, no controls. Works as a handout or Save as PDF.

## Speaker view (instructor only, private)

Your script never goes on the public site. It lives in the private repo at `courses/<course>/instructor/<module>/script.json`, and the publish workflow refuses to publish any `script.json`, anything under `instructor/`, or any `presenterNotes` in a public `content.json`.

**Presenting from your laptop:**

1. Open the repo in VS Code, pull, and start Live Preview on `player/index.html`. Open it in your **external browser** (Edge or Chrome), not the preview pane, and add `?m=<course>/<module>` to the address.
2. A **Speaker view** button appears in the top bar. It only appears when the page runs from your own computer and a `script.json` exists for the module. Click it to open the speaker window.
3. Drag the main window to the projector and press F11 for full screen; turn on **Presenter mode**. Keep the speaker window on your laptop screen.
4. Advance from either window, with the buttons, the arrow keys or a clicker (Page Up/Page Down). Both windows stay in step, including diagram steps.

The speaker window shows your script for the current part, your cues, the current diagram step, what's next, the planned minutes, and a timer. **Print script** prints the whole script in order as a handout for you (paper, tablet or PDF).

If you open `speaker.html` without the presentation window, it works as a script browser on its own.

### script.json format

```json
{
  "schemaVersion": 1,
  "module": "M01-short-name",
  "sections": {
    "overview": { "minutes": 3, "script": "Markdown: what you'll say", "cues": ["Short prompts", "Board work, questions to ask"] },
    "<section id>": { "minutes": 6, "script": "...", "cues": ["..."] },
    "wrap-up": { "minutes": 3, "script": "...", "cues": ["..."] }
  }
}
```

Keys are `overview`, each section's `id` from `content.json`, and `wrap-up`. `minutes` and `cues` are optional. Reference example: `courses/demo/instructor/M00-player-tour/script.json`.

## content.json format

```json
{
  "schemaVersion": 1,
  "banner": "Optional notice shown at the top",
  "course": { "code": "IS7011", "title": "IT Management", "accent": "#B5001B", "copyright": "Optional; replaces the default notice" },
  "module": {
    "id": "M01-short-name",
    "title": "Module title",
    "estimatedMinutes": 130,
    "overview": "Markdown",
    "objectives": [ { "text": "Measurable objective", "bloom": "Apply" } ]
  },
  "sections": [
    {
      "id": "short-id",
      "title": "Section title",
      "concept": "Markdown",
      "images": [ { "src": "media/M01-sec1-diagram.png", "alt": "Required", "caption": "Optional", "longDescription": "Markdown text equivalent for diagrams such as ERDs" } ],
      "diagram": { "title": "Caption", "source": "Mermaid text (flowchart or erDiagram)", "description": "Optional; generated automatically if left out", "steps": [ { "text": "What this step shows", "highlight": ["NodeId"] } ] },
      "example": { "title": "Optional", "body": "Markdown" },
      "interaction": { "type": "choice | reveal | order | classify", "...": "see below" },
      "check": [ { "question": "...", "options": ["...", "..."], "answer": 1, "rationale": "Why the answer is right" } ],
      "narration": "Plain spoken English, at most 6 minutes (about 900 words). Blank lines separate paragraphs.",
      "activityMinutes": 5,
      "audio": "media/M01-sec1.mp3"
    }
  ],
  "summary": { "takeaways": ["..."], "next": "Markdown" },
  "presence": { "overview": "Markdown, e.g. where the weekly video is", "discussion": "Markdown prompt" }
}
```

- Every page shows a copyright notice in the footer, including in print: "© <year> Brett J. Starr. All rights reserved. Provided for students enrolled in <course code>." Set `course.copyright` to replace it.
- `audio` is optional. Leave it out to use the browser voice.
- `activityMinutes` (per section) and `estimatedMinutes` (whole module) are for the time budget in standards/module-pattern.md; check them with `tools/module-time.py`.
- `accent` is ignored if white text on it would fall below 4.5:1 contrast.
- Markdown supported: paragraphs, `###` headings, `-` and `1.` lists, `**bold**`, `*italic*`, `` `code` ``, `[links](https://...)`, pipe tables (header row, then a `|---|` separator row; rendered with column headers and a focusable scroll wrapper), and fenced code blocks (a line of three backticks, the code, a closing line of three backticks), which keep line breaks and spacing, for SQL and its output. Inline `` `code` `` must stay on one line; content-lint fails a backtick span with a line break.
- Practice checks are published, answers included, because they're ungraded. **Graded items never go in content.json**; they live in `instructor/`.

### Interaction types

| Type | Fields | What the student does |
|---|---|---|
| `choice` | `prompt`, `options: [{ text, correct, feedback }]`, `rationale` | Picks one answer (or several, if more than one is correct) and gets per-option feedback |
| `reveal` | `prompt`, `items: [{ label, content }]` | Predicts, then opens each answer |
| `order` | `prompt`, `items` (in the correct order), `rationale` | Reorders a shuffled list with Up/Down buttons, then checks |
| `classify` | `prompt`, `categories`, `items: [{ text, category }]`, `rationale` | Assigns each item to a category from a dropdown |

All four work by keyboard alone; there's no drag-and-drop to replace.

## Constraints

- Must pass `standards/accessibility-checklist.md`. Version 1 passed automated WCAG 2.1 A/AA checks (axe-core) on every section of the demo module, plus keyboard, mobile (375 px, no sideways scrolling) and print tests. A manual screen reader check (NVDA or VoiceOver) is still to do.
- Works embedded in a Canvas iframe and opened in a new tab.
- One external dependency: Mermaid 11.17.2 from the jsDelivr CDN, pinned with an integrity hash and loaded only for modules that have diagrams. If loading or rendering fails, the description opens and the text steps remain usable. The player uses strict mode and expects reviewed course content. Recheck SVG IDs, labels and highlighting before upgrading Mermaid.
- The speaker view loads private files only when the page runs on `localhost` (your own computer); on the public site it never tries.
- No tracking and no student data. The only thing stored is the student's own narration speed, voice and presenter-mode preference, in their browser.

## Decisions

- Audio v1: free. Browser voice by default; per-section MP3s (free open-source TTS or Brett's own recordings) can be added later without changing the template.
- Hosting: build in this private repo; a GitHub Action publishes `player/` and `courses/*/modules/` to the public repo `uc-course-modules` (see `standards/naming-and-structure.md`).

## Not in version 1 (candidates for later)

- Dark mode
- Matching (pairs) interaction
- Highlighting the sentence being read aloud
- A course landing page listing all modules
- Syncing diagram steps with narration automatically
