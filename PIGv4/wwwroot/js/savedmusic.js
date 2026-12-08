// Saved Music — your saved home page selections plus music other users share (navbar dropdown).
// Buttons are sml reactive buttons (SRBs). Sections: yours first (open), then one per sharing user
// (collapsed, only one open at a time). Each section has its own sort toggle.
var savedMusic = {
    _data: null,
    _openOther: null,       // ownerId of the one other user's section that is open
    _mineOpen: true,
    get onHome() { return !!document.getElementById('homeFilterGenPlaylists'); },

    init() {
        if (!document.getElementById('savedMusicMenu')) return;
        var saveBtn = document.getElementById('savedMusicSaveBtn');
        if (saveBtn) saveBtn.addEventListener('click', () => this.saveCurrent());
        this.load();
    },

    // ── Sort per section ────────────────────────────────────────────
    sortKey(sectionKey) { return 'pigSavedMusicSort:' + sectionKey; },
    sortMode(sectionKey) {
        try { return localStorage.getItem(this.sortKey(sectionKey)) === 'chrono' ? 'chrono' : 'alpha'; } catch (e) { return 'alpha'; }
    },
    toggleSort(sectionKey) {
        var next = this.sortMode(sectionKey) === 'alpha' ? 'chrono' : 'alpha';
        try { localStorage.setItem(this.sortKey(sectionKey), next); } catch (e) { }
        this.render('sort-' + sectionKey);
    },
    sorted(items, sectionKey) {
        var list = items.slice();
        if (this.sortMode(sectionKey) === 'alpha') list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        else list.sort((a, b) => new Date(b.created) - new Date(a.created));
        return list;
    },

    // ── Data ───────────────────────────────────────────────────────
    async load(focusKey) {
        try {
            var r = await fetch('/SavedMusic/List');
            if (!r.ok) return;
            this._data = await r.json();
        } catch (e) { return; }
        this.render(focusKey);
    },
    get _items() { return (this._data && this._data.mine) || []; },

    async post(url, body) {
        try {
            var r = await fetch(url, {
                method: 'POST',
                headers: body ? { 'Content-Type': 'application/json' } : {},
                body: body ? JSON.stringify(body) : undefined
            });
            var data = {};
            try { data = await r.json(); } catch (e) { }
            if (!r.ok) return { error: data.error || 'Something went wrong (HTTP ' + r.status + ').' };
            return data;
        } catch (e) { return { error: 'Network error. Please try again.' }; }
    },

    status(message, ok) {
        var el = document.getElementById('savedMusicStatus');
        if (!el) { if (!ok) alert(message); return; }
        el.className = 'small px-1 ' + (ok ? 'text-success' : 'text-danger');
        el.textContent = message;
        clearTimeout(this._statusTimer);
        this._statusTimer = setTimeout(() => { el.textContent = ''; }, ok ? 4000 : 9000);
    },

    // ── Rendering ──────────────────────────────────────────────────
    srb(opts) {
        var b = document.createElement('sml-reactive-button');
        b.className = 'btn btn-sm ' + opts.cls;
        b.dataset.icon = opts.icon;
        b.dataset.text = opts.text;
        if (opts.iconOnly) b.dataset.iconOnly = 'true';
        if (opts.key) b.dataset.focusKey = opts.key;
        b.title = opts.title || opts.text;
        if (opts.expanded !== undefined) {
            b.setAttribute('aria-expanded', opts.expanded ? 'true' : 'false');
            b.setAttribute('aria-controls', opts.controls);
        }
        b.addEventListener('click', e => { e.stopPropagation(); opts.onClick(); });
        return b;
    },

    sortButton(sectionKey, who) {
        var alpha = this.sortMode(sectionKey) === 'alpha';
        return this.srb({
            cls: 'btn-DimGray', iconOnly: true, key: 'sort-' + sectionKey,
            icon: alpha ? 'bi bi-sort-alpha-down' : 'bi bi-clock-history',
            text: 'Sort ' + who + ': ' + (alpha ? 'Alphabetical (click for Chronological)' : 'Chronological, newest first (click for Alphabetical)'),
            onClick: () => this.toggleSort(sectionKey)
        });
    },

    section(opts) {
        var wrap = document.createElement('div');
        wrap.className = 'saved-music-section';
        var head = document.createElement('div');
        head.className = 'saved-music-head';
        var listId = 'savedMusicList-' + opts.key;
        head.appendChild(this.srb({
            cls: opts.headCls, key: 'head-' + opts.key,
            icon: opts.open ? 'bi bi-chevron-down' : 'bi bi-chevron-right',
            text: opts.title + ' (' + opts.items.length + ')',
            title: (opts.open ? 'Hide ' : 'Show ') + opts.title,
            expanded: opts.open, controls: listId,
            onClick: opts.onToggle
        }));
        head.appendChild(this.sortButton(opts.key, opts.title));
        wrap.appendChild(head);
        var list = document.createElement('div');
        list.id = listId;
        list.setAttribute('role', 'group');
        list.setAttribute('aria-label', opts.title);
        if (!opts.open) list.hidden = true;
        if (opts.open) {
            var items = this.sorted(opts.items, opts.key);
            if (!items.length) {
                var none = document.createElement('div');
                none.className = 'small text-muted ps-3 py-1';
                none.textContent = opts.empty;
                list.appendChild(none);
            }
            items.forEach(item => list.appendChild(opts.row(item)));
        }
        wrap.appendChild(list);
        return wrap;
    },

    myRow(item) {
        var row = document.createElement('div');
        row.className = 'saved-music-item';
        row.appendChild(this.srb({
            cls: 'btn-link text-dark saved-music-play', key: 'play-' + item.id,
            icon: 'bi bi-play-circle', text: item.name, title: 'Play ' + item.name,
            onClick: () => this.recall(item.id)
        }));
        if (item.copyOf !== null && item.copyOf !== undefined) {
            var badge = document.createElement('span');
            badge.className = 'badge bg-secondary saved-music-copy-badge';
            badge.textContent = 'copy';
            badge.title = item.copyOf ? 'Copy of ' + item.copyOf + "'s music" : 'Copy of shared music';
            row.appendChild(badge);
        }
        var share;
        if (!item.isShared) share = { cls: 'btn-SteelBlue', icon: 'bi bi-share', text: 'Share ' + item.name, title: 'Share This Music' };
        else if (item.isBackup) share = { cls: 'btn-DarkCyan', icon: 'bi bi-share-fill', text: 'Stop sharing ' + item.name, title: 'Shared as a backup: everyone sees it if the original stops being shared. Click to stop sharing.' };
        else share = { cls: 'btn-Teal', icon: 'bi bi-share-fill', text: 'Stop sharing ' + item.name, title: 'Shared with everyone. Click to Stop Sharing.' };
        share.iconOnly = true; share.key = 'share-' + item.id;
        share.onClick = () => this.setShare(item, !item.isShared);
        row.appendChild(this.srb(share));
        row.appendChild(this.srb({
            cls: 'btn-Crimson', iconOnly: true, key: 'del-' + item.id,
            icon: 'bi bi-trash', text: 'Delete ' + item.name, title: 'Delete This Music',
            onClick: () => this.remove(item, false)
        }));
        return row;
    },

    otherRow(owner, item) {
        var row = document.createElement('div');
        row.className = 'saved-music-item';
        row.appendChild(this.srb({
            cls: 'btn-link text-dark saved-music-play', key: 'play-' + item.id,
            icon: 'bi bi-play-circle', text: item.name, title: 'Play ' + owner.ownerName + "'s " + item.name,
            onClick: () => this.recall(item.id)
        }));
        row.appendChild(this.srb({
            cls: 'btn-SteelBlue', iconOnly: true, key: 'copy-' + item.id,
            icon: 'bi bi-files', text: 'Copy ' + item.name + ' to My Music', title: 'Copy to My Music',
            onClick: () => this.copy(item)
        }));
        if (this._data.isAdmin) {
            row.appendChild(this.srb({
                cls: 'btn-DarkOrange', iconOnly: true, key: 'unshare-' + item.id,
                icon: 'bi bi-slash-circle', text: 'Stop sharing ' + owner.ownerName + "'s " + item.name + ' (admin)',
                title: 'Stop Sharing (admin)',
                onClick: () => this.adminUnshare(owner, item)
            }));
            row.appendChild(this.srb({
                cls: 'btn-Crimson', iconOnly: true, key: 'del-' + item.id,
                icon: 'bi bi-trash', text: 'Delete ' + owner.ownerName + "'s " + item.name + ' (admin)',
                title: 'Delete This Music (admin)',
                onClick: () => this.remove(item, true, owner)
            }));
        }
        return row;
    },

    render(focusKey) {
        var host = document.getElementById('savedMusicSections');
        if (!host || !this._data) return;
        host.innerHTML = '';
        var d = this._data;
        host.appendChild(this.section({
            key: 'mine', title: d.me.name || 'My Music', headCls: 'btn-Maroon',
            items: d.mine, open: this._mineOpen,
            empty: 'No saved music yet. Use Save Music above.',
            onToggle: () => { this._mineOpen = !this._mineOpen; this.render('head-mine'); },
            row: item => this.myRow(item)
        }));
        if (this._openOther !== null && !d.shared.some(o => o.ownerId === this._openOther)) this._openOther = null;
        d.shared.forEach(owner => {
            var key = 'u' + owner.ownerId;
            host.appendChild(this.section({
                key: key, title: owner.ownerName, headCls: 'btn-Navy',
                items: owner.items, open: this._openOther === owner.ownerId,
                empty: 'Nothing shared.',
                onToggle: () => {
                    // Only one other user's music is open at a time
                    this._openOther = this._openOther === owner.ownerId ? null : owner.ownerId;
                    this.render('head-' + key);
                },
                row: item => this.otherRow(owner, item)
            }));
        });
        if (focusKey) {
            var el = host.querySelector('[data-focus-key="' + focusKey + '"]');
            if (el) setTimeout(() => el.focus(), 0);
        }
    },

    /// Switch to the home page without reloading (music keeps playing); falls back to a page load.
    goHome(url) {
        if (window.pigNav) pigNav.open(url);
        else { this.closeMenu(); window.location.href = url; }
    },
    closeMenu() {
        var t = document.getElementById('savedMusicToggle');
        if (t && window.bootstrap) bootstrap.Dropdown.getOrCreateInstance(t).hide();
    },

    // ── Actions ────────────────────────────────────────────────────
    currentSelections() {
        var p = pigPlayer;
        return {
            playlists: p.getChecked('homeFilterGenPlaylists'),
            folders: p.getChecked('homeFilterFolders'),
            genres: p.getChecked('homeFilterGenres'),
            artists: p.getChecked('homeFilterArtists'),
            pickedSongIds: Array.from(p.pickedSongIds || []),
            shuffle: !!p.shuffle,
            repeatMode: p.repeatMode || 'off'
        };
    },
    suggestName(sel) {
        var labels = [];
        document.querySelectorAll('#homeFilterGenPlaylists input:checked').forEach(cb => labels.push(cb.parentElement.textContent.trim()));
        labels = labels.concat(sel.genres, sel.artists, sel.folders);
        if (labels.length === 0 && sel.pickedSongIds.length) return sel.pickedSongIds.length + ' picked songs';
        var name = labels.slice(0, 3).join(', ');
        if (labels.length > 3) name += ' +' + (labels.length - 3) + ' more';
        return name.slice(0, 100);
    },
    async saveCurrent() {
        if (!this.onHome) { this.goHome('/?saveMusic=1'); return; }
        var sel = this.currentSelections();
        var empty = !sel.playlists.length && !sel.folders.length && !sel.genres.length && !sel.artists.length && !sel.pickedSongIds.length;
        if (empty) { this.status('Select some music first, then save it.', false); return; }
        var name = prompt('Name for this music selection:', this.suggestName(sel));
        if (name === null) return;
        name = name.trim().slice(0, 100);
        if (!name) return;
        var existing = this._items.find(i => i.name.toLowerCase() === name.toLowerCase());
        if (existing && !confirm('"' + existing.name + '" already exists. Replace it?' + (existing.isShared ? ' Everyone you share it with gets the new version.' : ''))) return;
        var res = await this.post('/SavedMusic/Save', { name: name, selections: sel });
        if (res.error) { this.status(res.error, false); return; }
        this._mineOpen = true;
        this.status('Saved "' + name + '".', true);
        await this.load('play-' + res.id);
    },
    async setShare(item, share) {
        var res = await this.post('/SavedMusic/Share', { id: item.id, share: share });
        if (res.error) { this.status(res.error, false); return; }
        this.status(res.message, true);
        await this.load('share-' + item.id);
    },
    async adminUnshare(owner, item) {
        if (!confirm('Stop sharing ' + owner.ownerName + '\'s "' + item.name + '"? It stays in their own list.')) return;
        var res = await this.post('/SavedMusic/Share', { id: item.id, share: false });
        if (res.error) { this.status(res.error, false); return; }
        this.status(res.message, true);
        await this.load('head-u' + owner.ownerId);
    },
    async copy(item) {
        var res = await this.post('/SavedMusic/Copy', { id: item.id });
        if (res.error) { this.status(res.error, false); return; }
        this._mineOpen = true;
        this.status('Copied to your music as "' + res.name + '".', true);
        await this.load('play-' + res.id);
    },
    async remove(item, isAdmin, owner) {
        var msg = isAdmin
            ? 'Delete ' + owner.ownerName + '\'s "' + item.name + '" permanently? This removes it from their list too.'
            : 'Delete saved music "' + item.name + '"?' + (item.isShared ? ' It stops being shared.' : '');
        if (!confirm(msg)) return;
        var res = await this.post('/SavedMusic/Delete?id=' + item.id);
        if (res.error) { this.status(res.error, false); return; }
        this.status('Deleted "' + item.name + '".', true);
        await this.load(isAdmin ? 'head-u' + owner.ownerId : 'head-mine');
    },
    async recall(id) {
        if (!this.onHome) { this.goHome('/?savedMusic=' + encodeURIComponent(id)); return; }
        this.closeMenu();
        var sel;
        try {
            var r = await fetch('/SavedMusic/Get?id=' + id);
            if (!r.ok) { alert('That saved music is no longer available.'); await this.load(); return; }
            sel = await r.json();
        } catch (e) { alert('Could not load saved music.'); return; }
        await pigPlayer.applySavedSelections(sel);
    },
    // Called by pigPlayer once the home page filters have loaded
    async onHomeReady() {
        var params = new URLSearchParams(window.location.search);
        var id = params.get('savedMusic');
        var save = params.get('saveMusic');
        if (!id && !save) return;
        history.replaceState(null, '', window.location.pathname);
        if (id) await this.recall(id);
        else if (save) await this.saveCurrent();
    }
};
document.addEventListener('DOMContentLoaded', () => savedMusic.init());
