// Read an M-Pesa statement PDF entirely in the browser (pdf.js). The file never leaves the device.
// Statements are usually protected with a password (often the ID number); it is used locally and not stored.
export class NeedsPassword extends Error {}

export async function pdfText(file: File, password?: string): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const data = new Uint8Array(await file.arrayBuffer());
  let doc;
  try {
    doc = await pdfjs.getDocument({ data, password }).promise;
  } catch (e: any) {
    if (e?.name === 'PasswordException') throw new NeedsPassword(e.code === 2 ? 'wrong' : 'needed');
    throw e;
  }
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    pages.push(c.items.map((it: any) => ('str' in it ? it.str : '')).join(' '));
  }
  await (doc as any).cleanup?.();
  return pages.join('\n');
}
