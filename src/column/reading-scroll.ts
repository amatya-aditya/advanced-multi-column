/**
 * Scroll mapping for reading views showing the AMC column layer.
 *
 * Obsidian stores and restores the reading-view scroll position as a source
 * line, converted to pixels through the heights of its own rendered sections.
 * With columns active those sections are hidden (zero height) and the note is
 * drawn by AMC's wrapper outside them, so Obsidian's conversion lands in the
 * wrong place: the view jumps whenever it re-applies the position (pane
 * resize, switching between editing and reading, following a heading link).
 *
 * While the column layer is active, the renderer's getScroll/applyScroll are
 * answered from the wrapper instead: every top-level wrapper block records the
 * source lines it was rendered from (data-amc-line-from/to). Other views keep
 * Obsidian's own behaviour.
 */

export const ACTIVE_CLASS = "amc-reading-columns-active";
/** Set on the layer's host while another note's layer is still up (see reading-view). */
const PENDING_CLASS = "amc-rv-pending";
const LINE_FROM = "amcLineFrom";
const LINE_TO = "amcLineTo";

interface ScrollOptions {
	center?: boolean;
	highlight?: boolean;
}

interface PreviewRenderer {
	previewEl: HTMLElement;
	/** Set while Obsidian's own scroll jump is in flight; its next scroll event is ignored. */
	scrolling?: boolean;
	getScroll: (this: PreviewRenderer) => number | null;
	applyScroll: (this: PreviewRenderer, line: number, options?: ScrollOptions) => boolean;
}

interface Block {
	el: HTMLElement;
	from: number;
	to: number;
	top: number;
	height: number;
}

/** Tag a wrapper block with the (0-based, inclusive) source lines it shows. */
export function tagSourceLines(el: Element | null, from: number, to: number): void {
	if (!(el instanceof HTMLElement)) return;
	el.dataset[LINE_FROM] = String(from);
	el.dataset[LINE_TO] = String(Math.max(from, to));
}

/** Map character offsets in `text` to 0-based line numbers. */
export function createLineIndex(text: string): (offset: number) => number {
	const starts = [0];
	for (let i = 0; i < text.length; i++) {
		if (text.charCodeAt(i) === 10) starts.push(i + 1);
	}
	return (offset) => {
		let lo = 0;
		let hi = starts.length - 1;
		while (lo < hi) {
			const mid = (lo + hi + 1) >> 1;
			if (starts[mid]! <= offset) lo = mid;
			else hi = mid - 1;
		}
		return lo;
	};
}

/**
 * Brings the layout around the layer up to date before it is measured
 * (see keepHeaderSpace in reading-view.ts). Obsidian changes it and reads
 * the position in the same scroll handler, before observers run.
 */
const layoutSyncs = new WeakMap<HTMLElement, () => void>();

export function setLayoutSync(previewEl: HTMLElement, sync: (() => void) | null): void {
	if (sync) layoutSyncs.set(previewEl, sync);
	else layoutSyncs.delete(previewEl);
}

function activeBlocks(previewEl: HTMLElement): Block[] | null {
	if (!previewEl.classList.contains(ACTIVE_CLASS)) return null;
	layoutSyncs.get(previewEl)?.();
	const wrapper = previewEl.querySelector(":scope > .amc-reading-columns-host > .columns-rv-wrapper");
	if (!wrapper) return null;
	const originTop = previewEl.getBoundingClientRect().top - previewEl.scrollTop;
	const blocks: Block[] = [];
	for (const child of Array.from(wrapper.children)) {
		if (!child.instanceOf(HTMLElement)) continue;
		const from = Number(child.dataset[LINE_FROM]);
		const to = Number(child.dataset[LINE_TO]);
		if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
		const rect = child.getBoundingClientRect();
		blocks.push({el: child, from, to, top: rect.top - originTop, height: rect.height});
	}
	return blocks.length > 0 ? blocks : null;
}

// ── Pieces: the markdown renders inside a block ───────────────
//
// A top-level block spans many lines, and a column block shows its columns
// side by side, so a line's position cannot be interpolated over the block
// (#49: heading links landed hundreds of pixels off). Every markdown render
// in the layer is tagged with its own source lines, and the headings in it
// are exact anchors; a line is placed between the anchors around it.

const PIECE_FROM = "amcPieceFrom";
const PIECE_TO = "amcPieceTo";
const PIECE_SELECTOR = "[data-amc-piece-from]";
/** Headings drawn inside these are not the piece's own headings. */
const FOREIGN_HEADING = ".callout, blockquote, .internal-embed, .markdown-embed, .footnotes, .amc-footnotes";
const HEADING_LINE_RE = /^ {0,3}#{1,6}(?:[ \t]|$)/;
const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

/** Source lines (0-based) of a piece's own ATX headings, outside code blocks. */
export function headingLinesOf(piece: string, firstLine: number): number[] {
	const lines: number[] = [];
	let fence: string | null = null;
	piece.split("\n").forEach((text, i) => {
		const fenceMatch = text.match(FENCE_RE);
		if (fence !== null) {
			if (fenceMatch && fenceMatch[1]!.startsWith(fence)) fence = null;
			return;
		}
		if (fenceMatch) {
			fence = fenceMatch[1]!;
			return;
		}
		if (HEADING_LINE_RE.test(text)) lines.push(firstLine + i);
	});
	return lines;
}

const pieceHeadingLines = new WeakMap<HTMLElement, number[]>();

/** Tag a rendered piece of markdown with the source lines it shows (0-based, inclusive). */
export function tagPieceLines(el: HTMLElement, from: number, to: number, headingLines: number[]): void {
	el.dataset[PIECE_FROM] = String(from);
	el.dataset[PIECE_TO] = String(Math.max(from, to));
	pieceHeadingLines.set(el, headingLines);
}

interface Anchor {
	line: number;
	y: number;
}

interface Piece {
	from: number;
	to: number;
	top: number;
	bottom: number;
	anchors: Anchor[];
}

/** The pieces in a block, with their anchors (in scroll coordinates). */
function piecesIn(blockEl: HTMLElement, originTop: number): Piece[] {
	const els = blockEl.matches(PIECE_SELECTOR) ? [blockEl] : Array.from(blockEl.querySelectorAll<HTMLElement>(PIECE_SELECTOR));
	const pieces: Piece[] = [];
	for (const el of els) {
		const from = Number(el.dataset[PIECE_FROM]);
		const to = Number(el.dataset[PIECE_TO]);
		if (!Number.isFinite(from) || !Number.isFinite(to)) continue;
		const rect = el.getBoundingClientRect();
		if (rect.height === 0) continue;
		const top = rect.top - originTop;
		const bottom = rect.bottom - originTop;
		const anchors: Anchor[] = [{line: from, y: top}];
		const headingLines = pieceHeadingLines.get(el) ?? [];
		const headings = Array.from(el.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6")).filter((h) => {
			const foreign = h.closest(FOREIGN_HEADING);
			return !foreign || !el.contains(foreign);
		});
		// Pair source and rendered headings in order; if they differ in
		// number (e.g. setext headings), the piece is interpolated as a whole.
		if (headings.length === headingLines.length) {
			headings.forEach((h, i) => {
				const r = h.getBoundingClientRect();
				if (r.height === 0) return; // folded away
				const anchor = {line: headingLines[i]!, y: r.top - originTop};
				const last = anchors[anchors.length - 1]!;
				if (anchor.line === last.line) last.y = Math.max(last.y, anchor.y);
				else if (anchor.line > last.line && anchor.y >= last.y) anchors.push(anchor);
			});
		}
		const last = anchors[anchors.length - 1]!;
		if (to + 1 > last.line) anchors.push({line: to + 1, y: Math.max(bottom, last.y)});
		pieces.push({from, to, top, bottom, anchors});
	}
	return pieces;
}

function yForLine(anchors: Anchor[], line: number): number {
	for (let i = 0; i < anchors.length - 1; i++) {
		const a = anchors[i]!;
		const b = anchors[i + 1]!;
		if (line < b.line) return a.y + (Math.max(0, line - a.line) / (b.line - a.line)) * (b.y - a.y);
	}
	return anchors[anchors.length - 1]!.y;
}

function lineForY(anchors: Anchor[], y: number): number {
	for (let i = 0; i < anchors.length - 1; i++) {
		const a = anchors[i]!;
		const b = anchors[i + 1]!;
		if (y < b.y) return a.line + (b.y > a.y ? (Math.max(0, y - a.y) / (b.y - a.y)) * (b.line - a.line) : 0);
	}
	return anchors[anchors.length - 1]!.line;
}

/** Scroll coordinates: offset of the preview's content top in the viewport. */
function scrollOrigin(previewEl: HTMLElement): number {
	return previewEl.getBoundingClientRect().top - previewEl.scrollTop;
}

/** Source line (fractional) at the top of the view. */
function lineAtScroll(previewEl: HTMLElement, blocks: Block[]): number {
	const y = previewEl.scrollTop;
	let current = blocks[0]!;
	if (y < current.top) return current.from;
	for (const block of blocks) {
		if (block.top <= y) current = block;
		else break;
	}
	// Side by side columns overlap: the piece at the top of the view that
	// comes first in the note.
	const pieces = piecesIn(current.el, scrollOrigin(previewEl));
	let shown: Piece | null = null;
	let below: Piece | null = null;
	for (const piece of pieces) {
		if (piece.top <= y && y < piece.bottom) {
			if (!shown || piece.from < shown.from) shown = piece;
		} else if (piece.top > y && (!below || piece.top < below.top)) {
			below = piece;
		}
	}
	if (shown) return lineForY(shown.anchors, y);
	if (below) return below.from;
	const span = current.to - current.from + 1;
	const fraction = current.height > 0 ? Math.min(1, (y - current.top) / current.height) : 0;
	return current.from + fraction * span;
}

/** Scroll offset showing `line` at the top (or centre) of the view. */
function scrollForLine(previewEl: HTMLElement, blocks: Block[], line: number, center: boolean): number {
	// The note's start shows its header too (lineAtScroll reports this line
	// for any position above the first block).
	if (line <= blocks[0]!.from) return 0;
	// The block the line starts in, as lineAtScroll picks it: a line in
	// the last part of a block (past its last line's start) stays in it.
	let target = blocks[0]!;
	for (const block of blocks) {
		if (block.from <= line) target = block;
		else break;
	}
	const piece = piecesIn(target.el, scrollOrigin(previewEl))
		.find((p) => p.from <= line && line < p.to + 1);
	let y: number;
	if (piece) {
		y = yForLine(piece.anchors, line);
	} else {
		const span = target.to - target.from + 1;
		const fraction = Math.max(0, Math.min(1, (line - target.from) / span));
		y = target.top + fraction * target.height;
	}
	if (center) y -= previewEl.clientHeight / 2;
	return Math.max(0, y);
}

/**
 * The line a view was last scrolled to, while it has not moved since. With
 * columns side by side, the line read back from the position could be one
 * of another column at the same height, and the outline then marked the
 * wrong heading.
 */
const appliedLines = new WeakMap<HTMLElement, {line: number; scrollTop: number}>();

function scrollToLine(previewEl: HTMLElement, blocks: Block[], line: number, center: boolean): void {
	previewEl.scrollTop = scrollForLine(previewEl, blocks, line, center);
	// A centred line is not the one at the top of the view.
	if (center) appliedLines.delete(previewEl);
	else appliedLines.set(previewEl, {line, scrollTop: previewEl.scrollTop});
}

function appliedLine(previewEl: HTMLElement): number | null {
	const applied = appliedLines.get(previewEl);
	if (!applied) return null;
	if (Math.abs(applied.scrollTop - previewEl.scrollTop) <= 1) return applied.line;
	appliedLines.delete(previewEl);
	return null;
}

/** The column layer of another note is still up while this note's is built. */
function isLayerPending(previewEl: HTMLElement): boolean {
	if (!previewEl.classList.contains(ACTIVE_CLASS)) return false;
	const host = previewEl.querySelector(":scope > .amc-reading-columns-host");
	return !host || host.classList.contains(PENDING_CLASS);
}

interface PendingScroll {
	renderer: PreviewRenderer;
	line: number;
	options?: ScrollOptions;
}

/**
 * Scroll positions Obsidian applied while the note's layer was not built yet,
 * e.g. going back to a note restores where it was read. Applying them to the
 * previous note's layer, or to nothing, lost them.
 */
const pendingScrolls = new WeakMap<HTMLElement, PendingScroll>();

/** The line a scroll position waiting for the note's layer will show, if any. */
export function pendingScrollLine(previewEl: HTMLElement): number | null {
	return pendingScrolls.get(previewEl)?.line ?? null;
}

/**
 * Lines past a scroll target that are rendered with it, so the view is full
 * (also when the target is centred).
 */
export const FILL_MARGIN_LINES = 150;

/** Renders a layer's not yet rendered blocks up to a line (see buildWrapper). */
const layerFillers = new WeakMap<HTMLElement, (line: number) => void>();

export function setLayerFiller(previewEl: HTMLElement, fill: ((line: number) => void) | null): void {
	if (fill) layerFillers.set(previewEl, fill);
	else layerFillers.delete(previewEl);
}

/** Blocks of the layer the view scrolls to: rendered first, so it lands on them and not on placeholders. */
function fillTo(previewEl: HTMLElement, line: number): void {
	layerFillers.get(previewEl)?.(line + FILL_MARGIN_LINES);
}

/** Apply a deferred scroll position once the note's layer is mounted. */
export function applyPendingScroll(previewEl: HTMLElement): boolean {
	const pending = pendingScrolls.get(previewEl);
	if (!pending) return false;
	fillTo(previewEl, pending.line);
	const blocks = activeBlocks(previewEl);
	if (!blocks) return false;
	pendingScrolls.delete(previewEl);
	scrollToLine(previewEl, blocks, pending.line, !!pending.options?.center);
	return true;
}

/**
 * The note has no columns after all: let Obsidian apply the deferred position.
 * Its sections were hidden until now and are measured over the next frames,
 * so a position that cannot be applied yet is retried for a few frames.
 */
export function releasePendingScroll(previewEl: HTMLElement): void {
	const pending = pendingScrolls.get(previewEl);
	if (!pending) return;
	pendingScrolls.delete(previewEl);
	let tries = 0;
	const attempt = () => {
		if (pending.renderer.applyScroll(pending.line, pending.options) || ++tries >= RELEASE_SCROLL_TRIES) return;
		previewEl.win.requestAnimationFrame(attempt);
	};
	attempt();
}

const RELEASE_SCROLL_TRIES = 10;

/** Line at the top of each view when it was last measured on screen. */
const shownLines = new WeakMap<HTMLElement, number>();

let patchedProto: (PreviewRenderer & Record<string, unknown>) | null = null;
let originalGetScroll: PreviewRenderer["getScroll"] | null = null;
let originalApplyScroll: PreviewRenderer["applyScroll"] | null = null;
let originalMeasureSection: ((this: PreviewRenderer, section: PreviewSection) => void) | null = null;

/** The parts of Obsidian's reading view section that are used here. */
interface PreviewSection {
	el: HTMLElement;
	rendered: boolean;
	height: number;
	computed: boolean;
	lines: number;
	resetCompute(): void;
}

/** Height given to a hidden section per source line (any height above 0 works). */
const HIDDEN_SECTION_LINE_PX = 24;

/** Sections given an estimated height while the layer hid them, per view. */
const estimatedSections = new WeakMap<HTMLElement, Set<PreviewSection>>();

/**
 * The layer hides Obsidian's own sections, so they measure 0 px high.
 * Obsidian's reading view only keeps the sections near the window in the
 * page, found by their heights: with all of them at 0, it kept every section
 * of the note in the page and measured each one on every update. In a long
 * note that took seconds, during which the next note could not load and the
 * page stayed empty. A hidden section is given a height from its lines
 * instead, so Obsidian keeps just a few of them, as without columns.
 */
function estimateHiddenSection(renderer: PreviewRenderer, section: PreviewSection): void {
	if (!section.rendered || section.height > 0) return;
	const {previewEl} = renderer;
	if (!previewEl.classList.contains(ACTIVE_CLASS)) return;
	// The note's header and footer stay shown, and are measured as they are.
	if (section.el.matches(".mod-header, .mod-footer")) return;
	section.height = Math.max(1, section.lines) * HIDDEN_SECTION_LINE_PX;
	let sections = estimatedSections.get(previewEl);
	if (!sections) estimatedSections.set(previewEl, (sections = new Set()));
	sections.add(section);
}

/**
 * The layer is gone and Obsidian's sections show again: measure the ones
 * given an estimated height again, when Obsidian next lays them out.
 */
export function forgetHiddenSectionHeights(previewEl: HTMLElement): void {
	const sections = estimatedSections.get(previewEl);
	if (!sections) return;
	estimatedSections.delete(previewEl);
	for (const section of sections) section.resetCompute();
}

function isPreviewRenderer(value: unknown): value is PreviewRenderer {
	const r = value as Partial<PreviewRenderer> | null;
	return !!r
		&& r.previewEl instanceof HTMLElement
		&& typeof r.getScroll === "function"
		&& typeof r.applyScroll === "function";
}

/**
 * Patch the reading-view renderer class (once) so AMC column views map
 * scroll positions through the column layer. Safe to call repeatedly.
 */
export function installReadingScrollMapping(renderer: unknown): void {
	if (patchedProto || !isPreviewRenderer(renderer)) return;
	const proto = Object.getPrototypeOf(renderer) as PreviewRenderer & Record<string, unknown>;
	if (typeof proto.getScroll !== "function" || typeof proto.applyScroll !== "function") return;

	const getScroll = proto.getScroll;
	const applyScroll = proto.applyScroll;
	originalGetScroll = getScroll;
	originalApplyScroll = applyScroll;
	patchedProto = proto;

	proto.getScroll = function (this: PreviewRenderer): number | null {
		// The layer on screen belongs to another note (or none is built yet):
		// report the deferred position, never a line of the other note.
		// Obsidian reads the position and applies it again while it renders.
		if (isLayerPending(this.previewEl)) return pendingScrolls.get(this.previewEl)?.line ?? null;
		const blocks = activeBlocks(this.previewEl);
		if (!blocks) return getScroll.call(this);
		// A hidden view (a background tab) has no layout to measure: report
		// where it was last shown, as Obsidian does for its own sections.
		if (this.previewEl.clientHeight === 0) return shownLines.get(this.previewEl) ?? blocks[0]!.from;
		const line = appliedLine(this.previewEl) ?? lineAtScroll(this.previewEl, blocks);
		shownLines.set(this.previewEl, line);
		return line;
	};
	proto.applyScroll = function (this: PreviewRenderer, line: number, options?: ScrollOptions): boolean {
		if (typeof line !== "number" || Number.isNaN(line)) return applyScroll.call(this, line, options);
		if (isLayerPending(this.previewEl)) {
			pendingScrolls.set(this.previewEl, {renderer: this, line, options});
			return true;
		}
		fillTo(this.previewEl, line);
		const blocks = activeBlocks(this.previewEl);
		if (!blocks) {
			// Obsidian sets `scrolling` to ignore the scroll event its jump
			// causes. A jump to where the view already is causes none, and
			// the flag then swallowed the reader's next scroll, so that
			// position was never saved (a deferred scroll often lands there).
			const before = this.previewEl.scrollTop;
			const applied = applyScroll.call(this, line, options);
			if (this.previewEl.scrollTop === before) this.scrolling = false;
			return applied;
		}
		scrollToLine(this.previewEl, blocks, line, !!options?.center);
		return true;
	};
	const measureSection = proto.measureSection;
	if (typeof measureSection === "function") {
		originalMeasureSection = measureSection as typeof originalMeasureSection;
		proto.measureSection = function (this: PreviewRenderer, section: PreviewSection): void {
			(measureSection as (this: PreviewRenderer, section: PreviewSection) => void).call(this, section);
			estimateHiddenSection(this, section);
		};
	}
}

/** Restore Obsidian's own scroll methods (plugin unload). */
export function uninstallReadingScrollMapping(): void {
	if (!patchedProto) return;
	if (originalGetScroll) patchedProto.getScroll = originalGetScroll;
	if (originalApplyScroll) patchedProto.applyScroll = originalApplyScroll;
	if (originalMeasureSection) patchedProto.measureSection = originalMeasureSection;
	patchedProto = null;
	originalGetScroll = null;
	originalApplyScroll = null;
	originalMeasureSection = null;
}
