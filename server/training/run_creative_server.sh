#!/bin/bash
# pitchWise on the shared GX10: stage 2 of the compact creative model with the RLVR paper's reward (lara) and with the window rule,
# then both on the held-out roofs and on the real Detmold roofs. The user approved it on 18 Dec 2026 with these limits:
# it waits until the DINO bubble run is over and 13 GiB are free, uses at most 10 GiB of GPU memory, needs 12 GiB free to start each step,
# and a training saves and stops when less than 4 GiB stay free. It gives up, starting nothing, after 20 hours of waiting.
#   cd /workspace/pitchWise_creative && setsid nohup bash server/training/run_creative_server.sh > server/training/out/creative_server.log 2>&1 &
cd "$(dirname "$0")/../.." || exit 1
export PITCHWISE_NODE=/workspace/node/node-v26.13.0-linux-arm64/bin/node
PY=/usr/bin/python
T=server/training
G="--cap 10 --need 12 --stop 4"
say() { echo "$(date -u +%FT%TZ) $*"; }
free_gb() { awk '/MemAvailable/ {print int($2 / 1048576)}' /proc/meminfo; }

"$PITCHWISE_NODE" --version >/dev/null || { say "no node at $PITCHWISE_NODE: nothing was started"; exit 1; }
start=$(date +%s)
say "waiting for the DINO bubble run to end and 13 GiB to be free (now $(free_gb) GiB)"
while pgrep -f train_dino_bubbles >/dev/null || [ "$(free_gb)" -lt 13 ]; do
  if [ $(( $(date +%s) - start )) -gt $(( 20 * 3600 )) ]; then say "gave up after 20 hours: nothing was started"; exit 1; fi
  sleep 60
done
say "starting, $(free_gb) GiB free"
$PY $T/train_creative.py grpo --reward lara --steps 600 --every 100 $G &&
  $PY $T/train_creative.py grpo --reward window --steps 600 --every 100 $G &&
  $PY $T/train_creative.py final --models grpo_lara,grpo_window $G &&
  $PY $T/test_real_roofs.py --models sft,grpo_lara,grpo_window --cap 10 --need 12
say "done, exit $?"
