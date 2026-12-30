"""Turn original photos into clean, iPad-sized JPEGs. Run by make-pack.mjs, not by hand.

Reads {"files": [paths]} as JSON on standard input and writes one JSON line per file: the picture as
base64, its size, and the dates and camera names found in the original (used only to check that none of
them reaches the published files). Writes nothing to disk.
"""

import base64
import io
import json
import sys

try:
    from PIL import Image, ImageCms, ImageOps
except ImportError:
    sys.exit("NO_PILLOW")

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
    pillow_heif.options.DECODE_THREADS = 4
    HEIF = True
except ImportError:
    HEIF = False

LONG_SIDE = 2000
AIM_BYTES = 450_000
MOST_BYTES = 700_000
BACKGROUND = (255, 253, 247)
Image.MAX_IMAGE_PIXELS = 250_000_000


def heic(path):
    with open(path, "rb") as handle:
        head = handle.read(32)
    return head[4:8] == b"ftyp" and any(b in head[8:] for b in (b"heic", b"heix", b"heif", b"mif1", b"hevc"))


def details(image):
    """Words from the original's metadata that must not turn up in the output."""
    found = []
    try:
        exif = image.getexif()
        inner = exif.get_ifd(0x8769)
        for value in [exif.get(306), exif.get(271), exif.get(272), exif.get(315), exif.get(270), inner.get(36867), inner.get(36868), inner.get(42036)]:
            if isinstance(value, str) and value.strip("\0 "):
                found.append(value.strip("\0 "))
    except Exception:
        pass
    return found


def to_srgb(image):
    """Colours as the camera meant them, so the colour profile can be left out."""
    profile = image.info.get("icc_profile")
    if not profile or image.mode not in ("RGB", "CMYK", "L"):
        return image
    try:
        return ImageCms.profileToProfile(image, ImageCms.ImageCmsProfile(io.BytesIO(profile)), ImageCms.createProfile("sRGB"), outputMode="RGB")
    except Exception:
        return image


def flatten(image):
    if image.mode.startswith("I"):
        image = image.point(lambda v: v / 256).convert("L")
    if image.mode in ("RGBA", "LA", "PA") or (image.mode == "P" and "transparency" in image.info):
        rgba = image.convert("RGBA")
        colour = rgba.convert("RGB")
        colour.info["icc_profile"] = image.info.get("icc_profile")
        back = Image.new("RGB", rgba.size, BACKGROUND)
        back.paste(to_srgb(colour), mask=rgba.getchannel("A"))
        return back
    if image.mode == "P":
        image = image.convert("RGB")
    return to_srgb(image).convert("RGB")


def encode(image):
    for quality in (86, 82, 78, 74, 68):
        out = io.BytesIO()
        image.save(out, "JPEG", quality=quality, optimize=True, progressive=True, subsampling=2)
        if out.tell() <= AIM_BYTES:
            break
    return out.getvalue()


def prepare(path):
    if heic(path) and not HEIF:
        return {"ok": False, "reason": "heic"}
    with Image.open(path) as original:
        if original.format not in ("JPEG", "MPO", "PNG", "HEIF"):
            return {"ok": False, "reason": "type"}
        words = details(original)
        original.load()
        upright = ImageOps.exif_transpose(original)
        picture = flatten(upright)
    picture.thumbnail((LONG_SIDE, LONG_SIDE), Image.LANCZOS)
    # A new, empty image: nothing of the original comes with it but the pixels.
    clean = Image.new("RGB", picture.size)
    clean.paste(picture)
    data = encode(clean)
    while len(data) > MOST_BYTES and max(clean.size) > 1200:
        clean = clean.resize((round(clean.width * 0.85), round(clean.height * 0.85)), Image.LANCZOS)
        data = encode(clean)
    return {"ok": True, "width": clean.width, "height": clean.height, "words": words, "jpeg": base64.b64encode(data).decode("ascii")}


def main():
    jobs = json.loads(sys.stdin.buffer.read().decode("utf-8"))
    for path in jobs["files"]:
        try:
            result = prepare(path)
        except Exception as error:  # one bad file must not stop the rest
            result = {"ok": False, "reason": "damaged", "detail": type(error).__name__}
        print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
