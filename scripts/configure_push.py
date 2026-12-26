"""Append a fresh Web Push application server keypair to a private .env."""

import sys
from base64 import urlsafe_b64encode
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import (
    Encoding,
    NoEncryption,
    PrivateFormat,
    PublicFormat,
)


def encoded(data):
    return urlsafe_b64encode(data).decode().rstrip("=")


if __name__ == "__main__":
    if (
        len(sys.argv) != 2
        or "@" not in sys.argv[1]
        or any(c.isspace() for c in sys.argv[1])
    ):
        raise SystemExit("Provide a contact email after the script name.")
    dest = Path(".env")
    if dest.exists() and any(
        line.startswith("VAPID_") for line in dest.read_text().splitlines()
    ):
        raise SystemExit("VAPID settings already exist. No changes made.")
    key = ec.generate_private_key(ec.SECP256R1())
    private = encoded(
        key.private_bytes(Encoding.DER, PrivateFormat.PKCS8, NoEncryption())
    )
    public = encoded(
        key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
    )
    with dest.open("a") as out:
        out.write(
            f"\nVAPID_SUBJECT=mailto:{sys.argv[1]}\nVAPID_PUBLIC_KEY={public}\nVAPID_PRIVATE_KEY={private}\n"
        )
    print("Added Web Push keys to .env. Keep the file private and restart the app.")
