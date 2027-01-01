# navi-parens README

[Navi Parens in the Open VSX Registry](https://open-vsx.org/extension/lukstafi/navi-parens)

_Navi Parens_ is a Visual Studio Code extension that provides structured code navigation similar to what's available in Emacs.
It also provides additional key bindings for moving the cursor without "fingers leaving the home row".

The goal for version 2.0 is the _Markmacs Editor_: a structured WYSIWYG editor for Markdown with LaTeX math, with the user experience of [TeXmacs](https://www.texmacs.org), inside VS Code. It is under development; see [the plan](#the-big-goal-for-v20-the-markmacs-editor) below and the [design document](docs/markmacs-design.md).

## Keywords

VSCode, Structured Code Navigation, Emacs S-Expressions, Atom Block Travel, Jump, Selection, Keymaps, Key Shortcuts, Home Row Cursor Movement, LaTeX, WYSIWYG, TeXmacs

## Navi Parens

### Overview

_Navi Parens_ provides commands for moving the cursor around smoothly from the innermost parentheses to the outermost code blocks and in between. It also offers keybindings centered around the `J, K, L, I` keys and the `Alt` modifier. E.g. moves of the cursor: `Alt+J` one character left, `Ctrl+Alt+J` one scope left, `Alt+K` one line up, `Ctrl+Alt+K` to outside the beginning of the scope around the cursor.

![Overview](animations/overview.gif)
* Activates the extension.
* Navigates in `SEM` mode across functions.
* Navigates in `SEM/JTB` mode within function.
* Switches to `IND`, navigates within function.
* Navigates across functions.
* Switches to `RAW` to demonstrate navigating within docu-comments.

### Features

Commands:
* `goPastNextScope`: `ctrl+alt+l` Go past the next same-level closing bracket/scope
* `goPastPreviousScope`: `ctrl+alt+j` Go to the previous same-level opening bracket/scope
* `goToUpScope`: `ctrl+alt+i` Go outside the opening of the current level
* `goToDownScope`: `ctrl+alt+k` Go outside the closing of the current level
* `goToBeginScope`: `ctrl+alt+a` Go near the opening of the current level but stay inside scope
* `goToEndScope`: `ctrl+alt+e` Go near the closing of the current level but stay inside scope
* `goToPreviousEmptyLine`: `ctrl+alt+h` Go to the previous line with only whitespace (or empty)
* `goToNextEmptyLine`: `ctrl+alt+;` Go to the next line with only whitespace (or empty)
* `selectToNextScope`: `shift+ctrl+alt+l` Select past the next same-level closing bracket/scope
* `selectToPreviousScope`: `shift+ctrl+alt+j` Select to the previous same-level opening bracket/scope
* `selectToUpScope`: `shift+ctrl+alt+i` Select till outside the opening of the current level
* `selectToDownScope`: `shift+ctrl+alt+k` Select till outside the closing of the current level
* `selectToBeginScope`: `shift+ctrl+alt+a` Select to near the opening of the current level but stay inside scope
* `selectToEndScope`: `shift+ctrl+alt+e` Select to near the closing of the current level but stay inside scope
* `selectToPreviousEmptyLine`: `shift+ctrl+alt+h` Select to the previous line with only whitespace (or empty)
* `selectToNextEmptyLine`: `shift+ctrl+alt+;` Select to the next line with only whitespace (or empty)
* `cycleBracketScopeMode`: `ctrl+alt+p` Cycle through the bracket scope logic (`ctrl+shift+\`, delimiter counting, none)
* `cycleBlockScopeMode`: `shift+ctrl+alt+p` Cycle through block scope logic (symbols, indentation, none)
* `goPastNextWord`: `alt+;` Go past the curent/next word, ignoring language-specific rules
* `goPastPreviousWord`: `alt+h` Go past the previous word / beginning of current, ignoring language-specific rules
* `selectPastNextWord`: `shift+alt+;` Select past the current/next word, ignoring language-specific rules
* `selectPastPreviousWord`: `shift+alt+h` Select past the previous word / beginning of current, ignoring language-specific rules
* `toggleMarkmacsMode`: `ctrl+alt+n` Turn on / off cursor and scope visualization for LaTeX and Mermaid
* `goRightOverDelims`: `alt+l` Go right one character/separator/delimiter, i.e. skip over recognized delimiters
* `goLeftOverDelims`: `alt+j` Go left one character/separator/delimiter, i.e. skip over recognized delimiters
* `goUpOneLiner`: MM/`alt+i` Go left / up at least `oneLinerMin` characters, stopping on a scope boundary; binding to `alt+i` activated by `ctrl+alt+n`
* `goDownOneLiner`: MM/`alt+k` Go right / down at least `oneLinerMin` characters, stopping on a scope boundary; binding to `alt+k` activated by `ctrl+alt+n`
* `goBeginScopeOrArg`: `alt+a` Go near the opening of the current scope or argument
* `goEndScopeOrArg`: `alt+e` Go near the closing of the current scope or argument
* `selectRightOverDelims`: `shift+alt+l` Like `goRightOverDelims`, but extend the selection
* `selectLeftOverDelims`: `shift+alt+j` Like `goLeftOverDelims`, but extend the selection
* `selectUpOneLiner`: MM/`shift+alt+i` Like `goUpOneLiner`, but extend the selection
* `selectDownOneLiner`: MM/`shift+alt+k` Like `goDownOneLiner`, but extend the selection
* `selectBeginScopeOrArg`: `shift+alt+a` Like `goBeginScopeOrArg`, but extend the selection
* `selectEndScopeOrArg`: `shift+alt+e` Like `goEndScopeOrArg`, but extend the selection
* `toggleMarkmacsMode`: `ctrl+alt+n` Enable/disable Markmacs Mode, which is tailored for LaTeX and changes the behavior of the `alt+i`, `alt+k`, `alt+j`, `alt+l` bindings/commands.

The meaning of "near the beginning/end of a scope" is mode-specific.

Extra key bindings:
* `insertCursorAtEndOfEachLineSelected`: rebound from `shift+alt+i` to `shift+alt+p`
* `cursorRight`: `alt+l`
* `cursorLeft`: `alt+j`
* `cursorUp`, NoMM/`alt-i`, `list.focusUp`, `selectPrevCodeAction`, `selectPrevSuggestion`, `selectPrevParameterHint`: `alt+i`
* `cursorDown`, NoMM/`alt-k`, `list.focusDown`, `selectNextCodeAction`, `selectNextSuggestion`, `selectNextParameterHint`: `alt+k`
* `cursorHome`: `alt+a`
* `cursorEnd`: `alt+e`
* `cursorRightSelect`: `shift+alt+l`
* `cursorLeftSelect`: `shift+alt+j`
* `cursorUpSelect`: NoMM/`shift+alt+i`
* `cursorDownSelect`: NoMM/`shift+alt+k`
* `cursorHomeSelect`: `shift+alt+a`
* `cursorEndSelect`: `shift+alt+e`
* `deleteRight`: `alt+d`
* `deleteWordRight`: `ctrl+alt+d`

I suggest mapping `Caps Lock` to `alt` (rather than `ctrl`) to facilitate using the above bindings.

_Navi Parens_ combines two sources of structure information:
* Brackets, braces, parentheses.
* Code blocks.

Each of the sources comes in two variants.
* The bracket scopes come from either a judicious use of the built-in `Go to Bracket` command, or just looking for the delimiters.
* The block scopes come from either semantic symbol providers, as in the outline view, where the corresponding scope is the full range of a definition; or from indentation.

An indentation scope comprises a less-indented line followed by at least one more-indented line. The first, less-indented line is a big opening delimiter for the indentation scope: none of it is inside the scope, and only the first non-whitespace position and earlier are outside the scope. The closing delimiter is the whitespace from the end of the last indented line to before the first non-whitespace position of the less-indented following line. Currently, if there is an empty line at the end of an indentation scope, the `Go Past Next Scope` and `Go To Down Scope` commands put the cursor there.

The `Raw` mode for bracket scopes is useful as it enables navigating within comments or string literals, and does not cause "jitter" like the `JumpToBracket` mode does. However, it is less reliable since it will count brackets even if they were not intended as delimiters.

### Some use cases

First _Navi Parens_-specific command activates the scope navigation modes indicator.

![activation](animations/activation.gif)

Navigation with `Semantic` mode.

![Semantic](animations/semantic.gif)

Navigation with `Indentation` mode.

![Indentation](animations/indentation.gif)

Navigation with `Jump To Bracket` with block modes disabled.

![Jump To Bracket bracket scope mode](animations/jumptobracket.gif)

Navigation with `Raw` bracket mode.

![Raw bracket scope mode](animations/rawbrackets.gif)

## The big goal for v2.0: the Markmacs Editor

> **Status:** the first step of the roadmap is implemented, and is not part of a release yet; see [how to use it](#using-the-markmacs-editor). It is separate from _Markmacs Mode_ (`ctrl+alt+n`), which is LaTeX-aware cursor navigation in the regular text editor.

The _Markmacs Editor_ aims to be a clone of TeXmacs at the level of user experience: you edit the typeset document directly, and the structure of the formulas is what you navigate and manipulate. The documents remain ordinary Markdown files with LaTeX math.

An earlier version of this plan was to highlight the cursor position inside of a preview pane, while the editing would happen in the source pane. The new plan is more ambitious: the typeset view is itself the editor. You click in it, type in it, and it has its own cursor.

### Using the Markmacs Editor

Open a Markdown file and press `shift+ctrl+alt+n`, or the button in the title of the editor. The same switches back to the source, keeping the position.

Typing in a formula:

| Keys | Result |
|---|---|
| `$` | Starts a formula, or leaves the current one. `$$` starts a display formula. |
| `^`, `_` | Superscript, subscript. Leave them with `→`, or `ctrl+alt+k`. |
| `\`_name_ | Enters a command. `Tab` and the arrows select a completion; `Enter`, `Space` or a symbol finish. `Esc` cancels. |
| `Tab`, `shift+Tab` | Cycles through the variants of the symbol or the structure to the left of the cursor. If it has none, goes to the next empty argument. |
| `alt+f`, `alt+s` | Fraction, square root; of the selection, if any. |
| `ctrl+alt+f` | Display formula. |
| `->` `=>` `<=` `<=>` `>=` `/=` `:=` `...` | $\to$ $\Rightarrow$ $\leq$ $\Leftrightarrow$ $\geq$ $\neq$ $\coloneqq$ $\ldots$ |
| `Space` | A thin space. `Tab` makes it wider. |
| `&` | In a matrix: the next cell. Otherwise $\wedge$. |
| `Backspace` | After a structure: goes inside. At the beginning of an argument: removes the structure, if it is empty or has only one argument. |

Moving around: the arrow keys, and the same key bindings as for code. With `shift`, they extend the selection.

| Keys | In a formula | In the text |
|---|---|---|
| `alt+j`, `alt+l` | Previous, next position | Character |
| `alt+i`, `alt+k` | Up, down: between the numerator and the denominator, rows, scripts, lines | Line |
| `alt+h`, `alt+;` | Previous, next symbol in the same argument | Word |
| `alt+a`, `alt+e` | Beginning, end of the argument | Beginning, end of the line |
| `ctrl+alt+j`, `ctrl+alt+l` | Past the previous, next structure | Past the previous, next formula |
| `ctrl+alt+i`, `ctrl+alt+k` | Outside of the structure: before, after | Beginning, end of the paragraph |

### Principles

* **The file is the source of truth.** The Markmacs Editor is a view of a regular VS Code text document. Saving, undo, version control, and a side-by-side source editor work as usual.
* **Your source is not reformatted.** Every action is a small text edit at the place where you are editing. There is no export step that normalizes the rest of the file.
* **Formulas are always well-formed.** Structures are inserted whole, with placeholders to fill in, so the math keeps being typeset as you type.
* **The source is always within reach.** Whatever cannot be edited visually can be edited as source, in place.
* **Navi Parens navigation carries over.** The `J, K, L, I` key bindings have the same meaning for the typeset structures as they have for the scopes in code.

### Roadmap

1. **Math.** A cursor inside typeset formulas, boxes around the structures that enclose the cursor, typing, fractions / scripts / roots, cycling through variants of a symbol with `Tab`, entering commands with `\`. The text around the formulas is rendered, and turns into source when the cursor enters it.
2. **Structure.** Growing matrices and tables in all directions, structured selection, copy and paste of structures.
3. **Prose.** Editing headings, lists and emphasis in place, without seeing the Markdown markup.
4. **More formats.** Structured editing of [Mermaid](https://mermaid.js.org) diagrams: adding siblings, children and parents. LaTeX documents.

### What is out of scope

* Page layout with the typographic quality of TeX.
* Arbitrary LaTeX packages. Formulas are rendered by [KaTeX](https://katex.org); what it does not support is shown as source.
* TeXmacs features beyond editing documents: sessions with computer algebra systems, the drawing tool, the `.tm` format.

### What it takes from TeXmacs

* `Tab` cycles through the variants of what is to the left of the cursor. E.g. $S$ -> $\Sigma$ -> $\sum$ -> $S$; $P$ -> $\Pi$ -> $\prod$ -> $P$; $f$ -> $\phi$ -> $\varphi$ -> $f$...
* `\` starts entering a command, displayed in place and completed as you type.
* Sequences of keys that look like a symbol enter the symbol, e.g. `-` `>` for $\to$ and `<` `=` for $\le$.
* Boxes around the structures that enclose the cursor, so that you always know where you are in a formula.
* Empty arguments are displayed as placeholders.

You can [sponsor the development of Navi Parens](https://github.com/sponsors/lukstafi).

## Extension Settings

This extension contributes the following settings:

* `navi-parens.rebind`: How to deal with the `shift+alt+i` binding conflict.
  * Defaults to `true`.
  * If `true`:
    * rebind `insertCursorAtEndOfEachLineSelected` from `shift+alt+i` to `shift+alt+p`
    * bind `cursorUpSelect` to `shift+alt+i`
    * do not make bindings for `ctrl+alt+o`.
  * If `false`:
    * bind `cursorUpSelect` to `ctrl+shift+alt+o`
    * bind `cursorUp` to both `alt+i` and `ctrl+alt+o`.
* `navi-parens.blockScopeMode`: an enum selecting where the non-bracket structure information comes from.
  * `Semantic`: the semantic analyzers integrated with VSCode. The default.
  * `Indentation`: _Navi Parens_ constructs symbols based on indentation. Details below.
  * `None`: same behavior as if there were no symbol definitions in text.
  * `ctrl+shift+alt+p` toggles between `Semantic` and `Indentation`.
* `navi-parens.bracketScopeMode`: an enum selecting how to get the bracket structure information.
  * `JumpToBracket`: uses `editor.action.jumpToBracket` (i.e. `ctrl+shift+\`). The default.
  * `Raw`: only the bracket characters are considered, without context.
  * `ctrl+shift+alt+p` toggles between `Semantic` and `Raw`.
* `navi-parens.separatorsNoMM`: The separators for commands like `goBeginScopeOrArg`, `goUpOneLiner` when not in Markmacs Mode.
  * Defaults to `[",", ";", "/[^a-zA-Z0-9]let /"]`.
  * Can be language specific.
* `navi-parens.closingBracketsRaw`: the closing delimiters for the `Raw` `bracketScopeMode`.
  * Defaults to `[" *)", ")", "]", "}", "</p>", "</div>"]`.
  * Can be language specific.
* `navi-parens.openingBracketsRaw`: the opening delimiters for the `Raw` `bracketScopeMode`.
  * Defaults to `["(* ", "(", "[", "{", "<p>", "<div"]`.
  * Can be language specific.
* `navi-parens.separatorsMM`: The separators for commands like `goBeginScopeOrArg`, `goUpOneLiner` when in Markmacs Mode.
  * Defaults to `["////", "&", "}{"]` -- which is specifically (and only) useful in LaTeX.
  * Can be language specific.
* `navi-parens.pastWordRegex`: the regular expression defining words by which the `alt+h`/`alt+;` commands navigate.
  * Defaults to `"\\p{General_Category=Letter}|[0-9]|_"`.
  * Can be language specific.



## Technical Details

See [integration tests `Extension Test Suite`](src/test/suite/extension.test.ts) for diverse behavior examples. In tests, the character `@` stands for initial cursor position, and `^` for resulting cursor position. The test names starting with `'Tricky syntax navigation:'` indicate cases where there is no unique best or most logical navigation behavior. For such cases, the behavior of _Navi Parens_ should be one that fits well in general, but might get changed if further usability corner cases arise.

_Navi Parens_ will not perform an action when it does not make logical sense, e.g. there is no outer scope to jump out of, or there is no next/previous scope within the current scope to go to the end of (even if there are more scopes outside of the current scope). This design is intentional, so that you can quickly repeat a command until you get stuck, where you can make a navigational decision (e.g. whether to leave the current scope).

One context where the current behavior might be a bit limiting is when the cursor is placed at the header line of an indentation scope, but not at the beginning of it. Jumping past next scope will find a scope nested inside the subsequent more-indented lines, rather than jumping to the end of the indentation scope. However, jumping down out of the scope will also not jump to the end of the indentation scope, instead it will jump to outside of an encompassing scope (if any). One way to conceptualize this is to think of the header line of an indentation scope as a multi-character block scope delimiter. A position inside a delimiter is neither fully inside, nor fully outside the delimited scope.

Currently, multiple cursors are not supported. It's unlikely that I'll add multiple cursors handling, unless other users ask for it.

_Navi Parens_ ignores defined-symbols that are out-of-order with respect to the syntactic structure, e.g. Python class field definitions inside methods.

If _Navi Parens_ logs assertion failure, maybe the language has delimiters other than those in the configuration.

Some _Navi Parens_ commands will misbehave if they are executed before a document editor is fully initialized. Specifically, the `Semantic` and `JumpToBrackets` modes require the corresponding initializations, while the `Indentation` and `Raw` modes are good-to-go right away since they only look at the text of a document.

Whitespace-only lines are ignored in computing indentation scopes, which might lead to undesired behavior when you navigate out of a newly-opened line.

To run the tests from the command line: `npm test`.

## Release Notes

See the [changelog] for a detailed list of features and changes!

The main/only feature that is still missing is multiple cursors support.

### 0.9

Initial release of _Navi Parens_.

### 0.9.9

* Bug fixes, yay! And simpler code.
* When the block scope and the brackets scope are non-containing overlapping, consistently prefer the farther-out target position.
* Optimization: don't invalidate Jump-To-Bracket cache on block mode change.
* More Emacs-inspired key bindings: delete `alt+d`, delete word `ctrl+alt+d`.

### 1.0.0

* Bug fixes. No, this time for real. Better test coverage with enforced tests.
* Make the Navi-Parens-bound "move past next/previous word" consistently move past an alphanumeric word, rather than using the built-in `ctrl+rightArrow` / `ctrl+leftArrow` functionality.

### 1.0.1

* Marketplace tags for more discoverability.

### 1.1.0

* Multicharacter delimiters for the RAW brackets mode!
* Improvements to the Indentation block mode navigation.

### 1.2.0

* Bug fix in multicharacter delimiters handling.
* Improved interaction of indentation scopes and brackets scopes: when a brackets scope is intersected by the endpoint of an indentation scope, use the brackets scope for the target position.

### 1.2.1

* Clears out pending issues.
* Includes OCaml array delimiters in defaults.

### 1.2.3

* Fixes to handling indentation scopes that touch beginning/end-of-document.
* Special-case behavior where the cursor is at the start of the indentation header line.

### 1.3.0

* Introduces _Markmacs Mode_ with extra support for navigating LaTeX.
* Fixes tricky multicharacter delimiter handling.
* Includes LaTeX matrix and equation environment delimiters in defaults.
* Next character, previous character commands that skip over multicharacter delimiters.

### 1.3.1

Emergency release fixing a performance regression.

[changelog]: https://marketplace.visualstudio.com/items/lukstafi.navi-parens/changelog
