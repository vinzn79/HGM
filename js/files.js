// Turn uploaded files into something the AI can read.
// PDFs and images are sent as-is (photos are resized first); Word and Excel are converted to text here,
// in the browser.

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

export async function prepareForAI(files) {
  const out = [];
  for (const f of files) {
    if (f.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`${f.name} is larger than ${MAX_FILE_MB} MB.`);
    const k = kindOf(f);
    if (k === 'pdf') out.push({ kind: 'pdf', name: f.name, media_type: 'application/pdf', data: toB64(await f.arrayBuffer()) });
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
