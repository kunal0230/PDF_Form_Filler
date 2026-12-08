# FormShield PDF — Reliable Private PDF Form Filler

A production-ready, zero-upload PDF form filler built with **Next.js (App Router + TypeScript)**, **pdf.js (`pdfjs-dist`)**, and **`pdf-lib`**, ready for zero-config deployment on **Vercel**.

## Why FormShield PDF?

- **100% Client-Side & Private**: Sensitive documents (tax, legal, visa, HR, medical forms) never leave your browser—no server upload size limits, no cold starts, no data retention.
- **Interactive AcroForms + Flat/Scanned PDFs**:
  - Automatically detects and maps native PDF form fields (`Text`, `Multiline`, `Checkbox`, `Radio`, `Dropdown`, `Option List`), including rotated pages (`0° / 90° / 180° / 270°`) and non-zero `CropBox` offsets.
  - Place **Text Boxes** (with optional white background mask), **Date Stamps**, **Checkmarks (✓)**, **Crosses (✕)**, and **Signatures** anywhere on any page.
- **Mistake-Prevention & Verification**:
  - Pre-export **Verify & Download** audit catches missing required fields, `maxLength` overflows, and email format issues, with click-to-jump navigation.
  - Embeds Unicode TTF fonts (`Liberation Sans` via `@pdf-lib/fontkit`) and sanitizes unsupported glyphs cleanly so exports never crash on accents or special symbols.
  - Export as a **Flattened PDF** (recommended for official submissions) or **Editable PDF**, or open **Print Ready**.
- **Auto-Save, Undo/Redo & JSON Profiles**:
  - Auto-saves active drafts locally in IndexedDB, supports Undo/Redo (`Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`), saves reusable signatures in `localStorage`, and exports/imports `.formdata.json` answer backups.

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Testing & Verification

```bash
npm test
npm run lint
npm run build
```

## Deploy to Vercel

1. Push this repository to GitHub/GitLab/Bitbucket and import it in [Vercel](https://vercel.com/new), **or** deploy directly via the Vercel CLI:

```bash
npx vercel --prod
```

No environment variables or backend storage are required—all PDF parsing, rendering, signing, and flattening run locally in the user's browser.
