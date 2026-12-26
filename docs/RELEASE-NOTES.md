# 0.13.0

**See what your questions leave out.** You have twenty interviews and some questions about them. Which passages did no question ever show you? Run **See what your questions leave out**, or select it in the menu of a note or a folder. A tab asks all your saved questions again, on your device, and lists the passages that nothing touched.

A passage is touched in one of these ways:

- a saved question shows it now, also as text near another passage
- you included it in a question, or took it out
- you marked it as read
- you saved it in a note that **Save passages** made

Under each passage that is touched, a line says how, and in which question. Passages that Jev judged and no question shows are in a list of their own.

- You can look at one note, a folder, a tag, or the whole vault. The notes with nothing touched come first.
- **Ask about it** opens the tab **Try a question** with the words of the passage. You see other passages near it, and you can write a question of your own. No note is made until you select **Save question**.
- To look writes nothing in a note, and sends nothing to Jev.
- The list stands still while you read. If your notes or questions change, a line says so, and **Look again** makes a new list.
- The words of a private note, and the name of a private question, stay hidden until you ask for them. If you ask about a passage of a private note, nothing of it goes to Jev. Words that are not in the note any more are not shown, and you cannot ask about them.
- A question that cannot be read, for example because of `limit: 500`, is named above the list with the reason.
- The plugin does not know what you read without a question, and the list does not say what a passage is worth.
- The first look asks each question once. With 200 questions and 5,000 notes, that took 15 to 30 seconds on our computer. You can go on working, or select **Stop**. The next look, also at another folder, takes less than a second, until a note changes.

**Fixed: letters were split when you typed right after Remove.** If the note of the question was open in two panes, the plugin could write its line between two letters. Now it waits until you stop typing for a moment, 3 seconds at most. If you close Obsidian meanwhile, the choice is written first. **Keep note private** waits only while you type in that note, 1 second at most.

**Fixed: a comment went along with the words that you ask about.** If you select a sentence with a comment, `%% … %%` or `<!-- … -->`, and select **Find what argues against this**, the comment stays out of the sentence. Passages still go to Jev as they stand in the note, with their comments.

**Fixed: an empty question after a sync.** If another program replaced the note of a question, the question that the plugin shows by itself could stay empty until you opened the note again.

**Fixed: a passage between two lists could be missing.** If a question showed nearby text, and that text went from one list to the next, a passage between the two lists was taken for shown, and it was not. Now it has its own place.

**Fixed: two questions side by side could show a deleted line.** If the mark `#private` and a line went from a note together, and you selected **Look again** in the same moment, the tab showed the line. It now says that the passage changed.

**Fixed:** if you put back the only passage that you had taken out, an empty line stayed at the end of the note. It now goes, but it stays where it keeps two paragraphs apart.

Saved questions, choices, marks, settings, tabs and scores from versions 0.4.0 to 0.12.0 still load, and version 0.12.0 opens what 0.13.0 writes. Touch is tested in phone emulation, not on a phone.

# 0.12.0

**Find what argues against your answer.** You have a question, and you think that you know the answer. Below the question, select **Find what argues against your answer**, and write that answer in one sentence. The tab **Try a question** shows the passages in your notes that are near the sentence. You read them, and say which argue against it.

You can also select a sentence in a note, and run the command **Find what argues against a sentence** or use the menu of the editor.

- **No passage is called an objection until somebody says so.** Local search finds what is near your sentence, and that can agree with you. Each passage says why it was found, and “Nobody judged this”. Then **It argues against** and **It does not** are for you.
- **With a Jev key, Jev can judge them too.** As always, you first see how much would go, and nothing goes until you press **Check**. A label says who said it, you or Jev, and how sure Jev is.
- **The tab says what nobody looked at.** A line gives the number of passages that were near the sentence, and of those that were not. It never says that nothing argues against you.
- **Show 12 more** shows the next passages. **Only in this try** marks those that your question did not show.
- **Save passages** saves only what you or Jev called an objection, and the new note says how many came from whom.
- A sentence that you select does not go to Jev when it comes from a private note, also when a public note, a question or a saved selection shows it. If the plugin cannot see from which note the words come, it sends nothing and says so. It does not know where words come from that you type or paste.

**Fixed: a choice could be lost while you typed.** If you selected **Remove**, or moved a passage, while you typed in the same note in another pane, the editor could write over the choice. Now the plugin makes the choice again if your editor saved its older words over it. If a sync, another device or **Undo** took the choice back, it stays away.

**Fixed: a letter could go while the plugin wrote in an open note.** If you typed at the moment when the plugin wrote in the same note, a pane that did not have your last letter yet could be saved too, and the letter went. Now all panes have the same words before they are saved.

**Fixed:** in the tab **Try a question**, the line about passages of your other tries moved away under the pointer when a sync brought a passage. Now a button, a link or a line that you point at stays where it is, if the page has room to scroll.

Saved questions, choices, marks, settings, tabs and scores from versions 0.4.0 to 0.11.0 still load. Version 0.11.0 opens what 0.12.0 writes: there, such a sentence is a question with its own rules, and the labels say “Local match” or “Jev score”. Touch is tested in phone emulation, not on a phone.

# 0.11.0

**Put two questions side by side.** You have two questions about the same notes, and you want to see what they share and where they part. Open one of them and select **Put beside another question** below its passages. Then choose the other one. The command **Put two questions side by side** does the same. A question can be in a note, or in the tab **Try a question**.

A tab shows three lists:

- the passages that both questions show, with their place in each answer
- the passages that only the first shows
- the passages that only the second shows

If a passage is missing in one question, a line below it says why. It can be close: the question finds it too, but its score is too low there, or the limit is reached. You can have taken it out. It can stand there only as text near another passage. The other question can have found a longer passage around it, or only a part of it. In a large vault, that question can have stopped before it came to this passage. Or it is not among the matches. Close passages come first.

- **Take out of the first** or **second** takes a passage out of that question only. **Put it back** takes back the last such step.
- **Save the passages that both show** makes a note with links to them, in the order of the first question. The note names both questions.
- No score stands in the lists. Each question has its own measure, so 0.8 in one and 0.6 in the other does not say which one a passage fits better.
- The list stands still while you read. If your notes or the questions change it, a line says so, and **Look again** shows the new list. If you were in another tab, the new list is there when you come back.
- To put two questions side by side sends nothing to Jev and writes nothing.
- The words of a private passage are not shown until you ask for them. If a note becomes private while the tab is open, its words go from the list. If one of the questions is private, the saved note is private too.

**Fixed: a sync could lose a line.** If a sync wrote in a note at the moment when the plugin wrote in it, and the note was open, the line from the sync could go. Now the plugin compares the open note with the file before and after its change, and tries again if they differ. If another program goes on writing, nothing is written, and a message says so.

**Fixed: words of a note that became private stayed in an open dialog.** **See what would change in this saved selection** now hides them as soon as Obsidian notices the mark, also if the note got another name before. It drops what you had selected for them.

**Fixed: a block ID of your own could name the wrong text.** If you put a line such as `^my-id` below a passage in a saved note, it names that passage. If the passage went, the ID named the text above it. Now the dialog does not take out such a passage, and says why.

**Fixed: some passages could not be saved.** These were a formula between two lines `$$`, HTML such as `<p>`, a list item whose sentence goes on in the next line, and each passage of a note with a byte order mark. The block ID also went behind the last `$$`, and then the formula did not end there. Now the ID goes to the place where Obsidian finds it. Below a table with short dashes, `| - | - |`, it stands in a line of its own, so it does not become a column. If version 0.10.0 or older left ` ^qq-…` behind a `$$`, delete it there.

**Fixed:** without a Jev key, that dialog called a local rank a “Jev score”.

**Faster:** if many source notes of a saved selection are gone, **See what would change** looks once through the vault for all their passages, and not once for each passage.

Saved questions, choices, marks, settings and scores from versions 0.4.0 to 0.10.0 still load, and version 0.10.0 opens the notes that 0.11.0 writes. Touch is tested in phone emulation, not on a phone.

# 0.10.0

**See what would change in a saved selection, before it is written.** Open a note that **Save passages** made, and run **See what would change in this saved selection**. The command is also in the menu of the note, and a button is below the question itself.

The dialog compares the saved note with the answer that the question has now:

- passages that are not in the note yet
- passages that are not in the answer now, with the reason
- passages that moved to another note, where the saved note shows an error now
- passages that somebody reworded since you saved them
- passages in a note that is private now
- passages that you took out of the note yourself

Nothing is chosen for you. Select the changes that you want, then **Write**. The plugin writes only these, into the same note.

- Your own words in the note stay as they are, where they are. A new passage goes after the last passage and after what you wrote under it.
- A passage that you put in a sentence, a list or a quote of your own is never touched. This is also true when your words are directly above or below it, without an empty line.
- **Undo the last write** brings back each character of the note. It works until Obsidian closes, and only if the note did not change after the write. In an open editor, Ctrl+Z (Cmd+Z) works too. Block IDs that a write added to your source notes stay, as after a save.
- If your notes change while you choose, nothing is written. You see the new list first.
- The words of a private passage are not shown until you ask for them, and **Choose all** leaves it out.
- To compare sends nothing to Jev.

To know what was reworded, a saved note now ends with a comment that Reading view does not show. It holds a short fingerprint of the question and of each passage, and no words. A private passage gets no fingerprint. Notes from version 0.9.0 and older do not have this comment, so the first look cannot tell which passages were reworded.

**Fixed: letters could be lost while passages were saved.** If you typed in another note, the saved note opened over it in Reading view, and your next letters went nowhere. Now the saved note stays closed while you type, and a message has a button to open it.

**Fixed: a long question in Hindi, Chinese or another script could not be saved.** The file name was too long for the disk. Now it is shortened to fit. A name does not end in half an emoji, and does not begin with a dot, because Obsidian does not show such a note. Names that worked before stay the same.

Saved questions, choices, marks, settings and scores from versions 0.4.0 to 0.9.0 still load, and version 0.9.0 opens the notes that 0.10.0 writes. Touch is tested in phone emulation, not on a phone.

# 0.9.0

**Try a question before you save it.** Run **Try a question** and type. The passages come while you type, in a tab of their own.

- Press **Enter** to keep a wording and try the next. The tab says how many passages each wording shows, marks a passage that is **Only in this try**, and lists those that your other wordings show and this one does not. A tab holds 10 wordings.
- No note is made or changed until you select **Save question**. Then there is one new note, with the words, rules, limits and place that stood in the tab at the press, and with the passages that you removed or moved.
- While a search runs, the older passages stay, pale, and a line says which words they answer.
- **Try other words** under a saved question opens the tab with that question. Its note does not change.
- The dialog **Ask your vault** has a button **Try it first**.
- When you close the tab, or the dialog, with words that stand in no note, a message quotes them and can open them again. The tab looks in the note itself: if you deleted the note, or changed the question in it, the words count as not saved. If you removed or moved passages in the tab after the save, the message says that the note does not have that. This works until Obsidian closes or the plugin starts again. An open tab comes back after a restart, because Obsidian keeps its words in its own layout file, `workspace.json`. After a crash, the letters of the last seconds can be missing. If the system ends Obsidian while it writes that file, all open tabs can be lost, and these words with them.
- To try sends nothing. Jev gets text only when you press **Check**, after the same summary as in a saved question. A check stops when you type other words, unless the same question is also open in a note. The scores of a check stay on this device, also if you never save the question. They are numbers, without your words.
- Nothing of a tried question goes to Jev when it began with **Try other words** in a private note, also after you changed the words, and also after you deleted that note. The same is true with the mark in its words, or with a private folder for new questions. If you save words that came from a private note, the new note gets `#private` too. The plugin cannot know where words come from that you paste yourself.
- **Mark as read** and **Save passages** need a saved question.
- On a phone with the keyboard open, the first passage stays on the screen while you type.

**Fixed: a private question could close all others.** If a private note had a question made with the dialog, “Jev cannot check this question” stood under each other question with the same preset, because both notes have the same rules. Now the rules that the plugin itself wrote do not count as words of your private note. What you wrote still counts, also beside such a rule, and also a rule in which you changed one word.

**Fixed: Check did nothing just after the start.** If a sync changed an open question in the first seconds, **Check** said “The question changed or was closed”.

**Fixed: a pasted sign could break a question.** Some programs put a sign between lines that you cannot see (U+2028 or U+2029). A question with it said “Invalid query line”. Now the dialog and the tab write a space there, and notes that have the sign can be read.

**Fixed: the dialog was wider than a narrow window.**

Saved questions, choices, marks, settings and scores from versions 0.4.0 to 0.8.1 still load, and versions 0.8.0 and 0.8.1 open every question that 0.9.0 saves. A tab for trying is empty there, and its words are back when you install 0.9.0 again only if the tab stayed open. Touch is tested in phone emulation, not on a phone.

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
