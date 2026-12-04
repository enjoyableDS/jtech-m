import { state, DEFAULT_CATEGORIES } from "./state.js";
import {
  initDB,
  getLocalCategoriesFromDB,
  saveLocalCategoriesToDB,
  refreshCategoryCounts,
  migrateMediaCategoryIds
} from "./db.js";
import { initFirebaseSync, updateSyncStatusUI } from "./sync.js";
import { renderCategoryGrid, openCategory, goHome } from "./gallery.js";
import {
  initViewerEvents,
  resetMediaZoom,
  toggleMediaFit,
  closeViewer,
  prevMedia,
  nextMedia
} from "./viewer.js";
import {
  initFolderUploadCompatibility,
  openManageModal,
  closeManageModal,
  switchManageTab,
  closePasswordModal,
  verifyAdminPassword,
  changeAdminPasswordPrompt,
  configureSyncUrlPrompt,
  renderManageModal,
  changeSortOrder,
  handleFileUpload,
  addNewCategoryPrompt,
  toggleSelectionMode,
  toggleSelectAllMedia,
  deleteSelectedMediaItems,
  openMoveMediaModal,
  closeMoveMediaModal,
  confirmMoveMediaItems,
  closeRenameMediaModal,
  submitRenameMedia,
  resolveDuplicateModal
} from "./admin.js";

async function applyCategoriesAndRender(newCategories, previousLocalCats) {
  state.categories = newCategories
    .map((c, idx) => ({
      id: c.id,
      name: c.name,
      order: typeof c.order === "number" ? c.order : idx
    }))
    .sort((a, b) => a.order - b.order);

  if (previousLocalCats && previousLocalCats.length > 0) {
    await migrateMediaCategoryIds(previousLocalCats, state.categories);
  }

  await saveLocalCategoriesToDB(state.categories);
  await refreshCategoryCounts();

  if (state.currentCategoryId && !state.categories.some((c) => c.id === state.currentCategoryId)) {
    state.currentCategoryId = state.categories.length > 0 ? state.categories[0].id : null;
  }

  if (!document.getElementById("view-gallery").classList.contains("hidden") && state.currentCategoryId) {
    await openCategory(state.currentCategoryId);
  } else {
    renderCategoryGrid();
  }

  if (!document.getElementById("admin-modal").classList.contains("hidden")) {
    await renderManageModal();
  }

  updateSyncStatusUI("idle");
}

async function loadDataFromDB() {
  updateSyncStatusUI("saving");
  await initDB();

  const localCats = await getLocalCategoriesFromDB();

  let initialCats = localCats;
  if (!initialCats || initialCats.length === 0) {
    initialCats = DEFAULT_CATEGORIES.map((name, index) => ({
      id: "cat_fixed_" + index,
      name,
      order: index
    }));
  }

  await applyCategoriesAndRender(initialCats, []);
  initFirebaseSync(initialCats, applyCategoriesAndRender);
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((reg) => console.log("Service Worker Registered", reg))
      .catch((err) => console.log("Service Worker Error", err));
  });

  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!refreshing) {
      refreshing = true;
      window.location.reload();
    }
  });
}

function bindUIEvents() {
  document.getElementById("brand-logo-btn")?.addEventListener("click", goHome);
  document.getElementById("btn-home")?.addEventListener("click", goHome);

  // 무인증 미디어 관리 탭 즉시 진입
  document.getElementById("btn-open-admin")?.addEventListener("click", () => openManageModal("media"));
  document.getElementById("btn-gallery-add-file")?.addEventListener("click", () => openManageModal("media"));

  // 뷰어 버튼
  document.getElementById("zoom-reset-btn")?.addEventListener("click", () => resetMediaZoom(true));
  document.getElementById("btn-viewer-fit")?.addEventListener("click", toggleMediaFit);
  document.getElementById("btn-viewer-close")?.addEventListener("click", closeViewer);
  document.getElementById("viewer-prev-btn")?.addEventListener("click", prevMedia);
  document.getElementById("viewer-next-btn")?.addEventListener("click", nextMedia);

  // 관리 모달 탭 및 닫기
  document.getElementById("tab-btn-media")?.addEventListener("click", () => switchManageTab("media"));
  document.getElementById("tab-btn-settings")?.addEventListener("click", () => switchManageTab("settings"));
  document.getElementById("btn-admin-close-x")?.addEventListener("click", closeManageModal);
  document.getElementById("btn-admin-close-footer")?.addEventListener("click", closeManageModal);

  // 탭 1: 미디어 업로드, 정렬, 다중 선택
  document.getElementById("media-file-input")?.addEventListener("change", handleFileUpload);
  document.getElementById("media-folder-input")?.addEventListener("change", handleFileUpload);
  document.getElementById("admin-sort-select")?.addEventListener("change", (e) => {
    changeSortOrder(e.target.value);
  });
  document.getElementById("btn-toggle-select-mode")?.addEventListener("click", () => toggleSelectionMode());
  document.getElementById("btn-select-all-media")?.addEventListener("click", toggleSelectAllMedia);
  document.getElementById("btn-move-selected-media")?.addEventListener("click", openMoveMediaModal);
  document.getElementById("btn-delete-selected-media")?.addEventListener("click", deleteSelectedMediaItems);
  document.getElementById("btn-exit-select-mode")?.addEventListener("click", () => toggleSelectionMode(false));

  // 탭 2: 카테고리 및 관리자 설정
  document.getElementById("btn-sync-url")?.addEventListener("click", configureSyncUrlPrompt);
  document.getElementById("btn-change-pw")?.addEventListener("click", changeAdminPasswordPrompt);
  document.getElementById("btn-add-category")?.addEventListener("click", addNewCategoryPrompt);

  // 비밀번호 모달
  document.getElementById("btn-pw-close-x")?.addEventListener("click", closePasswordModal);
  document.getElementById("btn-pw-cancel")?.addEventListener("click", closePasswordModal);
  document.getElementById("password-form")?.addEventListener("submit", verifyAdminPassword);

  // 중복 파일 처리 모달
  document.getElementById("btn-dup-overwrite")?.addEventListener("click", () => resolveDuplicateModal("overwrite"));
  document.getElementById("btn-dup-skip")?.addEventListener("click", () => resolveDuplicateModal("skip"));
  document.getElementById("btn-dup-cancel")?.addEventListener("click", () => resolveDuplicateModal("cancel"));

  // 파일명 수정 모달
  document.getElementById("btn-rename-media-close-x")?.addEventListener("click", closeRenameMediaModal);
  document.getElementById("btn-rename-media-cancel")?.addEventListener("click", closeRenameMediaModal);
  document.getElementById("rename-media-form")?.addEventListener("submit", submitRenameMedia);

  // 카테고리 이동 모달
  document.getElementById("btn-move-media-close-x")?.addEventListener("click", closeMoveMediaModal);
  document.getElementById("btn-move-media-cancel")?.addEventListener("click", closeMoveMediaModal);
  document.getElementById("btn-move-media-confirm")?.addEventListener("click", confirmMoveMediaItems);

  // 데스크톱 마우스 휠로 상단 카테고리 바 가로 스크롤 지원
  const topBar = document.getElementById("top-category-bar");
  topBar?.addEventListener(
    "wheel",
    (e) => {
      if (topBar.scrollWidth > topBar.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        topBar.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );

  // 키보드 단축키
  document.addEventListener("keydown", (e) => {
    const viewerModal = document.getElementById("viewer-modal");
    const dupModal = document.getElementById("duplicate-modal");
    const renameModal = document.getElementById("rename-media-modal");
    const moveModal = document.getElementById("move-media-modal");
    const pwModal = document.getElementById("password-modal");

    if (!viewerModal.classList.contains("hidden")) {
      if (e.key === "ArrowRight") nextMedia();
      if (e.key === "ArrowLeft") prevMedia();
      if (e.key === "Escape") closeViewer();
    } else if (e.key === "Escape") {
      if (!dupModal.classList.contains("hidden")) {
        resolveDuplicateModal("cancel");
      } else if (!renameModal.classList.contains("hidden")) {
        closeRenameMediaModal();
      } else if (!moveModal.classList.contains("hidden")) {
        closeMoveMediaModal();
      } else if (!pwModal.classList.contains("hidden")) {
        closePasswordModal();
      }
    }
  });

  // 네트워크 상태 감지
  window.addEventListener("online", () => {
    updateSyncStatusUI("idle");
    if (!state.isFirebaseInitialized && state.db) {
      initFirebaseSync(state.categories, applyCategoriesAndRender);
    }
  });

  window.addEventListener("offline", () => {
    state.isRealtimeConnected = false;
    updateSyncStatusUI("idle");
  });
}

// 앱 시작
registerServiceWorker();
bindUIEvents();
initViewerEvents();
initFolderUploadCompatibility();
updateSyncStatusUI("idle");
loadDataFromDB();