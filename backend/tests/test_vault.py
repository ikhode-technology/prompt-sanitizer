from conftest import ACCOUNTS, b64, client


def test_auth_required_and_login_flow():
    with client(None) as c:
        assert c.get("/api/projects").status_code == 401
        assert c.post("/api/sanitize", json={"text": "x"}).status_code == 401
        assert c.get("/api/projects", headers={"Authorization": "Bearer nope"}).status_code == 401
    with client("alice") as c:
        a = ACCOUNTS["alice"]
        me = c.get("/api/auth/me").json()
        assert me["username"] == "alice" and "auth_hash" not in me and me["enc_private_key"] == a["enc_private_key"]
        # prelogin returns the real salt for users and a stable fake one for strangers
        assert c.post("/api/auth/prelogin", json={"username": "ALICE"}).json()["kdf_salt"] == a["kdf_salt"]
        f1 = c.post("/api/auth/prelogin", json={"username": "ghost"}).json()
        assert f1 == c.post("/api/auth/prelogin", json={"username": "ghost"}).json()
        assert c.post("/api/auth/login", json={"username": "alice", "auth_key": b64()}).status_code == 401
        assert c.post("/api/auth/login", json={"username": "ghost", "auth_key": b64()}).status_code == 401
        ok = c.post("/api/auth/login", json={"username": "Alice", "auth_key": a["auth_key"]})
        assert ok.status_code == 200 and ok.json()["token"] != a["token"]
        assert c.post("/api/auth/register", json={**a, "username": "alice"}).status_code == 409
        assert c.post("/api/auth/register", json={**a, "username": "x"}).status_code == 422
        # logout kills only that session
        t = ok.json()["token"]
        assert c.post("/api/auth/logout", headers={"Authorization": f"Bearer {t}"}).status_code == 204
        assert c.get("/api/auth/me", headers={"Authorization": f"Bearer {t}"}).status_code == 401
        assert c.get("/api/auth/me").status_code == 200


def test_login_rate_limited():
    with client("rl-user") as c:
        for _ in range(8):
            c.post("/api/auth/login", json={"username": "rl-user", "auth_key": b64()})
        r = c.post("/api/auth/login", json={"username": "rl-user", "auth_key": ACCOUNTS["rl-user"]["auth_key"]})
        assert r.status_code == 429


def test_projects_sharing_and_roles():
    with client("bob"), client("carol"), client("dave"):
        pass
    with client("bob") as bob:
        p = bob.post("/api/projects", json={"enc_name": "v1.CIPHERNAME", "wrapped_key": "WRAPPED-FOR-BOB"}).json()
        assert p["role"] == "owner" and p["owner"] == "bob" and p["members"] == 1
        pid = p["id"]
        note = bob.post(f"/api/projects/{pid}/resources", json={"kind": "note", "enc_meta": "v1.META"}).json()
        put = bob.put(f"/api/resources/{note['id']}/content", content=b"\x01ciphertext", headers={"X-Version": "1"})
        assert put.status_code == 200 and put.json()["version"] == 2 and put.json()["content_size"] == 11
        # stale write is rejected (someone else saved first)
        assert bob.put(f"/api/resources/{note['id']}/content", content=b"x", headers={"X-Version": "1"}).status_code == 409

        assert bob.get("/api/users/carol").json()["public_key"] == ACCOUNTS["carol"]["public_key"]
        add = bob.post(f"/api/projects/{pid}/members", json={"username": "carol", "role": "viewer", "wrapped_key": "W-CC"})
        assert add.status_code == 201
        assert bob.post(f"/api/projects/{pid}/members",
                        json={"username": "carol", "role": "editor", "wrapped_key": "W-CC"}).status_code == 409

    with client("carol") as carol:
        mine = carol.get("/api/projects").json()
        assert [x["role"] for x in mine] == ["viewer"] and mine[0]["wrapped_key"] == "W-CC"
        assert carol.get(f"/api/resources/{note['id']}/content").content == b"\x01ciphertext"
        # viewers can read but not write, share, rename or delete
        assert carol.put(f"/api/resources/{note['id']}/content", content=b"x").status_code == 403
        assert carol.post(f"/api/projects/{pid}/resources", json={"kind": "note", "enc_meta": "v1.X"}).status_code == 403
        assert carol.delete(f"/api/resources/{note['id']}").status_code == 403
        assert carol.post(f"/api/projects/{pid}/members",
                          json={"username": "dave", "role": "viewer", "wrapped_key": "WRAP"}).status_code == 403
        assert carol.patch(f"/api/projects/{pid}", json={"enc_name": "v1.HACK"}).status_code == 403

    with client("dave") as dave:   # outsider sees nothing, not even that it exists
        assert dave.get("/api/projects").json() == []
        assert dave.get(f"/api/projects/{pid}").status_code == 404
        assert dave.get(f"/api/resources/{note['id']}/content").status_code == 404
        assert dave.get(f"/api/projects/{pid}/members").status_code == 404

    with client("bob") as bob:
        cid = ACCOUNTS["carol"]["id"]
        assert bob.patch(f"/api/projects/{pid}/members/{cid}", json={"role": "editor"}).json()["role"] == "editor"
    with client("carol") as carol:
        r = carol.patch(f"/api/resources/{note['id']}", json={"enc_meta": "v1.NEW", "version": 2})
        assert r.status_code == 200 and r.json()["updated_by"] == "carol"
        assert carol.delete(f"/api/projects/{pid}").status_code == 403      # only owner deletes
        assert carol.delete(f"/api/projects/{pid}/members/{ACCOUNTS['bob']['id']}").status_code == 403
        assert carol.delete(f"/api/projects/{pid}/members/{cid}").status_code == 204   # leave
        assert carol.get(f"/api/projects/{pid}").status_code == 404
    with client("bob") as bob:
        assert bob.delete(f"/api/projects/{pid}").status_code == 204
        assert bob.get(f"/api/resources/{note['id']}").status_code == 404


def test_sanitizer_history_is_per_user():
    with client("erin") as erin:
        conv = erin.post("/api/conversations", json={}).json()
        erin.post("/api/rules", json={"kind": "term", "value": "ErinCorp"})
    with client("frank") as frank:
        assert frank.get(f"/api/conversations/{conv['id']}").status_code == 404
        assert all(r["value"] != "ErinCorp" for r in frank.get("/api/rules").json())
        out = frank.post("/api/sanitize", json={"text": "ErinCorp", "template": "raw"}).json()["sanitized"]
        assert out == "ErinCorp"


def test_password_change_signs_out_everywhere():
    with client("gina") as c:
        g = ACCOUNTS["gina"]
        bad = {"auth_key": b64(), "new_auth_key": b64(), "new_kdf_salt": b64(16),
               "new_kdf_params": g["kdf_params"], "new_enc_private_key": b64(180)}
        assert c.post("/api/auth/password", json=bad).status_code == 401
        new_key = b64()
        r = c.post("/api/auth/password", json={**bad, "auth_key": g["auth_key"], "new_auth_key": new_key})
        assert r.status_code == 200
        assert c.get("/api/auth/me").status_code == 401        # old session revoked
        assert c.post("/api/auth/login", json={"username": "gina", "auth_key": new_key}).status_code == 200


def test_security_headers():
    with client() as c:
        h = c.get("/api/health").headers
        assert "frame-ancestors 'none'" in h["content-security-policy"] and h["x-frame-options"] == "DENY"
