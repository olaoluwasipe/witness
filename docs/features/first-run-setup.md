# First-run setup

## What it does

A new product shows a short setup guide instead of an empty editor: **Site** (its base URL), **Sign-in** (optional: add a saved login if pages need one), **First case** (**Record by clicking** or **Write a case**), and **First run** (**Run all cases**). The next step is highlighted and carries its button. The guide stays, instead of opening the first case, until a case has run; **Hide** dismisses it for that product in this browser. Viewers don't see it.

## Who uses it

Anyone opening a product for the first time.

## How to try it

1. Create a product from the products page.
2. **Record by clicking**, walk through a flow, add a **Check text**, and save.
3. Back on the product (with nothing selected), **Run all cases**. When the run finishes the guide steps aside and the case list works as usual.

## Checks

Checked against a local page: a new product showed the guide; recording and saving a case marked **First case** done; after a reload the guide offered **Run all cases**, and the run passed with a screenshot.

## Known gaps

- "Site" is not probed before recording; if it can't be reached, the recorder reports the browser error.
- The sample CSV is not offered in the guide: its cases target Witness's own demo pages, not your site.
