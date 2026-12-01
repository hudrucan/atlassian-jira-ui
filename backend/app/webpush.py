"""Minimal Web Push sender: VAPID (RFC 8292) + aes128gcm payload encryption (RFC 8291).

Small enough to keep here instead of pulling in pywebpush (requests, aiohttp, http-ece, py-vapid);
it sends through the app's shared httpx client, so the same CA bundle applies.
"""

import base64
import json
import os
import struct
import time
from urllib.parse import urlparse

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from . import state_store

VAPID_STATE = "vapid"
RECORD_SIZE = 4096


def b64url(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def b64url_decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _public_bytes(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def vapid_key() -> ec.EllipticCurvePrivateKey:
    """This install's VAPID key pair, created on first use and kept in backend/.state (0600)."""
    saved = state_store.load(VAPID_STATE, None)
    if isinstance(saved, dict) and saved.get("private"):
        value = int.from_bytes(b64url_decode(saved["private"]), "big")
        return ec.derive_private_key(value, ec.SECP256R1())
    key = ec.generate_private_key(ec.SECP256R1())
    secret = key.private_numbers().private_value.to_bytes(32, "big")
    state_store.save(VAPID_STATE, {"private": b64url(secret)})
    return key


def vapid_public_key() -> str:
    """Application server key for PushManager.subscribe (base64url, uncompressed point)."""
    return b64url(_public_bytes(vapid_key().public_key()))


def vapid_authorization(endpoint: str, subject: str, now: float | None = None) -> str:
    """`Authorization: vapid t=<jwt>, k=<public key>` for a push service endpoint."""
    url = urlparse(endpoint)
    header = b64url(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    claims = {"aud": f"{url.scheme}://{url.netloc}", "exp": int((now or time.time()) + 12 * 3600), "sub": subject}
    body = b64url(json.dumps(claims, separators=(",", ":")).encode())
    key = vapid_key()
    der = key.sign(f"{header}.{body}".encode(), ec.ECDSA(hashes.SHA256()))
    r, s = decode_dss_signature(der)
    signature = b64url(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={header}.{body}.{signature}, k={b64url(_public_bytes(key.public_key()))}"


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def encrypt(payload: bytes, p256dh: str, auth: str) -> bytes:
    """RFC 8291 aes128gcm body for one subscription (single record)."""
    ua_public = b64url_decode(p256dh)
    auth_secret = b64url_decode(auth)
    if len(payload) > RECORD_SIZE - 17 - 86:
        raise ValueError("Push payload too large")

    sender = ec.generate_private_key(ec.SECP256R1())
    sender_public = _public_bytes(sender.public_key())
    receiver = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public)
    shared = sender.exchange(ec.ECDH(), receiver)

    ikm = _hkdf(auth_secret, shared, b"WebPush: info\x00" + ua_public + sender_public, 32)
    salt = os.urandom(16)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    ciphertext = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)  # \x02: last (only) record

    header = salt + struct.pack("!IB", RECORD_SIZE, len(sender_public)) + sender_public
    return header + ciphertext
