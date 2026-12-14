# Release candidate · e829fff

This is a packaging-only branch. The candidate source is frozen at [e829fff](https://github.com/Furlos/kaliningrad-hackathon-2026/tree/release-candidate-e829fff). Do not merge this packaging branch into main.

## Verified CI at the pinned source

- Official evaluator: 60/60 (required check passed).
- Backend/optimizer: 127 passed, zero failed.
- Frontend: 21 passed.
- Browser: 11 passed, zero failed, one intentionally skipped desktop copy of the mobile-only test.
- [Checks](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49369912895)
- [Browser QA and screenshots](https://github.com/Furlos/kaliningrad-hackathon-2026/actions/runs/49369912871)

## Publication sequence

1. Download the package produced by the release-package workflow and extract its outer Actions artifact. Upload the inner autosnab-space-e829fff.zip to Space (index.html at root).
2. Keep the existing live test environment recoverable. The current Render service is still on 7b60efd. Update its branch to release-candidate-e829fff only as part of the coordinated test release, verify exact deployed commit and health.
3. Preserve Free plan and CORS origin https://quiet-comet-99e90332.space.sea-ailab.ru. If a distinct preview site is used, explicitly allow its exact origin.
4. Verify the public frontend and API on the same candidate source, including fresh guest, control basket 1980 RUB, quantity updates, CSV/XLSX, mobile, cancellation/recovery and actual cold startup.
5. External LLM is not yet verified. No paid services, no contest submission, no merge to main based on this package alone.

The package embeds only a public HTTPS API URL and test-results link, not secrets. No publication or new deployment is performed by this workflow.
