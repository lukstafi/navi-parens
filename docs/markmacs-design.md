# Markmacs Editor: design

This document records how the _Markmacs Editor_ is meant to work and why. The goal and the roadmap are in the [README](../README.md#the-big-goal-for-v20-the-markmacs-editor). Sections marked _planned_ describe later steps of the roadmap.

## Why not the preview pane

The original idea was to post-process the code shown in the Markdown preview, adding a cursor marker and a scope marker, while the cursor and the edits stay in the source pane. It is a small amount of code, but it sets a low ceiling:

* The preview cannot be clicked or typed into, so it is never more than a picture of the cursor.
* Every cursor movement means rendering the preview again, on VS Code's schedule.
* A 2023 experiment put the markers into the document itself. Moving the cursor became an edit, with consequences for undo, saving and the cursor position.

The alternative that VS Code offers is a [custom text editor](https://code.visualstudio.com/api/extension-guides/custom-editors#custom-text-editor): a webview that is an editor for a regular `TextDocument`. We draw the document, the cursor and the selection ourselves; VS Code provides saving, undo, "dirty" state, and synchronization with other editors of the same file.

Inline decorations in the regular text editor are not sufficient: they cannot lay out two-dimensional formulas as part of the text.

## Source offsets are the model

There is a single model of the document: its text. The state of the editor is the text plus a cursor, where the cursor is an offset in the text. Everything else is derived from it:

```
text ──parse──> formulas, blocks ──decorate──> LaTeX with tags ──KaTeX──> DOM
  ▲                    │                                                   │
  └──── text edits ────┴── cursor stops <──────── measured positions ──────┘
```

The consequence is that files are never reformatted: an editing command computes a small text edit, in the same way a command in a regular text editor does. The alternative, a tree model that gets serialized on each change (as in most WYSIWYG editors, and in math input fields such as MathLive), would normalize the user's LaTeX.

### One offset, several cursor positions

In `x^2`, the offset 3 is both "in the exponent, after 2" and "after the exponent". Braced arguments do not have this problem, and the editor always inserts braces, but existing documents do have unbraced arguments. Therefore a cursor is an offset plus an optional ordinal, which tells apart the positions with the same offset. When typing into an unbraced argument, the edit adds the braces.

## Parsing math

The regular expressions used for navigation in code are not sufficient here, because we need to know the arguments of commands. The math parser produces a tree with source offsets:

* A **row** is a horizontal sequence of nodes. Cursor positions are the gaps between the nodes of a row.
* A **node** is an atom (a letter, `\alpha`), or a structure with one or more rows: a command with arguments, a script, a group, a fence (`\left( \right)`), an environment with cells.

Scripts are separate nodes following their base, as in TeXmacs, rather than containing it. This gives a cursor position between the base and the script: typing there extends the base.

Commands with arguments are listed in a table. An unknown command is an atom.

The parser accepts any input. If the result cannot be rendered, the formula is edited as source, in place.

## From the typeset formula back to the source

KaTeX does not report which part of the output comes from which part of the input. We add this information to its input: each node and row gets wrapped in `\htmlData{...}{...}`, which results in `data-` attributes in the DOM. KaTeX treats these wrappers as transparent when computing the spacing between symbols.

Some wrappers would affect the layout, for example around the base of a script or the argument of an accent, where KaTeX checks for a single character. These are left out, and the position is derived from the neighbors.

KaTeX's `trust` option is enabled only for the tags that the editor adds, not for the same commands coming from the document.

The vertical extent of inline elements in the DOM does not correspond to what is drawn. We use the heights and depths which KaTeX computes, by annotating its output tree before converting it to the DOM.

## The document around the formulas

The text is divided into blocks (paragraphs, headings, lists, code blocks...). The block with the cursor is the **active** block. It is displayed as source, except that the formulas in it remain typeset. The other blocks are rendered with `markdown-it`.

_Planned (Prose):_ the active block will also be rendered, and the cursor will move in the rendered text.

Formulas are found by our own scanner, which also serves the rendering: formulas are replaced by placeholders before the text is passed to `markdown-it`. In this way there is only one opinion on what is a formula.

A formula that is being edited can temporarily break the rules by which formulas are recognized. E.g. an inline formula from which everything has been deleted is `$$`. Therefore the scanner is told where the formula with the cursor is.

## Input

* Plain keys (characters, arrows, `Tab`, `Backspace`, `Enter`) are handled in the webview, without a round trip to the extension.
* Combinations with modifiers are VS Code commands with regular key bindings, active when the Markmacs Editor is focused, so that they can be rebound.
* Text goes through a hidden text area, so that dead keys and input methods work.

A command being entered after `\` is a part of the editor state, not of the document. It is typeset in place, and the document changes only when it is completed.

## Synchronization

The webview applies its edits at once and sends them to the extension, which applies them to the `TextDocument` in order. The extension keeps a copy of the text that the webview has. When the document differs from that copy and no edits are pending, somebody else changed it (undo, the source editor, a file change on disk), and the webview gets the new text. If the two are changed at the same time, the document wins.

## Code structure

| Directory | Contents | Depends on |
|---|---|---|
| `src/extension.ts` | Navigation in code, activation | VS Code |
| `src/markmacs/core/` | Parsing, cursor movement, editing commands, symbol tables, tagging | KaTeX, markdown-it |
| `src/markmacs/webview/` | Displaying, measuring, input | the DOM |
| `src/markmacs/provider.ts` | The custom editor, synchronization | VS Code |

Keeping the core free of VS Code and the DOM means that most behavior is covered by tests that run in milliseconds. In these tests `|` stands for the cursor, e.g. `\frac{a|}{b}`.

## Known limits

* Each keystroke is a separate undo step. Custom text editors have no control over this.
* Multiple cursors are not supported, as in the rest of _Navi Parens_.
