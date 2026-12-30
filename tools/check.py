"""대문 검사: 데이터 형식, 링크 생존, 화면(5개 폭), 책별 표지, 소식 실패·긴 제목 상황.
사용법: python tools/check.py [캡처 폴더]   (약 30초)
"""
import functools
import http.server
import json
import sys
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else None
sys.stdout.reconfigure(encoding="utf-8")
data = json.loads((ROOT / "data/sites.json").read_text(encoding="utf-8"))
sites, cats = data["sites"], {c["id"] for c in data["categories"]}
bad = []
HOME = "https://crimsontiger84.github.io/"
novels = json.loads((ROOT / "data/novels.json").read_text(encoding="utf-8"))["books"]


def fail(m):
    bad.append(m)
    print("✗", m)


ids = [s["id"] for s in sites]
if len(ids) != len(set(ids)):
    fail("id 중복")
html = (ROOT / "index.html").read_text(encoding="utf-8")
for s in sites:
    if s["category"] not in cats:
        fail(f"{s['id']}: 없는 분류")
    if not s["url"].startswith("https://"):
        fail(f"{s['id']}: https 아님")
    if s.get("cover") and not (ROOT / s["cover"]).is_file():
        fail(f"{s['id']}: 표지 없음")
    if s["url"] not in html:
        fail(f"{s['id']}: noscript 링크 없음")


nhtml = (ROOT / "novels.html").read_text(encoding="utf-8")
for n in novels:
    if not (ROOT / n["cover"]).is_file():
        fail(f"소설 {n['id']}: 표지 없음")
    if n["url"] not in nhtml:
        fail(f"소설 {n['id']}: novels.html noscript 링크 없음")


def alive(u):
    own = u.removeprefix(HOME)
    if u.startswith(HOME) and "." in own and (ROOT / own).is_file():  # 대문 자체 파일은 공개 전에도 검사 가능
        return u, 200
    try:
        r = urllib.request.Request(u, headers={"User-Agent": "Mozilla/5.0"})
        return u, urllib.request.urlopen(r, timeout=20).status
    except Exception as e:
        return u, str(e)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128


srv = Server(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f"http://127.0.0.1:{srv.server_address[1]}/"
MEASURE = """()=>{const v=[...document.querySelectorAll('a[href^=http]')].filter(a=>{const r=a.getBoundingClientRect();return r.width&&r.height});
return {over:document.documentElement.scrollWidth-innerWidth,links:[...new Set(v.map(a=>a.href))],
noimg:v.filter(a=>{const r=a.getBoundingClientRect();return (innerWidth<800?a.querySelector('.m-cover-art'):r.width>=300)&&![...a.querySelectorAll('img')].some(i=>i.naturalWidth&&i.getBoundingClientRect().height>60)}).map(a=>a.href),
small:v.filter(a=>{const r=a.getBoundingClientRect();return r.width<44||r.height<44}).length,text:document.body.innerText,h:document.documentElement.scrollHeight}}"""
VIEWS = [("pc", 1440, 900), ("wide", 1920, 1080), ("small", 1024, 768), ("tablet", 768, 1024), ("phone", 375, 812)]
LONG = "가나다라마바사아자차 " * 6


def view(job):
    name, w, h, mode = job
    tag, msgs = f"{name}-{mode}", []
    with sync_playwright() as p:
        b = p.chromium.launch()
        c = b.new_context(viewport={"width": w, "height": h}, has_touch=w < 1000, is_mobile=w < 1000, device_scale_factor=2 if w < 500 else 1)
        pg = c.new_page()
        pg.on("pageerror", lambda e: msgs.append(f"스크립트 오류 {e}"))
        if mode == "fail":
            pg.route("**/crimsontiger84.github.io/**", lambda r: r.abort())
        if mode == "long":
            item = f"<item><title>{LONG}&lt;img src=x&gt;</title></item>"
            pg.route("**/rss.xml", lambda r: r.fulfill(body=f"<rss><channel>{item * 3}</channel></rss>", content_type="application/xml", headers={"Access-Control-Allow-Origin": "*"}))
        if mode == "flaky":  # 그림 첫 요청은 모두 실패, 재시도는 성공
            seen = set()

            def once(r):
                k = r.request.url.split("?")[0]
                if k in seen:
                    r.continue_()
                else:
                    seen.add(k)
                    r.abort()
            pg.route("**/*.webp*", once)
        pg.goto(URL, wait_until="load")
        pg.wait_for_timeout(5000)
        m = pg.evaluate(MEASURE)
        want = {s["url"] for s in sites}
        if want - set(m["links"]):
            msgs.append(f"보이지 않는 링크 {want - set(m['links'])}")
        if m["over"] > 0:
            msgs.append(f"가로 넘침 {m['over']}px")
        if m["small"]:
            msgs.append(f"44px 미만 링크 {m['small']}개")
        if m["noimg"]:
            msgs.append(f"표지 그림 없음 {m['noimg']}")
        if mode == "fail" and sites[0]["summary"] not in m["text"]:
            msgs.append("소식 실패 시 요약이 안 보임")
        if mode == "live":
            t = m["text"].replace("\n", " ")
            if "누적" not in t and name == "phone":
                msgs.append("독서 권수 소식 없음")
            if sites[0]["summary"] in t:
                msgs.append("데일리 브리프 소식이 갱신되지 않음")
        if OUT:
            OUT.mkdir(parents=True, exist_ok=True)
            pg.screenshot(path=str(OUT / f"gw_{tag}.png"), full_page=True)
        if name == "pc" and mode == "live":
            for s in sites:
                a = pg.locator(f"a[href='{s['url']}']:visible").first
                box = a.bounding_box()
                pg.mouse.move(box["x"] + 30, box["y"] + box["height"] / 2, steps=4)
                pg.wait_for_timeout(900)
                got = pg.evaluate("([x,y])=>document.elementFromPoint(x,y)?.closest('a')?.href", [box["x"] + 30, box["y"] + box["height"] / 2])
                if pg.evaluate(MEASURE)["noimg"]:
                    msgs.append(f"{s['id']}: 펼친 표지에 그림 없음")
                if got != s["url"]:
                    msgs.append(f"{s['id']}: 마우스 아래 책이 바뀜 → {got}")
                if OUT:
                    pg.screenshot(path=str(OUT / f"gw_open_{s['id']}.png"))
        b.close()
    return tag, m["h"], msgs


def novel_view(job):
    """소설 책장: 지금 목록 / 8권으로 늘었을 때 / 목록을 못 읽었을 때"""
    name, w, h, mode = job
    tag, msgs = f"novels-{name}-{mode}", []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_context(viewport={"width": w, "height": h}, has_touch=w < 1000, is_mobile=w < 1000).new_page()
        pg.on("pageerror", lambda e: msgs.append(f"스크립트 오류 {e}"))
        want = [n["url"] for n in novels]
        if mode == "many":
            more = novels + [{**novels[i % 2], "id": f"x{i}", "name": f"긴 제목의 소설 {i}", "url": f"https://example.com/{i}"} for i in range(3, 9)]
            want = [n["url"] for n in more]
            pg.route("**/data/novels.json*", lambda r: r.fulfill(json={"title": "부록: 소설 인물 참고서", "books": more}))
        if mode == "fail":
            pg.route("**/data/novels.json*", lambda r: r.abort())
        pg.goto(URL + "novels.html", wait_until="load")
        pg.wait_for_timeout(2500)
        m = pg.evaluate(MEASURE)
        if set(want) - set(m["links"]):
            msgs.append(f"보이지 않는 소설 {set(want) - set(m['links'])}")
        if m["over"] > 0:
            msgs.append(f"가로 넘침 {m['over']}px")
        if m["small"]:
            msgs.append(f"44px 미만 링크 {m['small']}개")
        if HOME not in m["links"] or "← Brad's 서재" not in m["text"]:
            msgs.append("대문으로 가는 버튼 없음")
        if mode == "live" and m["noimg"] and w >= 1000:
            msgs.append(f"표지 그림 없음 {m['noimg']}")
        if OUT:
            OUT.mkdir(parents=True, exist_ok=True)
            pg.screenshot(path=str(OUT / f"gw_{tag}.png"), full_page=True)
        b.close()
    return tag, m["h"], msgs


njobs = [(*v, m) for v in VIEWS for m in ("live", "many")] + [(*VIEWS[0], "fail"), (*VIEWS[4], "fail")]
jobs = [(*v, "live") for v in VIEWS] + [("pc", 1440, 900, m) for m in ("fail", "long")] + [("phone", 375, 812, m) for m in ("fail", "long")] + [("pc", 1440, 900, "flaky")]
with ThreadPoolExecutor(6) as ex:
    links = ex.map(alive, [s["url"] for s in sites] + [s["feed"]["url"] for s in sites if "feed" in s] + [n["url"] for n in novels])
    nviews = ex.map(novel_view, njobs)
    for tag, h, msgs in [*ex.map(view, jobs), *nviews]:
        print(f"{tag}: 높이 {h}" + ("" if msgs else " 정상"))
        for x in msgs:
            fail(f"{tag}: {x}")
    for u, st in links:
        if st != 200:
            fail(f"링크 응답 {st}: {u}")
srv.shutdown()
print("검사 통과" if not bad else f"문제 {len(bad)}건")
sys.exit(bool(bad))
