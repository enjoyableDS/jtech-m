import {
  state,
  FIREBASE_CONFIG,
  FIREBASE_SDK_URLS,
  SYNC_URL_STORAGE_KEY,
  ADMIN_PW_KEY
} from "./state.js";
import { getLocalCategoriesFromDB, saveLocalCategoriesToDB } from "./db.js";

let firebaseSdkPromise = null;

export function getEffectiveDatabaseUrl() {
  const savedUrl = localStorage.getItem(SYNC_URL_STORAGE_KEY);
  if (savedUrl && savedUrl.startsWith("https://")) {
    return savedUrl.trim();
  }
  if (FIREBASE_CONFIG.databaseURL && FIREBASE_CONFIG.databaseURL.startsWith("https://")) {
    return FIREBASE_CONFIG.databaseURL.trim();
  }
  return null;
}

function loadExternalScript(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === "true") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Failed to load " + src)), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.dataset.loaded = "true";
      resolve();
    };
    script.onerror = () => {
      script.remove();
      reject(new Error("Failed to load " + src));
    };
    document.head.appendChild(script);
  });
}

async function loadFirebaseSdkAsync() {
  if (typeof window.firebase !== "undefined" && typeof window.firebase.database === "function") {
    return true;
  }
  if (!navigator.onLine) {
    return false;
  }
  if (!firebaseSdkPromise) {
    firebaseSdkPromise = (async () => {
      for (const url of FIREBASE_SDK_URLS) {
        await loadExternalScript(url);
      }
      return true;
    })().catch((err) => {
      console.warn("Firebase SDK 비동기 로드 실패 (오프라인 로컬 모드 유지):", err);
      firebaseSdkPromise = null;
      return false;
    });
  }
  return firebaseSdkPromise;
}

export function updateSyncStatusUI(status) {
  const badge = document.getElementById("sync-status-badge");
  const dot = document.getElementById("sync-status-dot");
  const text = document.getElementById("sync-status-text");
  if (!badge || !dot || !text) return;

  const dbUrl = getEffectiveDatabaseUrl();
  const isOnline = navigator.onLine;

  if (status === "saving") {
    badge.className = "px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border bg-blue-50 text-blue-700 border-blue-200 transition-colors";
    dot.className = "w-2 h-2 rounded-full bg-blue-500 animate-ping";
    text.innerText = "데이터 처리 중...";
    return;
  }

  if (!dbUrl) {
    badge.className = "px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border bg-gray-100 text-gray-600 border-gray-300 transition-colors";
    dot.className = "w-2 h-2 rounded-full bg-gray-400";
    text.innerText = "DB 미설정 · 로컬 모드";
    return;
  }

  if (isOnline && state.isRealtimeConnected) {
    badge.className = "px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border bg-emerald-50 text-emerald-700 border-emerald-200 transition-colors";
    dot.className = "w-2 h-2 rounded-full bg-emerald-500";
    text.innerText = "실시간 동기화됨";
  } else {
    badge.className = "px-3 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border bg-amber-50 text-amber-700 border-amber-200 transition-colors";
    dot.className = "w-2 h-2 rounded-full bg-amber-500";
    text.innerText = "오프라인 · 로컬 백업 모드";
  }
}

export async function initFirebaseSync(fallbackInitialCats, onCategoriesReceived) {
  if (state.isFirebaseInitialized) return;
  const dbUrl = getEffectiveDatabaseUrl();
  if (!dbUrl || !navigator.onLine) {
    updateSyncStatusUI("idle");
    return;
  }

  const sdkReady = await loadFirebaseSdkAsync();
  if (!sdkReady || typeof window.firebase === "undefined") {
    updateSyncStatusUI("idle");
    return;
  }

  try {
    state.isFirebaseInitialized = true;
    if (!window.firebase.apps.length) {
      window.firebase.initializeApp({ databaseURL: dbUrl });
    }
    state.rtdb = window.firebase.database();
    state.categoriesRef = state.rtdb.ref("jtech_categories");
    state.adminPwRef = state.rtdb.ref("jtech_config/adminPassword");

    state.rtdb.ref(".info/connected").on("value", (snap) => {
      state.isRealtimeConnected = snap.val() === true;
      updateSyncStatusUI("idle");
    });

    state.adminPwRef.on("value", (snap) => {
      const serverPw = snap.val();
      if (serverPw) {
        state.cachedAdminPassword = String(serverPw);
        localStorage.setItem(ADMIN_PW_KEY, state.cachedAdminPassword);
      }
    });

    state.categoriesRef.on("value", async (snapshot) => {
      const prevLocalCats = await getLocalCategoriesFromDB();
      const serverData = snapshot.val();

      if (!serverData) {
        const seedSource = prevLocalCats && prevLocalCats.length > 0 ? prevLocalCats : fallbackInitialCats;
        const seedCats = seedSource.map((c, idx) => ({
          id: c.id.startsWith("cat_fixed_") ? c.id : "cat_fixed_" + idx,
          name: c.name,
          order: idx
        }));
        await state.categoriesRef.set(seedCats);
        await onCategoriesReceived(seedCats, prevLocalCats);
      } else {
        const serverList = Array.isArray(serverData)
          ? serverData.filter(Boolean)
          : Object.values(serverData).filter(Boolean);
        await onCategoriesReceived(serverList, prevLocalCats);
      }
    });
  } catch (err) {
    state.isFirebaseInitialized = false;
    console.error("실시간 DB 초기화 실패 (로컬 모드로 작동):", err);
    updateSyncStatusUI("idle");
  }
}

export async function persistCategories() {
  updateSyncStatusUI("saving");
  await saveLocalCategoriesToDB(state.categories);
  if (state.categoriesRef) {
    try {
      await state.categoriesRef.set(state.categories);
    } catch (err) {
      console.error("서버 카테고리 저장 오류:", err);
    }
  }
  updateSyncStatusUI("idle");
}

export function getAdminPassword() {
  return state.cachedAdminPassword || "1234";
}

export async function setAdminPassword(newPw) {
  state.cachedAdminPassword = newPw;
  localStorage.setItem(ADMIN_PW_KEY, newPw);
  if (state.adminPwRef && state.isRealtimeConnected) {
    try {
      await state.adminPwRef.set(newPw);
    } catch (e) {
      console.error("비밀번호 서버 동기화 실패:", e);
    }
  }
}

export function configureSyncUrlPrompt() {
  const currentUrl = getEffectiveDatabaseUrl() || "";
  const inputUrl = prompt(
    "Firebase Realtime Database 주소([https://...firebaseio.com](https://...firebaseio.com))를 입력하세요.\n(비워두면 기기 단독 로컬 모드로 동작합니다)",
    currentUrl
  );
  if (inputUrl === null) return;
  const trimmed = inputUrl.trim();
  if (trimmed === "") {
    localStorage.removeItem(SYNC_URL_STORAGE_KEY);
    alert("로컬 모드로 전환되었습니다. 페이지를 새로고침합니다.");
    window.location.reload();
  } else if (trimmed.startsWith("https://")) {
    localStorage.setItem(SYNC_URL_STORAGE_KEY, trimmed);
    alert("동기화 서버 주소가 저장되었습니다. 연결을 위해 새로고침합니다.");
    window.location.reload();
  } else {
    alert("올바른 https:// 주소 형식이 아닙니다.");
  }
}