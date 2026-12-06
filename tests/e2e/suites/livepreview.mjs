// Live preview: what columns show, and work done while switching notes.

import assert from "node:assert/strict";

const leafEl = "app.workspace.getLeavesOfType('markdown')[0].view.containerEl";

const viewExpr = "app.workspace.getLeavesOfType('markdown')[0].view";

/** Text of the note editor's cursor line, or null while a column editor has the focus. */
const noteCursorLine = (o) => o.ev(`(() => {
	const v = ${viewExpr};
	if (document.activeElement?.closest(".amc-embedded-editor")) return null;
	return v.editor.getLine(v.editor.getCursor().line);
})()`);

/** The focused column editor's caret line and caret box, the note's window, and how far the note is scrolled. */
const columnCaret = (o) => o.ev(`(() => {
	const scroller = ${leafEl}.querySelector(".cm-scroller");
	const sel = document.getSelection();
	const node = sel.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel.anchorNode;
	const line = node?.closest?.(".amc-embedded-editor .cm-line");
	const caret = line && sel.rangeCount ? sel.getRangeAt(0).getClientRects()[0] : null;
	const s = scroller.getBoundingClientRect();
	return {line: line?.textContent ?? null, caretTop: caret?.top ?? null, caretBottom: caret?.bottom ?? null, top: s.top, bottom: s.bottom, scrollTop: scroller.scrollTop};
})()`);

/**
 * Opening a column's editor leaves the note where it is (#58), unless the
 * caret would be outside the window: then the note moves just enough to show
 * it. The editor lays the text out differently from the rendering, so the
 * clicked text is not expected to stay under the pointer. Returns how far the
 * note scrolled.
 */
function assertNoteHeld(where, scrollTopBefore, after) {
	assert.ok(after.caretTop !== null && after.caretTop >= after.top - 1 && after.caretBottom <= after.bottom + 1, `${where}: the caret is outside the window: ${JSON.stringify(after)}`);
	const scrolled = after.scrollTop - scrollTopBefore;
	const atEdge = Math.abs(after.caretBottom - after.bottom) < 2 || Math.abs(after.caretTop - after.top) < 2;
	assert.ok(Math.abs(scrolled) < 1 || atEdge, `${where}: the note scrolled by ${scrolled} with the caret inside the window: ${JSON.stringify(after)}`);
	return scrolled;
}

/**
 * Drag the resize handle between a two-column block's columns by `dx` with the
 * mouse or a finger, and return the left column's width saved in the note.
 */
async function dragResize(o, input, dx) {
	await o.call("write", `Resize-${input}.md`, "%% col-start %%\n%% col-break %%\nLeft\n%% col-break %%\nRight\n%% col-end %%\n");
	await o.call("layout", `Resize-${input}.md`);
	await o.sleep(1200);
	const h = await o.ev(`(() => { const r = ${leafEl}.querySelector(".columns-container > .column-resize-handle").getBoundingClientRect(); return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; })()`);
	const steps = [1, 2, 3, 4].map((i) => ({x: h.x + Math.round((dx * i) / 4), y: h.y}));
	if (input === "touch") {
		await o.send("Emulation.setTouchEmulationEnabled", {enabled: true, maxTouchPoints: 5});
		try {
			await o.send("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [h]});
			for (const p of steps) {
				await o.sleep(30);
				await o.send("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [p]});
			}
			await o.send("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
		} finally {
			await o.send("Emulation.setTouchEmulationEnabled", {enabled: false});
		}
	} else {
		await o.send("Input.dispatchMouseEvent", {type: "mouseMoved", ...h});
		await o.send("Input.dispatchMouseEvent", {type: "mousePressed", ...h, button: "left", clickCount: 1});
		for (const p of steps) {
			await o.sleep(30);
			await o.send("Input.dispatchMouseEvent", {type: "mouseMoved", ...p, button: "left", buttons: 1});
		}
		await o.send("Input.dispatchMouseEvent", {type: "mouseReleased", ...steps[3], button: "left", clickCount: 1});
	}
	await o.sleep(800);
	const text = await o.ev(`${viewExpr}.editor.getValue()`);
	return Number(/%% col-break:(\d+)/.exec(text)?.[1] ?? 0);
}

export default [
	{
		name: "the right-click menu items can be turned off (#44)",
		async run(o) {
			const setMenu = (on) => o.ev(`(async () => { const p = app.plugins.plugins["advanced-multi-column"]; p.settings.showInEditorMenu = ${on}; await p.saveSettings(); return true; })()`);
			const menuTitles = async () => {
				await o.call("layout", "Plain.md");
				const pt = await o.ev(`(() => { const l = [...${leafEl}.querySelectorAll(".cm-line")].find((e) => e.textContent.includes("A note without columns")); const r = l.getBoundingClientRect(); return {x: Math.round(r.left + 20), y: Math.round(r.top + r.height / 2)}; })()`);
				await o.send("Input.dispatchMouseEvent", {type: "mousePressed", ...pt, button: "right", clickCount: 1});
				await o.send("Input.dispatchMouseEvent", {type: "mouseReleased", ...pt, button: "right", clickCount: 1});
				await o.sleep(500);
				const titles = await o.ev(`[...document.querySelectorAll(".menu .menu-item-title")].map((t) => t.textContent)`);
				await o.key("Escape");
				await o.sleep(200);
				return titles;
			};
			const ours = (titles) => titles.filter((t) => /^Insert (\d columns|layout|MOC)$/.test(t));
			/** Click the toggle of a row on the plugin's Display settings page. */
			const clickSettingToggle = (name) => o.ev(`(async () => {
				app.setting.open();
				await new Promise((r) => setTimeout(r, 500));
				app.setting.openPagePath("advanced-multi-column", ["Display"]);
				await new Promise((r) => setTimeout(r, 800));
				// The settings page can be in a popout window: search the tab's own document.
				const row = [...app.setting.activeTab.containerEl.ownerDocument.querySelectorAll(".setting-item")].find((s) => s.querySelector(".setting-item-name")?.textContent === ${JSON.stringify(name)});
				row.querySelector(".checkbox-container").click();
				await new Promise((r) => setTimeout(r, 300));
				app.setting.close();
				return true;
			})()`);
			try {
				const on = await menuTitles();
				assert.deepEqual(ours(on), ["Insert 2 columns", "Insert 3 columns", "Insert 4 columns", "Insert layout", "Insert MOC"]);

				// Single items, switched off in settings.
				await clickSettingToggle("Insert 3 columns");
				await clickSettingToggle("Insert MOC");
				assert.deepEqual(await o.ev(`app.plugins.plugins["advanced-multi-column"].settings.hiddenEditorMenuItems`), ["insert-3-columns", "insert-moc"]);
				assert.deepEqual(ours(await menuTitles()), ["Insert 2 columns", "Insert 4 columns", "Insert layout"]);

				await setMenu(false);
				const off = await menuTitles();
				assert.ok(off.length > 0, "no right-click menu opened");
				assert.deepEqual(ours(off), []);
			} finally {
				await o.ev(`(async () => { const p = app.plugins.plugins["advanced-multi-column"]; p.settings.hiddenEditorMenuItems = []; await p.saveSettings(); return true; })()`);
				await setMenu(true);
			}
		},
	},
	{
		name: "dragging the resize handle with the mouse resizes the columns",
		async run(o) {
			const left = await dragResize(o, "mouse", 120);
			assert.ok(left > 55, `left column width after dragging right: ${left}`);
		},
	},
	{
		// Touch screens (iPad) send no mouse events for a drag.
		name: "dragging the resize handle with a finger resizes the columns",
		async run(o) {
			const left = await dragResize(o, "touch", 120);
			assert.ok(left > 55, `left column width after dragging right: ${left}`);
		},
	},
	{
		name: "arrow keys move the cursor into and out of columns (#39)",
		async run(o) {
			await o.call("write", "ArrowCols.md", "Before line\n%% col-start %%\n%% col-break %%\nLeft one\nLeft two\n%% col-break %%\nRight\n%% col-end %%\nAfter line\n");
			await o.call("layout", "ArrowCols.md");
			await o.sleep(1200);
			await o.ev(`(() => { const e = ${viewExpr}.editor; e.focus(); e.setCursor({line: 0, ch: 11}); return true; })()`);
			const step = async (key) => { await o.key(key); await o.sleep(500); };

			await step("ArrowDown");
			assert.equal(await o.ev(`document.activeElement?.closest(".column-item")?.getAttribute("data-amc-edit-key")`), "c0", "Arrow Down did not open the first column");
			await o.type("<");
			await step("ArrowDown");
			await step("ArrowDown");
			assert.equal(await noteCursorLine(o), "After line", "Arrow Down on the column's last line did not leave it");

			await step("ArrowUp");
			assert.equal(await o.ev(`document.activeElement?.closest(".column-item")?.getAttribute("data-amc-edit-key")`), "c1", "Arrow Up did not open the last column");
			await o.type(">");
			await step("ArrowUp");
			assert.equal(await noteCursorLine(o), "Before line", "Arrow Up on the column's first line did not leave it");
			const text = await o.ev(`${viewExpr}.editor.getValue()`);
			assert.ok(text.includes("\n<Left one\n") && text.includes("\nRight>\n"), text);
		},
	},
	{
		name: "column buttons can be placed above the column, away from the resize handle (#40)",
		async run(o) {
			const setPos = (pos) => o.ev(`(async () => { const p = app.plugins.plugins["advanced-multi-column"]; p.settings.columnControlsPosition = ${JSON.stringify(pos)}; await p.saveSettings(); return true; })()`);
			await o.call("layout", "C2.md");
			await o.sleep(1200);
			await setPos("top");
			try {
				const pt = await o.ev(`(() => { const c = ${leafEl}.querySelector(".amc-columns-host .column-item"); const r = c.getBoundingClientRect(); return {x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2)}; })()`);
				await o.send("Input.dispatchMouseEvent", {type: "mouseMoved", x: pt.x, y: pt.y});
				await o.sleep(400);
				const rects = await o.ev(`(() => {
					const c = ${leafEl}.querySelector(".amc-columns-host .column-item");
					const b = c.querySelector(".column-remove-btn").getBoundingClientRect(), r = c.getBoundingClientRect();
					return {btnTop: b.top, btnRight: b.right, colTop: r.top, colRight: r.right, shown: getComputedStyle(c.querySelector(".column-toolbar")).opacity};
				})()`);
				assert.equal(rects.shown, "1");
				assert.ok(rects.btnTop < rects.colTop, `remove button not above the column: ${JSON.stringify(rects)}`);
				assert.ok(rects.colRight - rects.btnRight >= 10, `remove button too close to the column's edge: ${JSON.stringify(rects)}`);
			} finally {
				await setPos("side");
			}
		},
	},
	{
		name: "shows footnote definitions written in columns",
		async run(o) {
			await o.call("layout", "FnCols.md");
			await o.sleep(1200);
			const defs = await o.ev(`[...${leafEl}.querySelectorAll(".amc-columns-host .amc-footnote-def")].map((d) => d.innerText.replace(/\\s+/g, " ").trim())`);
			assert.deepEqual(defs, [
				"1 I also added information here",
				"2 This is something I added, bold, see also [^1]",
				"orphan A definition nobody references",
			]);
		},
	},
	{
		// Checkboxes were matched to task lines by position, and a callout's
		// task line was not counted: clicking it toggled the next task instead.
		name: "a task checkbox in a column toggles its own line, also in a callout",
		async run(o) {
			await o.call("write", "TaskCols.md", "%% col-start %%\n\n%% col-break %%\n\n- [ ] First\n\n> [!todo] Later\n> - [ ] In callout\n\n- [ ] Last\n\n%% col-break %%\n\nRight\n\n%% col-end %%\n");
			await o.call("layout", "TaskCols.md");
			await o.sleep(1500);
			// The editor's text: the file on disk is saved a moment later.
			const lines = () => o.ev(`app.workspace.getLeavesOfType("markdown")[0].view.editor.getValue().split("\\n").filter((l) => /\\[.\\]/.test(l))`);
			for (const [label, expected] of [
				["In callout", ["- [ ] First", "> - [x] In callout", "- [ ] Last"]],
				["Last", ["- [ ] First", "> - [x] In callout", "- [x] Last"]],
			]) {
				const p = await o.ev(`(() => {
					const li = [...${leafEl}.querySelectorAll(".columns-container .column-preview li")].find((l) => l.textContent.trim().endsWith(${JSON.stringify(label)}));
					const r = li.querySelector("input[type=checkbox]").getBoundingClientRect();
					return {x: r.x + r.width / 2, y: r.y + r.height / 2};
				})()`);
				await o.click(p);
				await o.sleep(1200);
				assert.deepEqual(await lines(), expected, `clicking "${label}"`);
			}
		},
	},
	{
		// Columns are shown without their header line, and edits made in the
		// preview were saved without it: the header was deleted from the note.
		name: "ticking a task or changing a nested block keeps the column's header",
		async run(o) {
			await o.call("write", "HeaderCols.md", "%% col-start %%\n\n%% col-break %%\n\n!note: Plan\n- [ ] First task\n\n%% col-start %%\n\n%% col-break %%\n\nInner\n\n%% col-end %%\n\n%% col-break %%\n\nRight\n\n%% col-end %%\n");
			await o.call("layout", "HeaderCols.md");
			await o.sleep(1500);
			const text = () => o.ev(`app.workspace.getLeavesOfType("markdown")[0].view.editor.getValue()`);
			const point = (selector) => o.ev(`(() => {
				const el = ${leafEl}.querySelector(${JSON.stringify(selector)});
				const r = el.getBoundingClientRect();
				return {x: r.x + r.width / 2, y: r.y + r.height / 2};
			})()`);

			await o.click(await point(".columns-container .column-preview input[type=checkbox]"));
			await o.sleep(1200);
			let t = await text();
			assert.ok(t.includes("- [x] First task"), "the task was not ticked");
			assert.ok(t.includes("!note: Plan"), "ticking the task deleted the column header");

			// Add a column inside the nested block (the + appears on hover).
			await o.send("Input.dispatchMouseEvent", {type: "mouseMoved", ...(await point(".columns-nested .column-item"))});
			await o.sleep(300);
			await o.click(await point(".columns-nested .column-item [aria-label='Add column to the right']"));
			await o.sleep(1200);
			t = await text();
			assert.equal((t.match(/col-break/g) ?? []).length, 4, "the nested column was not added");
			assert.ok(t.includes("!note: Plan"), "adding a nested column deleted the column header");
		},
	},
	{
		// The style menu saved its pending box style first, then wrote the
		// layout over the block's old range: the style was lost and the rest
		// of the old end marker was left behind ("%% col-end %%% col-end %%").
		name: "changing the layout after a box style keeps both, and the block intact",
		async run(o) {
			await o.call("write", "LayoutCols.md", "# L\n\n%% col-start %%\n\n%% col-break %%\n\nLeft\n\n%% col-break %%\n\nRight\n\n%% col-end %%\n\nAfter\n");
			await o.call("layout", "LayoutCols.md");
			await o.sleep(1500);
			const p = await o.ev(`(() => {
				const r = ${leafEl}.querySelector(".columns-container .column-item").getBoundingClientRect();
				return {x: r.x + r.width / 2, y: r.y + 20};
			})()`);
			await o.send("Input.dispatchMouseEvent", {type: "mousePressed", ...p, button: "right", buttons: 2, clickCount: 1});
			await o.send("Input.dispatchMouseEvent", {type: "mouseReleased", ...p, button: "right", buttons: 0, clickCount: 1});
			await o.sleep(500);
			const menu = (js) => o.ev(`(() => { const m = document.querySelector(".columns-style-popover"); ${js} })()`);
			await menu(`[...m.querySelectorAll("[role=tab]")].find((b) => b.textContent.trim() === "All columns").click(); return true;`);
			await o.sleep(300);
			await menu(`const s = m.querySelector("select[aria-label='Box background']"); s.value = "secondary"; s.dispatchEvent(new Event("change", {bubbles: true})); return true;`);
			await o.sleep(300);
			await menu(`[...m.querySelectorAll(".amc-menu-layout button")].find((b) => b.textContent.trim() === "Stacked").click(); return true;`);
			await o.sleep(1200);
			const text = await o.ev(`app.workspace.getLeavesOfType("markdown")[0].view.editor.getValue()`);
			assert.match(text, /%% col-start:[^%]*b:secondary/, "the box background was lost");
			assert.match(text, /%% col-start:[^%]*l:stack/, "the layout was not saved");
			assert.ok(text.endsWith("%% col-end %%\n\nAfter\n"), `the block's end is damaged:\n${text}`);
		},
	},
	{
		// The header buttons saved the pending style first, then acted on the
		// block's old range and columns: the action was dropped.
		name: "a style menu button after a style change keeps both",
		async run(o) {
			await o.call("write", "MenuCols.md", "# M\n\n%% col-start %%\n\n%% col-break %%\n\nLeft\n\n%% col-break %%\n\nRight\n\n%% col-end %%\n\nAfter\n");
			await o.call("layout", "MenuCols.md");
			await o.sleep(1500);
			const p = await o.ev(`(() => {
				const r = ${leafEl}.querySelector(".columns-container .column-item").getBoundingClientRect();
				return {x: r.x + r.width / 2, y: r.y + 20};
			})()`);
			await o.send("Input.dispatchMouseEvent", {type: "mousePressed", ...p, button: "right", buttons: 2, clickCount: 1});
			await o.send("Input.dispatchMouseEvent", {type: "mouseReleased", ...p, button: "right", buttons: 0, clickCount: 1});
			await o.sleep(500);
			const menu = (js) => o.ev(`(() => { const m = document.querySelector(".columns-style-popover"); ${js} })()`);
			await menu(`[...m.querySelectorAll("[role=tab]")].find((b) => b.textContent.trim() === "This column").click(); return true;`);
			await o.sleep(300);
			await menu(`const s = m.querySelector("select[aria-label='Background']"); s.value = "blue-soft"; s.dispatchEvent(new Event("change", {bubbles: true})); return true;`);
			await o.sleep(300);
			await menu(`m.querySelector("[aria-label='Add column']").click(); return true;`);
			await o.sleep(1200);
			const text = await o.ev(`app.workspace.getLeavesOfType("markdown")[0].view.editor.getValue()`);
			assert.equal((text.match(/col-break/g) ?? []).length, 3, `the column was not added:\n${text}`);
			assert.match(text, /col-break:[^%]*b:blue-soft/, "the background was lost");
			assert.ok(text.endsWith("%% col-end %%\n\nAfter\n"), `the block's end is damaged:\n${text}`);
		},
	},
	{
		name: "switching notes in live preview does not lay out reading view's columns",
		async run(o) {
			await o.call("layout", "Long.md");
			await o.sleep(1500);
			const builds = await o.ev(`(async () => {
				const rv = ${leafEl}.querySelector(".markdown-reading-view");
				let builds = 0;
				const mo = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.classList?.contains("columns-rv-wrapper")) builds++; });
				mo.observe(rv, {childList: true, subtree: true});
				await __amcTest.open("L", "Long2.md", "source");
				await new Promise((r) => setTimeout(r, 2000));
				mo.disconnect();
				return builds;
			})()`);
			assert.equal(builds, 0);
		},
	},
	{
		name: "clicking text far down a long column edits it there, without scrolling away",
		async run(o) {
			const lines = Array.from({length: 80}, (_, i) => `Left line ${i + 1} of a long column, with words to wrap.`).join("\n\n");
			await o.call("write", "LongColumn.md", `# Long column\n\nIntro.\n\n%% col-start %%\n%% col-break %%\n${lines}\n%% col-break %%\nShort right column.\n%% col-end %%\n\nTail.\n`);
			await o.call("layout", "LongColumn.md");
			await o.sleep(800);
			for (const n of [40, 75]) {
				const needle = `Left line ${n} of`;
				const before = await o.ev(`(async () => {
					const p = [...${leafEl}.querySelectorAll(".column-preview p")].find((e) => e.textContent.startsWith(${JSON.stringify(needle)}));
					p.scrollIntoView({block: "center"});
					await new Promise((r) => setTimeout(r, 500));
					const r = p.getBoundingClientRect();
					return {x: Math.round(r.left + 40), y: Math.round(r.top + 10), scrollTop: ${leafEl}.querySelector(".cm-scroller").scrollTop};
				})()`);
				await o.click(before);
				await o.sleep(800);
				const after = await columnCaret(o);
				assert.ok(after.line?.startsWith(needle), `the caret is not on the clicked line ${n}: ${after.line}`);
				assertNoteHeld(`line ${n}`, before.scrollTop, after);
				await o.key("Escape");
				await o.sleep(500);
			}
		},
	},
	{
		name: "clicking into short columns partly off-screen does not jump to the column's top (#56)",
		async run(o) {
			const para = (label, n) => Array.from({length: n}, (_, i) => `${label} ${i + 1}.`).join("\n\n");
			const col = (c) => Array.from({length: 4}, (_, i) => `Col${c} line ${i + 1} with some words.`).join("\n\n");
			await o.call("write", "ShortColumns.md", `# Short columns\n\n${para("Intro paragraph", 40)}\n\n%% col-start %%\n%% col-break:b:primary %%\n${col(1)}\n%% col-break:b:primary %%\n${col(2)}\n%% col-break:b:primary %%\n${col(3)}\n%% col-end %%\n\n${para("Tail paragraph", 40)}\n`);
			await o.call("layout", "ShortColumns.md");
			await o.sleep(800);
			// The block's bottom below the window (the margin CodeMirror capped
			// at the column editor's height), then its top above it (the scroll
			// Obsidian asks for when the editor loads its text).
			for (const [place, c, n] of [["bottom", 1, 4], ["bottom", 3, 1], ["top", 2, 4]]) {
				const needle = `Col${c} line ${n} with`;
				const before = await o.ev(`(async () => {
					const view = ${viewExpr};
					const lines = view.editor.getValue().split(String.fromCharCode(10));
					const at = {line: lines.findIndex((l) => l.startsWith("%% col-start")), ch: 0};
					view.editor.scrollIntoView({from: at, to: at}, true);
					await new Promise((r) => setTimeout(r, 500));
					const scroller = ${leafEl}.querySelector(".cm-scroller");
					const s = scroller.getBoundingClientRect();
					const top = ${leafEl}.querySelector(".columns-container").getBoundingClientRect().top;
					scroller.scrollTop += ${JSON.stringify(place)} === "bottom" ? top - (s.bottom - 250) : top - s.top + 200;
					await new Promise((r) => setTimeout(r, 500));
					const p = [...${leafEl}.querySelectorAll(".column-preview p")].find((e) => e.textContent.startsWith(${JSON.stringify(needle)}));
					const r = p.getBoundingClientRect();
					return {x: Math.round(r.left + 30), y: Math.round(r.top + r.height / 2), scrollTop: scroller.scrollTop};
				})()`);
				await o.click(before);
				await o.sleep(800);
				const after = await columnCaret(o);
				const where = `${place} off-screen, column ${c} line ${n}`;
				assert.ok(after.line?.startsWith(needle), `${where}: the caret is not on the clicked line: ${after.line}`);
				assertNoteHeld(where, before.scrollTop, after);
				await o.key("Escape");
				await o.sleep(500);
			}
		},
	},
	{
		name: "a column block is indented like the lines of its heading section (#54)",
		async run(o) {
			await o.call("write", "Indented.md", "# Top\n\nIntro.\n\n## Options\n\nSome options.\n\n### Update\n\nUnder the third level.\n\n%% col-start %%\n%% col-break %%\nLeft\n%% col-break %%\nRight\n%% col-end %%\n\nAfter the first block.\n\n#### Deeper\n%% col-start %%\n%% col-break %%\nLeft\n%% col-break %%\nRight\n%% col-end %%\nUnder the fourth level.\n");
			await o.call("layout", "Indented.md");
			await o.sleep(800);
			const measure = () => o.ev(`(() => {
				const rect = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; };
				const lines = [...${leafEl}.querySelectorAll(".cm-line")];
				const line = (text) => rect(lines.find((l) => l.textContent === text));
				return {hosts: [...${leafEl}.querySelectorAll(".cm-content > .amc-columns-host")].map(rect), after: line("After the first block."), under: line("Under the fourth level.")};
			})()`);
			const base = await measure();
			// What Heading Level Indent does to lines: an inline left and width,
			// 30px per level, a heading at its parent's level. Classes come from
			// the editor, as the page has no module loader.
			await o.ev(`(() => {
				const cm = ${viewExpr}.editor.cm;
				const EditorView = cm.constructor;
				const StateEffect = EditorView.scrollIntoView(0).constructor;
				let Decoration = null;
				for (const set of cm.state.facet(EditorView.decorations)) {
					const value = typeof set === "function" ? null : set.iter().value;
					if (!value) continue;
					for (let c = value.constructor; c && !Decoration; c = Object.getPrototypeOf(c)) if (typeof c.line === "function") Decoration = c;
					if (Decoration) break;
				}
				window.__amcIndent = true;
				const indent = EditorView.decorations.of((view) => {
					if (!window.__amcIndent) return Decoration.none;
					const width = view.contentDOM.clientWidth;
					const ranges = [];
					let level = 0;
					for (let n = 1; n <= view.state.doc.lines; n++) {
						const line = view.state.doc.line(n);
						const heading = /^(#{1,6}) /.exec(line.text);
						if (heading) level = heading[1].length;
						const left = 30 * (heading ? level - 1 : level);
						if (left > 0) ranges.push(Decoration.line({attributes: {style: "left:" + left + "px;width:" + (width - left) + "px;"}}).range(line.from));
					}
					return Decoration.set(ranges);
				});
				window.__amcIndentRefresh = () => cm.dispatch({effects: StateEffect.define().of(null)});
				cm.dispatch({effects: StateEffect.appendConfig.of(indent)});
			})()`);
			try {
				await o.sleep(600);
				const on = await measure();
				assert.equal(on.hosts.length, 2);
				assert.ok(on.after[0] > base.after[0] + 50, `the lines are not indented: ${JSON.stringify(on)}`);
				assert.deepEqual(on.hosts[0], on.after, `the block under the third level is not lined up with its lines: ${JSON.stringify(on)}`);
				// Right after a heading, the block takes the indent of the line below it.
				assert.deepEqual(on.hosts[1], on.under, `the block under the fourth level is not lined up with its lines: ${JSON.stringify(on)}`);

				await o.ev("window.__amcIndent = false; window.__amcIndentRefresh()");
				await o.sleep(600);
				const off = await measure();
				assert.deepEqual(off.hosts, base.hosts, `the blocks kept an indent: ${JSON.stringify({base, off})}`);
			} finally {
				await o.ev("window.__amcIndent = false; window.__amcIndentRefresh?.()");
			}
		},
	},
	{
		name: "clicking into a column leaves the note where it is (#58)",
		async run(o) {
			// The rendered column and its editor lay the text out differently
			// (blank lines, wrapping, the cursor line's syntax); a larger line
			// height, like the reporter's snippet, widens the difference.
			const words = "Some words that make this paragraph wrap across a few lines of the column.";
			const col = (c) => Array.from({length: 6}, (_, i) => `C${c}p${i + 1} ${words}`).join("\n\n");
			await o.call("write", "StillNote.md", `# Still note\n\nIntro.\n\n%% col-start %%\n%% col-break:b:primary %%\n${col(1)}\n%% col-break:b:primary %%\n${col(2)}\n%% col-break:b:primary %%\n${col(3)}\n%% col-end %%\n\nTail.\n`);
			await o.call("layout", "StillNote.md");
			await o.ev(`(() => {
				const s = document.createElement("style");
				s.id = "amc-e2e-58";
				s.textContent = ".columns-container { line-height: 1.9; text-align: justify; }";
				document.head.appendChild(s);
			})()`);
			await o.sleep(800);
			try {
				let still = 0;
				for (const [c, n] of [[1, 2], [2, 3], [3, 4], [3, 5]]) {
					const needle = `C${c}p${n} `;
					const before = await o.ev(`(async () => {
						const scroller = ${leafEl}.querySelector(".cm-scroller");
						scroller.scrollTop = 0;
						await new Promise((r) => setTimeout(r, 300));
						const p = [...${leafEl}.querySelectorAll(".column-preview p")].find((e) => e.textContent.startsWith(${JSON.stringify(needle)}));
						const r = p.getBoundingClientRect();
						const block = ${leafEl}.querySelector(".columns-container").getBoundingClientRect().top;
						return {x: Math.round(r.left + 30), y: Math.round(r.top + 8), scrollTop: scroller.scrollTop, block};
					})()`);
					await o.click(before);
					await o.sleep(800);
					const after = await columnCaret(o);
					const block = await o.ev(`${leafEl}.querySelector(".columns-container").getBoundingClientRect().top`);
					const where = `column ${c} paragraph ${n} (clicked at y=${before.y})`;
					assert.ok(after.line?.startsWith(needle), `${where}: the caret is not on the clicked paragraph: ${after.line}`);
					const scrolled = assertNoteHeld(where, before.scrollTop, after);
					assert.ok(Math.abs(block + scrolled - before.block) < 1, `${where}: the block moved from y=${before.block} to y=${block} (note scrolled by ${scrolled})`);
					still += Math.abs(scrolled) < 1 ? 1 : 0;
					await o.key("Escape");
					await o.sleep(500);
				}
				// The clicks well inside the window must not scroll at all.
				assert.ok(still >= 3, `only ${still} clicks left the note still`);
			} finally {
				await o.ev(`document.getElementById("amc-e2e-58")?.remove()`);
			}
		},
	},
	{
		name: "an empty task on a column's last line is a task, and stays one when the block is saved (#51)",
		async run(o) {
			await o.call("write", "EmptyTask.md", "# Empty task\n\n%% col-start %%\n%% col-break %%\n- [ ] \n%% col-break %%\nRight\n%% col-end %%\n");
			const boxes = async (mode) => {
				if (mode === "preview") assert.ok(await o.call("openReading", "EmptyTask.md"), "the note's columns did not show");
				else await o.call("layout", "EmptyTask.md", undefined, mode);
				const root = mode === "source" ? ".amc-columns-host" : ".columns-rv-wrapper";
				let counts = [];
				for (let i = 0; i < 20; i++) {
					await o.sleep(200);
					counts = await o.ev(`[...${leafEl}.querySelectorAll(${JSON.stringify(root + " .column-item")})].map((c) => c.querySelectorAll("input.task-list-item-checkbox").length)`);
					if (counts.length === 2 && counts[0] === 1) break;
				}
				return counts;
			};
			assert.deepEqual(await boxes("source"), [1, 0], "live preview");
			assert.deepEqual(await boxes("preview"), [1, 0], "reading view");
			// Editing the other column writes the whole block again.
			await o.call("layout", "EmptyTask.md");
			await o.click(await o.call("columnPoint", "L", 1));
			await o.sleep(600);
			assert.ok(await o.call("focusInColumnEditor", "L"), "the column editor did not open");
			await o.type("Edited ");
			await o.key("Escape");
			let text = "";
			for (let i = 0; i < 30 && !text.includes("Edited"); i++) {
				await o.sleep(200);
				text = await o.call("read", "EmptyTask.md");
			}
			assert.ok(text.includes("Edited"), `the edit was not saved: ${JSON.stringify(text)}`);
			assert.ok(/^- \[ \] $/m.test(text), `the task lost its trailing space: ${JSON.stringify(text)}`);
		},
	},
	{
		name: "each extra blank line in a column adds a line (#61)",
		async run(o) {
			await o.call("write", "Blanks.md", "%% col-start %%\n%% col-break %%\nP1\n\nP2\n\n\nP3\n\n\n\nP4\n\n- L1\n\n- L2\n\n\n- L3\n%% col-break %%\nRight\n%% col-end %%\n");
			await o.call("layout", "Blanks.md");
			await o.sleep(800);
			const tops = await o.ev(`(() => {
				const col = ${leafEl}.querySelector(".column-preview");
				const at = (t) => [...col.querySelectorAll("p, li")].find((e) => e.firstChild?.textContent.trim() === t)?.getBoundingClientRect();
				return Object.fromEntries(["P1", "P2", "P3", "P4", "L1", "L2", "L3"].map((t) => { const r = at(t); return [t, r ? [r.top, r.bottom] : null]; }));
			})()`);
			const gap = (a, b) => tops[b][0] - tops[a][1];
			for (const t of Object.keys(tops)) assert.ok(tops[t], `${t} is not shown: ${JSON.stringify(tops)}`);
			const step = gap("P2", "P3") - gap("P1", "P2");
			assert.ok(step > 8, `two blank lines are spaced like one: ${JSON.stringify(tops)}`);
			assert.ok(Math.abs(gap("P3", "P4") - gap("P2", "P3") - step) < 2, `three blank lines do not add another line: ${JSON.stringify(tops)}`);
			assert.ok(Math.abs(gap("L2", "L3") - gap("L1", "L2") - step) < 2, `list items: two blank lines do not add a line: ${JSON.stringify(tops)}`);
		},
	},
];
