# Real2Twin: follow-up to the Etteln kick-off (Hans Sachs, Ulrich Ahle)

Status: draft of 24 Nov 2026. Items marked **(to verify)** come from your notes or my assumptions, not from a document.

## 0. Open now (time-sensitive)

| What | Why | Source |
|---|---|---|
| **Reply to Ulrich Ahle about the drone spec** (DJI Dock 2) | He wrote on 22 Nov: "Before I contact the drone operator I would like to ask you whether the spec is sufficient." He is waiting on you. | Outlook, 22 Nov |
| Download the winter and summer capture zips | Swisstransfer link in his email. Swisstransfer links expire, usually after 30 days at most (to verify). | Outlook |
| Invitation to the **KIO Detmold presentation on 8 Dec** | You asked him to attend. Official TH OWL invitation still to come. | Your mail of 17 Nov |

Questions to settle before replying on the drone spec: ground sampling distance on facades (oblique, not only nadir), overlap, RTK/PPK and GCPs, whether facades get dedicated oblique or orbit passes, and winter and summer capture dates. These feed the guideline in section 7.

## 1. Meeting calendar

| Date | Note |
|---|---|
| Mon 30 Nov | next meeting |
| Mon 8 Dec | KIO Detmold presentation (from the email, not your list) |
| Mon 14 Dec | meeting |
| Mon 21 Dec | meeting |
| Mon 11 Jan | meeting |

## 2. Schützenfest simulation (Ulrich Ahle)

Is it a good sign? Yes. In his email he asks for it himself, with a drawn area in his city's digital twin, and he copies Prof. Sachs. He also sent the newspaper article (Westfalen-Blatt, 23 Nov) as proof that the plan is real.

Facts from the article and email:

- 68th Kreisschützenfest, **3 to 7 Sept 2027**, with the Etteln 1075-year anniversary in the same year.
- Festplatz on the **Lechtenberg**, about **15 ha**, above the village towards Borchen. The yellow polygon in his screenshot is this area.
- Six large tents, a stage and a bird-shooting pole (Vogelstange), about **2,500 parking spaces**, with water, wastewater and power.
- About **6,500** participants in the Sunday parade, a **2.9 km** march route from the Sportplatz, and a shuttle service.
- His email says about 30,000 visitors in total.

Caution: the article is a press report, so use the area, visitor numbers and route as scenario inputs and label them "assumption, to be confirmed with the organisers".

What he asked: "Would it be possible to visualize this in the 3D model?" The answer is yes at scenario level (layout, tents, parking, crowd flow along the 2.9 km route) in the Unreal twin. Crowd density and evacuation analysis are a second step. Do not promise that yet.

Reply suggestion: confirm yes, and ask for the site plan (tent sizes, positions, access roads), the schedule per day and expected peak counts.

## 3. Alternatives to the GX10, and hosting

Goal: one machine class that can train and run the pipeline, **host Windows apps** (Unreal, Revit add-in) and serve as a **GPU server for the online stream**.

Options to compare (specs and prices must be checked, none verified here):

1. University or HPC route: TH OWL or the state cluster, with GPU nodes. Cheap, but Windows apps and pixel streaming are often not allowed.
2. Cloud GPU VM, Windows (Azure NV or NC series, AWS G5 or G6, or a GPU rental provider). Fits Unreal Pixel Streaming and Revit, billed per hour.
3. Own workstation or rack server with an RTX-class GPU and Windows Server. Highest upfront cost, no recurring cost.
4. Keep the GX10 for training and add a small streaming VM only for deployment.

Decision criteria: VRAM (training and Unreal), Windows licensing, NVENC for streaming, concurrent streams, price per month, data location (EU), and access for the other team members.

## 4. Documentation: georeferencing and exact distances

Not yet done. What the document should explain, using the **church** as the worked example:

1. Capture georeference: image positions (drone GNSS or RTK), the CRS used (ETRS89 / UTM 32N, EPSG:25832, likely, to verify), and the GCPs if any.
2. Bundle adjustment (structure from motion): camera poses and a sparse cloud in a local frame, then a similarity transform (scale, rotation, translation) to the CRS.
3. How metric scale enters: from GNSS baselines or known control points, not from the images alone.
4. Propagation into the training set: each image keeps its pose, so a pixel distance becomes a metre distance by ray intersection with the model. State the expected error (in cm) from reprojection error and GNSS accuracy.
5. Where in this repo it lives. **I could not find the capture-to-pose code in this repository** (the `pipeline` folder has plan reading, roofs, oracle, rendering). Point me to the folder or repo that holds the church reconstruction and I will document it from the actual code.

## 5. Uncertainty map during remodelling

Idea: a gradient (heat) overlay on the model showing how reliable each surface is.

Candidate signals, cheapest first:

- Image coverage: number of views seeing each facade patch, and the viewing angle.
- Reprojection error or point density from the reconstruction.
- Disagreement between independent sources (photogrammetry mesh vs LoD2 vs the modelled BIM element), as a distance in cm.
- Model confidence from the segmentation or fitting step (for example, the oracle fit scores).

Output: a per-face scalar, 0 (measured, high confidence) to 1 (inferred), shown as a colour gradient in the viewer, and exported as an IFC property, so a modeler sees where to take another photo.

## 6. Possible collaboration: urban heat islands

A researcher at another university (not yet named, to verify) works on heat islands. Etteln as a simulation test bed needs: building geometry and materials, vegetation, ground surfaces and a weather input. Action: ask Prof. Sachs for the contact, then offer a short call with a one-page "what the twin can provide" sheet.

## 7. Main item: a research guideline, framework and AI agent for accurate facades (Track 1)

What the professor wants (as I understand your notes, to verify with him on 30 Nov): a documented framework plus an AI agent that guides future BIM modelers to the most accurate facades from images or footage, running on your GPU and server. It also serves the university's image, possibly for a nomination like ETH's COMPAS.

Proposed deliverables:

| # | Deliverable | Content |
|---|---|---|
| D1 | Capture guideline | Flight and photo protocol (GSD, overlap, oblique angles, lighting, RTK/GCP), derived from Etteln winter and summer data |
| D2 | Modelling guideline | Facade element rules (LoD, tolerances, naming), from your current modelling guidelines |
| D3 | Accuracy framework | Metrics (deviation in cm, completeness), the uncertainty map (section 5) and a validation protocol against reference scans |
| D4 | AI agent | Takes the images, checks capture quality against D1, proposes the model, reports uncertainty, and suggests the next capture |
| D5 | Deployment | Runs on the server from section 3, with an online demo |
| D6 | Branding | Name, logo, one-page visual identity, a short deck (use the `nada_presentations` style) |

Branding: the tool keeps the name Real2Twin for now. Do not claim any nomination until Prof. Sachs confirms which one.

The full concept (modules, languages, workflow, DINO + SAM training loop, server, one-year plan) is in [REAL2TWIN_CONCEPT_2026-11-30.md](REAL2TWIN_CONCEPT_2026-11-30.md).

## 8. Workplan to 11 Jan

| Window | Work | Output |
|---|---|---|
| to 30 Nov | Reply to Ahle on the drone spec, ask for the Schützenfest site plan; first outline of the guideline; server shortlist | email sent, outline, shortlist |
| 1 to 14 Dec | KIO presentation on 8 Dec; georeferencing document (church); first uncertainty map prototype; server decision | document, prototype |
| 15 to 21 Dec | D1 and D2 draft; Schützenfest scenario v1 in Unreal; heat-island contact | drafts, scenario |
| 22 Dec to 11 Jan | AI agent prototype on the chosen server; D3 validation on the church; branding v1; prepare the 11 Jan meeting | prototype, brand sheet |

Each meeting should end with one decision from the professor: 30 Nov scope of the framework, 14 Dec server and agent architecture, 21 Dec branding, 11 Jan the validation result.

## Still needed from you

- Where is the church reconstruction (code and data)? Needed for section 4.
- The name of the heat-island researcher, if you have it.
- Which of the three nominations or showcases Prof. Sachs meant.
