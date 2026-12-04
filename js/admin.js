import { SVG_ICONS } from "./icons.js";
import { state, revokeAdminObjectUrls, getThumbSrc, sortMediaArray } from "./state.js";
import {
  getMediaMetaByCategory,
  saveMediaRecordV2,
  deleteMediaItemFromDB,
  deleteAllMediaByCategoryFromDB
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

export function requestAdminAccess() {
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

export function verifyAdminPassword(event) {
  event.preventDefault();
  const input = document.getElementById("admin-pw-input");
  const errorMsg = document.getElementById("admin-pw-error");
  if (input.value === getAdminPassword()) {
    closePasswordModal();
    toggleAdminModal(true);
  } else {
    errorMsg.classList.remove("hidden");
    input.value = "";
    input.focus();
  }
}

export async function changeAdminPasswordPrompt() {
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

export async function toggleAdminModal(show) {
  if (!show && state.isUploadingMedia) {
    alert("파일 저장 및 썸네일 생성이 진행 중입니다. 완료 후 닫아주세요.");
    return;
  }

  const modal = document.getElementById("admin-modal");
  if (show) {
    modal.classList.remove("hidden");
    await renderAdminCategories();
  } else {
    state.adminLoadToken++;
    revokeAdminObjectUrls();
    modal.classList.add("hidden");
    if (state.currentCategoryId) {
      await openCategory(state.currentCategoryId);
    } else {
      renderCategoryGrid();
    }
  }
}

export async function renderAdminCategories() {
  const catList = document.getElementById("admin-category-list");
  document.getElementById("cat-count").innerText = state.categories.length;
  catList.innerHTML = "";

  if (!state.currentCategoryId && state.categories.length > 0) {
    state.currentCategoryId = state.categories[0].id;
  }

  state.categories.forEach((cat, idx) => {
    const isSelected = cat.id === state.currentCategoryId;
    const isFirst = idx === 0;
    const isLast = idx === state.categories.length - 1;

    const row = document.createElement("div");
    row.className = `w-full px-3 py-2 rounded-lg text-xs font-bold flex justify-between items-center gap-1 transition cursor-pointer ${
      isSelected
        ? "bg-brand text-white shadow-sm"
        : "bg-white text-gray-700 hover:bg-gray-200 border border-gray-200"
    }`;
    row.onclick = () => selectAdminCategory(cat.id);

    const leftPart = document.createElement("div");
    leftPart.className = "flex items-center gap-1.5 min-w-0 flex-1";

    const nameSpan = document.createElement("span");
    nameSpan.className = "truncate";
    nameSpan.textContent = cat.name;

    const countBadge = document.createElement("span");
    countBadge.className = `text-[10px] shrink-0 opacity-80 ${
      isSelected ? "bg-white/20 text-white" : "bg-black/10 text-gray-700"
    } px-1.5 py-0.5 rounded`;
    countBadge.textContent = `${state.categoryCounts[cat.id] || 0}개`;

    leftPart.appendChild(nameSpan);
    leftPart.appendChild(countBadge);

    const orderControls = document.createElement("div");
    orderControls.className = "flex items-center gap-1 shrink-0";

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.title = "위로 이동";
    upBtn.disabled = isFirst;
    upBtn.className = `w-6 h-6 rounded flex items-center justify-center transition ${
      isFirst
        ? "opacity-30 cursor-not-allowed"
        : isSelected
          ? "hover:bg-white/20 text-white"
          : "hover:bg-gray-300 text-gray-600"
    }`;
    upBtn.innerHTML = SVG_ICONS.chevronUp;
    upBtn.onclick = (e) => moveCategoryOrder(idx, -1, e);

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.title = "아래로 이동";
    downBtn.disabled = isLast;
    downBtn.className = `w-6 h-6 rounded flex items-center justify-center transition ${
      isLast
        ? "opacity-30 cursor-not-allowed"
        : isSelected
          ? "hover:bg-white/20 text-white"
          : "hover:bg-gray-300 text-gray-600"
    }`;
    downBtn.innerHTML = SVG_ICONS.chevronDown;
    downBtn.onclick = (e) => moveCategoryOrder(idx, 1, e);

    orderControls.appendChild(upBtn);
    orderControls.appendChild(downBtn);

    row.appendChild(leftPart);
    row.appendChild(orderControls);
    catList.appendChild(row);
  });

  await renderAdminMediaGrid();
}

async function moveCategoryOrder(index, direction, event) {
  event.stopPropagation();
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= state.categories.length) return;

  const temp = state.categories[index];
  state.categories[index] = state.categories[targetIndex];
  state.categories[targetIndex] = temp;

  state.categories.forEach((cat, idx) => {
    cat.order = idx;
  });

  await persistCategories();
  await renderAdminCategories();
  renderTopCategoryBar();
}

async function selectAdminCategory(catId) {
  if (state.isUploadingMedia) return;
  state.currentCategoryId = catId;
  await renderAdminCategories();
}

export async function renderAdminMediaGrid() {
  const token = ++state.adminLoadToken;
  const category = state.categories.find((c) => c.id === state.currentCategoryId);
  const titleEl = document.getElementById("admin-selected-cat-title");
  const grid = document.getElementById("admin-media-grid");

  if (!category) {
    titleEl.innerText = "카테고리를 선택하세요";
    revokeAdminObjectUrls();
    grid.innerHTML = "";
    return;
  }

  titleEl.innerText = category.name;
  const rawItems = await getMediaMetaByCategory(state.currentCategoryId);
  if (token !== state.adminLoadToken) return;

  const items = sortMediaArray(rawItems);
  revokeAdminObjectUrls();
  grid.innerHTML = "";

  const fragment = document.createDocumentFragment();

  items.forEach((item) => {
    const itemCard = document.createElement("div");
    itemCard.className = "relative aspect-square border border-gray-200 rounded-lg overflow-hidden group bg-black";

    const isImage = item.type && item.type.startsWith("image/");
    const thumbSrc = getThumbSrc(item, state.activeAdminObjectUrls);

    if (isImage || item.thumbBlob instanceof Blob) {
      const img = document.createElement("img");
      img.src = thumbSrc;
      img.alt = item.name || "";
      img.loading = "lazy";
      img.decoding = "async";
      img.className = "w-full h-full object-cover";
      itemCard.appendChild(img);
    } else if (item.dataUrl) {
      const legacyVideo = document.createElement("video");
      legacyVideo.src = item.dataUrl;
      legacyVideo.preload = "metadata";
      legacyVideo.muted = true;
      legacyVideo.className = "w-full h-full object-cover";
      itemCard.appendChild(legacyVideo);
    }

    if (!isImage) {
      const badge = document.createElement("span");
      badge.className = "absolute top-1 left-2 text-[10px] bg-black/70 text-white px-1.5 py-0.5 rounded font-bold";
      badge.textContent = "동영상";
      itemCard.appendChild(badge);
    }

    const nameBar = document.createElement("div");
    nameBar.className = "absolute bottom-0 inset-x-0 bg-black/70 px-1.5 py-1";
    const nameText = document.createElement("p");
    nameText.className = "text-[10px] text-white truncate";
    nameText.textContent = item.name || "";
    nameBar.appendChild(nameText);
    itemCard.appendChild(nameBar);

    const delBtn = document.createElement("button");
    delBtn.className = "absolute top-1 right-1 w-6 h-6 bg-red-600 text-white rounded-full flex items-center justify-center text-xs opacity-90 hover:opacity-100 shadow";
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
      await renderAdminCategories();
      renderTopCategoryBar();
    };

    itemCard.appendChild(delBtn);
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
    if (!document.getElementById("admin-modal").classList.contains("hidden")) {
      await renderAdminMediaGrid();
    }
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

  state.isUploadingMedia = true;
  updateSyncStatusUI("saving");
  const targetCatId = state.currentCategoryId;
  const baseTime = Date.now();
  let failedCount = 0;

  try {
    for (let i = 0; i < validFiles.length; i++) {
      const file = validFiles[i];
      setUploadProgressUI(true, `저장 및 썸네일 생성 중: ${file.name}`, i + 1, validFiles.length);

      try {
        const thumbBlob = await generateThumbnailBlob(file);
        const buffer = await file.arrayBuffer();
        const originalBlob = new Blob([buffer], { type: file.type || "application/octet-stream" });

        const mediaId = "media_" + baseTime + "_" + i + "_" + Math.random().toString(36).slice(2, 7);
        const metaObj = {
          id: mediaId,
          categoryId: targetCatId,
          name: file.name,
          type: file.type,
          size: originalBlob.size,
          thumbBlob,
          createdAt: baseTime + i
        };

        await saveMediaRecordV2(metaObj, originalBlob);
        state.categoryCounts[targetCatId] = (state.categoryCounts[targetCatId] || 0) + 1;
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

  if (failedCount > 0) {
    alert(`총 ${validFiles.length}개 중 ${failedCount}개 파일 저장에 실패했습니다. 기기 저장 공간 여유를 확인해 주세요.`);
  }

  await renderAdminCategories();
  renderTopCategoryBar();
}

export async function addNewCategoryPrompt() {
  const name = prompt("새 카테고리 이름을 입력하세요:");
  if (name && name.trim()) {
    const newCat = {
      id: "cat_" + Date.now(),
      name: name.trim(),
      order: state.categories.length
    };
    state.categories.push(newCat);
    state.categoryCounts[newCat.id] = 0;
    state.currentCategoryId = newCat.id;
    await persistCategories();
    await renderAdminCategories();
    renderTopCategoryBar();
  }
}

export async function renameSelectedCategory() {
  const category = state.categories.find((c) => c.id === state.currentCategoryId);
  if (!category) return;
  const newName = prompt("카테고리 이름 수정:", category.name);
  if (newName && newName.trim()) {
    category.name = newName.trim();
    await persistCategories();
    await renderAdminCategories();
    renderTopCategoryBar();
  }
}

export async function deleteSelectedCategory() {
  if (!state.currentCategoryId || state.isUploadingMedia) return;
  if (confirm("이 카테고리가 모든 기기에서 삭제되며, 현재 기기의 해당 미디어 파일도 함께 삭제됩니다. 계속하시겠습니까?")) {
    const targetId = state.currentCategoryId;
    updateSyncStatusUI("saving");
    try {
      await deleteAllMediaByCategoryFromDB(targetId);
    } finally {
      updateSyncStatusUI("idle");
    }
    delete state.categoryCounts[targetId];
    state.categories = state.categories.filter((c) => c.id !== targetId);
    state.categories.forEach((cat, idx) => {
      cat.order = idx;
    });
    state.currentCategoryId = state.categories.length > 0 ? state.categories[0].id : null;
    await persistCategories();
    await renderAdminCategories();
    renderTopCategoryBar();
  }
}

export function openCategoryAdminFromGallery() {
  requestAdminAccess();
}