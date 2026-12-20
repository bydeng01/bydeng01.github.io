/* Desk pets: cat stickers that sit at the bottom of the window.
   Drag one anywhere and let go: it falls back down. Click one to see its name.
   The cats are solid: they bounce off each other. */
(function () {
    'use strict';

    // name:  text shown in the bubble when the cat is clicked
    // size:  display width in px on a desktop screen
    // w, h:  pixel size of the image file (sets the shape before it loads)
    var PETS = [
        { file: 'cat1.webp', name: '椰子', size: 96,  w: 438, h: 400 },
        { file: 'cat2.webp', name: 'kiwi', size: 132, w: 438, h: 304 },
        { file: 'cat3.webp', name: '二千五', size: 132, w: 438, h: 325 }
    ];

    var GRAVITY = 2600;        // px / s^2
    var BOUNCE = 0.38;         // speed kept after hitting the floor
    var WALL_BOUNCE = 0.5;     // speed kept after hitting a side or the top
    var PET_BOUNCE = 0.6;      // speed kept when two cats hit each other
    var BODY = 0.46;           // a cat's body is an ellipse: its radii as a share of the image box
    var FRICTION = 7;          // how fast sliding along the floor dies out
    var MAX_THROW = 2200;      // px / s
    var CLICK_SLOP = 6;        // px of movement that still counts as a click
    var STORE_KEY = 'deskPets.v1';

    var script = document.currentScript;
    var imageBase = new URL('../figures/pets/', script ? script.src : location.href);
    var reducedMotion = window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    var layer, pets = [], running = false, lastFrame = 0, topZ = 1, lastW = 0;

    var CSS = [
        '.pets-layer{position:fixed;inset:0;pointer-events:none;z-index:900;overflow:hidden}',
        '.pet{position:absolute;left:0;top:0;pointer-events:auto;touch-action:none;cursor:grab;',
        'user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;will-change:transform}',
        '.pet img{display:block;width:100%;height:auto;pointer-events:none;transform-origin:50% 100%;',
        'filter:drop-shadow(0 1px 1px rgba(0,0,0,.3)) drop-shadow(0 5px 9px rgba(0,0,0,.16));',
        'transition:transform .18s ease;animation:pet-breathe 3.6s ease-in-out infinite}',
        '.pet.is-held{cursor:grabbing}',
        '.pet.is-held img{animation:none;transform:rotate(var(--tilt,0deg)) scale(1.08)}',
        '.pet.is-landing img{animation:pet-squash .3s ease-out}',
        '.pet-bubble{position:absolute;left:50%;bottom:100%;padding:4px 11px;border-radius:999px;',
        'background:rgba(29,29,31,.92);color:#fff;font:600 13px/1.4 Inter,-apple-system,',
        'BlinkMacSystemFont,"Segoe UI",sans-serif;white-space:nowrap;pointer-events:none;opacity:0;',
        'transform:translate(-50%,6px) scale(.9);transition:opacity .16s ease,transform .16s ease}',
        '.pet-bubble::after{content:"";position:absolute;left:50%;top:100%;margin-left:-5px;',
        'border:5px solid transparent;border-top-color:rgba(29,29,31,.92)}',
        '.pet.is-talking .pet-bubble{opacity:1;transform:translate(-50%,-4px) scale(1)}',
        '@keyframes pet-breathe{0%,100%{transform:scale(1,1)}50%{transform:scale(1.012,1.03)}}',
        '@keyframes pet-squash{0%{transform:scale(1.1,.86)}55%{transform:scale(.97,1.04)}100%{transform:scale(1,1)}}',
        '@media (prefers-reduced-motion:reduce){.pet img,.pet.is-landing img{animation:none}}',
        '@media print{.pets-layer{display:none}}'
    ].join('');

    function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

    function readStore() {
        try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
    }

    function writeStore() {
        var out = {};
        var W = layer.clientWidth;
        pets.forEach(function (p) {
            var span = W - p.w;
            out[p.file] = span > 0 ? p.x / span : 1;
        });
        try { localStorage.setItem(STORE_KEY, JSON.stringify(out)); } catch (e) { /* private mode */ }
    }

    function floorOf(p) { return layer.clientHeight - p.h; }

    function draw(p) {
        p.el.style.transform = 'translate3d(' + p.x.toFixed(1) + 'px,' + p.y.toFixed(1) + 'px,0)';
    }

    // Size every cat for the current window and stand it on the floor.
    function layout(useStore) {
        var W = layer.clientWidth;
        var scale = W < 600 ? 0.6 : 1;
        var saved = useStore ? readStore() : null;
        var right = W - 24;
        for (var i = pets.length - 1; i >= 0; i--) {
            var p = pets[i];
            var oldSpan = lastW - p.w;
            var frac = p.w && oldSpan > 0 ? p.x / oldSpan : null;
            p.w = Math.round(p.size * scale);
            p.h = Math.round(p.w * p.ratio);
            p.el.style.width = p.w + 'px';
            var span = Math.max(0, W - p.w);
            if (saved) {
                p.x = typeof saved[p.file] === 'number' ? saved[p.file] * span : right - p.w;
                right -= p.w + 14;
            } else if (frac !== null) {
                p.x = frac * span;
            }
            p.x = clamp(p.x, 0, span);
            if (!p.held) {
                if (saved || p.resting || p.y > floorOf(p)) {
                    p.y = floorOf(p); p.vx = 0; p.vy = 0; p.resting = true;
                }
            }
        }
        lastW = W;
        spread();
        pets.forEach(function (p) { if (!p.held) draw(p); });
    }

    function land(p) {
        if (reducedMotion) return;
        p.el.classList.remove('is-landing');
        void p.el.offsetWidth;                       // restart the animation
        p.el.classList.add('is-landing');
    }

    function grounded(p) { return !p.held && p.y >= floorOf(p) - 0.5; }

    function kick(p, vx, vy) {
        p.vx = clamp(p.vx + vx, -MAX_THROW, MAX_THROW);
        p.vy = clamp(p.vy + vy, -MAX_THROW, MAX_THROW);
    }

    // Keep a cat inside the window, and turn it back if it is moving into an edge.
    function contain(p) {
        var right = Math.max(0, layer.clientWidth - p.w);
        var floor = floorOf(p);
        if (p.x < 0) { p.x = 0; if (p.vx < 0) p.vx = -p.vx * WALL_BOUNCE; }
        else if (p.x > right) { p.x = right; if (p.vx > 0) p.vx = -p.vx * WALL_BOUNCE; }
        if (p.y < 0) { p.y = 0; if (p.vy < 0) p.vy = -p.vy * WALL_BOUNCE; }
        if (p.y >= floor) {
            p.y = floor;
            if (p.vy > 260) {
                if (p.vy > 600) land(p);
                p.vy = -p.vy * BOUNCE;
            } else if (p.vy > 0) {
                p.vy = 0;
            }
        }
    }

    // A cat standing on the floor slides to a stop, then goes to sleep.
    function settle(p, dt) {
        if (!grounded(p) || Math.abs(p.vy) > 30) return;
        p.vx *= Math.exp(-FRICTION * dt);
        if (Math.abs(p.vx) < 8) { p.vx = 0; p.vy = 0; p.y = floorOf(p); p.resting = true; }
    }

    // Two cats touch when their body ellipses overlap. Push them apart along the
    // line of contact and, if they were closing in, bounce them off each other.
    // A held cat follows the pointer and does not give way.
    function collide(a, b) {
        if ((a.held && b.held) || (a.resting && b.resting)) return false;
        var rx = BODY * (a.w + b.w), ry = BODY * (a.h + b.h);
        var dx = b.x + b.w / 2 - a.x - a.w / 2;
        var dy = b.y + b.h / 2 - a.y - a.h / 2;
        if (Math.abs(dx) < 6) dx = dx < 0 ? -6 : 6;      // a cat never balances on another
        var q = dx * dx / (rx * rx) + dy * dy / (ry * ry);
        if (q >= 1) return false;

        // direction of contact, from a to b, and how deep the bodies overlap along it
        var nx = dx / (rx * rx), ny = dy / (ry * ry);
        var len = Math.hypot(nx, ny);
        nx /= len; ny /= len;
        var curve = nx * nx / (rx * rx) + ny * ny / (ry * ry);
        var depth = (Math.sqrt(len * len + curve * (1 - q)) - len) / curve;

        // the bigger cat is heavier and moves less
        var ia = a.held ? 0 : 1 / (a.w * a.h);
        var ib = b.held ? 0 : 1 / (b.w * b.h);
        var push = depth / (ia + ib);
        a.x -= push * ia * nx; a.y -= push * ia * ny;
        b.x += push * ib * nx; b.y += push * ib * ny;

        a.resting = false;
        b.resting = false;
        var vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (vn >= 0) return true;                        // already moving apart

        // a cat standing on the floor cannot be driven into it, only sideways
        var ga = ny < 0 && grounded(a), gb = ny > 0 && grounded(b);
        var ka = ga ? ia * nx * nx : ia, kb = gb ? ib * nx * nx : ib;
        if (ka + kb === 0) return true;
        var hit = -(1 + (vn < -120 ? PET_BOUNCE : 0)) * vn / (ka + kb);
        kick(a, -hit * ia * nx, ga ? 0 : -hit * ia * ny);
        kick(b, hit * ib * nx, gb ? 0 : hit * ib * ny);
        if (vn < -600) {
            if (!a.held) land(a);
            if (!b.held) land(b);
        }
        return true;
    }

    function collideAll() {
        var hit = false;
        for (var i = 0; i < pets.length; i++) {
            for (var j = i + 1; j < pets.length; j++) {
                if (collide(pets[i], pets[j])) hit = true;
            }
        }
        return hit;
    }

    // How far apart the centres of two cats standing on the floor must be.
    function reach(a, b) {
        var ry = BODY * (a.h + b.h), dy = (a.h - b.h) / 2;
        return BODY * (a.w + b.w) * Math.sqrt(1 - dy * dy / (ry * ry)) + 0.01;
    }

    // Stand sleeping cats side by side where they overlap, without any motion.
    function spread() {
        var row = pets.filter(function (p) { return p.resting; }).sort(function (a, b) {
            return a.x + a.w / 2 - b.x - b.w / 2;
        });
        var i, a, b;
        for (i = 1; i < row.length; i++) {               // left to right: step clear of the neighbour
            a = row[i - 1]; b = row[i];
            b.x = Math.max(b.x, a.x + a.w / 2 + reach(a, b) - b.w / 2);
        }
        for (i = row.length - 1; i >= 0; i--) {          // right to left: back inside the window
            a = row[i]; b = row[i + 1];
            a.x = Math.min(a.x, b ? b.x + b.w / 2 - reach(a, b) - a.w / 2 : layer.clientWidth - a.w);
            a.x = Math.max(0, a.x);
        }
    }

    function frame(now) {
        var dt = Math.min(0.032, (now - lastFrame) / 1000);
        lastFrame = now;
        var active = false;

        pets.forEach(function (p) {
            if (p.held) {
                if (now - p.movedAt > 90) { p.vx = 0; p.vy = 0; }    // the pointer has stopped
            } else if (!p.resting) {
                p.vy += GRAVITY * dt;
                p.x += p.vx * dt;
                p.y += p.vy * dt;
                contain(p);
            }
        });

        for (var n = 0; n < 4 && collideAll(); n++) {
            pets.forEach(function (p) { if (!p.held) contain(p); });
        }

        pets.forEach(function (p) {
            if (p.held) { active = true; return; }
            if (p.resting) return;
            settle(p, dt);
            draw(p);
            if (!p.resting) active = true;
        });
        if (active) { requestAnimationFrame(frame); return; }
        running = false;
        spread();                                        // tidy up any last sliver of overlap
        pets.forEach(draw);
        writeStore();
    }

    function start() {
        if (running || reducedMotion) return;
        running = true;
        lastFrame = performance.now();
        requestAnimationFrame(frame);
    }

    function wake(p) {
        p.resting = false;
        start();
    }

    function talk(p) {
        p.el.classList.add('is-talking');
        clearTimeout(p.talkTimer);
        p.talkTimer = setTimeout(function () { p.el.classList.remove('is-talking'); }, 2000);
    }

    function release(p) {
        p.held = false;
        p.el.classList.remove('is-held');
        p.el.style.removeProperty('--tilt');
        if (reducedMotion) {
            p.y = floorOf(p); p.vx = 0; p.vy = 0; p.resting = true;
            spread();
            pets.forEach(function (q) { if (!q.held) draw(q); });
            writeStore();
            return;
        }
        wake(p);
    }

    function attach(p) {
        var el = p.el;
        var grabX = 0, grabY = 0, startX = 0, startY = 0, lastX = 0, lastY = 0, lastT = 0;
        var moved = false, pointerId = null;

        el.addEventListener('pointerdown', function (e) {
            if (pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
            e.preventDefault();
            pointerId = e.pointerId;
            el.setPointerCapture(pointerId);
            p.held = true;
            p.resting = false;
            p.vx = 0; p.vy = 0;
            moved = false;
            grabX = e.clientX - p.x; grabY = e.clientY - p.y;
            startX = lastX = e.clientX; startY = lastY = e.clientY;
            lastT = p.movedAt = performance.now();
            el.style.zIndex = ++topZ;
            el.classList.add('is-held');
            el.classList.remove('is-landing');
            start();                                 // so a held cat can push the others
        });

        el.addEventListener('pointermove', function (e) {
            if (e.pointerId !== pointerId) return;
            var now = performance.now();
            var dt = Math.max(1, now - lastT) / 1000;
            // smoothed pointer speed, so a flick on release throws the cat
            p.vx = 0.6 * ((e.clientX - lastX) / dt) + 0.4 * p.vx;
            p.vy = 0.6 * ((e.clientY - lastY) / dt) + 0.4 * p.vy;
            lastX = e.clientX; lastY = e.clientY; lastT = p.movedAt = now;

            if (!moved && Math.hypot(e.clientX - startX, e.clientY - startY) > CLICK_SLOP) {
                moved = true;
                el.classList.remove('is-talking');
            }
            if (!moved) return;
            p.x = clamp(e.clientX - grabX, 0, Math.max(0, layer.clientWidth - p.w));
            p.y = clamp(e.clientY - grabY, 0, floorOf(p));
            el.style.setProperty('--tilt', clamp(p.vx / 60, -16, 16).toFixed(1) + 'deg');
            draw(p);
        });

        function end(e) {
            if (e.pointerId !== pointerId) return;
            pointerId = null;
            if (!moved) {
                // a click: say the name and do a little hop
                p.vx = 0;
                p.vy = e.type === 'pointerup' && p.y >= floorOf(p) - 1 ? -460 : 0;
                if (e.type === 'pointerup') talk(p);
            } else if (performance.now() - lastT > 90) {
                p.vx = 0; p.vy = 0;               // held still before letting go
            } else {
                p.vx = clamp(p.vx, -MAX_THROW, MAX_THROW);
                p.vy = clamp(p.vy, -MAX_THROW, MAX_THROW);
            }
            release(p);
        }
        el.addEventListener('pointerup', end);
        el.addEventListener('pointercancel', end);
        el.addEventListener('animationend', function (e) {
            if (e.animationName === 'pet-squash') el.classList.remove('is-landing');
        });
    }

    function init() {
        var style = document.createElement('style');
        style.textContent = CSS;
        document.head.appendChild(style);

        layer = document.createElement('div');
        layer.className = 'pets-layer';
        layer.setAttribute('aria-hidden', 'true');

        PETS.forEach(function (cfg, i) {
            var el = document.createElement('div');
            el.className = 'pet';

            var img = document.createElement('img');
            img.src = new URL(cfg.file, imageBase).href;
            img.alt = '';
            img.width = cfg.w;
            img.height = cfg.h;
            img.draggable = false;
            img.style.animationDelay = (-1.2 * i) + 's';

            var bubble = document.createElement('span');
            bubble.className = 'pet-bubble';
            bubble.textContent = cfg.name;

            el.appendChild(img);
            el.appendChild(bubble);
            layer.appendChild(el);

            var p = {
                el: el, file: cfg.file, size: cfg.size, ratio: cfg.h / cfg.w,
                x: 0, y: 0, vx: 0, vy: 0, w: 0, h: 0, held: false, resting: true, movedAt: 0, talkTimer: 0
            };
            pets.push(p);
            attach(p);
        });

        document.body.appendChild(layer);
        layout(true);
        window.addEventListener('resize', function () { layout(false); });
    }

    if (document.body) init();
    else document.addEventListener('DOMContentLoaded', init);
})();
