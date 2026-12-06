/**
 * Split markdown into sections the way Obsidian's reading view does: blocks
 * separated by blank lines. Each section can then be rendered on its own, so
 * post-processors get one section at a time with its own source lines, as in
 * Obsidian's own reading view (#61: Preserve Blank Lines counts the blank
 * lines above each section).
 *
 * Splitting must never change what the markdown renders to, so a blank line
 * splits only where it ends a block for certain. Where markdown can continue
 * past a blank line (lists, footnote definitions, indented code, fenced code,
 * math, comments), the lines stay in one section. Raw HTML and link reference
 * definitions can tie distant lines together; with them, null: render whole.
 */

/** A section: offsets of its first and last line in the text (no blank lines). */
export interface MarkdownSection {
	from: number;
	to: number;
}

type SectionKind = "list" | "footnote" | "code" | "other";

const LIST_ITEM_RE = /^\s{0,3}([-*+]|\d{1,9}[.)])(\s|$)/;
const FOOTNOTE_DEF_RE = /^\s{0,3}\[\^[^\]]+\]:/;
const INDENTED_CODE_RE = /^( {4}|\t)/;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;
/** A closing fence has nothing after its backticks or tildes. */
const FENCE_CLOSE_RE = /^(`{3,}|~{3,})\s*$/;
/** `[label]: destination`, which a link anywhere in the note may use. */
const LINK_REFERENCE_RE = /^\s{0,3}\[[^\]^][^\]]*\]:/;

function countOf(text: string, needle: string): number {
	return text.split(needle).length - 1;
}

/** Sections of `text`, or null when it cannot be split safely. */
export function splitMarkdownSections(text: string): MarkdownSection[] | null {
	const sections: MarkdownSection[] = [];
	let current: MarkdownSection | null = null;
	let kind: SectionKind = "other";
	let blankBefore = false;
	let fence: string | null = null;
	let inMath = false;
	let inComment = false;

	let lineFrom = 0;
	while (lineFrom <= text.length) {
		const newline = text.indexOf("\n", lineFrom);
		const lineTo = newline < 0 ? text.length : newline;
		const line = text.slice(lineFrom, lineTo).replace(/\r$/, "");
		const next = lineTo + 1;
		const extend = () => {
			current!.to = lineTo;
		};

		// Inside a construct that spans blank lines: always the same section.
		if (current && (fence !== null || inMath || inComment)) {
			extend();
			const trimmed = line.trim();
			if (fence !== null && trimmed.startsWith(fence) && FENCE_CLOSE_RE.test(trimmed)) fence = null;
			else if (inMath && trimmed.endsWith("$$")) inMath = false;
			else if (inComment && countOf(line, "%%") % 2 === 1) inComment = false;
			lineFrom = next;
			continue;
		}

		if (line.trim() === "") {
			blankBefore = current !== null;
			lineFrom = next;
			continue;
		}
		const trimmed = line.trim();
		if (trimmed.startsWith("<") || LINK_REFERENCE_RE.test(line)) return null;

		const indented = /^\s/.test(line);
		const continues = current !== null && (
			!blankBefore
			|| ((kind === "list" || kind === "footnote") && (indented || LIST_ITEM_RE.test(line)))
			|| (kind === "code" && INDENTED_CODE_RE.test(line))
		);
		if (continues) {
			extend();
		} else {
			current = {from: lineFrom, to: lineTo};
			sections.push(current);
			kind = LIST_ITEM_RE.test(line) ? "list"
				: FOOTNOTE_DEF_RE.test(line) ? "footnote"
					: INDENTED_CODE_RE.test(line) ? "code"
						: "other";
		}
		blankBefore = false;

		const fenceMatch = line.match(FENCE_RE);
		if (fenceMatch) fence = fenceMatch[1]!;
		else if (trimmed.startsWith("$$")) inMath = !(trimmed.length > 2 && trimmed.endsWith("$$"));
		else if (countOf(line, "%%") % 2 === 1) inComment = true;
		lineFrom = next;
	}
	return sections;
}
