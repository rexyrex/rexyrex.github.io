// A clay render for judging the sculpture while it is being made: a z-buffer, a sun, a sky, and how shut in each
// spot is. Nothing of this ships.
#pragma once
#include "sculpt.hpp"
struct Img { int w, h; vector<float> c; vector<float> z; Img(int W, int H) : w(W), h(H), c((size_t)W * H * 3, 0), z((size_t)W * H, 1e18f) {} };
struct Cam { V eye, tgt; float fov = 0, ortho = 0; int x = 0, y = 0, w = 0, h = 0; };            // fov in degrees, or the height of an orthographic view in metres; the rectangle of the picture it fills
static vector<float> clayAO(const Sculpt& S, const Mesh& m) {
    vector<float> ao(m.P.size()); parallel((int)m.P.size(), [&](int i) { const V p = m.P[i], n = m.N[i]; float o = 0; const float h[4] = {0.015f, 0.05f, 0.14f, 0.35f}, wt[4] = {0.3f, 0.35f, 0.35f, 0.3f};
        for (int k = 0; k < 4; k++) { const float d = std::min(h[k], S.field(p + n * h[k])); o += wt[k] * cl(1 - d / h[k], 0, 1); } ao[i] = cl(1 - o, 0.08f, 1); }, 256); return ao;
}
// `col` : per vertex, optional
static void draw(Img& im, const Cam& C, const Mesh& m, const vector<float>& ao, bool mirror, V tint = {0.46f, 0.42f, 0.37f}, const vector<V>* col = nullptr) {
    const V f = unit(C.tgt - C.eye), r = unit(cross(f, std::fabs(f.y) > 0.99f ? V{1, 0, 0} : V{0, 1, 0})), u = cross(r, f); const float hh = C.h * 0.5f, k = C.ortho > 0 ? hh / (C.ortho * 0.5f) : hh / std::tan(C.fov * 0.5f * 0.0174533f);
    const V sun = unit(V{0.35f, 0.75f, 0.55f} * 1.f), rim = unit(V{-0.7f, 0.35f, -0.6f});
    for (int side = 0; side < (mirror ? 2 : 1); side++) {
        const float sg = side ? -1.f : 1.f; vector<V> s(m.P.size()); parallel((int)m.P.size(), [&](int i) { V p = m.P[i]; p.z *= sg; const V q = p - C.eye; const float d = dot(q, f), q1 = C.ortho > 0 ? k : k / std::max(d, 0.05f); s[i] = {C.x + C.w * 0.5f + dot(q, r) * q1, C.y + hh - dot(q, u) * q1, d}; }, 1024);
        const int nT = (int)m.I.size() / 3, bands = 32;
        parallel(bands, [&](int bnd) { const int y0 = C.y + C.h * bnd / bands, y1 = C.y + C.h * (bnd + 1) / bands;
            for (int t = 0; t < nT; t++) { uint32_t a = m.I[t * 3], b = m.I[t * 3 + 1], c = m.I[t * 3 + 2]; const V &A = s[a], &B = s[b], &D = s[c]; if (A.z < 0.06f || B.z < 0.06f || D.z < 0.06f) continue;
                const float mny = std::min(A.y, std::min(B.y, D.y)), mxy = std::max(A.y, std::max(B.y, D.y)); if (mxy < y0 || mny > y1) continue; const float mnx = std::min(A.x, std::min(B.x, D.x)), mxx = std::max(A.x, std::max(B.x, D.x)); if (mxx < C.x || mnx > C.x + C.w) continue;
                const float ar = (B.x - A.x) * (D.y - A.y) - (B.y - A.y) * (D.x - A.x); if (std::fabs(ar) < 1e-9f) continue;
                for (int y = std::max(y0, (int)std::ceil(mny - 0.5f)); y < std::min((float)y1, mxy + 0.5f); y++) for (int x = std::max(C.x, (int)std::ceil(mnx - 0.5f)); x < std::min((float)(C.x + C.w), mxx + 0.5f); x++) {
                    const float px = x + 0.5f, py = y + 0.5f, w1 = ((px - A.x) * (D.y - A.y) - (py - A.y) * (D.x - A.x)) / ar, w2 = ((B.x - A.x) * (py - A.y) - (B.y - A.y) * (px - A.x)) / ar, w0 = 1 - w1 - w2; if (w0 < -1e-4f || w1 < -1e-4f || w2 < -1e-4f) continue;
                    const float z = w0 * A.z + w1 * B.z + w2 * D.z; const size_t o = (size_t)y * im.w + x; if (z >= im.z[o]) continue; im.z[o] = z;
                    V n = unit(m.N[a] * w0 + m.N[b] * w1 + m.N[c] * w2); n.z *= sg; const float q = w0 * ao[a] + w1 * ao[b] + w2 * ao[c]; const V v = C.ortho > 0 ? f * -1 : unit(C.eye - (V{m.P[a].x * w0 + m.P[b].x * w1 + m.P[c].x * w2, m.P[a].y * w0 + m.P[b].y * w1 + m.P[c].y * w2, (m.P[a].z * w0 + m.P[b].z * w1 + m.P[c].z * w2) * sg}));
                    if (dot(n, v) < -0.2f) n = n * -1; const float l = std::max(0.f, dot(n, sun)), rl = std::max(0.f, dot(n, rim)), sky = 0.5f + 0.5f * n.y, sp = std::pow(std::max(0.f, dot(n, unit(sun + v))), 24.f);
                    V T = tint; if (col) { T = (*col)[a] * w0 + (*col)[b] * w1 + (*col)[c] * w2; }
                    const V L = V{1.0f, 0.93f, 0.8f} * (l * 1.25f * (0.35f + 0.65f * q)) + V{0.5f, 0.62f, 0.8f} * ((0.12f + 0.5f * sky) * q) + V{0.6f, 0.65f, 0.7f} * (rl * 0.3f * q); const float sh = sp * 0.12f * q;
                    im.c[o * 3] = T.x * L.x + sh; im.c[o * 3 + 1] = T.y * L.y + sh; im.c[o * 3 + 2] = T.z * L.z + sh;
                } } });
    }
}
static void save(const Img& im, const string& path, int ss) {
    const int w = im.w / ss, h = im.h / ss; vector<uint8_t> o((size_t)w * h * 3);
    for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) for (int c = 0; c < 3; c++) { float s = 0; for (int j = 0; j < ss; j++) for (int i = 0; i < ss; i++) { const size_t q = (size_t)(y * ss + j) * im.w + x * ss + i; s += im.z[q] > 1e17f ? (c == 2 ? 0.62f : 0.56f) : im.c[q * 3 + c]; } s /= ss * ss; o[((size_t)y * w + x) * 3 + c] = (uint8_t)(255 * std::pow(cl(s, 0, 1), 1 / 2.2f)); }
    const string cmd = "ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s " + std::to_string(w) + "x" + std::to_string(h) + " -i - -q:v 2 '" + path + "'"; FILE* f = popen(cmd.c_str(), "w"); fwrite(o.data(), 1, o.size(), f); pclose(f);
}
