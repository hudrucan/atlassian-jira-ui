"""Web Push subscriptions and what gets pushed."""

import base64
from unittest.mock import patch

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec

from app.routers import push


def _keys() -> dict:
    ua = ec.generate_private_key(ec.SECP256R1())
    raw = ua.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b"=").decode()  # noqa: E731
    return {"p256dh": b64(raw), "auth": b64(b"0123456789abcdef")}


FCM = "https://fcm.googleapis.com/fcm/send/device-1"
APPLE = "https://web.push.apple.com/QGX-device-2"


@pytest.fixture
def push_service():
    """Fake push services: records requests; answers 410 for endpoints ending in 'gone'."""
    sent: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return httpx.Response(410 if request.url.path.endswith("gone") else 201)

    client = httpx.AsyncClient(transport=httpx.MockTransport(handle))
    with patch("app.routers.push._push_client", return_value=client):
        yield sent


@pytest.mark.asyncio
async def test_subscribe_lists_devices_without_keys(client):
    """Given a browser subscribes, then it is listed (endpoint and label, never its keys)."""
    resp = await client.post("/api/push/subscriptions", json={"endpoint": APPLE, "keys": _keys(), "label": "iPhone"})
    assert resp.status_code == 200
    listed = (await client.get("/api/push/subscriptions")).json()
    assert listed == [{"endpoint": APPLE, "label": "iPhone", "created": listed[0]["created"]}]


@pytest.mark.asyncio
async def test_only_browser_push_services_are_accepted(client):
    """Given an endpoint that isn't a push service (or not https), then 400 and nothing is stored."""
    for endpoint in ("https://evil.example.com/x", "http://fcm.googleapis.com/fcm/send/x", "https://fcm.googleapis.com.evil.io/x"):
        resp = await client.post("/api/push/subscriptions", json={"endpoint": endpoint, "keys": _keys()})
        assert resp.status_code == 400, endpoint
    assert (await client.get("/api/push/subscriptions")).json() == []


@pytest.mark.asyncio
async def test_unsubscribe_removes_the_device(client):
    await client.post("/api/push/subscriptions", json={"endpoint": FCM, "keys": _keys()})
    await client.request("DELETE", "/api/push/subscriptions", json={"endpoint": FCM})
    assert (await client.get("/api/push/subscriptions")).json() == []


@pytest.mark.asyncio
async def test_push_is_encrypted_signed_and_gone_devices_are_dropped(client, push_service):
    """Given two devices, one gone, then both get an encrypted VAPID request and the gone one is dropped."""
    await client.post("/api/push/subscriptions", json={"endpoint": FCM, "keys": _keys()})
    await client.post("/api/push/subscriptions", json={"endpoint": FCM + "gone", "keys": _keys()})

    sent = (await client.post("/api/push/test")).json()["sent"]

    assert sent == 1
    assert len(push_service) == 2
    req = push_service[0]
    assert req.headers["Content-Encoding"] == "aes128gcm"
    assert req.headers["Authorization"].startswith("vapid t=")
    assert b"Push notifications are on" not in req.content  # encrypted
    assert [s["endpoint"] for s in push.subscriptions()] == [FCM]


def test_test_push_looks_like_a_real_one():
    """Given Send a test, then it has the real layout: who did what, then the ticket and an excerpt."""
    msg = push.test_message()
    assert msg["title"] == "Taskara mentioned you"
    subject, excerpt = msg["body"].split("\n")
    assert subject == "TEST-1 · Push notifications are on for this device"
    assert excerpt.startswith("This is how mentions")
    assert msg["data"] == {}  # no issue to open


def _event(i: str, *, direct=True, epoch=10**13, type="comment", excerpt="Please check the new flow before release, it changes the approval steps and the emails that go out to every approver in the org"):
    return {
        "id": i, "type": type, "direct": direct, "epochMs": epoch, "excerpt": excerpt, "commentId": "77",
        "actor": {"displayName": "Alice"}, "issue": {"key": "PROJ-1", "summary": "Approval flow"},
    }


def test_lock_screen_text_is_actor_action_then_issue_and_a_short_excerpt():
    msg = push.message_for(_event("c:1:77", type="mention"))
    assert msg["title"] == "Alice mentioned you"
    subject, excerpt = msg["body"].split("\n")
    assert subject == "PROJ-1 · Approval flow"
    assert len(excerpt) <= push.BODY_CHARS and excerpt.endswith("…")
    assert msg["data"] == {"id": "c:1:77", "key": "PROJ-1", "commentId": "77"}


@pytest.mark.asyncio
async def test_only_unread_direct_activity_is_pushed(client, push_service):
    """Given new events, then only unread direct ones are pushed (read or indirect ones are not)."""
    await client.post("/api/push/subscriptions", json={"endpoint": FCM, "keys": _keys()})
    read_state = {"before": 0, "ids": ["c:1:read"]}
    events = [_event("c:1:new"), _event("c:1:read"), _event("h:1:status", direct=False, type="status")]

    assert await push.push_events(events, read_state) == 1
    assert len(push_service) == 1


@pytest.mark.asyncio
async def test_a_burst_becomes_one_summary(client, push_service):
    """Given more than three new direct events at once, then one summary push is sent."""
    await client.post("/api/push/subscriptions", json={"endpoint": FCM, "keys": _keys()})
    events = [_event(f"c:1:{i}") for i in range(5)]
    assert await push.push_events(events, {"before": 0, "ids": []}) == 1
    assert len(push_service) == 1


@pytest.mark.asyncio
async def test_nothing_is_sent_without_subscriptions(push_service):
    assert await push.push_events([_event("c:1:x")], {"before": 0, "ids": []}) == 0
    assert push_service == []
