# Inter 4.1 and Instrument Serif

The district pages carry two typefaces themselves: Inter for the text (the owner's words of
2026-11-28, T13z) and Instrument Serif for the title (her words of 2026-11-29, T13aa). Both are
served from ratemyplace.org alongside the pages, with no request to Google or anywhere else, and
both are used on screen only: printouts keep the computer's own fonts (her words of 2026-11-29).

## Which licence goes with which font

| Font | Licence file |
|---|---|
| Inter (`InterVariable.woff2`, `InterVariable-Italic.woff2`) | `LICENSE.txt` |
| Instrument Serif (`InstrumentSerif-Regular.woff2`) | `OFL.txt` |

Both licences are the SIL Open Font License 1.1, each the project's own copy.

## Inter 4.1

- Version: Inter 4.1, the project's official release,
  https://github.com/rsms/inter/releases/tag/v4.1
- Fetched: 2026-11-28, by the coordinator. The files were taken from the release zip
  `Inter-4.1.zip` (SHA-256 9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e) and
  are unchanged.
- Licence: SIL Open Font License 1.1 (`LICENSE.txt`, the release's own copy).

## Instrument Serif

- Source: the font's official repository, https://github.com/Instrument/instrument-serif at commit
  65c0ef225f386a3c7e87570a4aa9cc0262c2fd81 (paths `fonts/webfonts/InstrumentSerif-Regular.woff2`
  and `OFL.txt`).
- Fetched: 2026-11-29, by the coordinator, with the owner's approval. The files are unchanged.
- Version, as read from the file: "Version 1.000; ttfautohint (v1.8.4.7-5d5b);gftools[0.9.27]".
- Licence: SIL Open Font License 1.1 (`OFL.txt`, the repository's own copy).
- Regular only, no italic file: the title is the only text in this face and it is upright.

## Files

| File | Bytes | SHA-256 |
|---|---|---|
| InterVariable.woff2 | 352,240 | 693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3 |
| InterVariable-Italic.woff2 | 387,976 | e564f652916db6c139570fefb9524a77c4d48f30c92928de9db19b6b5c7a262a |
| LICENSE.txt | 4,380 | 262481e844521b326f5ecd053e59b98c8b2da78c8ee1bdbb6e8174305e54935a |
| InstrumentSerif-Regular.woff2 | 27,440 | ca21b99b0d6b88a0dc34cebfe48104611e5c7f8f92746bed26c37aa470174322 |
| OFL.txt | 4,405 | 129ed7618959716959f2941fdd5b49e0ad6e6c1d78726761786a00253d865521 |

`build_districts.py` checks each file against these hashes (`FONT_FILES`) and copies all five
into `dist/districts/fonts/`. Every district page, the picker and the how-to file load the three
font files from there by a relative address, through three `@font-face` rules: Inter upright and
italic (variable weights 100 to 900) and Instrument Serif regular. Inter is followed in the font
list by the system fonts, and Instrument Serif by Georgia and the serif fonts, so the text still
shows if the files fail to load. In print, both font lists are redefined without them, so a
printout uses the computer's own fonts even on a computer that has these installed.
