import {App, Editor, MarkdownView, Modal, Notice, Setting, TFile} from "obsidian";
import {removeColumnMarkers} from "../column/core/marker-removal";
import {commitOpenColumnEditors} from "../column/editor/edit-flush";

/** Whether `text` has column markers that removing them from the note would take out. */
export function hasColumnMarkers(text: string): boolean {
	// Cheap check first: most notes have no markers at all.
	return text.includes("col-") && removeColumnMarkers(text).removed > 0;
}

/** A pane editing `file`, the active one first: changes made there can be undone. */
function editingView(app: App, file: TFile): MarkdownView | null {
	const active = app.workspace.getActiveViewOfType(MarkdownView);
	if (active?.file === file && active.getMode() === "source") return active;
	for (const leaf of app.workspace.getLeavesOfType("markdown")) {
		const view = leaf.view;
		if (view instanceof MarkdownView && view.file === file && view.getMode() === "source") return view;
	}
	return null;
}

/** Replace the editor's text with `next`, changing only the part that differs (one undo step). */
function replaceChangedText(editor: Editor, current: string, next: string): void {
	let start = 0;
	const max = Math.min(current.length, next.length);
	while (start < max && current[start] === next[start]) start++;
	let end = 0;
	while (end < max - start && current[current.length - 1 - end] === next[next.length - 1 - end]) end++;
	editor.replaceRange(
		next.slice(start, next.length - end),
		editor.offsetToPos(start),
		editor.offsetToPos(current.length - end),
	);
}

/**
 * Ask, then remove this plugin's column markers from one note and keep its
 * text (see removeColumnMarkers). No phrase to type, unlike the removal from
 * every note in settings: one note is easy to check, and a note open in an
 * editor gets the change through the editor, so it can be undone there.
 */
class RemoveNoteMarkersModal extends Modal {
	constructor(app: App, private readonly file: TFile, private readonly markers: number, private readonly inCode: number) {
		super(app);
	}

	onOpen(): void {
		const {contentEl, file, markers} = this;
		this.modalEl.addClass("amc-remove-markers");
		this.titleEl.setText("Remove column markers");
		contentEl.createEl("p", {text: `Remove ${markers} column marker${markers === 1 ? "" : "s"} from "${file.basename}"?`});
		const effects = contentEl.createEl("ul", {cls: "amc-remove-markers-effects"});
		for (const text of [
			"The text of every column stays, in the same order, as ordinary paragraphs.",
			"Column widths and styles are stored in the markers and are lost. A MOC stays as a plain list of links and is no longer updated.",
			"Other comments, callouts and markers inside code blocks are not changed.",
		]) effects.createEl("li", {text});
		if (this.inCode > 0) {
			contentEl.createEl("p", {
				cls: "setting-item-description",
				text: `${this.inCode} marker${this.inCode === 1 ? "" : "s"} inside code blocks will be left as ${this.inCode === 1 ? "it is" : "they are"}.`,
			});
		}
		new Setting(contentEl)
			.addButton((btn) => btn.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((btn) => btn
				.setButtonText("Remove markers")
				.setDestructive()
				.onClick(() => {
					this.close();
					void removeMarkers(this.app, this.file);
				}));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

/** Remove the markers, from the note's text as it is now. */
async function removeMarkers(app: App, file: TFile): Promise<void> {
	let removed = 0;
	try {
		const view = editingView(app, file);
		if (view) {
			// Text typed into a column lives in its editor until it closes.
			commitOpenColumnEditors(view);
			const current = view.editor.getValue();
			const result = removeColumnMarkers(current);
			removed = result.removed;
			if (removed > 0) replaceChangedText(view.editor, current, result.text);
		} else {
			await app.vault.process(file, (data) => {
				const result = removeColumnMarkers(data);
				removed = result.removed;
				return result.text;
			});
		}
	} catch (error) {
		console.error("[Advanced Multi Column] Could not remove markers", file.path, error);
		new Notice(`Could not remove the column markers from "${file.basename}".`);
		return;
	}
	new Notice(removed > 0
		? `Removed ${removed} column marker${removed === 1 ? "" : "s"} from "${file.basename}".`
		: `"${file.basename}" has no column markers.`);
}

/** Open the confirmation for removing the column markers from `file`. */
export async function confirmRemoveNoteMarkers(app: App, file: TFile): Promise<void> {
	const view = editingView(app, file);
	if (view) commitOpenColumnEditors(view);
	const text = view ? view.editor.getValue() : await app.vault.cachedRead(file);
	const {removed, inCode} = removeColumnMarkers(text);
	if (removed === 0) {
		new Notice(`"${file.basename}" has no column markers.`);
		return;
	}
	new RemoveNoteMarkersModal(app, file, removed, inCode).open();
}
