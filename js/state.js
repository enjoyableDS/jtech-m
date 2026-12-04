export const FIREBASE_CONFIG = {
  databaseURL: "[https://jtech-m-default-rtdb.firebaseio.com](https://jtech-m-default-rtdb.firebaseio.com)"
};

export const FIREBASE_SDK_URLS = [
  "[https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js](https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js)",
  "[https://www.gstatic.com/firebasejs/10.8.0/firebase-database-compat.js](https://www.gstatic.com/firebasejs/10.8.0/firebase-database-compat.js)"
];

export const SYNC_URL_STORAGE_KEY = "jtech_firebase_db_url";
export const ADMIN_PW_KEY = "jtech_admin_password";

export const DEFAULT_CATEGORIES = [
  "JTECH", "시험성적서", "보양작업", "시공완료", "하자보수",
  "유색컬러시공", "구축시공", "시공후하자", "고객후기", "가격표&서비스"
];

export const THUMB_MAX_EDGE = 480;
export const THUMB_QUALITY = 0.78;

export const state = {
  db: null,
  rtdb: null,
  categoriesRef: null,
  adminPwRef: null,
  isRealtimeConnected: false,
  isFirebaseInitialized: false,
  cachedAdminPassword: localStorage.getItem(ADMIN_PW_KEY) || "1234",

  categories: [],
  categoryCounts: {},
  currentCategoryId: null,
  currentGalleryItems: [],
  currentMediaList: [],
  currentViewerIndex: 0,
  isFitContain: true,
  currentSortOrder: "asc",
  isUploadingMedia: false,

  galleryLoadToken: 0,
  adminLoadToken: 0,
  viewerLoadToken: 0,

  activeGalleryObjectUrls: [],
  activeAdminObjectUrls: [],
  activeViewerObjectUrl: null
};

export function revokeGalleryObjectUrls() {
  for (const url of state.activeGalleryObjectUrls) {
    URL.revokeObjectURL(url);
  }
  state.activeGalleryObjectUrls = [];
}

export function revokeAdminObjectUrls() {
  for (const url of state.activeAdminObjectUrls) {
    URL.revokeObjectURL(url);
  }
  state.activeAdminObjectUrls = [];
}

export function revokeViewerObjectUrl() {
  if (state.activeViewerObjectUrl) {
    URL.revokeObjectURL(state.activeViewerObjectUrl);
    state.activeViewerObjectUrl = null;
  }
}

export function getThumbSrc(item, urlBucket) {
  if (item.thumbBlob instanceof Blob) {
    const url = URL.createObjectURL(item.thumbBlob);
    urlBucket.push(url);
    return url;
  }
  if (item.blob instanceof Blob) {
    const url = URL.createObjectURL(item.blob);
    urlBucket.push(url);
    return url;
  }
  return item.dataUrl || "";
}

export function sortMediaArray(items) {
  if (!items || !Array.isArray(items)) return [];
  const copy = [...items];
  if (state.currentSortOrder === "asc") {
    return copy.sort((a, b) =>
      (a.name || "").localeCompare(b.name || "", "ko", { numeric: true, sensitivity: "base" })
    );
  }
  if (state.currentSortOrder === "desc") {
    return copy.sort((a, b) =>
      (b.name || "").localeCompare(a.name || "", "ko", { numeric: true, sensitivity: "base" })
    );
  }
  return copy.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}