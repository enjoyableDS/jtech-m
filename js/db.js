import { state, DEFAULT_CATEGORIES } from "./state.js";

const DB_NAME = "JTechConsultationDB";
const DB_VERSION = 2;

export function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const database = e.target.result;
      const tx = e.target.transaction;

      if (!database.objectStoreNames.contains("categories")) {
        database.createObjectStore("categories", { keyPath: "id" });
      }

      let mediaStore;
      if (!database.objectStoreNames.contains("media")) {
        mediaStore = database.createObjectStore("media", { keyPath: "id" });
      } else {
        mediaStore = tx.objectStore("media");
      }

      if (!mediaStore.indexNames.contains("by_categoryId")) {
        mediaStore.createIndex("by_categoryId", "categoryId", { unique: false });
      }

      if (!database.objectStoreNames.contains("media_files")) {
        database.createObjectStore("media_files", { keyPath: "id" });
      }
    };
    request.onsuccess = (e) => {
      state.db = e.target.result;
      resolve(state.db);
    };
    request.onerror = (e) => reject(e);
  });
}

export function getLocalCategoriesFromDB() {
  return new Promise((resolve) => {
    const tx = state.db.transaction("categories", "readonly");
    const store = tx.objectStore("categories");
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
}

export function saveLocalCategoriesToDB(catArray) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction("categories", "readwrite");
    const store = tx.objectStore("categories");
    store.clear();
    catArray.forEach((cat) => store.put(cat));
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e);
  });
}

export function getMediaCountByCategory(catId) {
  return new Promise((resolve) => {
    const tx = state.db.transaction("media", "readonly");
    const index = tx.objectStore("media").index("by_categoryId");
    const req = index.count(catId);
    req.onsuccess = () => resolve(req.result || 0);
    req.onerror = () => resolve(0);
  });
}

export async function refreshCategoryCounts() {
  const counts = {};
  await Promise.all(
    state.categories.map(async (cat) => {
      counts[cat.id] = await getMediaCountByCategory(cat.id);
    })
  );
  state.categoryCounts = counts;
}

export function getMediaMetaByCategory(catId) {
  return new Promise((resolve) => {
    const tx = state.db.transaction("media", "readonly");
    const index = tx.objectStore("media").index("by_categoryId");
    const req = index.getAll(catId);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
}

export function getOriginalBlobById(id) {
  return new Promise((resolve) => {
    const tx = state.db.transaction("media_files", "readonly");
    const store = tx.objectStore("media_files");
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result ? req.result.blob : null);
    req.onerror = () => resolve(null);
  });
}

export function saveMediaRecordV2(metaObj, originalBlob) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction(["media", "media_files"], "readwrite");
    tx.objectStore("media").put(metaObj);
    tx.objectStore("media_files").put({ id: metaObj.id, blob: originalBlob });
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e);
  });
}

export function renameMediaItemInDB(id, newName) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction("media", "readwrite");
    const store = tx.objectStore("media");
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const record = getReq.result;
      if (record) {
        record.name = newName;
        store.put(record);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e);
  });
}

export function moveMediaItemsCategoryInDB(ids, targetCategoryId) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction("media", "readwrite");
    const store = tx.objectStore("media");
    ids.forEach((id) => {
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        const record = getReq.result;
        if (record) {
          record.categoryId = targetCategoryId;
          store.put(record);
        }
      };
    });
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e);
  });
}

export function deleteMediaItemFromDB(id) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction(["media", "media_files"], "readwrite");
    tx.objectStore("media").delete(id);
    tx.objectStore("media_files").delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e);
  });
}

export function deleteMultipleMediaItemsFromDB(ids) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction(["media", "media_files"], "readwrite");
    const mediaStore = tx.objectStore("media");
    const fileStore = tx.objectStore("media_files");
    ids.forEach((id) => {
      mediaStore.delete(id);
      fileStore.delete(id);
    });
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e);
  });
}

export function deleteAllMediaByCategoryFromDB(catId) {
  return new Promise((resolve, reject) => {
    const tx = state.db.transaction(["media", "media_files"], "readwrite");
    const mediaStore = tx.objectStore("media");
    const fileStore = tx.objectStore("media_files");
    const index = mediaStore.index("by_categoryId");
    const cursorReq = index.openKeyCursor(IDBKeyRange.only(catId));

    cursorReq.onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) {
        mediaStore.delete(cursor.primaryKey);
        fileStore.delete(cursor.primaryKey);
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = (e) => reject(e);
  });
}

export function migrateMediaCategoryIds(localCats, serverCats) {
  if (!localCats || localCats.length === 0) return Promise.resolve();

  const validServerIds = new Set(serverCats.map((c) => c.id));
  const hasAnyMismatch = localCats.some((c) => !validServerIds.has(c.id));
  if (!hasAnyMismatch) return Promise.resolve();

  const oldIdToName = {};
  localCats.forEach((c) => {
    oldIdToName[c.id] = c.name;
  });
  DEFAULT_CATEGORIES.forEach((name, idx) => {
    oldIdToName["default_idx_" + idx] = name;
  });

  const nameToNewId = {};
  serverCats.forEach((c) => {
    nameToNewId[c.name] = c.id;
  });

  return new Promise((resolve) => {
    const tx = state.db.transaction("media", "readwrite");
    const store = tx.objectStore("media");
    const cursorReq = store.openCursor();

    cursorReq.onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      const item = cursor.value;

      if (!validServerIds.has(item.categoryId)) {
        let matchedName = oldIdToName[item.categoryId];
        if (!matchedName && typeof item.categoryId === "string" && item.categoryId.startsWith("cat_")) {
          const parts = item.categoryId.split("_");
          const lastIdx = parseInt(parts[parts.length - 1], 10);
          if (!isNaN(lastIdx) && DEFAULT_CATEGORIES[lastIdx]) {
            matchedName = DEFAULT_CATEGORIES[lastIdx];
          }
        }
        if (matchedName && nameToNewId[matchedName]) {
          item.categoryId = nameToNewId[matchedName];
          cursor.update(item);
        }
      }
      cursor.continue();
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}