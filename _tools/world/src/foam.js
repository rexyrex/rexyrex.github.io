// What foam looks like: a web. Bubbles gather in strands round patches of clear water, big holes edged by
// smaller ones, and as the foam dies the strands thin until they part. So the picture kept here is not foam but
// how long it lasts: a tile where the strands are high and the middles of the holes low, and how much foam
// there is decides how far down that relief is filled.
//   r = the web;  g = fine bubbles;  b = broad soft patches;  a = the same drawn out in streaks along x
// It is drawn once, by the graphics card, at load.
import * as THREE from 'three/webgpu';
import { Fn, Loop, uv, vec2, vec3, vec4, float, int, uint, uvec2, floor, fract, dot, mix, min, sqrt, saturate, select, abs } from 'three/tsl';

export function createFoam(S = 512) {
    const rt = new THREE.RenderTarget(S, S, { depthBuffer: false, type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 4 });
    rt.texture.name = 'foam';
    const rand = Fn(([c, per, salt]) => {
        const v = uvec2(c.add(per.mul(4)).mod(per)).mul(uvec2(1597334673, 3812015801)).toVar();
        const n = v.x.bitXor(v.y).add(uint(salt).mul(uint(2246822519))).mul(uint(1597334673)).toVar();
        n.assign(n.bitXor(n.shiftRight(uint(15))).mul(uint(2246822519))); n.assign(n.bitXor(n.shiftRight(uint(13))));
        return vec2(float(n.bitAnd(uint(65535))), float(n.shiftRight(uint(16)))).div(65535);
    });
    // how far the two nearest of a scatter of points are: equal on the line between two cells
    const cells = Fn(([p, per, salt]) => {
        const c = floor(p).toConst(), f = fract(p).toConst(), a = float(9).toVar(), b = float(9).toVar();
        Loop({ start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'x' }, { start: int(-1), end: int(1), type: 'int', condition: '<=', name: 'y' }, ({ x, y }) => {
            const o = vec2(float(x), float(y)), q = o.add(rand(c.add(o), per, salt)).sub(f), d = dot(q, q).toConst();
            b.assign(min(b, select(d.lessThan(a), a, d))); a.assign(min(a, d));
        });
        return vec2(sqrt(a), sqrt(b));
    });
    const soft = Fn(([p, per, salt]) => {
        const c = floor(p).toConst(), f = fract(p).toConst(), u = f.mul(f).mul(f).mul(f.mul(f.mul(6).sub(15)).add(10)).toConst(), g = (x, y) => rand(c.add(vec2(x, y)), per, salt).x;
        return mix(mix(g(0, 0), g(1, 0), u.x), mix(g(0, 1), g(1, 1), u.x), u.y);
    });
    const cloud = (q, per, salt) => { let s = float(0), w = 0, a = 1; for (let k = 0; k < 5; k++) { const n = per.map((v) => v * 2 ** k); s = s.add(soft(q.mul(vec2(...n)), vec2(...n), float(salt + k)).mul(a)); w += a; a *= 0.55; } return s.div(w); };
    const mat = new THREE.NodeMaterial();
    mat.fragmentNode = Fn(() => {
        const q = uv();
        // (nothing here is straight: the whole web is pulled about first)
        const pull = vec2(cloud(q, [5, 5], 11), cloud(q, [5, 5], 23)).sub(0.5).mul(0.11), p = q.add(pull).toConst();
        const web = (per, salt, w) => { const d = cells(p.mul(per), vec2(per), float(salt)); return saturate(float(1).sub(d.y.sub(d.x).mul(w))); };
        const a = web(7, 3, 1.25), b = web(17, 5, 1.2), c = web(41, 7, 1.15), patches = cloud(q, [3, 3], 31);
        const lace = a.mul(0.42).add(b.mul(0.34)).add(c.mul(0.24)).add(patches.sub(0.5).mul(0.5));
        const fine = cells(q.mul(73), vec2(73), float(9)).x.oneMinus().mul(0.6).add(web(97, 13, 1.1).mul(0.4));
        const run = cloud(q.add(pull.mul(vec2(0.2, 0.35))), [2, 17], 41);
        return vec4(saturate(lace), saturate(fine), saturate(patches.sub(0.5).mul(2.1).add(0.5)), saturate(run.sub(0.5).mul(1.9).add(0.5).mul(0.7).add(lace.mul(0.3))));
    })();
    const quad = new THREE.QuadMesh(mat); quad.name = 'foam';
    let done = false;
    const bake = (renderer) => {
        if (done) return; done = true;
        const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); quad.render(renderer); renderer.setRenderTarget(prev); mat.dispose();
    };
    return { tex: rt.texture, bake };
}
