# Stippla Spread

Page layout for boards, reports, brochures and portfolios. Free and open source (GPL-3.0-or-later): no account, no payment.
The typesetting engine, templates and look are our own. So are most icons; the settings icon is adapted from Feather (MIT), and a few basic ones follow Lucide (ISC) and Tabler Icons (MIT). The interface is in English, Turkish and German.

## Install

You install Stippla Spread from **Stippla Studio**, the free app that holds all Stippla apps. Download Stippla Studio from [stippla.com](https://stippla.com) and choose Spread there.

## Build
Needs Node.js, Rust and, for the installer, Windows.

    npm ci
    npm run dev          # interface in the browser, http://localhost:5197
    npm run tauri build  # Windows installer
    npm test             # unit tests
    node e2e/run.mjs     # browser tests, while npx vite --port 5197 runs

`scripts/build.ps1` is our own build script for the shared Stippla folder; it puts the installer in `Spread-builds\test`.

## Folders
| Path | Contents |
|---|---|
| `src/` | Interface and typesetting engine (TypeScript, Canvas 2D) |
| `src-tauri/` | Desktop shell (Tauri 2); `fonts.rs` lists the fonts on the computer |
| `tests/`, `e2e/` | Unit and browser tests |
| `tools/indd/` | INDD reader, compiled to WebAssembly |

## How it works
- All measures are points (1/72 inch). The document is immutable (`store.ts`); undo puts the previous document back.
- `compose.ts` breaks text into lines (shaped with HarfBuzz). The screen (`render.ts`) and the PDF (`pdf.ts`) draw the same composed lines; keep it that way. Lines are chosen for the paragraph as a whole (`plan`): the sum of squared leftover space is smallest, and word spaces may shrink a little. The weights were set so that a 14-page INDD document breaks line for line like its own PDF.
- Order of formatting: default < paragraph style < paragraph < character style < character (`attrs.ts`).
- With facing pages the first page stands alone on the right and the spine is at x = 0 (`geom.ts`).
- `.stpspread` is a zip with `doc.json` and `assets/`; placed files are kept inside the document.
- `indd.ts` turns an INDD file into IDML in a worker (`wasm/indd.wasm`, source in `tools/indd`). The file itself is never changed; saving makes an .stpspread. `table.ts` is the table model: each cell holds its own text.
- `idml.ts` opens IDML. What it leaves out is listed at the top of the file. Link addresses in IDML are only read from local drives.
- `links.ts` remembers the path and date of placed files. When a file changes on disk the status bar says so; updating keeps the frame and crop.
- `captions.ts` ties a caption to its picture (`Item.cap`): it follows when the picture is moved, resized or deleted. The number is a special character in the text (`FIG`); its order comes from the page layout (`figures()`).
- `arrange.ts` lays pictures out in a grid or in rows of equal width. `match.ts` is the command search (Ctrl+K).
- `rasters.ts` converts TIFF and PSD to PNG. PDF-based `.ai` files are placed like a PDF.
- `hyph.ts` holds our own Turkish syllable rule. The Turkish patterns of the `hyphen` package are not used, because their licence (LPPL) does not fit the GPL.
- Theme and language come from the `theme.json` and `language.json` of Stippla Studio when it is installed; a choice made in Spread wins.
- `src/tokens.css` and `src/home.css` are copies of files shared by all Stippla apps; do not change them here.
- For tests, `STIPPLA_WINDOW="x,y,width,height"` sets the window place and uses a separate data folder.

## Not in this version
Tables split over pages, tables inside running text, a pen tool, gradients, drop caps, PDF/X, pictures converted to CMYK.

## Licences
The code is GPL-3.0-or-later (`LICENSE`). The open source parts that ship with the app, and their licence texts, are in `public/licences/THIRD-PARTY-NOTICES.txt`; the app shows them under About, and the installer puts them next to the program. Run `node scripts/notices.mjs` after changing a dependency.
`public/pdfjs` comes from the `pdfjs-dist` package, except Liberation Sans, which is version 2.1.5 (OFL). Keep those four files and `LICENSE_LIBERATION` when updating pdf.js: the package has version 1.07, whose GPLv2 terms do not fit GPL-3.
