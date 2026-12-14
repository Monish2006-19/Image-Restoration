# Deployment

The app is a static Vite site. Build it with `npm run build`; the deployable
output is `dist/`. Cloudflare Pages can use `npm run build` as its build command
and `dist` as its build output directory. No Cloudflare Worker, server, or
backend is required.

The GitHub Actions workflow runs on pushes using standard GitHub-hosted
`ubuntu-latest` runners. It assumes this remains within the free usage available
for a public repository; verify the repository's current Actions billing and
usage policy before relying on that assumption.

Headers verified live on 2026-12-14 at
https://m1-coi-check.iir-m1-coi-check.pages.dev/: the response included
`Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp`, and Chrome reported
`crossOriginIsolated === true`.
