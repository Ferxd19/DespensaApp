import { renderIcon } from './icons.js';

const MAX_IMAGE_DIMENSION = 1280;
const JPEG_QUALITY = 0.82;
const JPEG_MIME_TYPE = 'image/jpeg';
const IMAGE_ACCEPT_TYPE = 'image/*';
const REAR_CAMERA_CAPTURE = 'environment';
const IMAGE_EXTENSION_RE = /\.(avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i;

const CAMERA_TRIGGER_ICON_SIZE = 30;
const ACTION_ICON_SIZE = 16;

const ERROR_MESSAGES = {
  invalidFile: 'El archivo seleccionado no es una imagen válida.',
  processingFailed: 'No se pudo procesar la imagen seleccionada. Intenta de nuevo.',
};

const STATUS_MESSAGES = {
  processing: 'Procesando foto…',
};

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

function createImageInput({ captureMode = null } = {}) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_ACCEPT_TYPE;
  // Evitar display:none / hidden mejora la fiabilidad de .click() en iOS Safari y Android Chrome.
  input.className = 'camera-file-input';
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');

  if (captureMode) {
    input.setAttribute('capture', captureMode);
  }

  return input;
}

export function createTicketCamera(
  container,
  { initialBlob = null, onChange = () => {}, onError = () => {} } = {}
) {
  let currentBlob = initialBlob instanceof Blob ? initialBlob : null;
  let activeObjectUrl = null;
  let isDestroyed = false;
  let isProcessing = false;
  let processRequestToken = 0;

  const stageEl = document.createElement('div');
  const statusEl = document.createElement('small');
  statusEl.className = 'camera-status';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');
  statusEl.hidden = true;

  const cameraInputEl = createImageInput({ captureMode: REAR_CAMERA_CAPTURE });
  const galleryInputEl = createImageInput();

  container.replaceChildren(stageEl, statusEl, cameraInputEl, galleryInputEl);

  function revokeActiveUrl() {
    if (!activeObjectUrl) return;
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }

  function setProcessingState(processing) {
    isProcessing = processing;
    stageEl.toggleAttribute('aria-busy', processing);

    const captureButtons = stageEl.querySelectorAll('[data-camera-picker]');
    captureButtons.forEach((button) => {
      button.disabled = processing;
    });

    statusEl.textContent = processing ? STATUS_MESSAGES.processing : '';
    statusEl.hidden = !processing;
  }

  function openFileInput(inputEl) {
    if (isDestroyed || isProcessing) return;
    inputEl.click();
  }

  function openNativeCamera() {
    openFileInput(cameraInputEl);
  }

  function openGalleryPicker() {
    openFileInput(galleryInputEl);
  }

  function handleRemovePhoto() {
    if (isDestroyed) return;
    processRequestToken += 1;
    currentBlob = null;
    revokeActiveUrl();
    setProcessingState(false);
    onChange(null);
    renderEmptyState();
  }

  function renderEmptyState() {
    if (isDestroyed) return;
    revokeActiveUrl();
    setProcessingState(false);

    stageEl.innerHTML = `
      <button type="button" class="camera-trigger" data-action="open-camera" data-camera-picker>
        ${renderIcon('camera', CAMERA_TRIGGER_ICON_SIZE)}
        <b>Fotografiar ticket</b>
        <small>Abre la cámara del teléfono</small>
      </button>
      <div class="camera-fallback-row">
        <button type="button" class="btn btn-secondary btn-sm" data-action="pick-file" data-camera-picker>
          ${renderIcon('upload', ACTION_ICON_SIZE)} Elegir imagen del dispositivo
        </button>
      </div>
    `;

    stageEl.querySelector('[data-action="open-camera"]').addEventListener('click', openNativeCamera);
    stageEl.querySelector('[data-action="pick-file"]').addEventListener('click', openGalleryPicker);
  }

  function renderPreviewState() {
    if (isDestroyed) return;
    if (!(currentBlob instanceof Blob)) {
      renderEmptyState();
      return;
    }

    revokeActiveUrl();
    setProcessingState(false);
    activeObjectUrl = URL.createObjectURL(currentBlob);

    stageEl.innerHTML = `
      <div class="photo-preview-box">
        <img class="ticket-photo" alt="Vista previa del ticket">
        <div class="photo-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-action="retake-photo" data-camera-picker>
            ${renderIcon('camera', ACTION_ICON_SIZE)} Repetir foto
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="pick-file" data-camera-picker>
            ${renderIcon('upload', ACTION_ICON_SIZE)} Elegir otra imagen
          </button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="remove-photo">
            ${renderIcon('trash', ACTION_ICON_SIZE)} Quitar foto
          </button>
        </div>
      </div>
    `;

    stageEl.querySelector('.ticket-photo').src = activeObjectUrl;
    stageEl.querySelector('[data-action="retake-photo"]').addEventListener('click', openNativeCamera);
    stageEl.querySelector('[data-action="pick-file"]').addEventListener('click', openGalleryPicker);
    stageEl.querySelector('[data-action="remove-photo"]').addEventListener('click', handleRemovePhoto);
  }

  async function handleFileSelection(inputEl) {
    const file = inputEl.files?.[0];
    // Limpiar el valor permite volver a capturar o elegir el mismo archivo sin perder el evento change.
    inputEl.value = '';
    if (!file || isDestroyed) return;

    if (!isValidImageFile(file)) {
      onError(ERROR_MESSAGES.invalidFile);
      return;
    }

    const requestToken = ++processRequestToken;
    setProcessingState(true);

    let processedBlob;
    try {
      processedBlob = await compressImageFile(file);
    } catch (error) {
      console.error('Error al procesar la imagen del ticket:', error);
      if (isDestroyed || requestToken !== processRequestToken) return;
      setProcessingState(false);
      onError(ERROR_MESSAGES.processingFailed);
      return;
    }

    if (isDestroyed || requestToken !== processRequestToken) return;

    currentBlob = processedBlob;
    setProcessingState(false);
    onChange(currentBlob);
    renderPreviewState();
  }

  cameraInputEl.addEventListener('change', () => handleFileSelection(cameraInputEl));
  galleryInputEl.addEventListener('change', () => handleFileSelection(galleryInputEl));

  if (currentBlob) {
    renderPreviewState();
  } else {
    renderEmptyState();
  }

  return {
    getBlob() {
      return currentBlob;
    },
    isProcessing() {
      return isProcessing;
    },
    destroy() {
      isDestroyed = true;
      isProcessing = false;
      processRequestToken += 1;
      revokeActiveUrl();
      container.replaceChildren();
    },
  };
}
