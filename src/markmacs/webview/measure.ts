/** Where the parts of a typeset formula are on the screen. */
import { Stop } from '../core/cursor';
import { nodeAttribute, pendingAttribute, rowAttribute } from '../core/decorate';
import { Formula } from '../core/document';
import { isScriptLike, Node as MathNode, Row } from '../core/mathParser';
import { OutputNode } from '../core/renderable';

export interface Box { left: number; right: number; top: number; bottom: number; }

/** A box of a line of a formula. */
interface LineBox extends Box {
	baseline: number;
	/** The font size in pixels. */
	size: number;
}

const heightAttribute = 'data-mmh';
const depthAttribute = 'data-mmd';

/** Leaves the heights computed by KaTeX in the attributes of the tagged elements. */
export function annotate(output: OutputNode) {
	if (output.attributes && output.setAttribute &&
		(nodeAttribute in output.attributes || rowAttribute in output.attributes || pendingAttribute in output.attributes)) {
		output.setAttribute(heightAttribute, String(output.height || 0));
		output.setAttribute(depthAttribute, String(output.depth || 0));
	}
	output.children?.forEach(annotate);
}

let ascent: number | null = null;

/** The distance from the top of the box of an inline element to the baseline, relative to the font size. */
function fontAscent(): number {
	if (ascent === null) {
		const probe = document.createElement('div');
		probe.innerHTML = '<span class="katex"><span>x</span><span style="display:inline-block;width:0;height:0"></span></span>';
		probe.style.cssText = 'position:absolute;visibility:hidden';
		document.body.appendChild(probe);
		const [letter, origin] = Array.from(probe.querySelectorAll('.katex > span'));
		ascent = (origin.getBoundingClientRect().bottom - letter.getBoundingClientRect().top) /
			parseFloat(getComputedStyle(letter).fontSize);
		probe.remove();
	}
	return ascent;
}

/** To be called when fonts get loaded. */
export function resetMeasurements() { ascent = null; }

function lineBox(element: Element): LineBox {
	const rect = element.getBoundingClientRect();
	const size = parseFloat(getComputedStyle(element).fontSize);
	const baseline = rect.top + fontAscent() * size;
	const height = Number(element.getAttribute(heightAttribute) ?? 0.7) * size;
	const depth = Number(element.getAttribute(depthAttribute) ?? 0.2) * size;
	return { left: rect.left, right: rect.right, top: baseline - height, bottom: baseline + depth, baseline, size };
}

export function unite<T extends Box>(boxes: T[]): T | null {
	if (boxes.length === 0) { return null; }
	return {
		...boxes[0],
		left: Math.min(...boxes.map(box => box.left)), right: Math.max(...boxes.map(box => box.right)),
		top: Math.min(...boxes.map(box => box.top)), bottom: Math.max(...boxes.map(box => box.bottom)),
	};
}

export class FormulaView {
	private readonly nodes = new Map<number, Element>();
	private readonly rows = new Map<number, Element>();

	constructor(readonly element: HTMLElement, readonly formula: Formula) {
		element.querySelectorAll(`[${nodeAttribute}]`).forEach(node => this.nodes.set(Number(node.getAttribute(nodeAttribute)), node));
		element.querySelectorAll(`[${rowAttribute}]`).forEach(row => this.rows.set(Number(row.getAttribute(rowAttribute)), row));
	}

	get box(): Box {
		const content = this.element.querySelector('.katex-html') || this.element;
		const pieces = Array.from(content.querySelectorAll(':scope > .katex-base')).map(base => base.getBoundingClientRect());
		return unite(pieces.map(({ left, right, top, bottom }) => ({ left, right, top, bottom }))) || this.element.getBoundingClientRect();
	}

	/** The tagged element with the node, which also has its scripts. */
	private groupElement(node: MathNode): Element | undefined {
		let { index } = node;
		const { children } = node.row;
		while (index > 0 && isScriptLike(children[index])) { --index; }
		for (; index < children.length; ++index) {
			const element = this.nodes.get(children[index].id);
			if (element) { return element; }
			if (children[index] === node) { break; }
		}
		return undefined;
	}

	/** Where the base ends and the scripts start. */
	private baseEnd(group: Element): number {
		const own = (selector: string) => Array.from(group.querySelectorAll(selector)).find(
			element => element.parentElement?.closest(`[${nodeAttribute}], [${rowAttribute}]`) === group);
		const scripts = own('.msupsub');
		if (scripts) { return scripts.getBoundingClientRect().left; }
		const operator = own('.op-limits .op-symbol') || own('.op-limits .mop');
		return (operator || group).getBoundingClientRect().right;
	}

	/** The box of a node without its scripts; the box of the exponent for a superscript. */
	nodeBox(node: MathNode): LineBox | null {
		if (node.kind === 'script') { return this.rowBox(node.rows[0]); }
		const element = this.groupElement(node);
		if (!element) {
			// The only symbol in the argument.
			return node.row.children.length === 1 && node.row.parent ? this.rowBox(node.row) : null;
		}
		const box = lineBox(element);
		const hasScripts = isScriptLike(node.row.children[node.index + 1]);
		return hasScripts ? { ...box, right: this.baseEnd(element) } : box;
	}

	rowBox(row: Row): LineBox | null {
		const element = this.rows.get(row.id);
		if (element) { return lineBox(element); }
		const boxes = row.children.map(child => this.nodes.get(child.id)).filter((child): child is Element => !!child).map(lineBox);
		return unite(boxes) || (row.parent ? this.nodeBox(row.parent) : null);
	}

	/** The horizontal position of the cursor. */
	horizontal(stop: Stop): number {
		const { row, index } = stop;
		const { children } = row;
		const previous = children[index - 1];
		const next = children[index];
		const rowBox = this.rowBox(row);
		if (next && isScriptLike(next) && previous && !isScriptLike(previous)) {
			const group = this.groupElement(next);
			if (group) { return this.baseEnd(group); }
		}
		const before = previous && previous.kind !== 'hidden' && this.groupElement(previous);
		if (before) { return before.getBoundingClientRect().right; }
		const after = next && this.groupElement(next);
		if (after) { return after.getBoundingClientRect().left; }
		if (!rowBox) { return this.box.left; }
		// The symbols are not tagged.
		if (children.length === 0) { return (rowBox.left + rowBox.right) / 2; }
		return rowBox.left + (rowBox.right - rowBox.left) * index / children.length;
	}

	/** The box of the cursor, with no width. */
	stopBox(stop: Stop): Box {
		const left = this.horizontal(stop);
		const line = this.rowBox(stop.row);
		if (!line) {
			const { top, bottom } = this.box;
			return { left, right: left, top, bottom };
		}
		// The formula can be broken into several lines.
		const neighbor = stop.row.parent ? null :
			this.groupElement(stop.row.children[stop.index - 1] || stop.row.children[stop.index] || { row: stop.row, index: 0 } as MathNode);
		const { baseline, size } = neighbor ? lineBox(neighbor) : line;
		return { left, right: left, top: baseline - 0.8 * size, bottom: baseline + 0.25 * size };
	}

	pendingBox(): Box | null {
		const element = this.element.querySelector(`[${pendingAttribute}]`);
		return element && lineBox(element);
	}

	/** The position nearest to the point. */
	stopAt(x: number, y: number): Stop {
		let best = this.formula.stops[0];
		let bestDistance = Infinity;
		for (const stop of this.formula.stops) {
			const box = this.stopBox(stop);
			const vertical = Math.max(0, box.top - y, y - box.bottom);
			const distance = Math.hypot(x - box.left, 3 * vertical);
			if (distance < bestDistance) {
				best = stop;
				bestDistance = distance;
			}
		}
		return best;
	}
}
