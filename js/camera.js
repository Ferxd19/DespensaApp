import { renderIcon } from './icons.js';

const MAX_IMAGE_DIMENSION = 1280;
const JPEG_QUALITY = 0.82;
const JPEG_MIME_TYPE = 'image/jpeg';
const IMAGE_EXTENSION_RE = /\.(avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i;

const CAMERA_CONSTRAINTS = {
  video: { facingMode: { ideal: 'environment' } },
  audio: false,
};

const ERROR_MESSAGES = {
  unsupported: 'Tu navegador o conexión actual no permite usar la cámara. Puedes elegir una imagen del dispositivo.',
  denied: 'Permiso de cámara denegado. Habilítalo en tu navegador o elige una imagen del dispositivo.',
  notFound: 'No se encontró ninguna cámara en este dispositivo. Puedes elegir una imagen guardada.',
  inUse: 'La cámara está ocupada por otra aplicación o no pudo iniciarse.',
  generic: 'No se pudo abrir la cámara. Intenta de nuevo o elige una imagen del dispositivo.',
  invalidFile: 'El archivo seleccionado no es una imagen válida.',
  captureFailed: 'No se pudo capturar la imagen de la cámara. Intenta de nuevo.',
};

function getCameraErrorMessage(error) {
  const name = error?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return ERROR_MESSAGES.denied;
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return ERROR_MESSAGES.notFound;
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return ERROR_MESSAGES.inUse;
  }
  return ERROR_MESSAGES.generic;
}

function isValidImageFile(file) {
  if (!(file instanceof File)) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  return IMAGE_EXTENSION_RE.test(file.name || '');
}

function computeScaledDimensions(width, height) {
  const maxSide = Math.max(width, height);
  if (maxSide <= MAX_IMAGE_DIMENSION) {
    return { width, height };
  }
  const scale = MAX_IMAGE_DIMENSION / maxSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function drawSourceToJpegBlob(source, sourceWidth, sourceHeight) {
  return new Promise((resolve, reject) => {
    if (!sourceWidth || !sourceHeight) {
      reject(new Error('Dimensiones de imagen inválidas'));
      return;
    }

    const target = computeScaledDimensions(sourceWidth, sourceHeight);
    const canvas = document.createElement('canvas');
    canvas.width = target.width;
    canvas.height = target.height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      reject(new Error('Contexto 2D no disponible'));
      return;
    }

    ctx.drawImage(source, 0, 0, target.width, target.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          resolve(blob);
          return;
        }
        reject(new Error('No se pudo exportar el lienzo a JPEG'));
      },
      JPEG_MIME_TYPE,
      JPEG_QUALITY
    );
  });
}

function loadImageElement(objectUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen'));
    img.src = objectUrl;
  });
}

async function compressImageFile(file) {
  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(tempUrl);
    return await drawSourceToJpegBlob(img, img.naturalWidth, img.naturalHeight);
  } catch (error) {
    // Algunos formatos (p. ej. HEIC en ciertos navegadores) fallan al decodificarse en canvas; conservar el archivo original evita perder la foto.
    console.warn('No se pudo comprimir la imagen seleccionada; se conservará el archivo original.', error);
    return file;
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

export function createTicketCamera(
  container,
  { initialBlob = null, onChange = () => {}, onError = () => {} } = {}
) {
  let currentBlob = initialBlob instanceof Blob ? initialBlob : null;
  let activeStream = null;
  let activeObjectUrl = null;
  let isDestroyed = false;
  let cameraRequestToken = 0;

  const stageEl = document.createElement('div');
  const fileInputEl = document.createElement('input');
  fileInputEl.type = 'file';
  fileInputEl.accept = 'image/*';
  fileInputEl.hidden = true;

  container.replaceChildren(stageEl, fileInputEl);

  function stopTracks(stream) {
    if (!stream) return;
    for (const track of stream.getTracks()) {
      track.stop();
    }
  }

  function stopStream() {
    if (!activeStream) return;
    stopTracks(activeStream);
    activeStream = null;
  }

  function revokeActiveUrl() {
    if (!activeObjectUrl) return;
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }

  function openFilePicker() {
    if (isDestroyed) return;
    fileInputEl.click();
  }

  function renderEmptyState() {
    if (isDestroyed) return;
    cameraRequestToken += 1;
    stopStream();
    revokeActiveUrl();

    stageEl.innerHTML = `
      <button type="button" class="camera-trigger" data-action="open-camera">
        ${renderIcon('camera', 30)}
        <b>Fotografiar ticket</b>
        <small>Usa la cámara del dispositivo</small>
      </button>
      <div class="camera-fallback-row">
        <button type="button" class="btn btn-secondary btn-sm" data-action="pick-file">
          ${renderIcon('upload', 16)} Elegir imagen del dispositivo
        </button>
      </div>
    `;

    stageEl.querySelector('[data-action="open-camera"]').addEventListener('click', startCamera);
    stageEl.querySelector('[data-action="pick-file"]').addEventListener('click', openFilePicker);
  }

  function renderErrorState(message) {
    if (isDestroyed) return;
    stopStream();
    revokeActiveUrl();

    stageEl.innerHTML = `
      <div class="camera-error" role="alert">
        <p></p>
        <div class="photo-actions" style="margin-top: 12px;">
          <button type="button" class="btn btn-secondary btn-sm" data-action="retry-camera">
            ${renderIcon('camera', 16)} Reintentar cámara
          </button>
          <button type="button" class="btn btn-primary btn-sm" data-action="pick-file">
            ${renderIcon('upload', 16)} Elegir imagen del dispositivo
          </button>
        </div>
      </div>
    `;

    stageEl.querySelector('.camera-error p').textContent = message;
    stageEl.querySelector('[data-action="retry-camera"]').addEventListener('click', startCamera);
    stageEl.querySelector('[data-action="pick-file"]').addEventListener('click', openFilePicker);
  }

  function renderPreviewState() {
    if (isDestroyed) return;
    if (!(currentBlob instanceof Blob)) {
      renderEmptyState();
      return;
    }

    cameraRequestToken += 1;
    stopStream();
    revokeActiveUrl();
    activeObjectUrl = URL.createObjectURL(currentBlob);

    stageEl.innerHTML = `
      <div class="photo-preview-box">
        <img class="ticket-photo" alt="Vista previa del ticket">
        <div class="photo-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-action="retake-photo">
            ${renderIcon('camera', 16)} Repetir foto
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="pick-file">
            ${renderIcon('upload', 16)} Elegir otra imagen
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="remove-photo">
            ${renderIcon('trash', 16)} Quitar foto
          </button>
        </div>
      </div>
    `;

    stageEl.querySelector('.ticket-photo').src = activeObjectUrl;
    stageEl.querySelector('[data-action="retake-photo"]').addEventListener('click', startCamera);
    stageEl.querySelector('[data-action="pick-file"]').addEventListener('click', openFilePicker);
    stageEl.querySelector('[data-action="remove-photo"]').addEventListener('click', () => {
      currentBlob = null;
      revokeActiveUrl();
      onChange(null);
      renderEmptyState();
    });
  }

  function renderStreamingState(stream) {
    if (isDestroyed) {
      stopTracks(stream);
      return;
    }

    stopStream();
    revokeActiveUrl();
    activeStream = stream;
    stageEl.innerHTML = `
      <div class="camera-viewfinder">
        <video class="camera-video" autoplay playsinline muted></video>
        <div class="camera-corner camera-corner-tl"></div>
        <div class="camera-corner camera-corner-tr"></div>
        <div class="camera-corner camera-corner-bl"></div>
        <div class="camera-corner camera-corner-br"></div>
        <small class="camera-hint">Encuadra el ticket completo</small>
        <div class="camera-controls">
          <button type="button" class="btn btn-secondary btn-sm" data-action="cancel-camera">
            ${renderIcon('close', 16)} Cancelar
          </button>
          <button type="button" class="shutter-btn" data-action="capture-photo" aria-label="Capturar foto"></button>
        </div>
      </div>
    `;

    const videoEl = stageEl.querySelector('.camera-video');
    videoEl.srcObject = stream;
    videoEl.play().catch((error) => {
      console.warn('No se pudo iniciar la reproducción automática del video:', error);
    });

    stageEl.querySelector('[data-action="cancel-camera"]').addEventListener('click', () => {
      stopStream();
      if (currentBlob instanceof Blob) {
        renderPreviewState();
        return;
      }
      renderEmptyState();
    });

    stageEl.querySelector('[data-action="capture-photo"]').addEventListener('click', async () => {
      if (isDestroyed || !videoEl.videoWidth || !videoEl.videoHeight) return;
      try {
        const capturedBlob = await drawSourceToJpegBlob(
          videoEl,
          videoEl.videoWidth,
          videoEl.videoHeight
        );
        stopStream();
        if (isDestroyed) return;
        currentBlob = capturedBlob;
        onChange(currentBlob);
        renderPreviewState();
      } catch (error) {
        console.error('Error al capturar la foto del ticket:', error);
        stopStream();
        const message = ERROR_MESSAGES.captureFailed;
        onError(message);
        renderErrorState(message);
      }
    });
  }

  async function startCamera() {
    if (isDestroyed) return;
    const requestToken = ++cameraRequestToken;
    stopStream();

    if (!navigator.mediaDevices?.getUserMedia) {
      const message = ERROR_MESSAGES.unsupported;
      onError(message);
      renderErrorState(message);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS);
      if (isDestroyed || requestToken !== cameraRequestToken) {
        stopTracks(stream);
        return;
      }
      renderStreamingState(stream);
    } catch (error) {
      stopStream();
      if (isDestroyed || requestToken !== cameraRequestToken) return;
      const message = getCameraErrorMessage(error);
      onError(message);
      renderErrorState(message);
    }
  }

  fileInputEl.addEventListener('change', async () => {
    const file = fileInputEl.files?.[0];
    fileInputEl.value = '';
    if (!file || isDestroyed) return;

    if (!isValidImageFile(file)) {
      onError(ERROR_MESSAGES.invalidFile);
      return;
    }

    const processedBlob = await compressImageFile(file);
    if (isDestroyed) return;

    currentBlob = processedBlob;
    onChange(currentBlob);
    renderPreviewState();
  });

  if (currentBlob) {
    renderPreviewState();
  } else {
    renderEmptyState();
  }

  return {
    getBlob() {
      return currentBlob;
    },
    destroy() {
      isDestroyed = true;
      cameraRequestToken += 1;
      stopStream();
      revokeActiveUrl();
      container.replaceChildren();
    },
  };
}
