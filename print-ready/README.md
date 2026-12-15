# Print-ready masters

Transparent PNG masters for direct-to-garment and direct-to-film print on demand. Upload the PNG for each design as the print file. The transparent pixels are the garment. Counters in the letters, the gaps in the lion’s mane, and the cracks in the warning type are open on purpose.

Every file is sRGB, 300 pixels per inch, and 8-bit RGBA. Alpha is only fully clear or fully solid, which is what DTG and DTF printers expect. Partial transparency prints as a foggy mist, so these files do not use it.

The long edge of every master is at least 8192 px (8K). A shop that prints smaller than the size below scales the file down.

| File | Pixels | Size at 300 ppi | Ink |
| --- | --- | --- | --- |
| `01-trust-no-one.png` | 8192 × 8192 | 27.31 × 27.31 in | Black and purple |
| `02-ass-persistence.png` | 6656 × 9912 | 22.19 × 33.04 in | Black and purple |
| `03-bitch-discernment.png` | 6644 × 9900 | 22.15 × 33.00 in | Purple and white |
| `04-lion-authority.png` | 6644 × 9900 | 22.15 × 33.00 in | Gold and purple |
| `05-return-to-self.png` | 6644 × 9900 | 22.15 × 33.00 in | White |
| `06-fuck-fake-lab.png` | 7008 × 9344 | 23.36 × 31.15 in | White and red |
| `07-this-is-a-warning.png` | 6272 × 9344 | 20.91 × 31.15 in | Gold and orange |

White, gold, and other light ink disappears on a light shirt. Those three designs (return to self, fuck fake, and the lion’s gold) are built for dark garments. Black and purple ink reads on light and dark garments.

`07-this-is-a-warning` started at 784 × 1168. It was AI-upscaled 4×, then scaled to the size above, because a plain resize of that source would stay soft at print size. The other posters were clean graphics and were scaled 4× with Lanczos, then the field color was removed.

Rebuild with:

```bash
python3 scripts/prepare_print_masters.py
```

Sources live in `print-ready/sources/`. The warning rebuild uses `07-this-is-a-warning-ai-x4.png`, the 4× AI intermediate.
