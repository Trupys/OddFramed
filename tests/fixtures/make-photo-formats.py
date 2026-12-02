"""Builds the test photos for the upload tests of non-JPEG formats.

Run from the project folder:  python3 tests/fixtures/make-photo-formats.py
Needs Pillow, and macOS `sips` for the HEIC and TIFF files.

Every file carries GPS coordinates of a different Lithuanian place, so a test
can tell which reader found the location:

  webp-gps.webp   EXIF inside WebP (exifr can't read WebP)        Vilnius
  png-gps.png     EXIF "eXIf" chunk in PNG                          Kaunas
  xmp-gps.jpg     location only in XMP text, no EXIF               Klaipėda
  iphone.heic     HEIC like an iPhone photo (made by sips)          Paris (from exif-paris.jpg)
  scan.tiff       plain TIFF (Chrome can't show TIFF)               no location
  canon-r6.dng    DNG-style RAW: TIFF tags + JPEG preview, the
                  camera held sideways (Orientation 6)             Nida
  canon-r5.cr3    Canon CR3-style RAW: CMT1/CMT2/CMT4 boxes +
                  JPEG preview                                      Trakai
  broken.nef      not a photo at all
"""

import io
import os
import random
import struct
import subprocess

from PIL import Image

HERE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "images")
SOURCE = os.path.join(HERE, "land-landscape.jpg")


def dms(value):
    value = abs(value)
    d = int(value)
    m = int((value - d) * 60)
    s = round(((value - d) * 60 - m) * 60, 2)
    return d, m, s


def pil_exif(lat, lng, make, model):
    exif = Image.Exif()
    exif[0x010F] = make
    exif[0x0110] = model
    gps = exif.get_ifd(0x8825)
    gps[1] = "N" if lat >= 0 else "S"
    gps[2] = dms(lat)
    gps[3] = "E" if lng >= 0 else "W"
    gps[4] = dms(lng)
    ifd = exif.get_ifd(0x8769)
    ifd[0x9003] = "2025:07:14 18:30:05"
    return exif.tobytes()


def preview(size, quality=80):
    img = Image.open(SOURCE).convert("RGB").resize(size)
    out = io.BytesIO()
    img.save(out, "JPEG", quality=quality)
    return out.getvalue()


# --- TIFF writer (enough for IFD0 + EXIF + GPS) -------------------------------

ASCII, SHORT, LONG, RATIONAL = 2, 3, 4, 5


def encode_value(kind, value):
    if kind == ASCII:
        data = value.encode() + b"\0"
        return data, len(data)
    if kind == SHORT:
        values = value if isinstance(value, list) else [value]
        return b"".join(struct.pack("<H", v) for v in values), len(values)
    if kind == LONG:
        values = value if isinstance(value, list) else [value]
        return b"".join(struct.pack("<I", v) for v in values), len(values)
    if kind == RATIONAL:
        values = value if isinstance(value, list) else [value]
        return b"".join(struct.pack("<II", n, d) for n, d in values), len(values)
    raise ValueError(kind)


def tiff(ifds, payload=b""):
    """ifds: list of entry lists [(tag, type, value)], IFD0 first. A value of
    ("ifd", n) points at IFD n; ("payload",) points at the payload."""
    sizes = [2 + 12 * len(entries) + 4 for entries in ifds]
    starts = [8]
    for size in sizes[:-1]:
        starts.append(starts[-1] + size)
    data_start = starts[-1] + sizes[-1]

    # Out-of-line values first, so the payload offset is known.
    encoded = []
    data_len = 0
    for entries in ifds:
        row = []
        for tag, kind, value in sorted(entries, key=lambda e: e[0]):
            raw, count = encode_value(kind, 0 if isinstance(value, tuple) else value)
            row.append((tag, kind, value, raw, count))
            if len(raw) > 4:
                data_len += len(raw) + (len(raw) % 2)
        encoded.append(row)
    payload_at = data_start + data_len

    out = bytearray(b"II*\0" + struct.pack("<I", 8))
    data = bytearray()
    for row in encoded:
        out += struct.pack("<H", len(row))
        for tag, kind, value, raw, count in row:
            if isinstance(value, tuple):
                target = starts[value[1]] if value[0] == "ifd" else payload_at
                raw, count = struct.pack("<I", target), 1
            if len(raw) <= 4:
                out += struct.pack("<HHI", tag, kind, count) + raw.ljust(4, b"\0")
            else:
                out += struct.pack("<HHII", tag, kind, count, data_start + len(data))
                data += raw + (b"\0" if len(raw) % 2 else b"")
        out += struct.pack("<I", 0)
    out += data
    assert len(out) == payload_at
    return bytes(out) + payload


def camera_ifds(lat, lng, make, model, orientation, extra_ifd0=()):
    ifd0 = [
        (0x010F, ASCII, make),
        (0x0110, ASCII, model),
        (0x0112, SHORT, orientation),
        (0x8769, LONG, ("ifd", 1)),
        (0x8825, LONG, ("ifd", 2)),
        *extra_ifd0,
    ]
    exif = [
        (0x829A, RATIONAL, [(1, 250)]),
        (0x829D, RATIONAL, [(28, 10)]),
        (0x8827, SHORT, 400),
        (0x9003, ASCII, "2025:08:15 19:42:10"),
        (0xA434, ASCII, "RF 24-70mm F2.8 L IS USM"),
    ]
    d, m, s = dms(lat)
    e, n, t = dms(lng)
    gps = [
        (1, ASCII, "N"),
        (2, RATIONAL, [(d, 1), (m, 1), (int(s * 100), 100)]),
        (3, ASCII, "E"),
        (4, RATIONAL, [(e, 1), (n, 1), (int(t * 100), 100)]),
    ]
    return [ifd0, exif, gps]


def box(kind, payload):
    return struct.pack(">I", 8 + len(payload)) + kind + payload


def main():
    random.seed(7)

    # WebP and PNG with EXIF GPS
    img = Image.open(SOURCE).convert("RGB").resize((900, 600))
    img.save(os.path.join(HERE, "webp-gps.webp"), "WEBP", quality=70, exif=pil_exif(54.6872, 25.2797, "FUJIFILM", "X-T5"))
    img.save(os.path.join(HERE, "png-gps.png"), "PNG", exif=pil_exif(54.8985, 23.9036, "Apple", "iPhone 15 Pro"))

    # JPEG whose location exists only as XMP text
    jpeg = preview((900, 600), 70)
    xmp = (
        '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>'
        '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        '<rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" xmlns:tiff="http://ns.adobe.com/tiff/1.0/"'
        ' exif:GPSLatitude="55,42.4200N" exif:GPSLongitude="21,8.1000E"'
        ' exif:DateTimeOriginal="2024-06-21T21:15:00" tiff:Make="SONY" tiff:Model="ILCE-7M4"/>'
        '</rdf:RDF></x:xmpmeta><?xpacket end="w"?>'
    ).encode()
    app1 = b"http://ns.adobe.com/xap/1.0/\0" + xmp
    segment = b"\xff\xe1" + struct.pack(">H", len(app1) + 2) + app1
    with open(os.path.join(HERE, "xmp-gps.jpg"), "wb") as f:
        f.write(jpeg[:2] + segment + jpeg[2:])

    # HEIC and TIFF made by macOS itself
    subprocess.run(["sips", "-s", "format", "heic", os.path.join(HERE, "exif-paris.jpg"), "--out", os.path.join(HERE, "iphone.heic")], check=True, capture_output=True)
    subprocess.run(["sips", "-s", "format", "tiff", os.path.join(HERE, "arch-landscape.jpg"), "--out", os.path.join(HERE, "scan.tiff")], check=True, capture_output=True)

    # DNG-style RAW: landscape preview + Orientation 6 (camera held sideways),
    # plus fake sensor data that happens to contain JPEG-like bytes.
    jpeg = preview((1800, 1200), 60)
    sensor = bytes(random.getrandbits(8) for _ in range(40_000)) + b"\xff\xd8\xff\xe0garbage" + bytes(2000)
    ifds = camera_ifds(55.3036, 21.0058, "Canon", "Canon EOS R6", 6, [
        (0x0103, SHORT, 6),
        (0x0111, LONG, ("payload",)),
        (0x0117, LONG, len(jpeg)),
    ])
    with open(os.path.join(HERE, "canon-r6.dng"), "wb") as f:
        f.write(tiff(ifds, jpeg + sensor))

    # Canon CR3-style RAW (ISO media boxes, metadata in CMT blocks)
    cmt1 = tiff([[(0x010F, ASCII, "Canon"), (0x0110, ASCII, "Canon EOS R5"), (0x0112, SHORT, 1)]])
    ifd0, exif, gps = camera_ifds(54.6378, 24.9343, "Canon", "Canon EOS R5", 1)
    cmt2 = tiff([exif])
    cmt4 = tiff([gps])
    canon = bytes.fromhex("85c0b687820f11e08111f4ce462b6a48")
    uuid = box(b"uuid", canon + box(b"CMT1", cmt1) + box(b"CMT2", cmt2) + box(b"CMT4", cmt4))
    jpeg = preview((1800, 1200), 60)
    cr3 = box(b"ftyp", b"crx " + struct.pack(">I", 1) + b"crx isom") + box(b"moov", uuid) + box(b"mdat", jpeg + bytes(1000))
    with open(os.path.join(HERE, "canon-r5.cr3"), "wb") as f:
        f.write(cr3)

    with open(os.path.join(HERE, "broken.nef"), "wb") as f:
        f.write(bytes(random.getrandbits(8) for _ in range(5000)))

    print("written:", ", ".join(sorted(n for n in os.listdir(HERE) if n.split(".")[0] in {"webp-gps", "png-gps", "xmp-gps", "iphone", "scan", "canon-r6", "canon-r5", "broken"})))


if __name__ == "__main__":
    main()
