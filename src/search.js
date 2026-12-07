// Search by name or ISO code. The explorer also lets users browse and select regions.
import { STATE } from './config.js';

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
        const matches = q ? find(economies, q).slice(0, 8) : economies;
        items = [...matchingRegions, ...matches];
        const current = selected?.();
        const row = (it, i) => `<li id="${listId}-option-${i}" role="option" data-option="${i}"${it.iso ? ` data-iso="${it.iso}"` : ''}${current === (it.id || it.iso) ? ' aria-current="true"' : ''} aria-selected="false">
            <span>${it.name}</span>${it.region ? `<small>${it.region}</small>` : ''}</li>`;
        const group = (name, rows) => rows.length ? `<li role="presentation" class="scope-group">
            <div aria-hidden="true">${name}</div><ul role="group" aria-label="${name}">${rows.join('')}</ul></li>` : '';
        const economyRows = matches.map((it, i) => row(it, i + matchingRegions.length));
        list.innerHTML = (regions ? group('Regions', matchingRegions.map(row)) + group('Countries and territories', economyRows) : economyRows.join(''))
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
