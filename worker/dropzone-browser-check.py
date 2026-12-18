"""Optional local Chromium regression; run npm run build first, then this file."""
import argparse
import base64
import json
import os
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright, expect

args = argparse.ArgumentParser()
args.add_argument("--production-parity", action="store_true")
production = args.parse_args().production_parity
repo = Path(__file__).resolve().parent.parent
fixture = subprocess.Popen(
    ["node", "worker/dropzone-browser-fixture.mjs"] + (["--production-parity"] if production else []), cwd=repo, stdout=subprocess.PIPE, text=True
)
png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl64XUAAAAASUVORK5CYII="
try:
    run = json.loads(fixture.stdout.readline())
    base, sessions = run["base"], run["sessions"]
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"), args=["--no-sandbox"])
        def profile(actor, language="en", no_vendor=False):
            ctx = browser.new_context(viewport={"width": 390 if language == "ar" else 1150, "height": 900})
            def restrict_network(route):
                target = route.request.url
                if not target.startswith(base + "/") or (no_vendor and target.endswith("/vendor/dropzone-5.9.3.mjs")):
                    route.abort()
                else:
                    route.continue_()
            ctx.route("**/*", restrict_network)
            ctx.add_cookies([{"name": "uc_session", "value": sessions[actor], "url": base}])
            page = ctx.new_page()
            page.goto(base + ("/ar" if language == "ar" else "") + "/profile")
            return ctx, page
        def docs(page):
            page.locator('[role=tab][id$="-documents"]').click()
            return page.locator("[data-profile-files]")
        def drop(area, files):
            area.evaluate("""(area, files) => {
                const data = new DataTransfer();
                for (const [name, type, b64] of files)
                    data.items.add(new File([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], name, {type}));
                area.dispatchEvent(new DragEvent('drop', {bubbles:true,cancelable:true,dataTransfer:data}));
            }""", files)
        def go(sect):
            sect.locator("[data-pf-next]").click()
        def save(sect):
            sect.locator("[data-pf-step='2'] button[type=submit]").click()
        def delete_all(page, sect):
            page.on("dialog", lambda dialog: dialog.accept())
            entries = sect.locator("[data-pf-files] a")
            while entries.count():
                before = entries.count()
                sect.locator("[data-pf-files] li button").first.click()
                expect(entries).to_have_count(before - 1)
        ctx, page = profile("dropzonepatient")
        sect = docs(page)
        zone = sect.locator(".uc-dropzone")
        expect(zone).to_be_visible()
        assert zone.evaluate("(el) => el.dropzone.constructor.version") == "5.9.3"
        template = ctx.request.get(base + "/api/profile-files/template")
        if production:
            assert template.status == 404, "Test template must never be exposed by the production branch."
            sample = b"%PDF-1.4\n% Fictional Dropzone browser test file\n1 0 obj\n<<>>\nendobj\n%%EOF\n"
        else:
            assert template.ok
            sample = template.body()
        pdf = base64.b64encode(sample).decode()
        posts = []
        page.on("request", lambda r: posts.append(r) if r.method == "POST" else None)
        drop(zone, [["bad.svg", "image/svg+xml", "eA=="]])
        expect(zone.get_by_role("status")).to_contain_text("listed file types")
        drop(zone, [[f"over-{i}.pdf", "application/pdf", pdf] for i in range(6)])
        expect(zone.get_by_role("status")).to_contain_text("listed file types")
        drop(zone, [["synthetic.pdf", "application/pdf", pdf], ["synthetic.png", "image/png", png]])
        expect(zone.get_by_text("synthetic.pdf", exact=True)).to_be_visible()
        expect(zone.get_by_text("synthetic.png", exact=True)).to_be_visible()
        expect(zone.locator("img")).to_have_count(0)
        assert not posts, posts
        go(sect)
        expect(sect.locator("[data-pf-review] select")).to_have_count(2)
        save(sect)
        expect(sect.locator("[data-pf-files] a")).to_have_count(2)
        assert [r.url for r in posts] == [base + "/api/profile-files"] * 2, posts
        if production:
            assert [r.post_data_json["files"][0]["name"] for r in posts] == ["document.pdf", "document.png"]
            entries = ctx.request.get(base + "/api/profile-files").json()
            assert entries["production"] is True
            assert {item["name"] for item in entries["items"]} == {"Document.pdf", "Document.png"}
            for item in entries["items"]:
                receipt = ctx.request.get(base + "/api/profile-files/download?id=" + item["id"])
                assert receipt.ok and receipt.headers["cache-control"] == "private, no-store"
                assert receipt.body() == (sample if item["name"] == "Document.pdf" else base64.b64decode(png))
            # The first file is saved while the second is rejected; back and
            # re-review must not queue the successfully saved file a second time.
            drop(zone, [["saved-first.pdf","application/pdf",pdf],["invalid-second.png","image/png","eA=="]])
            go(sect); save(sect)
            expect(sect.locator("[data-pf-review] select")).to_have_count(1)
            expect(sect.locator("[data-pf-status]")).to_contain_text("Some files were saved")
            sect.locator("[data-pf-back]").click()
            expect(zone.get_by_text("invalid-second.png",exact=True)).to_be_visible()
            expect(zone.get_by_text("saved-first.pdf",exact=True)).to_have_count(0)
            assert len(ctx.request.get(base + "/api/profile-files").json()["items"]) == 3
        # Extension alone does not authorize a file; backend rejects mismatched content.
        drop(zone, [["wrong.png", "image/png", "eA=="]])
        go(sect); save(sect)
        expect(sect.locator("[data-pf-status]")).to_contain_text("could not be saved")
        expect(sect.locator("[data-pf-files] a")).to_have_count(3 if production else 2)
        # Grant provider write access without exposing the owner's file list.
        assert ctx.request.post(base + "/api/profile-files/grant", headers={"Origin":base}, data={"visit":"dzvisit","role":"doctor","allow":True}).ok
        dr_ctx, dr_page = profile("doctor", "ar")
        assert dr_page.locator("html").get_attribute("dir") == "rtl"
        dr = docs(dr_page)
        dr.locator("[data-pf-form] input[name=visit]").fill("dzvisit")
        drzone = dr.locator(".uc-dropzone")
        expect(drzone).to_contain_text("أفلت الملفات هنا")
        drop(drzone, [["visit-report.pdf","application/pdf",pdf]])
        go(dr); save(dr)
        expect(dr.locator("[data-pf-form] [data-pf-step='1']")).to_be_visible()
        expect(dr.locator("[data-pf-files] a")).to_have_count(0)
        sect.locator("[data-pf-refresh]").click()
        expect(sect.locator("[data-pf-files] a")).to_have_count(4 if production else 3)
        doc_url = sect.locator("[data-pf-files] a").first.get_attribute("href")
        assert dr_ctx.request.get(base+doc_url).status == 404
        assert ctx.request.get(base+doc_url).ok
        delete_all(page, sect)
        assert ctx.request.get(base+"/__fixture_status").json()["objects"] == 0
        # Browser upload still works when the optional Dropzone asset fails to load.
        fc, fp = profile("dropzoneother", no_vendor=True)
        fs = docs(fp)
        fs.locator("input[type=file]").set_input_files({"name":"fallback.pdf","mimeType":"application/pdf","buffer":sample})
        go(fs); save(fs)
        expect(fs.locator("[data-pf-files] a")).to_have_count(1)
        delete_all(fp, fs)
        assert ctx.request.get(base+"/__fixture_status").json()["objects"] == 0
        # Both image-only surfaces retain the existing guarded submit actions.
        page.locator("[data-profile-tab=overview]").click()
        avatar = page.locator("#profile-avatar-upload")
        expect(avatar.locator(".uc-dropzone")).to_be_visible()
        drop(avatar.locator(".uc-dropzone"), [["not-an-avatar.pdf","application/pdf",pdf]])
        expect(avatar.locator(".uc-dropzone").get_by_role("status")).to_contain_text("listed file types")
        drop(avatar.locator(".uc-dropzone"), [["avatar.png","image/png",png]])
        with page.expect_response(lambda res: res.url.endswith("/api/profile-avatar") and res.request.method=="POST") as avatar_result:
            avatar.get_by_role("button",name="Upload photo").click()
        assert avatar_result.value.status == 201
        assert ctx.request.get(base+"/api/profile-avatar").body() == base64.b64decode(png)
        page.locator("#profile-avatar-remove button").click()
        expect(page.locator("#profile-avatar-remove")).to_have_count(0)
        assert ctx.request.get(base+"/api/profile-avatar").status == 404
        ca, pa = profile("dropzoneadmin")
        pa.goto(base + "/cms")
        pa.locator('.crm-flat-nav [data-action="cms-kind"][data-id="facility"]').click()
        pa.locator('[data-action="cms-edit"][data-id="DZF"]').click()
        cover = pa.locator("#cms-cover-publish")
        expect(cover.locator(".uc-dropzone")).to_be_visible()
        drop(cover.locator(".uc-dropzone"), [["cover.png","image/png",png]])
        cover.get_by_role("button", name="Publish image").click()
        expect(pa.locator("#dialog")).to_be_visible()
        assert ca.request.get(base+"/api/cms-cover?kind=facility&id=DZF").status == 404
        cover.locator('[name="publicApproved"]').check()
        with pa.expect_response(lambda res: "/api/cms-cover?" in res.url and res.request.method=="POST") as cover_result:
            cover.get_by_role("button", name="Publish image").click()
        assert cover_result.value.status == 201
        assert ca.request.get(base+"/api/cms-cover?kind=facility&id=DZF").body() == base64.b64decode(png)
        pa.locator('[data-action="cms-edit"][data-id="DZF"]').click()
        pa.locator("#cms-cover-remove button").click()
        expect(pa.locator("#dialog")).to_be_hidden()
        assert ca.request.get(base+"/api/cms-cover?kind=facility&id=DZF").status == 404
        assert ctx.request.get(base+"/__fixture_status").json() == {"objects":0,"media":0}
        browser.close()
        print(f"Dropzone 5.9.3 ({'production Worker parity' if production else 'loopback preview'}): signed-in English desktop + Arabic mobile, document transport, fallback, MIME, grants, profile avatar, CMS cover and cleanup passed.")
finally:
    fixture.terminate()
    fixture.wait(timeout=10)
