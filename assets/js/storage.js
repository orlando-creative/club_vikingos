import { supabase } from "./supabase.js";

const MAX_SOURCE_SIZE = 15 * 1024 * 1024;
const MAX_UPLOAD_SIZE = 5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1440;
const ALLOWED_BUCKETS = new Set(["services", "barbers", "gallery"]);
const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("No se pudo leer la imagen seleccionada."));
    };
    image.src = objectUrl;
  });
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("No se pudo optimizar la imagen."));
    }, type, quality);
  });
}

function createFileId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)))
    .map(value => value.toString(16).padStart(2, "0"))
    .join("");
}

async function optimizeImage(file) {
  if (!ALLOWED_TYPES.has(file.type)) {
    throw new Error("Usa una imagen JPG, PNG o WebP.");
  }
  if (file.size > MAX_SOURCE_SIZE) {
    throw new Error("La imagen original no puede superar 15 MB.");
  }

  const image = await loadImage(file);
  const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Este navegador no permite optimizar la imagen.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  let blob = await canvasToBlob(canvas, "image/webp", 0.82);
  if (blob.type !== "image/webp") {
    blob = await canvasToBlob(canvas, "image/jpeg", 0.82);
  }
  if (blob.size > MAX_UPLOAD_SIZE) {
    throw new Error("La imagen optimizada supera el límite de 5 MB.");
  }

  return blob;
}

export async function uploadImage(file, bucket) {
  if (!supabase) throw new Error("Supabase no está configurado.");
  if (!ALLOWED_BUCKETS.has(bucket)) throw new Error("Destino de imagen no válido.");

  const blob = await optimizeImage(file);
  const extension = blob.type === "image/webp" ? "webp" : "jpg";
  const path = `${createFileId()}.${extension}`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, {
    cacheControl: "31536000",
    contentType: blob.type,
    upsert: false
  });
  if (error) throw error;

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { path, url: data.publicUrl };
}

export async function removeStoredImage(bucket, publicUrl) {
  if (!supabase || !publicUrl || !ALLOWED_BUCKETS.has(bucket)) return;

  let imageUrl;
  let supabaseOrigin;
  try {
    imageUrl = new URL(publicUrl);
    supabaseOrigin = new URL(window.CLUB_CONFIG.supabaseUrl).origin;
  } catch {
    return;
  }

  const prefix = `/storage/v1/object/public/${bucket}/`;
  if (imageUrl.origin !== supabaseOrigin || !imageUrl.pathname.startsWith(prefix)) return;

  let path;
  try {
    path = decodeURIComponent(imageUrl.pathname.slice(prefix.length));
  } catch {
    return;
  }
  if (!path) return;

  const { error } = await supabase.storage.from(bucket).remove([path]);
  if (error) throw error;
}
