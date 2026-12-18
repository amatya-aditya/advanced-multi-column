// Notes of the test vault, written fresh for every run.

import {mkdirSync, writeFileSync} from "node:fs";
import {join} from "node:path";

const cols = (...columns) => ["%% col-start %%", "", ...columns.flatMap((c) => ["%% col-break %%", "", c, ""]), "%% col-end %%"].join("\n");

/**
 * Stand-in for Any Block (#63). While the workspace restores, its
 * post-processor rebuilds the active view on a non-empty `[...]`, as Any
 * Block's check does. That rebuild made Obsidian save a restored note empty.
 */
export const rebuildViewPlugin = {
	id: "amc-e2e-rebuild-view",
	files: {
		"manifest.json": JSON.stringify({id: "amc-e2e-rebuild-view", name: "AMC e2e rebuild view", version: "1.0.0", minAppVersion: "1.0.0", description: "Test stand-in for Any Block.", author: "AMC e2e", isDesktopOnly: false}),
		"main.js": `const {MarkdownView, Plugin} = require("obsidian");
module.exports = class extends Plugin {
	onload() {
		const done = new Set();
		this.registerMarkdownPostProcessor((el, ctx) => {
			if (this.app.workspace.layoutReady || done.has(ctx.sourcePath) || !/\\[\\w[^\\]]*\\]/.test(el.textContent)) return;
			done.add(ctx.sourcePath);
			window.amcE2eRebuilds = (window.amcE2eRebuilds ?? 0) + 1;
			this.app.workspace.getActiveViewOfType(MarkdownView)?.leaf.rebuildView();
		});
	}
};
`,
	},
};

/** The entire note is a single compact block, as in #63. */
export function fencedColumnNote(label) {
	return ["%% col-start %%", "%% col-break:b:primary %%", "- left", "%% col-break:b:primary %%",
		"- right", "", "```bash", `# ${label}`, "```", "%% col-end %%"].join("\n");
}

/** A long note: `sections` sections, a column block every third, embeds, code, lists. */
function longNote(title, word, sections) {
	const lorem = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.";
	const out = ["---", "tags: long", "---", `# ${title}`, ""];
	for (let i = 1; i <= sections; i++) {
		out.push(`## ${word} ${i}`, "", `${lorem} [[A]] and [[Plain]] in section ${i}.`, "");
		if (i % 3 === 0) {
			out.push(cols(`### Left ${i}\n\nLeft text ${i}.\n\n- item ${i}.1\n\t- child ${i}.1.1\n- item ${i}.2`, `Right text ${i} with a [[B]] link.\n\n> [!note] Callout ${i}\n> inside a column`), "");
		}
		if (i % 25 === 0) out.push("![[I31C]]", "");
		if (i % 7 === 0) out.push("```js", `console.log(${i});`, "```", "");
	}
	out.push("## End", "", "The end.", "");
	return out.join("\n");
}

const NOTES = {
	"A.md": `---\ntags: test\n---\n# Note A\n\nA normal paragraph.\n\n${cols("first column", "second column")}\n\nafter\n`,
	"B.md": `# Note B\n\n${cols("B left", "B right")}\n`,
	"C2.md": `# Note C2\n\nIntro text of C2.\n\n${cols("C2 left", "C2 right")}\n\nC2 tail.\n`,
	"Plain.md": "# Plain\n\nA note without columns.\n",
	"Plain2.md": "# Plain2\n\nAnother note without columns.\n",
	"Stacked.md": "# Stacked\n\n%% col-start:l:stack %%\n\n%% col-break %%\n\nColumn 1\n\n%% col-break %%\n\nColumn 2\n\n%% col-end %%\n",
	"Sep.md": "# Sep\n\n%% col-start %%\n\n%% col-break %%\n\nColumn 1\n\n%% col-break:0,sep:true,sc:red,sw:2 %%\n\nColumn 2\n\n%% col-break %%\n\nColumn 3\n\n%% col-end %%\n",
	"I31A.md": "![[I31B]]\n",
	"I31B.md": `# B\n\n${cols("Left column of B.", "Right column of B.")}\n\n![[I31C]]\n`,
	"I31C.md": `# C\n\n${cols("Left column of C.", "Right column of C.")}\n`,
	"I30.md": `# Outside heading\n\nText under outside heading.\n\n- outer item\n\t- child item\n\t- child item 2\n\n${cols("## Inside heading\n\nText under inside heading.\n\n- in item\n\t- in child", "Right side.")}\n\n## Second outside heading\n\nTail text.\n`,
	"Hover.md": `# Hover\n\nOutside link [[Plain]] here.\n\n${cols("Inside link [[Plain2]] here.", "Right [[A]].")}\n`,
	"Links.md": `# Links\n\n${cols("Link [[Plain]], [site](https://example.com/amc) and #amctag.\n\nPlain words.\n\n![[pic.png|40]]", "![[Linky]]")}\n`,
	"Linky.md": "Embedded [[Plain2]] link.\n",
	"FnCols.md": `# Footnotes in columns\n\n${cols("This is the reference notes cited in [^1]\n\n[^1]: I also added information here", "This is reference in 2nd column [^2]\n\n[^2]: This is something I added, **bold**, see also [^1]\n\n[^orphan]: A definition nobody references")}\n`,
	// Issue #38: <center> HTML blocks in columns, with a blank line before their markdown.
	"Center.md": "# Center\n\n> [!example] Overview\n>\n\n---\n\n%% col-start %%\n%% col-break %%\n<center>\n\n![[pic.png|40]]\n<small>Left caption.</small>\n</center>\n%% col-break %%\n<center>\n\n![[pic.png|40]]\n<small>Right caption.</small>\n</center>\n%% col-end %%\n\n> [!NOTE] Key Concepts\n>\n\n## Prelude\n\nAfter the columns.\n",
	"ReuseFn.md": `# Reuse test\n\nIntro with a footnote[^a].\n\n${cols("## Left heading\n\nLeft text with[^b].", "Right text.")}\n\nMiddle text.\n\n${cols("Second block left[^c].", "Second block right.")}\n\n![[I31C]]\n\nTail.\n\n[^a]: Footnote A.\n[^b]: Footnote B.\n[^c]: Footnote C.\n`,
};

/** A 16×16 PNG, for image clicks. */
const PNG = "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAF0lEQVR4nGP8z4AKmBgYGBgYGEYFUAEAOgsBH0b2v7QAAAAASUVORK5CYII=";

export function writeFixtures(vaultDir) {
	mkdirSync(join(vaultDir, ".obsidian"), {recursive: true});
	writeFileSync(join(vaultDir, "pic.png"), Buffer.from(PNG, "base64"));
	for (const [name, text] of Object.entries(NOTES)) writeFileSync(join(vaultDir, name), text);
	const long = longNote("Long note", "Section", 400);
	const long2 = longNote("Long note 2", "Part", 400);
	writeFileSync(join(vaultDir, "Long.md"), long);
	writeFileSync(join(vaultDir, "Long2.md"), long2);
	writeFileSync(join(vaultDir, "LongPlain.md"), long.split("\n").filter((l) => !l.startsWith("%% col-")).join("\n"));
	writeFileSync(join(vaultDir, "LongPlain2.md"), long2.split("\n").filter((l) => !l.startsWith("%% col-")).join("\n"));
}

/** Contents of a fixture note as written (to reset a note between tests). */
export function fixture(name) {
	return NOTES[name];
}
