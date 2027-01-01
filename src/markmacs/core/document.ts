/** Divides a Markdown document into blocks and formulas. */
import MarkdownIt = require('markdown-it');
import { computeStops, Stop } from './cursor';
import { parseMath, parseRaw, Row } from './mathParser';

export interface Span { start: number; end: number; }

export interface FormulaSpan extends Span {
	open: string;
	close: string;
	display: boolean;
}

export interface Formula extends FormulaSpan {
	/** The part between the delimiters. */
	innerStart: number;
	innerEnd: number;
	root: Row;
	/** Edited as source. */
	raw: boolean;
	stops: Stop[];
}

export type BlockKind = 'paragraph' | 'heading' | 'list' | 'code' | 'quote' | 'table' | 'rule' | 'blank' | 'source';

/** One or more whole lines; the end does not include the last line break. */
export interface Block extends Span {
	kind: BlockKind;
	/** For headings. */
	level: number;
	formulas: Formula[];
}

export interface MarkdownDocument {
	text: string;
	formulas: Formula[];
	blocks: Block[];
	/** Where `$` does not have a special meaning. */
	code: Span[];
	/** Link definitions, for `markdown-it`. */
	env: Record<string, unknown>;
}

const markdown = new MarkdownIt({ html: false, linkify: false });

function lineEnd(text: string, at: number): number {
	const end = text.indexOf('\n', at);
	return end < 0 ? text.length : end;
}

function isEscaped(text: string, at: number): boolean {
	let backslashes = 0;
	while (at - backslashes > 0 && text[at - backslashes - 1] === '\\') { ++backslashes; }
	return backslashes % 2 === 1;
}

/** A block of code, from the start of its first line. */
interface CodeBlock {
	end: number;
	/** Set for blocks which are formulas. */
	formula: FormulaSpan | null;
}

/** Hides the formulas, keeping the number of lines, and without leaving blank lines. */
function maskFormulas(text: string, formulas: FormulaSpan[]): string {
	let masked = '';
	let at = 0;
	for (const formula of formulas) {
		masked += text.substring(at, formula.start) +
			text.substring(formula.start, formula.end).replace(/[^\n]/g, 'x').replace(/\n(?=\n)/g, '\nx');
		at = formula.end;
	}
	return masked + text.substring(at);
}

/** The blocks of code by their starts. What is a block of code depends on the lists and quotations around it, so this is left
 * to `markdown-it`. Only the blocks are parsed, which is fast. The `masked` text has the same lines up to the formulas. */
function findCodeBlocks(text: string, masked: string, from: number): Map<number, CodeBlock> {
	const result = new Map<number, CodeBlock>();
	const tokens: ReturnType<typeof markdown.parse> = [];
	markdown.block.parse(masked.substring(from), markdown, {}, tokens);
	let line = 0;
	let next = from;
	for (const { type, map, markup, info, content } of tokens) {
		if ((type !== 'code_block' && type !== 'fence') || !map) { continue; }
		for (; line < map[0]; ++line) { next = lineEnd(text, next) + 1; }
		const start = next;
		let lastLine = start;
		for (; line < map[1]; ++line) {
			lastLine = next;
			next = lineEnd(text, next) + 1;
		}
		const end = Math.min(next - 1, text.length);
		let formula: FormulaSpan | null = null;
		const isClosed = new RegExp(`^[ \\t>]*${markup[0]}{${markup.length},}[ \\t]*$`).test(text.substring(lastLine, end));
		if (type === 'fence' && info.trim() === 'math' && isClosed && map[1] - map[0] > 2) {
			const open = text.indexOf(markup, start);
			const inner = lineEnd(text, start) + 1;
			const withoutIndent = (lines: string) => lines.replace(/^[ \t]+/gm, '').trim();
			// In a quotation, the lines of the formula would include the quotation marks.
			if (withoutIndent(text.substring(inner, lastLine)) === withoutIndent(content)) {
				formula = {
					start: open, end, display: true,
					open: text.substring(open, inner), close: text.substring(lastLine - 1, end)
				};
			}
		}
		result.set(start, { end, formula });
	}
	return result;
}

/** Finds the formulas. The `hint` is the formula with the cursor: while being edited, it does not need to follow
 * the rules for what is a formula. */
export function scan(text: string, hint?: FormulaSpan | null): { formulas: FormulaSpan[], code: Span[] } {
	const result = scanAround(text, text, hint);
	// Lines of formulas can look like lists, code etc.
	const confusing = result.formulas.filter(({ start, end, open }) =>
		open.startsWith('$') && /\n[ \t]*([-+*>#`~\n]|\d+[.)])/.test(text.substring(start, end)));
	return confusing.length > 0 ? scanAround(text, maskFormulas(text, confusing), hint) : result;
}

function scanAround(text: string, masked: string, hint?: FormulaSpan | null): { formulas: FormulaSpan[], code: Span[] } {
	const formulas: FormulaSpan[] = [];
	const code: Span[] = [];
	const hintValid = hint && hint.end - hint.start >= hint.open.length + hint.close.length &&
		text.startsWith(hint.open, hint.start) && text.substring(hint.end - hint.close.length, hint.end) === hint.close;
	let at = 0;

	const frontMatter = /^---[ \t]*\n(?:[^\n]*\n)*?---[ \t]*(?:\n|$)/.exec(text);
	if (frontMatter) {
		code.push({ start: 0, end: frontMatter[0].length });
		at = frontMatter[0].length;
	}
	const codeBlocks = findCodeBlocks(text, masked, at);

	while (at < text.length) {
		const block = codeBlocks.get(at);
		if (block) {
			if (block.formula) { formulas.push(block.formula); } else { code.push({ start: at, end: block.end }); }
			at = block.end;
			if (at >= text.length) { break; }
		}
		if (hintValid && hint && at === hint.start) {
			formulas.push(hint);
			at = hint.end;
			continue;
		}
		const char = text[at];
		if (char === '\\') {
			// Do not step over a line break: lines have to be recognized.
			at += text[at + 1] === '\n' ? 1 : 2;
		} else if (char === '`') {
			const run = /^`+/.exec(text.substring(at))?.[0] || '`';
			const paragraphEnd = text.substring(at).search(/\n[ \t]*\n/);
			const limit = paragraphEnd < 0 ? text.length : at + paragraphEnd;
			let close = at + run.length;
			for (; close < limit; ++close) {
				if (text[close] !== '`') { continue; }
				const length = /^`+/.exec(text.substring(close))?.[0].length || 1;
				if (length === run.length) { break; }
				close += length - 1;
			}
			if (close < limit) {
				code.push({ start: at, end: close + run.length });
				at = close + run.length;
			} else {
				at += run.length;
			}
		} else if (char === '$') {
			const formula = scanFormula(text, at, hintValid && hint && at < hint.start ? hint.start : text.length);
			if (formula) {
				formulas.push(formula);
				at = formula.end;
			} else {
				at += text[at + 1] === '$' ? 2 : 1;
			}
		} else {
			++at;
		}
	}
	return { formulas, code };
}

function scanFormula(text: string, start: number, limit: number): FormulaSpan | null {
	if (text.startsWith('$$', start)) {
		let close = start + 2;
		do {
			close = text.indexOf('$$', close);
			if (close < 0 || close >= limit) { return null; }
			if (!isEscaped(text, close)) { break; }
			++close;
		} while (true);
		const inner = text.substring(start + 2, close);
		// Lines of a formula inside of a quotation would include the quotation marks.
		if (!inner.trim() || /\n[ \t]*>/.test(inner)) { return null; }
		return { start, end: close + 2, open: '$$', close: '$$', display: true };
	}
	if (/^(\s|$)/.test(text.substring(start + 1, start + 2))) { return null; }
	for (let close = start + 1; close < limit; ++close) {
		const char = text[close];
		if (char === '\\') {
			++close;
		} else if (char === '\n' && /^\n[ \t]*(\n|$)/.test(text.substring(close, close + 200))) {
			return null;
		} else if (char === '$') {
			if (/\s/.test(text[close - 1]) || /\d/.test(text[close + 1] || '')) { return null; }
			return { start, end: close + 1, open: '$', close: '$', display: false };
		}
	}
	return null;
}

const tokenKinds: Record<string, BlockKind> = {
	'paragraph_open': 'paragraph', 'heading_open': 'heading', 'bullet_list_open': 'list', 'ordered_list_open': 'list',
	'fence': 'code', 'code_block': 'code', 'blockquote_open': 'quote', 'table_open': 'table', 'hr': 'rule',
};

function findBlocks(text: string, formulas: Formula[], code: Span[], env: Record<string, unknown>): Block[] {
	const masked = maskFormulas(text, formulas);

	const starts = [0];
	for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) { starts.push(i + 1); }
	const maskedLines = masked.split('\n');
	const blankLine = (line: number) => !maskedLines[line].trim();

	const blocks: Block[] = [];
	const addBlock = (from: number, to: number, kind: BlockKind, level = 0) => {
		const start = starts[from];
		const end = to < starts.length ? starts[to] - 1 : text.length;
		blocks.push({
			start, end, kind, level,
			formulas: formulas.filter(formula => formula.start >= start && formula.end <= end)
		});
	};
	const fillGap = (from: number, to: number) => {
		while (from < to) {
			let next = from + 1;
			while (next < to && blankLine(next) === blankLine(from)) { ++next; }
			addBlock(from, next, blankLine(from) ? 'blank' : 'source');
			from = next;
		}
	};
	let line = 0;
	if (code.length > 0 && code[0].start === 0 && /^---[ \t]*\n/.test(text)) {
		while (line < starts.length && starts[line] < code[0].end) { ++line; }
		addBlock(0, line, 'source');
	}
	for (const token of markdown.parse(masked, env)) {
		if (token.level !== 0 || token.nesting < 0 || !token.map) { continue; }
		const from = token.map[0];
		let to = token.map[1];
		if (from < line) { continue; }
		while (to > from + 1 && blankLine(to - 1)) { --to; }
		fillGap(line, from);
		addBlock(from, to, tokenKinds[token.type] || 'source', token.type === 'heading_open' ? Number(token.tag[1]) : 0);
		line = to;
	}
	fillGap(line, starts.length);
	return blocks;
}

export function parseDocument(
	text: string, hint?: FormulaSpan | null, isRenderable: (text: string, root: Row, display: boolean) => boolean = () => true
): MarkdownDocument {
	const { formulas: spans, code } = scan(text, hint);
	const formulas = spans.map((span): Formula => {
		const innerStart = span.start + span.open.length;
		const innerEnd = span.end - span.close.length;
		const { root, malformed } = parseMath(text, innerStart, innerEnd);
		const raw = malformed || !isRenderable(text, root, span.display);
		const finalRoot = raw ? parseRaw(text, innerStart, innerEnd).root : root;
		return { ...span, innerStart, innerEnd, root: finalRoot, raw, stops: computeStops(finalRoot) };
	});
	const env = {};
	return { text, formulas, code, env, blocks: findBlocks(text, formulas, code, env) };
}

/** The formula such that the offset is between its delimiters. */
export function formulaAt(doc: MarkdownDocument, offset: number): Formula | null {
	return doc.formulas.find(formula => formula.innerStart <= offset && offset <= formula.innerEnd) || null;
}

export function blockAt(doc: MarkdownDocument, offset: number): Block {
	return doc.blocks.find(block => offset <= block.end) || doc.blocks[doc.blocks.length - 1];
}

const placeholder = /\uE000(\d+)\uE001/g;

/** Renders a block to HTML, with the formulas replaced by the results of `formulaHtml`. */
export function renderBlock(doc: MarkdownDocument, block: Block, formulaHtml: (index: number) => string): string {
	let source = '';
	let at = block.start;
	block.formulas.forEach((formula, index) => {
		source += doc.text.substring(at, formula.start) + `\uE000${index}\uE001`;
		at = formula.end;
	});
	source += doc.text.substring(at, block.end);
	return markdown.render(source, doc.env).replace(placeholder, (_, index) => formulaHtml(Number(index)));
}
