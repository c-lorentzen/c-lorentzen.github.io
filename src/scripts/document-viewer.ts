interface PreviewPage {
  src: string;
  alt: string;
}

const viewer = document.querySelector<HTMLDialogElement>('#document-viewer')!;
const title = viewer.querySelector<HTMLHeadingElement>('#viewer-title')!;
const viewport = viewer.querySelector<HTMLDivElement>('.viewport')!;
const image = viewer.querySelector<HTMLImageElement>('img')!;
const stack = viewer.querySelector<HTMLDivElement>('.preview-pages')!;
const status = viewer.querySelector<HTMLParagraphElement>('.status')!;
const download = viewer.querySelector<HTMLAnchorElement>('a')!;
const pageControls = viewer.querySelector<HTMLDivElement>('.pages')!;
const pageOutput = viewer.querySelector<HTMLOutputElement>('#viewer-page')!;
const zoomOutput = viewer.querySelector<HTMLOutputElement>('#viewer-zoom')!;
const action = (name: string) => viewer.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
const pointers = new Map<number, { x: number; y: number }>();

let opener: HTMLButtonElement;
let pages: PreviewPage[] = [];
let images: HTMLImageElement[] = [];
let page = 0;
let zoom = 1;
let loadId = 0;
let scrollX = 0;
let scrollY = 0;

function setZoom(value: number, x = viewport.clientWidth / 2, y = viewport.clientHeight / 2) {
  if (!image.naturalWidth || image.hidden) return;

  const previousWidth = stack.offsetWidth;
  const previousHeight = stack.offsetHeight;
  const previousLeft = Math.max(0, (viewport.clientWidth - previousWidth) / 2);
  const previousTop = Math.max(0, (viewport.clientHeight - previousHeight) / 2);
  const relativeX = previousWidth ? (viewport.scrollLeft + x - previousLeft) / previousWidth : 0.5;
  const relativeY = previousHeight ? (viewport.scrollTop + y - previousTop) / previousHeight : 0.5;

  zoom = Math.min(8, Math.max(1, value));
  const availableWidth = viewport.clientWidth;
  const availableHeight = viewport.clientHeight;
  for (const preview of images) {
    const fit = Math.min(availableWidth / preview.naturalWidth, availableHeight / preview.naturalHeight, 1);
    preview.style.width = `${Math.max(1, Math.floor(preview.naturalWidth * fit * zoom))}px`;
    preview.style.height = `${Math.max(1, Math.floor(preview.naturalHeight * fit * zoom))}px`;
  }
  const width = stack.offsetWidth;
  const height = stack.offsetHeight;
  viewport.scrollLeft = relativeX * width - x + Math.max(0, (viewport.clientWidth - width) / 2);
  viewport.scrollTop = relativeY * height - y + Math.max(0, (viewport.clientHeight - height) / 2);
  zoomOutput.value = `${Math.round(zoom * 100)}%`;
  const focused = document.activeElement;
  action('out').disabled = zoom <= 1;
  action('in').disabled = zoom >= 8;
  if (focused instanceof HTMLButtonElement && focused.disabled) action('reset').focus();
}

function updatePage() {
  if (images.length <= 1 || image.hidden) return;
  const viewportCenter = viewport.getBoundingClientRect().top + viewport.clientHeight / 2;
  let closest = Infinity;
  images.forEach((preview, index) => {
    const rect = preview.getBoundingClientRect();
    const distance = Math.abs(rect.top + rect.height / 2 - viewportCenter);
    if (distance < closest) {
      closest = distance;
      page = index;
    }
  });
  pageOutput.value = `${page + 1} / ${pages.length}`;
  const focused = document.activeElement;
  action('previous').disabled = page === 0;
  action('next').disabled = page === pages.length - 1;
  if (focused instanceof HTMLButtonElement && focused.disabled) {
    action(page === 0 ? 'next' : 'previous').focus();
  }
}

function showPage(index: number) {
  const preview = images[index];
  if (!preview || image.hidden) return;
  viewport.scrollTop += preview.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  updatePage();
}

async function showDocument() {
  const request = ++loadId;
  page = 0;
  zoom = 1;
  image.hidden = true;
  image.style.width = '';
  image.style.height = '';
  stack.replaceChildren(image);
  status.hidden = false;
  status.textContent = 'Loading preview…';
  pageOutput.value = `1 / ${pages.length}`;
  action('previous').disabled = true;
  action('next').disabled = true;
  zoomOutput.value = '100%';
  action('out').disabled = true;
  action('in').disabled = true;

  images = pages.map((entry, index) => {
    const preview = index === 0 ? image : image.cloneNode(false) as HTMLImageElement;
    preview.alt = entry.alt;
    preview.src = entry.src;
    if (index > 0) stack.append(preview);
    return preview;
  });
  try {
    await Promise.all(images.map(preview => preview.decode()));
  } catch {
    if (request === loadId && viewer.open) status.textContent = 'Preview unavailable.';
    return;
  }
  if (request !== loadId || !viewer.open) return;
  images.forEach(preview => { preview.hidden = false; });
  status.hidden = true;
  setZoom(1);
  viewport.scrollTo(0, 0);
  updatePage();
}

document.querySelectorAll<HTMLButtonElement>('[data-viewer-pages]').forEach(button => {
  button.addEventListener('click', () => {
    opener = button;
    pages = JSON.parse(button.dataset.viewerPages!) as PreviewPage[];
    title.textContent = button.dataset.viewerTitle!;
    download.hidden = !button.dataset.viewerDownload;
    if (button.dataset.viewerDownload) download.href = button.dataset.viewerDownload;
    else download.removeAttribute('href');
    pageControls.hidden = pages.length <= 1;

    scrollX = window.scrollX;
    scrollY = window.scrollY;
    viewer.showModal();
    void showDocument();
  });
});

action('close').addEventListener('click', () => viewer.close());
action('out').addEventListener('click', () => setZoom(zoom / 1.5));
action('in').addEventListener('click', () => setZoom(zoom * 1.5));
action('reset').addEventListener('click', () => setZoom(1));
action('previous').addEventListener('click', () => showPage(page - 1));
action('next').addEventListener('click', () => showPage(page + 1));
viewport.addEventListener('scroll', updatePage);

viewer.addEventListener('close', () => {
  loadId++;
  pointers.clear();
  image.removeAttribute('src');
  image.hidden = true;
  stack.replaceChildren(image);
  images = [];
  opener.focus({ preventScroll: true });
  window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' });
});

viewer.addEventListener('click', event => {
  if (event.target === viewer) viewer.close();
});

viewer.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    viewer.close();
    return;
  }
  if (event.key !== 'Tab') return;
  const focusable = [...viewer.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], [tabindex="0"]')]
    .filter(element => element.getClientRects().length);
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});

viewport.addEventListener('keydown', event => {
  const directions: Record<string, [number, number]> = {
    ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60],
  };
  const direction = directions[event.key];
  if (direction) {
    event.preventDefault();
    viewport.scrollBy(...direction);
  }
});

viewport.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  viewport.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
});

viewport.addEventListener('pointermove', event => {
  const previous = pointers.get(event.pointerId);
  if (!previous) return;
  const current = { x: event.clientX, y: event.clientY };
  const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
  if (other) {
    const distance = Math.hypot(previous.x - other.x, previous.y - other.y);
    const nextDistance = Math.hypot(current.x - other.x, current.y - other.y);
    const rect = viewport.getBoundingClientRect();
    if (distance > 0) {
      setZoom(zoom * nextDistance / distance, (previous.x + other.x) / 2 - rect.left, (previous.y + other.y) / 2 - rect.top);
    }
    viewport.scrollBy((previous.x - current.x) / 2, (previous.y - current.y) / 2);
  } else {
    viewport.scrollBy(previous.x - current.x, previous.y - current.y);
  }
  pointers.set(event.pointerId, current);
});

viewport.addEventListener('lostpointercapture', event => pointers.delete(event.pointerId));
viewport.addEventListener('pointerup', event => pointers.delete(event.pointerId));
viewport.addEventListener('pointercancel', event => pointers.delete(event.pointerId));
window.addEventListener('resize', () => {
  if (viewer.open) setZoom(zoom);
});
