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

Builder defaults are six results (12 for **What argues against my sentence**, which only the tab **Try a question** has), threshold 0.5, no context notes, and no adjacent expansion.
The retrieval window comes from plugin settings, initially 1,000 candidates.

## Try a question before you save it

Run **Qualitative Query: Try a question**. A tab opens with a field for the question. Type, and the passages come below, shortly after your last letter. In the dialog **Ask your vault**, **Try it first** opens the same tab with what you typed there.

While a search runs, the older passages stay, pale, and a line says which words they answer. You can use the buttons again when the passages answer the words in the field.

**Compare wordings.** Press **Enter**, or select **Keep, and try other words**. The wording goes into a list, and you type the next one. A tab holds 10 wordings.

- Each line of the list says how many passages that wording shows, and how many of them are not in the answer below.
- **Only in this try** marks a passage that no other wording in the list shows.
- Below the passages, a line counts those that other wordings show and this one does not. Open it to read them and to see which words found them.
- Select a line to go back to that wording. **Take out** removes a line, and **Put back** returns it.

The comparison is about the passages that each wording shows, six at most unless the question has another limit. A passage that is “only in this try” can still be further down among the matches of another one. Two passages that share a line of a note count as the same.

**Rules and place** has the fields of the dialog: what to look for, when to include or exclude, folder, tag and period. Each wording has its own.

| What happens | Result |
| --- | --- |
| You type, keep a wording, remove a passage or move one | No note is made or changed. The tab remembers it. Obsidian keeps what an open tab holds in its own layout file, `workspace.json` in the settings folder of the vault. |
| You select **Keep note private** at a passage | The mark is written in that note, as in a saved question. |
| You select **Save question** | The plugin makes one note, with the words, rules, limits and place that stood in the tab when you pressed, and with the passages that you removed or moved for this wording. The other wordings are not in it. The tab stays open. |
| Notes change while the tab is open | The answer and the comparison follow. Behind another tab, they follow when you come back to it. Your words stay. |
| You change the question, its rules, a limit or its place in the note that you saved, or delete that note | The tab says **Not saved** again, because it looks in the note itself. The same is true when the note cannot be read. You can write other text in the note, and the tab still says **Saved**. |
| You remove or move a passage in the note that you saved | The tab still says **Saved**. The note is the newer one, and the tab keeps showing the passages as you left them in the tab. |
| You remove or move a passage in the tab after the save | The note does not have that. The tab says so, and the button is **Save as another note**. It makes a second note and does not change the first. |
| You close the tab with words that stand in no note, or with passages that you removed or moved after the save | A message quotes the words, and **Open again** brings the tab back. After that, an empty **Try a question** tab still offers them, until Obsidian closes or the plugin starts again. It keeps the last 10 closed tabs. |
| You close the dialog **Ask your vault** with words in it | The same. |
| Obsidian closes or starts again with the tab open | The tab comes back with its words. If Obsidian crashes, the letters of the last seconds can be missing. If the system ends Obsidian while it writes its layout file, Obsidian seldom loses that file, and then all open tabs are gone, with the words in this one. Save a question that you want to keep. |
| You press **Check** | As in a saved question: you see first how much would go, and one press sends it once. The offer is folded here, so open it first. The check stops when you type other words, unless the same question is also open in a note. |
| You throw the wording away after a check | Its scores stay on this device. They are numbers, without your words. If you try or save the same question later, they are there. |

Jev gets nothing of a tried question in these cases:

- Its words have the mark, for example `#private`, or the folder for new questions is private.
- You opened it with **Try other words** in a note that is private now. This stays so when you change the words, keep them, close the tab and open it again, or rename that note. It is also so while that note is missing or cannot be read.
- That note was private, or could not be read, and then it was deleted or got other text. This try stays closed for good, also when a public note gets the same name. The same is true after a restart of Obsidian or of the plugin if the note was private before it.

If you remove only the mark in the note itself while Obsidian runs, Jev can check the try again. After more changes, select **Try other words** in that note again. A public note that a sync deletes and writes anew changes nothing. The tab says which note it is. **Start with empty fields** begins a wording that has nothing of that note, and Jev can check that one. If you save words that came from a private note, the new note gets `#private` too, and a message says so. Delete that word to let Jev read the new note.

The plugin does not know where words come from that you type or paste yourself. If you copy a question from a private note by hand, it is recognized only when it repeats eight words in a row. A question that you saved before you marked the first note is a note of its own, so mark it too.

**Mark as read** and **Save passages** need a saved question.

**Try other words** under the passages of a saved question opens the tab with that question, its rules, limits, context notes, and your choices about its passages. Its note does not change. To save new words makes a new note. If something of the question cannot be taken over as it is, such as a line break in its words, a message says so.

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

## Ask within a folder, a tag or a period

A question looks in the whole vault, except **Skip folders**. To look only in some notes, write one or more of these lines in its block, or open **Look only in some notes** in the dialog **Ask your vault**.

| Line | Notes that fit |
| --- | --- |
| `folder: Projects/Harbour` | Those in this folder and in the folders in it. Write the path from the top of the vault. Capitals do not matter, unless two folders differ only in capitals. |
| `tag: #budget` | Those with this tag or a tag nested in it, such as `#budget/2025`, in the text or in the properties. The `#` and capitals do not matter. A `#` that stands alone begins a remark: `tag: #budget # only this`. |
| `period: 2025-03 to 2025-05` | Those with a date from 1 March to 31 May 2025. Also `2025`, `2025-03`, `2025-03-14`, `since 2025-03`, and `until 2025-05`. |

The block also needs a line `question:`. For two folders, write two lines `folder:`. A note that fits one of them fits. For tags you can also write `tag: #a, #b`. With lines of different kinds, a note must fit each kind.

Above the offer, the question says where it looks and how many notes and passages remain. Only these passages are offered to Jev. The lines themselves are not sent. Context notes that you name in `context` go with each request, wherever they are.

### The date of a note

The plugin takes the first of these that it finds:

1. A property `date` that has a value. **It decides, also when the plugin cannot read it.** Then the note fits no period, and no other date takes its place.
2. A date in the name of the note, such as `2025-03-14`, `2025.03.14`, or `20250314`.
3. A property `created`, `created_at`, `date created`, or `creation date`.

If one of them has two dates, the first counts. The time of the file never counts, because a sync or a copy changes it.

In a property, the plugin reads a full day as numbers, when it has only one meaning:

| Written | Read as |
| --- | --- |
| `2025-03-14`, `2025/3/14`, `2025.03.14`, `20250314`, also with a time after it | 14 March 2025 |
| `14/03/2025`, `14.03.2025`, `03/14/2025` | 14 March 2025, because there is no month 14 |
| `1848-02-24` | 24 February 1848. Without marks between the numbers, only the years 1900 to 2099 are read |
| `03/04/2025`, `3.4.2025` | Not read: it can be 3 April or 4 March |
| `14 March 2025`, `2025-03`, `2025-02-30`, `{{date}}` | Not read |

The question says how many notes it leaves out because their date cannot be read, and how many have no date. It lists the first 50 of each, and shows the date that it cannot read.

### Widen and narrow

**Search the whole vault** widens the question in this view, with one press. **Use the narrow question again** goes back. The note does not change. When you open the question again, it looks where its lines say. While Jev is checking, wait or select **Stop** first.

Scores, removed passages, passages that you included, and your order are the same in both. Nothing is sent when you widen or narrow. In the whole vault, other passages can match better, so some passages that Jev judged can be out of the shortlist. They are there again when you narrow the question.

| What happens | Result |
| --- | --- |
| The folder does not exist, or you renamed it | The question says so and searches nothing. It names the new folder if you renamed it in Obsidian since the plugin started. Change the line. |
| A line has no value, or a period cannot be read | The question says so and searches nothing. |
| One of two folders does not exist | The question searches the other, and names the one that is missing. |
| No note has the tag, or only notes that are not searched have it | The question says which of the two. |
| The folder is in **Skip folders** | It is not searched, and the question says so. |
| You move a note out of the folder during a check | Its passages that are still here are not sent. The same holds when you take out its tag or change its date. |
| A property `folder`, `tag` or `period` is in the note of the question | It does nothing. The question warns you that the whole vault is searched. Write the line in the block. A property `tags` is for the note itself, and gives no warning. |
| Your question has no `question:` in front, and one of its lines begins with `folder:`, `tag:` or `period:` | The block is one question in plain words, as before. A warning says that the whole vault is searched. |
| You open the question with version 0.6.0 or older | It shows “Unknown query field”, and searches and sends nothing. |

## Keep a note private

**A note with the mark never goes to Jev.** Local search still finds it. The mark is the word **private**, in one of three places:

| Where you write it | Example |
| --- | --- |
| In a tag in the text | `#private`, `#Private`, `#private/health`, `#diary/private`, `#my-private`. It also counts in a comment, a code block or an address. |
| In the properties | `tags: private`, a list of tags with `private` in it, `private: true`, `private: yes` |
| In the name of a folder | `Private/`, `Life/My private notes/` |

The plugin looks for the letters. It does not need properties that Obsidian can read. If the properties contain the word in any other way, such as `title: Private equity`, the note is private too. Only `private: false`, `no`, `off` or `0` says that a note is not private: at the start of a line, alone or in a list. A property `private` without a value counts as private, until you write `false` there.

These are **not** a mark: the word in the text without `#`, the word in the name of the note, and a field of the Dataview plugin in the text, such as `private:: true`.

The mark is for the whole note. To keep one paragraph, move it to a note of its own.
Below each result, **Keep note private** writes `#private` in the note: at the top, or at the end when the properties are not closed. To undo it, delete the word.

| What you ask about | What happens |
| --- | --- |
| A passage of a private note | It is a local match, marked **Private · local match**, with the reason. It has no Jev score. |
| A context note that is private, also when only a section of it is used | Jev cannot check the question. The question names the note. |
| A canvas as context | Jev can check the question, unless a card has the mark, shows or links to a private note, or repeats one. Then the question says which. |
| A question in a private note | Jev cannot check it. Its local matches stay. **Try other words** opens it in a tab, and there Jev cannot check it either. |
| You add a mark during a check | What has not left stays. The question says how many passages that was. A mark that you typed counts before Obsidian saves it. A mark that a sync writes counts when it is on this device. |
| You remove a mark | The passages are offered again. Nothing is sent until you press **Check**. |
| Jev read a passage before you marked it | Text that was sent cannot be called back. The score is not shown. The passage says **Jev read it before for this question**. It does not say so for other questions. If you remove the mark, the score returns. |
| You save a private passage | The saved note marks it with “Private:” and embeds it. If you export or publish that note, the text goes with it. |
| You have no Jev key | Nothing is sent, so nothing is marked. |

An older version of this plugin on another device does not know the mark. Update it before you press **Check** there.

### Other notes that link to a private note or repeat it

This is a help, not a promise. The plugin holds back a passage of another note when it recognizes one of these:

- A link to a private note, or an embed of it. An old name of a private note counts until you close Obsidian.
- Eight words in a row that are also in a private note. In writing without spaces, such as Chinese, each character counts as a word. The rules that a preset of the dialog writes do not count, unless you changed them.

It does **not** recognize:

- A copy of fewer than 8 words, also when it is a whole line or a heading.
- The same facts in other words.
- The name of a private note without a link.
- A line of 8 words or more that is in five or more of your other notes, or a block of several lines that is there word for word. The plugin takes it for a part of a template.

It can also hold back a passage that gives nothing away. If a private note is made from a template, the same block of short lines is held back in your other notes when fewer than five of them have it. The way out is below.

It recognizes a link or a copy when Obsidian has noticed the private note. That can be a moment after a sync writes it.

If a passage must not go to Jev, mark its own note.

Such a passage is marked **Held back · local match**, with the reason. If the question itself, its rules or its context note has such a link or copy, Jev cannot check the question.
To let Jev read a note that is held back, write `private: false` in the properties of that note. Then nothing in it is held back, and its links and copies can go to Jev.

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
| `folder`, `tag`, `period` | Where to look. See [Ask within a folder, a tag or a period](#ask-within-a-folder-a-tag-or-a-period) |

With no explicit mode or authored rubric, questions such as “What defines conflict?” use definition ordering.
Builder presets explicitly use generic mode, including the Definitions preset.
Generic mode sorts by score. Default mode sorts definitions, conditions, then distinctions, with scores inside each group.

## Give context explicitly

```text
context: "[[Projects/Workshop#Goals]] [[Notes/Example#^example-id]]"
```

Context changes how Jev interprets the question. It does not restrict retrieval to that note. To do that, use `folder`, `tag` or `period`.
The plugin does not follow outgoing links from context notes.
Only add context you intend to send to Jev. A private note cannot be context. A note link includes the whole note.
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

## See what is new since you read

Read the passages, then press **Mark as read** above them. The question remembers this answer. When you open it again, a line under the button says what happened since then, and each passage that you did not read has a label.

| Label | What it means |
| --- | --- |
| **New since you read** | These words came to your searched notes after the mark. |
| **Changed since you read it** | You read this passage, and its words, or the lines above it in a list, are different now. The plugin saw the edit, or the passage has the same block ID, or the item now stands under another line of the same note. If the old words still stand in another place, such as a copy, the edited passage is **New since you read** instead. |
| **Changed or replaced since you read** | It stands between the same two passages as one that you read and that is gone. It can be the same passage, or another one. |
| **New in this list** | You did not read it here, but it is not new in your notes, or its note was not searched when you marked an answer. It came into the list because the ranking, a score, a setting or the place where the question looks changed. |
| **Nearby text: …** | The passage is shown with text around it, and that text holds a match that came or changed. |

**Go to the first one** goes to the first passage with a label, and **Next new one** to the next.

If a passage came while you read an answer that you did not mark yet, no passage has a label. The line then says how many came or changed since you opened the question.

The number **Passages to check** in the settings says how many matches a question looks at. If there are more, the line says so, because a new match after that number is not counted.

Below the line, three folded lists can appear:

- **Passages that are gone.** Their words are in no searched note now: they were deleted, changed, or moved to a note that is not searched. The plugin names the note if it is still there. It kept no words, so it cannot show them.
- **Passages that are not in this list now.** You read them, and they are still in your notes.
- **More passages that came since then.** They match, but they are not in the list. A new passage has no score yet, so it often waits behind the ones that Jev judged. Select **Check more** to have them judged. The best 25 are named here.

When you mark the answer again, all of this starts anew. The passages that came and were not in the list are not counted again. If one of them comes into the list later, it has the label **New in this list**.

### What makes a mark, and what does not

Only a press on **Mark as read** makes a mark. To open the question, a preview, an embed, a second pane, a restart or a sync does not. If the passages changed less than a second before the press, nothing is marked, and the question says so. **Undo mark** takes the last mark of a question back, until Obsidian closes or the plugin starts again. While the storage of the device does not answer, you see the passages without labels, and you cannot mark them.

A mark belongs to the words of the question, its rules and its context notes. If you change one of these, the question has no mark. If you change its lines `folder`, `tag` or `period`, its limit or the name of its note, the mark stays.

### What is compared

| What you see with a passage | Is it compared? |
| --- | --- |
| Its words, with capitals and commas | Yes. A corrected comma is a change. |
| The lines above an item of a nested list | Yes. If “We will keep the boat” becomes “We will sell the boat”, the items under it have changed too. |
| A box of a task | Yes. A tick is a change, also in a line above the item. |
| The number or the sign of an item, the width of an indent or a table, line breaks, the number of a footnote | No. Obsidian or a formatter writes these anew by itself. |
| A link | The words that it shows are compared. The place that it leads to is not, except an address on the web. |
| The heading, the name of the note, the block ID, the score | No. A passage that you moved is not new. |
| Nearby text | Only a match in it, which has the label **Nearby text: …**. |
| An embedded note or picture, or what another plugin draws | No. Only the name of the embedded file is compared. |

When headings, nearby text or embeds are on the screen, the line names them as not compared.

### Where the marks are

They are in the local storage of Obsidian on this device, for this vault. They are not in your notes and not in the plugin folder, so a sync does not carry them. What you marked on your computer is still new on your phone.

The storage holds the date of each mark, and numbers: for each passage that you read its words, its note, its neighbours and its block ID, and one for each passage in your searched notes when you last marked an answer. The words cannot be read from a number. A person who has this storage and guesses the exact words of a passage can test the guess.

The number of a passage that you deleted stays until you mark a question that had it again. If you delete a question or change its words, its numbers stay, because the plugin does not know that you will not ask it again. They go when 500 other questions were marked after it, or when you select **Forget all**. A private note is searched on this device like any other, so numbers of its passages are stored too, and they never leave the device. To delete all numbers at once, use **Forget all** in **Settings → Answers that you marked as read**. The plugin remembers up to 500 questions, and forgets the one that was marked longest ago first.

If the system or a person clears the storage of Obsidian, the marks are gone. The question then asks you to mark it again. It does not call everything new.

## Remove and reorder passages

Select **Remove** to take a passage out of the selection. A line in its place names it and has **Put back**.
The **Removed** list below the passages keeps every removed passage, also with **Put back**. Removing a passage leaves fewer passages: the next match does not move up.

Select the arrows to move a passage up or down. With a keyboard, Tab to an arrow and press Enter.
The passage stays in place on the screen where the page has room to scroll, so you can press the same arrow again.
At the top or bottom of a page it can move on the screen. A second press on the same spot moves the same passage, or does nothing.
A double-click on **Remove** takes one passage. Each button acts once for a double-click, and once for a key that you hold.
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
Footnotes are found, but a saved note shows an empty place for them, because Obsidian draws no footnote without its number in the text.
The plugin rejects stale selections instead of editing a different passage.

Saving again creates a new note. It does not overwrite your earlier selection. To bring the note that you have up to date, see [Refresh a saved selection](#refresh-a-saved-selection).
If you type in another note while the plugin saves, the saved note does not open. A message has a button to open it.
Changes to several source files cannot be atomic together.
If a later file changes while saving passages, already-added IDs remain and are safe to keep.

Read the passages before you save them.
Use the [review pipeline](PIPELINE.md) for an auditable manual review.

## Find what argues against your answer

You have a question and an answer in mind. The question finds passages about the subject, and many of them agree with you. Here you look for the others.

1. Below a question, select **Find what argues against your answer**. The tab **Try a question** opens. It has your question in the list, and an empty field that looks in the same place.
2. Write one sentence that you hold for true, such as “People do better work when they work from home.” Do not write a question: a question claims nothing.
3. Read the passages. At each one, select **It argues against** or **It does not**.

There are more ways to begin. Select a sentence in a note, and run **Find what argues against a sentence**, or select **Find what argues against this** in the menu of the editor. Or select **What argues against my sentence** under **Rules and place** in the tab.

### Who says that a passage argues against it

Local search finds passages near your sentence: they share words with it, or have a similar meaning. A line at each passage says which. A passage that agrees with you is as near as one that does not. So local search calls nothing an objection.

| Label | What it means |
| --- | --- |
| Nobody judged this | It is near your sentence. It can speak for it, against it, or about something else. |
| You: argues against it | You selected **It argues against**. **Take back** ends that. |
| Jev: argues against it · 0.83 | Jev read it, and gave it 0.80 or more. |
| Jev: perhaps argues against it · 0.62 | Jev gave it 0.50 to 0.79. Read it with care. |
| Jev: does not argue against it · 0.20 | Jev gave it less than 0.50. |

Passages below the minimum score of the question stand in a fold, **below minimum score**. The minimum is 0.50, unless you write another `threshold` in the note. With a higher one, the fold also holds passages that perhaps argue against it.

A score of Jev is a guess, not a proof. **It does not** takes a passage out of the list, to a list below, where **Put back** returns it.

### What was looked at

A line above the passages says how many are near your sentence, how many of them Jev judged, and how many other passages nobody looked at. An objection in other words can be among those. So an empty list does not show that nothing argues against you. Then write the sentence in other words, or only its main point.

The tab shows 12 passages, and **Show 12 more** adds to them, up to 100. **Only in this try** marks those that your question did not show. A passage that says your sentence and nothing more is not shown.

### What is sent

Nothing, until you open the offer above the passages and press **Check**. The offer says how much would go: your sentence, the rules, and the passages. See [Decide what to send](#decide-what-to-send). The context notes of your question are not taken over. Jev gets nothing of the sentence in these cases:

- You selected it, and it comes from a private note. This is also so when you selected it in a public note that shows the private one, in the answer of a question, or in a saved selection. If your selection has words of several notes, each of them must be public. Signs count as words do: an emoji out of a private note is enough.
- You selected it where the plugin cannot see from which note the words come, such as in search results or in a list that another plugin makes. The tab says so.
- You began at a question, and the note of that question is private.

The plugin does not know where words come from that you type or paste. Then it recognizes a private sentence only when it repeats eight words in a row, or has a link to the private note.

Private passages are found on this device, and you can judge them yourself.

### Save it

**Save question** makes a note with your sentence, its rules and what you said about the passages. In that note, **Save passages** saves only the passages that you or Jev said argue against the sentence, and the new note says how many came from whom. If nobody said it of any passage, nothing is saved.

## Put two questions side by side

Use this to see what two questions about the same notes share, and where they part.

1. Open a question, in its note or in the tab **Try a question**.
2. Select **Put beside another question** below the passages. A tab opens, and a list of your questions.
3. Choose the second question. Words that you are trying now stand first in the list.

The command **Put two questions side by side** does the same. To change one of the two later, select its words at the top of the tab.

| List | What is in it |
| --- | --- |
| Both show | The passages of both answers, in the order of the first one. Each has its place in both. |
| Only the first shows | The passages that the second question does not show, with the reason. |
| Only the second shows | The same, the other way round. |

A passage is the lines that a question found. If one question found a list item, and the other found one line in it, both show that line. So it is in the first list, and a sentence says which question shows more.

### Why a passage is missing in one question

- **Close**: the question finds it too, but its score there is below the minimum score, or the limit is reached. Change that number in the question to see it.
- You took it out of that question.
- The question shows the words only as text near another passage (`adjacent`).
- The question does not look in this note, because of its place.
- The question did not look so far. A question takes its best matches, up to the number in the setting **Passages to check**. If more passages match, the plugin does not know whether this one does.
- It is not among the matches.

The first three kinds come before the others in the list.

Of passages that share lines, a question keeps one. It can keep a whole list, and the other question one item of it. Then the reason says so: “as a part of a longer passage”, or “a part of it”.

If the folder of the note is skipped since, or the note cannot be read now, the line says that nothing is known.

If both questions find a passage and neither shows it, no list has it. A line above the lists then says how many there are. Raise the limit, or lower the minimum score, in one of the questions to see them.

### Places, not scores

The tab shows the place of a passage in each answer. It does not show scores. Jev measures each score against one question, so two scores of two questions cannot be compared. If Jev judged one of the questions and not the other, a line says so, because the other one then shows local matches.

### What you can do

- Select the path of a passage to open its note at that line.
- **Take out of the first** or **Take out of the second** removes the passage from that question, as **Remove** does. **Put it back** takes back the last such step. The source note does not change.
- **Save the passages that both show** makes a note in `Baked queries`, with links in the order of the first question. The note does not change by itself when the questions change. **See what would change in this saved selection** can tell which of its passages moved or were reworded, but it has no question to ask for new ones.

### When something changes

The list stands still while you read it. If a note, a choice or a question changes the result, a line says so. Select **Look again** for the new list. If a passage changed in that same moment, its row says so and does not show the words. **Save** and the lists always belong together: if the result is not the one on the screen, nothing is saved, and you see the new list first.

If a note becomes private, its words go from the tab as soon as Obsidian notices the mark. What you type in Obsidian counts before it is saved. This is also so if the note got another name or folder before. If a note goes away, its words go too, because the plugin cannot know whether it is private now. They come back when the same note is there again. If one of the questions is private, the tab says so, and the note that you save is private too.

After a restart the tab comes back with the same two questions. Obsidian keeps the path of the note and a fingerprint of the words, not the words.

## See what your questions leave out

Each question goes from your words to the notes. This tab goes the other way: from a note, a folder or a tag to the questions. It lists the passages that no question touched.

1. Open a note, and run **See what your questions leave out**. Or select it in the menu of a note or a folder, in the list of files.
2. Read the list. Of one note, you see the passages at once. Of a folder, you see the names of the notes, and the ones with nothing touched come first. Select a name to see its passages.
3. Select **Ask about it** at a passage that you want to follow.

To look at another place, select the name of the place at the top of the tab. You can choose a note, a folder, a tag or the whole vault. If no note is open, the command shows this choice first.

### What “touched” means

| Touched | When |
| --- | --- |
| A question shows it | The question stands in a note, and it shows the passage now, within its limit and minimum score. Questions in **Skip folders** count too. |
| A question shows it as nearby text | The words stand there only because the question shows text near another passage (`adjacent`), or lines above an item of a list. |
| You included it, or took it out | The note of the question holds your choice. This is so also if the question looks in another folder now. |
| You marked it as read | You selected **Mark as read** in a question, on this device, and the words are still the same. |
| You saved it | A note that **Save passages** made has a link to it. |

- **Only Jev judged** is a list of its own. Jev gave the passage a score, and no question shows it. So you did not see it there.
- What a question showed last month is not stored. The tab asks each question anew, so an old question counts for what it shows today, and for your choices, marks and saved notes.
- Words that you only try do not count. Save the question first.
- A question that cannot be asked is named above the list, with the reason, and does not count. Neither do your choices in it. Examples are a missing context note, `limit: 500`, or a line that the plugin does not know.
- If you change the words or rules of a question, the choices that you made before do not count. They belong to the older question.
- A passage that you read in the note itself, without a question, is not touched. The plugin cannot know about it.

“2 questions find it and do not show it” means that the passage matches, but others come before it. Raise the limit of a question to see more.

### How passages are counted

Two questions can cut a text in two ways: one shows a whole list, and the other one item of it. So the tab counts the smallest passages. Each line belongs to one of them. If a question shows the whole list, each of its items is touched. Headings are not counted, and neither are comments (`%% … %%` and `<!-- … -->`), because a page does not show them.

### Ask about a passage

**Ask about it** opens the tab **Try a question** with the words of the passage, up to 600 characters. Local search shows that passage and others near it. Change the words to a question of your own, then select **Save question**. No note is made before that, and nothing goes to Jev unless you press **Check**. If the passage comes from a private note, first select **Show its words**. Jev gets nothing of the try.

### What stays hidden

The words of a private note are not shown until you select **Show its words**. If the question or the saved note is private, the line says “A private question”, and **Show which** gives its name. If a note becomes private while the tab is open, its words go from the tab. If the mark goes away later, they stay hidden until you select **Look again**.

The list holds the words from the moment of the count. If a note does not have some of them any more, the tab does not show them for the first time, and you cannot ask about them.

### When something changes

The list stands still while you read it. If a note, a question, a choice or a setting changes, a line says that the list is from before. Select **Look again** for the new list. After a restart the tab comes back with the same place, and counts again.

The first look asks all your questions, and says how far it is. With 200 questions and 5,000 notes this took 15 to 30 seconds on our computer. **Stop** ends it, and so does closing the tab. The next look is quick until a note changes.

## Refresh a saved selection

A saved selection shows each passage as it is in its source now. But it does not get new passages by itself, and if a passage moved to another note, it shows an error in its place.

1. Open the saved note.
2. Run **See what would change in this saved selection**, or select it in the menu of the note. Below the question, **See what would change** does the same. If you moved the saved note out of `Baked queries`, only the first two ways work.
3. Select the changes that you want. **Choose all** selects the passages that come, go or moved.
4. Select **Write**.

To look writes nothing, and nothing goes to Jev. Passages that Jev did not judge are marked as local matches.

| Group | What it means | What you can select |
| --- | --- | --- |
| Not in the note yet | The question shows it now. | **Add it** |
| In the note, and not in the answer now | Its score is too low, you removed it, or the source does not have it. The dialog says which. | **Take it out** |
| Moved to another place | The same passage is in another note. | **Show it from there**, **Take it out** |
| Reworded since you saved them | The saved note already shows the new words. | **I have seen it**, **Take it out** |
| In a note that is private now | The saved note still shows the words. | **Write “Private:” above it**, **Take it out** |
| You took these out of the note | You deleted the link in the saved note. | **Bring it back** |
| In your own words | The link is in a sentence, a list or a quote that you wrote, or your words are directly above or below it, without an empty line. | Nothing. Change it yourself. |

### What a write changes

- Only the lines of the passages that you selected, the date in the line “From”, and the comment at the end of the note.
- A new passage goes after the last passage and after what you wrote under it, before the next heading or rule.
- A source note gets a block ID if a new passage has none.
- If the saved note begins with a sentence about how many matches Jev had judged, that sentence stays. The line “From” then says that the counts are from the save.

If a passage that you selected changed while you were choosing, nothing is written, and you see the new list. If you or a sync wrote other words in the saved note meanwhile, they stay.

### Take a write back

Select **Undo the last write** in the dialog. This works also after you closed the dialog, until Obsidian closes. If the note changed after the write, the plugin does not undo, because your newer words would be lost. In an open editor you can use Ctrl+Z or Cmd+Z. Block IDs in source notes stay.

### What the plugin remembers

The saved note ends with a comment that begins with `qualitative-query-saved`. It holds a fingerprint of the question and of each passage. A fingerprint is a short number made from the words. It does not contain them, but a person who guesses the exact words can test the guess. A private passage gets no fingerprint. If a passage became private after the save, or you took it out, its fingerprint goes with the next write.

If you delete the comment, the saved note still works. The plugin then cannot tell which passages were reworded, or which ones you took out.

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
| The question finds nothing, and says “No note fits” | One of its lines `folder:`, `tag:` or `period:` lets no note in. The text above says which. |
| “Jev cannot check this question” | Something in it is private. The line names it. See [Keep a note private](#keep-a-note-private). |
| A passage is **Private** and should not be | Its line says why. Remove the word, or rename the folder. |
| A passage is **Held back** and should not be | Its line says why. Write `private: false` in the properties of its note. |
| The question forgot that you read it | You changed its words, its rules or its context notes, you are on another device, or the storage of Obsidian was cleared. Mark it again. |
| A passage is **New**, and you only corrected a letter | Obsidian started again between the correction and now, and the passage around it changed too. The old words are in the list of passages that are gone. |
| Passages were not judged | They are new, or a check did not reach them. Select **Check more**, then **Check**. |
| “Jev has not answered 6 earlier requests” | No more than six can be on their way. Wait until one is answered or fails, or quit Obsidian and open it again. **Reload app** and turning the plugin off do not end them. |
| No passages qualify | Read the criteria and threshold; this does not prove the vault lacks useful material. |
| Scoring is slow | Start with one open query; passages without a score need API calls. Cached scores reuse earlier work. |
| A saved note shows only the end of a passage | The passage has a formula or HTML between its sentences, and Obsidian gives each part an ID of its own. Put an empty line before and after the formula, then save again. |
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
