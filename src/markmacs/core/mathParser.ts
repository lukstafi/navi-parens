/** Parses LaTeX math into a tree with source offsets. Accepts any input. */
import { commandArguments, environments, hiddenCommands } from './symbols';

/** In the `raw` mode, the source is displayed and each character is an atom. */
export type Mode = 'math' | 'text' | 'raw';

/** A horizontal sequence of nodes. Cursor positions are the gaps between the nodes. */
export interface Row {
	id: number;
	start: number;
	end: number;
	children: Node[];
	parent: Node | null;
	mode: Mode;
	/** Whether the row has delimiters of its own. If not, then braces are added when it gets edited. */
	delimited: boolean;
	/** The content cannot be tagged piece by piece. */
	opaque?: boolean;
	/** An artifact of the syntax: what comes after the last `\\` of a table. */
	phantom?: boolean;
}

export type NodeKind =
	/** A symbol. */
	'atom' |
	/** No output at its position. */
	'hidden' |
	/** `'`, `\limits`: belongs to the preceding node. */
	'suffix' |
	/** `^`, `_`: belongs to the preceding node. */
	'script' |
	/** A delimiter that adapts to the surrounding fence. */
	'middle' |
	'command' | 'group' | 'fence' | 'environment';

export interface Node {
	id: number;
	kind: NodeKind;
	/** The command, the character, or the name of the environment. */
	name: string;
	start: number;
	end: number;
	rows: Row[];
	/** The row where the node belongs. */
	row: Row;
	index: number;
	/** For environments, the same rows as in `rows`. */
	cells?: Row[][];
}

export interface ParsedMath {
	root: Row;
	/** The input is not well-formed, or contains something we do not support. */
	malformed: boolean;
}

interface Token {
	kind: 'space' | 'command' | 'char' | 'end';
	text: string;
	start: number;
	end: number;
}

export function isScriptLike(node: Node | undefined): boolean {
	return !!node && (node.kind === 'script' || node.kind === 'suffix');
}

class Parser {
	private pos: number;
	private nextId = 1;
	malformed = false;

	constructor(private readonly text: string, start: number, private readonly end: number) {
		this.pos = start;
	}

	private token(at: number, mode: Mode = 'math'): Token {
		const text = this.text;
		if (at >= this.end) { return { kind: 'end', text: '', start: at, end: at }; }
		const char = text[at];
		let to = at;
		if (/\s/.test(char) || (char === '%' && mode === 'math')) {
			while (to < this.end) {
				if (/\s/.test(text[to])) {
					++to;
				} else if (text[to] === '%' && mode === 'math') {
					while (to < this.end && text[to] !== '\n') { ++to; }
				} else { break; }
			}
			return { kind: 'space', text: text.substring(at, to), start: at, end: to };
		}
		if (char === '\\') {
			to = at + 1;
			while (to < this.end && /[a-zA-Z]/.test(text[to])) { ++to; }
			if (to === at + 1) {
				to = Math.min(this.end, to + 1);
			} else if (text[to] === '*' && to < this.end) {
				const starred = text.substring(at, to + 1);
				if (starred in commandArguments || starred in hiddenCommands) { ++to; }
			}
			return { kind: 'command', text: text.substring(at, to), start: at, end: to };
		}
		to = Math.min(this.end, at + String.fromCodePoint(text.codePointAt(at) ?? 0).length);
		while (to < this.end && /\p{Mark}/u.test(text[to])) { ++to; }
		return { kind: 'char', text: text.substring(at, to), start: at, end: to };
	}

	private peek(mode: Mode = 'math'): Token { return this.token(this.pos, mode); }

	private peekPastSpace(): Token {
		const token = this.peek();
		return token.kind === 'space' ? this.token(token.end) : token;
	}

	newRow(start: number, mode: Mode, parent: Node | null, delimited: boolean): Row {
		return { id: this.nextId++, start, end: start, children: [], parent, mode, delimited };
	}

	private add(row: Row, kind: NodeKind, name: string, start: number): Node {
		const node: Node = {
			id: this.nextId++, kind, name, start, end: this.pos, rows: [], row, index: row.children.length
		};
		row.children.push(node);
		return node;
	}

	/** Parses nodes until `isEnd`, which is not consumed. */
	parseRow(row: Row, isEnd: (token: Token) => boolean) {
		for (; ;) {
			const token = this.peek(row.mode);
			if (token.kind === 'end' || isEnd(token)) { break; }
			if (token.kind === 'space' && row.mode === 'math') {
				this.pos = token.end;
				continue;
			}
			this.parseNode(row, token);
		}
		row.end = this.pos;
	}

	private parseNode(row: Row, token: Token) {
		this.pos = token.end;
		const { text, start } = token;
		if (token.kind === 'command') {
			this.parseCommand(row, text, start);
		} else if (text === '{') {
			const node = this.add(row, 'group', '{', start);
			this.parseBraced(node, row.mode);
			node.end = this.pos;
		} else if (row.mode === 'math' && (text === '^' || text === '_')) {
			const node = this.add(row, 'script', text, start);
			this.parseArgument(node, 'math');
			node.end = this.pos;
		} else if (row.mode === 'math' && text === '\'') {
			this.add(row, 'suffix', text, start);
		} else {
			if (text === '}' || text === '$' || (text === '&' && row.mode === 'math')) { this.malformed = true; }
			this.add(row, 'atom', text, start);
		}
	}

	private parseCommand(row: Row, name: string, start: number) {
		if (name === '\\') { this.malformed = true; }
		if (name === '\\limits' || name === '\\nolimits') {
			this.add(row, 'suffix', name, start);
			return;
		}
		if (name in hiddenCommands) {
			const node = this.add(row, 'hidden', name, start);
			if (hiddenCommands[name] === 'r') { this.skipArgument(); }
			node.end = this.pos;
			return;
		}
		if (name === '\\begin') {
			this.parseEnvironment(row, start);
			return;
		}
		if (name === '\\left') {
			this.parseFence(row, start);
			return;
		}
		if (name === '\\middle' || name === '\\not' || commandArguments[name] === 'd') {
			const argument = this.peekPastSpace();
			if (argument.kind === 'end' || argument.text === '}') { this.malformed = true; } else { this.pos = argument.end; }
			this.add(row, name === '\\middle' ? 'middle' : 'atom', name, start);
			return;
		}
		if (name === '\\end' || name === '\\right' || name === '\\\\' || name === '\\cr') { this.malformed = true; }
		const args = commandArguments[name];
		if (!args) {
			this.add(row, 'atom', name, start);
			return;
		}
		const node = this.add(row, 'command', name, start);
		for (const arg of args) {
			if (arg === '[') {
				this.parseOptional(node);
			} else if (arg === 'r') {
				this.skipArgument();
			} else if (arg === 'o') {
				this.parseOpaque(node);
			} else {
				this.parseArgument(node, arg === 't' ? 'text' : 'math');
			}
		}
		node.end = this.pos;
		// E.g. `\hspace{1em}`.
		if (node.rows.length === 0) { node.kind = 'atom'; }
	}

	/** Parses up to and including the closing brace. The opening one is already consumed. */
	private parseBraced(node: Node, mode: Mode) {
		const row = this.newRow(this.pos, mode, node, true);
		node.rows.push(row);
		this.parseRow(row, token => token.text === '}');
		this.expect('}');
	}

	private expect(text: string) {
		const token = this.peek();
		if (token.text === text) { this.pos = token.end; } else { this.malformed = true; }
	}

	private parseArgument(node: Node, mode: Mode) {
		const token = this.peekPastSpace();
		this.pos = token.start;
		if (token.text === '{') {
			this.pos = token.end;
			this.parseBraced(node, mode);
			return;
		}
		const row = this.newRow(this.pos, mode, node, false);
		node.rows.push(row);
		if (token.kind === 'end' || ['}', '&', '^', '_', '\\\\', '\\right', '\\end'].includes(token.text)) {
			this.malformed = true;
			return;
		}
		this.parseNode(row, token);
		row.end = this.pos;
	}

	private parseOptional(node: Node) {
		const token = this.peekPastSpace();
		if (token.text !== '[') { return; }
		this.pos = token.end;
		const row = this.newRow(this.pos, 'math', node, true);
		node.rows.push(row);
		this.parseRow(row, next => next.text === ']' || next.text === '}');
		this.expect(']');
	}

	/** Returns the range of the braced argument without the braces. */
	private skipArgument(): [number, number] {
		const token = this.peekPastSpace();
		if (token.text !== '{') {
			// E.g. `\kern1em`.
			const dimension = /^\s*[-+]?[\d.]*\s*(?:[a-z]{2})?/.exec(this.text.substring(this.pos, this.end));
			if (!dimension || !dimension[0].trim()) { this.malformed = true; } else { this.pos += dimension[0].length; }
			return [this.pos, this.pos];
		}
		const start = this.pos = token.end;
		for (let level = 1; ;) {
			const next = this.peek();
			if (next.kind === 'end') {
				this.malformed = true;
				return [start, this.pos];
			}
			this.pos = next.end;
			if (next.text === '{') { ++level; }
			if (next.text === '}' && --level === 0) { return [start, next.start]; }
		}
	}

	private parseOpaque(node: Node) {
		if (this.peekPastSpace().text !== '{') {
			this.malformed = true;
			return;
		}
		const [start, end] = this.skipArgument();
		const row = this.newRow(start, 'raw', node, true);
		row.opaque = true;
		node.rows.push(row);
		this.addCharacters(row, start, end);
	}

	addCharacters(row: Row, start: number, end: number) {
		const resume = this.pos;
		for (this.pos = start; this.pos < end;) {
			const at = this.pos;
			const char = String.fromCodePoint(this.text.codePointAt(at) ?? 0);
			this.pos = at + char.length;
			this.add(row, 'atom', char, at);
		}
		row.end = end;
		this.pos = resume;
	}

	private parseFence(row: Row, start: number) {
		const node = this.add(row, 'fence', '\\left', start);
		const open = this.peekPastSpace();
		this.pos = open.end;
		const inner = this.newRow(this.pos, 'math', node, true);
		node.rows.push(inner);
		if (open.kind === 'end') { this.malformed = true; }
		this.parseRow(inner, token => token.text === '\\right' || token.text === '}' || token.text === '\\end');
		if (this.peek().text !== '\\right') {
			this.malformed = true;
		} else {
			this.pos = this.peek().end;
			const close = this.peekPastSpace();
			if (close.kind === 'end' || close.text === '}') { this.malformed = true; }
			this.pos = close.end;
		}
		this.trim(inner);
		node.end = this.pos;
	}

	private parseEnvironment(row: Row, start: number) {
		const node = this.add(row, 'environment', '', start);
		const [nameStart, nameEnd] = this.skipArgument();
		node.name = this.text.substring(nameStart, nameEnd);
		if (!(node.name in environments)) { this.malformed = true; }
		if (this.peek().text === '[') {
			while (!['', ']'].includes(this.peek().text)) { this.pos = this.peek().end; }
			this.expect(']');
		}
		if (environments[node.name] === 'r') { this.skipArgument(); }
		const cells: Row[][] = [[]];
		for (; ;) {
			const cell = this.newRow(this.pos, 'math', node, true);
			cells[cells.length - 1].push(cell);
			node.rows.push(cell);
			this.parseRow(cell, token => ['&', '\\\\', '\\cr', '\\end', '}'].includes(token.text));
			this.trim(cell);
			const token = this.peek();
			if (token.text === '&') {
				this.pos = token.end;
			} else if (token.text === '\\\\' || token.text === '\\cr') {
				this.pos = token.end;
				if (this.text[this.pos] === '[' && this.pos < this.end) {
					while (!['', ']'].includes(this.peek().text)) { this.pos = this.peek().end; }
					this.expect(']');
				}
				cells.push([]);
			} else {
				if (token.text === '\\end') {
					this.pos = token.end;
					const [from, to] = this.skipArgument();
					if (this.text.substring(from, to) !== node.name) { this.malformed = true; }
				} else {
					this.malformed = true;
				}
				break;
			}
		}
		const last = cells[cells.length - 1];
		if (cells.length > 1 && last.length === 1 && last[0].children.every(child => child.name.endsWith('line'))) {
			last[0].phantom = true;
			cells.pop();
		}
		node.cells = cells;
		node.end = this.pos;
	}

	/** Leaves the whitespace next to the delimiters outside of the row. */
	private trim(row: Row) {
		if (row.children.length > 0) {
			row.start = row.children[0].start;
			row.end = row.children[row.children.length - 1].end;
		} else if (row.end > row.start) {
			row.start = row.end = row.start + 1;
		}
	}
}

export function parseMath(text: string, start = 0, end = text.length): ParsedMath {
	const parser = new Parser(text, start, end);
	const root = parser.newRow(start, 'math', null, true);
	parser.parseRow(root, () => false);
	return { root, malformed: parser.malformed };
}

/** The tree for a formula which is edited as source. */
export function parseRaw(text: string, start: number, end: number): ParsedMath {
	const parser = new Parser(text, start, end);
	const root = parser.newRow(start, 'raw', null, true);
	parser.addCharacters(root, start, end);
	return { root, malformed: false };
}
