// From the clay to something a browser can draw: fewer triangles where the surface is plain and more where it is not,
// pieces to lay the skin out flat in, coarser versions that share the same points, and how each point hangs on the bones.
#pragma once
#include "parts.hpp"
#include <queue>
#include <unordered_map>

struct Bone { string name, parent; V p, tip; };

struct Quad { double a[10] = {0};                                    // the sum of squared distances to a set of planes
    void add(V n, double d, double w) { const double x = n.x, y = n.y, z = n.z; const double q[10] = {x * x, x * y, x * z, x * d, y * y, y * z, y * d, z * z, z * d, d * d}; for (int i = 0; i < 10; i++) a[i] += q[i] * w; }
    void add(const Quad& o) { for (int i = 0; i < 10; i++) a[i] += o.a[i]; }
    double at(V p) const { const double x = p.x, y = p.y, z = p.z; return a[0] * x * x + 2 * a[1] * x * y + 2 * a[2] * x * z + 2 * a[3] * x + a[4] * y * y + 2 * a[5] * y * z + 2 * a[6] * y + a[7] * z * z + 2 * a[8] * z + a[9]; }
    bool best(V& p, bool flat) const {                               // where that sum is least (flat: on the plane z = 0)
        if (flat) { const double D = a[0] * a[4] - a[1] * a[1]; if (std::fabs(D) < 1e-9 * (a[0] + a[4]) * (a[0] + a[4])) return false; p = {(float)((-a[3] * a[4] + a[1] * a[6]) / D), (float)((-a[0] * a[6] + a[1] * a[3]) / D), 0}; return true; }
        const double c0 = a[4] * a[7] - a[5] * a[5], c1 = a[5] * a[2] - a[1] * a[7], c2 = a[1] * a[5] - a[4] * a[2], D = a[0] * c0 + a[1] * c1 + a[2] * c2, t = a[0] + a[4] + a[7]; if (std::fabs(D) < 1e-7 * t * t * t) return false;
        const double bx = -a[3], by = -a[6], bz = -a[8]; p = {(float)((bx * c0 + by * c1 + bz * c2) / D), (float)((bx * c1 + by * (a[0] * a[7] - a[2] * a[2]) + bz * (a[1] * a[2] - a[0] * a[5])) / D), (float)((bx * c2 + by * (a[1] * a[2] - a[0] * a[5]) + bz * (a[0] * a[4] - a[1] * a[1])) / D)}; return true;
    }
};

// Edge by edge, cheapest first, until `target` triangles are left. `care(p)`: how much an error matters there.
static Mesh simplify(const Mesh& m, int target, const std::function<float(V)>& care) {
    const int nv = (int)m.P.size(), nf = (int)m.I.size() / 3; vector<V> P = m.P; vector<uint32_t> I = m.I; vector<vector<int>> F(nv); vector<Quad> Q(nv); vector<int> ver(nv, 0); vector<char> dead(nf, 0), gone(nv, 0), mid(nv, 0);
    for (int f = 0; f < nf; f++) for (int k = 0; k < 3; k++) F[I[f * 3 + k]].push_back(f);
    for (int i = 0; i < nv; i++) mid[i] = std::fabs(P[i].z) < 1e-6f;
    vector<float> C(nv); parallel(nv, [&](int i) { C[i] = care(P[i]); }, 4096);
    for (int f = 0; f < nf; f++) { const V a = P[I[f * 3]], b = P[I[f * 3 + 1]], c = P[I[f * 3 + 2]]; V n = cross(b - a, c - a); const float A = len(n) * 0.5f; n = unit(n); for (int k = 0; k < 3; k++) Q[I[f * 3 + k]].add(n, -dot(n, a), A * C[I[f * 3 + k]]); }
    struct E { double c; int u, v, a, b; V p; bool operator<(const E& o) const { return c > o.c; } }; vector<E> start; std::priority_queue<E> H;
    const auto edge = [&](int u, int v, E& e) { Quad q = Q[u]; q.add(Q[v]); V p; const bool flat = mid[u] || mid[v]; const V half = (P[u] + P[v]) * 0.5f; const float L = len(P[u] - P[v]); if (!q.best(p, flat) || len(p - half) > L * 1.2f) { p = half; if (mid[u] && !mid[v]) p = P[u]; if (mid[v] && !mid[u]) p = P[v]; if (flat) p.z = 0; } if (!flat && p.z < 0.0005f) p.z = 0.0005f; e = {std::max(0.0, q.at(p)) + 1e-9 * L * L * (C[u] + C[v]) * L * L * 50, u, v, ver[u], ver[v], p}; };
    { std::unordered_map<uint64_t, char> seen; seen.reserve(nf * 2); for (int f = 0; f < nf; f++) for (int k = 0; k < 3; k++) { int u = I[f * 3 + k], v = I[f * 3 + (k + 1) % 3]; if (u > v) std::swap(u, v); if (seen.emplace(((uint64_t)u << 32) | v, 1).second) { E e; edge(u, v, e); start.push_back(e); } } H = std::priority_queue<E>(std::less<E>(), std::move(start)); }
    int left = nf; vector<int> na, nb;
    const auto ring = [&](int u, vector<int>& o) { o.clear(); for (int f : F[u]) if (!dead[f]) for (int k = 0; k < 3; k++) { const int w = I[f * 3 + k]; if (w != u) o.push_back(w); } std::sort(o.begin(), o.end()); o.erase(std::unique(o.begin(), o.end()), o.end()); };
    while (left > target && !H.empty()) {
        const E e = H.top(); H.pop(); if (gone[e.u] || gone[e.v] || ver[e.u] != e.a || ver[e.v] != e.b) continue;
        ring(e.u, na); ring(e.v, nb); int both = 0; { size_t i = 0, j = 0; while (i < na.size() && j < nb.size()) { if (na[i] == nb[j]) { both++; i++; j++; } else if (na[i] < nb[j]) i++; else j++; } }
        int share = 0; for (int f : F[e.u]) if (!dead[f] && (I[f * 3] == (uint32_t)e.v || I[f * 3 + 1] == (uint32_t)e.v || I[f * 3 + 2] == (uint32_t)e.v)) share++;
        if (both != share || share == 0 || (mid[e.u] && mid[e.v] && share != 1)) continue;
        bool bad = false; for (int s = 0; s < 2 && !bad; s++) { const int u = s ? e.v : e.u, o = s ? e.u : e.v; for (int f : F[u]) { if (dead[f]) continue; V t[3], w[3]; bool has = false; for (int k = 0; k < 3; k++) { const int i = I[f * 3 + k]; if (i == o) has = true; t[k] = P[i]; w[k] = i == u ? e.p : P[i]; } if (has) continue; const V n0 = cross(t[1] - t[0], t[2] - t[0]), n1 = cross(w[1] - w[0], w[2] - w[0]); const float l1 = len(n1), big = std::max(len(w[1] - w[0]), std::max(len(w[2] - w[1]), len(w[0] - w[2]))); if (dot(n0, n1) < 0.35f * len(n0) * l1 || l1 < 0.06f * big * big) { bad = true; break; } } }
        if (bad) continue;
        const int u = e.u, v = e.v; P[u] = e.p; mid[u] = mid[u] || mid[v]; Q[u].add(Q[v]); C[u] = std::max(C[u], C[v]) * 0.5f + (C[u] + C[v]) * 0.25f; gone[v] = 1; ver[u]++;
        for (int f : F[v]) { if (dead[f]) continue; bool has = false; for (int k = 0; k < 3; k++) has |= I[f * 3 + k] == (uint32_t)u; if (has) { dead[f] = 1; left--; } else { for (int k = 0; k < 3; k++) if (I[f * 3 + k] == (uint32_t)v) I[f * 3 + k] = u; F[u].push_back(f); } }
        F[v].clear(); auto& L = F[u]; L.erase(std::remove_if(L.begin(), L.end(), [&](int f) { return dead[f]; }), L.end()); ring(u, na); for (int w : na) { E g; edge(u, w, g); H.push(g); }
    }
    Mesh o; vector<int> id(nv, -1); for (int f = 0; f < nf; f++) if (!dead[f]) for (int k = 0; k < 3; k++) { const int i = I[f * 3 + k]; if (id[i] < 0) { id[i] = (int)o.P.size(); o.P.push_back(P[i]); } o.I.push_back(id[i]); }
    return o;
}

// The laid-out mesh: points are split where the skin is cut (`at`: which place in space each belongs to).
struct Laid { vector<V> P, N, T; vector<std::array<float, 2>> uv; vector<int> at; vector<uint32_t> I; vector<std::array<std::pair<float, int>, 4>> W; };

// A coarser list of triangles over the same points: a point is only ever moved onto a neighbour, so nothing new has to be
// stored, and along a cut in the skin only onto the next point of that cut.
static vector<uint32_t> coarser(const Laid& m, const vector<uint32_t>& from, int target, const std::function<float(V)>& care) {
    vector<uint32_t> I = from; const int nf = (int)I.size() / 3, np = *std::max_element(m.at.begin(), m.at.end()) + 1; vector<vector<int>> F(np), Wd(np); vector<V> P(np); vector<char> dead(nf, 0), gone(np, 0), mid(np, 0); vector<int> ver(np, 0); vector<Quad> Q(np);
    for (size_t i = 0; i < m.P.size(); i++) P[m.at[i]] = m.P[i]; for (int i = 0; i < np; i++) mid[i] = std::fabs(P[i].z) < 1e-6f;
    for (int f = 0; f < nf; f++) for (int k = 0; k < 3; k++) { const int w = I[f * 3 + k], p = m.at[w]; F[p].push_back(f); if (std::find(Wd[p].begin(), Wd[p].end(), w) == Wd[p].end()) Wd[p].push_back(w); }
    for (int f = 0; f < nf; f++) { const V a = P[m.at[I[f * 3]]], b = P[m.at[I[f * 3 + 1]]], c = P[m.at[I[f * 3 + 2]]]; V n = cross(b - a, c - a); const float A = len(n) * 0.5f; n = unit(n); for (int k = 0; k < 3; k++) { const int p = m.at[I[f * 3 + k]]; Q[p].add(n, -dot(n, a), A * care(P[p])); }
        for (int k = 0; k < 3; k++) { const int u = m.at[I[f * 3 + k]], v = m.at[I[f * 3 + (k + 1) % 3]]; if (Wd[u].size() > 1 && Wd[v].size() > 1) { const V d = P[v] - P[u], s = unit(cross(unit(d), n)); Q[u].add(s, -dot(s, P[u]), dot(d, d) * 0.5); Q[v].add(s, -dot(s, P[u]), dot(d, d) * 0.5); } } }
    struct E { double c; int u, v, a, b; bool operator<(const E& o) const { return c > o.c; } }; std::priority_queue<E> H;
    const auto push = [&](int u, int v) { if (mid[u] && !mid[v]) return; const float L = len(P[u] - P[v]); H.push({std::max(0.0, Q[u].at(P[v])) + 1e-7 * L * L * L * L, u, v, ver[u], ver[v]}); };
    for (int f = 0; f < nf; f++) for (int k = 0; k < 3; k++) { const int u = m.at[I[f * 3 + k]], v = m.at[I[f * 3 + (k + 1) % 3]]; push(u, v); push(v, u); }
    int left = nf; vector<int> na, nb; const auto ring = [&](int u, vector<int>& o) { o.clear(); for (int f : F[u]) if (!dead[f]) for (int k = 0; k < 3; k++) { const int w = m.at[I[f * 3 + k]]; if (w != u) o.push_back(w); } std::sort(o.begin(), o.end()); o.erase(std::unique(o.begin(), o.end()), o.end()); };
    while (left > target && !H.empty()) {
        const E e = H.top(); H.pop(); if (gone[e.u] || gone[e.v] || ver[e.u] != e.a || ver[e.v] != e.b) continue; const int u = e.u, v = e.v;
        ring(u, na); ring(v, nb); int both = 0; { size_t i = 0, j = 0; while (i < na.size() && j < nb.size()) { if (na[i] == nb[j]) { both++; i++; j++; } else if (na[i] < nb[j]) i++; else j++; } }
        int share = 0; std::map<int, int> to; bool bad = false; for (int f : F[u]) { if (dead[f]) continue; int a = -1, b = -1; for (int k = 0; k < 3; k++) { if (m.at[I[f * 3 + k]] == u) a = I[f * 3 + k]; if (m.at[I[f * 3 + k]] == v) b = I[f * 3 + k]; } if (b >= 0) { share++; if (to.count(a) && to[a] != b) bad = true; to[a] = b; } }
        if (bad || both != share || share == 0 || (mid[u] && share != 1)) continue;
        for (int f : F[u]) { if (dead[f]) continue; V t[3], w[3]; bool has = false; for (int k = 0; k < 3; k++) { const int p = m.at[I[f * 3 + k]]; if (p == v) has = true; if (p == u && !to.count(I[f * 3 + k])) bad = true; t[k] = P[p]; w[k] = p == u ? P[v] : P[p]; } if (bad) break; if (has) continue; const V n0 = cross(t[1] - t[0], t[2] - t[0]), n1 = cross(w[1] - w[0], w[2] - w[0]); const float l1 = len(n1), big = std::max(len(w[1] - w[0]), std::max(len(w[2] - w[1]), len(w[0] - w[2]))); if (dot(n0, n1) < 0.4f * len(n0) * l1 || l1 < 0.05f * big * big) { bad = true; break; } }
        if (bad) continue;
        for (int f : F[u]) { if (dead[f]) continue; bool has = false; for (int k = 0; k < 3; k++) has |= m.at[I[f * 3 + k]] == v; if (has) { dead[f] = 1; left--; } else { for (int k = 0; k < 3; k++) if (m.at[I[f * 3 + k]] == u) I[f * 3 + k] = to[I[f * 3 + k]]; F[v].push_back(f); } }
        Q[v].add(Q[u]); gone[u] = 1; ver[v]++; F[u].clear(); auto& L = F[v]; L.erase(std::remove_if(L.begin(), L.end(), [&](int f) { return dead[f]; }), L.end()); ring(v, na); for (int w : na) { push(v, w); push(w, v); }
    }
    vector<uint32_t> o; for (int f = 0; f < nf; f++) if (!dead[f]) for (int k = 0; k < 3; k++) o.push_back(I[f * 3 + k]); return o;
}

// Triangles in the order a graphics card likes to meet them: ones that share points one after another (a small greedy walk).
static void order(vector<uint32_t>& I, int nv) {
    const int nf = (int)I.size() / 3; vector<vector<int>> F(nv); for (int f = 0; f < nf; f++) for (int k = 0; k < 3; k++) F[I[f * 3 + k]].push_back(f); vector<char> done(nf, 0); vector<uint32_t> o; vector<int> cache; int at = 0; vector<int> live(nv); for (int i = 0; i < nv; i++) live[i] = (int)F[i].size();
    while ((int)o.size() < nf * 3) {
        int best = -1; float bs = -1; for (size_t c = 0; c < cache.size(); c++) for (int f : F[cache[c]]) if (!done[f]) { float s = 0; for (int k = 0; k < 3; k++) { const int v = I[f * 3 + k]; const auto it = std::find(cache.begin(), cache.end(), v); if (it != cache.end()) { const int i = (int)(it - cache.begin()); s += i < 3 ? 0.75f : std::pow(1 - (i - 3) / 29.f, 1.5f); } s += 2 / std::sqrt((float)std::max(1, live[v])); } if (s > bs) { bs = s; best = f; } }
        if (best < 0) { while (done[at]) at++; best = at; } done[best] = 1; for (int k = 0; k < 3; k++) { const int v = I[best * 3 + k]; o.push_back(v); live[v]--; cache.erase(std::remove(cache.begin(), cache.end(), v), cache.end()); cache.insert(cache.begin(), v); } if (cache.size() > 32) cache.resize(32);
    }
    I = o;
}

static float segDist(V q, V a, V b) { const V d = b - a; const float t = cl(dot(q - a, d) / std::max(1e-9f, dot(d, d)), 0, 1); return len(q - (a + d * t)); }
