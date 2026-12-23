// The shader's half of beds.js: which bed of a stack a height lies in.
import { uniformArray, float, int, select, renderGroup } from 'three/tsl';
import * as THREE from 'three/webgpu';
import { BEDS } from './beds.js';

// (tables that never change: one copy for everything drawn, not one for each mesh that wears the material)
export const shared = (list) => uniformArray(list).setGroup(renderGroup);

// (a: foot, top, hardness; b: colour)
export const bedArray = (list) => ({
    a: shared(list.map((b, i) => new THREE.Vector4(b[0], list[i + 1] ? list[i + 1][0] : b[0] + 5, b[1], 0))),
    b: shared(list.map((b) => new THREE.Vector4(b[2], b[3], b[4], 0))),
});

export const bedOf = (beds, y) => {
    const i = int(0).toVar();
    for (let b = BEDS >> 1; b; b >>= 1) i.addAssign(select(y.greaterThanEqual(beds.a.element(i.add(b)).x), int(b), int(0)));
    return { i: float(i), a: beds.a.element(i).toConst(), rgb: beds.b.element(i).xyz.toConst() };
};
