// The ground. A geometry clipmap: nested square rings of triangles centred on
// the camera, each ring twice as coarse as the one inside it, so there is
// half-metre detail underfoot and the horizon still costs almost nothing. The
// rings carry no heights of their own; the vertex shader reads the island's
// height grid, and the outer rows of every ring slide onto the next ring's
// grid so no seam opens between them.
import * as THREE from 'three/webgpu';
import {
    Fn, uniform, texture, textureLoad, vec2, vec3, vec4, float, ivec2, floor, fract, mix, max, abs, clamp,
    positionLocal, modelWorldMatrix, modelScale, cameraPosition, length, varying, uniformArray, int, log2, step,
} from 'three/tsl';
import { smoothstep } from './tsl.js';
import { WORLD } from './island.js';
import { dataTexture, sampleWrap } from './textures.js';
import { smoothstep as sstep } from './noise.js';
import { cliffLook } from './cliffs.js';
import { paintedSurface } from './painted.js';
import { scannedSurface } from './surface.js';

// distances at which the fine relief is fully present / gone
const DETAIL_NEAR = 110, DETAIL_FAR = 320;
const D1 = 1 / 23.0, D2 = 1 / 6.1, A1 = 0.55, A2 = 0.16;

// The fine relief the rings add to the island's heights in their vertex shader, for the CPU: from here on
// `island.heightAt` is the ground as it is drawn. (Called first of all: every place is measured from it.)
export function layRelief(island, rockTex, groundTex) {
    const rd = rockTex.userData.data, rs = rockTex.userData.size, gd = groundTex.userData.data, gs = groundTex.userData.size;
    island.detailAt = (x, z) => {
        const h = island.gridAt(x, z);
        const land = sstep(-1.5, 0.8, h);
        if (land <= 0) return 0;
        return ((sampleWrap(rd, rs, 3, x * D1, z * D1) - 0.5) * A1 + (sampleWrap(gd, gs, 2, x * D2, z * D2) - 0.5) * A2) * land;
    };
}

export function createTerrain({ island, cliffs, rockTex, groundTex, noiseTex, atmosphere, quality, sunDir, ground = null, footprints = null }) {
    const N = island.N, half = WORLD / 2, cell = island.cell;

    // ---- textures from the baked island
    // The height grid and its coarser copies, side by side in one texture. Far rings
    // read a copy as coarse as they are, so a ridge does not flicker as rings shift.
    // (r: the ground as it is; g: as the rings draw it, let back a little wherever a carved cliff stands in front)
    const pyr = buildPyramid(island.height, cliffs.drawn, N, cell);
    const hTex = dataTexture(pyr.data, pyr.W, pyr.H, { format: THREE.RGFormat, type: THREE.FloatType, linear: false });
    const mipInfo = uniformArray(pyr.levels.map((l) => new THREE.Vector4(l.ox, l.oy, l.size, l.cell)));
    const MIPS = pyr.levels.length;
    const infoA = dataTexture(island.infoA, N, N);
    const infoB = dataTexture(island.infoB, N, N);

    // Which ground the low sun reaches, at island scale: one sweep away from the sun
    // carrying the height of the shadow edge. Covers what the shadow cascades cannot reach.
    const sweep = bakeSunVisibility(island, sunDir), sunVis = sweep.vis;
    const infoC = dataTexture(sunVis, N, N, { format: THREE.RedFormat });
    // The same sweep kept as heights: how high the shadow of the hills stands over every cell, and the
    // ground under it. With these, anything in the air can ask whether the sun reaches it: a treetop
    // above the shadow line, a pterosaur, the haze a sunbeam crosses.
    let shadowData = null;
    const shadowTex = (() => {
        // a: the shade of the trees, written by light.js once the forest is planted (one texture, not two: the
        // ground's shader already reads as many as a phone allows)
        // r: the shadow line, g: the ground, b: the shadow line smoothed over some forty metres. A beam in the
        // haze is cut by the smoothed one: a ridge's every tooth, drawn as a streak through the air, reads as
        // a fault in the picture and not as light.
        const toHalf = THREE.DataUtils.toHalfFloat, d = new Uint16Array(N * N * 4), R = Math.max(2, Math.round(18 / cell));
        const tmp = new Float32Array(N * N), soft = new Float32Array(N * N);
        for (let j = 0; j < N; j++) { let a = 0; for (let i = -R; i <= R; i++) a += sweep.edge[j * N + Math.min(N - 1, Math.max(0, i))]; for (let i = 0; i < N; i++) { tmp[j * N + i] = a / (2 * R + 1); a += sweep.edge[j * N + Math.min(N - 1, i + R + 1)] - sweep.edge[j * N + Math.max(0, i - R)]; } }
        for (let i = 0; i < N; i++) { let a = 0; for (let j = -R; j <= R; j++) a += tmp[Math.min(N - 1, Math.max(0, j)) * N + i]; for (let j = 0; j < N; j++) { soft[j * N + i] = a / (2 * R + 1); a += tmp[Math.min(N - 1, j + R + 1) * N + i] - tmp[Math.max(0, j - R) * N + i]; } }
        for (let i = 0; i < N * N; i++) { d[i * 4] = toHalf(sweep.edge[i]); d[i * 4 + 1] = toHalf(island.height[i]); d[i * 4 + 2] = toHalf(soft[i]); d[i * 4 + 3] = 0; }
        shadowData = d;
        return dataTexture(d, N, N, { format: THREE.RGBAFormat, type: THREE.HalfFloatType });
    })();

    // ---- shader pieces
    const infoUV = (xz) => xz.add(half).div(cell).add(0.5).div(N);

    const mipHeight = Fn(([xz, m]) => {
        const info = mipInfo.element(m);
        const f = clamp(xz.add(half).div(info.w), 0.0, info.z.sub(1.001));
        const i = floor(f), u = f.sub(i);
        const ii = ivec2(i).add(ivec2(info.xy));
        const a = textureLoad(hTex, ii).rg, b = textureLoad(hTex, ii.add(ivec2(1, 0))).rg;
        const c = textureLoad(hTex, ii.add(ivec2(0, 1))).rg, d = textureLoad(hTex, ii.add(ivec2(1, 1))).rg;
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    });
    const gridHeight = Fn(([xz]) => mipHeight(xz, int(0)).x);
    // the lie of the land over some fifteen metres, without its bumps: what a wave feels of the bed
    const broadHeight = Fn(([xz]) => mipHeight(xz, int(Math.max(0, Math.round(Math.log2(14 / cell))))).x);

    // the height of the finished ground, fine relief included, for things that plant themselves in a vertex
    // shader (the ground cover): the same sum the rings below make
    // Not the height of the land but of the innermost ring's triangles: the fine relief is only known at the
    // ring's corners (it has grit and pebbles in it far smaller than a cell), and between corners the ground
    // that is actually drawn is flat. A plant rooted on the formula instead would stand a hand above its
    // own ground, or below it. The ring's diagonal alternates from cell to cell, so this does too.
    const groundHeight = Fn(([xz]) => {
        const S = quality.clipCell, g = xz.div(S), c = floor(g), f = g.sub(c);
        // each corner's whole height, as the ring's vertex shader makes it
        const corner = (ox, oz) => { const p = c.add(vec2(ox, oz)).mul(S), h = gridHeight(p); return h.add(texture(rockTex, p.mul(D1)).level(0).a.sub(0.5).mul(A1).add(texture(groundTex, p.mul(D2)).level(0).b.sub(0.5).mul(A2)).mul(smoothstep(-1.5, 0.8, h))); };
        const r00 = corner(0, 0), r10 = corner(1, 0), r01 = corner(0, 1), r11 = corner(1, 1);
        const even = mix(r00.add(r10.sub(r00).mul(f.x)).add(r11.sub(r10).mul(f.y)), r00.add(r01.sub(r00).mul(f.y)).add(r11.sub(r01).mul(f.x)), step(f.x, f.y));
        const odd = mix(r00.add(r10.sub(r00).mul(f.x)).add(r01.sub(r00).mul(f.y)), r11.add(r01.sub(r11).mul(float(1).sub(f.x))).add(r10.sub(r11).mul(float(1).sub(f.y))), step(1.0, f.x.add(f.y)));
        return mix(even, odd, fract(c.x.add(c.y).mul(0.5)).mul(2.0));
    });

    const HALF_CELLS = quality.clipN / 2;
    const vHeight = varying(float(0), 'vTerrainH');

    const positionNode = Fn(() => {
        const g = positionLocal.xz;
        const d = max(abs(g.x), abs(g.y)).div(HALF_CELLS);
        const k = smoothstep(0.72, 0.92, d);
        const odd = fract(g.mul(0.5)).mul(2.0);
        const gm = g.sub(odd.mul(k));
        const w = modelWorldMatrix.mul(vec4(gm.x, 0, gm.y, 1)).xz;
        // the copy that matches this ring, blended into the next ring's where the two meet
        const m = clamp(floor(log2(max(modelScale.x.div(cell), 1.0)).add(0.001)), 0.0, MIPS - 1).toVar();
        // the next ring out is twice as coarse; it may still read the same copy
        const m1 = clamp(floor(log2(max(modelScale.x.mul(2.0).div(cell), 1.0)).add(0.001)), 0.0, MIPS - 1);
        const h = mix(mipHeight(w, int(m)), mipHeight(w, int(m1)), k).y.toVar();
        const dist = length(vec3(w.x, h, w.y).sub(cameraPosition));
        const land = smoothstep(-1.5, 0.8, h);
        const near = smoothstep(DETAIL_FAR, DETAIL_NEAR, dist);
        const rel = texture(rockTex, w.mul(D1)).level(0).a.sub(0.5).mul(A1).add(texture(groundTex, w.mul(D2)).level(0).b.sub(0.5).mul(A2));
        h.addAssign(rel.mul(land).mul(near));
        vHeight.assign(h);
        return vec3(gm.x, h, gm.y);
    })();

    // ---- surface
    const mat = new THREE.MeshStandardNodeMaterial();
    mat.positionNode = positionNode;
    const uLava = uniform(new THREE.Vector2(-1e4, 0));       // the lake in the crater: its level, and how fiercely it burns
    const dress = (m, extra) => (ground ? scannedSurface : paintedSurface)({ mat: m, ground, rockTex, groundTex, noiseTex, infoA, infoB, infoUV, quality, footprints, uLava, sunDir, shadowTex, ...extra });
    dress(mat);

    // ---- rings
    const CN = quality.clipN;
    const full = ringGeometry(CN, false), ring = ringGeometry(CN, true);
    const group = new THREE.Group();
    group.name = 'terrain';
    const levels = [];
    for (let l = 0; l < quality.clipLevels; l++) {
        const size = quality.clipCell * Math.pow(2, l);
        const m = new THREE.Mesh(l === 0 ? full : ring, mat);
        m.scale.set(size, 1, size);
        m.frustumCulled = false;
        m.receiveShadow = true;
        m.castShadow = l >= 1 && l <= quality.clipShadowTo;   // far ground is shadowed by the baked sweep instead
        m.matrixAutoUpdate = false;
        group.add(m);
        levels.push({ mesh: m, size });
    }

    // ---- the cliffs, in front of them
    const faces = [];
    if (cliffs.geometries.length) {
        // (Seen from both sides: where two chunks of the skin do not quite meet one looks at the dark inside of the
        // rock behind, and not out at the sky.)
        const stone = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, shadowSide: THREE.BackSide });
        dress(stone, { cliff: cliffLook() });
        for (const g of cliffs.geometries) {
            const m = new THREE.Mesh(g, stone);
            m.receiveShadow = true; m.castShadow = true; m.matrixAutoUpdate = false;
            group.add(m); faces.push(m);
        }
    }

    const update = (camera) => {
        // (a face further off than the shadow maps reach is shaded by the baked sweep, like the rest of the island)
        for (const m of faces) { const s = m.geometry.boundingSphere; m.castShadow = s.center.distanceTo(camera.position) - s.radius < quality.shadowFar; }
        for (const { mesh, size } of levels) {
            const snap = size * 2;
            mesh.position.set(Math.floor(camera.position.x / snap) * snap, 0, Math.floor(camera.position.z / snap) * snap);
            mesh.updateMatrix();
            mesh.updateMatrixWorld(true);
        }
    };

    // shared lookups for everything else that stands on the island
    const sunVisAt = (worldXZ) => texture(infoC, infoUV(worldXZ)).r;      // 0 in the long shadow of a hill
    const infoAAt = (worldXZ) => texture(infoA, infoUV(worldXZ));
    const infoBAt = (worldXZ) => texture(infoB, infoUV(worldXZ));

    const shadeAt = (x, z) => { const i = Math.min(N - 1, Math.max(0, Math.round((x + half) / cell))), j = Math.min(N - 1, Math.max(0, Math.round((z + half) / cell))); return sunVis[j * N + i] / 255; };
    return { group, update, material: mat, ground, uLava, hTex, infoA, infoB, infoC, shadowTex, shadowData, gridHeight, broadHeight, groundHeight, sunVisAt, infoAAt, infoBAt, infoUV, shadeAt };
}

// (N+1)^2 vertices at integer coordinates centred on 0. `hole` leaves out the
// middle, which the next finer ring covers wherever the camera has snapped to.
function ringGeometry(N, hole) {
    const V = N + 1, pos = new Float32Array(V * V * 3);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) { const o = (j * V + i) * 3; pos[o] = i - N / 2; pos[o + 1] = 0; pos[o + 2] = j - N / 2; }
    const lo = N / 4 + 1, hi = (3 * N) / 4;
    const idx = [];
    for (let j = 0; j < N; j++) {
        for (let i = 0; i < N; i++) {
            if (hole && i >= lo && i < hi && j >= lo && j < hi) continue;
            const a = j * V + i, b = a + 1, c = a + V, d = c + 1;
            // alternate the diagonal so no direction is favoured
            if ((i + j) & 1) idx.push(a, c, b, b, c, d); else idx.push(a, c, d, a, d, b);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
}

// 0..255 visibility of the sun over the island. Sweeps the grid away from the
// sun along its dominant axis, each cell inheriting the shadow height of the
// cell before it, lowered by the sun's slope.
function bakeSunVisibility(island, sunDir) {
    const N = island.N, cell = island.cell, H = island.height;
    const out = new Uint8Array(N * N), edge = new Float32Array(N * N);
    const sx = sunDir.x, sz = sunDir.z, sy = sunDir.y;
    const horiz = Math.hypot(sx, sz) || 1e-6;
    const alongX = Math.abs(sx) >= Math.abs(sz);
    // step one cell along the major axis, away from the sun
    const major = alongX ? sx : sz, minor = alongX ? sz : sx;
    const dir = major > 0 ? -1 : 1;                       // walking direction along the major axis
    const lateral = (-minor / Math.abs(major)) * 1;       // cells moved sideways per step (away from sun)
    const stepLen = cell * Math.sqrt(1 + (minor / major) * (minor / major));
    const drop = stepLen * (sy / horiz);
    let prev = new Float32Array(N), cur = new Float32Array(N);
    const start = dir > 0 ? 0 : N - 1;
    for (let k = 0; k < N; k++) {
        const a = start + dir * k;
        for (let b = 0; b < N; b++) {
            const o = alongX ? b * N + a : a * N + b;
            const h = H[o];
            let sh = -1e9;
            if (k > 0) {
                const src = b - lateral;
                const i0 = Math.floor(src), f = src - i0;
                const p0 = prev[Math.min(N - 1, Math.max(0, i0))], p1 = prev[Math.min(N - 1, Math.max(0, i0 + 1))];
                sh = p0 + (p1 - p0) * f - drop;
            }
            cur[b] = Math.max(h, sh);
            edge[o] = cur[b];
            // soft edge: how far below the shadow line this ground is
            const below = sh - Math.max(h, 0);                // the sea surface, not its bed, catches the shadow
            const deep = Math.min(1, Math.max(0, -h / 6));
            out[o] = Math.round(255 * Math.max(deep * 0.75, 1 - Math.min(1, Math.max(0, below / 9))));
        }
        const t = prev; prev = cur; cur = t;
    }
    return { vis: out, edge };
}

// two height grids + successively halved copies (1-2-1 filtered), packed left to right
function buildPyramid(r, g, N, cell) {
    const base = new Float32Array(N * N * 2);
    for (let i = 0; i < N * N; i++) { base[i * 2] = r[i]; base[i * 2 + 1] = g[i]; }
    const levels = [{ data: base, size: N, cell }];
    while (levels[levels.length - 1].size > 32 && levels.length < 6) {
        const p = levels[levels.length - 1], S = p.size, n = Math.ceil(S / 2);
        const d = new Float32Array(n * n * 2);
        for (let c = 0; c < 2; c++) {
            const at = (i, j) => p.data[(Math.min(S - 1, Math.max(0, j)) * S + Math.min(S - 1, Math.max(0, i))) * 2 + c];
            for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
                const x = i * 2, y = j * 2;
                d[(j * n + i) * 2 + c] = (4 * at(x, y) + 2 * (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) + at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) / 16;
            }
        }
        levels.push({ data: d, size: n, cell: p.cell * 2 });
    }
    let W = 0; for (const l of levels) { l.ox = W; l.oy = 0; W += l.size; }
    const H = N, data = new Float32Array(W * H * 2);
    for (const l of levels) for (let j = 0; j < l.size; j++) data.set(l.data.subarray(j * l.size * 2, (j + 1) * l.size * 2), (j * W + l.ox) * 2);
    return { data, W, H, levels };
}
