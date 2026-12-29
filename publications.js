// Shared by writing.html and talks.html: lists an Are.na channel by year.
// Each page names its channel on its <body>: data-channel="…" (the last part of its Are.na address).
//
// Each piece is a block in the channel. Its title ends with the year in brackets,
// e.g. "In Favor of The Small Archive (2026)", or "(Upcoming)" for work not out yet.
// Its description is the citation; a paragraph starting "Abstract:" and every paragraph after it
// become the abstract, shown when "abstract" is clicked. Files get a "download" link, videos a "watch" link,
// and web pages (or images and texts with a source address) a "link".
const CHANNEL = document.body.dataset.channel;
const API = `https://api.are.na/v2/channels/${CHANNEL}/contents`;
const PER_PAGE = 100;
const list = document.getElementById('writing-list');

async function fetchAllBlocks() {
    const all = [];
    for (let page = 1; ; page++) {
        const res = await fetch(`${API}?per=${PER_PAGE}&page=${page}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(res.status);
        const { contents } = await res.json();
        all.push(...contents);
        if (contents.length < PER_PAGE) break;
    }
    return all;
}

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
}

// "Title (2024)" → { title: "Title", year: "2024" }; "(Upcoming)" → year "Forthcoming".
function splitTitle(raw) {
    const match = raw.match(/^(.*?)\s*\((\d{4}|upcoming|forthcoming)\)\s*$/i);
    if (!match) return { title: raw, year: '' };
    return { title: match[1], year: /^\d{4}$/.test(match[2]) ? match[2] : 'Forthcoming' };
}

// Forthcoming first, then newest to oldest; same year keeps the channel's order.
const rank = year => year === 'Forthcoming' ? Infinity : Number(year) || 0;

function linkTo(href, text) {
    const a = el('a', null, text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
}

// One piece: title, citation and abstract in the middle, its links stacked on the right.
function entryNode(block) {
    const { title } = splitTitle(block.title || block.generated_title || '');
    const item = el('li', 'writing-entry');
    const main = el('div', 'writing-main');
    main.appendChild(el('p', 'writing-title', title));
    item.appendChild(main);

    // The description: citation paragraphs as they are; from the "Abstract:" paragraph on, held back.
    const desc = document.createElement('div');
    desc.innerHTML = block.description_html || '';
    desc.querySelectorAll('a').forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
    let abstract = null;
    for (const p of [...desc.children]) {
        if (!abstract && /^\s*abstract\s*:/i.test(p.textContent)) abstract = document.createElement('div');
        if (abstract) abstract.appendChild(p);
    }
    if (desc.textContent.trim()) {
        desc.className = 'writing-citation';
        main.appendChild(desc);
    }

    const links = el('div', 'writing-links');
    const source = block.source && block.source.url;
    if (block.class === 'Attachment' && block.attachment) links.appendChild(linkTo(block.attachment.url, 'download ↓'));
    else if (block.class === 'Media' && source) links.appendChild(linkTo(source, 'watch →'));
    else if (source) links.appendChild(linkTo(source, 'link →'));
    if (abstract) {
        const toggle = el('button', 'writing-abstract-toggle', 'abstract +');
        toggle.type = 'button';
        toggle.setAttribute('aria-expanded', 'false');
        abstract.className = 'writing-abstract';
        abstract.hidden = true;
        toggle.addEventListener('click', () => {
            abstract.hidden = !abstract.hidden;
            toggle.setAttribute('aria-expanded', !abstract.hidden);
            toggle.textContent = abstract.hidden ? 'abstract +' : 'abstract −';
        });
        links.appendChild(toggle);
    }
    if (abstract) main.appendChild(abstract);
    item.appendChild(links);
    return item;
}

// A year (or "Forthcoming") on the left, with every piece from that year beside it.
function groupNode(year, blocks) {
    const group = el('li', 'writing-group');
    group.appendChild(el('p', 'writing-year', year));
    const entries = el('ol', 'writing-entries');
    blocks.forEach(block => entries.appendChild(entryNode(block)));
    group.appendChild(entries);
    return group;
}

fetchAllBlocks()
    .then(blocks => {
        list.innerHTML = '';
        const groups = new Map();
        blocks
            .map((block, i) => ({ block, i, year: splitTitle(block.title || '').year }))
            .sort((a, b) => rank(b.year) - rank(a.year) || a.i - b.i)
            .forEach(({ block, year }) => {
                if (!groups.has(year)) groups.set(year, []);
                groups.get(year).push(block);
            });
        groups.forEach((blocks, year) => list.appendChild(groupNode(year, blocks)));
    })
    .catch(err => {
        console.error('Could not load the channel:', err);
        list.innerHTML = '<li class="writing-status">This page could not be loaded right now.</li>';
    });
