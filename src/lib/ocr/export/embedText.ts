// Recognized text in a saved copy: the words go in as an invisible text layer on top of each scanned page, the way
// OCR tools produce searchable PDFs, so any PDF reader can search and select them. pdf-lib is loaded only when a copy
// with recognized text is saved.
import type { TextItem } from "../types";
import { formatPages, PAGES_KEY } from "./pageList";
import { placeWords } from "./placeWords";

/** The name the text's font goes by in each page's resources. */
const FONT_TAG = "FolioOcr";

type PdfLib = typeof import("pdf-lib");

/** Takes the invisible text Folio added earlier off a page, leaving whatever else the page draws. */
function removeOcrLayer(lib: PdfLib, page: import("pdf-lib").PDFPage) {
  page.node.normalize();
  const contents = page.node.Contents();
  if (!(contents instanceof lib.PDFArray)) return;
  for (let i = contents.size() - 1; i >= 0; i--) {
    const stream = page.doc.context.lookup(contents.get(i));
    if (!(stream instanceof lib.PDFRawStream)) continue;
    let text = "";
    try { text = new TextDecoder("latin1").decode(lib.decodePDFRawStream(stream).decode()); } catch { continue; }
    if (text.includes(`/${FONT_TAG}`) && /\s3 Tr\s/.test(text)) contents.remove(i);
  }
}

/**
 * Returns `bytes` with the words of `pages` (page number to recognized text items) laid invisibly over those pages.
 * `embedded` lists pages that already carry text from an earlier copy, so the list the copy records stays complete.
 *
 * The file is rewritten, not appended to, so anything that depends on its exact bytes (a digital signature) would
 * stop being valid, and an encrypted file can't be read at all: the caller checks for both first (see copyWithText).
 */
export async function embedRecognizedText(bytes: Uint8Array, pages: ReadonlyMap<number, unknown[]>, embedded: ReadonlySet<number>, replace: ReadonlySet<number> = new Set()) {
  const lib = await import("pdf-lib");
  const doc = await lib.PDFDocument.load(bytes, { updateMetadata: false });
  const font = await doc.embedFont(lib.StandardFonts.Helvetica);
  const supported = new Set(font.getCharacterSet());
  const widthOfEm = (text: string) => font.widthOfTextAtSize(text, 1);
  const space = font.encodeText(" ");

  const written = new Set(embedded);
  let unsupported = false;
  for (const [n, items] of pages) {
    if (n < 1 || n > doc.getPageCount()) continue;
    // A page read again: the old invisible text goes first, so the copy doesn't carry two layers.
    if (replace.has(n)) removeOcrLayer(lib, doc.getPage(n - 1));
    const runs = placeWords(items as TextItem[], widthOfEm, supported);
    if (runs === null) { unsupported = true; continue; }
    if (!runs.length) continue;
    written.add(n);
    const page = doc.getPage(n - 1);
    const operators = [
      lib.pushGraphicsState(), lib.beginText(),
      lib.setTextRenderingMode(lib.TextRenderingMode.Invisible),
      lib.setFontAndSize(page.node.newFontDictionary(FONT_TAG, font.ref), 1),
    ];
    for (const run of runs) {
      const [a, b, c, d, e, f] = run.matrix;
      operators.push(lib.setTextMatrix(a, b, c, d, e, f), lib.setCharacterSqueeze(run.squeeze), lib.showText(font.encodeText(run.text)));
      if (run.gap !== undefined) operators.push(lib.setCharacterSqueeze(run.gap), lib.showText(space));
    }
    // pdf-lib wraps what the page already draws in a save/restore pair first, so a scanner that left a transform
    // applied can't move the text.
    page.pushOperators(...operators, lib.endText(), lib.popGraphicsState());
  }

  // Which pages have recognized text, so Folio doesn't offer to read them again when the copy is opened.
  const { context } = doc;
  let info = context.lookupMaybe(context.trailerInfo.Info, lib.PDFDict);
  const pageList = lib.PDFName.of(PAGES_KEY);
  if (!written.size) {
    if (!info?.has(pageList)) return { bytes, embedded: false, unsupported };
    info.delete(pageList);
  } else {
    if (!info) {
      info = context.obj({});
      context.trailerInfo.Info = context.register(info);
    }
    info.set(pageList, lib.PDFString.of(formatPages(written)));
  }
  return { bytes: await doc.save(), embedded: written.size > 0, unsupported };
}
