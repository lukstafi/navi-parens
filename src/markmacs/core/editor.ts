/** The state of the editor and the editing commands, independent of how the document is displayed. */
import { ancestors, Cursor, findStop, gapOffset, moveVertically, Stop, stopsInRow, toCursor } from './cursor';
import { blockAt, Formula, formulaAt, FormulaSpan, MarkdownDocument, parseDocument, scan } from './document';
import { isScriptLike, Node, parseMath, Row } from './mathParser';
import {
	commandArguments, complete, completions, environments, keySequences, keySymbols, nextEnvironment, nextStructure, nextSymbol
} from './symbols';

/** Replaces the text from `from` to `to`. */
export interface Edit {
	from: number;
	to: number;
	insert: string;
}

/** What the editor needs to know about the display. Without it, the editor is usable but approximate. */
export interface Display {
	/** Whether the formula can be typeset. Otherwise, it is edited as source. */
	isRenderable(text: string, root: Row, display: boolean): boolean;
	/** The horizontal coordinate of a position inside of the formula with the cursor. */
	horizontal(stop: Stop): number;
	/** The position one line above / below the cursor. */
	vertical(up: boolean): Cursor | null;
}

/** A command being entered. */
export interface PendingCommand {
	/** What has been typed, without the backslash. */
	typed: string;
	candidates: string[];
	/** Selected with `Tab`. */
	choice: number | null;
	/** There is no such command. */
	failed: boolean;
}

export interface Selection {
	from: number;
	to: number;
	/** The row that the selection is a part of, null for the text outside of formulas. */
	row: Row | null;
}

export type Command =
	'left' | 'right' | 'up' | 'down' | 'wordLeft' | 'wordRight' | 'previousScope' | 'nextScope' | 'outBefore' | 'outAfter' |
	'begin' | 'end' | 'documentBegin' | 'documentEnd' | 'selectAll' |
	'backspace' | 'delete' | 'deleteWord' | 'enter' | 'lineBreak' | 'tab' | 'backtab' | 'escape' |
	'fraction' | 'root' | 'displayFormula' | 'inlineFormula';

/** Marks the cursor in the inserted source. */
const mark = '\u0001';

const pairs: Record<string, string> = { '(': ')', '[': ']', '\\{': '\\}' };
const closers = Object.values(pairs);

function endsWithCommand(source: string): boolean { return /\\[a-zA-Z]+$/.test(source) && !/(^|[^\\])(\\\\)+[a-zA-Z]+$/.test(source); }

interface Segmenter { segment(text: string): Iterable<{ segment: string }>; }
const segmenter: Segmenter | null = 'Segmenter' in Intl
	? new (Intl as unknown as { Segmenter: new (locale?: string) => Segmenter }).Segmenter() : null;

/** The length of the user-perceived character before or after the offset. */
function characterLength(text: string, offset: number, before: boolean): number {
	const context = before ? text.substring(Math.max(0, offset - 40), offset) : text.substring(offset, offset + 40);
	if (!context) { return 0; }
	const characters = segmenter ? Array.from(segmenter.segment(context), item => item.segment) : Array.from(context);
	return (before ? characters[characters.length - 1] : characters[0]).length;
}

export class MarkmacsEditor {
	doc: MarkdownDocument;
	cursor: Cursor = { offset: 0 };
	/** The other end of the selection. */
	anchor: Cursor | null = null;
	pending: PendingCommand | null = null;

	constructor(
		text: string, private readonly display: Partial<Display> = {},
		private readonly onEdit: (edit: Edit) => void = () => { }
	) {
		this.doc = this.parse(text);
		this.place({ offset: 0 });
	}

	get text(): string { return this.doc.text; }

	/** The formula with the cursor. */
	get formula(): Formula | null { return formulaAt(this.doc, this.cursor.offset); }

	/** The position of the cursor inside of the formula. */
	get stop(): Stop | null {
		const formula = this.formula;
		return formula && formula.stops[findStop(formula.stops, this.cursor)];
	}

	private parse(text: string, hint?: FormulaSpan | null): MarkdownDocument {
		return parseDocument(text, hint, this.display.isRenderable?.bind(this.display));
	}

	/** Puts the cursor at the position, or at the nearest allowed one. */
	private place(cursor: Cursor) {
		this.cursor = { ...cursor, offset: Math.max(0, Math.min(this.text.length, cursor.offset)) };
		const { stop } = this;
		if (stop) {
			this.cursor = toCursor(stop);
			return;
		}
		// Between the characters of a delimiter.
		const inside = this.doc.formulas.find(formula => formula.start < this.cursor.offset && this.cursor.offset < formula.end);
		if (inside) {
			this.cursor = { offset: this.cursor.offset < inside.innerStart ? inside.start : inside.end };
		}
	}

	/** Whether an insertion is allowed to break a formula, so that it has to be edited as source. */
	private allowMalformed = false;

	/** Changes the text. If the edit is inside of the formula with the cursor, then it remains a formula, unless another
	 * one is given. */
	private apply(edit: Edit, cursor: Cursor, newFormula?: FormulaSpan) {
		const { formula } = this;
		let hint = newFormula;
		if (!hint && formula && formula.innerStart <= edit.from && edit.to <= formula.innerEnd) {
			hint = { ...formula, end: formula.end + edit.insert.length - (edit.to - edit.from) };
		}
		const doc = this.parse(this.text.substring(0, edit.from) + edit.insert + this.text.substring(edit.to), hint);
		if (formula && !formula.raw && edit.insert && !this.allowMalformed && formulaAt(doc, edit.from)?.raw) { return; }
		this.anchor = null;
		this.pending = null;
		this.doc = doc;
		this.place(cursor);
		this.onEdit(edit);
	}

	/** Moves the cursor. */
	moveTo(cursor: Cursor, extend = false) {
		const { formula } = this;
		this.pending = null;
		if (extend) {
			this.anchor = this.anchor || this.cursor;
		} else {
			this.anchor = null;
		}
		const target = { ...cursor };
		if (formula && !(formula.innerStart <= target.offset && target.offset <= formula.innerEnd)) {
			if (!extend && !this.text.substring(formula.innerStart, formula.innerEnd).trim()) {
				// Do not leave an empty formula behind, it would not be recognized as a formula anyway.
				const length = formula.end - formula.start;
				if (target.offset >= formula.end) { target.offset -= length; }
				this.cursor = { offset: formula.start };
				this.apply({ from: formula.start, to: formula.end, insert: '' }, target);
				return;
			}
			// Without the cursor inside, it is a formula only if it follows the rules.
			const next = formulaAt(this.doc, target.offset);
			this.doc = this.parse(this.text, next);
		}
		this.place(target);
	}

	/** Adopts a text that was changed elsewhere. */
	setText(text: string, moveToChange: boolean) {
		const old = this.text;
		if (text === old) { return; }
		let from = 0;
		while (from < old.length && from < text.length && old[from] === text[from]) { ++from; }
		let suffix = 0;
		while (suffix < old.length - from && suffix < text.length - from &&
			old[old.length - 1 - suffix] === text[text.length - 1 - suffix]) { ++suffix; }
		const to = old.length - suffix;
		const delta = text.length - old.length;
		const { formula, cursor } = this;
		let hint: FormulaSpan | null = null;
		if (formula && formula.innerStart <= from && to <= formula.innerEnd) {
			hint = { ...formula, end: formula.end + delta };
		} else if (formula && to <= formula.start) {
			hint = { ...formula, start: formula.start + delta, end: formula.end + delta };
		} else if (formula && from >= formula.end) {
			hint = formula;
		}
		this.anchor = null;
		this.pending = null;
		this.doc = this.parse(text, hint);
		this.place(moveToChange || (from < cursor.offset && cursor.offset < to) ? { offset: to + delta } :
			cursor.offset >= to && to + delta >= 0 && from !== cursor.offset ? { ...cursor, offset: cursor.offset + delta } : cursor);
	}

	/** What is selected: if the ends of the selection are in different parts of a formula, then whole structures. */
	get selection(): Selection | null {
		if (!this.anchor) { return null; }
		const ends = [this.anchor, this.cursor];
		const formulas = ends.map(end => formulaAt(this.doc, end.offset));
		const formula = formulas[0];
		if (formula && formula === formulas[1]) {
			const stops = ends.map(end => formula.stops[findStop(formula.stops, end)]);
			// The path from the stop to the root: each row with the range of positions around the stop.
			const paths = stops.map(stop => [
				{ row: stop.row, from: stop.index, to: stop.index },
				...ancestors(stop.row).map(node => ({ row: node.row, from: node.index, to: node.index + 1 }))
			]);
			for (const one of paths[0]) {
				const other = paths[1].find(step => step.row === one.row);
				if (!other) { continue; }
				const { row } = one;
				const fromIndex = Math.min(one.from, other.from);
				const toIndex = Math.max(one.to, other.to);
				if (fromIndex === toIndex) { return null; }
				return { from: gapOffset(row, fromIndex), to: gapOffset(row, toIndex), row };
			}
			return null;
		}
		const from = Math.min(...ends.map((end, i) => formulas[i]?.start ?? end.offset));
		const to = Math.max(...ends.map((end, i) => formulas[i]?.end ?? end.offset));
		return from === to ? null : { from, to, row: null };
	}

	get selectedText(): string {
		const { selection } = this;
		return selection ? this.text.substring(selection.from, selection.to) : '';
	}

	/** Replaces a part of the row. The mark in the inserted source is the new position of the cursor. */
	private replaceInRow(row: Row, from: number, to: number, insert: string) {
		let left = this.text.substring(row.start, Math.max(row.start, from));
		let right = this.text.substring(to, Math.max(row.end, to));
		let inserted = insert.includes(mark) ? insert : insert + mark;
		if (row.mode === 'math') {
			// Do not leave spaces at the ends: they are not visible, and `$x $` is not a formula.
			if (inserted === mark) {
				if (!right.trim() && !left.includes('\n')) { left = left.trimEnd(); }
				if (!left.trim() && !right.includes('\n')) { right = right.trimStart(); }
				// Do not merge the scripts of what was removed with the preceding ones, e.g. in `x^2y^3`.
				const next = row.children.findIndex(child => child.start >= to);
				const previous = row.children.filter(child => child.end <= from).pop();
				if (next >= 0 && isScriptLike(row.children[next]) && isScriptLike(previous)) { inserted = mark + '{}'; }
			}
			const [before, after] = inserted.split(mark);
			if (endsWithCommand(left) && /^[a-zA-Z]/.test(before + after + right)) {
				if (before) { left += ' '; } else { inserted = mark + ' ' + after; }
			}
			if (endsWithCommand(before) && /^[a-zA-Z]/.test(after + right)) { inserted = before + mark + ' ' + after; }
			if (after && endsWithCommand(after) && /^[a-zA-Z]/.test(right)) { inserted += ' '; }
		}
		let insertion = left + inserted + right;
		if (!row.delimited) { insertion = `{${insertion}}`; }
		// Make the edit as small as possible.
		const edit = { from: row.start, to: Math.max(row.end, to), insert: insertion.replace(mark, '') };
		const offset = edit.from + insertion.indexOf(mark);
		const replaced = this.text.substring(edit.from, edit.to);
		let prefix = 0;
		while (prefix < replaced.length && prefix < edit.insert.length && replaced[prefix] === edit.insert[prefix]) { ++prefix; }
		let suffix = 0;
		while (suffix < replaced.length - prefix && suffix < edit.insert.length - prefix &&
			replaced[replaced.length - 1 - suffix] === edit.insert[edit.insert.length - 1 - suffix]) { ++suffix; }
		this.apply({
			from: edit.from + prefix, to: edit.to - suffix, insert: edit.insert.substring(prefix, edit.insert.length - suffix)
		}, { offset });
	}

	/** Inserts source at the cursor, replacing the selection. */
	private insert(source: string) {
		const { selection, stop } = this;
		if (selection?.row) {
			this.replaceInRow(selection.row, selection.from, selection.to, source);
		} else if (!selection && stop) {
			this.replaceInRow(stop.row, stop.offset, stop.offset, source);
		} else {
			const from = selection?.from ?? this.cursor.offset;
			const to = selection?.to ?? from;
			const marked = source.includes(mark) ? source : source + mark;
			this.apply({ from, to, insert: marked.replace(mark, '') }, { offset: from + marked.indexOf(mark) });
		}
	}

	/** Inserts text as if it was typed. */
	type(text: string) {
		for (const character of text) { this.typeCharacter(character); }
	}

	private typeCharacter(character: string) {
		if (this.pending) {
			if (/[a-zA-Z]/.test(character)) {
				this.updatePending(this.pending.typed + character);
				return;
			}
			if (this.pending.typed === '') {
				// Commands with names that are not letters, e.g. `\{`, `\,`.
				this.pending = null;
				if (character === '{' || character === '}') {
					this.typeCharacter(character);
				} else if (/[,:;!|%#&_$]/.test(character)) {
					this.insert('\\' + character);
				}
				return;
			}
			if (!this.commitPending() || character === ' ') { return; }
		}
		const { stop, selection } = this;
		if (!stop || (selection && !selection.row)) {
			this.typeInText(character);
		} else if (character === '$') {
			this.typeDollarInFormula(stop);
		} else if (stop.row.opaque) {
			// Other characters could break the command.
			if (/[\p{L}\p{N} =<>+\-*/.,!()]/u.test(character)) { this.insert(character); }
		} else if (stop.row.mode === 'raw') {
			this.insert(character);
		} else if (stop.row.mode === 'text') {
			if ('{}%&#_'.includes(character)) { this.insert('\\' + character); } else if (!'\\^~'.includes(character)) { this.insert(character); }
		} else {
			this.typeInMath(character, stop);
		}
	}

	private typeInText(character: string) {
		const { offset } = this.cursor;
		if (character === '$' && !this.wouldBeCode(offset) && this.text[offset - 1] !== '\\') {
			this.insertFormula('$');
		} else {
			this.insert(character);
		}
	}

	/** Whether `$` would be a part of code. This cannot be told from the code before typing, for example in the line after it. */
	private wouldBeCode(offset: number): boolean {
		const text = this.text.substring(0, offset) + '$' + this.text.substring(offset);
		return scan(text).code.some(span => span.start <= offset && offset < span.end);
	}

	private typeDollarInFormula(stop: Stop) {
		const formula = this.formula;
		if (!formula) { return; }
		if (formula.open === '$' && formula.stops.length === 1) {
			// Typing `$$`.
			this.apply({ from: formula.start, to: formula.end, insert: '$$$$' }, { offset: formula.start + 2 },
				{ start: formula.start, end: formula.start + 4, open: '$$', close: '$$', display: true });
		} else if (stop.row.mode === 'text' && stop.row.parent) {
			this.moveTo(this.gap(stop.row.parent.row, stop.row.parent.index + 1));
		} else {
			this.moveTo({ offset: formula.end });
		}
	}

	private insertFormula(delimiter: '$' | '$$') {
		const { selection, formula } = this;
		if (formula) { return; }
		const from = selection?.from ?? this.cursor.offset;
		const to = selection?.to ?? from;
		const content = this.text.substring(from, to).trim();
		if (content.includes('$')) { return; }
		const end = from + 2 * delimiter.length + content.length;
		this.apply({ from, to, insert: delimiter + content + delimiter }, { offset: end - delimiter.length },
			{ start: from, end, open: delimiter, close: delimiter, display: delimiter === '$$' });
	}

	private typeInMath(character: string, stop: Stop) {
		const { row, index } = stop;
		const { selection } = this;
		const previous = selection ? undefined : row.children[index - 1];
		const next = selection ? undefined : row.children[index];
		const source = (node: Node | undefined) => node && node.rows.length === 0 ? this.text.substring(node.start, node.end) : '';

		if (character === '\\') {
			this.pending = { typed: '', candidates: complete(''), choice: null, failed: false };
			return;
		}
		if (character === '^' || character === '_') {
			if (selection) { this.moveTo({ offset: selection.to }); }
			this.insertScript(character);
			return;
		}
		if (character === '&' && row.parent?.cells) {
			this.moveToCell(row, 1);
			return;
		}
		if ((character === '[' || character === ']') && row.parent?.kind === 'command' && this.text[row.start - 1] === '[') {
			// Would end the optional argument.
			return;
		}
		if (character === '\'' && isScriptLike(previous)) {
			let at = index;
			while (at > 0 && row.children[at - 1].kind === 'script') { --at; }
			const offset = gapOffset(row, at);
			this.replaceInRow(row, offset, offset, character + mark);
			return;
		}
		const symbol = character === '{' ? '\\{' : character === '}' ? '\\}' : character;
		if (symbol in pairs) {
			this.insert(symbol + this.selectedText + mark + pairs[symbol]);
			return;
		}
		if (closers.includes(symbol) && next && closers.includes(source(next))) {
			// Also when different, for half-open intervals.
			this.replaceInRow(row, next.start, next.end, symbol);
			return;
		}
		const replacement = keySequences[source(previous)]?.[character];
		if (previous && replacement) {
			this.replaceInRow(row, previous.start, previous.end, replacement);
			return;
		}
		if (character === '.' && previous && source(previous) === '.' && source(row.children[index - 2]) === '.') {
			this.replaceInRow(row, row.children[index - 2].start, previous.end, '\\ldots');
			return;
		}
		this.insert(keySymbols[character] || symbol);
	}

	private insertScript(name: '^' | '_') {
		const { stop } = this;
		if (!stop) { return; }
		const { row, index } = stop;
		let from = index;
		while (isScriptLike(row.children[from - 1])) { --from; }
		let to = index;
		while (isScriptLike(row.children[to])) { ++to; }
		const existing = row.children.slice(from, to).find(node => node.name === name);
		if (existing) {
			this.moveTo(this.edge(existing, false));
		} else {
			// Primes come before other scripts.
			let at = index;
			for (let i = index; i < to; ++i) { if (row.children[i].kind === 'suffix') { at = i + 1; } }
			const offset = gapOffset(row, at);
			this.replaceInRow(row, offset, offset, `${name}{${mark}}`);
		}
	}

	/** The first or the last position inside of the node. */
	private edge(node: Node, first: boolean): Cursor {
		const stops = this.formula?.stops.filter(stop =>
			node.rows.includes(stop.row) || ancestors(stop.row).includes(node)) || [];
		const stop = first ? stops[0] : stops[stops.length - 1];
		return stop ? toCursor(stop) : { offset: first ? node.start : node.end };
	}

	/** The position in the row before the child with the index, or the nearest one that is a stop. */
	private gap(row: Row, index: number): Cursor {
		const stops = this.formula ? stopsInRow(this.formula.stops, row) : [];
		const stop = stops.find(candidate => candidate.index >= index) || stops[stops.length - 1];
		return stop ? toCursor(stop) : { offset: gapOffset(row, index) };
	}

	private moveToCell(row: Row, step: number): boolean {
		const rows = row.parent?.cells?.flat() || [];
		const target = rows[rows.indexOf(row) + step];
		const stop = target && this.formula && stopsInRow(this.formula.stops, target)[0];
		if (stop) { this.moveTo(toCursor(stop)); }
		return !!stop;
	}

	private updatePending(typed: string) {
		this.pending = { typed, candidates: complete(typed), choice: null, failed: false };
	}

	/** The name of the command that would be entered. */
	get pendingName(): string {
		if (!this.pending) { return ''; }
		const { typed, candidates, choice } = this.pending;
		return choice === null ? typed : candidates[choice];
	}

	/** Finishes entering a command. Returns whether successful. */
	commitPending(name = this.pendingName): boolean {
		if (!this.pending) { return false; }
		if (!name) {
			this.pending = null;
			return true;
		}
		const exists = (candidate: string) => completions.includes(candidate) || ('\\' + candidate) in commandArguments ||
			candidate in environments || !!this.display.isRenderable && this.isCommand(candidate);
		const command = exists(name) ? name : this.pending.candidates[0];
		if (!command) {
			this.pending.failed = true;
			return false;
		}
		this.pending = null;
		this.insertCommand(command);
		return true;
	}

	private isCommand(name: string): boolean {
		const source = '\\' + name;
		const probe = parseDocument(`$${source}$`, null, this.display.isRenderable?.bind(this.display));
		return probe.formulas.length === 1 && !probe.formulas[0].raw;
	}

	/** Inserts a symbol or a structure at the cursor. The selection becomes its first argument. */
	insertCommand(name: string) {
		if (this.stop?.row.mode !== 'math') { return; }
		const command = '\\' + name;
		if (this.selection && /[to]/.test(commandArguments[command] || '') && !/^[a-zA-Z0-9 ]+$/.test(this.selectedText)) {
			// Formulas are not allowed in a text.
			this.moveTo({ offset: this.selection.to });
		}
		const selected = this.selectedText;
		if (name === 'left') {
			this.insert(`\\left(${selected}${mark}\\right)`);
		} else if (name in environments && !(command in commandArguments)) {
			const columns = environments[name] === 'r' ? (name === 'array' ? '{cc}' : '{1}') : '';
			this.insert(`\\begin{${name}}${columns} ${selected || ''}${mark} &  \\\\  &  \\end{${name}}`);
		} else if (command in commandArguments) {
			let source = command;
			let filled = !selected;
			let marked = false;
			for (const argument of commandArguments[command]) {
				if (argument === '[') { continue; }
				if (argument === 'd') {
					source += '(';
				} else if (argument === 'r') {
					source += name.includes('color') ? '{red}' : '{1em}';
				} else if (!filled) {
					source += `{${selected}}`;
					filled = true;
				} else {
					source += marked ? '{}' : `{${mark}}`;
					marked = true;
				}
			}
			this.insert(source);
		} else {
			this.insert(command);
		}
	}

	/** Whether it is LaTeX, for example copied from another text in a formula. */
	private isSourceOfText(source: string): boolean {
		const text = `\\text{${source}}`;
		const { root, malformed } = parseMath(text);
		return source.includes('\\') && !malformed && !!this.display.isRenderable?.(text, root, false);
	}

	/** Inserts text from the clipboard. */
	paste(text: string) {
		const { stop, selection } = this;
		let source = text.replace(/\r\n?/g, '\n');
		if (stop && !(selection && !selection.row)) {
			source = source.trim().replace(/^(\$\$?)((?:\\[^]|[^$\\])*)\1$/, '$2').trim();
			if (stop.row.mode !== 'text') {
				source = source.replace(/\\[^]|\$/g, match => match === '$' ? '' : match);
			} else if (!this.isSourceOfText(source)) {
				source = source.replace(/\\[^]|[{}%&#_$]/g, match => match.length > 1 ? match : '\\' + match);
			}
			// Blank lines end a formula.
			source = source.replace(/\n\s*\n/g, '\n');
		}
		if (source) {
			this.allowMalformed = true;
			this.insert(source);
			this.allowMalformed = false;
		}
	}

	deleteSelection(): boolean {
		if (!this.selection) { return false; }
		this.insert('');
		return true;
	}

	/** Executes a command. Returns whether it did anything. */
	execute(command: Command, extend = false): boolean {
		if (this.pending && this.executeInPending(command)) { return true; }
		const before = { text: this.text, cursor: this.cursor, anchor: this.anchor };
		switch (command) {
			case 'left': this.moveHorizontally(-1, extend); break;
			case 'right': this.moveHorizontally(1, extend); break;
			case 'up': this.moveUpDown(true, extend); break;
			case 'down': this.moveUpDown(false, extend); break;
			case 'wordLeft': this.moveByWord(-1, extend); break;
			case 'wordRight': this.moveByWord(1, extend); break;
			case 'previousScope': this.movePastScope(-1, extend); break;
			case 'nextScope': this.movePastScope(1, extend); break;
			case 'outBefore': this.moveOut(-1, extend); break;
			case 'outAfter': this.moveOut(1, extend); break;
			case 'begin': this.moveToEdge(true, extend); break;
			case 'end': this.moveToEdge(false, extend); break;
			case 'documentBegin': this.moveTo({ offset: 0 }, extend); break;
			case 'documentEnd': this.moveTo({ offset: this.text.length }, extend); break;
			case 'selectAll': this.selectAll(); break;
			case 'backspace': this.erase(-1); break;
			case 'delete': this.erase(1); break;
			case 'deleteWord':
				this.deleteWord();
				break;
			case 'enter': this.enter(); break;
			case 'lineBreak': if (this.formula) { this.enter(); } else { this.insert('\n'); } break;
			case 'tab': this.tab(1); break;
			case 'backtab': this.tab(-1); break;
			case 'escape': this.anchor = null; break;
			case 'fraction': this.insertCommand('frac'); break;
			case 'root': this.insertCommand('sqrt'); break;
			case 'inlineFormula': this.insertFormula('$'); break;
			case 'displayFormula': this.insertFormula('$$'); break;
		}
		return before.text !== this.text || before.cursor.offset !== this.cursor.offset ||
			before.cursor.nth !== this.cursor.nth || before.anchor !== this.anchor;
	}

	private executeInPending(command: Command): boolean {
		const pending = this.pending;
		if (!pending) { return false; }
		switch (command) {
			case 'enter': case 'right': this.commitPending(); return true;
			case 'escape': this.pending = null; return true;
			case 'backspace':
				if (pending.typed) { this.updatePending(pending.typed.slice(0, -1)); } else { this.pending = null; }
				return true;
			case 'tab': case 'down': case 'backtab': case 'up': {
				const count = pending.candidates.length;
				if (count > 0) {
					const step = command === 'tab' || command === 'down' ? 1 : -1;
					pending.choice = pending.choice === null ? (step > 0 ? 0 : count - 1) : (pending.choice + step + count) % count;
				}
				return true;
			}
			default: this.pending = null; return false;
		}
	}

	private moveHorizontally(step: 1 | -1, extend: boolean) {
		const { selection, formula, doc } = this;
		if (selection && !extend) {
			this.moveTo({ offset: step < 0 ? selection.from : selection.to });
			return;
		}
		if (formula) {
			const target = formula.stops[findStop(formula.stops, this.cursor) + step];
			this.moveTo(target ? toCursor(target) : { offset: step < 0 ? formula.start : formula.end }, extend);
			return;
		}
		const { offset } = this.cursor;
		const neighbor = doc.formulas.find(other => (step < 0 ? other.end : other.start) === offset);
		if (neighbor) {
			const { stops } = neighbor;
			if (extend) {
				this.moveTo({ offset: step < 0 ? neighbor.start : neighbor.end }, true);
			} else {
				this.moveTo(toCursor(step < 0 ? stops[stops.length - 1] : stops[0]));
			}
			return;
		}
		this.moveTo({ offset: offset + step * characterLength(this.text, offset, step < 0) }, extend);
	}

	private moveUpDown(up: boolean, extend: boolean) {
		const { formula, stop } = this;
		if (formula && stop) {
			const horizontal = this.display.horizontal?.bind(this.display) || ((other: Stop) => other.index);
			const target = moveVertically(formula.stops, stop, up, horizontal);
			if (target) {
				this.moveTo(toCursor(target), extend);
				return;
			}
		}
		const target = this.display.vertical?.(up);
		if (target) { this.moveTo(target, extend); }
	}

	private moveByWord(step: 1 | -1, extend: boolean) {
		const { stop, doc } = this;
		if (stop) {
			const inRow = stopsInRow(this.formula?.stops || [], stop.row);
			const target = inRow[inRow.indexOf(stop) + step];
			if (target) { this.moveTo(toCursor(target), extend); } else { this.moveHorizontally(step, extend); }
			return;
		}
		const { offset } = this.cursor;
		if (doc.formulas.some(formula => (step < 0 ? formula.end : formula.start) === offset)) {
			this.moveHorizontally(step, extend);
			return;
		}
		if (step > 0) {
			const limit = Math.min(...doc.formulas.filter(formula => formula.start > offset).map(formula => formula.start), this.text.length);
			const match = /^[^\p{L}\p{N}_]*[\p{L}\p{M}\p{N}_]*/u.exec(this.text.substring(offset, limit));
			this.moveTo({ offset: offset + (match?.[0].length || 0) }, extend);
		} else {
			const limit = Math.max(...doc.formulas.filter(formula => formula.end < offset).map(formula => formula.end), 0);
			const before = this.text.substring(limit, offset);
			let length = before.length;
			while (length > 0 && !/[\p{L}\p{N}_]/u.test(before[length - 1])) { --length; }
			while (length > 0 && /[\p{L}\p{M}\p{N}_]/u.test(before[length - 1])) { --length; }
			this.moveTo({ offset: limit + length }, extend);
		}
	}

	/** Moves past the next structure in the same row, or past the next formula. */
	private movePastScope(step: 1 | -1, extend: boolean) {
		const { stop, doc, cursor } = this;
		if (stop) {
			const { children } = stop.row;
			for (let index = stop.index + (step < 0 ? -1 : 0); children[index]; index += step) {
				if (children[index].rows.length > 0) {
					this.moveTo(this.gap(stop.row, step < 0 ? index : index + 1), extend);
					return;
				}
			}
			return;
		}
		const formulas = step < 0 ? [...doc.formulas].reverse() : doc.formulas;
		const target = formulas.find(formula => step < 0 ? formula.end <= cursor.offset : formula.start >= cursor.offset);
		if (target) { this.moveTo({ offset: step < 0 ? target.start : target.end }, extend); }
	}

	/** Moves outside of the structure around the cursor. */
	private moveOut(step: 1 | -1, extend: boolean) {
		const { stop, formula } = this;
		if (stop && formula) {
			const node = stop.row.parent;
			if (!node) {
				this.moveTo({ offset: step < 0 ? formula.start : formula.end }, extend);
				return;
			}
			this.moveTo(this.gap(node.row, step < 0 ? node.index : node.index + 1), extend);
			return;
		}
		const { blocks } = this.doc;
		const block = blockAt(this.doc, this.cursor.offset);
		const here = step < 0 ? block.start : block.end;
		const beyond = blocks[blocks.indexOf(block) + step];
		if (this.cursor.offset !== here) {
			this.moveTo({ offset: here }, extend);
		} else if (beyond) {
			this.moveTo({ offset: step < 0 ? beyond.start : beyond.end }, extend);
		}
	}

	private moveToEdge(first: boolean, extend: boolean) {
		const { stop } = this;
		if (stop && this.formula) {
			const stops = stopsInRow(this.formula.stops, stop.row);
			this.moveTo(toCursor(first ? stops[0] : stops[stops.length - 1]), extend);
			return;
		}
		const { offset } = this.cursor;
		if (first) {
			this.moveTo({ offset: this.text.lastIndexOf('\n', offset - 1) + 1 }, extend);
		} else {
			const end = this.text.indexOf('\n', offset);
			this.moveTo({ offset: end < 0 ? this.text.length : end }, extend);
		}
	}

	private selectAll() {
		this.moveTo({ offset: 0 });
		this.moveTo({ offset: this.text.length }, true);
	}

	private erase(step: 1 | -1) {
		if (this.deleteSelection()) { return; }
		const { stop, formula, doc } = this;
		const { offset } = this.cursor;
		if (!stop || !formula) {
			if (doc.formulas.some(other => (step < 0 ? other.end : other.start) === offset)) {
				this.moveHorizontally(step, false);
				return;
			}
			const length = characterLength(this.text, offset, step < 0);
			if (length > 0) {
				const from = step < 0 ? offset - length : offset;
				this.apply({ from, to: from + length, insert: '' }, { offset: from });
			}
			return;
		}
		const { row, index } = stop;
		const node = row.children[step < 0 ? index - 1 : index];
		if (!node) {
			this.eraseStructure(row, step);
		} else if (node.rows.length > 0) {
			this.moveTo(this.edge(node, step > 0));
		} else {
			const opposite = row.children[step < 0 ? index : index - 1];
			const [open, close] = step < 0 ? [node, opposite] : [opposite, node];
			const sourceOf = (bracket: Node | undefined) => bracket ? this.text.substring(bracket.start, bracket.end) : '';
			const isEmptyPair = open && close && pairs[sourceOf(open)] === sourceOf(close);
			if (isEmptyPair) {
				this.replaceInRow(row, open.start, close.end, '');
			} else {
				this.replaceInRow(row, node.start, node.end, '');
			}
		}
	}

	private deleteWord() {
		const { stop } = this;
		if (!this.selection) {
			const inRow = stop ? stopsInRow(this.formula?.stops || [], stop.row) : [];
			if (stop && stop === inRow[inRow.length - 1]) {
				// A selection reaching outside of the row would include all of the structure, also what is before the cursor.
				this.erase(1);
				return;
			}
			this.moveByWord(1, true);
		}
		this.deleteSelection();
	}

	/** Erases from the edge of the row: the structure with the row, if it is empty or can be replaced by its contents. */
	private eraseStructure(row: Row, step: 1 | -1) {
		const { formula } = this;
		const node = row.parent;
		if (!formula) { return; }
		if (!node) {
			this.moveTo({ offset: step < 0 ? formula.start : formula.end });
			return;
		}
		const isEmpty = node.rows.every(inner => inner.children.length === 0);
		if (isEmpty || (node.rows.length === 1 && row.mode === 'math')) {
			const content = this.text.substring(row.start, row.end);
			this.replaceInRow(node.row, node.start, node.end, step < 0 ? mark + content : content + mark);
		} else {
			this.moveHorizontally(step, false);
		}
	}

	private enter() {
		const { formula, selection } = this;
		if (formula && !(selection && !selection.row)) {
			this.moveTo({ offset: formula.end });
			return;
		}
		const { offset } = this.cursor;
		const block = blockAt(this.doc, offset);
		const lineStart = this.text.lastIndexOf('\n', offset - 1) + 1;
		const line = this.text.substring(lineStart, offset);
		const item = block.kind === 'list' && !selection ? /^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/.exec(line) : null;
		if (item) {
			if (!item[7]) {
				// The item is empty: end the list.
				this.apply({ from: lineStart, to: offset, insert: '' }, { offset: lineStart });
				return;
			}
			const marker = item[3] ? `${Number(item[3]) + 1}${item[4]}` : item[2];
			this.insert(`\n${item[1]}${marker}${item[5]}${item[6] ? '[ ] ' : ''}`);
		} else if (block.kind === 'paragraph' || block.kind === 'heading') {
			this.insert('\n\n');
		} else {
			this.insert('\n' + (/^[ \t]*/.exec(line)?.[0] || ''));
		}
	}

	/** Cycles through the variants of what is to the left of the cursor, or goes to the next empty argument. */
	private tab(step: 1 | -1) {
		const { stop, formula } = this;
		if (!stop || !formula) {
			const block = blockAt(this.doc, this.cursor.offset);
			if (block.kind === 'code' && step > 0) { this.insert('\t'); }
			if (block.kind === 'list') { this.indent(step); }
			return;
		}
		const { row, index } = stop;
		const node = row.children[index - 1];
		if (node && row.mode === 'math' && this.cycleVariant(node, step)) { return; }
		const empty = formula.stops.filter(other => other.row.children.length === 0 && other.row !== row);
		const ordered = step > 0 ? empty : [...empty].reverse();
		const target = ordered.find(other => step > 0 ? other.offset > stop.offset : other.offset < stop.offset) || ordered[0];
		if (target) { this.moveTo(toCursor(target)); }
	}

	private indent(step: 1 | -1) {
		const lineStart = this.text.lastIndexOf('\n', this.cursor.offset - 1) + 1;
		const existing = /^ {0,2}/.exec(this.text.substring(lineStart))?.[0].length || 0;
		const edit = step > 0 ? { from: lineStart, to: lineStart, insert: '  ' } : { from: lineStart, to: lineStart + existing, insert: '' };
		const delta = step > 0 ? 2 : -existing;
		if (delta !== 0) { this.apply(edit, { offset: Math.max(lineStart, this.cursor.offset + delta) }); }
	}

	private cycleVariant(node: Node, step: 1 | -1): boolean {
		const { text } = this;
		const source = text.substring(node.start, node.end);
		const symbol = nextSymbol(source, step);
		if (symbol) {
			this.replaceInRow(node.row, node.start, node.end, symbol);
			return true;
		}
		const structure = node.kind === 'command' ? nextStructure(node.name, step) : null;
		if (structure) {
			let rest = source.substring(node.name.length);
			if (/^[a-zA-Z]/.test(rest)) { rest = ' ' + rest; }
			this.replaceInRow(node.row, node.start, node.end, structure + rest);
			return true;
		}
		const environment = node.kind === 'environment' ? nextEnvironment(node.name, step) : null;
		if (environment) {
			const changed = source.replace(/^(\\begin\s*\{)[^}]*/, `$1${environment}`).replace(/[^{]*\}$/, `${environment}}`);
			this.replaceInRow(node.row, node.start, node.end, changed);
			return true;
		}
		if (node.kind === 'fence') {
			// Fixed size brackets.
			const match = /^\\left\s*(\(|\[|\\\{)([^]*)\\right\s*(\)|\]|\\\})$/.exec(source);
			if (match && !node.rows[0].children.some(child => child.kind === 'middle')) {
				this.replaceInRow(node.row, node.start, node.end, match[1] + match[2] + match[3]);
				return true;
			}
			return false;
		}
		if (closers.includes(source)) {
			// Brackets that adapt to their contents.
			let level = 0;
			for (let at = node.index; at >= 0; --at) {
				const bracket = text.substring(node.row.children[at].start, node.row.children[at].end);
				if (closers.includes(bracket)) { ++level; }
				if (bracket in pairs && --level === 0) {
					const open = node.row.children[at];
					const inner = text.substring(open.end, node.start);
					this.replaceInRow(node.row, open.start, node.end, `\\left${bracket}${inner}\\right${source}`);
					return true;
				}
			}
		}
		return false;
	}
}
