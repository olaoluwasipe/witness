/**
 * The product workbench: case explorer on the left, case editor / live browser / video on the right.
 *
 *   workbench.tsx         page layout, selection, and the actions that tie panels together
 *   use-product-data.ts   product, folder order, test files, targeted run refreshes
 *   use-case-filters.ts   search, filters, folder grouping
 *   use-run-polling.ts    the viewed run (fetch, 1 s poll while live) and batch status sync
 *   explorer.tsx          case tree, folder headers, explorer actions menu
 *   case-pane.tsx         case editor pane and tab buttons
 *   run-view.tsx          live browser stream, video, error drawer
 *   product-settings.tsx  login, base URL, viewport, and cursor panels
 *   helpers.ts / api.ts / types.ts
 */
export { Workbench } from "./workbench";
