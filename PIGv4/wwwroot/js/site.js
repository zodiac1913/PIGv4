// Please see documentation at https://learn.microsoft.com/aspnet/core/client-side/bundling-and-minification
// for details on configuring this project to bundle and minify static web assets.

// Write your JavaScript code.



document.addEventListener("DOMContentLoaded", function() {
    const pigTitle = document.querySelector(".navbar-brand");

    pigTitle.addEventListener("mouseover", function() {
        pigTitle.style.color = "lawngreen";
        pigTitle.style.fontWeight = "bold";
        pigTitle.innerText = "Playlist Intelligent Generator v4.0";
    });

    pigTitle.addEventListener("mouseout", function() {
        pigTitle.style.color = "hotpink";
        pigTitle.style.fontWeight = "";
        pigTitle.innerText = "PIG v4.0";
    });
});


// ── In-app navigation and the Back button ─────────────────────────
// Navbar links swap <main> without reloading, so music keeps playing. Every swap is a history entry,
// so Back/Forward move between PIG pages. Back first closes an open modal, the album art viewer or
// the Saved Music menu. Backing out of PIG while music plays asks first.
var pigNav = {
    currentUrl: location.pathname + location.search,
    _ignoreNextPop: false,
    _guardArmed: false,

    init: function () {
        // Mark the entry this page loaded into, so popstate knows it's ours
        if (!history.state || !history.state.pig) history.replaceState({ pig: 'page' }, '', this.currentUrl);
        document.addEventListener('click', this.onClick.bind(this));
        window.addEventListener('popstate', this.onPop.bind(this));
        // Arm the leave guard when music starts. Play follows a tap, which Chrome needs to keep the entry.
        var self = this;
        var audio = document.getElementById('audioElement');
        if (audio) audio.addEventListener('play', function () { self.armGuard(); });
        this.watchOverlays();
    },

    onClick: function (e) {
        if (e.defaultPrevented || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
        var link = e.target.closest('a[href]');
        if (!link) return;
        var href = link.getAttribute('href');
        if (!href || href.startsWith('#') || href.startsWith('javascript:')
            || /^[a-z]+:/i.test(href) || link.target === '_blank' || link.hasAttribute('download')
            || link.dataset.bsToggle) return;
        // Only the main navigation is swapped in place; logout must be a real page load
        if (!link.classList.contains('navpig-link') && !link.classList.contains('navbar-brand') && !link.closest('.navbar')) return;
        if (/\/Account\/Logout/i.test(href)) return;
        e.preventDefault();
        this.go(href, true);
    },

    /// Swap <main> for url. push=false when Back/Forward brought us here.
    go: async function (url, push) {
        try {
            var resp = await fetch(url, { headers: { 'X-Pig-Nav': '1' } });
            var finalUrl = new URL(resp.url);
            // Session ended: let the login page load normally
            if (/\/Account\/Login/i.test(finalUrl.pathname)) { location.href = url; return; }
            var html = await resp.text();
            var doc = new DOMParser().parseFromString(html, 'text/html');
            var newMain = doc.querySelector('main');
            if (!newMain) { location.href = url; return; }
            this.closeOverlays();
            var target = finalUrl.pathname + finalUrl.search;
            if (push) history.pushState({ pig: 'page' }, '', target);
            else if (target !== location.pathname + location.search) history.replaceState({ pig: 'page' }, '', target);
            this.currentUrl = target;
            var currentMain = document.querySelector('main');
            currentMain.innerHTML = newMain.innerHTML;
            var newTitle = doc.querySelector('title');
            if (newTitle) document.title = newTitle.textContent;
            await this.runScripts(Array.from(currentMain.querySelectorAll('script')));
            // Page scripts (@section Scripts) for the new page
            var holder = document.getElementById('pigPageScripts');
            var newHolder = doc.getElementById('pigPageScripts');
            if (holder) {
                holder.innerHTML = newHolder ? newHolder.innerHTML : '';
                await this.runScripts(Array.from(holder.querySelectorAll('script')));
            }
            window.scrollTo(0, 0);
            currentMain.setAttribute('tabindex', '-1');
            currentMain.focus({ preventScroll: true });
            // Re-populate home page player filters after navigation
            if (typeof pigPlayer !== 'undefined' && document.getElementById('homeFilterGenPlaylists')) {
                pigPlayer.loadFilters();
                pigPlayer.updateShuffleRepeatButtons();
                pigPlayer.updateButtons(!pigPlayer.audio.paused);
                pigPlayer.updateProgress();
            }
        } catch (err) {
            location.href = url;
        }
    },

    runScripts: async function (scripts) {
        for (var i = 0; i < scripts.length; i++) {
            var old = scripts[i];
            await new Promise(function (resolve) {
                var s = document.createElement('script');
                Array.from(old.attributes).forEach(function (a) { s.setAttribute(a.name, a.value); });
                if (old.src) {
                    // A module only runs once per URL; give it a fresh URL so the page initializes again
                    if (old.type === 'module') {
                        var u = new URL(old.src, location.href);
                        u.searchParams.set('nav', Date.now());
                        s.src = u.toString();
                    }
                    s.onload = resolve;
                    s.onerror = resolve;
                } else {
                    s.textContent = old.textContent;
                }
                old.parentNode.replaceChild(s, old);
                if (!old.src) resolve();
            });
        }
    },

    // ── Back closes overlays first ──────────────────────────────────
    _overlayOpen: null,
    watchOverlays: function () {
        var self = this;
        document.addEventListener('shown.bs.modal', function (e) { self.overlayOpened('modal', e.target); });
        document.addEventListener('hidden.bs.modal', function (e) { self.overlayClosed('modal', e.target); });
        document.addEventListener('shown.bs.dropdown', function (e) {
            if (e.target.id === 'savedMusicToggle') self.overlayOpened('dropdown', e.target);
        });
        document.addEventListener('hidden.bs.dropdown', function (e) {
            if (e.target.id === 'savedMusicToggle') self.overlayClosed('dropdown', e.target);
        });
        var lb = document.getElementById('artLightbox');
        if (lb) new MutationObserver(function () {
            if (lb.style.display === 'flex') self.overlayOpened('lightbox', lb);
            else self.overlayClosed('lightbox', lb);
        }).observe(lb, { attributes: true, attributeFilter: ['style'] });
    },
    overlayOpened: function (kind, el) {
        if (this._overlayOpen) return;
        this._overlayOpen = { kind: kind, el: el };
        history.pushState({ pig: 'overlay' }, '', location.pathname + location.search);
    },
    overlayClosed: function (kind, el) {
        if (!this._overlayOpen || this._overlayOpen.el !== el) return;
        this._overlayOpen = null;
        // Closed with X, Escape or a click: drop the history entry we added
        if (history.state && history.state.pig === 'overlay') {
            this._ignoreNextPop = true;
            history.back();
        }
    },
    closeOverlay: function (o) {
        if (o.kind === 'modal' && window.bootstrap) bootstrap.Modal.getOrCreateInstance(o.el).hide();
        else if (o.kind === 'dropdown' && window.bootstrap) bootstrap.Dropdown.getOrCreateInstance(o.el).hide();
        else if (o.kind === 'lightbox' && typeof pigPlayer !== 'undefined') pigPlayer.closeFullArt();
    },
    closeOverlays: function () {
        if (!this._overlayOpen) return;
        var o = this._overlayOpen;
        this._overlayOpen = null;
        this.closeOverlay(o);
    },

    // ── Leaving PIG while music plays ───────────────────────────────
    armGuard: function () {
        if (this._guardArmed) return;
        this._guardArmed = true;
        try { if (sessionStorage.getItem('pigGuard') === '1') return; sessionStorage.setItem('pigGuard', '1'); } catch (e) { }
        history.replaceState({ pig: 'base' }, '', location.pathname + location.search);
        history.pushState({ pig: 'page' }, '', location.pathname + location.search);
    },
    musicPlaying: function () {
        return typeof pigPlayer !== 'undefined' && pigPlayer.audio && !pigPlayer.audio.paused;
    },

    /// Navigate in place (used by Saved Music to jump to the home page).
    open: function (url) {
        if (this._overlayOpen) { var o = this._overlayOpen; this._overlayOpen = null; this.closeOverlay(o); }
        this.go(url, true);
    },

    onPop: function (e) {
        if (this._ignoreNextPop) { this._ignoreNextPop = false; return; }
        var state = e.state || {};
        // Back while a modal / menu / album art is open: just close it
        if (this._overlayOpen) {
            var o = this._overlayOpen;
            this._overlayOpen = null;
            this.closeOverlay(o);
            return;
        }
        if (state.pig === 'overlay') {
            // Forward onto an old overlay entry: nothing to reopen, step past it
            history.back();
            return;
        }
        if (state.pig === 'base') {
            // About to leave PIG
            if (this.musicPlaying() && !confirm('Leave PIG? Your music will stop.')) {
                history.pushState({ pig: 'page' }, '', location.pathname + location.search);
                return;
            }
            try { sessionStorage.removeItem('pigGuard'); } catch (err) { }
            history.back();
            return;
        }
        var target = location.pathname + location.search;
        if (target === this.currentUrl) return;
        this.go(target, false);
    }
};
document.addEventListener('DOMContentLoaded', function () { pigNav.init(); });
// ── Service worker (PWA) ──
if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
        // updateViaCache 'none': always check the network for a new sw.js
        navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch(function (e) {
            console.warn('SW registration failed', e);
        });
    });
}
