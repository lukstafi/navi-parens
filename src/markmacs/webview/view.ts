/** Displays the document: the block with the cursor as source with typeset formulas, other blocks as rendered Markdown. */
import { Cursor, findStop, toCursor } from '../core/cursor';
import { Pending } from '../core/decorate';
import { Block, blockAt, Formula, MarkdownDocument, renderBlock } from '../core/document';
import { MarkmacsEditor } from '../core/editor';
import { ancestors } from '../core/cursor';
import { katexOptions, typeset } from '../core/renderable';
import { annotate, Box, FormulaView, unite } from './measure';
import katex = require('katex');

interface BlockView {
	key: string;
	element: HTMLElement;
	/** The source displayed in the active block. */
	texts: { node: Text, start: number, end: number }[];
	formulas: FormulaView[];
}

function toBox(rect: DOMRect): Box { return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }; }

export class DocumentView {
	private views: BlockView[] = [];
	private readonly overlay = document.createElement('div');
	private readonly caret = document.createElement('div');

	constructor(private readonly container: HTMLElement, private readonly editor: MarkmacsEditor) {
		this.overlay.className = 'overlay';
		this.caret.className = 'caret';
	}

	private get doc(): MarkdownDocument { return this.editor.doc; }

	get activeBlock(): Block { return blockAt(this.doc, this.editor.cursor.offset); }

	private get activeView(): BlockView { return this.views[this.doc.blocks.indexOf(this.activeBlock)]; }

	private viewOf(formula: Formula | null): FormulaView | null {
		if (!formula) { return null; }
		const index = this.doc.blocks.findIndex(block => block.formulas.includes(formula));
		return this.views[index]?.formulas[this.doc.blocks[index].formulas.indexOf(formula)] || null;
	}

	/** Updates the blocks that have changed. */
	render() {
		const { doc, editor } = this;
		const active = this.activeBlock;
		const links = JSON.stringify(doc.env);
		const pendingKey = editor.pending ? `${editor.pendingName} ${editor.cursor.offset} ${editor.cursor.nth}` : '';
		const keys = doc.blocks.map(block => {
			const source = doc.text.substring(block.start, block.end);
			// A formula can be a formula only because of the cursor inside of it.
			const formulas = block.formulas.map(formula => `${formula.start - block.start}-${formula.end - block.start}`).join();
			return [block === active ? `active ${pendingKey}` : 'rendered', block.kind, block.level, formulas, block === active ? '' : links, source].join('\n');
		});
		let prefix = 0;
		while (prefix < keys.length && prefix < this.views.length && this.views[prefix].key === keys[prefix]) { ++prefix; }
		let suffix = 0;
		while (suffix < keys.length - prefix && suffix < this.views.length - prefix &&
			this.views[this.views.length - 1 - suffix].key === keys[keys.length - 1 - suffix]) { ++suffix; }
		const next = this.views[this.views.length - suffix]?.element || null;
		this.views.slice(prefix, this.views.length - suffix).forEach(view => view.element.remove());
		const added = keys.slice(prefix, keys.length - suffix).map((key, index) => {
			const block = doc.blocks[prefix + index];
			const view = block === active ? this.sourceView(key, block) : this.renderedView(key, block);
			this.container.insertBefore(view.element, next);
			return view;
		});
		this.views.splice(prefix, this.views.length - suffix - prefix, ...added);
		// The blocks that were kept: the same contents, possibly at another offset.
		this.views.forEach((view, index) => {
			const block = doc.blocks[index];
			view.formulas = view.formulas.map((formula, at) =>
				formula.formula === block.formulas[at] ? formula : new FormulaView(formula.element, block.formulas[at]));
			const shift = view.texts.length > 0 ? block.start - Number(view.element.dataset['start']) : 0;
			if (shift !== 0) { view.texts.forEach(text => { text.start += shift; text.end += shift; }); }
			view.element.dataset['start'] = String(block.start);
		});
		if (!this.overlay.parentElement) { this.container.append(this.overlay); }
		this.renderOverlay();
	}

	private renderedView(key: string, block: Block): BlockView {
		const element = document.createElement('div');
		element.className = `block rendered ${block.kind}`;
		if (block.kind !== 'blank') {
			element.innerHTML = renderBlock(this.doc, block, index => `<span class="formula" data-index="${index}"></span>`);
		}
		const formulas = block.formulas.map((formula, index) => {
			const place = element.querySelector<HTMLElement>(`.formula[data-index="${index}"]`) || document.createElement('span');
			place.classList.toggle('display', formula.display);
			place.innerHTML = katex.renderToString(
				this.doc.text.substring(formula.innerStart, formula.innerEnd), { ...katexOptions(formula.display), throwOnError: false });
			return new FormulaView(place, formula);
		});
		return { key, element, texts: [], formulas };
	}

	private sourceView(key: string, block: Block): BlockView {
		const element = document.createElement('div');
		element.className = `block active ${block.kind} level${block.level}`;
		element.dataset['start'] = String(block.start);
		const texts: BlockView['texts'] = [];
		const addText = (parent: HTMLElement, start: number, end: number) => {
			const node = document.createTextNode(this.doc.text.substring(start, end));
			parent.append(node);
			texts.push({ node, start, end });
		};
		const formulas: FormulaView[] = [];
		let at = block.start;
		for (const formula of block.formulas) {
			addText(element, at, formula.start);
			const place = document.createElement('span');
			place.className = `formula${formula.display ? ' display' : ''}${formula.raw ? ' raw' : ''}`;
			element.append(place);
			if (formula.raw) {
				addText(place, formula.innerStart, formula.innerEnd);
			} else {
				const output = typeset(this.doc.text, formula.root, formula.display, this.pendingIn(formula));
				annotate(output);
				place.append(output.toNode() as Node);
			}
			formulas.push(new FormulaView(place, formula));
			at = formula.end;
		}
		addText(element, at, block.end);
		// Otherwise the last line would not be displayed if empty.
		if (at === block.start || this.doc.text[block.end - 1] === '\n') { element.append(document.createElement('br')); }
		return { key, element, texts, formulas };
	}

	private pendingIn(formula: Formula): Pending | undefined {
		const { editor } = this;
		const { stop } = editor;
		return editor.pending && stop && editor.formula === formula ?
			{ row: stop.row, index: stop.index, text: editor.pendingName } : undefined;
	}

	/** The position of an offset in the displayed source. */
	private textBox(offset: number): Box | null {
		const view = this.activeView;
		const text = view.texts.find(({ start, end }) => start <= offset && offset <= end && start < end) ||
			view.texts.find(({ start, end }) => start <= offset && offset <= end);
		if (!text) { return null; }
		const range = document.createRange();
		const index = offset - text.start;
		const atLineStart = index === 0 || text.node.data[index - 1] === '\n';
		if (!atLineStart || (index < text.node.length && text.node.data[index] !== '\n')) {
			range.setStart(text.node, index);
			const rects = range.getClientRects();
			// At a line wrap there are two, use the second one.
			if (rects.length > 0) { return toBox(rects[rects.length - 1]); }
		}
		// An empty line, or next to a formula: there is no text to measure.
		const probe = document.createElement('span');
		probe.textContent = '\u200b';
		range.setStart(text.node, index);
		const { data } = text.node;
		range.insertNode(probe);
		const box = toBox(probe.getBoundingClientRect());
		probe.remove();
		// Insertion splits the text.
		let extra = text.node.nextSibling;
		while (extra instanceof Text && !view.texts.some(({ node }) => node === extra)) {
			extra.remove();
			extra = text.node.nextSibling;
		}
		text.node.data = data;
		return { ...box, right: box.left };
	}

	/** The box of the cursor in the coordinates of the window. */
	cursorBox(cursor: Cursor = this.editor.cursor): Box | null {
		const formula = this.doc.formulas.find(({ innerStart, innerEnd }) => innerStart <= cursor.offset && cursor.offset <= innerEnd);
		const view = this.viewOf(formula || null);
		if (formula && view && !formula.raw) {
			const pending = this.editor.pending && view.pendingBox();
			const box = view.stopBox(formula.stops[findStop(formula.stops, cursor)]);
			return pending ? { ...box, left: pending.right, right: pending.right } : box;
		}
		return this.textBox(cursor.offset);
	}

	horizontal(stop: Parameters<FormulaView['horizontal']>[0]): number {
		const { formula } = this.editor;
		if (formula?.raw) { return this.textBox(stop.offset)?.left || 0; }
		return this.viewOf(formula)?.horizontal(stop) ?? stop.index;
	}

	/** Finds the position in the active block nearest to the point. */
	private positionInActive(x: number, y: number): Cursor {
		const view = this.activeView;
		const block = this.activeBlock;
		const inside = ({ left, right, top, bottom }: Box, margin: number) =>
			left - margin <= x && x <= right + margin && top - margin <= y && y <= bottom + margin;
		const inFormula = (formula: FormulaView): Cursor | null => {
			if (formula.formula.raw) { return null; }
			const { left, right } = formula.box;
			// Beside the formula.
			if (x > right + 4) { return { offset: formula.formula.end }; }
			if (x < left - 4) { return { offset: formula.formula.start }; }
			return toCursor(formula.stopAt(x, y));
		};
		const formula = view.formulas.find(candidate => inside(candidate.box, 2)) ||
			view.formulas.find(candidate => candidate.formula.display && inside(toBox(candidate.element.getBoundingClientRect()), 0));
		const position = formula && inFormula(formula);
		if (position) { return position; }
		const bounds = view.element.getBoundingClientRect();
		const clampedX = Math.max(bounds.left + 1, Math.min(bounds.right - 1, x));
		const clampedY = Math.max(bounds.top + 2, Math.min(bounds.bottom - 2, y));
		const range = document.caretRangeFromPoint(clampedX, clampedY);
		if (range) {
			const text = view.texts.find(({ node }) => node === range.startContainer);
			if (text) { return { offset: text.start + range.startOffset }; }
			const near = view.formulas.find(({ element }) => element.contains(range.startContainer));
			const nearPosition = near && inFormula(near);
			if (nearPosition) { return nearPosition; }
		}
		return { offset: y > (bounds.top + bounds.bottom) / 2 ? block.end : block.start };
	}

	/** Moves the cursor to the point. A rendered block needs to be displayed as source first. */
	moveToPoint(x: number, y: number, extend: boolean) {
		const index = this.views.reduce((best, view, at) => {
			const distance = (candidate: BlockView) => {
				const { top, bottom } = candidate.element.getBoundingClientRect();
				return Math.max(0, top - y, y - bottom);
			};
			return distance(view) < distance(this.views[best]) ? at : best;
		}, 0);
		const block = this.doc.blocks[index];
		const view = this.views[index];
		let dx = 0;
		let dy = 0;
		if (block !== this.activeBlock) {
			const formulaIndex = view.formulas.findIndex(({ element }) => {
				const { left, right, top, bottom } = element.getBoundingClientRect();
				return left <= x && x <= right && top <= y && y <= bottom;
			});
			const before = (view.formulas[formulaIndex]?.element || view.element).getBoundingClientRect();
			this.editor.moveTo({ offset: block.start }, extend);
			this.render();
			const now = this.activeView;
			const after = (now.formulas[formulaIndex]?.element || now.element).getBoundingClientRect();
			dx = formulaIndex >= 0 ? after.left - before.left : 0;
			dy = after.top - before.top;
		}
		this.editor.moveTo(this.positionInActive(x + dx, y + dy), extend);
		this.render();
	}

	/** The position above or below the cursor. Outside of the active block, the result is at its edge. */
	vertical(up: boolean, goal: number): Cursor | null {
		const from = this.cursorBox();
		if (!from) { return null; }
		const bounds = this.activeView.element.getBoundingClientRect();
		const isBeyond = (box: Box) => up ? box.bottom <= from.top + 4 : box.top >= from.bottom - 4;
		for (let y = up ? from.top - 4 : from.bottom + 4; bounds.top <= y && y <= bounds.bottom; y += up ? -6 : 6) {
			const position = this.positionInActive(goal, y);
			const box = this.cursorBox(position);
			if (box && isBeyond(box)) { return position; }
		}
		const { blocks } = this.doc;
		let index = blocks.indexOf(this.activeBlock) + (up ? -1 : 1);
		// A single blank line is only a separator.
		if (blocks[index]?.kind === 'blank' && blocks[index].start === blocks[index].end && blocks[index + (up ? -1 : 1)]) {
			index += up ? -1 : 1;
		}
		const target = blocks[index];
		return target ? { offset: up ? target.end : target.start } : null;
	}

	/** After moving vertically to another block: go to the right column. */
	adjustColumn(up: boolean, goal: number, extend: boolean) {
		const box = this.cursorBox();
		if (!box) { return; }
		const bounds = this.activeView.element.getBoundingClientRect();
		const y = this.editor.formula ? (up ? bounds.bottom - 4 : bounds.top + 4) : (box.top + box.bottom) / 2;
		const position = this.positionInActive(goal, y);
		this.editor.moveTo(position, extend);
		this.render();
	}

	/** Draws the cursor, the boxes around the structures with the cursor, and the selection. */
	renderOverlay() {
		const origin = this.container.getBoundingClientRect();
		const children: HTMLElement[] = [];
		const add = (className: string, box: Box, margin = 0) => {
			const element = document.createElement('div');
			element.className = className;
			element.style.left = `${box.left - origin.left - margin}px`;
			element.style.top = `${box.top - origin.top - margin}px`;
			element.style.width = `${box.right - box.left + 2 * margin}px`;
			element.style.height = `${box.bottom - box.top + 2 * margin}px`;
			children.push(element);
		};
		const { formula, stop, selection } = this.editor;
		const view = this.viewOf(formula);
		if (formula && view) {
			add('focus formula-focus', formula.raw ? toBox(view.element.getBoundingClientRect()) : view.box, 3);
			if (stop && !formula.raw) {
				ancestors(stop.row).forEach((node, index) => {
					const box = view.nodeBox(node);
					if (box) { add(index === 0 ? 'focus innermost' : 'focus', box, 2); }
				});
			}
		}
		this.views.forEach((blockView, index) => {
			const block = this.doc.blocks[index];
			blockView.element.classList.toggle('selected', !!selection && blockView.element.classList.contains('rendered') &&
				selection.from <= block.start && block.end <= selection.to);
		});
		if (selection) { this.selectionBoxes().forEach(box => add('selection', box)); }
		const caret = this.cursorBox();
		if (caret) {
			add('caret', { ...caret, left: caret.left - 0.75, right: caret.left + 0.75 });
			this.caret.replaceWith(children[children.length - 1]);
		}
		this.overlay.replaceChildren(...children);
	}

	private selectionBoxes(): Box[] {
		const { selection, formula } = this.editor;
		if (!selection) { return []; }
		const { row, from, to } = selection;
		const view = this.viewOf(formula);
		if (row && formula && view && !formula.raw) {
			const inRow = formula.stops.filter(stop => stop.row === row && from <= stop.offset && stop.offset <= to);
			const inside = row.children.filter(child => from <= child.start && child.end <= to);
			const box = unite(inside.map(child => view.nodeBox(child)).filter((child): child is NonNullable<typeof child> => !!child));
			const edges = inRow.map(stop => view.horizontal(stop));
			return box ? [{ ...box, left: Math.min(box.left, ...edges), right: Math.max(...edges) }] : [];
		}
		const boxes: Box[] = [];
		const active = this.activeView;
		for (const { node, start, end } of active.texts) {
			const first = Math.max(from, start);
			const last = Math.min(to, end);
			if (first >= last) { continue; }
			const range = document.createRange();
			range.setStart(node, first - start);
			range.setEnd(node, last - start);
			boxes.push(...Array.from(range.getClientRects(), toBox));
		}
		for (const other of active.formulas) {
			if (!other.formula.raw && from <= other.formula.start && other.formula.end <= to) { boxes.push(other.box); }
		}
		return boxes;
	}
}
