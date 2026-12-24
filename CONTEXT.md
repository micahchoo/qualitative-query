# Domain glossary

- **Question**: A saved request to find passages in the vault.
- **Passage**: An original block of text in a source note.
- **Local retrieval**: Finding candidate passages on the device through keywords and, when available, related wording.
- **Candidate**: A passage shortlisted for a question, before Jev checks whether it answers that question.
- **Offer**: What one press of “Check” would send to Jev: passages, question, rules, context and model, as shown on the screen.
- **Check**: The sending of one offer, once, after a press. It ends when it is done, stopped, or no longer true to its offer.
- **Not judged**: A shortlisted passage without a Jev score. It waits for a press.
- **Changed passage**: A passage edited after Jev judged it. It holds its place with the older score, marked, until a new check.
- **Private**: A note that never goes to Jev, because the word private stands in a tag in it, in its properties, or in its folder’s name. A field in the text, such as `private:: true`, is not the mark. It is still searched locally. This is a promise.
- **Held back**: A passage of a note that is not private, and that is recognized to link to a private note or to repeat 8 of its words in a row. This is a help, not a promise: other copies are not recognized.
- **Scope**: The notes that a question looks in: those that fit the lines `folder`, `tag` and `period` of its block. Without these lines, the whole vault except Skip folders. It is not sent, and it is no part of what a score or a choice belongs to.
- **Widen**: To let one view of a question look in the whole vault for now. The note keeps its scope.
- **Date of a note**: Its property `date`, else the date in its name, else its property `created`. A `date` that cannot be read leaves the note without one. Never the time of its file.
- **Selection**: The ordered passages shown for a question, after the reader's choices.
- **Choice**: A reader's decision about a question's passages: include, remove, or place. Kept in the query note.
- **Removed passage**: A match the reader took out of the selection. It is listed, not saved, and can be put back.
- **Saved selection**: A note containing source-linked passages in a fixed order. Passage text updates with its source.
- **Context**: Notes explicitly chosen to help Jev interpret a question.
