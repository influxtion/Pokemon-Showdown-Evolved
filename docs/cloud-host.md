# Ubuntu cloud host

Provisioned with the owner's approval on November 28, 2026. Deployment is separate from desktop release approval; main and public installers remain unchanged.

## Configuration

| Setting | Value |
| --- | --- |
| Project | `pokemon-showdown-evolved-2026` |
| VM / zone | `showdown-bots-1` / `us-central1-a` |
| Machine | `e2-custom-8-16384`, 8 vCPUs, 16 GiB RAM |
| OS | Standard Ubuntu 24.04 LTS, x86-64, not Ubuntu Pro |
| Disk | 30 GiB balanced persistent boot disk |
| Provisioning | Standard on-demand, no commitment, GPU or autoscaling |
| Address | Reserved Standard-tier IPv4 `35.209.23.208` (`showdown-bots-ip`) |
| Verified HTTPS origin | `https://35-209-23-208.sslip.io` |
| Network | `showdown-bots-network`, subnet `showdown-bots-subnet`, `10.10.0.0/24` |
| API source | `a2bae1268905e9bfe34e92ac43cb80723a3a5857`, audit branch |
| Billing | Free Trial; no paid upgrade or automatic charging enabled |

The trial console shows CA$421 in promotional credits (the US$300 offer), expiring February 27, 2027. Usage reporting is delayed. Google explicitly says the trial will not auto-charge; resources are marked for deletion and may be lost immediately when the trial ends. Source and deployment instructions must remain outside this VM. Do not upgrade billing without a new owner instruction.

At the quoted Iowa on-demand rates, compute is US$0.232332672/hour, the disk about US$3 per 730 hours, and in-use IPv4 US$0.005/hour. Baseline total is approximately **US$176.25 per 730 hours**, or **US$5.79/day**. US$300 covers approximately **51.8 days** from a full credit balance, less installation/testing, other project usage and chargeable traffic. This is an estimate, not a guaranteed duration. The scheduler bounds simultaneous work; it does not reduce the fixed hourly cost of a running VM.

Pricing references: [E2 VM pricing](https://cloud.google.com/compute/vm-instance-pricing), [disk pricing](https://cloud.google.com/compute/disks-image-pricing), [network pricing](https://cloud.google.com/vpc/network-pricing). Actual account quotas observed before creation were 12 global vCPUs and 24 regional E2 vCPUs; a generic eight-vCPU trial limit is not this account's observed quota.

## Service settings

`practice-api.service` runs as the dedicated `practice-api` user from `/opt/showdown-desktop/api`, using Node 24. The runtimes are installed at `/var/lib/practice-api/foulplay` and `/var/lib/practice-api/metamon`. Runtime files are root-owned; the Metamon cache is writable by the service. Systemd restricts filesystem writes, capabilities, namespaces, devices and kernel configuration.

```text
HOST=127.0.0.1
PORT=8787
TRUST_PROXY=1
MAX_SESSIONS=8
MAX_THREADS=2
MAX_TOTAL_THREADS=6
MAX_METAMON_SESSIONS=1
MAX_QUEUE=20
MAX_SESSIONS_PER_CLIENT=1
SESSION_BURST=6
SESSIONS_PER_HOUR=30
RUNTIME_DIR=/var/lib/practice-api/foulplay
METAMON_RUNTIME_DIR=/var/lib/practice-api/metamon
```

Eight simultaneous battles may be eight Foul Play games or seven Foul Play plus one Metamon. Up to three two-thread jobs execute together; other battles wait in FIFO order. Idle workers keep their state in RAM. The API retains its live memory guard and reserves 25% of detected host memory (3,996 MiB on this VM). Both eight-battle configurations passed the target-host acceptance below; capacity remains subject to live RAM availability.

Caddy terminates TLS and proxies to the loopback API. The `showdown-bots-web` ingress rule exposes only TCP 80 and 443 to the VM's `showdown-bots` tag. SSH, the API port and Caddy's admin endpoint are not public. The VM has no service account or OAuth scopes; Secure Boot, vTPM and integrity monitoring are enabled. OS Login is enabled, project SSH keys blocked, and interactive serial access disabled.

## Operations

Authenticated Google Cloud Shell was used for provisioning. Scripts are retained in `~/showdown-launch/` there. The initial bootstrap was attached as VM startup metadata, with SHA-256 `3decca8487486986a518bc077b22980b2d22d5802bf3b4219bf240c8852f49b2`. It installs pinned application/runtimes, runs API tests, and enables both services. Native verification uses a separate startup script, SHA-256 `a40ab464d7ffa77f0c50e885278f6a0d857b962f48d2743f763469a970a045e0`.

Read-only boot output is available without opening SSH:

```bash
gcloud compute instances get-serial-port-output showdown-bots-1 \
  --project=pokemon-showdown-evolved-2026 --zone=us-central1-a --port=1
```

The host keeps provisioning and verification logs under `/var/log/showdown-*.log`; battle-test output is under `/opt/showdown-desktop/out/cloud-native/`. Operational service logs use journald, configured with a 200 MiB cap and seven-day retention limit. Caddy access logging is not enabled. The API records event names, selected format/bot, counters and timings; it does not deliberately log team exports, battle frames or session tokens. Provider infrastructure and exceptional errors have separate behavior, so this is not a blanket no-logging promise.

The original native check exposed a build artifact permission issue before starting any bots: the root-built simulator directory retained `mkdtemp` mode 0700. Changing the completed directory to 0755 allowed the service user to load it. The audit branch now applies that permission before build promotion. The corrected native test script has SHA-256 `0091ddb2ab9c984502c04418087af714b0c8397bff13100508ecdc00402f5dac`. The original failure is not counted as a pass. An upstream client news hook warned that PHP was absent, but its optional news step did not prevent the 2,288-file simulator build and manifest verification.

All one-time startup metadata was removed after acceptance. Normal reboots use the enabled systemd services; they do not reinstall runtimes or rerun capacity tests. Both services were active after the verification reboot. The VM had approximately 21 GiB disk space and 15 GiB RAM available after all test workers exited. An extra serial-output `tee` reported an I/O error once; the startup runner continued recording to serial/journal and both tests completed successfully.

## Acceptance results

On the actual Ubuntu VM, `tests/practice-concurrency-live.cjs` ran eight independent private simulator battles, four OU and four Random Battles, with synchronized initial moves, two threads per bot and 4,096 MiB of live memory headroom. Both runs verified idle CPU release and worker cleanup, peaking at three compute jobs / six reserved threads. The local test API exercised the same pinned workers and scheduler; it did not bypass the memory guard. These small scripted acceptance runs are not a long-duration or adversarial public-load test.

| Run | Completed battles / turns | Queue wait median / p95 / max | Player request cycle median / p95 / max |
| --- | --- | --- | --- |
| Seven Hard Foul Play + one Metamon | 8 / 9–17 | 165 / 534 / 1,605 ms | 700 / 2,374 / 3,861 ms |
| Eight Hard Foul Play | 8 / 12–22 | 240 / 680 / 2,185 ms | 863 / 2,546 / 4,081 ms |

The mixed run recorded 112 worker decisions / 338 frame jobs; the Foul Play run recorded 137 decisions / 386 frame jobs. Median worker decision time was 280 ms in each. Request cycles include simulator and bridge work.

Separately, the public HTTPS production service completed two Foul Play Random Battles (15/16 turns, 34 decisions, median 269 ms) and two Metamon OU games (15/14 turns, 35 decisions, median 108 ms), including rematches, with two threads. TLS verification succeeded with a publicly trusted Let's Encrypt certificate and TLS 1.3; HTTP redirects to HTTPS. `/healthz` and `/v1/info` report healthy service, all four bot cards available, capacity eight, queue twenty, six work threads, and zero sessions/jobs after cleanup. External connection probes to ports 22, 8787 and 2019 were unreachable; only the web rule was created.

The desktop default was updated on the audit branch, later merged into main as `19a2c67`. Local syntax checks, 313 unit/API cases with zero skips, and four focused build/dependency checks passed. Local evidence is under ignored `out/cloud-launch/`; native logs remain on the host and their summaries were read through authenticated Cloud Shell. No paid billing upgrade, main merge, installer build, Apple upload or public desktop release occurred.
