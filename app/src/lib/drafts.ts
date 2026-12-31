/** One collection draft per network, kept on this device, pictures included. */
const DB = "qwaddle";
const STORE = "drafts";

function store(mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return new Promise((yes, no) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => yes(open.result.transaction(STORE, mode).objectStore(STORE));
    open.onerror = () => no(open.error);
  });
}
/** Written only once the whole transaction is: a full disk can refuse it at the very end. */
const written = (s: IDBObjectStore) => new Promise<void>((yes, no) => { s.transaction.oncomplete = () => yes(); s.transaction.onerror = s.transaction.onabort = () => no(s.transaction.error); });
const settle = <T>(r: IDBRequest<T>) => new Promise<T>((yes, no) => { r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); });

/** Private windows and full disks refuse storage. A draft is a convenience, so that is not an error. */
export const loadDraft = async <T>(key: string): Promise<T | null> => store("readonly").then((s) => settle(s.get(key))).then((v) => (v as T) ?? null, () => null);
export const saveDraft = async (key: string, v: unknown): Promise<boolean> => store("readwrite").then((s) => { s.put(v, key); return written(s); }).then(() => true, () => false);
export const dropDraft = async (key: string) => store("readwrite").then((s) => settle(s.delete(key))).then(() => {}, () => {});
