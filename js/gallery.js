import { SVG_ICONS } from "./icons.js";
import { state, revokeGalleryObjectUrls, getThumbSrc, sortMediaArray } from "./state.js";
import { getMediaMetaByCategory } from "./db.js";
import { openViewer } from "./viewer.js";

export function renderTopCategoryBar() {
  const topBar = document.getElementById("top-category-bar");
  topBar.innerHTML = "";

  let selectedBtn = null;

  state.categories.forEach((cat) => {
    const isSelected = state.currentCategoryId === cat.id;
    const btn = document.createElement("button");
    btn.className = `whitespace-nowrap px-3.5 py-2 rounded-xl text-[13px] sm:text-[14.5px] font-extrabold transition flex items-center gap-1.5 shrink-0 xl:first:ml-auto xl:last:mr-auto ${
      isSelected
        ? "bg-brand text-white shadow-sm scale-[1.01]"
        : "bg-gray-100 hover:bg-gray-200 text-gray-700 border border-gray-200/80"
    }`;
    btn.onclick = () => openCategory(cat.id);

    const count = state.categoryCounts[cat.id] || 0;
    const nameSpan = document.createElement("span");
    nameSpan.textContent = cat.name;

    const countSpan = document.createElement("span");
    countSpan.className = `text-[11px] px-1.5 py-0.5 rounded-full font-bold leading-none ${
      isSelected ? "bg-white/25 text-white" : "bg-gray-200 text-gray-700"
    }`;
    countSpan.textContent = String(count);

    btn.appendChild(nameSpan);
    btn.appendChild(countSpan);
    topBar.appendChild(btn);

    if (isSelected) {
      selectedBtn = btn;
    }
  });

  if (selectedBtn) {
    selectedBtn.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest"
    });
  }
}

export function renderCategoryGrid() {
  revokeGalleryObjectUrls();
  state.currentGalleryItems = [];
  renderTopCategoryBar();

  const grid = document.getElementById("category-grid");
  grid.innerHTML = "";

  state.categories.forEach((cat) => {
    const count = state.categoryCounts[cat.id] || 0;
    const card = document.createElement("div");
    card.className = "group relative bg-white border-[3px] border-brand rounded-2xl aspect-square flex flex-col items-center justify-center p-4 cursor-pointer hover:bg-brandLight/50 hover:shadow-xl transition-all duration-200 active:scale-95";
    card.onclick = () => openCategory(cat.id);

    const titleSpan = document.createElement("span");
    titleSpan.className = "text-xl sm:text-2xl font-black text-brand text-center group-hover:scale-105 transition-transform duration-200 leading-tight";
    titleSpan.textContent = cat.name;
    card.appendChild(titleSpan);

    if (count > 0) {
      const badge = document.createElement("span");
      badge.className = "absolute bottom-3 right-3 text-[11px] font-bold bg-brand text-white px-2 py-0.5 rounded-full";
      badge.textContent = String(count);
      card.appendChild(badge);
    }

    grid.appendChild(card);
  });

  document.getElementById("view-categories").classList.remove("hidden");
  document.getElementById("view-gallery").classList.add("hidden");
  document.getElementById("btn-home").classList.add("hidden");
  document.getElementById("header-title").innerHTML = "<span>고객 상담 카탈로그</span>";
}

export async function openCategory(catId) {
  const token = ++state.galleryLoadToken;
  state.currentCategoryId = catId;
  renderTopCategoryBar();

  const category = state.categories.find((c) => c.id === catId);
  if (!category) return;

  document.getElementById("header-title").textContent = category.name;
  document.getElementById("view-categories").classList.add("hidden");
  document.getElementById("view-gallery").classList.remove("hidden");
  document.getElementById("btn-home").classList.remove("hidden");

  const mainEl = document.querySelector("main");
  if (mainEl) mainEl.scrollTop = 0;

  const rawItems = await getMediaMetaByCategory(catId);
  if (token !== state.galleryLoadToken) return;

  const items = sortMediaArray(rawItems);
  state.currentGalleryItems = items;
  state.categoryCounts[catId] = items.length;
  renderTopCategoryBar();

  const galleryGrid = document.getElementById("gallery-grid");
  const emptyState = document.getElementById("gallery-empty");

  revokeGalleryObjectUrls();
  galleryGrid.innerHTML = "";

  if (items.length === 0) {
    galleryGrid.classList.add("hidden");
    emptyState.classList.remove("hidden");
    emptyState.classList.add("flex");
    return;
  }

  galleryGrid.classList.remove("hidden");
  emptyState.classList.add("hidden");
  emptyState.classList.remove("flex");

  const fragment = document.createDocumentFragment();

  items.forEach((item, idx) => {
    const card = document.createElement("div");
    card.className = "bg-black border border-gray-200 rounded-xl overflow-hidden shadow-sm hover:shadow-md cursor-pointer aspect-square relative group";
    card.onclick = () => openViewer(idx);

    const isImage = item.type && item.type.startsWith("image/");
    const thumbSrc = getThumbSrc(item, state.activeGalleryObjectUrls);

    if (isImage) {
      const img = document.createElement("img");
      img.src = thumbSrc;
      img.alt = item.name || "";
      img.loading = "lazy";
      img.decoding = "async";
      img.className = "w-full h-full object-cover group-hover:scale-105 transition duration-300";
      card.appendChild(img);

      const hoverOverlay = document.createElement("div");
      hoverOverlay.className = "absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white";
      hoverOverlay.innerHTML = SVG_ICONS.zoomIn;
      card.appendChild(hoverOverlay);
    } else {
      if (item.thumbBlob instanceof Blob) {
        const thumbImg = document.createElement("img");
        thumbImg.src = thumbSrc;
        thumbImg.alt = item.name || "";
        thumbImg.loading = "lazy";
        thumbImg.decoding = "async";
        thumbImg.className = "w-full h-full object-cover group-hover:scale-105 transition duration-300";
        card.appendChild(thumbImg);
      } else if (item.dataUrl) {
        const legacyVideo = document.createElement("video");
        legacyVideo.src = item.dataUrl;
        legacyVideo.preload = "metadata";
        legacyVideo.muted = true;
        legacyVideo.className = "w-full h-full object-cover";
        card.appendChild(legacyVideo);
      }

      const playOverlay = document.createElement("div");
      playOverlay.className = "absolute inset-0 bg-black/40 flex items-center justify-center text-white";
      playOverlay.innerHTML = SVG_ICONS.circlePlay;
      card.appendChild(playOverlay);

      const badge = document.createElement("span");
      badge.className = "absolute top-2 left-2 text-[10px] bg-black/70 text-white px-2 py-0.5 rounded-full font-bold";
      badge.textContent = "동영상";
      card.appendChild(badge);
    }

    const captionWrap = document.createElement("div");
    captionWrap.className = "absolute bottom-0 inset-x-0 bg-gradient-to-t from-black/70 to-transparent p-2";
    const caption = document.createElement("p");
    caption.className = "text-[11px] text-white font-medium truncate";
    caption.textContent = item.name || "";
    captionWrap.appendChild(caption);
    card.appendChild(captionWrap);

    fragment.appendChild(card);
  });

  galleryGrid.appendChild(fragment);
}

export function goHome() {
  state.galleryLoadToken++;
  state.currentCategoryId = null;
  renderCategoryGrid();
}