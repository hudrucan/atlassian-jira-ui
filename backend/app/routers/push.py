"""Web Push: devices subscribe here; the notification watcher pushes new direct activity to them.

Subscriptions are kept in backend/.state (gitignored). Only real browser push services are
accepted as endpoints, so this can't be used to make the server call arbitrary URLs.
"""

import asyncio
import json
import logging
import time
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .. import notify_hub, state_store, webpush
from ..config import get_settings

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/push", tags=["push"])

SUBSCRIPTIONS = "push-subscriptions"
MAX_SUBSCRIPTIONS = 20
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com")
PUSH_HOST_SUFFIXES = (".push.apple.com", ".notify.windows.com")
BODY_CHARS = 110
SUBJECT_CHARS = 60
TTL_SECONDS = 24 * 3600

_client: httpx.AsyncClient | None = None


def _push_client() -> httpx.AsyncClient:
    # Separate from the Jira client: it must never carry Jira's Authorization header.
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(timeout=15.0)
    return _client


def _allowed_endpoint(endpoint: str) -> bool:
    url = urlparse(endpoint)
    host = (url.hostname or "").lower()
    return url.scheme == "https" and (host in PUSH_HOSTS or host.endswith(PUSH_HOST_SUFFIXES))


def subscriptions() -> list[dict]:
    subs = state_store.load(SUBSCRIPTIONS, [])
    return subs if isinstance(subs, list) else []


def has_subscriptions() -> bool:
    return bool(subscriptions())


class Keys(BaseModel):
    p256dh: str = Field(min_length=80, max_length=100)
    auth: str = Field(min_length=16, max_length=32)


class Subscription(BaseModel):
    endpoint: str = Field(max_length=1024)
    keys: Keys
    label: str = Field(default="", max_length=80)


class Unsubscribe(BaseModel):
    endpoint: str = Field(max_length=1024)


@router.get("/key")
async def public_key():
    """VAPID application server key for PushManager.subscribe."""
    return {"publicKey": webpush.vapid_public_key()}


@router.get("/subscriptions")
async def list_subscriptions():
    """Subscribed devices (no keys)."""
    return [{"endpoint": s["endpoint"], "label": s.get("label", ""), "created": s.get("created")} for s in subscriptions()]


@router.post("/subscriptions")
async def subscribe(body: Subscription):
    if not _allowed_endpoint(body.endpoint):
        raise HTTPException(status_code=400, detail="Not a browser push service endpoint")
    try:
        webpush.b64url_decode(body.keys.p256dh), webpush.b64url_decode(body.keys.auth)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid subscription keys")
    subs = [s for s in subscriptions() if s["endpoint"] != body.endpoint]
    subs.insert(0, {
        "endpoint": body.endpoint,
        "keys": {"p256dh": body.keys.p256dh, "auth": body.keys.auth},
        "label": body.label,
        "created": int(time.time() * 1000),
    })
    state_store.save(SUBSCRIPTIONS, subs[:MAX_SUBSCRIPTIONS])
    notify_hub.wake.set()  # the watcher now has someone to work for
    return {"status": "subscribed", "count": len(subs[:MAX_SUBSCRIPTIONS])}


@router.delete("/subscriptions")
async def unsubscribe(body: Unsubscribe):
    subs = subscriptions()
    remaining = [s for s in subs if s["endpoint"] != body.endpoint]
    if len(remaining) != len(subs):
        state_store.save(SUBSCRIPTIONS, remaining)
    return {"status": "unsubscribed", "count": len(remaining)}


@router.post("/test")
async def test_push():
    """Send a test notification to every subscribed device, laid out like a real one."""
    sent = await send_all(test_message())
    return {"sent": sent}


def test_message() -> dict:
    """A sample mention built by `message_for`, so the test shows the real layout; tapping it opens Taskara."""
    msg = message_for({
        "id": "taskara-test", "type": "mention", "actor": {"displayName": "Taskara"},
        "issue": {"key": "TEST-1", "summary": "Push notifications are on for this device"},
        "excerpt": "This is how mentions and comments arrive: who did what, the ticket, then a short excerpt of the comment.",
    })
    return {**msg, "tag": "taskara-test", "data": {}}


async def _send(sub: dict, payload: bytes) -> bool:
    """Push to one device. False when the device is gone (it is then dropped)."""
    settings = get_settings()
    body = webpush.encrypt(payload, sub["keys"]["p256dh"], sub["keys"]["auth"])
    response = await _push_client().post(
        sub["endpoint"],
        content=body,
        headers={
            "Authorization": webpush.vapid_authorization(sub["endpoint"], settings.vapid_subject),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            "TTL": str(TTL_SECONDS),
            "Urgency": "high",
        },
    )
    if response.status_code in (404, 410):
        return False
    if response.status_code >= 400:
        logger.warning("Push to %s failed: %s %s", urlparse(sub["endpoint"]).hostname, response.status_code, response.text[:200])
    return True


async def send_all(message: dict) -> int:
    """Push `message` to every device; drops devices the push service says are gone."""
    subs = subscriptions()
    if not subs:
        return 0
    payload = json.dumps(message, separators=(",", ":")).encode()
    results = await asyncio.gather(*(_send(s, payload) for s in subs), return_exceptions=True)
    gone = {s["endpoint"] for s, ok in zip(subs, results) if ok is False}
    for s, r in zip(subs, results):
        if isinstance(r, Exception):
            logger.warning("Push to %s failed: %s", urlparse(s["endpoint"]).hostname, r)
    if gone:
        state_store.save(SUBSCRIPTIONS, [s for s in subscriptions() if s["endpoint"] not in gone])
    return sum(1 for r in results if r is True)


def _verb(event: dict) -> str:
    kind = event.get("type")
    changes = event.get("changes") or []
    if kind == "mention":
        return "mentioned you"
    if kind == "reply":
        return "replied to your comment"
    if kind == "comment":
        return "commented"
    if kind == "assigned":
        return "assigned it to you"
    if kind == "created":
        return "created it"
    if kind == "status":
        to = next((c.get("to") for c in changes if c.get("field") == "Status"), None)
        return f"moved it to {to}" if to else "changed the status"
    if kind == "attachment":
        return "added an attachment"
    fields = list(dict.fromkeys(c.get("field") for c in changes if c.get("field")))
    return f"updated {', '.join(fields[:3])}" if fields else "updated it"


def _short(text: str, limit: int) -> str:
    text = " ".join((text or "").split())
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def message_for(event: dict) -> dict:
    """Lock-screen text. Title: who did what ('Alice mentioned you'), short enough that a phone
    never cuts the action off. Body: what it's on ('KEY · summary' or the page) and an excerpt."""
    actor = (event.get("actor") or {}).get("displayName") or "Someone"
    excerpt = _short(event.get("excerpt") or "", BODY_CHARS)
    page = event.get("page")
    if page:
        verb = "edited a page you follow" if event.get("type") == "page" else _verb(event)
        return {
            "title": f"{actor} {verb}",
            "body": "\n".join(x for x in (_short(page.get("title", ""), SUBJECT_CHARS), excerpt) if x),
            "tag": event.get("id"),
            "data": {"id": event.get("id"), "pageId": page.get("id"), "commentId": event.get("commentId")},
        }
    issue = event.get("issue") or {}
    key = issue.get("key", "")
    subject = _short(f"{key} · {issue['summary']}" if issue.get("summary") else key, SUBJECT_CHARS)
    return {
        "title": f"{actor} {_verb(event)}",
        "body": "\n".join(x for x in (subject, excerpt) if x),
        "tag": event.get("id", key),
        "data": {"id": event.get("id"), "key": key, "commentId": event.get("commentId")},
    }


async def push_events(events: list[dict], read_state: dict) -> int:
    """Push new direct, unread activity (newest few; a burst becomes one summary)."""
    direct = [e for e in events if e.get("direct") and not (
        e.get("epochMs", 0) <= read_state["before"] or e.get("id") in read_state["ids"]
    )]
    if not direct or not has_subscriptions():
        return 0
    if len(direct) > 3:
        keys = list(dict.fromkeys((e.get("issue") or {}).get("key") or _short((e.get("page") or {}).get("title", ""), 30) for e in direct))
        return await send_all({
            "title": f"{len(direct)} new updates",
            "body": ", ".join(keys[:6]) + ("…" if len(keys) > 6 else ""),
            "tag": "taskara-summary",
            "data": {},
        })
    sent = 0
    for e in direct:
        sent += await send_all(message_for(e))
    return sent
