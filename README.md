# Qualitative Query

**Ask your vault a question. Connect the passages that answer it.**

Qualitative Query finds answers in your existing notes. It shows original passages, without generating an answer.

1. **Ask.** Save a question. Local search finds possible matches. You see what would go to Jev, and decide if it goes.
2. **Read.** Open each source or show nearby text. Local matches update as your notes change.
3. **Choose.** Remove a passage that does not belong. Move the others into the order you want.
4. **Connect.** Select **Save passages** to create a note with source-linked passages. Backlinks connect the source notes to your selection.

## See it work

Ask a question, read matching passages, then save a note that connects their sources.
These screenshots show an earlier version. “Build a query” is now “Ask your vault”; “Bake note” is now “Save passages”.

![Ask a question and choose what to look for.](docs/img/query-builder.png)

![Read original passages matching “What is artistry?”.](docs/img/passages.png)

![Saved passages and their source connections in Obsidian’s local graph.](docs/img/connections.png)

## Start with a question

1. Enable the plugin, then open its settings.
2. To find related wording, select **Download search model**. This downloads about 31 MB once.
3. To check which passages answer your question, add a **Jev API key** from TypeSafe.
4. Run **Qualitative Query: Ask your vault** from the command palette or search icon in the ribbon.
5. Enter a question, choose a preset, and select **Save question and search**.

For example: **What is artistry?** with **Relevant passages**, or **How does solitude differ from loneliness?** with **Distinctions**.

Without a key, results are labelled **Local match**. Without the embedding download, keyword retrieval still works.

The builder saves a Markdown note in `Queries`. You can also write a query directly:

````markdown
```qualitative-query
question: How does solitude differ from loneliness?
mode: generic
instructions: Select passages that explain the distinction.
true: It contrasts solitude with loneliness or demonstrates the difference.
false: It only mentions either topic.
limit: 6
threshold: 0.5
adjacent: 0
```
````

## Try the words first

You seldom know the right words at the first try. Run **Qualitative Query: Try a question** and type: the passages come while you type, in a tab of their own.

- Press **Enter** to keep a wording and try the next. The tab shows how many passages each wording finds, marks those that only this one finds, and lists those that it does not find.
- No note is made or changed until you select **Save question**, and nothing goes to Jev unless you press **Check**.
- A saved question has a button **Try other words**. It opens the same tab with that question, and does not change its note.

See [the guide](docs/guide.md#try-a-question-before-you-save-it).

## Put two questions side by side

Two questions about the same notes share some passages and part at others. Select **Put beside another question** below a question, and choose the second one.

- The tab lists what both show, what only the first shows, and what only the second shows. If a passage is missing in one question, a line says why.
- You can take a passage out of one of the questions, and save the passages that both show as one note.
- Nothing goes to Jev. The scores of two questions are not the same measure, so the tab shows places, not scores.

See [the guide](docs/guide.md#put-two-questions-side-by-side).

## Decide what Jev may read

With a Jev key, a question shows local matches first. Above them it says what one check would send: how many passages, from how many notes, and how many characters, with the question, its rules and the context notes.

- **Check … passages** sends that, once. Lower the number first to send less.
- To send nothing, leave it. The local matches are ready to use.

Nothing else sends text: not opening a question, not an edit, not a restart. New passages go below the judged ones, marked “not judged”. A passage that you edit keeps its place and its score, marked “changed since Jev read it”. Select **Check more** and press **Check** to have them judged.

While Jev is checking, **Stop** ends the check. Requests already on their way to Jev, 6 at most, cannot be called back.

## See what is new since you read

Press **Mark as read** above the passages when you have read them. When you open the question again, it says what came, changed or went since then, and labels the passages that you did not read.

Only this press makes a mark. To open a question marks nothing. The marks stay on this device, so your phone has its own. They hold numbers, not your words. See [the guide](docs/guide.md#see-what-is-new-since-you-read).

## Ask within a folder, a tag or a period

Add one or more of these lines to the block of a question, or use the same fields in the dialog:

```text
folder: Projects/Harbour
tag: #budget
period: 2025-03 to 2025-05
```

The question says how many notes and passages remain, and offers only these to Jev. **Search the whole vault** widens it with one press, and changes nothing in your note.
A period uses a date in the properties or in the name of a note, never the time of the file. A property `date` decides, also when it cannot be read. The question lists the notes without a date, and those whose date it cannot read. See [the guide](docs/guide.md#ask-within-a-folder-a-tag-or-a-period).

## Keep a note private

Write `#private` in a note, and that note never goes to Jev. Local search still finds it, marked **Private · local match**.
The word `private` in the properties does the same, and so does a folder with “private” in its name. A Dataview field in the text, such as `private:: true`, does not.
Below each result, **Keep note private** writes the tag for you.

As a help, passages of other notes are held back when they link to a private note, or repeat 8 of its words in a row. Shorter copies and other words are not recognized. See [the guide](docs/guide.md#keep-a-note-private).

## Connect the passages

**Remove** takes a passage out of the selection. The arrows move a passage up or down.
A removed passage goes to the **Removed** list, where **Put back** returns it. The question remembers both choices.

Select **Save passages** to save what is shown, in the order shown. The plugin creates a new note in `Baked queries`.

Saving passages adds missing block IDs to source notes and waits for Obsidian to index them.
It preserves existing IDs and never overwrites an earlier selection.
Open a source note's Backlinks pane to return to the saved selection.

Later, open the saved note and run **See what would change in this saved selection**. You see which passages come, go, moved or were reworded. Select the changes that you want, then **Write**. Your own words in the note stay. See [the guide](docs/guide.md#refresh-a-saved-selection).

The score is a selection aid, not proof of relevance. Read the passages before you save them, and remove the ones that do not help.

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

Jev scoring requires a [TypeSafe account and API key](https://console.typesafe.ai/login). API use may incur charges under your plan.
When you press **Check … passages** in a question, and at no other time, the plugin sends the question and its rules, candidate passages with headings, and explicitly selected context notes to `api.typesafe.ai`. Notes that you marked as private are in no request.
One press sends each passage once. If Jev is busy, a request goes again, at most 2 more times. When a connection drops, the network can repeat a request by itself; the plugin cannot see that or count it.
See [TypeSafe's privacy policy](https://typesafe.ai/legal/privacy-policy) for service-side data handling.

Embeddings run locally. The explicit model download contacts Hugging Face and sends no vault text or Jev key.
The worker code ships inside the plugin; no executable code is downloaded.
To search across your vault, the plugin lists its files and reads Markdown notes outside your excluded folders. With a Jev key it also reads the notes in excluded folders, only to find which are private, and what other notes repeat of them. It does not search or send those.
The plugin adds no telemetry. Its runtime reads vault files. It stores scores in Obsidian's local IndexedDB storage on this device. That storage holds hashes, numbers, and the name and address of the model, not your text. What you mark as read is stored there too, as numbers and dates. **Forget all** in the settings deletes the marks.

## Installation and compatibility

Requires **Obsidian 1.11.4 or newer**. It is listed in Obsidian's community plugin directory.

In Obsidian, open **Settings → Community plugins → Browse**, search for **Qualitative Query**, then install and enable it.
For manual installation, download `main.js`, `manifest.json`, and `styles.css` from a [release](https://github.com/micahchoo/qualitative-query/releases).
Place them in `<vault-config>/plugins/qualitative-query/`, then reload Obsidian and enable the plugin.
The configuration folder is usually `.obsidian`. For offline setup, a local `npm run release:package` build includes the embedding model in its ZIP. Published releases contain the three plugin install files.

Desktop testing covers the main question and passage-saving flows. Reading, removing, and moving passages, and deciding what to send, are tested in phone emulation. They are not tested on a phone.

## More

- [User guide](docs/guide.md): explicit context, ordering, cache behavior, and troubleshooting.
- [Review pipeline](docs/PIPELINE.md): assess selections and check their source connections.
- [Passages per request](docs/BATCHING.md): how batching works, what it saves, and how to measure it.
- [Testing status](docs/TESTING.md): completed checks and remaining manual checks.
- [Deployment](docs/DEPLOY.md): build, release, and community-directory submission.

## Development and licence

```sh
npm ci
npm run download:embeddings
npm run release:verify
```

Node.js 22 and Python 3 are required for release packaging. Tests use mocked Jev transport; no API key is required.

Code is [MIT](LICENSE). Model and tokenizer notices are in [NOTICE](NOTICE).
Your vault content retains its own rights and is not included in plugin releases.
