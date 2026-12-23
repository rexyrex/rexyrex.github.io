// The hide: scales set out one by one over the whole surface, creases that run round the limbs and the neck, and the
// tools a species paints itself with. All of it lives in space (metres, rest pose), not in the flat picture, so nothing
// shows where the skin is cut to be laid out.
#pragma once
#include "mesh.hpp"

struct Hide {                                                       // what the skin is like at one place
    float r = 0.008f;                                                // half the width of a scale
    float stretch = 1; V along{1, 0, 0};                             // how many times longer it is one way, and which way
    float rise = 0.0010f;                                            // how far it stands out of the groove round it
    float big = 0, bigr = 0.016f;                                    // the share of larger scales strewn among them, and their size
    float crease = 0; float gap = 1;                                 // depth of the folds here; how wide the groove between scales is
};
struct Seed { V p, along; float r, st, rise, gap, rnd; };

struct Scales {
    vector<Seed> S; struct Level { float cell; std::unordered_map<uint64_t, vector<int>> at; }; vector<Level> L; static const int LV = 5;
    static uint64_t key(int x, int y, int z) { return ((uint64_t)(x & 0x1fffff) << 42) | ((uint64_t)(y & 0x1fffff) << 21) | (uint64_t)(z & 0x1fffff); }
    static int fl(float x) { return (int)std::floor(x); }
    void put(const Seed& s) { const float reach = s.r * std::max(1.f, s.st) * 1.5f; int l = 0; while (l < LV - 1 && L[l].cell < reach) l++; const float c = L[l].cell; L[l].at[key(fl(s.p.x / c), fl(s.p.y / c), fl(s.p.z / c))].push_back((int)S.size()); S.push_back(s); }
    static float dist(const Seed& s, V q) { const V d = q - s.p; const float a = dot(d, s.along), r2 = dot(d, d) - a * a + a * a / (s.st * s.st); return std::sqrt(std::max(0.f, r2)) / s.r; }
    Scales() { float c = 0.010f; for (int i = 0; i < LV; i++, c *= 2) L.push_back({c, {}}); }
    // thrown at the surface at random; one is kept where it has room (its own and its neighbours')
    void sow(const Mesh& m, const std::function<Hide(V, V)>& hide, int throws, float close = 0.80f) {
        vector<double> acc(m.I.size() / 3 + 1, 0); for (size_t f = 0; f < m.I.size() / 3; f++) { const V a = m.P[m.I[f * 3]], b = m.P[m.I[f * 3 + 1]], c = m.P[m.I[f * 3 + 2]]; const V p = (a + b + c) * (1 / 3.f); const Hide h = hide(p, m.N[m.I[f * 3]]); acc[f + 1] = acc[f] + len(cross(b - a, c - a)) / (h.r * h.r * h.stretch); }
        struct C { V p, n; }; vector<C> c(throws); parallel(throws, [&](int i) { const double u = acc.back() * ((i + h01(i, 1, 2)) / throws); const size_t f = std::min(m.I.size() / 3 - 1, (size_t)(std::upper_bound(acc.begin(), acc.end(), u) - acc.begin() - 1)); float a = h01(i, 3, 4), b = h01(i, 5, 6); if (a + b > 1) { a = 1 - a; b = 1 - b; } const V p = m.P[m.I[f * 3]] * (1 - a - b) + m.P[m.I[f * 3 + 1]] * a + m.P[m.I[f * 3 + 2]] * b; c[i] = {p, unit(m.N[m.I[f * 3]] * (1 - a - b) + m.N[m.I[f * 3 + 1]] * a + m.N[m.I[f * 3 + 2]] * b)}; }, 4096);
        vector<int> o(throws); for (int i = 0; i < throws; i++) o[i] = i; for (int i = throws - 1; i > 0; i--) std::swap(o[i], o[h32(i, 9, 9) % (i + 1)]);
        // (the larger ones first, so that the small ones fill in round them)
        for (int pass = 0; pass < 2; pass++) for (int i : o) { const Hide h = hide(c[i].p, c[i].n); const float dice = h01(i, 7, 7); const bool big = dice < h.big; if (big != (pass == 0)) continue;
            Seed s; s.p = c[i].p; const V al = h.along - c[i].n * dot(h.along, c[i].n); s.along = unit(al); s.r = (big ? h.bigr * (0.8f + 0.5f * h01(i, 8, 1)) : h.r * (0.84f + 0.32f * h01(i, 8, 2))); s.st = h.stretch; s.rise = h.rise * (big ? std::min(2.2f, h.bigr / h.r) : 1.f) * (0.8f + 0.4f * h01(i, 8, 3)); s.gap = h.gap; s.rnd = h01(i, 8, 4);
            if (big) { bool near = false; around(s.p, [&](int k) { if (S[k].r > 0.6f * s.r && dist(S[k], s.p) < 2.6f) near = true; }); if (near) continue; }
            bool ok = true; around(s.p, [&](int k) { const Seed& t = S[k]; if (ok && dist(t, s.p) * t.r + dist(s, t.p) * s.r < close * 2 * 0.5f * (t.r + s.r) * 2 * 0.5f * 2) ok = false; }); if (ok) put(s); }
    }
    template <class F> void around(V q, F f) const { for (auto& l : L) { if (l.at.empty()) continue; const int x = fl(q.x / l.cell), y = fl(q.y / l.cell), z = fl(q.z / l.cell); for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { const auto it = l.at.find(key(x + i, y + j, z + k)); if (it != l.at.end()) for (int s : it->second) f(s); } } }
    struct Hit { int i = -1; float a = 9, b = 9; };                  // the scale here, how far its middle is, how far the next one's
    // (looked up again and again within a hand's breadth: the scales that can matter are gathered once)
    struct Near { int n = 0; int k[96]; };
    void gather(V q, Near& g, float slack) const { std::pair<float, int> best[96]; int n = 0; around(q, [&](int k) { const float d = dist(S[k], q) - slack / S[k].r; if (d < 2.6f) { if (n < 96) best[n++] = {d, k}; else { int w = 0; for (int i = 1; i < 96; i++) if (best[i].first > best[w].first) w = i; if (d < best[w].first) best[w] = {d, k}; } } }); g.n = n; for (int i = 0; i < n; i++) g.k[i] = best[i].second; }
    Hit hit(V q, const Near& g) const { Hit h; for (int i = 0; i < g.n; i++) { const float d = dist(S[g.k[i]], q); if (d < h.a) { h.b = h.a; h.a = d; h.i = g.k[i]; } else if (d < h.b) h.b = d; } return h; }
};
// how far a scale stands up at a point: a low dome with a groove all round it
static inline float dome(const Seed& s, float a, float b) { const float e = (b - a), g = ss(0.f, 0.42f * s.gap, e); return s.rise * (g * (0.72f + 0.28f * (1 - std::min(1.f, a * a))) - 0.72f); }

// Folds: lines of a smooth noise's zero, drawn out across `ax` so that they run round a limb. How deep, 0..1.
static inline float folds(V q, V o, V ax, float every, float drawn, int seed) {
    const V d = q - o; const float t = dot(d, ax); V s = (d - ax * t) * (1 / (every * drawn)) + ax * (t / every); s = s + V{vnoise(q * (0.6f / every), seed + 5), vnoise(q * (0.6f / every), seed + 6), vnoise(q * (0.6f / every), seed + 7)} * 0.35f;
    const float n = std::fabs(vnoise(s, seed)), m = std::fabs(vnoise(s * 2.1f + V{7, 3, 1}, seed + 1)); const float a = std::max(0.f, 1 - n / 0.20f), b = std::max(0.f, 1 - m / 0.22f); return std::max(a * a * (3 - 2 * a), 0.45f * b * b * (3 - 2 * b));
}

// ---- one point of the finished skin, for a species to fill in
struct Dab {
    V p, n; Sculpt::Look look; const Hide* hide = nullptr; vector<std::pair<int, float>> bones;       // bones: index, share
    int kind = HIDE; float u = 0, w = 0;                              // (a part: round it, along it)
    V colour{0.2f, 0.2f, 0.2f}; float rough = 0.7f;
    V sp; float srnd = 0.5f, sr = 0.01f, edge = 1, mid = 0;             // the scale it is on: its middle, its own number, its size; 0 in the groove .. 1, and 1 at its middle
    float crease = 0, ao = 1;
};
static inline V tint(V a, V b, float t) { return mix(a, b, cl(t, 0, 1)); }
static inline float toS(float x) { x = cl(x, 0, 1); return x <= 0.0031308f ? 12.92f * x : 1.055f * std::pow(x, 1 / 2.4f) - 0.055f; }

struct Animal {
    string name; std::function<Sculpt()> sculpt; std::function<vector<Part>(int)> parts; vector<Bone> bones;
    float cell = 0.008f; int tris[3] = {42000, 14000, 5000}; std::function<float(V)> care;                 // half the body's triangles, near, middling, far
    std::function<int(V, V, const Sculpt::Look&, const Sculpt&)> chart; std::function<float(int)> dense;   // which piece of the laid-out skin, and how large it is laid out
    std::function<float(V)> soft;                                       // how widely the bones' pulls run into one another
    std::function<Hide(V, V, const Sculpt::Look&, const Sculpt&)> hide; int throws = 1500000;
    std::function<float(Dab&, V)> relief;                               // folds and roughness besides the scales, metres
    std::function<void(Dab&)> paint;
    std::function<void(vector<std::pair<string, float>>&, V)> hang;     // (may shift pull from one bone to another)
};
