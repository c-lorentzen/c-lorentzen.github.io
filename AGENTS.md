# Portfolio development

## Architecture

Astro generates static HTML for the GitHub Pages user site at
`https://c-lorentzen.github.io`. Keep the default root path and avoid server-only features.

- Put routes in `src/pages/`.
- Wrap pages in `src/layouts/BaseLayout.astro`. Supply a title and description.
  The layout owns the document metadata, global styles, and main landmark.
- Keep reusable UI in `src/components/`.
- Define shared colors, typography, and spacing in `src/styles/variables.css`.
  Keep site-wide rules in `src/styles/global.css` and scope local styles to Astro files.

## Conventions

- Keep the repository minimal and organized. Create directories only when they
  have a concrete purpose. Avoid speculative folders and empty placeholders.
- Prefer existing files and components where appropriate. Avoid unnecessary
  dependencies, abstractions, and redundant documentation.
- Never leave temporary screenshots, test artifacts, or debugging scripts in
  the repository. Use a temporary directory outside the project.
- Use Astro's strict TypeScript preset and type component props. Prefer build-time
  rendering and add browser JavaScript only when interaction requires it.
- Write documentation and comments in American English.
- Use semantic HTML, one descriptive h1 per page, logical heading levels, and
  visible keyboard focus. Enable optional motion only under
  `prefers-reduced-motion: no-preference`.
- Use mobile-first native CSS, fluid spacing and type, and bounded containers.
  Check wrapping and overflow on phones, tablets, desktops, ultrawide screens,
  and large TV displays. Check zoom and system font fallbacks.

## Verification

Run `npm.cmd run build` and inspect the output with `npm.cmd run preview` for
visual changes. The build does not perform a full TypeScript check.
Run `git status` and keep `node_modules/`, `.astro/`, and `dist/` out of Git.
