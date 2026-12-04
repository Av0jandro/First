# Word Book

A dictionary that remembers what you look up, keeps the words you like, and
points out places in your writing where they fit.

Open `dictionary/index.html` in Chrome, Edge, Firefox or Safari. There is nothing
to install. It needs an internet connection to look words up.

## How it works

**Look up.** Type a word and press Enter. You get the pronunciation (with a
recording when there is one), meanings, examples, synonyms and similar words.
Click any synonym to look it up. Every lookup goes into your **Looked up**
list with a count; looking the same word up again within 10 minutes counts once.
Words you've looked up more than once and not saved show up under *Keep coming
back to these?*

**Save to my words.** Press **☆ Save to my words**. You can edit the meaning,
add a note to yourself ("for describing a crowd"), and choose the everyday words
it can stand in for. These start out as the word's synonyms (solid chips) and
related words (dashed chips). Click a chip to switch it off, or add your own.
Misspelled or unknown words get "Did you mean" suggestions, and you can still
save them with your own meaning.

**Write.** Write or paste text. Whenever you've used a word that one of your
saved words could replace, it's highlighted and listed on the right with the
saved word's meaning and your note. Other forms count too: if *cheer* is on the
list, *cheered* and *cheers* are found (you're told to check the ending).
- **Use** swaps it in, keeping capitals. Ctrl+Z / ⌘Z undoes it.
- **Doesn't fit** stops suggesting that word there.
- *Already in this text* lists your saved words you've used.

**My words** lists everything you saved, how many times you've used each one
in writing, and lets you filter, sort (e.g. *Not used yet first*), edit or remove
them.

## Your data

Everything is stored in your browser (local storage), including your draft.
Clearing site data deletes it. Use ⋯ → **Download backup** now and then;
**Restore backup** adds a backup's words on this or another computer.

Definitions come from the [Free Dictionary API](https://dictionaryapi.dev/)
(Wiktionary), synonyms, similar words and spelling suggestions from
[Datamuse](https://www.datamuse.com/api/). Only the word you look up is sent.

## Development

```
dictionary/js/words.js  word forms, dictionary answers, finding fits in a draft (pure, tested)
dictionary/js/app.js    the user interface
```

Tests: `npm test` from the repository root (`tests/dictionary.test.js`).
