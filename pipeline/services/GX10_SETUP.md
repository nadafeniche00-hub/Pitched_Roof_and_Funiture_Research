# Running the plan segmentation service on the GX10

The app server (`server/ai.js`) asks `plan_segment_service.py` for the rooms of a sketch first (Grounding DINO + SAM 2.1) and only then falls back to the chat model (Qwen).
Nothing listens on port 5002 yet, so today every sketch goes to Qwen. **Not run yet: the first run on the GX10 has to measure how well it finds rooms on hand drawings (use `server/eval/cases`).**

The GX10 is shared (the language model and GPU memory are one pool for the team): tell the others before you start it, and keep it small. Both models are the tiny ones (about 1 GB of weights in all).

## 1. On the GX10

```bash
cd /workspace/usable-space                      # or wherever the repo is cloned
git pull
python3 -m venv .venv-seg && . .venv-seg/bin/activate
pip install torch transformers pillow numpy fastapi "uvicorn[standard]" pydantic
```

The weights come from Hugging Face on the first start (`IDEA-Research/grounding-dino-tiny`, `facebook/sam2.1-hiera-tiny`) and stay in its cache. If the GX10 has no internet, download them
on a machine that has it (`huggingface-cli download <model>`) and copy `~/.cache/huggingface` over. `Sam2Model` needs a recent transformers (4.56 or newer).

```bash
# a GPU memory cap keeps the language model safe (here about 8 GB of the card)
CUDA_VISIBLE_DEVICES=0 python -m uvicorn plan_segment_service:app --host 0.0.0.0 --port 5002 --app-dir pipeline/services
```

Check on the GX10: `curl http://127.0.0.1:5002/health` answers `{"ok":true,"models":[...],"device":"cuda"}`.
If the port is closed to the outside, open it for the team's network only (the service has no sign-in: do not expose it to the internet).

## 2. On your machine

In `server/.env` (git-ignored), next to `LLM_URL`:

```
SEGMENT_URL=http://193.16.125.8:5002
```

Restart the server. `GET /api/ai/status` now shows `"segment": true`, and the Describe step reads a sketch as "Sketch read by segmentation (Grounding DINO + SAM 2.1)".
Without `SEGMENT_URL` the server looks at `http://127.0.0.1:5002`, so an SSH tunnel also works: `ssh -L 5002:127.0.0.1:5002 <user>@193.16.125.8`.

## 3. What to check on the first run

* Rooms found against the rooms drawn (the service returns at most 12 boxes, near-duplicates and a box over the whole sheet are dropped).
* Types: only labels that say bed, living, kitchen or bath give a type; every other room is typed by `assignTypes` (`shared/planImport.js`) from the weights fitted on the MSD rooms.
* The plan comes back with the checker's findings (`shared/planCheck.js`); the app then fits it into the roof storey.
* Tune `threshold` (0.30) and `text_threshold` (0.25) in `_detect` if rooms are missed or doubled.
