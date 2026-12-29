# Cristhian Lorentzen

Professional portfolio for industrial engineering, data analytics, and software development.
The homepage includes navigation and a hero with a temporary CL portrait placeholder.

## Local development

Use Node.js and npm. On a fresh checkout, run `npm.cmd ci` to install the locked dependencies.
In PowerShell, run these commands from the repository root.

| Command | Purpose |
| --- | --- |
| `npm.cmd run dev` | Start the local development server. |
| `npm.cmd run build` | Generate the static site in `dist/`. |
| `npm.cmd run preview` | Preview the latest build locally. |

Astro targets the root of [c-lorentzen.github.io](https://c-lorentzen.github.io).
The build produces static files for GitHub Pages. Publishing is a separate step.
Inter loads from Google Fonts, with system fonts available offline.

See [AGENTS.md](AGENTS.md) for the directory structure and development conventions.
