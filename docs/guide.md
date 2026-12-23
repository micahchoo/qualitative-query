# User guide

**Ask your vault a question. Connect the passages that answer it.**

Local search finds possible matches. Jev checks which passages answer your question.
Save the passages in a note to connect their sources through embeds and backlinks.
The plugin shows original text. It does not generate a written answer.

## Ask your vault

Run **Qualitative Query: Ask your vault** from the command palette or ribbon.
Enter a question, then choose a selection preset.
Each preset supplies fixed instructions and inclusion/exclusion criteria.
The builder does not ask a model to write the rubric.

Under **Refine matches**, you can replace either criterion.
For example, ask for experiences that changed a practice and exclude advice without a described experience.

Select **Save question and search**.
The new note opens in Reading view and starts retrieval.
With Jev configured, uncached passages are sent for scoring.
Saving a second query with the same title creates a separate note.

Builder defaults are six results, threshold 0.5, no context notes, and no adjacent expansion.
The retrieval window comes from plugin settings, initially 1,000 candidates.

## Edit the Markdown

A saved query contains a `qualitative-query` code block.
You can edit the fields directly or put a query block in another note.
Plain query blocks preserve multiline questions. Structured blocks require a supported field on every nonblank line; malformed fields produce an error.
For an automatic query in the query folder, the filename supplies the question when no explicit question exists.

| Field | Meaning |
| --- | --- |
| `question` | The question to answer with source passages |
| `mode: generic` | Score relevance against the supplied or default rubric |
| `mode: default` | Score definitions, conditions, and distinctions |
| `instructions` | The judgement to make about each passage |
| `true` | What qualifies |
| `false` | What does not qualify |
| `limit` | Number of results to display |
| `threshold` | Minimum Jev score from zero to one |
| `adjacent` | Number of neighbouring structural units to include, from zero to five |
| `context` | Explicit note, heading, or block links |

With no explicit mode or authored rubric, questions such as “What defines conflict?” use definition ordering.
Builder presets explicitly use generic mode, including the Definitions preset.
Generic mode sorts by score. Default mode sorts definitions, conditions, then distinctions, with scores inside each group.

## Give context explicitly

```text
context: "[[Projects/Workshop#Goals]] [[Notes/Example#^example-id]]"
```

Context changes how Jev interprets the question. It does not restrict retrieval to that note.
The plugin does not follow outgoing links from context notes.
Only add context you intend to send to Jev. A note link includes the whole note.
A heading link includes that section and its subsections; a block link includes that block.
Heading names must match exactly. Results show the context size.
Context over 48,000 characters is rejected; choose smaller sections or blocks.

## Understand retrieval and scoring

The local index preserves paragraphs, list structure, quotations, callouts, tables, and code fences.
POTION-8M provides static token embeddings in a background worker.
Keyword ranking and embedding ranking combine into a candidate window.
Exact duplicate text is deprioritized. Overlapping blocks are removed before scoring.

The default window contains at most 1,000 blocks before overlap removal.
This is not exhaustive classification of every vault block.
Useful passages outside the window cannot be selected by Jev.
Passing the threshold does not guarantee display: the result limit still applies.
The result header shows the shortlist size, searchable block count, and removed overlaps.
A warning appears when more matches were available beyond the window.

Scoring counts distinguish cached scores, shared work, new requests, retries, and skipped passages.
Expand **passages below minimum score** to inspect rejected passages, highest scores first, 25 at a time.
Select **Include passage** to add a rejected passage to your selection. It keeps its score and gains a **Manually included** label.
Manual additions sit outside the automatic result limit and are included by **Save passages**.
**Undo inclusion** removes the override; a passage that qualifies automatically can still appear.

Choices persist in a hidden comment in the query note and sync with that note.
They belong to the question, rubric, and explicit context links; changing these starts a separate selection.
Threshold and result-limit changes retain your choices. Identical queries in the same note share choices.
A passage can stay included even when it falls outside the retrieval window; its last recorded score is retained.
Changed, missing, renamed, or ambiguous sources are flagged for review, with **Remove inclusion** available.
If two passages overlap, remove one of them before you save.

Local matches do not use the Jev threshold.

Up to 16 requests run concurrently per plugin instance.
Throttling reduces concurrency; successful requests gradually restore it.
Partial results can change while scoring continues. Save passages becomes available after the run completes.

**Show nearby text** adds nearby units in source order, within the current section.
Expansion uses source structure and does not make another model call.
Source links open the original note at the passage.

## Remove and reorder passages

Select **Remove** to take a passage out of the selection. A line in its place names it and has **Put back**.
The **Removed** list below the passages keeps every removed passage, also with **Put back**. Removing a passage leaves fewer passages: the next match does not move up.

Select the arrows to move a passage up or down. With a keyboard, Tab to an arrow and press Enter.
The passage stays in place on the screen where the page has room to scroll, so you can press the same arrow again.
At the top or bottom of a page it can move on the screen. A second press on the same spot moves the same passage, or does nothing.
A double-click on **Remove** takes one passage.
**Use automatic order** returns to the order by score.

You can do this with Jev scores and with local matches. Scores do not change.
Your choices are kept in a hidden comment in the query note, for the same question, rubric, and context.
You can continue while results update. The passages stay on the screen until the new results are complete.
If an update fails, they stay, marked **Not updated**, with the reason and **Try again**.

The plugin changes only its own comments in the note. If the note ends inside a code block that is not closed, it refuses the choice and writes nothing. Close the block, then choose again.

| What happens | Result |
| --- | --- |
| A new passage matches after you set an order | It goes last, with the label **New since you set the order**. It does not push out or hide a passage you placed. If its nearby text would repeat a placed passage, it starts with its own words only. |
| You edit a removed passage | The new text is shown again if it matches. The **Removed** list tells you that the removal no longer applies. |
| You edit a passage in your order | It keeps its place, if it is the only edited passage from that note. Otherwise it goes last. |
| You rename a note, or move a passage to another note | A removal or a place follows the text, if exactly one shown passage has that text. |
| A removed passage stops matching | It stays in the **Removed** list, and stays removed if it matches again. |
| A note contains the same passage twice | Only the copy you removed is removed. If the number of copies changes, all are shown again. |
| You remove a passage that covers a shorter one | The shorter passage is shown in its place. Remove it too if you do not want it. |
| **Show nearby text** includes a removed passage | You can still read it there. It is not saved. |

Passages dropped as overlaps before scoring are not brought back by a removal.

## Connect the passages

Select **Save passages** after scoring completes. The saved note holds the passages shown, in the order shown. A passage hidden because a wider one covers it is not saved.
The plugin writes a new note in `Baked queries` with the selected blocks in their current order.
The query remains live. The saved selection does not change with later query results.

Native embeds keep source text live and create backlinks to the selection note.
Saving passages reuses existing block IDs and adds missing IDs to source Markdown.
The plugin checks source ranges, then waits for Obsidian to index the exact IDs.
A countdown shows the remaining wait before timeout. **Retry save** waits again using the IDs already written. The view keeps updating while a save waits; a change to the vault during the save is applied when the save ends.
Overlap errors name the source file and conflicting line ranges.
The link back to the query uses its full path to avoid same-name ambiguity.

Expanded neighbours are not saved.
A nested list embed targets the source item, not the plugin's assembled ancestor display.
Headings and frontmatter cannot be saved as exact passage embeds.
The plugin rejects stale selections instead of editing a different passage.

Saving again creates a new note. It does not overwrite your earlier selection.
Changes to several source files cannot be atomic together.
If a later file changes while saving passages, already-added IDs remain and are safe to keep.

Read the passages before you save them.
Use the [review pipeline](PIPELINE.md) for an auditable manual review.

## Cache and refresh

Open query views refresh after source edits. Closed queries evaluate when opened.
Scores persist in a vault-specific IndexedDB database with a ceiling of one million entries.
The ceiling does not reserve disk space upfront.

The cache stores hashed keys and scores, not passage text.
Keys include the question, rubric, explicit context, passage with headings, and provider/model identity.
Matching content can reuse a score after a move or across duplicate locations.
Legacy location-based entries are promoted when encountered.

Cache data lives in local Obsidian application storage, not in vault sync.
The vault's `score-cache-id.json` identifies the database.
Embedding files can sync with the plugin folder; in-memory passage vectors rebuild after restart.

## Troubleshooting

| Symptom | Action |
| --- | --- |
| Results say Local match | Add a Jev API key to check which passages answer your question. |
| Embeddings unavailable | Try Restart local search to reload the existing model. Download search model if files are missing. Keyword retrieval remains available. |
| No passages qualify | Read the criteria and threshold; this does not prove the vault lacks useful material. |
| Scoring is slow | Start with one open query; new candidates need API calls. Cached scores reuse earlier work. |
| Source changed while saving passages | Refresh the query, then save again. |
| Obsidian is still indexing IDs | Select Retry save. No selection note is created until its source links resolve. |
| Missing block in an saved selection | Check whether the source or ID was removed. Reopen after indexing completes. |
| Unexpected source attribution | Read the surrounding source; the note title does not identify every passage's speaker. |

## Data and costs

A configured Jev key enables requests to `https://api.typesafe.ai/v1/systemone`.
The request includes the question, passage with headings, rubric, and explicit context.
TypeSafe account terms and API charges apply.
See [TypeSafe's privacy policy](https://typesafe.ai/legal/privacy-policy).

The optional embedding download requests a pinned model revision from Hugging Face.
Each downloaded data file must match its expected size and SHA-256 hash.
No executable code is downloaded. The worker ships in `main.js`.
The runtime uses vault APIs and local application storage; it does not read arbitrary files outside the vault.
