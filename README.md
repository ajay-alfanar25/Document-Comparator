# STATCOM Document Comparator

A lightweight Angular / TypeScript application for browser-based PDF workflows: compliance comparison with annotations, generic page-by-page comparison, and content extraction with optional word replacement. No backend, database, paid AI, OCR or external document uploads. Documents stay in browser memory; originals are not overwritten.

## 1. Run locally (Windows, macOS or Linux)

Requirements: Node.js **22 LTS, version 22.13 or later** (recommend the latest security-patched 22.x release), npm, and a recent desktop Chrome or Edge. A network connection to the npm registry is required once to install dependencies. No global Angular CLI installation is required.

1. Extract the ZIP to a folder, e.g. `C:\Projects\statcom-pdf-comparator`.
2. Open a terminal in the extracted folder containing `package.json`.
3. Run:

```bash
npm install
npm start
```

4. Open http://localhost:4200 in Chrome or Edge.
5. Windows users can alternatively double-click `start-windows.bat` (it installs dependencies if `node_modules` does not exist and starts the development server).
6. Press Ctrl+C in the terminal to stop it.

If PowerShell blocks `npm.ps1`, use Command Prompt or `npm.cmd install` / `npm.cmd start`. If port 4200 is occupied, use `npm start -- --port 4300`. Dependencies are pinned in `package-lock.json`; use `npm ci` for reproducible installs.

## 2. First test

The confidential and test PDFs in `samples/` are intentionally excluded from Git. Use your own selectable-text PDFs to try the comparison workflows. The automated test suite uses generated in-memory data and does not require sample PDFs.

For a PDF mismatch report, open the downloaded HTML report in your browser, press Ctrl+P, choose Save as PDF and enable background graphics for colored highlights. The CSV contains complete text and is Excel-compatible. The HTML includes extraction and annotation exceptions in addition to differences; always review it.

## 3. Use with your project documents

- Both PDFs must have selectable text. Reference points marked `NARI PURUI:Comply` or `NARI PURUI: This part is in Contractor's scope` can pass when wording and section context match. An unchanged point with another NARI PURUI label is reported as **Tag Mismatch**, preserving that label for review.
- The default crop (17% to 96% of page width) is based on the screenshot's left revision panel. Open Layout settings and adjust each file independently if needed. Full-width documents may need 0% to 100%. Top/bottom can exclude title blocks and footers. Cropped text is not compared. Verify the preview and report audit.
- Supported point syntax is `1)`, `2)`, etc., under numbered section headings such as `1.2 Project Description`. Other structures and tables need engineering validation; do not assume they were captured. Paragraphs may span pages.
- A point is Comply only if its normalized wording matches a reference point marked Comply or Contractor's scope and its section context agrees. Wording changes, ambiguous/unmatched points, missing reference labels, and missing reference points are Mismatch. Unchanged points with other NARI PURUI labels are Tag Mismatch. Case, punctuation, signs, digits, and units remain meaningful; whitespace and Unicode canonical composition are normalized. Unique exact matches within a section can handle renumbering.
- The app checks bounding boxes and rendered page pixels before adding visible blue `NARI PURUI:Comply` or red `Mismatch` text. It never intentionally covers original text. If no visible-stamp position is available, a real PDF sticky note may be placed in a nearby blank area. If neither is safe, it is listed as manual placement in the HTML report. Removed reference points have no target location; they are reported separately.
- Review mismatch and extraction exceptions, inspect the entire annotated document, and compare against the originals before engineering approval. A matching label means wording matches a verified historical reference, not independent SEC certification.

## 3.1 Generic PDF comparison

Choose **Generic PDF comparison** to compare two PDFs without compliance tags. Pages are aligned by page number; added or removed pages and text differences are listed. Textless pages are flagged for visual review. Export the difference report as HTML or CSV. This is text-based comparison, not OCR or pixel-level visual comparison.

## 3.2 Content extractor

Choose **Content extractor** to upload one PDF, automatically estimate content bounds per page, review the cropped output, and export a separate PDF. Optional replacement is case-insensitive, matches whole words or phrases in selectable text inside the retained content area, and supports one find/replace pair per run. Image-only text and matches split across PDF text segments are not replaced; OCR is not provided.

Crop detection is heuristic. Portrait pages sharing a repeated left-side approval template use a common crop that white-masks that column, removes recurring footers, and preserves visible padding on both sides with consistent dimensions. Pages with a different layout, no usable text, or landscape drawings are kept full-page and flagged for manual review. Review every output page before export. Crop boxes and white overlays do not securely erase underlying PDF content, so this is not a redaction tool.

## 4. Host for free

### Option A: Cloudflare Pages (static hosting)

1. Create a GitHub repository; commit the source files and lockfile. The `.gitignore` excludes `samples/`, generated outputs, dependencies and local environment files. Never commit confidential PDFs or credentials.
2. Run `npm install`, `npm test`, and `npm run build` locally. Confirm the build works. Commit `package-lock.json`.
3. In Cloudflare Pages create a Pages project connected to that repository, if the free-tier terms meet your requirements.
4. Set the build command to `npm run build` and output directory to `dist/statcom-pdf-comparator/browser`. Set environment variable `NODE_VERSION` to `22` (or an approved patched version).
5. Deploy and share the URL after corporate IT approval. The site may be public unless an access-control product is configured. The PDF files are not uploaded to the host by this application, but the hosted JS must be trusted.

Alternative direct upload: run `npm run build`, then upload the contents of `dist/statcom-pdf-comparator/browser` as a static Pages deployment. `public/_headers` applies a restrictive content security policy on Cloudflare Pages. If your browser blocks worker loading, inspect the console and correct the policy narrowly rather than removing it wholesale. Cloudflare pricing/quotas and product UI can change; check https://pages.cloudflare.com/.

### Option B: existing corporate IIS / internal static server (recommended for confidential engineering files)

Run `npm run build` and copy the **contents** of `dist/statcom-pdf-comparator/browser` into the site's root. Serve over HTTPS, set the `.mjs` MIME type to `text/javascript` or `application/javascript`, and apply the security headers in `public/_headers` using IIS/server configuration (that file is Cloudflare-specific). No .NET runtime or database is required. Ensure your IT team approves internal use and dependencies. Root hosting is assumed; for a virtual-directory deployment, set Angular `--base-href /your-directory/` and test worker loading.

### Network/privacy

At runtime the browser retrieves only application assets, PDF.js worker, font mappings and standard fonts from the same static host. All PDF data stays in browser memory by design. No analytics, document persistence, external API or CDN is configured. Do not add telemetry or document upload features without IT approval. Before using sensitive data, inspect browser Network requests using DevTools and test with synthetic PDFs, audit dependencies and deploy via a trusted internal host. A public site is not an authorization mechanism. Close the tab to clear in-memory data; downloaded outputs remain on disk.

## 5. Source map

| File | Responsibility |
|---|---|
| `src/app/app.component.*` | File input, layout settings, results, PDF preview, exports |
| `src/app/core.ts` | Point parser, exact comparison, renumbering, word diff, geometry |
| `src/app/pdf-engine.ts` | PDF.js extraction, coordinates, FreeText remarks, page raster placement checks |
| `src/app/processing.worker.ts` | Background parsing/comparison and pdf-lib stamping / sticky notes |
| `src/app/report.ts` | Escaped printable HTML and Excel-compatible CSV mismatch reports |
| `public/_headers` | Static hosting security headers |
| `tests/core.test.mjs` | Dependency-free Node tests of deterministic comparison and geometry |
The core uses a small dependency-free token-level LCS diff instead of an extra jsdiff package. PDF.js has its own worker; clause comparison and PDF modification use a dedicated application Web Worker. Rendering for safe placement is sequential in the browser and releases canvases after each page.

## 6. Validation and known limitations

```bash
npm test
npm run build
```

The 31 standalone Node tests pass, including generated comparison and crop-detection cases. `npm run build` succeeds. Angular reports an existing CommonJS optimization warning for `pako`, a transitive `pdf-lib` dependency. Browser-based output review is still required for representative PDFs; the automated tests cannot establish extraction quality for every document layout.

Acceptance checklist:

- Install and build successfully, run in current Chrome/Edge.
- Run `npm test` and try the app with representative selectable-text PDFs; check the browser console.
- Open annotated PDFs in Adobe Acrobat Reader or another trusted PDF viewer; verify visible text and sticky-note contents, page count, original content and no overlapping labels. Browser canvas preview may not show interactive comments.
- Confirm no PDF upload in Network tab; check the published site's CSP and `.mjs` MIME type.
- Compare representative actual PDFs and manually validate every parsed point against the original verified reference before relying on automated labels.
- Test pages with little space, changes in section numbering, paragraphs split over pages, diagrams, tables and scanned pages. Tune crop and parser as necessary.

Limitations: No OCR; scanned or protected PDFs may fail or be flagged. Arbitrary multi-column tables, complex nested lists, text encoded as vector outlines, unusual fonts and nonstandard numbering are not reliably parsed. Repeated header/footer removal is heuristic and can be disabled. PDF extraction order, ligatures and line breaks can yield false mismatches or incomplete extraction; audit required. Raster collision checking is conservative, not a pixel-perfect guarantee. Rotated/nonstandard pages use comments or manual placement rather than visible stamps. FreeText remark association is layout-based and may need tuning; sticky-note reference remarks are not treated as verified inline marks. Original file bytes are preserved as inputs, but the generated PDF is rewritten by pdf-lib; cryptographic signatures, incremental updates, accessibility tags, advanced forms or unusual PDF structures may not be preserved. Do not use for digitally signed issue documents without a separate approved signing/review procedure. Large image-heavy PDFs may exhaust browser memory; use a desktop browser and test.

Dependency licenses: Angular (MIT), PDF.js (Apache-2.0), pdf-lib (MIT); verify transitive packages and company policy when installing. Links: https://angular.dev/ , https://mozilla.github.io/pdf.js/ , https://pdf-lib.js.org/ .
