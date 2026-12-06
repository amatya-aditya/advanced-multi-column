import {App, Component, MarkdownRenderer, MarkdownSectionInformation, Plugin} from "obsidian";
import {trimBlankLines} from "../core/parser";

/**
 * Section info for markdown this plugin renders itself.
 *
 * Obsidian's own views tell post-processors where an element came from
 * (`ctx.getSectionInfo(el)`: the note text and the element's source lines).
 * `MarkdownRenderer.render`, which columns and the reading layer use, always
 * answers null. Plugins that read their block's source therefore did nothing
 * inside columns, and in reading view nothing anywhere in a note with
 * columns: Codeblock Customizer's `hl:` parameters, for example (#48).
 *
 * Every render this plugin makes names the note text its markdown was cut
 * from. A post-processor that runs before all others recognises the render's
 * container and gives the shared context a real `getSectionInfo`. Its answer
 * is the whole rendered piece, which is what the post-processors of that
 * render are handed as `el`.
 */

/** Where a piece of rendered markdown is written in its note. */
export interface PieceSource {
	/** The note's text, as it is now. */
	noteText(): string;
	/** Offset of the piece in noteText(), or -1 when it is not known. */
	pieceFrom(): number;
	/** The piece as written in the note (whole lines, see locatePiece). */
	piece: string;
}

const sources = new WeakMap<HTMLElement, PieceSource>();

function countNewlines(text: string, from: number, to: number): number {
	let n = 0;
	for (let i = text.indexOf("\n", from); i >= 0 && i < to; i = text.indexOf("\n", i + 1)) n++;
	return n;
}

/** The section a piece covers now, or null when the note no longer has it where expected. */
export function sectionInfoOf(source: PieceSource): MarkdownSectionInformation | null {
	const from = source.pieceFrom();
	if (from < 0) return null;
	const text = source.noteText();
	const {piece} = source;
	// A stale offset must never point another plugin at the wrong lines: it
	// may write to them (task toggles, code block edits).
	if (text.slice(from, from + piece.length) !== piece) return null;
	const lineStart = countNewlines(text, 0, from);
	return {text, lineStart, lineEnd: lineStart + countNewlines(piece, 0, piece.length)};
}

/**
 * Offset of `piece` (without its surrounding blank lines) in `block`, when it
 * occurs there exactly once on whole lines; null otherwise (e.g. two columns
 * with the same text), so an ambiguous piece gets no section info rather
 * than the wrong one.
 */
export function locatePiece(block: string, piece: string): {from: number; piece: string} | null {
	const core = trimBlankLines(piece);
	if (core.length === 0) return null;
	let found = -1;
	for (let at = block.indexOf(core); at >= 0; at = block.indexOf(core, at + 1)) {
		const end = at + core.length;
		const startsLine = at === 0 || block.charCodeAt(at - 1) === 10;
		const endsLine = end === block.length || block.charCodeAt(end) === 10;
		if (!startsLine || !endsLine) continue;
		if (found >= 0) return null;
		found = at;
	}
	return found >= 0 ? {from: found, piece: core} : null;
}

/**
 * A piece of a block whose own place in the note is `blockFrom()`; null when
 * the piece is not found in the block exactly once.
 */
export function pieceOfBlock(
	noteText: () => string,
	block: string,
	blockFrom: () => number,
	piece: string,
): PieceSource | null {
	const located = locatePiece(block, piece);
	if (!located) return null;
	return {
		noteText,
		piece: located.piece,
		pieceFrom: () => {
			const from = blockFrom();
			return from < 0 ? -1 : from + located.from;
		},
	};
}

/** Elements rendered as one section of a note, like Obsidian's reading view sections. */
const sectionEls = new WeakSet<HTMLElement>();

/**
 * `MarkdownRenderer.render`, telling post-processors where `source` says the
 * markdown is written. With `asSection`, `el` is one section of the note and
 * gets the class Obsidian gives its own sections (`el-p`, `el-h2`, `el-ul`…),
 * from what the markdown renders to before any post-processor changes it.
 * Obsidian's and themes' spacing rules use it (space above a heading).
 */
export function renderWithSource(
	app: App,
	markdown: string,
	el: HTMLElement,
	sourcePath: string,
	component: Component,
	source: PieceSource | null,
	asSection = false,
): Promise<void> {
	if (source) sources.set(el, source);
	else sources.delete(el);
	if (asSection) sectionEls.add(el);
	return MarkdownRenderer.render(app, markdown, el, sourcePath, component);
}

/** Install the post-processor that answers `getSectionInfo` for this plugin's renders. */
export function registerSectionInfo(plugin: Plugin): void {
	plugin.registerMarkdownPostProcessor((el, ctx) => {
		if (sectionEls.has(el)) {
			const first = el.firstElementChild;
			if (first) el.addClass(`el-${first.tagName.toLowerCase()}`);
		}
		const source = sources.get(el);
		if (!source) return;
		const fallback = ctx.getSectionInfo.bind(ctx);
		ctx.getSectionInfo = (target: HTMLElement) =>
			target === el || el.contains(target) ? sectionInfoOf(source) : fallback(target);
	}, Number.MIN_SAFE_INTEGER);
}
