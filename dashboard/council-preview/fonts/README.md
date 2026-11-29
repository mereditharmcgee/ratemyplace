# Inter 4.1

The district pages carry the Inter typeface themselves (the owner's words of 2026-11-28, T13z). It is
served from ratemyplace.org alongside the pages, with no request to Google or anywhere else.

- Version: Inter 4.1, the project's official release,
  https://github.com/rsms/inter/releases/tag/v4.1
- Fetched: 2026-11-28, by the coordinator. The files were taken from the release zip
  `Inter-4.1.zip` (SHA-256 9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e) and
  are unchanged.
- Licence: SIL Open Font License 1.1 (`LICENSE.txt`, the release's own copy).

| File | Bytes | SHA-256 |
|---|---|---|
| InterVariable.woff2 | 352,240 | 693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3 |
| InterVariable-Italic.woff2 | 387,976 | e564f652916db6c139570fefb9524a77c4d48f30c92928de9db19b6b5c7a262a |
| LICENSE.txt | 4,380 | 262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a |

`build_districts.py` checks each file against these hashes (`FONT_FILES`) and copies all three
into `dist/districts/fonts/`. Every district page, the picker and the how-to file load the two
font files from there by a relative address, through two `@font-face` rules: upright and italic,
variable weights 100 to 900. Inter is followed in the font list by the system fonts, so the text
still shows if the files fail to load. The title face, Instrument Serif, is not carried.
