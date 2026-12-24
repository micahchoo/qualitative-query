# 0.8.1

**Fixed: a double-click on Remove could take away two passages.** You saw one passage go, and the next one went with it. The line **Removed: …** named only the second one. This was in version 0.8.0 and in earlier versions.

- No words of your notes were lost. But the question did not show the second passage, and **Save passages** left it out.
- Look once at the list **Removed**, below the passages, in questions where you removed some. **Put back** returns a passage to its place.

**Fixed: a held Enter could write in a note.** If a question was open in an editor, and you held Enter on the name of a note or on a link, that note opened and got empty lines.

Now each button, link and fold of the plugin acts once:

- A double-click is one click. Two slow clicks are still two.
- A key that you hold is one press. In the note or the dialog that it opens, it writes nothing until you release it.
- Just after the list moves, a click on a control that moved does nothing for a moment. Before, it could act on another passage.
- An arrow moves a passage one place for a double-click or a held key. Quick clicks move it at most two places in a second.
- A double-click on **Ask your vault** in the ribbon opens the dialog. Before, the second click closed it.

What the plugin sends and what it stores are the same as in 0.8.0. Touch is not tested on a phone.

# 0.8.0

**See what is new since you read the answer.** Press **Mark as read** above the passages. When you open the question again, after a day or after months, it says what came, changed or went since then.

- Each passage that you did not read has a label: **New since you read**, **Changed since you read it**, or **New in this list**. The last one was in your notes before, or in a note that was not searched then. It is here now because the ranking, a score, a setting or the place where the question looks changed. **Go to the first one** and **Next new one** take you from one to the next.
- New passages often wait behind the ones that Jev judged. The question now counts the new matches that are not in the list, and links to the best 25. It looks at as many matches as **Passages to check** says, and tells you when there are more.
- It also names what you read and do not see now: passages that are gone, and passages that are still in your notes but not in the list.
- Only a press on **Mark as read** makes a mark. To open the question, see it in a preview or a second pane, start Obsidian again, or sync, marks nothing. **Undo mark** takes the last mark back, until Obsidian closes or the plugin starts again.
- The words count, not the place. A passage that you moved, copied, or gave a block ID, or whose note has another name, is not new. A new number in a list, another indent or a wider table is not news either. A ticked task is, and so is another line above an item of a nested list, because you see that line with the item.
- When you rename a note, Obsidian writes the new name into the links to it. A passage that shows that name then reads as **Changed since you read it**.
- Headings, nearby text that is no match itself, and embedded notes are not compared. When they are on the screen, the question says so.
- After Obsidian starts again, the plugin cannot always tell an edited passage from another one in its place. Then it says **Changed or replaced since you read**, or it shows the passage as new and the old one as gone.
- The marks stay on this device. What you read on your computer is still new on your phone. The plugin stores no words and no names for this, only numbers, and writes nothing in your notes. **Settings → Answers that you marked as read** shows how much there is, and **Forget all** deletes it.
- Marking sends nothing. Jev gets text only when you press **Check**, as before.
- If you change the words of a question, its rules or its context notes, it is another question, and you mark it anew.

Saved questions, choices, settings and scores from versions 0.4.0 to 0.7.1 still load, and versions 0.7.0 and 0.7.1 open everything that 0.8.0 wrote in your vault. Touch is tested in phone emulation, not on a phone.

# 0.7.1

**Fixed: Keep note private could damage a note that you typed in at the same moment.** This was in versions 0.6.0 to 0.7.0. It needed one note open in two panes, with letters just typed in one of them that were not saved yet.

- Some of those letters could then stand in the note twice. In a note with Windows line ends, the properties could break, or the private mark could be missing.
- Now both panes first get to the same words. Then the mark goes in, and both are saved together. In 40 test runs in two panes no letter stood twice; before, it was 24 of 40.
- If you used **Keep note private** while a note was open in two panes, look once if the note has its private mark and if its last words are right.

# 0.7.0

**Ask within a folder, a tag or a period.** Write where to look in the block of the question:

```text
question: How did we decide to spend money?
folder: Projects/Harbour
tag: #budget
period: 2025-03 to 2025-05
```

- The question then finds the best passages of these notes, and offers only these to Jev. Before you send anything, it says how many notes and passages remain. The dialog **Ask your vault** has the same three fields.
- **Search the whole vault** widens the question with one press, and another press narrows it again. This changes nothing in your note, and sends nothing.
- Scores, removed passages and your order belong to the question, not to the place where it looks. Jev does not read a passage again because you changed the place. In the whole vault, a passage that Jev judged is shown only if it is among the best local matches there.
- `folder` includes the folders in it, and `tag` includes nested tags. To allow two folders, write two lines. A note must fit each kind of line.
- The date of a note comes from its property `date`, else from its name, such as `2025-03-14`, else from a property `created`. A `date` that you wrote decides. If the plugin cannot read it, such as `03/04/2025`, which can be 3 April or 4 March, the note fits no period. The question says which date it used, and lists the notes without a date and those whose date it cannot read. It never uses the time of the file, because a sync or a copy changes it.
- If a folder is not there, a line is empty or a period cannot be read, the question says so and does not search the whole vault instead. If you rename a folder, change its name in the question too. Until Obsidian closes or the plugin starts again, the question tells you the new name.
- The names of the folder, tag and period do not go to Jev. If a note leaves the folder during a check, or its tag or date changes, its passages that are still here are not sent.
- A saved selection says where the question looked.
- Write these lines in the block. A property `folder`, `tag` or `period` of the question note does nothing, and the question warns you.

**Version 0.6.0 and older do not know these lines.** They show “Unknown query field”, and search and send nothing for that question. But if the block has no line `question:`, they take `folder: …` as words of the question, and search the whole vault. Nothing is sent without a press. Version 0.7.0 warns you about such a block. Update each device.

Fewer passages are held back without need. A block of short lines that stands word for word in five or more notes that are not private, such as an empty form or a block of the Tasks plugin, now counts as a template, as a long line did before. The price: if you copied such a block from a private note into five other notes, it can go to Jev from them.

After you rename, move or delete a folder, open questions change in about a second. Before, the plugin read the whole vault again first, which took 12 seconds with 3,000 notes.

Saved questions, choices, and scores from version 0.6.0 still load. Touch is tested in phone emulation, not on a phone.

# 0.6.0

**A note that you mark as private never goes to Jev.** Local search still finds it.

- To mark a note, write `#private` in it. The word also counts inside another tag, such as `#diary/private`, in the properties, and in the name of a folder.
- **Look at your vault after this update.** Notes that already have the word in one of these places become private. Any use in the properties counts, such as `title: Private equity`. Only `private: false` (or `no`, `off`, `0`) does not. A Dataview field in the text, such as `private:: true`, is not a mark.
- The mark is for the whole note. To keep one paragraph, move it to a note of its own.
- **Keep note private**, below each result, writes `#private` in that note. To undo it, delete the word. That sends nothing.
- A mark counts at once: during a check, before Obsidian saves it, and in properties that are broken. Requests that already left cannot be called back.
- The offer says how many passages are private, and a list below it shows them with the reason. They have no Jev score. A saved selection marks them with “Private:”.
- If the note with the question or a context note is private, Jev cannot check the question. The question says why. A canvas can be context, unless one of its cards has the mark or shows a private note.
- A score from before the mark is not shown. It returns when you remove the mark, and nothing is sent.

**A help for your other notes.** A passage that links to a private note, or repeats 8 of its words in a row, is held back. This does not find everything:

- It does not recognize shorter copies, also when they are a whole line or a heading. It does not recognize the same facts in other words, or the name of a note without a link.
- A long line that is in five or more other notes counts as a template, and is not held back.
- It can hold back a passage without need: a block of short lines from a template, such as an empty form or a block of the Tasks plugin, when a private note has the same block.
- To let Jev read a note that is held back, write `private: false` in its properties.

With a Jev key, the plugin now also reads the notes in **Skip folders**, on your device, to find the mark. It does not search or send them.
Saved questions, choices, and scores from earlier versions still load. Earlier versions do not know the mark: update each device before you press **Check** there. Touch is tested in phone emulation, not on a phone.

# 0.5.0

- **An open question no longer checks new and changed passages by itself.** They wait until you press **Check**. Before, opening a question or editing a note could send your text to Jev without your decision.
- See what a question would send to Jev before it sends anything: how many passages, from how many notes, and how many characters, with the context notes and the rules. Local matches are shown at once. Read them, lower the number, or leave the offer: that sends nothing.
- One press of **Check** sends what the offer says, once. If you change or delete a passage before its request is made, that passage is not sent, also when Obsidian has not saved your edit yet. If the question, a context note, the model, the key, or **Passages per request** changes, the check ends. What was not sent is offered again.
- When Jev is busy, a request goes again, at most 2 more times and only while the check runs. The plugin repeats nothing after any other error. If Jev refuses a request, the question names its passages. The next check sends them last, each on its own, so that they do not stop the others. When a connection drops, the network can repeat a request by itself, and the plugin cannot see that.
- **Stop** stays at the top of the question while a check runs. It ends the check. Requests already on their way to Jev, 6 at most, cannot be called back; their answers are used.
- A passage that you edit after Jev read it keeps its score and its place, marked “changed since Jev read it”, until you check it again. This also holds for a place that you gave it. If you replace most of its words, or edit it while Obsidian is closed, it counts as a new passage. Before, the passage was read again at once, and an edited passage could lose the place you gave it.
- Local matches that Jev did not judge stay in the list, marked, after the ones it chose. A saved selection says how many matches Jev had not judged, and marks the ones it contains.
- Scores you already have are used as before, and their passages are not offered again. Saving passages no longer makes Jev read them again. Before, the block IDs that Save adds counted as a change.
- Block IDs no longer count as words in local search. Because of this, some passages in the list can be different from 0.4.0 in notes that you saved passages from. In four test questions, up to 1 of 30, 3 of 12, 10 of 28, and 17 of 20 passages were different. The last question had few notes with its words.
- When you edit a note during a check, answers to passages already sent are kept. Before, they were dropped and the passages were sent again.
- When a check ends early, the question says why. An answer that takes more than 60 seconds ends the check, and is still used if it comes later. If six requests have no answer, no check can start, and the question says what to do.
- Text settings count when you leave the field, press **Enter**, or close the settings. Before, each letter counted, and a half-typed model name could send passages.
- Fixed: settings that arrived by sync, such as **Skip folders**, were ignored until a restart, and the next change in settings wrote the old values over them.
- Fixed: when Obsidian started with a question open, it first showed “0 local matches”. It now waits until your notes are listed.
- Fixed: one note that could not be read stopped every question. Questions now answer from the other notes, and a line names the note, with **Read again**.

Choices and saved questions from earlier versions still load. Touch is tested in phone emulation, not on a phone.

# 0.4.0

- Remove a passage, or reorder them, before you save. **Remove** takes a passage out; **Put back** appears in its place, and in the **Removed** list. Arrows move a passage up or down, by click, touch, or keyboard. The saved note holds what is left, in your order.
- The question remembers your choices in its note, beside passages you included by hand. This works with Jev scores and with local matches. Scores do not change.
- A new match goes last after you set an order. It does not push out a passage you placed. **Use automatic order** returns to the order by score.
- Several quick actions are all kept. Before, a second **Include passage** was lost if the first was still being written.
- Results stay on the screen while they update. Before, each update emptied the view, and you lost your place, your keyboard focus, and open nearby text. If an update fails, the last results stay, marked **Not updated**, with the reason and **Try again**.
- Your choices change only the plugin's own comments in the note. Put everything back, use the automatic order, and the note is as it was. If the note ends inside a code block that is not closed, the choice is refused and nothing is written.
- Fixed: when a note was deleted while the plugin read it, every question could show an error until you reindexed. A note that is there and cannot be read is still named, and the error ends when the note is read or deleted.
- On a phone, result counts are folded under one line, so the first passage starts higher.
- In the questions folder, a choice sends nothing to Jev. Before, each one ran every open question again. With one note open in two panes, this can still happen now and then; it uses saved scores.

Choices from earlier versions still load. Earlier versions ignore removals and order, and keep them in the note. Touch is tested in phone emulation, not on a phone.

# 0.3.15

- Save exactly the passages shown. When nearby text is shown, a passage that an earlier widened passage already covers is not drawn; it was still written into the saved note. Rendering and **Save passages** now read one Selection. A passage you included by hand is always shown and always saved.
- A question view stays live while a save waits on Obsidian to index new block IDs. Until now a pending save held the view frozen to every vault change until **Retry save** succeeded. A change that arrives during a save is applied once the save ends.
- What identifies a cached score (scoring version, endpoint, model, batch size) is declared in one place, and the endpoint requests go to is the one cached scores are keyed by.
- Internal: the query view moved out of `main.ts` with its state as a pure module; local retrieval is a required argument of the engine, so the engine's tests run on the shipped keyword retrieval rather than a second BM25 that never shipped; that second implementation is deleted and the async ranking is measured against a captured reference.

No change to stored data, saved questions or the score cache's contents.

# 0.3.14

- Send several passages to Jev in one request. A question that shortlists 1,000 passages now costs about 100 requests instead of 1,000, and re-sends the question and any context notes once per request rather than once per passage. Set **Passages per request** to 1 to check each passage on its own.
- Batched scores are cached separately from one-per-request scores. Returning the setting to 1 restores the earlier scores unchanged.
- Report requests, input tokens and average request time under each question's result counts.
- Recover concurrency a request at a time after a rate limit, rather than one slot per 32 successes; a halved cap used to need hundreds of successes to undo.
- Spread retry delays so parallel requests that hit the same rate limit do not retry in step.

Score drift under batching is not yet measured on a real vault. `docs/BATCHING.md` states what is measured, and `npm run probe:batching` measures the rest against a pipeline capture. Broad questions still take longer as matching passages and simultaneous questions increase. Synthetic scaling checks exclude real network latency and do not establish mobile performance.

# 0.3.13

- Cancel obsolete queries and remove queued searches when their views close or refresh. Shared requests continue for remaining readers.
- Release cancelled subscribers while a shared request is still running.
- Reuse corpus statistics and retrieval results, and yield during ranking. Bound intermediate ranking work while preserving scores, ties and duplicate handling.
- Keep extension-changing renames from leaving non-Markdown files in search results.
- Handle notes with150,000 indexed passages without argument-limit crashes, and remove quadratic context overlap checks.
- Clear obsolete retrieval state on restart and unload.
- Run the official Obsidian linter during release verification. Publish only main.js, manifest.json and styles.css; offline ZIPs remain a local packaging option.

Broad questions still take longer as matching passages and simultaneous questions increase. Synthetic scaling checks exclude real network latency and do not establish mobile performance.
