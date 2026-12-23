// clay <animal> <out.jpg> <view> [cell]: the sculpture, unpainted, for judging its shape. See look.hpp.
#include "look.hpp"
#include "rex.hpp"
#include <chrono>
int main(int n, char** v) {
    const auto t0 = std::chrono::steady_clock::now(); auto ms = [&] { return (int)std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now() - t0).count(); };
    const string what = v[1], out = v[2], view = v[3]; const float cell = n > 4 ? atof(v[4]) : 0.014f;
    Sculpt S = rex(); S.index(); Mesh m = half(mesh(S, cell)); const vector<Part> parts = rexParts(); printf("%zu pieces, %zu triangles, %d ms\n", S.P.size(), m.I.size() / 3, ms());
    const vector<float> ao = clayAO(S, m); const int ss = 2;
    auto one = [&](vector<Cam> cams, int w, int h) { Img im(w * ss, h * ss); for (auto& c : cams) { c.x *= ss; c.y *= ss; c.w *= ss; c.h *= ss; draw(im, c, m, ao, true); for (auto& p : parts) { Mesh h; h.P = p.P; h.N = p.N; h.I = p.I; vector<V> col(p.P.size()); for (size_t i = 0; i < col.size(); i++) col[i] = p.kind == EYEBALL ? (p.W[i] < 0.28f ? V{0.01f, 0.01f, 0.01f} : p.W[i] < 0.66f ? V{0.5f, 0.27f, 0.06f} : V{0.05f, 0.04f, 0.03f}) : p.kind == TOOTH ? V{0.62f, 0.55f, 0.40f} : V{0.10f, 0.085f, 0.07f}; draw(im, c, h, vector<float>(p.P.size(), 0.9f), true, {}, &col); } } save(im, out, ss); };
    if (view == "body") one({{{-1, 2.1f, 30}, {-1, 2.1f, 0}, 0, 5.6f, 0, 0, 2000, 860}, {{30, 2.3f, 0}, {0, 2.3f, 0}, 0, 5.4f, 0, 860, 660, 700}, {{-30, 2.3f, 0}, {0, 2.3f, 0}, 0, 5.4f, 660, 860, 660, 700}, {{0.6f, 30, 0.01f}, {0.6f, 0, 0}, 0, 5.4f, 1320, 860, 680, 700}}, 2000, 1560);
    else if (view == "three") one({{{11, 2.2f, 9}, {0.4f, 2.4f, 0}, 34, 0, 0, 0, 1000, 760}, {{-9, 3.2f, 10}, {-0.6f, 2.3f, 0}, 38, 0, 1000, 0, 1000, 760}, {{9.5f, 1.4f, 1.8f}, {1.5f, 2.6f, 0}, 34, 0, 0, 760, 1000, 760}, {{5, 6.5f, 9}, {0.2f, 2.4f, 0}, 38, 0, 1000, 760, 1000, 760}}, 2000, 1520);
    else if (view == "head") one({{{4.2f, 4.1f, 10}, {4.2f, 4.1f, 0}, 0, 1.75f, 0, 0, 1000, 760}, {{8.6f, 4.5f, 3.2f}, {4.15f, 4.12f, 0}, 17, 0, 1000, 0, 1000, 760}, {{12, 4.1f, 0}, {4, 4.1f, 0}, 0, 1.6f, 0, 760, 660, 600}, {{4.2f, 12, 0.01f}, {4.2f, 4, 0}, 0, 1.9f, 660, 760, 670, 600}, {{7.2f, 3.0f, 4.2f}, {4.1f, 4.05f, 0}, 18, 0, 1330, 760, 670, 600}}, 2000, 1360);
    else if (view == "foot") one({{{0.55f, 0.6f, 9}, {0.55f, 0.6f, 0}, 0, 1.5f, 0, 0, 900, 700}, {{4.0f, 1.5f, 2.6f}, {0.55f, 0.45f, 0.6f}, 22, 0, 900, 0, 900, 700}, {{9, 0.6f, 0.6f}, {0, 0.6f, 0.6f}, 0, 1.5f, 0, 700, 900, 700}, {{0.6f, 9, 0.61f}, {0.6f, 0, 0.6f}, 0, 1.5f, 900, 700, 900, 700}}, 1800, 1400);
    printf("%d ms\n", ms());
}
