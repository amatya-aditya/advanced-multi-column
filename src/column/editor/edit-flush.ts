import {MarkdownView, Plugin} from "obsidian";
import {addMarkdownViewHooks, isLoadingFile} from "../view-hooks";
import {EDIT_KEY_ATTR, FORCE_COMMIT_EVENT} from "./live-edit";

/**
 * Commit the open column editors of a view into its note. Commits go straight
 * into the view's editor, synchronously. Returns whether the note changed.
 */
export function commitOpenColumnEditors(view: MarkdownView): boolean {
	// A hidden or loading editor may still have widgets for a different file.
	if (!view.file || view.getMode() !== "source" || isLoadingFile(view)) return false;
	const open = view.containerEl.querySelectorAll(`[${EDIT_KEY_ATTR}].is-editing`);
	if (open.length === 0) return false;
	const before = view.editor.getValue();
	open.forEach((el) => el.dispatchEvent(new CustomEvent(FORCE_COMMIT_EVENT)));
	// dispatchUpdate already synchronizes real edits with the other panes.
	// Closing a clean editor must never publish a snapshot or schedule a save.
	return view.editor.getValue() !== before;
}

/**
 * Column text lives only in the open column editor until it closes, so commit
 * it whenever a note is about to go away:
 * - A pane lets go of a note (another note opens in it, or it closes): commit
 *   before the switch starts (see view-hooks). The pane is then still one of
 *   the note's users, so the commit reaches other panes showing the note and
 *   is saved with it. Saving the draft later, once the editor was torn down,
 *   raced the pane's own save and Obsidian's merge into the other pane (lost
 *   or duplicated text).
 * - The view switches to reading: the reading view renders the editor's text
 *   at once, before the column editor's blur commit, and the draft was lost.
 * - Obsidian quits: closing the app closes no editor first.
 */
export function registerColumnEditFlush(plugin: Plugin): void {
	addMarkdownViewHooks(plugin, {
		beforeFileChange: (view) => commitOpenColumnEditors(view),
		beforeModeChange: (view) => commitOpenColumnEditors(view),
	});

	plugin.registerEvent(plugin.app.workspace.on("quit", (tasks) => {
		for (const leaf of plugin.app.workspace.getLeavesOfType("markdown")) {
			const view = leaf.view;
			if (!(view instanceof MarkdownView) || !commitOpenColumnEditors(view)) continue;
			const file = view.file;
			tasks.add(async () => {
				if (view.file === file && !isLoadingFile(view)) await view.save();
			});
		}
	}));
}
