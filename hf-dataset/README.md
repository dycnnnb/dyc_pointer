---
license: other
pretty_name: Computer Use Clean Training Candidate
configs:
- config_name: action_steps
  default: true
  data_files:
  - split: train
    path: data/action_steps/*.parquet
- config_name: guidance_steps
  data_files:
  - split: train
    path: data/guidance_steps/*.parquet
---

# Computer-use training candidate

For a data-quality summary and the current model-evaluation status, see [EVALUATION.md](EVALUATION.md). No best model is claimed until comparable holdout results are available.

Private, train-only package built from local audited derivatives. It contains
13847 action rows and 5229 guidance rows,
with screenshots embedded in Parquet. It includes no validation/test split and
no benchmark data. The two configurations have different targets and should
not be treated as one homogeneous supervision format.

Sources: [OmniACT](https://huggingface.co/datasets/Writer/omniact) (MIT),
[OS-Atlas](https://huggingface.co/datasets/OS-Copilot/OS-Atlas-data) (Apache-2.0),
and the locally prepared [WebArena-Infinity](https://huggingface.co/datasets/webarena-x/webarena-infinity-trajectories)
success trajectories (MIT per source card; inspect the source before any
public release).
Source labels and original image paths are retained for audit, not model input.

Action coordinates are `[0,1]` normalized with top-left origin. Guidance
`next_step` text is agent-generated and not individually human-approved.
The build uses the application-disjoint guidance split, reserves its validation
and test apps, and removes any train screenshot matching an action/guidance
holdout by path or SHA-256 content. No failure, scroll-without-direction,
unverified COMPLETE, local-recorder, Mind2Web, or ShowUI row is included.
The original `guidance_data/val` and `guidance_data/test` are an alternate
split protocol and must not be used as evaluation sets for this package.

**Keep private.** Automated image and split checks do not prove that every
screenshot is free of personal information, copyrighted third-party material,
or visual watermarks. `source_approval.json` has not marked any source as
human-reviewed. Do not relabel this package as public/fully licensed without
manual content and rights review.

See `build_report.json` and `checksums.sha256` for counts and file hashes.
