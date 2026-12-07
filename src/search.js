// Search by name or ISO code. The explorer also lets users browse and select regions.
import { STATE } from './config.js';
import iso2 from './iso2.json';

export function countryFlagUrl(iso) {
    const code = iso2[iso];
    return code ? `https://flagcdn.com/w40/${code.toLowerCase()}.png` : null;
}

function locationIcon(item) {
    const url = countryFlagUrl(item.iso);
    const shape = item.id === 'Global'
        ? '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>'
        : '<path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>';
    return `<span class="scope-option-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">${shape}</svg>${url ? `<img alt="" src="${url}" loading="lazy">` : ''}</span>`;
}

// Official UN names carry accents and typographic apostrophes ("Côte d’Ivoire"): match without them
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’‘`]/g, "'").toLowerCase();

export function initSearch(inputId, listId, onPick, { regions, onRegion, toggle, popover, selected } = {}) {
    const input = document.getElementById(inputId), list = document.getElementById(listId);
    const regionItems = (regions || []).map((id) => {
        const name = id === 'Global' ? 'World' : id;
        return { id, name, key: fold(name) };
    });
    let items = [], at = -1, economies = null;
    const index = () => Object.entries(STATE.countries)
        .filter(([iso]) => STATE.walls[iso] || STATE.tariffs[iso] || STATE.water[iso])
        .map(([iso, c]) => ({ iso, name: c.name, key: fold(c.name), region: c.region || '' }))
        .sort((a, b) => a.name.localeCompare(b.name));
    const isOpen = () => !list.classList.contains('hidden');
    const setOpen = (open) => {
        list.classList.toggle('hidden', !open);
        input.setAttribute('aria-expanded', String(open));
        toggle?.setAttribute('aria-expanded', String(open));
        popover?.classList.toggle('hidden', !open);
    };
    const close = (returnFocus = false) => {
        setOpen(false);
        input.removeAttribute('aria-activedescendant');
        at = -1;
        if (regions) input.value = '';
        if (returnFocus) toggle?.focus({ preventScroll: true });
    };
    const highlight = (next, scroll = false) => {
        list.querySelector('.on')?.classList.remove('on');
        list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
        at = next;
        const option = document.getElementById(`${listId}-option-${at}`);
        if (!option) {
            input.removeAttribute('aria-activedescendant');
            return;
        }
        option.classList.add('on');
        option.setAttribute('aria-selected', 'true');
        if (regions) input.setAttribute('aria-activedescendant', option.id);
        if (scroll) option.scrollIntoView({ block: 'nearest' });
    };
    const find = (options, query) => {
        const starts = options.filter(it => it.key.startsWith(query));
        const other = options.filter(it => !it.key.startsWith(query) && (it.key.includes(query) || it.iso?.toLowerCase() === query));
        return [...starts, ...other];
    };
    const draw = () => {
        const q = fold(input.value.trim());
        if (!q && !regions) { close(); return; }
        economies ||= index();
        const matchingRegions = find(regionItems, q);
        const world = matchingRegions.find(it => it.id === 'Global');
        const otherRegions = matchingRegions.filter(it => it.id !== 'Global');
        const matches = q ? find(economies, q).slice(0, 8) : economies;
        items = [...(world ? [world] : []), ...otherRegions, ...matches];
        const current = selected?.();
        const row = (it, i) => `<li id="${listId}-option-${i}" role="option" data-option="${i}"${it.iso ? ` data-iso="${it.iso}"` : ''}${current === (it.id || it.iso) ? ' aria-current="true"' : ''} aria-selected="false">
            <span class="scope-option-name">${toggle ? locationIcon(it) : ''}<span>${it.name}</span></span>${it.region ? `<small>${it.region}</small>` : ''}</li>`;
        const group = (name, rows) => rows.length ? `<li role="presentation" class="scope-group">
            <div aria-hidden="true">${name}</div><ul role="group" aria-label="${name}">${rows.join('')}</ul></li>` : '';
        const regionRows = otherRegions.map((it, i) => row(it, i + Number(Boolean(world))));
        const worldRow = world ? row(world, 0) : '';
        const economyRows = matches.map((it, i) => row(it, i + matchingRegions.length));
        list.innerHTML = (regions ? worldRow + group('Regions', regionRows) + group('Countries and territories', economyRows) : economyRows.join(''))
            || `<li class="none" role="presentation">${regions ? 'No matching region or country' : 'No economy of that name'}</li>`;
        setOpen(true);
        list.scrollTop = 0;
        highlight(q && items.length ? 0 : -1);
    };
    const pick = (item) => {
        close(Boolean(toggle));
        input.value = '';
        if (item.iso) onPick(item.iso);
        else onRegion(item.id);
        if (!regions) input.blur();
    };
    input.addEventListener('input', draw);
    if (toggle) {
        const open = (focusInput) => {
            draw();
            if (focusInput) input.focus({ preventScroll: true });
        };
        toggle.addEventListener('click', (e) => {
            if (isOpen()) close(true);
            else open(e.detail === 0 || window.matchMedia('(pointer: fine)').matches);
        });
        toggle.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                open(true);
            } else if (e.key === 'Escape' && isOpen()) {
                e.stopPropagation();
                close(true);
            }
        });
        const dismissOutside = (e) => {
            if (isOpen() && !toggle.contains(e.target) && !popover.contains(e.target)) close();
        };
        document.addEventListener('pointerdown', dismissOutside);
        document.addEventListener('focusin', dismissOutside);
    }
    input.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!isOpen()) {
                if (!regions) return;
                draw();
            }
            e.preventDefault();
            if (items.length) highlight(Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1))), true);
        } else if (!isOpen()) return;
        else if (e.key === 'Enter' && items[at]) { e.preventDefault(); pick(items[at]); }
        else if (e.key === 'Escape') { e.stopPropagation(); close(Boolean(toggle)); }
    });
    list.addEventListener('error', (e) => {
        if (e.target.matches?.('.scope-option-icon img')) e.target.remove();
    }, true);
    list.addEventListener('mousedown', (e) => {
        if (e.target.closest('[data-option]')) e.preventDefault();
    });
    list.addEventListener('click', (e) => {
        const option = e.target.closest('[data-option]');
        if (option) pick(items[option.dataset.option]);
    });
    if (!toggle) input.addEventListener('blur', () => setTimeout(() => {
        if (document.activeElement !== input) close();
    }, 120));
}
