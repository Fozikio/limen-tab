# Draws the Limen Tab logo and writes every size the extension and the stores need.
#
#   python scripts/make-icons.py            the chosen mark -> public/icons and store/
#   python scripts/make-icons.py --sheet F  all the directions side by side -> file F (for choosing)
#
# What the mark has to do, and each direction is judged against:
#   1. Say one thing. Limen is Latin for threshold: the doorway you cross to go somewhere.
#   2. Be told apart at 16 pixels, in a row of other extensions' icons, by its outline alone.
#   3. Still work in one flat colour (a toolbar glyph, a favicon, print).
#   4. Belong with Fozikio: its own logo is rounded squares, drawn as outlines and solids, on dark.
#   5. Not be mistaken for Atlas (four coloured tiles).
#
# Needs Pillow. The PNGs are committed, so this only runs when the design changes.
import sys
from PIL import Image, ImageChops, ImageDraw

BIG = 1024  # drawn large, then shrunk, so edges come out smooth
PLATE = (27, 29, 36)       # Fozikio surface-1
INK = (238, 240, 251)      # Fozikio text-primary
VIOLET = (124, 131, 246)   # Fozikio accent, oklch(0.65 0.18 275)
WARM = (255, 214, 140)     # light through a door


def blank():
    return Image.new('L', (BIG, BIG), 0)


def plate_mask():
    m = blank()
    ImageDraw.Draw(m).rounded_rectangle((0, 0, BIG - 1, BIG - 1), radius=BIG * 0.225, fill=255)
    return m


# Each direction returns its shapes as masks: `main` (the form) and `mark` (the accent).

def doorway():
    """A lit doorway standing on its threshold. Outline: an arch on a bar."""
    main, mark = blank(), blank()
    d = ImageDraw.Draw(mark)
    d.rounded_rectangle((342, 214, 682, 900), radius=170, fill=255)   # the arch (its foot is hidden by the sill)
    d.rectangle((0, 700, BIG, BIG), fill=0)
    d.rectangle((342, 560, 682, 700), fill=255)
    ImageDraw.Draw(main).rounded_rectangle((212, 728, 812, 812), radius=42, fill=255)  # the threshold
    return main, mark


def crossing():
    """A room with a way out, and something passing through it. Outline: an open square and a dot."""
    main, mark = blank(), blank()
    d = ImageDraw.Draw(main)
    d.rounded_rectangle((196, 196, 828, 828), radius=176, fill=255)
    d.rounded_rectangle((300, 300, 724, 724), radius=84, fill=0)
    d.rectangle((412, 700, 612, 860), fill=0)                          # the doorway cut in the bottom wall
    ImageDraw.Draw(mark).rounded_rectangle((432, 596, 592, 756), radius=50, fill=255)  # crossing the threshold
    return main, mark


def corners(box, tl, tr, br, bl):
    """A rectangle whose four corners each take their own radius (0 leaves one square)."""
    x0, y0, x1, y1 = box
    m = blank()
    d = ImageDraw.Draw(m)
    d.rectangle(box, fill=255)
    for r, cx, cy, sx, sy in ((tl, x0, y0, 1, 1), (tr, x1, y0, -1, 1), (br, x1, y1, -1, -1), (bl, x0, y1, 1, -1)):
        if not r:
            continue
        d.rectangle(sorted((cx, cx + sx * r)) [0:1] + sorted((cy, cy + sy * r))[0:1] + sorted((cx, cx + sx * r))[1:2] + sorted((cy, cy + sy * r))[1:2], fill=0)
        ox, oy = cx + sx * r, cy + sy * r
        d.ellipse((ox - r, oy - r, ox + r, oy + r), fill=255)
        # the circle pokes past the box on its two far sides; trim back to the box
    clip = blank()
    ImageDraw.Draw(clip).rectangle(box, fill=255)
    return ImageChops.multiply(m, clip)


def corner_first():
    """The first drawing of the L and tab, kept for the sheet: thin pill strokes, a heavy square, uneven gaps."""
    main, mark = blank(), blank()
    d = ImageDraw.Draw(main)
    d.rounded_rectangle((232, 196, 372, 828), radius=70, fill=255)
    d.rounded_rectangle((232, 688, 792, 828), radius=70, fill=255)
    ImageDraw.Draw(mark).rounded_rectangle((456, 268, 792, 604), radius=100, fill=255)
    return main, mark


def corner_arms():
    """
    A variant kept for the sheet: the L comes first. Its arms run on past a smaller tab, so it reads as an L at 16 pixels. The
    stroke is heavy enough to stand beside the tab, the arm ends and the tab share one curve, and
    the L's elbow runs parallel to the tab's corner across the same gap that separates them.
    """
    x0, y0, x1, y1 = 212, 212, 812, 812
    stroke, gap, overshoot = 156, 64, 76
    end, heel, tab = 62, 108, 78
    stem = corners((x0, y0, x0 + stroke, y1), end, end, 0, heel)
    sill = corners((x0, y1 - stroke, x1, y1), 0, end, end, heel)
    # the elbow: a fillet whose curve is the tab's corner pushed out by the gap
    r = tab + gap
    ex, ey = x0 + stroke, y1 - stroke
    elbow = blank()
    d = ImageDraw.Draw(elbow)
    d.rectangle((ex, ey - r, ex + r, ey), fill=255)
    d.ellipse((ex, ey - 2 * r, ex + 2 * r, ey), fill=0)
    main = ImageChops.lighter(ImageChops.lighter(stem, sill), elbow)
    mark = blank()
    ImageDraw.Draw(mark).rounded_rectangle((x0 + stroke + gap, y0 + overshoot, x1 - overshoot, y1 - stroke - gap), radius=tab, fill=255)
    return main, mark


def corner():
    """
    A page with a tab on it, which is also the letter L and a door frame's corner.

    Built as one rounded square, 600 across and centred, split by an L-shaped channel. The light
    piece is the page (and the L); the violet piece is the tab sitting on its corner. Because the
    two share one outline, every outside corner has the same curve, every inside corner a tighter
    one, and the L's elbow runs parallel to the tab's corner across an even gap.

    Picked 2026-11-28: "the purple part almost looks like a tab on a white page".
    """
    x0, y0, x1, y1 = 212, 212, 812, 812
    # Refinement C of docs/logo-refinements.png (2026-11-28): a thicker page and a smaller tab.
    stroke, gap, outer, inner = 200, 54, 112, 56
    stem = corners((x0, y0, x0 + stroke, y1), outer, inner, 0, outer)
    sill = corners((x0, y1 - stroke, x1, y1), 0, inner, outer, outer)
    # the elbow: a fillet whose curve is the tab's corner pushed out by the gap
    r = inner + gap
    ex, ey = x0 + stroke, y1 - stroke
    elbow = blank()
    d = ImageDraw.Draw(elbow)
    d.rectangle((ex, ey - r, ex + r, ey), fill=255)
    d.ellipse((ex, ey - 2 * r, ex + 2 * r, ey), fill=0)
    main = ImageChops.lighter(ImageChops.lighter(stem, sill), elbow)
    mark = corners((x0 + stroke + gap, y0, x1, y1 - stroke - gap), inner, outer, inner, inner)
    return main, mark


DESIGNS = {'doorway': (doorway, INK, WARM), 'crossing': (crossing, INK, VIOLET), 'corner (first)': (corner_first, INK, VIOLET), 'corner (arms past)': (corner_arms, INK, VIOLET), 'corner': (corner, INK, VIOLET)}
CHOSEN = 'corner'


def colour(name):
    """The mark on its dark plate."""
    draw, main_colour, mark_colour = DESIGNS[name]
    main, mark = draw()
    img = Image.new('RGBA', (BIG, BIG), (0, 0, 0, 0))
    img.paste(Image.new('RGBA', (BIG, BIG), PLATE + (255,)), (0, 0), plate_mask())
    img.paste(Image.new('RGBA', (BIG, BIG), main_colour + (255,)), (0, 0), main)
    img.paste(Image.new('RGBA', (BIG, BIG), mark_colour + (255,)), (0, 0), mark)
    return img


def flat(name, ink):
    """The mark alone in one colour, no plate: the test of whether the outline carries it."""
    main, mark = DESIGNS[name][0]()
    img = Image.new('RGBA', (BIG, BIG), (0, 0, 0, 0))
    img.paste(Image.new('RGBA', (BIG, BIG), ink + (255,)), (0, 0), ImageChops.lighter(main, mark))
    return img


def at(img, size):
    return img.resize((size, size), Image.LANCZOS)


if '--sheet' in sys.argv:
    out = sys.argv[sys.argv.index('--sheet') + 1]
    w = 330
    n = len(DESIGNS)
    both = Image.new('RGB', (n * w, 520))
    for row, (bg, ink) in enumerate((((236, 237, 240), (30, 32, 40)), ((20, 22, 28), (238, 240, 251)))):
        band = Image.new('RGB', (n * w, 260), bg)
        for i, name in enumerate(DESIGNS):
            x = i * w + 24
            c, f = colour(name), flat(name, ink)
            band.paste(at(c, 128), (x, 22), at(c, 128))
            for size, y in ((48, 22), (32, 82), (16, 126)):
                band.paste(at(c, size), (x + 146, y), at(c, size))
            band.paste(at(f, 64), (x + 214, 22), at(f, 64))
            band.paste(at(f, 16), (x + 238, 104), at(f, 16))
            ImageDraw.Draw(band).text((x, 172), name, fill=(120, 124, 135))
            ImageDraw.Draw(band).text((x + 214, 172), 'one colour', fill=(120, 124, 135))
        both.paste(band, (0, row * 260))
    both.save(out)
    print('sheet ->', out)
else:
    img = colour(CHOSEN)
    for size in (16, 32, 48, 128):
        at(img, size).save(f'public/icons/icon{size}.png')
    at(img, 300).save('store/logo-300.png')
    print('wrote', CHOSEN)
