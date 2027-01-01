/** Typesets formulas with KaTeX. */
import katex = require('katex');
import { KatexOptions } from 'katex';
import { decorate, Pending } from './decorate';
import { Row } from './mathParser';

const ownAttributes = /^data-mm[nrep]$/;

export function katexOptions(display: boolean): KatexOptions {
	return {
		displayMode: display,
		output: 'html',
		throwOnError: true,
		strict: false,
		maxExpand: 1000,
		maxSize: 100,
		// Only for the tags added by `decorate`, not for what the document contains.
		trust: context => context.command === '\\htmlData' &&
			Object.keys((context as unknown as { attributes: object }).attributes || {}).every(name => ownAttributes.test(name)),
	};
}

/** The output of KaTeX before converting to DOM. */
export interface OutputNode {
	children?: OutputNode[];
	attributes?: Record<string, string>;
	height?: number;
	depth?: number;
	setAttribute?(name: string, value: string): void;
	/** Returns a DOM element. */
	toNode(): unknown;
	toMarkup(): string;
}

export function typeset(text: string, root: Row, display: boolean, pending?: Pending): OutputNode {
	const source = root.mode === 'raw' ? text.substring(root.start, root.end) : decorate(text, root, pending);
	return (katex as unknown as { __renderToDomTree(source: string, options: KatexOptions): OutputNode })
		.__renderToDomTree(source, katexOptions(display));
}

const cache = new Map<string, boolean>();

export function isRenderable(text: string, root: Row, display = true): boolean {
	const source = text.substring(root.start, root.end);
	const key = (display ? '$$' : '$') + source;
	let result = cache.get(key);
	if (result === undefined) {
		try {
			typeset(text, root, display);
			result = true;
		} catch {
			result = false;
		}
		if (cache.size > 5000) { cache.clear(); }
		cache.set(key, result);
	}
	return result;
}
