/**
 * Opening a column's editor where it was clicked.
 *
 * A column is shown rendered; a click swaps the rendering for an editor of
 * its source. Two things made that swap jump (reported on Reddit: "it jumps
 * to the top of that column, no matter where I am"):
 *
 * - The rendering is hidden before the editor exists, so for a moment the
 *   column is empty and the note is much shorter. The browser clamps the
 *   note's scroll position to the shorter height, which lands near the top
 *   of the column. `holdHeight` keeps the column's height until the editor
 *   has laid out.
 * - The caret was always put at the end of the column, whatever was clicked.
 *   `clickAnchor` finds the source text under the click, and the editor puts
 *   the caret there.
 *
 * The note is not scrolled to put the clicked text back under the pointer:
 * the editor lays the text out differently from the rendering, so it never
 * lines up and the note moved on every click (#58). It scrolls only when the
 * caret would be outside the window (see `setSelection`).
 */

/** Where a click into a column's rendering landed. */
export interface ClickAnchor {
	/** Offset in the column's source under the click, or null when it could not be told. */
	offset: number | null;
}

interface TextPoint {
	node: Text;
	offset: number;
}

/** The caret-from-point API: the standard one, and WebKit's, for older mobile web views. */
interface CaretFromPoint {
	caretPositionFromPoint?: (x: number, y: number) => {offsetNode: Node; offset: number} | null;
	caretRangeFromPoint?: (x: number, y: number) => Range | null;
}

function textUnderPoint(root: HTMLElement, x: number, y: number): TextPoint | null {
	const doc = root.doc as unknown as CaretFromPoint;
	const pos = doc.caretPositionFromPoint?.(x, y);
	if (pos && pos.offsetNode.nodeType === Node.TEXT_NODE && root.contains(pos.offsetNode)) {
		return {node: pos.offsetNode as Text, offset: pos.offset};
	}
	const range = doc.caretRangeFromPoint?.(x, y);
	if (range && range.startContainer.nodeType === Node.TEXT_NODE && root.contains(range.startContainer)) {
		return {node: range.startContainer as Text, offset: range.startOffset};
	}
	return null;
}

function textNodes(root: HTMLElement): Text[] {
	const walker = root.doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const nodes: Text[] = [];
	for (let n = walker.nextNode(); n; n = walker.nextNode()) {
		if ((n.textContent ?? "").trim().length > 0) nodes.push(n as Text);
	}
	return nodes;
}

/** The text closest to `y` when the click was beside the text (padding, gaps between blocks). */
function nearestText(nodes: Text[], y: number): TextPoint | null {
	let best: TextPoint | null = null;
	let bestDistance = Infinity;
	for (const node of nodes) {
		const range = node.doc.createRange();
		range.selectNodeContents(node);
		const r = range.getBoundingClientRect();
		if (r.height === 0) continue;
		const distance = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
		if (distance < bestDistance) {
			bestDistance = distance;
			best = {node, offset: y < r.top ? 0 : y > r.bottom ? node.length : 0};
		}
		if (distance === 0) break;
	}
	return best;
}

/**
 * Offset in `source` of the character at `offset` in the rendered `text`.
 * Rendered text keeps the source's characters between markup, so the text
 * node (or a run of it around the click) is looked up in the source. Of
 * several matches, the one at about the same place in the column wins:
 * `ratio` is how far into the rendered column the click was.
 */
export function sourceOffsetOfText(source: string, text: string, offset: number, ratio: number): number | null {
	const windows: [number, number][] = [[0, text.length]];
	for (const half of [16, 8, 4]) {
		windows.push([Math.max(0, offset - half), Math.min(text.length, offset + half)]);
	}
	for (const [from, to] of windows) {
		const needle = text.slice(from, to);
		if (needle.trim().length < 3 && to - from < text.length) continue;
		if (needle.length === 0) continue;
		let best = -1;
		let bestDistance = Infinity;
		for (let at = source.indexOf(needle); at >= 0; at = source.indexOf(needle, at + 1)) {
			const distance = Math.abs(at / Math.max(1, source.length) - ratio);
			if (distance < bestDistance) {
				best = at;
				bestDistance = distance;
			}
		}
		if (best >= 0) return Math.min(source.length, best + (offset - from));
	}
	return null;
}

/** Where a click on `previewEl` (the rendering of `source`) landed in `source`. */
export function clickAnchor(previewEl: HTMLElement, e: MouseEvent, source: string): ClickAnchor {
	const anchor: ClickAnchor = {offset: null};
	try {
		const nodes = textNodes(previewEl);
		const point = textUnderPoint(previewEl, e.clientX, e.clientY) ?? nearestText(nodes, e.clientY);
		if (!point) return anchor;
		let before = 0;
		let total = 0;
		for (const node of nodes) {
			if (node === point.node) before = total + point.offset;
			total += node.length;
		}
		anchor.offset = sourceOffsetOfText(source, point.node.data, point.offset, total > 0 ? before / total : 0);
	} catch {
		// Leave the caret where the editor puts it by default.
	}
	return anchor;
}

/**
 * Keep `el` at least as tall as it is now, until the returned function is
 * called: the rendering it holds is about to be replaced.
 */
export function holdHeight(el: HTMLElement): () => void {
	const height = el.getBoundingClientRect().height;
	if (height <= 0) return () => {};
	el.setCssProps({"--amc-edit-hold-height": `${height}px`});
	el.addClass("amc-edit-hold");
	let held = true;
	return () => {
		if (!held) return;
		held = false;
		el.removeClass("amc-edit-hold");
		el.setCssProps({"--amc-edit-hold-height": ""});
	};
}
