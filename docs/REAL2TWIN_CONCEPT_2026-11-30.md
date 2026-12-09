# Real2Twin: concept for a guided facade modelling tool

Draft for the meeting of 30 Nov 2026. Authors: Nada Feniche, TH OWL. Items marked **(to verify)** are assumptions or open questions, not confirmed facts.

## 1. Question and claim

**Question.** How can a modeler be guided, step by step, to the most accurate facade model from images or footage, and how can that accuracy be measured and shown?

**Claim.** Real2Twin closes the loop that most tools leave open: it reconstructs, interprets, states where the model is uncertain, and says what to capture next.

**Scope.** Facades of buildings of the Etteln type (church, houses, half-timbered and brick). No claim for "any building" without further tests.

## 2. End user and value

The user is a BIM modeler, surveyor or municipal planner who needs accurate existing facades without photogrammetry expertise.

- They know **how accurate each part is** (numbers and a colour map).
- They avoid a **second site visit**: the tool says what is missing before they leave.
- They get a **BIM-ready result** (Revit or IFC) with the accuracy stored in the model.
- The same data feeds the **municipal digital twin** (for example the Schützenfest scenario in Etteln).

## 3. What Real2Twin consists of

| Module | What it is | Who uses it |
|---|---|---|
| Capture | Capture plan, upload, live checklist | Modeler |
| Reconstruct | Georeferenced reconstruction on the GPU server | Automatic |
| Interpret | Facade element detection, then fitting to BIM objects, driven by a machine-readable rule set | Automatic, the modeler reviews |
| Uncertainty | Per-face confidence map and written advice | Modeler |
| Deliver | Revit and IFC export, PDF accuracy report, Unreal twin | Modeler, planner |
| Model Studio | Auto-labelling, review, training, evaluation, model versions | Project team only |

### Front-ends and languages

| Front-end | Language | Note |
|---|---|---|
| Core framework and command-line tool | Python | One engine behind everything. pip-installable. |
| Web app (main interface) | JavaScript (React client already in the repo) | Upload, viewer with uncertainty map, advice, export |
| Revit add-in | C# | Thin: send images, load model plus accuracy properties |
| Unreal plugin | C++ (only when needed) | The current Unreal project (`pipeline/render/unreal/UsableSpace`) has **no C++ source**: it is built with Python editor scripts and Blueprints. Start content-only, add C++ for runtime loading or large crowds. Requires Visual Studio with the C++ workload **(to verify it is installed)**. |

A fixed shared data format (for example glTF or IFC with per-face accuracy values) connects the front-ends.

## 4. The guideline as software

The modelling guideline is written once as a **rule set** (YAML or JSON): element types and parameters, level of detail, tolerances, naming and IFC mapping, fitting rules. One rule set drives:

1. the modeler (builds BIM elements from the reconstruction),
2. the checks (flags elements that break the rules),
3. the human-readable guideline (generated from the same rules, so they cannot drift apart).

Another municipality can change the rule set without changing the code.

## 5. User workflow

| # | Step | The user | The tool |
|---|---|---|---|
| 1 | Plan | Enters building, target accuracy, drone or camera | Generates a capture plan (angles, overlap, control points, lighting) |
| 2 | Capture | Flies or walks the plan, uploads | Checks each batch: sharpness, overlap, georeference, missing views. Says "sufficient" or "re-shoot the east gable at 45°" |
| 3 | Reconstruct | Nothing | Georeferenced reconstruction, scale from GNSS or control points |
| 4 | Interpret | Reviews the proposal | Detects walls, windows, doors and roofs, fits BIM objects |
| 5 | Quantify | Looks at the uncertainty map | Colours each face by confidence, lists weak areas with reasons |
| 6 | Improve | Accepts, corrects, or captures again where red | Recomputes, the map updates |
| 7 | Deliver | Exports | Revit or IFC with accuracy properties, PDF report, model in the viewer or twin |

The end product per building is one accuracy report, for example "90% of facade area within ±X cm, weakest area: ...", that can be attached to a project.

## 6. AI: what is trained and how

The numbers (distances, accuracy, uncertainty) come from deterministic computation, so they are reproducible. An LLM (Claude API) is used only to word the advice from the structured report. It is not trained.

| Model | Task | Approach | Data |
|---|---|---|---|
| Facade detection and segmentation | Windows, doors, roofs, walls | Teacher then student (see below) | Etteln images, labels, synthetic renders from the Unreal twin (check the gap to real photos) |
| Fitting priors | Typical sizes and shapes per element type | Statistical fit (as `fit_type_priors.py` already does for rooms) | LoD2, existing building data |
| Uncertainty calibration | Turn signals (coverage, reprojection error, model confidence) into expected error in cm | Small model, for example gradient boosting | Pairs of predicted and **measured** error: needs reference data |

### Grounding DINO and SAM inside Real2Twin (teacher and student)

Today the repo already runs **Grounding DINO (tiny) + SAM 2.1 (tiny)** as a zero-shot service for floor-plan sketches (`pipeline/services/plan_segment_service.py`, `GX10_SETUP.md`). That setup is **not yet run or measured** on the GX10. The same pattern is reused for facades:

1. **Teacher in Interpret.** Grounding DINO finds boxes from text prompts ("window", "door", "roof"), SAM turns them into masks. Works on any facade with no training, but is slower.
2. **Teacher in Model Studio.** It auto-labels a batch of images. A person reviews the masks (accept, fix, delete) in the web app.
3. **Student.** A compact segmentation model is fine-tuned on the reviewed labels. After evaluation it replaces the teacher in Interpret for speed. The teacher stays as fallback.
4. **Evaluation.** On held-out buildings, **split by building, not by image**, and on the other season.
5. **Loop.** User corrections in the product become the next training batch.

If the DINOv2 feature extractor is meant instead of Grounding DINO, it would serve as the backbone of the student, not as the detector **(to confirm)**.

### Rules for credible training

- Hold out whole buildings and one season for testing.
- Version datasets, code, settings and weights, so a model can be reproduced a year later.
- A new model is released only if it beats the old one on the held-out set. Keep one-click rollback.
- Only maintainers can start training.
- User corrections are shared only with consent, inside TH OWL. Remove or blur people and car plates before images enter a training set.

## 7. Server architecture

```
Web / Revit / Unreal  ->  Real2Twin API  ->  Job queue  ->  GPU workers
                                                          |-- reconstruct
                                                          |-- teacher (DINO + SAM)
                                                          |-- student inference
                                                          '-- training (scheduled)
Storage: images, labels, models (versioned), reports
```

- The existing pattern (a small FastAPI service called by the Node server through `SEGMENT_URL`) extends to a facade service.
- A job queue is needed because jobs are long and the GPU is shared. Interactive requests have priority. Training runs in scheduled slots.
- The GX10 is a **shared GPU pool** with the language model, so training must be scheduled with the team. Heavy training may need the alternative server (see the takeaways document, item 3). Hardware choice before phase B.

## 8. Validation (what makes it research)

- **Reference:** laser scan or surveyed points for a few facades. Ask whether the point cloud of the commercial building scan on Etteln's portal covers them **(to verify)**.
- **Metrics:** deviation in cm against the reference, completeness, and whether the uncertainty map predicts real error (do red areas really have larger errors?).
- **Experiment:** the same facade captured three ways (poor, standard, guided), compared on accuracy.
- **User trial:** 5 to 10 modelers outside the team, measure success and time saved.

## 9. One-year plan (suggested, from Dec 2026)

| Phase | Months | Work | Gate |
|---|---|---|---|
| A. Foundation | Dec to Jan | Georeferencing documented (church); reference data; server chosen; teacher measured on the church; concept agreed | Church reconstructs to a known error against the reference |
| B. Core | Feb to Apr | Python package and command-line tool; data format; rule set; review screen for labels | One building end to end, reproducible by someone else |
| C. Uncertainty | May to Jul | Uncertainty map; reference pairs; calibration; first student model | Predicted vs measured error correlate on at least 3 buildings |
| D. Agent and guidance | Aug to Sep | Capture checks, advice step, Revit add-in, Unreal overlay | Guided capture beats unguided on accuracy |
| E. Evaluation | Oct to Nov | New buildings, both seasons, user trials, time saved | Results table, failures stated |
| F. Release | Dec | Open documentation, teaching module, demo, paper | A reviewer can run it from scratch |

## 10. Risks

- No reference data means no accuracy claim.
- Capture is outside our control (drone operator): the capture check must work with whatever arrives.
- "AI agent" is a large claim. Version 1 is a rule-based loop with a learned detector. Say so.
- Data rights for imagery and scans, and personal data in photos: clear with TH OWL and the municipality before publishing.
- Single-person risk: document as we go.

## 11. Questions for Prof. Sachs on 30 Nov

1. Scope: guideline only, or guideline plus software?
2. Target accuracy, and what the nomination needs (which one is meant) **(to verify)**.
3. Open-source release and who owns the Etteln data.
4. Hardware: how long can the GX10 be shared, and is a second server possible?
5. Is a reference scan of the church available?
