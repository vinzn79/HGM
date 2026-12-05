// Encrypted backup: AES-256-GCM, key derived from the user's passphrase (PBKDF2-SHA256).
// Without the passphrase the backup file cannot be read by anyone.
import { db } from './db.js';

const ITER = 310000;
const enc = new TextEncoder();
const dec = new TextDecoder();

const b64 = buf => {
  const bytes = new Uint8Array(buf); let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
};
const unb64 = str => Uint8Array.from(atob(str), c => c.charCodeAt(0));

async function deriveKey(pass, salt, iter = ITER) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const blobToB64 = blob => blob.arrayBuffer().then(b64);

export async function exportBackup(passphrase) {
  const [profiles, reports, results, pending] = await Promise.all([db.all('profiles'), db.all('reports'), db.all('results'), db.all('pending')]);
  const reps = [];
  for (const r of [...reports, ...pending.map(x => ({ ...x, __pending: true }))]) {
    const copy = { ...r };
    if (r.files) copy.files = await Promise.all(r.files.map(async f => ({ name: f.name, type: f.type, data: await blobToB64(f.blob) })));
    reps.push(copy);
  }
  const plain = enc.encode(JSON.stringify({ profiles, reports: reps.filter(r => !r.__pending), pending: reps.filter(r => r.__pending).map(({ __pending, ...r }) => r), results }));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  const file = { format: 'health-tracker-backup', v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), data: b64(cipher), created: new Date().toISOString() };
  return new Blob([JSON.stringify(file)], { type: 'application/json' });
}

export async function importBackup(file, passphrase) {
  const j = JSON.parse(await file.text());
  if (j.format !== 'health-tracker-backup') throw new Error('This is not a Health Tracker backup file.');
  const key = await deriveKey(passphrase, unb64(j.salt), j.iter);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.iv) }, key, unb64(j.data)); }
  catch { throw new Error('Wrong passphrase, or the file is damaged.'); }
  const data = JSON.parse(dec.decode(plain));
  data.pending = data.pending || [];
  [...data.reports, ...data.pending].forEach(r => {
    if (r.files) r.files = r.files.map(f => ({ name: f.name, type: f.type, blob: new Blob([unb64(f.data)], { type: f.type }) }));
  });
  // Merge: same ids are overwritten, everything else is kept.
  await db.putMany('profiles', data.profiles);
  await db.putMany('reports', data.reports);
  await db.putMany('results', data.results);
  if (data.pending.length) await db.putMany('pending', data.pending);
  return { profiles: data.profiles.length, reports: data.reports.length, results: data.results.length };
}
