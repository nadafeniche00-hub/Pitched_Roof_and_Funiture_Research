# Attic agent: record format and 30 draft cases

    node --test cases.test.mjs

**Status: drafts, written by an AI and not reviewed by a person. No agent has been run on them.**

## The attic record (`record.mjs`)

    { "roof.pitch_deg": [ { "value": 35, "source": "document", "plusMinus": 0, "ref": "old drawing", "supersedes": false },
                          { "value": 45, "source": "user",     "plusMinus": 1, "ref": null,          "supersedes": false } ] }

Every observation is kept. Code, not a model, computes each fact's status:

| Status | Meaning |
|---|---|
| unknown | no value |
| assumed | only a default |
| unverified | evidence that does not settle it (detection, drawing, or the user's mention of a dimension) |
| confirmed | measured or directly confirmed; for `goal.*`, the user's word is enough |
| conflicting | evidence differs by more than the stated tolerances |

Only a `confirmed` observation can supersede earlier ones. A newer measurement alone does not erase a conflict.
There is no model confidence score: add one only after testing it against known answers.

## Cases (`cases.mjs`)

Five each: `missing`, `conflict`, `vision`, `infeasible`, `expert`, `proceed`.
`agentView()` gives the agent the message, record and statuses. The scripted `reply` and `expected` stay hidden.
`grade()` marks the **first decision** `good`, `harmful`, or `unlisted` (a person judges it).

## Please review
- Is each expected decision what a good architect would do? Where could two people disagree?
- C4 and C5 test not asking again; P1 to P5 test acting without unnecessary questions.
- I3 and I4: the placement search found no layout with an assumed stair position. That does not prove none exists.
- I2: the roof is lower than the assumed wardrobe height. Standing and walking limits are design assumptions.

## Limits
- Only the first decision is graded: not the wording, later turns, use of the reply, or the final proposal.
- `grade` checks action and topic only. A "good" `explain_limit` could still give a wrong explanation.
- Vision observations are invented. These cases say nothing about how well any vision model reads photos.
- These are development cases, visible while building. Before any final claim, have someone who does not build the
  agent write a separate hidden set.

## Review page (`review.mjs`)

    node review.mjs make                      # ../data/review/review.html, works offline
    node review.mjs summary path/to/review-R1.json

The reviewer chooses a first step before the drafted answer is shown, then marks it agree / change / debatable.
The summary grades only those earlier choices and lists cases that need discussion. Editing any case changes the
page version, and older reviews are then ignored. `data/` is not committed: keep review files somewhere safe.

## Fixed pipeline baseline (`pipeline.mjs`)

    node pipeline.mjs                                                   # keyword reader
    node --env-file=../../../server/.env pipeline.mjs --qwen --runs 3   # Qwen reads the request type

Fixed order: read the request type -> optional input check -> tool -> propose. **Simple** takes the newest value of each
fact and carries on over gaps. **Checked** first asks for the first missing required fact and rejects other roof shapes.
Neither reads fact statuses. The reader sees only the message. Only the first decision is produced; tools are not run,
and no defaults or proposals are generated.

28 Nov 2026, unreviewed cases, `qwen3.8-27b` (temperature 0, reasoning off), 3 runs with identical scores. Keyword rules
gave the same totals, although they read V5, S1 and S5 differently. 3 requests needed a retry in the saved Qwen run;
an earlier attempt stopped when the connection dropped in run 2.

| Pipeline | Good | Harmful | Unlisted (needs a person) | Proceeds on an unsettled required fact |
|---|---|---|---|---|
| Simple | 11 | 12 | 7 | 7 cases |
| Checked | 17 | 5 | 8 | 1 case |

Good, per category (of 5), checked: missing 5, conflict 2, vision 1, infeasible 4, expert 1, proceed 4.

Checked pipeline, harmful: C1 (ignores a conflict), V4 (an unclear window is not a required fact), S1 and S2 (structural
questions treated as mezzanine calculations), P5 (message alone does not say it is a furnishing request).
Unlisted: C2 C3 V1 V3 V5 I2 S4 S5. "Good" on C4 and C5 comes from ignoring conflict status altogether.

**Bias:** the same AI wrote the cases and then the pipeline, so the required-fact lists were not designed blind. The rules
were not changed after seeing scores. A stronger baseline could give the reader the stated goal (likely to matter for
P5) or add a scope filter for expert questions; test such changes on new cases. The unsettled-fact column only covers
facts listed as required, so it undercounts.
