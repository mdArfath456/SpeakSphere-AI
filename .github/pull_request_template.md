## Summary
Describe what changed and why.

## Target Branch
- [ ] `development` (from `feature/*` or `bugfix/*`)
- [ ] `main` (release promotion from `development`)

## Verification Checklist
- [ ] `npm run lint` passes
- [ ] `node --test server/**/*.test.js src/lib/*.test.js` passes
- [ ] `npm run build` succeeds
- [ ] No secrets, `.env` files, or private `VITE_*` variables added
- [ ] Tested on desktop and mobile viewports (if UI changed)
