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
The new note opens in Reading view and shows local matches.
With a Jev key, it also shows how much text would go to Jev. Nothing is sent until you decide.
Saving a second query with the same title creates a separate note.

Builder defaults are six results, threshold 0.5, no context notes, and no adjacent expansion.
The retrieval window comes from plugin settings, initially 1,000 candidates.

## Decide what to send

A question with passages that Jev has not judged shows an offer above its local matches:

- how many passages would go, from how many notes, and how many characters of your text;
- the size of all requests together, with the question, its rules, and context notes. Context notes go with every request.

Lower the number if you want to send less, then select **Check … passages**. To send nothing, leave the offer: the local matches stay usable.

One press makes one check. It sends the passages in the offer as they were on the screen, with that question, context, rules and model. The plugin keeps no permission for later.

| What happens | Result |
| --- | --- |
| You lower the number | The best local matches go first. Local rank does not predict the Jev score well, so a low number can miss good passages. |
| Notes change, you open the question again, or Obsidian restarts | Nothing is sent. New passages follow the judged ones as local matches, marked **not judged**. Select **Check more** to see what a check of them would send. |
| You edit a passage after Jev read it | It keeps its score and its place, marked **changed since Jev read it**, and **Save passages** includes it. The offer includes it too. After a check it has a new score. |
| You replace a passage with other words, or edit it while Obsidian is closed | The plugin cannot know that it is the same passage. It is a new one, marked **not judged**. |
| A passage changes during a check, before its request is made | It is not sent, also when Obsidian has not saved your edit yet. The question says how many passages changed, and offers them again in their new form. |
| The question, a context note, the model, the key or **Passages per request** changes during a check | The check ends. Nothing more is sent, and the question says why. |
| You close the last view of the question during a check | The check ends before its next request. |
| The question is open in two places | Both show the same check. A second press while it runs does nothing. |
| A passage already has a score | It is not offered. |
| Saved scores cannot be read | The offer says so, because Jev may have judged some of its passages before. |
| Your device is offline | Nothing is sent. |
| Jev refuses a request because it is busy (429 or 529) | The request goes again after one or two seconds, at most 2 more times, and only within 60 seconds. Then the check ends. |
| Jev refuses a request with another error | The check ends and the plugin repeats nothing. The question names the passages of that request. The next check sends them last, each in a request of its own. A passage that Jev always refuses is then the only one left. To leave it out, lower the number by one. |
| A connection fails | The check ends and the plugin repeats nothing. The passages of that request may have arrived. They are “not judged”, and the offer includes them again. |
| A connection drops during a request | The network can repeat the request by itself, so Jev can receive it more than once. |
| Jev gives no answer in 60 seconds | The check ends. The passages of that request are not offered while an answer can still come. An answer that comes later is used. |
| You select **Stop** | The check ends. Requests already on their way to Jev, 6 at most, cannot be called back. The question says how many passages that is, and shows their answers when they come. |
| You press **Check** just after the button moved or the offer changed | The press does not count, and a line says so. Look again, then press again. If the button does not stop moving, the third press counts, and so does **Enter**. |
| You save passages | The block IDs added to your notes do not make Jev read those passages again. |

The offer counts passages and characters, not money. TypeSafe charges for input tokens, and only Jev can count them; after a check, the result counts show how many it read. See [TypeSafe's prices](https://docs.typesafe.ai/pricing).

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

The counts show how many passages have a score, are not judged, or are too long for Jev, and what the last check sent.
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

Up to 6 requests are on their way to Jev at one time. When Jev is busy, the check goes on with fewer.
Results can change while a check runs. You can read, remove, move and save passages meanwhile.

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
| You edit a passage in your order | It keeps its place. If you edited several placed passages of one note and then restart Obsidian, they can lose it. |
| You rename a note, or move a passage to another note | A removal or a place follows the text, if exactly one shown passage has that text. |
| A removed passage stops matching | It stays in the **Removed** list, and stays removed if it matches again. |
| A note contains the same passage twice | Only the copy you removed is removed. If the number of copies changes, all are shown again. |
| You remove a passage that covers a shorter one | The shorter passage is shown in its place. Remove it too if you do not want it. |
| **Show nearby text** includes a removed passage | You can still read it there. It is not saved. |

Passages dropped as overlaps before scoring are not brought back by a removal.

## Connect the passages

Select **Save passages**. The saved note holds the passages shown, in the order shown. A passage hidden because a wider one covers it is not saved. If Jev had not judged every match, the note says how many, and marks each passage that is only a local match.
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

Local matches in open questions refresh after source edits. A closed question searches when you open it. Neither sends text to Jev.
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
| The question says a note could not be read | Its passages are not in the answer. Check the file's permissions, or wait for sync. Then select **Read again**. |
| Passages were not judged | They are new, or a check did not reach them. Select **Check more**, then **Check**. |
| “Jev has not answered 6 earlier requests” | No more than six can be on their way. Wait until one is answered or fails, or quit Obsidian and open it again. **Reload app** and turning the plugin off do not end them. |
| No passages qualify | Read the criteria and threshold; this does not prove the vault lacks useful material. |
| Scoring is slow | Start with one open query; passages without a score need API calls. Cached scores reuse earlier work. |
| Source changed while saving passages | Refresh the query, then save again. |
| Obsidian is still indexing IDs | Select Retry save. No selection note is created until its source links resolve. |
| Missing block in an saved selection | Check whether the source or ID was removed. Reopen after indexing completes. |
| Unexpected source attribution | Read the surrounding source; the note title does not identify every passage's speaker. |

## Data and costs

With a Jev key, each press of **Check** makes requests to `https://api.typesafe.ai/v1/systemone`. Nothing else does.
The request includes the question, passage with headings, rubric, and explicit context.
TypeSafe account terms and API charges apply.
See [TypeSafe's privacy policy](https://typesafe.ai/legal/privacy-policy).

The optional embedding download requests a pinned model revision from Hugging Face.
Each downloaded data file must match its expected size and SHA-256 hash.
No executable code is downloaded. The worker ships in `main.js`.
The runtime uses vault APIs and local application storage; it does not read arbitrary files outside the vault.
