// Autoplay when Bluetooth audio connects. A switch in the navbar (left = on, right = off), remembered per device.
// Browsers cannot see Bluetooth connections directly. What a page can see is the list of audio devices
// (navigator.mediaDevices) and an event when it changes, which fires when a headset, speaker or car stereo
// connects while PIG is open. Every decision is also sent to the server log (kind "autoplay") so it can be tuned.
var pigAutoplay = {
    KEY: 'pigAutoplayBt',
    MIC_KEY: 'pigAutoplayMicAsked',
    NOT_BLUETOOTH: /wired|usb|speakerphone|earpiece|built-?in|internal|line ?(in|out)|3\.5|default - |communications/i,
    // not 'headset': Android names the phone's own earpiece "Headset earpiece"
    BLUETOOTH: /bluetooth|a2dp|hands-?free|hfp|buds|airpods|beats|\bwh-|\bwf-|\bcar\b/i,
    _prev: [],
    _timer: null,
    _lastFire: 0,

    get on() { try { return localStorage.getItem(this.KEY) === 'on'; } catch (e) { return false; } },
    set on(v) { try { localStorage.setItem(this.KEY, v ? 'on' : 'off'); } catch (e) { } },

    init() {
        this.btn = document.getElementById('pigAutoplaySwitch');
        if (!this.btn) return;
        this.supported = !!(navigator.mediaDevices && navigator.mediaDevices.enumerateDevices);
        this.btn.addEventListener('click', () => this.toggle());
        this.paint();
        if (this.supported) {
            navigator.mediaDevices.addEventListener('devicechange', () => this.onChange());
            if (this.on) this.snapshot().then(() => this.checkAtStart());
        } else {
            this.btn.title = 'This browser cannot detect audio devices, so autoplay on Bluetooth will not work here.';
        }
    },

    paint() {
        var on = this.on;
        this.btn.setAttribute('aria-checked', on ? 'true' : 'false');
        var label = document.getElementById('pigAutoplayLabel');
        if (label) label.textContent = 'Autoplay when Bluetooth connects: ' + (on ? 'on' : 'off');
    },
    say(text) {
        var s = document.getElementById('pigAutoplayStatus');
        if (s) s.textContent = text;
    },

    async toggle() {
        var turningOn = !this.on;
        this.on = turningOn;
        this.paint();
        this.say('Autoplay when Bluetooth connects is ' + (turningOn ? 'on' : 'off'));
        if (turningOn && this.supported) {
            await this.askForNames();
            await this.snapshot();
        }
    },

    // Device names are only visible once the microphone permission has been granted at least once.
    // PIG never records: the stream is stopped immediately.
    async askForNames() {
        var asked = false;
        try { asked = localStorage.getItem(this.MIC_KEY) === '1'; } catch (e) { }
        if (asked || !navigator.mediaDevices.getUserMedia) return;
        try { localStorage.setItem(this.MIC_KEY, '1'); } catch (e) { }
        try {
            var stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            stream.getTracks().forEach(t => t.stop());
        } catch (e) { /* denied: still works, just without device names */ }
    },

    async list() {
        try {
            var all = await navigator.mediaDevices.enumerateDevices();
            return all.filter(d => d.kind === 'audiooutput' || d.kind === 'audioinput')
                .map(d => ({ kind: d.kind, id: d.deviceId || '', label: d.label || '' }));
        } catch (e) { return []; }
    },
    async snapshot() { this._prev = await this.list(); },

    onChange() {
        if (!this.on) return;
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this.handleChange(), 1500); // one event per device is several events
    },

    async handleChange() {
        var now = await this.list();
        var prev = this._prev;
        this._prev = now;
        var added = [];
        var count = k => now.filter(d => d.kind === k).length - prev.filter(d => d.kind === k).length;
        var haveIds = now.some(d => d.id);
        if (haveIds) {
            added = now.filter(d => !prev.some(p => p.kind === d.kind && p.id === d.id));
        } else if (count('audiooutput') > 0 || count('audioinput') > 0) {
            // No permission: only counts are visible
            added = [{ kind: count('audiooutput') > 0 ? 'audiooutput' : 'audioinput', id: '', label: '' }];
        }
        if (!added.length) { this.record('devicechange', 'no new audio device (removed or unchanged)', now); return; }
        var labels = added.map(d => d.label).filter(Boolean);
        var looksWired = labels.length > 0 && labels.every(l => this.NOT_BLUETOOTH.test(l) && !this.BLUETOOTH.test(l));
        if (looksWired) { this.record('devicechange', 'new device is not Bluetooth: ' + labels.join(', '), now); return; }
        if (Date.now() - this._lastFire < 30000) { this.record('devicechange', 'ignored: fired less than 30 s ago', now); return; }
        this._lastFire = Date.now();
        var result = await this.start();
        this.record('devicechange', 'new device ' + (labels.join(', ') || '(name hidden)') + ' -> ' + result, now);
    },

    // PIG was opened while Bluetooth audio is already connected (for example by a phone automation)
    async checkAtStart() {
        var now = this._prev;
        var bt = now.filter(d => d.label && this.BLUETOOTH.test(d.label));
        if (!bt.length) { this.record('start', now.length + ' audio devices, none recognised as Bluetooth', now); return; }
        // wait for the saved selections to load into the queue
        for (var i = 0; i < 20 && !(window.pigPlayer && pigPlayer.playlist && pigPlayer.playlist.length); i++)
            await new Promise(r => setTimeout(r, 500));
        this._lastFire = Date.now();
        var result = await this.start();
        this.record('start', 'Bluetooth already connected: ' + bt.map(d => d.label).join(', ') + ' -> ' + result, now);
    },

    async start() {
        var p = window.pigPlayer;
        if (!p || !p.audio) return 'no player on this page';
        if (!p.audio.paused) return 'already playing';
        var resumable = p._currentSong && p.audio.src && p.audio.src !== location.href;
        if (resumable) {
            try { await p.audio.play(); return 'resumed'; }
            catch (e) { return this.blocked(); }
        }
        if (p.playlist && p.playlist.length) {
            p.toggle();
            await new Promise(r => setTimeout(r, 2500));
            return p.audio.paused ? this.blocked() : 'started';
        }
        return 'nothing queued (pick music first)';
    },

    // The browser refused to start sound without a tap: start on the next tap anywhere
    blocked() {
        var p = window.pigPlayer;
        this.say('Your browser blocked autoplay. Tap anywhere to start the music.');
        if (this.btn) this.btn.title = 'Autoplay was blocked by the browser. Tap anywhere to start the music.';
        var go = () => { if (p && p.audio && p.audio.paused) p.audio.play().catch(() => { }); };
        document.addEventListener('pointerdown', go, { once: true, capture: true });
        return 'blocked by the browser (will start on your next tap)';
    },

    // One line in the server log (docker logs ... | grep autoplay) so detection can be tuned per phone
    record(where, text, devices) {
        if (!window.pigPlayer || !pigPlayer.reportProblem) return;
        var names = devices.map(d => d.kind.replace('audio', '') + ':' + (d.label || '?')).join('; ');
        pigPlayer.reportProblem({ kind: 'autoplay', message: where + ': ' + text + ' | devices: ' + names });
    }
};
document.addEventListener('DOMContentLoaded', () => pigAutoplay.init());
