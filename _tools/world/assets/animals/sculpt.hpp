// The clay. An animal is one implicit surface: a list of soft volumes (muscles, bones under the skin, the trunk
// lofted along the spine) added to each other or cut out of each other in order, and strokes that raise or press
// in the surface along a line, the way a thumb or a loop tool would. Everything is in metres, in the animal's
// rest pose: +x forward, +y up, z to the side; only z >= 0 is described and the rest is its mirror image.
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <functional>
#include <map>
#include <string>
#include <thread>
#include <vector>

using std::vector; using std::string;
struct V { float x = 0, y = 0, z = 0; };
static inline V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static inline V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static inline V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static inline float len(V a) { return std::sqrt(dot(a, a)); }
static inline V unit(V a) { float l = len(a); return l > 1e-12f ? a * (1 / l) : V{0, 1, 0}; }
static inline float cl(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static inline float mix(float a, float b, float t) { return a + (b - a) * t; }
static inline V mix(V a, V b, float t) { return a + (b - a) * t; }
static inline float ss(float a, float b, float x) { float t = cl((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }

static inline int nthreads() { return std::min(14, std::max(2, (int)std::thread::hardware_concurrency() / 2)); }
template <class F> void parallel(int n, F f, int grain = 1) {
    std::atomic<int> next{0}; vector<std::thread> T; int k = std::min(nthreads(), std::max(1, n / grain));
    for (int t = 0; t < k; t++) T.emplace_back([&] { for (;;) { int a = next.fetch_add(grain); if (a >= n) return; for (int i = a; i < std::min(n, a + grain); i++) f(i); } });
    for (auto& t : T) t.join();
}

// ---- noise ---------------------------------------------------------------------
static inline uint32_t h32(int x, int y, int z, int s = 0) { uint32_t h = x * 374761393u + y * 668265263u + z * 2147483647u + s * 1274126177u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; h *= 2246822519u; return h ^ (h >> 13); }
static inline float h01(int x, int y, int z, int s = 0) { return (h32(x, y, z, s) & 0xffffff) / 16777215.0f; }
static inline float vnoise(V p, int s = 0) {          // smooth value noise, -1 .. 1
    int X = (int)std::floor(p.x), Y = (int)std::floor(p.y), Z = (int)std::floor(p.z); float u = p.x - X, v = p.y - Y, w = p.z - Z;
    auto e = [](float t) { return t * t * t * (t * (t * 6 - 15) + 10); }; u = e(u); v = e(v); w = e(w); float r = 0;
    for (int k = 0; k < 2; k++) for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) r += (i ? u : 1 - u) * (j ? v : 1 - v) * (k ? w : 1 - w) * h01(X + i, Y + j, Z + k, s);
    return r * 2 - 1;
}
static inline float fbm(V p, int oct, int s = 0) { float a = 1, r = 0, n = 0; for (int i = 0; i < oct; i++) { r += a * vnoise(p, s + i * 17); n += a; a *= 0.5f; p = p * 2.03f + V{3.1f, 1.7f, 5.3f}; } return r / n; }

// ---- the volumes -----------------------------------------------------------------
enum Op { ADD, CUT, RAISE };
struct Prim {
    int kind = 0;                       // 0 a tube through points (a muscle, a bone, a ball), 1 a loft of cross-sections along the midline
    Op op = ADD; float k = 0.05f;       // how widely it melts into what was there before it
    vector<V> P; vector<float> R;       // a tube's points and radii...
    vector<V> F; float flat = 1;        // ...squashed to `flat` of its radius along the direction F
    vector<float> A;                    // a stroke's height at each point (negative: pressed in)
    int prof = 0;                       // a stroke's section: 0 a soft swelling, 1 a sharp crease with rolled edges, 2 a flat-topped ridge
    vector<float> S[6];                 // a loft's section along the way: up, down, half width, squareness above and below, narrower toward the top (+)
    float capIn = 0;                    // … and how far before its last section the rounding begins (so that no edge shows where a tapering loft ends)
    float cap = 0;                      // how far a loft's ends are rounded out past their last section (0: as far as the section is wide)
    int group = -1; int mat = 0; float mt = 0.02f;                   // what it hangs on (skinning), what it is painted as
    bool lining = false;                // (a hollow whose paint goes on every wall that faces into it, cut or not, and on none that faces out)
    V lo, hi; float reach = 0;
    // The curve between two of its points: which stretch is nearest, and how far along it. A point is measured against the
    // planes that stand square on the curve at either end of a stretch, so the measure runs on smoothly from one stretch to
    // the next and the volume shows no rings where they meet.
    vector<V> T; vector<float> L; bool closed0 = true, closed1 = true;
    void prepare() { const int n = (int)P.size(); T.resize(n); L.resize(n); for (int i = 0; i < n; i++) { const V a = P[std::max(0, i - 1)], b = P[std::min(n - 1, i + 1)]; T[i] = len(b - a) > 1e-7f ? unit(b - a) : V{0, 0, 0}; L[i] = i + 1 < n ? len(P[i + 1] - P[i]) : 0; } }
    struct Near { int i; float t; V c; float d2, over; V tan; };
    template <class W> Near nearest(V q, W w) const {                // w(d2, i, t): what is to be least
        Near b{0, 0, P[0], 1e18f, 0, T[0]}; float best = 1e18f; const int n = (int)P.size();
        for (int i = 0; i + 1 < n; i++) {
            const float a = dot(q - P[i], T[i]), e = dot(P[i + 1] - q, T[i + 1]); float t, over = 0, off = 0;               // (off: past the end of this stretch, so only taken when no stretch has the point beside it)
            if (L[i] < 1e-7f) t = 0; else if (a <= 0) { t = 0; if (i) off = 1e6f; else over = -a; } else if (e <= 0) { t = 1; if (i == n - 2) over = -e; else off = 1e6f; } else t = a / (a + e);
            const float t2 = t * t, t3 = t2 * t, l = L[i]; const V c = P[i] * (2 * t3 - 3 * t2 + 1) + T[i] * ((t3 - 2 * t2 + t) * l) + P[i + 1] * (3 * t2 - 2 * t3) + T[i + 1] * ((t3 - t2) * l), r = q - c; const float d2 = dot(r, r), v = w(d2, i, t) + off;
            if (v < best) { best = v; b = {i, t, c, d2, over, unit(mix(T[i], T[i + 1], t))}; }
        }
        return b;
    }
    static float at(const vector<float>& v, const Near& n) { const int m = (int)v.size(), i = n.i; if (m < 2) return v[0]; const float a = v[i], b = v[std::min(i + 1, m - 1)], da = i ? (b - v[i - 1]) * 0.5f : 0, db = i + 2 < m ? (v[i + 2] - a) * 0.5f : 0, t = n.t, t2 = t * t, t3 = t2 * t; return a * (2 * t3 - 3 * t2 + 1) + da * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + db * (t3 - t2); }
};

static inline float tubeDist(const Prim& p, V q) {
    const auto n = p.nearest(q, [&](float d2, int i, float t) { return std::sqrt(d2) - (p.R[i] + (p.R[i + 1] - p.R[i]) * t); });
    const V r = q - n.c; const float ra = Prim::at(p.R, n), L = std::sqrt(n.d2);
    if (p.flat == 1) return L - ra;
    const float c = dot(r, p.F[0]); const V s = r + p.F[0] * (c * (1 / p.flat - 1)); const float m = len(s);
    if (p.flat < 0.3f && m > 1e-6f) return (m - ra) * m / std::max(1e-6f, len(r + p.F[0] * (c * (1 / (p.flat * p.flat) - 1))));        // (a thin plate: by how fast that measure really changes, or the mesher takes it for thicker than it is)
    return m > 1e-6f ? (m - ra) * (L / m) : -ra * std::min(1.f, p.flat);
}
static inline float loftDist(const Prim& p, V q) {
    // nearest point of the spine (a curve in the plane z = 0), then the section there
    const auto n = p.nearest({q.x, q.y, 0}, [](float d2, int, float) { return d2; });
    const V r = V{q.x, q.y, 0} - n.c; const float ax = n.over, side = (-n.tan.y * r.x + n.tan.x * r.y) * (n.tan.x < 0 ? -1.f : 1.f);
    const bool up = side > 0; const float ru = std::max(1e-3f, Prim::at(up ? p.S[0] : p.S[1], n)), e = std::max(1.2f, Prim::at(up ? p.S[3] : p.S[4], n)), v = cl(side / ru, -1.2f, 1.2f);
    const float w = std::max(1e-3f, Prim::at(p.S[2], n) * (1 - Prim::at(p.S[5], n) * v));
    const float A = std::fabs(side) / ru, B = std::fabs(q.z) / w, toEnd = len(p.P.back() - n.c), C = p.capIn > 0 && toEnd < p.capIn ? std::max(0.f, p.capIn - toEnd + ax) / (p.capIn + p.cap) : ax / (p.cap > 0 && p.capIn == 0 ? p.cap : std::min(ru, w)), s = std::pow(std::pow(A, e) + std::pow(B, e) + (C > 0 ? std::pow(C, e) : 0.f), 1 / e), R = std::sqrt(side * side + q.z * q.z + ax * ax);
    if (s < 0.25f) return -0.75f * std::min(ru, w);
    return (s - 1) * R / s;
}

struct Sculpt {
    vector<Prim> P; vector<string> groups;                          // a group is a comma list of bones
    std::function<float(V, float)> lumps;                           // a last, overall unevenness, added to the distance
    V lo{1e9f, 1e9f, 1e9f}, hi{-1e9f, -1e9f, -1e9f};
    // everything put in between push and pop is turned about the z axis and moved (a head sculpted level, then set on its neck)
    float c = 1, s = 0, z = 1; V o{0, 0, 0}, org{0, 0, 0}; string cur = ""; float defK = 0.05f; bool mir = true;
    float (*slim)(float) = nullptr;                                 // how much narrower all that is put in gets, along x (a muzzle drawn in after the skull was laid out)
    V T(V p) const { if (slim) p.z *= slim(p.x); V q = (p - org) * z; return V{q.x * c - q.y * s, q.x * s + q.y * c, q.z} + o; }
    V Td(V p) const { return {p.x * c - p.y * s, p.x * s + p.y * c, p.z}; }
    void at(V place, float turn = 0, V origin = {0, 0, 0}, float size = 1) { o = place; c = std::cos(turn); s = std::sin(turn); org = origin; z = size; }
    void on(string bones) { cur = bones; }
    int group(const string& g) { for (size_t i = 0; i < groups.size(); i++) if (groups[i] == g) return (int)i; groups.push_back(g); return (int)groups.size() - 1; }
    Prim& put(Prim p, float reach) {
        p.prepare();
        p.lo = {1e9f, 1e9f, 1e9f}; p.hi = {-1e9f, -1e9f, -1e9f}; p.reach = reach;
        for (size_t i = 0; i < p.P.size(); i++) { float r = reach + (p.kind ? std::max(std::max(p.S[0][i], p.S[1][i]), p.S[2][i] * (1 + std::fabs(p.S[5][i]))) : p.R[i]); p.lo = {std::min(p.lo.x, p.P[i].x - r), std::min(p.lo.y, p.P[i].y - r), std::min(p.lo.z, p.P[i].z - r)}; p.hi = {std::max(p.hi.x, p.P[i].x + r), std::max(p.hi.y, p.P[i].y + r), std::max(p.hi.z, p.P[i].z + r)}; }
        if (p.op == ADD) { lo = {std::min(lo.x, p.lo.x), std::min(lo.y, p.lo.y), 0}; hi = {std::max(hi.x, p.hi.x), std::max(hi.y, p.hi.y), std::max(hi.z, p.hi.z)}; p.group = group(cur); }
        P.push_back(p); return P.back();
    }
    // a smooth curve through the points (centripetal enough for our purposes: plain Catmull-Rom), with radii (and heights) carried along
    static void spline(const vector<V>& in, const vector<vector<float>>& vals, int sub, vector<V>& out, vector<vector<float>>& vout) {
        int n = (int)in.size(); vout.assign(vals.size(), {}); if (n < 2) { out = in; for (size_t c = 0; c < vals.size(); c++) vout[c] = vals[c]; return; }
        auto cr = [](float a, float b, float c, float d, float u) { return 0.5f * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u); };
        for (int i = 0; i < n - 1; i++) for (int k = 0; k < sub + (i == n - 2); k++) {
            float u = (float)k / sub; int a = std::max(0, i - 1), d = std::min(n - 1, i + 2);
            const V pa = i ? in[a] : in[0] * 2 - in[1], pd = i + 2 < n ? in[d] : in[n - 1] * 2 - in[n - 2];
            out.push_back({cr(pa.x, in[i].x, in[i + 1].x, pd.x, u), cr(pa.y, in[i].y, in[i + 1].y, pd.y, u), cr(pa.z, in[i].z, in[i + 1].z, pd.z, u)});
            for (size_t c = 0; c < vals.size(); c++) { const auto& q = vals[c]; vout[c].push_back(cr(i ? q[a] : 2 * q[0] - q[1], q[i], q[i + 1], i + 2 < n ? q[d] : 2 * q[n - 1] - q[n - 2], u)); }
        }
    }
    struct Opt { float k = -1, flat = 1; V f{0, 0, 1}; Op op = ADD; int mat = 0; float mt = 0.02f; };
    // (so many steps to a stretch of curve that its joints are never seen)
    static int steps(const vector<V>& p, float every) { float l = 0; for (size_t i = 1; i < p.size(); i++) l += len(p[i] - p[i - 1]); return (int)cl(std::ceil(l / std::max<size_t>(1, p.size() - 1) / every), 3, 16); }
    // a volume along a curve: a muscle belly, a bone, a tendon
    Prim& tube(vector<V> pts, vector<float> r, Opt q) {
        Prim p; for (auto& x : r) x *= z; p.op = q.op; p.k = (q.k < 0 ? defK : q.k) * z; p.flat = q.flat; p.mat = q.mat; p.mt = q.mt * z; for (auto& v : pts) v = T(v);
        if (pts.size() == 1) { pts.push_back(pts[0]); r.push_back(r[0]); }
        vector<vector<float>> vo; if (pts.size() > 2) { spline(pts, {r}, steps(pts, 0.06f), p.P, vo); p.R = vo[0]; for (auto& x : p.R) x = std::max(x, 0.001f); } else { p.P = pts; p.R = r; }
        p.F.assign(p.P.size(), unit(Td(q.f))); return put(p, p.k + 0.06f);
    }
    Prim& tube(vector<V> pts, vector<float> r) { return tube(pts, r, Opt()); }
    // one that crosses the midline: its last point is on z = 0, and it runs on into its own mirror image without a crease
    Prim& tubeOver(vector<V> pts, vector<float> r, Opt q) { V m = pts[pts.size() - 2]; m.z = -m.z; pts.push_back(m); r.push_back(r[r.size() - 2]); return tube(pts, r, q); }
    Prim& ball(V c, float r, Opt q) { return tube({c}, {r}, q); }
    // a stroke on the surface: along `pts`, `r` wide to each side, `a` high (negative: pressed in)
    Prim& stroke(vector<V> pts, vector<float> r, vector<float> a, int prof = 0) {
        Prim p; for (auto& x : r) x *= z; for (auto& x : a) x *= z; p.op = RAISE; p.prof = prof; for (auto& v : pts) v = T(v); while (r.size() < pts.size()) r.push_back(r.back()); while (a.size() < pts.size()) a.push_back(a.back());
        if (pts.size() == 1) { pts.push_back(pts[0]); r.push_back(r[0]); a.push_back(a[0]); }
        vector<vector<float>> vo; if (pts.size() > 2) { spline(pts, {r, a}, steps(pts, 0.03f), p.P, vo); p.R = vo[0]; p.A = vo[1]; } else { p.P = pts; p.R = r; p.A = a; }
        for (auto& x : p.R) x = std::max(x, 0.002f); return put(p, 0);
    }
    // a loft along the midline. Each station: { x, y of the spine, up, down, half width, eu, ed, taper }
    Prim& loft(vector<vector<float>> st, float k) {
        Prim p; p.kind = 1; p.k = k * z; vector<V> pts; vector<vector<float>> v(6);
        for (auto& q : st) { pts.push_back(T({q[0], q[1], 0})); for (int c = 0; c < 6; c++) v[c].push_back((q.size() > (size_t)c + 2 ? q[c + 2] : c < 3 ? 0.1f : c < 5 ? 2.f : 0.f) * (c < 3 ? z : 1.f) * (c == 2 && slim ? slim(q[0]) : 1.f)); }
        vector<vector<float>> vo; spline(pts, v, steps(pts, 0.1f), p.P, vo);
        for (int c = 0; c < 6; c++) { p.S[c] = vo[c]; for (auto& x : p.S[c]) x = std::max(x, c < 3 ? 0.002f : c < 5 ? 1.2f : -1.f); }
        return put(p, k + 0.06f);
    }

    // a stroke drawn on the animal's side as it is seen from there: only x and y are given, and each point is set down on the
    // first skin met coming in from `from` (so that a line can pass behind the arm). Call index() first.
    Prim& draw(vector<V> pts, vector<float> r, vector<float> a, int prof = 0, float from = 0.95f) {
        vector<V> q; vector<vector<float>> none; if (pts.size() > 2) spline(pts, {}, steps(pts, 0.05f), q, none); else q = pts;
        const float n0 = (float)pts.size() - 1; vector<float> R, A; for (size_t i = 0; i < q.size(); i++) { const float u = q.size() > 1 ? i / (float)(q.size() - 1) : 0; const auto g = [&](const vector<float>& v) { const float f = u * n0; const int k = std::min((int)f, (int)v.size() - 1); return mix(v[k], v[std::min(k + 1, (int)v.size() - 1)], f - (int)f); }; R.push_back(g(r)); A.push_back(g(a)); }
        for (auto& v : q) { float z = from; while (z > 0 && field({v.x, v.y, z}) > 0) z -= 0.01f; v.z = std::max(0.f, z); }
        // (a set-down line can jump where one volume stands before another: even it out)
        for (int k = 0; k < 3; k++) { auto w = q; for (size_t i = 1; i + 1 < q.size(); i++) q[i].z = (w[i - 1].z + w[i].z * 2 + w[i + 1].z) * 0.25f; }
        return stroke(q, R, A, prof);
    }

    static inline float apply(float d, const Prim& p, V q) {
        if (p.op == RAISE) {
            const auto n = p.nearest(q, [&](float d2, int i, float t) { return d2 / ((p.R[i] + (p.R[i + 1] - p.R[i]) * t) * (p.R[i] + (p.R[i + 1] - p.R[i]) * t)); }); const float best = std::sqrt(n.d2) / std::max(1e-3f, Prim::at(p.R, n));       // (nearest in units of its own radius)
            if (best >= 1) return d; const float A = Prim::at(p.A, n), u = 1 - best * best; float w;
            if (p.prof == 0) w = u * u * u; else if (p.prof == 1) { const float g = std::max(0.f, 1 - best * 1.55f); w = g * g * (1.6f - 0.6f * g) - 0.22f * std::exp(-std::pow((best - 0.68f) / 0.2f, 2.f)) * u; } else w = 1 - std::pow(best, 5.f);
            return d - A * w;
        }
        const float e = p.kind ? loftDist(p, q) : tubeDist(p, q);
        if (p.op == CUT) { if (d > 1e8f) return d; const float h = cl(0.5f - 0.5f * (d + e) / p.k, 0, 1); return d + (-e - d) * h + p.k * h * (1 - h); }
        if (d > 1e8f) return e; const float h = cl(0.5f + 0.5f * (e - d) / p.k, 0, 1); return e + (d - e) * h - p.k * h * (1 - h);
    }
    static inline bool in(const Prim& p, V q) { return q.x >= p.lo.x && q.x <= p.hi.x && q.y >= p.lo.y && q.y <= p.hi.y && q.z >= p.lo.z && q.z <= p.hi.z; }

    // which pieces reach into each cube of space, so that a point only asks its own
    float bs = 0.16f; int bx = 0, by = 0, bz = 0; V b0; vector<vector<uint16_t>> bins;
    void index() {
        b0 = lo - V{0.3f, 0.3f, 0}; b0.z = -0.2f; bx = (int)((hi.x - b0.x + 0.4f) / bs) + 2; by = (int)((hi.y - b0.y + 0.4f) / bs) + 2; bz = (int)((hi.z - b0.z + 0.4f) / bs) + 2; bins.assign((size_t)bx * by * bz, {});
        for (size_t i = 0; i < P.size(); i++) { const Prim& p = P[i]; int x0 = (int)((p.lo.x - b0.x) / bs) - 0, x1 = (int)((p.hi.x - b0.x) / bs), y0 = (int)((p.lo.y - b0.y) / bs), y1 = (int)((p.hi.y - b0.y) / bs), z0 = (int)((p.lo.z - b0.z) / bs), z1 = (int)((p.hi.z - b0.z) / bs);
            for (int z = std::max(0, z0); z <= std::min(bz - 1, z1); z++) for (int y = std::max(0, y0); y <= std::min(by - 1, y1); y++) for (int x = std::max(0, x0); x <= std::min(bx - 1, x1); x++) bins[((size_t)z * by + y) * bx + x].push_back((uint16_t)i); }
    }
    const vector<uint16_t>* bin(V q) const { int x = (int)((q.x - b0.x) / bs), y = (int)((q.y - b0.y) / bs), z = (int)((q.z - b0.z) / bs); if (q.x < b0.x || q.y < b0.y || q.z < b0.z || x >= bx || y >= by || z >= bz) return nullptr; return &bins[((size_t)z * by + y) * bx + x]; }
    // (the mirror half is reached by folding z; pieces that cross the midline are described on both sides by being symmetric themselves)
    float field(V q) const {
        q.z = std::fabs(q.z); const auto* B = bin(q); if (!B) return 1e9f; float d = 1e9f;
        for (uint16_t i : *B) { const Prim& p = P[i]; if (in(p, q)) d = apply(d, p, q); }
        if (lumps && d < 0.3f && d > -0.3f) d = lumps(q, d); return d;
    }
    // which volumes the skin at q lies over, and by how much: for the bones it hangs on (by group) and what it is made of (by mat)
    struct Look { std::array<float, 8> mat{}; vector<std::pair<int, float>> g; };
    float lined(const Prim& p, V q, float e) const {
        if (e > 0.040f) return 0; const float s = 0.004f; const V n = unit(grad(q, 0.004f)), g = unit(V{loftDist(p, {q.x + s, q.y, q.z}) - loftDist(p, {q.x - s, q.y, q.z}), loftDist(p, {q.x, q.y + s, q.z}) - loftDist(p, {q.x, q.y - s, q.z}), loftDist(p, {q.x, q.y, q.z + s}) - loftDist(p, {q.x, q.y, q.z - s})});
        const float t = cl((-dot(n, g) + 0.05f) / 0.35f, 0, 1); return cl((0.040f - e) / 0.012f, 0, 1) * t * t * (3 - 2 * t);
    }
    Look look(V q) const {
        q.z = std::fabs(q.z); Look L; L.mat[0] = 1; const auto* B = bin(q); if (!B) return L; float d = 1e9f;
        for (uint16_t i : *B) { const Prim& p = P[i]; if (!in(p, q)) continue; if (p.op == RAISE) { d = apply(d, p, q); continue; } const float e = p.kind ? loftDist(p, q) : tubeDist(p, q), h = p.op == CUT ? cl(0.5f - 0.5f * (d + e) / p.k, 0, 1) : d > 1e8f ? 1 : 1 - cl(0.5f + 0.5f * (e - d) / p.k, 0, 1);
            // (what a piece is painted as ends within `mt` of it, however widely it melts into the rest: or the red of the mouth would come through the lip, which is thin)
            const float hm = p.lining ? lined(p, q, e) : p.mat == 0 || (p.op == CUT && d > 1e8f) ? h : cl(0.5f - 0.5f * (p.op == CUT ? d + e : e - d) / std::min(p.k, p.mt), 0, 1);
            if (hm > 0) { for (auto& m : L.mat) m *= 1 - hm; L.mat[p.mat] += hm; }
            if (h > 0 && !(p.op == CUT && d > 1e8f)) { if (p.op == ADD) { for (auto& g : L.g) g.second *= 1 - h; bool had = false; for (auto& g : L.g) if (g.first == p.group) { g.second += h; had = true; } if (!had) L.g.push_back({p.group, h}); } }
            d = apply(d, p, q); }
        return L;
    }
    V grad(V q, float e = 0.002f) const { return V{field({q.x + e, q.y, q.z}) - field({q.x - e, q.y, q.z}), field({q.x, q.y + e, q.z}) - field({q.x, q.y - e, q.z}), field({q.x, q.y, q.z + e}) - field({q.x, q.y, q.z - e})} * (0.5f / e); }
    V project(V q, int it = 4, float step = 0.02f) const { for (int i = 0; i < it; i++) { const float f = field(q); const V g = grad(q); const float g2 = std::max(1e-3f, dot(g, g)); q = q - g * cl(f / g2, -step, step); } return q; }
};

// ---- a mesh out of the field: surface nets, only where the surface is ------------------
struct Mesh { vector<V> P, N; vector<uint32_t> I; };
static Mesh mesh(const Sculpt& S, float cell) {
    const int G = 16; const float w = cell * G; const V a{S.lo.x - 0.05f, S.lo.y - 0.05f, -cell * 2.5f};           // (z = 0 falls in the middle of a layer of cells, so the midline is a clean cut)
    const int nx = (int)((S.hi.x - a.x + 0.05f) / w) + 1, ny = (int)((S.hi.y - a.y + 0.05f) / w) + 1, nz = (int)((S.hi.z - a.z + 0.05f) / w) + 1; const size_t NB = (size_t)nx * ny * nz;
    vector<float*> val(NB, nullptr); const int M = G + 1; std::atomic<int> live{0};
    parallel((int)NB, [&](int b) { int bx = b % nx, by = (b / nx) % ny, bz = b / (nx * ny); const V o = a + V{bx * w, by * w, bz * w}; const float m = S.field(o + V{w / 2, w / 2, w / 2}); if (std::fabs(m) > w * 4.f + 0.02f) return;                 // (generous: near a thin plate or a tight blend the clay reports itself farther than it is)
        float* v = new float[M * M * M]; bool neg = false, pos = false; for (int k = 0; k < M; k++) for (int j = 0; j < M; j++) for (int i = 0; i < M; i++) { const float f = S.field(o + V{i * cell, j * cell, k * cell}); v[(k * M + j) * M + i] = f; (f < 0 ? neg : pos) = true; }
        if (neg && pos) { val[b] = v; live++; } else delete[] v; }, 8);
    Mesh out; vector<int> base(NB, -1); vector<vector<V>> bp(NB); vector<vector<int>> bid(NB);
    parallel((int)NB, [&](int b) { if (!val[b]) return; int bx = b % nx, by = (b / nx) % ny, bz = b / (nx * ny); const V o = a + V{bx * w, by * w, bz * w}; const float* v = val[b]; bid[b].assign(G * G * G, -1);
        for (int k = 0; k < G; k++) for (int j = 0; j < G; j++) for (int i = 0; i < G; i++) { float c[8]; int mask = 0; for (int q = 0; q < 8; q++) { c[q] = v[((k + (q >> 2)) * M + j + ((q >> 1) & 1)) * M + i + (q & 1)]; if (c[q] < 0) mask |= 1 << q; } if (mask == 0 || mask == 255) continue;
            static const int E[12][2] = {{0, 1}, {2, 3}, {4, 5}, {6, 7}, {0, 2}, {1, 3}, {4, 6}, {5, 7}, {0, 4}, {1, 5}, {2, 6}, {3, 7}}; V s; int n = 0;
            for (auto& e : E) { if (((mask >> e[0]) & 1) == ((mask >> e[1]) & 1)) continue; const float t = c[e[0]] / (c[e[0]] - c[e[1]]); auto B = [](int q) { return V{(float)(q & 1), (float)((q >> 1) & 1), (float)(q >> 2)}; }; s = s + mix(B(e[0]), B(e[1]), t); n++; }
            s = s * (1.f / n); bid[b][(k * G + j) * G + i] = (int)bp[b].size(); bp[b].push_back(o + V{(i + s.x) * cell, (j + s.y) * cell, (k + s.z) * cell}); } }, 4);
    for (size_t b = 0; b < NB; b++) if (val[b]) { base[b] = (int)out.P.size(); out.P.insert(out.P.end(), bp[b].begin(), bp[b].end()); }
    auto cid = [&](int x, int y, int z) -> int { if (x < 0 || y < 0 || z < 0) return -1; int bx = x / G, by = y / G, bz = z / G; if (bx >= nx || by >= ny || bz >= nz) return -1; size_t b = ((size_t)bz * ny + by) * nx + bx; if (base[b] < 0) return -1; int i = bid[b][((z % G) * G + y % G) * G + x % G]; return i < 0 ? -1 : base[b] + i; };
    vector<vector<uint32_t>> bi(NB);
    parallel((int)NB, [&](int b) { if (!val[b]) return; int bx = b % nx, by = (b / nx) % ny, bz = b / (nx * ny); const float* v = val[b]; auto& I = bi[b];
        for (int k = 0; k < G; k++) for (int j = 0; j < G; j++) for (int i = 0; i < G; i++) { const bool v0 = v[(k * M + j) * M + i] < 0; const int x = bx * G + i, y = by * G + j, z = bz * G + k;
            auto quad = [&](int p, int q, int r, int s, bool flip) { if (p < 0 || q < 0 || r < 0 || s < 0) return; uint32_t A = p, B = q, C = r, D = s; if (flip) { uint32_t t[6] = {A, D, B, A, C, D}; I.insert(I.end(), t, t + 6); } else { uint32_t t[6] = {A, B, D, A, D, C}; I.insert(I.end(), t, t + 6); } };
            if (v0 != (v[(k * M + j) * M + i + 1] < 0)) quad(cid(x, y - 1, z - 1), cid(x, y, z - 1), cid(x, y - 1, z), cid(x, y, z), !v0);
            if (v0 != (v[(k * M + j + 1) * M + i] < 0)) quad(cid(x - 1, y, z - 1), cid(x, y, z - 1), cid(x - 1, y, z), cid(x, y, z), v0);
            if (v0 != (v[((k + 1) * M + j) * M + i] < 0)) quad(cid(x - 1, y - 1, z), cid(x, y - 1, z), cid(x - 1, y, z), cid(x, y, z), !v0); } }, 4);
    for (auto& q : bi) out.I.insert(out.I.end(), q.begin(), q.end());
    for (auto p : val) delete[] p;
    out.N.resize(out.P.size()); parallel((int)out.P.size(), [&](int i) { V& p = out.P[i]; const float z = p.z; p = S.project(p, 2, cell * 0.6f); if (std::fabs(z) < cell * 0.3f) p.z = 0; V n = S.grad(p, cell * 0.4f); if (p.z == 0) n.z = 0; out.N[i] = unit(n); }, 512);
    return out;
}
// keep z >= 0
static Mesh half(const Mesh& m) { Mesh o; vector<int> id(m.P.size(), -1); auto g = [&](uint32_t i) { if (id[i] < 0) { id[i] = (int)o.P.size(); o.P.push_back(m.P[i]); o.N.push_back(m.N[i]); } return (uint32_t)id[i]; };
    for (size_t t = 0; t < m.I.size(); t += 3) { const float z = m.P[m.I[t]].z + m.P[m.I[t + 1]].z + m.P[m.I[t + 2]].z; if (z <= 1e-6f) continue; for (int k = 0; k < 3; k++) o.I.push_back(g(m.I[t + k])); } return o; }
