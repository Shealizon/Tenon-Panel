# Project collections

[简体中文](Collections.zh-CN.md)

A project can belong to one collection or stay **Unassigned**. Collections live in `collections.json` in the Tenon workspace. Moving a project keeps its files, proof graph, run ID and history in place.

## Organize projects

Open **Projects → Collections**. Click the folder with a plus sign to create a collection. A description such as “Prime numbers, divisibility and congruences” helps Pilot choose where to file new work.

- Click a folder to expand or collapse it. Search opens matching folders temporarily. **Newest** cycles through creation order, name and project count. **Archive** lists archived projects across all folders.
- Hover over a project to see its full title, collection, star, mode, status and time. The actions on the right let you star, archive or open the project menu.
- Drag a project onto a folder or use **Move to collection**. To move or archive several projects, choose **Select projects** and check individual rows or a whole folder. A folder checkbox includes collapsed rows. During search it selects only matches.
- Use the pencil to edit or dissolve a collection. Dissolving a collection leaves the projects **Unassigned**. **Undo** reverses the latest collection change.

## Import examples

Choose **Examples** on the home screen to browse five recorded examples or import selected projects. A read-only preview opens in a new tab without creating projects or running Lean. After import, **Examples** opens the collection. Each project keeps its import language. Use **Settings → General → Examples** to browse recordings or add missing projects. If the original collection has been renamed or removed, reimporting creates copies in a new collection and preserves earlier work.

The five small projects use your local Lean toolchain. Trace a dependency in **Commutativity of addition**, inspect the counterexample in **Is every prime odd?**, or resume **An even product** after the parity lemma. The other two projects illustrate infinite descent and replacing a false lemma. Importing uses no model requests. Resuming a proof uses your configured model.

The [Kakeya replay](https://shealizon.github.io/Tenon-Panel/examples/kakeya/) is a separate read-only website. Previously imported Kakeya projects remain in their workspaces.

In an interactive session, send `{"action":"list","lang":"en"}` to `POST /api/examples`. Choose a returned `items[].key` and submit `{"action":"import","key":"add","lang":"en"}` to the same endpoint. Both requests return the catalog, including the collection ID in `group` and an `installed` flag per project. Repeating an import for an installed key retains the existing project.

## Archive and delete

To reverse an archive, select projects under **Archive** and choose **Restore**. For permanent removal, use the project menu, the selection toolbar or **Clear project archive**. The confirmation lists affected projects and chats. Active projects, external originals and shared papers are kept. Archived chats can also be cleared separately from chat history.

After confirmation, the records leave the list and the files are removed in the background. Collapse the progress notice to keep working. Use **Retry** after fixing a file permission issue. Pending cleanup resumes on the next interactive launch.

## Work with Pilot

When you write a new task, the panel suggests a collection from its name, description and project titles. Change the selection in the task form or use the pencil beside **Collection** on a Pilot draft.

On Home, try “Group my unassigned projects by topic. Put results on prime numbers in Number theory.” Pilot reads a bounded list of project titles and summaries. Click **Review**, rename proposed collections, change destinations or uncheck projects. **Apply changes** commits the selected batch. **Undo** restores the previous memberships and collection definitions.

**Collections → Organize** uses local suggestions without a model request. Asking Pilot to group projects in chat uses your connected model.

## Local HTTP API

In an interactive session, `GET /api/capabilities` returns `collections: true`. Use the origin printed by your panel, including the port. Send JSON to `POST /api/collections` with a matching `Origin` header. The request limit is 1 MiB.

```sh
origin=http://127.0.0.1:49152
curl --silent --show-error "$origin/api/collections" \
  --header "Origin: $origin" \
  --header 'Content-Type: application/json' \
  --data '{"action":"list","usage":true}'
```

The response contains an integer `version`, a `groups` array, a `members` map from run ID to collection ID and an optional `undo` token. Missing entries in `members` are unassigned. With `usage: true`, `usage[runId]` includes `turns`, `tokens`, `cents` in hundredths of a yuan, and the completeness flags `partial` and `cost_partial`.

Pass the current `version` with each write. The response returns the updated snapshot. If the version has changed, fetch the list again and review the affected projects before retrying.

| `action` | Fields |
| --- | --- |
| `save` | Send `name` and optionally `description`, `icon` and `color`. Include the existing `id` to replace a collection’s settings. |
| `move` | Send `moves` with one `{id, to}` per run. `to` is a collection ID or `""` for unassigned. Optional `create` entries can be referenced by temporary IDs such as `new0` within this batch. |
| `dissolve` | Send the collection `id`. |
| `undo` | Send the latest `undo` token. Further collection changes invalidate the token. |

Names are unique ignoring case and contain 1–64 characters. Descriptions allow up to 600 characters. Icons are `folder`, `book`, `layers`, `target`, `tree` and `star`. Colors are `blue`, `violet`, `teal`, `amber`, `rose` and `slate`.

This batch creates one collection and assigns a project to it. Replace the sample `version` and project `id` with values from `list` and `GET /api/runs`.

```json
{
  "action": "move",
  "version": 3,
  "create": [{"id": "new0", "name": "Number theory", "description": "Prime numbers and divisibility"}],
  "moves": [{"id": "20261201-090000-0123456789", "to": "new0"}]
}
```

A batch supports up to 100 new collections and 5,000 distinct runs. To assign a new project at creation time, pass its destination’s stored ID in `collection` on `POST /api/projects`. Omit the field or pass `""` to leave it unassigned.

### Project operations

Use the same local origin and JSON headers. Read project IDs from `GET /api/runs`.

| POST endpoint | JSON body | Result |
| --- | --- | --- |
| `/api/projects/delivery` | `{"id":"RUN_ID","action":"axioms"}` | Read-only audit. Compare `checked` with `total` before reporting coverage. Inspect `items[].custom`, `sorry` and `paths` for flagged dependencies. The last hop can be indirect. |
| `/api/projects/delivery` | `{"id":"RUN_ID","action":"note","fingerprint":"FINGERPRINT"}` | With user approval, ask the Owner for a missing note. Use the current `delivery.fingerprint` from `GET /api/runs/{id}`. The call uses the project’s model budget. |
| `/api/purge` | `{"action":"preview","kind":"project","ids":["RUN_ID"]}` | Show `items` and `skipped` to the user. Replace `ids` with `"allArchived":true` to preview the archive. |
| `/api/purge` | `{"action":"confirm","token":"TOKEN"}` | Submit only after explicit confirmation. The token expires after five minutes and works once. Use `cancel` to release it. |
| `/api/purge` | `{"action":"status"}` | Read `jobs[].phase`, `done`, `total` and `unit`. Finished jobs leave the list. Retry failed cleanup with `{"action":"retry","job":"JOB_ID"}`. |
