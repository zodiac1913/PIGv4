// PIG Music Player — Home Page Edition
var pigPlayer = {
    audio: null,
    playlist: [],
    currentIndex: -1,
    searchTimer: null,
    currentPage: 1,
    _currentSong: null,
    shuffle: false,
    repeatMode: 'off', // off, all, one
    playedIds: new Set(),
    _wakeLock: null,
    _wakeLockEnabled: false,
    _seeking: false,
    _lastPosUpdate: 0,
    _artObjectUrl: null,
    _mediaArtwork: null,

    init() {
        this.audio = document.getElementById('audioElement');
        if (!this.audio) { console.error('Audio element not found'); return; }
        this.audio.addEventListener('timeupdate', () => this.updateProgress());
        this.audio.addEventListener('ended', () => this.next());
        this.audio.addEventListener('play', () => this.updateButtons(true));
        this.audio.addEventListener('pause', () => this.updateButtons(false));
        ['loadedmetadata', 'seeked', 'play', 'pause', 'ratechange'].forEach(ev => {
            this.audio.addEventListener(ev, () => this.updatePositionState());
        });
        this.audio.addEventListener('error', () => this.handleAudioError());
        this.audio.addEventListener('playing', () => { this._audioRetries = 0; this.flushProblems(); });
        this.loadFilters();
        this.setupMediaSession();

        // Pause progress updates while user drags the seek bar
        var seekBar = document.getElementById('homeSeekBar');
        if (seekBar) {
            seekBar.addEventListener('mousedown', () => { this._seeking = true; });
            seekBar.addEventListener('touchstart', () => { this._seeking = true; });
            seekBar.addEventListener('mouseup', () => { this._seeking = false; this.seek(seekBar.value); });
            seekBar.addEventListener('touchend', () => { this._seeking = false; this.seek(seekBar.value); });
        }

        // Re-acquire wake lock when page becomes visible again
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && this._wakeLockEnabled && !this.audio.paused) {
                this.acquireWakeLock();
            }
        });
    },

    // ── Filters ──────────────────────────────────────────────────────
    async loadFilters() {
        await Promise.all([
            this.loadFilterSection('/Player/Filters?type=playlists', 'homeFilterGenPlaylists', 'homeGenPlaylistBadge', true),
            this.loadFilterSection('/Player/Filters?type=folders', 'homeFilterFolders', 'homeFolderBadge'),
            this.loadFilterSection('/Player/Filters?type=genres', 'homeFilterGenres', 'homeGenreBadge'),
            this.loadFilterSection('/Player/Filters?type=artists', 'homeFilterArtists', 'homeArtistBadge')
        ]);
        this.restoreSelections();
        if (typeof savedMusic !== 'undefined' && document.getElementById('homeFilterGenPlaylists')) savedMusic.onHomeReady();
    },

    async loadFilterSection(url, containerId, badgeId, isPlaylist) {
        var container = document.getElementById(containerId);
        if (!container) return;
        container.innerHTML = '<small class="text-muted"><span class="spinner-border spinner-border-sm"></span> Loading...</small>';
        try {
            var resp = await fetch(url);
            var items = await resp.json();
            if (isPlaylist) {
                this.buildPlaylistCheckList(containerId, items, badgeId);
            } else {
                this.buildCheckList(containerId, items, badgeId);
            }
        } catch (e) {
            container.innerHTML = '<small class="text-danger">Failed to load</small>';
        }
    },

    buildPlaylistCheckList(containerId, items, badgeId) {
        var container = document.getElementById(containerId);
        container.innerHTML = '';
        items.forEach(item => {
            var lbl = document.createElement('label');
            var cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = item.listId;
            cb.addEventListener('change', () => {
                this.updateBadge(containerId, badgeId);
                this.saveSelections();
                this.browse();
            });
            lbl.appendChild(cb);
            lbl.appendChild(document.createTextNode(' ' + item.title));
            container.appendChild(lbl);
        });
        var badge = document.getElementById(badgeId);
        if (badge) badge.textContent = items.length;
    },

    buildCheckList(containerId, items, badgeId) {
        const container = document.getElementById(containerId);
        container.innerHTML = '';
        const isArtists = containerId === 'homeFilterArtists';
        items.forEach(item => {
            const lbl = document.createElement('label');
            lbl.style.display = 'flex';
            lbl.style.alignItems = 'center';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.value = item;
            cb.addEventListener('change', () => {
                this.updateBadge(containerId, badgeId);
                this.saveSelections();
                this.browse();
            });
            lbl.appendChild(cb);
            const txt = document.createTextNode(' ' + item);
            lbl.appendChild(txt);
            if (isArtists) {
                const noteBtn = document.createElement('span');
                noteBtn.innerHTML = ' <i class="bi bi-music-note-list" style="color:goldenrod;cursor:pointer;margin-left:auto;"></i>';
                noteBtn.title = 'Pick songs by ' + item;
                noteBtn.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    this.openArtistSongs(item);
                });
                lbl.appendChild(noteBtn);
            }
            container.appendChild(lbl);
        });
        var badge = document.getElementById(badgeId);
        if (badge) badge.textContent = items.length;
    },

    updateBadge(containerId, badgeId) {
        const checked = document.querySelectorAll('#' + containerId + ' input:checked').length;
        const total = document.querySelectorAll('#' + containerId + ' input').length;
        const badge = document.getElementById(badgeId);
        if (!badge) return;
        if (checked > 0) {
            badge.textContent = checked;
            badge.className = 'badge bg-info';
        } else {
            badge.textContent = total;
            badge.className = 'badge bg-secondary';
        }
    },

    // ── localStorage persistence ────────────────────────────────────
    saveSelections() {
        var data = {
            playlists: this.getChecked('homeFilterGenPlaylists'),
            folders: this.getChecked('homeFilterFolders'),
            genres: this.getChecked('homeFilterGenres'),
            artists: this.getChecked('homeFilterArtists')
        };
        try { localStorage.setItem('pigSelections', JSON.stringify(data)); } catch(e) {}
    },

    restoreSelections() {
        try {
            var raw = localStorage.getItem('pigSelections');
            if (!raw) return;
            var data = JSON.parse(raw);
            var restored = false;
            ['homeFilterGenPlaylists', 'homeFilterFolders', 'homeFilterGenres', 'homeFilterArtists'].forEach((containerId, i) => {
                var vals = [data.playlists, data.folders, data.genres, data.artists][i] || [];
                if (vals.length === 0) return;
                document.querySelectorAll('#' + containerId + ' input[type="checkbox"]').forEach(cb => {
                    if (vals.indexOf(cb.value) >= 0) { cb.checked = true; restored = true; }
                });
            });
            if (restored) {
                this.updateBadge('homeFilterGenPlaylists', 'homeGenPlaylistBadge');
                this.updateBadge('homeFilterFolders', 'homeFolderBadge');
                this.updateBadge('homeFilterGenres', 'homeGenreBadge');
                this.updateBadge('homeFilterArtists', 'homeArtistBadge');
                this.browse();
            }
        } catch(e) {}
    },

    // ── Browse / Queue ───────────────────────────────────────────────
    getChecked(containerId) {
        const checked = [];
        document.querySelectorAll('#' + containerId + ' input:checked').forEach(cb => {
            checked.push(cb.value);
        });
        return checked;
    },

    buildBrowseUrl(pageSize) {
        const folders = this.getChecked('homeFilterFolders');
        const genres = this.getChecked('homeFilterGenres');
        const artists = this.getChecked('homeFilterArtists');
        const listIds = this.getChecked('homeFilterGenPlaylists');

        let url = '/Player/Browse?page=' + this.currentPage + '&pageSize=' + (pageSize || 10000);
        listIds.forEach(id => url += '&listIds=' + encodeURIComponent(id));
        folders.forEach(f => url += '&folders=' + encodeURIComponent(f));
        genres.forEach(g => url += '&genres=' + encodeURIComponent(g));
        artists.forEach(a => url += '&artists=' + encodeURIComponent(a));
        return url;
    },

    async browse(page) {
        this.currentPage = page || 1;

        var hasFilters = this.getChecked('homeFilterGenPlaylists').length > 0
            || this.getChecked('homeFilterFolders').length > 0
            || this.getChecked('homeFilterGenres').length > 0
            || this.getChecked('homeFilterArtists').length > 0
            || this.pickedSongIds.size > 0;

        var countEl = document.getElementById('homeBrowseCount');

        if (!hasFilters) {
            if (countEl) countEl.textContent = '0';
            this.playlist = [];
            return;
        }

        try {
            const resp = await fetch(this.buildBrowseUrl());
            const data = await resp.json();
            var songs = data.songs;

            // Merge in manually picked songs
            if (this.pickedSongIds.size > 0) {
                var existingIds = new Set(songs.map(s => s.pieceId));
                var missingIds = [];
                this.pickedSongIds.forEach(id => { if (!existingIds.has(id)) missingIds.push(id); });
                if (missingIds.length > 0) {
                    for (var i = 0; i < missingIds.length; i++) {
                        var pResp = await fetch('/Player/BrowseById?id=' + missingIds[i]);
                        var pData = await pResp.json();
                        if (pData.song) songs.push(pData.song);
                    }
                }
            }

            if (countEl) countEl.textContent = songs.length;
            this.playlist = songs;
            this.playedIds.clear();
            // Keep current song index correct in new list
            if (this._currentSong) {
                var idx = songs.findIndex(s => s.pieceId === this._currentSong.pieceId);
                if (idx >= 0) this.currentIndex = idx;
            }
        } catch (e) { console.error('Browse failed', e, e.stack); }
    },

    // ── Playback ─────────────────────────────────────────────────────
    // Samsung TV browser (Tizen): its media player sends no cookie, so it uses signed stream URLs.
    _isSamsungTv: /Tizen|SMART-TV/i.test(navigator.userAgent),
    async setTvStreamSrc(song, extra) {
        var url = '/Player/Stream?id=' + song.pieceId;
        try {
            var r = await fetch('/Player/StreamUrl?id=' + song.pieceId);
            if (r.ok) url = (await r.json()).url;
        } catch (e) { }
        if (this._currentSong !== song) return;
        this.audio.src = url + (extra || '');
        this.audio.load();
    },
    playSong(song) {
        this._currentSong = song;
        this._audioRetries = 0;
        clearTimeout(this._retryTimer);
        if (this._onlineRetry) { window.removeEventListener('online', this._onlineRetry); this._onlineRetry = null; }
        var editBtn = document.getElementById('homeEditBtn');
        if (editBtn) editBtn.style.display = 'inline-block';
        clearTimeout(this._artPollTimer);
        this.setHomeArtVisible(false);
        this.setArtSearching(false);
        this._mediaArtwork = this.fallbackArtwork();

        // Show loading state in home info
        this.setHomeInfo('homeTitle', 'Loading...');
        this.setHomeInfo('homeArtist', '');
        this.setHomeInfo('homeAlbum', '');
        this.setHomeInfo('homeGenre', '');
        this.setHomeInfo('homeYear', '');
        this.setHomeInfo('homePlaylists', '');

        if (!this._isSamsungTv) this.audio.src = '/Player/Stream?id=' + song.pieceId;
        var self = this;
        var onReady = function () {
            self.audio.removeEventListener('canplay', onReady);
            self.setHomeInfo('homeTitle', song.title || 'Unknown');
            self.setHomeInfo('homeArtist', song.artist || '');
            self.setHomeInfo('homeAlbum', song.album || '');
            self.audio.play().catch(function(e) { console.error('Play failed:', e); });
            self.loadNowPlayingInfo(song.pieceId);
            self.updateMediaSession(song);
        };
        this.audio.addEventListener('canplay', onReady);
        if (this._isSamsungTv) this.setTvStreamSrc(song);
        else this.audio.load();

        // Acquire wake lock if enabled
        if (this._wakeLockEnabled) this.acquireWakeLock();
    },

    async loadNowPlayingInfo(pieceId) {
        try {
            var resp = await fetch('/Player/BrowseById?id=' + pieceId);
            var data = await resp.json();
            if (data.song) {
                this.setHomeInfo('homeGenre', data.song.genre || '');
                this.setHomeInfo('homeYear', data.song.year || '');
                var plText = (data.playlists && data.playlists.length > 0) ? data.playlists.join(', ') : 'None';
                this.setHomeInfo('homePlaylists', plText);

                // Album art for home page
                this._artSong = { pieceId: pieceId, album: data.song.album, artist: data.song.artist };
                await this.loadAlbumArt(pieceId);

                // Update MediaSession with full info
                if (this._currentSong) {
                    this._currentSong.genre = data.song.genre;
                    this._currentSong.year = data.song.year;
                    this.updateMediaSession(this._currentSong);
                }
            }
        } catch (e) {}
    },

    setHomeInfo(id, text) {
        var el = document.getElementById(id);
        if (el) el.textContent = text || '—';
    },

    toggle() {
        if (!this.audio.src || this.audio.src === window.location.href) {
            if (this.playlist.length > 0) {
                if (this.shuffle) {
                    this.currentIndex = Math.floor(Math.random() * this.playlist.length);
                } else {
                    this.currentIndex = 0;
                }
                this.playSong(this.playlist[this.currentIndex]);
            } else {
                // No queue — load all songs and start playing
                this.playAll();
            }
            return;
        }
        if (this.audio.paused) {
            this.audio.play();
            if (this._wakeLockEnabled) this.acquireWakeLock();
        } else {
            this.audio.pause();
            this.releaseWakeLock();
        }
    },

    async playAll() {
        try {
            // Instantly grab one random song and start playing
            this.setHomeInfo('homeTitle', 'Loading...');
            var randResp = await fetch('/Player/RandomSong');
            var randData = await randResp.json();
            if (randData.song) {
                this.playlist = [randData.song];
                this.currentIndex = 0;
                this.playSong(randData.song);
            }

            // Backfill the full queue in the background while the first song plays
            var resp = await fetch('/Player/Browse?page=1&pageSize=10000&all=true');
            var data = await resp.json();
            if (data.songs && data.songs.length > 0) {
                this.playlist = data.songs;
                var countEl = document.getElementById('homeBrowseCount');
                if (countEl) countEl.textContent = data.songs.length;
                if (this.shuffle) {
                    this.shuffleArray(this.playlist);
                }
                // Find the currently playing song in the new list
                if (this._currentSong) {
                    var idx = this.playlist.findIndex(s => s.pieceId === this._currentSong.pieceId);
                    if (idx >= 0) this.currentIndex = idx;
                }
            }
        } catch (e) {
            console.error('Play all failed', e);
            this.setHomeInfo('homeTitle', 'Error loading songs');
        }
    },

    stop() {
        this.audio.pause();
        this.audio.currentTime = 0;
        this.updateButtons(false);
        this.releaseWakeLock();
        if ('mediaSession' in navigator) {
            navigator.mediaSession.playbackState = 'none';
            try { if (navigator.mediaSession.setPositionState) navigator.mediaSession.setPositionState(); } catch (e) { }
        }
    },

    next() {
        if (this.playlist.length === 0) return;
        if (this.repeatMode === 'one') {
            this.audio.currentTime = 0;
            this.audio.play();
            return;
        }

        if (this._currentSong) this.playedIds.add(this._currentSong.pieceId);

        this.currentIndex++;
        if (this.currentIndex >= this.playlist.length) {
            if (this.repeatMode === 'all') {
                this.currentIndex = 0;
                if (this.shuffle) {
                    this.shuffleArray(this.playlist);
                }
                this.playedIds.clear();
            } else {
                this.currentIndex = this.playlist.length - 1;
                this.stop();
                return;
            }
        }
        this.playSong(this.playlist[this.currentIndex]);
    },

    prev() {
        if (this.playlist.length === 0) return;
        if (this.audio.currentTime > 3) {
            this.audio.currentTime = 0;
            return;
        }
        this.currentIndex = (this.currentIndex - 1 + this.playlist.length) % this.playlist.length;
        this.playSong(this.playlist[this.currentIndex]);
    },

    seek(val) {
        if (this.audio.duration) {
            this.audio.currentTime = (val / 100) * this.audio.duration;
        }
    },

    setVolume(val) {
        if (this.audio) this.audio.volume = val / 100;
    },

    // ── Progress / UI ────────────────────────────────────────────────
    updateProgress() {
        if (!this.audio.duration || this._seeking) return;
        if (this._currentSong) this._lastPos = { id: this._currentSong.pieceId, t: this.audio.currentTime };
        const pct = (this.audio.currentTime / this.audio.duration) * 100;
        var seekBar = document.getElementById('homeSeekBar');
        var elapsed = document.getElementById('homeTimeElapsed');
        var duration = document.getElementById('homeTimeDuration');
        if (seekBar) {
            seekBar.value = pct;
            seekBar.setAttribute('aria-valuetext', this.formatTime(this.audio.currentTime) + ' of ' + this.formatTime(this.audio.duration));
        }
        if (elapsed) elapsed.textContent = this.formatTime(this.audio.currentTime);
        if (duration) duration.textContent = this.formatTime(this.audio.duration);
        var now = Date.now();
        if (now - this._lastPosUpdate >= 1000) {
            this._lastPosUpdate = now;
            this.updatePositionState();
        }
    },

    updateButtons(playing) {
        const icon = playing ? 'bi-pause-fill' : 'bi-play-fill';
        var hBtn = document.getElementById('homePlayBtn');
        if (hBtn) hBtn.innerHTML = '<i class="bi ' + icon + '"></i>';
        if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
    },

    getCurrentId() {
        return this._currentSong ? this._currentSong.pieceId : -1;
    },

    formatTime(sec) {
        if (!sec || isNaN(sec)) return '0:00';
        var m = Math.floor(sec / 60);
        var s = Math.floor(sec % 60);
        return m + ':' + String(s).padStart(2, '0');
    },

    esc(val) {
        if (!val) return '';
        return val.toString().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },

    debounceSearch() {
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => this.browse(), 300);
    },

    filterCheckList(input) {
        var term = input.value.toLowerCase();
        var targetId = input.dataset.target;
        var labels = document.querySelectorAll('#' + targetId + ' label');
        labels.forEach(function(lbl) {
            var text = lbl.textContent.toLowerCase();
            lbl.style.display = text.indexOf(term) >= 0 ? '' : 'none';
        });
    },

    // ── Shuffle / Repeat ─────────────────────────────────────────────
    toggleShuffle() {
        this.shuffle = !this.shuffle;
        if (this.shuffle) {
            this.shuffleArray(this.playlist);
            this.currentIndex = 0;
            this.playedIds.clear();
        }
        this.updateShuffleRepeatButtons();
    },

    shuffleArray(arr) {
        for (var i = arr.length - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1));
            var temp = arr[i];
            arr[i] = arr[j];
            arr[j] = temp;
        }
    },

    toggleRepeat() {
        if (this.repeatMode === 'off') this.repeatMode = 'all';
        else if (this.repeatMode === 'all') this.repeatMode = 'one';
        else this.repeatMode = 'off';
        this.updateShuffleRepeatButtons();
    },

    updateShuffleRepeatButtons() {
        var shuffleBtn = document.getElementById('homeShuffleBtn');
        var repeatBtn = document.getElementById('homeRepeatBtn');

        if (shuffleBtn) {
            if (this.shuffle) {
                shuffleBtn.classList.remove('btn-outline-dark');
                shuffleBtn.classList.add('btn-info');
            } else {
                shuffleBtn.classList.remove('btn-info');
                shuffleBtn.classList.add('btn-outline-dark');
            }
        }

        if (repeatBtn) {
            if (this.repeatMode === 'off') {
                repeatBtn.classList.remove('btn-info', 'btn-warning');
                repeatBtn.classList.add('btn-outline-dark');
                repeatBtn.innerHTML = '<i class="bi bi-arrow-repeat"></i>';
                repeatBtn.title = 'Repeat: Off';
            } else if (this.repeatMode === 'all') {
                repeatBtn.classList.remove('btn-outline-dark', 'btn-warning');
                repeatBtn.classList.add('btn-info');
                repeatBtn.innerHTML = '<i class="bi bi-arrow-repeat"></i>';
                repeatBtn.title = 'Repeat: All';
            } else {
                repeatBtn.classList.remove('btn-outline-dark', 'btn-info');
                repeatBtn.classList.add('btn-warning');
                repeatBtn.innerHTML = '<i class="bi bi-arrow-repeat"></i> 1';
                repeatBtn.title = 'Repeat: One';
            }
        }
    },

    // ── Artist Song Picker ───────────────────────────────────────────
    pickedSongIds: new Set(),
    _artistSongsCache: [],
    _currentPickArtist: null,

    async openArtistSongs(artist) {
        this._currentPickArtist = artist;
        document.getElementById('artistSongsTitle').textContent = artist;
        document.getElementById('artistSongsList').innerHTML = '<div class="text-center"><span class="spinner-border spinner-border-sm"></span> Loading...</div>';
        var modal = new bootstrap.Modal(document.getElementById('artistSongsModal'));
        modal.show();

        try {
            var resp = await fetch('/Player/Browse?pageSize=500&artists=' + encodeURIComponent(artist));
            var data = await resp.json();
            this._artistSongsCache = data.songs;
            var list = document.getElementById('artistSongsList');
            list.innerHTML = '';
            data.songs.forEach(s => {
                var lbl = document.createElement('label');
                lbl.style.display = 'block';
                lbl.style.fontSize = '0.85rem';
                lbl.style.padding = '2px 0';
                lbl.style.color = '#ccc';
                lbl.style.cursor = 'pointer';
                var cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.value = s.pieceId;
                cb.style.marginRight = '6px';
                cb.style.accentColor = 'HotPink';
                if (this.pickedSongIds.has(s.pieceId)) cb.checked = true;
                cb.addEventListener('change', () => this.updateArtistSongsCount());
                lbl.appendChild(cb);
                lbl.appendChild(document.createTextNode((s.title || 'Unknown') + (s.album ? ' (' + s.album + ')' : '')));
                list.appendChild(lbl);
            });
            this.updateArtistSongsCount();
        } catch (e) { console.error('Failed to load artist songs', e); }
    },

    artistSongsSelectAll(checked) {
        document.querySelectorAll('#artistSongsList input[type="checkbox"]').forEach(cb => cb.checked = checked);
        this.updateArtistSongsCount();
    },

    updateArtistSongsCount() {
        var count = document.querySelectorAll('#artistSongsList input:checked').length;
        document.getElementById('artistSongsCount').textContent = count;
    },

    applyArtistSongs() {
        this._artistSongsCache.forEach(s => this.pickedSongIds.delete(s.pieceId));
        document.querySelectorAll('#artistSongsList input:checked').forEach(cb => {
            this.pickedSongIds.add(parseInt(cb.value));
        });
        this.browse();
    },

    // ── Song Edit ────────────────────────────────────────────────────
    // ── Problem reports (logged on the server as PROBLEM lines) ──────
    _reportKey: 'pigProblemReports',
    reportProblem(report) {
        report.at = new Date().toISOString();
        report.online = navigator.onLine;
        var queue = [];
        try { queue = JSON.parse(localStorage.getItem(this._reportKey) || '[]'); } catch (e) { }
        queue.push(report);
        queue = queue.slice(-20); // keep it small
        try { localStorage.setItem(this._reportKey, JSON.stringify(queue)); } catch (e) { }
        this.flushProblems();
    },
    /// Send saved reports; ones that can't be sent wait for the next try (next error or next song).
    async flushProblems() {
        var queue;
        try { queue = JSON.parse(localStorage.getItem(this._reportKey) || '[]'); } catch (e) { return; }
        if (!queue.length || this._flushing) return;
        this._flushing = true;
        try {
            var r = await fetch('/Player/ClientError', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(queue),
                redirect: 'manual'
            });
            if (r.ok) {
                // Drop only what was sent; new reports may have arrived meanwhile
                var now = [];
                try { now = JSON.parse(localStorage.getItem(this._reportKey) || '[]'); } catch (e) { }
                localStorage.setItem(this._reportKey, JSON.stringify(now.slice(queue.length)));
            }
        } catch (e) { /* offline: keep them */ }
        finally { this._flushing = false; }
    },
    async handleAudioError() {
        var err = this.audio.error;
        var song = this._currentSong;
        if (!err || !song) return;
        var names = { 1: 'aborted', 2: 'network error', 3: 'decode error', 4: 'source not supported' };
        console.warn('Audio error for pieceId ' + song.pieceId + ': code ' + err.code + ' (' + (names[err.code] || '?') + ') ' + (err.message || ''));
        // Find out what the server actually returned
        var status = 0, type = '', loggedOut = false;
        try {
            var r = await fetch('/Player/Stream?id=' + song.pieceId, { headers: { Range: 'bytes=0-1' }, redirect: 'manual' });
            status = r.status; type = r.headers.get('content-type') || '';
            loggedOut = r.type === 'opaqueredirect' || status === 401 || type.indexOf('text/html') >= 0;
        } catch (e) { /* network down: status stays 0, retry below */ }
        if (this._currentSong !== song) return;
        var el = document.getElementById('homeTitle');
        this.reportProblem({
            kind: loggedOut ? 'logged-out' : 'audio',
            pieceId: song.pieceId, code: err.code, checkStatus: status,
            message: (names[err.code] || '') + (err.message ? ': ' + err.message : '') + ' retry=' + (this._audioRetries || 0)
        });
        if (loggedOut) {
            if (el) el.textContent = 'Session expired - please log in again';
            return;
        }
        if (status === 404) {
            if (el) el.textContent = 'Error loading audio: song has no audio data';
            return;
        }
        // Network or transient errors: retry from where we were.
        // status 0 = the device could not reach PIG at all (offline, network switch, phone waking up):
        // keep trying for about a minute, and right away when the device says it is back online.
        var unreachable = status === 0;
        var delays = unreachable ? [2, 4, 8, 15, 30] : [1, 2];
        this._audioRetries = (this._audioRetries || 0) + 1;
        if (this._audioRetries <= delays.length) {
            var at = Math.max(this.audio.currentTime || 0, (this._lastPos && this._lastPos.id === song.pieceId) ? this._lastPos.t : 0);
            var wait = delays[this._audioRetries - 1];
            if (el) el.textContent = unreachable
                ? "Can't reach PIG - retrying in " + wait + 's (' + this._audioRetries + ' of ' + delays.length + ')...'
                : 'Reconnecting...';
            clearTimeout(this._retryTimer);
            if (this._onlineRetry) window.removeEventListener('online', this._onlineRetry);
            var retry = () => {
                clearTimeout(this._retryTimer);
                window.removeEventListener('online', this._onlineRetry);
                this._onlineRetry = null;
                if (this._currentSong !== song) return;
                if (!this._isSamsungTv) this.audio.src = '/Player/Stream?id=' + song.pieceId + '&retry=' + this._audioRetries;
                this.audio.addEventListener('loadedmetadata', () => {
                    if (at > 0) this.audio.currentTime = at;
                    this.setHomeInfo('homeTitle', song.title || 'Unknown');
                    this.audio.play().catch(() => {});
                }, { once: true });
                if (this._isSamsungTv) this.setTvStreamSrc(song, '&retry=' + this._audioRetries);
                else this.audio.load();
            };
            this._retryTimer = setTimeout(retry, 1000 * wait);
            if (unreachable) { this._onlineRetry = retry; window.addEventListener('online', retry); }
            return;
        }
        if (el) el.textContent = unreachable
            ? "Can't reach PIG. Check your connection, then press Play."
            : 'Error loading audio (' + (names[err.code] || 'code ' + err.code) + ', server ' + status + ')';
    },
    async loadAlbumArt(pieceId, poll) {
        var artImg = document.getElementById('homeAlbumArt');
        if (!artImg) return;
        var info = (this._artSong && this._artSong.pieceId === pieceId) ? this._artSong : {};
        if (!poll) clearTimeout(this._artPollTimer);
        try {
            var artResp = await fetch('/Player/AlbumArt?id=' + pieceId + (poll ? '&poll=true' : '') + '&t=' + Date.now());
            // A newer song started while we waited
            if (!this._currentSong || this._currentSong.pieceId !== pieceId) return;
            if (!artResp.ok) {
                this.setHomeArtVisible(false);
                var searching = false;
                try { searching = !!(await artResp.json()).searching; } catch (e) { }
                this.setArtSearching(searching);
                if (searching) this.pollAlbumArt(pieceId);
                this.setMediaSessionArtwork(pieceId, null);
                return;
            }
            this.setArtSearching(false);
            var online = false, artistPhoto = false;
            var contentType = artResp.headers.get('content-type') || '';
            var artSource = null;
            if (contentType.indexOf('json') >= 0) {
                var artData = await artResp.json();
                artImg.src = artData.url;
                online = true;
                artistPhoto = !!artData.isArtistPhoto;
                artSource = { url: artData.url };
            } else {
                artImg.src = '/Player/AlbumArt?id=' + pieceId + '&t=' + Date.now();
                try { artSource = { blob: await artResp.blob() }; } catch (e) { }
            }
            if (artistPhoto) artImg.alt = info.artist ? 'Photo of ' + info.artist : 'Artist photo';
            else artImg.alt = info.album ? 'Album art for ' + info.album : 'Album art';
            var artBtn = document.getElementById('homeAlbumArtBtn');
            if (artBtn) artBtn.setAttribute('aria-label', 'Show full size ' + artImg.alt.charAt(0).toLowerCase() + artImg.alt.slice(1));
            this.setHomeArtVisible(true, online);
            artImg.onerror = () => { this.setHomeArtVisible(false); };
            this.setMediaSessionArtwork(pieceId, artSource);
        } catch(e) {
            this.setHomeArtVisible(false);
            this.setArtSearching(false);
            this.setMediaSessionArtwork(pieceId, null);
        }
    },
    pollAlbumArt(pieceId) {
        clearTimeout(this._artPollTimer);
        this._artPollTimer = setTimeout(() => {
            if (this._currentSong && this._currentSong.pieceId === pieceId) this.loadAlbumArt(pieceId, true);
            else this.setArtSearching(false);
        }, 3000);
    },
    setArtSearching(on) {
        var el = document.getElementById('homeArtSearching');
        if (el) el.style.display = on ? 'flex' : 'none';
    },
    async rejectAlbumArt() {
        var pieceId = this._currentSong && this._currentSong.pieceId;
        if (!pieceId) return;
        this.setHomeArtVisible(false);
        this.setArtSearching(true);
        this._mediaArtwork = this.fallbackArtwork();
        this.updateMediaSession(this._currentSong);
        try { await fetch('/Player/RejectAlbumArt?id=' + pieceId, { method: 'POST' }); }
        catch(e) { this.setArtSearching(false); return; }
        // Spinner stays up while the server looks for a replacement
        this.pollAlbumArt(pieceId);
    },
    setHomeArtVisible(visible, online) {
        var artImg = document.getElementById('homeAlbumArt');
        var artBtn = document.getElementById('homeAlbumArtBtn');
        var trashBtn = document.getElementById('homeArtTrashBtn');
        if (artImg) artImg.style.display = visible ? 'block' : 'none';
        if (artBtn) artBtn.style.display = visible ? 'inline-block' : 'none';
        // Trash only for art found online; art embedded in the MP3 is changed in the editor
        if (trashBtn) trashBtn.style.display = (visible && online) ? 'inline-block' : 'none';
    },
    showFullArt() {
        var thumb = document.getElementById('homeAlbumArt');
        if (!thumb || !thumb.src || thumb.style.display === 'none') return;
        var lb = document.getElementById('artLightbox');
        var lbImg = document.getElementById('artLightboxImg');
        lbImg.src = thumb.src;
        lbImg.alt = thumb.alt || 'Album art';
        lb.style.display = 'flex';
        lb.focus();
    },
    closeFullArt() {
        var lb = document.getElementById('artLightbox');
        if (!lb || lb.style.display === 'none') return;
        lb.style.display = 'none';
        var artBtn = document.getElementById('homeAlbumArtBtn');
        if (artBtn && artBtn.style.display !== 'none') artBtn.focus();
    },

    /// Restore a Saved Music snapshot and start playing it.
    async applySavedSelections(sel) {
        sel = sel || {};
        var groups = {
            homeFilterGenPlaylists: sel.playlists, homeFilterFolders: sel.folders,
            homeFilterGenres: sel.genres, homeFilterArtists: sel.artists
        };
        Object.keys(groups).forEach(containerId => {
            var vals = (groups[containerId] || []).map(String);
            document.querySelectorAll('#' + containerId + ' input[type="checkbox"]').forEach(cb => {
                cb.checked = vals.indexOf(cb.value) >= 0;
            });
        });
        this.updateBadge('homeFilterGenPlaylists', 'homeGenPlaylistBadge');
        this.updateBadge('homeFilterFolders', 'homeFolderBadge');
        this.updateBadge('homeFilterGenres', 'homeGenreBadge');
        this.updateBadge('homeFilterArtists', 'homeArtistBadge');
        this.pickedSongIds = new Set((sel.pickedSongIds || []).map(Number).filter(n => n > 0));
        this.shuffle = !!sel.shuffle;
        this.repeatMode = ['off', 'all', 'one'].indexOf(sel.repeatMode) >= 0 ? sel.repeatMode : 'off';
        this.updateShuffleRepeatButtons();
        this.saveSelections();
        await this.browse();
        if (this.playlist.length === 0) {
            this.setHomeInfo('homeTitle', 'No songs match that saved music');
            return;
        }
        if (this.shuffle) this.shuffleArray(this.playlist);
        this.currentIndex = 0;
        this.playedIds.clear();
        this.playSong(this.playlist[0]);
    },
    clearQueue() {
        // Uncheck all filter checkboxes
        document.querySelectorAll('#homeFilterGenPlaylists input, #homeFilterFolders input, #homeFilterGenres input, #homeFilterArtists input')
            .forEach(cb => { cb.checked = false; });
        // Reset badges
        this.updateBadge('homeFilterGenPlaylists', 'homeGenPlaylistBadge');
        this.updateBadge('homeFilterFolders', 'homeFolderBadge');
        this.updateBadge('homeFilterGenres', 'homeGenreBadge');
        this.updateBadge('homeFilterArtists', 'homeArtistBadge');
        // Clear picked songs and queue
        this.pickedSongIds.clear();
        this.playlist = [];
        this.playedIds.clear();
        var countEl = document.getElementById('homeBrowseCount');
        if (countEl) countEl.textContent = '0';
        // Wipe localStorage
        try { localStorage.removeItem('pigSelections'); } catch(e) {}
    },

    async editCurrentSong() {
        if (!this._currentSong) return;
        var modal = new bootstrap.Modal(document.getElementById('playerSongEditModal'));
        songDetail.inject('playerSongEditBody', function() { modal.hide(); });
        await songDetail.open(this._currentSong.pieceId);
        modal.show();
    },

    // ── MediaSession API (car stereo / lock screen) ──────────────────
    setupMediaSession() {
        if (!('mediaSession' in navigator)) return;

        var seekBy = (offset) => {
            var d = this.audio.duration;
            if (!Number.isFinite(d) || d <= 0) return;
            this.audio.currentTime = Math.max(0, Math.min(d, this.audio.currentTime + offset));
            this.updatePositionState();
        };
        var handlers = {
            play: () => { if (this.audio.paused) this.toggle(); },
            pause: () => { if (!this.audio.paused) this.toggle(); },
            stop: () => this.stop(),
            previoustrack: () => this.prev(),
            nexttrack: () => this.next(),
            seekbackward: (details) => seekBy(-((details && details.seekOffset) || 10)),
            seekforward: (details) => seekBy((details && details.seekOffset) || 10),
            seekto: (details) => {
                if (details.seekTime != null && this.audio.duration) {
                    this.audio.currentTime = details.seekTime;
                    this.updatePositionState();
                }
            }
        };
        Object.keys(handlers).forEach(action => {
            try { navigator.mediaSession.setActionHandler(action, handlers[action]); } catch (e) { /* action unsupported */ }
        });
    },

    updatePositionState() {
        if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
        var d = this.audio && this.audio.duration;
        if (!Number.isFinite(d) || d <= 0) return;
        try {
            navigator.mediaSession.setPositionState({
                duration: d,
                playbackRate: this.audio.playbackRate || 1,
                position: Math.min(Math.max(this.audio.currentTime, 0), d)
            });
        } catch (e) { }
    },

    fallbackArtwork() {
        return [{ src: new URL('/icons/icon-512.png', location.origin).href, sizes: '512x512', type: 'image/png' }];
    },

    /// source: { blob } for embedded art, { url } for online art, null for none.
    async setMediaSessionArtwork(pieceId, source) {
        if (!('mediaSession' in navigator)) return;
        var stale = () => !this._currentSong || this._currentSong.pieceId !== pieceId;
        var artwork = null, objectUrl = null;
        try {
            if (source && source.blob) {
                objectUrl = URL.createObjectURL(source.blob);
                var sizes = await new Promise(resolve => {
                    var img = new Image();
                    img.onload = () => resolve(img.naturalWidth ? img.naturalWidth + 'x' + img.naturalHeight : '512x512');
                    img.onerror = () => resolve('512x512');
                    img.src = objectUrl;
                });
                artwork = [{ src: objectUrl, sizes: sizes }];
                if (source.blob.type) artwork[0].type = source.blob.type;
            } else if (source && source.url) {
                var url = source.url.replace(/^http:/i, 'https:');
                try {
                    var r = await fetch(url, { mode: 'cors' });
                    if (!r.ok) throw new Error('art fetch ' + r.status);
                    var blob = await r.blob();
                    objectUrl = URL.createObjectURL(blob);
                    artwork = [{ src: objectUrl, sizes: '512x512' }];
                    if (blob.type) artwork[0].type = blob.type;
                } catch (e) {
                    // CORS blocked: let the browser load the https URL itself
                    artwork = [{ src: new URL(url, location.origin).href, sizes: '512x512' }];
                }
            }
        } catch (e) { artwork = null; }
        if (stale()) {
            if (objectUrl) URL.revokeObjectURL(objectUrl);
            return;
        }
        var previous = this._artObjectUrl;
        this._artObjectUrl = objectUrl;
        this._mediaArtwork = artwork || this.fallbackArtwork();
        this.updateMediaSession(this._currentSong);
        if (previous) URL.revokeObjectURL(previous);
    },

    updateMediaSession(song) {
        if (!('mediaSession' in navigator) || !song) return;
        navigator.mediaSession.metadata = new MediaMetadata({
            title: song.title || 'Unknown',
            artist: song.artist || '',
            album: song.album || '',
            artwork: this._mediaArtwork || this.fallbackArtwork()
        });
    },

    // ── Wake Lock (keep screen on for mobile) ────────────────────────
    async toggleWakeLock() {
        this._wakeLockEnabled = !this._wakeLockEnabled;
        var btn = document.getElementById('homeWakeLockBtn');
        if (this._wakeLockEnabled) {
            if (btn) {
                btn.classList.remove('btn-outline-dark');
                btn.classList.add('btn-warning');
            }
            if (!this.audio.paused) await this.acquireWakeLock();
        } else {
            if (btn) {
                btn.classList.remove('btn-warning');
                btn.classList.add('btn-outline-dark');
            }
            this.releaseWakeLock();
        }
    },

    async acquireWakeLock() {
        if (!('wakeLock' in navigator)) return;
        try {
            this._wakeLock = await navigator.wakeLock.request('screen');
            this._wakeLock.addEventListener('release', () => { this._wakeLock = null; });
        } catch (e) { /* Wake lock not available */ }
    },

    releaseWakeLock() {
        if (this._wakeLock) {
            this._wakeLock.release();
            this._wakeLock = null;
        }
    }
};

document.addEventListener('DOMContentLoaded', () => pigPlayer.init());
