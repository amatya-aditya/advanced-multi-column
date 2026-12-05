# 08 - Settings guide

Open **Settings → Advanced Multi Column**. The main page lists sub-pages in two groups: **General** (**Display**, **New columns**, **Editing**, **Narrow screens**, **Appearance**) and **Features** (**Column headers**, **Maps of content**). Each entry shows its current state where it has one, such as *Below 480px* or the number of templates. Every option can also be found with the settings search at the top of the settings window.

Requires Obsidian 1.13 or newer.

## General

### Enable in live preview

1. Turn on to render columns in Live Preview editor mode.
2. Turn off to see raw markers in editor.

### Enable in reading view

1. Turn on to render markers in Reading View.
2. Turn off to disable reading-view renderer.

### Default column count

1. Controls `Insert layout (custom count)` output.
2. Range is `2..6`.

### Minimum column width

1. Used by resize logic.
2. Prevents dragging a column below minimum.
3. Range is `5..30` (%).

### Stack columns on narrow screens (Narrow screens)

1. When the column block is narrower than the breakpoint (phones, narrow panes, split views), columns are placed below each other instead of side by side.
2. Live editing keeps working in the stacked layout.
3. Default: **On**, breakpoint **480 px** (adjust with **Narrow screen breakpoint**).

### Show drag handles

1. Shows or hides the drag grip at each column's top-left corner.
2. You can still use `Alt+drag` on column body.

### Inherit style on add

1. When enabled, a newly added column inherits the style (background, border, text color, etc.) of its neighbor column.
2. When disabled, new columns are inserted with no style.
3. Default: **On**.

## Maps of content

**Enable MOC** (on by default) turns the MOC features on or off: the **Insert MOC** menu, the MOC commands, **Edit MOC** and automatic updates. When off, inserted MOCs stay in your notes as ordinary columns and are not updated; turning it back on updates them.

Under **Templates**, use **+** to add a template; each template opens as its own page (select it in the list), with **Delete template** at the bottom. Create and edit reusable MOC templates — saved queries that list notes by folder (fixed, or relative to the note the MOC is in), tags and/or properties, grouped into columns. One-off MOCs built with **Insert MOC → New MOC…** are edited from the note instead (right-click → **Edit MOC**). Each template shows a live preview from your vault, and inserted MOCs update automatically when the template changes.

Settings per template: name, then three tabs — **Sources** (folder: this note's folder, its parent, a specific folder or any; include subfolders; tags; properties; notes must match), **Groups** (group by, group property, columns, show group headings, column for each group) and **List** (sort notes by, reverse sort order, show bullets, notes per group) — and the **Preview**.

See [10 - MOC (map of content)](https://github.com/amatya-aditya/advanced-multi-column/wiki/10-moc-map-of-content) for what each setting does.

## Appearance

Sections on the page:

1. Style target (`All columns` or `Specific column` index).
2. Container (background, show border, border color, border width, corner radius, text color).
3. Vertical dividers (width, style, color).

These settings apply to every column block in both Live Preview and Reading View. Styles set on a block (marker tokens or the right-click popover) take precedence over them.

With **Specific column**, the vertical divider is drawn only after the chosen column.

## Column headers

### Enable column headers

1. Turn on to parse `!type: title` as a styled header when it appears as the first non-empty line in a column.
2. Turn off to render those lines as normal column content.
3. Default: **On**.

Example:

```md
%% col-start %%
%% col-break %%
!warning: Migration notes
Check compatibility before updating.
%% col-end %%
```

### Header types

Header types define which `!type:` IDs are recognized and how their rendered header looks.

Built-in types:

1. `note`
2. `info`
3. `tip`
4. `warning`
5. `danger`

Each header type can be configured with:

1. Name: the ID used after `!`, such as `info` in `!info: Details`.
2. Icon: any Obsidian/Lucide icon name, such as `info`, `hash`, or `triangle-alert`.
3. Background: the header background color.
4. Text color: the header text/icon color.
5. Font size: the rendered header text size.
6. Font weight: the rendered header text weight.

### Add a custom header type

1. Select **+** next to **Header types**.
2. Set a unique name, such as `quote`, `source`, or `todo`.
3. Pick an icon and colors.
4. Use it as the first non-empty line in a column:

```md
!todo: Follow up
```

Notes:

1. Header names are normalized for marker use.
2. Duplicate names are made unique automatically.
3. Built-in rows do not show the delete button while their original ID is unchanged.
4. Select the pencil on a header type to edit it; the banner previews the result.

## Remove all column markers

At the very bottom of the page. Use it before uninstalling the plugin: it removes this plugin's markers (`%% col-start %%`, `%% col-break %%`, `%% col-end %%`) from every note and keeps the notes' text.

1. Select **Remove…**. The plugin scans your notes and shows how many markers it found, and in which notes.
2. Type `delete all amc markers` to enable **Remove markers**, then select it.

What changes and what doesn't:

- Only the marker lines are removed. The text of every column stays, in the same order, as ordinary paragraphs.
- Column widths and styles are stored in the markers, so they are lost. MOCs stay as plain lists of links and are no longer updated.
- Other comments, callout columns (`[!col]`) and markers inside code blocks are not changed. Column header lines (`!note: Title`) stay as plain text.
- It cannot be undone. Back up your vault first.

To remove the markers from one note only, you don't need this page: open the note and run **Remove column markers from this note** from the command palette, or right-click in the editor and select **Remove column markers from note**. A short confirmation shows how many markers the note has; there is no phrase to type. The same rules apply. When the note is open in the editor, the change can be undone with **Undo**. See [07 - Commands and templates](https://github.com/amatya-aditya/advanced-multi-column/wiki/07-commands-and-templates#column-markers).

## About

Contains:

1. Plugin version.
2. GitHub and issue links.
3. Support links.
4. Other plugin links.
