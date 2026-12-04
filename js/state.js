export const FIREBASE_CONFIG = {
  databaseURL: "https://jtech-m-default-rtdb.firebaseio.com"
};

export const FIREBASE_SDK_URLS = [
  "https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/10.8.0/firebase-database-compat.js"
];

export const SYNC_URL_STORAGE_KEY = "jtech_firebase_db_url";
export const ADMIN_PW_KEY = "jtech_admin_password";

export const DEFAULT_CATEGORIES = [
  "평면도&가격표", "JTECH", "제품&성적서", "하자보수", "보양&시공",
  "시공 후 하자", "서비스 시공", "유색 시공", "구축 시공", "고객 후기"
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

  // 2단계: 탭/권한 분리 및 다중 선택 상태
  activeManageTab: "media", // "media" | "settings"
  isAdminUnlocked: false,
  isSelectionMode: false,
  selectedMediaIds: new Set(),
  currentAdminMediaItems: [],

  galleryLoadToken: 0,
  adminLoadToken: 0,
  viewerLoadToken: 0,

  activeGalleryObjectUrls: [],
  activeAdminObjectUrls: [],
  activeViewerObjectUrl: null,
  activeViewerPreviewUrl: null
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

export function revokeViewerPreviewUrl() {
  if (state.activeViewerPreviewUrl) {
    URL.revokeObjectURL(state.activeViewerPreviewUrl);
    state.activeViewerPreviewUrl = null;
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