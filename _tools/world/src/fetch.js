// A file asked for twice before it is given up: on a shaky connection one request in many is dropped, and every
// file here carries a whole part of the picture (all the rocks, all the plants, an animal).
const PAUSE = 600;

export async function getFile(url) {
    try { const r = await fetch(url); if (r.ok) return r; } catch (e) { /* once more, below */ }
    await new Promise((r) => setTimeout(r, PAUSE));
    return fetch(url);
}

// the same for an <img>: `failed` is called when the second request has gone wrong too
export function getImage(img, url, failed) {
    let again = true;
    img.onerror = () => { if (again) { again = false; setTimeout(() => { img.src = url; }, PAUSE); } else failed(); };
    img.src = url;
}
