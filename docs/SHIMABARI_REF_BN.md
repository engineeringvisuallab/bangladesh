# SHIMABARI UNION - realism rules + reference photos (SH-0, v0.26)

Ei file Shimabari Union (user er bari) er kaj er jonno. **Ager PROJECT_STEPS.md section 5b ei file er shar.** Je kono AI / manush ei zip theke kaj chalabe, SH step e (image / map / road / ghor / nodi / rail) kaj korar age eta pore nibe. User ke bar bar bolte hobe na.

## 1. User er kotha (tar nijer bhasha, 2026-12-02)
- "river er depth and road gula aktu uchu hoy generally bangladesh a"
- "bangladesh er road gula step by step uchu theke nichu hoy"
- "railway taw uchu hoy"
- "road er level a ghorbari gula hoy sadharonto. highway er paser bari gula obosso aktu highway theke nichu hoy"
- "image er kaj korar somoy kokhon agula pabe sevabe kaj korbe"
- Shimabari er real kisu image (12 ta, `docs/ref/shimabari/ref_01..12.jpg`). Shob image Shimabari union er.

## 2. Realism rules (SHOB SH step e auto lagbe)
Songkha gulo **ANUMAN (approximate)**: Street View photo dekhe + Bangladesh er sadharon obostha. Survey data na. Config e tune korar moto rakhbe (`Config.shimabari.*` ba `Config.roadLines.*`), code e hard-code korbe na. Real height (DEM / survey) pele seta agey.

### 2a. Road uchu, jomi / pukur nichu (road ground er upor embankment)
Road er level "step by step" (hierarchy): highway shobcheye uchu, tarpor chhoto road, shobcheye nichu jomi / pukur.

| Class | Road top (crown), ashpasher jomi er upor | Note |
|---|---|---|
| Highway (N5 Dhaka-Rangpur Hwy) | ~ +1.8 m (1.5..3) | 4 lane, majhkhane concrete median, flyover / bridge approach aro uchu |
| Upazila / union paved road | ~ +1.0 m | 1 ba 2 lane, dhar e gach |
| Village road (brick soling / mati) | ~ +0.5 m | shoru, dui dhare dhal |
| Footpath / ail (jomi er bandh) | ~ +0.2 m | |

### 2b. Road er cross-section (step by step uchu theke nichu)
Majh theke baire: **road top -> shoulder (kacha kinar, ~1..2.5 m) -> embankment slope (dhal, ~1:2) -> drain / khal / pukur / jomi (shobcheye nichu)**. Terrain road er niche flat kore (age 2a/2g er moto weight), tarpor dhal (smooth) boshate hobe; road flat ground e boshiye dile hobe na.

### 2c. Railway uchu
Rail line embankment (bandh) er upor: ballast top ~ +2.0 m ashpasher jomi er upor, dhal ~1:1.5. Nodi / road er upor bridge, road crossing e level crossing ba overpass (alada step). Ager R1 (flat, ground level) = placeholder.

### 2d. Ghor-bari kothay boshbe
- **Gram / union road er dhare**: bari er floor (plinth) **road er level e** (road crown er shathe prai shoman, +0.1 m). Bari road er dike muk kore, ba road er pashe uthon.
- **Highway er pashe**: bari / dokan **highway er cheye aktu nichu** (ground floor highway crown er ~0.5..1.5 m niche), embankment dhal er pa e (toe) boshe. Highway theke dekhle chhad dekha jay (ref_01, ref_02, ref_04, ref_05).
- Dokan: highway / bazar e shutter-wala 1-2 tola pakka dokan; kache tin shed + kath er stack (ref_01).
- Bari er type (ref photo dekhe): kacha / tin er chala, pakka brick bari (lal brick, tin ba chhad), 2-3 tola pakka (shada rong).

### 2e. Nodi / khal / pukur
- Nodi er bed **gobhir** (ager step v0.25: choto ~4 m, boro ~14 m; Shimabari er nodi ke ~5..6 m dhoro, anuman), par (bank) uchu, shukno moshume pani nichu.
- Shimabari er nodi (Kaliakoir road bridge er niche, ref_09 / ref_10): sobuj pani, kochuripana, dui par e jomi / gach; bridge deck pani theke uchu (existing auto-bridge: deck ~5.5 m pani er upor, ekhane choto bridge hole kom rakho, ~3..4 m anuman).
- Pukur: ~2..3 m gobhir, par ground er upor +0.3..0.5 m uthano (ref_12 e road er baam e pukur nichu).

### 2f. Jomi, gach
Dhan jomi shobcheye nichu level e; gach: road er dui dhare lombha gach (rain tree / mahogany), bari te aam / kola / narkel / supari, bagan. (T3b er road theke 4 m dure rule ager moto thakbe; Shimabari te road er kinare gach ashbe, tai Shimabari alada rule lagbe: SH step e bolbo.)

## 3. Image / map diye kaj korar niyom (SH-1..SH-6)
1. Satellite (PDF) = ground er **base rong** shudhu. Road, ghor, gach, pukur = game er nijer 3D object (photo te chhaya burned in ache).
2. Image theke ja auto-ber hobe tar prottek ta e `"e": 1` (estimate) mark thakbe, user bhul dhorle thik hobe.
3. Kono feature e height lagle **section 2 er rule** auto lagao. Alada kore user ke jiggesh korbe na.
4. Ei 12 photo = **shudhu reference** (dekhe bujhar jonno: ghor er type, road er dhoron, uchu-nichu). Google Street View photo game er texture hishebe use korbe na, copy korbe na.

## 4. Reference photo list (user er photo, Shimabari union area, 2023 / 2025)
| File | Ki dekha jay | Ki shikhbo |
|---|---|---|
| ref_01 | N5 (Dhaka-Rangpur Hwy), Chandaikona / Bogura bazar er kache, flyover banano cholche | highway uchu, concrete median barrier, dokan-bari ta highway theke nichu, kath er stack |
| ref_02 | N5 ek-i jaygar onno dik, "Dhaka-Rangpur Hwy" lekha road e | highway e 2 lane + median, baam e under-construction ghor, daan e 2-3 tola bari nichu |
| ref_03 | Chandaikona flyover er niche, CNG (shobuj), truck, rickshaw van, bike | flyover pillar + niche er ground level road, sob gari mishano traffic |
| ref_04 | N5 highway, lomba, baam e kacha service road + gach, daan e tin-er bari + mosjid | highway embankment, kinare nichu kacha path, bari highway theke nichu |
| ref_05 | N5 highway, majhkhane median, baam e ghono gach / kola, daan e shada building + dhan jomi | highway er pashe jomi nichu, madrasa / bari lomba shada building |
| ref_06 | Gramer shoru road (mati / brick), baam e brick bari er dewal, daan e holud bari + baalir stup | village road ~ jomi er upor, bari plinth road er level e, tin / pakka mishano |
| ref_07 | Union road (1 lane pakka), dui dhare gach + taal gach, daan e dhan jomi, high-tension pylon | road jomi theke uchu, dhar e lombha gach, nichu dhan jomi |
| ref_08 | Pakka road theke kacha rasta bhaag hoche (junction), kola gach, bank / shop sign | pakka road er dashed centre line, kacha branch road, dui-er level shoman |
| ref_09 | Kaliakoir nodi, bridge theke dekha (Shimabari), sobuj pani, kochuripana | nodi choora, par nichu, bridge er concrete railing |
| ref_10 | Kaliakoir bridge deck (pakka, shoru), rickshaw van, dui dike pani + jomi | bridge shoru (~1.5 lane), dui dhare railing, deck pani theke uchu |
| ref_11 | Kaliakoir road (kacha / baalir), daan e 2 tola pakka dokan (shutter), baam e pukur / jomi nichu | bazar er dokan road er level e, pukur nichu |
| ref_12 | Gramer pakka shoru road, baam e pukur (nichu), daan e brick + tin bari, aam gach | road bandh er upor, bari road er level e, pukur nichu |

## 5. Status
SH-0 (ei rules + photo handoff e rakha) = DONE. SH-1 (satellite mosaic + chunk tile + union polygon, `CHANGES_SH1_BN.md`) = DONE. SH-2 theke user er "OK" er por (PROJECT_STEPS.md status table dekho).
