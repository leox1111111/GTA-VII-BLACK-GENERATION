"""Generator prostych modeli GLB (rosliny i detale ulic) dla GTA VII.
Kazdy model = jedna siatka, kolory w wierzcholkach (COLOR_0), plaskie cieniowanie."""
import json, math, os, random, struct, sys
import numpy as np

class Mesh:
    def __init__(s): s.P = []; s.C = []
    def tri(s, a, b, c, col):
        s.P += [a, b, c]; s.C += [col, col, col]
    def quad(s, a, b, c, d, col): s.tri(a, b, c, col); s.tri(a, c, d, col)

def rgb(h, j=0.0):
    r, g, b = ((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255
    if j:
        k = 1 + random.uniform(-j, j); r, g, b = min(1, r * k), min(1, g * k), min(1, b * k)
    return (r ** 2.2, g ** 2.2, b ** 2.2)  # do przestrzeni liniowej

def T(p, o=(0, 0, 0), ry=0.0, s=(1, 1, 1), rx=0.0, rz=0.0):
    x, y, z = p[0] * s[0], p[1] * s[1], p[2] * s[2]
    if rx: y, z = y * math.cos(rx) - z * math.sin(rx), y * math.sin(rx) + z * math.cos(rx)
    if rz: x, y = x * math.cos(rz) - y * math.sin(rz), x * math.sin(rz) + y * math.cos(rz)
    if ry: x, z = x * math.cos(ry) + z * math.sin(ry), -x * math.sin(ry) + z * math.cos(ry)
    return (x + o[0], y + o[1], z + o[2])

def box(m, w, h, d, col, o=(0, 0, 0), ry=0.0, rx=0.0, rz=0.0, jit=0.0):
    x, y, z = w / 2, h / 2, d / 2
    v = [(-x, -y, -z), (x, -y, -z), (x, y, -z), (-x, y, -z), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    v = [T(p, o, ry, rx=rx, rz=rz) for p in v]
    for f in [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (3, 7, 6, 2), (0, 4, 7, 3), (1, 2, 6, 5)]:
        m.quad(v[f[0]], v[f[1]], v[f[2]], v[f[3]], rgb(col, jit))

def cyl(m, r0, r1, h, col, o=(0, 0, 0), n=8, caps=True, jit=0.0, rx=0.0, rz=0.0, ry=0.0, col2=None, bands=0):
    pts0 = [(r0 * math.cos(a), 0, r0 * math.sin(a)) for a in [i / n * 2 * math.pi for i in range(n)]]
    pts1 = [(r1 * math.cos(a), h, r1 * math.sin(a)) for a in [i / n * 2 * math.pi for i in range(n)]]
    seg = max(1, bands)
    for i in range(n):
        j = (i + 1) % n
        for k in range(seg):
            f0, f1 = k / seg, (k + 1) / seg
            L = lambda p, q, f: (p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f)
            a, b, c, d = L(pts0[i], pts1[i], f0), L(pts0[j], pts1[j], f0), L(pts0[j], pts1[j], f1), L(pts0[i], pts1[i], f1)
            cc = col2 if (col2 is not None and bands and random.random() < 0.3) else col
            m.quad(*[T(p, o, ry, rx=rx, rz=rz) for p in (a, d, c, b)], rgb(cc, jit))
    if caps:
        for i in range(n):
            j = (i + 1) % n
            m.tri(*[T(p, o, ry, rx=rx, rz=rz) for p in ((0, h, 0), pts1[j], pts1[i])], rgb(col, jit))
            m.tri(*[T(p, o, ry, rx=rx, rz=rz) for p in ((0, 0, 0), pts0[i], pts0[j])], rgb(col, jit))

def cone(m, r, h, col, o=(0, 0, 0), n=8, jit=0.0): cyl(m, r, 0.0001, h, col, o, n, True, jit)

ICO = None
def ico_base():
    t = (1 + 5 ** 0.5) / 2
    V = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    V = [tuple(c / math.sqrt(sum(q * q for q in v)) for c in v) for v in V]
    # jeden podzial
    mid = {}
    def M(a, b):
        k = (min(a, b), max(a, b))
        if k not in mid:
            p = [(V[a][i] + V[b][i]) / 2 for i in range(3)]; l = math.sqrt(sum(q * q for q in p)); V.append(tuple(q / l for q in p)); mid[k] = len(V) - 1
        return mid[k]
    F2 = []
    for a, b, c in F:
        ab, bc, ca = M(a, b), M(b, c), M(c, a); F2 += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
    return V, F2

def blob(m, r, col, o=(0, 0, 0), s=(1, 1, 1), jit=0.12, noise=0.18):
    global ICO
    if ICO is None: ICO = ico_base()
    V, F = ICO
    rnd = [1 + random.uniform(-noise, noise) for _ in V]
    P = [(v[0] * r * s[0] * rnd[i] + o[0], v[1] * r * s[1] * rnd[i] + o[1], v[2] * r * s[2] * rnd[i] + o[2]) for i, v in enumerate(V)]
    for a, b, c in F: m.tri(P[a], P[c], P[b], rgb(col, jit))

def write_glb(m, path, rough=0.85, metal=0.0, double=False):
    P = np.array(m.P, dtype=np.float32); C = np.array(m.C, dtype=np.float32)
    n = len(P) // 3
    tris = P.reshape(n, 3, 3); nrm = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    l = np.linalg.norm(nrm, axis=1, keepdims=True); l[l == 0] = 1; nrm = (nrm / l).astype(np.float32)
    N = np.repeat(nrm, 3, axis=0)
    C4 = np.concatenate([C, np.ones((len(C), 1), np.float32)], axis=1).astype(np.float32)
    bufs = [P.tobytes(), N.tobytes(), C4.tobytes()]
    off = 0; views = []
    for b in bufs: views.append({"buffer": 0, "byteOffset": off, "byteLength": len(b)}); off += len(b)
    blob_ = b"".join(bufs)
    gl = {"asset": {"version": "2.0", "generator": "GTA VII glbgen"}, "scene": 0, "scenes": [{"nodes": [0]}],
          "nodes": [{"mesh": 0, "name": os.path.basename(path)[:-4]}],
          "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "COLOR_0": 2}, "material": 0}]}],
          "materials": [{"pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": metal, "roughnessFactor": rough}, "doubleSided": double}],
          "buffers": [{"byteLength": len(blob_)}], "bufferViews": views,
          "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(P), "type": "VEC3", "min": P.min(0).tolist(), "max": P.max(0).tolist()},
                        {"bufferView": 1, "componentType": 5126, "count": len(N), "type": "VEC3"},
                        {"bufferView": 2, "componentType": 5126, "count": len(C4), "type": "VEC4"}]}
    js = json.dumps(gl).encode(); js += b" " * ((4 - len(js) % 4) % 4); blob_ += b"\0" * ((4 - len(blob_) % 4) % 4)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob_)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(blob_), 0x004E4942) + blob_
    open(path, "wb").write(out)
    return len(P) // 3

# ---------------- rosliny (23) ----------------
G1, G2, G3, G4 = 0x3f7a2a, 0x2f6a24, 0x5a8a30, 0x4a7a28
def trunk(m, h, r=0.18, col=0x5a3f2a, bands=0, col2=None): cyl(m, r * 1.3, r * 0.7, h, col, n=7, jit=0.05, bands=bands, col2=col2)
def crown(m, y, R, cols, n=6, spread=1.0, sy=0.85):
    blob(m, R, random.choice(cols), (0, y, 0), (1, sy, 1))
    for i in range(n):
        a = i / n * 2 * math.pi + random.uniform(0, 0.6); d = R * 0.6 * spread
        blob(m, R * random.uniform(0.5, 0.75), random.choice(cols), (math.cos(a) * d, y + random.uniform(-0.3, 0.5) * R, math.sin(a) * d), (1, sy, 1))
def branches(m, y0, h, k=4):
    for i in range(k):
        a = i / k * 6.28 + random.uniform(0, .5); cyl(m, 0.07, 0.03, h, 0x5a3f2a, (0, y0, 0), n=5, caps=False, rz=math.cos(a) * 0.7, rx=math.sin(a) * 0.7)

PLANTS = {}
def plant(name, desc):
    def deco(fn): PLANTS[name] = (fn, desc); return fn
    return deco

@plant('dab', 'Dąb szypułkowy — szeroka, gęsta korona')
def _(m): trunk(m, 3.2, 0.32); branches(m, 2.6, 2.0, 5); crown(m, 5.2, 2.6, [G1, G2, G4], 7, 1.2)
@plant('klon', 'Klon pospolity — okrągła korona (jesienią pomarańczowy)')
def _(m): trunk(m, 2.8, 0.24); branches(m, 2.3, 1.6); crown(m, 4.6, 2.1, [0x4a8a2a, 0x3a7a24, 0x5a9a34], 6)
@plant('lipa', 'Lipa drobnolistna — wysoka, jajowata korona, typowa przy ulicach')
def _(m): trunk(m, 3.0, 0.24); crown(m, 5.6, 1.9, [G2, G1, 0x3a6a20], 6, 0.9, 1.25)
@plant('kasztanowiec', 'Kasztanowiec — duża korona z białymi kwiatami')
def _(m):
    trunk(m, 2.6, 0.3); crown(m, 4.8, 2.4, [0x2f5f22, 0x3a6a26], 7)
    for i in range(14): a = random.uniform(0, 6.28); r = random.uniform(1.2, 2.6); blob(m, 0.18, 0xf2efe6, (math.cos(a) * r, random.uniform(3.6, 6.0), math.sin(a) * r), (0.6, 1.4, 0.6), 0.05)
@plant('brzoza', 'Brzoza — biały pień w czarne paski, lekka korona')
def _(m): cyl(m, 0.17, 0.08, 7.0, 0xe8e6df, n=7, bands=8, col2=0x2a2a2a); crown(m, 6.0, 1.4, [0x7aa83a, 0x6a9a30, 0x88b444], 5, 0.8, 1.5)
@plant('sosna', 'Sosna — wysoki rudawy pień, płaska korona u góry')
def _(m): cyl(m, 0.22, 0.12, 9.5, 0x9a5a34, n=7); crown(m, 9.6, 1.6, [0x2a5a2a, 0x23502a], 5, 1.3, 0.55)
@plant('swierk', 'Świerk — stożkowy, ciemnozielony')
def _(m):
    trunk(m, 1.2, 0.18)
    for i in range(6): cone(m, 2.2 - i * 0.32, 2.2, 0x1f4a26, (0, 0.8 + i * 1.15, 0), 9, 0.08)
@plant('topola', 'Topola włoska — wąska i bardzo wysoka')
def _(m): trunk(m, 2.0, 0.2); blob(m, 1.2, 0x4a7a2a, (0, 6.5, 0), (1, 4.5, 1)); blob(m, 0.9, 0x3a6a24, (0.3, 5.0, 0.2), (1, 3.5, 1))
@plant('wierzba_placzaca', 'Wierzba płacząca — zwisające gałęzie, nad wodą i w parkach')
def _(m):
    trunk(m, 2.4, 0.3); crown(m, 4.4, 2.2, [0x7a9a3a, 0x6a8a30], 5, 1.1, 0.7)
    for i in range(26): a = i / 26 * 6.28; r = random.uniform(1.6, 2.7); cyl(m, 0.18, 0.05, 3.0, random.choice([0x7a9a3a, 0x8aaa44]), (math.cos(a) * r, 1.4, math.sin(a) * r), n=4, caps=False, jit=0.1)
@plant('jarzab', 'Jarzębina — mała korona z czerwonymi owocami')
def _(m):
    trunk(m, 2.0, 0.14); crown(m, 3.4, 1.3, [0x4a8a2a, 0x3a7a24], 5)
    for i in range(18): a = random.uniform(0, 6.28); r = random.uniform(0.6, 1.5); blob(m, 0.09, 0xd82a1a, (math.cos(a) * r, random.uniform(2.8, 4.2), math.sin(a) * r), jit=0.1)
@plant('wisnia', 'Wiśnia ozdobna — różowe kwiaty')
def _(m): trunk(m, 1.8, 0.14); branches(m, 1.6, 1.2); crown(m, 3.2, 1.6, [0xf0a8c8, 0xe890b8, 0xf8c0d8], 6)
@plant('zywoplot', 'Żywopłot z ligustru — prostokątny, przycięty')
def _(m):
    for i in range(5): box(m, 0.62, 1.1, 0.7, random.choice([G2, G1, 0x356a22]), (-1.2 + i * 0.6, 0.55, 0), jit=0.1)
@plant('krzew_okragly', 'Bukszpan — kulisty, przycięty krzew')
def _(m): blob(m, 0.6, 0x2f6a24, (0, 0.55, 0), (1, 0.9, 1), noise=0.05)
@plant('bez', 'Bez lilak — krzew z fioletowymi kiśćmi')
def _(m):
    crown(m, 1.2, 1.0, [0x3a7a28, 0x2f6a24], 5)
    for i in range(16): a = random.uniform(0, 6.28); r = random.uniform(0.5, 1.1); blob(m, 0.18, random.choice([0x9a5ac8, 0xb07ad8]), (math.cos(a) * r, random.uniform(1.2, 2.1), math.sin(a) * r), (0.7, 1.4, 0.7), 0.08)
@plant('jalowiec', 'Jałowiec — wąski, stożkowy krzew iglasty')
def _(m): blob(m, 0.4, 0x2a5a3a, (0, 1.0, 0), (1, 2.6, 1), noise=0.1)
@plant('tulipany', 'Rabata tulipanów — czerwone i żółte')
def _(m):
    box(m, 1.6, 0.12, 0.8, 0x4a3020, (0, 0.06, 0))
    for i in range(30): x, z = random.uniform(-0.7, 0.7), random.uniform(-0.33, 0.33); cyl(m, 0.012, 0.012, 0.35, 0x3a8a2a, (x, 0.1, z), n=4, caps=False); blob(m, 0.05, random.choice([0xd81a1a, 0xf2c200, 0xe83a6a]), (x, 0.47, z), (0.8, 1.3, 0.8), 0.05)
@plant('roze', 'Krzew róż — czerwone kwiaty')
def _(m):
    blob(m, 0.45, 0x2a5a22, (0, 0.45, 0), (1.2, 0.9, 1.2))
    for i in range(14): a = random.uniform(0, 6.28); r = random.uniform(0.2, 0.5); blob(m, 0.07, 0xc8102e, (math.cos(a) * r, random.uniform(0.6, 0.85), math.sin(a) * r), jit=0.1)
@plant('sloneczniki', 'Słoneczniki — wysokie, żółte')
def _(m):
    for i in range(5):
        x, z = random.uniform(-0.5, 0.5), random.uniform(-0.3, 0.3); h = random.uniform(1.5, 2.1)
        cyl(m, 0.025, 0.02, h, 0x3a7a2a, (x, 0, z), n=5); cyl(m, 0.2, 0.2, 0.04, 0xf2c200, (x, h, z), n=10, rx=1.3); cyl(m, 0.09, 0.09, 0.05, 0x4a2a10, (x, h + 0.02, z + 0.01), n=8, rx=1.3)
@plant('bratki', 'Bratki w skrzynce — kolorowe, nisko')
def _(m):
    box(m, 1.0, 0.25, 0.3, 0x7a5a3a, (0, 0.125, 0))
    for i in range(16): blob(m, 0.05, random.choice([0x6a3ac8, 0xf2c200, 0xffffff, 0xc83a8a]), (random.uniform(-0.45, 0.45), 0.3, random.uniform(-0.1, 0.1)), (1, 0.5, 1), 0.08)
@plant('trawa_ozdobna', 'Trawa ozdobna (miskant) — pęk wysokich źdźbeł')
def _(m):
    for i in range(22): a = random.uniform(0, 6.28); cyl(m, 0.025, 0.002, random.uniform(0.8, 1.3), random.choice([0x9aa050, 0xb8b060, 0x8a9a48]), (0, 0, 0), n=3, caps=False, rx=math.sin(a) * 0.35, rz=math.cos(a) * 0.35)
@plant('paproc', 'Paproć — w cienistych miejscach parku')
def _(m):
    for i in range(9): a = i / 9 * 6.28; box(m, 0.12, 0.02, 0.7, random.choice([0x3a7a2a, 0x2f6a24]), (math.cos(a) * 0.3, 0.3, math.sin(a) * 0.3), ry=-a + 1.57, rx=-0.5)
@plant('donica_kwiaty', 'Betonowa donica miejska z kwiatami')
def _(m):
    box(m, 1.2, 0.6, 1.2, 0x9a9890, (0, 0.3, 0), jit=0.03); box(m, 1.05, 0.05, 1.05, 0x4a3020, (0, 0.61, 0))
    for i in range(18): blob(m, 0.09, random.choice([0xd81a1a, 0xf2c200, 0xe86ab0, 0xffffff, 0x3a8a2a]), (random.uniform(-0.45, 0.45), 0.7, random.uniform(-0.45, 0.45)), jit=0.1)
@plant('trzcina', 'Trzcina — przy wodzie, nad Wisłą')
def _(m):
    for i in range(30):
        x, z = random.uniform(-0.6, 0.6), random.uniform(-0.6, 0.6); h = random.uniform(1.4, 2.2); cyl(m, 0.015, 0.008, h, 0x8a9a48, (x, 0, z), n=3, caps=False)
        if random.random() < 0.4: cyl(m, 0.035, 0.03, 0.22, 0x5a3a1a, (x, h - 0.1, z), n=5)

# ---------------- detale ulic ----------------
DETAILS = {}
def det(name, desc):
    def deco(fn): DETAILS[name] = (fn, desc); return fn
    return deco
METAL, METAL2 = 0x3a4a44, 0x6a6e70
@det('kraweznik', 'Krawężnik granitowy, odcinek 1 m (skalowany na długość ulicy)')
def _(m): box(m, 0.15, 0.18, 1.0, 0x9a9a96, (0, 0.04, 0), jit=0.02); box(m, 0.05, 0.02, 1.0, 0xb0b0aa, (-0.06, 0.14, 0))
@det('barierka', 'Barierka chodnikowa (stalowa, zielona), odcinek 2 m')
def _(m):
    for x in (-0.95, 0.95): box(m, 0.06, 1.0, 0.06, METAL, (x, 0.5, 0))
    for y in (0.95, 0.55): box(m, 2.0, 0.05, 0.05, METAL, (0, y, 0))
    for i in range(9): box(m, 0.025, 0.4, 0.025, METAL, (-0.8 + i * 0.2, 0.75, 0))
@det('barierka_ub', 'Barierka U (czerwono-biała) przy przejściu')
def _(m):
    for x in (-0.5, 0.5): cyl(m, 0.035, 0.035, 0.9, 0xd8d8d8, (x, 0, 0), n=8, bands=6, col2=0xc81e1e)
    cyl(m, 0.035, 0.035, 1.0, 0xc81e1e, (-0.5, 0.9, 0), n=8, rz=-1.5708)
@det('slupek', 'Słupek drogowy (antyparkingowy)')
def _(m): cyl(m, 0.06, 0.06, 0.9, 0x4a4a4c, n=10); cyl(m, 0.065, 0.065, 0.08, 0xe8e8e8, (0, 0.72, 0), n=10)
@det('kosz', 'Kosz na śmieci (zielony, miejski)')
def _(m): cyl(m, 0.22, 0.25, 0.75, 0x2a5a3a, n=12); cyl(m, 0.27, 0.27, 0.05, 0x1a3a2a, (0, 0.75, 0), n=12); box(m, 0.05, 1.0, 0.05, 0x3a3a3a, (0, 0.5, -0.27))
@det('hydrant', 'Hydrant nadziemny (czerwony)')
def _(m): cyl(m, 0.1, 0.1, 0.75, 0xc8141e, n=10); cone(m, 0.11, 0.12, 0xc8141e, (0, 0.75, 0), 10); cyl(m, 0.05, 0.05, 0.22, 0xc8141e, (-0.1, 0.5, 0), n=8, rz=1.5708); cyl(m, 0.13, 0.13, 0.05, 0x9a9a9a, n=10)
@det('znak_przejscie', 'Znak D-6 przejście dla pieszych')
def _(m): cyl(m, 0.035, 0.035, 2.6, METAL2, n=8); box(m, 0.6, 0.6, 0.03, 0x1a5ad8, (0, 2.35, 0.04)); box(m, 0.42, 0.42, 0.035, 0xffffff, (0, 2.35, 0.045), rz=0.785)
@det('znak_stop', 'Znak B-20 STOP')
def _(m): cyl(m, 0.035, 0.035, 2.4, METAL2, n=8); cyl(m, 0.33, 0.33, 0.03, 0xd8141e, (0, 2.25, 0.04), n=8, rx=1.5708)
@det('stojak_rowerowy', 'Stojak na rowery (5 pałąków)')
def _(m):
    for i in range(5):
        for x in (-0.3, 0.3): cyl(m, 0.025, 0.025, 0.8, METAL2, (i * 0.7, 0, x), n=6)
        cyl(m, 0.025, 0.025, 0.6, METAL2, (i * 0.7, 0.8, -0.3), n=6, rx=1.5708)
@det('donica_beton', 'Donica betonowa (bez kwiatów)')
def _(m): cyl(m, 0.55, 0.45, 0.55, 0xa8a49c, n=14); cyl(m, 0.5, 0.5, 0.02, 0x4a3020, (0, 0.54, 0), n=14)
@det('studzienka', 'Studzienka kanalizacyjna (właz)')
def _(m): cyl(m, 0.32, 0.32, 0.03, 0x2a2a2a, n=16, bands=2, col2=0x3a3a3a)
@det('latarnia_parkowa', 'Latarnia parkowa (ciemnozielona)')
def _(m): cyl(m, 0.06, 0.04, 3.5, 0x1a3a2a, n=8); box(m, 0.28, 0.4, 0.28, 0xf2e8c8, (0, 3.7, 0)); cone(m, 0.3, 0.25, 0x1a3a2a, (0, 3.9, 0), 4)
@det('slup_ogloszeniowy', 'Słup ogłoszeniowy (warszawski, okrągły)')
def _(m): cyl(m, 0.55, 0.55, 2.6, 0xe8dcc0, n=16, bands=5, col2=0xc83a2a); cyl(m, 0.62, 0.5, 0.3, 0x2a3a2a, (0, 2.6, 0), n=16); cone(m, 0.4, 0.5, 0x2a3a2a, (0, 2.9, 0), 16)
@det('skrzynka_pocztowa', 'Skrzynka pocztowa (czerwona)')
def _(m): cyl(m, 0.04, 0.04, 1.0, METAL2, n=6); box(m, 0.4, 0.5, 0.25, 0xd8141e, (0, 1.2, 0)); box(m, 0.25, 0.03, 0.05, 0x111111, (0, 1.35, 0.13))
@det('automat_biletowy', 'Automat biletowy ZTM')
def _(m): box(m, 0.6, 1.7, 0.4, 0xd8b020, (0, 0.85, 0)); box(m, 0.4, 0.3, 0.02, 0x1a2a3a, (0, 1.3, 0.21)); box(m, 0.15, 0.1, 0.02, 0x222222, (0, 0.9, 0.21))
@det('pacholek', 'Pachołek drogowy (pomarańczowy)')
def _(m): box(m, 0.4, 0.04, 0.4, 0x222222, (0, 0.02, 0)); cyl(m, 0.17, 0.03, 0.7, 0xf06a10, (0, 0.04, 0), n=10, bands=4, col2=0xffffff)
@det('lawka_parkowa', 'Ławka parkowa (drewno + żeliwo)')
def _(m):
    for i in range(3): box(m, 1.7, 0.035, 0.12, 0x7a5232, (0, 0.45, -0.14 + i * 0.13))
    for i in range(2): box(m, 1.7, 0.1, 0.03, 0x7a5232, (0, 0.66 + i * 0.13, 0.25 + i * 0.03), rx=-0.2)
    for x in (-0.72, 0.72): box(m, 0.05, 0.45, 0.45, 0x1c1f22, (x, 0.22, 0.02)); box(m, 0.05, 0.5, 0.05, 0x1c1f22, (x, 0.66, 0.27))
@det('kontener_pck', 'Pojemnik na szkło (zielony dzwon)')
def _(m): cyl(m, 0.6, 0.45, 1.2, 0x2a7a3a, n=14); cone(m, 0.46, 0.3, 0x2a7a3a, (0, 1.2, 0), 14)

def main(out):
    random.seed(7)
    lists = {}
    for folder, table, extra in (('rosliny', PLANTS, {}), ('detale', DETAILS, {})):
        d = os.path.join(out, folder); os.makedirs(d, exist_ok=True); L = []
        for name, (fn, desc) in table.items():
            m = Mesh(); fn(m); n = write_glb(m, os.path.join(d, name + '.glb'))
            L.append({"id": name, "plik": f"models/{folder}/{name}.glb", "opis": desc, "trojkaty": n})
        json.dump(L, open(os.path.join(d, 'lista.json'), 'w'), ensure_ascii=False, indent=1)
        lists[folder] = len(L)
    print(lists)

if __name__ == '__main__':
    main(sys.argv[1])
