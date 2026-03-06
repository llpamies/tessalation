const ident = [1, 0, 0, 0, 1, 0];
let to_screen = [20, 0, 0, 0, -20, 0];
let sys;

let rotation_angle = 0;
let dragging = false;
let delete_mode = false;
let recolor_mode = false;
const deleted_tiles = new Set();
const custom_colors = new Map();

const currentPalette = [[196, 201, 169], [156, 160, 116], [247, 252, 248], [100, 100, 100]];

const getTileId = (mat) => {
    // Generate a unique ID string from the matrix components
    return mat.map(n => n.toFixed(4)).join(',');
};

const getTileColor = (mat) => {
    const id = getTileId(mat);
    if (custom_colors.has(id)) return custom_colors.get(id);
    // A simple high-entropy hash to prevent clustering
    const h = Math.abs(mat[2] * 12345.67 + mat[5] * 8901.23);
    return Math.floor((h - Math.floor(h)) * 4);
};


const dot = (a, b, c, d) => a * c + b * d;

function transPt(M, P) {
    return { x: dot(M[0], M[1], P.x, P.y) + M[2], y: dot(M[3], M[4], P.x, P.y) + M[5] };
}

function mul(A, B) {
    const t = transPt(A, { x: B[2], y: B[5] });
    return [
        dot(A[0], A[1], B[0], B[3]), dot(A[0], A[1], B[1], B[4]), t.x,
        dot(A[3], A[4], B[0], B[3]), dot(A[3], A[4], B[1], B[4]), t.y
    ];
}

function trot(ang) {
    const c = cos(ang), s = sin(ang);
    return [c, -s, 0, s, c, 0];
}

function ttrans(tx, ty) {
    return [1, 0, tx, 0, 1, ty];
}

function isPointInPolygon(p, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x, yi = poly[i].y;
        const xj = poly[j].x, yj = poly[j].y;
        const intersect = ((yi > p.y) !== (yj > p.y)) &&
            (p.x < (xj - xi) * (p.y - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
    }
    return inside;
}


class CurvyShape {
    constructor(pts, quad, label) {
        this.quad = quad;
        this.label = label;
        this.basePts = pts;
        this.pts = [pts[pts.length - 1]];
        for (const p of pts) {
            const prev = this.pts[this.pts.length - 1];
            const v = { x: p.x - prev.x, y: p.y - prev.y }, w = { x: -v.y, y: v.x };
            this.pts.push({ x: prev.x + 0.5 * v.x - 0.5 * w.x, y: prev.y + 0.5 * v.y - 0.5 * w.y });
            this.pts.push({ x: prev.x + 0.5 * v.x + 0.5 * w.x, y: prev.y + 0.5 * v.y + 0.5 * w.y });
            this.pts.push(p);
        }
    }

    getVertices() { return this.basePts; }

    collect(S, leaves) {
        leaves.push({ shape: this, xform: S });
    }

    draw(S, colorIndex) {
        const col = currentPalette[colorIndex % 4];
        fill(...col);
        strokeWeight(0.1);
        stroke(0);

        beginShape();
        const tp = transPt(S, this.pts[0]);
        vertex(tp.x, tp.y);

        for (let idx = 1; idx < this.pts.length; idx += 3) {
            const a = transPt(S, this.pts[idx]);
            const b = transPt(S, this.pts[idx + 1]);
            const c = transPt(S, this.pts[idx + 2]);

            bezierVertex(a.x, a.y, b.x, b.y, c.x, c.y);
        }
        endShape(CLOSE);
    }

    streamSVG(S, stream, colorIndex) {
        const tp = transPt(S, this.pts[0]);

        var s = `<path d="M ${tp.x} ${tp.y}`;

        for (let idx = 1; idx < this.pts.length; idx += 3) {
            const a = transPt(S, this.pts[idx]);
            const b = transPt(S, this.pts[idx + 1]);
            const c = transPt(S, this.pts[idx + 2]);

            s = s + ` C ${a.x} ${a.y} ${b.x} ${b.y} ${c.x} ${c.y}`;
        }
        const col = currentPalette[colorIndex % 4];

        s = s + `" stroke="black" stroke-weight="0.1" fill="rgb(${col[0]},${col[1]},${col[2]})" />`;
        stream.push(s);
    }
}

class Meta {
    constructor() {
        this.geoms = [];
        this.quad = [];
    }

    addChild(g, T) {
        this.geoms.push({ geom: g, xform: T });
    }

    collect(S, leaves) {
        for (let g of this.geoms) {
            g.geom.collect(mul(S, g.xform), leaves);
        }
    }
}

function buildSpectreBase() {
    const spectre = [
        { x: 0, y: 0 }, { x: 1.0, y: 0.0 }, { x: 1.5, y: -0.8660254037844386 },
        { x: 2.366025403784439, y: -0.36602540378443865 }, { x: 2.366025403784439, y: 0.6339745962155614 },
        { x: 3.366025403784439, y: 0.6339745962155614 }, { x: 3.866025403784439, y: 1.5 }, { x: 3.0, y: 2.0 },
        { x: 2.133974596215561, y: 1.5 }, { x: 1.6339745962155614, y: 2.3660254037844393 },
        { x: 0.6339745962155614, y: 2.3660254037844393 }, { x: -0.3660254037844386, y: 2.3660254037844393 },
        { x: -0.866025403784439, y: 1.5 }, { x: 0.0, y: 1.0 }
    ];

    const spectre_keys = [spectre[3], spectre[5], spectre[7], spectre[11]];
    const ret = {};

    for (const lab of ['Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Phi', 'Psi']) {
        ret[lab] = new CurvyShape(spectre, spectre_keys, lab);
    }

    const mystic = new Meta();
    mystic.addChild(new CurvyShape(spectre, spectre_keys, 'Gamma1'), [1, 0, 0, 0, 1, 0]);
    mystic.addChild(new CurvyShape(spectre, spectre_keys, 'Gamma2'),
        mul(ttrans(spectre[8].x, spectre[8].y), trot(PI / 6)));
    mystic.quad = spectre_keys;
    ret['Gamma'] = mystic;

    return ret;
}



function buildSupertiles(sys) {
    // First, use any of the nine-unit tiles in sys to obtain
    // a list of transformation matrices for placing tiles within
    // supertiles.

    const quad = sys['Delta'].quad;
    const R = [-1, 0, 0, 0, 1, 0];

    const t_rules = [
        [60, 3, 1], [0, 2, 0], [60, 3, 1], [60, 3, 1],
        [0, 2, 0], [60, 3, 1], [-120, 3, 3]];

    const Ts = [ident];
    let total_ang = 0;
    let rot = ident;
    const tquad = [...quad];
    for (const [ang, from, to] of t_rules) {
        total_ang += ang;
        if (ang != 0) {
            rot = trot(radians(total_ang));
            for (let i = 0; i < 4; ++i) tquad[i] = transPt(rot, quad[i]);
        }

        const last = Ts[Ts.length - 1];
        const p2 = transPt(last, quad[from]);
        Ts.push(mul(ttrans(p2.x - tquad[to].x, p2.y - tquad[to].y), rot));
    }

    for (let idx = 0; idx < Ts.length; ++idx) {
        Ts[idx] = mul(R, Ts[idx]);
    }

    // Now build the actual supertiles, labelling appropriately.
    const super_rules = {
        'Gamma': ['Pi', 'Delta', 'null', 'Theta', 'Sigma', 'Xi', 'Phi', 'Gamma'],
        'Delta': ['Xi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
        'Theta': ['Psi', 'Delta', 'Pi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
        'Lambda': ['Psi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
        'Xi': ['Psi', 'Delta', 'Pi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'],
        'Pi': ['Psi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma'],
        'Sigma': ['Xi', 'Delta', 'Xi', 'Phi', 'Sigma', 'Pi', 'Lambda', 'Gamma'],
        'Phi': ['Psi', 'Delta', 'Psi', 'Phi', 'Sigma', 'Pi', 'Phi', 'Gamma'],
        'Psi': ['Psi', 'Delta', 'Psi', 'Phi', 'Sigma', 'Psi', 'Phi', 'Gamma']
    };
    const super_quad = [
        transPt(Ts[6], quad[2]),
        transPt(Ts[5], quad[1]),
        transPt(Ts[3], quad[2]),
        transPt(Ts[0], quad[1])];

    const ret = {};

    for (const [lab, subs] of Object.entries(super_rules)) {
        const sup = new Meta();
        for (let idx = 0; idx < 8; ++idx) {
            if (subs[idx] == 'null') {
                continue;
            }
            sup.addChild(sys[subs[idx]], Ts[idx]);
        }
        sup.quad = super_quad;

        ret[lab] = sup;
    }

    return ret;
}


function setup() {
    let canvas = createCanvas(windowWidth, windowHeight);
    canvas.parent('canvas-container');
    sys = buildSpectreBase();

    // Connect HTML controls
    const buildBtn = document.getElementById('build-btn');
    const saveBtn = document.getElementById('save-btn');
    const deleteBtn = document.getElementById('delete-btn');
    const recolorBtn = document.getElementById('recolor-btn');
    const rotationSlider = document.getElementById('rotation-slider');
    const rotationValue = document.getElementById('rotation-value');

    buildBtn.addEventListener('click', () => {
        sys = buildSupertiles(sys);
        loop();
    });

    saveBtn.addEventListener('click', () => {
        const stream = [];
        stream.push(`<svg viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">`);
        stream.push(`<g transform="translate(${width / 2},${height / 2}) rotate(${degrees(rotation_angle)})">`);

        const leaves = [];
        sys.Delta.collect(ident, leaves);
        for (const leaf of leaves) {
            const id = getTileId(leaf.xform);
            if (deleted_tiles.has(id)) continue;
            leaf.shape.streamSVG(mul(to_screen, leaf.xform), stream, getTileColor(leaf.xform));
        }

        stream.push('</g>');
        stream.push('</svg>');

        saveStrings(stream, 'output', 'svg');
    });

    deleteBtn.addEventListener('click', () => {
        delete_mode = !delete_mode;
        if (delete_mode) recolor_mode = false;
        updateUI();
        loop();
    });

    recolorBtn.addEventListener('click', () => {
        recolor_mode = !recolor_mode;
        if (recolor_mode) delete_mode = false;
        updateUI();
        loop();
    });

    function updateUI() {
        deleteBtn.classList.toggle('active', delete_mode);
        deleteBtn.textContent = `Delete: ${delete_mode ? 'ON' : 'OFF'}`;
        recolorBtn.classList.toggle('active', recolor_mode);
        recolorBtn.textContent = `Recolor: ${recolor_mode ? 'ON' : 'OFF'}`;
    }

    rotationSlider.addEventListener('input', (e) => {
        rotation_angle = parseFloat(e.target.value);
        rotationValue.textContent = Math.floor(rotation_angle * 180 / Math.PI);
        loop();
    });
}

function draw() {
    background(13, 13, 43); // Match the dark background

    push();
    translate(width / 2, height / 2);
    rotate(rotation_angle);

    applyMatrix(
        to_screen[0], to_screen[3],
        to_screen[1], to_screen[4],
        to_screen[2], to_screen[5]);

    const leaves = [];
    sys.Delta.collect(ident, leaves);
    for (const leaf of leaves) {
        const id = getTileId(leaf.xform);
        if (deleted_tiles.has(id)) continue;
        leaf.shape.draw(leaf.xform, getTileColor(leaf.xform));
    }

    pop();
    noLoop();
}

function windowResized() {
    resizeCanvas(windowWidth, windowHeight);
}

function mousePressed(e) {
    if (e.target.tagName !== 'CANVAS') return;

    if (delete_mode || recolor_mode) {
        // Find which tile was clicked
        const leaves = [];
        sys.Delta.collect(ident, leaves);

        // Pre-calculate full screen matrix components
        let c = cos(rotation_angle);
        let s = sin(rotation_angle);
        let centerX = width / 2;
        let centerY = height / 2;

        for (const leaf of leaves) {
            const id = getTileId(leaf.xform);
            if (deleted_tiles.has(id)) continue;

            // Transform leaf's base vertices to screen coords
            const screenVerts = leaf.shape.basePts.map(p => {
                // Leaf local -> Pre-rotation screen
                let lp = transPt(mul(to_screen, leaf.xform), p);
                // Pre-rotation screen -> final screen
                let rx = lp.x * c - lp.y * s;
                let ry = lp.x * s + lp.y * c;
                return { x: rx + centerX, y: ry + centerY };
            });

            if (isPointInPolygon({ x: mouseX, y: mouseY }, screenVerts)) {
                if (delete_mode) {
                    deleted_tiles.add(id);
                } else if (recolor_mode) {
                    const currentColor = getTileColor(leaf.xform);
                    custom_colors.set(id, (currentColor + 1) % 4);
                }
                loop();
                return; // Only affect one tile at a time
            }
        }
    } else {
        dragging = true;
    }
    loop();
}

function mouseDragged() {
    if (dragging) {
        let dx = mouseX - pmouseX;
        let dy = mouseY - pmouseY;

        // Counter-rotate the drag vector so movement follows the mouse on screen
        let c = cos(-rotation_angle);
        let s = sin(-rotation_angle);
        let rdx = dx * c - dy * s;
        let rdy = dx * s + dy * c;

        to_screen = mul(ttrans(rdx, rdy), to_screen);
        loop();
        return false;
    }
}

function mouseWheel(e) {
    if (e.target.tagName !== 'CANVAS') return;
    let sc = e.delta > 0 ? 0.9 : 1.1;
    let mx = mouseX - width / 2;
    let my = mouseY - height / 2;

    // Counter-rotate the scale origin (mouse pos relative to center)
    let c = cos(-rotation_angle);
    let s = sin(-rotation_angle);
    let rmx = mx * c - my * s;
    let rmy = mx * s + my * c;

    let scale_mat = [sc, 0, (1 - sc) * rmx, 0, sc, (1 - sc) * rmy];
    to_screen = mul(scale_mat, to_screen);

    loop();
    return false;
}

function mouseReleased() {
    dragging = false;
    loop();
}