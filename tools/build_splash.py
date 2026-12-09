# kdong: 스플래시 로띠 만들기 — 원식이(C3) 그림을 부위(팔·랜턴·반짝이)로 오려 따로 움직이게 한다.
# 오려 낸 자리는 주변 색을 퍼뜨려(확산) 메운다. 실행: python3 tools/build_splash.py <원본 그림.png>
import json, os, sys, numpy as np
from PIL import Image, ImageDraw, ImageFilter
SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'splash') + '/'
N = 512
base = Image.open(SRC).convert('RGB').resize((N, N), Image.LANCZOS)

def poly(pts, blur=1.2):
    m = Image.new('L', (N, N), 0); ImageDraw.Draw(m).polygon(pts, fill=255)
    return m.filter(ImageFilter.GaussianBlur(blur))
# 손 흔드는 오른팔(그림 기준 오른쪽), 랜턴(손잡이 아래부터), 반짝이 3줄
ARM = poly([(393, 236), (400, 205), (414, 190), (432, 192), (452, 204), (463, 226), (460, 250), (446, 270), (424, 286), (404, 296), (393, 292)])
LAN = poly([(70, 110), (100, 110), (112, 128), (134, 160), (136, 178), (128, 232), (112, 244), (54, 244), (40, 232), (32, 178), (36, 160), (60, 128)])
SPK = poly([(430, 150), (448, 150), (484, 200), (470, 204), (436, 168)], 1.5)
PIV_ARM, PIV_LAN = (402, 290), (86, 116)

def layer(mask, name):
    im = base.convert('RGBA'); im.putalpha(mask); im.save(OUT + name, quality=92, method=6)

def inpaint(img, mask, it=400):
    a = np.asarray(img).astype(np.float32); m = np.asarray(mask) > 8
    m = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5))) > 0
    a[m] = 0; w = (~m).astype(np.float32)
    for _ in range(it):  # 빈 칸을 이웃 평균으로 채워 나간다
        s = sum(np.roll(np.roll(a, dy, 0), dx, 1) for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        c = sum(np.roll(np.roll(w, dy, 0), dx, 1) for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)))
        f = m & (c > 0)
        a[f] = s[f] / c[f][:, None]; w = np.where(f, 1, w)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8))

layer(ARM, 'arm.webp'); layer(LAN, 'lantern.webp'); layer(SPK, 'spark.webp')
holes = Image.fromarray(np.maximum.reduce([np.asarray(ARM), np.asarray(LAN), np.asarray(SPK)]))
body = inpaint(base, holes).convert('RGBA')
edge = Image.new('L', (N, N), 0); ImageDraw.Draw(edge).rounded_rectangle((14, 14, N - 14, N - 14), 60, fill=255)
body.putalpha(edge.filter(ImageFilter.GaussianBlur(10))); body.save(OUT + 'body.webp', quality=90, method=6)

# ---- 로띠 ----
st = lambda v: {'a': 0, 'k': v}
def kf(t, s, hold=False):
    d = {'t': t, 's': s}
    if hold: d['h'] = 1
    else: d.update({'o': {'x': [0.33] * len(s), 'y': [0] * len(s)}, 'i': {'x': [0.67] * len(s), 'y': [1] * len(s)}})
    return d
an = lambda ks: {'a': 1, 'k': ks}
def img(ind, ref, anchor, pos, rot=None, parent=None, extra=None):
    ks = {'o': st(100), 'r': rot or st(0), 'p': pos, 'a': st([*anchor, 0]), 's': st([100, 100, 100])}
    if extra: ks.update(extra)
    L = {'ddd': 0, 'ind': ind, 'ty': 2, 'nm': ref, 'refId': ref, 'sr': 1, 'ip': 0, 'op': 120, 'st': 0, 'bm': 0, 'ks': ks}
    if parent: L['parent'] = parent
    return L
# 몸: 0~18 통통 등장, 30~120 살짝 떠올랐다 내려옴
body_l = img(10, 'body', (256, 256), an([kf(0, [256, 290, 0]), kf(18, [256, 256, 0]), kf(30, [256, 256, 0]), kf(75, [256, 246, 0]), kf(120, [256, 256, 0])]),
             extra={'o': an([kf(0, [0]), kf(8, [100])]), 's': an([kf(0, [30, 30, 100]), kf(12, [108, 108, 100]), kf(18, [97, 97, 100]), kf(24, [100, 100, 100])])})
# 팔: 어깨를 축으로 흔들기(두 번 흔들고 쉼)
wave = [kf(0, [0]), kf(16, [0]), kf(22, [-14]), kf(28, [10]), kf(34, [-14]), kf(40, [10]), kf(46, [0]), kf(120, [0])]  # 짧은 로딩에도 보이게 일찍
fade = {'o': an([kf(0, [0]), kf(8, [100])])}  # 부모 투명도는 안 물려받아서 따로
arm_l = img(4, 'arm', PIV_ARM, st([*PIV_ARM, 0]), rot=an(wave), parent=10, extra=fade)
# 랜턴: 손잡이를 축으로 느리게 흔들흔들
swing = [kf(0, [0]), kf(20, [8]), kf(50, [-6]), kf(80, [6]), kf(120, [0])]
lan_l = img(5, 'lantern', PIV_LAN, st([*PIV_LAN, 0]), rot=an(swing), parent=10, extra=fade)
# 반짝이: 손 흔들 때 깜빡
spk_l = img(3, 'spark', (456, 176), st([456, 176, 0]), parent=10,
            extra={'o': an([kf(0, [0], True), kf(20, [100], True), kf(25, [0], True), kf(31, [100], True), kf(36, [0], True), kf(42, [100], True), kf(47, [0], True)]),
                   's': an([kf(20, [80, 80, 100]), kf(25, [115, 115, 100]), kf(31, [80, 80, 100]), kf(36, [115, 115, 100]), kf(42, [90, 90, 100]), kf(47, [100, 100, 100])])})
# 랜턴 빛: 랜턴에 붙어서 숨쉬듯
grad = {'ty': 'gf', 'nm': 'g', 'o': st(100), 'r': 1, 'bm': 0, 't': 2, 's': st([0, 0]), 'e': st([70, 0]), 'h': st(0), 'a': st(0),
        'g': {'p': 2, 'k': st([0, 1, 0.9, 0.45, 1, 1, 0.72, 0.2, 0, 0.85, 1, 0])}}
tr = {'ty': 'tr', 'p': st([0, 0]), 'a': st([0, 0]), 's': st([100, 100]), 'r': st(0), 'o': st(100), 'sk': st(0), 'sa': st(0)}
glow_l = {'ddd': 0, 'ind': 6, 'ty': 4, 'nm': 'glow', 'parent': 5, 'sr': 1, 'ip': 0, 'op': 120, 'st': 0, 'bm': 2,
          'ks': {'o': an([kf(0, [0]), kf(18, [0]), kf(30, [70]), kf(75, [100]), kf(120, [70])]), 'r': st(0), 'p': st([84, 190, 0]), 'a': st([0, 0, 0]),
                 's': an([kf(30, [100, 100, 100]), kf(75, [125, 125, 100]), kf(120, [100, 100, 100])])},
          'shapes': [{'ty': 'gr', 'nm': 'gg', 'it': [{'ty': 'el', 'nm': 'e', 'd': 1, 's': st([150, 150]), 'p': st([0, 0])}, grad, tr]}]}
# 눈 깜빡: 살색 덮개 + 감은 눈 선을 몇 프레임만
skin = list(np.asarray(base)[182:200, 258:285].reshape(-1, 3).mean(0) / 255.0) + [1]  # 두 눈 사이 살색
def eye(cx, cy):
    return [{'ty': 'el', 'nm': 'lid', 'd': 1, 's': st([54, 58]), 'p': st([cx, cy + 2])}]
lid = {'ty': 'gr', 'nm': 'lids', 'it': eye(221, 198) + eye(324, 206) + [{'ty': 'fl', 'nm': 'f', 'o': st(100), 'r': 1, 'c': st(skin)}, tr]}
def arc(cx, cy):
    return {'ty': 'sh', 'nm': 'arc', 'd': 1, 'ks': st({'c': False, 'v': [[cx - 18, cy], [cx + 18, cy]], 'i': [[0, 0], [-10, 10]], 'o': [[10, 10], [0, 0]]})}
line = {'ty': 'gr', 'nm': 'lines', 'it': [arc(221, 201), arc(324, 209), {'ty': 'st', 'nm': 's', 'o': st(100), 'c': st([0.23, 0.12, 0.08, 1]), 'w': st(6), 'lc': 2, 'lj': 2}, tr]}
blink_l = {'ddd': 0, 'ind': 2, 'ty': 4, 'nm': 'blink', 'parent': 10, 'sr': 1, 'ip': 0, 'op': 120, 'st': 0, 'bm': 0,
           'ks': {'o': an([kf(0, [0], True), kf(90, [100], True), kf(95, [0], True)]), 'r': st(0), 'p': st([0, 0, 0]), 'a': st([0, 0, 0]), 's': st([100, 100, 100])},
           'shapes': [line, lid]}
assets = [{'id': k, 'w': N, 'h': N, 'u': '', 'p': f'{k}.webp', 'e': 0} for k in ('body', 'arm', 'lantern', 'spark')]
lottie = {'v': '5.12.2', 'fr': 30, 'ip': 0, 'op': 120, 'w': N, 'h': N, 'nm': 'town-splash', 'ddd': 0, 'assets': assets,
          'layers': [blink_l, spk_l, arm_l, lan_l, glow_l, body_l]}
json.dump(lottie, open(OUT + 'splash.json', 'w'))
print('ok')
