import { SVG_ICONS } from "./icons.js";
import { state, revokeAdminObjectUrls, getThumbSrc, sortMediaArray } from "./state.js";
import {
  getMediaMetaByCategory,
  saveMediaRecordV2,
  renameMediaItemInDB,
  moveMediaItemsCategoryInDB,
  deleteMediaItemFromDB,
  deleteMultipleMediaItemsFromDB,
  deleteAllMediaByCategoryFromDB,
  refreshCategoryCounts
} from "./db.js";
import { generateThumbnailBlob } from "./thumbnail.js";
import {
  persistCategories,
  updateSyncStatusUI,
  getAdminPassword,
  setAdminPassword,
  configureSyncUrlPrompt
} from "./sync.js";
import { renderTopCategoryBar, renderCategoryGrid, openCategory } from "./gallery.js";

export { configureSyncUrlPrompt };

let duplicateModalResolver = null;
let renamingMediaItem = null;

// ============================================================================
// [모바일 폴더 업로드 호환성 감지]
// ============================================================================
export function initFolderUploadCompatibility() {
  const folderInput = document.getElementById("media-folder-input");
  const folderLabel = document.getElementById("media-folder-label");
  const folderSubtext = document.getElementById("media-folder-subtext");
  const noticeEl = document.getElementById("folder-compat-notice");
  if (!folderInput || !folderLabel || !noticeEl) return;

  const supportsWebkitDir = "webkitdirectory" in folderInput;
  const isTouchOrMobile =
    window.matchMedia("(hover: none) and (pointer: coarse)").matches ||
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  if (!supportsWebkitDir) {
    folderInput.disabled = true;
    folderLabel.classList.add("opacity-50", "cursor-not-allowed", "pointer-events-none");
    if (folderSubtext) {
      folderSubtext.textContent = "현재 브라우저에서 미지원";
    }
    noticeEl.textContent =
      "안내: 현재 브라우저는 '폴더 통째로 가져오기'를 지원하지 않습니다. 좌측 '사진/동영상 파일 선택'에서 여러 파일을 한 번에 선택해 등록하세요.";
    noticeEl.classList.remove("hidden");
  } else if (isTouchOrMobile) {
    noticeEl.textContent =
      "안내: 모바일/태블릿 브라우저에 따라 폴더 일괄 선택이 제한될 수 있습니다. 폴더 선택이 열리지 않으면 좌측 '사진/동영상 파일 선택'에서 다중 선택해 주세요.";
    noticeEl.classList.remove("hidden");
  } else {
    noticeEl.classList.add("hidden");
  }
}

// ============================================================================
// [모달 열기/닫기 및 2탭 권한 분리]
// ============================================================================
export async function openManageModal(initialTab = "media") {
  const modal = document.getElementById("admin-modal");
  modal.classList.remove("hidden");

  if (!state.currentCategoryId && state.categories.length > 0) {
    state.currentCategoryId = state.categories[0].id;
  }

  state.isSelectionMode = false;
  state.selectedMediaIds.clear();

  if (initialTab === "settings" && !state.isAdminUnlocked) {
    state.activeManageTab = "media";
    await renderManageModal();
    requestSettingsUnlock();
    return;
  }

  state.activeManageTab = initialTab;
  await renderManageModal();
}

export async function closeManageModal() {
  if (state.isUploadingMedia) {
    alert("파일 저장 및 썸네일 생성이 진행 중입니다. 완료 후 닫아주세요.");
    return;
  }

  closeRenameMediaModal();
  closeMoveMediaModal();
  closePasswordModal();
  resolveDuplicateModal("cancel");

  state.adminLoadToken++;
  revokeAdminObjectUrls();

  // 모달 닫을 때 관리자 설정 자동 재잠금 및 선택 모드 초기화
  state.isAdminUnlocked = false;
  state.activeManageTab = "media";
  state.isSelectionMode = false;
  state.selectedMediaIds.clear();

  document.getElementById("admin-modal").classList.add("hidden");

  if (state.currentCategoryId) {
    await openCategory(state.currentCategoryId);
  } else {
    renderCategoryGrid();
  }
}

export async function switchManageTab(tab) {
  if (state.isUploadingMedia) {
    alert("파일 저장이 진행 중입니다. 완료 후 탭을 전환해 주세요.");
    return;
  }

  if (tab === "settings" && !state.isAdminUnlocked) {
    requestSettingsUnlock();
    return;
  }

  state.activeManageTab = tab;
  if (tab !== "media") {
    state.isSelectionMode = false;
    state.selectedMediaIds.clear();
  }
  await renderManageModal();
}

export function requestSettingsUnlock() {
  const modal = document.getElementById("password-modal");
  const input = document.getElementById("admin-pw-input");
  const errorMsg = document.getElementById("admin-pw-error");
  input.value = "";
  errorMsg.classList.add("hidden");
  modal.classList.remove("hidden");
  setTimeout(() => input.focus(), 50);
}

export function closePasswordModal() {
  document.getElementById("password-modal").classList.add("hidden");
}

export async function verifyAdminPassword(event) {
  event.preventDefault();
  const input = document.getElementById("admin-pw-input");
  const errorMsg = document.getElementById("admin-pw-error");
  if (input.value === getAdminPassword()) {
    closePasswordModal();
    state.isAdminUnlocked = true;
    state.activeManageTab = "settings";
    await renderManageModal();
  } else {
    errorMsg.classList.remove("hidden");
    input.value = "";
    input.focus();
  }
}

export async function changeAdminPasswordPrompt() {
  if (!state.isAdminUnlocked) return;
  const currentPw = prompt("현재 비밀번호를 입력하세요:");
  if (currentPw === null) return;
  if (currentPw !== getAdminPassword()) {
    alert("현재 비밀번호가 일치하지 않습니다.");
    return;
  }
  const newPw = prompt("새 비밀번호를 입력하세요 (4자 이상 권장):");
  if (newPw && newPw.trim().length > 0) {
    await setAdminPassword(newPw.trim());
    alert("비밀번호가 변경되었습니다.");
  }
}

// ============================================================================
// [모달 전체 렌더링: 탭 전환 + 미디어 탭 + 설정 탭]
// ============================================================================
function updateTabButtonsUI() {
  const mediaTabBtn = document.getElementById("tab-btn-media");
  const settingsTabBtn = document.getElementById("tab-btn-settings");
  const lockIconEl = document.getElementById("tab-settings-lock-icon");
  const mediaPanel = document.getElementById("panel-media-manage");
  const settingsPanel = document.getElementById("panel-admin-settings");

  const isMedia = state.activeManageTab === "media";

  if (mediaTabBtn) {
    mediaTabBtn.className = `px-4 py-3 text-sm font-bold border-b-2 flex items-center gap-2 transition ${
      isMedia ? "border-brand text-brand bg-white" : "border-transparent text-gray-500 hover:text-gray-800"
    }`;
  }
  if (settingsTabBtn) {
    settingsTabBtn.className = `px-4 py-3 text-sm font-bold border-b-2 flex items-center gap-2 transition ${
      !isMedia ? "border-brand text-brand bg-white" : "border-transparent text-gray-500 hover:text-gray-800"
    }`;
  }
  if (lockIconEl) {
    lockIconEl.innerHTML = state.isAdminUnlocked ? SVG_ICONS.unlock : SVG_ICONS.lock;
  }

  if (mediaPanel && settingsPanel) {
    if (isMedia) {
      mediaPanel.classList.remove("hidden");
      settingsPanel.classList.add("hidden");
    } else {
      mediaPanel.classList.add("hidden");
      settingsPanel.classList.remove("hidden");
    }
  }
}

export async function renderManageModal() {
  updateTabButtonsUI();
  if (state.activeManageTab === "media") {
    renderMediaCategorySelector();
    await renderAdminMediaGrid();
  } else {
    renderSettingsCategoryList();
  }
}

function renderMediaCategorySelector() {
  const listEl = document.getElementById("media-category-list");
  const countEl = document.getElementById("media-cat-count");
  if (!listEl || !countEl) return;

  countEl.innerText = String(state.categories.length);
  listEl.innerHTML = "";

  if (!state.currentCategoryId && state.categories.length > 0) {
    state.currentCategoryId = state.categories[0].id;
  }

  state.categories.forEach((cat) => {
    const isSelected = cat.id === state.currentCategoryId;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `w-full px-3 py-2 rounded-lg text-xs font-bold flex justify-between items-center gap-2 transition text-left ${
      isSelected
        ? "bg-brand text-white shadow-sm"
        : "bg-white text-gray-700 hover:bg-gray-200 border border-gray-200"
    }`;
    btn.onclick = () => selectMediaCategory(cat.id);

    const nameSpan = document.createElement("span");
    nameSpan.className = "truncate";
    nameSpan.textContent = cat.name;

    const countBadge = document.createElement("span");
    countBadge.className = `text-[10px] shrink-0 px-1.5 py-0.5 rounded ${
      isSelected ? "bg-white/20 text-white" : "bg-black/10 text-gray-700"
    }`;
    countBadge.textContent = `${state.categoryCounts[cat.id] || 0}개`;

    btn.appendChild(nameSpan);
    btn.appendChild(countBadge);
    listEl.appendChild(btn);
  });
}

async function selectMediaCategory(catId) {
  if (state.isUploadingMedia) return;
  state.currentCategoryId = catId;
  state.isSelectionMode = false;
  state.selectedMediaIds.clear();
  renderMediaCategorySelector();
  await renderAdminMediaGrid();
}

// ============================================================================
// [다중 선택 UI 및 일괄 작업]
// ============================================================================
function updateSelectionBarUI() {
  const toggleBtn = document.getElementById("btn-toggle-select-mode");
  const bar = document.getElementById("media-selection-bar");
  const countEl = document.getElementById("selected-media-count");
  const selectAllBtn = document.getElementById("btn-select-all-media");
  const moveBtn = document.getElementById("btn-move-selected-media");
  const delBtn = document.getElementById("btn-delete-selected-media");

  const totalCount = state.currentAdminMediaItems.length;
  const selectedCount = state.selectedMediaIds.size;

  if (toggleBtn) {
    toggleBtn.textContent = state.isSelectionMode ? "선택 종료" : "다중 선택";
    toggleBtn.className = state.isSelectionMode
      ? "px-3 py-1.5 text-xs bg-brand text-white rounded-lg font-bold transition"
      : "px-3 py-1.5 text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg font-bold transition";
  }

  if (bar) {
    if (state.isSelectionMode) {
      bar.classList.remove("hidden");
    } else {
      bar.classList.add("hidden");
    }
  }

  if (countEl) countEl.textContent = String(selectedCount);

  if (selectAllBtn) {
    const isAllSelected = totalCount > 0 && selectedCount === totalCount;
    selectAllBtn.textContent = isAllSelected ? "전체 해제" : "전체 선택";
  }

  if (moveBtn) moveBtn.disabled = selectedCount === 0;
  if (delBtn) delBtn.disabled = selectedCount === 0;
}

export async function toggleSelectionMode(forceState = null) {
  if (state.isUploadingMedia) return;
  state.isSelectionMode = forceState !== null ? forceState : !state.isSelectionMode;
  state.selectedMediaIds.clear();
  await renderAdminMediaGrid();
}

export async function toggleSelectAllMedia() {
  if (!state.isSelectionMode) return;
  const totalCount = state.currentAdminMediaItems.length;
  if (totalCount === 0) return;

  if (state.selectedMediaIds.size === totalCount) {
    state.selectedMediaIds.clear();
  } else {
    state.currentAdminMediaItems.forEach((item) => state.selectedMediaIds.add(item.id));
  }
  await renderAdminMediaGrid();
}

export async function deleteSelectedMediaItems() {
  if (state.isUploadingMedia || state.selectedMediaIds.size === 0) return;
  const ids = Array.from(state.selectedMediaIds);
  if (!confirm(`선택한 ${ids.length}개의 미디어 파일을 현재 기기에서 삭제하시겠습니까?`)) {
    return;
  }

  updateSyncStatusUI("saving");
  try {
    await deleteMultipleMediaItemsFromDB(ids);
    await refreshCategoryCounts();
  } finally {
    updateSyncStatusUI("idle");
  }

  state.selectedMediaIds.clear();
  state.isSelectionMode = false;
  renderMediaCategorySelector();
  renderTopCategoryBar();
  await renderAdminMediaGrid();
}

export function openMoveMediaModal() {
  if (state.isUploadingMedia || state.selectedMediaIds.size === 0) return;

  const otherCategories = state.categories.filter((c) => c.id !== state.currentCategoryId);
  if (otherCategories.length === 0) {
    alert("이동할 수 있는 다른 카테고리가 없습니다.");
    return;
  }

  const select = document.getElementById("move-target-category-select");
  const countText = document.getElementById("move-media-count-text");
  const errorEl = document.getElementById("move-media-error");

  select.innerHTML = "";
  otherCategories.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = `${cat.name} (${state.categoryCounts[cat.id] || 0}개)`;
    select.appendChild(opt);
  });

  countText.textContent = `선택된 ${state.selectedMediaIds.size}개의 파일을 이동할 카테고리를 선택하세요.`;
  errorEl.classList.add("hidden");
  document.getElementById("move-media-modal").classList.remove("hidden");
}

export function closeMoveMediaModal() {
  document.getElementById("move-media-modal").classList.add("hidden");
}

export async function confirmMoveMediaItems() {
  const select = document.getElementById("move-target-category-select");
  const targetCatId = select ? select.value : null;
  if (!targetCatId || state.selectedMediaIds.size === 0) return;

  const ids = Array.from(state.selectedMediaIds);
  closeMoveMediaModal();

  updateSyncStatusUI("saving");
  try {
    await moveMediaItemsCategoryInDB(ids, targetCatId);
    await refreshCategoryCounts();
  } finally {
    updateSyncStatusUI("idle");
  }

  state.selectedMediaIds.clear();
  state.isSelectionMode = false;
  renderMediaCategorySelector();
  renderTopCategoryBar();
  await renderAdminMediaGrid();
}

// ============================================================================
// [개별 파일명 수정 모달 (확장자 보호 + 중복 검사)]
// ============================================================================
function splitFileName(fullName) {
  const name = String(fullName || "");
  const lastDot = name.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === name.length - 1) {
    return { base: name, ext: "" };
  }
  return { base: name.slice(0, lastDot), ext: name.slice(lastDot) };
}

function openRenameMediaModal(item) {
  if (state.isUploadingMedia) return;
  renamingMediaItem = item;

  const { base, ext } = splitFileName(item.name);
  const input = document.getElementById("rename-media-input");
  const extBadge = document.getElementById("rename-media-ext");
  const errorEl = document.getElementById("rename-media-error");

  input.value = base;
  if (ext) {
    extBadge.textContent = ext;
    extBadge.classList.remove("hidden");
  } else {
    extBadge.textContent = "";
    extBadge.classList.add("hidden");
  }
  errorEl.classList.add("hidden");

  document.getElementById("rename-media-modal").classList.remove("hidden");
  setTimeout(() => {
    input.focus();
    input.select();
  }, 50);
}

export function closeRenameMediaModal() {
  renamingMediaItem = null;
  document.getElementById("rename-media-modal").classList.add("hidden");
}

export async function submitRenameMedia(event) {
  event.preventDefault();
  if (!renamingMediaItem) return;

  const input = document.getElementById("rename-media-input");
  const errorEl = document.getElementById("rename-media-error");
  const newBase = input.value.trim();

  if (!newBase) {
    errorEl.textContent = "파일명을 입력해 주세요.";
    errorEl.classList.remove("hidden");
    input.focus();
    return;
  }

  const { ext } = splitFileName(renamingMediaItem.name);
  const newFullName = newBase + ext;

  if (newFullName === renamingMediaItem.name) {
    closeRenameMediaModal();
    return;
  }

  const normalizedNew = newFullName.toLowerCase();
  const isDuplicate = state.currentAdminMediaItems.some(
    (other) => other.id !== renamingMediaItem.id && (other.name || "").trim().toLowerCase() === normalizedNew
  );

  if (isDuplicate) {
    errorEl.textContent = "현재 카테고리에 동일한 파일명이 이미 존재합니다.";
    errorEl.classList.remove("hidden");
    input.focus();
    return;
  }

  const targetId = renamingMediaItem.id;
  closeRenameMediaModal();

  updateSyncStatusUI("saving");
  try {
    await renameMediaItemInDB(targetId, newFullName);
  } finally {
    updateSyncStatusUI("idle");
  }

  await renderAdminMediaGrid();
}

// ============================================================================
// [미디어 그리드 렌더링]
// ============================================================================
export async function renderAdminMediaGrid() {
  const token = ++state.adminLoadToken;
  const category = state.categories.find((c) => c.id === state.currentCategoryId);
  const titleEl = document.getElementById("media-selected-cat-title");
  const grid = document.getElementById("admin-media-grid");

  if (!category) {
    if (titleEl) titleEl.innerText = "카테고리를 선택하세요";
    state.currentAdminMediaItems = [];
    updateSelectionBarUI();
    revokeAdminObjectUrls();
    if (grid) grid.innerHTML = "";
    return;
  }

  if (titleEl) titleEl.innerText = category.name;
  const rawItems = await getMediaMetaByCategory(state.currentCategoryId);
  if (token !== state.adminLoadToken) return;

  const items = sortMediaArray(rawItems);
  state.currentAdminMediaItems = items;

  // 현재 목록에 없는 선택 ID 정리
  const validIds = new Set(items.map((i) => i.id));
  for (const id of Array.from(state.selectedMediaIds)) {
    if (!validIds.has(id)) state.selectedMediaIds.delete(id);
  }
  updateSelectionBarUI();

  revokeAdminObjectUrls();
  grid.innerHTML = "";

  if (items.length === 0) {
    const emptyMsg = document.createElement("div");
    emptyMsg.className = "col-span-full py-10 text-center text-xs text-gray-400 font-medium";
    emptyMsg.textContent = "이 카테고리에 등록된 파일이 없습니다. 위 버튼을 눌러 사진이나 동영상을 추가하세요.";
    grid.appendChild(emptyMsg);
    return;
  }

  const fragment = document.createDocumentFragment();

  items.forEach((item) => {
    const isChecked = state.selectedMediaIds.has(item.id);
    const itemCard = document.createElement("div");
    itemCard.className = `relative aspect-square rounded-lg overflow-hidden group bg-black transition ${
      state.isSelectionMode ? "cursor-pointer" : ""
    } ${
      isChecked
        ? "ring-2 ring-brand border-2 border-brand"
        : "border border-gray-200"
    }`;

    if (state.isSelectionMode) {
      itemCard.onclick = () => {
        if (state.selectedMediaIds.has(item.id)) {
          state.selectedMediaIds.delete(item.id);
        } else {
          state.selectedMediaIds.add(item.id);
        }
        renderAdminMediaGrid();
      };
    }

    const isImage = item.type && item.type.startsWith("image/");
    const thumbSrc = getThumbSrc(item, state.activeAdminObjectUrls);

    if (isImage || item.thumbBlob instanceof Blob) {
      const img = document.createElement("img");
      img.src = thumbSrc;
      img.alt = item.name || "";
      img.loading = "lazy";
      img.decoding = "async";
      img.className = `w-full h-full object-cover ${isChecked ? "opacity-80" : ""}`;
      itemCard.appendChild(img);
    } else if (item.dataUrl) {
      const legacyVideo = document.createElement("video");
      legacyVideo.src = item.dataUrl;
      legacyVideo.preload = "metadata";
      legacyVideo.muted = true;
      legacyVideo.className = "w-full h-full object-cover";
      itemCard.appendChild(legacyVideo);
    }

    if (state.isSelectionMode) {
      const checkBadge = document.createElement("div");
      checkBadge.className = `absolute top-1.5 left-1.5 w-6 h-6 rounded-full flex items-center justify-center border-2 shadow ${
        isChecked
          ? "bg-brand border-white text-white"
          : "bg-black/50 border-white/80 text-transparent"
      }`;
      checkBadge.innerHTML = SVG_ICONS.check;
      itemCard.appendChild(checkBadge);
    } else {
      if (!isImage) {
        const badge = document.createElement("span");
        badge.className = "absolute top-1 left-1.5 text-[10px] bg-black/70 text-white px-1.5 py-0.5 rounded font-bold";
        badge.textContent = "동영상";
        itemCard.appendChild(badge);
      }

      const actionWrap = document.createElement("div");
      actionWrap.className = "absolute top-1 right-1 flex items-center gap-1";

      const renameBtn = document.createElement("button");
      renameBtn.type = "button";
      renameBtn.title = "파일명 수정";
      renameBtn.className = "w-6 h-6 bg-gray-900/80 hover:bg-brand text-white rounded-full flex items-center justify-center shadow transition";
      renameBtn.innerHTML = SVG_ICONS.pen;
      renameBtn.onclick = (e) => {
        e.stopPropagation();
        openRenameMediaModal(item);
      };

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.title = "삭제";
      delBtn.className = "w-6 h-6 bg-red-600/90 hover:bg-red-600 text-white rounded-full flex items-center justify-center text-xs shadow transition";
      delBtn.innerHTML = SVG_ICONS.xmark;
      delBtn.onclick = async (e) => {
        e.stopPropagation();
        if (state.isUploadingMedia) return;
        updateSyncStatusUI("saving");
        try {
          await deleteMediaItemFromDB(item.id);
        } finally {
          updateSyncStatusUI("idle");
        }
        state.categoryCounts[state.currentCategoryId] = Math.max(
          0,
          (state.categoryCounts[state.currentCategoryId] || 1) - 1
        );
        renderMediaCategorySelector();
        renderTopCategoryBar();
        await renderAdminMediaGrid();
      };

      actionWrap.appendChild(renameBtn);
      actionWrap.appendChild(delBtn);
      itemCard.appendChild(actionWrap);
    }

    const nameBar = document.createElement("div");
    nameBar.className = "absolute bottom-0 inset-x-0 bg-black/75 px-1.5 py-1";
    const nameText = document.createElement("p");
    nameText.className = "text-[10px] text-white truncate";
    nameText.textContent = item.name || "";
    nameBar.appendChild(nameText);
    itemCard.appendChild(nameBar);

    fragment.appendChild(itemCard);
  });

  grid.appendChild(fragment);
}

export async function changeSortOrder(order) {
  state.currentSortOrder = order;
  const adminSelect = document.getElementById("admin-sort-select");
  if (adminSelect) adminSelect.value = order;

  if (state.currentCategoryId) {
    if (!document.getElementById("view-gallery").classList.contains("hidden")) {
      await openCategory(state.currentCategoryId);
    }
    if (!document.getElementById("admin-modal").classList.contains("hidden") && state.activeManageTab === "media") {
      await renderAdminMediaGrid();
    }
  }
}

// ============================================================================
// [중복 파일명 감지 모달 및 파일 업로드]
// ============================================================================
function askDuplicateStrategy(duplicateNames) {
  return new Promise((resolve) => {
    duplicateModalResolver = resolve;

    const modal = document.getElementById("duplicate-modal");
    const summaryEl = document.getElementById("duplicate-summary");
    const listEl = document.getElementById("duplicate-file-list");

    summaryEl.textContent = `선택한 파일 중 ${duplicateNames.length}개가 현재 카테고리에 이미 등록되어 있습니다. 처리 방법을 선택하세요.`;
    listEl.innerHTML = "";

    const previewLimit = 8;
    duplicateNames.slice(0, previewLimit).forEach((name) => {
      const li = document.createElement("li");
      li.className = "truncate font-medium";
      li.textContent = "• " + name;
      listEl.appendChild(li);
    });

    if (duplicateNames.length > previewLimit) {
      const moreLi = document.createElement("li");
      moreLi.className = "text-gray-400 font-semibold pt-0.5";
      moreLi.textContent = `외 ${duplicateNames.length - previewLimit}개 파일`;
      listEl.appendChild(moreLi);
    }

    modal.classList.remove("hidden");
  });
}

export function resolveDuplicateModal(choice) {
  const modal = document.getElementById("duplicate-modal");
  if (modal) modal.classList.add("hidden");
  if (duplicateModalResolver) {
    const fn = duplicateModalResolver;
    duplicateModalResolver = null;
    fn(choice);
  }
}

function setUploadProgressUI(visible, text = "", current = 0, total = 0) {
  const box = document.getElementById("upload-progress-box");
  const textEl = document.getElementById("upload-progress-text");
  const countEl = document.getElementById("upload-progress-count");
  if (!box || !textEl || !countEl) return;

  if (visible) {
    box.classList.remove("hidden");
    textEl.textContent = text;
    countEl.textContent = `${current} / ${total}`;
  } else {
    box.classList.add("hidden");
  }
}

export async function handleFileUpload(event) {
  const fileList = event.target.files;
  if (!fileList || fileList.length === 0 || !state.currentCategoryId || state.isUploadingMedia) return;

  const validFiles = Array.from(fileList).filter(
    (f) => f.type && (f.type.startsWith("image/") || f.type.startsWith("video/"))
  );

  if (validFiles.length === 0) {
    event.target.value = "";
    return;
  }

  validFiles.sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true, sensitivity: "base" }));

  const targetCatId = state.currentCategoryId;
  const existingItems = await getMediaMetaByCategory(targetCatId);
  const existingByName = new Map();
  existingItems.forEach((item) => {
    const key = (item.name || "").trim().toLowerCase();
    if (key && !existingByName.has(key)) {
      existingByName.set(key, item);
    }
  });

  // 중복 파일명 사전 탐색 (기존 등록 파일 및 배치 내 중복 포함)
  const duplicateNames = [];
  const seenDuplicates = new Set();
  const seenInBatch = new Set();

  validFiles.forEach((file) => {
    const key = file.name.trim().toLowerCase();
    if ((existingByName.has(key) || seenInBatch.has(key)) && !seenDuplicates.has(key)) {
      seenDuplicates.add(key);
      duplicateNames.push(file.name);
    }
    seenInBatch.add(key);
  });

  let duplicateStrategy = "overwrite";
  if (duplicateNames.length > 0) {
    duplicateStrategy = await askDuplicateStrategy(duplicateNames);
    if (duplicateStrategy === "cancel") {
      event.target.value = "";
      return;
    }
  }

  state.isUploadingMedia = true;
  updateSyncStatusUI("saving");
  const baseTime = Date.now();
  let failedCount = 0;
  let skippedCount = 0;
  let overwrittenCount = 0;

  try {
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      const key = file.name.trim().toLowerCase();
      const existing = existingByName.get(key);

      if (existing && duplicateStrategy === "skip") {
        skippedCount++;
        continue;
      }

      setUploadProgressUI(true, `저장 및 썸네일 생성 중: ${file.name}`, i + 1, validFiles.length);

      try {
        const thumbBlob = await generateThumbnailBlob(file);
        const buffer = await file.arrayBuffer();
        const originalBlob = new Blob([buffer], { type: file.type || "application/octet-stream" });

        // 덮어쓰기 시 기존 ID를 재사용하여 media / media_files 고아 데이터 방지
        const mediaId = existing
          ? existing.id
          : "media_" + baseTime + "_" + i + "_" + Math.random().toString(36).slice(2, 7);

        const metaObj = {
          id: mediaId,
          categoryId: targetCatId,
          name: file.name,
          type: file.type,
          size: originalBlob.size,
          thumbBlob,
          createdAt: existing ? existing.createdAt || baseTime + i : baseTime + i
        };

        await saveMediaRecordV2(metaObj, originalBlob);
        existingByName.set(key, metaObj);

        if (existing) {
          overwrittenCount++;
        } else {
          state.categoryCounts[targetCatId] = (state.categoryCounts[targetCatId] || 0) + 1;
        }
      } catch (fileErr) {
        failedCount++;
        console.error("파일 저장 실패:", file.name, fileErr);
      }
    }
  } finally {
    state.isUploadingMedia = false;
    setUploadProgressUI(false);
    updateSyncStatusUI("idle");
    event.target.value = "";
  }

  const summaryMessages = [];
  if (overwrittenCount > 0) summaryMessages.push(`덮어쓰기 ${overwrittenCount}건`);
  if (skippedCount > 0) summaryMessages.push(`건너뛰기 ${skippedCount}건`);
  if (failedCount > 0) summaryMessages.push(`실패 ${failedCount}건 (기기 저장 공간 확인 필요)`);

  if (summaryMessages.length > 0) {
    alert(`업로드 처리 결과: ${summaryMessages.join(", ")}`);
  }

  renderMediaCategorySelector();
  renderTopCategoryBar();
  await renderAdminMediaGrid();
}

// ============================================================================
// [탭 2: 카테고리 / 관리자 설정]
// ============================================================================
function renderSettingsCategoryList() {
  const listEl = document.getElementById("settings-category-list");
  const countEl = document.getElementById("settings-cat-count");
  if (!listEl || !countEl) return;

  countEl.innerText = String(state.categories.length);
  listEl.innerHTML = "";

  state.categories.forEach((cat, idx) => {
    const isFirst = idx === 0;
    const isLast = idx === state.categories.length - 1;

    const row = document.createElement("div");
    row.className = "px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-200 flex flex-wrap justify-between items-center gap-2";

    const leftPart = document.createElement("div");
    leftPart.className = "flex items-center gap-2 min-w-0 flex-1";

    const orderBadge = document.createElement("span");
    orderBadge.className = "w-6 h-6 rounded-full bg-brandLight text-brand text-xs font-extrabold flex items-center justify-center shrink-0";
    orderBadge.textContent = String(idx + 1);

    const nameSpan = document.createElement("span");
    nameSpan.className = "text-sm font-bold text-gray-800 truncate";
    nameSpan.textContent = cat.name;

    const countBadge = document.createElement("span");
    countBadge.className = "text-[11px] px-2 py-0.5 rounded-full bg-gray-200 text-gray-700 font-bold shrink-0";
    countBadge.textContent = `${state.categoryCounts[cat.id] || 0}개`;

    leftPart.appendChild(orderBadge);
    leftPart.appendChild(nameSpan);
    leftPart.appendChild(countBadge);

    const controls = document.createElement("div");
    controls.className = "flex items-center gap-1.5 shrink-0";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.title = "위로 이동";
    upBtn.disabled = isFirst;
    upBtn.className = `w-7 h-7 rounded-lg border border-gray-200 bg-white flex items-center justify-center transition ${
      isFirst ? "opacity-30 cursor-not-allowed" : "hover:bg-gray-200 text-gray-700"
    }`;
    upBtn.innerHTML = SVG_ICONS.chevronUp;
    upBtn.onclick = () => moveCategoryOrder(idx, -1);

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.title = "아래로 이동";
    downBtn.disabled = isLast;
    downBtn.className = `w-7 h-7 rounded-lg border border-gray-200 bg-white flex items-center justify-center transition ${
      isLast ? "opacity-30 cursor-not-allowed" : "hover:bg-gray-200 text-gray-700"
    }`;
    downBtn.innerHTML = SVG_ICONS.chevronDown;
    downBtn.onclick = () => moveCategoryOrder(idx, 1);

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "px-2.5 py-1.5 text-xs bg-white hover:bg-gray-200 text-gray-700 border border-gray-200 rounded-lg font-semibold transition";
    renameBtn.textContent = "이름 변경";
    renameBtn.onclick = () => renameCategoryById(cat.id);

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "px-2.5 py-1.5 text-xs bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 rounded-lg font-semibold transition";
    deleteBtn.textContent = "삭제";
    deleteBtn.onclick = () => deleteCategoryById(cat.id);

    controls.appendChild(upBtn);
    controls.appendChild(downBtn);
    controls.appendChild(renameBtn);
    controls.appendChild(deleteBtn);

    row.appendChild(leftPart);
    row.appendChild(controls);
    listEl.appendChild(row);
  });
}

async function moveCategoryOrder(index, direction) {
  if (!state.isAdminUnlocked) return;
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= state.categories.length) return;

  const temp = state.categories[index];
  state.categories[index] = state.categories[targetIndex];
  state.categories[targetIndex] = temp;

  state.categories.forEach((cat, idx) => {
    cat.order = idx;
  });

  await persistCategories();
  renderSettingsCategoryList();
  renderTopCategoryBar();
}

export async function addNewCategoryPrompt() {
  if (!state.isAdminUnlocked) return;
  const name = prompt("새 카테고리 이름을 입력하세요:");
  if (name && name.trim()) {
    const newCat = {
      id: "cat_" + Date.now(),
      name: name.trim(),
      order: state.categories.length
    };
    state.categories.push(newCat);
    state.categoryCounts[newCat.id] = 0;
    await persistCategories();
    renderSettingsCategoryList();
    renderTopCategoryBar();
  }
}

async function renameCategoryById(catId) {
  if (!state.isAdminUnlocked) return;
  const category = state.categories.find((c) => c.id === catId);
  if (!category) return;
  const newName = prompt("카테고리 이름 수정:", category.name);
  if (newName && newName.trim()) {
    category.name = newName.trim();
    await persistCategories();
    renderSettingsCategoryList();
    renderTopCategoryBar();
  }
}

async function deleteCategoryById(catId) {
  if (!state.isAdminUnlocked || state.isUploadingMedia) return;
  const category = state.categories.find((c) => c.id === catId);
  if (!category) return;

  if (
    confirm(
      `'${category.name}' 카테고리가 모든 기기에서 삭제되며, 현재 기기의 해당 미디어 파일도 함께 삭제됩니다. 계속하시겠습니까?`
    )
  ) {
    updateSyncStatusUI("saving");
    try {
      await deleteAllMediaByCategoryFromDB(catId);
    } finally {
      updateSyncStatusUI("idle");
    }
    delete state.categoryCounts[catId];
    state.categories = state.categories.filter((c) => c.id !== catId);
    state.categories.forEach((cat, idx) => {
      cat.order = idx;
    });
    if (state.currentCategoryId === catId) {
      state.currentCategoryId = state.categories.length > 0 ? state.categories[0].id : null;
    }
    await persistCategories();
    renderSettingsCategoryList();
    renderTopCategoryBar();
  }
}