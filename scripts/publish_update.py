#!/usr/bin/env python3
"""Publish an EAS Update for Budget Tracker, mirroring eas-cli's update publish flow
(packages/eas-cli/src/project/publish.ts) over the custom.expo connector
credential. Never prints the credential/surrogate.

Flow: ensure branch -> compute asset keys -> skip existing assets ->
getSignedAssetUploadSpecifications -> presigned POST uploads -> poll asset
metadata until Exists -> publishUpdateGroups -> ensure channel.
State is written to a JSON progress file so a timed-out run can be inspected
and safely re-run (every step is idempotent).
"""
import hashlib, json, os, sys, time, urllib.request, urllib.error, uuid

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

API = "https://api.expo.dev/graphql"
UA = "eas-cli/16.0.0 (linux) custom-expo-connector"
APP_ID = "66568884-3998-4a97-bb32-f7176e29b477"
BRANCH = os.environ.get("PUBLISH_BRANCH", "preview")
CHANNEL = os.environ.get("PUBLISH_CHANNEL", "preview")
RUNTIME = "1.0.0"
MESSAGE = os.environ.get("PUBLISH_MESSAGE", "Budget Tracker v1: bills, expenses, credit cards, biweekly paycheck summary")
DIST = os.path.expanduser("~/workspace/budget-tracker/dist-update")
EXP_JSON = os.path.expanduser("~/workspace/budget-tracker/scripts/exp.json")
STATE_PATH = os.path.expanduser("~/workspace/budget-tracker/scripts/publish_state.json")

state = {}
if os.path.exists(STATE_PATH):
    try:
        state = json.load(open(STATE_PATH))
    except Exception:
        state = {}

def save_state():
    json.dump(state, open(STATE_PATH, "w"), indent=2)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")

def gql(query, variables=None, timeout=240, attempts=3):
    body = {"query": query}
    if variables:
        body["variables"] = variables
    last = None
    for i in range(attempts):
        req = urllib.request.Request(
            API, data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "User-Agent": UA},
            method="POST")
        add_surrogate_to_request(req, "custom.expo", allowed_hosts=["api.expo.dev"])
        try:
            with urllib.request.build_opener(NoRedirect()).open(req, timeout=timeout) as resp:
                out = read_json_response(resp)
            if out.get("errors"):
                raise RuntimeError("GraphQL errors: " + json.dumps(out["errors"])[:800])
            return out["data"]
        except Exception as e:
            last = e
            print(f"  gql attempt {i+1} failed: {type(e).__name__}: {str(e)[:200]}", flush=True)
            time.sleep(5 * (i + 1))
    raise last

def b64url(buf: bytes) -> str:
    import base64
    return base64.b64encode(buf).decode().replace("+", "-").replace("/", "_").rstrip("=")

def storage_key(content_type: str, file_sha256_b64url: str) -> str:
    h = hashlib.sha256()
    h.update(content_type.encode())
    h.update(b"\x00")
    h.update(file_sha256_b64url.encode())
    return b64url(h.digest())

def asset_info(path, content_type, file_ext):
    data = open(path, "rb").read()
    sha = b64url(hashlib.sha256(data).digest())
    return {
        "path": path,
        "info": {
            "fileSHA256": sha,
            "bundleKey": hashlib.md5(data).hexdigest(),
            "contentType": content_type,
            "fileExtension": file_ext,
            "storageKey": storage_key(content_type, sha),
        },
    }

def presigned_post(path, spec):
    """Multipart POST like eas-cli uploadWithPresignedPostAsync (presigned
    fields first, file part last), sent with curl: urllib uploads of the
    ~2.8 MB bundles stalled on write/timeout through the egress proxy
    (2026-10-26, two runs died identically), while curl pushed the same
    size through fine, just slowly."""
    import subprocess
    url = spec["url"]; fields = spec["fields"]
    last = None
    for i in range(3):
        cmd = ["curl", "-sS", "-o", "/tmp/presigned_resp.txt", "-w", "%{http_code}",
               "--max-time", "1200", "-A", UA]
        for k, v in fields.items():
            cmd += ["-F", f"{k}={v}"]
        cmd += ["-F", f"file=@{path};type=application/octet-stream", url]
        try:
            out = subprocess.run(cmd, capture_output=True, text=True, timeout=1300)
            code = int((out.stdout or "0").strip()[-3:])
            if code:
                return code
            last = RuntimeError(f"curl upload failed: {out.stderr[:160]}")
        except Exception as e:
            last = e
        print(f"  presigned POST (curl) attempt {i+1} failed: {type(last).__name__}: {str(last)[:160]}", flush=True)
        time.sleep(5 * (i + 1))
    raise last

def main():
    print("== 1. branches ==", flush=True)
    d = gql('{ app { byId(appId:"%s") { updateBranches(limit:50, offset:0) { id name } } } }' % APP_ID)
    branches = d["app"]["byId"]["updateBranches"]
    print("branches:", branches, flush=True)
    branch = next((b for b in branches if b["name"] == BRANCH), None)
    if not branch:
        print("creating branch", BRANCH, flush=True)
        d = gql('mutation($appId: ID!, $name: String!) { updateBranch { createUpdateBranchForApp(appId: $appId, name: $name) { id name } } }',
                {"appId": APP_ID, "name": BRANCH})
        branch = d["updateBranch"]["createUpdateBranchForApp"]
    branch_id = branch["id"]
    state["branchId"] = branch_id; save_state()
    print("branchId:", branch_id, flush=True)

    print("== 2. asset keys ==", flush=True)
    MIME = {"ttf": "font/ttf", "otf": "font/otf", "png": "image/png",
            "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif",
            "webp": "image/webp", "svg": "image/svg+xml", "json": "application/json",
            "mp4": "video/mp4", "mp3": "audio/mpeg"}
    meta = json.load(open(os.path.join(DIST, "metadata.json")))
    assets = {}  # storageKey -> asset entry
    per_platform = {}
    for platform in ("ios", "android"):
        bundle_rel = meta["fileMetadata"][platform]["bundle"]
        entry = asset_info(os.path.join(DIST, bundle_rel), "application/javascript", ".hbc")
        plat_assets = []
        for a in meta["fileMetadata"][platform].get("assets", []):
            ext = a["ext"].lstrip(".")
            ae = asset_info(os.path.join(DIST, a["path"]),
                            MIME.get(ext, "application/octet-stream"), "." + ext)
            plat_assets.append(ae)
            assets[ae["info"]["storageKey"]] = ae
        per_platform[platform] = {"bundle": entry, "assets": plat_assets}
        assets[entry["info"]["storageKey"]] = entry
        print(platform, "bundle", bundle_rel, "storageKey", entry["info"]["storageKey"],
              "assets", len(plat_assets), flush=True)
    state["assets"] = {k: v["info"] for k, v in assets.items()}; save_state()

    print("== 3. existing asset check ==", flush=True)
    keys = list(assets.keys())
    d = gql('query($ks: [String!]!) { asset { metadata(storageKeys: $ks) { storageKey status } } }', {"ks": keys})
    status = {r["storageKey"]: r["status"] for r in d["asset"]["metadata"]}
    print("status:", status, flush=True)
    missing = [k for k in keys if str(status.get(k)).upper() != "EXISTS"]
    state["missingBefore"] = missing; save_state()

    if missing:
        print("== 4. signed upload specs ==", flush=True)
        cts = [assets[k]["info"]["contentType"] for k in missing]
        d = gql('mutation($cts: [String!]!) { asset { getSignedAssetUploadSpecifications(assetContentTypes: $cts) { specifications } } }',
                {"cts": cts})
        specs = d["asset"]["getSignedAssetUploadSpecifications"]["specifications"]
        assert len(specs) == len(missing), f"spec count {len(specs)} != missing {len(missing)}"
        for k, spec_json in zip(missing, specs):
            spec = json.loads(spec_json)
            code = presigned_post(assets[k]["path"], spec)
            print("uploaded", k, "-> HTTP", code, flush=True)
            if code not in (200, 201, 204):
                raise RuntimeError(f"presigned POST failed for {k}: HTTP {code}")
        print("== 5. poll finalization ==", flush=True)
        deadline = time.time() + 600
        pending = missing[:]
        while pending and time.time() < deadline:
            time.sleep(4)
            d = gql('query($ks: [String!]!) { asset { metadata(storageKeys: $ks) { storageKey status } } }', {"ks": pending})
            st = {r["storageKey"]: r["status"] for r in d["asset"]["metadata"]}
            print("poll:", st, flush=True)
            pending = [k for k in pending if str(st.get(k)).upper() != "EXISTS"]
        if pending:
            raise RuntimeError(f"assets did not finalize: {pending}")
    state["uploaded"] = True; save_state()

    print("== 6. publish ==", flush=True)
    exp = json.load(open(EXP_JSON))
    info_group = {}
    for platform in ("ios", "android"):
        info_group[platform] = {
            "launchAsset": per_platform[platform]["bundle"]["info"],
            "assets": [a["info"] for a in per_platform[platform]["assets"]],
            "extra": {"expoClient": exp},
        }
    pub_input = [{
        "branchId": branch_id,
        "updateInfoGroup": info_group,
        "runtimeVersion": RUNTIME,
        "message": MESSAGE,
        "isGitWorkingTreeDirty": True,
    }]
    d = gql('mutation($input: [PublishUpdateGroupInput!]!) { updateBranch { publishUpdateGroups(publishUpdateGroupsInput: $input) { id group platform runtimeVersion createdAt message } } }',
            {"input": pub_input})
    updates = d["updateBranch"]["publishUpdateGroups"]
    print("published updates:", json.dumps(updates, indent=1), flush=True)
    state["updates"] = updates; save_state()

    print("== 7. channel ==", flush=True)
    d = gql('{ app { byId(appId:"%s") { updateChannels(limit:50, offset:0) { id name branchMapping isPaused } } } }' % APP_ID)
    channels = d["app"]["byId"]["updateChannels"]
    print("channels:", channels, flush=True)
    chan = next((c for c in channels if c["name"] == CHANNEL), None)
    mapping = json.dumps({"data": [{"branchId": branch_id, "branchMappingLogic": "true"}], "version": 0})
    if not chan:
        d = gql('mutation($appId: ID!, $name: String!, $bm: String!) { updateChannel { createUpdateChannelForApp(appId: $appId, name: $name, branchMapping: $bm) { id name branchMapping } } }',
                {"appId": APP_ID, "name": CHANNEL, "bm": mapping})
        chan = d["updateChannel"]["createUpdateChannelForApp"]
        print("created channel:", chan, flush=True)
    elif branch_id not in (chan.get("branchMapping") or ""):
        d = gql('mutation($cid: ID!, $bm: String!) { updateChannel { editUpdateChannel(channelId: $cid, branchMapping: $bm) { id name branchMapping } } }',
                {"cid": chan["id"], "bm": mapping})
        chan = d["updateChannel"]["editUpdateChannel"]
        print("edited channel:", chan, flush=True)
    state["channel"] = chan; save_state()
    print("DONE", flush=True)

if __name__ == "__main__":
    main()
