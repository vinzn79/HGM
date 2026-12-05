// Turn uploaded files into something the AI can read.
// PDFs and images are sent as-is (photos are resized first); Word and Excel are converted to text here,
// in the browser.

export const isPdfPasswordError = e => e?.name === 'PdfPasswordError';
const loadScript = src => new Promise((res, rej) => {
  if (document.querySelector(`script[src="${src}"]`)) return res();
  const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src));
  document.head.appendChild(s);
});

const toB64 = buf => {
  const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

export const MAX_FILE_MB = 20;

// ---- Password-protected PDFs ----
// Many labs lock report PDFs (often with date of birth or mobile number). The AI can't open locked PDFs,
// so they are unlocked here, on the device, and the pages are sent as images. Passwords never leave the device.
export class PdfPasswordError extends Error {
  constructor(file, tried) { super(tried ? `None of the passwords entered opened "${file}".` : `"${file}" is password-protected.`); this.name = 'PdfPasswordError'; }
}
let pdfLib;
async function pdfjs() {
  if (!pdfLib) {
    pdfLib = await import('./vendor/pdf.min.mjs');
    pdfLib.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
  }
  return pdfLib;
}
function looksEncrypted(buf) {
  // The /Encrypt entry sits in the trailer, near the end of the file
  const bytes = new Uint8Array(buf);
  const tail = new TextDecoder('latin1').decode(bytes.subarray(Math.max(0, bytes.length - 4096)));
  if (tail.includes('/Encrypt')) return true;
  return new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.length, 4096))).includes('/Encrypt');
}
async function openPdf(buf, passwords) {
  const lib = await pdfjs();
  for (const pw of ['', ...passwords]) {
    try { return await lib.getDocument({ data: new Uint8Array(buf.slice(0)), password: pw, isEvalSupported: false }).promise; }
    catch (e) { if (e?.name !== 'PasswordException') throw e; }
  }
  return null;
}
async function pdfToImages(doc, name, maxPages = 25) {
  const out = [];
  for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
    const page = await doc.getPage(i);
    const v1 = page.getViewport({ scale: 1 });
    const scale = Math.min(2.5, 1800 / Math.max(v1.width, v1.height));
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.85));
    out.push({ kind: 'image', name: `${name} (page ${i})`, media_type: 'image/jpeg', data: toB64(await blob.arrayBuffer()) });
  }
  return out;
}

export function kindOf(file) {
  const n = file.name.toLowerCase();
  if (file.type === 'application/pdf' || n.endsWith('.pdf')) return 'pdf';
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif)$/.test(n)) return 'image';
  if (n.endsWith('.docx')) return 'docx';
  if (/\.(xlsx|xls|csv)$/.test(n)) return 'sheet';
  if (n.endsWith('.doc')) return 'doc-old';
  if (n.endsWith('.txt')) return 'text';
  return 'unknown';
}

async function imageToJpeg(file, maxSide = 2200) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`Can't open image ${file.name}. Try a JPG or PNG.`)); i.src = url; });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', 0.88));
    return toB64(await blob.arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}

export async function prepareForAI(files, passwords = []) {
  const out = [];
  for (const f of files) {
    if (f.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`${f.name} is larger than ${MAX_FILE_MB} MB.`);
    const k = kindOf(f);
    if (k === 'pdf') {
      const buf = await f.arrayBuffer();
      if (looksEncrypted(buf)) {
        const doc = await openPdf(buf, passwords);
        if (!doc) throw new PdfPasswordError(f.name, passwords.length > 0);
        out.push(...await pdfToImages(doc, f.name));
      } else out.push({ kind: 'pdf', name: f.name, media_type: 'application/pdf', data: toB64(buf) });
    }
    else if (k === 'image') out.push({ kind: 'image', name: f.name, media_type: 'image/jpeg', data: await imageToJpeg(f) });
    else if (k === 'docx') {
      await loadScript('js/vendor/mammoth.browser.min.js');
      const r = await window.mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() });
      // keep table structure readable: turn cells into " | " separated rows
      const text = r.value.replace(/<\/t[dh]>/g, ' | ').replace(/<\/tr>|<\/p>|<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      out.push({ kind: 'text', name: f.name, data: text.slice(0, 200000) });
    } else if (k === 'sheet') {
      await loadScript('js/vendor/xlsx.full.min.js');
      const wb = window.XLSX.read(await f.arrayBuffer(), { type: 'array', cellDates: true });
      const text = wb.SheetNames.map(n => `Sheet: ${n}\n` + window.XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n\n');
      out.push({ kind: 'text', name: f.name, data: text.slice(0, 200000) });
    } else if (k === 'text') out.push({ kind: 'text', name: f.name, data: (await f.text()).slice(0, 200000) });
    else if (k === 'doc-old') throw new Error(`${f.name} is an old Word (.doc) file. Please save it as .docx or PDF and upload again.`);
    else throw new Error(`${f.name}: this file type isn't supported. Use PDF, Word (.docx), Excel, or a photo.`);
  }
  return out;
}
