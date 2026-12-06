# BibleMapper (maps): license evidence

**Verdict:** Usable for non-commercial purposes, citing biblemapper.com, with a link online. ScriptureTips is never monetized (vision §1.1). A user who sells an edition isn't covered.
**Evidence gathered:** 2026-12-05, from the live pages. **233 map images obtained 2026-12-05** (3.6 GB, high resolution), in `source-texts/biblemapper/`, listed in `source-files.json` and `SHA256SUMS`.

## License as stated

Bible Mapper Atlas (<https://biblemapper.com/blog/>, *About This Site*):

> "You are welcome to use these maps for any non-commercial purposes. The only requirement is that you cite biblemapper.com as the source of the map(s), and if you are including them in an online resource, provide a hyperlink back to biblemapper.com. For any commercial use, please contact us first at the contact information provided here: biblemapper.com/contact.html."

> "All text and maps copyright (c) 2026 by David P. Barrett. All rights reserved."

Bible Mapper, Jr. (<https://biblemapper.com/jr/maplist/>):

> "Unless otherwise noted, you are welcome to use any resources you find here for any non-commercial purposes. The only requirement is that you cite biblemapper.com as the source of the map or resource, and if you are including it in an online resource, provide a hyperlink back to biblemapper.com. For any projects that are for profit, please contact us first at the contact information provided here: biblemapper.com/contact.html."

## What is offered (from the map lists)

- Atlas: 134 event maps (141 images) and 82 region maps (88 images).
- Bible Mapper, Jr.: 11 map lessons (11 images).
- High resolution: `https://biblemapper.com/blog/images/hi-res/{name}_high.jpg` (Jr.: `/jr/images/hi-res/`). Three sampled: 13 to 15 MB each, 4608 to 6144 px wide, 33 to 41 megapixels, so about 3.5 GB for all 240.
- Low resolution: `/blog/images/lo-res/{name}_low.jpg` (one sampled: 265 KB).

## What was obtained

233 of 240 images. 16 are over 50 megapixels, more than a user's document may be. Not obtained: `RomanEmpire_high.jpg` and five of the maps shown beside the Atlas list (`BenjaminDetailedColor`, `Zebulun`, `Poster-Israel`, `Poster-IsraelNT`, `Poster-PaulsTravels`), each a 404 at the high-resolution address; and `MtSinaiJebelMusa_high.jpg`, which is served as a Windows bitmap under a `.jpg` name.

## Reduced copies

16 maps over 50 megapixels were reduced here on 2026-12-06 (JPEG, quality 90, just under 50 megapixels) for ScriptureTips' library, in `source-texts/biblemapper/reduced/`, listed with their hashes in the manifest. The originals are unchanged.

## Files in this folder

| File | What it is | SHA-256 |
|---|---|---|
| `atlas.raw.html` | Atlas front page, raw HTML | `c509b5fb730008976125096895385e900678a0fbcb427a3b93f405c001fdec99` |
| `atlas.headers.txt` | Its HTTP response headers | `92c31c0f517a46eedb6bf28d2dfb88576a8dd7aec8f7945badee1f103b5dca02` |
| `atlas - biblemapper.com (captured 2026-12-05).pdf` | Atlas front page in screen mode; the grant is on page 13 (*About This Site*) | `e28effcfbc5f4884bd949b17b9ea2d05cbaa6cc959b6fed0b40dd16ba128bea1` |
| `jr-maplist - biblemapper.com (captured 2026-12-05).pdf` | Bible Mapper, Jr. map list in screen mode, with its grant | `35ea92e0442fbfb52ab824e4b8d39d0bc5633bc103d2e68dd6a2df7f33907aca` |
| `jr-maplist.raw.html` | Raw HTML | `05b41e6ce623971e008bd7c25adca5ed5618269695490516334a8fdefb587fdb` |
| `jr-maplist.rendered.html` | The page after scripts | `5ee6f681bb317bb6192192b7e8e08ef2f4b8d35905d887d914650cd68d60dcdc` |
| `jr-maplist.headers.txt` | HTTP response headers | `c86aa6fa62d535b523116eb01f83e5c16f3f2d925f1b1cc28157d89c82a1c833` |
| `jr - biblemapper.com (captured 2026-12-05).pdf` | Bible Mapper, Jr. front page (no grant on it) | `f05f672a039404f7f314837928cf188033b01f03bb4a4235151219c5ea7f9254` |
| `jr.raw.html` | Raw HTML | `a230af41eae890c60965b3df9d34deff3c4a4edba5d2e8bbe78ab4c2936e02f2` |
| `jr.headers.txt` | HTTP response headers | `dd25d8128d7d119ebf9f6832cf95593afe69cb1cf940108ec2ee8599247ee457` |
| `software - biblemapper.com (captured 2026-12-05).pdf` | The software's page (*All rights reserved*; not the maps' terms) | `b63cd767a3cc9882e68a1f65d8cc06b5663609276d75fcb3f5f7410a80183bbf` |
| `software.raw.html` | Raw HTML | `f5a0e38fa2d6bcf5ab838d9c013ee3df4cdbc8ddb2764e8a6099b021a319dc93` |
| `software.headers.txt` | HTTP response headers | `c4308ad8ed4921d2fab976ae132bdcd451cd784becb80fb04e2abdb1cabd3199` |
| `atlas-MapList.json` | The Atlas's machine-readable map list | `841ef3e7677ea922b372916423e824dccdee8f06e839e6ad9ce2c856d310ee79` |
| `jr-BMJrMapList.json` | Bible Mapper, Jr.'s map list | `6cc6aeeb24b4d4fcd1a1a3e71a6299330ca4090d735f30a0174e44b89a464939` |
