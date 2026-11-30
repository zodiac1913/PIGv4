// Saved Music — named snapshots of the home page selections (navbar dropdown)
var savedMusic = {
    _items: [],
    _sortKey: 'pigSavedMusicSort',
    // Selections live on the home page; elsewhere we send the user there.
    get onHome() { return !!document.getElementById('homeFilterGenPlaylists'); },
    init() {
        if (!document.getElementById('savedMusicMenu')) return;
        this.updateSortButton();
        this.load();
    },
    get sortMode() {
        try { return localStorage.getItem(this._sortKey) === 'chrono' ? 'chrono' : 'alpha'; } catch (e) { return 'alpha'; }
    },
    toggleSort() {
        var next = this.sortMode === 'alpha' ? 'chrono' : 'alpha';
        try { localStorage.setItem(this._sortKey, next); } catch (e) { }
        this.updateSortButton();
        this.render();
    },
    updateSortButton() {
        var btn = document.getElementById('savedMusicSortBtn');
        if (!btn) return;
        var alpha = this.sortMode === 'alpha';
        btn.innerHTML = '<i class="bi ' + (alpha ? 'bi-sort-alpha-down' : 'bi-clock-history') + '" aria-hidden="true"></i>';
        var label = alpha ? 'Saved Music sorted alphabetically. Switch to chronological' : 'Saved Music sorted chronologically, newest first. Switch to alphabetical';
        btn.title = alpha ? 'Sort: Alphabetical (click for Chronological)' : 'Sort: Chronological (click for Alphabetical)';
        btn.setAttribute('aria-label', label);
    },
    async load() {
        try {
            var r = await fetch('/SavedMusic/List');
            if (!r.ok) return;
            this._items = await r.json();
        } catch (e) { this._items = []; }
        this.render();
    },
    render() {
        var menu = document.getElementById('savedMusicMenu');
        if (!menu) return;
        menu.querySelectorAll('.saved-music-entry').forEach(li => li.remove());
        var empty = document.getElementById('savedMusicEmpty');
        if (empty) empty.style.display = this._items.length ? 'none' : '';
        var items = this._items.slice();
        if (this.sortMode === 'alpha') items.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
        else items.sort((a, b) => new Date(b.created) - new Date(a.created));
        items.forEach(item => {
            var li = document.createElement('li');
            li.className = 'saved-music-entry saved-music-item';
            var play = document.createElement('button');
            play.type = 'button';
            play.className = 'dropdown-item';
            play.textContent = item.name;
            play.title = 'Play ' + item.name;
            play.addEventListener('click', () => this.recall(item.id));
            var del = document.createElement('button');
            del.type = 'button';
            del.className = 'btn btn-sm btn-outline-danger py-0 px-1 saved-music-delete';
            del.innerHTML = '<i class="bi bi-trash" aria-hidden="true"></i>';
            del.title = 'Delete ' + item.name;
            del.setAttribute('aria-label', 'Delete saved music ' + item.name);
            del.addEventListener('click', (e) => { e.stopPropagation(); this.remove(item); });
            li.appendChild(play);
            li.appendChild(del);
            menu.appendChild(li);
        });
    },
    closeMenu() {
        var t = document.getElementById('savedMusicToggle');
        if (t && window.bootstrap) bootstrap.Dropdown.getOrCreateInstance(t).hide();
    },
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
        this.closeMenu();
        if (!this.onHome) { window.location.href = '/?saveMusic=1'; return; }
        var sel = this.currentSelections();
        var empty = !sel.playlists.length && !sel.folders.length && !sel.genres.length && !sel.artists.length && !sel.pickedSongIds.length;
        if (empty) { alert('Select some music first, then save it.'); return; }
        var name = prompt('Name for this music selection:', this.suggestName(sel));
        if (name === null) return;
        name = name.trim().slice(0, 100);
        if (!name) return;
        var existing = this._items.find(i => i.name.toLowerCase() === name.toLowerCase());
        if (existing && !confirm('"' + existing.name + '" already exists. Replace it?')) return;
        try {
            var r = await fetch('/SavedMusic/Save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name, selections: sel })
            });
            if (!r.ok) {
                var msg = 'Could not save.';
                try { msg = (await r.json()).error || msg; } catch (e) { }
                alert(msg);
                return;
            }
        } catch (e) { alert('Could not save.'); return; }
        await this.load();
    },
    async remove(item) {
        if (!confirm('Delete saved music "' + item.name + '"?')) return;
        try {
            var r = await fetch('/SavedMusic/Delete?id=' + item.id, { method: 'POST' });
            if (!r.ok) { alert('Could not delete.'); return; }
        } catch (e) { alert('Could not delete.'); return; }
        await this.load();
        var t = document.getElementById('savedMusicToggle');
        if (t) t.focus();
    },
    async recall(id) {
        this.closeMenu();
        if (!this.onHome) { window.location.href = '/?savedMusic=' + encodeURIComponent(id); return; }
        var sel;
        try {
            var r = await fetch('/SavedMusic/Get?id=' + id);
            if (!r.ok) { alert('That saved music no longer exists.'); await this.load(); return; }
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
