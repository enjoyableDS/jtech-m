import { SVG_ICONS } from "./icons.js";
import { state, revokeViewerObjectUrl, revokeViewerPreviewUrl } from "./state.js";
import { getOriginalBlobById } from "./db.js";

const MAX_ZOOM_SCALE = 4;
const DOUBLE_TAP_ZOOM_SCALE = 2.5;

let zoomScale = 1;
let panX = 0;
let panY = 0;
let startPanX = 0;
let startPanY = 0;
let initialPinchDistance = null;
let initialZoomScale = 1;
let pinchOriginX = 0;
let pinchOriginY = 0;
let gestureMode = null;
let touchStartX = 0;
let touchStartY = 0;
let touchCurrentX = 0;
let touchCurrentY = 0;
let lastTapTime = 0;
let lastTapX = 0;
let lastTapY = 0;
let lastTouchEndTime = 0;
let isMousePanning = false;

function getActiveMediaElement() {
  const imgEl = document.getElementById("viewer-image");
  const videoEl = document.getElementById("viewer-video");
  return !imgEl.classList.contains("hidden") ? imgEl : videoEl;
}

function isPointOnVideoControls(clientY) {
  const videoEl = document.getElementById("viewer-video");
  if (!videoEl || videoEl.classList.contains("hidden")) return false;
  const rect = videoEl.getBoundingClientRect();
  return clientY > rect.bottom - 80;
}

function getViewerContainerCenter() {
  const container = document.getElementById("viewer-container");
  if (!container) return null;
  const rect = container.getBoundingClientRect();
  return {
    rect,
    cx: rect.left + rect.width / 2,
    cy: rect.top + rect.height / 2
  };
}

function getDisplayedMediaSize() {
  const container = document.getElementById("viewer-container");
  const activeEl = getActiveMediaElement();
  if (!container) return { width: 0, height: 0, containerW: 0, containerH: 0 };

  const containerW = container.clientWidth;
  const containerH = container.clientHeight;
  if (!activeEl || !containerW || !containerH) {
    return { width: containerW, height: containerH, containerW, containerH };
  }

  if (!state.isFitContain) {
    return { width: containerW, height: containerH, containerW, containerH };
  }

  const natW = activeEl.tagName === "VIDEO" ? activeEl.videoWidth : activeEl.naturalWidth;
  const natH = activeEl.tagName === "VIDEO" ? activeEl.videoHeight : activeEl.naturalHeight;
  if (!natW || !natH) {
    return { width: containerW, height: containerH, containerW, containerH };
  }

  const containerRatio = containerW / containerH;
  const mediaRatio = natW / natH;

  if (mediaRatio > containerRatio) {
    return {
      width: containerW,
      height: containerW / mediaRatio,
      containerW,
      containerH
    };
  }
  return {
    width: containerH * mediaRatio,
    height: containerH,
    containerW,
    containerH
  };
}

function setViewerOverlayOpacity(opacity) {
  const header = document.getElementById("viewer-header");
  const footer = document.getElementById("viewer-footer");
  [header, footer].forEach((el) => {
    if (el) el.style.opacity = String(opacity);
  });
}

function setViewerLoading(visible) {
  const loader = document.getElementById("viewer-loading");
  if (!loader) return;
  if (visible) {
    loader.classList.remove("hidden");
  } else {
    loader.classList.add("hidden");
  }
}

function showViewerPreview(item) {
  const previewEl = document.getElementById("viewer-preview-image");
  if (!previewEl) return;

  revokeViewerPreviewUrl();
  if (item && item.thumbBlob instanceof Blob) {
    state.activeViewerPreviewUrl = URL.createObjectURL(item.thumbBlob);
    previewEl.src = state.activeViewerPreviewUrl;
    previewEl.className = `absolute inset-0 w-full h-full ${
      state.isFitContain ? "media-fit-contain" : "media-fit-cover"
    } pointer-events-none z-10`;
  } else {
    previewEl.classList.add("hidden");
    previewEl.removeAttribute("src");
  }
}

function hideViewerPreview() {
  const previewEl = document.getElementById("viewer-preview-image");
  if (previewEl) {
    previewEl.classList.add("hidden");
    previewEl.removeAttribute("src");
  }
  revokeViewerPreviewUrl();
}

function loadImageWithDecode(imgEl, src) {
  return new Promise((resolve) => {
    const finish = () => {
      imgEl.onload = null;
      imgEl.onerror = null;
      resolve();
    };
    imgEl.onload = () => {
      if (typeof imgEl.decode === "function") {
        imgEl.decode().catch(() => {}).finally(finish);
      } else {
        finish();
      }
    };
    imgEl.onerror = finish;
    imgEl.src = src;
  });
}

function updateZoomUI() {
  const resetBtn = document.getElementById("zoom-reset-btn");
  const container = document.getElementById("viewer-container");

  if (resetBtn) {
    if (zoomScale > 1.02) {
      resetBtn.classList.remove("hidden");
      resetBtn.classList.add("flex");
      resetBtn.innerText = Math.round(zoomScale * 100) + "%";
    } else {
      resetBtn.classList.add("hidden");
      resetBtn.classList.remove("flex");
    }
  }

  if (container) {
    if (zoomScale > 1.02) {
      container.style.cursor = isMousePanning ? "grabbing" : "grab";
    } else {
      container.style.cursor = "";
    }
  }
}

function applyMediaTransform(withTransition = false) {
  const activeEl = getActiveMediaElement();
  if (!activeEl) return;
  activeEl.style.transition = withTransition ? "transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)" : "none";
  activeEl.style.transform = `translate3d(${panX}px, ${panY}px, 0) scale(${zoomScale})`;
  updateZoomUI();
}

function clampPanBounds() {
  if (zoomScale <= 1) {
    panX = 0;
    panY = 0;
    return;
  }
  const { width, height, containerW, containerH } = getDisplayedMediaSize();
  const maxPanX = Math.max(0, (width * zoomScale - containerW) / 2);
  const maxPanY = Math.max(0, (height * zoomScale - containerH) / 2);
  panX = Math.max(-maxPanX, Math.min(maxPanX, panX));
  panY = Math.max(-maxPanY, Math.min(maxPanY, panY));
}

function zoomAtPoint(targetScale, clientX, clientY, withTransition = false) {
  const centerInfo = getViewerContainerCenter();
  if (!centerInfo) return;

  const nextScale = Math.min(Math.max(1, targetScale), MAX_ZOOM_SCALE);
  if (nextScale <= 1.01) {
    resetMediaZoom(withTransition);
    return;
  }

  const relX = clientX - centerInfo.cx;
  const relY = clientY - centerInfo.cy;
  const originX = (relX - panX) / zoomScale;
  const originY = (relY - panY) / zoomScale;

  zoomScale = nextScale;
  panX = relX - originX * zoomScale;
  panY = relY - originY * zoomScale;

  clampPanBounds();
  applyMediaTransform(withTransition);
}

export function resetMediaZoom(withTransition = false) {
  zoomScale = 1;
  panX = 0;
  panY = 0;
  initialPinchDistance = null;
  pinchOriginX = 0;
  pinchOriginY = 0;
  gestureMode = null;
  isMousePanning = false;

  const modal = document.getElementById("viewer-modal");
  const imgEl = document.getElementById("viewer-image");
  const videoEl = document.getElementById("viewer-video");

  if (modal) modal.style.backgroundColor = "rgba(0, 0, 0, 1)";
  setViewerOverlayOpacity(1);

  [imgEl, videoEl].forEach((el) => {
    if (el) {
      el.style.transition = withTransition ? "transform 0.25s ease-out" : "none";
      el.style.transform = "translate3d(0px, 0px, 0) scale(1)";
    }
  });
  updateZoomUI();
}

function getTouchDistance(t1, t2) {
  return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
}

function applyViewerFitClass() {
  const imgEl = document.getElementById("viewer-image");
  const videoEl = document.getElementById("viewer-video");
  const previewEl = document.getElementById("viewer-preview-image");
  const fitClass = state.isFitContain ? "media-fit-contain" : "media-fit-cover";

  const isImgHidden = imgEl.classList.contains("hidden");
  const isVidHidden = videoEl.classList.contains("hidden");
  imgEl.className = `w-full h-full ${fitClass}${isImgHidden ? " hidden" : ""}`;
  videoEl.className = `w-full h-full ${fitClass}${isVidHidden ? " hidden" : ""}`;

  if (previewEl && !previewEl.classList.contains("hidden")) {
    previewEl.className = `absolute inset-0 w-full h-full ${fitClass} pointer-events-none z-10`;
  }
}

async function updateViewerContent() {
  const token = ++state.viewerLoadToken;
  resetMediaZoom(false);

  const item = state.currentMediaList[state.currentViewerIndex];
  if (!item) return;

  const category = state.categories.find((c) => c.id === state.currentCategoryId);
  document.getElementById("viewer-category-tag").innerText = category ? category.name : "";
  document.getElementById("viewer-title").innerText = item.name || "";
  document.getElementById("viewer-index").innerText = state.currentViewerIndex + 1;
  document.getElementById("viewer-total").innerText = state.currentMediaList.length;

  const imgEl = document.getElementById("viewer-image");
  const videoEl = document.getElementById("viewer-video");

  // 이전 미디어 및 이벤트 정리
  imgEl.onload = null;
  imgEl.onerror = null;
  imgEl.classList.add("hidden");
  imgEl.removeAttribute("src");

  videoEl.onloadeddata = null;
  videoEl.oncanplay = null;
  videoEl.onerror = null;
  videoEl.pause();
  videoEl.classList.add("hidden");
  videoEl.removeAttribute("src");
  videoEl.load();
  revokeViewerObjectUrl();

  // 1. 썸네일 즉시 선노출 + 로딩 스피너 표시
  showViewerPreview(item);
  setViewerLoading(true);

  // 2. 단건 원본 Blob 비동기 조회
  const originalBlob = await getOriginalBlobById(item.id);
  if (token !== state.viewerLoadToken) return;

  let mediaSrc = "";
  if (originalBlob instanceof Blob) {
    state.activeViewerObjectUrl = URL.createObjectURL(originalBlob);
    mediaSrc = state.activeViewerObjectUrl;
  } else if (item.blob instanceof Blob) {
    state.activeViewerObjectUrl = URL.createObjectURL(item.blob);
    mediaSrc = state.activeViewerObjectUrl;
  } else if (item.dataUrl) {
    mediaSrc = item.dataUrl;
  } else if (item.thumbBlob instanceof Blob) {
    state.activeViewerObjectUrl = URL.createObjectURL(item.thumbBlob);
    mediaSrc = state.activeViewerObjectUrl;
  }

  if (!mediaSrc) {
    setViewerLoading(false);
    hideViewerPreview();
    return;
  }

  if (item.type && item.type.startsWith("image/")) {
    await loadImageWithDecode(imgEl, mediaSrc);
    if (token !== state.viewerLoadToken) return;

    imgEl.classList.remove("hidden");
    applyViewerFitClass();
    setViewerLoading(false);
    hideViewerPreview();
  } else {
    const finishVideoLoading = () => {
      if (token !== state.viewerLoadToken) return;
      videoEl.onloadeddata = null;
      videoEl.oncanplay = null;
      videoEl.onerror = null;
      setViewerLoading(false);
      hideViewerPreview();
    };

    videoEl.onloadeddata = finishVideoLoading;
    videoEl.oncanplay = finishVideoLoading;
    videoEl.onerror = finishVideoLoading;
    videoEl.src = mediaSrc;
    videoEl.classList.remove("hidden");
    applyViewerFitClass();
    videoEl.play().catch(() => {});
  }
}

export async function openViewer(index) {
  if (!state.currentCategoryId || state.currentGalleryItems.length === 0) return;
  state.currentMediaList = [...state.currentGalleryItems];
  state.currentViewerIndex = index;

  const modal = document.getElementById("viewer-modal");
  modal.classList.remove("hidden");

  resetMediaZoom(false);
  await updateViewerContent();
}

export function closeViewer() {
  state.viewerLoadToken++;
  const imgEl = document.getElementById("viewer-image");
  const videoEl = document.getElementById("viewer-video");

  imgEl.onload = null;
  imgEl.onerror = null;
  imgEl.removeAttribute("src");
  imgEl.classList.add("hidden");

  videoEl.onloadeddata = null;
  videoEl.oncanplay = null;
  videoEl.onerror = null;
  videoEl.pause();
  videoEl.removeAttribute("src");
  videoEl.load();
  videoEl.classList.add("hidden");

  setViewerLoading(false);
  hideViewerPreview();
  revokeViewerObjectUrl();
  resetMediaZoom(false);
  document.getElementById("viewer-modal").classList.add("hidden");
}

export function nextMedia() {
  if (state.currentMediaList.length === 0) return;
  state.currentViewerIndex = (state.currentViewerIndex + 1) % state.currentMediaList.length;
  updateViewerContent();
}

export function prevMedia() {
  if (state.currentMediaList.length === 0) return;
  state.currentViewerIndex =
    (state.currentViewerIndex - 1 + state.currentMediaList.length) % state.currentMediaList.length;
  updateViewerContent();
}

export function toggleMediaFit() {
  state.isFitContain = !state.isFitContain;
  const fitIcon = document.getElementById("fit-icon");
  if (fitIcon) {
    fitIcon.innerHTML = state.isFitContain ? SVG_ICONS.expand : SVG_ICONS.compress;
  }
  resetMediaZoom(false);
  applyViewerFitClass();
}

export function initViewerEvents() {
  const viewerContainer = document.getElementById("viewer-container");
  if (!viewerContainer) return;

  viewerContainer.addEventListener("touchstart", (e) => {
    if (e.touches.length === 2) {
      const centerInfo = getViewerContainerCenter();
      if (!centerInfo) return;

      const modal = document.getElementById("viewer-modal");
      if (modal) modal.style.backgroundColor = "rgba(0, 0, 0, 1)";
      setViewerOverlayOpacity(1);

      gestureMode = "pinch";
      initialPinchDistance = getTouchDistance(e.touches[0], e.touches[1]);
      initialZoomScale = zoomScale;

      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - centerInfo.cx;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - centerInfo.cy;
      pinchOriginX = (midX - panX) / zoomScale;
      pinchOriginY = (midY - panY) / zoomScale;
      return;
    }

    if (e.touches.length === 1) {
      const touch = e.touches[0];
      const now = Date.now();

      if (isPointOnVideoControls(touch.clientY)) {
        gestureMode = null;
        return;
      }

      if (now - lastTapTime < 300 && Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY) < 35) {
        e.preventDefault();
        if (zoomScale > 1.05) {
          resetMediaZoom(true);
        } else {
          zoomAtPoint(DOUBLE_TAP_ZOOM_SCALE, touch.clientX, touch.clientY, true);
        }
        lastTapTime = 0;
        lastTouchEndTime = now;
        gestureMode = null;
        return;
      }

      lastTapTime = now;
      lastTapX = touch.clientX;
      lastTapY = touch.clientY;

      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      touchCurrentX = touch.clientX;
      touchCurrentY = touch.clientY;

      if (zoomScale > 1.02) {
        gestureMode = "pan";
        startPanX = touch.clientX - panX;
        startPanY = touch.clientY - panY;
      } else {
        gestureMode = "decide";
      }
    }
  }, { passive: false });

  viewerContainer.addEventListener("touchmove", (e) => {
    if (!gestureMode) return;

    if (gestureMode === "pinch" && e.touches.length === 2) {
      e.preventDefault();
      const currentDist = getTouchDistance(e.touches[0], e.touches[1]);
      const centerInfo = getViewerContainerCenter();
      if (centerInfo && initialPinchDistance && initialPinchDistance > 0) {
        const ratio = currentDist / initialPinchDistance;
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - centerInfo.cx;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - centerInfo.cy;

        zoomScale = Math.min(Math.max(1, initialZoomScale * ratio), MAX_ZOOM_SCALE);
        panX = midX - pinchOriginX * zoomScale;
        panY = midY - pinchOriginY * zoomScale;

        clampPanBounds();
        applyMediaTransform(false);
      }
      return;
    }

    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchCurrentX = touch.clientX;
    touchCurrentY = touch.clientY;

    const dx = touchCurrentX - touchStartX;
    const dy = touchCurrentY - touchStartY;

    if (gestureMode === "pan") {
      e.preventDefault();
      panX = touch.clientX - startPanX;
      panY = touch.clientY - startPanY;
      clampPanBounds();
      applyMediaTransform(false);
      return;
    }

    if (gestureMode === "decide") {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;

      if (dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.2) {
        gestureMode = "drag-close";
      } else if (Math.abs(dx) > Math.abs(dy)) {
        gestureMode = "swipe-horizontal";
      } else {
        gestureMode = null;
        return;
      }
    }

    if (gestureMode === "drag-close") {
      e.preventDefault();
      const dragY = Math.max(0, dy);
      const dragX = dx * 0.25;
      const dragScale = Math.max(0.78, 1 - dragY / 1000);
      const bgAlpha = Math.max(0.15, 1 - dragY / 380);
      const uiOpacity = Math.max(0, 1 - dragY / 180);

      const activeEl = getActiveMediaElement();
      const modal = document.getElementById("viewer-modal");

      if (activeEl) {
        activeEl.style.transition = "none";
        activeEl.style.transform = `translate3d(${dragX}px, ${dragY}px, 0) scale(${dragScale})`;
      }
      if (modal) {
        modal.style.backgroundColor = `rgba(0, 0, 0, ${bgAlpha})`;
      }
      setViewerOverlayOpacity(uiOpacity);
    }
  }, { passive: false });

  viewerContainer.addEventListener("touchend", (e) => {
    lastTouchEndTime = Date.now();

    if (gestureMode === "pinch") {
      if (zoomScale < 1.05) {
        resetMediaZoom(true);
      } else if (e.touches.length === 1) {
        gestureMode = "pan";
        startPanX = e.touches[0].clientX - panX;
        startPanY = e.touches[0].clientY - panY;
      } else {
        gestureMode = null;
      }
      return;
    }

    if (gestureMode === "drag-close") {
      const dy = touchCurrentY - touchStartY;
      const activeEl = getActiveMediaElement();
      const modal = document.getElementById("viewer-modal");

      if (dy > 110) {
        if (activeEl) {
          activeEl.style.transition = "transform 0.2s ease-in, opacity 0.2s ease-in";
          activeEl.style.transform = `translate3d(0px, ${window.innerHeight}px, 0) scale(0.75)`;
        }
        if (modal) {
          modal.style.backgroundColor = "rgba(0, 0, 0, 0)";
        }
        setTimeout(() => {
          if (activeEl) activeEl.style.opacity = "1";
          closeViewer();
        }, 200);
      } else {
        resetMediaZoom(true);
      }
      gestureMode = null;
      return;
    }

    if (gestureMode === "swipe-horizontal") {
      const dx = touchCurrentX - touchStartX;
      if (dx < -50) nextMedia();
      if (dx > 50) prevMedia();
      gestureMode = null;
      return;
    }

    if (e.touches.length === 0) {
      gestureMode = null;
    }
  }, false);

  viewerContainer.addEventListener("wheel", (e) => {
    const modal = document.getElementById("viewer-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    e.preventDefault();

    const zoomFactor = Math.min(1.35, Math.max(0.74, Math.exp(-e.deltaY * 0.002)));
    zoomAtPoint(zoomScale * zoomFactor, e.clientX, e.clientY, false);
  }, { passive: false });

  viewerContainer.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || zoomScale <= 1.02) return;
    if (isPointOnVideoControls(e.clientY)) return;

    e.preventDefault();
    isMousePanning = true;
    startPanX = e.clientX - panX;
    startPanY = e.clientY - panY;
    updateZoomUI();
  });

  window.addEventListener("mousemove", (e) => {
    if (!isMousePanning) return;
    panX = e.clientX - startPanX;
    panY = e.clientY - startPanY;
    clampPanBounds();
    applyMediaTransform(false);
  });

  window.addEventListener("mouseup", () => {
    if (!isMousePanning) return;
    isMousePanning = false;
    updateZoomUI();
  });

  viewerContainer.addEventListener("dblclick", (e) => {
    if (Date.now() - lastTouchEndTime < 500) return;
    if (isPointOnVideoControls(e.clientY)) return;

    if (zoomScale > 1.05) {
      resetMediaZoom(true);
    } else {
      zoomAtPoint(DOUBLE_TAP_ZOOM_SCALE, e.clientX, e.clientY, true);
    }
  });

  window.addEventListener("resize", () => {
    const modal = document.getElementById("viewer-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    if (zoomScale > 1.01) {
      clampPanBounds();
      applyMediaTransform(false);
    }
  });
}