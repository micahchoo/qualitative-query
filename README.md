# Qualitative Query

**Ask your vault a question. Connect the passages that answer it.**

Qualitative Query finds answers in your existing notes. It shows original passages, without generating an answer.

1. **Ask.** Save a question. Local search finds possible matches. You see what would go to Jev, and decide if it goes.
2. **Read.** Open each source or show nearby text. Local matches update as your notes change.
3. **Choose.** Remove a passage that does not belong. Move the others into the order you want.
4. **Connect.** Select **Save passages** to create a note with source-linked passages. Backlinks connect the source notes to your selection.

## See it work

Ask a question, read matching passages, then save a note that connects their sources. These screenshots show an earlier version. “Build a query” is now “Ask your vault”; “Bake note” is now “Save passages”.

![Ask a question and choose what to look for.](https://raw.githubusercontent.com/micahchoo/qualitative-query/0.11.0/docs/img/query-builder.png)

![Read original passages matching “What is artistry?”.](https://raw.githubusercontent.com/micahchoo/qualitative-query/0.11.0/docs/img/passages.png)

![Saved passages and their source connections in Obsidian’s local graph.](https://raw.githubusercontent.com/micahchoo/qualitative-query/0.11.0/docs/img/connections.png)

## Start with a question

1. Enable the plugin, then open its settings.
2. To find related wording, select **Download search model**. This downloads about 31 MB once.
3. To check which passages answer your question, add a **Jev API key** from TypeSafe.
4. Run **Qualitative Query: Ask your vault** from the command palette or search icon in the ribbon.
5. Enter a question, choose a preset, and select **Save question and search**.

For example: **What is artistry?** with **Relevant passages**, or **How does solitude differ from loneliness?** with **Distinctions**.

Without a key, results are labelled **Local match**. Without the search model, keyword search still works. The question is a Markdown note in `Queries`. You can also [write one by hand](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#edit-the-markdown).

## Try the words first

Run **Qualitative Query: Try a question** and type. The passages come while you type, in a tab of their own.

- Press **Enter** to keep a wording and try the next. The tab marks the passages that only one wording finds.
- No note is made or changed until you select **Save question**, and nothing goes to Jev unless you press **Check**.
- **Try other words** below a saved question opens the same tab with that question.

See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#try-a-question-before-you-save-it).

## Find what argues against your answer

The passages that you collect often agree with what you think already. Select **Find what argues against your answer** below a question, and write in one sentence the answer that you expect. You can also select a sentence in a note and run **Find what argues against a sentence**.

- The tab shows the passages that are near your sentence, and says why each was found. Local search cannot tell an objection from a passage that agrees with you, so nothing is called an objection yet.
- Read them, and select **It argues against** or **It does not**. With a Jev key, you can press **Check**, and then Jev gives each passage a score for this.
- Each label says who said it: you or Jev. The tab also says how many passages nobody looked at. It never says that nothing argues against you.

See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#find-what-argues-against-your-answer).

## Put two questions side by side

Select **Put beside another question** below a question, and choose the second one. The tab lists what both show, what only one shows, and why a passage is missing in the other. You can save the passages that both show as one note. Nothing goes to Jev. See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#put-two-questions-side-by-side).

## See what your questions leave out

You have twenty interviews and some questions about them. Run **See what your questions leave out**, or select it in the menu of a note or a folder. A tab lists the passages that no question shows now, and that you did not include, take out, save or mark as read. **Ask about it** starts a new question from such a passage. To look writes nothing in a note, and nothing goes to Jev. See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#see-what-your-questions-leave-out).

## Decide what Jev may read

With a Jev key, a question shows local matches first. Above them it says what one check would send: how many passages, from how many notes, and how many characters, with the question, its rules and the context notes.

- **Check … passages** sends that, once. Lower the number first to send less.
- To send nothing, leave it. The local matches are ready to use.

Nothing else sends text: not opening a question, not an edit, not a restart. New passages go below the judged ones, marked “not judged”. A passage that you edit keeps its place and its score, marked “changed since Jev read it”. Select **Check more** and press **Check** to have them judged.

While Jev is checking, **Stop** ends the check. Requests already on their way to Jev, 6 at most, cannot be called back.

## See what is new since you read

Press **Mark as read** above the passages when you have read them. Later, the question says what came, changed or went since then. The marks stay on this device, as numbers. See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#see-what-is-new-since-you-read).

## Ask within a folder, a tag or a period

Add one or more of these lines to the block of a question, or use the same fields in the dialog:

```text
folder: Projects/Harbour
tag: #budget
period: 2025-03 to 2025-05
```

The question says how many notes and passages remain, and offers only these to Jev. **Search the whole vault** widens it with one press, and changes nothing in your note. A period uses a date in the properties or in the name of a note, never the time of the file. See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#ask-within-a-folder-a-tag-or-a-period).

## Keep a note private

Write `#private` in a note, and that note never goes to Jev. Local search still finds it, marked **Private · local match**. The word `private` in the properties does the same, and so does a folder with “private” in its name. A Dataview field in the text, such as `private:: true`, does not. Below each result, **Keep note private** writes the tag for you.

As a help, passages of other notes are held back when they link to a private note, or repeat 8 of its words in a row. Shorter copies and other words are not recognized. See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#keep-a-note-private).

## Connect the passages

**Remove** takes a passage out of the selection, and the arrows move it. The question remembers both. **Put back** returns a removed passage.

Select **Save passages** to save what is shown, in the order shown, as a new note in `Baked queries`. This adds missing block IDs to the source notes. Open the Backlinks pane of a source note to return to the saved selection.

Later, open the saved note and run **See what would change in this saved selection**. Select the changes that you want, then **Write**. Your own words in the note stay. See [the guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md#refresh-a-saved-selection).

The score is a selection aid, not proof. Read the passages before you save them.

## Settings

| Setting | Purpose |
| --- | --- |
| Jev API key | Lets Jev check passages. Stored in Obsidian secret storage. |
| Search by meaning | Finds related wording with an optional local model. |
| Questions folder | Holds saved questions; default `Queries`. |
| Passages to check | Maximum shortlisted passages before overlap removal. Default: 1,000. |
| Passages per request | How many passages travel to Jev together. Default: 10. Set 1 to check each on its own. |
| Passages to show | Maximum results. The question builder uses six. |
| Minimum Jev score | Cutoff for matching passages. The question builder uses 0.5. |
| Answers that you marked as read | Shows how much this device remembers. **Forget all** deletes it. |
| Skip folders | Comma-separated folders to leave out of retrieval, for every question. To keep a note from Jev and still find it, use `#private`. |

Saved questions, saved selections, and the vault configuration folder are excluded automatically.

## Privacy, accounts, and costs

Jev scoring requires a [TypeSafe account and API key](https://console.typesafe.ai/login). API use may incur charges under your plan. When you press **Check … passages** in a question, and at no other time, the plugin sends the question and its rules, candidate passages with headings, and explicitly selected context notes to `api.typesafe.ai`. Notes that you marked as private are in no request. One press sends each passage once. If Jev is busy, a request goes again, at most 2 more times. When a connection drops, the network can repeat a request by itself; the plugin cannot see that or count it. See [TypeSafe's privacy policy](https://typesafe.ai/legal/privacy-policy) for service-side data handling.

Embeddings run locally. The explicit model download contacts Hugging Face and sends no vault text or Jev key. The worker code ships inside the plugin; no executable code is downloaded. To search across your vault, the plugin lists its files and reads Markdown notes outside your excluded folders. With a Jev key it also reads the notes in excluded folders, only to find which are private, and what other notes repeat of them. It does not search or send those. The plugin adds no telemetry. Its runtime reads vault files. It stores scores in Obsidian's local IndexedDB storage on this device. That storage holds hashes, numbers, and the name and address of the model, not your text. What you mark as read is stored there too, as numbers and dates. **Forget all** in the settings deletes the marks.

## Installation and compatibility

Requires **Obsidian 1.11.4 or newer**. It is listed in Obsidian's community plugin directory.

In Obsidian, open **Settings → Community plugins → Browse**, search for **Qualitative Query**, then install and enable it. For manual installation, download `main.js`, `manifest.json`, and `styles.css` from a [release](https://github.com/micahchoo/qualitative-query/releases). Place them in `<vault-config>/plugins/qualitative-query/`, then reload Obsidian and enable the plugin. The configuration folder is usually `.obsidian`. For offline setup, a local `npm run release:package` build includes the embedding model in its ZIP. Published releases contain the three plugin install files.

Desktop testing covers the main question and passage-saving flows. Reading, removing, and moving passages, and deciding what to send, are tested in phone emulation. They are not tested on a phone.

## More

[User guide](https://github.com/micahchoo/qualitative-query/blob/main/docs/guide.md) · [Release notes](https://github.com/micahchoo/qualitative-query/blob/main/docs/RELEASE-NOTES.md) · [Testing status](https://github.com/micahchoo/qualitative-query/blob/main/docs/TESTING.md) · [Review pipeline](https://github.com/micahchoo/qualitative-query/blob/main/docs/PIPELINE.md) · [Passages per request](https://github.com/micahchoo/qualitative-query/blob/main/docs/BATCHING.md) · [Deployment](https://github.com/micahchoo/qualitative-query/blob/main/docs/DEPLOY.md)

## Development and licence

```sh
npm ci
npm run download:embeddings
npm run release:verify
```

Node.js 22 and Python 3 are required for release packaging. Tests use mocked Jev transport; no API key is required.

Code is [MIT](LICENSE). Model and tokenizer notices are in [NOTICE](NOTICE). Your vault content retains its own rights and is not included in plugin releases.
