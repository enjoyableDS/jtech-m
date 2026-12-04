import { THUMB_MAX_EDGE, THUMB_QUALITY } from "./state.js";

let preferredThumbMimeType = null;

function getThumbMimeType() {
  if (preferredThumbMimeType) return preferredThumbMimeType;
  try {
    const testCanvas = document.createElement("canvas");
    testCanvas.width = 2;
    testCanvas.height = 2;
    const dataUrl = testCanvas.toDataURL("image/webp");
    preferredThumbMimeType = dataUrl.startsWith("data:image/webp") ? "image/webp" : "image/jpeg";
  } catch {
    preferredThumbMimeType = "image/jpeg";
  }
  return preferredThumbMimeType;
}

function canvasToBlob(canvas, mimeType, quality) {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
        } else {
          canvas.toBlob((fallback) => resolve(fallback || null), "image/jpeg", quality);
        }
      },
      mimeType,
      quality
    );
  });
}

async function generateImageThumbnail(file) {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    if (!srcW || !srcH) return null;

    const longEdge = Math.max(srcW, srcH);
    const scale = longEdge > THUMB_MAX_EDGE ? THUMB_MAX_EDGE / longEdge : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, dstW, dstH);

    return await canvasToBlob(canvas, getThumbMimeType(), THUMB_QUALITY);
  } catch (err) {
    console.warn("이미지 썸네일 생성 실패:", file.name, err);
    return null;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function generateVideoThumbnail(file) {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "metadata";

  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error("동영상 썸네일 추출 시간 초과"));
        }
      }, 4500);

      const finish = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve();
        }
      };

      const fail = (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      };

      video.onloadeddata = () => {
        if (isFinite(video.duration) && video.duration > 0.3) {
          try {
            video.currentTime = Math.min(0.2, video.duration * 0.1);
          } catch {
            finish();
          }
        } else {
          finish();
        }
      };
      video.onseeked = finish;
      video.onerror = () => fail(new Error("동영상 디코딩 불가"));
      video.src = objectUrl;
      video.load();
    });

    const srcW = video.videoWidth;
    const srcH = video.videoHeight;
    if (!srcW || !srcH) return null;

    const longEdge = Math.max(srcW, srcH);
    const scale = longEdge > THUMB_MAX_EDGE ? THUMB_MAX_EDGE / longEdge : 1;
    const dstW = Math.max(1, Math.round(srcW * scale));
    const dstH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = dstW;
    canvas.height = dstH;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(video, 0, 0, dstW, dstH);

    return await canvasToBlob(canvas, getThumbMimeType(), THUMB_QUALITY);
  } catch (err) {
    console.warn("동영상 썸네일 생성 건너뜀:", file.name, err);
    return null;
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

export async function generateThumbnailBlob(file) {
  if (file.type.startsWith("image/")) {
    return await generateImageThumbnail(file);
  }
  if (file.type.startsWith("video/")) {
    return await generateVideoThumbnail(file);
  }
  return null;
}