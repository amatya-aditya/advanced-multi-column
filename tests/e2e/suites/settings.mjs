// Removing column markers: from every note (settings, before uninstalling) and from one note.

import assert from "node:assert/strict";

const MARKED = [
	"# Marked",
	"",
	"Intro.",
	"",
	"%% col-start:moc:moc-x %%",
	"",
	"%% col-break:w:30,b:primary %%",
	"",
	"Left",
	"",
	"%% col-break %%",
	"",
	"Right",
	"",
	"%% col-end %%",
	"",
	"%% a comment that stays %%",
	"",
	"```md",
	"%% col-start %%",
	"%% col-end %%",
	"```",
	"",
	"Outro.",
	"",
].join("\n");

const EXPECTED = [
	"# Marked",
	"",
	"Intro.",
	"",
	"Left",
	"",
	"Right",
	"",
	"%% a comment that stays %%",
	"",
	"```md",
	"%% col-start %%",
	"%% col-end %%",
	"```",
	"",
	"Outro.",
	"",
].join("\n");

const NESTED = "%% col-start %%\n\n%% col-break %%\n\nA\n\n%% col-start %%\n\n%% col-break %%\n\nA1\n\n%% col-end %%\n\n%% col-break %%\n\nB\n\n%% col-end %%\n";

/** The settings window (a popout) document, as an expression. */
const settingsDoc = "app.setting.modalEl.ownerDocument";

export default [
	{
		name: "removing all column markers keeps the notes' text, other comments and code examples",
		async run(o) {
			// The removal changes every note in the vault: keep the others as they are.
			const backup = await o.ev(`(async () => {
				const out = {};
				for (const f of app.vault.getMarkdownFiles()) out[f.path] = await app.vault.read(f);
				return out;
			})()`);
			try {
				await o.call("write", "Marked.md", MARKED);
				await o.call("write", "Nested.md", NESTED);
				await o.ev(`(async () => {
					app.setting.open();
					await new Promise((r) => setTimeout(r, 1000));
					app.setting.openTabById("advanced-multi-column");
					await new Promise((r) => setTimeout(r, 800));
					const row = [...${settingsDoc}.querySelectorAll(".setting-item")]
						.find((e) => e.querySelector(".setting-item-name")?.textContent === "Remove all column markers");
					row.scrollIntoView();
					row.querySelector("button").click();
					return true;
				})()`);
				const dialog = await o.ev(`(async () => {
					for (let i = 0; i < 100; i++) {
						const modal = ${settingsDoc}.querySelector(".modal.amc-remove-markers");
						const confirm = [...(modal?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Remove markers");
						if (confirm) return {text: modal.textContent, disabled: confirm.disabled};
						await new Promise((r) => setTimeout(r, 100));
					}
					return null;
				})()`);
				assert.ok(dialog, "the dialog did not show the scan");
				assert.match(dialog.text, /inside code blocks will be left/, "markers in code blocks were not reported");
				assert.match(dialog.text, /Found \d+ column markers in \d+ notes:/, "the scan result was not shown");
				assert.equal(dialog.disabled, true, "the remove button worked without the confirmation phrase");

				const result = await o.ev(`(async () => {
					const modal = ${settingsDoc}.querySelector(".modal.amc-remove-markers");
					const input = modal.querySelector("input[type=text]");
					const confirm = [...modal.querySelectorAll("button")].find((b) => b.textContent === "Remove markers");
					input.value = "delete all amc";
					input.dispatchEvent(new Event("input"));
					const stillDisabled = confirm.disabled;
					input.value = "Delete all AMC markers";
					input.dispatchEvent(new Event("input"));
					const enabled = !confirm.disabled;
					confirm.click();
					for (let i = 0; i < 100 && !/^Removed /.test(modal.querySelector("p")?.textContent ?? ""); i++) {
						await new Promise((r) => setTimeout(r, 100));
					}
					return {stillDisabled, enabled, summary: modal.querySelector("p")?.textContent};
				})()`);
				assert.equal(result.stillDisabled, true, "a partial phrase enabled the button");
				assert.equal(result.enabled, true, "the phrase did not enable the button");
				assert.match(result.summary ?? "", /^Removed \d+ column markers? from \d+ notes?\.$/);

				const files = await o.ev(`(async () => ({
					marked: await app.vault.adapter.read("Marked.md"),
					nested: await app.vault.adapter.read("Nested.md"),
				}))()`);
				assert.equal(files.marked, EXPECTED);
				assert.equal(files.nested, "A\n\nA1\n\nB\n");
			} finally {
				await o.ev(`(async () => {
					${settingsDoc}.querySelectorAll(".modal-container .modal-close-button").forEach((b) => b.click());
					app.setting.close();
					const backup = ${JSON.stringify(backup)};
					for (const [path, text] of Object.entries(backup)) await app.vault.adapter.write(path, text);
					for (const path of ["Marked.md", "Nested.md"]) {
						const file = app.vault.getAbstractFileByPath(path);
						if (file) await app.vault.delete(file);
					}
					return true;
				})()`);
				await o.sleep(800);
			}
		},
	},
	{
		name: "removing the column markers from one note asks once, keeps its text, and can be undone",
		async run(o) {
			const view = "app.workspace.getLeavesOfType('markdown')[0].view";
			const COMMAND = "advanced-multi-column:remove-markers-from-note";
			const TITLE = "Remove column markers from note";
			// Whether the command palette offers the command (executeCommandById
			// reports true whenever the command exists).
			const offered = () => o.ev(`app.commands.findCommand(${JSON.stringify(COMMAND)}).checkCallback(true)`);
			// Titles of the editor's right-click menu items, through a stand-in menu.
			const menuTitles = () => o.ev(`(() => {
				const v = ${view};
				const titles = [];
				const item = {setSection: () => item, setTitle: (t) => { titles.push(t); return item; }, setIcon: () => item, onClick: () => item, setChecked: () => item, setDisabled: () => item, setSubmenu: () => ({addItem() {}, addSeparator() {}})};
				const menu = {addItem(cb) { cb(item); return menu; }, addSeparator: () => menu};
				app.workspace.trigger("editor-menu", menu, v.editor, v);
				return titles;
			})()`);
			/** Run the command, check the dialog (no phrase to type), and press its remove button. */
			const removeWithDialog = async (where) => {
				assert.equal(await offered(), true, `${where}: the command palette does not offer the command`);
				await o.ev(`app.commands.executeCommandById(${JSON.stringify(COMMAND)})`);
				const dialog = await o.ev(`(async () => {
					for (let i = 0; i < 50; i++) {
						const modal = document.querySelector(".modal.amc-remove-markers");
						const remove = [...(modal?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Remove markers");
						if (remove) {
							const info = {text: modal.textContent, typed: !!modal.querySelector("input[type=text]"), disabled: remove.disabled};
							remove.click();
							return info;
						}
						await new Promise((r) => setTimeout(r, 100));
					}
					return null;
				})()`);
				assert.ok(dialog, `${where}: the dialog did not open`);
				assert.match(dialog.text, /Remove 4 column markers from "OneNote"\?/, `${where}: ${dialog.text}`);
				assert.equal(dialog.typed, false, `${where}: the dialog asks for a phrase`);
				assert.equal(dialog.disabled, false, `${where}: the remove button is disabled`);
				await o.sleep(800);
			};
			try {
				await o.call("write", "OneNote.md", MARKED);
				await o.call("layout", "OneNote.md");
				assert.ok((await menuTitles()).includes(TITLE), "the right-click menu has no item to remove the markers");

				// In the editor: the change goes through it, so it can be undone.
				await removeWithDialog("editing");
				assert.equal(await o.ev(`${view}.editor.getValue()`), EXPECTED, "the note's text was not kept");
				assert.ok(!(await menuTitles()).includes(TITLE), "the menu offers to remove markers from a note without any");
				assert.equal(await offered(), false, "the command is offered for a note without markers");
				await o.ev(`${view}.editor.undo()`);
				assert.equal(await o.ev(`${view}.editor.getValue()`), MARKED, "undo did not bring the markers back");

				// In reading view: the note's file is changed.
				await o.call("layout", "Plain.md");
				await o.call("write", "OneNote.md", MARKED);
				await o.call("openReading", "OneNote.md");
				await removeWithDialog("reading view");
				assert.equal(await o.ev(`app.vault.adapter.read("OneNote.md")`), EXPECTED, "the note's file was not changed as expected");
			} finally {
				await o.ev(`(async () => {
					document.querySelectorAll(".modal-container .modal-close-button").forEach((b) => b.click());
					const file = app.vault.getAbstractFileByPath("OneNote.md");
					if (file) await app.vault.delete(file);
					return true;
				})()`);
			}
		},
	},
];
