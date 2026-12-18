// Runs last: closes Obsidian.

import assert from "node:assert/strict";
import {readFileSync, statSync} from "node:fs";
import {join} from "node:path";
import {fencedColumnNote} from "../lib/fixtures.mjs";

export default [
	{
		// The vault's Any Block stand-in rebuilds the restored view (see rebuildViewPlugin).
		name: "restoring reading tabs opened from live preview leaves fenced code untouched (#63)",
		async run(o) {
			const notes = [];
			for (const label of ["[]", "other content", "[abc, xyz]", "[abc]"]) {
				const path = `Restart${notes.length}.md`;
				const text = fencedColumnNote(label);
				await o.call("write", path, text);
				const file = join(o.vaultDir, path);
				notes.push({path, label, file, text, modified: statSync(file).mtimeMs});
				if (notes.length === 1) await o.call("layout", path);
				else await o.ev(`app.workspace.getLeaf("tab").openFile(app.vault.getAbstractFileByPath("${path}"), {active:true, state:{mode:"source", source:false}}).then(() => true)`);
				await o.sleep(500);
				const view = "app.workspace.activeLeaf.view";
				assert.equal(await o.ev(`${view}.containerEl.querySelector(".amc-columns-host pre code")?.textContent.trim()`), `# ${label}`);
				await o.ev('app.commands.executeCommandById("markdown:toggle-preview")');
				await o.sleep(600);
				assert.equal(await o.ev(`${view}.getMode()`), "preview");
			}
			await o.restart();
			assert.equal(await o.ev("window.amcE2eRebuilds"), 1, "the stand-in did not rebuild the restored view");
			assert.equal(await o.call("activeFile"), "Restart3.md");
			// Obsidian can defer restoring background tabs until they are shown.
			for (const {path, label} of notes.reverse()) {
				await o.ev(`(async () => {
					const leaf = app.workspace.getLeavesOfType("markdown").find(l => l.getViewState().state.file === "${path}");
					await app.workspace.revealLeaf(leaf);
					app.workspace.setActiveLeaf(leaf, {focus: true});
				})()`);
				await o.sleep(800);
				assert.equal(await o.call("activeFile"), path);
				assert.equal(await o.ev("app.workspace.activeLeaf.view.getMode()"), "preview");
				assert.equal(await o.ev('app.workspace.activeLeaf.view.containerEl.querySelector(".columns-rv-wrapper pre code")?.textContent.trim()'), `# ${label}`);
			}
			for (const {file, text, modified} of notes) {
				assert.equal(readFileSync(file, "utf8"), text, file);
				assert.equal(statSync(file).mtimeMs, modified, `rewrote ${file}`);
			}
		},
	},
	{
		name: "keeps column edits when Obsidian is closed while a column is being edited",
		closesObsidian: true,
		async run(o) {
			await o.call("layout", "A.md");
			const p = await o.call("columnPoint", "L", 0);
			await o.click(p);
			await o.sleep(250);
			assert.ok(await o.call("isEditingColumn", "L"));
			const t = `quit${Date.now().toString(36)}`;
			await o.type(` ${t}`);
			await o.sleep(150);
			await o.quit();
			assert.ok(readFileSync(join(o.vaultDir, "A.md"), "utf8").includes(t), "the column edit was not saved");
		},
	},
];
