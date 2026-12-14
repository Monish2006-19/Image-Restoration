# Deployment

The app is a static Vite site. The `Build, verify, and deploy Pages` workflow
in `.github/workflows/opencv-build.yml` is the production build path. On a
push to `main`, it builds OpenCV.js from the pinned OpenCV and Emscripten
sources, verifies the module worker in Chromium, runs typecheck, lint, and
unit tests, builds the site, then deploys the complete `dist/` directory with
Wrangler Direct Upload. This ensures `dist/vendor/opencv/opencv.js` and
`opencv_js.wasm` are present in the same-origin deployment. Pull requests
targeting `main` run build and verification but never deploy previews.

The workflow creates the direct-upload Pages project
`intelligent-image-restoration` on the first production deployment, with
`main` as its production branch. It does not use or modify the separate M1
verification project. The default site URL is
`https://intelligent-image-restoration.pages.dev` if that Pages name is
available. No custom domain is configured.

## Required GitHub secrets

Before merging to `main`, add these repository secrets under
**Settings > Secrets and variables > Actions**:

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`

Create a Cloudflare custom API token with **Account > Cloudflare Pages > Edit**
permission. Do not put credential values in source, workflow files, or chat.
The workflow checks for both secrets before starting the production build and
fails with an explicit error if either is missing. The current repository has
not configured these secrets, so an actual Cloudflare deployment has not yet
been performed.

## Free-tier limits

This deployment uses a public repository's standard GitHub-hosted runner;
GitHub documents standard Actions usage as free for public repositories.
Cloudflare Pages Free allows up to 20,000 files per site and 25 MiB per file.
The verified OpenCV artifacts are 136,516 bytes and 3,346,747 bytes. Pages
documents 500 Git-integrated builds per month and a 20-minute Pages build
timeout; this workflow builds on GitHub Actions and uploads with Wrangler
Direct Upload, rather than consuming Pages build minutes. Pages deployments
are retained for 30 days, with the latest 100 deployments and current
production deployment retained. Limits may change; see the linked provider
documentation before increasing usage:

- [Cloudflare Pages limits](https://developers.cloudflare.com/pages/platform/limits/)
- [Cloudflare Pages Direct Upload with CI](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

No Worker runtime, backend, paid API, or custom domain is required.

Headers were verified live on 2026-12-14 at the separate M1 test deployment
`https://m1-coi-check.iir-m1-coi-check.pages.dev/`; the response included
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`, and Chrome reported
`crossOriginIsolated === true`. This does not verify the new production
project, which will be deployed only after the required secrets are configured.
