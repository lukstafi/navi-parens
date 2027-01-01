/** Adds tags to LaTeX math, so that the typeset output can be related to the source. */
import { isScriptLike, Node, Row } from './mathParser';
import { accents, fonts } from './symbols';

/** What KaTeX turns the tags into. */
export const nodeAttribute = 'data-mmn';
export const rowAttribute = 'data-mmr';
export const emptyAttribute = 'data-mme';
export const pendingAttribute = 'data-mmp';

/** A command which is being entered: displayed, but not in the source. */
export interface Pending {
	row: Row;
	index: number;
	/** Without the backslash. */
	text: string;
}

const breakAfter = new Set(('= < > + - \\leq \\geq \\le \\ge \\neq \\equiv \\sim \\approx \\in \\subset \\subseteq \\to \\mapsto \\Rightarrow ' +
	'\\implies \\iff \\Leftrightarrow \\pm \\cdot \\times \\cup \\cap \\wedge \\vee').split(' '));

function tag(key: string, id: number, content: string, extra = '') {
	return `\\htmlData{${key}=${id}${extra}}{${content}}`;
}

/** Whether KaTeX positions the command based on its argument being a single character. */
function needsPlainArgument(node: Node): boolean {
	return node.kind === 'command' && (accents.has(node.name) || fonts.has(node.name));
}

export function decorate(text: string, root: Row, pending?: Pending): string {
	const isPendingIn = (row: Row) => pending && pending.row === row;

	function pendingSource(): string {
		const name = (pending?.text || '').replace(/[^a-zA-Z*]/g, '');
		// KaTeX has the roman font in all the styles that a text around can have, unlike the typewriter one. See `style.css`.
		return `\\htmlData{mmp=1}{\\textrm{\\textbackslash ${name}}}`;
	}

	function nodeSource(node: Node): string {
		if (node.rows.length === 0) { return text.substring(node.start, node.end); }
		let result = '';
		let at = node.start;
		for (const row of node.rows) {
			result += text.substring(at, row.start) + (row.delimited ? rowSource(row) : `{${rowSource(row)}}`);
			at = row.end;
		}
		return result + text.substring(at, node.end);
	}

	function rowSource(row: Row): string {
		if (row.opaque || row.phantom) { return text.substring(row.start, row.end); }
		const { children } = row;
		const single = children.length === 1 && children[0].kind === 'atom' && !isPendingIn(row);
		if (single && row.parent && needsPlainArgument(row.parent)) { return nodeSource(children[0]); }
		let prefix = '';
		let first = 0;
		// Lines between the rows of a table have to come first in the cell.
		while (first < children.length && children[first].name.endsWith('line') && children[first].kind === 'hidden') {
			prefix += nodeSource(children[first++]) + ' ';
		}
		let result = '';
		for (let index = first; index <= children.length;) {
			let base = '';
			let id = null;
			if (isPendingIn(row) && pending?.index === index) {
				// Scripts after the command are attached to it. Other nodes are separate.
				if (isScriptLike(children[index])) { base = pendingSource(); } else { result += pendingSource(); }
			}
			if (index === children.length) { break; }
			const node = children[index];
			if (!base && !isScriptLike(node)) {
				base = nodeSource(node);
				++index;
				if (node.kind === 'hidden' || node.kind === 'middle') {
					result += base + ' ';
					continue;
				}
				id = node.id;
			}
			let suffixes = '';
			while (isScriptLike(children[index]) && !(isPendingIn(row) && pending?.index === index && id !== null)) {
				id = id ?? children[index].id;
				const suffix = children[index++];
				suffixes += nodeSource(suffix) + (suffix.name.startsWith('\\') ? ' ' : '');
			}
			result += id === null || (single && row.parent) ? base : tag('mmn', id, (base || '{}') + suffixes);
			// KaTeX does not see the operators inside of the tags.
			if (!row.parent && !suffixes && breakAfter.has(base)) { result += '\\allowbreak '; }
		}
		if (!result) {
			return prefix + tag('mmr', row.id, '\\phantom{0}', ',mme=1');
		}
		// KaTeX can break lines only between the top-level parts of a formula.
		if (!row.parent || children.some(child => child.kind === 'middle')) { return prefix + result; }
		return prefix + tag('mmr', row.id, result);
	}

	return rowSource(root);
}
