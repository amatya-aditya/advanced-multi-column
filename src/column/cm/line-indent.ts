import {EditorView, ViewPlugin, ViewUpdate} from "@codemirror/view";

/**
 * Live preview: indent a column block like the lines of its section (#54).
 *
 * Plugins that indent a note's content under its headings (Heading Level
 * Indent) shift every line with an inline `left` and narrow it with a matching
 * `width`, and do the same to the callouts and tables they recognise. A column
 * block replaces its lines with one widget they do not know, so it stayed at
 * full width while the text around it was indented.
 *
 * The block takes the offset of its section's lines: the line or block just
 * above it, or the one just below when the line above is a heading (a heading
 * sits at its parent's level). Only an offset set inline on those lines is
 * copied, so with no such plugin nothing changes.
 */

const HOST_CLASS = "amc-columns-host";
const INDENTED_CLASS = "amc-line-indent";

interface LineIndent {
	left: string;
	width: string;
}

/** A line or block widget of the note beside `host`, or null where none is drawn. */
function neighbour(host: Element, dir: 1 | -1): HTMLElement | null {
	const step = (el: Element) => (dir < 0 ? el.previousElementSibling : el.nextElementSibling);
	for (let el = step(host); el; el = step(el)) {
		// Not drawn (outside the viewport): its offset is unknown.
		if (el.classList.contains("cm-gap")) return null;
		// Another column block carries an offset copied from its own neighbours.
		if (el.classList.contains(HOST_CLASS)) continue;
		if (el.classList.contains("cm-line") || el.classList.contains("cm-embed-block")) return el as HTMLElement;
	}
	return null;
}

const isHeading = (el: HTMLElement) => el.classList.contains("HyperMD-header");

function sectionIndent(host: Element): LineIndent {
	const above = neighbour(host, -1);
	const below = neighbour(host, 1);
	const source = above && !isHeading(above) ? above : below && !isHeading(below) ? below : null;
	return {left: source?.style.left ?? "", width: source?.style.width ?? ""};
}

function applyIndent(host: HTMLElement, {left, width}: LineIndent): void {
	if (left === "" || left === "0px") {
		if (!host.hasClass(INDENTED_CLASS)) return;
		host.removeClass(INDENTED_CLASS);
		host.setCssProps({"--amc-line-indent-left": "", "--amc-line-indent-width": ""});
		return;
	}
	if (host.hasClass(INDENTED_CLASS)
		&& host.style.getPropertyValue("--amc-line-indent-left") === left
		&& host.style.getPropertyValue("--amc-line-indent-width") === width) return;
	host.addClass(INDENTED_CLASS);
	host.setCssProps({"--amc-line-indent-left": left, "--amc-line-indent-width": width});
}

export const columnLineIndent = ViewPlugin.fromClass(class {
	constructor(view: EditorView) {
		this.schedule(view);
	}

	// Another plugin restyles lines when the note changes, the editor is
	// resized or its settings change (an effect), and a rebuilt column widget
	// starts without the offset.
	update(update: ViewUpdate): void {
		if (update.docChanged || update.viewportChanged || update.geometryChanged
			|| update.transactions.some((tr) => tr.effects.length > 0)) {
			this.schedule(update.view);
		}
	}

	schedule(view: EditorView): void {
		view.requestMeasure({
			key: this,
			read: (v) => {
				const hosts = Array.from(v.contentDOM.children).filter((el): el is HTMLElement => el.classList.contains(HOST_CLASS));
				return hosts.map((host) => ({host, indent: sectionIndent(host)}));
			},
			write: (found) => {
				for (const {host, indent} of found) applyIndent(host, indent);
			},
		});
	}
});
