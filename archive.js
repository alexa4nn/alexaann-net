// Shared by archive.html and footage.html: shows an Are.na channel in scroll, grid and list views.
// Each page sets it up on its <body>:
//   data-channel="…"        the channel's slug (the last part of its Are.na address)
//   data-view="grid"        the view the page opens on: carousel (scroll), grid or list;
//                           scroll if left out
//   data-list="ungrouped"   in list view, give every block its own row; otherwise blocks
//                           with the same title share one
// A page with a <nav id="archive-filters"> also gets a list of cities to filter by,
// taken from the start of each description ("Kyoto, Japan (2025)" → Kyoto).
// Blocks are read live from the channel every time the page loads.
const CHANNEL = document.body.dataset.channel;
const GROUP_LIST = document.body.dataset.list !== 'ungrouped';
const API = `https://api.are.na/v2/channels/${CHANNEL}/contents`;
const PER_PAGE = 100;
const VIEWS = ['carousel', 'grid', 'list'];
// Phones get a vertical scroll view (there's no hover on touch screens).
const mobile = window.matchMedia('(max-width: 700px)');

const container = document.getElementById('archive-section');
let allBlocks = [];   // everything in the channel
let blocks = [];      // what's shown: allBlocks, narrowed down by any cities picked
// The page opens on the view its <body> asks for, or the scroll view.
let view = VIEWS.includes(document.body.dataset.view) ? document.body.dataset.view : 'carousel';

async function fetchAllBlocks() {
    const all = [];
    for (let page = 1; ; page++) {
        const res = await fetch(`${API}?per=${PER_PAGE}&page=${page}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(res.status);
        const { contents } = await res.json();
        all.push(...contents);
        if (contents.length < PER_PAGE) break;
    }
    // The API lists blocks oldest-position first; Are.na shows them the other way round.
    return all.reverse();
}

/* ---------- helpers ---------- */

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

function link(href, child) {
    const a = el('a');
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    a.appendChild(child);
    return a;
}

function image(block, size) {
    const img = el('img');
    img.src = block.image[size].url;
    img.alt = block.title || '';
    img.loading = 'lazy';
    return img;
}

const titleOf = block => block.title || block.generated_title || '';
const sourceOf = block => block.source && block.source.url;

// The block's title, linked to its source for links and videos.
function titleNode(block) {
    const text = document.createTextNode(titleOf(block));
    const url = sourceOf(block);
    return url && block.class !== 'Image' ? link(url, text) : text;
}

// Videos uploaded straight to Are.na (e.g. .mp4 files) rather than linked from YouTube / Vimeo.
const isVideoFile = block => block.class === 'Attachment'
    && /^video\//.test((block.attachment && block.attachment.content_type) || '');

// The block's Are.na description, or null if it has none.
function descriptionNode(block) {
    if (!block.description_html || !block.description_html.trim()) return null;
    const desc = el('div', 'archive-description');
    desc.innerHTML = block.description_html;
    return desc;
}

// The picture (or text box) for a block, used by every view.
function visual(block, size) {
    switch (block.class) {
        case 'Image': {
            const img = image(block, size);
            img.classList.add('zoomable');
            img.addEventListener('click', () => openLightbox(block));
            return img;
        }
        case 'Media': {
            // Show the block's image as a thumbnail; play the video in the overlay on click.
            if (!block.image) return null;
            const thumb = el('div', 'archive-thumb');
            thumb.appendChild(image(block, size));
            thumb.appendChild(el('span', 'archive-play', '▶'));
            thumb.addEventListener('click', () => openVideo(block));
            return thumb;
        }
        case 'Link':
            return block.image
                ? link(sourceOf(block), image(block, size))
                : link(sourceOf(block), el('span', 'archive-link-text', titleOf(block) || sourceOf(block)));
        case 'Attachment':
            if (isVideoFile(block)) {
                // Are.na's preview frame (or, without one, the video's own first frame);
                // play it in the overlay on click.
                const thumb = el('div', 'archive-thumb');
                if (block.image) thumb.appendChild(image(block, size));
                else {
                    const still = el('video', 'archive-video-still');
                    still.src = block.attachment.url + '#t=0.1';
                    still.preload = 'metadata';
                    still.muted = true;
                    still.playsInline = true;
                    thumb.appendChild(still);
                }
                thumb.appendChild(el('span', 'archive-play', '▶'));
                thumb.addEventListener('click', () => openVideoFile(block));
                return thumb;
            }
            return link(block.attachment.url,
                block.image ? image(block, size) : el('span', 'archive-link-text', titleOf(block) || block.attachment.file_name));
        case 'Text': {
            const text = el('div', 'archive-text');
            text.innerHTML = block.content_html;
            return text;
        }
        case 'Channel':
            return link(`https://www.are.na/${block.user.slug}/${block.slug}`,
                el('span', 'archive-link-text', block.title));
        default:
            return null;
    }
}

/* ---------- views ---------- */

function renderGrid() {
    if (mobile.matches) return renderGrouped('grid-images', 'display', false);
    const tooltip = el('div', 'carousel-tooltip');
    tooltip.hidden = true;
    container.appendChild(tooltip);
    for (const block of blocks) {
        const pic = visual(block, 'display');
        if (!pic) continue;
        const item = el('figure', 'archive-block');
        item.appendChild(pic);
        // The title and description show in the box that follows the mouse.
        const info = el('div');
        if (titleOf(block) && block.class !== 'Text') info.appendChild(el('p', 'archive-title', titleOf(block)));
        const desc = descriptionNode(block);
        if (desc) info.appendChild(desc);
        if (info.childNodes.length) followMouse(item, info, tooltip);
        container.appendChild(item);
    }
}

// A box that follows the mouse over an item, showing its title and description.
function followMouse(item, info, tooltip) {
    const move = e => {
        const offset = 16;
        const { offsetWidth: w, offsetHeight: h } = tooltip;
        const x = e.clientX + offset + w > window.innerWidth ? e.clientX - offset - w : e.clientX + offset;
        const y = e.clientY + offset + h > window.innerHeight ? e.clientY - offset - h : e.clientY + offset;
        tooltip.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, y)}px)`;
    };
    item.addEventListener('mouseenter', e => {
        tooltip.innerHTML = '';
        for (const child of info.childNodes) tooltip.appendChild(child.cloneNode(true));
        tooltip.hidden = false;
        move(e);
    });
    item.addEventListener('mousemove', move);
    item.addEventListener('mouseleave', () => { tooltip.hidden = true; });
}

// Rows of two where both images are the same height and nothing is cropped:
// each image's share of the row width matches its shape (width ÷ height).
function pairedRows(pics, className) {
    const wrap = el('div', className);
    for (let i = 0; i < pics.length; i += 2) {
        const row = el('div', 'grid-row');
        const pair = pics.slice(i, i + 2);
        for (const pic of pair) {
            const cell = el('div', 'grid-cell');
            cell.appendChild(pic);
            row.appendChild(cell);
        }
        // A lone last image takes half the row, the same as its partner would.
        if (pair.length === 1) row.appendChild(el('div', 'grid-cell'));
        wrap.appendChild(row);

        const cells = [...row.children];
        const img = cells[0].querySelector('img');
        const sizeCell = (cell, image) => {
            if (!image) return;
            const apply = () => { cell.style.flexGrow = image.naturalWidth / image.naturalHeight; };
            image.complete && image.naturalWidth ? apply() : image.addEventListener('load', apply);
        };
        cells.forEach(cell => sizeCell(cell, cell.querySelector('img')));
        if (pair.length === 1) sizeCell(cells[1], img);
    }
    return wrap;
}

// Phone versions of the scroll and grid views: blocks with the same title grouped,
// the title stuck to the top while its images scroll past, description after the images.
// The grid version puts the images in a two-column box and leaves out descriptions.
function renderGrouped(imageWrapClass, size, withDescriptions) {
    for (const group of groupByTitle(blocks)) {
        const section = el('section', 'scroll-group');

        const title = el('h2', 'scroll-title');
        title.appendChild(titleNode(group.find(sourceOf) || group[0]));
        section.appendChild(title);

        const pics = group.map(block => visual(block, size)).filter(Boolean);
        if (imageWrapClass) section.appendChild(pairedRows(pics, imageWrapClass));
        else pics.forEach(pic => section.appendChild(pic));

        const seen = new Set();
        for (const block of withDescriptions ? group : []) {
            const desc = descriptionNode(block);
            if (!desc || seen.has(desc.innerHTML)) continue;
            seen.add(desc.innerHTML);
            section.appendChild(desc);
        }

        container.appendChild(section);
    }
}

function renderCarousel() {
    if (mobile.matches) return renderGrouped(null, 'large', true);
    const track = el('div', 'carousel-track');
    const tooltip = el('div', 'carousel-tooltip');
    tooltip.hidden = true;
    container.appendChild(tooltip);
    for (const block of blocks) {
        const pic = visual(block, 'large');
        if (!pic) continue;
        const item = el('figure', 'archive-block carousel-item');
        item.appendChild(pic);

        // Title and description, shown in the box that follows the mouse.
        const info = el('div');
        if (titleOf(block) && block.class !== 'Text') {
            const title = el('p', 'archive-title');
            title.appendChild(titleNode(block));
            info.appendChild(title);
        }
        const desc = descriptionNode(block);
        if (desc) info.appendChild(desc);
        if (info.childNodes.length) followMouse(item, info, tooltip);

        track.appendChild(item);
    }

    const prev = el('button', 'carousel-prev', '←');
    const next = el('button', 'carousel-next', '→');
    prev.type = next.type = 'button';
    prev.setAttribute('aria-label', 'previous');
    next.setAttribute('aria-label', 'next');
    prev.addEventListener('click', () => stepCarousel(-1));
    next.addEventListener('click', () => stepCarousel(1));

    const controls = el('div', 'carousel-controls');
    controls.append(prev, next);
    container.append(track, controls);
}

// Scroll the carousel to the previous / next item.
function stepCarousel(direction) {
    const track = container.querySelector('.carousel-track');
    if (!track) return;
    const items = [...track.children];
    const left = track.scrollLeft;
    const target = direction > 0
        ? items.find(item => item.offsetLeft - track.offsetLeft > left + 1)
        : items.reverse().find(item => item.offsetLeft - track.offsetLeft < left - 1);
    if (target) track.scrollTo({ left: target.offsetLeft - track.offsetLeft, behavior: 'smooth' });
}

// Blocks with the same title share one line, in the order the title first appears.
function groupByTitle(blocks) {
    const groups = new Map();
    blocks.forEach((block, i) => {
        const key = titleOf(block).trim().toLowerCase() || `untitled-${i}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(block);
    });
    return [...groups.values()];
}

// The first two sentences of a text, with "..." if there's more.
function excerptOf(text) {
    if (!text) return '';
    const sentences = text.match(/[^.!?]+[.!?]+["'”’)]*\s*/g) || [];
    const short = sentences.slice(0, 2).join('').trim();
    if (!short || short.length >= text.length) return text;
    return short + '...';
}

function renderList() {
    const list = el('ol', 'archive-list');
    for (const group of (GROUP_LIST ? groupByTitle(blocks) : blocks.map(block => [block]))) {
        const item = el('li', 'list-item');

        // Every image with this title, side by side above the text.
        const thumbs = el('div', 'list-thumbs');
        for (const block of group) {
            const pic = block.class === 'Text' ? null : visual(block, 'thumb');
            if (pic) thumbs.appendChild(pic);
        }
        if (thumbs.childNodes.length) item.appendChild(thumbs);

        const body = el('div', 'list-body');
        const title = el('p', 'archive-title');
        title.appendChild(titleNode(group.find(sourceOf) || group[0]));
        body.appendChild(title);

        // Each distinct description (or text block) once.
        const seen = new Set();
        for (const block of group) {
            const desc = block.class === 'Text' ? visual(block) : descriptionNode(block);
            if (!desc || seen.has(desc.innerHTML)) continue;
            seen.add(desc.innerHTML);
            body.appendChild(desc);
        }
        item.appendChild(body);

        // Collapsed, a row shows only its title and the first couple of sentences;
        // clicking it opens the full row (and clicking again closes it).
        const full = [...body.querySelectorAll('.archive-description, .archive-text')]
            .map(d => d.textContent.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ');
        const excerpt = excerptOf(full);
        if (excerpt) body.insertBefore(el('p', 'list-excerpt', excerpt), title.nextSibling);
        item.classList.add('collapsed');
        item.addEventListener('click', e => {
            if (e.target.closest('a, .zoomable, .archive-thumb')) return;
            item.classList.toggle('collapsed');
        });

        list.appendChild(item);
    }
    container.appendChild(list);
}

function render() {
    container.innerHTML = '';
    container.className = 'view-' + view;
    ({ carousel: renderCarousel, grid: renderGrid, list: renderList })[view]();
    document.querySelectorAll('#archive-views button').forEach(button => {
        button.setAttribute('aria-pressed', button.dataset.view === view);
    });
}

document.querySelectorAll('#archive-views button').forEach(button => {
    button.addEventListener('click', () => {
        view = button.dataset.view;
        if (allBlocks.length) render();
    });
});

// Switch between the phone and desktop scroll view when the screen size changes.
mobile.addEventListener('change', () => { if (allBlocks.length && view !== 'list') render(); });

/* ---------- city filter ---------- */

// Clicking a city toggles it on or off; with any on, only their blocks show. None on shows everything.
const filterBar = document.getElementById('archive-filters');
const pickedCities = new Set();

// The city a block's description starts with, or '' if it has none.
function cityOf(block) {
    return (block.description || '').split(',')[0].replace(/\(.*\)/, '').trim();
}

function applyFilter() {
    blocks = pickedCities.size ? allBlocks.filter(b => pickedCities.has(cityOf(b))) : allBlocks;
}

function renderFilters() {
    if (!filterBar) return;
    const cities = [...new Set(allBlocks.map(cityOf).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    filterBar.innerHTML = '';
    cities.forEach((city, i) => {
        if (i) filterBar.appendChild(document.createTextNode(', '));
        const button = el('button', null, city);
        button.type = 'button';
        button.setAttribute('aria-pressed', 'false');
        button.addEventListener('click', () => {
            pickedCities.has(city) ? pickedCities.delete(city) : pickedCities.add(city);
            button.setAttribute('aria-pressed', pickedCities.has(city));
            applyFilter();
            render();
        });
        filterBar.appendChild(button);
    });
    filterBar.hidden = !cities.length;

    // On phones the city list sticks to the top of the screen and the view options stick
    // just below it, so the page keeps track of how tall the list is (it can wrap).
    new ResizeObserver(() => {
        document.body.style.setProperty('--filters-height', filterBar.offsetHeight + 'px');
    }).observe(filterBar);
}

// Underline the saved view right away, before the blocks have loaded.
document.querySelectorAll('#archive-views button').forEach(button => {
    button.setAttribute('aria-pressed', button.dataset.view === view);
});

/* ---------- lightbox ---------- */

// Click an image or video to see it large; click the X, click outside it or press Escape to close.
// Images that share a title can be stepped through with the arrows or the arrow keys.
const lightbox = document.getElementById('lightbox');
const lightboxContent = lightbox.querySelector('.lightbox-content');

function showLightbox(node, block) {
    lightboxContent.innerHTML = '';
    lightboxContent.appendChild(node);
    // Title and description underneath.
    const caption = lightbox.querySelector('.lightbox-caption');
    caption.innerHTML = '';
    if (titleOf(block)) caption.appendChild(el('p', 'archive-title', titleOf(block)));
    const desc = descriptionNode(block);
    if (desc) caption.appendChild(desc);
    lightbox.hidden = false;
    document.documentElement.style.overflow = 'hidden'; // keep the page behind still
}
function closeLightbox() {
    lightbox.hidden = true;
    lightboxPrev.hidden = lightboxNext.hidden = lightboxCount.hidden = true;
    lightboxGroup = [];
    document.documentElement.style.overflow = '';
    lightboxContent.innerHTML = ''; // stops any playing video
}

// The images that share a title with the one clicked, so the popup can step through them.
let lightboxGroup = [];
let lightboxIndex = 0;
const lightboxPrev = lightbox.querySelector('.lightbox-prev');
const lightboxNext = lightbox.querySelector('.lightbox-next');
const lightboxCount = lightbox.querySelector('.lightbox-count');

function openLightbox(block) {
    const key = titleOf(block).trim().toLowerCase();
    lightboxGroup = key
        ? blocks.filter(b => b.class === 'Image' && titleOf(b).trim().toLowerCase() === key)
        : [block];
    lightboxIndex = Math.max(0, lightboxGroup.indexOf(block));
    showLightboxImage();
}

function showLightboxImage() {
    const block = lightboxGroup[lightboxIndex];
    const img = el('img');
    img.src = block.image.large.url;
    img.alt = block.title || '';
    showLightbox(img, block);
    const many = lightboxGroup.length > 1;
    lightboxPrev.hidden = lightboxNext.hidden = lightboxCount.hidden = !many;
    lightboxCount.textContent = `${lightboxIndex + 1} / ${lightboxGroup.length}`;
}

// Step to the previous / next image with the same title, wrapping round at the ends.
function stepLightbox(direction) {
    if (lightboxGroup.length < 2) return;
    lightboxIndex = (lightboxIndex + direction + lightboxGroup.length) % lightboxGroup.length;
    showLightboxImage();
}
lightboxPrev.addEventListener('click', () => stepLightbox(-1));
lightboxNext.addEventListener('click', () => stepLightbox(1));

function openVideo(block) {
    const url = sourceOf(block) || '';
    const vimeo = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    const youtube = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]+)/);
    const src = vimeo ? `https://player.vimeo.com/video/${vimeo[1]}?autoplay=1`
              : youtube ? `https://www.youtube.com/embed/${youtube[1]}?autoplay=1`
              : null;
    if (!src) { window.open(url, '_blank', 'noopener'); return; }

    const frame = el('div', 'lightbox-video');
    const iframe = el('iframe');
    iframe.src = src;
    iframe.allow = 'autoplay; fullscreen; picture-in-picture';
    iframe.allowFullscreen = true;
    frame.appendChild(iframe);
    lightboxGroup = [];
    lightboxPrev.hidden = lightboxNext.hidden = lightboxCount.hidden = true;
    showLightbox(frame, block);
}

// A video uploaded to Are.na, played in the overlay.
function openVideoFile(block) {
    const video = el('video', 'lightbox-file-video');
    video.src = block.attachment.url;
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    lightboxGroup = [];
    lightboxPrev.hidden = lightboxNext.hidden = lightboxCount.hidden = true;
    showLightbox(video, block);
}

lightbox.addEventListener('click', e => { if (!e.target.closest('.lightbox-video, .lightbox-file-video, .lightbox-caption, .lightbox-prev, .lightbox-next')) closeLightbox(); });
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeLightbox();
    else if (!lightbox.hidden && e.key === 'ArrowRight') stepLightbox(1);
    else if (!lightbox.hidden && e.key === 'ArrowLeft') stepLightbox(-1);
    else if (lightbox.hidden && view === 'carousel' && e.key === 'ArrowRight') stepCarousel(1);
    else if (lightbox.hidden && view === 'carousel' && e.key === 'ArrowLeft') stepCarousel(-1);
});

/* ---------- load ---------- */

fetchAllBlocks()
    .then(result => { allBlocks = result; applyFilter(); renderFilters(); render(); })
    .catch(err => {
        console.error('Could not load the channel:', err);
        document.getElementById('archive-status').textContent = 'This page could not be loaded right now.';
    });
