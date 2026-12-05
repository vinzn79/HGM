// Local storage on this device (IndexedDB). Nothing here is sent to any server.
const DB_NAME = 'health-tracker';
const DB_VERSION = 2;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = e => {
      const db = req.result;
      if (e.oldVersion < 1) {
        db.createObjectStore('profiles', { keyPath: 'id' });
        const rep = db.createObjectStore('reports', { keyPath: 'id' });
        rep.createIndex('profileId', 'profileId');
        const res = db.createObjectStore('results', { keyPath: 'id' });
        res.createIndex('profileId', 'profileId');
        res.createIndex('reportId', 'reportId');
      }
      // v2: uploads waiting to be read/checked — saved the moment a file is added
      if (e.oldVersion < 2) db.createObjectStore('pending', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    let out;
    Promise.resolve(fn(t)).then(v => { out = v; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

export const db = {
  all: store => tx(store, 'readonly', t => req2p(t.objectStore(store).getAll())),
  get: (store, id) => tx(store, 'readonly', t => req2p(t.objectStore(store).get(id))),
  put: (store, obj) => tx(store, 'readwrite', t => { t.objectStore(store).put(obj); }),
  putMany: (store, arr) => tx(store, 'readwrite', t => { const s = t.objectStore(store); arr.forEach(o => s.put(o)); }),
  byIndex: (store, index, value) => tx(store, 'readonly', t => req2p(t.objectStore(store).index(index).getAll(value))),
  del: (store, id) => tx(store, 'readwrite', t => { t.objectStore(store).delete(id); }),

  async saveReport(report, results) {
    return tx(['reports', 'results'], 'readwrite', t => {
      t.objectStore('reports').put(report);
      const rs = t.objectStore('results');
      results.forEach(r => rs.put(r));
    });
  },
  async deleteReport(reportId) {
    const results = await db.byIndex('results', 'reportId', reportId);
    return tx(['reports', 'results'], 'readwrite', t => {
      t.objectStore('reports').delete(reportId);
      const rs = t.objectStore('results');
      results.forEach(r => rs.delete(r.id));
    });
  },
  async deleteProfile(profileId) {
    const pend = (await db.all('pending')).filter(x => x.profileId === profileId);
    pend.forEach(x => db.del('pending', x.id));
    const reports = await db.byIndex('reports', 'profileId', profileId);
    const results = await db.byIndex('results', 'profileId', profileId);
    return tx(['profiles', 'reports', 'results'], 'readwrite', t => {
      t.objectStore('profiles').delete(profileId);
      reports.forEach(r => t.objectStore('reports').delete(r.id));
      results.forEach(r => t.objectStore('results').delete(r.id));
    });
  },
};
