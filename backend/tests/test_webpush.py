"""Web Push encryption and VAPID signing (checked by decrypting/verifying like a browser would)."""

import base64
import json
import struct

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app import webpush


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _hkdf(salt, ikm, info, length):
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


def test_payload_decrypts_on_the_receiving_side():
    """Given a browser's subscription keys, then the body decrypts to the payload (RFC 8291)."""
    ua = ec.generate_private_key(ec.SECP256R1())
    ua_public = ua.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    auth = b"0123456789abcdef"

    body = webpush.encrypt(b'{"title":"PROJ-1"}', _b64(ua_public), _b64(auth))

    salt, (rs, idlen) = body[:16], struct.unpack("!IB", body[16:21])
    sender_public = body[21:21 + idlen]
    assert rs == 4096 and idlen == 65
    shared = ua.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), sender_public))
    ikm = _hkdf(auth, shared, b"WebPush: info\x00" + ua_public + sender_public, 32)
    cek = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    plain = AESGCM(cek).decrypt(nonce, body[21 + idlen:], None)
    assert plain == b'{"title":"PROJ-1"}\x02'


def test_vapid_header_is_a_valid_es256_jwt_for_the_push_origin():
    """Given an endpoint, then the JWT names its origin, expires within a day, and verifies with k."""
    auth = webpush.vapid_authorization("https://fcm.googleapis.com/fcm/send/abc", "mailto:taskara@example.com", now=1_000)
    token, key = auth.removeprefix("vapid t=").split(", k=")
    header, claims, sig = token.split(".")
    pad = lambda s: s + "=" * (-len(s) % 4)  # noqa: E731
    payload = json.loads(base64.urlsafe_b64decode(pad(claims)))
    assert payload == {"aud": "https://fcm.googleapis.com", "exp": 1_000 + 12 * 3600, "sub": "mailto:taskara@example.com"}

    raw = base64.urlsafe_b64decode(pad(sig))
    der = encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big"))
    public = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), base64.urlsafe_b64decode(pad(key)))
    public.verify(der, f"{header}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))  # raises if invalid
    assert key == webpush.vapid_public_key()


def test_vapid_key_is_created_once_and_reused():
    """Given the key was created, then later calls return the same public key."""
    assert webpush.vapid_public_key() == webpush.vapid_public_key()
