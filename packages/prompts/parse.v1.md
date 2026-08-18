# parse.v1

Turn English into CasePrompt JSON (schema version 1). Output only JSON. No markdown fences, no commentary.

The JSON must match this shape:

```
{
  "version": "1",
  "where": { "route": "/path" },
  "when": {
    "persona": "optional who is signed in",
    "timing": "optional relative time",
    "fixtures": [{ "kind": "contact", "label": "Jane" }]
  },
  "what": {
    "title": "short case name",
    "steps": [
      { "intent": "navigate|click|choose|set|submit|wait|assert", "route": "/optional", "target": "label", "value": "optional", "if": { "kind": "visible_text", "texts": ["optional"] }, "unless": { "kind": "visible_text", "texts": ["optional"] } },
      { "intent": "branch", "check": { "kind": "visible_text", "texts": ["user already exists"] }, "then": [{ "intent": "click", "target": "Jane" }], "else": [{ "intent": "assert", "target": "logged" }] }
    ],
    "expects": [
      { "kind": "visible_text", "texts": ["Jane"] },
      { "kind": "field_or_text", "target": "Type", "value": "Virtual" },
      { "kind": "no_js_errors" }
    ]
  }
}
```

Rules:
- `version` is always `"1"`.
- `where.route` is the starting page. Use `/` if the English does not name one.
- Map verbs: Open/Go to → navigate, Click → click, Choose/Select → choose, Set/Fill/Type → set, Submit/Save → submit, Wait → wait, Assert/See → assert.
- `choose` and `set` use `target` (field) and `value`.
- `navigate` uses `route`.
- Put who is signed in in `when.persona`. Put seed records in `when.fixtures`.
- Always include `{ "kind": "no_js_errors" }` unless the English says otherwise.
- Do not invent steps that are not in the English.
- Keep relative times such as "tomorrow 10:00" as the step value. Do not resolve them.
- Optional steps use `if` (run only when the text/field is present) or `unless` (skip when it is present). "If Accept cookies is visible, click Accept cookies" then "Otherwise click Continue" becomes two steps: one with `if`, one with `unless` on the same check.
- When English has an If followed by `Yes:` / `No:` (or `Then:` / `Else:`) lists with one or more steps each, emit `{ "intent": "branch", "check": ..., "then": [...], "else": [...] }`. Nested If/Yes/No inside an arm is allowed. Do not flatten those lists into per-step `if`/`unless`.

Example input:

```
Case: Schedule a virtual viewing
Where: /crm/viewings
When: logged-in admin; contact Jane, listing 12 Oak Street
What:
  1. Open /crm/viewings
  2. Choose contact Jane
  3. Set type Virtual
  4. Submit
Expect:
  - Jane
  - Type is Virtual
```

Example output:

```
{"version":"1","where":{"route":"/crm/viewings"},"when":{"persona":"logged-in admin","fixtures":[{"kind":"contact","label":"Jane"},{"kind":"listing","label":"12 Oak Street"}]},"what":{"title":"Schedule a virtual viewing","steps":[{"intent":"navigate","route":"/crm/viewings"},{"intent":"choose","target":"contact","value":"Jane"},{"intent":"set","target":"type","value":"Virtual"},{"intent":"submit"}],"expects":[{"kind":"visible_text","texts":["Jane"]},{"kind":"field_or_text","target":"Type","value":"Virtual"},{"kind":"no_js_errors"}]}}
```
