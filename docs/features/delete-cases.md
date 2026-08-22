# Delete cases

## What it does

**Delete** on a case removes that case, every run of it, and the videos / traces / screenshots in object storage. **Actions → Delete all** in the Test cases header does the same for every case on the product (and that product’s suite runs). Login credentials and the Files library stay.

A confirm dialog is required. Queued or running jobs are cancelled first.

## Who uses it

Anyone resetting a product (for example after a suite-run CSV import) without deleting the product itself.

## How to try it

1. Open a product with cases and at least one finished run.
2. Click **Delete** on one case. Confirm. The case and its videos are gone; others remain.
3. Open **Actions → Delete all**, confirm. The explorer is empty. **Actions → Sample** can refill fixtures.

`DELETE /api/targets/{productId}/cases` (member or API token) is the same wipe for CI.

## Checks

`pnpm --filter web exec tsc --noEmit`

## Known gaps

- Product files and named logins are not deleted.
- Object-store deletes are best-effort; a failed S3 delete does not roll back the database.
