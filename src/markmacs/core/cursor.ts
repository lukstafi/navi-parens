/** Cursor positions inside formulas. */
import { isScriptLike, Node, Row } from './mathParser';
import { verticalOrder } from './symbols';

/** The same offset can be a position in several rows, e.g. at the end of `x^2`, or between 1 and 2 in `\frac12`.
 * By default it is the outermost one. */
export interface Cursor {
	offset: number;
	/** Which one of the positions with the same offset, in the order of moving to the right. */
	nth?: number;
}

export interface Stop {
	offset: number;
	nth: number;
	depth: number;
	row: Row;
	/** The position is before the child of the row with this index. */
	index: number;
}

export function computeStops(root: Row): Stop[] {
	const stops: Stop[] = [];
	const visit = (row: Row, depth: number) => {
		if (row.phantom) { return; }
		for (let index = 0; index <= row.children.length; ++index) {
			const next = row.children[index];
			const previous = row.children[index - 1];
			// Stay after what is not visible. Do not stop between scripts, they are displayed at the same place.
			const redundant = next && (next.kind === 'hidden' || (previous?.kind === 'script' && isScriptLike(next)) ||
				next.name === '\\limits' || next.name === '\\nolimits');
			if (!redundant) {
				const offset = gapOffset(row, index);
				const previousStop = stops[stops.length - 1];
				const nth = previousStop?.offset === offset ? previousStop.nth + 1 : 0;
				stops.push({ offset, nth, depth, row, index });
			}
			next?.rows.forEach(inner => visit(inner, depth + 1));
		}
	};
	visit(root, 0);
	return stops;
}

export function gapOffset(row: Row, index: number): number {
	if (index > 0) { return row.children[index - 1].end; }
	return row.children.length > 0 ? row.children[0].start : row.start;
}

/** The index of the stop for the cursor, or the nearest one. */
export function findStop(stops: Stop[], cursor: Cursor): number {
	let best = 0;
	let bestDistance = Infinity;
	stops.forEach((stop, index) => {
		// Prefer the exact offset, then offsets to the right, because whitespace follows the command it belongs to.
		const difference = stop.offset - cursor.offset;
		const distance = 1000 * (difference >= 0 ? difference : 0.5 - difference) +
			(cursor.nth === undefined ? stop.depth : Math.abs(stop.nth - cursor.nth));
		if (distance < bestDistance) {
			best = index;
			bestDistance = distance;
		}
	});
	return best;
}

export function toCursor(stop: Stop): Cursor {
	return { offset: stop.offset, nth: stop.nth };
}

export function stopsInRow(stops: Stop[], row: Row): Stop[] {
	return stops.filter(stop => stop.row === row);
}

/** The rows around a row with the nodes that they belong to, from the innermost. */
export function ancestors(row: Row): Node[] {
	const result: Node[] = [];
	for (let node = row.parent; node; node = node.row.parent) { result.push(node); }
	return result;
}

/** The scripts attached at the given position. */
function scriptsAround(row: Row, index: number): Node[] {
	let from = index;
	while (isScriptLike(row.children[from - 1])) { --from; }
	let to = index;
	while (isScriptLike(row.children[to])) { ++to; }
	return row.children.slice(from, to).filter(node => node.kind === 'script');
}

/** Moves up or down within the formula. The function `horizontal` gives the displayed position of a stop.
 * Returns null if there is nowhere to go. */
export function moveVertically(
	stops: Stop[], from: Stop, up: boolean, horizontal: (stop: Stop) => number): Stop | null {
	const enter = (row: Row): Stop | null => {
		const x = horizontal(from);
		let best: Stop | null = null;
		for (const stop of stopsInRow(stops, row)) {
			if (!best || Math.abs(horizontal(stop) - x) < Math.abs(horizontal(best) - x)) { best = stop; }
		}
		return best;
	};
	const atGap = (row: Row, index: number) =>
		stops.find(stop => stop.row === row && stop.index >= index) || null;

	// From the line to a script that touches the cursor.
	const script = scriptsAround(from.row, from.index).find(node => node.name === (up ? '^' : '_'));
	if (script) { return enter(script.rows[0]); }

	for (let row = from.row; row.parent; row = row.parent.row) {
		const node = row.parent;
		if (node.kind === 'script') {
			if ((node.name === '_') === up) {
				const opposite = scriptsAround(node.row, node.index).find(other => other.name === (up ? '^' : '_'));
				if (opposite) { return enter(opposite.rows[0]); }
				// Back to the line, to continue after the scripts.
				return atGap(node.row, node.index + 1);
			}
		} else if (node.cells) {
			const line = node.cells.findIndex(cells => cells.includes(row));
			const column = node.cells[line]?.indexOf(row);
			const target = node.cells[line + (up ? -1 : 1)];
			if (target) { return enter(target[Math.min(column, target.length - 1)]); }
		} else if (node.name in verticalOrder) {
			const order = verticalOrder[node.name];
			const target = order[order.indexOf(node.rows.indexOf(row)) + (up ? -1 : 1)];
			if (target !== undefined) { return enter(node.rows[target]); }
		}
	}
	return null;
}
