"""Notification read state, shared by every device."""

import time

import pytest


@pytest.mark.asyncio
async def test_first_use_treats_only_the_last_day_as_unread(client):
    """Given no saved state, then everything older than a day counts as read."""
    state = (await client.get("/api/notifications/read")).json()
    assert state["ids"] == []
    assert abs(state["before"] - (time.time() * 1000 - 86_400_000)) < 5_000


@pytest.mark.asyncio
async def test_marking_read_adds_and_persists(client):
    """Given two devices mark different events read, then both stay read."""
    await client.post("/api/notifications/read", json={"ids": ["c:1:10"]})
    await client.post("/api/notifications/read", json={"ids": ["h:2:20", "c:1:10"]})
    state = (await client.get("/api/notifications/read")).json()
    assert state["ids"] == ["h:2:20", "c:1:10"]


@pytest.mark.asyncio
async def test_mark_all_read_only_moves_forward(client):
    """Given 'mark all read' at T, then an older 'mark all read' from another device doesn't undo it."""
    now = int(time.time() * 1000)
    await client.post("/api/notifications/read-all", json={"before": now})
    state = (await client.post("/api/notifications/read-all", json={"before": now - 3_600_000})).json()
    assert state["before"] == now


@pytest.mark.asyncio
async def test_mark_all_read_cannot_jump_into_the_future(client):
    """Given a 'before' far in the future (bad clock), then it is capped near now."""
    far = int(time.time() * 1000) + 10 * 86_400_000
    state = (await client.post("/api/notifications/read-all", json={"before": far})).json()
    assert state["before"] <= int(time.time() * 1000) + 61_000


@pytest.mark.asyncio
async def test_too_many_ids_are_rejected(client):
    """Given more ids than the cap in one call, then 422."""
    resp = await client.post("/api/notifications/read", json={"ids": [f"c:{i}" for i in range(501)]})
    assert resp.status_code == 422
