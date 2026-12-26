# Two Column

Two Column turns a document into a two-column bilingual Word draft, with the source on the left and the translation on the right, paired row by row so you can review and edit it in Word. It reads `.docx`, `.hwpx`, `.pdf`, `.txt`, `.html`, and `.md` files and works between Korean, English, Russian, and Japanese in any direction.

It is made for translators who want a quick, literal first draft in the layout they deliver, and then post-edit it themselves.

## Three ways to use it

### Hosted web app

[Open Two Column](https://twocolumn.russkysong.com/app/), drop a document, and translate. There is no API key, account, or install.

1. Drop a `.docx`, `.hwpx`, `.pdf`, `.txt`, `.html`, or `.md` file, or click to browse.
2. Check the detected language pair, and change the source or target in the file strip if needed.
3. Use **Preview sample** to translate the first three paragraphs and check the result before running the whole document.
4. Edit the document name if needed, then choose **Translate document**. The language direction is added to the file name, for example `brief.kr-ru.docx`.

The hosted app sends the document text to Cloudflare Workers AI to translate it. The text is processed in flight and is not stored or logged. Hosted capacity is a shared daily allowance that resets at 00:00 UTC.

Skeleton mode needs no translation engine. It builds the two-column layout with an empty translation column, which you can fill in by hand. It runs entirely in the browser and works offline.

### Your own AI assistant

If you prefer to translate with your own AI chat, the [Two Column page](https://twocolumn.russkysong.com/) has copy-paste instructions for it. Open **Show the full instructions**, choose **Copy instructions**, and paste them into your assistant along with your document. The assistant returns a two-column bilingual draft without using the hosted app.

### On your own computer

Build the app from this repository and translate with a model on your own
machine. See [Install](#install).

## What survives translation

- Outline markers (`가.` `나.` · `제1조` · `第1条` · `①` · `(a)` · `а)` · `§2`) are kept as they are, so the two columns line up row by row across languages.
- PDF paragraphs are rebuilt from wrapped lines, so whole paragraphs are translated.
- Paragraphs and tables from DOCX and HWPX files keep their structure in the output.
- Tables are rendered as real grids on both sides and translated cell by cell.

## Bad fits

- Scanned or image-only PDFs. Run OCR first, then use the text file.
- A final translation with no review. Two Column is a drafting aid.
- Output formats other than two-column `.docx`.
- Highly stylistic text such as poetry or marketing copy.

## Install

You need Git and [Node.js](https://nodejs.org/) 22.12 or newer. The commands are
the same on macOS, Linux and Windows.

```bash
git clone https://github.com/russkysong/twocolumn.git
cd twocolumn
npm install
npm run build
```

This makes one file, `▶ Open Two Column.html`. Double-click it to open the app in
your browser.

You can now build a skeleton without internet, or translate with the **Online**
engine, which uses the hosted service.

### Translate on your own computer

The **Local** engine uses [Ollama](https://ollama.com/download), so the text never
leaves your machine. The model needs about 7 GB of disk space.

1. Install Ollama and start it.
2. Download the model and prepare it. You do this once.

   ```bash
   ollama pull qwen3.5:9b
   npm run engine:setup
   ```

3. Start the engine and leave the terminal open. Press Ctrl-C to stop it.

   ```bash
   npm run engine:local
   ```

4. Open `▶ Open Two Column.html` and choose **Local**.

If port 23173 is taken, the terminal prints the port it uses instead and how to
open the app with it. [More about the local engine](engine/README.md)

To update, run `git pull`, `npm install` and `npm run build` again.

## Development

```bash
npm run dev      # the app at http://localhost:23187 with live reload
npm run check    # type checks
npm test         # tests
```

| Folder | Content |
| --- | --- |
| `src/` | The app: import, translation client, review and Word export |
| `engine/` | The local engine that talks to Ollama |
| `functions/lib/` | Translation rules and the checks run on each row |
| `scripts/tests/` | Tests |

[Choose your path](docs/choose-your-path.md) compares the app, the AI assistant
kit and this setup.

## Privacy

- Two Column does not store or log document text. In the hosted app and the default downloaded copy, paragraphs are sent in flight to Cloudflare Workers AI for translation.
- Local mode and skeleton mode send nothing off your machine.
- There are no accounts, and you need no key.
- The public site may load Cloudflare Web Analytics for page views only. That never receives document text.

## License

[Apache-2.0](LICENSE). © 2026 russkysong.

The hosted app uses its own drafting rules and document format, which are kept
separately. This repository has simpler versions of those files
(`functions/lib/mt-rules.ts`, `src/bilingual.ts`, `src/bilingual-html.ts`,
`src/markers.ts`, `src/langs.ts`), so a draft you build here looks plainer than
one from the website and recognizes fewer outline markers.

Third-party dependencies remain under their own licenses; see [NOTICE](NOTICE) and [LICENSES/Apache-2.0.txt](LICENSES/Apache-2.0.txt).
