"""Draws pictures for the tests, full of the things that must not get through: GPS, camera names, dates,
comments, awkward file names, a sideways portrait and transparency. Nothing is taken from anywhere else.

    python make-images.py <folder> [--extra] [--count N]
"""

import io
import sys
from pathlib import Path

from PIL import Image, ImageCms, ImageDraw, PngImagePlugin

try:
    import pillow_heif

    pillow_heif.register_heif_opener()
    HEIF = True
except ImportError:
    HEIF = False

RED = (200, 30, 30)


def picture(size, colour, label):
    image = Image.new("RGB", size, colour)
    draw = ImageDraw.Draw(image)
    w, h = size
    for i in range(0, w, max(1, w // 24)):
        draw.line([(i, h), (i + h // 3, h // 2)], fill=(255, 253, 247), width=max(2, w // 200))
    draw.ellipse([w // 3, h // 4, 2 * w // 3, 3 * h // 4], fill=(245, 222, 179))
    draw.text((w // 2 - 40, h - 60), label, fill=(20, 20, 20))
    return image


def camera_exif(orientation=1):
    exif = Image.Exif()
    exif[271] = "Secretcam Industries"
    exif[272] = "Secretcam Model Nine"
    exif[274] = orientation
    exif[306] = "2019:07:04 10:11:12"
    exif[315] = "Private Photographer"
    inner = exif.get_ifd(0x8769)
    inner[36867] = "2019:07:04 10:11:12"
    gps = exif.get_ifd(0x8825)
    gps[1] = "N"
    gps[2] = (51.0, 28.0, 40.0)
    gps[3] = "W"
    gps[4] = (0.0, 0.0, 5.0)
    return exif


def main():
    folder = Path(sys.argv[1])
    folder.mkdir(parents=True, exist_ok=True)
    if "--count" in sys.argv:
        for i in range(int(sys.argv[sys.argv.index("--count") + 1])):
            picture((1600, 1200), (40 + i * 37 % 200, 90, 150), f"picture {i}").save(folder / f"set-{i:03d}.jpg", quality=90)
        return
    if "--extra" in sys.argv:
        picture((1800, 1200), (30, 90, 200), "later").save(folder / "zz later addition.jpg", exif=camera_exif(), quality=92)
        picture((1200, 1600), (120, 60, 160), "later too").save(folder / "another later one.png")
        return

    icc = ImageCms.ImageCmsProfile(ImageCms.createProfile("sRGB")).tobytes()
    big = picture((3200, 2400), (46, 125, 90), "beach")
    xmp = b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><secret>12 Hidden Street</secret></x:xmpmeta>'
    big.save(folder / "01 Kite & Gull's 8th (Brighton Pier).JPG", "JPEG", exif=camera_exif(), icc_profile=icc, comment=b"at 12 Hidden Street", xmp=xmp, quality=95)

    # Stored on its side: orientation 6 means "turn a quarter clockwise to view". A red square at the
    # stored top left must end up at the top right of the upright portrait.
    side = picture((2400, 1600), (60, 90, 170), "portrait")
    ImageDraw.Draw(side).rectangle([0, 0, 400, 400], fill=RED)
    side.save(folder / "02 crème-brûlée ü.jpeg", "JPEG", exif=camera_exif(orientation=6), quality=92)

    holiday = picture((900, 700), (210, 140, 40), "holiday").convert("RGBA")
    ImageDraw.Draw(holiday).rectangle([0, 0, 200, 200], fill=(0, 0, 0, 0))
    info = PngImagePlugin.PngInfo()
    info.add_text("Comment", "Secret comment about the holiday")
    holiday.save(folder / "03 holiday   snap.png", pnginfo=info, exif=camera_exif().tobytes())

    if HEIF:
        out = io.BytesIO()
        picture((1600, 1200), (150, 50, 80), "heic").save(out, "HEIF", exif=camera_exif().tobytes(), quality=80)
        (folder / "04 from the phone.heic").write_bytes(out.getvalue())

    (folder / "broken photo.jpg").write_bytes(b"\xff\xd8\xff\xe0 this is not a picture")
    (folder / "clip of the dog.mov").write_bytes(b"not a video either")
    (folder / "captions.txt").write_text(
        "# file | caption | subject\n"
        "01 Kite & Gull's 8th (Brighton Pier).JPG | Kites over the pier at Brighton — what a day! | middle\n"
        "02 crème-brûlée ü.jpeg | Crème brûlée à la plage, été | top right\n"
        "03 holiday   snap | Holidaying in Zürich | 10 20 50 60\n"
        "not there.jpg | Nobody\n",
        encoding="utf-8-sig",
    )


if __name__ == "__main__":
    main()
