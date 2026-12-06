#!/usr/bin/env python3
"""用户站构建脚本（wecccfk.github.io）。

从 benshaokkkkk/MC-CODE 公开仓库拉取 mods.manifest.json / pack.json / 最新 Release，
生成站点数据文件。GitHub Actions 每 30 分钟调用一次；访客端同时有前端实时拉取兜底。
"""
import json, pathlib, shutil, re, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = ROOT / "_site"
REPO = "benshaokkkkk/MC-CODE"


def get_json(url: str):
    req = urllib.request.Request(url, headers={"User-Agent": "wecccfk-site-builder/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


def classify(name: str, file: str) -> str:
    n = name + file
    if any(k in n for k in ["钠", "锂", "FerriteCore", "ModernFix", "Lithium",
                            "ImmediatelyFast", "Clumps", "实体渲染", "Sodium"]):
        return "性能优化"
    if any(k in n for k in ["JEI", "小地图", "世界地图", "苹果皮", "键位冲突", "输入法",
                            "鼠标手势", "玉", "Jade", "Cozy", "渲染机制优化", "transition"]):
        return "界面显示"
    if "FTB" in n or "ftb" in n:
        return "FTB 系列"
    if any(k in n for k in ["architectury", "cloth", "curios", "kotlin", "KotlinForForge",
                            "mezz", "Searchables", "犀牛", "Rhino", "kubejs", "KubeJS",
                            "Flywheel", "flywheel", "ponder", "Ponder", "Polymorph",
                            "配方多态", "Colorwheel", "色轮"]):
        return "前置库"
    return "机械生态"


def main():
    # 1. 拉取整合包仓库的公开数据
    manifest = get_json(f"https://raw.githubusercontent.com/{REPO}/main/source/mods.manifest.json")
    pack = get_json(f"https://raw.githubusercontent.com/{REPO}/main/source/pack.json")

    mods = [{
        "name": m["name"],
        "file": m["file"].replace("mods/", ""),
        "src": "内置" if m["source"] == "bundled" else "Modrinth",
        "url": m.get("url") or "",
        "cat": classify(m["name"], m["file"]),
    } for m in manifest["mods"]]

    release = None
    try:
        rel = get_json(f"https://api.github.com/repos/{REPO}/releases/latest")
        asset = next((a for a in rel.get("assets", []) if a["name"].endswith(".mrpack")), None)
        release = {
            "tag": rel.get("tag_name"), "name": rel.get("name"),
            "date": (rel.get("published_at") or "")[:10],
            "asset": asset and asset["name"],
            "size": asset and round(asset["size"] / 1048576, 1),
            "url": asset and asset["browser_download_url"],
        }
        releases_all = get_json(f"https://api.github.com/repos/{REPO}/releases?per_page=20")
        releases_all.sort(key=lambda r: r.get("published_at") or "", reverse=True)
        releases = []
        for rel in releases_all:
            if rel.get("draft"):
                continue
            a = next((x for x in rel.get("assets", []) if x["name"].endswith(".mrpack")), None)
            releases.append({
                "tag": rel.get("tag_name"),
                "date": (rel.get("published_at") or "")[:10],
                "published_at": rel.get("published_at") or "",
                "prerelease": bool(rel.get("prerelease")),
                "test": bool(re.search(r"(-by|-beta|-alpha|-test|-yp|-rc[0-9]*|-dev)$", rel.get("tag_name",""), re.I)) or bool(rel.get("prerelease")),
                "url": a and a["browser_download_url"],
                "size": a and round(a["size"] / 1048576, 1),
                "release_url": rel.get("html_url"),
                "body": rel.get("body") or "",
            })
    except Exception as e:
        print(f"⚠️ Release API 不可用（{e}）")
        releases = []

    # 2. 组装 _site/ 部署目录（静态文件 + 最新数据）
    if SITE.exists():
        shutil.rmtree(SITE)
    shutil.copytree(
        ROOT, SITE,
        ignore=shutil.ignore_patterns(".git", ".github", "scripts", "_site", "*.pyc"))

    (SITE / "mods_data.json").write_text(json.dumps(mods, ensure_ascii=False, indent=1), encoding="utf-8")

    from collections import Counter
    cats = Counter(m["cat"] for m in mods)
    (SITE / "site_data.json").write_text(json.dumps({
        "pack": {"name": pack.get("name"), "version": pack.get("versionId"),
                 "minecraft": pack["dependencies"]["minecraft"],
                 "neoforge": pack["dependencies"]["neoforge"]},
        "stats": {"total": len(mods), "bundled": sum(1 for m in mods if m["src"] == "内置"),
                  "perf": cats["性能优化"], "catalog": dict(cats)},
        "release": release,
        "releases": releases,
    }, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"✅ _site 就绪：{len(mods)} 个模组，分类 {dict(cats)}，release={release and release['tag']}")


if __name__ == "__main__":
    main()
