import os, tempfile, pytest
_tmp = tempfile.mkdtemp()
os.environ.update({"DATABASE_URL": f"sqlite:///{_tmp}/t.db", "JWT_SECRET": "x" * 40, "ADMIN_PASSWORD": "Admin12345", "DEV_MODE": "true"})


@pytest.fixture(scope="session")
def client():
    from fastapi.testclient import TestClient
    from scripts import init_db
    init_db.main(demo=True)
    from app.main import app
    return TestClient(app)


def login(client, username, pw="Demo1234"):
    r = client.post("/api/auth/login", json={"username": username, "password": pw})
    assert r.status_code == 200, r.text
    return {"Authorization": "Bearer " + r.json()["access_token"]}
